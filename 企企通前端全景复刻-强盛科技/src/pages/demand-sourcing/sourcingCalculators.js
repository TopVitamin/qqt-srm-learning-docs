// 需求管理与寻源协同纯函数计算引擎（SSR 安全：零 window/document 顶层依赖）

/* ============================================================================
 * 1. 阶梯报价区间解析、严格校验与按数量精准匹配单价
 * ============================================================================ */

export function parseLadderBounds(tiers) {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return [
      { min: 1, max: 2000 },
      { min: 2000, max: 5000 },
      { min: 5000, max: null },
    ];
  }
  return tiers.map((t, idx) => {
    const str = String(t || '');
    const nums = str.match(/\d+(\.\d+)?/g)?.map(Number) || [idx === 0 ? 1 : idx * 2000];
    if (str.includes('< x <') || nums.length >= 2) {
      return { min: nums[0], max: nums[1] };
    }
    return { min: nums[0], max: null };
  });
}

export function formatLadderBound(bound) {
  if (!bound) return '1 <= x';
  return bound.max !== null && bound.max !== undefined && bound.max !== ''
    ? `${bound.min} <= x < ${bound.max}`
    : `${bound.min} <= x`;
}

export function validateLadderBounds(bounds = []) {
  if (!bounds.length || bounds.length < 2) {
    return { ok: false, message: '阶梯报价至少需保留 2 个数量分段区间' };
  }
  for (let i = 0; i < bounds.length; i++) {
    const cur = bounds[i];
    const minVal = Number(cur.min);
    if (!Number.isFinite(minVal) || minVal < 0) {
      return { ok: false, message: `第 ${i + 1} 级起始数量必须为非负数` };
    }
    if (i < bounds.length - 1) {
      const maxVal = Number(cur.max);
      if (!Number.isFinite(maxVal) || maxVal <= minVal) {
        return { ok: false, message: `第 ${i + 1} 级截止数量(${cur.max})必须严格大于起始数量(${cur.min})` };
      }
      const nextMin = Number(bounds[i + 1].min);
      if (Number.isFinite(nextMin) && nextMin < maxVal) {
        return { ok: false, message: `第 ${i + 2} 级起始数量(${nextMin})不能小于第 ${i + 1} 级截止数量(${maxVal})` };
      }
    }
  }
  return { ok: true, message: '' };
}

/**
 * 按采购需求数量 qty 精准匹配所属阶梯档位并返回对应含税单价
 */
export function matchLadderPriceByQty(tiers = [], ladderPrices = [], qty = 1) {
  const bounds = parseLadderBounds(tiers);
  const q = Number(qty) || 0;
  let matchedIdx = bounds.findIndex(b => {
    const minOk = q >= (Number(b.min) || 0);
    const maxOk = b.max === null || b.max === undefined || q < Number(b.max);
    return minOk && maxOk;
  });
  if (matchedIdx < 0) {
    matchedIdx = q < (Number(bounds[0]?.min) || 0) ? 0 : bounds.length - 1;
  }
  const priceGross = Number(ladderPrices?.[matchedIdx]) || 0;
  return {
    tierIndex: matchedIdx,
    tierLabel: tiers?.[matchedIdx] || formatLadderBound(bounds[matchedIdx]),
    priceGross,
  };
}

/* ============================================================================
 * 2. 税率正反算、拆分金额精确计算（修复 splitRatio===0 返回 0）与配额合计校验
 * ============================================================================ */

export const TAX_RATE_OPTIONS = [
  { code: 'J13', rate: 13, label: 'J13 (13% 增值税)' },
  { code: 'J9', rate: 9, label: 'J9 (9% 增值税)' },
  { code: 'J6', rate: 6, label: 'J6 (6% 服务税)' },
  { code: 'J3', rate: 3, label: 'J3 (3% 小规模)' },
  { code: 'J0', rate: 0, label: 'J0 (0% 出口免税)' },
];

export function taxCodeToRate(code, fallback = 13) {
  const hit = TAX_RATE_OPTIONS.find(t => t.code === code);
  return hit ? hit.rate : fallback;
}

