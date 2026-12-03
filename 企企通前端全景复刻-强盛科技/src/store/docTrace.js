// 全链路单据联查图谱引擎：覆盖 PR/PE/EB/ZB/PC/CN/PO/TZ/DN/VN/TH/CK/ZG/REC/AC/DC/PA 多分支追踪与双端路由映射

const SUPPLIER_ROUTE_FALLBACK = {
  purchaseRequests: null,
  demandPool: null,
  priceRecords: null,
  arrivalManage: 'shipments',
  receivingManage: 'shipments',
  orderLineReceiving: 'purchaseOrders',
};

function mapRouteForRole(route, role) {
  if (role !== 'supplier') return route;
  if (Object.prototype.hasOwnProperty.call(SUPPLIER_ROUTE_FALLBACK, route)) {
    return SUPPLIER_ROUTE_FALLBACK[route];
  }
  return route;
}

export function buildDocTraceChain(state, seedNo, role = 'buyer') {
  if (!seedNo || !state) return [];
  const seed = String(seedNo).trim();
  const nodes = [];

  const push = (stage, type, no, status, route, id) => {
    if (!no) return;
    if (nodes.some(n => n.no === no && n.type === type)) return;
    const mappedRoute = mapRouteForRole(route, role);
    nodes.push({
      stage,
      type,
      no,
      status: status || '',
      route: mappedRoute,
      id: id || no,
      readonlyInRole: !mappedRoute,
    });
  };

  // 1. 多源头收集关联锚点集合（支持 1 PR -> 多 PO / 1 合同 -> 多 PO / 竞价 / 招标 / 价格 / 退货 / 整改 / 费用扣款）
  const poSet = new Set();
  const prNoSet = new Set();
  const rfqNoSet = new Set();
  const contractNoSet = new Set();
  const voucherNoSet = new Set();

  const addPo = po => {
    if (!po) return;
    poSet.add(po);
    if (po.sourcePrNo) prNoSet.add(po.sourcePrNo);
    if (po.contractNo) contractNoSet.add(po.contractNo);
  };

  // 直接匹配各表
  const prDirect = (state.purchaseRequests || []).find(r => r.prNo === seed || r.id === seed);
  const peDirect = (state.enquiries || []).find(e => e.rfqNo === seed || e.id === seed);
  const ebDirect = (state.ebiddings || []).find(e => e.ebNo === seed || e.id === seed);
  const zbDirect = (state.tenders || []).find(t => t.tenderNo === seed || t.id === seed);
  const pcDirect = (state.priceRecords || []).find(p => p.recordNo === seed || p.id === seed);
  const conDirect = (state.contracts || []).find(c => c.contractNo === seed || c.id === seed);
  const poDirect = (state.purchaseOrders || []).find(p => p.poNo === seed || p.id === seed);
  const tzDirect = (state.deliveryNotices || []).find(t => t.noticeNo === seed || t.id === seed);
  const dnDirect = (state.deliveryNotes || []).find(d => d.dn_no === seed || d.id === seed);
  const vnDirect = (state.vouchers || []).find(v => v.voucherNo === seed || v.id === seed);
  const thDirect = (state.returnOrders || []).find(t => t.returnNo === seed || t.id === seed);
  const ckDirect = (state.incomingChecks || []).find(c => c.checkNo === seed || c.id === seed);
  const zgDirect = (state.rectifications || []).find(z => z.zgNo === seed || z.id === seed);
  const recDirect = (state.reconciliations || []).find(r => r.reconNo === seed || r.id === seed);
  const acDirect = (state.addCosts || []).find(a => a.acNo === seed || a.id === seed);
  const dcDirect = (state.deductCosts || []).find(d => d.dcNo === seed || d.id === seed);
  const paDirect = (state.paymentApplies || []).find(p => p.paNo === seed || p.id === seed);

  if (prDirect) {
    prNoSet.add(prDirect.prNo);
    for (const it of prDirect.items || []) {
      if (it.linkedEnquiry) rfqNoSet.add(it.linkedEnquiry);
      if (it.linkedPo) {
        const linked = (state.purchaseOrders || []).find(p => p.poNo === it.linkedPo);
        if (linked) addPo(linked);
      }
    }
    (state.purchaseOrders || []).filter(p => p.sourcePrNo === prDirect.prNo).forEach(addPo);
  }

  if (peDirect) {
    rfqNoSet.add(peDirect.rfqNo);
    if (peDirect.sourcePrNo) prNoSet.add(peDirect.sourcePrNo);
  }

  if (ebDirect) {
    push('sourcing', '电子竞价单', ebDirect.ebNo, ebDirect.status, 'ebiddings', ebDirect.id);
    if (ebDirect.sourcePrNo) prNoSet.add(ebDirect.sourcePrNo);
  }

  if (zbDirect) {
    push('sourcing', '招标项目单', zbDirect.tenderNo, zbDirect.status, 'tenders', zbDirect.id);
    if (zbDirect.sourcePrNo) prNoSet.add(zbDirect.sourcePrNo);
  }

  if (pcDirect) {
    push('sourcing', '价格信息记录', pcDirect.recordNo, pcDirect.status, 'priceRecords', pcDirect.id);
    if (pcDirect.sourceDocNo?.startsWith('PE')) rfqNoSet.add(pcDirect.sourceDocNo);
  }

  if (conDirect) {
    contractNoSet.add(conDirect.contractNo);
    (state.purchaseOrders || []).filter(p => p.contractNo === conDirect.contractNo).forEach(addPo);
  }

  if (poDirect) addPo(poDirect);

  if (tzDirect) {
    for (const it of tzDirect.items || []) {
      const p = (state.purchaseOrders || []).find(x => x.poNo === it.poNo);
      if (p) addPo(p);
    }
  }

  if (dnDirect) {
    for (const it of dnDirect.items || []) {
      const p = (state.purchaseOrders || []).find(x => x.poNo === it.po_no);
      if (p) addPo(p);
    }
  }

  if (vnDirect) {
    voucherNoSet.add(vnDirect.voucherNo);
    const p = (state.purchaseOrders || []).find(x => x.poNo === vnDirect.poNo);
    if (p) addPo(p);
  }

  if (thDirect) {
    if (thDirect.voucherNo) voucherNoSet.add(thDirect.voucherNo);
    const p = (state.purchaseOrders || []).find(x => x.poNo === thDirect.poNo);
    if (p) addPo(p);
    push('voucher', '退货通知单', thDirect.returnNo, thDirect.status, 'returnManage', thDirect.id);
  }

  if (ckDirect) {
    if (ckDirect.voucherNo) voucherNoSet.add(ckDirect.voucherNo);
    const p = (state.purchaseOrders || []).find(x => x.poNo === ckDirect.poNo);
    if (p) addPo(p);
    push('voucher', '来料检测单', ckDirect.checkNo, ckDirect.status, 'incomingChecks', ckDirect.id);
  }

  if (zgDirect) {
    push('voucher', '8D质量整改单', zgDirect.zgNo, zgDirect.status, 'rectifications', zgDirect.id);
    for (const it of zgDirect.items || []) {
      const th = (state.returnOrders || []).find(t => t.returnNo === it.sourceNo);
      if (th) {
        push('voucher', '退货通知单', th.returnNo, th.status, 'returnManage', th.id);
        if (th.poNo) {
          const p = (state.purchaseOrders || []).find(x => x.poNo === th.poNo);
          if (p) addPo(p);
        }
      }
    }
  }

  if (recDirect) {
    for (const vi of recDirect.voucherItems || []) {
      if (vi.voucherNo) voucherNoSet.add(vi.voucherNo);
      if (vi.poNo) {
        const p = (state.purchaseOrders || []).find(x => x.poNo === vi.poNo);
        if (p) addPo(p);
      }
    }
  }

  if (acDirect) {
    push('finance', '附加费用单', acDirect.acNo, acDirect.status, 'addCosts', acDirect.id);
    const rec = (state.reconciliations || []).find(r => r.addCostItems?.some(a => a.acNo === acDirect.acNo));
    if (rec) {
      push('finance', rec.reconNo.startsWith('SR') ? '销售对账单' : '采购对账单', rec.reconNo, rec.status, 'reconciliations', rec.id);
    }
  }

  if (dcDirect) {
    push('finance', `扣款单(${dcDirect.deductMode || '票扣'})`, dcDirect.dcNo, dcDirect.status, 'deductCosts', dcDirect.id);
    if (dcDirect.refDocNo) {
      const vn = (state.vouchers || []).find(v => v.voucherNo === dcDirect.refDocNo);
      if (vn) {
        voucherNoSet.add(vn.voucherNo);
        const p = (state.purchaseOrders || []).find(x => x.poNo === vn.poNo);
        if (p) addPo(p);
      }
      const th = (state.returnOrders || []).find(t => t.returnNo === dcDirect.refDocNo);
      if (th) push('voucher', '退货通知单', th.returnNo, th.status, 'returnManage', th.id);
    }
  }

  if (paDirect) {
    if (paDirect.sourceDocNo) {
      const p = (state.purchaseOrders || []).find(x => x.poNo === paDirect.sourceDocNo);
      if (p) addPo(p);
      const r = (state.reconciliations || []).find(x => x.reconNo === paDirect.sourceDocNo);
      if (r) {
        push('finance', r.reconNo.startsWith('SR') ? '销售对账单' : '采购对账单', r.reconNo, r.status, 'reconciliations', r.id);
      } else if (!p) {
        push('order', '关联源单', paDirect.sourceDocNo, '已关联', 'purchaseOrders', paDirect.sourceDocNo);
      }
    }
    push('finance', '付款申请单', paDirect.paNo, paDirect.status, 'paymentApplies', paDirect.id);
  }

  // 2. 从所有已发现的 PR / RFQ / 合同 / PO 展开全链路节点
  for (const prNo of prNoSet) {
    const pr = (state.purchaseRequests || []).find(r => r.prNo === prNo);
    push('demand', '采购申请', prNo, pr?.status || '已转需求', 'purchaseRequests', pr?.id);
    for (const e of state.enquiries || []) {
      if (e.sourcePrNo === prNo) rfqNoSet.add(e.rfqNo);
    }
  }

  for (const rfqNo of rfqNoSet) {
    const e = (state.enquiries || []).find(x => x.rfqNo === rfqNo);
    if (e) {
      push('sourcing', '询价单', e.rfqNo, e.status, 'enquiries', e.id);
      for (const pc of state.priceRecords || []) {
        if (pc.sourceDocNo === e.rfqNo) {
          push('sourcing', '价格信息记录', pc.recordNo, pc.status, 'priceRecords', pc.id);
        }
      }
    }
  }

  for (const cNo of contractNoSet) {
    const con = (state.contracts || []).find(c => c.contractNo === cNo);
    push('sourcing', '采购合同', cNo, con?.status || '有效', 'contracts', con?.id);
  }

  for (const po of poSet) {
    push('order', role === 'supplier' ? '销售订单' : '采购订单', po.poNo, po.orderStatus, 'purchaseOrders', po.id);

    for (const tz of state.deliveryNotices || []) {
      if (tz.items?.some(i => i.poNo === po.poNo)) {
        push('logistics', '送货通知', tz.noticeNo, tz.status, 'deliveryNotices', tz.id);
      }
    }

    for (const dn of state.deliveryNotes || []) {
      if (dn.items?.some(i => i.po_no === po.poNo)) {
        push('logistics', role === 'supplier' ? 'ASN发货单' : '发货/收货单', dn.dn_no, dn.status, 'receivingManage', dn.id);
      }
    }

    const vns = (state.vouchers || []).filter(v => v.poNo === po.poNo);
    for (const vn of vns) {
      voucherNoSet.add(vn.voucherNo);
      push('voucher', `物料凭证(${vn.moveDesc})`, vn.voucherNo, vn.status, 'vouchers', vn.id);
      for (const ck of state.incomingChecks || []) {
        if (ck.voucherNo === vn.voucherNo) {
          push('voucher', '来料检测单', ck.checkNo, ck.status, 'incomingChecks', ck.id);
        }
      }
      for (const th of state.returnOrders || []) {
        if (th.voucherNo === vn.voucherNo || th.poNo === po.poNo) {
          push('voucher', '退货通知单', th.returnNo, th.status, 'returnManage', th.id);
          for (const zg of state.rectifications || []) {
            if (zg.items?.some(i => i.sourceNo === th.returnNo)) {
              push('voucher', '8D质量整改单', zg.zgNo, zg.status, 'rectifications', zg.id);
            }
          }
        }
      }
      for (const dc of state.deductCosts || []) {
        if (dc.refDocNo === vn.voucherNo) {
          push('finance', `扣款单(${dc.deductMode || '票扣'})`, dc.dcNo, dc.status, 'deductCosts', dc.id);
        }
      }
    }

    for (const rec of state.reconciliations || []) {
      if (rec.voucherItems?.some(vi => vi.poNo === po.poNo || vns.some(v => v.voucherNo === vi.voucherNo))) {
        push('finance', rec.reconNo.startsWith('SR') ? '销售对账单' : '采购对账单', rec.reconNo, rec.status, 'reconciliations', rec.id);
        for (const ac of rec.addCostItems || []) {
          push('finance', '附加费用单', ac.acNo, '已对账', 'addCosts', ac.acNo);
        }
        for (const dc of rec.deductItems || []) {
          push('finance', `扣款单(${dc.deductMode || '票扣'})`, dc.dcNo, '已对账', 'deductCosts', dc.dcNo);
        }
        for (const inv of rec.invoices || []) {
          push('finance', '增值税专票', inv.invNo, inv.status, role === 'supplier' ? 'supInvoices' : 'reconciliations', rec.id);
        }
      }
    }

    for (const pa of state.paymentApplies || []) {
      if (pa.sourceDocNo === po.poNo) {
        push('finance', '付款申请单', pa.paNo, pa.status, 'paymentApplies', pa.id);
      }
    }
  }

  // 对账单独立兜底（历史对账单引用的归档凭证不在当前PO池时）
  if (recDirect) {
    for (const vi of recDirect.voucherItems || []) {
      push('voucher', '物料凭证', vi.voucherNo, '已对账', 'vouchers', vi.voucherNo);
    }
    push('finance', recDirect.reconNo.startsWith('SR') ? '销售对账单' : '采购对账单', recDirect.reconNo, recDirect.status, 'reconciliations', recDirect.id);
    for (const inv of recDirect.invoices || []) {
      push('finance', '增值税专票', inv.invNo, inv.status, role === 'supplier' ? 'supInvoices' : 'reconciliations', recDirect.id);
    }
  }

  // 单独通过凭证直接查但无PO时兜底
  if (vnDirect && !nodes.some(n => n.no === vnDirect.voucherNo)) {
    push('voucher', `物料凭证(${vnDirect.moveDesc})`, vnDirect.voucherNo, vnDirect.status, 'vouchers', vnDirect.id);
  }

  return nodes;
}
