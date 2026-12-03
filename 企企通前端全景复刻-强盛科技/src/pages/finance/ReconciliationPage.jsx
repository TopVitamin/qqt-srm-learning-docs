import { useMemo, useState } from 'react';
import {
  Check, Download, FileClock, MessageSquare, Pencil, Plus, RefreshCw, RotateCcw,
  ScanLine, Send, Trash2, Wallet, X,
} from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtSteps, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { fmtNum, QqtDirectionBadge, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { calcReconFormula, selectUnreconciledItems, TODAY, useSrmStore } from '../../store/srmStore';
import { getDocLogs } from './financeHelpers';

const RECON_STATUS_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '待供应商确认', label: '待供应商确认' },
  { key: '待采购确认', label: '待采购确认' },
  { key: '待开票', label: '待开票' },
  { key: '发票待确认', label: '发票待确认' },
  { key: '发票已确认', label: '发票已确认' },
  { key: '已退回', label: '已拒绝/退回', match: r => r.status === '采购拒绝' || r.status === '供应商拒绝' },
  { key: '已作废', label: '已作废' },
];

function FormulaStrip({ receiptGross, addCostAmount, invoiceDeduct, accountDeduct, prepayOffset, shouldInvoiceAmount, payableAmount, unpaidAmount }) {
  const items = [
    { label: '收退货总额', value: receiptGross, sign: '' },
    { label: '附加费用', value: addCostAmount, sign: '+' },
    { label: '票扣', value: invoiceDeduct, sign: '-' },
    { label: '应开票金额', value: shouldInvoiceAmount, sign: '=', highlight: 'text-[#0958d9]' },
    { label: '账扣', value: accountDeduct, sign: '-' },
    { label: '预付核销', value: prepayOffset, sign: '-' },
    { label: '最终应付金额', value: payableAmount, sign: '=', highlight: 'text-[#cf1322]' },
  ];
  return (
    <div className="bg-[#f8fafc] border border-[#e2e8f0] rounded-[2px] px-3 py-2.5 flex items-center flex-wrap gap-x-2 gap-y-1.5 text-[12px]">
      {items.map((it, idx) => (
        <div key={it.label} className="inline-flex items-center gap-1.5">
          {idx > 0 && <span className="font-mono font-bold text-[#8c8c8c]">{it.sign}</span>}
          <span className="text-[#595959]">{it.label}</span>
          <span className={`font-mono font-semibold ${it.highlight || 'text-[#262626]'}`}>
            ¥{fmtNum(it.value, 2)}
          </span>
        </div>
      ))}
      {unpaidAmount !== undefined && (
        <span className="ml-auto inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded bg-white border border-[#e8e8e8]">
          <span className="text-[#8c8c8c]">剩余未付：</span>
          <strong className={`font-mono ${Number(unpaidAmount) > 0 ? 'text-[#d46b08]' : 'text-[#389e0d]'}`}>
            ¥{fmtNum(unpaidAmount, 2)}
          </strong>
        </span>
      )}
    </div>
  );
}

