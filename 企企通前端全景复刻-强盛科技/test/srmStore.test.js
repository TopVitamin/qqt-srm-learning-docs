import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

let viteServer;
let storeMod;
let menusMod;

test.before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    logLevel: 'silent',
    server: { middlewareMode: true },
    appType: 'custom',
  });
  storeMod = await viteServer.ssrLoadModule('/src/store/srmStore.jsx');
  menusMod = await viteServer.ssrLoadModule('/src/data/menus.js');
});

test.after(async () => {
  if (viteServer) await viteServer.close();
});

test('菜单路由全景校验：采购端9大一级菜单76路由，供应商端10大一级菜单29路由', () => {
  assert.equal(menusMod.BUYER_MENUS.length, 9);
  assert.equal(menusMod.SUPPLIER_MENUS.length, 10);
  const buyerRoutes = Object.keys(menusMod.BUYER_ROUTE_MAP);
  const supplierRoutes = Object.keys(menusMod.SUPPLIER_ROUTE_MAP);
  assert.ok(buyerRoutes.length >= 75, `Expected >=75 buyer routes, got ${buyerRoutes.length}`);
  assert.ok(supplierRoutes.length >= 28, `Expected >=28 supplier routes, got ${supplierRoutes.length}`);
});

test('强盛科技3C预置数据完整性校验（租户ELS 31088801、10家供应商、16种3C物料、12个SAP组织）', () => {
  const s = storeMod.createInitialState();
  assert.equal(s.tenant.elsAccount, '31088801');
  assert.match(s.tenant.companyName, /强盛科技/);
  assert.equal(s.orgUnits.length, 12);
  assert.equal(s.materials.length, 16);
  assert.equal(s.suppliers.length, 10);
  assert.ok(s.purchaseOrders.length >= 5);
  assert.ok(s.vouchers.length >= 5);
  assert.ok(s.reconciliations.length >= 2);
});

test('三方财务对账核心公式严格勾稽校验（含票扣、账扣、预付款抵扣）', () => {
  const res = storeMod.calcReconFormula({
    receiptGross: 100000,
    addCostAmount: 2000,
    invoiceDeduct: 500,
    accountDeduct: 300,
    prepayOffset: 1000,
  });
  assert.equal(res.deductTotal, 800);
  assert.equal(res.settlementAmount, 101500);
  assert.equal(res.shouldInvoiceAmount, 101500);
  assert.equal(res.payableAmount, 100200);
});

test('需求与寻源闭环：采购申请转需求池 → 需求池转询价 → 供应商报价 → 最低价定标自动回写价格信息记录', () => {
  let state = storeMod.createInitialState();
  const draftPr = state.purchaseRequests.find(p => p.status === '新建') || state.purchaseRequests[0];

  ({ state } = storeMod.applyBusinessAction(state, { type: 'SUBMIT_PR_TO_POOL', id: draftPr.id }));
  const updatedPr = state.purchaseRequests.find(p => p.id === draftPr.id);
  assert.equal(updatedPr.status, '已转需求');

  const firstLine = { ...updatedPr.items[0], prNo: updatedPr.prNo };
  let rfq;
  ({ state, result: rfq } = storeMod.applyBusinessAction(state, {
    type: 'CONVERT_DEMAND_TO_RFQ',
    items: [firstLine],
  }));
  assert.ok(rfq.rfqNo.startsWith('PE'));

  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SUBMIT_SUPPLIER_QUOTE',
    rfqId: rfq.id,
    supplierEls: '31015852',
    updates: [{ materialCode: firstLine.materialCode, priceGross: 11.3, deliveryDate: '2026-12-15' }],
  }));

  const beforePcCount = state.priceRecords.length;
  ({ state } = storeMod.applyBusinessAction(state, { type: 'AWARD_RFQ', rfqId: rfq.id, mode: 'lowest' }));
  const awardedRfq = state.enquiries.find(e => e.id === rfq.id);
  assert.equal(awardedRfq.status, '已定价');
  assert.equal(state.priceRecords.length, beforePcCount + 1);
  assert.equal(state.priceRecords[0].sourceDocNo, rfq.rfqNo);
});

test('双端订单与ASN收货、IQC质检、凭证冲销/退货冻结、对账开票全链路P2P闭环与单据追踪', () => {
  let state = storeMod.createInitialState();

  // 1. 需求池转采购订单
  const pr = state.purchaseRequests[0];
  let po;
  ({ state, result: po } = storeMod.applyBusinessAction(state, {
    type: 'CONVERT_DEMAND_TO_PO',
    prId: pr.id,
    lineNo: pr.items[0].lineNo,
    qty: 200,
    supplierEls: '31015852',
  }));
  assert.ok(po.poNo.startsWith('PO'));

  // 2. 采购发布PO -> 供应商拒绝交期 -> 采购升版V2 -> 供应商确认
  ({ state } = storeMod.applyBusinessAction(state, { type: 'PUBLISH_PO', id: po.id }));
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SUPPLIER_REJECT_PO_LINES',
    id: po.id,
    lineNos: [1],
    rejectReason: '拒绝交期',
    respParty: '采购方',
    respReason: '晶圆排产紧张需顺延3天',
  }));
  assert.equal(state.purchaseOrders.find(p => p.id === po.id).orderStatus, '待采购确认');

  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'BUYER_UPGRADE_PO_VERSION',
    id: po.id,
    newReqDate: '2026-12-20',
    note: '同意顺延交期升版V2',
  }));
  assert.equal(state.purchaseOrders.find(p => p.id === po.id).version, 2);

  ({ state } = storeMod.applyBusinessAction(state, { type: 'SUPPLIER_CONFIRM_PO', id: po.id }));
  const confirmedPo = state.purchaseOrders.find(p => p.id === po.id);
  assert.equal(confirmedPo.orderStatus, '已确认');

  // 3. 供应商创建ASN发货单 -> 门岗到货确认 -> 仓库收货生成101凭证与CK来料检测单
  let dn;
  ({ state, result: dn } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_ASN_SHIPMENT',
    supplierEls: '31015852',
    supplierName: '深圳纳芯微源半导体有限公司',
    lines: [{
      line_no: 1,
      po_no: confirmedPo.poNo,
      po_line: 1,
      material_code: confirmedPo.items[0].materialCode,
      material_name: confirmedPo.items[0].materialName,
      ship_qty: 200,
      received_qty: 0,
      unit: confirmedPo.items[0].unit,
      price_gross: confirmedPo.items[0].priceGross,
    }],
  }));
  assert.equal(dn.status, '发货在途');

  ({ state } = storeMod.applyBusinessAction(state, { type: 'CONFIRM_ARRIVAL', ids: [dn.id] }));
  assert.equal(state.deliveryNotes.find(d => d.id === dn.id).status, '已到货');

  let vn;
  ({ state, result: vn } = storeMod.applyBusinessAction(state, { type: 'RECEIVE_ASN', dnId: dn.id }));
  assert.ok(vn.voucherNo.startsWith('VN'));

  // 若触发了IQC质检，完成合格判定后凭证转正常
  if (vn.status === '质检中') {
    const ck = state.incomingChecks.find(c => c.voucherNo === vn.voucherNo);
    assert.ok(ck, 'Should auto-create incoming check CK');
    ({ state } = storeMod.applyBusinessAction(state, {
      type: 'RECORD_IQC_RESULT',
      id: ck.id,
      decision: '接收',
      failQty: 0,
    }));
  }
  const activeVn = state.vouchers.find(v => v.id === vn.id);
  assert.equal(activeVn.status, '正常');

  // 4. 验证冲销收货生成102/-负数凭证，且冲销凭证自身禁止二次冲销
  let revVn;
  ({ state, result: revVn } = storeMod.applyBusinessAction(state, {
    type: 'REVERSE_VOUCHER',
    id: activeVn.id,
    qty: 20,
  }));
  assert.equal(revVn.moveCode, '102');
  assert.equal(revVn.direction, '-');
  assert.equal(revVn.qty, -20);
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'REVERSE_VOUCHER', id: revVn.id, qty: 10 });
  }, /仅正常状态的收货\(101\)凭证允许冲销/);

  // 5. 创建销售对账单(SR) -> 采购确认 -> 供应商录入发票 -> 采购确认发票
  let rec;
  ({ state, result: rec } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_RECONCILIATION',
    side: 'supplier',
    supplierEls: '31015852',
  }));
  assert.ok(rec.reconNo.startsWith('SR'));
  assert.equal(rec.status, '待采购确认');

  ({ state } = storeMod.applyBusinessAction(state, { type: 'CONFIRM_RECONCILIATION', id: rec.id, accept: true }));
  assert.equal(state.reconciliations.find(r => r.id === rec.id).status, '待开票');

  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SUBMIT_RECON_INVOICE',
    id: rec.id,
    invNo: '88990011',
    amountGross: rec.shouldInvoiceAmount,
  }));
  assert.equal(state.reconciliations.find(r => r.id === rec.id).status, '发票待确认');

  ({ state } = storeMod.applyBusinessAction(state, { type: 'APPROVE_RECON_INVOICE', id: rec.id, accept: true }));
  assert.equal(state.reconciliations.find(r => r.id === rec.id).status, '发票已确认');

  // 6. 单据全链路追踪树验证
  const chain = storeMod.buildDocTraceChain(state, confirmedPo.poNo);
  const stages = new Set(chain.map(n => n.stage));
  assert.ok(stages.has('demand'));
  assert.ok(stages.has('order'));
  assert.ok(stages.has('logistics'));
  assert.ok(stages.has('voucher'));
  assert.ok(stages.has('finance'));
});

