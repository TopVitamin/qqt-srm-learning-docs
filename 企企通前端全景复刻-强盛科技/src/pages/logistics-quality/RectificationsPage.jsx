import { useMemo, useState } from 'react';
import {
  Archive, CheckCircle2, ClipboardCheck, Download, GitBranch,
  History, Plus, Send, XCircle,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtSelect } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  getActor, nextDocNo, resolveSupplier, selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';
import { getDocLogs, runAction, SupplierSwitchBanner } from './LogisticsModals';

function severityTone(val) {
  if (val === '高') return 'danger';
  if (val === '中') return 'warning';
  return 'info';
}

export function RectificationsPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const isSupplier = ctx?.role === 'supplier';
  const currentSupplier = resolveSupplier(ctx, state.suppliers);
  const supEls = currentSupplier?.elsAccount || '31015852';
  const actor = getActor(ctx);

  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);
  const companyOptions = useMemo(
    () => (orgOpts.companies.length ? orgOpts.companies.map(o => o.value) : ['G01_深圳强盛科技股份有限公司', 'G02_东莞强盛智能制造有限公司']),
    [orgOpts.companies]
  );
  const purchaseOrgOptions = useMemo(
    () => (orgOpts.purchaseOrgs.length ? orgOpts.purchaseOrgs.map(o => o.value) : ['C01_强盛集团战略采购中心', 'C02_智能充电事业部采购部']),
    [orgOpts.purchaseOrgs]
  );

  const visibleRows = useMemo(() => {
    if (isSupplier) {
      return state.rectifications
        .filter(r => r.supplierEls === supEls && r.status !== '新建')
        .map(r => ({
          ...r,
          buyerEls: state.tenant?.elsAccount || '31088801',
          buyerName: state.tenant?.companyName || '深圳强盛科技股份有限公司',
        }));
    }
    return state.rectifications;
  }, [state.rectifications, state.tenant, isSupplier, supEls]);

  // view: null | { mode: 'view'|'create'|'edit'|'supFeedback'|'buyerReview', id?: string, draft?: object }
  const [view, setView] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.rectifications.find(z => z.id === ctx.docId || z.zgNo === ctx.docId);
    return hit ? { mode: 'view', id: hit.id } : null;
  });
  const [isDirty, setIsDirty] = useState(false);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.rectifications,
    (z, id) => z.id === id || z.zgNo === id,
    hit => {
      setIsDirty(false);
      setView({ mode: 'view', id: hit.id });
    },
    () => {
      setIsDirty(false);
      setView(null);
    }
  );

  const [detailTab, setDetailTab] = useState('basic');
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [reviewMember, setReviewMember] = useState('');
  const [reviewDecision, setReviewDecision] = useState('同意'); // '同意' | '驳回'
  const [reviewOpinion, setReviewOpinion] = useState('供方8D根因定位准确，防呆治具与SOP修订现场验证有效，同意闭环。');
  const [forceAllMembers, setForceAllMembers] = useState(false);
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [logDocNo, setLogDocNo] = useState(null);

  const navigateSourceDoc = (sourceNo, sourceType = '') => {
    if (!sourceNo) return;
    const no = String(sourceNo).trim();
    if (no.startsWith('TH') || /退货/.test(sourceType)) {
      ctx?.navigate?.('returnManage', no);
    } else if (no.startsWith('CK') || /来料|检测/.test(sourceType)) {
      ctx?.navigate?.('incomingChecks', no);
    } else if (no.startsWith('PO') || /订单/.test(sourceType)) {
      ctx?.navigate?.('purchaseOrders', no);
    } else if (no.startsWith('VN')) {
      ctx?.navigate?.('vouchers', no);
    } else {
      ctx?.openDocTrace?.(no);
    }
  };

  const openBuyerReviewMode = zg => {
    const firstPending = (zg.reviewTeam || []).find(m => m.decision === '待评审') || zg.reviewTeam?.[0];
    setReviewMember(firstPending?.account || '');
    setReviewDecision('同意');
    setReviewOpinion('供方8D根因定位准确，防呆治具与SOP修订现场验证有效，同意闭环。');
    setForceAllMembers(false);
    setDetailTab('team');
    setView({ mode: 'buyerReview', id: zg.id });
  };

  const openSupplierRejectDialog = zg => {
    setConfirmDlg({
      title: `拒绝/申诉 8D 整改单 · ${zg.zgNo}`,
      message: `确定拒绝或申诉整改单 ${zg.zgNo}（${zg.title}）？`,
      description: '请详细填写异议理由，提交后单据状态更新为「已拒绝」并通知采购端 SQE 介入协商。',
      tone: 'danger',
      requireReason: true,
      reasonLabel: '供应商拒绝/申诉原因',
      reasonPlaceholder: '如：经产线追溯核实该批次非我司不良责任，申请联合复判...',
      onConfirm: reason => {
        const res = runAction(
          dispatch,
          { type: 'SUPPLIER_REJECT_RECTIFICATION', id: zg.id, reason, actor },
          ctx?.notify
        );
        if (res.ok) {
          ctx?.notify?.(`整改单 ${zg.zgNo} 已提交拒绝/申诉（状态：已拒绝）`, 'warn');
          if (view?.id === zg.id) setView({ mode: 'view', id: zg.id });
        }
      },
    });
  };

  const openCloseArchiveDialog = zg => {
    setConfirmDlg({
      title: `8D 整改单结案归档 · ${zg.zgNo}`,
      message: `确认对已完成评审的 8D 整改单 ${zg.zgNo} 执行结案归档？`,
      description: '结案归档后状态将流转为「整改完成」，并自动向供应商发送结案通知。',
      tone: 'primary',
      confirmText: '确认结案归档',
      showReason: true,
      reasonLabel: '最终结案结论',
      defaultReason: '评审小组一致通过8D改善验证，首件CPK≥1.67达标，正式结案归档。',
      onConfirm: conclusion => {
        const res = runAction(
          dispatch,
          { type: 'CLOSE_RECTIFICATION', id: zg.id, conclusion, actor },
          ctx?.notify
        );
        if (res.ok) {
          ctx?.notify?.(`8D整改单 ${zg.zgNo} 已正式结案归档（状态：整改完成）！`, 'success');
          if (view?.id === zg.id) setView({ mode: 'view', id: zg.id });
        }
      },
    });
  };

  const openCreateRectification = () => {
    const sup = state.suppliers[0];
    setDetailTab('basic');
    setIsDirty(false);
    setView({
      mode: 'create',
      draft: {
        id: `ZG-${Date.now()}`,
        zgNo: nextDocNo('ZG', state.rectifications.map(z => z.zgNo)),
        title: '快充芯片MSL3防潮铝箔袋封口漏气8D改善要求',
        supplierEls: sup.elsAccount,
        supplierName: sup.name,
        supplierErp: sup.erpCode || 'V20260101',
        companyCode: companyOptions[0],
        purchaseOrg: purchaseOrgOptions[0],
        supplierOwner: sup.contactName || '赵怡',
        zgType: '质量整改',
        status: '新建',
        dueDate: '2026-12-12',
        publishFlag: '未发布',
        needPreApproval: '否',
        needResultApproval: '否',
        applicant: actor,
        dept: '803_来料品质部(IQC)',
        conclusion: '',
        rejectReason: '',
        docDate: TODAY,
        items: [
          {
            seq: 1,
            sourceType: '来料检测',
            sourceNo: 'CK202611240003',
            defectType: '包装防潮缺陷',
            severity: '中',
            occurTime: TODAY,
            issueType: '包装封测制程波动',
            summary: '抽检发现2卷编带真空袋热封边虚焊导致湿度卡变粉',
            rootCause: '',
            tempAction: '',
            permAction: '',
            finishDate: '',
          },
        ],
        reviewTeam: [
          { seq: 1, account: 'zhangwei_张伟', name: '张伟', phone: '13823508804', email: 'zhangwei@qstech.com', decision: '待评审', opinion: '', isLeader: '是' },
          { seq: 2, account: 'lifeng_李峰', name: '李峰', phone: '13823508803', email: 'lifeng@qstech.com', decision: '待评审', opinion: '', isLeader: '否' },
        ],
        attachments: [],
      },
    });
  };

  if (view) {
    const liveZg = view.id ? state.rectifications.find(z => z.id === view.id) : null;
    const zg = view.draft || liveZg;
    if (!zg) {
      return null;
    }
    const isEdit = view.mode === 'create' || view.mode === 'edit';
    const isSupFeedback = view.mode === 'supFeedback';
    const isBuyerReview = view.mode === 'buyerReview';

    const patchDraft = change => {
      setIsDirty(true);
      setView(old => ({ ...old, draft: { ...(old.draft || structuredClone(zg)), ...change } }));
    };

    const saveBuyerZg = publishNow => {
      const data = structuredClone(view.draft || zg);
      if (!data.title?.trim() || !data.items?.length) {
        return ctx?.notify?.('请填写整改标题并至少保留 1 条整改异常行！', 'warn');
      }
      const missingReq = data.items.find(it => !it.defectType?.trim() || !it.severity || !it.summary?.trim());
      if (missingReq) {
        setDetailTab('lines');
        return ctx?.notify?.('请完整填写必填项：缺陷类型、严重程度及问题简述！', 'warn');
      }
      const res = runAction(
        dispatch,
        { type: 'SAVE_RECTIFICATION', data, isNew: view.mode === 'create', actor },
        ctx?.notify
      );
      if (!res.ok) return;
      const saved = res.data;
      if (publishNow && saved?.id) {
        const pub = runAction(dispatch, { type: 'PUBLISH_RECTIFICATION', id: saved.id, actor }, ctx?.notify);
        if (!pub.ok) return;
        ctx?.notify?.(`整改单 ${saved.zgNo} 已发布下发供应商（状态：整改中）！`, 'success');
      } else {
        ctx?.notify?.(`整改单草稿 ${saved?.zgNo || data.zgNo} 已保存`, 'success');
      }
      setIsDirty(false);
      setView({ mode: 'view', id: saved?.id || data.id });
    };

    const submitSupplier8D = () => {
      const data = structuredClone(view.draft || zg);
      const incomplete = (data.items || []).find(it => !it.rootCause?.trim() || !it.tempAction?.trim() || !it.permAction?.trim());
      if (incomplete) {
        setDetailTab('lines');
        return ctx?.notify?.('请完整填写 8D【根本原因】、【临时围堵措施】与【长期纠正预防措施】！', 'warn');
      }
      const items = (data.items || []).map(it => ({ ...it, finishDate: it.finishDate || TODAY }));
      const res = runAction(
        dispatch,
        { type: 'SUPPLIER_SUBMIT_8D', id: zg.id, items, attachments: data.attachments || [], actor },
        ctx?.notify
      );
      if (res.ok) {
        ctx?.notify?.(`8D改善对策已提交！单据 ${zg.zgNo} 已流转为【评审中】推送采购端 SQE 会签评审！`, 'success');
        setIsDirty(false);
        setView({ mode: 'view', id: zg.id });
      }
    };

    const submitSqeReview = () => {
      if (reviewDecision === '驳回' && !reviewOpinion.trim()) {
        return ctx?.notify?.('选择「驳回」时必须填写具体退回整改意见！', 'warn');
      }
      const res = runAction(
        dispatch,
        {
          type: 'SUBMIT_RECTIFICATION_REVIEW',
          id: zg.id,
          memberAccount: reviewMember,
          decision: reviewDecision,
          opinion: reviewOpinion.trim(),
          forceAll: forceAllMembers,
          actor,
        },
        ctx?.notify
      );
      if (!res.ok) return;
      const updated = res.data;
      if (reviewDecision === '驳回') {
        ctx?.notify?.(`SQE已驳回整改报告！单据 ${zg.zgNo} 已退回供应商重新整改（状态：整改中）`, 'warn');
        setView({ mode: 'view', id: zg.id });
      } else if (updated?.status === '评审完成') {
        ctx?.notify?.(`评审小组全员同意通过！单据 ${zg.zgNo} 已进入【评审完成】，现可点击「结案归档」！`, 'success');
        setView({ mode: 'view', id: zg.id });
      } else {
        const nextPending = (updated?.reviewTeam || []).find(m => m.decision === '待评审');
        setReviewMember(nextPending?.account || '');
        ctx?.notify?.(`成员评审「同意」已记录！尚有成员待会签，可继续选择下一位成员评审或勾选一键会签。`, 'success');
      }
    };

    const topActions = [];
    if (isEdit) {
      topActions.push({ label: '保存草稿', tone: 'default', onClick: () => saveBuyerZg(false) });
      topActions.push({ label: '发布下发供应商', tone: 'primary', icon: Send, onClick: () => saveBuyerZg(true) });
    } else if (isSupFeedback) {
      topActions.push({ label: '提交8D整改反馈', tone: 'primary', icon: Send, onClick: submitSupplier8D });
      topActions.push({ label: '拒绝/申诉', tone: 'default', icon: XCircle, onClick: () => openSupplierRejectDialog(zg) });
    } else if (isBuyerReview) {
      topActions.push({
        label: reviewDecision === '驳回' ? '提交评审(驳回退回)' : '提交评审(同意)',
        tone: 'primary',
        icon: CheckCircle2,
        onClick: submitSqeReview,
      });
    } else {
      if (!isSupplier && zg.status === '新建') {
        topActions.push({ label: '编辑', tone: 'default', onClick: () => { setIsDirty(false); setView({ mode: 'edit', id: zg.id, draft: structuredClone(zg) }); } });
        topActions.push({
          label: '发布下发',
          tone: 'primary',
          icon: Send,
          onClick: () => {
            const res = runAction(dispatch, { type: 'PUBLISH_RECTIFICATION', id: zg.id, actor }, ctx?.notify);
            if (res.ok) ctx?.notify?.(`整改单 ${zg.zgNo} 已发布下发供应商`, 'success');
          },
        });
      }
      if (!isSupplier && zg.status === '评审中') {
        topActions.push({
          label: '进入SQE评审',
          tone: 'primary',
          icon: ClipboardCheck,
          onClick: () => openBuyerReviewMode(zg),
        });
      }
      if (!isSupplier && zg.status === '评审完成') {
        topActions.push({
          label: '结案归档',
          tone: 'primary',
          icon: Archive,
          onClick: () => openCloseArchiveDialog(zg),
        });
      }
      if (isSupplier && zg.status === '整改中') {
        topActions.push({
          label: '填写8D整改反馈',
          tone: 'primary',
          onClick: () => {
            setDetailTab('lines');
            setIsDirty(false);
            setView({ mode: 'supFeedback', id: zg.id, draft: structuredClone(zg) });
          },
        });
        topActions.push({
          label: '拒绝/申诉',
          tone: 'default',
          icon: XCircle,
          onClick: () => openSupplierRejectDialog(zg),
        });
      }
      topActions.push({ label: '审计日志', tone: 'default', icon: History, onClick: () => setLogDocNo(zg.zgNo) });
      topActions.push({ label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(zg.zgNo) });
    }

    return (
      <>
        <QqtDetailShell
          title={
            isEdit ? (view.mode === 'create' ? '新建供应商8D质量整改单' : `编辑供应商整改单 · ${zg.zgNo}`)
            : isSupFeedback ? `供应商8D整改对策反馈 · ${zg.zgNo}`
            : isBuyerReview ? `SQE评审小组会签评审 · ${zg.zgNo}`
            : `供应商整改单详情 · ${zg.zgNo}`
          }
          subtitle={`类型：${zg.zgType} · 限期：${zg.dueDate}`}
          status={zg.status}
          copyValue={zg.zgNo}
          dirty={isDirty}
          onDirtyChange={ctx?.setDirty}
          onBack={clearRouteDoc}
          actions={topActions}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'basic', label: '基本信息' },
              { key: 'lines', label: '供应商整改行信息(8D)', badge: zg.items?.length || 0 },
              { key: 'team', label: '评审小组', badge: zg.reviewTeam?.length || 0 },
              { key: 'files', label: '说明附件', badge: zg.attachments?.length || 0 },
            ]}
          />

          <div className="p-4">
            {isBuyerReview && (
              <div className="mb-4 p-3.5 bg-[#f7fbff] border border-[#91d5ff] rounded-[2px] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-[13px] text-[#0958d9]">
                    SQE 评审小组会签录入（全员「同意」自动流转为「评审完成」；任一「驳回」退回「整改中」）
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[12px] text-[#262626] cursor-pointer">
                    <QqtCheckbox label="代表全部成员一键会签" checked={forceAllMembers} onChange={setForceAllMembers} />
                    <span>代表全部成员一键会签</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-[220px_210px_1fr] gap-3 items-center">
                  <QqtSelect
                    ariaLabel="选择评审成员"
                    disabled={forceAllMembers}
                    value={reviewMember}
                    onChange={setReviewMember}
                    options={(zg.reviewTeam || []).map(m => ({
                      value: m.account,
                      label: `${m.name} (${m.decision || '待评审'})`,
                    }))}
                  />
                  <QqtSelect
                    ariaLabel="选择评审结论"
                    value={reviewDecision}
                    onChange={val => {
                      setReviewDecision(val);
                      if (val === '驳回' && reviewOpinion.includes('同意闭环')) {
                        setReviewOpinion('');
                      } else if (val === '同意' && !reviewOpinion.trim()) {
                        setReviewOpinion('供方8D根因定位准确，防呆治具与SOP修订现场验证有效，同意闭环。');
                      }
                    }}
                    options={[
                      { value: '同意', label: '评审结论：同意（通过会签）' },
                      { value: '驳回', label: '评审结论：驳回（退回整改中）' },
                    ]}
                  />
                  <input
                    type="text"
                    value={reviewOpinion}
                    onChange={e => setReviewOpinion(e.target.value)}
                    placeholder={reviewDecision === '驳回' ? '*请输入具体退回整改意见（必填）...' : '请输入SQE评审验证结论...'}
                    className="qqt-input w-full"
                  />
                </div>
              </div>
            )}

            {detailTab === 'basic' && (
              <QqtFormGrid
                editable={isEdit}
                values={{
                  ...zg,
                  needPreApproval: zg.needPreApproval || '否',
                  needResultApproval: zg.needResultApproval || '否',
                  docDate: zg.docDate || '2026-11-26',
                }}
                onElsClick={ctx?.onElsClick}
                onChange={(k, v) => {
                  if (k === 'supplierEls') {
                    const s = state.suppliers.find(x => x.elsAccount === v);
                    patchDraft({
                      supplierEls: v,
                      supplierName: s?.name || '',
                      supplierErp: s?.erpCode || '',
                      supplierOwner: s?.contactName || '',
                    });
                  } else {
                    patchDraft({ [k]: v });
                  }
                }}
                fields={[
                  { key: 'zgNo', label: '报表编码(整改单号)', readOnly: true },
                  {
                    key: 'supplierEls', label: '供应商ELS账号', required: true, isEls: true,
                    type: 'select', options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                  },
                  { key: 'supplierName', label: '供应商名称', readOnly: true },
                  { key: 'supplierErp', label: '供应商ERP编码', readOnly: true },
                  { key: 'companyCode', label: '公司代码', required: true, type: 'select', options: companyOptions },
                  { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: purchaseOrgOptions },
                  { key: 'zgType', label: '整改类型', type: 'select', options: ['质量整改', '现场考察整改', '绩效整改'] },
                  { key: 'status', label: '单据状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'dueDate', label: '要求完成时间', required: true, type: 'date' },
                  { key: 'publishFlag', label: '发布标识', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'needPreApproval', label: '是否需要发布前审批', type: 'select', options: ['否', '是'] },
                  { key: 'needResultApproval', label: '是否需要结果审批', type: 'select', options: ['否', '是'] },
                  { key: 'title', label: '整改标题', required: true, span: 2 },
                  { key: 'docDate', label: '单据日期', type: 'date' },
                  { key: 'applicant', label: '申请人', readOnly: true },
                  { key: 'dept', label: '申请人部门', readOnly: true },
                  { key: 'conclusion', label: '结案结论', readOnly: true },
                  ...(zg.rejectReason ? [{ key: 'rejectReason', label: '供方拒绝/申诉原因', readOnly: true, span: 3 }] : []),
                ]}
              />
            )}

            {detailTab === 'lines' && (
              <div>
                <div className="flex items-center justify-between mb-2.5 gap-2 flex-wrap">
                  <span className="text-[12px] text-[#595959]">
                    浅粉底列为当前角色必填管控项；点击蓝色来源单号可穿透跳转至退货单、来料检测单或采购订单详情。
                  </span>
                  {isEdit && (
                    <QqtButton
                      tone="primary"
                      icon={Plus}
                      onClick={() => {
                        const nextItems = [
                          ...(zg.items || []),
                          {
                            seq: (zg.items?.length || 0) + 1,
                            sourceType: '来料检测',
                            sourceNo: 'CK202611300001',
                            defectType: '尺寸超差',
                            severity: '高',
                            occurTime: TODAY,
                            issueType: '模具磨损未点检',
                            summary: '关键装配卡扣CPK<1.33',
                            rootCause: '',
                            tempAction: '',
                            permAction: '',
                            finishDate: '',
                          },
                        ];
                        patchDraft({ items: nextItems });
                      }}
                    >
                      添加整改问题行
                    </QqtButton>
                  )}
                </div>
                <div className="qqt-table-wrap">
                  <table className="qqt-table">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">序号</th>
                        <th>来源类型</th>
                        <th>来源单号</th>
                        <th className={isEdit ? 'is-editable-col' : ''}>*缺陷类型</th>
                        <th className={isEdit ? 'is-editable-col' : ''}>*严重程度</th>
                        <th>发生时间</th>
                        <th className={isEdit ? 'is-editable-col' : ''}>*问题类型</th>
                        <th className={isEdit ? 'is-editable-col' : ''} style={{ minWidth: 220 }}>*问题简述</th>
                        <th className={isSupFeedback ? 'is-editable-col' : ''} style={{ minWidth: 210 }}>*根本原因(D4)</th>
                        <th className={isSupFeedback ? 'is-editable-col' : ''} style={{ minWidth: 210 }}>*临时围堵措施(D3)</th>
                        <th className={isSupFeedback ? 'is-editable-col' : ''} style={{ minWidth: 230 }}>*长期纠正预防措施(8D-D5/D6)</th>
                        <th>整改完成日期</th>
                        {isEdit && <th className="w-16 text-center">操作</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(zg.items || []).map((it, idx) => {
                        const updateLine = patch => {
                          const nextItems = zg.items.map((x, i) => (i === idx ? { ...x, ...patch } : x));
                          patchDraft({ items: nextItems });
                        };
                        return (
                          <tr key={idx}>
                            <td className="text-center">{idx + 1}</td>
                            <td>
                              {isEdit ? (
                                <QqtSelect
                                  value={it.sourceType}
                                  options={['来料检测', '退货通知', '来料异常', '采购订单', '现场审核']}
                                  onChange={v => updateLine({ sourceType: v })}
                                  className="w-28"
                                />
                              ) : it.sourceType}
                            </td>
                            <td>
                              {isEdit ? (
                                <input
                                  type="text"
                                  value={it.sourceNo || ''}
                                  onChange={e => updateLine({ sourceNo: e.target.value })}
                                  className="qqt-input w-36 h-7 font-mono"
                                />
                              ) : it.sourceNo ? (
                                <button
                                  type="button"
                                  className="qqt-link font-mono"
                                  onClick={() => navigateSourceDoc(it.sourceNo, it.sourceType)}
                                >
                                  {it.sourceNo}
                                </button>
                              ) : '—'}
                            </td>
                            <td className={isEdit ? 'is-editable-col' : ''}>
                              {isEdit ? (
                                <input
                                  type="text"
                                  value={it.defectType}
                                  onChange={e => updateLine({ defectType: e.target.value })}
                                  className="qqt-input w-32 h-7 bg-white"
                                />
                              ) : <span className="font-medium text-[#cf1322]">{it.defectType}</span>}
                            </td>
                            <td className={isEdit ? 'is-editable-col' : ''}>
                              {isEdit ? (
                                <QqtSelect
                                  value={it.severity}
                                  options={['高', '中', '低']}
                                  onChange={v => updateLine({ severity: v })}
                                  className="w-20 bg-white"
                                />
                              ) : (
                                <QqtStatusBadge value={it.severity || '中'} tone={severityTone(it.severity)} />
                              )}
                            </td>
                            <td>{it.occurTime || TODAY}</td>
                            <td className={isEdit ? 'is-editable-col' : ''}>
                              {isEdit ? (
                                <input
                                  type="text"
                                  value={it.issueType}
                                  onChange={e => updateLine({ issueType: e.target.value })}
                                  className="qqt-input w-36 h-7 bg-white"
                                />
                              ) : it.issueType}
                            </td>
                            <td className={isEdit ? 'is-editable-col' : ''}>
                              {isEdit ? (
                                <input
                                  type="text"
                                  value={it.summary}
                                  onChange={e => updateLine({ summary: e.target.value })}
                                  className="qqt-input w-56 h-7 bg-white"
                                />
                              ) : <span className="whitespace-normal block">{it.summary}</span>}
                            </td>
                            <td className={isSupFeedback ? 'is-editable-col' : ''}>
                              {isSupFeedback ? (
                                <input
                                  type="text"
                                  value={it.rootCause || ''}
                                  placeholder="填写5Why根本原因分析..."
                                  onChange={e => updateLine({ rootCause: e.target.value })}
                                  className="qqt-input w-52 h-7 bg-white"
                                />
                              ) : (it.rootCause ? <span className="whitespace-normal block">{it.rootCause}</span> : <span className="text-[#bfbfbf]">待供方回填</span>)}
                            </td>
                            <td className={isSupFeedback ? 'is-editable-col' : ''}>
                              {isSupFeedback ? (
                                <input
                                  type="text"
                                  value={it.tempAction || ''}
                                  placeholder="填写在库/在途100%全检围堵措施..."
                                  onChange={e => updateLine({ tempAction: e.target.value })}
                                  className="qqt-input w-52 h-7 bg-white"
                                />
                              ) : (it.tempAction ? <span className="whitespace-normal block">{it.tempAction}</span> : <span className="text-[#bfbfbf]">待供方回填</span>)}
                            </td>
                            <td className={isSupFeedback ? 'is-editable-col' : ''}>
                              {isSupFeedback ? (
                                <input
                                  type="text"
                                  value={it.permAction || ''}
                                  placeholder="填写防呆治具/SOP/PFMEA长期对策..."
                                  onChange={e => updateLine({ permAction: e.target.value })}
                                  className="qqt-input w-60 h-7 bg-white"
                                />
                              ) : (it.permAction ? <span className="whitespace-normal block">{it.permAction}</span> : <span className="text-[#bfbfbf]">待供方回填</span>)}
                            </td>
                            <td>
                              {isSupFeedback ? (
                                <input
                                  type="date"
                                  value={it.finishDate || TODAY}
                                  onChange={e => updateLine({ finishDate: e.target.value })}
                                  className="qqt-input w-36 h-7"
                                />
                              ) : (it.finishDate || zg.dueDate)}
                            </td>
                            {isEdit && (
                              <td className="text-center">
                                <button
                                  type="button"
                                  className="qqt-link !text-[#ff4d4f]"
                                  onClick={() => patchDraft({ items: zg.items.filter((_, i) => i !== idx) })}
                                >
                                  删除
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailTab === 'team' && (
              <div>
                {isEdit && (
                  <div className="mb-2.5 flex justify-end">
                    <QqtButton tone="primary" icon={Plus} onClick={() => setMemberPickerOpen(true)}>添加 · 选择评审人员</QqtButton>
                  </div>
                )}
                <div className="qqt-table-wrap">
                  <table className="qqt-table">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">序号</th>
                        <th>报告编码</th>
                        <th>成员账号</th>
                        <th>成员姓名</th>
                        <th>联系电话</th>
                        <th>电子邮件</th>
                        <th>评审结论</th>
                        <th>评审意见</th>
                        <th className="w-20 text-center">是否组长</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(zg.reviewTeam || []).map((m, idx) => (
                        <tr key={idx}>
                          <td className="text-center">{idx + 1}</td>
                          <td className="font-mono">{zg.zgNo}</td>
                          <td className="font-mono">{m.account}</td>
                          <td>{m.name}</td>
                          <td>{m.phone || '—'}</td>
                          <td>{m.email || '—'}</td>
                          <td>
                            <QqtStatusBadge
                              value={m.decision || '待评审'}
                              tone={m.decision === '同意' ? 'success' : m.decision === '驳回' ? 'danger' : 'info'}
                            />
                          </td>
                          <td className="!whitespace-normal !max-w-[280px] py-1.5">{m.opinion || '—'}</td>
                          <td className="text-center">{m.isLeader || '否'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={zg.attachments || []}
                editable={isEdit || isSupFeedback || !['整改完成', '已作废'].includes(zg.status)}
                docNo={zg.zgNo}
                bizType="8D质量整改"
                defaultFileType="8D改善验证报告"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  const nextFiles = [...(zg.attachments || []), entry];
                  if (isEdit || isSupFeedback) {
                    patchDraft({ attachments: nextFiles });
                  } else {
                    commit(prev => {
                      const target = prev.rectifications.find(x => x.id === zg.id);
                      if (target) target.attachments = nextFiles;
                      return prev;
                    });
                  }
                }}
                onDelete={(_raw, idx) => {
                  const nextFiles = (zg.attachments || []).filter((_, i) => i !== idx);
                  if (isEdit || isSupFeedback) {
                    patchDraft({ attachments: nextFiles });
                  } else {
                    commit(prev => {
                      const target = prev.rectifications.find(x => x.id === zg.id);
                      if (target) target.attachments = nextFiles;
                      return prev;
                    });
                  }
                  ctx?.notify?.('附件已删除', 'success');
                }}
              />
            )}
          </div>
        </QqtDetailShell>

        {memberPickerOpen && (
          <PickerModal
            open={memberPickerOpen}
            title="选择评审小组成员"
            columns={[
              { key: 'accountCode', title: '成员账号', width: 150 },
              { key: 'name', title: '姓名', width: 100 },
              { key: 'roleName', title: '岗位角色', width: 185 },
              { key: 'mobile', title: '联系电话', width: 135 },
              { key: 'email', title: '电子邮箱', width: 190 },
            ]}
            rows={state.buyerAccounts}
            onClose={() => setMemberPickerOpen(false)}
            onConfirm={picked => {
              const existing = zg.reviewTeam || [];
              const added = picked
                .filter(p => !existing.some(e => e.account === p.accountCode))
                .map((p, idx) => ({
                  seq: existing.length + idx + 1,
                  account: p.accountCode,
                  name: p.name,
                  phone: p.mobile,
                  email: p.email,
                  decision: '待评审',
                  opinion: '',
                  isLeader: existing.length === 0 && idx === 0 ? '是' : '否',
                }));
              patchDraft({ reviewTeam: [...existing, ...added] });
            }}
          />
        )}

        <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
        <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
      </>
    );
  }

  const tabs = isSupplier
    ? [
        { key: 'ALL', label: '全部' },
        { key: '整改中', label: '整改中' },
        { key: '评审中', label: '评审中' },
        { key: '评审完成', label: '评审完成' },
        { key: '整改完成', label: '整改完成' },
        { key: '已拒绝', label: '已拒绝/退回', match: r => ['已拒绝', '已退回'].includes(r.status) },
      ]
    : [
        { key: 'ALL', label: '全部' },
        { key: '新建', label: '新建' },
        { key: '整改中', label: '整改中' },
        { key: '评审中', label: '评审中' },
        { key: '评审完成', label: '评审完成' },
        { key: '整改完成', label: '整改完成' },
        { key: '已拒绝', label: '已拒绝/退回', match: r => ['已拒绝', '已退回'].includes(r.status) },
        { key: '已作废', label: '已作废' },
      ];

  const columns = isSupplier
    ? [
        { key: 'zgNo', title: '整改单号', width: 148, onClick: r => setView({ mode: 'view', id: r.id }) },
        { key: 'title', title: '整改标题', width: 245 },
        { key: 'status', title: '单据状态', width: 102, render: v => <QqtStatusBadge value={v} /> },
        { key: 'zgType', title: '整改类型', width: 100 },
        { key: 'dueDate', title: '要求完成时间', width: 115 },
        { key: 'buyerEls', title: '采购方ELS账号', width: 120 },
        { key: 'buyerName', title: '采购方名称', width: 190 },
        { key: 'companyCode', title: '公司代码', width: 190 },
        { key: 'purchaseOrg', title: '采购组织', width: 175 },
        { key: 'supplierOwner', title: '供方负责人', width: 100 },
      ]
    : [
        { key: 'zgNo', title: '整改单号', width: 148, onClick: r => setView({ mode: 'view', id: r.id }) },
        { key: 'title', title: '整改标题', width: 245 },
        { key: 'status', title: '单据状态', width: 102, render: v => <QqtStatusBadge value={v} /> },
        { key: 'supplierEls', title: '供应商ELS账号', width: 118, isEls: true },
        { key: 'supplierName', title: '供应商名称', width: 195 },
        { key: 'zgType', title: '整改类型', width: 100 },
        { key: 'dueDate', title: '要求完成时间', width: 115 },
        { key: 'supplierOwner', title: '供应商负责人', width: 108 },
        { key: 'supplierErp', title: '供应商ERP编码', width: 120 },
        { key: 'companyCode', title: '公司代码', width: 190 },
        { key: 'purchaseOrg', title: '采购组织', width: 175 },
      ];

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupRectificationList' : 'PurchaseSupplierRectificationHeadList'}
        caption={isSupplier ? '供应商整改反馈' : '供应商整改'}
        rows={visibleRows}
        statusField="status"
        statusTabs={tabs}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入整改单号/标题/供应商' },
        ]}
        extraBanner={
          isSupplier && visibleRows.length === 0 ? (
            <SupplierSwitchBanner
              currentSupplier={currentSupplier}
              targetHint="提示：可切换至「31061908_深圳裕同雅彩」对【整改中】单据 ZG202611250001 填写8D根因对策并提交评审，或在采购端新建下发。"
            />
          ) : null
        }
        toolbarActions={({ exportCsv }) =>
          isSupplier
            ? [{ label: '导出', icon: Download, onClick: () => exportCsv('供应商整改反馈台账') }]
            : [
                { label: '+ 新增', tone: 'primary', onClick: openCreateRectification },
                { label: '导出', icon: Download, onClick: () => exportCsv('供应商8D整改台账') },
              ]
        }
        columns={columns}
        actionWidth={220}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          if (isSupplier) {
            const canFeedback = row.status === '整改中';
            return [
              { label: '查看', onClick: () => setView({ mode: 'view', id: row.id }) },
              {
                label: '整改反馈',
                disabled: !canFeedback,
                reason: !canFeedback ? '仅【整改中】状态可提交8D反馈' : undefined,
                onClick: () => {
                  setDetailTab('lines');
                  setIsDirty(false);
                  setView({ mode: 'supFeedback', id: row.id, draft: structuredClone(row) });
                },
              },
              {
                label: '拒绝/申诉',
                disabled: !canFeedback,
                danger: true,
                onClick: () => openSupplierRejectDialog(row),
              },
            ];
          }
          const isNew = row.status === '新建';
          const canReview = row.status === '评审中';
          const canClose = row.status === '评审完成';
          return [
            { label: '查看', onClick: () => setView({ mode: 'view', id: row.id }) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态可编辑' : undefined,
              onClick: () => { setIsDirty(false); setView({ mode: 'edit', id: row.id, draft: structuredClone(row) }); },
            },
            canClose
              ? {
                  label: '结案归档',
                  onClick: () => openCloseArchiveDialog(row),
                }
              : {
                  label: '评审',
                  disabled: !canReview,
                  reason: !canReview ? '仅【评审中】状态解锁SQE会签评审' : undefined,
                  onClick: () => openBuyerReviewMode(row),
                },
            {
              label: '更多',
              items: [
                {
                  label: '发布下发',
                  disabled: !isNew,
                  onClick: () => {
                    const res = runAction(dispatch, { type: 'PUBLISH_RECTIFICATION', id: row.id, actor }, ctx?.notify);
                    if (res.ok) ctx?.notify?.(`整改单 ${row.zgNo} 已发布下发至供应商`, 'success');
                  },
                },
                {
                  label: '结案归档',
                  disabled: !canClose,
                  onClick: () => openCloseArchiveDialog(row),
                },
                { label: '审计日志', onClick: () => setLogDocNo(row.zgNo) },
                { label: '单据联查', onClick: () => ctx?.openDocTrace?.(row.zgNo) },
                {
                  label: '作废',
                  disabled: ['整改完成', '已作废'].includes(row.status),
                  danger: true,
                  onClick: () =>
                    setConfirmDlg({
                      title: `作废整改单 · ${row.zgNo}`,
                      message: `确定作废 8D 整改单 ${row.zgNo}？`,
                      tone: 'danger',
                      onConfirm: () => {
                        commit(prev => {
                          const t = prev.rectifications.find(x => x.id === row.id);
                          if (t) t.status = '已作废';
                          return prev;
                        });
                        ctx?.notify?.(`整改单 ${row.zgNo} 已作废`, 'warn');
                      },
                    }),
                },
                {
                  label: '删除草稿',
                  disabled: !isNew,
                  danger: true,
                  onClick: () =>
                    setConfirmDlg({
                      title: `删除整改草稿 · ${row.zgNo}`,
                      message: `确定删除新建草稿 ${row.zgNo}？`,
                      tone: 'danger',
                      onConfirm: () => {
                        commit(prev => {
                          prev.rectifications = prev.rectifications.filter(x => x.id !== row.id);
                          return prev;
                        });
                        ctx?.notify?.(`整改草稿 ${row.zgNo} 已删除`, 'success');
                      },
                    }),
                },
              ],
            },
          ];
        }}
      />

      <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
      <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
    </>
  );
}
