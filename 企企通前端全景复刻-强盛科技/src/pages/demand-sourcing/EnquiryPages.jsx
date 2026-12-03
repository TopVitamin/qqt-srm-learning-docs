import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Award, Download, History, KeyRound, Lock, Plus, RefreshCw,
  Send, ShieldAlert, Trash2, Upload, UserCheck,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtDropdown, QqtEmpty, QqtSelect } from '../../components/Primitives';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtSteps, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel, triggerFileBlobDownload } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { QqtHorizontalBarChart, QqtMiniTrendChart } from '../../components/ChartKit';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog, checkSupplierFrozen, getActor, nextDocNo, NOW_STR,
  pushMessage, resolveSupplier, selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';
import {
  buildSupplierQuoteCsv, calcSplitAmounts, detectCollusion, ensureCostBreakdown,
  formatLadderBound, grossToNet, matchLadderPriceByQty, netToGross,
  parseLadderBounds, parseSupplierQuoteCsv, rateToTaxCode, sumCostBreakdown,
  TAX_RATE_OPTIONS, taxCodeToRate, validateLadderBounds, validateLineSplitRatios,
} from './sourcingCalculators';

/* ============================================================================
 * 公共弹窗：阶梯设置 / 分段阶梯报价弹框（LadderPricingModal）
 * - mode='config': 强校验递增区间，仅允许从最后一级逆序删除
 * - mode='quote' : 按 item.qty 精准匹配档位单价并高亮命中区间（P0-DS07）
 * ============================================================================ */