test('全量路由SSR渲染零崩溃校验：采购端76路由 + 供应商端29路由共105个页面100%可渲染', async () => {
  const React = await import('react');
  const { renderToString } = await import('react-dom/server');

  const { WorkbenchPages } = await viteServer.ssrLoadModule('/src/pages/WorkbenchPages.jsx');
  const { BaseAndSupplierPages } = await viteServer.ssrLoadModule('/src/pages/BaseAndSupplierPages.jsx');
  const { DemandAndSourcingPages } = await viteServer.ssrLoadModule('/src/pages/DemandAndSourcingPages.jsx');
  const { ContractAndOrderPages } = await viteServer.ssrLoadModule('/src/pages/ContractAndOrderPages.jsx');
  const { LogisticsAndQualityPages } = await viteServer.ssrLoadModule('/src/pages/LogisticsAndQualityPages.jsx');
  const { FinanceAndPerfPages } = await viteServer.ssrLoadModule('/src/pages/FinanceAndPerfPages.jsx');
  const { PlatformAndReportPages } = await viteServer.ssrLoadModule('/src/pages/PlatformAndReportPages.jsx');

  const BASE_SUPPLIER_KEYS = new Set([
    'matCategories', 'materials', 'priceRecords', 'exchangeRates',
    'inviteRegister', 'replaceRegister', 'quaReview', 'supplierAccess',
    'accessStrategy', 'supplierMaster', 'supplierChange', 'certifications',
    'supProfile', 'supQuaAccess', 'supSampleAccess',
  ]);
  const DEMAND_SOURCING_KEYS = new Set([
    'purchaseRequests', 'demandPool', 'enquiries', 'enquirySubstitute',
    'ebiddings', 'tenders', 'bidEval', 'evalTemplates', 'evalRegulations',
    'specialists', 'sourcingQuaReview', 'clarifications', 'mentorings',
  ]);
  const CONTRACT_ORDER_KEYS = new Set(['contracts', 'purchaseOrders', 'orderItems', 'deliveryPlans']);
  const LOGISTICS_QUALITY_KEYS = new Set([
    'deliveryNotices', 'shipments', 'arrivalManage', 'receivingManage',
    'orderLineReceiving', 'returnManage', 'vouchers', 'deliveryAddresses',
    'incomingChecks', 'rectifications',
  ]);
  const FINANCE_PERF_KEYS = new Set([
    'reconciliations', 'addCosts', 'deductCosts', 'paymentApplies',
    'buyerInvoiceProfiles', 'sellerInvoiceProfiles', 'supInvoices',
    'perfNorms', 'perfTemplates', 'qtyTolerances', 'timeTolerances',
    'otdReport', 'timeWindows', 'batchQualityReport', 'perfAssessments', 'perfReports',
  ]);

  const initial = storeMod.createInitialState();
  const noop = () => {};

  const pickComp = pageKey => {
    if (['home', 'mySchedule', 'workplaceBoard', 'personalSettings'].includes(pageKey)) return WorkbenchPages;
    if (BASE_SUPPLIER_KEYS.has(pageKey)) return BaseAndSupplierPages;
    if (DEMAND_SOURCING_KEYS.has(pageKey)) return DemandAndSourcingPages;
    if (CONTRACT_ORDER_KEYS.has(pageKey)) return ContractAndOrderPages;
    if (LOGISTICS_QUALITY_KEYS.has(pageKey)) return LogisticsAndQualityPages;
    if (FINANCE_PERF_KEYS.has(pageKey)) return FinanceAndPerfPages;
    return PlatformAndReportPages;
  };

  let renderedCount = 0;

  for (const pageKey of Object.keys(menusMod.BUYER_ROUTE_MAP)) {
    const Comp = pickComp(pageKey);
    const ctx = {
      pageKey,
      role: 'buyer',
      docId: null,
      currentSupplier: initial.suppliers[0],
      currentUser: initial.buyerAccounts[0],
      navigate: noop,
      notify: noop,
      openPortal: noop,
      openDocTrace: noop,
      openBpmFlow: noop,
      openImChat: noop,
      openPreview: noop,
      openAsnPrint: noop,
      onElsClick: noop,
    };
    const html = renderToString(
      React.createElement(storeMod.SrmStoreProvider, null, React.createElement(Comp, { ctx }))
    );
    assert.ok(html.length > 40, `Buyer route ${pageKey} rendered empty HTML`);
    renderedCount += 1;
  }

  for (const pageKey of Object.keys(menusMod.SUPPLIER_ROUTE_MAP)) {
    const Comp = pickComp(pageKey);
    const ctx = {
      pageKey,
      role: 'supplier',
      docId: null,
      currentSupplier: initial.suppliers[0],
      currentUser: initial.supplierAccounts[0],
      navigate: noop,
      notify: noop,
      openPortal: noop,
      openDocTrace: noop,
      openBpmFlow: noop,
      openImChat: noop,
      openPreview: noop,
      openAsnPrint: noop,
      onElsClick: noop,
    };
    const html = renderToString(
      React.createElement(storeMod.SrmStoreProvider, null, React.createElement(Comp, { ctx }))
    );
    assert.ok(html.length > 40, `Supplier route ${pageKey} rendered empty HTML`);
    renderedCount += 1;
  }

  assert.equal(renderedCount, Object.keys(menusMod.BUYER_ROUTE_MAP).length + Object.keys(menusMod.SUPPLIER_ROUTE_MAP).length);
});

/* ============================================================================
 * 阶段二C 新增核心 P0/P1 自动化回归测试套件（Test 7 ~ Test 17）
 * ========================================================================== */

