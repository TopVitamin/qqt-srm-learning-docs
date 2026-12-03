import { useMemo, useState } from 'react';
import { Check, Download, FileClock, GitBranch, Pencil, Plus, Send, Trash2, Wallet } from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { appendAuditLog, useSrmStore } from '../../store/srmStore';
import { getDocLogs } from './financeHelpers';

const PA_STATUS_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '未付清', label: '未付清' },
  { key: '已付清', label: '已付清' },
  { key: '已驳回', label: '已驳回' },
  { key: '作废', label: '作废' },
];

export function PaymentAppliesView({ ctx, helpers }) {
  const { state, commit, dispatch } = useSrmStore();
  const { isSupplier, supEls, actor, toast, openTrace, openBpm, companyOptions, purchaseOrgOptions, purchaseGroupOptions } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('pay');
  const [formModal, setFormModal] = useState(null); // { mode: 'create' | 'edit', form, items }
  const [pickerOpen, setPickerOpen] = useState(false);
  const [paidConfirm, setPaidConfirm] = useState(null);
  const [voidConfirm, setVoidConfirm] = useState(null);
  const [auditDocNo, setAuditDocNo] = useState(null);

  // 供方端严格隔离：仅可见已发送给供应商的付款通知单
  const visibleList = useMemo(() => {
    const all = state.paymentApplies || [];
    if (!isSupplier) return all;
    return all.filter(p => p.supplierEls === supEls && p.sentToSupplier === '是');
  }, [state.paymentApplies, isSupplier, supEls]);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    visibleList,
    (p, id) => p.id === id || p.paNo === id,
    hit => { setDetailId(hit.id); setDetailTab('pay'); },
    () => setDetailId(null)
  );

  const activePa = detailId ? (state.paymentApplies || []).find(p => p.id === detailId) : null;

  const openCreateModal = () => {
    // 优先预选第一个「发票已确认」且有未付余额的对账单所属供应商
    const readyRec = (state.reconciliations || []).find(r => r.status === '发票已确认' && Number(r.unpaidAmount) > 0);
    const defSup = readyRec
      ? (state.suppliers || []).find(s => s.elsAccount === readyRec.supplierEls)
      : state.suppliers?.[0];

    const initItems = readyRec ? [{
      lineNo: 1,
      sourceSys: 'SRM V5',
      sourceType: '对账单',
      sourceDocNo: readyRec.reconNo,
      sourceId: readyRec.id,
      invType: '13%增值税专票',
      invNo: (readyRec.invoices || []).map(i => i.invNo).join(', ') || '待补票号',
      feeType: '月结款',
      costCenter: 'CC801_制造供应链中心',
      srcAmount: Number(readyRec.payableAmount || 0),
      settleableAmount: Number(readyRec.unpaidAmount || 0),
      applyAmount: Number(readyRec.unpaidAmount || 0),
    }] : [];

    setFormModal({
      mode: 'create',
      form: {
        supplierEls: defSup?.elsAccount || '31015852',
        payType: readyRec ? '月结款' : '预付款',
        companyCode: readyRec?.companyCode || companyOptions[0],
        purchaseOrg: readyRec?.purchaseOrg || purchaseOrgOptions[0],
        purchaseGroup: purchaseGroupOptions[0],
        payMethod: '银行电汇',
        paymentTerms: defSup?.paymentTerms || '60 DAYS AMS',
        buyerRemark: '',
      },
      items: initItems,
    });
  };

  const openEditModal = pa => {
    setFormModal({
      mode: 'edit',
      id: pa.id,
      paNo: pa.paNo,
      form: {
        supplierEls: pa.supplierEls,
        payType: pa.payType,
        companyCode: pa.companyCode,
        purchaseOrg: pa.purchaseOrg,
        purchaseGroup: pa.purchaseGroup || purchaseGroupOptions[0],
        payMethod: pa.payMethod,
        paymentTerms: pa.paymentTerms,
        buyerRemark: pa.buyerRemark || '',
      },
      items: (pa.items || []).map((it, idx) => ({ ...it, lineNo: idx + 1 })),
    });
  };

  // 可引用来源单据：月结/尾款严格过滤【发票已确认 && unpaidAmount > 0】的对账单；预付款可选采购订单
  const pickerRows = useMemo(() => {
    if (!formModal) return [];
    const supElsTarget = formModal.form.supplierEls;
    if (formModal.form.payType === '预付款') {
      return (state.purchaseOrders || [])
        .filter(po => po.supplierEls === supElsTarget && po.orderStatus !== '已作废')
        .map(po => {
          const total = (po.items || []).reduce((s, l) => s + Number(l.qty || 0) * Number(l.priceGross || 0), 0);
          return {
            id: po.id,
            sourceType: '采购订单',
            sourceDocNo: po.poNo,
            invNo: '预付款无票',
            status: po.orderStatus,
            srcAmount: Number(total.toFixed(2)),
            settleableAmount: Number((total * 0.3).toFixed(2)),
            date: po.poDate,
          };
        });
    }
    return (state.reconciliations || [])
      .filter(r => r.supplierEls === supElsTarget && r.status === '发票已确认' && Number(r.unpaidAmount || 0) > 0)
      .map(r => ({
        id: r.id,
        sourceType: '对账单',
        sourceDocNo: r.reconNo,
        invNo: (r.invoices || []).map(i => i.invNo).join(', ') || '—',
        status: r.status,
        srcAmount: Number(r.payableAmount || 0),
        settleableAmount: Number(r.unpaidAmount || 0),
        date: r.endDate,
      }));
  }, [formModal, state.reconciliations, state.purchaseOrders]);

  const handleSaveForm = submitForApproval => {
    if (!formModal) return;
    if (!formModal.items.length) {
      toast(formModal.form.payType === '预付款' ? '请先引用采购订单或新增预付款明细行' : '请先通过【引用来源单据】选择【发票已确认】的对账单', 'error');
      return;
    }
    try {
      if (formModal.mode === 'edit') {
        const updated = dispatch({
          type: 'UPDATE_PAYMENT_APPLY',
          id: formModal.id,
          patch: formModal.form,
          items: formModal.items,
          submitForApproval,
          actor,
        });
        setFormModal(null);
        toast(submitForApproval ? `付款申请单 ${updated?.paNo} 已修改并提交 BPM 审批` : `付款申请单 ${updated?.paNo} 修改已保存`);
      } else {
        const created = dispatch({
          type: 'CREATE_PAYMENT_APPLY',
          form: formModal.form,
          items: formModal.items,
          submitForApproval,
          actor,
        });
        setFormModal(null);
        toast(submitForApproval ? `付款申请单 ${created?.paNo} 已创建并推送 BPM 审批中心` : `付款申请单 ${created?.paNo} 草稿已保存`);
      }
    } catch (err) {
      toast(err.message || '保存付款申请失败', 'error');
    }
  };

  const handleSendToSupplier = pa => {
    commit(prev => {
      const hit = prev.paymentApplies.find(p => p.id === pa.id);
      if (hit) {
        hit.sentToSupplier = '是';
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/payment/sendToSupplier',
          content: `付款申请单 ${hit.paNo} 已发送通知至供应商端（${hit.supplierName}）`,
          docNo: hit.paNo,
          actionType: '发送供应商',
        });
      }
      return prev;
    });
    toast(`付款通知单 ${pa.paNo} 已推送至供应商【销售付款查询】`);
  };

  const handleMarkPaid = pa => {
    try {
      dispatch({ type: 'MARK_PAYMENT_PAID', id: pa.id, actor });
      toast(`付款申请单 ${pa.paNo} 已清账标记【已付清】，并同步扣减来源对账单未付余额`);
    } catch (err) {
      toast(err.message || '清账付清失败', 'error');
    }
  };

  const handleVoidPa = (pa, reason) => {
    commit(prev => {
      const hit = prev.paymentApplies.find(p => p.id === pa.id);
      if (hit) {
        hit.status = '作废';
        hit.buyerRemark = `${hit.buyerRemark ? `${hit.buyerRemark}；` : ''}作废原因：${reason}`;
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/payment/void',
          content: `作废付款申请单 ${hit.paNo}（原因：${reason}）`,
          docNo: hit.paNo,
          actionType: '作废付款单',
        });
      }
      return prev;
    });
    toast(`付款申请单 ${pa.paNo} 已作废`);
  };

  if (activePa) {
    const canEdit = !isSupplier && ['未审批', '审批拒绝'].includes(activePa.approvalStatus) && !['已付清', '作废'].includes(activePa.status);
    const canMarkPaid = !isSupplier && activePa.approvalStatus === '审批通过' && activePa.status !== '已付清' && activePa.status !== '作废';
    const paItems = activePa.items?.length ? activePa.items : [{
      lineNo: 1,
      sourceSys: 'SRM V5',
      sourceType: activePa.sourceDocNo?.startsWith('PO') ? '采购订单' : '对账单',
      sourceDocNo: activePa.sourceDocNo,
      invType: activePa.payType === '预付款' ? '预付款收据' : '13%增值税专票',
      invNo: activePa.invNo,
      feeType: activePa.payType,
      costCenter: 'CC801_制造供应链中心',
      srcAmount: activePa.amountGross,
      settleableAmount: activePa.amountGross,
      applyAmount: activePa.amountGross,
    }];
    const accountDeducts = activePa.accountDeductItems || [];
    const prepayRows = activePa.prepayItems || [];

    return (
      <>
        <QqtDetailShell
          title={isSupplier ? `销售付款查询详情 · ${activePa.paNo}` : `付款申请单详情 · ${activePa.paNo}`}
          subtitle={`${activePa.payType} · ¥${fmtNum(activePa.amountGross, 2)}`}
          status={activePa.status}
          copyValue={activePa.paNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            canEdit && { label: '编辑', icon: Pencil, onClick: () => openEditModal(activePa) },
            canEdit && {
              label: '提交BPM审批',
              tone: 'primary',
              icon: Send,
              onClick: () => {
                try {
                  dispatch({ type: 'UPDATE_PAYMENT_APPLY', id: activePa.id, submitForApproval: true, actor });
                  toast(`付款申请单 ${activePa.paNo} 已提交审批中心`);
                } catch (err) {
                  toast(err.message, 'error');
                }
              },
            },
            canMarkPaid && {
              label: '确认银行已付清',
              tone: 'primary',
              icon: Check,
              onClick: () => setPaidConfirm(activePa),
            },
            !isSupplier && activePa.sentToSupplier !== '是' && activePa.status !== '作废' && {
              label: '发送给供应商',
              onClick: () => handleSendToSupplier(activePa),
            },
            !isSupplier && activePa.status !== '已付清' && activePa.status !== '作废' && {
              label: '作废',
              tone: 'danger',
              icon: Trash2,
              onClick: () => setVoidConfirm(activePa),
            },
            {
              label: '查看流程',
              icon: GitBranch,
              onClick: () => openBpm({ docNo: activePa.paNo, bizType: '付款申请审批', status: activePa.approvalStatus }),
            },
            {
              label: '全链路追溯',
              onClick: () => openTrace(activePa.paNo),
            },
            {
              label: '操作日志',
              icon: FileClock,
              onClick: () => setAuditDocNo(activePa.paNo),
            },
          ].filter(Boolean)}
        >
          <div className="p-3.5 pb-2">
            <QqtFormGrid
              editable={false}
              values={activePa}
              onElsClick={ctx?.onElsClick}
              fields={[
                { key: 'paNo', label: '付款申请单号', required: true },
                { key: 'status', label: '付款状态', render: v => <QqtStatusBadge value={v} /> },
                { key: 'approvalStatus', label: '审批状态', render: v => <QqtStatusBadge value={v} /> },
                { key: 'supplierEls', label: '收款方账号(ELS)', isEls: true, required: true },
                { key: 'supplierName', label: '收款方名称' },
                { key: 'payType', label: '付款类型', required: true },
                { key: 'companyCode', label: '付款公司' },
                { key: 'purchaseOrg', label: '采购组织' },
                { key: 'purchaseGroup', label: '采购组' },
                { key: 'amountGross', label: '本次申请付款总额', value: `¥${fmtNum(activePa.amountGross, 4)}`, required: true },
                { key: 'payMethod', label: '付款方式' },
                { key: 'paymentTerms', label: '付款条件' },
                { key: 'bankName', label: '收款开户银行' },
                { key: 'bankAccount', label: '收款银行账号' },
                { key: 'applyDate', label: '申请日期 / 付清日期', value: `${activePa.applyDate}${activePa.paidDate ? ` / ${activePa.paidDate}` : ''}` },
                { key: 'owner', label: '采购财务经办人' },
                { key: 'sentToSupplier', label: '已发送供方', render: v => <QqtStatusBadge value={v || '否'} /> },
                { key: 'currency', label: '币别', value: `${activePa.currency || '人民币'} (汇率 1.00)` },
                { key: 'buyerRemark', label: '付款备注与水单说明', span: 3 },
              ]}
            />
          </div>

          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'pay', label: '付款明细', badge: paItems.length },
              { key: 'deduct', label: '账扣明细', badge: accountDeducts.length },
              { key: 'prepay', label: '冲销预付款', badge: prepayRows.length },
              { key: 'attach', label: '银行水单与附件', badge: (activePa.attachments || []).length },
            ]}
          />

          <div className="p-3.5">
            {detailTab === 'pay' && (
              <QqtDataTable
                caption="付款申请明细行"
                selectable={false}
                hidePagination
                rows={paItems}
                rowKey="lineNo"
                columns={[
                  { key: 'lineNo', title: '行号', width: 65, align: 'center' },
                  { key: 'sourceSys', title: '来源系统', width: 95 },
                  { key: 'sourceType', title: '来源单据类型', width: 115 },
                  {
                    key: 'sourceDocNo',
                    title: '来源单据号',
                    width: 165,
                    onClick: r => {
                      if (r.sourceDocNo?.startsWith('PO')) ctx?.navigate?.('purchaseOrders', r.sourceDocNo);
                      else if (r.sourceDocNo) ctx?.navigate?.('reconciliations', r.sourceDocNo);
                    },
                  },
                  { key: 'invType', title: '发票类型', width: 130 },
                  { key: 'invNo', title: '关联发票号', width: 145 },
                  { key: 'feeType', title: '款项性质', width: 100 },
                  { key: 'costCenter', title: '成本中心', width: 175 },
                  { key: 'srcAmount', title: '源单总额', width: 130, type: 'number', precision: 4 },
                  { key: 'settleableAmount', title: '申请前未付额', width: 130, type: 'number', precision: 4 },
                  { key: 'applyAmount', title: '本次申请付款额', width: 140, type: 'number', precision: 4 },
                ]}
              />
            )}

            {detailTab === 'deduct' && (
              <QqtDataTable
                caption="来源对账单关联账扣明细"
                selectable={false}
                hidePagination
                rows={accountDeducts}
                rowKey="dcNo"
                columns={[
                  { key: 'dcNo', title: '扣款单号', width: 160, onClick: r => ctx?.navigate?.('deductCosts', r.dcNo) },
                  { key: 'deductMode', title: '扣款方式', width: 100, render: v => <QqtStatusBadge value={v} tone="warning" /> },
                  { key: 'amountGross', title: '账扣金额(CNY)', width: 140, type: 'number', precision: 4 },
                  { key: 'reason', title: '扣款原因', width: 360 },
                ]}
              />
            )}

            {detailTab === 'prepay' && (
              <QqtDataTable
                caption="冲销前期预付款明细"
                selectable={false}
                hidePagination
                rows={prepayRows}
                rowKey={(r, i) => r.id || i}
                columns={[
                  { key: 'paNo', title: '原预付款单号', width: 165 },
                  { key: 'prepayTotal', title: '原预付总额', width: 140, type: 'number', precision: 4 },
                  { key: 'currentOffset', title: '本次冲销金额', width: 140, type: 'number', precision: 4 },
                  { key: 'remainOffset', title: '冲销后剩余预付', width: 145, type: 'number', precision: 4 },
                  { key: 'currency', title: '币别', width: 90 },
                ]}
              />
            )}

            {detailTab === 'attach' && (
              <QqtAttachmentPanel
                files={activePa.attachments || []}
                editable={!isSupplier && activePa.status !== '作废'}
                docNo={activePa.paNo}
                bizType="付款申请与水单"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  commit(prev => {
                    const hit = prev.paymentApplies.find(p => p.id === activePa.id);
                    if (hit) hit.attachments = [...(hit.attachments || []), entry];
                    return prev;
                  });
                }}
                onDelete={raw => {
                  commit(prev => {
                    const hit = prev.paymentApplies.find(p => p.id === activePa.id);
                    if (hit) hit.attachments = (hit.attachments || []).filter(f => f.id !== raw.id);
                    return prev;
                  });
                  toast('附件已删除');
                }}
              />
            )}
          </div>
        </QqtDetailShell>

        {renderModals()}
      </>
    );
  }

  function renderModals() {
    const totalApply = (formModal?.items || []).reduce((s, it) => s + (Number(it.applyAmount) || 0), 0);
    return (
      <>
        {formModal && (
          <QqtDialog
            open
            title={formModal.mode === 'edit' ? `编辑付款申请单 · ${formModal.paNo}` : '新建采购付款申请单'}
            width={980}
            onClose={() => setFormModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setFormModal(null)}>取消</QqtButton>
                <QqtButton onClick={() => handleSaveForm(false)}>保存草稿(未审批)</QqtButton>
                <QqtButton tone="primary" icon={Send} onClick={() => handleSaveForm(true)}>保存并提交BPM审批</QqtButton>
              </>
            }
          >
            <div className="space-y-4">
              <QqtFormGrid
                editable
                values={formModal.form}
                onChange={(k, v) => {
                  if (k === 'supplierEls' || k === 'payType') {
                    const sup = (state.suppliers || []).find(s => s.elsAccount === (k === 'supplierEls' ? v : formModal.form.supplierEls));
                    setFormModal(old => ({
                      ...old,
                      form: { ...old.form, [k]: v, paymentTerms: sup?.paymentTerms || old.form.paymentTerms },
                      items: [],
                    }));
                  } else {
                    setFormModal(old => ({ ...old, form: { ...old.form, [k]: v } }));
                  }
                }}
                fields={[
                  {
                    key: 'supplierEls',
                    label: '收款供应商',
                    type: 'select',
                    required: true,
                    readOnly: formModal.mode === 'edit',
                    options: (state.suppliers || []).map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                  },
                  { key: 'payType', label: '付款类型', type: 'select', required: true, options: ['月结款', '预付款', '尾款'] },
                  { key: 'payMethod', label: '付款方式', type: 'select', required: true, options: ['银行电汇', '银行承兑汇票', '信用证L/C'] },
                  { key: 'companyCode', label: '付款公司', type: 'select', required: true, options: companyOptions },
                  { key: 'purchaseOrg', label: '采购组织', type: 'select', required: true, options: purchaseOrgOptions },
                  { key: 'paymentTerms', label: '付款条件' },
                  { key: 'buyerRemark', label: '付款备注', span: 3, placeholder: '请输入本次排款说明或银行附言' },
                ]}
              />

              <QqtEditableLineTable
                title={`付款明细行（合计本次申请：¥${fmtNum(totalApply, 2)}）`}
                editable
                rows={formModal.items}
                rowKey="lineNo"
                showSummary
                extraToolbar={
                  <QqtButton tone="primary" icon={Plus} onClick={() => setPickerOpen(true)}>
                    {formModal.form.payType === '预付款' ? '引用采购订单' : '引用已确认对账单'}
                  </QqtButton>
                }
                onChangeRow={(idx, key, value) => {
                  setFormModal(old => {
                    const nextItems = [...old.items];
                    const row = { ...nextItems[idx] };
                    if (key === 'applyAmount') {
                      const num = Math.max(0, Number(value) || 0);
                      row.applyAmount = row.sourceType === '对账单' ? Math.min(num, Number(row.settleableAmount || num)) : num;
                    } else {
                      row[key] = value;
                    }
                    nextItems[idx] = row;
                    return { ...old, items: nextItems };
                  });
                }}
                onDeleteRow={(_, idx) => {
                  setFormModal(old => ({
                    ...old,
                    items: old.items.filter((__, i) => i !== idx).map((it, i) => ({ ...it, lineNo: i + 1 })),
                  }));
                }}
                columns={[
                  { key: 'sourceType', title: '来源类型', width: 95 },
                  { key: 'sourceDocNo', title: '来源单据号', width: 155 },
                  { key: 'invNo', title: '关联发票号', width: 145 },
                  { key: 'srcAmount', title: '源单应付额', width: 120, type: 'number', precision: 2 },
                  { key: 'settleableAmount', title: '可付未付余额', width: 125, type: 'number', precision: 2 },
                  { key: 'applyAmount', title: '本次申请付款额', width: 140, type: 'number', editable: true, precision: 2, summary: 'sum' },
                ]}
                emptyText={formModal.form.payType === '预付款' ? '请点击右上角「引用采购订单」选择预付源单' : '请点击右上角「引用已确认对账单」（仅展示状态为【发票已确认】且有未付余额的对账单）'}
              />
            </div>
          </QqtDialog>
        )}

        <PickerModal
          open={pickerOpen}
          title={formModal?.form.payType === '预付款' ? '选择采购订单（预付款源单）' : '选择已确认发票对账单（月结/尾款源单）'}
          rows={pickerRows}
          rowKey="id"
          multiple
          onClose={() => setPickerOpen(false)}
          columns={[
            { key: 'sourceDocNo', title: '源单号', width: 165 },
            { key: 'status', title: '单据状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
            { key: 'invNo', title: '发票号', width: 155 },
            { key: 'srcAmount', title: '源单总额', width: 125, type: 'number', precision: 2 },
            { key: 'settleableAmount', title: formModal?.form.payType === '预付款' ? '建议预付(30%)' : '剩余未付余额', width: 135, type: 'number', precision: 2 },
            { key: 'date', title: '单据日期', width: 115 },
          ]}
          onConfirm={picked => {
            setFormModal(old => {
              if (!old) return old;
              const existingNos = new Set(old.items.map(i => i.sourceDocNo));
              const appended = picked
                .filter(p => !existingNos.has(p.sourceDocNo))
                .map(p => ({
                  lineNo: 0,
                  sourceSys: 'SRM V5',
                  sourceType: p.sourceType,
                  sourceDocNo: p.sourceDocNo,
                  sourceId: p.id,
                  invType: old.form.payType === '预付款' ? '预付款收据' : '13%增值税专票',
                  invNo: p.invNo,
                  feeType: old.form.payType,
                  costCenter: 'CC801_制造供应链中心',
                  srcAmount: p.srcAmount,
                  settleableAmount: p.settleableAmount,
                  applyAmount: p.settleableAmount,
                }));
              const merged = [...old.items, ...appended].map((it, idx) => ({ ...it, lineNo: idx + 1 }));
              return { ...old, items: merged };
            });
            setPickerOpen(false);
          }}
        />

        <QqtConfirmDialog
          open={Boolean(paidConfirm)}
          title="确认银行打款并清账"
          message={`确认付款申请单 ${paidConfirm?.paNo}（¥${fmtNum(paidConfirm?.amountGross, 2)}）已完成银行打款？`}
          description="清账后付款单状态将转为【已付清】，自动推送银行水单通知供应商，并按明细行实付额精准扣减来源对账单未付余额。"
          tone="primary"
          confirmText="确认已付清"
          onClose={() => setPaidConfirm(null)}
          onConfirm={() => handleMarkPaid(paidConfirm)}
        />

        <QqtConfirmDialog
          open={Boolean(voidConfirm)}
          title="作废付款申请单"
          message={`确定作废付款申请单 ${voidConfirm?.paNo} 吗？`}
          tone="danger"
          confirmText="确认作废"
          requireReason
          reasonLabel="作废原因"
          onClose={() => setVoidConfirm(null)}
          onConfirm={reason => handleVoidPa(voidConfirm, reason)}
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
        tableCode={isSupplier ? 'SupPaymentQueryList' : 'BuyerPaymentApplyList'}
        caption={isSupplier ? '销售付款查询' : '付款申请'}
        rows={visibleList}
        statusField="status"
        statusTabs={PA_STATUS_TABS}
        queryFields={[
          { key: 'kw', label: '付款单号/来源单号/供应商', placeholder: 'PA单号/对账单号/供应商名称', keys: ['paNo', 'sourceDocNo', 'supplierName', 'supplierEls', 'invNo'] },
          { key: 'payType', label: '付款类型', type: 'select', options: ['月结款', '预付款', '尾款'] },
          { key: 'applyDate', label: '申请日期', type: 'dateRange', field: 'applyDate' },
        ]}
        toolbarActions={({ exportCsv }) => (!isSupplier ? [
          { label: '+ 新增付款申请', tone: 'primary', icon: Wallet, onClick: openCreateModal },
          { label: '导出', icon: Download, onClick: () => exportCsv('付款申请列表') },
        ] : [
          { label: '导出', icon: Download, onClick: () => exportCsv('销售付款回款清单') },
        ])}
        columns={[
          { key: 'paNo', title: '付款申请单号', width: 155, onClick: r => { setDetailId(r.id); setDetailTab('pay'); } },
          { key: 'status', title: '付款状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
          { key: 'approvalStatus', title: '审批状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
          { key: 'supplierEls', title: '收款方账号', width: 120, isEls: true },
          { key: 'supplierName', title: '收款方名称', width: 220 },
          { key: 'payType', title: '付款类型', width: 95, align: 'center' },
          { key: 'amountGross', title: '申请付款总额', width: 135, type: 'number', precision: 4 },
          { key: 'sourceDocNo', title: '来源单号', width: 165, onClick: r => r.sourceDocNo && ctx?.navigate?.(r.sourceDocNo.startsWith('PO') ? 'purchaseOrders' : 'reconciliations', r.sourceDocNo.split(',')[0].trim()) },
          { key: 'invNo', title: '关联发票号', width: 145 },
          { key: 'payMethod', title: '付款方式', width: 105 },
          { key: 'applyDate', title: '申请日期', width: 110 },
          { key: 'sentToSupplier', title: '已发供方', width: 90, align: 'center', render: v => <QqtStatusBadge value={v || '否'} /> },
          { key: 'owner', title: '经办人', width: 135 },
        ]}
        actionWidth={240}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '详情', onClick: () => { setDetailId(row.id); setDetailTab('pay'); } },
          !isSupplier && ['未审批', '审批拒绝'].includes(row.approvalStatus) && !['已付清', '作废'].includes(row.status) && {
            label: '编辑',
            onClick: () => openEditModal(row),
          },
          !isSupplier && row.approvalStatus === '审批通过' && row.status !== '已付清' && row.status !== '作废' && {
            label: '确认已付清',
            onClick: () => setPaidConfirm(row),
          },
          { label: '查看流程', onClick: () => openBpm({ docNo: row.paNo, bizType: '付款申请审批', status: row.approvalStatus }) },
          { label: '追溯', onClick: () => openTrace(row.paNo) },
        ]}
      />

      {renderModals()}
    </>
  );
}