export function rateToTaxCode(rate) {
  const r = Number(rate);
  const hit = TAX_RATE_OPTIONS.find(t => t.rate === r);
  return hit ? hit.code : `J${Number.isFinite(r) ? r : 13}`;
}

export function grossToNet(priceGross, taxRate = 13) {
  const pg = Number(priceGross);
  const tr = Number(taxRate);
  if (!Number.isFinite(pg) || pg <= 0) return 0;
  const factor = 1 + (Number.isFinite(tr) ? tr : 13) / 100;
  return Number((pg / factor).toFixed(4));
}

export function netToGross(priceNet, taxRate = 13) {
  const pn = Number(priceNet);
  const tr = Number(taxRate);
  if (!Number.isFinite(pn) || pn <= 0) return 0;
  const factor = 1 + (Number.isFinite(tr) ? tr : 13) / 100;
  return Number((pn * factor).toFixed(4));
}

/**
 * 严格按 splitRatio 折算分配数量与金额：splitRatio === 0 时严格返回 0（不再误折算为 100%）
 */
export function calcSplitAmounts({ priceGross = 0, priceNet = 0, qty = 0, splitRatio = 0, taxRate = 13 }) {
  const pg = Number(priceGross) || 0;
  const pn = Number(priceNet) > 0 ? Number(priceNet) : grossToNet(pg, taxRate);
  const q = Number(qty) || 0;
  const ratio = Math.max(0, Math.min(100, Number(splitRatio) || 0));
  if (pg <= 0 || q <= 0 || ratio <= 0) {
    return { allocQty: 0, amountGross: 0, amountNet: 0 };
  }
  const allocQty = Number(((q * ratio) / 100).toFixed(2));
  return {
    allocQty,
    amountGross: Number((pg * allocQty).toFixed(2)),
    amountNet: Number((pn * allocQty).toFixed(2)),
  };
}

/**
 * 校验目标物料行中标配额合计是否等于 100%
 */
export function validateLineSplitRatios(items = [], quotes = [], targetMaterialCodes = null) {
  const targetItems = Array.isArray(targetMaterialCodes) && targetMaterialCodes.length
    ? items.filter(it => targetMaterialCodes.includes(it.materialCode))
    : items;

  const issues = [];
  for (const it of targetItems) {
    const lineQuotes = quotes.filter(q => q.materialCode === it.materialCode && q.quoteStatus === '已报价' && Number(q.priceGross) > 0);
    if (!lineQuotes.length) {
      issues.push(`物料 ${it.materialCode}（${it.materialName}）暂无有效已报价记录`);
      continue;
    }
    const activeSplitQuotes = lineQuotes.filter(q => Number(q.splitRatio) > 0 || q.awardState === '接受');
    const sum = activeSplitQuotes.reduce((acc, q) => acc + (Number(q.splitRatio) || 0), 0);
    if (Math.abs(sum - 100) > 0.01) {
      issues.push(`物料 ${it.materialCode} 中标配额合计为 ${sum}%（须严格等于 100%）`);
    }
  }
  return { ok: issues.length === 0, issues };
}

/* ============================================================================
 * 3. 可编辑成本拆解汇总（料/工/费/利）
 * ============================================================================ */

export function ensureCostBreakdown(quote) {
  const pg = Number(quote?.priceGross) || 0;
  const cb = quote?.costBreakdown;
  if (cb && (Number(cb.material) > 0 || Number(cb.process) > 0 || Number(cb.quality) > 0 || Number(cb.margin) > 0)) {
    return {
      material: Number(cb.material) || 0,
      process: Number(cb.process) || 0,
      quality: Number(cb.quality) || 0,
      margin: Number(cb.margin) || 0,
    };
  }
  if (pg <= 0) {
    return { material: 0, process: 0, quality: 0, margin: 0 };
  }
  const material = Number((pg * 0.68).toFixed(2));
  const process = Number((pg * 0.16).toFixed(2));
  const quality = Number((pg * 0.07).toFixed(2));
  const margin = Number(Math.max(0, pg - material - process - quality).toFixed(2));
  return { material, process, quality, margin };
}