test('同步 dispatch 返回值校验：SrmStoreProvider 调用 dispatch 同步返回新建单据而非 null', async () => {
  const React = await import('react');
  const { renderToString } = await import('react-dom/server');

  let capturedStore = null;
  function Probe() {
    capturedStore = storeMod.useSrmStore();
    return React.createElement('div', null, 'probe');
  }

  renderToString(
    React.createElement(storeMod.SrmStoreProvider, null, React.createElement(Probe))
  );
  assert.ok(capturedStore && typeof capturedStore.dispatch === 'function', 'Should capture store API');

  const pr = capturedStore.state.purchaseRequests[0];
  const createdPo = capturedStore.dispatch({
    type: 'CONVERT_DEMAND_TO_PO',
    prId: pr.id,
    lineNo: pr.items[0].lineNo,
    qty: 100,
    supplierEls: '31015852',
  });
  assert.ok(createdPo && createdPo.poNo && createdPo.poNo.startsWith('PO'), 'dispatch must synchronously return created PO');
});

test('HANDLE_BPM_TASK 审批双向回写源单：PA付款申请、AMSM准入单回写及已结束禁撤回守卫', () => {
  let state = storeMod.createInitialState();

  // 1. 审批通过 PA202612020002 -> 同步回写 paymentApplies
  const paBefore = state.paymentApplies.find(p => p.paNo === 'PA202612020002');
  assert.ok(paBefore, 'Seed PA202612020002 must exist');
  assert.equal(paBefore.approvalStatus, '审批中');

  let res;
  ({ state, result: res } = storeMod.applyBusinessAction(state, {
    type: 'HANDLE_BPM_TASK',
    docNo: 'PA202612020002',
    mode: 'approve',
    opinion: '同意大促备料预付',
  }));
  assert.equal(res?.task?.box, 'done');
  assert.equal(res?.syncInfo?.approvalStatus, '审批通过');
  const paAfter = state.paymentApplies.find(p => p.paNo === 'PA202612020002');
  assert.equal(paAfter.approvalStatus, '审批通过');

  // 已结束任务禁止撤回
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'HANDLE_BPM_TASK',
      taskId: res.task.id,
      mode: 'withdraw',
    });
  }, /流程已结束/);

  // 2. 审批通过供应商准入 AMSM202611280001 -> 准入单通过且潜在供应商转合格
  const amsmTask = state.bpmTasks.find(t => t.bizNo === 'AMSM202611280001');
  assert.ok(amsmTask, 'Seed AMSM202611280001 BPM task must exist');
  ({ state, result: res } = storeMod.applyBusinessAction(state, {
    type: 'HANDLE_BPM_TASK',
    taskId: amsmTask.id,
    mode: 'approve',
    opinion: '准入复核通过',
  }));
  assert.equal(res?.syncInfo?.entity, '供应商准入');
  const accessList = state.supplierAccesses || state.supplierAccessList || [];
  const updatedAccess = accessList.find(a => a.accessNo === 'AMSM202611280001');
  assert.equal(updatedAccess.approvalStatus, '审批通过');
  const promotedSup = state.suppliers.find(s => s.elsAccount === updatedAccess.supplierEls);
  assert.equal(promotedSup.stage, '合格供应商');
});

test('供应商6模块精细冻结守卫：冻结采购订单/送货收货/寻源/对账/付款拦截并支持解冻放行', () => {
  let state = storeMod.createInitialState();
  const supEls = '31015852';
  const po1 = state.purchaseOrders.find(p => p.poNo === 'PO202612020001');
  const poConfirmed = state.purchaseOrders.find(p => p.supplierEls === supEls && p.orderStatus === '已确认');
  const pr = state.purchaseRequests[0];

  // 使用 SupplierFreezeModal 实际写入的 6 模块键名进行精细冻结
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SAVE_SUPPLIER_FREEZE',
    supplierId: supEls,
    frozenModules: ['寻源', '采购订单', '送货/收货', '对账', '付款'],
    orgScope: 'ALL',
    reason: 'IQC风险临时全面管控',
  }));

  // 1) 寻源拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'SUBMIT_SUPPLIER_QUOTE',
      rfqId: state.enquiries[0].id,
      supplierEls: supEls,
      updates: [{ materialCode: state.enquiries[0].items[0].materialCode, priceGross: 18.0 }],
    });
  }, /冻结/);

  // 2) 采购订单拦截（同时校验需求池转单 + PO发布/供方确认）
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CONVERT_DEMAND_TO_PO',
      prId: pr.id,
      lineNo: pr.items[0].lineNo,
      qty: 100,
      supplierEls: supEls,
    });
  }, /冻结/);
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'SUPPLIER_CONFIRM_PO', id: po1.id });
  }, /冻结/);

  // 3) 送货/收货拦截（创建ASN）
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_ASN_SHIPMENT',
      supplierEls: supEls,
      lines: [{
        po_no: poConfirmed.poNo,
        po_line: 1,
        material_code: poConfirmed.items[0].materialCode,
        material_name: poConfirmed.items[0].materialName,
        ship_qty: 10,
      }],
    });
  }, /冻结/);

  // 4) 对账拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_RECONCILIATION',
      side: 'buyer',
      supplierEls: supEls,
    });
  }, /冻结/);

  // 5) 付款拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_PAYMENT_APPLY',
      form: { supplierEls: supEls, payType: '预付款', amountGross: 1000, sourceDocNo: poConfirmed.poNo },
    });
  }, /冻结/);

  // 解冻后业务放行
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SAVE_SUPPLIER_FREEZE',
    supplierId: supEls,
    frozenModules: [],
    orgScope: 'ALL',
    reason: '复核通过解除管控',
  }));
  const { result: confirmed } = storeMod.applyBusinessAction(state, { type: 'SUPPLIER_CONFIRM_PO', id: po1.id });
  assert.equal(confirmed.orderStatus, '已确认');
});

test('供方拆批持久化与已确认锁行：拆批数量须守恒、确认后持久保存且禁止再拒绝或整单退回', () => {
  let state = storeMod.createInitialState();
  const po = state.purchaseOrders.find(p => p.poNo === 'PO202612020001');
  assert.ok(po && po.deliveryPlans.length >= 2);

  const line1Plans = po.deliveryPlans.filter(dp => dp.lineNo === 1);
  const otherPlans = po.deliveryPlans.filter(dp => dp.lineNo !== 1);
  const badPlans = [
    { ...line1Plans[0], planQty: 1000 },
    ...line1Plans.slice(1),
    ...otherPlans,
  ];
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'SUPPLIER_CONFIRM_PO',
      id: po.id,
      updatedPlans: badPlans,
    });
  }, /须等于订单数量/);

  // 将第1行第1批 3000 拆为 1500 + 1500（合计仍=6000）
  const splitPlans = [
    { ...line1Plans[0], planQty: 1500, undeliveredQty: 1500 },
    { ...line1Plans[0], planNo: `${line1Plans[0].planNo}-S2`, planDate: '2026-12-18', planQty: 1500, undeliveredQty: 1500 },
    ...line1Plans.slice(1),
    ...otherPlans,
  ];
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SUPPLIER_CONFIRM_PO',
    id: po.id,
    updatedPlans: splitPlans,
    sellerRemark: '第一批拆两车发运',
  }));

  const savedPo = state.purchaseOrders.find(p => p.id === po.id);
  assert.equal(savedPo.orderStatus, '已确认');
  assert.equal(savedPo.deliveryPlans.filter(dp => dp.lineNo === 1).length, line1Plans.length + 1);
  assert.ok(savedPo.deliveryPlans.every(dp => dp.confirmStatus === '已确认'));

  // 已确认锁行：禁止按行拒绝 & 禁止整单退回
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'SUPPLIER_REJECT_PO_LINES',
      id: po.id,
      lineNos: [1],
      rejectReason: '拒绝交期',
    });
  }, /已确认.*禁止再拒绝/);

  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'SUPPLIER_RETURN_WHOLE_PO',
      id: po.id,
      reason: '产能不足',
    });
  }, /已确认订单不支持直接退回/);
});

