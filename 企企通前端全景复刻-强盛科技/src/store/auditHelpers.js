// 公共纯函数工具、审计留痕、站内消息推送、组织选项与冻结守卫

export const TODAY = '2026-12-03';
export const NOW_STR = () => `${TODAY} ${new Date().toTimeString().slice(0, 8)}`;

export function nextDocNo(prefix, existingNos = [], digits = 4) {
  const stem = `${prefix}${TODAY.replaceAll('-', '')}`;
  const seqs = existingNos
    .filter(no => typeof no === 'string' && no.startsWith(stem))
    .map(no => Number(no.slice(stem.length)) || 0);
  const next = Math.max(0, ...seqs) + 1;
  return stem + String(next).padStart(digits, '0');
}

export function calcOrderTotals(items = []) {
  let gross = 0;
  let net = 0;
  for (const it of items) {
    const qty = Number(it.orderQty) || 0;
    const pg = Number(it.priceGross) || 0;
    const rate = (Number(it.taxRate) || 13) / 100;
    const pn = it.priceNet ? Number(it.priceNet) : pg / (1 + rate);
    gross += qty * pg;
    net += qty * pn;
  }
  return {
    totalGross: Number(gross.toFixed(4)),
    totalNet: Number(net.toFixed(4)),
  };
}

export function calcReconFormula({ receiptGross = 0, addCostAmount = 0, invoiceDeduct = 0, accountDeduct = 0, prepayOffset = 0 }) {
  const rg = Number(receiptGross) || 0;
  const ac = Number(addCostAmount) || 0;
  const id = Number(invoiceDeduct) || 0;
  const ad = Number(accountDeduct) || 0;
  const po = Number(prepayOffset) || 0;
  const deductTotal = ad + id;
  const settlementAmount = rg + ac - id;
  const shouldInvoiceAmount = settlementAmount;
  const payableAmount = settlementAmount - ad - po;
  return {
    deductTotal: Number(deductTotal.toFixed(4)),
    settlementAmount: Number(settlementAmount.toFixed(4)),
    shouldInvoiceAmount: Number(shouldInvoiceAmount.toFixed(4)),
    payableAmount: Number(payableAmount.toFixed(4)),
  };
}

export function getActor(ctx, fallback = 'linxiaowei_林晓薇') {
  if (!ctx) return fallback;
  if (typeof ctx === 'string') return ctx;
  if (ctx.currentUser) {
    if (typeof ctx.currentUser === 'string') return ctx.currentUser;
    return ctx.currentUser.accountCode || ctx.currentUser.name || fallback;
  }
  if (ctx.role === 'supplier') {
    const sup = ctx.currentSupplier;
    if (sup && typeof sup === 'object') return `1001_${sup.contactName || sup.shortName || '管理员'}`;
    return '1001_赵怡';
  }
  return fallback;
}

export function resolveSupplier(ctx, suppliers = []) {
  if (!ctx?.currentSupplier) {
    return suppliers[0] || { elsAccount: '31015852', name: '深圳纳芯微源半导体有限公司', shortName: '纳芯微源' };
  }
  if (typeof ctx.currentSupplier === 'string') {
    return (
      suppliers.find(s => s.elsAccount === ctx.currentSupplier || s.id === ctx.currentSupplier) || {
        elsAccount: ctx.currentSupplier,
        name: '协同供应商',
        shortName: '协同供方',
      }
    );
  }
  return ctx.currentSupplier;
}

export function appendAuditLog(draft, {
  tab = 'operate',
  content,
  user = 'linxiaowei_林晓薇',
  method = 'POST /srm/biz/action',
  costMs,
  docNo,
  actionType = '业务操作',
} = {}) {
  if (!draft || !content) return;
  const now = NOW_STR();
  if (!Array.isArray(draft.auditLogs)) draft.auditLogs = [];
  draft.auditLogs.unshift({
    id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    tab,
    content,
    user,
    ip: '183.14.29.108',
    method,
    costMs: costMs ?? (35 + Math.floor(Math.random() * 95)),
    time: now,
  });
  if (draft.auditLogs.length > 300) {
    draft.auditLogs.length = 300;
  }
  if (docNo) {
    if (!draft.docAuditLogs || typeof draft.docAuditLogs !== 'object') draft.docAuditLogs = {};
    const list = draft.docAuditLogs[docNo] || [];
    list.unshift({
      action: actionType,
      detail: content,
      actor: user,
      time: now,
    });
    draft.docAuditLogs[docNo] = list.slice(0, 60);
  }
}