export function sumCostBreakdown(cb) {
  if (!cb) return 0;
  return Number(
    ((Number(cb.material) || 0) + (Number(cb.process) || 0) + (Number(cb.quality) || 0) + (Number(cb.margin) || 0)).toFixed(4)
  );
}

/* ============================================================================
 * 4. 围标串标探测算法（IP / 硬件指纹 / 同名同大小附件 / 报价梯度雷同）
 * ============================================================================ */

export function detectCollusion(quotes = []) {
  const quoted = (quotes || []).filter(q => (q.quoteIp && q.quoteIp !== '—') || Number(q.priceGross) > 0);
  const ipMap = new Map();
  const fpMap = new Map();
  const attMap = new Map();
  const supNames = new Set();

  for (const q of quoted) {
    const name = q.supplierName || q.supplierEls;
    supNames.add(name);
    if (q.quoteIp && q.quoteIp !== '—' && !String(q.quoteIp).includes('代')) {
      if (!ipMap.has(q.quoteIp)) ipMap.set(q.quoteIp, new Set());
      ipMap.get(q.quoteIp).add(name);
    }
    if (q.deviceFp && q.deviceFp !== '—' && !String(q.deviceFp).includes('代录入')) {
      if (!fpMap.has(q.deviceFp)) fpMap.set(q.deviceFp, new Set());
      fpMap.get(q.deviceFp).add(name);
    }
    for (const att of q.attachments || []) {
      const key = `${att.name || att.fileName || ''}::${att.fileSize || att.size || ''}`;
      if (key !== '::') {
        if (!attMap.has(key)) attMap.set(key, new Set());
        attMap.get(key).add(name);
      }
    }
  }

  const alerts = [];
  for (const [ip, set] of ipMap.entries()) {
    if (set.size > 1) alerts.push(`高危IP碰撞：${[...set].join(' 与 ')} 报价出口IP一致（${ip}）`);
  }
  for (const [fp, set] of fpMap.entries()) {
    if (set.size > 1) alerts.push(`高危设备雷同：${[...set].join(' 与 ')} 终端硬件指纹一致（${fp}）`);
  }
  for (const [key, set] of attMap.entries()) {
    if (set.size > 1) alerts.push(`附件特征雷同：${[...set].join(' 与 ')} 上传了相同特征附件（${key.split('::')[0]}）`);
  }

  // 检查同物料完全一致报价异常
  const byMat = new Map();
  for (const q of quoted) {
    if (Number(q.priceGross) > 0 && q.materialCode) {
      const list = byMat.get(q.materialCode) || [];
      list.push(q);
      byMat.set(q.materialCode, list);
    }
  }
  for (const [matCode, list] of byMat.entries()) {
    const priceGroups = new Map();
    for (const q of list) {
      const pKey = Number(q.priceGross).toFixed(4);
      if (!priceGroups.has(pKey)) priceGroups.set(pKey, new Set());
      priceGroups.get(pKey).add(q.supplierName || q.supplierEls);
    }
    for (const [pKey, set] of priceGroups.entries()) {
      if (set.size > 1) alerts.push(`价格雷同提示：物料 ${matCode} 存在多家完全一致含税报价 ¥${pKey}（${[...set].join('、')}）`);
    }
  }

  const pairLabel = [...supNames].map(n => n.slice(0, 6)).join(' vs ') || '全体受邀供方';
  const summary = alerts.length
    ? alerts.join('；')
    : `核验通过：共扫描 ${quoted.length} 条有效报价记录，各供应商出口IP、终端指纹、附件特征及报价梯度均独立无交叉。`;

  return {
    hasRisk: alerts.length > 0,
    alerts,
    pairLabel,
    summary,
  };
}

/* ============================================================================
 * 5. 电子竞价步幅校验、逐条/打包双模式排名与倒计时格式化
 * ============================================================================ */

export function formatCountdown(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
}

export function calcStepDelta(basePrice, stepValue = 0.2, stepUnit = '金额(元)') {
  const bp = Number(basePrice) || 0;
  const sv = Number(stepValue) || 0;
  if (String(stepUnit || '').includes('%')) {
    return Number(Math.max(0.01, (bp * sv) / 100).toFixed(4));
  }
  return Number(Math.max(0.01, sv).toFixed(4));
}

