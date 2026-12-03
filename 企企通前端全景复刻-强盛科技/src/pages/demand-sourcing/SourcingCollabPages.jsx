import React, { useMemo, useState } from 'react';
import { CheckCircle2, Eye, History, MessageSquare, Paperclip, Send, Trash2 } from 'lucide-react';
import {
  useSrmStore,
  NOW_STR,
  nextDocNo,
  appendAuditLog,
  pushMessage,
  getActor,
} from '../../store/srmStore.jsx';
import { useDocRouteSync } from '../../hooks/useDocRouteSync.js';
import { QqtButton, QqtDialog, QqtSelect } from '../../components/Primitives.jsx';
import { QqtStatusBadge } from '../../components/StatusBadge.jsx';
import { QqtDataTable } from '../../components/DataGrid.jsx';
import { QqtConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { QqtAuditLogModal } from '../../components/AuditLogModal.jsx';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel.jsx';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout.jsx';
import { StandardListPage } from '../../components/PageScaffold.jsx';

/* ============================================================================
 * 工具函数：寻源业务单据解析、跨页路由与供应商可见性隔离
 * ============================================================================ */

function getTargetPageKey(bizTypeOrNo, isSupplier) {
  const s = String(bizTypeOrNo || '');
  if (s === '询价' || s.startsWith('PE') || s.includes('询价')) {
    return isSupplier ? 'supEnquiries' : 'enquiries';
  }
  if (s === '竞价' || s.startsWith('EB') || s.includes('竞价')) {
    return isSupplier ? 'supEbiddings' : 'ebiddings';
  }
  return isSupplier ? 'supTenders' : 'tenders';
}

function getSourcingDocsByType(state, bizType) {
  if (bizType === '询价') {
    return (state.enquiries || []).map(e => ({
      no: e.rfqNo,
      desc: e.title || '',
      id: e.id,
      status: e.status,
      isPublic: e.scope === '公开询价',
      supplierElsList: (e.quotes || []).map(q => q.supplierEls),
    }));
  }
  if (bizType === '竞价') {
    return (state.ebiddings || []).map(e => ({
      no: e.ebNo,
      desc: e.title || '',
      id: e.id,
      status: e.status,
      isPublic: e.scope === '公开竞价',
      supplierElsList: (e.suppliers || []).map(s => s.supplierEls),
    }));
  }
  return (state.tenders || []).map(t => ({
    no: t.tenderNo,
    desc: t.shortTitle || '',
    id: t.id,
    status: t.status,
    isPublic: t.tenderType === '公开招标',
    supplierElsList: (t.bidders || []).map(b => b.supplierEls),
  }));
}

function canSupplierSeeSourcingDoc(state, bizType, bizNo, supEls) {
  const pool = getSourcingDocsByType(state, bizType);
  const hit = pool.find(d => d.no === bizNo);
  if (!hit) return true;
  return hit.isPublic || hit.supplierElsList.includes(supEls);
}

function resolveDocIdByNo(state, bizType, bizNo) {
  const pool = getSourcingDocsByType(state, bizType);
  return pool.find(d => d.no === bizNo)?.id || '—';
}

/* ============================================================================
 * 1. 寻源资质审查（sourcingQuaReview）
 * - 严禁渲染 + 新增（由供应商公开寻源报名自动触发生成）
 * - 通过/拒绝统一调用 dispatch('AUDIT_SOURCING_QUA') 自动回写 PE/EB/ZB + 日志 + 消息
 * - 手机、邮箱、采购公司全量动态反查，清除硬编码占位符
 * ============================================================================ */

export function SourcingQuaReviewPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);
  const [activeId, setActiveId] = useState(null);
  const [auditNote, setAuditNote] = useState('原厂授权书、ISO9001及RoHS检测报告齐全真实，准予开放公开寻源应标报价权限。');
  const [confirmRejectOpen, setConfirmRejectOpen] = useState(false);
  const [auditModalNo, setAuditModalNo] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.sourcingQuaReviews || [],
    (r, docId) => r.id === docId || r.reviewNo === docId,
    r => setActiveId(r.id),
    () => setActiveId(null)
  );

  const curItem = (state.sourcingQuaReviews || []).find(r => r.id === activeId);
  const defaultCompany = state.tenant?.companyName || 'G01_深圳强盛科技股份有限公司';

  const handleBack = () => {
    setActiveId(null);
    clearRouteDoc();
  };

  const handleAudit = pass => {
    if (!curItem) return;
    if (!pass && !auditNote.trim()) {
      ctx?.notify?.('拒绝资质审查时请填写审查批复原因', 'warn');
      return;
    }
    try {
      dispatch({
        type: 'AUDIT_SOURCING_QUA',
        id: curItem.id,
        pass,
        remark: `[${actor}审查] ${auditNote.trim() || (pass ? '资质审查通过' : '资质审查拒绝')}`,
        actor,
      });
      ctx?.notify?.(
        pass
          ? `资格预审单 ${curItem.reviewNo} 审查通过！已自动回写 ${curItem.sourceNo} 并开放【${curItem.supplierName}】报价/投标权限`
          : `已拒绝【${curItem.supplierName}】对 ${curItem.sourceNo} 的公开寻源报名申请`,
        pass ? 'success' : 'warn'
      );
      setConfirmRejectOpen(false);
      handleBack();
    } catch (err) {
      ctx?.notify?.(err?.message || '资质审查处理失败', 'error');
    }
  };

  if (curItem) {
    const canAudit = curItem.status === '未审查';
    const sup = (state.suppliers || []).find(s => s.elsAccount === curItem.supplierEls);
    const detailValues = {
      ...curItem,
      mobile: curItem.mobile || sup?.regMobile || '—',
      email: curItem.email || sup?.contactEmail || '—',
      company: curItem.company || defaultCompany,
    };

    return (
      <>
        <QqtDetailShell
          title={`寻源公开报名资质审查 · ${curItem.reviewNo}`}
          subtitle={`${curItem.status} | 来源寻源单：${curItem.sourceNo}`}
          onBack={handleBack}
          actions={[
            { label: '审查日志', tone: 'default', icon: History, onClick: () => setAuditModalNo(curItem.reviewNo) },
            { label: '通 过', tone: 'primary', icon: CheckCircle2, disabled: !canAudit, onClick: () => handleAudit(true) },
            { label: '拒 绝', tone: 'danger', disabled: !canAudit, onClick: () => setConfirmRejectOpen(true) },
          ]}
        >
          <div className="p-4 space-y-4">
            <QqtFormGrid
              editable={false}
              values={detailValues}
              onElsClick={ctx?.onElsClick}
              fields={[
                { key: 'reviewNo', label: '资质审查单号' },
                { key: 'createdDate', label: '资格审查报名时间' },
                { key: 'status', label: '审查状态', render: v => <QqtStatusBadge value={v} /> },
                { key: 'supplierEls', label: '供应商ELS账号', isEls: true },
                { key: 'supplierName', label: '供应商名称' },
                { key: 'bidder', label: '报名联系人' },
                { key: 'mobile', label: '手机号' },
                { key: 'email', label: '电子邮箱' },
                { key: 'company', label: '采购公司' },
                { key: 'sourceType', label: '来源寻源类型' },
                {
                  key: 'sourceNo',
                  label: '关联寻源单号',
                  render: v => (
                    <button
                      type="button"
                      className="qqt-link font-mono"
                      onClick={() => ctx?.navigate?.(getTargetPageKey(v, false), v)}
                    >
                      {v}
                    </button>
                  ),
                },
                { key: 'remark', label: '报名说明与审查备注', span: 2 },
              ]}
            />
            {canAudit && (
              <div className="space-y-1.5">
                <div className="text-[12.5px] font-semibold">审查批复意见：</div>
                <textarea
                  rows={2}
                  value={auditNote}
                  onChange={e => setAuditNote(e.target.value)}
                  placeholder="请输入审查意见（通过将自动向对应寻源单写入供方报价/投标资格）..."
                  className="qqt-input w-full h-auto py-1.5"
                />
              </div>
            )}
            <QqtAttachmentPanel
              title="供应商在线报名提交资质附件"
              attachments={curItem.attachments || []}
              editable={canAudit}
              ctx={ctx}
              defaultFileType="资格预审补充材料"
              onChange={nextFiles => {
                commit(prev => {
                  const target = (prev.sourcingQuaReviews || []).find(x => x.id === curItem.id);
                  if (target) target.attachments = nextFiles;
                  return prev;
                });
              }}
            />
          </div>
        </QqtDetailShell>

        <QqtConfirmDialog
          open={confirmRejectOpen}
          title="确认拒绝该供应商的公开寻源报名？"
          description={`拒绝后，${curItem.supplierName}（${curItem.supplierEls}）将无法参与 ${curItem.sourceNo} 的报价或投标，并会收到站内通知。`}
          tone="danger"
          confirmText="确认拒绝"
          onCancel={() => setConfirmRejectOpen(false)}
          onConfirm={() => handleAudit(false)}
        />
        <QqtAuditLogModal open={Boolean(auditModalNo)} docNo={auditModalNo} onClose={() => setAuditModalNo(null)} />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="SourcingQuaReviewList"
        caption="寻源资质审查列表"
        rows={state.sourcingQuaReviews || []}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '未审查', label: '未审查' },
          { key: '审查通过', label: '审查通过' },
          { key: '审查拒绝', label: '审查拒绝' },
        ]}
        queryFields={[
          { key: 'reviewNo', label: '资格审查单号', placeholder: '请输入审查单号/供应商/来源单号', keys: ['reviewNo', 'supplierName', 'sourceNo'] },
          { key: 'sourceType', label: '来源类型', type: 'select', options: ['公开询价', '竞价', '招标'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          // 严禁渲染 + 新增 按钮（由供应商公开寻源报名自动触发生成）
          { label: '更多', dropdownItems: [{ label: '导出资格审查记录', onClick: () => exportCsv('强盛科技_寻源资质审查') }] },
        ]}
        onElsClick={ctx?.onElsClick}
        columns={[
          { key: 'reviewNo', title: '资质审查单号', width: 155, onClick: r => setActiveId(r.id) },
          { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 225 },
          { key: 'status', title: '审查状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
          { key: 'bidder', title: '报名联系人', width: 100 },
          { key: 'sourceType', title: '来源类型', width: 105 },
          {
            key: 'sourceNo',
            title: '来源单号',
            width: 150,
            onClick: r => ctx?.navigate?.(getTargetPageKey(r.sourceNo || r.sourceType, false), r.sourceNo),
          },
          { key: 'company', title: '采购公司', width: 185, render: v => v || defaultCompany },
          { key: 'remark', title: '备注', width: 260 },
          { key: 'createdBy', title: '创建人', width: 130 },
          { key: 'createdDate', title: '创建时间', width: 160 },
        ]}
        actionWidth={165}
        rowActions={row => [
          { label: row.status === '未审查' ? '审查' : '查看', onClick: () => setActiveId(row.id) },
          { label: '记录', onClick: () => setAuditModalNo(row.reviewNo) },
        ]}
      />
      <QqtAuditLogModal open={Boolean(auditModalNo)} docNo={auditModalNo} onClose={() => setAuditModalNo(null)} />
    </>
  );
}

/* ============================================================================
 * 2. 澄清（clarifications 双端）
 * - 采购端：动态联动业务类型与业务单号选择、附件持久化、发布后锁定编辑/删除 + 二次确认删除
 * - 供应商端：严格只读 + 仅展示已发布且供方有权查看（公开或受邀参与）的澄清单
 * ============================================================================ */

export function ClarificationsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const isSupplier = ctx?.role === 'supplier';
  const supEls = ctx?.currentSupplier?.elsAccount || '31015852';
  const actor = getActor(ctx);

  const [mode, setMode] = useState('list'); // 'list' | 'detail' | 'edit'
  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('basic');
  const [draft, setDraft] = useState(null);
  const [richPreviewItem, setRichPreviewItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [auditModalNo, setAuditModalNo] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.clarifications || [],
    (c, docId) => c.id === docId || c.clarNo === docId,
    c => {
      if (isSupplier && (c.status !== '已发布' || !canSupplierSeeSourcingDoc(state, c.bizType, c.bizNo, supEls))) {
        return;
      }
      setActiveId(c.id);
      setMode('detail');
    },
    () => {
      setActiveId(null);
      setMode('list');
    }
  );

  const rows = useMemo(() => {
    const all = state.clarifications || [];
    if (!isSupplier) return all;
    return all.filter(c => c.status === '已发布' && canSupplierSeeSourcingDoc(state, c.bizType, c.bizNo, supEls));
  }, [state, isSupplier, supEls]);

  const curClar = (state.clarifications || []).find(c => c.id === activeId);

  const handleBack = () => {
    setMode('list');
    setActiveId(null);
    setDraft(null);
    clearRouteDoc();
  };

  const openEdit = existing => {
    if (existing) {
      setDraft({
        ...structuredClone(existing),
        attachments: structuredClone(existing.attachments || []),
      });
    } else {
      const clarNo = nextDocNo('CN', (state.clarifications || []).map(c => c.clarNo));
      const firstRfq = getSourcingDocsByType(state, '询价')[0];
      setDraft({
        id: `CLF-${Date.now()}`,
        clarNo,
        bizType: '询价',
        bizNo: firstRfq?.no || '',
        bizDesc: firstRfq?.desc || '',
        snowId: firstRfq?.id || '',
        title: '',
        status: '未发布',
        content: '',
        remark: '',
        createdBy: actor,
        createdDate: NOW_STR(),
        attachments: [],
      });
    }
    setTab('basic');
    setMode('edit');
  };

  const publishById = clarDoc => {
    commit(prev => {
      const t = (prev.clarifications || []).find(x => x.id === clarDoc.id);
      if (t) {
        t.status = '已发布';
        t.updatedBy = actor;
        t.updatedDate = NOW_STR();
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/sourcing/clarification/publish',
          content: `正式发布寻源澄清单 ${t.clarNo}（关联${t.bizType} ${t.bizNo}）：${t.title}`,
          docNo: t.clarNo,
          actionType: '发布澄清',
        });
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'supplier',
          title: `【寻源澄清公告】${t.clarNo} · ${t.title}`,
          content: `关联${t.bizType}单 ${t.bizNo} 发布澄清说明：${(t.content || '').slice(0, 80)}`,
          bizType: '寻源澄清',
          actionType: '澄清发布',
          route: 'supClarifications',
          docNo: t.clarNo,
        });
      }
      return prev;
    });
    ctx?.notify?.(`澄清单 ${clarDoc.clarNo} 已正式发布至供应商门户！（编辑与删除已自动锁定）`, 'success');
  };

  const saveClar = publishNow => {
    if (!draft.bizNo) {
      ctx?.notify?.('请选择关联的寻源业务单号', 'warn');
      return;
    }
    if (!draft.title?.trim() || !draft.content?.trim()) {
      ctx?.notify?.('请完整填写事项标题与澄清正文内容', 'warn');
      return;
    }
    const saved = {
      ...draft,
      title: draft.title.trim(),
      content: draft.content.trim(),
      status: publishNow ? '已发布' : '未发布',
      updatedBy: actor,
      updatedDate: NOW_STR(),
      attachments: draft.attachments || [],
    };
    commit(prev => {
      const idx = (prev.clarifications || []).findIndex(x => x.id === saved.id);
      if (idx >= 0) prev.clarifications[idx] = saved;
      else prev.clarifications.unshift(saved);
      appendAuditLog(prev, {
        user: actor,
        method: publishNow ? 'POST /srm/sourcing/clarification/publish' : 'POST /srm/sourcing/clarification/save',
        content: `${publishNow ? '保存并发布' : '保存草稿'}寻源澄清单 ${saved.clarNo}（关联 ${saved.bizNo}）`,
        docNo: saved.clarNo,
        actionType: publishNow ? '发布澄清' : '保存澄清草稿',
      });
      if (publishNow) {
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'supplier',
          title: `【寻源澄清公告】${saved.clarNo} · ${saved.title}`,
          content: `关联${saved.bizType}单 ${saved.bizNo} 发布澄清说明：${saved.content.slice(0, 80)}`,
          bizType: '寻源澄清',
          actionType: '澄清发布',
          route: 'supClarifications',
          docNo: saved.clarNo,
        });
      }
      return prev;
    });
    setActiveId(saved.id);
    setDraft(null);
    setMode('detail');
    ctx?.notify?.(
      publishNow
        ? `澄清单 ${saved.clarNo} 已正式发布至供应商门户！（编辑与删除已自动锁定）`
        : `澄清单 ${saved.clarNo} 草稿已保存`,
      'success'
    );
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const removedNo = deleteTarget.clarNo;
    commit(prev => {
      prev.clarifications = (prev.clarifications || []).filter(x => x.id !== deleteTarget.id);
      appendAuditLog(prev, {
        user: actor,
        method: 'DELETE /srm/sourcing/clarification',
        content: `删除未发布寻源澄清单 ${removedNo}`,
        docNo: removedNo,
        actionType: '删除澄清',
      });
      return prev;
    });
    setDeleteTarget(null);
    if (activeId === deleteTarget.id) handleBack();
    ctx?.notify?.(`已删除未发布澄清单 ${removedNo}`, 'success');
  };

  if (mode !== 'list') {
    const editable = mode === 'edit' && !isSupplier;
    const doc = editable ? draft : curClar;
    if (!doc) {
      return null;
    }

    const docOptions = getSourcingDocsByType(state, doc.bizType);
    const bizNoSelectOptions = docOptions.map(d => ({
      value: d.no,
      label: `${d.no} · ${d.desc.slice(0, 20)}`,
    }));
    const displayDoc = {
      ...doc,
      snowId: doc.snowId || resolveDocIdByNo(state, doc.bizType, doc.bizNo),
    };

    const handleDraftFieldChange = (k, v) => {
      setDraft(old => {
        if (!old) return old;
        if (k === 'bizType') {
          const nextPool = getSourcingDocsByType(state, v);
          const first = nextPool[0];
          return {
            ...old,
            bizType: v,
            bizNo: first?.no || '',
            bizDesc: first?.desc || '',
            snowId: first?.id || '',
          };
        }
        if (k === 'bizNo') {
          const hit = getSourcingDocsByType(state, old.bizType).find(d => d.no === v);
          return {
            ...old,
            bizNo: v,
            bizDesc: hit?.desc || old.bizDesc,
            snowId: hit?.id || '',
          };
        }
        return { ...old, [k]: v };
      });
    };

    return (
      <>
        <QqtDetailShell
          title={editable ? `维护寻源澄清公告 · ${doc.clarNo}` : `寻源澄清详情 · ${doc.clarNo}`}
          subtitle={`${doc.status} | 关联${doc.bizType}：${doc.bizNo || '待选择'}`}
          onBack={handleBack}
          actions={
            editable
              ? [
                  { label: '保存草稿', tone: 'default', onClick: () => saveClar(false) },
                  { label: '立即发布澄清', tone: 'primary', icon: Send, onClick: () => saveClar(true) },
                ]
              : [
                  { label: '操作日志', tone: 'default', icon: History, onClick: () => setAuditModalNo(doc.clarNo) },
                  !isSupplier && doc.status === '未发布' && { label: '编 辑', tone: 'default', onClick: () => openEdit(doc) },
                  !isSupplier && doc.status === '未发布' && { label: '删 除', tone: 'danger', icon: Trash2, onClick: () => setDeleteTarget(doc) },
                  !isSupplier && doc.status === '未发布' && {
                    label: '发 布',
                    tone: 'primary',
                    icon: Send,
                    onClick: () => publishById(doc),
                  },
                ]
          }
        >
          <QqtTabs
            tabs={[
              { key: 'basic', label: '基础信息' },
              { key: 'files', label: '附件', badge: (doc.attachments || []).length },
            ]}
            active={tab}
            onChange={setTab}
          />
          <div className="p-4">
            {tab === 'basic' && (
              <QqtFormGrid
                editable={editable}
                values={displayDoc}
                onChange={handleDraftFieldChange}
                fields={[
                  { key: 'clarNo', label: '澄清编号', readOnly: true },
                  { key: 'bizType', label: '业务类型', required: true, type: 'select', options: ['询价', '竞价', '招标'] },
                  editable
                    ? {
                        key: 'bizNo',
                        label: '业务单号',
                        required: true,
                        type: 'select',
                        options: bizNoSelectOptions.length ? bizNoSelectOptions : [{ value: '', label: '暂无可选单据' }],
                      }
                    : {
                        key: 'bizNo',
                        label: '业务单号',
                        render: v => (
                          <button
                            type="button"
                            className="qqt-link font-mono"
                            onClick={() => ctx?.navigate?.(getTargetPageKey(doc.bizType, isSupplier), v)}
                          >
                            {v}
                          </button>
                        ),
                      },
                  { key: 'bizDesc', label: '业务描述' },
                  { key: 'snowId', label: '业务单据ID', readOnly: true },
                  { key: 'status', label: '发布状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'title', label: '事项标题', required: true, span: 2 },
                  editable
                    ? { key: 'content', label: '澄清事项正文', required: true, type: 'textarea', span: 2 }
                    : {
                        key: 'content',
                        label: '澄清事项',
                        span: 2,
                        render: () => (
                          <div className="space-y-1.5">
                            <div className="text-[13px] text-[#262626] whitespace-pre-wrap">{doc.content}</div>
                            <button type="button" onClick={() => setRichPreviewItem(doc)} className="qqt-link font-semibold text-[12px]">
                              <Eye size={13} /> 弹窗放大查阅公告全文
                            </button>
                          </div>
                        ),
                      },
                  { key: 'remark', label: '备注', span: 2 },
                ]}
              />
            )}
            {tab === 'files' && (
              <QqtAttachmentPanel
                title="澄清技术附图与补充文件"
                attachments={doc.attachments || []}
                editable={editable || (!isSupplier && doc.status === '未发布')}
                ctx={ctx}
                defaultFileType="ECN工程变更附图"
                onChange={nextFiles => {
                  if (editable) {
                    setDraft(old => (old ? { ...old, attachments: nextFiles } : old));
                  } else {
                    commit(prev => {
                      const t = (prev.clarifications || []).find(x => x.id === doc.id);
                      if (t) t.attachments = nextFiles;
                      return prev;
                    });
                  }
                }}
              />
            )}
          </div>
        </QqtDetailShell>

        {richPreviewItem && (
          <QqtDialog
            open={Boolean(richPreviewItem)}
            title={`澄清事项富文本公告 · ${richPreviewItem.clarNo}`}
            width={680}
            onClose={() => setRichPreviewItem(null)}
            footer={<QqtButton tone="primary" onClick={() => setRichPreviewItem(null)}>我已知悉</QqtButton>}
          >
            <div className="p-5 bg-[#fafcff] border border-[#d6e4ff] rounded space-y-3">
              <h2 className="text-[16px] font-bold text-[#262626] m-0">{richPreviewItem.title}</h2>
              <div className="text-[12px] text-[#8c8c8c] border-b border-[#e8e8e8] pb-2">
                关联{richPreviewItem.bizType}单号：<span className="font-mono">{richPreviewItem.bizNo}</span> · 发布人：{richPreviewItem.createdBy} · 发布时间：{richPreviewItem.createdDate}
              </div>
              <div className="text-[13.5px] leading-relaxed text-[#262626] whitespace-pre-wrap">
                {richPreviewItem.content}
              </div>
            </div>
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(deleteTarget)}
          title="确认删除该未发布澄清单？"
          description={deleteTarget ? `即将永久删除草稿澄清单 ${deleteTarget.clarNo}（${deleteTarget.title}），删除后不可恢复。` : ''}
          tone="danger"
          confirmText="确认删除"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
        <QqtAuditLogModal open={Boolean(auditModalNo)} docNo={auditModalNo} onClose={() => setAuditModalNo(null)} />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupplierClarificationList' : 'PurchaseClarificationInfoList'}
        caption={isSupplier ? '供应商澄清公告查阅' : '澄清管理列表'}
        rows={rows}
        statusField={isSupplier ? undefined : 'status'}
        statusTabs={
          isSupplier
            ? undefined
            : [
                { key: 'ALL', label: '全部' },
                { key: '未发布', label: '未发布' },
                { key: '已发布', label: '已发布' },
              ]
        }
        queryFields={[
          { key: 'clarNo', label: '澄清单号', placeholder: '澄清单号/标题/业务单号', keys: ['clarNo', 'title', 'bizNo'] },
          { key: 'bizType', label: '业务类型', type: 'select', options: ['询价', '竞价', '招标'] },
        ]}
        toolbarActions={({ exportCsv }) =>
          isSupplier
            ? []
            : [
                { label: '+ 新增', tone: 'primary', onClick: () => openEdit(null) },
                { label: '更多', dropdownItems: [{ label: '导出澄清记录', onClick: () => exportCsv('强盛科技_寻源澄清单') }] },
              ]
        }
        columns={[
          { key: 'clarNo', title: '澄清单号', width: 155, onClick: r => { setActiveId(r.id); setMode('detail'); } },
          { key: 'bizType', title: '业务类型', width: 90 },
          {
            key: 'bizNo',
            title: '业务单号',
            width: 150,
            onClick: r => ctx?.navigate?.(getTargetPageKey(r.bizType, isSupplier), r.bizNo),
          },
          { key: 'bizDesc', title: '业务描述', width: 215 },
          { key: 'title', title: '事项标题', width: 260 },
          { key: 'status', title: '发布状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
          {
            key: 'content',
            title: '澄清事项',
            width: 140,
            render: (_, r) => (
              <button type="button" onClick={() => setRichPreviewItem(r)} className="qqt-link">
                <Eye size={13} /> 点击查看
              </button>
            ),
          },
          { key: 'remark', title: '备注', width: 165 },
          { key: 'createdBy', title: '创建人', width: 135 },
          { key: 'createdDate', title: '创建时间', width: 160 },
        ]}
        actionWidth={isSupplier ? 120 : 210}
        rowActions={row => {
          if (isSupplier) {
            return [{ label: '查看公告', onClick: () => { setActiveId(row.id); setMode('detail'); } }];
          }
          const published = row.status === '已发布';
          return [
            { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
            { label: '编辑', disabled: published, reason: '已发布澄清公告严禁修改', onClick: () => openEdit(row) },
            {
              label: '删除',
              danger: true,
              disabled: published,
              reason: '已发布澄清公告严禁删除',
              onClick: () => setDeleteTarget(row),
            },
            {
              label: '更多',
              items: [
                {
                  label: '发布',
                  disabled: published,
                  onClick: () => publishById(row),
                },
                {
                  label: '操作日志',
                  onClick: () => setAuditModalNo(row.clarNo),
                },
              ],
            },
          ];
        }}
      />

      {richPreviewItem && (
        <QqtDialog
          open={Boolean(richPreviewItem)}
          title={`澄清事项富文本公告 · ${richPreviewItem.clarNo}`}
          width={680}
          onClose={() => setRichPreviewItem(null)}
          footer={<QqtButton tone="primary" onClick={() => setRichPreviewItem(null)}>关 闭</QqtButton>}
        >
          <div className="p-5 bg-[#fafcff] border border-[#d6e4ff] rounded space-y-3">
            <h2 className="text-[16px] font-bold text-[#262626] m-0">{richPreviewItem.title}</h2>
            <div className="text-[12px] text-[#8c8c8c] border-b border-[#e8e8e8] pb-2">
              业务单号：<span className="font-mono">{richPreviewItem.bizNo}</span> · 发布人：{richPreviewItem.createdBy} · 时间：{richPreviewItem.createdDate}
            </div>
            <div className="text-[13.5px] leading-relaxed text-[#262626] whitespace-pre-wrap">
              {richPreviewItem.content}
            </div>
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title="确认删除该未发布澄清单？"
        description={deleteTarget ? `即将永久删除草稿澄清单 ${deleteTarget.clarNo}（${deleteTarget.title}），删除后不可恢复。` : ''}
        tone="danger"
        confirmText="确认删除"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
      <QqtAuditLogModal open={Boolean(auditModalNo)} docNo={auditModalNo} onClose={() => setAuditModalNo(null)} />
    </>
  );
}

/* ============================================================================
 * 3. 答疑（mentorings 双端对称守卫）
 * - 采购端：严禁渲染 + 新增！支持未读/已读状态、多次回复（支持草稿保存/立即发布与回复附件）、发送范围选择
 * - 供应商端：提供 + 新增 发起寻源提问单 MN...（下拉排除采购端「新建」草稿单据并支持疑问附件上传）
 * - 列表与详情业务单号均支持蓝色穿透，联系人电话/邮箱全量动态反查
 * ============================================================================ */

export function MentoringsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const isSupplier = ctx?.role === 'supplier';
  const supEls = ctx?.currentSupplier?.elsAccount || '31015852';
  const currentSupRecord = (state.suppliers || []).find(s => s.elsAccount === supEls);
  const supName = ctx?.currentSupplier?.name || currentSupRecord?.name || '深圳纳芯微源半导体有限公司';
  const actor = getActor(ctx);

  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('basic');
  const [replyText, setReplyText] = useState('');
  const [replyScope, setReplyScope] = useState('全部供应商');
  const [replyAttachments, setReplyAttachments] = useState([]);
  const [createAskOpen, setCreateAskOpen] = useState(false);
  const [deleteReplyTarget, setDeleteReplyTarget] = useState(null);
  const [auditModalNo, setAuditModalNo] = useState(null);

  const getEligibleSupplierDocs = bizType =>
    getSourcingDocsByType(state, bizType).filter(
      d => d.status !== '新建' && (d.isPublic || d.supplierElsList.includes(supEls))
    );

  const buildInitialAskForm = () => {
    const first = getEligibleSupplierDocs('询价')[0];
    return {
      bizType: '询价',
      bizNo: first?.no || '',
      title: '',
      question: '',
      attachments: [],
    };
  };

  const [askForm, setAskForm] = useState(buildInitialAskForm);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.mentorings || [],
    (m, docId) => m.id === docId || m.mnNo === docId,
    m => {
      setActiveId(m.id);
      setReplyScope(m.targetScope || '全部供应商');
    },
    () => setActiveId(null)
  );

  const getPublishedRepliesForSupplier = m =>
    (m.replies || []).filter(
      r => r.status === '已发布' && ((r.scope || m.targetScope) === '全部供应商' || m.supplierEls === supEls)
    );

  const visibleRows = useMemo(() => {
    const all = state.mentorings || [];
    if (!isSupplier) return all;
    return all.filter(
      m =>
        m.supplierEls === supEls ||
        (m.targetScope === '全部供应商' &&
          canSupplierSeeSourcingDoc(state, m.bizType, m.bizNo, supEls) &&
          (m.replies || []).some(r => r.status === '已发布' && (r.scope || m.targetScope) === '全部供应商'))
    );
  }, [state, isSupplier, supEls]);

  const handleBack = () => {
    setActiveId(null);
    setReplyText('');
    setReplyAttachments([]);
    clearRouteDoc();
  };

  const openDetail = (row, defaultTab = 'basic') => {
    if (!isSupplier && row.readStatus === '未读') {
      commit(prev => {
        const m = (prev.mentorings || []).find(x => x.id === row.id);
        if (m) m.readStatus = '已读';
        return prev;
      });
    }
    setTab(defaultTab);
    setReplyScope(row.targetScope || '全部供应商');
    setReplyAttachments([]);
    setActiveId(row.id);
  };

  const openImForMentoring = row => {
    ctx?.openImChat?.({
      bizNo: row.mnNo,
      company: row.supplierName,
      name: row.contactName || row.supplierName,
    });
  };

  const curMn = (state.mentorings || []).find(m => m.id === activeId);

  const submitReply = publishNow => {
    if (!curMn) return;
    if (!replyText.trim()) {
      ctx?.notify?.('请输入答疑回复内容！', 'warn');
      return;
    }
    const newReply = {
      seq: Math.max(0, ...(curMn.replies || []).map(r => Number(r.seq) || 0)) + 1,
      answer: replyText.trim(),
      status: publishNow ? '已发布' : '未发布',
      scope: replyScope,
      time: NOW_STR(),
      by: actor,
      attachments: structuredClone(replyAttachments),
    };
    commit(prev => {
      const t = (prev.mentorings || []).find(x => x.id === curMn.id);
      if (t) {
        t.readStatus = '已读';
        if (publishNow) t.targetScope = replyScope;
        t.replies = [...(t.replies || []), newReply];
        appendAuditLog(prev, {
          user: actor,
          method: publishNow ? 'POST /srm/sourcing/mentoring/replyPublish' : 'POST /srm/sourcing/mentoring/replyDraft',
          content: `${publishNow ? '正式发布' : '暂存草稿'}答疑回复（${t.mnNo}，范围：${replyScope}）`,
          docNo: t.mnNo,
          actionType: publishNow ? '发布答疑回复' : '保存答疑草稿',
        });
        if (publishNow) {
          pushMessage(prev, {
            sender: actor,
            receiverRole: 'supplier',
            supplierEls: replyScope === '提问者' ? t.supplierEls : undefined,
            title: `【寻源答疑已回复】${t.mnNo} · ${t.title}`,
            content: `${actor}回复：${newReply.answer.slice(0, 80)}`,
            bizType: '寻源答疑',
            actionType: '答疑回复',
            route: 'supMentorings',
            docNo: t.mnNo,
          });
        }
      }
      return prev;
    });
    setReplyText('');
    setReplyAttachments([]);
    ctx?.notify?.(
      publishNow
        ? `答疑回复已正式发布（发送范围：${replyScope}）！`
        : `答疑回复草稿已保存（仅采购内部可见，发布后供应商端可见）`,
      'success'
    );
  };

  const publishDraftReply = seq => {
    if (!curMn) return;
    commit(prev => {
      const t = (prev.mentorings || []).find(x => x.id === curMn.id);
      const rep = (t?.replies || []).find(r => r.seq === seq);
      if (t && rep && rep.status !== '已发布') {
        rep.status = '已发布';
        rep.time = NOW_STR();
        rep.by = actor;
        t.targetScope = rep.scope || t.targetScope || '全部供应商';
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/sourcing/mentoring/replyPublish',
          content: `将答疑单 ${t.mnNo} 第${seq}条草稿回复正式发布（范围：${t.targetScope}）`,
          docNo: t.mnNo,
          actionType: '发布答疑回复',
        });
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: t.targetScope === '提问者' ? t.supplierEls : undefined,
          title: `【寻源答疑已回复】${t.mnNo} · ${t.title}`,
          content: `${actor}回复：${rep.answer.slice(0, 80)}`,
          bizType: '寻源答疑',
          actionType: '答疑回复',
          route: 'supMentorings',
          docNo: t.mnNo,
        });
      }
      return prev;
    });
    ctx?.notify?.(`答疑回复 #${seq} 已正式发布至供应商端！`, 'success');
  };

  const confirmDeleteReply = () => {
    if (!curMn || !deleteReplyTarget) return;
    const seq = deleteReplyTarget.seq;
    commit(prev => {
      const t = (prev.mentorings || []).find(x => x.id === curMn.id);
      if (t) {
        t.replies = (t.replies || []).filter(r => r.seq !== seq);
        appendAuditLog(prev, {
          user: actor,
          method: 'DELETE /srm/sourcing/mentoring/replyDraft',
          content: `删除答疑单 ${t.mnNo} 未发布草稿回复 #${seq}`,
          docNo: t.mnNo,
          actionType: '删除答疑草稿',
        });
      }
      return prev;
    });
    setDeleteReplyTarget(null);
    ctx?.notify?.(`已删除未发布答疑草稿 #${seq}`, 'success');
  };

  if (curMn) {
    const sup = (state.suppliers || []).find(s => s.elsAccount === curMn.supplierEls);
    const visibleReplies = isSupplier ? getPublishedRepliesForSupplier(curMn) : (curMn.replies || []);
    const detailValues = {
      ...curMn,
      bizId: curMn.bizId || resolveDocIdByNo(state, curMn.bizType, curMn.bizNo),
      contactSub: curMn.contactSub || '1001',
      contactName: curMn.contactName || sup?.contactName || '—',
      contactMobile: curMn.contactMobile || sup?.regMobile || '—',
      fax: curMn.fax || sup?.fax || '—',
      contactEmail: curMn.contactEmail || sup?.contactEmail || '—',
    };

    const basicFields = [
      { key: 'mnNo', label: '答疑编号' },
      { key: 'bizType', label: '业务类型' },
      {
        key: 'bizNo',
        label: '业务单号',
        render: v => (
          <button
            type="button"
            className="qqt-link font-mono"
            onClick={() => ctx?.navigate?.(getTargetPageKey(curMn.bizType, isSupplier), v)}
          >
            {v}
          </button>
        ),
      },
      { key: 'supplierEls', label: '供应商ELS账号', isEls: true },
      { key: 'supplierName', label: '供应商名称' },
      { key: 'bizDesc', label: '业务描述' },
      { key: 'bizId', label: '业务单据ID' },
      { key: 'title', label: '标题' },
      { key: 'question', label: '疑问内容', span: 2 },
      { key: 'readStatus', label: '查看状态', render: v => <QqtStatusBadge value={v} /> },
      { key: 'contactSub', label: '联系人账号' },
      { key: 'contactName', label: '联系人姓名' },
      { key: 'contactMobile', label: '联系电话号码' },
      { key: 'fax', label: '传真' },
      { key: 'contactEmail', label: '电子邮件' },
      { key: 'targetScope', label: '答疑公开范围' },
      { key: 'receiveTime', label: '提问接收时间' },
    ];

    return (
      <>
        <QqtDetailShell
          title={`寻源答疑详情 · ${curMn.mnNo}`}
          subtitle={`提问供方：${curMn.supplierName} | 查看状态：${curMn.readStatus}`}
          onBack={handleBack}
          actions={[
            { label: '操作日志', tone: 'default', icon: History, onClick: () => setAuditModalNo(curMn.mnNo) },
            !isSupplier && {
              label: '在线沟通提问人',
              tone: 'default',
              icon: MessageSquare,
              onClick: () => openImForMentoring(curMn),
            },
          ]}
        >
          <QqtTabs
            tabs={[
              { key: 'basic', label: '基础信息' },
              { key: 'qFiles', label: '疑问相关附件', badge: (curMn.attachments || []).length },
              { key: 'replies', label: '答疑（采购方回复表）', badge: visibleReplies.length },
            ]}
            active={tab}
            onChange={setTab}
          />
          <div className="p-4 space-y-4">
            {tab === 'basic' && <QqtFormGrid fields={basicFields} values={detailValues} editable={false} onElsClick={ctx?.onElsClick} />}
            {tab === 'qFiles' && (
              <QqtAttachmentPanel
                title="供应商提问说明附件"
                attachments={curMn.attachments || []}
                editable={isSupplier && curMn.supplierEls === supEls}
                ctx={ctx}
                defaultFileType="供方疑问说明附件"
                onChange={nextFiles => {
                  commit(prev => {
                    const t = (prev.mentorings || []).find(x => x.id === curMn.id);
                    if (t) t.attachments = nextFiles;
                    return prev;
                  });
                }}
              />
            )}
            {tab === 'replies' && (
              <div className="space-y-3.5">
                {!isSupplier && (
                  <div className="p-3.5 bg-[#f7f9fc] border border-[#d6e4ff] rounded space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="font-semibold text-[13px] text-[#1d39c4]">新增采购方答疑回复</span>
                      <div className="flex items-center gap-2 text-[12.5px]">
                        <span>发送对象范围：</span>
                        <QqtSelect
                          value={replyScope}
                          onChange={setReplyScope}
                          options={[
                            { value: '全部供应商', label: '全部供应商（公开同步避免信息不对称）' },
                            { value: '提问者', label: '仅提问者（涉及单家商业机密）' },
                          ]}
                          className="w-72"
                        />
                      </div>
                    </div>
                    <textarea
                      rows={3}
                      value={replyText}
                      onChange={e => setReplyText(e.target.value)}
                      placeholder="请输入针对供应商提问的准确技术/商务答复意见..."
                      className="qqt-input w-full h-auto py-2 bg-white"
                    />
                    <QqtAttachmentPanel
                      title="回复附件（可选，随本条答复下发）"
                      attachments={replyAttachments}
                      editable
                      ctx={ctx}
                      defaultFileType="采购答疑说明文件"
                      onChange={setReplyAttachments}
                    />
                    <div className="flex justify-end gap-2">
                      <QqtButton tone="default" onClick={() => submitReply(false)}>
                        保存草稿（暂不发布）
                      </QqtButton>
                      <QqtButton tone="primary" icon={Send} onClick={() => submitReply(true)}>
                        新增并发布答疑回复
                      </QqtButton>
                    </div>
                  </div>
                )}

                <QqtDataTable
                  caption="采购方答疑回复记录表"
                  selectable={false}
                  hidePagination
                  rows={visibleReplies}
                  rowKey="seq"
                  columns={[
                    { key: 'mnNo', title: '答疑单号', width: 145, render: () => curMn.mnNo },
                    { key: 'answer', title: '疑问答案', width: 360 },
                    {
                      key: 'attachments',
                      title: '回复附件',
                      width: 170,
                      render: files =>
                        files?.length ? (
                          <div className="flex flex-col gap-0.5">
                            {files.map(f => (
                              <button
                                key={f.id || f.name}
                                type="button"
                                className="qqt-link text-[12px] text-left truncate max-w-[160px]"
                                onClick={() => ctx?.openPreview?.({ file: f })}
                              >
                                <Paperclip size={11} className="inline mr-1" />
                                {f.name || f.fileName}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[#bfbfbf]">无附件</span>
                        ),
                    },
                    { key: 'status', title: '答疑状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
                    { key: 'scope', title: '发送范围', width: 110, render: v => v || curMn.targetScope },
                    { key: 'by', title: '回复采购员', width: 135 },
                    { key: 'time', title: '回复时间', width: 160 },
                  ]}
                  actionWidth={isSupplier ? 0 : 125}
                  rowActions={
                    isSupplier
                      ? undefined
                      : rep =>
                          rep.status === '未发布'
                            ? [
                                { label: '发布', onClick: () => publishDraftReply(rep.seq) },
                                { label: '删除', danger: true, onClick: () => setDeleteReplyTarget(rep) },
                              ]
                            : [{ label: '已锁定', disabled: true, reason: '已发布的答疑回复不可修改或撤回' }]
                  }
                />
              </div>
            )}
          </div>
        </QqtDetailShell>

        <QqtConfirmDialog
          open={Boolean(deleteReplyTarget)}
          title="确认删除该未发布答疑草稿？"
          description={deleteReplyTarget ? `即将删除答疑单 ${curMn.mnNo} 的草稿回复 #${deleteReplyTarget.seq}，删除后无法恢复。` : ''}
          tone="danger"
          confirmText="确认删除"
          onCancel={() => setDeleteReplyTarget(null)}
          onConfirm={confirmDeleteReply}
        />
        <QqtAuditLogModal open={Boolean(auditModalNo)} docNo={auditModalNo} onClose={() => setAuditModalNo(null)} />
      </>
    );
  }

  const eligibleDocsForAsk = getEligibleSupplierDocs(askForm.bizType);

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupplierMentoringList' : 'PurchaseMentoringHeadList'}
        caption={isSupplier ? '供应商寻源提问与答疑列表' : '采购端寻源答疑管理列表'}
        rows={visibleRows}
        statusField={isSupplier ? undefined : 'readStatus'}
        statusTabs={
          isSupplier
            ? [
                { key: 'ALL', label: '全部', match: () => true },
                { key: 'WAIT', label: '待采购回复', match: r => getPublishedRepliesForSupplier(r).length === 0 },
                { key: 'DONE', label: '采购已回复', match: r => getPublishedRepliesForSupplier(r).length > 0 },
              ]
            : [
                { key: 'ALL', label: '全部' },
                { key: '未读', label: '未读' },
                { key: '已读', label: '已读' },
              ]
        }
        queryFields={[
          { key: 'mnNo', label: '答疑单号', placeholder: '答疑单号/标题/业务单号', keys: ['mnNo', 'title', 'bizNo'] },
          { key: 'bizType', label: '业务类型', type: 'select', options: ['询价', '竞价', '招标'] },
        ]}
        toolbarActions={({ exportCsv }) =>
          isSupplier
            ? [
                // 供应商端独享 + 新增 按钮向采购方发起提问单 MN...
                {
                  label: '+ 新增',
                  tone: 'primary',
                  onClick: () => {
                    setAskForm(buildInitialAskForm());
                    setCreateAskOpen(true);
                  },
                },
              ]
            : [
                // 采购端严禁渲染 + 新增 按钮！
                {
                  label: '更多',
                  dropdownItems: [
                    {
                      label: '全部标记为已读',
                      onClick: () => {
                        commit(prev => {
                          (prev.mentorings || []).forEach(m => {
                            m.readStatus = '已读';
                          });
                          return prev;
                        });
                        ctx?.notify?.('已将全部答疑单标记为已读', 'success');
                      },
                    },
                    { label: '导出答疑记录', onClick: () => exportCsv('强盛科技_寻源答疑单') },
                  ],
                },
              ]
        }
        onElsClick={ctx?.onElsClick}
        columns={[
          { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 215 },
          { key: 'mnNo', title: '答疑单号', width: 155, onClick: r => openDetail(r, 'basic') },
          { key: 'bizType', title: '业务类型', width: 90 },
          {
            key: 'bizNo',
            title: '业务单号',
            width: 150,
            onClick: r => ctx?.navigate?.(getTargetPageKey(r.bizType, isSupplier), r.bizNo),
          },
          { key: 'bizDesc', title: '业务描述', width: 205 },
          { key: 'title', title: '标题', width: 230 },
          { key: 'question', title: '疑问内容', width: 260 },
          { key: 'targetScope', title: '答疑对象', width: 115 },
          {
            key: 'readStatus',
            title: isSupplier ? '回复状态' : '查看状态',
            width: 105,
            render: (v, r) =>
              isSupplier ? (
                <QqtStatusBadge value={getPublishedRepliesForSupplier(r).length > 0 ? '采购已回复' : '待采购回复'} />
              ) : (
                <QqtStatusBadge value={v} />
              ),
          },
          { key: 'receiveTime', title: '提问接收时间', width: 160 },
        ]}
        actionWidth={isSupplier ? 130 : 210}
        rowActions={row =>
          isSupplier
            ? [{ label: '查看答复', onClick: () => openDetail(row, 'replies') }]
            : [
                { label: '查看', onClick: () => openDetail(row, 'basic') },
                { label: '答疑', onClick: () => openDetail(row, 'replies') },
                { label: '沟通', onClick: () => openImForMentoring(row) },
                { label: '记录', onClick: () => setAuditModalNo(row.mnNo) },
              ]
        }
      />

      {isSupplier && createAskOpen && (
        <QqtDialog
          open={createAskOpen}
          title="向采购方发起寻源答疑提问单 (MN)"
          width={640}
          onClose={() => setCreateAskOpen(false)}
          footer={
            <>
              <QqtButton onClick={() => setCreateAskOpen(false)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  if (!askForm.bizNo) {
                    ctx?.notify?.('当前寻源类型下暂无可提问的进行中单据', 'warn');
                    return;
                  }
                  if (!askForm.title.trim() || !askForm.question.trim()) {
                    ctx?.notify?.('请完整填写提问标题与详细问题内容！', 'warn');
                    return;
                  }
                  const mnNo = nextDocNo('MN', (state.mentorings || []).map(m => m.mnNo));
                  const hitBiz = eligibleDocsForAsk.find(b => b.no === askForm.bizNo);
                  commit(prev => {
                    prev.mentorings.unshift({
                      id: `MN-${Date.now()}`,
                      mnNo,
                      supplierEls: supEls,
                      supplierName: supName,
                      bizType: askForm.bizType,
                      bizNo: askForm.bizNo,
                      bizDesc: hitBiz?.desc || '3C物料采购寻源项目',
                      bizId: hitBiz?.id || '',
                      title: askForm.title.trim(),
                      question: askForm.question.trim(),
                      targetScope: '全部供应商',
                      readStatus: '未读',
                      contactSub: '1001',
                      contactName: ctx?.currentSupplier?.contactName || currentSupRecord?.contactName || '业务联系人',
                      contactMobile: ctx?.currentSupplier?.regMobile || currentSupRecord?.regMobile || '—',
                      contactEmail: ctx?.currentSupplier?.contactEmail || currentSupRecord?.contactEmail || '—',
                      receiveTime: NOW_STR(),
                      attachments: structuredClone(askForm.attachments || []),
                      replies: [],
                    });
                    appendAuditLog(prev, {
                      user: actor,
                      method: 'POST /srm/sourcing/mentoring/create',
                      content: `供应商【${supName}】针对 ${askForm.bizNo} 发起答疑提问单 ${mnNo}：${askForm.title.trim()}`,
                      docNo: mnNo,
                      actionType: '发起提问',
                    });
                    pushMessage(prev, {
                      sender: `${supEls}_${supName}`,
                      receiverRole: 'buyer',
                      title: `【收到供应商寻源提问】${mnNo} · ${askForm.title.trim()}`,
                      content: `关联单号：${askForm.bizNo}，问题：${askForm.question.trim().slice(0, 80)}`,
                      bizType: '寻源答疑',
                      actionType: '供应商提问',
                      route: 'mentorings',
                      docNo: mnNo,
                    });
                    return prev;
                  });
                  setCreateAskOpen(false);
                  setAskForm(buildInitialAskForm());
                  ctx?.notify?.(`提问单 ${mnNo} 已成功发送至强盛科技采购部！（切回采购端【答疑】可见未读待办）`, 'success');
                }}
              >
                发送提问单
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-[12.5px]">
                <span className="font-semibold">* 寻源业务类型：</span>
                <QqtSelect
                  value={askForm.bizType}
                  onChange={v => {
                    const nextDocs = getEligibleSupplierDocs(v);
                    setAskForm(o => ({ ...o, bizType: v, bizNo: nextDocs[0]?.no || '' }));
                  }}
                  options={['询价', '竞价', '招标']}
                  className="w-full"
                />
              </label>
              <label className="space-y-1 text-[12.5px]">
                <span className="font-semibold">* 关联寻源单号（已过滤采购草稿）：</span>
                <QqtSelect
                  value={askForm.bizNo}
                  onChange={v => setAskForm(o => ({ ...o, bizNo: v }))}
                  options={
                    eligibleDocsForAsk.length
                      ? eligibleDocsForAsk.map(d => ({ value: d.no, label: `${d.no} · ${d.desc.slice(0, 14)}` }))
                      : [{ value: '', label: '暂无可提问的已发布寻源单' }]
                  }
                  className="w-full"
                />
              </label>
            </div>
            <label className="block space-y-1 text-[12.5px]">
              <span className="font-semibold">* 提问标题：</span>
              <input
                type="text"
                value={askForm.title}
                onChange={e => setAskForm(o => ({ ...o, title: e.target.value }))}
                placeholder="请输入简明提问标题（如：关于Qi2磁铁表面镀层盐雾小时数确认）"
                className="qqt-input w-full"
              />
            </label>
            <label className="block space-y-1 text-[12.5px]">
              <span className="font-semibold">* 疑问详细内容：</span>
              <textarea
                rows={4}
                value={askForm.question}
                onChange={e => setAskForm(o => ({ ...o, question: e.target.value }))}
                placeholder="请详细描述技术参数、包装规范或商务条款疑问..."
                className="qqt-input w-full"
              />
            </label>
            <QqtAttachmentPanel
              title="疑问相关附件（可选）"
              attachments={askForm.attachments || []}
              editable
              ctx={ctx}
              defaultFileType="供方疑问说明附件"
              onChange={nextFiles => setAskForm(o => ({ ...o, attachments: nextFiles }))}
            />
          </div>
        </QqtDialog>
      )}
      <QqtAuditLogModal open={Boolean(auditModalNo)} docNo={auditModalNo} onClose={() => setAuditModalNo(null)} />
    </>
  );
}
