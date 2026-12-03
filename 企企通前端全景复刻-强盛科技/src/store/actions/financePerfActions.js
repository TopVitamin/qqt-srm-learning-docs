// 财务协同（库存对账、附加费用、扣款、发票、付款）与绩效管理领域原子动作处理器
import {
  appendAuditLog, assertSupplierNotFrozen, calcReconFormula, nextDocNo, NOW_STR, pushMessage, selectUnreconciledItems, TODAY,
} from '../auditHelpers.js';

function releaseReconFlags(next, rec) {
  const vnNos = new Set((rec.voucherItems || []).map(v => v.voucherNo));
  const acNos = new Set((rec.addCostItems || []).map(a => a.acNo));
  const dcNos = new Set((rec.deductItems || []).map(d => d.dcNo));
  (next.vouchers || []).forEach(v => { if (vnNos.has(v.voucherNo)) v.reconFlag = '未对账'; });
  (next.addCosts || []).forEach(a => { if (acNos.has(a.acNo)) a.reconFlag = '未对账'; });
  (next.deductCosts || []).forEach(d => { if (dcNos.has(d.dcNo)) d.reconFlag = '未对账'; });
}

function recomputeReconTotals(rec) {
  const receiptGross = Number((rec.voucherItems || []).reduce((s, v) => s + Number(v.amountGross || 0), 0).toFixed(4));
  const addCostAmount = Number((rec.addCostItems || []).reduce((s, a) => s + Number(a.amountGross || 0), 0).toFixed(4));
  const invoiceDeduct = Number((rec.deductItems || []).filter(d => d.deductMode === '票扣').reduce((s, d) => s + Number(d.amountGross || 0), 0).toFixed(4));
  const accountDeduct = Number((rec.deductItems || []).filter(d => d.deductMode === '账扣').reduce((s, d) => s + Number(d.amountGross || 0), 0).toFixed(4));
  const maxPrepay = Math.max(0, receiptGross + addCostAmount - invoiceDeduct - accountDeduct);
  const safePrepay = Math.max(0, Math.min(maxPrepay, Number(rec.prepayOffset) || 0));
  const calc = calcReconFormula({
    receiptGross,
    addCostAmount,
    invoiceDeduct,
    accountDeduct,
    prepayOffset: safePrepay,
  });
  Object.assign(rec, {
    receiptGross,
    addCostAmount,
    invoiceDeduct,
    accountDeduct,
    prepayOffset: Number(safePrepay.toFixed(4)),
    ...calc,
    unpaidAmount: Math.max(0, Number(calc.payableAmount)),
  });
  return rec;
}

export function calcGradeFromScore(score) {
  const s = Number(score) || 0;
  if (s >= 80) return 'A';
  if (s >= 70) return 'B';
  if (s >= 60) return 'C';
  return 'D';
}

