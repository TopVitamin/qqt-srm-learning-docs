import { useMemo, useState } from 'react';
import { Check, Download, FileClock, GitBranch, MessageSquare, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { appendAuditLog, pushMessage, TODAY, useSrmStore } from '../../store/srmStore';
import { getDocLogs, getTaxRate, TAX_CODE_OPTIONS } from './financeHelpers';

const DEDUCT_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '审批中', label: '审批中' },
  { key: '待确认', label: '待确认' },
  { key: '已确认', label: '已确认' },
  { key: '已拒绝', label: '已拒绝' },
];

export function DeductCostsView({ ctx, helpers }) {
  const { state, commit, dispatch } = useSrmStore();
  const { isSupplier, supEls, actor, toast, openBpm, openImChat, companyOptions, purchaseOrgOptions } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('base');
  const [editModal, setEditModal] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [auditDocNo, setAuditDocNo] = useState(null);

  const visibleList = useMemo(() => {
    const all = state.deductCosts || [];
    if (!isSupplier) return all;
    return all.filter(d => d.supplierEls === supEls && !['新建', '审批中'].includes(d.status));
  }, [state.deductCosts, isSupplier, supEls]);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    visibleList,
    (d, id) => d.id === id || d.dcNo === id,
    hit => { setDetailId(hit.id); setDetailTab('base'); },
    () => setDetailId(null)
  );

  const activeDc = detailId ? (state.deductCosts || []).find(d => d.id === detailId) : null;

  const openEditor = existing => {
    const defSup = state.suppliers?.[0];
    setEditModal(existing ? { ...existing } : {
      id: null,
      supplierEls: defSup?.elsAccount || '31015852',
      company: companyOptions[0],
      purchaseOrg: purchaseOrgOptions[0],
      deductMode: '票扣',
      taxCode: 'J13',
      taxRate: 13,
      amountGross: 1500,
      refDocNo: state.rectifications?.[0]?.rectNo || 'ZG202611260002',
      needApproval: '是',
      needSupplierConfirm: '是',
      reason: '',
    });
  };

  const handleSave = (asNewDraft = false) => {
    if (!editModal) return;
    if (!editModal.reason?.trim()) {
      toast('请填写扣款原因说明', 'error');
      return;
    }
    try {
      const saved = dispatch({
        type: 'SAVE_DEDUCT_COST',
        form: { ...editModal, taxRate: getTaxRate(editModal.taxCode) },
        asNewDraft,
        actor,
      });
      setEditModal(null);
      if (asNewDraft) {
        toast(`扣款单 ${saved?.dcNo} 已保存草稿`);
      } else if (editModal.needApproval === '是') {
        toast(`扣款单 ${saved?.dcNo} 已发起内部 BPM 审批，审批通过后将自动发送供应商确认`);
      } else {
        toast(`扣款单 ${saved?.dcNo} 已发布（状态：${saved?.status}）`);
      }
    } catch (err) {
      toast(err.message || '保存扣款单失败', 'error');
    }
  };

  const handleSupplierConfirm = (dc, accept, reason = '') => {
    commit(prev => {
      const hit = prev.deductCosts.find(d => d.id === dc.id);
      if (hit) {
        hit.status = accept ? '已确认' : '已拒绝';
        hit.rejectReason = accept ? '' : (reason || '供应商对扣款金额提出异议');
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/deduct/confirm',
          content: `供应商对扣款单 ${hit.dcNo} 执行【${hit.status}】${!accept ? `（异议：${hit.rejectReason}）` : ''}`,
          docNo: hit.dcNo,
          actionType: hit.status,
        });
        pushMessage(prev, {
          senderEls: hit.supplierEls,
          sender: actor,
          receiverRole: 'buyer',
          title: `【扣款单${hit.status}】${hit.dcNo} (${hit.deductMode} ¥${fmtNum(hit.amountGross, 2)})`,
          content: accept ? '供应商已确认扣款，系统将在下期库存对账自动扣减。' : `供应商异议说明：${hit.rejectReason}`,
          bizType: '扣款管理',
          actionType: hit.status,
          route: 'deductCosts',
          docNo: hit.dcNo,
        });
      }
      return prev;
    });
    toast(accept ? `扣款单 ${dc.dcNo} 已确认，将自动参与对账${dc.deductMode}扣减` : `扣款单 ${dc.dcNo} 已发起异议退回采购端`);
  };

  const handleAttachmentAdd = (dc, entry) => {
    commit(prev => {
      const hit = prev.deductCosts.find(d => d.id === dc.id);
      if (hit) hit.attachments = [...(hit.attachments || []), entry];
      return prev;
    });
  };

  const handleAttachmentDelete = (dc, raw) => {
    commit(prev => {
      const hit = prev.deductCosts.find(d => d.id === dc.id);
      if (hit) hit.attachments = (hit.attachments || []).filter(f => f.id !== raw.id);
      return prev;
    });
    toast('附件已删除');
  };

  if (activeDc) {
    const rate = (Number(activeDc.taxRate) || getTaxRate(activeDc.taxCode)) / 100;
    const netAmt = Number(activeDc.amountGross || 0) / (1 + rate);

    return (
      <>
        <QqtDetailShell
          title={`采购扣款单详情 · ${activeDc.dcNo}`}
          subtitle={`${activeDc.deductMode} · ¥${fmtNum(activeDc.amountGross, 2)}`}
          status={activeDc.status}
          copyValue={activeDc.dcNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            isSupplier && activeDc.status === '待确认' && {
              label: '确认扣款',
              tone: 'primary',
              icon: Check,
              onClick: () => handleSupplierConfirm(activeDc, true),
            },
            isSupplier && activeDc.status === '待确认' && {
              label: '异议拒绝',
              tone: 'danger',
              icon: X,
              onClick: () => setRejectTarget(activeDc),
            },
            !isSupplier && ['新建', '已拒绝', '已驳回'].includes(activeDc.status) && {
              label: '编辑',
              icon: Pencil,
              onClick: () => openEditor(activeDc),
            },
            (activeDc.needApproval === '是' || activeDc.approvalStatus === '审批中' || activeDc.approvalStatus === '审批通过') && {
              label: '查看流程',
              icon: GitBranch,
              onClick: () => openBpm({ docNo: activeDc.dcNo, bizType: '采购扣款单审批', status: activeDc.approvalStatus || activeDc.status }),
            },
            {
              label: '操作日志',
              icon: FileClock,
              onClick: () => setAuditDocNo(activeDc.dcNo),
            },
            {
              label: '在线沟通',
              icon: MessageSquare,
              onClick: () => openImChat({ bizNo: activeDc.dcNo, company: activeDc.supplierName, name: actor }),
            },
          ].filter(Boolean)}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'base', label: '扣款基本信息' },
              { key: 'attach', label: '判责/质量证明附件', badge: (activeDc.attachments || []).length },
            ]}
          />

          <div className="p-3.5 space-y-3">
            {activeDc.rejectReason && (
              <div className="px-3 py-2 rounded bg-[#fff2f0] border border-[#ffccc7] text-[12.5px] text-[#cf1322]">
                <strong>供方异议说明：</strong>{activeDc.rejectReason}
              </div>
            )}

            <div className="px-3 py-2 rounded bg-[#fafafa] border border-[#e8e8e8] text-[12px] text-[#595959]">
              <strong>财务勾稽规则说明：</strong>
              {activeDc.deductMode === '票扣'
                ? '【票扣】对账时同时冲减供应商「应开票金额」与强盛「应付金额」（直接少开发票、少付货款）。'
                : '【账扣】供应商仍按全额开具发票，但在强盛「应付金额」中直接扣除该笔账扣（不扣减应开票额）。'}
            </div>

            {detailTab === 'base' ? (
              <QqtFormGrid
                editable={false}
                values={activeDc}
                onElsClick={ctx?.onElsClick}
                fields={[
                  { key: 'dcNo', label: '扣款单号', required: true },
                  { key: 'status', label: '单据状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'approvalStatus', label: '审批状态', render: v => <QqtStatusBadge value={v || (activeDc.needApproval === '是' ? '审批中' : '无需审批')} /> },
                  { key: 'reconFlag', label: '对账状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'deductMode', label: '扣款方式', required: true, render: v => <QqtStatusBadge value={v} tone={v === '票扣' ? 'danger' : 'warning'} /> },
                  { key: 'deductTime', label: '扣款发生日期', value: activeDc.deductTime || TODAY },
                  { key: 'supplierEls', label: '供应商ELS号', isEls: true },
                  { key: 'supplierName', label: '供应商名称' },
                  { key: 'refDocNo', label: '关联整改/异常单号', onClick: () => activeDc.refDocNo?.startsWith('ZG') && ctx?.navigate?.('rectifications', activeDc.refDocNo) },
                  { key: 'company', label: '公司' },
                  { key: 'purchaseOrg', label: '采购组织' },
                  { key: 'taxCode', label: '税码 / 税率', value: `${activeDc.taxCode} (${activeDc.taxRate ?? getTaxRate(activeDc.taxCode)}%)` },
                  { key: 'amountGross', label: '扣款含税金额(CNY)', value: `¥${fmtNum(activeDc.amountGross, 4)}`, required: true },
                  { key: 'amountNet', label: '折算不含税金额', value: `¥${fmtNum(netAmt, 2)}` },
                  { key: 'needSupplierConfirm', label: '需供方确认 / 需审批', value: `${activeDc.needSupplierConfirm || '是'} / ${activeDc.needApproval || '否'}` },
                  { key: 'reason', label: '扣款原因及判责依据', span: 3 },
                ]}
              />
            ) : (
              <QqtAttachmentPanel
                files={activeDc.attachments || []}
                editable={!isSupplier && ['新建', '已拒绝', '已驳回'].includes(activeDc.status)}
                docNo={activeDc.dcNo}
                bizType="扣款判责依据"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => handleAttachmentAdd(activeDc, entry)}
                onDelete={raw => handleAttachmentDelete(activeDc, raw)}
              />
            )}
          </div>
        </QqtDetailShell>

        {renderModals()}
      </>
    );
  }

  function renderModals() {
    const modalRate = editModal ? getTaxRate(editModal.taxCode) : 13;
    return (
      <>
        {editModal && (
          <QqtDialog
            open
            title={editModal.id ? `编辑采购扣款单 · ${editModal.dcNo}` : '新建采购扣款单'}
            width={820}
            onClose={() => setEditModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setEditModal(null)}>取消</QqtButton>
                <QqtButton onClick={() => handleSave(true)}>保存草稿(新建)</QqtButton>
                <QqtButton tone="primary" icon={Send} onClick={() => handleSave(false)}>
                  {editModal.needApproval === '是' ? '提交BPM审批' : '发布并通知供方'}
                </QqtButton>
              </>
            }
          >
            <QqtFormGrid
              editable
              values={{ ...editModal, taxRate: modalRate }}
              onChange={(k, v) => {
                if (k === 'taxCode') {
                  setEditModal(old => ({ ...old, taxCode: v, taxRate: getTaxRate(v) }));
                } else {
                  setEditModal(old => ({ ...old, [k]: v }));
                }
              }}
              fields={[
                {
                  key: 'supplierEls',
                  label: '扣款供应商',
                  type: 'select',
                  required: true,
                  options: (state.suppliers || []).map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                },
                { key: 'deductMode', label: '扣款方式', type: 'select', required: true, options: ['票扣', '账扣'] },
                { key: 'amountGross', label: '扣款含税金额(CNY)', type: 'number', required: true },
                { key: 'company', label: '公司代码', type: 'select', required: true, options: companyOptions },
                { key: 'purchaseOrg', label: '采购组织', type: 'select', required: true, options: purchaseOrgOptions },
                { key: 'refDocNo', label: '关联整改/质检单号' },
                { key: 'taxCode', label: '税码', type: 'select', required: true, options: TAX_CODE_OPTIONS },
                { key: 'taxRate', label: '适用税率(%)', value: `${modalRate}%`, readOnly: true },
                { key: 'needApproval', label: '是否需BPM审批', type: 'select', options: ['是', '否'] },
                { key: 'needSupplierConfirm', label: '是否需供方确认', type: 'select', options: ['是', '否'] },
                { key: 'reason', label: '扣款原因及判责说明', type: 'textarea', required: true, span: 3, placeholder: '请填写批次不良率、停线工时损失或交期违约条款依据' },
              ]}
            />
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(rejectTarget)}
          title="扣款异议拒绝"
          message={`确定对采购扣款单 ${rejectTarget?.dcNo}（¥${fmtNum(rejectTarget?.amountGross, 2)}）提出异议退回吗？`}
          tone="danger"
          confirmText="提交异议"
          requireReason
          reasonLabel="异议说明"
          reasonPlaceholder="请填写异议依据及沟通建议..."
          onClose={() => setRejectTarget(null)}
          onConfirm={reason => handleSupplierConfirm(rejectTarget, false, reason)}
        />

        <QqtConfirmDialog
          open={Boolean(deleteTarget)}
          title="删除扣款单草稿"
          message={`确定删除新建扣款单 ${deleteTarget?.dcNo} 吗？`}
          tone="danger"
          confirmText="确认删除"
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => {
            const target = deleteTarget;
            commit(prev => {
              prev.deductCosts = prev.deductCosts.filter(d => d.id !== target.id);
              return prev;
            });
            toast('扣款草稿已删除');
          }}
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
        tableCode={isSupplier ? 'SupDeductCostList' : 'BuyerDeductCostList'}
        caption="扣款管理"
        rows={visibleList}
        statusField="status"
        statusTabs={isSupplier ? DEDUCT_TABS.filter(t => !['新建', '审批中'].includes(t.key)) : DEDUCT_TABS}
        queryFields={[
          { key: 'kw', label: '单号/供应商/原因', placeholder: '扣款单号/关联单号/供应商', keys: ['dcNo', 'supplierName', 'supplierEls', 'refDocNo', 'reason'] },
          { key: 'deductMode', label: '扣款方式', type: 'select', options: ['票扣', '账扣'] },
          { key: 'reconFlag', label: '对账状态', type: 'select', options: ['未对账', '已对账'] },
        ]}
        // 严格权限守卫：仅采购端提供 +新增；供应商端无新增按钮
        toolbarActions={({ exportCsv }) => (!isSupplier ? [
          { label: '新增扣款单', tone: 'primary', icon: Plus, onClick: () => openEditor(null) },
          { label: '导出', icon: Download, onClick: () => exportCsv('采购扣款列表') },
        ] : [
          { label: '导出', icon: Download, onClick: () => exportCsv('扣款协同列表') },
        ])}
        columns={[
          { key: 'dcNo', title: '扣款单号', width: 155, onClick: r => { setDetailId(r.id); setDetailTab('base'); } },
          { key: 'status', title: '单据状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
          { key: 'approvalStatus', title: '审批状态', width: 100, render: (v, r) => <QqtStatusBadge value={v || (r.needApproval === '是' ? '审批中' : '无需审批')} /> },
          { key: 'reconFlag', title: '对账状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
          { key: 'deductMode', title: '扣款方式', width: 95, align: 'center', render: v => <QqtStatusBadge value={v} tone={v === '票扣' ? 'danger' : 'warning'} /> },
          { key: 'supplierEls', title: '供应商ELS号', width: 120, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 220 },
          { key: 'amountGross', title: '扣款含税金额', width: 135, type: 'number', precision: 4 },
          { key: 'taxCode', title: '税码', width: 75, align: 'center' },
          { key: 'refDocNo', title: '关联单据号', width: 150, onClick: r => r.refDocNo?.startsWith('ZG') && ctx?.navigate?.('rectifications', r.refDocNo) },
          { key: 'deductTime', title: '扣款日期', width: 110 },
          { key: 'reason', title: '扣款原因', width: 260 },
        ]}
        actionWidth={230}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '详情', onClick: () => { setDetailId(row.id); setDetailTab('base'); } },
          !isSupplier && ['新建', '已拒绝', '已驳回'].includes(row.status) && { label: '编辑', onClick: () => openEditor(row) },
          !isSupplier && row.status === '新建' && { label: '删除', danger: true, icon: Trash2, onClick: () => setDeleteTarget(row) },
          isSupplier && row.status === '待确认' && { label: '确认', onClick: () => handleSupplierConfirm(row, true) },
          isSupplier && row.status === '待确认' && { label: '异议拒绝', danger: true, onClick: () => setRejectTarget(row) },
          row.needApproval === '是' && { label: '查看流程', onClick: () => openBpm({ docNo: row.dcNo, bizType: '采购扣款单审批', status: row.approvalStatus || row.status }) },
        ]}
      />

      {renderModals()}
    </>
  );
}