export function pushMessage(draft, {
  senderEls = '31088801',
  senderSub = '1001',
  sender = '强盛科技SRM',
  receiverRole = 'buyer',
  supplierEls = '',
  title,
  content = '',
  bizType = '业务协同',
  actionType = '状态更新',
  route = 'home',
  docNo = '',
} = {}) {
  if (!draft || !title) return;
  if (!Array.isArray(draft.messages)) draft.messages = [];
  draft.messages.unshift({
    id: `MSG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    senderEls,
    senderSub,
    sender,
    receiverRole,
    supplierEls,
    title,
    content: content || title,
    bizType,
    actionType,
    sendTime: NOW_STR(),
    readStatus: '未读',
    readTime: '',
    route,
    docNo,
  });
  if (draft.messages.length > 200) {
    draft.messages.length = 200;
  }
}

/**
 * 从 state.orgUnits 动态派生组织下拉选项，避免在各业务页硬编码
 * @param {object} state - SRM全局状态
 * @param {string} [orgType] - '公司' | '采购组织' | '工厂' | '库存地点' | '采购组' | undefined(返回分组对象)
 */
export function selectOrgOptions(state, orgType) {
  const units = (state?.orgUnits || []).filter(o => o.status !== '冻结' && o.status !== '作废');
  const toOpt = o => ({
    value: `${o.orgCode}_${o.orgName}`,
    label: `${o.orgCode}_${o.orgName}`,
    code: o.orgCode,
    name: o.orgName,
    shortName: o.shortName,
    parentCode: o.parentCode,
    raw: o,
  });

  if (orgType) {
    return units.filter(o => o.orgType === orgType || o.orgTypeCode === orgType).map(toOpt);
  }

  return {
    companies: units.filter(o => o.orgType === '公司').map(toOpt),
    purchaseOrgs: units.filter(o => o.orgType === '采购组织').map(toOpt),
    factories: units.filter(o => o.orgType === '工厂').map(toOpt),
    storageLocations: units.filter(o => o.orgType === '库存地点').map(toOpt),
    purchaseGroups: units.filter(o => o.orgType === '采购组').map(toOpt),
  };
}

/**
 * 统一提取指定供应商/条件下的未对账收退货凭证、已确认附加费用及已确认扣款单
 */
export function selectUnreconciledItems(state, {
  supplierEls,
  companyCode,
  purchaseOrg,
  startDate,
  endDate,
} = {}) {
  const matchDate = d => {
    if (!d) return true;
    const ds = String(d).slice(0, 10);
    if (startDate && ds < startDate) return false;
    if (endDate && ds > endDate) return false;
    return true;
  };

  const vouchers = (state?.vouchers || []).filter(v =>
    (!supplierEls || v.supplierEls === supplierEls)
    && v.status === '正常'
    && v.reconFlag === '未对账'
    && (!purchaseOrg || !v.purchaseOrg || v.purchaseOrg === purchaseOrg)
    && matchDate(v.voucherDate)
  );

  const addCosts = (state?.addCosts || []).filter(a =>
    (!supplierEls || a.supplierEls === supplierEls)
    && a.status === '已确认'
    && a.reconFlag === '未对账'
    && (!companyCode || !a.company || a.company === companyCode)
    && (!purchaseOrg || !a.purchaseOrg || a.purchaseOrg === purchaseOrg)
  );

  const deductCosts = (state?.deductCosts || []).filter(d =>
    (!supplierEls || d.supplierEls === supplierEls)
    && d.status === '已确认'
    && d.reconFlag === '未对账'
    && (!companyCode || !d.company || d.company === companyCode)
    && (!purchaseOrg || !d.purchaseOrg || d.purchaseOrg === purchaseOrg)
  );

  const receiptGross = Number(vouchers.reduce((s, v) => s + Number(v.amountGross || 0), 0).toFixed(4));
  const addCostAmount = Number(addCosts.reduce((s, a) => s + Number(a.amountGross || 0), 0).toFixed(4));
  const invoiceDeduct = Number(deductCosts.filter(d => d.deductMode === '票扣').reduce((s, d) => s + Number(d.amountGross || 0), 0).toFixed(4));
  const accountDeduct = Number(deductCosts.filter(d => d.deductMode === '账扣').reduce((s, d) => s + Number(d.amountGross || 0), 0).toFixed(4));

  return {
    vouchers,
    addCosts,
    deductCosts,
    totals: {
      receiptGross,
      addCostAmount,
      invoiceDeduct,
      accountDeduct,
      ...calcReconFormula({ receiptGross, addCostAmount, invoiceDeduct, accountDeduct, prepayOffset: 0 }),
    },
  };
}

const FREEZE_MODULE_GROUPS = [
  { canonical: '注册/准入', aliases: ['注册', '准入', '注册/准入', '供应商准入', '准入管理'] },
  { canonical: '寻源', aliases: ['寻源', '寻源管理', '询价', '竞价', '招标', '报价', '价格主数据'] },
  { canonical: '合同', aliases: ['合同', '合同管理', '采购合同', '协议'] },
  { canonical: '采购订单', aliases: ['采购订单', '订单', '订单管理', '销售订单', 'PO'] },
  { canonical: '送货/收货', aliases: ['送货/收货', '送货', '收货', '送货管理', '收货管理', '发货', '发货管理', '物流', '物流管理', 'ASN'] },
  { canonical: '对账', aliases: ['对账', '财务对账', '库存对账', '对账管理', '结算', '开票'] },
  { canonical: '付款', aliases: ['付款', '付款管理', '付款申请', '支付', '排款'] },
];

function resolveFreezeGroup(name) {
  const txt = String(name || '').trim();
  if (!txt) return '';
  const exact = FREEZE_MODULE_GROUPS.find(g => g.canonical === txt || g.aliases.includes(txt));
  if (exact) return exact.canonical;
  const fuzzy = FREEZE_MODULE_GROUPS.find(g => g.aliases.some(a => a.length >= 2 && txt.includes(a)));
  return fuzzy ? fuzzy.canonical : txt;
}

/**
 * 供应商黑名单/淘汰/精细化模块冻结守卫
 * 支持跨端/跨模块同义别名归一化（如 '采购订单' <-> '订单管理'、'送货/收货' <-> '送货管理'、'合同' <-> '合同管理'）
 * @param {object} state - SRM全局状态
 * @param {string} supplierEls - 供应商ELS号
 * @param {string} [moduleName] - 业务模块名（如 '寻源' | '采购订单' | '订单管理' | '合同管理' | '送货/收货' | '送货管理' | '财务对账' | '付款管理'）
 * @returns {{ ok: boolean, blocked: boolean, reason: string, supplier?: object }}
 */
export function checkSupplierFrozen(state, supplierEls, moduleName) {
  if (!supplierEls) return { ok: true, blocked: false, reason: '' };
  const sup = (state?.suppliers || []).find(s => s.elsAccount === String(supplierEls) || s.id === String(supplierEls));
  if (!sup) return { ok: true, blocked: false, reason: '' };

  if (sup.stage === '黑名单' || sup.stage === '淘汰供应商' || sup.stage === '冻结') {
    return {
      ok: false,
      blocked: true,
      supplier: sup,
      reason: `供应商【${sup.name}】当前处于「${sup.stage}」状态，禁止执行${moduleName || '该业务'}操作`,
    };
  }

  const frozenList = Array.isArray(sup.frozenModules) ? sup.frozenModules : [];
  const targetGroup = resolveFreezeGroup(moduleName);
  const frozenHit = moduleName
    ? frozenList.find(m => {
        if (!m) return false;
        return m === moduleName || resolveFreezeGroup(m) === targetGroup || m.includes(moduleName) || moduleName.includes(m);
      })
    : null;
  if (frozenHit) {
    const label = frozenHit === moduleName ? moduleName : `${moduleName}（冻结项：${frozenHit}）`;
    return {
      ok: false,
      blocked: true,
      supplier: sup,
      reason: `供应商【${sup.name}】已被精细化冻结「${label}」模块权限，请先至供应商主数据解冻`,
    };
  }
  return { ok: true, blocked: false, reason: '', supplier: sup };
}

export function assertSupplierNotFrozen(state, supplierEls, moduleName) {
  const res = checkSupplierFrozen(state, supplierEls, moduleName);
  if (!res.ok) throw new Error(res.reason);
  return res.supplier;
}