export function validateEbidPrice({
  bidType = '反向竞价',
  startPrice = 0,
  refPrice = 0,
  newPrice = 0,
  stepValue = 0.2,
  stepUnit = '金额(元)',
}) {
  const np = Number(newPrice);
  const sp = Number(startPrice) || 0;
  const rp = Number(refPrice) > 0 ? Number(refPrice) : sp;
  if (!Number.isFinite(np) || np <= 0) {
    return { ok: false, message: '出价单价必须大于 0' };
  }
  const minStep = calcStepDelta(rp, stepValue, stepUnit);
  const isReverse = bidType !== '正向竞价';

  if (isReverse) {
    if (sp > 0 && np > sp + 0.0001) {
      return { ok: false, message: `反向竞价出价(¥${np.toFixed(2)})不得高于起拍控制价(¥${sp.toFixed(2)})` };
    }
    if (Number(refPrice) > 0 && np > rp - minStep + 0.0001) {
      const maxAllowed = Math.max(0.01, Number((rp - minStep).toFixed(4)));
      return { ok: false, message: `出价须至少低于上次报价 1 个步幅（≤ ¥${maxAllowed.toFixed(2)}，当前步幅 ${stepValue}${stepUnit}）` };
    }
  } else {
    if (sp > 0 && np < sp - 0.0001) {
      return { ok: false, message: `正向竞价出价(¥${np.toFixed(2)})不得低于起拍价(¥${sp.toFixed(2)})` };
    }
    if (Number(refPrice) > 0 && np < rp + minStep - 0.0001) {
      const minAllowed = Number((rp + minStep).toFixed(4));
      return { ok: false, message: `正向竞价出价须至少高于上次报价 1 个步幅（≥ ¥${minAllowed.toFixed(2)}）` };
    }
  }
  return { ok: true, message: '' };
}

/**
 * 按 quoteMode（逐条竞价 vs 打包竞价）实时计算每行最优单价、供应商排名与真实节支总额
 */
export function computeEbiddingRankings(eb) {
  const items = eb?.items || [];
  const suppliers = eb?.suppliers || [];
  const isReverse = eb?.bidType !== '正向竞价';
  const isPerItem = eb?.quoteMode === '逐条竞价';
  const startTotalGross = Number(
    items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.startPrice) || 0), 0).toFixed(2)
  ) || Number(eb?.startTotalGross) || 0;

  // 逐物料行排榜
  const perItemRankings = {};
  let perItemBestTotal = 0;

  for (const it of items) {
    const entries = suppliers
      .map(s => {
        const unitPrice = Number(s.linePrices?.[it.materialCode]) || 0;
        return {
          supplierEls: s.supplierEls,
          supplierName: s.supplierName,
          acceptStatus: s.acceptStatus,
          unitPrice,
          lineTotal: Number((unitPrice * (Number(it.qty) || 0)).toFixed(2)),
        };
      })
      .filter(e => e.unitPrice > 0);

    entries.sort((a, b) => (isReverse ? a.unitPrice - b.unitPrice : b.unitPrice - a.unitPrice));
    entries.forEach((e, i) => { e.rank = i + 1; });

    const bestUnit = entries[0]?.unitPrice || Number(it.currentBest) || Number(it.startPrice) || 0;
    perItemBestTotal += bestUnit * (Number(it.qty) || 0);
    perItemRankings[it.materialCode] = {
      item: it,
      entries,
      bestPrice: bestUnit,
      bestSupplierEls: entries[0]?.supplierEls || it.bestSupplierEls || '',
      bestSupplierName: entries[0]?.supplierName || '—',
    };
  }

  // 打包排榜（按覆盖全部或已报物料总额）
  const bundleRankings = suppliers
    .map(s => {
      let computedTotal = 0;
      let quotedLines = 0;
      for (const it of items) {
        const p = Number(s.linePrices?.[it.materialCode]) || 0;
        if (p > 0) {
          computedTotal += p * (Number(it.qty) || 0);
          quotedLines += 1;
        }
      }
      const effectiveTotal = computedTotal > 0 ? Number(computedTotal.toFixed(2)) : Number(s.latestTotal) || 0;
      return {
        ...s,
        quotedLines,
        totalLines: items.length,
        effectiveTotal,
      };
    })
    .filter(s => s.effectiveTotal > 0 || s.acceptStatus === '已应标' || s.acceptStatus === '已授标');

  bundleRankings.sort((a, b) => {
    if (a.effectiveTotal <= 0 && b.effectiveTotal > 0) return 1;
    if (b.effectiveTotal <= 0 && a.effectiveTotal > 0) return -1;
    return isReverse ? a.effectiveTotal - b.effectiveTotal : b.effectiveTotal - a.effectiveTotal;
  });
  bundleRankings.forEach((s, i) => { s.rank = i + 1; });

  const bestTotal = isPerItem
    ? Number(perItemBestTotal.toFixed(2))
    : Number((bundleRankings.find(b => b.effectiveTotal > 0)?.effectiveTotal || startTotalGross).toFixed(2));
  const totalSaving = isReverse
    ? Math.max(0, Number((startTotalGross - bestTotal).toFixed(2)))
    : Math.max(0, Number((bestTotal - startTotalGross).toFixed(2)));
  const savingPct = startTotalGross > 0 ? ((totalSaving / startTotalGross) * 100).toFixed(2) : '0.00';

  return {
    isPerItem,
    isReverse,
    startTotalGross,
    bestTotal,
    totalSaving,
    savingPct,
    perItemRankings,
    bundleRankings,
  };
}