test('PO 多行升版不串改单价：仅更新指定 lineUpdates 行单价与交期并保留 V1 快照', () => {
  let state = storeMod.createInitialState();
  const po = state.purchaseOrders.find(p => p.poNo === 'PO202612020001');
  assert.ok(po.items.length >= 2);
  const line1OldPrice = po.items[0].priceGross;
  const line2OldPrice = po.items[1].priceGross;
  const line2OldDate = po.items[1].reqDate;

  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'BUYER_UPGRADE_PO_VERSION',
    id: po.id,
    lineUpdates: [{ lineNo: 1, priceGross: 13.0, reqDate: '2026-12-22' }],
    note: '仅调整第1行GaN芯片价格与交期',
  }));

  const upgraded = state.purchaseOrders.find(p => p.id === po.id);
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.publishStatus, '变更已发布');
  assert.equal(upgraded.items[0].priceGross, 13.0);
  assert.equal(upgraded.items[0].reqDate, '2026-12-22');
  assert.equal(upgraded.items[1].priceGross, line2OldPrice, 'Line 2 price must NOT be overwritten');
  assert.equal(upgraded.items[1].reqDate, line2OldDate, 'Line 2 date must NOT be overwritten');
  assert.equal(upgraded.prevVersionSnapshot.version, 1);
  assert.equal(upgraded.prevVersionSnapshot.items[0].priceGross, line1OldPrice);
});

test('ASN 真实单价带出、超发拦截与发货在途作废回滚在途量', () => {
  let state = storeMod.createInitialState();
  // 先确认 PO202612020001（含税单价 12.50，订单数量 6000，已发 0）
  const po = state.purchaseOrders.find(p => p.poNo === 'PO202612020001');
  ({ state } = storeMod.applyBusinessAction(state, { type: 'SUPPLIER_CONFIRM_PO', id: po.id }));

  // 1. 超发拦截（发 6500 > 订单量 6000）
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_ASN_SHIPMENT',
      supplierEls: po.supplierEls,
      lines: [{
        po_no: po.poNo,
        po_line: 1,
        material_code: po.items[0].materialCode,
        material_name: po.items[0].materialName,
        ship_qty: 6500,
      }],
    });
  }, /超出可发余量/);

  // 2. 不传 price_gross 自动继承 PO 真实单价 12.50，并回写 shippedQty 与 inTransitQty
  let dn;
  ({ state, result: dn } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_ASN_SHIPMENT',
    supplierEls: po.supplierEls,
    lines: [{
      po_no: po.poNo,
      po_line: 1,
      material_code: po.items[0].materialCode,
      material_name: po.items[0].materialName,
      ship_qty: 1000,
    }],
  }));
  assert.equal(dn.items[0].price_gross, po.items[0].priceGross);
  const poAfterShip = state.purchaseOrders.find(p => p.id === po.id);
  assert.equal(poAfterShip.items[0].shippedQty, 1000);
  const totalInTransit = poAfterShip.deliveryPlans.filter(d => d.lineNo === 1).reduce((s, d) => s + d.inTransitQty, 0);
  assert.equal(totalInTransit, 1000);

  // 3. 作废发货在途 ASN 自动回滚 shippedQty 与 inTransitQty
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'VOID_ASN_SHIPMENT',
    id: dn.id,
    reason: '车牌变更重打发货单',
  }));
  assert.equal(state.deliveryNotes.find(d => d.id === dn.id).status, '已作废');
  const poAfterVoid = state.purchaseOrders.find(p => p.id === po.id);
  assert.equal(poAfterVoid.items[0].shippedQty, 0);
  const inTransitAfterVoid = poAfterVoid.deliveryPlans.filter(d => d.lineNo === 1).reduce((s, d) => s + d.inTransitQty, 0);
  assert.equal(inTransitAfterVoid, 0);

  // 已作废不可二次作废
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'VOID_ASN_SHIPMENT', id: dn.id });
  }, /仅「发货在途」单据允许作废/);
});

test('凭证累计冲销上限校验与退货创建冻结/取消退货自动解冻守卫', () => {
  let state = storeMod.createInitialState();
  const vn = state.vouchers.find(v => v.status === '正常' && v.moveCode === '101' && v.reconFlag === '未对账');
  assert.ok(vn, 'Must have an unreconciled normal 101 voucher');
  const origQty = Math.abs(Number(vn.qty));

  // 分两次累计冲销直至上限
  const half = Math.floor(origQty / 2);
  ({ state } = storeMod.applyBusinessAction(state, { type: 'REVERSE_VOUCHER', id: vn.id, qty: half }));
  // 超出剩余可冲销余量应拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'REVERSE_VOUCHER', id: vn.id, qty: origQty - half + 1 });
  }, /超出可冲销余量/);
  // 冲销剩余部分至满额
  ({ state } = storeMod.applyBusinessAction(state, { type: 'REVERSE_VOUCHER', id: vn.id, qty: origQty - half }));
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'REVERSE_VOUCHER', id: vn.id, qty: 1 });
  }, /累计冲销已达原数量/);

  // 另取一条未对账正常凭证测试：凭证转退货自动冻结 -> 取消退货自动解冻恢复正常
  const state2 = storeMod.createInitialState();
  const vn2 = state2.vouchers.find(v => v.status === '正常' && v.moveCode === '101' && v.reconFlag === '未对账');
  let retRes;
  let s2;
  ({ state: s2, result: retRes } = storeMod.applyBusinessAction(state2, {
    type: 'CREATE_RETURN_FROM_VOUCHER',
    voucherIds: [vn2.id],
    reason: '外观抽检异常',
  }));
  assert.equal(s2.vouchers.find(v => v.id === vn2.id).status, '冻结');

  ({ state: s2 } = storeMod.applyBusinessAction(s2, {
    type: 'CANCEL_RETURN_ORDER',
    id: retRes.id,
    nextStatus: '作废',
    reason: '复判让步接收撤销退货',
  }));
  assert.equal(s2.returnOrders.find(t => t.id === retRes.id).status, '作废');
  assert.equal(s2.vouchers.find(v => v.id === vn2.id).status, '正常');
});

