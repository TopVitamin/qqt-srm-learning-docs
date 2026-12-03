// 采购简式合同 / 销售合同协同详情页（5个Q3标准页签 + 第6页签「履约与关联订单」+ 合同模板 + 真实BPM审批 + 真实附件上传预览）
import { useMemo, useState } from 'react';
import {
  Archive, CheckCircle2, Download, Edit3, Eye, FileCheck, GitBranch,
  Library, Plus, Save, Send, ShieldCheck, Trash2, XCircle,
} from 'lucide-react';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { calcOrderTotals, getActor, selectOrgOptions, useSrmStore } from '../../store/srmStore';
import {
  CLAUSE_LIBRARY, CONTRACT_TEMPLATES, CURRENCY_OPTIONS, downloadHtmlArchive, PERFORM_MODE_OPTIONS,
} from './constants';

export function ContractDetailView({ mode = 'view', contract, isSupplier = false, ctx, onBack, onSwitchEdit }) {
  const { state, dispatch } = useSrmStore();
  const actor = getActor(ctx);
  const editable = !isSupplier && (mode === 'create' || mode === 'edit');

  const [draft, setDraft] = useState(() => structuredClone(contract));
  const [dirty, setDirty] = useState(false);
  const [activeTab, setActiveTab] = useState('basic');
  const [clausePickerOpen, setClausePickerOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);

  const orgs = useMemo(() => selectOrgOptions(state), [state]);
  const supplierOpts = useMemo(
    () =>
      (state.suppliers || [])
        .filter(s => s.stage !== '黑名单' && s.stage !== '淘汰供应商')
        .map(s => ({ value: s.elsAccount, label: `${s.elsAccount} · ${s.name}` })),
    [state.suppliers]
  );

  // 实时回查 Store 中的合同对象（只读态确保 BPM 审批回写或状态变更后立即刷新）
  const liveDoc = useMemo(() => {
    if (editable) return draft;
    return (state.contracts || []).find(c => c.id === contract.id) || draft;
  }, [editable, draft, state.contracts, contract.id]);

  // 联查该合同下所有采购订单及履约进度
  const linkedOrders = useMemo(
    () => (state.purchaseOrders || []).filter(p => p.contractNo && p.contractNo === liveDoc.contractNo),
    [state.purchaseOrders, liveDoc.contractNo]
  );
  const executedGross = useMemo(
    () => linkedOrders.reduce((sum, po) => sum + calcOrderTotals(po.items || []).totalGross, 0),
    [linkedOrders]
  );
  const totalContractAmt = Math.max(1, Number(liveDoc.totalAmount) || 0);
  const execRatio = Math.min(100, Number(((executedGross / totalContractAmt) * 100).toFixed(1)));

  const patchDraft = (key, val) => {
    setDirty(true);
    setDraft(prev => {
      const next = { ...prev, [key]: val };
      if (key === 'supplierEls') {
        const sup = (state.suppliers || []).find(s => s.elsAccount === val);
        if (sup) {
          next.supplierName = sup.name;
          next.sellerOwner = sup.contactName || '';
          next.sellerPhone = sup.regMobile || '';
          next.sellerEmail = sup.contactEmail || '';
        }
      }
      if (key === 'templateCode') {
        const tpl = CONTRACT_TEMPLATES.find(t => t.code === val);
        if (tpl) {
          next.templateName = tpl.name;
          next.performMode = tpl.performMode;
          next.clauses = structuredClone(tpl.clauses);
        }
      }
      return next;
    });
  };

  const validateAndSave = (afterAction = null) => {
    if (!String(draft.contractName || '').trim()) {
      ctx.notify?.('请填写必填项【合同名称】', 'error');
      setActiveTab('basic');
      return;
    }
    if (!draft.supplierEls) {
      ctx.notify?.('请选择【供应商ELS账号】', 'error');
      setActiveTab('basic');
      return;
    }
    try {
      const saved = dispatch({ type: 'SAVE_CONTRACT', data: draft, isNew: mode === 'create', actor });
      setDirty(false);
      if (afterAction === 'approval') {
        dispatch({ type: 'SUBMIT_CONTRACT_APPROVAL', id: saved.id, actor });
        ctx.notify?.(`合同 ${saved.contractNo} 已保存并提交审批中心待办！`);
        ctx.openBpmFlow?.({ docNo: saved.contractNo, bizType: '简式合同审批', status: '审批中' });
      } else if (afterAction === 'publish') {
        dispatch({ type: 'PUBLISH_CONTRACT', id: saved.id, actor });
        ctx.notify?.(`合同 ${saved.contractNo} 已发布至供应商协同端！`);
      } else {
        ctx.notify?.(`合同 ${saved.contractNo} 保存成功！`);
      }
      onBack?.();
    } catch (err) {
      ctx.notify?.(err.message || '保存合同失败', 'error');
    }
  };

  const handleDownloadContract = () => {
    const clausesHtml = (liveDoc.clauses || [])
      .map(c => `<tr><td>${c.itemNo}</td><td>${c.itemName}</td><td>${c.itemType}</td><td>${c.content || '按标准条款执行'}</td></tr>`)
      .join('');
    downloadHtmlArchive(
      `${liveDoc.contractNo}_V${liveDoc.version}_${liveDoc.contractName || '采购合同'}.html`,
      `${liveDoc.contractNo} ${liveDoc.contractName}`,
      `<h1>${liveDoc.contractName}</h1>
<div class="meta"><div><strong>合同编号：</strong>${liveDoc.contractNo} (V${liveDoc.version}.0)</div><div><strong>合同状态：</strong>${liveDoc.status} / ${liveDoc.signStatus}</div>
<div><strong>甲方：</strong>${liveDoc.companyCode}</div><div><strong>乙方：</strong>${liveDoc.supplierName} (${liveDoc.supplierEls})</div>
<div><strong>有效期限：</strong>${liveDoc.effectiveDate} 至 ${liveDoc.expiryDate}</div><div><strong>含税总额：</strong>¥${fmtNum(liveDoc.totalAmount, 2)} (${liveDoc.currency})</div></div>
<h3>核心条款明细</h3>
<table><thead><tr><th>编号</th><th>条款名称</th><th>类型</th><th>条款正文</th></tr></thead><tbody>${clausesHtml || '<tr><td colspan="4">按强盛科技标准采购框架条款执行</td></tr>'}</tbody></table>`
    );
    ctx.notify?.(`已导出合同归档文件 ${liveDoc.contractNo}_V${liveDoc.version}.html`);
  };

  const handleUploadAttachment = entry => {
    if (editable) {
      setDirty(true);
      setDraft(prev => ({ ...prev, attachments: [...(prev.attachments || []), entry] }));
    } else {
      const updated = { ...liveDoc, attachments: [...(liveDoc.attachments || []), entry] };
      dispatch({ type: 'SAVE_CONTRACT', data: updated, isNew: false, actor });
    }
  };

  const handleDeleteAttachment = (_raw, idx) => {
    if (editable) {
      setDirty(true);
      setDraft(prev => ({ ...prev, attachments: (prev.attachments || []).filter((_, i) => i !== idx) }));
    } else {
      const updated = { ...liveDoc, attachments: (liveDoc.attachments || []).filter((_, i) => i !== idx) };
      dispatch({ type: 'SAVE_CONTRACT', data: updated, isNew: false, actor });
    }
  };

  // 构建顶部操作按钮（主CTA用 tone:'primary'，其余默认白底）
  const headerActions = [];
  if (isSupplier) {
    if (liveDoc.status === '待供应商确认') {
      headerActions.push({
        label: '确认并签章',
        tone: 'primary',
        icon: CheckCircle2,
        onClick: () => {
          try {
            dispatch({ type: 'SUPPLIER_CONFIRM_CONTRACT', id: liveDoc.id, actor });
            ctx.notify?.(`合同 ${liveDoc.contractNo} 已完成电子签章确认并归档生效！`);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        },
      });
      headerActions.push({
        label: '退回合同',
        tone: 'danger',
        icon: XCircle,
        onClick: () => setReturnOpen(true),
      });
    }
    headerActions.push({
      label: '在线预览',
      icon: Eye,
      onClick: () => ctx.openPreview?.({ contract: liveDoc }),
    });
    headerActions.push({
      label: '下载归档',
      icon: Download,
      onClick: handleDownloadContract,
    });
  } else if (editable) {
    headerActions.push({
      label: '保存草稿',
      tone: 'primary',
      icon: Save,
      onClick: () => validateAndSave(null),
    });
    headerActions.push({
      label: '提交审批',
      icon: FileCheck,
      onClick: () => validateAndSave('approval'),
    });
    headerActions.push({
      label: '保存并发布签署',
      icon: Send,
      onClick: () => validateAndSave('publish'),
    });
  } else {
    if (liveDoc.status === '新建') {
      headerActions.push({
        label: '提交审批',
        tone: 'primary',
        icon: FileCheck,
        onClick: () => {
          try {
            dispatch({ type: 'SUBMIT_CONTRACT_APPROVAL', id: liveDoc.id, actor });
            ctx.notify?.(`合同 ${liveDoc.contractNo} 已提交审批流！`);
            ctx.openBpmFlow?.({ docNo: liveDoc.contractNo, bizType: '简式合同审批', status: '审批中' });
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        },
      });
      headerActions.push({
        label: '编辑',
        icon: Edit3,
        onClick: () => onSwitchEdit?.(liveDoc.id),
      });
      headerActions.push({
        label: '发布签署',
        icon: Send,
        onClick: () => {
          try {
            dispatch({ type: 'PUBLISH_CONTRACT', id: liveDoc.id, actor });
            ctx.notify?.(`合同 ${liveDoc.contractNo} 已发布至供应商确认！`);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        },
      });
    }
    if (liveDoc.status === '供应商退回' || liveDoc.status === '已归档') {
      headerActions.push({
        label: '变更升版',
        tone: liveDoc.status === '供应商退回' ? 'primary' : 'default',
        icon: GitBranch,
        onClick: () => {
          dispatch({ type: 'UPGRADE_CONTRACT_VERSION', id: liveDoc.id, reason: '条款协商升版修订', actor });
          ctx.notify?.(`合同 ${liveDoc.contractNo} 已升级为 V${Number(liveDoc.version) + 1} 草稿，进入编辑模式！`);
          onSwitchEdit?.(liveDoc.id);
        },
      });
    }
    if (liveDoc.status === '待供应商确认') {
      headerActions.push({
        label: '归档生效',
        icon: Archive,
        onClick: () => {
          dispatch({ type: 'ARCHIVE_CONTRACT', id: liveDoc.id, actor });
          ctx.notify?.(`合同 ${liveDoc.contractNo} 已完成归档！`);
        },
      });
    }
    headerActions.push({
      label: '审批流',
      icon: ShieldCheck,
      onClick: () => ctx.openBpmFlow?.({ docNo: liveDoc.contractNo, bizType: '简式合同审批', status: liveDoc.approvalStatus }),
    });
    headerActions.push({
      label: '在线预览',
      icon: Eye,
      onClick: () => ctx.openPreview?.({ contract: liveDoc }),
    });
    headerActions.push({
      label: '单据联查',
      onClick: () => ctx.openDocTrace?.(liveDoc.contractNo),
    });
    headerActions.push({
      label: '下载归档',
      icon: Download,
      onClick: handleDownloadContract,
    });
    if (!['作废', '已作废'].includes(liveDoc.status)) {
      headerActions.push({
        label: '作废',
        tone: 'danger',
        icon: Trash2,
        onClick: () => setVoidOpen(true),
      });
    }
  }

  return (
    <>
      <QqtDetailShell
        title={`${isSupplier ? '销售合同详情' : mode === 'create' ? '新建采购简式合同' : '采购简式合同详情'}`}
        subtitle={`${liveDoc.contractNo} · V${liveDoc.version}.0`}
        copyValue={liveDoc.contractNo}
        status={liveDoc.status}
        dirty={editable && dirty}
        onDirtyChange={ctx.setDirty}
        onBack={onBack}
        actions={headerActions}
      >
        {liveDoc.returnReason && (
          <div className="mx-4 mt-3 px-3.5 py-2 rounded-[2px] bg-[#fff1f0] border border-[#ffa39e] text-[#cf1322] text-[12.5px]">
            <strong>供应商退回说明：</strong>{liveDoc.returnReason}
          </div>
        )}

        <QqtTabs
          active={activeTab}
          onChange={setActiveTab}
          tabs={[
            { key: 'basic', label: '基础信息' },
            { key: 'business', label: '业务信息' },
            { key: 'contact', label: '联系人信息' },
            { key: 'clauses', label: '采购合同条款库', badge: (liveDoc.clauses || []).length },
            { key: 'attachments', label: '附件', badge: (liveDoc.attachments || []).length },
            { key: 'fulfillment', label: '履约与关联订单', badge: linkedOrders.length },
          ]}
        />

        <div className="p-4">
          {activeTab === 'basic' && (
            <QqtFormGrid
              editable={editable}
              values={liveDoc}
              onChange={patchDraft}
              onElsClick={ctx.onElsClick}
              fields={[
                { key: 'contractNo', label: '合同单号', readOnly: true },
                { key: 'contractName', label: '合同名称', required: true },
                { key: 'contractType', label: '合同类型', type: 'select', options: ['简式合同', '年度框架合同', '委外加工合同', '质量保证协议'] },
                {
                  key: 'templateCode',
                  label: '引用合同模板',
                  type: 'select',
                  options: CONTRACT_TEMPLATES.map(t => ({ value: t.code, label: `${t.code} · ${t.name}` })),
                  render: !editable ? () => <span>{liveDoc.templateName || '强盛科技标准采购框架合同模板'}</span> : undefined,
                },
                { key: 'version', label: '合同版本', readOnly: true, render: v => <span className="font-mono">V{v || 1}.0</span> },
                { key: 'status', label: '合同状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                { key: 'approvalStatus', label: '审批状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                { key: 'signStatus', label: '签章状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                { key: 'isESign', label: '是否电子签章', type: 'select', options: ['是', '否'] },
                { key: 'supplierEls', label: '供应商ELS账号', required: true, isEls: true, type: 'select', options: supplierOpts },
                { key: 'supplierName', label: '供应商名称', readOnly: true },
                { key: 'performMode', label: '履约方式', type: 'select', options: PERFORM_MODE_OPTIONS },
                { key: 'currency', label: '币别', required: true, type: 'select', options: CURRENCY_OPTIONS },
                { key: 'totalAmount', label: '含税总金额', required: true, type: 'number', precision: 4 },
                { key: 'signPlace', label: '签署地点' },
                { key: 'signDate', label: '签署日期', type: 'date' },
                { key: 'effectiveDate', label: '生效日期', required: true, type: 'date' },
                { key: 'expiryDate', label: '失效日期', required: true, type: 'date' },
                { key: 'contractDesc', label: '合同描述与核心商务摘要', span: 3, type: 'textarea' },
              ]}
            />
          )}

          {activeTab === 'business' && (
            <QqtFormGrid
              editable={editable}
              values={liveDoc}
              onChange={patchDraft}
              fields={[
                { key: 'companyCode', label: '采购方公司', required: true, type: 'select', options: orgs.companies },
                { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: orgs.purchaseOrgs },
                { key: 'purchaseGroup', label: '采购组', type: 'select', options: orgs.purchaseGroups },
                { key: 'signInitiated', label: '是否已发起签署', readOnly: true },
                { key: 'approvalNote', label: '审批意见备注', span: 2 },
                { key: 'createdBy', label: '创建人', readOnly: true },
                { key: 'createdDate', label: '创建时间', readOnly: true },
                { key: 'buyerEls', label: '采购方ELS账号', value: '31088801', readOnly: true },
              ]}
            />
          )}

          {activeTab === 'contact' && (
            <QqtFormGrid
              editable={editable}
              values={liveDoc}
              onChange={patchDraft}
              fields={[
                { key: 'buyerOwner', label: '甲方采购负责人', required: true, type: 'select', options: (state.buyerAccounts || []).map(a => a.accountCode) },
                { key: 'buyerPhone', label: '甲方联系电话' },
                { key: 'buyerEmail', label: '甲方联系邮箱' },
                { key: 'sellerOwner', label: '乙方商务负责人' },
                { key: 'sellerPhone', label: '乙方联系电话' },
                { key: 'sellerEmail', label: '乙方联系邮箱' },
              ]}
            />
          )}

          {activeTab === 'clauses' && (
            <QqtEditableLineTable
              title="合同核心条款明细"
              rowKey="itemNo"
              editable={editable}
              rows={liveDoc.clauses || []}
              addLabel="新增自定义条款"
              extraToolbar={
                editable && (
                  <QqtButton icon={Library} onClick={() => setClausePickerOpen(true)}>
                    从标准条款库引入
                  </QqtButton>
                )
              }
              onAddRow={() => {
                setDirty(true);
                setDraft(prev => ({
                  ...prev,
                  clauses: [
                    ...(prev.clauses || []),
                    {
                      itemNo: `CL-${Date.now().toString().slice(-4)}`,
                      itemName: '自定义补充商务条款',
                      itemType: '定制条款',
                      version: 1,
                      isChanged: '是',
                      sourceType: '手工新增',
                      content: '',
                    },
                  ],
                }));
              }}
              onChangeRow={(idx, key, val) => {
                setDirty(true);
                setDraft(prev => ({
                  ...prev,
                  clauses: (prev.clauses || []).map((c, i) => (i === idx ? { ...c, [key]: val, isChanged: '是' } : c)),
                }));
              }}
              onDeleteRow={(_r, idx) => {
                setDirty(true);
                setDraft(prev => ({
                  ...prev,
                  clauses: (prev.clauses || []).filter((_, i) => i !== idx),
                }));
              }}
              columns={[
                { key: 'itemNo', title: '条款编码', width: 110 },
                { key: 'itemName', title: '条款名称', width: 220, editable: true },
                { key: 'itemType', title: '条款类型', width: 130, editable: true, editType: 'select', options: ['核心商务条款', '质量保证条款', '安规红线条款', '委外加工条款', '结算条款', '合规保密条款', '定制条款'] },
                { key: 'content', title: '条款正文内容', width: 320, editable: true },
                { key: 'sourceType', title: '来源', width: 105 },
                { key: 'isChanged', title: '是否变更', width: 85, align: 'center' },
              ]}
            />
          )}

          {activeTab === 'attachments' && (
            <QqtAttachmentPanel
              files={liveDoc.attachments || []}
              editable={!isSupplier}
              docNo={liveDoc.contractNo}
              bizType="简式合同"
              defaultFileType="合同附件PDF"
              uploader={actor}
              onUpload={handleUploadAttachment}
              onDelete={handleDeleteAttachment}
              ctx={ctx}
            />
          )}

          {activeTab === 'fulfillment' && (
            <div className="space-y-4">
              {/* 合同额履约消耗进度概览 */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="border border-[#e8e8e8] rounded-[2px] p-3 bg-[#fafafa]">
                  <div className="text-[12px] text-[#8c8c8c]">合同含税总限额</div>
                  <div className="text-[18px] font-bold font-mono mt-1 text-[#262626]">¥{fmtNum(liveDoc.totalAmount, 2)}</div>
                </div>
                <div className="border border-[#91d5ff] rounded-[2px] p-3 bg-[#f0f7ff]">
                  <div className="text-[12px] text-[#0958d9]">已关联下单金额 ({linkedOrders.length}单)</div>
                  <div className="text-[18px] font-bold font-mono mt-1 text-[#0958d9]">¥{fmtNum(executedGross, 2)}</div>
                </div>
                <div className="border border-[#b7eb8f] rounded-[2px] p-3 bg-[#f6ffed]">
                  <div className="text-[12px] text-[#389e0d]">合同剩余可用额度</div>
                  <div className="text-[18px] font-bold font-mono mt-1 text-[#389e0d]">
                    ¥{fmtNum(Math.max(0, (Number(liveDoc.totalAmount) || 0) - executedGross), 2)}
                  </div>
                </div>
                <div className="border border-[#e8e8e8] rounded-[2px] p-3 bg-white">
                  <div className="flex items-center justify-between text-[12px] text-[#595959]">
                    <span>额度执行进度</span>
                    <span className="font-mono font-semibold text-[var(--qqt-primary)]">{execRatio}%</span>
                  </div>
                  <div className="h-2.5 bg-[#f0f2f5] rounded-full overflow-hidden mt-2.5">
                    <div className="h-full bg-[var(--qqt-primary)] transition-all" style={{ width: `${execRatio}%` }} />
                  </div>
                </div>
              </div>

              {/* 关联采购订单列表 */}
              <div>
                <div className="font-semibold text-[13px] mb-2">关联执行采购订单（点击单号穿透查看详情）</div>
                <div className="qqt-table-wrap">
                  <table className="qqt-table">
                    <thead>
                      <tr>
                        <th className="w-40">采购订单号</th>
                        <th>订单描述</th>
                        <th className="w-28">订单日期</th>
                        <th className="w-28 text-center">订单状态</th>
                        <th className="w-28 text-center">交货状态</th>
                        <th className="w-36 text-right">订单含税金额</th>
                      </tr>
                    </thead>
                    <tbody>
                      {linkedOrders.map(po => {
                        const tot = calcOrderTotals(po.items || []);
                        return (
                          <tr key={po.id}>
                            <td>
                              <button
                                type="button"
                                onClick={() => ctx.navigate?.('purchaseOrders', po.id)}
                                className="qqt-link font-mono"
                              >
                                {po.poNo}
                              </button>
                            </td>
                            <td>{po.title}</td>
                            <td className="font-mono">{po.poDate}</td>
                            <td className="text-center"><QqtStatusBadge value={po.orderStatus} /></td>
                            <td className="text-center"><QqtStatusBadge value={po.deliveryStatus} /></td>
                            <td className="text-right font-mono font-semibold">¥{fmtNum(tot.totalGross, 2)}</td>
                          </tr>
                        );
                      })}
                      {linkedOrders.length === 0 && (
                        <tr><td colSpan={6} className="text-center text-[#8c8c8c] py-6">当前合同尚未关联下达采购订单</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 合同付款与履约里程碑 */}
              <QqtEditableLineTable
                title="合同履约与结算里程碑计划"
                rowKey="seq"
                editable={editable}
                rows={liveDoc.milestones || []}
                addLabel="新增履约阶段"
                onAddRow={() => {
                  setDirty(true);
                  setDraft(prev => {
                    const list = prev.milestones || [];
                    return {
                      ...prev,
                      milestones: [
                        ...list,
                        { seq: list.length + 1, stageName: '新增阶段付款', ratio: 10, planDate: prev.expiryDate, amount: Number(((Number(prev.totalAmount) || 0) * 0.1).toFixed(2)), status: '待执行', remark: '' },
                      ],
                    };
                  });
                }}
                onChangeRow={(idx, key, val) => {
                  setDirty(true);
                  setDraft(prev => ({
                    ...prev,
                    milestones: (prev.milestones || []).map((m, i) => {
                      if (i !== idx) return m;
                      const upd = { ...m, [key]: val };
                      if (key === 'ratio') {
                        upd.amount = Number((((Number(prev.totalAmount) || 0) * (Number(val) || 0)) / 100).toFixed(2));
                      }
                      return upd;
                    }),
                  }));
                }}
                onDeleteRow={(_r, idx) => {
                  setDirty(true);
                  setDraft(prev => ({ ...prev, milestones: (prev.milestones || []).filter((_, i) => i !== idx) }));
                }}
                columns={[
                  { key: 'stageName', title: '履约/付款阶段', width: 220, editable: true },
                  { key: 'ratio', title: '比例(%)', width: 95, type: 'number', editable: true, summary: rows => `${rows.reduce((s, r) => s + (Number(r.ratio) || 0), 0)}%` },
                  { key: 'amount', title: '计划金额(元)', width: 140, type: 'number', precision: 2, editable: true, summary: 'sum' },
                  { key: 'planDate', title: '计划日期', width: 135, editable: true, editType: 'date' },
                  { key: 'status', title: '状态', width: 100, editable: true, editType: 'select', options: ['待执行', '执行中', '已完成', '待协商'], render: !editable ? v => <QqtStatusBadge value={v} /> : undefined },
                  { key: 'remark', title: '里程碑说明', width: 220, editable: true },
                ]}
              />
            </div>
          )}
        </div>
      </QqtDetailShell>

      {/* 标准条款库引入弹窗 */}
      {clausePickerOpen && (
        <QqtDialog
          open={clausePickerOpen}
          title="从强盛科技标准合同条款库引入"
          width={760}
          onClose={() => setClausePickerOpen(false)}
          footer={<QqtButton tone="primary" onClick={() => setClausePickerOpen(false)}>完 成</QqtButton>}
        >
          <div className="space-y-2">
            {CLAUSE_LIBRARY.map(cl => {
              const added = (draft.clauses || []).some(c => c.itemNo === cl.itemNo);
              return (
                <div key={cl.itemNo} className="border border-[#e8e8e8] rounded-[2px] p-3 flex items-start justify-between gap-3 bg-[#fafafa]">
                  <div className="space-y-0.5 text-[12.5px]">
                    <div className="font-semibold text-[#262626]">
                      <span className="font-mono text-[var(--qqt-primary)] mr-2">{cl.itemNo}</span>
                      {cl.itemName}
                      <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-white border border-[#d9d9d9] text-[#595959] font-normal">{cl.itemType}</span>
                    </div>
                    <div className="text-[#595959]">{cl.content}</div>
                  </div>
                  <QqtButton
                    tone={added ? 'default' : 'primary'}
                    icon={Plus}
                    disabled={added}
                    onClick={() => {
                      setDirty(true);
                      setDraft(prev => ({ ...prev, clauses: [...(prev.clauses || []), { ...cl }] }));
                    }}
                  >
                    {added ? '已引入' : '引入'}
                  </QqtButton>
                </div>
              );
            })}
          </div>
        </QqtDialog>
      )}

      {/* 供应商退回原因弹窗 */}
      <QqtConfirmDialog
        open={returnOpen}
        title={`退回合同 · ${liveDoc.contractNo}`}
        message="请填写退回修改原因，退回后采购方将收到通知并可发起版本升级。"
        tone="danger"
        confirmText="确认退回"
        requireReason
        reasonLabel="退回原因"
        reasonPlaceholder="例如：申请调整铝锭原材料损耗率上限或交货账期条款..."
        onClose={() => setReturnOpen(false)}
        onConfirm={reason => {
          try {
            dispatch({ type: 'SUPPLIER_RETURN_CONTRACT', id: liveDoc.id, reason, actor });
            ctx.notify?.(`合同 ${liveDoc.contractNo} 已退回采购方！`, 'warn');
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />

      {/* 采购作废确认弹窗 */}
      <QqtConfirmDialog
        open={voidOpen}
        title={`作废合同 · ${liveDoc.contractNo}`}
        message="确认作废该采购合同？作废后不可再继续发起电子签章。"
        tone="danger"
        confirmText="确认作废"
        showReason
        reasonLabel="作废说明"
        onClose={() => setVoidOpen(false)}
        onConfirm={reason => {
          dispatch({ type: 'VOID_CONTRACT', id: liveDoc.id, reason: reason || '采购作废', actor });
          ctx.notify?.(`合同 ${liveDoc.contractNo} 已作废！`, 'warn');
        }}
      />
    </>
  );
}