export function ReconciliationsView({ ctx, helpers }) {
  const { state, commit, dispatch } = useSrmStore();
  const {
    isSupplier, supEls, actor, toast, openTrace, openImChat,
    companyOptions, purchaseOrgOptions,
  } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('base');

  // 采购端新建弹窗
  const [buyerCreate, setBuyerCreate] = useState(null);
  // 供方端 4 步向导
  const [supWizard, setSupWizard] = useState(null);
  // 草稿头编辑弹窗
  const [draftHeaderModal, setDraftHeaderModal] = useState(null);
  // 草稿补提取单据 Picker（type: 'voucher' | 'addCost' | 'deduct'）
  const [draftPickerType, setDraftPickerType] = useState(null);
  // 发票录入弹窗
  const [invModal, setInvModal] = useState(null);
  // 二次确认 / 原因弹窗
  const [confirmDlg, setConfirmDlg] = useState(null);
  // 操作日志弹窗
  const [auditDocNo, setAuditDocNo] = useState(null);

  const visibleList = useMemo(() => {
    const all = state.reconciliations || [];
    if (!isSupplier) return all;
    return all.filter(r => r.supplierEls === supEls && (r.publishStatus === '已发布' || r.initiatorEls === supEls));
  }, [state.reconciliations, isSupplier, supEls]);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    visibleList,
    (r, id) => r.id === id || r.reconNo === id,
    hit => { setDetailId(hit.id); setDetailTab('base'); },
    () => setDetailId(null)
  );

  const activeRec = detailId ? (state.reconciliations || []).find(r => r.id === detailId) : null;

  /* ---------- 采购端新建对账单：实时按条件提取未对账数据 ---------- */
  const openBuyerCreateModal = () => {
    const defSup = (state.suppliers || []).find(s =>
      (state.vouchers || []).some(v => v.supplierEls === s.elsAccount && v.reconFlag === '未对账' && v.status === '正常')
    ) || state.suppliers?.[0];
    setBuyerCreate({
      supplierEls: defSup?.elsAccount || '31015852',
      companyCode: companyOptions[0],
      purchaseOrg: purchaseOrgOptions[0],
      startDate: '2026-11-01',
      endDate: TODAY,
      needSynergy: '是',
      prepayOffset: 0,
      excludedVoucherIds: [],
      excludedAddCostIds: [],
      excludedDeductIds: [],
    });
  };

  const buyerExtracted = useMemo(() => {
    if (!buyerCreate) return { vouchers: [], addCosts: [], deductCosts: [], calc: calcReconFormula({}), maxPrepay: 0 };
    const raw = selectUnreconciledItems(state, {
      supplierEls: buyerCreate.supplierEls,
      companyCode: buyerCreate.companyCode,
      purchaseOrg: buyerCreate.purchaseOrg,
      startDate: buyerCreate.startDate,
      endDate: buyerCreate.endDate,
    });
    const vns = raw.vouchers.filter(v => !buyerCreate.excludedVoucherIds.includes(v.id));
    const acs = raw.addCosts.filter(a => !buyerCreate.excludedAddCostIds.includes(a.id));
    const dcs = raw.deductCosts.filter(d => !buyerCreate.excludedDeductIds.includes(d.id));
    const receiptGross = vns.reduce((s, v) => s + Number(v.amountGross || 0), 0);
    const addCostAmount = acs.reduce((s, a) => s + Number(a.amountGross || 0), 0);
    const invoiceDeduct = dcs.filter(d => d.deductMode === '票扣').reduce((s, d) => s + Number(d.amountGross || 0), 0);
    const accountDeduct = dcs.filter(d => d.deductMode === '账扣').reduce((s, d) => s + Number(d.amountGross || 0), 0);
    const maxPrepay = Math.max(0, receiptGross + addCostAmount - invoiceDeduct - accountDeduct);
    const safePrepay = Math.max(0, Math.min(maxPrepay, Number(buyerCreate.prepayOffset) || 0));
    return {
      rawVouchers: raw.vouchers,
      rawAddCosts: raw.addCosts,
      rawDeducts: raw.deductCosts,
      vouchers: vns,
      addCosts: acs,
      deductCosts: dcs,
      receiptGross,
      addCostAmount,
      invoiceDeduct,
      accountDeduct,
      maxPrepay,
      safePrepay,
      calc: calcReconFormula({ receiptGross, addCostAmount, invoiceDeduct, accountDeduct, prepayOffset: safePrepay }),
    };
  }, [buyerCreate, state]);

  // 彻底修复旧代码闭包竞态：直接通过参数传入 saveAsDraft
  const handleBuyerCreateSubmit = saveAsDraft => {
    if (!buyerCreate) return;
    if (!buyerExtracted.vouchers.length && !buyerExtracted.addCosts.length && !buyerExtracted.deductCosts.length) {
      toast('当前筛选条件下没有可对账的收退货凭证、附加费用或扣款单', 'error');
      return;
    }
    try {
      const rec = dispatch({
        type: 'CREATE_RECONCILIATION',
        side: 'buyer',
        supplierEls: buyerCreate.supplierEls,
        companyCode: buyerCreate.companyCode,
        purchaseOrg: buyerCreate.purchaseOrg,
        startDate: buyerCreate.startDate,
        endDate: buyerCreate.endDate,
        needSynergy: buyerCreate.needSynergy,
        prepayOffset: buyerExtracted.safePrepay,
        excludedVoucherIds: buyerCreate.excludedVoucherIds,
        excludedAddCostIds: buyerCreate.excludedAddCostIds,
        excludedDeductIds: buyerCreate.excludedDeductIds,
        saveAsDraft,
        actor,
      });
      setBuyerCreate(null);
      if (rec) {
        setDetailId(rec.id);
        setDetailTab('base');
        toast(saveAsDraft ? `对账草稿 ${rec.reconNo} 已保存至【新建】` : `采购对账单 ${rec.reconNo} 已生成（状态：${rec.status}）`);
      }
    } catch (err) {
      toast(err.message || '创建对账单失败', 'error');
    }
  };

  /* ---------- 供方端 4 步新建销售对账单向导 ---------- */
  const openSupWizard = () => {
    setSupWizard({
      step: 0,
      companyCode: companyOptions[0],
      purchaseOrg: purchaseOrgOptions[0],
      startDate: '2026-11-01',
      endDate: TODAY,
      prepayOffset: 0,
      excludedVoucherIds: [],
      excludedAddCostIds: [],
      excludedDeductIds: [],
      attachments: [],
    });
  };

  const supExtracted = useMemo(() => {
    if (!supWizard) return { vouchers: [], addCosts: [], deductCosts: [], calc: calcReconFormula({}), maxPrepay: 0 };
    const raw = selectUnreconciledItems(state, {
      supplierEls: supEls,
      companyCode: supWizard.companyCode,
      purchaseOrg: supWizard.purchaseOrg,
      startDate: supWizard.startDate,
      endDate: supWizard.endDate,
    });
    const vns = raw.vouchers.filter(v => !supWizard.excludedVoucherIds.includes(v.id));
    const acs = raw.addCosts.filter(a => !supWizard.excludedAddCostIds.includes(a.id));
    const dcs = raw.deductCosts.filter(d => !supWizard.excludedDeductIds.includes(d.id));
    const receiptGross = vns.reduce((s, v) => s + Number(v.amountGross || 0), 0);
    const addCostAmount = acs.reduce((s, a) => s + Number(a.amountGross || 0), 0);
    const invoiceDeduct = dcs.filter(d => d.deductMode === '票扣').reduce((s, d) => s + Number(d.amountGross || 0), 0);
    const accountDeduct = dcs.filter(d => d.deductMode === '账扣').reduce((s, d) => s + Number(d.amountGross || 0), 0);
    const maxPrepay = Math.max(0, receiptGross + addCostAmount - invoiceDeduct - accountDeduct);
    const safePrepay = Math.max(0, Math.min(maxPrepay, Number(supWizard.prepayOffset) || 0));
    return {
      rawVouchers: raw.vouchers,
      rawAddCosts: raw.addCosts,
      rawDeducts: raw.deductCosts,
      vouchers: vns,
      addCosts: acs,
      deductCosts: dcs,
      receiptGross,
      addCostAmount,
      invoiceDeduct,
      accountDeduct,
      maxPrepay,
      safePrepay,
      calc: calcReconFormula({ receiptGross, addCostAmount, invoiceDeduct, accountDeduct, prepayOffset: safePrepay }),
    };
  }, [supWizard, state, supEls]);

  const handleSupWizardSubmit = saveAsDraft => {
    if (!supWizard) return;
    if (!supExtracted.vouchers.length && !supExtracted.addCosts.length && !supExtracted.deductCosts.length) {
      toast('当前周期内无可提取的未对账凭证/附加费/扣款', 'error');
      return;
    }
    try {
      const rec = dispatch({
        type: 'CREATE_RECONCILIATION',
        side: 'supplier',
        supplierEls: supEls,
        companyCode: supWizard.companyCode,
        purchaseOrg: supWizard.purchaseOrg,
        startDate: supWizard.startDate,
        endDate: supWizard.endDate,
        prepayOffset: supExtracted.safePrepay,
        excludedVoucherIds: supWizard.excludedVoucherIds,
        excludedAddCostIds: supWizard.excludedAddCostIds,
        excludedDeductIds: supWizard.excludedDeductIds,
        attachments: supWizard.attachments,
        saveAsDraft,
        actor,
      });
      setSupWizard(null);
      if (rec) {
        setDetailId(rec.id);
        setDetailTab('base');
        toast(saveAsDraft ? `销售对账草稿 ${rec.reconNo} 已保存` : `销售对账单 ${rec.reconNo} 已提交采购方确认`);
      }
    } catch (err) {
      toast(err.message || '创建销售对账单失败', 'error');
    }
  };

  /* ---------- 草稿/退回态补提取单据与移出 ---------- */
  const draftCandidateRows = useMemo(() => {
    if (!activeRec || !draftPickerType) return [];
    const raw = selectUnreconciledItems(state, { supplierEls: activeRec.supplierEls });
    if (draftPickerType === 'voucher') return raw.vouchers;
    if (draftPickerType === 'addCost') return raw.addCosts;
    return raw.deductCosts;
  }, [activeRec, draftPickerType, state]);

  const runDraftMutation = (payload, successMsg) => {
    try {
      dispatch({ type: 'UPDATE_DRAFT_RECONCILIATION', id: activeRec.id, side: isSupplier ? 'supplier' : 'buyer', actor, ...payload });
      toast(successMsg);
    } catch (err) {
      toast(err.message || '更新对账单失败', 'error');
    }
  };

  /* ---------- 生成付款申请单（严格门禁：仅发票已确认且未付余额>0） ---------- */
  const handleGeneratePayment = rec => {
    try {
      const pa = dispatch({
        type: 'CREATE_PAYMENT_APPLY',
        form: {
          supplierEls: rec.supplierEls,
          payType: '月结款',
          companyCode: rec.companyCode,
          purchaseOrg: rec.purchaseOrg,
          paymentTerms: rec.paymentTerms,
          payMethod: '银行电汇',
          buyerRemark: `由库存对账单 ${rec.reconNo} 一键生成月结付款申请`,
        },
        items: [{
          lineNo: 1,
          sourceSys: 'SRM V5',
          sourceType: '对账单',
          sourceDocNo: rec.reconNo,
          sourceId: rec.id,
          invType: '13%增值税专票',
          invNo: (rec.invoices || []).map(i => i.invNo).join(', ') || '已确认专票',
          feeType: '月结款',
          costCenter: 'CC801_制造供应链中心',
          srcAmount: Number(rec.payableAmount || 0),
          settleableAmount: Number(rec.unpaidAmount || 0),
          applyAmount: Number(rec.unpaidAmount || 0),
        }],
        submitForApproval: false,
        actor,
      });
      toast(`已由对账单 ${rec.reconNo} 生成付款申请单 ${pa?.paNo}`);
      if (pa) ctx?.navigate?.('paymentApplies', pa.id);
    } catch (err) {
      toast(err.message || '生成付款申请失败', 'error');
    }
  };

  /* ---------- 详情页视图（8完整页签） ---------- */
  if (activeRec) {
    const canBuyerConfirm = !isSupplier && activeRec.status === '待采购确认';
    const canSupConfirm = isSupplier && activeRec.status === '待供应商确认';
    const canBuyerApproveInv = !isSupplier && activeRec.status === '发票待确认';
    const canReverseInv = !isSupplier && ['发票待确认', '发票已确认'].includes(activeRec.status) && (activeRec.invoices || []).length > 0;
    const canGenPa = !isSupplier && activeRec.status === '发票已确认' && Number(activeRec.unpaidAmount || 0) > 0;
    const isOwner = isSupplier ? activeRec.initiatorEls === supEls : activeRec.initiatorEls !== activeRec.supplierEls;
    const canEditDraft = isOwner && ['新建', '采购拒绝', '供应商拒绝'].includes(activeRec.status);
    const canVoid = activeRec.status !== '发票已确认' && activeRec.status !== '已作废';
    const canSupEditInvoice = isSupplier && ['待开票', '发票待确认'].includes(activeRec.status);

    return (
      <>
        <QqtDetailShell
          title={`${isSupplier ? '销售对账单' : '采购库存对账单'} · ${activeRec.reconNo}`}
          subtitle={`${activeRec.supplierName} (${activeRec.startDate} ~ ${activeRec.endDate})`}
          status={activeRec.status}
          copyValue={activeRec.reconNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            canEditDraft && {
              label: '编辑头信息',
              icon: Pencil,
              onClick: () => setDraftHeaderModal({
                startDate: activeRec.startDate,
                endDate: activeRec.endDate,
                companyCode: activeRec.companyCode,
                purchaseOrg: activeRec.purchaseOrg,
                paymentTerms: activeRec.paymentTerms,
                prepayOffset: activeRec.prepayOffset || 0,
              }),
            },
            canEditDraft && {
              label: isSupplier ? '重新提交采购确认' : '发布对账单',
              tone: 'primary',
              icon: Send,
              onClick: () => runDraftMutation({ publishNow: true }, `对账单 ${activeRec.reconNo} 已发布`),
            },
            canBuyerConfirm && {
              label: '采购确认通过',
              tone: 'primary',
              icon: Check,
              onClick: () => {
                dispatch({ type: 'CONFIRM_RECONCILIATION', id: activeRec.id, accept: true, side: 'buyer', actor });
                toast(`已确认对账单 ${activeRec.reconNo}，已流转至【待开票】`);
              },
            },
            canBuyerConfirm && {
              label: '拒绝退回',
              tone: 'danger',
              icon: X,
              onClick: () => setConfirmDlg({
                title: '采购拒绝退回对账单',
                message: `确定退回供应商对账单 ${activeRec.reconNo} 吗？`,
                description: '退回后供应商可增删凭证/费用明细并重新提交。',
                tone: 'danger',
                requireReason: true,
                reasonLabel: '拒绝原因',
                confirmText: '确认退回',
                onConfirm: reason => {
                  dispatch({ type: 'CONFIRM_RECONCILIATION', id: activeRec.id, accept: false, side: 'buyer', reason, actor });
                  toast(`已退回对账单 ${activeRec.reconNo}`);
                },
              }),
            },
            canSupConfirm && {
              label: '供应商确认一致',
              tone: 'primary',
              icon: Check,
              onClick: () => {
                dispatch({ type: 'CONFIRM_RECONCILIATION', id: activeRec.id, accept: true, side: 'supplier', actor });
                toast(`对账单 ${activeRec.reconNo} 已确认一致，请进入【发票管理】页签录入专票`);
              },
            },
            canSupConfirm && {
              label: '差异退回',
              tone: 'danger',
              icon: X,
              onClick: () => setConfirmDlg({
                title: '供应商差异退回对账单',
                message: `确定对采购对账单 ${activeRec.reconNo} 提出差异退回吗？`,
                tone: 'danger',
                requireReason: true,
                reasonLabel: '差异说明',
                confirmText: '确认退回',
                onConfirm: reason => {
                  dispatch({ type: 'CONFIRM_RECONCILIATION', id: activeRec.id, accept: false, side: 'supplier', reason, actor });
                  toast(`已差异退回对账单 ${activeRec.reconNo}`);
                },
              }),
            },
            canBuyerApproveInv && {
              label: '确认发票通过',
              tone: 'primary',
              icon: Check,
              onClick: () => {
                dispatch({ type: 'APPROVE_RECON_INVOICE', id: activeRec.id, accept: true, actor });
                toast(`对账单 ${activeRec.reconNo} 发票核验通过，现可生成付款申请！`);
              },
            },
            canBuyerApproveInv && {
              label: '退回发票重开',
              tone: 'danger',
              icon: X,
              onClick: () => setConfirmDlg({
                title: '退回增值税专票',
                message: `确定退回对账单 ${activeRec.reconNo} 的发票请供应商重开吗？`,
                tone: 'danger',
                requireReason: true,
                reasonLabel: '退票原因',
                confirmText: '退回重开',
                onConfirm: reason => {
                  dispatch({ type: 'APPROVE_RECON_INVOICE', id: activeRec.id, accept: false, reason, actor });
                  toast(`发票已退回，状态回到【待开票】`);
                },
              }),
            },
            canReverseInv && {
              label: '发票红字冲销',
              tone: 'danger',
              icon: RotateCcw,
              onClick: () => setConfirmDlg({
                title: '增值税专票红字冲销',
                message: `确定红字冲销对账单 ${activeRec.reconNo} 的全部已录发票吗？`,
                description: '冲销记录将归档至【发票冲销记录】页签，对账单状态退回【待开票】供供方重开。',
                tone: 'danger',
                requireReason: true,
                reasonLabel: '红字冲销原因',
                confirmText: '确认冲销',
                onConfirm: reason => {
                  try {
                    dispatch({ type: 'REVERSE_RECON_INVOICE', id: activeRec.id, reason, actor });
                    setDetailTab('reversals');
                    toast('已完成红字发票冲销并退回【待开票】');
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                },
              }),
            },
            canGenPa && {
              label: '生成付款申请',
              tone: 'primary',
              icon: Wallet,
              onClick: () => handleGeneratePayment(activeRec),
            },
            canVoid && {
              label: activeRec.status === '新建' ? '删除草稿' : '作废释放凭证',
              tone: 'danger',
              icon: Trash2,
              onClick: () => setConfirmDlg({
                title: activeRec.status === '新建' ? '删除对账草稿' : '作废对账单并释放凭证',
                message: `确定${activeRec.status === '新建' ? '删除' : '作废'}对账单 ${activeRec.reconNo} 吗？`,
                description: '系统将自动把本单关联的收退货凭证、附加费用和扣款单恢复为【未对账】状态，供后续重新对账提取。',
                tone: 'danger',
                requireReason: activeRec.status !== '新建',
                reasonLabel: '作废原因',
                confirmText: activeRec.status === '新建' ? '确认删除' : '确认作废',
                onConfirm: reason => {
                  try {
                    const isDel = activeRec.status === '新建';
                    dispatch({ type: 'VOID_OR_DELETE_RECONCILIATION', id: activeRec.id, mode: isDel ? 'delete' : 'void', reason, actor });
                    if (isDel) { setDetailId(null); clearRouteDoc(); }
                    toast(isDel ? '草稿已删除并释放关联凭证' : '对账单已作废，关联单据已恢复【未对账】');
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                },
              }),
            },
            { label: '全链路追溯', onClick: () => openTrace(activeRec.reconNo) },
            { label: '操作日志', icon: FileClock, onClick: () => setAuditDocNo(activeRec.reconNo) },
            { label: '在线沟通', icon: MessageSquare, onClick: () => openImChat({ bizNo: activeRec.reconNo, company: activeRec.supplierName, name: actor }) },
          ].filter(Boolean)}
        >
          <div className="px-3.5 pt-3 space-y-2">
            <FormulaStrip {...activeRec} />
            {activeRec.rejectReason && ['采购拒绝', '供应商拒绝', '已作废', '待开票'].includes(activeRec.status) && (
              <div className="px-3 py-2 rounded bg-[#fff2f0] border border-[#ffccc7] text-[12.5px] text-[#cf1322]">
                <strong>退回/异议/作废说明：</strong>{activeRec.rejectReason}
              </div>
            )}
          </div>

          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'base', label: '① 基本信息' },
              { key: 'vouchers', label: '② 收退货凭证', badge: (activeRec.voucherItems || []).length },
              { key: 'addCosts', label: '③ 附加费用', badge: (activeRec.addCostItems || []).length },
              { key: 'deducts', label: '④ 扣款明细', badge: (activeRec.deductItems || []).length },
              { key: 'prepay', label: '⑤ 预付核销', badge: (activeRec.prepayItems || []).length },
              { key: 'invoices', label: '⑥ 发票管理', badge: (activeRec.invoices || []).length },
              { key: 'reversals', label: '⑦ 发票冲销记录', badge: (activeRec.invoiceReversals || []).length },
              { key: 'attach', label: '⑧ 附件资料', badge: (activeRec.attachments || []).length },
            ]}
          />

          <div className="p-3.5">
            {detailTab === 'base' && (
              <QqtFormGrid
                editable={false}
                values={activeRec}
                onElsClick={ctx?.onElsClick}
                fields={[
                  { key: 'reconNo', label: '对账单号', required: true },
                  { key: 'status', label: '对账单状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'publishStatus', label: '发布状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'supplierEls', label: '供应商ELS号', isEls: true },
                  { key: 'supplierName', label: '供应商名称' },
                  { key: 'supplierErp', label: '供应商ERP编码' },
                  { key: 'startDate', label: '对账开始日期', required: true },
                  { key: 'endDate', label: '对账结束日期', required: true },
                  { key: 'needSynergy', label: '需供方协同确认', value: activeRec.needSynergy || '是' },
                  { key: 'companyCode', label: '公司代码' },
                  { key: 'purchaseOrg', label: '采购组织' },
                  { key: 'paymentTerms', label: '付款条件' },
                  { key: 'buyerConfirmStatus', label: '采购确认状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'supplierConfirmStatus', label: '供应商确认状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'invoiceConfirmStatus', label: '发票确认状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'settlementAmount', label: '对账结算总额(含税)', value: `¥${fmtNum(activeRec.settlementAmount, 4)}` },
                  { key: 'shouldInvoiceAmount', label: '应开票总额(含税)', value: `¥${fmtNum(activeRec.shouldInvoiceAmount, 4)}`, required: true },
                  { key: 'invoicedAmount', label: '已开票金额', value: `¥${fmtNum(activeRec.invoicedAmount, 4)}` },
                  { key: 'payableAmount', label: '最终应付金额', value: `¥${fmtNum(activeRec.payableAmount, 4)}`, required: true },
                  { key: 'unpaidAmount', label: '剩余未付金额', value: `¥${fmtNum(activeRec.unpaidAmount, 4)}` },
                  { key: 'taxCode', label: '税码 / 税率', value: `${activeRec.taxCode || 'J13'} (${activeRec.taxRate ?? 13}%)` },
                ]}
              />
            )}

            {detailTab === 'vouchers' && (
              <div className="space-y-2.5">
                {canEditDraft && (
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] text-[#595959]">当前处于可编辑状态，可补提取未对账收退货凭证或移出差异凭证，系统实时重算勾稽金额。</span>
                    <QqtButton tone="primary" icon={Plus} onClick={() => setDraftPickerType('voucher')}>
                      提取未对账凭证
                    </QqtButton>
                  </div>
                )}
                <QqtDataTable
                  caption="收退货凭证对账明细"
                  selectable={false}
                  hidePagination
                  rows={activeRec.voucherItems || []}
                  rowKey={(r, i) => `${r.voucherNo}_${r.lineNo}_${i}`}
                  columns={[
                    { key: 'voucherNo', title: '物料凭证号', width: 155, onClick: r => ctx?.navigate?.('vouchers', r.voucherNo) },
                    { key: 'lineNo', title: '行号', width: 65, align: 'center' },
                    { key: 'moveCode', title: '移动类型', width: 90, align: 'center' },
                    { key: 'direction', title: '方向', width: 70, align: 'center', render: v => <QqtDirectionBadge dir={v} /> },
                    { key: 'poNo', title: '采购订单号', width: 155, onClick: r => ctx?.navigate?.('purchaseOrders', r.poNo) },
                    { key: 'materialCode', title: '物料编号', width: 135 },
                    { key: 'materialName', title: '物料名称', width: 220 },
                    { key: 'qty', title: '收退数量', width: 100, type: 'number', precision: 0 },
                    { key: 'priceGross', title: '含税单价', width: 110, type: 'number', precision: 4 },
                    { key: 'amountGross', title: '含税金额', width: 130, type: 'number', precision: 4 },
                  ]}
                  rowActions={canEditDraft ? row => [{
                    label: '移出',
                    danger: true,
                    onClick: () => runDraftMutation({ removeVoucherNos: [row.voucherNo] }, `已移出凭证 ${row.voucherNo} 并恢复为未对账`),
                  }] : undefined}
                />
              </div>
            )}

            {detailTab === 'addCosts' && (
              <div className="space-y-2.5">
                {canEditDraft && (
                  <div className="flex items-center justify-end">
                    <QqtButton tone="primary" icon={Plus} onClick={() => setDraftPickerType('addCost')}>
                      提取已确认附加费用
                    </QqtButton>
                  </div>
                )}
                <QqtDataTable
                  caption="关联附加费用明细"
                  selectable={false}
                  hidePagination
                  rows={activeRec.addCostItems || []}
                  rowKey="acNo"
                  columns={[
                    { key: 'acNo', title: '附加费用单号', width: 165, onClick: r => ctx?.navigate?.('addCosts', r.acNo) },
                    { key: 'feeType', title: '费用类型', width: 180 },
                    { key: 'amountGross', title: '含税费用金额(CNY)', width: 150, type: 'number', precision: 4 },
                  ]}
                  rowActions={canEditDraft ? row => [{
                    label: '移出',
                    danger: true,
                    onClick: () => runDraftMutation({ removeAddCostNos: [row.acNo] }, `已移出附加费用 ${row.acNo}`),
                  }] : undefined}
                />
              </div>
            )}

            {detailTab === 'deducts' && (
              <div className="space-y-2.5">
                {canEditDraft && (
                  <div className="flex items-center justify-end">
                    <QqtButton tone="primary" icon={Plus} onClick={() => setDraftPickerType('deduct')}>
                      提取已确认扣款单
                    </QqtButton>
                  </div>
                )}
                <QqtDataTable
                  caption="票扣与账扣明细"
                  selectable={false}
                  hidePagination
                  rows={activeRec.deductItems || []}
                  rowKey="dcNo"
                  columns={[
                    { key: 'dcNo', title: '扣款单号', width: 165, onClick: r => ctx?.navigate?.('deductCosts', r.dcNo) },
                    { key: 'deductMode', title: '扣款方式', width: 100, align: 'center', render: v => <QqtStatusBadge value={v} tone={v === '票扣' ? 'danger' : 'warning'} /> },
                    { key: 'amountGross', title: '扣款含税金额(CNY)', width: 150, type: 'number', precision: 4 },
                    { key: 'reason', title: '扣款原因', width: 360 },
                  ]}
                  rowActions={canEditDraft ? row => [{
                    label: '移出',
                    danger: true,
                    onClick: () => runDraftMutation({ removeDeductNos: [row.dcNo] }, `已移出扣款单 ${row.dcNo}`),
                  }] : undefined}
                />
              </div>
            )}

            {detailTab === 'prepay' && (
              <QqtDataTable
                caption="预付款冲销核销明细"
                selectable={false}
                hidePagination
                rows={activeRec.prepayItems || []}
                rowKey={(r, i) => r.id || i}
                columns={[
                  { key: 'paNo', title: '原预付款单号', width: 165, onClick: r => r.paNo?.startsWith('PA') && ctx?.navigate?.('paymentApplies', r.paNo) },
                  { key: 'supplierEls', title: '供应商ELS', width: 120 },
                  { key: 'prepayTotal', title: '原预付总额', width: 135, type: 'number', precision: 4 },
                  { key: 'currentOffset', title: '本次核销冲抵额', width: 145, type: 'number', precision: 4 },
                  { key: 'remainOffset', title: '核销后剩余预付', width: 145, type: 'number', precision: 4 },
                  { key: 'currency', title: '币别', width: 90 },
                ]}
              />
            )}

            {detailTab === 'invoices' && (
              <div className="space-y-3">
                {/* 严格权限隔离：仅供应商端处于待开票/发票待确认时显示录票工具栏 */}
                {canSupEditInvoice && (
                  <div className="flex items-center justify-between gap-2 flex-wrap bg-[#fafafa] border border-[#e8e8e8] px-3 py-2 rounded-[2px]">
                    <div className="text-[12px] text-[#595959]">
                      应开票金额：<strong className="font-mono text-[#0958d9]">¥{fmtNum(activeRec.shouldInvoiceAmount, 2)}</strong>
                      {' · '}已录入总额：<strong className="font-mono text-[#262626]">¥{fmtNum(activeRec.invoicedAmount, 2)}</strong>
                      {' · '}差额：<strong className={`font-mono ${Math.abs(Number(activeRec.invoicedAmount || 0) - Number(activeRec.shouldInvoiceAmount || 0)) > 1 ? 'text-[#cf1322]' : 'text-[#389e0d]'}`}>
                        ¥{fmtNum(Number(activeRec.invoicedAmount || 0) - Number(activeRec.shouldInvoiceAmount || 0), 2)}
                      </strong>
                    </div>
                    <div className="flex items-center gap-2">
                      <QqtButton
                        icon={Plus}
                        onClick={() => setInvModal({
                          invCode: '044032600881',
                          invNo: String(26900000 + Math.floor(Math.random() * 90000)),
                          invDate: TODAY,
                          amountGross: Math.max(0, Number((Number(activeRec.shouldInvoiceAmount || 0) - Number(activeRec.invoicedAmount || 0)).toFixed(2)) || Number(activeRec.shouldInvoiceAmount || 0)),
                          remark: '月度货款结算数电专票',
                        })}
                      >
                        新增发票(暂存/直发)
                      </QqtButton>
                      <QqtButton
                        icon={ScanLine}
                        onClick={() => {
                          const autoNo = `2688${Math.floor(1000 + Math.random() * 8999)}`;
                          setInvModal({
                            invCode: '044032600998',
                            invNo: autoNo,
                            invDate: TODAY,
                            amountGross: Math.max(0, Number((Number(activeRec.shouldInvoiceAmount || 0) - Number(activeRec.invoicedAmount || 0)).toFixed(2)) || Number(activeRec.shouldInvoiceAmount || 0)),
                            remark: '数电专票OCR自动识别入账',
                          });
                          toast(`数电专票 OCR 识别完成：${autoNo}`);
                        }}
                      >
                        OCR识别添加
                      </QqtButton>
                      <QqtButton
                        tone="primary"
                        icon={Send}
                        disabled={!(activeRec.invoices || []).length || activeRec.status === '发票待确认'}
                        onClick={() => {
                          try {
                            dispatch({ type: 'SEND_RECON_INVOICES', id: activeRec.id, actor });
                            toast(`对账单 ${activeRec.reconNo} 发票已发送采购AP财务确认！`);
                          } catch (err) {
                            toast(err.message, 'error');
                          }
                        }}
                      >
                        发票发送确认
                      </QqtButton>
                    </div>
                  </div>
                )}

                <QqtDataTable
                  caption="增值税专用发票明细"
                  selectable={false}
                  hidePagination
                  rows={activeRec.invoices || []}
                  rowKey={(r, i) => `${r.invNo}_${i}`}
                  columns={[
                    { key: 'invCode', title: '发票代码', width: 145 },
                    { key: 'invNo', title: '发票号码', width: 145 },
                    { key: 'invDate', title: '开票日期', width: 115 },
                    { key: 'title', title: '购买方抬头', width: 220 },
                    { key: 'taxRate', title: '税率', width: 80, align: 'center' },
                    { key: 'amountGross', title: '含税金额(CNY)', width: 140, type: 'number', precision: 4 },
                    { key: 'status', title: '发票状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
                    { key: 'text', title: '票面备注', width: 220 },
                  ]}
                  rowActions={canSupEditInvoice ? row => [
                    row.status === '新建' && {
                      label: '删除',
                      danger: true,
                      onClick: () => {
                        commit(prev => {
                          const target = prev.reconciliations.find(r => r.id === activeRec.id);
                          if (target) {
                            target.invoices = (target.invoices || []).filter(i => i.invNo !== row.invNo);
                            target.invoicedAmount = Number(target.invoices.reduce((s, i) => s + Number(i.amountGross || 0), 0).toFixed(4));
                          }
                          return prev;
                        });
                        toast('已删除暂存发票行');
                      },
                    },
                  ] : undefined}
                />
              </div>
            )}

            {detailTab === 'reversals' && (
              <QqtDataTable
                caption="红字发票冲销历史记录"
                selectable={false}
                hidePagination
                rows={activeRec.invoiceReversals || []}
                rowKey={(r, i) => r.id || i}
                columns={[
                  { key: 'redInfoNo', title: '红字信息表编号', width: 175 },
                  { key: 'origInvNo', title: '原蓝字发票号', width: 140 },
                  { key: 'redInvNo', title: '红字冲销发票号', width: 145 },
                  { key: 'amountGross', title: '冲销金额(CNY)', width: 140, type: 'number', precision: 4 },
                  { key: 'reason', title: '冲销原因', width: 260 },
                  { key: 'operator', title: '经办人', width: 140 },
                  { key: 'revTime', title: '冲销时间', width: 165 },
                ]}
              />
            )}

            {detailTab === 'attach' && (
              <QqtAttachmentPanel
                files={activeRec.attachments || []}
                editable={activeRec.status !== '已作废'}
                docNo={activeRec.reconNo}
                bizType="库存对账附件"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  commit(prev => {
                    const hit = prev.reconciliations.find(r => r.id === activeRec.id);
                    if (hit) hit.attachments = [...(hit.attachments || []), entry];
                    return prev;
                  });
                }}
                onDelete={raw => {
                  commit(prev => {
                    const hit = prev.reconciliations.find(r => r.id === activeRec.id);
                    if (hit) hit.attachments = (hit.attachments || []).filter(f => f.id !== raw.id);
                    return prev;
                  });
                  toast('附件已删除');
                }}
              />
            )}
          </div>
        </QqtDetailShell>

        {renderSharedModals()}
      </>
    );
  }

  function renderSharedModals() {
    return (
      <>
        {/* 1. 采购端新建对账单弹窗（实时筛选 + 逐行剔除 + 勾稽预览 + 零闭包竞态） */}
        {buyerCreate && (
          <QqtDialog
            open
            title="采购方发起库存对账单（自动提取未对账凭证/附加费/扣款）"
            width={980}
            onClose={() => setBuyerCreate(null)}
            footer={
              <>
                <QqtButton onClick={() => setBuyerCreate(null)}>取消</QqtButton>
                <QqtButton onClick={() => handleBuyerCreateSubmit(true)}>保存草稿(新建)</QqtButton>
                <QqtButton tone="primary" icon={Send} onClick={() => handleBuyerCreateSubmit(false)}>生成并发布对账单</QqtButton>
              </>
            }
          >
            <div className="space-y-3">
              <QqtFormGrid
                editable
                values={buyerCreate}
                onChange={(k, v) => {
                  const resetExcl = ['supplierEls', 'companyCode', 'purchaseOrg', 'startDate', 'endDate'].includes(k);
                  setBuyerCreate(old => ({
                    ...old,
                    [k]: v,
                    ...(resetExcl ? { excludedVoucherIds: [], excludedAddCostIds: [], excludedDeductIds: [] } : {}),
                  }));
                }}
                fields={[
                  {
                    key: 'supplierEls',
                    label: '对账供应商',
                    type: 'select',
                    required: true,
                    options: (state.suppliers || []).map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                  },
                  { key: 'companyCode', label: '公司代码', type: 'select', required: true, options: companyOptions },
                  { key: 'purchaseOrg', label: '采购组织', type: 'select', required: true, options: purchaseOrgOptions },
                  { key: 'startDate', label: '过账开始日期', type: 'date', required: true },
                  { key: 'endDate', label: '过账结束日期', type: 'date', required: true },
                  { key: 'needSynergy', label: '需要供方确认', type: 'select', options: ['是', '否'] },
                  {
                    key: 'prepayOffset',
                    label: `预付款冲销(上限 ¥${fmtNum(buyerExtracted.maxPrepay, 2)})`,
                    type: 'number',
                    span: 2,
                  },
                  {
                    key: 'refreshAction',
                    label: '数据提取',
                    render: () => (
                      <QqtButton
                        icon={RefreshCw}
                        onClick={() => setBuyerCreate(old => ({ ...old, excludedVoucherIds: [], excludedAddCostIds: [], excludedDeductIds: [] }))}
                      >
                        重置全部已提取行
                      </QqtButton>
                    ),
                  },
                ]}
              />

              <FormulaStrip
                receiptGross={buyerExtracted.receiptGross}
                addCostAmount={buyerExtracted.addCostAmount}
                invoiceDeduct={buyerExtracted.invoiceDeduct}
                accountDeduct={buyerExtracted.accountDeduct}
                prepayOffset={buyerExtracted.safePrepay}
                shouldInvoiceAmount={buyerExtracted.calc.shouldInvoiceAmount}
                payableAmount={buyerExtracted.calc.payableAmount}
              />

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-semibold text-[#262626]">
                    已提取未对账收退货凭证 ({buyerExtracted.vouchers.length}/{buyerExtracted.rawVouchers?.length || 0} 条)
                    {' · '}附加费用 ({buyerExtracted.addCosts.length} 条)
                    {' · '}扣款 ({buyerExtracted.deductCosts.length} 条)
                  </span>
                  <span className="text-[11.5px] text-[#8c8c8c]">可点击行右侧「剔除」暂缓某笔凭证入账</span>
                </div>
                <QqtDataTable
                  selectable={false}
                  hidePagination
                  maxHeight="210px"
                  rows={buyerExtracted.vouchers}
                  rowKey="id"
                  columns={[
                    { key: 'voucherNo', title: '凭证号', width: 150 },
                    { key: 'postDate', title: '过账日期', width: 105 },
                    { key: 'direction', title: '方向', width: 65, align: 'center', render: v => <QqtDirectionBadge dir={v} /> },
                    { key: 'poNo', title: '采购订单', width: 150 },
                    { key: 'materialName', title: '物料名称', width: 200 },
                    { key: 'qty', title: '数量', width: 85, type: 'number', precision: 0 },
                    { key: 'amountGross', title: '含税金额', width: 120, type: 'number', precision: 2 },
                  ]}
                  rowActions={row => [{
                    label: '剔除',
                    danger: true,
                    onClick: () => setBuyerCreate(old => ({ ...old, excludedVoucherIds: [...old.excludedVoucherIds, row.id] })),
                  }]}
                />
              </div>
            </div>
          </QqtDialog>
        )}

        {/* 2. 供应商端 4 步新建销售对账单向导 */}
        {supWizard && (
          <QqtDialog
            open
            title="供应商发起销售库存对账单向导"
            width={960}
            onClose={() => setSupWizard(null)}
            footer={
              <div className="w-full flex items-center justify-between">
                <span className="text-[12px] text-[#595959]">
                  当前提取：{supExtracted.vouchers.length} 笔凭证 / {supExtracted.addCosts.length} 笔附加费 / {supExtracted.deductCosts.length} 笔扣款
                </span>
                <div className="flex items-center gap-2">
                  <QqtButton onClick={() => setSupWizard(null)}>取消</QqtButton>
                  {supWizard.step > 0 && <QqtButton onClick={() => setSupWizard(old => ({ ...old, step: old.step - 1 }))}>上一步</QqtButton>}
                  {supWizard.step < 3 ? (
                    <QqtButton tone="primary" onClick={() => setSupWizard(old => ({ ...old, step: old.step + 1 }))}>下一步</QqtButton>
                  ) : (
                    <>
                      <QqtButton onClick={() => handleSupWizardSubmit(true)}>保存新建草稿</QqtButton>
                      <QqtButton tone="primary" icon={Send} onClick={() => handleSupWizardSubmit(false)}>生成并提交采购确认</QqtButton>
                    </>
                  )}
                </div>
              </div>
            }
          >
            <div className="-mx-[22px] -mt-[18px] mb-4">
              <QqtSteps
                steps={['① 选择周期与组织', '② 核对凭证与费扣明细', '③ 上传对账附件', '④ 勾稽确认提交']}
                current={supWizard.step}
                onStepClick={idx => setSupWizard(old => ({ ...old, step: idx }))}
              />
            </div>

            {supWizard.step === 0 && (
              <QqtFormGrid
                editable
                values={supWizard}
                onChange={(k, v) => setSupWizard(old => ({
                  ...old,
                  [k]: v,
                  excludedVoucherIds: [],
                  excludedAddCostIds: [],
                  excludedDeductIds: [],
                }))}
                fields={[
                  { key: 'companyCode', label: '采购方公司', type: 'select', required: true, options: companyOptions },
                  { key: 'purchaseOrg', label: '采购组织', type: 'select', required: true, options: purchaseOrgOptions },
                  { key: 'prepayOffset', label: '本期冲抵预付款(CNY)', type: 'number' },
                  { key: 'startDate', label: '对账开始日期', type: 'date', required: true },
                  { key: 'endDate', label: '对账结束日期', type: 'date', required: true },
                  { key: 'supplierLabel', label: '发起供应商ELS', value: supEls, readOnly: true },
                ]}
              />
            )}

            {supWizard.step === 1 && (
              <div className="space-y-3">
                <FormulaStrip
                  receiptGross={supExtracted.receiptGross}
                  addCostAmount={supExtracted.addCostAmount}
                  invoiceDeduct={supExtracted.invoiceDeduct}
                  accountDeduct={supExtracted.accountDeduct}
                  prepayOffset={supExtracted.safePrepay}
                  shouldInvoiceAmount={supExtracted.calc.shouldInvoiceAmount}
                  payableAmount={supExtracted.calc.payableAmount}
                />
                <QqtDataTable
                  selectable={false}
                  hidePagination
                  maxHeight="240px"
                  rows={supExtracted.vouchers}
                  rowKey="id"
                  columns={[
                    { key: 'voucherNo', title: '物料凭证号', width: 155 },
                    { key: 'postDate', title: '过账日期', width: 105 },
                    { key: 'direction', title: '方向', width: 65, align: 'center', render: v => <QqtDirectionBadge dir={v} /> },
                    { key: 'poNo', title: '订单号', width: 150 },
                    { key: 'materialName', title: '物料名称', width: 210 },
                    { key: 'qty', title: '数量', width: 90, type: 'number', precision: 0 },
                    { key: 'amountGross', title: '含税金额', width: 120, type: 'number', precision: 2 },
                  ]}
                  rowActions={row => [{
                    label: '剔除',
                    danger: true,
                    onClick: () => setSupWizard(old => ({ ...old, excludedVoucherIds: [...old.excludedVoucherIds, row.id] })),
                  }]}
                />
              </div>
            )}

            {supWizard.step === 2 && (
              <QqtAttachmentPanel
                files={supWizard.attachments}
                editable
                docNo="新建销售对账单"
                bizType="销售对账附件"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => setSupWizard(old => ({ ...old, attachments: [...old.attachments, entry] }))}
                onDelete={raw => setSupWizard(old => ({ ...old, attachments: old.attachments.filter(f => f.id !== raw.id) }))}
              />
            )}

            {supWizard.step === 3 && (
              <div className="space-y-3">
                <FormulaStrip
                  receiptGross={supExtracted.receiptGross}
                  addCostAmount={supExtracted.addCostAmount}
                  invoiceDeduct={supExtracted.invoiceDeduct}
                  accountDeduct={supExtracted.accountDeduct}
                  prepayOffset={supExtracted.safePrepay}
                  shouldInvoiceAmount={supExtracted.calc.shouldInvoiceAmount}
                  payableAmount={supExtracted.calc.payableAmount}
                />
                <div className="bg-[#f6ffed] border border-[#b7eb8f] rounded p-3.5 text-[12.5px] space-y-1">
                  <div className="font-semibold text-[#389e0d]">对账三方勾稽计算完成，可提交强盛财务审核</div>
                  <div>周期：{supWizard.startDate} ~ {supWizard.endDate} · 采购组织：{supWizard.purchaseOrg}</div>
                  <div>已附说明材料：{supWizard.attachments.length} 份</div>
                </div>
              </div>
            )}
          </QqtDialog>
        )}

        {/* 3. 草稿/退回态表头信息编辑弹窗 */}
        {draftHeaderModal && activeRec && (
          <QqtDialog
            open
            title={`编辑对账单头信息 · ${activeRec.reconNo}`}
            width={720}
            onClose={() => setDraftHeaderModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setDraftHeaderModal(null)}>取消</QqtButton>
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    runDraftMutation({ patch: draftHeaderModal }, `对账单 ${activeRec.reconNo} 头信息与勾稽金额已更新`);
                    setDraftHeaderModal(null);
                  }}
                >
                  保存修改
                </QqtButton>
              </>
            }
          >
            <QqtFormGrid
              editable
              values={draftHeaderModal}
              onChange={(k, v) => setDraftHeaderModal(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'startDate', label: '开始日期', type: 'date', required: true },
                { key: 'endDate', label: '结束日期', type: 'date', required: true },
                { key: 'prepayOffset', label: '预付款核销额(CNY)', type: 'number' },
                { key: 'companyCode', label: '公司代码', type: 'select', options: companyOptions },
                { key: 'purchaseOrg', label: '采购组织', type: 'select', options: purchaseOrgOptions },
                { key: 'paymentTerms', label: '付款条件' },
              ]}
            />
          </QqtDialog>
        )}

        {/* 4. 草稿/退回态补提取未对账单据 Picker */}
        <PickerModal
          open={Boolean(draftPickerType)}
          title={
            draftPickerType === 'voucher' ? '补提取未对账收退货凭证'
            : draftPickerType === 'addCost' ? '补提取已确认附加费用'
            : '补提取已确认扣款单'
          }
          rows={draftCandidateRows}
          rowKey="id"
          multiple
          onClose={() => setDraftPickerType(null)}
          columns={
            draftPickerType === 'voucher'
              ? [
                  { key: 'voucherNo', title: '凭证号', width: 155 },
                  { key: 'postDate', title: '过账日期', width: 105 },
                  { key: 'direction', title: '方向', width: 65, align: 'center', render: v => <QqtDirectionBadge dir={v} /> },
                  { key: 'poNo', title: '采购订单', width: 150 },
                  { key: 'materialName', title: '物料名称', width: 200 },
                  { key: 'amountGross', title: '含税金额', width: 120, type: 'number', precision: 2 },
                ]
              : draftPickerType === 'addCost'
              ? [
                  { key: 'acNo', title: '附加费用单号', width: 160 },
                  { key: 'feeType', title: '费用类型', width: 160 },
                  { key: 'amountGross', title: '含税金额', width: 130, type: 'number', precision: 2 },
                  { key: 'remark', title: '说明', width: 220 },
                ]
              : [
                  { key: 'dcNo', title: '扣款单号', width: 160 },
                  { key: 'deductMode', title: '扣款方式', width: 95 },
                  { key: 'amountGross', title: '含税金额', width: 130, type: 'number', precision: 2 },
                  { key: 'reason', title: '原因', width: 240 },
                ]
          }
          onConfirm={picked => {
            if (draftPickerType === 'voucher') {
              runDraftMutation({ addVoucherNos: picked.map(x => x.voucherNo) }, `已补提取 ${picked.length} 笔收退货凭证`);
            } else if (draftPickerType === 'addCost') {
              runDraftMutation({ addCostNos: picked.map(x => x.acNo) }, `已补提取 ${picked.length} 笔附加费用`);
            } else {
              runDraftMutation({ addDeductNos: picked.map(x => x.dcNo) }, `已补提取 ${picked.length} 笔扣款单`);
            }
            setDraftPickerType(null);
          }}
        />

        {/* 5. 供方录入专票弹窗（支持暂存多张票或直发确认） */}
        {invModal && activeRec && (
          <QqtDialog
            open
            title={`录入增值税专用发票 · ${activeRec.reconNo}`}
            width={740}
            onClose={() => setInvModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setInvModal(null)}>取消</QqtButton>
                <QqtButton
                  onClick={() => {
                    try {
                      dispatch({ type: 'SUBMIT_RECON_INVOICE', id: activeRec.id, ...invModal, saveDraftOnly: true, actor });
                      setInvModal(null);
                      toast(`发票 ${invModal.invNo} 已暂存，可继续补录多张后统一点击【发票发送确认】`);
                    } catch (err) {
                      toast(err.message, 'error');
                    }
                  }}
                >
                  仅暂存发票行
                </QqtButton>
                <QqtButton
                  tone="primary"
                  icon={Send}
                  onClick={() => {
                    try {
                      dispatch({ type: 'SUBMIT_RECON_INVOICE', id: activeRec.id, ...invModal, saveDraftOnly: false, actor });
                      setInvModal(null);
                      toast(`发票 ${invModal.invNo} 已发送强盛财务AP确认！`);
                    } catch (err) {
                      toast(err.message, 'error');
                    }
                  }}
                >
                  录入并立即发送确认
                </QqtButton>
              </>
            }
          >
            <QqtFormGrid
              editable
              values={invModal}
              onChange={(k, v) => setInvModal(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'invCode', label: '发票代码', required: true },
                { key: 'invNo', label: '发票号码', required: true },
                { key: 'invDate', label: '开票日期', type: 'date', required: true },
                { key: 'amountGross', label: '发票含税金额(CNY)', type: 'number', required: true },
                { key: 'shouldAmt', label: '对账单应开票额', value: `¥${fmtNum(activeRec.shouldInvoiceAmount, 2)}`, readOnly: true },
                { key: 'taxInfo', label: '税率', value: `${activeRec.taxRate ?? 13}%`, readOnly: true },
                { key: 'remark', label: '票面备注', span: 3 },
              ]}
            />
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(confirmDlg)}
          title={confirmDlg?.title}
          message={confirmDlg?.message}
          description={confirmDlg?.description}
          tone={confirmDlg?.tone || 'warning'}
          confirmText={confirmDlg?.confirmText || '确认'}
          requireReason={confirmDlg?.requireReason}
          reasonLabel={confirmDlg?.reasonLabel}
          onClose={() => setConfirmDlg(null)}
          onConfirm={reason => confirmDlg?.onConfirm?.(reason)}
        />

        <QqtAuditLogModal
          open={Boolean(auditDocNo)}
          onClose={() => setAuditDocNo(null)}
          docNo={auditDocNo}
          logs={getDocLogs(state, auditDocNo)}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupReconciliationList' : 'BuyerReconciliationList'}
        caption={isSupplier ? '销售对账管理' : '库存对账管理'}
        rows={visibleList}
        statusField="status"
        statusTabs={RECON_STATUS_TABS}
        queryFields={[
          { key: 'kw', label: '对账单号/供应商', placeholder: 'PR/SR单号、供应商名称或ELS', keys: ['reconNo', 'supplierName', 'supplierEls', 'supplierErp'] },
          { key: 'startDate', label: '对账周期起', type: 'dateRange', field: 'startDate' },
          { key: 'companyCode', label: '公司代码', type: 'select', options: companyOptions },
        ]}
        toolbarActions={({ exportCsv, selectedRows }) => [
          {
            label: isSupplier ? '发起销售对账' : '新增库存对账',
            tone: 'primary',
            icon: Plus,
            onClick: isSupplier ? openSupWizard : openBuyerCreateModal,
          },
          { label: '导出对账单', icon: Download, onClick: () => exportCsv('库存对账单列表') },
          {
            label: '更多',
            menuItems: [
              {
                label: '查看选中单据全链路追溯',
                disabled: selectedRows.length !== 1,
                onClick: () => openTrace(selectedRows[0].reconNo),
              },
              {
                label: '批量导出选中明细',
                disabled: !selectedRows.length,
                onClick: () => exportCsv('选中对账单明细'),
              },
            ],
          },
        ]}
        columns={[
          { key: 'reconNo', title: '对账单号', width: 155, onClick: r => { setDetailId(r.id); setDetailTab('base'); } },
          { key: 'status', title: '对账单状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'supplierEls', title: '供应商ELS号', width: 120, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 220 },
          { key: 'startDate', title: '开始日期', width: 105 },
          { key: 'endDate', title: '结束日期', width: 105 },
          { key: 'receiptGross', title: '收退货含税额', width: 130, type: 'number', precision: 2 },
          { key: 'addCostAmount', title: '附加费用', width: 105, type: 'number', precision: 2 },
          { key: 'invoiceDeduct', title: '票扣', width: 100, type: 'number', precision: 2 },
          { key: 'shouldInvoiceAmount', title: '应开票金额', width: 130, type: 'number', precision: 2 },
          { key: 'accountDeduct', title: '账扣', width: 100, type: 'number', precision: 2 },
          { key: 'prepayOffset', title: '预付核销', width: 105, type: 'number', precision: 2 },
          { key: 'payableAmount', title: '最终应付金额', width: 130, type: 'number', precision: 2 },
          { key: 'unpaidAmount', title: '剩余未付金额', width: 130, type: 'number', precision: 2 },
          { key: 'invoiceConfirmStatus', title: '发票确认状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
          { key: 'companyCode', title: '公司代码', width: 205 },
        ]}
        actionWidth={230}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '详情', onClick: () => { setDetailId(row.id); setDetailTab('base'); } },
          !isSupplier && row.status === '发票已确认' && Number(row.unpaidAmount) > 0 && {
            label: '生成付款',
            onClick: () => handleGeneratePayment(row),
          },
          { label: '追溯', onClick: () => openTrace(row.reconNo) },
          { label: '日志', onClick: () => setAuditDocNo(row.reconNo) },
        ]}
      />

      {renderSharedModals()}
    </>
  );
}