test('对账作废释放凭证/费用/扣款锁与付款申请(PA)发票状态及未付余额强校验', () => {
  let state = storeMod.createInitialState();

  // 1. 作废 REC-01 (PR202611280001) -> 关联凭证 VN202611200005、附加费用 AC202611220002、扣款 DC202611250001 全部恢复未对账
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'VOID_OR_DELETE_RECONCILIATION',
    id: 'REC-01',
    mode: 'void',
    reason: '单价差异重新对账',
  }));
  assert.equal(state.reconciliations.find(r => r.id === 'REC-01').status, '已作废');
  assert.equal(state.vouchers.find(v => v.voucherNo === 'VN202611200005').reconFlag, '未对账');
  assert.equal(state.addCosts.find(a => a.acNo === 'AC202611220002').reconFlag, '未对账');
  assert.equal(state.deductCosts.find(d => d.dcNo === 'DC202611250001').reconFlag, '未对账');

  // 2. REC-02 (SR202611260002) 当前为「发票待确认」，禁止直接发起月结款付款申请
  const rec2 = state.reconciliations.find(r => r.id === 'REC-02');
  assert.equal(rec2.status, '发票待确认');
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_PAYMENT_APPLY',
      form: { supplierEls: rec2.supplierEls, payType: '月结款', sourceDocNo: rec2.reconNo, amountGross: 10000 },
    });
  }, /仅【发票已确认】对账单允许申请月结/);

  // 确认发票后 -> 超出剩余未付额应拦截 -> 合法金额成功
  ({ state } = storeMod.applyBusinessAction(state, { type: 'APPROVE_RECON_INVOICE', id: 'REC-02', accept: true }));
  const confirmedRec2 = state.reconciliations.find(r => r.id === 'REC-02');
  assert.equal(confirmedRec2.status, '发票已确认');
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_PAYMENT_APPLY',
      form: { supplierEls: confirmedRec2.supplierEls, payType: '月结款', sourceDocNo: confirmedRec2.reconNo, amountGross: confirmedRec2.unpaidAmount + 500 },
    });
  }, /超过剩余未付金额/);

  const { result: pa } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_PAYMENT_APPLY',
    form: { supplierEls: confirmedRec2.supplierEls, payType: '月结款', sourceDocNo: confirmedRec2.reconNo, amountGross: 50000 },
    submitForApproval: true,
  });
  assert.ok(pa.paNo.startsWith('PA'));
  assert.equal(pa.approvalStatus, '审批中');
});

test('绩效考评 PT 5维真实加权算分、五维贡献之和守恒与 1对N 自动拆单 BG', () => {
  let state = storeMod.createInitialState();
  const pt = state.performance.assessments.find(a => a.status !== '评分完成') || state.performance.assessments[0];
  assert.ok(pt && pt.vendors.length >= 1);

  // 注入显式不均匀的 5 维得分验证真实加权算分
  pt.vendors[0].dimScores = { cost: 90, delivery: 80, quality: 70, tech: 100, service: 60 };
  const prevReportCount = state.performance.reports.length;

  let res;
  ({ state, result: res } = storeMod.applyBusinessAction(state, {
    type: 'COMPLETE_PERF_ASSESSMENT',
    id: pt.id,
  }));
  const donePt = state.performance.assessments.find(a => a.id === pt.id);
  assert.equal(donePt.status, '评分完成');
  assert.ok(res.createdCount >= 1);
  assert.equal(state.performance.reports.length, prevReportCount + res.createdCount);

  const bg = state.performance.reports.find(r => r.ptNo === pt.ptNo && r.supplierEls === pt.vendors[0].supplierEls);
  assert.ok(bg && bg.bgNo.startsWith('BG'));
  // 五维整数分项之和严格等于综合总分
  assert.equal(bg.costScore + bg.deliveryScore + bg.qualityScore + bg.techScore + bg.serviceScore, bg.score);
  // 回写供应商主数据 perfGrade
  const sup = state.suppliers.find(s => s.elsAccount === bg.supplierEls);
  assert.equal(sup.perfGrade, bg.grade);
});

test('需求池单行多供方配额拆分转单(CONVERT_DEMAND_TO_PO)与寻源资质审查(AUDIT_SOURCING_QUA)三单回写', () => {
  let state = storeMod.createInitialState();
  const pr = state.purchaseRequests[0];
  const line = pr.items[0]; // qty 12000, orderedQty 0

  // 1. 累计转单超剩余量拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CONVERT_DEMAND_TO_PO',
      allocations: [
        { prId: pr.id, lineNo: line.lineNo, qty: 8000, supplierEls: '31015852' },
        { prId: pr.id, lineNo: line.lineNo, qty: 5000, supplierEls: '31026801' },
      ],
    });
  }, /不能超过剩余可转数量/);

  // 2. 合法拆分两家供应商 -> 生成2张不同单号 PO，PR行 orderedQty 正确累加
  let orders;
  ({ state, result: orders } = storeMod.applyBusinessAction(state, {
    type: 'CONVERT_DEMAND_TO_PO',
    allocations: [
      { prId: pr.id, lineNo: line.lineNo, qty: 7000, supplierEls: '31015852' },
      { prId: pr.id, lineNo: line.lineNo, qty: 5000, supplierEls: '31026801' },
    ],
  }));
  assert.ok(Array.isArray(orders) && orders.length === 2);
  assert.notEqual(orders[0].poNo, orders[1].poNo);
  const updatedLine = state.purchaseRequests.find(p => p.id === pr.id).items.find(i => i.lineNo === line.lineNo);
  assert.equal(updatedLine.orderedQty, 12000);
  assert.equal(updatedLine.lineStatus, '全部转订单');

  // 3. 寻源资质审查(AUDIT_SOURCING_QUA)同时回写 PE / EB / ZB 三类寻源单
  const testSup = state.suppliers.find(s => s.elsAccount === '31061908');
  const pe = state.enquiries[0];
  const eb = state.ebiddings[0];
  const zb = state.tenders[0];
  state.sourcingQuaReviews.push(
    { id: 'SQR-T-PE', reviewNo: 'SQR202612039001', sourceNo: pe.rfqNo, supplierEls: testSup.elsAccount, supplierName: testSup.name, status: '待审查' },
    { id: 'SQR-T-EB', reviewNo: 'SQR202612039002', sourceNo: eb.ebNo, supplierEls: testSup.elsAccount, supplierName: testSup.name, status: '待审查' },
    { id: 'SQR-T-ZB', reviewNo: 'SQR202612039003', sourceNo: zb.tenderNo, supplierEls: testSup.elsAccount, supplierName: testSup.name, status: '待审查' },
  );

  ({ state } = storeMod.applyBusinessAction(state, { type: 'AUDIT_SOURCING_QUA', id: 'SQR-T-PE', pass: true }));
  ({ state } = storeMod.applyBusinessAction(state, { type: 'AUDIT_SOURCING_QUA', id: 'SQR-T-EB', pass: true }));
  ({ state } = storeMod.applyBusinessAction(state, { type: 'AUDIT_SOURCING_QUA', id: 'SQR-T-ZB', pass: true }));

  assert.ok(state.enquiries.find(e => e.id === pe.id).quotes.some(q => q.supplierEls === testSup.elsAccount));
  assert.ok(state.ebiddings.find(e => e.id === eb.id).suppliers.some(s => s.supplierEls === testSup.elsAccount));
  assert.ok(state.tenders.find(t => t.id === zb.id).bidders.some(b => b.supplierEls === testSup.elsAccount));
});

test('buildDocTraceChain 全链路多分支图谱追踪与供方视角路由映射', () => {
  const state = storeMod.createInitialState();

  // 1. 从 PO202612020001 展开：PR + 合同 CN + PO + TZ
  const buyerChain = storeMod.buildDocTraceChain(state, 'PO202612020001', 'buyer');
  const buyerTypes = new Set(buyerChain.map(n => n.type));
  assert.ok(buyerTypes.has('采购申请'));
  assert.ok(buyerTypes.has('采购合同'));
  assert.ok(buyerTypes.has('采购订单'));
  assert.ok(buyerTypes.has('送货通知'));

  // 2. 供方视角路由映射：采购申请标记 readonlyInRole=true，销售订单/ASN 路由正确映射
  const supChain = storeMod.buildDocTraceChain(state, 'PO202611290002', 'supplier');
  const prNode = supChain.find(n => n.stage === 'demand');
  if (prNode) assert.equal(prNode.readonlyInRole, true);
  const asnNode = supChain.find(n => n.type === 'ASN发货单');
  assert.ok(asnNode && asnNode.route === 'shipments');
  assert.ok(supChain.some(n => n.type === '销售订单'));

  // 3. 退货/8D/财务链条（从对账单 PR202611280001 展开：凭证 + 对账单 + 附加费用 + 扣款单）
  const recChain = storeMod.buildDocTraceChain(state, 'PR202611280001', 'buyer');
  assert.ok(recChain.some(n => n.type === '采购对账单'));
  assert.ok(recChain.some(n => n.type === '附加费用单'));
  assert.ok(recChain.some(n => n.type.startsWith('扣款单')));
});