/* ============================================================================
 * 6. 评标模板逐题加权得分算法 & 评标条例引用锁重算 & 招标节支核算
 * ============================================================================ */

export function computeEvalScores({ tpl, regulations = [], evalDetails = {}, bidderTotalBid = 0, lowestTotalBid = 0 }) {
  const regNos = tpl?.regNos || [];
  const assembled = regulations.filter(r => regNos.includes(r.regNo));
  const techRegs = assembled.filter(r => r.regType === '技术');
  const bizRegs = assembled.filter(r => r.regType === '商务');

  const calcDim = dimRegs => {
    if (!dimRegs.length) return { score: 0, scoredCount: 0, totalCount: 0 };
    let earned = 0;
    let maxTotal = 0;
    let scoredCount = 0;
    for (const r of dimRegs) {
      const full = Number(r.fullScore) || 0;
      maxTotal += full;
      const ans = evalDetails?.[r.regNo];
      if (ans && ans.score !== undefined && ans.score !== '') {
        earned += Math.min(full, Math.max(0, Number(ans.score) || 0));
        scoredCount += 1;
      }
    }
    const normalized = maxTotal > 0 ? Number(((earned / maxTotal) * 100).toFixed(1)) : 0;
    return { score: normalized, scoredCount, totalCount: dimRegs.length };
  };

  const tech = calcDim(techRegs);
  const biz = calcDim(bizRegs);

  const techW = Number(tpl?.techWeight) || 0;
  const bizW = Number(tpl?.bizWeight) || 0;
  const priceW = Math.max(0, Number((100 - techW - bizW).toFixed(2)));

  let priceScore = 0;
  if (priceW > 0 && Number(bidderTotalBid) > 0 && Number(lowestTotalBid) > 0) {
    priceScore = Number(Math.min(100, (Number(lowestTotalBid) / Number(bidderTotalBid)) * 100).toFixed(1));
  }

  const totalScore = Number(((tech.score * techW + biz.score * bizW + priceScore * priceW) / 100).toFixed(1));

  return {
    techScore: tech.score,
    bizScore: biz.score,
    priceScore,
    priceWeight: priceW,
    totalScore,
    techProgress: `${tech.scoredCount}/${tech.totalCount}`,
    bizProgress: `${biz.scoredCount}/${biz.totalCount}`,
  };
}

/**
 * 评标模板变更/置无效/删除时，统一重算全量条例的引用锁定态（仅被非无效模板引用的条例保持锁定）
 */