export function handleFinancePerfAction(next, action, actor) {
  switch (action.type) {
    /* ========================= 库存对账管理 ========================= */
    case 'CREATE_RECONCILIATION': {
      const {
        side = 'buyer',
        supplierEls,
        startDate,
        endDate,
        companyCode,
        purchaseOrg,
        prepayOffset = 0,
        saveAsDraft = false,
        needSynergy = '是',
        excludedVoucherIds = [],
        excludedAddCostIds = [],
        excludedDeductIds = [],
        attachments = [],
      } = action;

      const sup = next.suppliers.find(s => s.elsAccount === supplierEls) || next.suppliers[0];
      assertSupplierNotFrozen(next, sup.elsAccount, '财务对账');

      const prefix = side === 'supplier' ? 'SR' : 'PR';
      const reconNo = nextDocNo(prefix, next.reconciliations.map(r => r.reconNo));
      const { vouchers: rawVns, addCosts: rawAcs, deductCosts: rawDcs } = selectUnreconciledItems(next, {
        supplierEls: sup.elsAccount,
        companyCode: companyCode || undefined,
        purchaseOrg: purchaseOrg || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });

      const vns = rawVns.filter(v => !excludedVoucherIds.includes(v.id));
      const acs = rawAcs.filter(a => !excludedAddCostIds.includes(a.id));
      const dcs = rawDcs.filter(d => !excludedDeductIds.includes(d.id));

      const receiptGross = Number(vns.reduce((s, v) => s + Number(v.amountGross || 0), 0).toFixed(4));
      const addCostAmount = Number(acs.reduce((s, a) => s + Number(a.amountGross || 0), 0).toFixed(4));
      const invoiceDeduct = Number(dcs.filter(d => d.deductMode === '票扣').reduce((s, d) => s + Number(d.amountGross || 0), 0).toFixed(4));
      const accountDeduct = Number(dcs.filter(d => d.deductMode === '账扣').reduce((s, d) => s + Number(d.amountGross || 0), 0).toFixed(4));

      const maxPrepay = Math.max(0, receiptGross + addCostAmount - invoiceDeduct - accountDeduct);
      const safePrepay = Math.max(0, Math.min(maxPrepay, Number(prepayOffset) || 0));
      const calc = calcReconFormula({
        receiptGross,
        addCostAmount,
        invoiceDeduct,
        accountDeduct,
        prepayOffset: safePrepay,
      });

      vns.forEach(v => { v.reconFlag = '已对账'; });
      acs.forEach(a => { a.reconFlag = '已对账'; });
      dcs.forEach(d => { d.reconFlag = '已对账'; });

      const noSynergyAutoConfirm = !saveAsDraft && side === 'buyer' && needSynergy === '否';
      const status = saveAsDraft
        ? '新建'
        : noSynergyAutoConfirm
        ? '待开票'
        : (side === 'supplier' ? '待采购确认' : '待供应商确认');

      const linkedPrepayPa = (next.paymentApplies || []).find(
        p => p.supplierEls === sup.elsAccount && p.payType === '预付款' && p.status !== '作废'
      );

      const rec = {
        id: `REC-${Date.now()}`,
        reconNo,
        initiatorEls: side === 'supplier' ? sup.elsAccount : next.tenant.elsAccount,
        supplierEls: sup.elsAccount,
        supplierErp: sup.erpCode || 'V20260101',
        supplierName: sup.name,
        status,
        publishStatus: saveAsDraft ? '未发布' : '已发布',
        buyerConfirmStatus: saveAsDraft ? '待确认' : (side === 'supplier' ? '待确认' : '采购已确认'),
        supplierConfirmStatus: saveAsDraft
          ? '未发送'
          : noSynergyAutoConfirm
          ? '免协同自动确认'
          : (side === 'supplier' ? '供应商已确认' : '待确认'),
        invoiceConfirmStatus: '未确认',
        invoiceStatus: '未开票',
        needSynergy,
        rejectReason: '',
        startDate: startDate || '2026-11-01',
        endDate: endDate || TODAY,
        companyCode: companyCode || 'G01_深圳强盛科技股份有限公司',
        purchaseOrg: purchaseOrg || 'C01_强盛集团战略采购中心',
        currency: '人民币',
        baseCurrency: '人民币',
        exchangeRate: 1,
        paymentTerms: sup.paymentTerms || '60 DAYS AMS',
        taxCode: 'J13',
        taxRate: 13,
        receiptGross,
        addCostAmount,
        prepayOffset: safePrepay,
        accountDeduct,
        invoiceDeduct,
        ...calc,
        invoicedAmount: 0,
        unpaidAmount: Math.max(0, calc.payableAmount),
        voucherItems: vns.map(v => ({
          voucherNo: v.voucherNo, lineNo: v.lineNo, moveCode: v.moveCode, direction: v.direction,
          qty: v.qty, poNo: v.poNo, materialCode: v.materialCode, materialName: v.materialName,
          priceGross: v.priceGross, amountGross: v.amountGross,
        })),
        addCostItems: acs.map(a => ({ acNo: a.acNo, feeType: a.feeType, amountGross: a.amountGross })),
        deductItems: dcs.map(d => ({ dcNo: d.dcNo, deductMode: d.deductMode, amountGross: d.amountGross, reason: d.reason })),
        prepayItems: safePrepay > 0 ? [{
          id: `PP-${Date.now()}`,
          paNo: linkedPrepayPa?.paNo || '前期预付余额',
          supplierEls: sup.elsAccount,
          prepayTotal: linkedPrepayPa?.amountGross || safePrepay,
          currentOffset: safePrepay,
          remainOffset: Math.max(0, (linkedPrepayPa?.amountGross || safePrepay) - safePrepay),
          currency: '人民币',
        }] : [],
        invoices: [],
        invoiceReversals: [],
        attachments: attachments.length ? attachments : [],
      };

      next.reconciliations.unshift(rec);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/reconciliation/create',
        content: `${side === 'supplier' ? '供方' : '采方'}创建对账单 ${reconNo}（结算额 ¥${calc.settlementAmount.toFixed(2)}，状态：${rec.status}）`,
        docNo: reconNo,
        actionType: saveAsDraft ? '保存对账草稿' : '发起对账',
      });
      if (!saveAsDraft) {
        pushMessage(next, {
          senderEls: side === 'supplier' ? sup.elsAccount : '31088801',
          sender: actor,
          receiverRole: side === 'supplier' ? 'buyer' : 'supplier',
          supplierEls: sup.elsAccount,
          title: `【对账单待确认】${reconNo} 结算总额 ¥${calc.settlementAmount.toFixed(2)}`,
          content: `含 ${vns.length} 笔凭证、${acs.length} 笔附加费、${dcs.length} 笔扣款，请及时核对确认。`,
          bizType: '库存对账管理',
          actionType: '发布对账单',
          route: 'reconciliations',
          docNo: reconNo,
        });
      }
      return { state: next, result: rec };
    }

    case 'UPDATE_DRAFT_RECONCILIATION': {
      const { id, patch = {}, addVoucherNos = [], removeVoucherNos = [], addCostNos = [], removeAddCostNos = [], addDeductNos = [], removeDeductNos = [], publishNow = false, side = 'buyer' } = action;
      const rec = next.reconciliations.find(r => r.id === id);
      if (!rec) return { state: next, result: null };
      if (!['新建', '采购拒绝', '供应商拒绝'].includes(rec.status)) {
        throw new Error('仅新建或已退回状态的对账单支持编辑调整');
      }

      if (patch.startDate) rec.startDate = patch.startDate;
      if (patch.endDate) rec.endDate = patch.endDate;
      if (patch.companyCode) rec.companyCode = patch.companyCode;
      if (patch.purchaseOrg) rec.purchaseOrg = patch.purchaseOrg;
      if (patch.paymentTerms) rec.paymentTerms = patch.paymentTerms;
      if (patch.prepayOffset !== undefined) rec.prepayOffset = Number(patch.prepayOffset) || 0;

      // 移除行并释放 reconFlag
      if (removeVoucherNos.length) {
        rec.voucherItems = (rec.voucherItems || []).filter(v => !removeVoucherNos.includes(v.voucherNo));
        (next.vouchers || []).forEach(v => { if (removeVoucherNos.includes(v.voucherNo)) v.reconFlag = '未对账'; });
      }
      if (removeAddCostNos.length) {
        rec.addCostItems = (rec.addCostItems || []).filter(a => !removeAddCostNos.includes(a.acNo));
        (next.addCosts || []).forEach(a => { if (removeAddCostNos.includes(a.acNo)) a.reconFlag = '未对账'; });
      }
      if (removeDeductNos.length) {
        rec.deductItems = (rec.deductItems || []).filter(d => !removeDeductNos.includes(d.dcNo));
        (next.deductCosts || []).forEach(d => { if (removeDeductNos.includes(d.dcNo)) d.reconFlag = '未对账'; });
      }

      // 补充提取行并锁定 reconFlag
      for (const vNo of addVoucherNos) {
        const vn = (next.vouchers || []).find(v => v.voucherNo === vNo && v.status === '正常' && v.reconFlag === '未对账');
        if (vn && !rec.voucherItems.some(x => x.voucherNo === vn.voucherNo)) {
          vn.reconFlag = '已对账';
          rec.voucherItems.push({
            voucherNo: vn.voucherNo, lineNo: vn.lineNo, moveCode: vn.moveCode, direction: vn.direction,
            qty: vn.qty, poNo: vn.poNo, materialCode: vn.materialCode, materialName: vn.materialName,
            priceGross: vn.priceGross, amountGross: vn.amountGross,
          });
        }
      }
      for (const acNo of addCostNos) {
        const ac = (next.addCosts || []).find(a => a.acNo === acNo && a.status === '已确认' && a.reconFlag === '未对账');
        if (ac && !rec.addCostItems.some(x => x.acNo === ac.acNo)) {
          ac.reconFlag = '已对账';
          rec.addCostItems.push({ acNo: ac.acNo, feeType: ac.feeType, amountGross: ac.amountGross });
        }
      }
      for (const dcNo of addDeductNos) {
        const dc = (next.deductCosts || []).find(d => d.dcNo === dcNo && d.status === '已确认' && d.reconFlag === '未对账');
        if (dc && !rec.deductItems.some(x => x.dcNo === dc.dcNo)) {
          dc.reconFlag = '已对账';
          rec.deductItems.push({ dcNo: dc.dcNo, deductMode: dc.deductMode, amountGross: dc.amountGross, reason: dc.reason });
        }
      }

      recomputeReconTotals(rec);
      const linkedPrepayPa = (next.paymentApplies || []).find(
        p => p.supplierEls === rec.supplierEls && p.payType === '预付款' && p.status !== '作废'
      );
      rec.prepayItems = rec.prepayOffset > 0 ? [{
        id: `PP-${rec.id}`,
        paNo: linkedPrepayPa?.paNo || '前期预付余额',
        supplierEls: rec.supplierEls,
        prepayTotal: linkedPrepayPa?.amountGross || rec.prepayOffset,
        currentOffset: rec.prepayOffset,
        remainOffset: Math.max(0, (linkedPrepayPa?.amountGross || rec.prepayOffset) - rec.prepayOffset),
        currency: '人民币',
      }] : [];

      if (publishNow) {
        rec.publishStatus = '已发布';
        rec.rejectReason = '';
        if (side === 'supplier' || rec.reconNo.startsWith('SR')) {
          rec.status = '待采购确认';
          rec.supplierConfirmStatus = '供应商已确认';
          rec.buyerConfirmStatus = '待确认';
        } else {
          rec.status = '待供应商确认';
          rec.buyerConfirmStatus = '采购已确认';
          rec.supplierConfirmStatus = '待确认';
        }
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/reconciliation/update',
        content: `${publishNow ? '重新发布' : '编辑更新'}对账单 ${rec.reconNo}，重算结算金额 ¥${rec.settlementAmount.toFixed(2)} / 应付 ¥${rec.payableAmount.toFixed(2)}`,
        docNo: rec.reconNo,
        actionType: publishNow ? '重新发布对账' : '编辑草稿',
      });
      return { state: next, result: rec };
    }

    case 'VOID_OR_DELETE_RECONCILIATION': {
      const { id, mode = 'void', reason = '' } = action;
      const rec = next.reconciliations.find(r => r.id === id);
      if (!rec) return { state: next, result: null };
      if (rec.status === '发票已确认') {
        throw new Error('发票已确认的对账单禁止直接作废或删除');
      }
      const hasActivePa = (next.paymentApplies || []).some(
        p => p.status !== '作废' && (p.sourceDocNo === rec.reconNo || (p.items || []).some(it => it.sourceDocNo === rec.reconNo))
      );
      if (hasActivePa) {
        throw new Error('该对账单已关联有效付款申请，无法作废或删除');
      }

      // 关键守卫：释放关联凭证/附加费用/扣款的对账锁
      releaseReconFlags(next, rec);

      if (mode === 'delete') {
        if (rec.status !== '新建') throw new Error('仅新建状态对账单允许物理删除');
        next.reconciliations = next.reconciliations.filter(r => r.id !== id);
      } else {
        rec.status = '已作废';
        rec.rejectReason = reason || '手工执行作废并释放关联凭证';
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/reconciliation/void',
        content: `${mode === 'delete' ? '删除' : '作废'}对账单 ${rec.reconNo}，已释放关联凭证/费用/扣款为【未对账】${reason ? `（原因：${reason}）` : ''}`,
        docNo: rec.reconNo,
        actionType: mode === 'delete' ? '删除对账单' : '作废对账单',
      });
      return { state: next, result: rec };
    }

    case 'CONFIRM_RECONCILIATION': {
      const { id, accept, side = 'buyer', reason = '' } = action;
      const rec = next.reconciliations.find(r => r.id === id);
      if (rec) {
        if (accept) {
          rec.status = '待开票';
          rec.buyerConfirmStatus = '采购已确认';
          rec.supplierConfirmStatus = '供应商已确认';
          rec.rejectReason = '';
        } else {
          const isSup = side === 'supplier';
          rec.status = isSup ? '供应商拒绝' : '采购拒绝';
          if (isSup) rec.supplierConfirmStatus = '供应商拒绝';
          else rec.buyerConfirmStatus = '采购拒绝';
          rec.rejectReason = reason || '双方核对存在差异退回修改';
        }
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/reconciliation/confirm',
          content: `对账单 ${rec.reconNo} 确认结果：【${rec.status}】${rec.rejectReason ? `，原因：${rec.rejectReason}` : ''}`,
          docNo: rec.reconNo,
          actionType: rec.status,
        });
        pushMessage(next, {
          senderEls: side === 'supplier' ? rec.supplierEls : '31088801',
          sender: actor,
          receiverRole: side === 'supplier' ? 'buyer' : 'supplier',
          supplierEls: rec.supplierEls,
          title: `【对账单${rec.status}】${rec.reconNo}`,
          content: accept ? '双方对账已确认一致，请供应商维护并发送增值税专用发票。' : `退回原因：${rec.rejectReason}`,
          bizType: '库存对账管理',
          actionType: rec.status,
          route: 'reconciliations',
          docNo: rec.reconNo,
        });
      }
      return { state: next, result: rec || null };
    }

    case 'SUBMIT_RECON_INVOICE': {
      const { id, invCode, invNo, invDate, amountGross, remark = '月度货款结算数电专票', saveDraftOnly = false } = action;
      const rec = next.reconciliations.find(r => r.id === id);
      if (!rec) return { state: next, result: null };

      const amt = Number(amountGross ?? rec.shouldInvoiceAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new Error('发票含税金额必须大于 0');
      }
      const cleanInvNo = String(invNo || Math.floor(10000000 + Math.random() * 89999999)).trim();
      if (!cleanInvNo) throw new Error('请填写发票号码');

      const dup = (next.reconciliations || []).some(r =>
        r.status !== '已作废' && (r.invoices || []).some(inv => inv.invNo === cleanInvNo && inv.status !== '已退回')
      );
      if (dup) {
        throw new Error(`发票号码 ${cleanInvNo} 已存在，请勿重复录入`);
      }

      const buyerTitle = (next.invoiceProfiles?.buyer || []).find(b => b.company === rec.companyCode)?.companyName
        || next.tenant?.companyName
        || '深圳强盛科技股份有限公司';

      rec.invoices = rec.invoices || [];
      rec.invoices.push({
        invCode: String(invCode || '044032600881').trim(),
        invNo: cleanInvNo,
        invDate: invDate || TODAY,
        title: buyerTitle,
        taxRate: `${rec.taxRate ?? 13}%`,
        text: remark,
        amountGross: Number(amt.toFixed(4)),
        status: saveDraftOnly ? '新建' : '待确认',
      });
      rec.invoicedAmount = Number(rec.invoices.reduce((s, i) => s + Number(i.amountGross || 0), 0).toFixed(4));

      if (!saveDraftOnly) {
        rec.invoiceStatus = '已开票';
        rec.invoiceConfirmStatus = '待确认';
        rec.status = '发票待确认';
        rec.invoices.forEach(i => { if (i.status === '新建') i.status = '待确认'; });
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/reconciliation/submitInvoice',
        content: `对账单 ${rec.reconNo} ${saveDraftOnly ? '暂存' : '提交'}增值税专票（发票号 ${cleanInvNo}，金额 ¥${amt.toFixed(2)}）`,
        docNo: rec.reconNo,
        actionType: saveDraftOnly ? '暂存发票明细' : '供方提交发票',
      });
      if (!saveDraftOnly) {
        pushMessage(next, {
          senderEls: rec.supplierEls,
          sender: actor,
          receiverRole: 'buyer',
          title: `【发票待确认】对账单 ${rec.reconNo} 已提交专票 ¥${rec.invoicedAmount.toFixed(2)}`,
          content: `发票号 ${cleanInvNo}，请AP财务核验税率与价税勾稽后确认。`,
          bizType: '库存对账管理',
          actionType: '发票提交',
          route: 'reconciliations',
          docNo: rec.reconNo,
        });
      }
      return { state: next, result: rec };
    }

    case 'SEND_RECON_INVOICES': {
      const { id } = action;
      const rec = next.reconciliations.find(r => r.id === id);
      if (!rec) return { state: next, result: null };
      if (!(rec.invoices || []).length) {
        throw new Error('请先通过【新增】或【OCR识别添加】录入至少一张增值税专用发票');
      }
      const totalInv = Number(rec.invoices.reduce((s, i) => s + Number(i.amountGross || 0), 0).toFixed(4));
      const diff = Math.abs(totalInv - Number(rec.shouldInvoiceAmount || 0));
      if (diff > 1) {
        throw new Error(`已录发票总额(¥${totalInv.toFixed(2)})与应开票金额(¥${Number(rec.shouldInvoiceAmount).toFixed(2)})差额超过 ¥1.00，请核对后再发送`);
      }
      rec.invoicedAmount = totalInv;
      rec.invoiceStatus = '已开票';
      rec.invoiceConfirmStatus = '待确认';
      rec.status = '发票待确认';
      rec.invoices.forEach(i => { i.status = '待确认'; });
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/reconciliation/sendInvoices',
        content: `对账单 ${rec.reconNo} 发票发送确认（共 ${rec.invoices.length} 张，合计 ¥${totalInv.toFixed(2)}）`,
        docNo: rec.reconNo,
        actionType: '发票发送确认',
      });
      return { state: next, result: rec };
    }

    case 'APPROVE_RECON_INVOICE': {
      const { id, accept, reason = '' } = action;
      const rec = next.reconciliations.find(r => r.id === id);
      if (rec) {
        rec.status = accept ? '发票已确认' : '待开票';
        rec.invoiceConfirmStatus = accept ? '已确认' : '已退回';
        rec.rejectReason = accept ? '' : (reason || '票面信息有误，请重开');
        rec.invoices.forEach(i => { i.status = accept ? '已确认' : '已退回'; });
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/reconciliation/approveInvoice',
          content: `采购AP审核对账单 ${rec.reconNo} 发票：【${rec.invoiceConfirmStatus}】${!accept && reason ? `（${reason}）` : ''}`,
          docNo: rec.reconNo,
          actionType: accept ? '发票确认通过' : '发票退回',
        });
        pushMessage(next, {
          senderEls: '31088801',
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: rec.supplierEls,
          title: `【发票${rec.invoiceConfirmStatus}】对账单 ${rec.reconNo}`,
          content: accept ? '采购财务已核验确认您的增值税专票，将按账期排款。' : `发票退回原因：${rec.rejectReason}`,
          bizType: '销售对账管理',
          actionType: accept ? '发票确认' : '发票退回',
          route: 'reconciliations',
          docNo: rec.reconNo,
        });
      }
      return { state: next, result: rec || null };
    }

    case 'REVERSE_RECON_INVOICE': {
      const { id, reason = '单价尾差/票面信息有误红字信息表冲销' } = action;
      const rec = next.reconciliations.find(r => r.id === id);
      if (!rec || !(rec.invoices || []).length) return { state: next, result: null };
      const hasPaidPa = (next.paymentApplies || []).some(
        p => p.status === '已付清' && (p.sourceDocNo === rec.reconNo || (p.items || []).some(it => it.sourceDocNo === rec.reconNo))
      );
      if (hasPaidPa) {
        throw new Error('该对账单已关联已付清付款申请单，禁止红字冲销发票');
      }

      const now = NOW_STR();
      rec.invoiceReversals = rec.invoiceReversals || [];
      rec.invoices.forEach((old, idx) => {
        rec.invoiceReversals.unshift({
          id: `REV-${Date.now()}-${idx}`,
          redInfoNo: `HZXXB${TODAY.replaceAll('-', '')}${String(rec.invoiceReversals.length + 1).padStart(2, '0')}`,
          origInvNo: old.invNo,
          redInvNo: `R${old.invNo}`,
          amountGross: -Math.abs(Number(old.amountGross) || 0),
          reason,
          revTime: now,
          operator: actor,
        });
      });
      rec.invoices = [];
      rec.invoicedAmount = 0;
      rec.invoiceStatus = '已冲销待重开';
      rec.invoiceConfirmStatus = '未确认';
      rec.status = '待开票';
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/reconciliation/reverseInvoice',
        content: `对账单 ${rec.reconNo} 执行红字发票冲销并退回【待开票】（原因：${reason}）`,
        docNo: rec.reconNo,
        actionType: '发票红字冲销',
      });
      return { state: next, result: rec };
    }

    /* ========================= 采购扣款单与BPM协同 ========================= */
    case 'SAVE_DEDUCT_COST': {
      const { form, asNewDraft = false } = action;
      const amt = Number(form.amountGross) || 0;
      if (amt <= 0) throw new Error('扣款含税金额必须大于 0');
      const sup = next.suppliers.find(s => s.elsAccount === form.supplierEls) || next.suppliers[0];
      const needBpm = !asNewDraft && form.needApproval === '是';
      const targetStatus = asNewDraft
        ? '新建'
        : needBpm
        ? '审批中'
        : (form.needSupplierConfirm === '是' ? '待确认' : '已确认');
      const approvalStatus = asNewDraft ? '未审批' : needBpm ? '审批中' : '无需审批';

      let saved;
      if (form.id) {
        saved = next.deductCosts.find(d => d.id === form.id);
        if (saved) {
          Object.assign(saved, {
            supplierEls: sup.elsAccount,
            supplierName: sup.name,
            company: form.company,
            purchaseOrg: form.purchaseOrg,
            deductMode: form.deductMode,
            taxCode: form.taxCode,
            taxRate: Number(form.taxRate) || 13,
            amountGross: amt,
            refDocNo: form.refDocNo,
            needApproval: form.needApproval,
            needSupplierConfirm: form.needSupplierConfirm,
            reason: form.reason,
            status: targetStatus,
            approvalStatus,
          });
        }
      } else {
        const dcNo = nextDocNo('DC', next.deductCosts.map(d => d.dcNo));
        saved = {
          id: `DC-${Date.now()}`,
          dcNo,
          templateCode: 'TC2026041405',
          templateName: form.deductMode === '票扣' ? '采购质量票扣单' : '采购异常账扣单',
          version: '1',
          reconFlag: '未对账',
          status: targetStatus,
          approvalStatus,
          purchaseOrg: form.purchaseOrg,
          company: form.company,
          supplierEls: sup.elsAccount,
          supplierName: sup.name,
          deductMode: form.deductMode,
          taxCode: form.taxCode,
          taxRate: Number(form.taxRate) || 13,
          amountGross: amt,
          reason: form.reason,
          refDocNo: form.refDocNo,
          needApproval: form.needApproval,
          needSupplierConfirm: form.needSupplierConfirm,
          deductTime: TODAY,
          attachments: [],
        };
        next.deductCosts.unshift(saved);
      }

      if (needBpm && saved) {
        if (!Array.isArray(next.bpmTasks)) next.bpmTasks = [];
        next.bpmTasks.unshift({
          id: `BPM-${Date.now()}`,
          box: 'todo',
          bizType: '采购扣款单审批',
          bizNo: saved.dcNo,
          route: 'deductCosts',
          theme: `${saved.supplierName} ${saved.deductMode}扣款 ¥${amt.toFixed(2)} (${saved.reason.slice(0, 22)})`,
          starter: actor,
          currentNode: '供应链采购总监复核',
          arriveTime: NOW_STR(),
          status: '流转中',
          logs: [{ node: '发起提交', actor, action: '提交审批', opinion: saved.reason, time: NOW_STR() }],
        });
      }

      if (saved) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/deduct/save',
          content: `${form.id ? '更新' : '新建'}扣款单 ${saved.dcNo}（${saved.deductMode} ¥${amt.toFixed(2)}，状态：${saved.status}）`,
          docNo: saved.dcNo,
          actionType: needBpm ? '提交BPM审批' : (asNewDraft ? '保存草稿' : '发布扣款'),
        });
      }
      return { state: next, result: saved };
    }

    case 'SYNC_DEDUCT_BPM': {
      const { dcNo, mode } = action;
      const dc = (next.deductCosts || []).find(d => d.dcNo === dcNo || d.id === dcNo);
      if (dc) {
        if (mode === 'approve') {
          dc.approvalStatus = '审批通过';
          dc.status = dc.needSupplierConfirm === '否' ? '已确认' : '待确认';
        } else if (mode === 'reject') {
          dc.approvalStatus = '审批拒绝';
          dc.status = '新建';
        } else if (mode === 'withdraw') {
          dc.approvalStatus = '审批中';
          dc.status = '审批中';
        }
      }
      return { state: next, result: dc || null };
    }

    /* ========================= 付款申请与清账闭环 ========================= */
    case 'CREATE_PAYMENT_APPLY': {
      const { form, items = [], submitForApproval = false } = action;
      const sup = next.suppliers.find(s => s.elsAccount === form.supplierEls) || next.suppliers[0];
      assertSupplierNotFrozen(next, sup.elsAccount, '付款管理');

      const normalizedItems = items.length ? items : [{
        lineNo: 1,
        sourceSys: 'SRM V5',
        sourceType: form.sourceDocNo?.startsWith('PO') ? '采购订单' : '对账单',
        sourceDocNo: form.sourceDocNo || '',
        sourceId: form.sourceId || '',
        invType: form.payType === '预付款' ? '预付款收据' : '13%增值税专票',
        invNo: form.invNo || (form.payType === '预付款' ? '预付款无票' : ''),
        feeType: form.payType || '月结款',
        costCenter: 'CC801_制造供应链中心',
        srcAmount: Number(form.amountGross) || 0,
        settleableAmount: Number(form.amountGross) || 0,
        applyAmount: Number(form.amountGross) || 0,
      }];

      const totalAmount = Number(normalizedItems.reduce((s, it) => s + (Number(it.applyAmount) || 0), 0).toFixed(4));
      if (totalAmount <= 0) throw new Error('申请付款总金额必须大于 0');

      // 月结款/尾款强校验：来源对账单必须【发票已确认】且申请额 <= 剩余未付额
      if (form.payType !== '预付款') {
        for (const line of normalizedItems) {
          if (line.sourceType === '对账单' && line.sourceDocNo) {
            const rec = (next.reconciliations || []).find(r => r.reconNo === line.sourceDocNo);
            if (rec) {
              if (rec.status !== '发票已确认') {
                throw new Error(`对账单 ${rec.reconNo} 当前状态为【${rec.status}】，仅【发票已确认】对账单允许申请月结/尾款`);
              }
              if (Number(rec.unpaidAmount || 0) <= 0) {
                throw new Error(`对账单 ${rec.reconNo} 剩余未付金额为 0，禁止重复发起付款申请`);
              }
              if (Number(line.applyAmount) > Number(rec.unpaidAmount) + 0.01) {
                throw new Error(`对账单 ${rec.reconNo} 本次申请额(¥${Number(line.applyAmount).toFixed(2)})超过剩余未付金额(¥${Number(rec.unpaidAmount).toFixed(2)})`);
              }
            }
          }
        }
      }

      const paNo = nextDocNo('PA', (next.paymentApplies || []).map(p => p.paNo));
      const linkedRecs = normalizedItems
        .map(it => (next.reconciliations || []).find(r => r.reconNo === it.sourceDocNo))
        .filter(Boolean);

      const accountDeductItems = linkedRecs.flatMap(r => (r.deductItems || []).filter(d => d.deductMode === '账扣'));
      const prepayItems = linkedRecs.flatMap(r => r.prepayItems || []);

      const created = {
        id: `PA-${Date.now()}`,
        paNo,
        supplierEls: sup.elsAccount,
        supplierName: sup.name,
        payType: form.payType || '月结款',
        applyDate: TODAY,
        status: '未付清',
        approvalStatus: submitForApproval ? '审批中' : '未审批',
        companyCode: form.companyCode || 'G01_深圳强盛科技股份有限公司',
        purchaseOrg: form.purchaseOrg || 'C01_强盛集团战略采购中心',
        purchaseGroup: form.purchaseGroup || 'Z01_IC与功率半导体组',
        currency: '人民币',
        baseCurrency: '人民币',
        payMethod: form.payMethod || '银行电汇',
        paymentTerms: form.paymentTerms || sup.paymentTerms || '60 DAYS AMS',
        bankName: sup.bankName || '招商银行深圳分行',
        bankAccount: sup.bankAccount || `755900${sup.elsAccount}`,
        amountGross: totalAmount,
        sourceDocNo: normalizedItems.map(i => i.sourceDocNo).filter(Boolean).join(', '),
        invNo: normalizedItems.map(i => i.invNo).filter(Boolean).join(', ') || '待补票号',
        sentToSupplier: '否',
        owner: actor,
        buyerRemark: form.buyerRemark || '',
        items: normalizedItems,
        accountDeductItems,
        prepayItems,
        attachments: [],
      };
      next.paymentApplies.unshift(created);

      if (submitForApproval) {
        if (!Array.isArray(next.bpmTasks)) next.bpmTasks = [];
        next.bpmTasks.unshift({
          id: `BPM-${Date.now()}`,
          box: 'todo',
          bizType: '付款申请审批',
          bizNo: paNo,
          route: 'paymentApplies',
          theme: `${sup.shortName || sup.name} ¥${totalAmount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} ${created.payType}付款审批`,
          starter: actor,
          currentNode: '供应链采购总监复核',
          arriveTime: NOW_STR(),
          status: '流转中',
          logs: [{ node: '发起提交', actor, action: '提交审批', opinion: created.buyerRemark || '发起付款审批申请', time: NOW_STR() }],
        });
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/payment/create',
        content: `创建付款申请单 ${paNo}（${created.payType} ¥${totalAmount.toFixed(2)}，审批状态：${created.approvalStatus}）`,
        docNo: paNo,
        actionType: submitForApproval ? '提交付款审批' : '保存付款草稿',
      });
      return { state: next, result: created };
    }

    case 'UPDATE_PAYMENT_APPLY': {
      const { id, patch = {}, items, submitForApproval = false } = action;
      const pa = (next.paymentApplies || []).find(p => p.id === id);
      if (!pa) return { state: next, result: null };
      if (!['未审批', '审批拒绝'].includes(pa.approvalStatus) || pa.status === '已付清' || pa.status === '作废') {
        throw new Error('仅未审批或审批拒绝的付款申请单支持编辑');
      }
      Object.assign(pa, {
        payType: patch.payType ?? pa.payType,
        companyCode: patch.companyCode ?? pa.companyCode,
        purchaseOrg: patch.purchaseOrg ?? pa.purchaseOrg,
        payMethod: patch.payMethod ?? pa.payMethod,
        paymentTerms: patch.paymentTerms ?? pa.paymentTerms,
        buyerRemark: patch.buyerRemark ?? pa.buyerRemark,
      });
      if (Array.isArray(items) && items.length) {
        const total = Number(items.reduce((s, it) => s + (Number(it.applyAmount) || 0), 0).toFixed(4));
        if (total <= 0) throw new Error('申请付款总金额必须大于 0');
        pa.items = items;
        pa.amountGross = total;
        pa.sourceDocNo = items.map(i => i.sourceDocNo).filter(Boolean).join(', ');
        pa.invNo = items.map(i => i.invNo).filter(Boolean).join(', ');
      } else if (patch.amountGross !== undefined) {
        const amt = Number(patch.amountGross) || 0;
        if (amt <= 0) throw new Error('申请付款总金额必须大于 0');
        pa.amountGross = amt;
        if (pa.items?.length === 1) pa.items[0].applyAmount = amt;
      }
      if (submitForApproval) {
        pa.status = '未付清';
        pa.approvalStatus = '审批中';
        if (!Array.isArray(next.bpmTasks)) next.bpmTasks = [];
        next.bpmTasks.unshift({
          id: `BPM-${Date.now()}`,
          box: 'todo',
          bizType: '付款申请审批',
          bizNo: pa.paNo,
          route: 'paymentApplies',
          theme: `${pa.supplierName} ¥${Number(pa.amountGross).toLocaleString('zh-CN', { minimumFractionDigits: 2 })} ${pa.payType}付款审批`,
          starter: actor,
          currentNode: '供应链采购总监复核',
          arriveTime: NOW_STR(),
          status: '流转中',
          logs: [{ node: '发起提交', actor, action: '提交审批', opinion: pa.buyerRemark || '修改后提交审批', time: NOW_STR() }],
        });
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/payment/update',
        content: `更新付款申请单 ${pa.paNo}（金额 ¥${Number(pa.amountGross).toFixed(2)}，${submitForApproval ? '已提交BPM审批' : '保存草稿'}）`,
        docNo: pa.paNo,
        actionType: submitForApproval ? '提交BPM审批' : '编辑付款申请',
      });
      return { state: next, result: pa };
    }

    case 'MARK_PAYMENT_PAID': {
      const { id } = action;
      const pa = (next.paymentApplies || []).find(p => p.id === id);
      if (!pa) return { state: next, result: null };
      if (pa.approvalStatus !== '审批通过') {
        throw new Error('付款申请尚未审批通过，禁止执行清账付清');
      }
      if (pa.status === '已付清') return { state: next, result: pa };
      pa.status = '已付清';
      pa.sentToSupplier = '是';
      pa.paidDate = TODAY;

      // 按实际付款明细行精准扣减来源对账单未付余额（不粗暴清零，支持分批付款）
      const lines = pa.items?.length ? pa.items : [{ sourceDocNo: pa.sourceDocNo, applyAmount: pa.amountGross }];
      for (const line of lines) {
        const rec = (next.reconciliations || []).find(r => r.reconNo === line.sourceDocNo);
        if (rec) {
          const paidAmt = Number(line.applyAmount ?? pa.amountGross) || 0;
          rec.unpaidAmount = Math.max(0, Number((Number(rec.unpaidAmount || 0) - paidAmt).toFixed(4)));
        }
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/payment/markPaid',
        content: `付款申请单 ${pa.paNo} 确认银行清账已付清（¥${Number(pa.amountGross).toFixed(2)}），已扣减来源对账单未付余额`,
        docNo: pa.paNo,
        actionType: '确认已付清',
      });
      pushMessage(next, {
        senderEls: '31088801',
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: pa.supplierEls,
        title: `【货款已支付】付款单 ${pa.paNo} 已完成银行打款 ¥${Number(pa.amountGross).toFixed(2)}`,
        content: '请登录【销售付款查询】查看并下载银行电子水单回单。',
        bizType: '付款申请',
        actionType: '付款清账',
        route: 'paymentApplies',
        docNo: pa.paNo,
      });
      return { state: next, result: pa };
    }

    /* ========================= 绩效考评完成与1对N拆单BG ========================= */
    case 'COMPLETE_PERF_ASSESSMENT': {
      const { id } = action;
      const targetPt = (next.performance?.assessments || []).find(x => x.id === id);
      if (!targetPt) return { state: next, result: { createdCount: 0 } };

      const tpl = (next.performance?.templates || []).find(t => t.perfTplNo === targetPt.perfTplNo);
      const w = tpl?.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
      const wSum = (w.成本 + w.交付 + w.质量 + w.技术 + w.服务) || 100;

      targetPt.status = '评分完成';
      targetPt.execTime = NOW_STR();

      const existingNos = (next.performance.reports || []).map(r => r.bgNo);
      let createdCount = 0;

      for (const v of targetPt.vendors || []) {
        const ds = v.dimScores || { cost: v.score, delivery: v.score, quality: v.score, tech: v.score, service: v.score };
        const weightedRaw = (
          (Number(ds.cost) || 0) * (w.成本 / wSum)
          + (Number(ds.delivery) || 0) * (w.交付 / wSum)
          + (Number(ds.quality) || 0) * (w.质量 / wSum)
          + (Number(ds.tech) || 0) * (w.技术 / wSum)
          + (Number(ds.service) || 0) * (w.服务 / wSum)
        );
        v.score = Number(weightedRaw.toFixed(1));
        const roundedTotal = Math.round(v.score);
        const grade = calcGradeFromScore(roundedTotal);
        v.grade = grade;

        // 保留真实五维分项加权贡献（保证 5 项整数之和严格 === roundedTotal）
        const cScore = Math.round((Number(ds.cost) || 0) * (w.成本 / wSum));
        const dScore = Math.round((Number(ds.delivery) || 0) * (w.交付 / wSum));
        const qScore = Math.round((Number(ds.quality) || 0) * (w.质量 / wSum));
        const tScore = Math.round((Number(ds.tech) || 0) * (w.技术 / wSum));
        const sScore = Math.max(0, roundedTotal - (cScore + dScore + qScore + tScore));

        const already = next.performance.reports.find(r => r.ptNo === targetPt.ptNo && r.supplierEls === v.supplierEls);
        if (!already) {
          const bgNo = nextDocNo('BG', existingNos);
          existingNos.push(bgNo);
          next.performance.reports.unshift({
            id: `BG-${Date.now()}-${v.supplierEls}`,
            bgNo,
            ptNo: targetPt.ptNo,
            name: `${targetPt.periodRange}供应商绩效报告`,
            perfTplNo: targetPt.perfTplNo,
            perfTplName: targetPt.perfTplName,
            orgType: targetPt.orgType,
            orgCode: targetPt.orgCode,
            orgName: targetPt.orgName,
            publishStatus: '未发布',
            period: targetPt.period,
            periodRange: targetPt.periodRange,
            publishTime: '',
            execTime: targetPt.execTime,
            createdDate: NOW_STR(),
            supplierEls: v.supplierEls,
            supplierName: v.supplierName,
            supplierErp: v.supplierErp || 'V20260101',
            category: v.category || targetPt.supplierCategory,
            score: roundedTotal,
            grade,
            costScore: cScore,
            deliveryScore: dScore,
            qualityScore: qScore,
            techScore: tScore,
            serviceScore: sScore,
            dimScores: { ...ds },
            weights: { ...w },
          });
          createdCount += 1;
        }
        const sup = next.suppliers.find(s => s.elsAccount === v.supplierEls);
        if (sup) sup.perfGrade = grade;
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/performance/complete',
        content: `考评单 ${targetPt.ptNo} 完成评分，1对N拆单生成 ${createdCount} 份 BG 绩效报告`,
        docNo: targetPt.ptNo,
        actionType: '考评完成拆单',
      });
      return { state: next, result: { createdCount, pt: targetPt } };
    }

    default:
      return null;
  }
}