/* ============================================================================
 * 阶段二C 专项回归测试：覆盖全部核心 P0/P1 业务逻辑与守卫闭环
 * ========================================================================== */

test('回归01：SrmStoreProvider 同步 dispatch 立即返回业务单据结果（不因 React 19 批处理返回 null）', async () => {
  const React = await import('react');
  const { renderToString } = await import('react-dom/server');
  let capturedApi = null;
  function Probe() {
    capturedApi = storeMod.useSrmStore();
    return React.createElement('div', null, capturedApi.state.tenant.elsAccount);
  }
  renderToString(React.createElement(storeMod.SrmStoreProvider, null, React.createElement(Probe)));
  assert.ok(capturedApi && typeof capturedApi.dispatch === 'function');

  const pr = capturedApi.state.purchaseRequests.find(r => r.id === 'PR-01');
  const createdPo = capturedApi.dispatch({
    type: 'CONVERT_DEMAND_TO_PO',
    prId: pr.id,
    lineNo: 10,
    qty: 100,
    supplierEls: '31015852',
  });
  assert.ok(createdPo && createdPo.poNo && createdPo.poNo.startsWith('PO'), 'dispatch must synchronously return created PO');
});

test('回归02：HANDLE_BPM_TASK 审批通过/拒绝双向回写源单（付款申请PA与供应商准入AMSM）及终审防撤回守卫', () => {
  let state = storeMod.createInitialState();

  // 1. 审批通过 PA202612020002 -> 付款申请 approvalStatus 变为审批通过，且任务转入已办
  let res1;
  ({ state, result: res1 } = storeMod.applyBusinessAction(state, {
    type: 'HANDLE_BPM_TASK',
    docNo: 'PA202612020002',
    mode: 'approve',
    opinion: '同意大促备料预付',
  }));
  assert.equal(res1.task.box, 'done');
  assert.equal(res1.syncInfo.entity, '付款申请');
  const pa = state.paymentApplies.find(p => p.paNo === 'PA202612020002');
  assert.equal(pa.approvalStatus, '审批通过');
  assert.equal(pa.status, '未付清');

  // 已结束流程禁止撤回
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'HANDLE_BPM_TASK', taskId: res1.task.id, mode: 'withdraw' });
  }, /流程已结束，不支持撤销审批/);

  // 2. 审批通过 AMSM202611280001 -> 准入单审批通过且潜在供方(31074041)晋升合格供应商
  let res2;
  ({ state, result: res2 } = storeMod.applyBusinessAction(state, {
    type: 'HANDLE_BPM_TASK',
    docNo: 'AMSM202611280001',
    mode: 'approve',
    opinion: '准入复核合格',
  }));
  assert.equal(res2.syncInfo.entity, '供应商准入');
  const sup = state.suppliers.find(s => s.elsAccount === '31074041');
  assert.equal(sup.stage, '合格供应商');
  assert.ok(sup.erpCode, 'Promoted supplier should receive ERP code');
});

test('回归03：供应商6模块精细冻结守卫（与UI冻结弹窗实际Key对齐并全链路拦截）', () => {
  let state = storeMod.createInitialState();
  const targetEls = '31015852';

  // 按 SupplierFreezeModal 真实保存的6个模块Key执行精细化冻结
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SAVE_SUPPLIER_FREEZE',
    supplierId: targetEls,
    frozenModules: ['注册', '寻源', '采购订单', '送货/收货', '对账', '付款'],
    orgScope: 'ALL',
    reason: 'IQC批次异常临时全业务管控',
  }));

  const sup = state.suppliers.find(s => s.elsAccount === targetEls);
  assert.equal(sup.frozenModules.length, 6);
  assert.ok(sup.freezeLogs.length >= 1);

  // 1) 寻源拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CONVERT_DEMAND_TO_RFQ',
      items: [{ ...state.purchaseRequests[0].items[0], prNo: 'PR202612010001' }],
      supplierElsList: [targetEls],
    });
  }, /精细化冻结/);

  // 2) 需求池转PO拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CONVERT_DEMAND_TO_PO',
      prId: 'PR-01',
      lineNo: 10,
      qty: 100,
      supplierEls: targetEls,
    });
  }, /精细化冻结/);

  // 3) 手工新建/发布PO拦截（关键：UI写入 Key='采购订单' 必须拦截 orderLogisticsActions 的 '订单管理' 校验）
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'PUBLISH_PO',
      id: 'PO-01',
    });
  }, /精细化冻结/);

  // 4) 创建ASN发货单拦截（关键：UI写入 Key='送货/收货' 必须拦截 orderLogisticsActions 的 '送货管理' 校验）
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_ASN_SHIPMENT',
      supplierEls: targetEls,
      supplierName: sup.name,
      lines: [{ line_no: 1, po_no: 'PO202611290002', po_line: 2, material_code: 'IC-PD-2388', ship_qty: 100 }],
    });
  }, /精细化冻结/);

  // 5) 对账拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_RECONCILIATION',
      side: 'buyer',
      supplierEls: targetEls,
    });
  }, /精细化冻结/);

  // 6) 付款申请拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_PAYMENT_APPLY',
      form: { supplierEls: targetEls, payType: '预付款', amountGross: 10000, sourceDocNo: 'PO202611290002' },
    });
  }, /精细化冻结/);

  // 全部解冻后恢复正常
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SAVE_SUPPLIER_FREEZE',
    supplierId: targetEls,
    frozenModules: [],
    orgScope: 'ALL',
    reason: '整改验证通过解冻',
  }));
  const checkOk = storeMod.checkSupplierFrozen(state, targetEls, '订单管理');
  assert.equal(checkOk.ok, true);
});

test('回归04：供方拆批持久化与已确认订单锁行守卫（P0-QA01）', () => {
  let state = storeMod.createInitialState();
  const po0 = state.purchaseOrders.find(p => p.id === 'PO-01');
  const line1Plans = po0.deliveryPlans.filter(dp => dp.lineNo === 1);
  const line2Plans = po0.deliveryPlans.filter(dp => dp.lineNo === 2);
  assert.equal(line1Plans.length, 2);

  // 拆批数量之和与订单行数量(6000)不等时必须拦截
  const invalidPlans = [
    { ...line1Plans[0], planQty: 1500 },
    { ...line1Plans[0], planNo: 'DP-SPLIT-BAD', planQty: 1000 },
    line1Plans[1],
    ...line2Plans,
  ];
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'SUPPLIER_CONFIRM_PO',
      id: 'PO-01',
      updatedPlans: invalidPlans,
    });
  }, /须等于订单数量/);

  // 合法拆批(3000 -> 1500 + 1500，合计6000)整单确认后持久写入 store
  const validPlans = [
    { ...line1Plans[0], planQty: 1500, undeliveredQty: 1500 },
    { ...line1Plans[0], planNo: 'DP-SPLIT-2', planDate: '2026-12-18', planQty: 1500, undeliveredQty: 1500 },
    line1Plans[1],
    ...line2Plans,
  ];
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'SUPPLIER_CONFIRM_PO',
    id: 'PO-01',
    updatedPlans: validPlans,
    sellerRemark: '按3批次排产发货',
  }));
  const confirmed = state.purchaseOrders.find(p => p.id === 'PO-01');
  assert.equal(confirmed.orderStatus, '已确认');
  assert.equal(confirmed.deliveryPlans.filter(dp => dp.lineNo === 1).length, 3);
  assert.equal(confirmed.deliveryPlans.every(dp => dp.confirmStatus === '已确认'), true);
  assert.equal(confirmed.sellerRemark, '按3批次排产发货');

  // 已确认行与订单严格锁死，禁止再拒绝或整单退回
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'SUPPLIER_REJECT_PO_LINES',
      id: 'PO-01',
      lineNos: [1],
      rejectReason: '拒绝交期',
    });
  }, /已确认.*禁止再拒绝/);
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'SUPPLIER_RETURN_WHOLE_PO',
      id: 'PO-01',
      reason: '尝试退回已确认订单',
    });
  }, /已确认订单不支持直接退回/);
});