export function recomputeRegReferenceFlags(evalRegulations = [], evalTemplates = []) {
  const activeRegSet = new Set();
  for (const tpl of evalTemplates) {
    if (tpl.status === '无效') continue;
    for (const rn of tpl.regNos || []) {
      activeRegSet.add(rn);
    }
  }
  return evalRegulations.map(reg => ({
    ...reg,
    isReferenced: activeRegSet.has(reg.regNo),
  }));
}

/**
 * 招标单节支动态核算：未开标（新建/招标中）严格不输出假节支金额
 */
export function calcTenderSaving(tender) {
  if (!tender || ['新建', '招标中'].includes(tender.status)) {
    return { available: false, savingAmtText: '待开标核算', savingRateText: '—' };
  }
  const budget = Number(tender.budgetAmount) || 0;
  const bidders = (tender.bidders || []).filter(b => Number(b.totalBid) > 0);
  if (budget <= 0 || !bidders.length) {
    return { available: false, savingAmtText: '¥0.00', savingRateText: '0.00%' };
  }
  const refBidder = tender.winnerEls
    ? bidders.find(b => b.supplierEls === tender.winnerEls) || bidders[0]
    : [...bidders].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0))[0];
  const bidAmt = Number(refBidder?.totalBid) || 0;
  const saving = Math.max(0, budget - bidAmt);
  const rate = ((saving / budget) * 100).toFixed(2);
  return {
    available: true,
    savingAmt: saving,
    savingAmtText: `¥${saving.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    savingRateText: `${rate}%`,
  };
}

/* ============================================================================
 * 7. 供应商 CSV 报价模板生成与解析
 * ============================================================================ */

export function buildSupplierQuoteCsv(rfq, quoteEdits = {}) {
  const header = ['物料编码', '物料名称', '需求数量', '单位', '报价方式', '含税单价(元)', '税率(%)', '承诺交货日期', '最小包装量', '最小订单量', '阶梯含税价(斜杠分隔)'];
  const rows = (rfq?.items || []).map(it => {
    const d = quoteEdits[it.materialCode] || {};
    return [
      it.materialCode,
      it.materialName,
      it.qty,
      it.unit,
      it.quoteMode || '常规报价',
      d.priceGross || '',
      d.taxRate ?? rfq.taxRate ?? 13,
      d.deliveryDate || it.reqDate || '',
      d.minPack || 100,
      d.minOrder || 1000,
      Array.isArray(d.ladderPrices) && d.ladderPrices.length ? d.ladderPrices.join('/') : '',
    ];
  });
  const esc = v => `"${String(v ?? '').replaceAll('"', '""')}"`;
  return [header, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
}

export function parseSupplierQuoteCsv(csvText, rfqItems = []) {
  const clean = String(csvText || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const splitCsvLine = line => {
    const cells = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  const itemMap = new Map(rfqItems.map(it => [it.materialCode, it]));
  const parsed = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const matCode = cols[0];
    const it = itemMap.get(matCode);
    if (!it) continue;
    const priceGross = Number(cols[5]) || 0;
    const rawTax = Number(cols[6]);
    const taxRate = cols[6] !== undefined && cols[6] !== '' && Number.isFinite(rawTax) ? rawTax : 13;
    const deliveryDate = cols[7] || it.reqDate || '';
    const minPack = Number(cols[8]) || 100;
    const minOrder = Number(cols[9]) || 1000;
    const ladderRaw = cols[10]
      ? cols[10].split('/').map(s => Number(s.trim())).filter(n => Number.isFinite(n) && n > 0)
      : [];
    let effectiveGross = priceGross;
    if (it.quoteMode === '阶梯报价' && ladderRaw.length) {
      const m = matchLadderPriceByQty(it.ladderTiers, ladderRaw, it.qty);
      if (m.priceGross > 0) effectiveGross = m.priceGross;
    }
    parsed.push({
      materialCode: matCode,
      priceGross: effectiveGross > 0 ? effectiveGross : '',
      priceNet: effectiveGross > 0 ? grossToNet(effectiveGross, taxRate) : '',
      taxRate,
      taxCode: rateToTaxCode(taxRate),
      deliveryDate,
      minPack,
      minOrder,
      ladderPrices: ladderRaw,
    });
  }
  return parsed;
}