export function LadderPricingModal({
  open,
  onClose,
  mode = 'config',
  item,
  taxRate = 13,
  initialPrices = [],
  readOnly = false,
  onSave,
  ctx,
}) {
  const [bounds, setBounds] = useState(() => parseLadderBounds(item?.ladderTiers));
  const [pricesGross, setPricesGross] = useState(() => {
    const base = item?.ladderTiers?.length || 3;
    return Array.from({ length: base }, (_, i) => initialPrices[i] ?? '');
  });

  if (!open || !item) return null;

  const tiersList = item.ladderTiers?.length ? item.ladderTiers : bounds.map(formatLadderBound);
  const liveMatch = matchLadderPriceByQty(tiersList, pricesGross.map(v => Number(v) || 0), item.qty);

  const handleAddTier = () => {
    const prev = bounds[bounds.length - 1];
    const splitPoint = (Number(prev.min) || 1) + 2000;
    const next = [...bounds];
    next[next.length - 1] = { min: prev.min, max: splitPoint };
    next.push({ min: splitPoint, max: null });
    setBounds(next);
    setPricesGross(p => [...p, '']);
  };

  const handleRemoveLastTier = () => {
    if (bounds.length <= 2) {
      ctx?.notify?.('阶梯报价至少需保留 2 个数量分段区间', 'warn');
      return;
    }
    const next = bounds.slice(0, -1);
    next[next.length - 1] = { ...next[next.length - 1], max: null };
    setBounds(next);
    setPricesGross(p => p.slice(0, -1));
  };

  const handleSaveConfig = () => {
    const check = validateLadderBounds(bounds);
    if (!check.ok) {
      ctx?.notify?.(check.message, 'error');
      return;
    }
    onSave?.(bounds.map(formatLadderBound));
    onClose?.();
  };

  const handleSaveQuote = () => {
    const nums = pricesGross.map(v => Number(v) || 0);
    if (nums.some(n => n <= 0)) {
      ctx?.notify?.('请完整填写每一级阶梯的含税单价（须大于 0）', 'warn');
      return;
    }
    const matched = matchLadderPriceByQty(tiersList, nums, item.qty);
    onSave?.(nums, matched);
    onClose?.();
  };

  return (
    <QqtDialog
      open={open}
      title={mode === 'quote'
        ? `${item.materialCode}（${item.materialName}）· 分段阶梯报价`
        : `${item.materialCode}（${item.materialName}）· 阶梯区间设置`}
      width={700}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>{readOnly ? '关 闭' : '取 消'}</QqtButton>
          {!readOnly && (
            <QqtButton tone="primary" onClick={mode === 'quote' ? handleSaveQuote : handleSaveConfig}>
              保 存
            </QqtButton>
          )}
        </>
      }
    >
      {mode === 'config' ? (
        <div className="space-y-3">
          <div className="px-3 py-2 bg-[#fffbe6] border border-[#ffe58f] rounded text-[12px] text-[#ad6800] flex items-center justify-between flex-wrap gap-2">
            <span>规则校验：后一级数量必须严格大于前一级；删除阶梯仅支持从最后一级逆序删除。</span>
            {!readOnly && (
              <div className="flex gap-1.5">
                <QqtButton tone="primary" icon={Plus} onClick={handleAddTier}>新增阶梯</QqtButton>
                <QqtButton tone="danger" icon={Trash2} onClick={handleRemoveLastTier}>逆序删除末级</QqtButton>
              </div>
            )}
          </div>
          <div className="qqt-table-wrap">
            <table className="qqt-table">
              <thead>
                <tr>
                  <th className="w-14 text-center">级次</th>
                  <th>起始数量（含）</th>
                  <th>截止数量（不含）</th>
                  <th>生成区间表达式</th>
                </tr>
              </thead>
              <tbody>
                {bounds.map((b, idx) => {
                  const isLast = idx === bounds.length - 1;
                  return (
                    <tr key={idx}>
                      <td className="text-center font-semibold">T{idx + 1}</td>
                      <td>
                        <input
                          type="number"
                          disabled={readOnly || idx > 0}
                          value={b.min}
                          onChange={e => {
                            const v = Number(e.target.value) || 1;
                            setBounds(old => old.map((x, j) => (j === idx ? { ...x, min: v } : x)));
                          }}
                          className="qqt-input w-28"
                        />
                      </td>
                      <td>
                        {isLast ? (
                          <span className="text-[#8c8c8c] text-[12px]">∞（无上限）</span>
                        ) : (
                          <input
                            type="number"
                            disabled={readOnly}
                            value={b.max ?? ''}
                            onChange={e => {
                              const v = Number(e.target.value) || 0;
                              setBounds(old => old.map((x, j) => {
                                if (j === idx) return { ...x, max: v };
                                if (j === idx + 1) return { ...x, min: v };
                                return x;
                              }));
                            }}
                            className="qqt-input w-28 !bg-[#fdeeee]"
                          />
                        )}
                      </td>
                      <td className="font-mono text-[#0958d9]">{formatLadderBound(b)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="px-3 py-2 bg-[#e6f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
            当前询价需求数量：<strong>{item.qty} {item.unit}</strong> · 税率：<strong>{taxRate}%</strong>
            {' · '}自动命中档位：<strong>T{liveMatch.tierIndex + 1}（{liveMatch.tierLabel}）</strong>
            {liveMatch.priceGross > 0 && <>，回填含税单价 <strong>¥{liveMatch.priceGross.toFixed(4)}</strong></>}
          </div>
          <div className="qqt-table-wrap">
            <table className="qqt-table">
              <thead>
                <tr>
                  <th className="w-16 text-center">档位</th>
                  <th>阶梯数量区间</th>
                  <th className="w-20 text-center">税率</th>
                  <th className="is-editable-col">✎ 含税单价(元)</th>
                  <th className="text-right">折算未税单价(元)</th>
                </tr>
              </thead>
              <tbody>
                {tiersList.map((tierLabel, idx) => {
                  const pg = Number(pricesGross[idx]) || 0;
                  const pn = pg > 0 ? grossToNet(pg, taxRate).toFixed(4) : '—';
                  const isHit = idx === liveMatch.tierIndex;
                  return (
                    <tr key={idx} className={isHit ? 'bg-[#f6ffed]' : ''}>
                      <td className="text-center font-semibold">
                        T{idx + 1}
                        {isHit && <span className="ml-1 text-[10px] px-1 rounded bg-[#52c41a] text-white">命中</span>}
                      </td>
                      <td className="font-mono font-medium text-[#262626]">{tierLabel}</td>
                      <td className="text-center">{taxRate}%</td>
                      <td className="is-editable-col">
                        <input
                          type="number"
                          step="0.01"
                          disabled={readOnly}
                          placeholder="请输入含税单价..."
                          value={pricesGross[idx] ?? ''}
                          onChange={e => {
                            const val = e.target.value;
                            setPricesGross(old => old.map((x, j) => (j === idx ? val : x)));
                          }}
                          className="qqt-input w-36 bg-white"
                        />
                      </td>
                      <td className="text-right font-mono text-[#595959]">{pn}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </QqtDialog>
  );
}

/* ============================================================================
 * 1. 询价大厅（EnquiryHallView）
 *    - 修复 P0-DS06 & #13 P1-QA08：
 *      1) 一键授标分别调 AWARD_RFQ(mode: lowestNet / lowestGross / split)
 *      2) 消费 selectedLeft 实现按行提交、按物料悔标（仅悔选中行）
 *      3) 整供应商重报弹出供方选择器
 *      4) 常规比价 splitRatio===0 显示 ¥0.00，校验配额合计=100%，横滚防裁切，待报价行禁用拒绝/撤销/重报
 *      5) 成本比价可编辑料/工/费/利动态汇总
 *      6) 历史价格趋势图用 QqtMiniTrendChart 真实折线渲染
 * ============================================================================ */

export function EnquiryHallView({ rfq, onBack, ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  const [activeMatCode, setActiveMatCode] = useState(rfq.items?.[0]?.materialCode || '');
  const [selectedLeft, setSelectedLeft] = useState([]);
  const [level1View, setLevel1View] = useState('report'); // 'report' | 'currentTrend' | 'historyTrend'
  const [level2Tab, setLevel2Tab] = useState('regular'); // 'regular' | 'ladder' | 'cost' | 'bundle'
  const [regretModal, setRegretModal] = useState(null); // { scope: 'all' | 'item', codes: string[] }
  const [regretPath, setRegretPath] = useState('重新比价/定价');
  const [requoteSupModal, setRequoteSupModal] = useState(false);
  const [pickedRequoteSups, setPickedRequoteSups] = useState([]);

  const curItem = rfq.items?.find(i => i.materialCode === activeMatCode) || rfq.items?.[0];
  const curQuotes = useMemo(
    () => (rfq.quotes || []).filter(q => q.materialCode === curItem?.materialCode),
    [rfq.quotes, curItem]
  );

  const allParticipatingSuppliers = useMemo(() => {
    const map = new Map();
    for (const q of rfq.quotes || []) {
      if (!map.has(q.supplierEls)) {
        map.set(q.supplierEls, { supplierEls: q.supplierEls, supplierName: q.supplierName, collabMode: q.collabMode });
      }
    }
    return Array.from(map.values());
  }, [rfq.quotes]);

  const lowestGross = useMemo(() => {
    const valid = curQuotes.filter(q => q.quoteStatus === '已报价' && Number(q.priceGross) > 0).map(q => Number(q.priceGross));
    return valid.length ? Math.min(...valid) : 0;
  }, [curQuotes]);

  const curSplitSum = useMemo(
    () => curQuotes
      .filter(q => q.quoteStatus === '已报价' && Number(q.priceGross) > 0 && (q.awardState === '接受' || Number(q.splitRatio) > 0))
      .reduce((acc, q) => acc + (Number(q.splitRatio) || 0), 0),
    [curQuotes]
  );

  const updateQuoteRow = (supplierEls, patch, materialCode = curItem?.materialCode) => {
    commit(prev => {
      const target = prev.enquiries.find(e => e.id === rfq.id);
      const q = target?.quotes.find(x => x.supplierEls === supplierEls && x.materialCode === materialCode);
      if (q) Object.assign(q, patch);
      return prev;
    });
  };

  const handleOneClickAward = basis => {
    if (basis === 'bundle') {
      const supTotals = {};
      for (const q of rfq.quotes || []) {
        if (q.quoteStatus === '已报价' && Number(q.priceGross) > 0) {
          const it = rfq.items.find(i => i.materialCode === q.materialCode);
          supTotals[q.supplierEls] = (supTotals[q.supplierEls] || 0) + Number(q.priceGross) * (Number(it?.qty) || 1);
        }
      }
      const sortedSups = Object.entries(supTotals).sort((a, b) => a[1] - b[1]);
      const winEls = sortedSups[0]?.[0];
      if (!winEls) {
        ctx?.notify?.('当前尚无有效已报价记录，无法按最低打包价授标', 'warn');
        return;
      }
      commit(prev => {
        const target = prev.enquiries.find(e => e.id === rfq.id);
        if (!target) return prev;
        target.quotes.forEach(q => {
          const ok = q.supplierEls === winEls && q.quoteStatus === '已报价' && Number(q.priceGross) > 0;
          q.awardState = ok ? '接受' : '拒绝';
          q.splitRatio = ok ? 100 : 0;
        });
        return prev;
      });
      dispatch({ type: 'AWARD_RFQ', rfqId: rfq.id, mode: 'split', generatePrice: rfq.priceGenMode === '自动生成', actor });
      ctx?.notify?.('已按【最低打包总价】一键授标，并同步回写需求池与价格记录');
      return;
    }

    const awardMode = basis === 'net' ? 'lowestNet' : 'lowestGross';
    dispatch({
      type: 'AWARD_RFQ',
      rfqId: rfq.id,
      mode: awardMode,
      generatePrice: rfq.priceGenMode === '自动生成',
      actor,
    });
    ctx?.notify?.(`已按【${basis === 'net' ? '最低未税单价' : '最低含税单价'}】一键授标定价，并同步回写需求池与价格记录`);
  };

  const handleRequote = scope => {
    if (scope === 'sup') {
      if (!allParticipatingSuppliers.length) {
        ctx?.notify?.('暂无参与报价供应商', 'warn');
        return;
      }
      setPickedRequoteSups([allParticipatingSuppliers[0].supplierEls]);
      setRequoteSupModal(true);
      return;
    }
    const targetCodes = scope === 'item'
      ? (selectedLeft.length ? selectedLeft : [curItem?.materialCode].filter(Boolean))
      : null;

    commit(prev => {
      const target = prev.enquiries.find(e => e.id === rfq.id);
      if (!target) return prev;
      target.status = '议价中';
      target.quotes.forEach(q => {
        const hit = scope === 'all' || (targetCodes && targetCodes.includes(q.materialCode));
        if (hit && q.quoteStatus !== '待报价' && q.quoteStatus !== '待代报价') {
          q.quoteStatus = '重报价';
          q.awardState = '待定';
        }
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/enquiry/requote',
        content: `询价单 ${target.rfqNo} 发起【${scope === 'all' ? '整单重报' : `按物料重报(${targetCodes.join(',')})`}】`,
        docNo: target.rfqNo,
        actionType: '下发重报',
      });
      return prev;
    });
    ctx?.notify?.(`已下发【${scope === 'all' ? '整单重报' : `物料(${targetCodes?.join(',')})重报`}】议价通知，单据状态进入【议价中】`);
  };

  const handleConfirmSupplierRequote = () => {
    if (!pickedRequoteSups.length) {
      ctx?.notify?.('请至少选择 1 家供应商发起重报', 'warn');
      return;
    }
    commit(prev => {
      const target = prev.enquiries.find(e => e.id === rfq.id);
      if (!target) return prev;
      target.status = '议价中';
      target.quotes.forEach(q => {
        if (pickedRequoteSups.includes(q.supplierEls) && q.quoteStatus !== '待报价' && q.quoteStatus !== '待代报价') {
          q.quoteStatus = '重报价';
          q.awardState = '待定';
        }
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/enquiry/requoteSupplier',
        content: `询价单 ${target.rfqNo} 对指定供应商（${pickedRequoteSups.join('、')}）下发整供应商重报`,
        docNo: target.rfqNo,
        actionType: '整供应商重报',
      });
      for (const els of pickedRequoteSups) {
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: els,
          title: `【重报价议价通知】询价单 ${target.rfqNo}`,
          content: '采购方已发起议价重报，请登录报价管理更新阶梯/含税单价。',
          bizType: '询价管理',
          actionType: '重报价',
          route: 'enquiries',
          docNo: target.rfqNo,
        });
      }
      return prev;
    });
    setRequoteSupModal(false);
    ctx?.notify?.(`已向选定的 ${pickedRequoteSups.length} 家供应商发送重报价通知`);
  };

  const handleSubmitPricing = submitMode => {
    const targetCodes = submitMode === 'line'
      ? (selectedLeft.length ? selectedLeft : [curItem?.materialCode].filter(Boolean))
      : [];

    if (submitMode === 'line' && !targetCodes.length) {
      ctx?.notify?.('请先在左侧物料导航勾选需要提交定价的物料行', 'warn');
      return;
    }

    const check = validateLineSplitRatios(rfq.items, rfq.quotes, targetCodes.length ? targetCodes : null);
    if (!check.ok) {
      ctx?.notify?.(`配额校验未通过：${check.issues.join('；')}`, 'error');
      return;
    }

    dispatch({
      type: 'AWARD_RFQ',
      rfqId: rfq.id,
      mode: 'split',
      selectedLineCodes: targetCodes,
      generatePrice: rfq.priceGenMode === '自动生成',
      actor,
    });
    ctx?.notify?.(
      submitMode === 'line'
        ? `已按行提交物料（${targetCodes.join('、')}）定价结果！`
        : `询价单 ${rfq.rfqNo} 整单提交定价完成，已同步回写需求池与价格主数据`
    );
  };

  const handleConfirmRegret = () => {
    if (!regretModal) return;
    const isAll = regretModal.scope === 'all';
    const targetCodes = isAll ? (rfq.items || []).map(i => i.materialCode) : (regretModal.codes || []);

    commit(prev => {
      const target = prev.enquiries.find(e => e.id === rfq.id);
      if (!target) return prev;

      // 仅对目标物料行的报价执行悔标重置
      target.quotes.forEach(q => {
        if (targetCodes.includes(q.materialCode)) {
          q.awardState = regretPath === '重新比价/定价' ? '待定' : '已悔标';
          if (regretPath !== '重新比价/定价') q.splitRatio = 0;
        }
      });

      if (regretPath === '重新寻源' && target.sourcePrNo) {
        const pr = prev.purchaseRequests.find(p => p.prNo === target.sourcePrNo);
        pr?.items.forEach(ln => {
          if (ln.linkedEnquiry === target.rfqNo && targetCodes.includes(ln.materialCode)) {
            ln.lineStatus = '待寻源';
            ln.linkedEnquiry = '';
          }
        });
      }

      const stillHasAccepted = target.quotes.some(q => q.awardState === '接受');
      if (regretPath === '重新比价/定价') {
        target.status = '报价中';
      } else if (isAll || !stillHasAccepted) {
        target.status = '已悔标';
      } else {
        target.status = '报价中';
      }

      target.awardOpinions = target.awardOpinions || [];
      target.awardOpinions.unshift({
        seq: target.awardOpinions.length + 1,
        opinion: `[${isAll ? '整单悔标' : `按物料悔标(${targetCodes.join(',')})`}] 后续路径：${regretPath}`,
        lineItem: isAll ? '整单' : targetCodes.join('、'),
        time: NOW_STR(),
        by: actor,
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/enquiry/regret',
        content: `询价单 ${target.rfqNo} 执行${isAll ? '整单悔标' : `按物料悔标(${targetCodes.join(',')})`}，路径：${regretPath}`,
        docNo: target.rfqNo,
        actionType: '询价悔标',
      });
      return prev;
    });
    setRegretModal(null);
    ctx?.notify?.(`悔标执行成功（范围：${isAll ? '整单' : targetCodes.join('、')}），已按【${regretPath}】流转`);
  };

  // 真实历史价格主数据 + 本次有效报价走势点（供 QqtMiniTrendChart 使用）
  const historyTrendPoints = useMemo(() => {
    const pts = [];
    const pcs = (state.priceRecords || [])
      .filter(p => p.materialCode === curItem?.materialCode)
      .sort((a, b) => String(a.validFrom || '').localeCompare(String(b.validFrom || '')));
    for (const p of pcs) {
      pts.push({
        label: `${String(p.validFrom || '').slice(2, 10)} ${String(p.supplierName || '').slice(0, 4)}`,
        value: Number(p.priceGross) || 0,
        note: `${p.recordNo} (${p.status})`,
      });
    }
    if (curItem?.targetPrice > 0) {
      pts.push({
        label: '工程目标价',
        value: Number(curItem.targetPrice),
        note: '目标控制基准',
      });
    }
    curQuotes
      .filter(q => q.quoteStatus === '已报价' && Number(q.priceGross) > 0)
      .forEach(q => {
        pts.push({
          label: `本次·${String(q.supplierName || '').slice(0, 4)}`,
          value: Number(q.priceGross),
          note: `${q.supplierName} (本次含税报价)`,
        });
      });
    return pts;
  }, [state.priceRecords, curItem, curQuotes]);

  const bundleRows = useMemo(() => {
    const map = {};
    for (const q of rfq.quotes || []) {
      if (!map[q.supplierEls]) {
        map[q.supplierEls] = {
          supplierEls: q.supplierEls,
          supplierName: q.supplierName,
          quotedItems: 0,
          totalItems: rfq.items?.length || 0,
          bundleNet: 0,
          bundleGross: 0,
          awardState: q.awardState,
        };
      }
      const it = rfq.items?.find(i => i.materialCode === q.materialCode);
      const qty = Number(it?.qty) || 0;
      if (q.quoteStatus === '已报价' && Number(q.priceGross) > 0) {
        map[q.supplierEls].quotedItems += 1;
        map[q.supplierEls].bundleGross += Number(q.priceGross) * qty;
        map[q.supplierEls].bundleNet += Number(q.priceNet || grossToNet(q.priceGross, q.taxRate)) * qty;
      }
    }
    return Object.values(map);
  }, [rfq]);

  return (
    <div className="qqt-card">
      {/* 顶部摘要条 */}
      <div className="px-4 py-2.5 bg-[#f7f9fc] border-b border-[#e8e8e8] flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-4 text-[13px] flex-wrap">
          <span className="font-bold text-[15px] text-[#262626] flex items-center gap-1.5">
            <Award size={16} className="text-[var(--qqt-primary)]" />
            询价大厅
          </span>
          <span>询价单号：<strong className="font-mono text-[var(--qqt-primary)]">{rfq.rfqNo}</strong></span>
          <span>状态：<QqtStatusBadge value={rfq.status} /></span>
          <span>截止时间：<strong className="font-mono text-[#cf1322]">{rfq.deadline}</strong></span>
          <span>分配方式：<strong>{rfq.allocMode}</strong></span>
        </div>

        {/* 顶部 7 个操作按钮 */}
        <div className="flex items-center gap-2 flex-wrap">
          <QqtDropdown
            variant="button"
            label="一键授标"
            items={[
              { label: '最低未税单价', onClick: () => handleOneClickAward('net') },
              { label: '最低含税单价', onClick: () => handleOneClickAward('gross') },
              { label: '最低打包价', onClick: () => handleOneClickAward('bundle') },
            ]}
          />
          <QqtDropdown
            variant="button"
            label="重报"
            items={[
              { label: '整物料重报', onClick: () => handleRequote('item') },
              { label: '整供应商重报', onClick: () => handleRequote('sup') },
              { label: '整单重报', onClick: () => handleRequote('all') },
            ]}
          />
          <QqtButton
            onClick={() => {
              commit(prev => {
                for (const s of allParticipatingSuppliers) {
                  pushMessage(prev, {
                    sender: actor,
                    receiverRole: 'supplier',
                    supplierEls: s.supplierEls,
                    title: `【定价结果通知】询价单 ${rfq.rfqNo}`,
                    content: `询价单 ${rfq.rfqNo}（${rfq.title}）已公布最新比价与定价结果，请查阅确认。`,
                    bizType: '询价管理',
                    actionType: '定价通知',
                    route: 'enquiries',
                    docNo: rfq.rfqNo,
                  });
                }
                return prev;
              });
              ctx?.notify?.(`已向 ${allParticipatingSuppliers.length} 家参与供应商发送定价结果通知函`);
            }}
          >
            定价通知
          </QqtButton>
          <QqtDropdown
            variant="button"
            label="提交定价"
            items={[
              { label: '整单提交', onClick: () => handleSubmitPricing('all') },
              { label: `按行提交${selectedLeft.length ? ` (${selectedLeft.length}行)` : ''}`, onClick: () => handleSubmitPricing('line') },
            ]}
          />
          <QqtDropdown
            variant="button"
            label="悔标"
            items={[
              { label: '整单悔标', danger: true, onClick: () => setRegretModal({ scope: 'all', codes: [] }) },
              {
                label: `按物料悔标${selectedLeft.length ? ` (${selectedLeft.length}行)` : ''}`,
                danger: true,
                onClick: () => {
                  const codes = selectedLeft.length ? selectedLeft : [curItem?.materialCode].filter(Boolean);
                  setRegretModal({ scope: 'item', codes });
                },
              },
            ]}
          />
          <QqtButton icon={RefreshCw} onClick={() => ctx?.notify?.('已同步最新供方实时报价数据')}>刷新</QqtButton>
          <QqtButton onClick={onBack}>返 回</QqtButton>
        </div>
      </div>

      {/* 主体左右双栏骨架（左栏220px，确保1440×900首屏右栏常规比价从序号到承诺交期全部完整展示零裁切） */}
      <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] min-h-[510px]">
        {/* 左栏：物料导航列表 */}
        <div className="border-r border-[#e8e8e8] bg-[#fafafa] flex flex-col">
          <div className="p-2 border-b border-[#e8e8e8] flex items-center justify-between gap-1 bg-white">
            <span className="text-[12px] font-semibold text-[#262626] truncate">
              物料({rfq.items?.length || 0})
              {selectedLeft.length > 0 && <span className="ml-1 text-[var(--qqt-primary)]">·选{selectedLeft.length}</span>}
            </span>
            <QqtButton onClick={() => ctx?.notify?.('所有询价物料均已校验并对齐主数据编码')}>
              补编码
            </QqtButton>
          </div>
          <div className="overflow-y-auto flex-1">
            <table className="qqt-table [&_th]:!px-1.5 [&_td]:!px-1.5">
              <thead>
                <tr>
                  <th className="w-6 text-center">
                    <QqtCheckbox
                      label="全选物料"
                      checked={selectedLeft.length === (rfq.items?.length || 0) && selectedLeft.length > 0}
                      mixed={selectedLeft.length > 0 && selectedLeft.length < (rfq.items?.length || 0)}
                      onChange={v => setSelectedLeft(v ? rfq.items.map(i => i.materialCode) : [])}
                    />
                  </th>
                  <th className="w-[82px]">物料编码</th>
                  <th>物料名称</th>
                </tr>
              </thead>
              <tbody>
                {(rfq.items || []).map(it => {
                  const isActive = it.materialCode === curItem?.materialCode;
                  const qCnt = (rfq.quotes || []).filter(q => q.materialCode === it.materialCode && q.quoteStatus === '已报价' && Number(q.priceGross) > 0).length;
                  const totalCnt = (rfq.quotes || []).filter(q => q.materialCode === it.materialCode).length;
                  return (
                    <tr
                      key={it.materialCode}
                      onClick={() => setActiveMatCode(it.materialCode)}
                      className={`cursor-pointer ${isActive ? 'is-selected font-semibold' : ''}`}
                    >
                      <td className="text-center" onClick={e => e.stopPropagation()}>
                        <QqtCheckbox
                          label={it.materialCode}
                          checked={selectedLeft.includes(it.materialCode)}
                          onChange={v => setSelectedLeft(old => (v ? [...old, it.materialCode] : old.filter(x => x !== it.materialCode)))}
                        />
                      </td>
                      <td className="font-mono text-[11px] text-[var(--qqt-primary)]">{it.materialCode}</td>
                      <td>
                        <div className="truncate max-w-[92px] text-[11.5px]" title={it.materialName}>{it.materialName}</div>
                        <div className="text-[10.5px] text-[#8c8c8c]">
                          {it.qty}{it.unit} · {qCnt}/{totalCnt}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* 右栏：多维比价区 */}
        <div className="p-2.5 bg-white flex flex-col gap-3 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[#f0f0f0]">
            <div className="inline-flex rounded-[2px] border border-[#d9d9d9] overflow-hidden">
              {[
                { key: 'report', label: '比价报表' },
                { key: 'currentTrend', label: '本次报价趋势图' },
                { key: 'historyTrend', label: '历史价格趋势图' },
              ].map(btn => (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => setLevel1View(btn.key)}
                  className={`px-3.5 py-1.5 text-[12.5px] border-0 border-r last:border-r-0 border-[#d9d9d9] ${
                    level1View === btn.key
                      ? 'bg-[var(--qqt-primary)] text-white font-semibold'
                      : 'bg-white text-[#262626] hover:bg-[#f5f5f5]'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
            {curItem && (
              <div className="text-[12.5px] text-[#595959] flex items-center gap-3 flex-wrap">
                <span>当前物料：<strong>{curItem.materialCode} · {curItem.materialName}</strong></span>
                <span>询价数量：<strong>{curItem.qty} {curItem.unit}</strong></span>
                <span>目标价：<strong className="text-[#d48806] font-mono">¥{Number(curItem.targetPrice || 0).toFixed(2)}</strong></span>
                <QqtStatusBadge value={curItem.quoteMode} />
              </div>
            )}
          </div>

          {level1View === 'report' && (
            <>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <QqtTabs
                  tabs={[
                    { key: 'regular', label: '常规比价', badge: curQuotes.length },
                    { key: 'ladder', label: '阶梯比价', badge: curItem?.ladderTiers?.length || 0 },
                    { key: 'cost', label: '成本比价' },
                    { key: 'bundle', label: '打包比价' },
                  ]}
                  active={level2Tab}
                  onChange={setLevel2Tab}
                  label="二级比价模式"
                />
                {level2Tab === 'regular' && (
                  <span className={`text-[12px] px-2.5 py-1 rounded border ${Math.abs(curSplitSum - 100) < 0.01 ? 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]' : 'bg-[#fffbe6] border-[#ffe58f] text-[#d48806]'}`}>
                    当前物料配额合计：<strong className="font-mono">{curSplitSum}%</strong>
                    {Math.abs(curSplitSum - 100) < 0.01 ? '（校验通过）' : '（提交定价前须等于 100%）'}
                  </span>
                )}
              </div>

              {level2Tab === 'regular' && (
                <div className="qqt-table-wrap">
                  <table className="qqt-table w-full [&_th]:!px-1.5 [&_td]:!px-1.5 text-[12px]">
                    <thead>
                      <tr>
                        <th className="w-[34px] text-center">序号</th>
                        <th className="w-[116px] text-center">操作</th>
                        <th className="w-[56px] text-center">授标态</th>
                        <th className="w-[144px]">供应商</th>
                        <th className="w-[64px] text-center">报价态</th>
                        <th className="w-[74px] text-right">未税价</th>
                        <th className="w-[82px] text-right">含税价</th>
                        <th className="is-editable-col w-[64px] text-right">✎配额%</th>
                        <th className="w-[90px] text-right">含税金额</th>
                        <th className="w-[86px] text-right">未税金额</th>
                        <th className="w-[84px] text-center">承诺交期</th>
                      </tr>
                    </thead>
                    <tbody>
                      {curQuotes.map((q, idx) => {
                        const isQuoted = q.quoteStatus === '已报价' && Number(q.priceGross) > 0;
                        const { amountGross, amountNet } = calcSplitAmounts({
                          priceGross: q.priceGross,
                          priceNet: q.priceNet,
                          qty: curItem?.qty || 0,
                          splitRatio: q.splitRatio,
                          taxRate: q.taxRate ?? rfq.taxRate ?? 13,
                        });
                        const isLowest = lowestGross > 0 && isQuoted && Number(q.priceGross) === lowestGross;
                        return (
                          <tr key={q.supplierEls + idx}>
                            <td className="text-center">{idx + 1}</td>
                            <td className="text-center">
                              <div className="qqt-row-actions !gap-1 text-[11.5px]">
                                <button
                                  type="button"
                                  disabled={!isQuoted}
                                  title={!isQuoted ? '供应商尚未提交有效报价' : ''}
                                  onClick={() => {
                                    updateQuoteRow(q.supplierEls, { awardState: '接受', splitRatio: Number(q.splitRatio) > 0 ? Number(q.splitRatio) : 100 });
                                    ctx?.notify?.(`已预接受 ${q.supplierName} 报价`);
                                  }}
                                  className="qqt-link"
                                >
                                  接受
                                </button>
                                <button
                                  type="button"
                                  disabled={!isQuoted}
                                  title={!isQuoted ? '待报价行不可拒绝' : ''}
                                  onClick={() => updateQuoteRow(q.supplierEls, { awardState: '拒绝', splitRatio: 0 })}
                                  className={isQuoted ? 'qqt-link !text-[#ff4d4f]' : 'qqt-link'}
                                >
                                  拒绝
                                </button>
                                <button
                                  type="button"
                                  disabled={!isQuoted}
                                  title={!isQuoted ? '待报价行不可撤销' : ''}
                                  onClick={() => updateQuoteRow(q.supplierEls, { awardState: '待定', splitRatio: 0 })}
                                  className="qqt-link"
                                >
                                  撤销
                                </button>
                                <button
                                  type="button"
                                  disabled={!isQuoted}
                                  title={!isQuoted ? '待报价行不可重报' : ''}
                                  onClick={() => {
                                    updateQuoteRow(q.supplierEls, { quoteStatus: '重报价', awardState: '待定', splitRatio: 0 });
                                    ctx?.notify?.(`已通知 ${q.supplierName} 重新报价`);
                                  }}
                                  className="qqt-link"
                                >
                                  重报
                                </button>
                              </div>
                            </td>
                            <td className="text-center"><QqtStatusBadge value={q.awardState || '待定'} /></td>
                            <td className="max-w-[144px]">
                              <button
                                type="button"
                                title={q.supplierName}
                                onClick={() => ctx?.onElsClick?.(q.supplierEls, q)}
                                className="qqt-link font-medium block truncate max-w-[136px] text-left"
                              >
                                {q.supplierName}
                              </button>
                              <div className="text-[10.5px] text-[#8c8c8c] font-mono truncate">
                                {q.supplierEls}{q.isSubstitute ? '·代报' : ''}
                              </div>
                            </td>
                            <td className="text-center"><QqtStatusBadge value={q.quoteStatus} /></td>
                            <td className="text-right font-mono text-[11.5px]">{isQuoted ? Number(q.priceNet || grossToNet(q.priceGross, q.taxRate)).toFixed(4) : '未报'}</td>
                            <td className={`text-right font-mono font-semibold text-[11.5px] ${isLowest ? 'text-[#389e0d]' : ''}`}>
                              <div>{isQuoted ? `¥${Number(q.priceGross).toFixed(4)}` : '未报'}</div>
                              {isLowest && <span className="text-[10px] px-1 rounded bg-[#f6ffed] border border-[#b7eb8f]">最低</span>}
                            </td>
                            <td className="is-editable-col">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                disabled={!isQuoted}
                                value={q.splitRatio ?? 0}
                                onChange={e => {
                                  const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                                  updateQuoteRow(q.supplierEls, {
                                    splitRatio: val,
                                    awardState: val > 0 ? '接受' : (q.awardState === '接受' ? '待定' : q.awardState),
                                  });
                                }}
                                className="qqt-input w-14 !px-1 text-right bg-white"
                              />
                            </td>
                            <td className="text-right font-mono font-medium text-[11.5px]">
                              {isQuoted ? `¥${amountGross.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                            </td>
                            <td className="text-right font-mono text-[11.5px]">
                              {isQuoted ? `¥${amountNet.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                            </td>
                            <td className="text-center font-mono text-[11px]">{q.deliveryDate || '—'}</td>
                          </tr>
                        );
                      })}
                      {curQuotes.length === 0 && (
                        <tr><td colSpan={11}><QqtEmpty text="当前物料暂无受邀或公开报名供应商报价" /></td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {level2Tab === 'ladder' && (
                <div className="qqt-table-wrap">
                  <table className="qqt-table min-w-[820px]">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">序号</th>
                        <th className="w-28 text-center">操作</th>
                        <th className="w-20 text-center">授标态</th>
                        <th>供应商</th>
                        {(curItem?.ladderTiers?.length ? curItem.ladderTiers : ['1 <= x < 2000', '2000 <= x < 5000', '5000 <= x']).map(tier => (
                          <th key={tier} className="text-right font-mono">{tier} (含税)</th>
                        ))}
                        <th className="is-editable-col w-28 text-right">✎ 配额(%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {curQuotes.map((q, idx) => {
                        const isQuoted = q.quoteStatus === '已报价' && Number(q.priceGross) > 0;
                        const tiers = curItem?.ladderTiers?.length ? curItem.ladderTiers : ['1 <= x < 2000', '2000 <= x < 5000', '5000 <= x'];
                        return (
                          <tr key={q.supplierEls + idx}>
                            <td className="text-center">{idx + 1}</td>
                            <td className="text-center">
                              <div className="qqt-row-actions">
                                <button type="button" disabled={!isQuoted} onClick={() => updateQuoteRow(q.supplierEls, { awardState: '接受', splitRatio: 100 })} className="qqt-link">接受</button>
                                <button type="button" disabled={!isQuoted} onClick={() => updateQuoteRow(q.supplierEls, { awardState: '拒绝', splitRatio: 0 })} className={isQuoted ? 'qqt-link !text-[#ff4d4f]' : 'qqt-link'}>拒绝</button>
                              </div>
                            </td>
                            <td className="text-center"><QqtStatusBadge value={q.awardState || '待定'} /></td>
                            <td>{q.supplierName}</td>
                            {tiers.map((t, ti) => {
                              const lv = isQuoted ? Number(q.ladderPrices?.[ti] || 0) : 0;
                              return (
                                <td key={t} className="text-right font-mono font-medium">
                                  {lv > 0 ? `¥${lv.toFixed(4)}` : (isQuoted ? '未分档' : '待报价')}
                                </td>
                              );
                            })}
                            <td className="is-editable-col">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                disabled={!isQuoted}
                                value={q.splitRatio ?? 0}
                                onChange={e => updateQuoteRow(q.supplierEls, { splitRatio: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                                className="qqt-input w-20 text-right bg-white"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {level2Tab === 'cost' && (
                <div className="space-y-2">
                  <div className="text-[12px] text-[#595959] bg-[#fafafa] border border-[#e8e8e8] px-3 py-1.5 rounded">
                    成本核价拆解：采购核价员可直接修订浅粉底单元格中的【主材BOM / 制程加工 / 检测损耗 / 管销利润】分项，系统实时动态汇总成本总额并与目标价（¥{Number(curItem?.targetPrice || 0).toFixed(2)}）对比偏差。
                  </div>
                  <div className="qqt-table-wrap">
                    <table className="qqt-table min-w-[960px]">
                      <thead>
                        <tr>
                          <th className="w-12 text-center">序号</th>
                          <th className="w-48">供应商名称</th>
                          <th className="is-editable-col w-28 text-right">✎ 主材BOM(料)</th>
                          <th className="is-editable-col w-28 text-right">✎ 制程加工(工)</th>
                          <th className="is-editable-col w-28 text-right">✎ 良率损耗(费)</th>
                          <th className="is-editable-col w-28 text-right">✎ 管销税利(利)</th>
                          <th className="w-28 text-right">成本汇总(元)</th>
                          <th className="w-28 text-right">含税报价(元)</th>
                          <th className="w-28 text-right">较目标价偏差</th>
                        </tr>
                      </thead>
                      <tbody>
                        {curQuotes.map((q, idx) => {
                          const isQuoted = q.quoteStatus === '已报价' && Number(q.priceGross) > 0;
                          const cb = ensureCostBreakdown(q);
                          const costTotal = sumCostBreakdown(cb);
                          const target = Number(curItem?.targetPrice) || costTotal || 1;
                          const diffPct = costTotal > 0 ? (((costTotal - target) / target) * 100).toFixed(1) : null;
                          const patchCost = (field, val) => {
                            const nextCb = { ...cb, [field]: Number(val) || 0 };
                            updateQuoteRow(q.supplierEls, { costBreakdown: nextCb });
                          };
                          return (
                            <tr key={q.supplierEls + idx}>
                              <td className="text-center">{idx + 1}</td>
                              <td>{q.supplierName}</td>
                              <td className="is-editable-col">
                                <input type="number" step="0.01" disabled={!isQuoted} value={cb.material} onChange={e => patchCost('material', e.target.value)} className="qqt-input w-24 text-right bg-white" />
                              </td>
                              <td className="is-editable-col">
                                <input type="number" step="0.01" disabled={!isQuoted} value={cb.process} onChange={e => patchCost('process', e.target.value)} className="qqt-input w-24 text-right bg-white" />
                              </td>
                              <td className="is-editable-col">
                                <input type="number" step="0.01" disabled={!isQuoted} value={cb.quality} onChange={e => patchCost('quality', e.target.value)} className="qqt-input w-24 text-right bg-white" />
                              </td>
                              <td className="is-editable-col">
                                <input type="number" step="0.01" disabled={!isQuoted} value={cb.margin} onChange={e => patchCost('margin', e.target.value)} className="qqt-input w-24 text-right bg-white" />
                              </td>
                              <td className="text-right font-mono font-semibold text-[#0958d9]">
                                {costTotal > 0 ? `¥${costTotal.toFixed(2)}` : '—'}
                              </td>
                              <td className="text-right font-mono">{isQuoted ? `¥${Number(q.priceGross).toFixed(2)}` : '未报'}</td>
                              <td className={`text-right font-mono font-medium ${Number(diffPct) <= 0 ? 'text-[#389e0d]' : 'text-[#cf1322]'}`}>
                                {diffPct !== null ? `${Number(diffPct) > 0 ? '+' : ''}${diffPct}%` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {level2Tab === 'bundle' && (
                <div className="qqt-table-wrap">
                  <table className="qqt-table min-w-[760px]">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">序号</th>
                        <th>供应商 ELS</th>
                        <th>供应商名称</th>
                        <th className="text-center">报价覆盖行数</th>
                        <th className="text-right">打包未税总额(元)</th>
                        <th className="text-right">打包含税总额(元)</th>
                        <th className="text-center">当前授标状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bundleRows.map((b, idx) => (
                        <tr key={b.supplierEls}>
                          <td className="text-center">{idx + 1}</td>
                          <td className="font-mono">{b.supplierEls}</td>
                          <td className="font-medium">{b.supplierName}</td>
                          <td className="text-center">{b.quotedItems} / {b.totalItems}</td>
                          <td className="text-right font-mono">¥{b.bundleNet.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className="text-right font-mono font-semibold text-[#0958d9]">¥{b.bundleGross.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className="text-center"><QqtStatusBadge value={b.awardState || '待定'} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {level1View === 'currentTrend' && (
            <div className="border border-[#e8e8e8] rounded p-5 bg-[#fafcff] space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-semibold text-[13.5px]">
                  本次各供应商含税单价横向对比 · 目标基准线 ¥{Number(curItem?.targetPrice || 0).toFixed(2)}
                </span>
                <span className="text-[12px] text-[#595959]">绿色代表低于等于工程目标价</span>
              </div>
              {curQuotes.some(q => q.quoteStatus === '已报价' && Number(q.priceGross) > 0) ? (
                <QqtHorizontalBarChart
                  unit="¥"
                  data={curQuotes
                    .filter(q => q.quoteStatus === '已报价' && Number(q.priceGross) > 0)
                    .map(q => ({
                      label: `${q.supplierName}（交期 ${q.deliveryDate || '—'}）`,
                      value: Number(q.priceGross),
                      pct: curItem?.targetPrice > 0 ? Number(((Number(q.priceGross) / Number(curItem.targetPrice)) * 100).toFixed(1)) : 100,
                      color: Number(q.priceGross) <= Number(curItem?.targetPrice || Infinity) ? '#52c41a' : '#1890ff',
                    }))}
                />
              ) : (
                <QqtEmpty text="当前物料尚无已提交报价可供横向对比" />
              )}
            </div>
          )}

          {level1View === 'historyTrend' && (
            <div className="border border-[#e8e8e8] rounded p-5 bg-[#fafcff] space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-semibold text-[13.5px]">
                  物料 {curItem?.materialCode}（{curItem?.materialName}）历史生效价(PC)与本次报价走势折线图
                </span>
                <span className="text-[12px] text-[#8c8c8c]">数据源：价格主数据台账 + 工程目标价 + 本次供方实时报价</span>
              </div>
              {historyTrendPoints.length > 0 ? (
                <>
                  <QqtMiniTrendChart points={historyTrendPoints} unit="¥" height={220} />
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
                    {historyTrendPoints.map((pt, i) => (
                      <div key={pt.label + i} className="p-2.5 rounded border border-[#e8e8e8] bg-white">
                        <div className="text-[11.5px] text-[#8c8c8c] truncate">{pt.label}</div>
                        <div className="text-[16px] font-bold font-mono text-[#262626] mt-0.5">¥{pt.value.toFixed(2)}</div>
                        <div className="text-[11px] text-[#595959] truncate">{pt.note}</div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <QqtEmpty text="暂无该物料历史价格或本次报价记录" />
              )}
            </div>
          )}
        </div>
      </div>

      {/* 整供应商重报选择器弹窗 */}
      {requoteSupModal && (
        <QqtDialog
          open={requoteSupModal}
          title={`整供应商重报 · 选择重报目标供应商 (${rfq.rfqNo})`}
          width={520}
          onClose={() => setRequoteSupModal(false)}
          footer={
            <>
              <QqtButton onClick={() => setRequoteSupModal(false)}>取 消</QqtButton>
              <QqtButton tone="primary" onClick={handleConfirmSupplierRequote}>
                确认下发重报 ({pickedRequoteSups.length})
              </QqtButton>
            </>
          }
        >
          <div className="space-y-2.5">
            <div className="text-[12.5px] text-[#595959]">勾选需要重新发起议价报价的供应商，系统将仅重置选中供应商的已报价行状态为【重报价】：</div>
            {allParticipatingSuppliers.map(s => {
              const checked = pickedRequoteSups.includes(s.supplierEls);
              return (
                <label
                  key={s.supplierEls}
                  className={`flex items-center justify-between p-3 rounded border cursor-pointer ${checked ? 'border-[var(--qqt-primary)] bg-[#f0f7ff]' : 'border-[#e8e8e8]'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <QqtCheckbox
                      label={s.supplierName}
                      checked={checked}
                      onChange={v => setPickedRequoteSups(old => (v ? [...old, s.supplierEls] : old.filter(x => x !== s.supplierEls)))}
                    />
                    <div>
                      <div className="font-medium text-[13px]">{s.supplierName}</div>
                      <div className="text-[11.5px] text-[#8c8c8c] font-mono">ELS: {s.supplierEls}</div>
                    </div>
                  </div>
                  <QqtStatusBadge value={s.collabMode || 'SRM协同'} />
                </label>
              );
            })}
          </div>
        </QqtDialog>
      )}

      {/* 悔标路径3选1弹窗 */}
      {regretModal && (
        <QqtDialog
          open={Boolean(regretModal)}
          title={`询价悔标确认向导（${regretModal.scope === 'all' ? '整单悔标' : `按物料悔标 · ${regretModal.codes.join('、')}`}）`}
          width={520}
          onClose={() => setRegretModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setRegretModal(null)}>取 消</QqtButton>
              <QqtButton tone="danger" onClick={handleConfirmRegret}>确认执行悔标</QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <div className="text-[13px] text-[#595959]">请选择悔标后的后续业务处理路径：</div>
            {[
              { val: '不再寻源', desc: '终止目标物料本次寻源，悔标行归档锁定' },
              { val: '重新寻源', desc: '撤销授标并将目标采购申请行退回【需求池-待寻源】重新立项' },
              { val: '重新比价/定价', desc: '保留当前供应商报价，退回【报价中】在大厅重新拆分授标' },
            ].map(opt => (
              <label key={opt.val} className={`flex items-start gap-2.5 p-3 rounded border cursor-pointer ${regretPath === opt.val ? 'border-[var(--qqt-primary)] bg-[#e6f7ff]/50' : 'border-[#e8e8e8]'}`}>
                <input
                  type="radio"
                  name="regretPath"
                  checked={regretPath === opt.val}
                  onChange={() => setRegretPath(opt.val)}
                  className="mt-1"
                />
                <div>
                  <div className="font-semibold text-[13px]">{opt.val}</div>
                  <div className="text-[12px] text-[#8c8c8c]">{opt.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </QqtDialog>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. 采购端：询价管理（BuyerEnquiriesPage）
 *    - 9 状态 Tab、完整 5 步向导、6 大 Tab(36字段头)、围标探测（无双问号）、多供方转 PO
 * ============================================================================ */

const ENQUIRY_STATUS_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '报价中', label: '报价中' },
  { key: '未报价', label: '未报价', match: r => r.status === '未报价' || (r.status === '报价中' && (r.quotes || []).every(q => q.quoteStatus !== '已报价')) },
  { key: '议价中', label: '议价中' },
  { key: '已定价', label: '已定价' },
  { key: '已作废', label: '已作废' },
  { key: '已悔标', label: '已悔标' },
  { key: '已转单', label: '已转单' },
];

export function BuyerEnquiriesPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [mode, setMode] = useState('list'); // 'list' | 'detail' | 'hall' | 'wizard'
  const [activeId, setActiveId] = useState(null);
  const [detailTab, setDetailTab] = useState('basic');
  const [wizardStep, setWizardStep] = useState(0);
  const [draft, setDraft] = useState(null);
  const [supPickerOpen, setSupPickerOpen] = useState(false);
  const [matPickerOpen, setMatPickerOpen] = useState(false);
  const [ladderModalItem, setLadderModalItem] = useState(null);
  const [pwdModalRfq, setPwdModalRfq] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [newOpinion, setNewOpinion] = useState('');
  const [confirmState, setConfirmState] = useState(null);
  const [auditDoc, setAuditDoc] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.enquiries,
    (e, id) => e.id === id || e.rfqNo === id,
    hit => {
      setActiveId(hit.id);
      setMode('detail');
    },
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const currentRfq = useMemo(
    () => state.enquiries.find(e => e.id === activeId),
    [state.enquiries, activeId]
  );

  const openWizard = existing => {
    if (existing) {
      const uniqueSups = [];
      for (const q of existing.quotes || []) {
        if (!uniqueSups.some(s => s.elsAccount === q.supplierEls)) {
          uniqueSups.push({ elsAccount: q.supplierEls, name: q.supplierName, collabMode: q.collabMode });
        }
      }
      setDraft({
        ...structuredClone(existing),
        invitedSuppliers: uniqueSups,
        reqFiles: existing.reqFiles || [
          { id: 1, fileType: 'RoHS 2.0与无卤检测承诺函', stageType: '报价阶段', required: '是', remark: '须加盖公章' },
        ],
        files: existing.files || existing.attachments || [],
      });
    } else {
      const rfqNo = nextDocNo('PE', state.enquiries.map(e => e.rfqNo));
      setDraft({
        id: `PE-${Date.now()}`,
        rfqNo,
        title: '强盛Pro 240W氮化镓桌面充高频变压器与协议IC询比价单',
        rfqType: '生产性物料询价',
        rfqDate: TODAY,
        deadline: '2026-12-15 18:00:00',
        status: '新建',
        currency: '人民币',
        baseCurrency: '人民币',
        resultApproval: '未审批',
        approvalStatus: '无需审批',
        needApproval: '否',
        needResultApproval: '是',
        earlyOpen: '否',
        viewBeforeClose: '否',
        purchaseGroup: orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体采购组',
        purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
        companyCode: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
        factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂',
        scope: '邀请询价',
        publicScope: 'SRM协同门户',
        allowVendorTax: '是',
        allowDelay: '是',
        allocMode: '百分比配额拆分',
        priceValidFrom: TODAY,
        priceValidTo: '2027-06-30',
        priceGenMode: '自动生成',
        quoteBasis: '含税价',
        supplierScope: '合格供应商',
        openPassword: `QST-OPEN-${Math.floor(1000 + Math.random() * 8999)}`,
        taxCode: 'J13',
        taxRate: 13,
        publisher: actor,
        publishTime: '',
        budgetAmount: 180000,
        items: [
          { lineNo: 1, materialCode: 'IC-GAN-0650', materialName: 'GaN氮化镓功率芯片', spec: 'DFN8×8 / 650V 150mΩ', qty: 6000, unit: '颗', reqDate: '2026-12-25', quoteMode: '阶梯报价', ladderTiers: ['1 <= x < 2000', '2000 <= x < 5000', '5000 <= x'], targetPrice: 12.20, factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂' },
        ],
        invitedSuppliers: [
          { elsAccount: '31015852', name: '深圳纳芯微源半导体有限公司', collabMode: 'SRM协同' },
          { elsAccount: '31053101', name: '中山奥海智造电源技术有限公司', collabMode: '不协同' },
        ],
        reqFiles: [
          { id: 1, fileType: 'RoHS 2.0及原厂CoC一致性声明', stageType: '报价阶段', required: '是', remark: '报价必传' },
        ],
        files: [],
        quotes: [],
        collusionLogs: [],
        awardOpinions: [],
      });
    }
    setWizardStep(0);
    setMode('wizard');
  };

  const saveWizardRfq = publishNow => {
    if (!draft.title?.trim() || !draft.items?.length) {
      ctx?.notify?.('请完善询价描述并至少添加 1 行询价物料', 'warn');
      return;
    }
    if (publishNow && draft.scope !== '公开询价' && (!draft.invitedSuppliers || draft.invitedSuppliers.length === 0)) {
      ctx?.notify?.('邀请/定向询价必须至少选择 1 家受邀供应商', 'error');
      setWizardStep(2);
      return;
    }
    if (publishNow && draft.scope !== '公开询价') {
      for (const sup of draft.invitedSuppliers || []) {
        const fr = checkSupplierFrozen(state, sup.elsAccount, '寻源');
        if (!fr.ok) {
          ctx?.notify?.(fr.reason, 'error');
          setWizardStep(2);
          return;
        }
      }
    }

    const builtQuotes = publishNow
      ? (draft.scope === '公开询价' ? [] : draft.invitedSuppliers).flatMap(sup =>
          draft.items.map(it => {
            const isSub = sup.collabMode === '不协同';
            return {
              supplierEls: sup.elsAccount,
              supplierName: sup.name,
              collabMode: sup.collabMode || 'SRM协同',
              materialCode: it.materialCode,
              quoteStatus: isSub ? '待代报价' : '待报价',
              taxCode: draft.taxCode || 'J13',
              taxRate: Number(draft.taxRate ?? 13),
              priceNet: 0,
              priceGross: 0,
              ladderPrices: [],
              splitRatio: 0,
              deliveryDate: it.reqDate,
              minPack: 100,
              minOrder: 500,
              quoteIp: '—',
              deviceFp: isSub ? '代录入' : '—',
              awardState: '待定',
              isSubstitute: isSub,
              costBreakdown: { material: 0, process: 0, quality: 0, margin: 0 },
              attachments: [],
            };
          })
        )
      : draft.quotes || [];

    const saved = {
      ...draft,
      status: publishNow ? '报价中' : '新建',
      approvalStatus: publishNow ? (draft.needApproval === '是' ? '审批通过' : '无需审批') : '未审批',
      publishTime: publishNow ? NOW_STR() : '',
      quotes: builtQuotes,
    };

    commit(prev => {
      const idx = prev.enquiries.findIndex(e => e.id === saved.id);
      if (idx >= 0) prev.enquiries[idx] = saved;
      else prev.enquiries.unshift(saved);
      appendAuditLog(prev, {
        user: actor,
        method: publishNow ? 'POST /srm/enquiry/publish' : 'POST /srm/enquiry/save',
        content: `${publishNow ? '正式发布' : '保存草稿'}询价单 ${saved.rfqNo}（${saved.items.length} 行物料）`,
        docNo: saved.rfqNo,
        actionType: publishNow ? '发布询价' : '保存草稿',
      });
      if (publishNow) {
        for (const sup of draft.invitedSuppliers || []) {
          pushMessage(prev, {
            sender: actor,
            receiverRole: 'supplier',
            supplierEls: sup.elsAccount,
            title: `【新询价邀约】${saved.rfqNo} · ${saved.title}`,
            content: `请于 ${saved.deadline} 前完成报价。`,
            bizType: '询价管理',
            actionType: '发布询价',
            route: 'enquiries',
            docNo: saved.rfqNo,
          });
        }
      }
      return prev;
    });

    setActiveId(saved.id);
    setMode('detail');
    ctx?.notify?.(
      publishNow
        ? `询价单 ${saved.rfqNo} 已正式发布（非协同供应商已自动同步至询价代报价队列）`
        : `询价单 ${saved.rfqNo} 草稿已保存`
    );
  };

  const runCollusionCheck = rfq => {
    const res = detectCollusion(rfq.quotes || []);
    commit(prev => {
      const target = prev.enquiries.find(e => e.id === rfq.id);
      if (target) {
        target.collusionLogs = [
          {
            seq: (target.collusionLogs?.length || 0) + 1,
            supplierName: res.pairLabel,
            result: res.summary,
            time: NOW_STR(),
            by: actor,
          },
          ...(target.collusionLogs || []),
        ];
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/enquiry/collusionCheck',
        content: `询价单 ${rfq.rfqNo} 执行围标探测：${res.hasRisk ? '发现风险预警' : '核验正常'}`,
        docNo: rfq.rfqNo,
        actionType: '围标探测',
      });
      return prev;
    });
    setDetailTab('collusion');
    ctx?.notify?.(res.hasRisk ? `围标探测发现异常风险：${res.summary}` : '围标探测完成：未发现IP/设备/附件/同价串标异常', res.hasRisk ? 'warn' : 'success');
  };

  const handleManualGenPrice = rfq => {
    let count = 0;
    commit(prev => {
      const target = prev.enquiries.find(e => e.id === rfq.id);
      if (!target) return prev;
      for (const it of target.items || []) {
        const winners = (target.quotes || []).filter(q => q.materialCode === it.materialCode && q.awardState === '接受' && Number(q.priceGross) > 0);
        for (const w of winners) {
          const pcNo = nextDocNo('PC', prev.priceRecords.map(p => p.recordNo));
          const tr = Number(w.taxRate ?? target.taxRate ?? 13);
          prev.priceRecords.unshift({
            id: `PC-MAN-${Date.now()}-${count}`,
            recordNo: pcNo,
            recordType: '标准',
            status: '生效',
            approvalStatus: '审批通过',
            supplierEls: w.supplierEls,
            supplierName: w.supplierName,
            purchaseOrg: target.purchaseOrg,
            purchaseGroup: target.purchaseGroup,
            companyCode: target.companyCode,
            factory: it.factory || target.factory,
            materialCode: it.materialCode,
            materialName: it.materialName,
            currency: target.currency || '人民币',
            taxCode: w.taxCode || rateToTaxCode(tr),
            taxRate: tr,
            priceNet: w.priceNet || grossToNet(w.priceGross, tr),
            priceGross: Number(w.priceGross),
            priceUnit: 1,
            minOrderQty: w.minOrder || 100,
            minPackQty: w.minPack || 50,
            leadDays: 7,
            validFrom: target.priceValidFrom || TODAY,
            validTo: target.priceValidTo || '2027-06-30',
            ladderText: w.ladderPrices?.length ? w.ladderPrices.map(v => `¥${Number(v).toFixed(2)}`).join(' / ') : '询价授标手动生成',
            sourceDocNo: target.rfqNo,
            remark: `询价单手动生成价格记录（配额${w.splitRatio || 100}%）`,
            createdBy: actor,
            createdDate: NOW_STR(),
            updatedBy: actor,
            updatedDate: NOW_STR(),
            erpSync: '同步成功',
            erpMsg: 'MANUAL_PC',
          });
          count += 1;
        }
      }
      return prev;
    });
    ctx?.notify?.(count > 0 ? `已成功生成 ${count} 条【生效】价格主数据(PC)` : '未找到已接受的授标报价行，请先进入询价大厅授标', count > 0 ? 'success' : 'warn');
  };

  const handleConvertRfqToPo = rfq => {
    try {
      const createdOrders = dispatch({ type: 'CONVERT_RFQ_TO_PO', rfqId: rfq.id, actor });
      const list = Array.isArray(createdOrders) ? createdOrders : (createdOrders ? [createdOrders] : []);
      if (list.length > 0) {
        commit(prev => {
          const t = prev.enquiries.find(e => e.id === rfq.id);
          if (t) t.status = '已转单';
          return prev;
        });
        ctx?.notify?.(`已按中标供方分组生成 ${list.length} 张采购订单：${list.map(p => `${p.poNo}(${p.supplierName.slice(0, 6)})`).join('、')}`);
        ctx?.navigate?.('purchaseOrders', list[0].id);
      }
    } catch (err) {
      ctx?.notify?.(err.message || '询价转采购订单失败', 'error');
    }
  };

  if (mode === 'hall' && currentRfq) {
    return <EnquiryHallView rfq={currentRfq} onBack={() => setMode('detail')} ctx={ctx} />;
  }

  // 5步新建/编辑向导
  if (mode === 'wizard' && draft) {
    const steps = ['基本信息', '询价行信息', '供应商信息', '附件需求清单', '附件'];
    return (
      <QqtDetailShell
        title={`询价单新建与编辑向导 · ${draft.rfqNo}`}
        status={draft.status}
        copyValue={draft.rfqNo}
        onBack={clearRouteDoc}
        actions={[
          wizardStep > 0 && { label: '上一步', tone: 'default', onClick: () => setWizardStep(s => s - 1) },
          wizardStep < 4 && { label: '下一步', tone: 'primary', onClick: () => setWizardStep(s => s + 1) },
          { label: '保 存', tone: 'default', onClick: () => saveWizardRfq(false) },
          { label: '发 布', tone: 'primary', icon: Send, onClick: () => saveWizardRfq(true) },
        ]}
      >
        <QqtSteps steps={steps} current={wizardStep} onStepClick={setWizardStep} />
        <div className="p-4">
          {wizardStep === 0 && (
            <QqtFormGrid
              editable
              values={draft}
              onChange={(k, v) => {
                setDraft(old => {
                  const next = { ...old, [k]: v };
                  if (k === 'taxCode') next.taxRate = taxCodeToRate(v, old.taxRate);
                  if (k === 'scope') {
                    next.publicScope = v === '公开询价' ? 'SRM门户、企企通采购网' : 'SRM协同门户';
                  }
                  return next;
                });
              }}
              fields={[
                { key: 'rfqNo', label: '询价单号', readOnly: true },
                { key: 'rfqType', label: '询价类型', required: true, type: 'select', options: ['生产性物料询价', '非生产MRO询价', '委外加工询价'] },
                { key: 'title', label: '询价描述', required: true },
                { key: 'companyCode', label: '公司代码', required: true, type: 'select', options: orgOpts.companies.map(o => o.value) },
                { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
                { key: 'purchaseGroup', label: '采购组', type: 'select', options: orgOpts.purchaseGroups.map(o => o.value) },
                { key: 'factory', label: '工厂', type: 'select', options: orgOpts.factories.map(o => o.value) },
                { key: 'scope', label: '询价范围', required: true, type: 'select', options: ['邀请询价', '定向询价', '公开询价'] },
                { key: 'publicScope', label: '公开范围', type: 'select', options: ['SRM协同门户', 'SRM门户、企企通采购网'] },
                { key: 'supplierScope', label: '供应商范围', type: 'select', options: ['合格供应商', '合格供应商,潜在供应商', '全部供应商'] },
                { key: 'deadline', label: '报价截止时间', required: true },
                { key: 'allowDelay', label: '是否允许延期', type: 'switch' },
                { key: 'quoteBasis', label: '报价项', required: true, type: 'select', options: ['含税价', '未税价'] },
                { key: 'allowVendorTax', label: '是否供应商税率', type: 'switch' },
                { key: 'allocMode', label: '分配方式', type: 'select', options: ['百分比配额拆分', '数量拆分'] },
                { key: 'priceValidFrom', label: '价格生效日期', type: 'date' },
                { key: 'priceValidTo', label: '价格失效日期', type: 'date' },
                { key: 'priceGenMode', label: '价格表生成方式', type: 'select', options: ['自动生成', '手动生成'] },
                { key: 'earlyOpen', label: '是否可提前开标', type: 'switch' },
                { key: 'viewBeforeClose', label: '截前可查看报价', type: 'switch' },
                { key: 'openPassword', label: '密封开标密码' },
                { key: 'needApproval', label: '发布需审批', type: 'switch' },
                { key: 'needResultApproval', label: '定标结果需审批', type: 'switch' },
                { key: 'taxCode', label: '税码', required: true, type: 'select', options: TAX_RATE_OPTIONS.map(t => ({ value: t.code, label: t.label })) },
                { key: 'taxRate', label: '税率(%)', type: 'number' },
                { key: 'currency', label: '币别', type: 'select', options: ['人民币', '美元', '欧元', '港币'] },
                { key: 'budgetAmount', label: '预算金额', required: true, type: 'number' },
              ]}
            />
          )}

          {wizardStep === 1 && (
            <QqtEditableLineTable
              title="询价物料行信息"
              rows={draft.items || []}
              rowKey="lineNo"
              editable
              onAddRow={() => setMatPickerOpen(true)}
              addLabel="从物料主数据选入"
              onChangeRow={(idx, k, v) => {
                setDraft(old => ({
                  ...old,
                  items: old.items.map((it, i) => (i === idx ? { ...it, [k]: v } : it)),
                }));
              }}
              onDeleteRow={row => {
                setDraft(old => ({ ...old, items: old.items.filter(i => i.lineNo !== row.lineNo) }));
              }}
              columns={[
                { key: 'lineNo', title: '行号', width: 65, align: 'center' },
                { key: 'materialCode', title: '物料编码', width: 145 },
                { key: 'materialName', title: '物料名称', width: 195 },
                { key: 'qty', title: '询价数量', width: 105, editable: true, editType: 'number', min: 1 },
                { key: 'unit', title: '单位', width: 70, align: 'center' },
                { key: 'reqDate', title: '需求日期', width: 135, editable: true, editType: 'date' },
                { key: 'quoteMode', title: '报价方式', width: 125, editable: true, editType: 'select', options: ['常规报价', '阶梯报价'] },
                {
                  key: 'ladderTiers',
                  title: '阶梯区间配置',
                  width: 215,
                  render: (val, row) =>
                    row.quoteMode === '阶梯报价' ? (
                      <button type="button" onClick={() => setLadderModalItem(row)} className="qqt-link font-mono text-[12px]">
                        {val?.length ? val.join(' | ') : '点击配置阶梯区间'}
                      </button>
                    ) : '—',
                },
                { key: 'targetPrice', title: '目标价', width: 105, editable: true, editType: 'number' },
              ]}
            />
          )}

          {wizardStep === 2 && (
            <div className="space-y-3">
              {draft.scope === '公开询价' ? (
                <div className="p-5 bg-[#f6ffed] border border-[#b7eb8f] rounded text-[#389e0d] text-[13px]">
                  当前询价范围为【公开询价】（公开范围：{draft.publicScope}），发布后供应商可在门户在线报名并提交【寻源资质审查(SQR)】，审核通过后自动解锁报价权限。
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <QqtButton tone="primary" icon={Plus} onClick={() => setSupPickerOpen(true)}>添加受邀供应商</QqtButton>
                    <span className="text-[12px] text-[#8c8c8c]">选入协同方式为【不协同】的供方，发布后自动派生至【询价代报价】待办；已冻结/黑名单供方禁止邀约</span>
                  </div>
                  <QqtDataTable
                    caption="受邀供应商列表"
                    selectable={false}
                    hidePagination
                    rows={draft.invitedSuppliers || []}
                    rowKey="elsAccount"
                    columns={[
                      { key: 'elsAccount', title: '对方ELS账号', width: 140 },
                      { key: 'name', title: '供应商名称', width: 260 },
                      { key: 'collabMode', title: '供应商协同方式', width: 140, render: v => <QqtStatusBadge value={v} /> },
                    ]}
                    rowActions={row => [
                      {
                        label: '移除',
                        danger: true,
                        onClick: () => setDraft(old => ({ ...old, invitedSuppliers: old.invitedSuppliers.filter(s => s.elsAccount !== row.elsAccount) })),
                      },
                    ]}
                  />
                </>
              )}
            </div>
          )}

          {wizardStep === 3 && (
            <QqtEditableLineTable
              title="供方报价必传附件需求清单"
              rows={draft.reqFiles || []}
              rowKey="id"
              editable
              addLabel="新增附件要求"
              onAddRow={() => {
                setDraft(old => ({
                  ...old,
                  reqFiles: [
                    ...(old.reqFiles || []),
                    { id: Date.now(), fileType: '原厂授权/品质检测报告', stageType: '报价阶段', required: '是', remark: '' },
                  ],
                }));
              }}
              onChangeRow={(idx, k, v) => {
                setDraft(old => ({
                  ...old,
                  reqFiles: (old.reqFiles || []).map((rf, i) => (i === idx ? { ...rf, [k]: v } : rf)),
                }));
              }}
              onDeleteRow={row => {
                setDraft(old => ({ ...old, reqFiles: (old.reqFiles || []).filter(rf => rf.id !== row.id) }));
              }}
              columns={[
                { key: 'fileType', title: '文件类型', width: 250, editable: true },
                { key: 'stageType', title: '阶段类型', width: 150, editable: true, editType: 'select', options: ['报名阶段', '报价阶段', '议价阶段'] },
                { key: 'required', title: '是否必填', width: 100, align: 'center', editable: true, editType: 'select', options: ['是', '否'] },
                { key: 'remark', title: '备注说明', width: 260, editable: true },
              ]}
            />
          )}

          {wizardStep === 4 && (
            <QqtAttachmentPanel
              files={draft.files || []}
              editable
              docNo={draft.rfqNo}
              bizType="询价文件"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => setDraft(old => ({ ...old, files: [...(old.files || []), entry] }))}
              onDelete={(_, idx) => setDraft(old => ({ ...old, files: (old.files || []).filter((__, i) => i !== idx) }))}
            />
          )}
        </div>

        {supPickerOpen && (
          <PickerModal
            open={supPickerOpen}
            title="选择受邀报价供应商"
            rows={state.suppliers.filter(s => s.stage !== '淘汰供应商' && s.stage !== '黑名单')}
            rowKey="elsAccount"
            columns={[
              { key: 'elsAccount', title: 'ELS账号', width: 120 },
              { key: 'name', title: '供应商名称', width: 240 },
              { key: 'stage', title: '生命周期阶段', width: 120 },
              { key: 'collabMode', title: '协同方式', width: 110 },
              {
                key: 'freezeFlag',
                title: '寻源权限',
                width: 110,
                render: (_, s) => {
                  const fr = checkSupplierFrozen(state, s.elsAccount, '寻源');
                  return <QqtStatusBadge value={fr.ok ? '正常' : '已冻结'} />;
                },
              },
            ]}
            onClose={() => setSupPickerOpen(false)}
            onConfirm={picked => {
              const blocked = [];
              const accepted = [];
              for (const p of picked) {
                const fr = checkSupplierFrozen(state, p.elsAccount, '寻源');
                if (!fr.ok) blocked.push(p.name);
                else accepted.push(p);
              }
              if (blocked.length) {
                ctx?.notify?.(`已自动拦截冻结状态供应商：${blocked.join('、')}`, 'warn');
              }
              if (accepted.length) {
                setDraft(old => {
                  const map = new Map((old.invitedSuppliers || []).map(s => [s.elsAccount, s]));
                  accepted.forEach(p => map.set(p.elsAccount, { elsAccount: p.elsAccount, name: p.name, collabMode: p.collabMode }));
                  return { ...old, invitedSuppliers: Array.from(map.values()) };
                });
              }
            }}
          />
        )}

        {matPickerOpen && (
          <PickerModal
            open={matPickerOpen}
            title="选择询价物料"
            rows={state.materials.filter(m => m.groupDeleted !== '是')}
            rowKey="id"
            columns={[
              { key: 'code', title: '物料编码', width: 145 },
              { key: 'name', title: '物料名称', width: 210 },
              { key: 'spec', title: '规格型号', width: 220 },
              { key: 'unit', title: '单位', width: 70 },
            ]}
            onClose={() => setMatPickerOpen(false)}
            onConfirm={picked => {
              setDraft(old => {
                let ln = old.items.length;
                const added = picked.map(m => ({
                  lineNo: ++ln,
                  materialCode: m.code,
                  materialName: m.name,
                  spec: m.spec,
                  qty: 2000,
                  unit: m.unit,
                  reqDate: '2026-12-26',
                  quoteMode: '常规报价',
                  ladderTiers: [],
                  targetPrice: 20,
                  factory: old.factory,
                }));
                return { ...old, items: [...old.items, ...added] };
              });
            }}
          />
        )}

        {ladderModalItem && (
          <LadderPricingModal
            open={Boolean(ladderModalItem)}
            onClose={() => setLadderModalItem(null)}
            mode="config"
            item={ladderModalItem}
            ctx={ctx}
            onSave={tiers => {
              setDraft(old => ({
                ...old,
                items: old.items.map(it => (it.lineNo === ladderModalItem.lineNo ? { ...it, ladderTiers: tiers } : it)),
              }));
              ctx?.notify?.(`已保存物料 ${ladderModalItem.materialCode} 的 ${tiers.length} 级阶梯报价区间`);
            }}
          />
        )}
      </QqtDetailShell>
    );
  }

  // 6大Tab详情页（严格保留 36 字段头信息）
  if (mode === 'detail' && currentRfq) {
    const rfq = currentRfq;
    const basic36Fields = [
      { key: 'rfqNo', label: '询价单号' },
      { key: 'rfqType', label: '询价类型', required: true },
      { key: 'title', label: '询价描述' },
      { key: 'companyCode', label: '公司代码', required: true },
      { key: 'purchaseOrg', label: '采购组织', required: true },
      { key: 'factory', label: '工厂' },
      { key: 'scope', label: '询价范围', required: true },
      { key: 'deadline', label: '报价截止时间', required: true },
      { key: 'publicScope', label: '公开范围' },
      { key: 'allowVendorTax', label: '是否供应商税率' },
      { key: 'allowDelay', label: '是否允许延期' },
      { key: 'allocMode', label: '分配方式' },
      { key: 'priceValidFrom', label: '价格生效日期' },
      { key: 'priceValidTo', label: '价格失效日期' },
      { key: 'priceGenMode', label: '价格表生成方式' },
      { key: 'quoteBasis', label: '报价项', required: true },
      { key: 'supplierScope', label: '供应商范围' },
      { key: 'rfqDate', label: '询价日期' },
      { key: 'matRequired', label: '物料编号必填', value: '是' },
      { key: 'allowNewVendor', label: '是否允许发布新供应商', value: rfq.scope === '公开询价' ? '是' : '否' },
      { key: 'minParticipant', label: '参与数量', value: new Set((rfq.quotes || []).map(q => q.supplierEls)).size },
      { key: 'earlyOpen', label: '是否可提前开标', value: rfq.earlyOpen || '否' },
      { key: 'viewBeforeClose', label: '报价截前可查看价格', value: rfq.viewBeforeClose === '是' ? '是' : '否（密封比价）' },
      { key: 'openPasswordMask', label: '开标密码', value: '••••••••（点击顶栏查看）' },
      { key: 'taxCode', label: '税码', required: true },
      { key: 'taxRate', label: '税率(%)' },
      { key: 'publisher', label: '发布人' },
      { key: 'baseCurrency', label: '本位币' },
      { key: 'currency', label: '币别', required: true },
      { key: 'publishTime', label: '发布时间', value: rfq.publishTime || '未发布' },
      { key: 'needApproval', label: '是否需要审批', value: rfq.needApproval || (rfq.approvalStatus === '无需审批' ? '否' : '是') },
      { key: 'needResultApproval', label: '是否需要结果审批', value: rfq.needResultApproval || '是' },
      { key: 'resultApproval', label: '结果审批状态' },
      { key: 'approvalStatus', label: '审批状态' },
      { key: 'buyerOwner', label: '采购负责人', value: rfq.publisher },
      { key: 'budgetAmount', label: '预算金额', required: true, precision: 2 },
    ];

    const expandedLines = (rfq.quotes?.length
      ? rfq.quotes.map((q, idx) => {
          const it = rfq.items.find(i => i.materialCode === q.materialCode) || rfq.items[0] || {};
          return {
            rowId: `${q.supplierEls}_${q.materialCode}_${idx}`,
            lineNo: it.lineNo || 1,
            supplierEls: q.supplierEls,
            supplierName: q.supplierName,
            collabMode: q.collabMode,
            quoteStatus: q.quoteStatus,
            approvalStatus: rfq.approvalStatus,
            factory: it.factory || rfq.factory,
            materialCode: it.materialCode,
            spec: `${it.materialName} (${it.spec || ''})`,
            qty: it.qty,
            unit: it.unit,
            reqDate: it.reqDate,
            quoteMode: it.quoteMode,
            ladderTiers: it.ladderTiers,
            targetPrice: it.targetPrice,
            itemRef: it,
          };
        })
      : (rfq.items || []).map(it => ({
          rowId: `ITEM_${it.lineNo}`,
          lineNo: it.lineNo,
          supplierEls: '公开招募中',
          supplierName: '面向门户公开报名供方',
          collabMode: 'SRM协同',
          quoteStatus: rfq.status,
          approvalStatus: rfq.approvalStatus,
          factory: it.factory || rfq.factory,
          materialCode: it.materialCode,
          spec: `${it.materialName} (${it.spec || ''})`,
          qty: it.qty,
          unit: it.unit,
          reqDate: it.reqDate,
          quoteMode: it.quoteMode,
          ladderTiers: it.ladderTiers,
          targetPrice: it.targetPrice,
          itemRef: it,
        })));

    const reqFileRows = rfq.reqFiles || [];
    const allFiles = [
      ...(rfq.files || []),
      ...(rfq.quotes || []).flatMap(q => (q.attachments || []).map(a => ({ ...a, remark: a.remark || `${q.supplierName} 报价附件` }))),
    ];

    return (
      <>
        <QqtDetailShell
          title={`询价单详情 · ${rfq.rfqNo}`}
          subtitle={rfq.title}
          status={rfq.status}
          copyValue={rfq.rfqNo}
          onBack={clearRouteDoc}
          actions={[
            rfq.status === '新建' && { label: '编 辑', tone: 'default', onClick: () => openWizard(rfq) },
            {
              label: '询价大厅',
              tone: 'primary',
              icon: Award,
              disabled: rfq.status === '新建',
              onClick: () => setMode('hall'),
            },
            {
              label: '围标探测',
              tone: 'default',
              icon: ShieldAlert,
              onClick: () => runCollusionCheck(rfq),
            },
            {
              label: '查看开标密码',
              tone: 'default',
              icon: KeyRound,
              onClick: () => setPwdModalRfq(rfq),
            },
            rfq.status === '已定价' && {
              label: '生成价格记录',
              tone: 'default',
              onClick: () => handleManualGenPrice(rfq),
            },
            (rfq.status === '已定价' || rfq.status === '已转单') && {
              label: '转采购订单',
              tone: 'primary',
              onClick: () => handleConvertRfqToPo(rfq),
            },
            { label: '操作日志', tone: 'default', icon: History, onClick: () => setAuditDoc(rfq) },
            { label: '单据联查', tone: 'default', onClick: () => ctx?.openDocTrace?.(rfq.rfqNo) },
          ]}
        >
          <QqtTabs
            tabs={[
              { key: 'basic', label: '基本信息' },
              { key: 'lines', label: '询价行信息', badge: expandedLines.length },
              { key: 'reqFiles', label: '附件需求清单', badge: reqFileRows.length },
              { key: 'files', label: '附件', badge: allFiles.length },
              { key: 'opinions', label: '授标意见', badge: rfq.awardOpinions?.length || 0 },
              { key: 'collusion', label: '围标探测记录', badge: rfq.collusionLogs?.length || 0 },
            ]}
            active={detailTab}
            onChange={setDetailTab}
          />

          <div className="p-4">
            {detailTab === 'basic' && (
              <QqtFormGrid fields={basic36Fields} values={rfq} editable={false} onElsClick={ctx?.onElsClick} />
            )}

            {detailTab === 'lines' && (
              <QqtDataTable
                caption="询价行信息"
                selectable={false}
                hidePagination
                rows={expandedLines}
                rowKey="rowId"
                onElsClick={ctx?.onElsClick}
                columns={[
                  { key: 'lineNo', title: '行号', width: 65, align: 'center' },
                  { key: 'supplierEls', title: '对方ELS账号', width: 120, isEls: true },
                  { key: 'supplierName', title: '供应商名称', width: 215 },
                  { key: 'collabMode', title: '协同方式', width: 105 },
                  { key: 'quoteStatus', title: '行状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'approvalStatus', title: '审批状态', width: 100 },
                  { key: 'factory', title: '工厂', width: 185 },
                  { key: 'materialCode', title: '物料编码', width: 145 },
                  { key: 'spec', title: '物料描述', width: 245 },
                  { key: 'qty', title: '询价数量', width: 95, type: 'number' },
                  { key: 'unit', title: '单位', width: 65, align: 'center' },
                  { key: 'reqDate', title: '需求日期', width: 115 },
                  { key: 'quoteMode', title: '报价方式', width: 105 },
                  {
                    key: 'ladderTiers',
                    title: '阶梯报价区间',
                    width: 210,
                    render: (val, r) =>
                      r.quoteMode === '阶梯报价' ? (
                        <button type="button" onClick={() => setLadderModalItem({ ...r.itemRef, readOnlyView: true })} className="qqt-link font-mono text-[12px]">
                          {val?.join(' ; ') || '查看阶梯设置'}
                        </button>
                      ) : '—',
                  },
                  { key: 'targetPrice', title: '目标价', width: 100, type: 'number', precision: 2 },
                ]}
              />
            )}

            {detailTab === 'reqFiles' && (
              <QqtDataTable
                caption="附件需求清单"
                selectable={false}
                hidePagination
                rows={reqFileRows}
                rowKey="id"
                columns={[
                  { key: 'fileType', title: '文件类型', width: 260 },
                  { key: 'stageType', title: '阶段类型', width: 140 },
                  { key: 'required', title: '是否必填', width: 100, align: 'center' },
                  { key: 'remark', title: '备注', width: 280 },
                ]}
              />
            )}

            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={allFiles}
                editable={rfq.status === '新建' || rfq.status === '报价中'}
                docNo={rfq.rfqNo}
                bizType="询价附件"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  commit(prev => {
                    const t = prev.enquiries.find(e => e.id === rfq.id);
                    if (t) t.files = [...(t.files || []), entry];
                    return prev;
                  });
                }}
              />
            )}

            {detailTab === 'opinions' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newOpinion}
                    onChange={e => setNewOpinion(e.target.value)}
                    placeholder="录入定标/授标评审意见（如双货源配额比例依据）..."
                    className="qqt-input flex-1"
                  />
                  <QqtButton
                    tone="primary"
                    onClick={() => {
                      if (!newOpinion.trim()) return;
                      commit(prev => {
                        const t = prev.enquiries.find(e => e.id === rfq.id);
                        if (t) {
                          t.awardOpinions = t.awardOpinions || [];
                          t.awardOpinions.push({
                            seq: t.awardOpinions.length + 1,
                            opinion: newOpinion.trim(),
                            lineItem: '全部行',
                            time: NOW_STR(),
                            by: actor,
                          });
                        }
                        return prev;
                      });
                      setNewOpinion('');
                      ctx?.notify?.('授标评审意见已记录');
                    }}
                  >
                    添加授标意见
                  </QqtButton>
                </div>
                <QqtDataTable
                  caption="授标意见"
                  selectable={false}
                  hidePagination
                  rows={rfq.awardOpinions || []}
                  rowKey="seq"
                  columns={[
                    { key: 'opinion', title: '授标意见', width: 420 },
                    { key: 'lineItem', title: '行项目', width: 120 },
                    { key: 'time', title: '创建时间', width: 165 },
                    { key: 'by', title: '创建人', width: 145 },
                  ]}
                />
              </div>
            )}

            {detailTab === 'collusion' && (
              <div className="space-y-2.5">
                <div className="px-3 py-2 bg-[#f0f5ff] border border-[#adc6ff] rounded text-[12px] text-[#1d39c4] flex items-center justify-between flex-wrap gap-2">
                  <span>围标探测引擎：自动比对各报价供应商出口IP、终端指纹、同名附件特征及同料号同价异常。</span>
                  <QqtButton tone="primary" icon={ShieldAlert} onClick={() => runCollusionCheck(rfq)}>立即重新探测</QqtButton>
                </div>
                <QqtDataTable
                  caption="围标探测记录"
                  selectable={false}
                  hidePagination
                  rows={rfq.collusionLogs || []}
                  rowKey="seq"
                  columns={[
                    { key: 'supplierName', title: '比对供应商组合', width: 240 },
                    { key: 'result', title: '围标探测结果', width: 450 },
                    { key: 'time', title: '探测时间', width: 165 },
                    { key: 'by', title: '探测操作人', width: 140 },
                  ]}
                />
              </div>
            )}
          </div>

          {ladderModalItem && (
            <LadderPricingModal
              open={Boolean(ladderModalItem)}
              onClose={() => setLadderModalItem(null)}
              mode="config"
              readOnly
              item={ladderModalItem}
              ctx={ctx}
            />
          )}

          {pwdModalRfq && (
            <QqtDialog
              open={Boolean(pwdModalRfq)}
              title={`查看密封开标密码 · ${pwdModalRfq.rfqNo}`}
              width={460}
              onClose={() => setPwdModalRfq(null)}
              footer={<QqtButton tone="primary" onClick={() => setPwdModalRfq(null)}>确 定</QqtButton>}
            >
              <div className="space-y-3 text-[13px]">
                <div className="p-4 rounded bg-[#f6ffed] border border-[#b7eb8f] text-center">
                  <div className="text-[12px] text-[#595959]">本单动态密封开标口令（已记入安全审计日志）</div>
                  <div className="text-[22px] font-bold font-mono text-[#389e0d] tracking-wider mt-1">
                    {pwdModalRfq.openPassword || 'QST-OPEN-8829'}
                  </div>
                </div>
                <div className="text-[12px] text-[#8c8c8c]">
                  安全说明：开启密封报价后，在报价截止时间（{pwdModalRfq.deadline}）前任何采购人员无法提前窥探供方报价明细。
                </div>
              </div>
            </QqtDialog>
          )}
        </QqtDetailShell>

        {auditDoc && (
          <QqtAuditLogModal
            open={Boolean(auditDoc)}
            onClose={() => setAuditDoc(null)}
            docNo={auditDoc.rfqNo}
            logs={[
              ...(state.docAuditLogs?.[auditDoc.rfqNo] || []),
              ...(state.auditLogs || []).filter(l => String(l.content || '').includes(auditDoc.rfqNo)),
            ]}
          />
        )}
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchaseEnquiryList"
        caption="询价管理列表"
        rows={state.enquiries}
        statusField="status"
        statusTabs={ENQUIRY_STATUS_TABS}
        queryFields={[
          { key: 'rfqNo', label: '询价单号', placeholder: '请输入询价单号', keys: ['rfqNo'] },
          { key: 'title', label: '询价描述', placeholder: '请输入询价描述', keys: ['title'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: () => openWizard(null) },
          { label: '报价历史', icon: History, onClick: () => setHistoryOpen(true) },
          {
            label: '更多',
            dropdownItems: [
              { label: '导出询价单列表', onClick: () => exportCsv('强盛科技_询价单列表') },
            ],
          },
        ]}
        columns={[
          { key: 'rfqNo', title: '询价单号', width: 155, onClick: r => { setActiveId(r.id); setMode('detail'); } },
          { key: 'title', title: '询价描述', width: 265 },
          { key: 'rfqDate', title: '询价日期', width: 115 },
          { key: 'deadline', title: '报价截止时间', width: 160 },
          { key: 'status', title: '询价单状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'currency', title: '币别', width: 85 },
          { key: 'resultApproval', title: '结果审批状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'approvalStatus', title: '审批状态', width: 105 },
          { key: 'purchaseGroup', title: '采购组', width: 170 },
          { key: 'purchaseOrg', title: '采购组织', width: 185 },
          { key: 'companyCode', title: '公司代码', width: 195 },
          { key: 'publisher', title: '创建人', width: 135 },
        ]}
        actionWidth={205}
        rowActions={row => {
          const isNew = row.status === '新建';
          const isVoid = row.status === '已作废';
          return [
            {
              label: '沟通',
              disabled: isNew || isVoid,
              reason: isNew ? '新建未发布单据不可发起在线沟通' : '',
              onClick: () => ctx?.openImChat?.({
                bizNo: row.rfqNo,
                company: row.quotes?.[0]?.supplierName || '询价供应商组',
                name: row.quotes?.[0]?.supplierName || row.title,
              }),
            },
            { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
            { label: '编辑', disabled: !isNew, reason: '仅新建状态允许编辑', onClick: () => openWizard(row) },
            {
              label: '更多',
              items: [
                { label: '进入询价大厅', disabled: isNew, onClick: () => { setActiveId(row.id); setMode('hall'); } },
                {
                  label: '发起议价',
                  disabled: !['报价中', '未报价'].includes(row.status),
                  onClick: () => {
                    commit(prev => {
                      const t = prev.enquiries.find(e => e.id === row.id);
                      if (t) t.status = '议价中';
                      return prev;
                    });
                    ctx?.notify?.(`询价单 ${row.rfqNo} 已切换至【议价中】`);
                  },
                },
                {
                  label: '作废',
                  danger: true,
                  disabled: !['报价中', '未报价'].includes(row.status),
                  onClick: () => setConfirmState({
                    title: '确认作废询价单',
                    message: `确定要作废询价单 ${row.rfqNo} 吗？`,
                    tone: 'danger',
                    requireReason: true,
                    onConfirm: reason => {
                      commit(prev => {
                        const t = prev.enquiries.find(e => e.id === row.id);
                        if (t) t.status = '已作废';
                        appendAuditLog(prev, { user: actor, method: 'POST /srm/enquiry/void', content: `作废询价单 ${row.rfqNo}：${reason}`, docNo: row.rfqNo, actionType: '作废询价' });
                        return prev;
                      });
                      ctx?.notify?.(`询价单 ${row.rfqNo} 已作废`);
                    },
                  }),
                },
                {
                  label: '删除',
                  danger: true,
                  disabled: !isNew,
                  onClick: () => setConfirmState({
                    title: '确认删除草稿询价单',
                    message: `确定要永久删除草稿 ${row.rfqNo} 吗？`,
                    tone: 'danger',
                    onConfirm: () => {
                      commit(prev => {
                        prev.enquiries = prev.enquiries.filter(e => e.id !== row.id);
                        return prev;
                      });
                      ctx?.notify?.(`已删除草稿询价单 ${row.rfqNo}`);
                    },
                  }),
                },
              ],
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        tone={confirmState?.tone || 'danger'}
        requireReason={Boolean(confirmState?.requireReason)}
        onClose={() => setConfirmState(null)}
        onConfirm={reason => confirmState?.onConfirm?.(reason)}
      />

      {historyOpen && (
        <QqtDialog open={historyOpen} title="物料历次询报价归档检索" width={880} onClose={() => setHistoryOpen(false)}>
          <QqtDataTable
            caption="报价历史记录"
            selectable={false}
            hidePagination
            rows={state.enquiries.flatMap(e =>
              (e.quotes || []).filter(q => q.quoteStatus === '已报价' && Number(q.priceGross) > 0).map((q, idx) => ({
                id: `${e.id}_${idx}`,
                rfqNo: e.rfqNo,
                rfqDate: e.rfqDate,
                materialCode: q.materialCode,
                supplierName: q.supplierName,
                priceGross: q.priceGross,
                awardState: q.awardState,
              }))
            )}
            columns={[
              { key: 'rfqNo', title: '询价单号', width: 150 },
              { key: 'rfqDate', title: '询价日期', width: 115 },
              { key: 'materialCode', title: '物料编码', width: 150 },
              { key: 'supplierName', title: '报价供应商', width: 230 },
              { key: 'priceGross', title: '含税报价(元)', width: 120, type: 'number', precision: 4 },
              { key: 'awardState', title: '定标结果', width: 100, render: v => <QqtStatusBadge value={v} /> },
            ]}
          />
        </QqtDialog>
      )}
    </>
  );
}

/* ============================================================================
 * 3. 询价代报价（EnquirySubstitutePage）
 *    - 保留亮点：自动筛选 isSubstitute===true，第1步19字段灰底只读防篡改
 *    - 修复 P0-DS10：支持保存草稿、阶梯报价弹窗、真实附件上传持久化
 * ============================================================================ */

export function EnquirySubstitutePage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  const [activeTask, setActiveTask] = useState(null); // { rfqId, supplierEls, supplierName }
  const [step, setStep] = useState(0);
  const [lineDrafts, setLineDrafts] = useState({});
  const [subAttachments, setSubAttachments] = useState([]);
  const [ladderEditItem, setLadderEditItem] = useState(null);

  const substituteTasks = useMemo(() => {
    const map = new Map();
    for (const rfq of state.enquiries) {
      for (const q of rfq.quotes || []) {
        if (q.isSubstitute === true) {
          const key = `${rfq.id}__${q.supplierEls}`;
          if (!map.has(key)) {
            map.set(key, {
              taskKey: key,
              rfqId: rfq.id,
              templateName: '标准询价模板',
              rfqNo: rfq.rfqNo,
              title: rfq.title,
              supplierEls: q.supplierEls,
              supplierName: q.supplierName,
              deadline: rfq.deadline,
              status: rfq.status,
              quoteStatus: q.quoteStatus,
              purchaseGroup: rfq.purchaseGroup,
              purchaseOrg: rfq.purchaseOrg,
              companyCode: rfq.companyCode,
            });
          }
        }
      }
    }
    return Array.from(map.values());
  }, [state.enquiries]);

  const openSubstituteWizard = task => {
    const rfq = state.enquiries.find(e => e.id === task.rfqId);
    const init = {};
    let existingFiles = [];
    for (const q of (rfq?.quotes || []).filter(x => x.supplierEls === task.supplierEls && x.isSubstitute)) {
      const it = rfq.items.find(i => i.materialCode === q.materialCode);
      init[q.materialCode] = {
        priceGross: q.priceGross > 0 ? q.priceGross : '',
        taxRate: Number(q.taxRate ?? rfq.taxRate ?? 13),
        deliveryDate: q.deliveryDate || it?.reqDate || TODAY,
        minPack: q.minPack || 50,
        minOrder: q.minOrder || 500,
        ladderPrices: q.ladderPrices?.length ? [...q.ladderPrices] : [],
      };
      if (q.attachments?.length) existingFiles = q.attachments;
    }
    setLineDrafts(init);
    setSubAttachments(existingFiles);
    setStep(0);
    setActiveTask(task);
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    substituteTasks,
    (t, id) => t.taskKey === id || t.rfqId === id || t.rfqNo === id,
    hit => openSubstituteWizard(hit),
    () => setActiveTask(null)
  );

  if (activeTask) {
    const rfq = state.enquiries.find(e => e.id === activeTask.rfqId);
    if (!rfq) return null;
    const subQuotes = (rfq.quotes || []).filter(q => q.supplierEls === activeTask.supplierEls && q.isSubstitute);
    const canSubmit = ['报价中', '议价中'].includes(rfq.status);

    const readonly19Fields = [
      { key: 'rfqNo', label: '询价单号' },
      { key: 'rfqType', label: '询价类型', required: true },
      { key: 'title', label: '询价描述' },
      { key: 'companyCode', label: '公司代码', required: true },
      { key: 'purchaseOrg', label: '采购组织', required: true },
      { key: 'scope', label: '询价范围', required: true },
      { key: 'deadline', label: '报价截止时间', required: true },
      { key: 'quoteBasis', label: '报价项', required: true },
      { key: 'rfqDate', label: '询价日期' },
      { key: 'taxCode', label: '税码', required: true },
      { key: 'taxRate', label: '税率(%)' },
      { key: 'baseCurrency', label: '本位币' },
      { key: 'currency', label: '币别', required: true },
      { key: 'publisher', label: '采购负责人' },
      { key: 'regDeadline', label: '报名截止时间', value: rfq.deadline },
      { key: 'quaCheck', label: '资格审查', value: '无需审查（合格名录）' },
      { key: 'status', label: '询价单状态' },
      { key: 'remark', label: '备注', value: `代报价目标非协同供方：${activeTask.supplierName}` },
      { key: 'supQualReq', label: '供应商资格要求', value: '须附线下纸质盖章报价单扫描件备查' },
    ];

    const submitSubQuote = isFinal => {
      const updates = Object.entries(lineDrafts).map(([materialCode, v]) => {
        const it = rfq.items.find(i => i.materialCode === materialCode);
        let pg = Number(v.priceGross) || 0;
        if (it?.quoteMode === '阶梯报价' && v.ladderPrices?.length && pg <= 0) {
          pg = matchLadderPriceByQty(it.ladderTiers, v.ladderPrices, it.qty).priceGross;
        }
        return {
          materialCode,
          priceGross: pg,
          taxRate: Number(v.taxRate ?? rfq.taxRate ?? 13),
          taxCode: rateToTaxCode(v.taxRate ?? rfq.taxRate ?? 13),
          deliveryDate: v.deliveryDate,
          minPack: Number(v.minPack) || 50,
          minOrder: Number(v.minOrder) || 500,
          ladderPrices: v.ladderPrices || [],
        };
      });
      if (isFinal && updates.some(u => u.priceGross <= 0)) {
        ctx?.notify?.('请完整填写大于 0 的线下含税报价单价', 'warn');
        setStep(1);
        return;
      }
      try {
        dispatch({
          type: 'SUBMIT_SUPPLIER_QUOTE',
          rfqId: rfq.id,
          supplierEls: activeTask.supplierEls,
          updates,
          isDraft: !isFinal,
          isSubstitute: true,
          attachments: subAttachments,
          actor,
        });
        ctx?.notify?.(
          isFinal
            ? `已代【${activeTask.supplierName}】正式提交报价，数据已实时进入采购端询价大厅`
            : `已保存【${activeTask.supplierName}】代报价草稿（可随时继续编辑）`
        );
        if (isFinal) clearRouteDoc();
      } catch (err) {
        ctx?.notify?.(err.message || '代报价提交失败', 'error');
      }
    };

    return (
      <QqtDetailShell
        title={`编辑询价代报价 · ${rfq.rfqNo}`}
        subtitle={`非协同供方：${activeTask.supplierName}`}
        status={rfq.status}
        copyValue={rfq.rfqNo}
        onBack={clearRouteDoc}
        actions={[
          step > 0 && { label: '上一步', tone: 'default', onClick: () => setStep(s => s - 1) },
          step < 3 && { label: '下一步', tone: 'primary', onClick: () => setStep(s => s + 1) },
          { label: '保存草稿', tone: 'default', disabled: !canSubmit, onClick: () => submitSubQuote(false) },
          { label: '正式提交代报价', tone: 'primary', icon: Send, disabled: !canSubmit, onClick: () => submitSubQuote(true) },
        ]}
      >
        <QqtSteps
          steps={['基本信息（只读锁定）', '询价行信息（代录报价）', '附件需求清单', '线下扫描附件']}
          current={step}
          onStepClick={setStep}
        />

        <div className="p-4">
          {step === 0 && (
            <div className="space-y-2.5">
              <div className="px-3 py-2 bg-[#f5f5f5] border border-[#d9d9d9] rounded text-[12px] text-[#595959] flex items-center gap-2">
                <Lock size={14} className="text-[#8c8c8c]" />
                <span>防篡改保护：代报价第 1 步全部询价条款字段均灰底只读锁定，代录人员仅可在第 2 步录入供方线下报价。</span>
              </div>
              <div className="bg-[#f5f5f5] p-2 rounded border border-[#e8e8e8] opacity-95">
                <QqtFormGrid fields={readonly19Fields} values={rfq} editable={false} />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-2.5">
              <div className="px-3 py-2 bg-[#e6f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
                请核对【{activeTask.supplierName}】线下盖章报价函，录入含税单价与承诺交期（阶梯报价物料可点击右侧【阶梯报价】录入分段价）：
              </div>
              <div className="qqt-table-wrap">
                <table className="qqt-table min-w-[980px]">
                  <thead>
                    <tr>
                      <th className="w-12 text-center">行号</th>
                      <th>物料编码</th>
                      <th>物料名称 / 规格</th>
                      <th className="text-right">询价数量</th>
                      <th className="w-24 text-center">报价方式</th>
                      <th className="is-editable-col w-36 text-right">✎ 线下含税单价</th>
                      <th className="w-24 text-center">税率</th>
                      <th className="text-right">折算未税价</th>
                      <th className="is-editable-col w-36">✎ 承诺交期</th>
                      <th className="is-editable-col w-24 text-right">✎ 最小包装</th>
                      <th className="w-24 text-center">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subQuotes.map((q, idx) => {
                      const it = rfq.items.find(i => i.materialCode === q.materialCode) || {};
                      const d = lineDrafts[q.materialCode] || { priceGross: q.priceGross, taxRate: rfq.taxRate || 13, deliveryDate: q.deliveryDate, minPack: 50, ladderPrices: [] };
                      const rate = Number(d.taxRate ?? rfq.taxRate ?? 13);
                      const net = grossToNet(d.priceGross, rate);
                      return (
                        <tr key={q.materialCode}>
                          <td className="text-center">{it.lineNo || idx + 1}</td>
                          <td className="font-mono font-semibold">{q.materialCode}</td>
                          <td>{it.materialName} <span className="text-[#8c8c8c] text-[11.5px]">{it.spec}</span></td>
                          <td className="text-right">{it.qty} {it.unit}</td>
                          <td className="text-center"><QqtStatusBadge value={it.quoteMode || '常规报价'} /></td>
                          <td className="is-editable-col">
                            <input
                              type="number"
                              step="0.01"
                              disabled={!canSubmit}
                              value={d.priceGross}
                              placeholder="请输入单价"
                              onChange={e => setLineDrafts(old => ({ ...old, [q.materialCode]: { ...d, priceGross: e.target.value } }))}
                              className="qqt-input w-28 text-right bg-white"
                            />
                          </td>
                          <td className="text-center">{rate}%</td>
                          <td className="text-right font-mono">{net > 0 ? net.toFixed(4) : '—'}</td>
                          <td className="is-editable-col">
                            <input
                              type="date"
                              disabled={!canSubmit}
                              value={d.deliveryDate}
                              onChange={e => setLineDrafts(old => ({ ...old, [q.materialCode]: { ...d, deliveryDate: e.target.value } }))}
                              className="qqt-input w-34 bg-white"
                            />
                          </td>
                          <td className="is-editable-col">
                            <input
                              type="number"
                              disabled={!canSubmit}
                              value={d.minPack}
                              onChange={e => setLineDrafts(old => ({ ...old, [q.materialCode]: { ...d, minPack: e.target.value } }))}
                              className="qqt-input w-20 text-right bg-white"
                            />
                          </td>
                          <td className="text-center">
                            {it.quoteMode === '阶梯报价' ? (
                              <button type="button" onClick={() => setLadderEditItem(it)} className="qqt-link font-medium">
                                阶梯报价
                              </button>
                            ) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 2 && (
            <QqtDataTable
              caption="附件需求清单"
              selectable={false}
              hidePagination
              rows={rfq.reqFiles?.length ? rfq.reqFiles : [{ id: 1, fileType: '供应商线下纸质签章报价单扫描件', stageType: '代报价必传', required: '是', remark: '内控审计留痕要求' }]}
              columns={[
                { key: 'fileType', title: '文件类型', width: 280 },
                { key: 'stageType', title: '阶段类型', width: 140 },
                { key: 'required', title: '是否必填', width: 100, align: 'center' },
                { key: 'remark', title: '备注', width: 260 },
              ]}
            />
          )}

          {step === 3 && (
            <QqtAttachmentPanel
              editable={canSubmit}
              docNo={rfq.rfqNo}
              bizType="线下代报价扫描件"
              uploader={actor}
              ctx={ctx}
              files={subAttachments}
              onUpload={entry => setSubAttachments(old => [...old, entry])}
              onDelete={(_, idx) => setSubAttachments(old => old.filter((__, i) => i !== idx))}
            />
          )}
        </div>

        {ladderEditItem && (
          <LadderPricingModal
            open={Boolean(ladderEditItem)}
            onClose={() => setLadderEditItem(null)}
            mode="quote"
            item={ladderEditItem}
            taxRate={lineDrafts[ladderEditItem.materialCode]?.taxRate || rfq.taxRate || 13}
            initialPrices={lineDrafts[ladderEditItem.materialCode]?.ladderPrices || []}
            readOnly={!canSubmit}
            ctx={ctx}
            onSave={(nums, matched) => {
              setLineDrafts(old => ({
                ...old,
                [ladderEditItem.materialCode]: {
                  ...old[ladderEditItem.materialCode],
                  ladderPrices: nums,
                  priceGross: matched.priceGross,
                },
              }));
              ctx?.notify?.(`已录入 ${ladderEditItem.materialCode} 阶梯价并自动匹配档位 ¥${matched.priceGross.toFixed(4)}`);
            }}
          />
        )}
      </QqtDetailShell>
    );
  }

  return (
    <StandardListPage
      tableCode="EnquirySubstituteList"
      caption="询价代报价列表"
      rows={substituteTasks}
      rowKey="taskKey"
      queryFields={[
        { key: 'rfqNo', label: '询价单号', placeholder: '请输入询价单号', keys: ['rfqNo'] },
        { key: 'title', label: '询价单描述', placeholder: '请输入询价单描述', keys: ['title'] },
      ]}
      columns={[
        { key: 'templateName', title: '模板名称', width: 130 },
        { key: 'rfqNo', title: '询价单号', width: 155, onClick: r => openSubstituteWizard(r) },
        { key: 'title', title: '询价描述', width: 255 },
        { key: 'supplierName', title: '供应商名称', width: 225 },
        { key: 'deadline', title: '报价截止时间', width: 160 },
        { key: 'status', title: '询价单状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
        { key: 'quoteStatus', title: '代报状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
        { key: 'purchaseGroup', title: '采购组', width: 170 },
        { key: 'purchaseOrg', title: '采购组织', width: 185 },
        { key: 'companyCode', title: '公司', width: 195 },
      ]}
      actionWidth={165}
      rowActions={row => [
        { label: '查看 / 代报价', onClick: () => openSubstituteWizard(row) },
        { label: '记录', onClick: () => ctx?.notify?.(`${row.rfqNo} (${row.supplierName}) 当前代报状态：${row.quoteStatus}`) },
      ]}
    />
  );
}

/* ============================================================================
 * 4. 供应商端：报价管理（SupplierEnquiriesPage）
 *    - 修复 P0-DS01/DS02/DS07：
 *      1) useDocRouteSync + clearRouteDoc
 *      2) 保留每行自选税率 & 税码、阶梯价按 item.qty 精准匹配档位单价
 *      3) 保存草稿(isDraft:true)、不报价、下载CSV模板、导入CSV解析填充
 *      4) 公开询价未过 SQR 资质审查前显示「在线报名提交资质审查」并阻断直接报价
 *      5) 补齐目标价/币别/税码/有效期列 + 采购方/供方附件双分区(QqtAttachmentPanel)
 * ============================================================================ */

export function SupplierEnquiriesPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const supObj = resolveSupplier(ctx, state.suppliers);
  const supEls = supObj.elsAccount;
  const supName = supObj.name;
  const actor = getActor(ctx);

  const [activeId, setActiveId] = useState(null);
  const [detailTab, setDetailTab] = useState('lines');
  const [quoteEdits, setQuoteEdits] = useState({});
  const [supAttachments, setSupAttachments] = useState([]);
  const [ladderEditItem, setLadderEditItem] = useState(null);
  const [declineDialogOpen, setDeclineDialogOpen] = useState(false);
  const csvInputRef = useRef(null);

  const initQuoteForm = rfq => {
    const map = {};
    let existingAtts = [];
    for (const it of rfq.items || []) {
      const q = (rfq.quotes || []).find(x => x.supplierEls === supEls && x.materialCode === it.materialCode);
      const rate = Number(q?.taxRate ?? rfq.taxRate ?? 13);
      const pg = q?.priceGross > 0 ? q.priceGross : '';
      map[it.materialCode] = {
        priceGross: pg,
        priceNet: pg ? grossToNet(pg, rate) : '',
        taxRate: rate,
        taxCode: q?.taxCode || rateToTaxCode(rate),
        deliveryDate: q?.deliveryDate || it.reqDate,
        minPack: q?.minPack || 100,
        minOrder: q?.minOrder || 1000,
        validFrom: rfq.priceValidFrom || TODAY,
        validTo: rfq.priceValidTo || '2027-06-30',
        ladderPrices: q?.ladderPrices?.length ? [...q.ladderPrices] : [],
      };
      if (q?.attachments?.length) existingAtts = q.attachments;
    }
    setQuoteEdits(map);
    setSupAttachments(existingAtts);
    setDetailTab('lines');
    setActiveId(rfq.id);
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.enquiries,
    (e, id) => e.id === id || e.rfqNo === id,
    hit => initQuoteForm(hit),
    () => setActiveId(null)
  );

  const supRfqs = useMemo(() => {
    return state.enquiries
      .filter(e => e.status !== '新建' && (e.scope === '公开询价' || (e.quotes || []).some(q => q.supplierEls === supEls)))
      .map(e => {
        const myQuotes = (e.quotes || []).filter(q => q.supplierEls === supEls);
        let myTabState = '未报价';
        if (e.status === '已定价' || e.status === '已转单') myTabState = '已定价';
        else if (myQuotes.some(q => q.quoteStatus === '不报价')) myTabState = '不报价';
        else if (e.status === '议价中' || myQuotes.some(q => q.quoteStatus === '重报价')) myTabState = '重报价';
        else if (myQuotes.some(q => q.quoteStatus === '草稿')) myTabState = '草稿';
        else if (myQuotes.length > 0 && myQuotes.every(q => q.quoteStatus === '已报价')) myTabState = '已报价';
        return {
          ...e,
          templateName: '标准询价模板',
          myTabState,
        };
      });
  }, [state.enquiries, supEls]);

  const activeRfq = supRfqs.find(r => r.id === activeId);

  if (activeRfq) {
    const freezeCheck = checkSupplierFrozen(state, supEls, '寻源');
    const isInvitedInQuotes = (activeRfq.quotes || []).some(q => q.supplierEls === supEls);
    const mySqrRecord = (state.sourcingQuaReviews || []).find(
      r => r.sourceNo === activeRfq.rfqNo && r.supplierEls === supEls
    );
    const needPublicSqr = activeRfq.scope === '公开询价' && !isInvitedInQuotes && mySqrRecord?.status !== '审查通过';
    const editable = ['报价中', '未报价', '议价中'].includes(activeRfq.status) && !needPublicSqr && freezeCheck.ok;

    const handlePublicSqrEnroll = () => {
      if (!freezeCheck.ok) {
        ctx?.notify?.(freezeCheck.reason, 'error');
        return;
      }
      if (mySqrRecord && mySqrRecord.status === '未审查') {
        ctx?.notify?.(`您已提交报名（${mySqrRecord.reviewNo}），请等待采购方完成寻源资质审查`, 'warn');
        return;
      }
      const reviewNo = nextDocNo('SQR', (state.sourcingQuaReviews || []).map(r => r.reviewNo));
      commit(prev => {
        prev.sourcingQuaReviews.unshift({
          id: `SQR-${Date.now()}`,
          reviewNo,
          supplierEls: supEls,
          supplierName: supName,
          status: '未审查',
          bidder: supObj.contactName || '业务代表',
          sourceType: '公开询价',
          sourceNo: activeRfq.rfqNo,
          remark: '供应商门户在线报名公开询价并提交企业资质审查申请',
          createdBy: actor,
          createdDate: NOW_STR(),
          attachments: [
            {
              id: `SQRATT-${Date.now()}`,
              name: `${supName}_${activeRfq.rfqNo}_公开询价报名资质包.pdf`,
              fileName: `${supName}_${activeRfq.rfqNo}_公开询价报名资质包.pdf`,
              fileType: '资质预审文件',
              fileSize: 486000,
              uploader: actor,
              uploadTime: NOW_STR(),
              remark: '在线报名提交',
            },
          ],
        });
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/sqr/enroll',
          content: `供应商 ${supName} 在线报名公开询价 ${activeRfq.rfqNo}，生成寻源资质审查单 ${reviewNo}`,
          docNo: reviewNo,
          actionType: '公开询价报名',
        });
        return prev;
      });
      ctx?.notify?.(`已提交公开询价报名申请（审查单号 ${reviewNo}），采购方审核通过后即可解锁报价`);
    };

    const submitSupplierQuote = isDraft => {
      const updates = [];
      for (const it of activeRfq.items || []) {
        const d = quoteEdits[it.materialCode] || {};
        const rate = Number(d.taxRate ?? activeRfq.taxRate ?? 13);
        let pg = Number(d.priceGross) || 0;
        if (it.quoteMode === '阶梯报价' && d.ladderPrices?.length && pg <= 0) {
          pg = matchLadderPriceByQty(it.ladderTiers, d.ladderPrices, it.qty).priceGross;
        }
        if (isDraft || pg > 0) {
          updates.push({
            materialCode: it.materialCode,
            priceGross: pg,
            priceNet: pg > 0 ? (Number(d.priceNet) || grossToNet(pg, rate)) : 0,
            taxRate: rate,
            taxCode: d.taxCode || rateToTaxCode(rate),
            ladderPrices: d.ladderPrices || [],
            deliveryDate: d.deliveryDate || it.reqDate,
            minPack: Number(d.minPack) || 100,
            minOrder: Number(d.minOrder) || 1000,
          });
        }
      }
      if (!isDraft && !updates.length) {
        ctx?.notify?.('请至少为一行询价物料填写含税报价（阶梯报价物料点击右侧【报价】录入分段单价）', 'warn');
        return;
      }
      try {
        dispatch({
          type: 'SUBMIT_SUPPLIER_QUOTE',
          rfqId: activeRfq.id,
          supplierEls: supEls,
          updates,
          isDraft,
          enforceSqr: true,
          attachments: supAttachments,
          actor,
        });
        ctx?.notify?.(
          isDraft
            ? `报价草稿已保存至系统（单号 ${activeRfq.rfqNo}），可随时继续编辑发送`
            : `报价已正式发送至强盛科技！共提交 ${updates.length} 行物料报价，采购端询价大厅已实时刷新`
        );
        if (!isDraft) clearRouteDoc();
      } catch (err) {
        ctx?.notify?.(err.message || '报价提交失败', 'error');
      }
    };

    const handleDownloadCsvTemplate = () => {
      const csv = buildSupplierQuoteCsv(activeRfq, quoteEdits);
      triggerFileBlobDownload(`${activeRfq.rfqNo}_供方报价模板.csv`, csv);
      ctx?.notify?.(`已下载 ${activeRfq.rfqNo} 标准 CSV 报价模板`);
    };

    const handleImportCsv = e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        const text = String(ev.target?.result || '');
        const parsed = parseSupplierQuoteCsv(text, activeRfq.items || []);
        if (!parsed.length) {
          ctx?.notify?.('CSV 中未解析到匹配的询价物料编码，请使用导出的标准报价模板', 'warn');
          return;
        }
        setQuoteEdits(old => {
          const next = { ...old };
          for (const row of parsed) {
            next[row.materialCode] = { ...(next[row.materialCode] || {}), ...row };
          }
          return next;
        });
        ctx?.notify?.(`已成功解析导入 ${parsed.length} 行物料报价至表单，核对无误后请点击【报价 / 发送】`);
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    };

    return (
      <>
        <QqtDetailShell
          title={`供应商在线报价 · ${activeRfq.rfqNo}`}
          subtitle={`${supName} (${supEls}) | 截止：${activeRfq.deadline}`}
          status={activeRfq.myTabState}
          copyValue={activeRfq.rfqNo}
          onBack={clearRouteDoc}
          actions={[
            needPublicSqr && {
              label: mySqrRecord?.status === '未审查' ? '资质审查审核中' : '在线报名提交资质审查',
              tone: 'primary',
              icon: UserCheck,
              disabled: mySqrRecord?.status === '未审查' || !freezeCheck.ok,
              onClick: handlePublicSqrEnroll,
            },
            { label: '不报价', tone: 'danger', disabled: !editable, onClick: () => setDeclineDialogOpen(true) },
            { label: '保存草稿', tone: 'default', disabled: !editable, onClick: () => submitSupplierQuote(true) },
            { label: '报价 / 发送', tone: 'primary', icon: Send, disabled: !editable, onClick: () => submitSupplierQuote(false) },
          ]}
        >
          {!freezeCheck.ok && (
            <div className="mx-4 mt-3 px-3.5 py-2.5 bg-[#fff1f0] border border-[#ffa39e] rounded text-[12.5px] text-[#cf1322] flex items-center gap-2">
              <AlertTriangle size={15} /> {freezeCheck.reason}
            </div>
          )}

          {needPublicSqr && freezeCheck.ok && (
            <div className="mx-4 mt-3 px-3.5 py-2.5 bg-[#fffbe6] border border-[#ffe58f] rounded text-[12.5px] text-[#ad6800] flex items-center justify-between flex-wrap gap-2">
              <span>
                公开询价资质门禁：
                {mySqrRecord?.status === '未审查'
                  ? `贵司已提交报名审查单（${mySqrRecord.reviewNo}），当前处于【未审查】状态，采购方审核通过后自动解锁报价。`
                  : mySqrRecord?.status === '审查拒绝'
                  ? `贵司上次资质审查被拒绝（${mySqrRecord.remark}），可补充资料重新报名提交资质审查。`
                  : '本单为公开询价，请先点击【在线报名提交资质审查】，待采购方寻源资质审查通过后方可填写并发送报价。'}
              </span>
              {mySqrRecord?.status !== '未审查' && (
                <QqtButton tone="primary" icon={UserCheck} onClick={handlePublicSqrEnroll}>
                  在线报名提交资质审查
                </QqtButton>
              )}
            </div>
          )}

          <QqtTabs
            tabs={[
              { key: 'basic', label: '基本信息' },
              { key: 'lines', label: '询价行信息（在线报价）', badge: activeRfq.items?.length || 0 },
              { key: 'reqFiles', label: '附件需求清单', badge: activeRfq.reqFiles?.length || 0 },
              { key: 'files', label: '附件', badge: (activeRfq.files?.length || 0) + supAttachments.length },
            ]}
            active={detailTab}
            onChange={setDetailTab}
          />

          <div className="p-4">
            {detailTab === 'basic' && (
              <QqtFormGrid
                editable={false}
                values={activeRfq}
                fields={[
                  { key: 'rfqNo', label: '询价单号' },
                  { key: 'title', label: '询价单描述' },
                  { key: 'scope', label: '询价范围' },
                  { key: 'deadline', label: '报价截止时间', required: true },
                  { key: 'companyCode', label: '采购方公司', required: true },
                  { key: 'purchaseOrg', label: '采购组织' },
                  { key: 'publisher', label: '需方采购负责人' },
                  { key: 'currency', label: '币别' },
                  { key: 'quoteBasis', label: '报价基准' },
                  { key: 'taxCode', label: '默认税码' },
                  { key: 'allowVendorTax', label: '允许供方自选税率' },
                  { key: 'priceValidRange', label: '价格有效期', value: `${activeRfq.priceValidFrom || TODAY} ~ ${activeRfq.priceValidTo || '2027-06-30'}` },
                ]}
              />
            )}

            {detailTab === 'lines' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <input ref={csvInputRef} type="file" accept=".csv,.txt" onChange={handleImportCsv} className="hidden" />
                    <QqtButton icon={Upload} disabled={!editable} onClick={() => csvInputRef.current?.click()}>导入CSV报价</QqtButton>
                    <QqtButton icon={Download} onClick={handleDownloadCsvTemplate}>下载报价CSV模板</QqtButton>
                  </div>
                  <span className="text-[12px] text-[#0958d9]">提示：阶梯报价行请点击右侧【报价】弹框填写分段价，系统将按需求数量自动匹配档位单价</span>
                </div>

                <div className="qqt-table-wrap">
                  <table className="qqt-table min-w-[1440px]">
                    <thead>
                      <tr>
                        <th className="w-10 text-center">序号</th>
                        <th className="w-32">物料编码</th>
                        <th className="w-48">物料描述</th>
                        <th className="w-20 text-right">需求数量</th>
                        <th className="w-14 text-center">单位</th>
                        <th className="w-24 text-right">参考目标价</th>
                        <th className="w-16 text-center">币别</th>
                        <th className="is-editable-col w-24 text-right">✎ 最小包装</th>
                        <th className="is-editable-col w-24 text-right">✎ 最小订单</th>
                        <th className="is-editable-col w-36">✎ 承诺交期</th>
                        <th className="is-editable-col w-28 text-right">✎ 含税价</th>
                        <th className="is-editable-col w-28 text-right">✎ 未税价</th>
                        <th className="w-28 text-right">含税金额</th>
                        <th className="w-24 text-center">税码 / 税率</th>
                        <th className="w-40 text-center">价格有效期</th>
                        <th className="w-24 text-center">报价方式</th>
                        <th className="w-44">阶梯区间与报价</th>
                        <th className="w-20 text-center">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(activeRfq.items || []).map((it, idx) => {
                        const d = quoteEdits[it.materialCode] || {
                          taxRate: activeRfq.taxRate ?? 13,
                          taxCode: activeRfq.taxCode || 'J13',
                          minPack: 100,
                          minOrder: 1000,
                          deliveryDate: it.reqDate,
                          validFrom: activeRfq.priceValidFrom || TODAY,
                          validTo: activeRfq.priceValidTo || '2027-06-30',
                          ladderPrices: [],
                        };
                        const rate = Number(d.taxRate ?? 13);
                        const pg = Number(d.priceGross) || 0;
                        const amtGross = pg * (Number(it.qty) || 0);
                        const patchLine = change => setQuoteEdits(old => ({ ...old, [it.materialCode]: { ...d, ...change } }));

                        return (
                          <tr key={it.materialCode}>
                            <td className="text-center">{idx + 1}</td>
                            <td className="font-mono font-semibold">{it.materialCode}</td>
                            <td>
                              <div className="font-medium truncate max-w-[180px]" title={it.materialName}>{it.materialName}</div>
                              <div className="text-[11px] text-[#8c8c8c] truncate max-w-[180px]">{it.spec}</div>
                            </td>
                            <td className="text-right font-semibold">{it.qty}</td>
                            <td className="text-center">{it.unit}</td>
                            <td className="text-right font-mono text-[#d48806]">{it.targetPrice > 0 ? `¥${Number(it.targetPrice).toFixed(2)}` : '—'}</td>
                            <td className="text-center">{activeRfq.currency || '人民币'}</td>
                            <td className="is-editable-col">
                              <input type="number" disabled={!editable} value={d.minPack} onChange={e => patchLine({ minPack: e.target.value })} className="qqt-input w-20 text-right bg-white" />
                            </td>
                            <td className="is-editable-col">
                              <input type="number" disabled={!editable} value={d.minOrder} onChange={e => patchLine({ minOrder: e.target.value })} className="qqt-input w-20 text-right bg-white" />
                            </td>
                            <td className="is-editable-col">
                              <input type="date" disabled={!editable} value={d.deliveryDate} onChange={e => patchLine({ deliveryDate: e.target.value })} className="qqt-input w-34 bg-white" />
                            </td>
                            <td className="is-editable-col">
                              <input
                                type="number"
                                step="0.01"
                                disabled={!editable}
                                placeholder="含税单价"
                                value={d.priceGross}
                                onChange={e => {
                                  const val = e.target.value;
                                  const num = Number(val);
                                  patchLine({
                                    priceGross: val,
                                    priceNet: num > 0 ? grossToNet(num, rate) : '',
                                  });
                                }}
                                className="qqt-input w-24 text-right bg-white"
                              />
                            </td>
                            <td className="is-editable-col">
                              <input
                                type="number"
                                step="0.01"
                                disabled={!editable}
                                placeholder="未税单价"
                                value={d.priceNet}
                                onChange={e => {
                                  const val = e.target.value;
                                  const num = Number(val);
                                  patchLine({
                                    priceNet: val,
                                    priceGross: num > 0 ? netToGross(num, rate) : '',
                                  });
                                }}
                                className="qqt-input w-24 text-right bg-white"
                              />
                            </td>
                            <td className="text-right font-mono">{amtGross > 0 ? `¥${amtGross.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}</td>
                            <td className="text-center">
                              {activeRfq.allowVendorTax === '是' && editable ? (
                                <select
                                  value={rate}
                                  onChange={e => {
                                    const nr = Number(e.target.value);
                                    patchLine({
                                      taxRate: nr,
                                      taxCode: rateToTaxCode(nr),
                                      priceNet: pg > 0 ? grossToNet(pg, nr) : d.priceNet,
                                    });
                                  }}
                                  className="qqt-select h-7 text-[12px] w-22"
                                >
                                  {TAX_RATE_OPTIONS.map(opt => (
                                    <option key={opt.code} value={opt.rate}>{opt.code} ({opt.rate}%)</option>
                                  ))}
                                </select>
                              ) : (
                                <span className="font-mono text-[12px]">{d.taxCode || rateToTaxCode(rate)} / {rate}%</span>
                              )}
                            </td>
                            <td className="text-center font-mono text-[11.5px] text-[#595959]">
                              {d.validFrom} ~ {d.validTo}
                            </td>
                            <td className="text-center"><QqtStatusBadge value={it.quoteMode} /></td>
                            <td className="font-mono text-[11.5px] text-[#0958d9]">
                              {it.quoteMode === '阶梯报价'
                                ? (d.ladderPrices?.length
                                    ? it.ladderTiers.map((t, i) => `${t}: ¥${d.ladderPrices[i] ?? '—'}`).join(' | ')
                                    : it.ladderTiers?.join(' ; '))
                                : '—'}
                            </td>
                            <td className="text-center">
                              <button
                                type="button"
                                disabled={!editable}
                                onClick={() => {
                                  if (it.quoteMode === '阶梯报价') {
                                    setLadderEditItem(it);
                                  } else {
                                    ctx?.notify?.('常规报价行请直接在左侧浅粉底输入框填写含税或未税单价');
                                  }
                                }}
                                className="qqt-link font-semibold"
                              >
                                报价
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailTab === 'reqFiles' && (
              <QqtDataTable
                caption="采购方要求上传文件清单"
                selectable={false}
                hidePagination
                rows={activeRfq.reqFiles || []}
                columns={[
                  { key: 'fileType', title: '文件类型', width: 260 },
                  { key: 'stageType', title: '阶段类型', width: 140 },
                  { key: 'required', title: '是否必填', width: 100, align: 'center' },
                  { key: 'remark', title: '备注', width: 240 },
                ]}
              />
            )}

            {detailTab === 'files' && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <div className="font-semibold text-[13px] text-[#262626]">一、采购方招标/技术规格附件（只读下载）</div>
                  <QqtAttachmentPanel
                    files={activeRfq.files || []}
                    editable={false}
                    docNo={activeRfq.rfqNo}
                    bizType="采购方询价附件"
                    ctx={ctx}
                    emptyText="采购方未上传说明附件"
                  />
                </div>
                <div className="space-y-2">
                  <div className="font-semibold text-[13px] text-[#262626]">二、我方报价与资质附件（随报价单同步提交）</div>
                  <QqtAttachmentPanel
                    files={supAttachments}
                    editable={editable}
                    docNo={activeRfq.rfqNo}
                    bizType="供方报价附件"
                    uploader={actor}
                    ctx={ctx}
                    onUpload={entry => setSupAttachments(old => [...old, entry])}
                    onDelete={(_, idx) => setSupAttachments(old => old.filter((__, i) => i !== idx))}
                    emptyText="尚未上传我方盖章报价单或检测报告附件"
                  />
                </div>
              </div>
            )}
          </div>

          {ladderEditItem && (
            <LadderPricingModal
              open={Boolean(ladderEditItem)}
              onClose={() => setLadderEditItem(null)}
              mode="quote"
              item={ladderEditItem}
              taxRate={quoteEdits[ladderEditItem.materialCode]?.taxRate ?? activeRfq.taxRate ?? 13}
              initialPrices={quoteEdits[ladderEditItem.materialCode]?.ladderPrices || []}
              readOnly={!editable}
              ctx={ctx}
              onSave={(nums, matched) => {
                const rate = Number(quoteEdits[ladderEditItem.materialCode]?.taxRate ?? activeRfq.taxRate ?? 13);
                setQuoteEdits(old => ({
                  ...old,
                  [ladderEditItem.materialCode]: {
                    ...old[ladderEditItem.materialCode],
                    ladderPrices: nums,
                    priceGross: matched.priceGross,
                    priceNet: grossToNet(matched.priceGross, rate),
                  },
                }));
                ctx?.notify?.(`已录入 ${ladderEditItem.materialCode} 阶梯价，按需求量 ${ladderEditItem.qty} 自动命中 T${matched.tierIndex + 1} 含税单价 ¥${matched.priceGross.toFixed(4)}`);
              }}
            />
          )}
        </QqtDetailShell>

        <QqtConfirmDialog
          open={declineDialogOpen}
          title={`确认放弃本次报价 · ${activeRfq.rfqNo}`}
          message="确认执行【不报价】并通知采购方吗？"
          description="提交后我方在本询价单下的报价行将标记为「不报价」。"
          tone="danger"
          requireReason
          reasonLabel="不报价原因说明"
          reasonPlaceholder="如：产能满载暂无法承接 / 非主营规格物料..."
          onClose={() => setDeclineDialogOpen(false)}
          onConfirm={reason => {
            try {
              dispatch({
                type: 'SUBMIT_SUPPLIER_QUOTE',
                rfqId: activeRfq.id,
                supplierEls: supEls,
                updates: (activeRfq.items || []).map(it => ({
                  materialCode: it.materialCode,
                  priceGross: 0,
                  declined: true,
                  remark: reason,
                })),
                isDraft: false,
                actor,
              });
              ctx?.notify?.(`已提交【不报价】反馈（原因：${reason}）`, 'warn');
              clearRouteDoc();
            } catch (err) {
              ctx?.notify?.(err.message || '操作失败', 'error');
            }
          }}
        />
      </>
    );
  }

  return (
    <StandardListPage
      tableCode="SupplierEnquiryQuoteList"
      caption="供应商报价管理列表"
      rows={supRfqs}
      statusField="myTabState"
      statusTabs={[
        { key: 'ALL', label: '全部' },
        { key: '未报价', label: '未报价' },
        { key: '草稿', label: '草稿' },
        { key: '已报价', label: '已报价' },
        { key: '重报价', label: '重报价' },
        { key: '已定价', label: '已定价' },
        { key: '不报价', label: '不报价' },
      ]}
      queryFields={[
        { key: 'rfqNo', label: '询价单号', placeholder: '请输入询价单号', keys: ['rfqNo'] },
        { key: 'title', label: '询价单描述', placeholder: '请输入询价单描述', keys: ['title'] },
      ]}
      columns={[
        { key: 'templateName', title: '模板名称', width: 130 },
        { key: 'rfqNo', title: '询价单号', width: 155, onClick: r => initQuoteForm(r) },
        { key: 'scope', title: '询价范围', width: 100 },
        { key: 'title', title: '询价单描述', width: 255 },
        { key: 'deadline', title: '报价截止时间', width: 160 },
        { key: 'status', title: '询价单状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
        { key: 'myTabState', title: '我方报价状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
        { key: 'purchaseGroup', title: '采购组', width: 170 },
        { key: 'purchaseOrg', title: '采购组织', width: 185 },
        { key: 'companyCode', title: '公司代码', width: 195 },
        { key: 'publisher', title: '需方负责人', width: 140 },
      ]}
      actionWidth={165}
      rowActions={row => [
        { label: '查看 / 报价', onClick: () => initQuoteForm(row) },
        {
          label: '沟通',
          onClick: () => ctx?.openImChat?.({
            bizNo: row.rfqNo,
            company: state.tenant.companyName,
            name: row.publisher,
          }),
        },
      ]}
    />
  );
}