test('回归05：PO多行升版(BUYER_UPGRADE_PO_VERSION)按行精准改价，绝不串改其他行单价', () => {
  let state = storeMod.createInitialState();
  const before = state.purchaseOrders.find(p => p.id === 'PO-01');
  assert.equal(before.items.length, 2);
  assert.equal(before.items[0].priceGross, 12.5);
  assert.equal(before.items[1].priceGross, 5.6);

  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'BUYER_UPGRADE_PO_VERSION',
    id: 'PO-01',
    lineUpdates: [{ lineNo: 1, priceGross: 13.0, reqDate: '2026-12-22' }],
    note: '仅调整第1行GaN芯片含税单价至13.00',
  }));
  const upgraded = state.purchaseOrders.find(p => p.id === 'PO-01');
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.items[0].priceGross, 13.0);
  assert.equal(upgraded.items[0].reqDate, '2026-12-22');
  assert.equal(upgraded.items[1].priceGross, 5.6, 'Line 2 unit price MUST NOT be overwritten');
  assert.ok(upgraded.prevVersionSnapshot && upgraded.prevVersionSnapshot.version === 1);
  assert.ok(upgraded.changeLogs.length >= 1);
});

test('回归06：ASN真实PO单价回填、超发拦截与作废回滚在途/已发数量', () => {
  let state = storeMod.createInitialState();
  // PO-02 第2行 IC-PD-2388: orderQty=4000, shippedQty=0, receivedQty=1500, priceGross=5.6
  // 超发(>4000)必须拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_ASN_SHIPMENT',
      supplierEls: '31015852',
      supplierName: '深圳纳芯微源半导体有限公司',
      lines: [{ line_no: 1, po_no: 'PO202611290002', po_line: 2, material_code: 'IC-PD-2388', ship_qty: 4500 }],
    });
  }, /超出可发余量/);

  // 缺省 price_gross 必须自动取 PO 行真实单价 5.6
  let dn;
  ({ state, result: dn } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_ASN_SHIPMENT',
    supplierEls: '31015852',
    supplierName: '深圳纳芯微源半导体有限公司',
    lines: [{ line_no: 1, po_no: 'PO202611290002', po_line: 2, material_code: 'IC-PD-2388', ship_qty: 1000 }],
  }));
  assert.equal(dn.items[0].price_gross, 5.6);
  const poAfterShip = state.purchaseOrders.find(p => p.poNo === 'PO202611290002');
  assert.equal(poAfterShip.items[1].shippedQty, 1000);
  const dpAfterShip = poAfterShip.deliveryPlans.find(dp => dp.lineNo === 2);
  assert.equal(dpAfterShip.inTransitQty, 1000);

  // 作废ASN回滚 shippedQty 与 inTransitQty
  ({ state } = storeMod.applyBusinessAction(state, { type: 'VOID_ASN_SHIPMENT', id: dn.id, reason: '装车批次误发' }));
  const voided = state.deliveryNotes.find(d => d.id === dn.id);
  assert.equal(voided.status, '已作废');
  const poAfterVoid = state.purchaseOrders.find(p => p.poNo === 'PO202611290002');
  assert.equal(poAfterVoid.items[1].shippedQty, 0);
  assert.equal(poAfterVoid.deliveryPlans.find(dp => dp.lineNo === 2).inTransitQty, 0);
});

test('回归07：物料凭证累计冲销上限守卫与退货取消解冻原凭证', () => {
  let state = storeMod.createInitialState();
  // VN-02: qty=1500, status='正常', moveCode='101'
  ({ state } = storeMod.applyBusinessAction(state, { type: 'REVERSE_VOUCHER', id: 'VN-02', qty: 1000 }));
  assert.equal(state.vouchers.find(v => v.id === 'VN-02').reversedQty, 1000);

  // 第二次冲销超过余量(500)必须拦截
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'REVERSE_VOUCHER', id: 'VN-02', qty: 600 });
  }, /超出可冲销余量/);

  // 退货通知冻结原凭证 VN-03 -> 作废退货后解冻恢复正常
  let ret;
  ({ state, result: ret } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_RETURN_FROM_VOUCHER',
    voucherIds: ['VN-03'],
    reason: '外观划伤抽检退货',
  }));
  assert.equal(state.vouchers.find(v => v.id === 'VN-03').status, '冻结');

  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'CANCEL_RETURN_ORDER',
    id: ret.id,
    nextStatus: '作废',
    reason: '产线评估让步接收',
  }));
  assert.equal(state.returnOrders.find(r => r.id === ret.id).status, '作废');
  assert.equal(state.vouchers.find(v => v.id === 'VN-03').status, '正常');

  // 再次转退货 -> 供应商拒绝退回('已退回')同样自动解冻原凭证
  let ret2;
  ({ state, result: ret2 } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_RETURN_FROM_VOUCHER',
    voucherIds: ['VN-03'],
    reason: '二次抽检不良',
  }));
  assert.equal(state.vouchers.find(v => v.id === 'VN-03').status, '冻结');
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'CANCEL_RETURN_ORDER',
    id: ret2.id,
    nextStatus: '已退回',
    reason: '供方提供合格复检报告异议退回',
  }));
  assert.equal(state.returnOrders.find(r => r.id === ret2.id).status, '已退回');
  assert.equal(state.vouchers.find(v => v.id === 'VN-03').status, '正常');
});

test('回归08：对账作废释放凭证/费用/扣款锁与付款申请(PA)状态及余额校验', () => {
  let state = storeMod.createInitialState();

  // 1) 已确认发票的对账单 REC-03 禁止作废
  assert.throws(() => {
    storeMod.applyBusinessAction(state, { type: 'VOID_OR_DELETE_RECONCILIATION', id: 'REC-03', mode: 'void' });
  }, /发票已确认的对账单禁止直接作废/);

  // 2) 作废待确认对账单 REC-01 必须释放其关联凭证 VN-05/附加费用/扣款为【未对账】
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'VOID_OR_DELETE_RECONCILIATION',
    id: 'REC-01',
    mode: 'void',
    reason: '单价尾差重算对账',
  }));
  assert.equal(state.reconciliations.find(r => r.id === 'REC-01').status, '已作废');
  assert.equal(state.vouchers.find(v => v.voucherNo === 'VN202611200005').reconFlag, '未对账');

  // 3) 月结付款申请强校验：非【发票已确认】对账单 REC-02 禁止申请月结款
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_PAYMENT_APPLY',
      form: { supplierEls: '31037902', payType: '月结款', sourceDocNo: 'SR202611260002', amountGross: 50000 },
    });
  }, /仅【发票已确认】对账单允许申请月结/);

  // 4) 已确认发票的对账单 REC-03(unpaid=138000) 超额申请拦截，合法金额成功且清账后精准扣减余额
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CREATE_PAYMENT_APPLY',
      form: { supplierEls: '31026801', payType: '月结款', sourceDocNo: 'PR202610280003', amountGross: 150000 },
    });
  }, /超过剩余未付金额/);

  let pa;
  ({ state, result: pa } = storeMod.applyBusinessAction(state, {
    type: 'CREATE_PAYMENT_APPLY',
    form: { supplierEls: '31026801', payType: '月结款', sourceDocNo: 'PR202610280003', amountGross: 50000 },
    submitForApproval: true,
  }));
  ({ state } = storeMod.applyBusinessAction(state, { type: 'HANDLE_BPM_TASK', docNo: pa.paNo, mode: 'approve' }));
  ({ state } = storeMod.applyBusinessAction(state, { type: 'MARK_PAYMENT_PAID', id: pa.id }));
  assert.equal(state.reconciliations.find(r => r.id === 'REC-03').unpaidAmount, 88000);
});

test('回归09：绩效考评PT五维加权真实算分与1对N拆单BG（五维分项和严格等于总分）', () => {
  let state = storeMod.createInitialState();
  const ptBefore = state.performance.assessments.find(p => p.id === 'PT-02');
  assert.equal(ptBefore.status, '评分中');
  const beforeBgCount = state.performance.reports.length;

  let res;
  ({ state, result: res } = storeMod.applyBusinessAction(state, { type: 'COMPLETE_PERF_ASSESSMENT', id: 'PT-02' }));
  assert.equal(res.createdCount, ptBefore.vendors.length);
  assert.equal(state.performance.assessments.find(p => p.id === 'PT-02').status, '评分完成');
  assert.equal(state.performance.reports.length, beforeBgCount + ptBefore.vendors.length);

  const generatedBgs = state.performance.reports.filter(r => r.ptNo === 'PT20261202');
  assert.equal(generatedBgs.length, 2);
  for (const bg of generatedBgs) {
    const dimSum = bg.costScore + bg.deliveryScore + bg.qualityScore + bg.techScore + bg.serviceScore;
    assert.equal(dimSum, bg.score, `BG ${bg.bgNo} 5-dim sum (${dimSum}) must equal score (${bg.score})`);
    const sup = state.suppliers.find(s => s.elsAccount === bg.supplierEls);
    assert.equal(sup.perfGrade, bg.grade);
  }
});

test('回归10：需求池单行多供方配额拆单与寻源资质审查(SQR)三单自动回写', () => {
  let state = storeMod.createInitialState();

  // 1) 同一PR行超剩余量拆单必须拦截（PR-01 line 20 剩余 5000）
  assert.throws(() => {
    storeMod.applyBusinessAction(state, {
      type: 'CONVERT_DEMAND_TO_PO',
      allocations: [
        { prId: 'PR-01', lineNo: 20, qty: 3000, supplierEls: '31015852' },
        { prId: 'PR-01', lineNo: 20, qty: 2500, supplierEls: '31026801' },
      ],
    });
  }, /不能超过剩余可转数量/);

  // 2) 合法多供方拆单 -> 按供应商生成2张不同单号PO并更新PR已转数量与行状态
  let pos;
  ({ state, result: pos } = storeMod.applyBusinessAction(state, {
    type: 'CONVERT_DEMAND_TO_PO',
    allocations: [
      { prId: 'PR-01', lineNo: 20, qty: 3000, supplierEls: '31015852' },
      { prId: 'PR-01', lineNo: 20, qty: 2000, supplierEls: '31026801' },
    ],
  }));
  assert.equal(pos.length, 2);
  assert.notEqual(pos[0].poNo, pos[1].poNo);
  const prLine20 = state.purchaseRequests.find(r => r.id === 'PR-01').items.find(i => i.lineNo === 20);
  assert.equal(prLine20.orderedQty, 10000);
  assert.equal(prLine20.lineStatus, '全部转订单');

  // 3) SQR-01 (来源 PE202612020004, 供方 31074041) 审查通过自动写入询价单报价池；补造 EB/ZB SQR 同步验证三单回写
  ({ state } = storeMod.applyBusinessAction(state, {
    type: 'AUDIT_SOURCING_QUA',
    id: 'SQR-01',
    pass: true,
    remark: '符合公开询价资质要求',
  }));
  const pe4 = state.enquiries.find(e => e.rfqNo === 'PE202612020004');
  assert.ok(pe4.quotes.some(q => q.supplierEls === '31074041'), 'SQR approval must insert supplier into PE quotes');

  state.sourcingQuaReviews.push(
    { id: 'SQR-EB-TEST', reviewNo: 'SQR202612030091', sourceType: '电子竞价', sourceNo: 'EB202612020001', supplierEls: '31074041', supplierName: '珠海冠宇微电子代理有限公司', status: '未审查' },
    { id: 'SQR-ZB-TEST', reviewNo: 'SQR202612030092', sourceType: '公开招标', sourceNo: 'ZB202612020002', supplierEls: '31074041', supplierName: '珠海冠宇微电子代理有限公司', status: '未审查' },
  );
  ({ state } = storeMod.applyBusinessAction(state, { type: 'AUDIT_SOURCING_QUA', id: 'SQR-EB-TEST', pass: true }));
  ({ state } = storeMod.applyBusinessAction(state, { type: 'AUDIT_SOURCING_QUA', id: 'SQR-ZB-TEST', pass: true }));
  assert.ok(state.ebiddings.find(e => e.ebNo === 'EB202612020001').suppliers.some(s => s.supplierEls === '31074041'));
  assert.ok(state.tenders.find(t => t.tenderNo === 'ZB202612020002').bidders.some(b => b.supplierEls === '31074041'));
});

test('回归11：buildDocTraceChain 全链路图谱与双端角色路由映射校验', () => {
  const state = storeMod.createInitialState();

  // 1) 从 PO202611150001 追溯到收货凭证、对账单、附加费用、扣款与合同
  const buyerChain = storeMod.buildDocTraceChain(state, 'PO202611150001', 'buyer');
  const types = new Set(buyerChain.map(n => n.type));
  assert.ok(types.has('采购订单'));
  assert.ok(buyerChain.some(n => n.type.includes('物料凭证')));
  assert.ok(buyerChain.some(n => n.type.includes('对账单')));

  // 2) 从 PR202612010001 追溯并验证供方角色下采购专属节点(PR/PC)标记 readonlyInRole=true，收货节点映射至 shipments
  const prBuyerChain = storeMod.buildDocTraceChain(state, 'PR202612010001', 'buyer');
  assert.ok(prBuyerChain.some(n => n.no === 'PR202612010001' && !n.readonlyInRole));
  assert.ok(prBuyerChain.some(n => n.no === 'PO202612020001'));

  const supChain = storeMod.buildDocTraceChain(state, 'PO202611290002', 'supplier');
  assert.ok(supChain.some(n => n.type === '销售订单' && n.no === 'PO202611290002'));
  assert.ok(supChain.some(n => n.type === 'ASN发货单' && n.route === 'shipments'));
  for (const n of supChain) {
    if (n.type === '采购申请' || n.type === '价格信息记录') {
      assert.equal(n.readonlyInRole, true, `Supplier role must mark ${n.type} readonlyInRole=true`);
      assert.equal(n.route, null);
    }
  }
});
