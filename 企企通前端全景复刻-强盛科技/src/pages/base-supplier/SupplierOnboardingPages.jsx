import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight, CheckCircle2, CircleHelp, ClipboardCheck, Eye, Pencil, RefreshCw,
  RotateCcw, Search, Send, UserCheck, XCircle,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtSelect } from '../../components/Primitives';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtAccordion, QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { PickerModal } from '../../components/Modals';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog,
  getActor,
  nextDocNo,
  NOW_STR,
  pushMessage,
  selectOrgOptions,
  TODAY,
  useSrmStore,
} from '../../store/srmStore';
import { genInviteCode, syncAttachmentToGlobal } from './sharedHelpers';

/* ============================================================================
 * 1. 邀请注册 (inviteRegister) —— 13列 + 10位邀请码生成 + 模拟供方完成注册全闭环
 * ========================================================================== */
export function InviteRegisterPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx, 'lifeng_李峰');
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState({ inviteCode: genInviteCode(), email: '', expireDate: '2026-12-31' });
  const [regModal, setRegModal] = useState(null); // { invite, companyName, contactName, mobile, email }
  const [confirmDel, setConfirmDel] = useState(null);

  const saveInvite = sendMail => {
    if (!draft.email?.trim() || !draft.expireDate) {
      ctx?.notify?.('请填写接收供应商邮箱与有效截止时间', 'error');
      return;
    }
    commit(prev => {
      prev.inviteRegisters.unshift({
        id: `INV-${Date.now()}`,
        claimedEls: '',
        claimedSub: '',
        inviteCode: draft.inviteCode,
        email: draft.email.trim(),
        expireDate: draft.expireDate,
        status: '待注册',
        sent: Boolean(sendMail),
        createdBy: actor,
        createdDate: NOW_STR(),
        updatedBy: actor,
        updatedDate: NOW_STR(),
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/supplier/invite',
        content: `新增供应商注册邀请码 ${draft.inviteCode}（${draft.email.trim()}，${sendMail ? '已发信' : '仅保存'}）`,
        docNo: draft.inviteCode,
        actionType: sendMail ? '发信邀请' : '新建邀请码',
      });
      return prev;
    });
    ctx?.notify?.(
      sendMail
        ? `已生成邀请码 ${draft.inviteCode} 并向 ${draft.email} 发送注册邀请邮件！`
        : `已保存邀请码 ${draft.inviteCode}（可稍后在操作列点击发送注册邀请）`
    );
    setCreateOpen(false);
  };

  const columns = [
    { key: 'claimedEls', title: '领取ELS号', width: 120, isEls: true },
    { key: 'claimedSub', title: '领取子账号', width: 105, align: 'center' },
    {
      key: 'inviteCode',
      title: '邀请码',
      width: 145,
      render: v => <span className="font-mono font-semibold text-[#0958d9] bg-[#f0f5ff] px-2 py-0.5 rounded">{v}</span>,
    },
    { key: 'email', title: '发送邮箱', width: 215 },
    { key: 'expireDate', title: '有效截止时间', width: 125 },
    {
      key: 'status',
      title: '状态',
      width: 120,
      align: 'center',
      render: (v, row) => (
        <span className="inline-flex items-center gap-1">
          <QqtStatusBadge value={v} />
          {v === '待注册' && row.sent && <span className="text-[11px] text-[#389e0d]">(已发信)</span>}
        </span>
      ),
    },
    { key: 'createdBy', title: '创建人', width: 138 },
    { key: 'createdDate', title: '创建时间', width: 162 },
    { key: 'updatedBy', title: '修改人', width: 138 },
    { key: 'updatedDate', title: '修改时间', width: 162 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="SupplierInviteRegisterList"
        caption="供应商邀请注册列表"
        rows={state.inviteRegisters}
        onElsClick={ctx?.onElsClick}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '待注册', label: '待注册' },
          { key: '已注册', label: '已注册' },
          { key: '已过期', label: '已过期' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '邀请码/发送邮箱/领取ELS号', keys: ['inviteCode', 'email', 'claimedEls'] },
          { key: 'status', label: '邀请码状态', type: 'select', options: ['待注册', '已注册', '已过期'], placeholder: '全部状态' },
        ]}
        toolbarActions={[
          {
            label: '+ 新增',
            tone: 'primary',
            onClick: () => {
              setDraft({ inviteCode: genInviteCode(), email: '', expireDate: '2026-12-31' });
              setCreateOpen(true);
            },
          },
        ]}
        columns={columns}
        actionWidth={256}
        rowActions={row => {
          const isValidPending = row.status === '待注册' && row.expireDate >= TODAY;
          const canSend = isValidPending && !row.sent;
          const canDel = row.status !== '已注册';
          return [
            {
              label: row.sent ? '已发送邀请' : '发送注册邀请',
              disabled: !canSend,
              reason: !canSend ? '已发送、已注册或已过期记录不可重复发送' : undefined,
              onClick: () => {
                commit(prev => {
                  const rec = prev.inviteRegisters.find(x => x.id === row.id);
                  if (rec) {
                    rec.sent = true;
                    rec.updatedBy = actor;
                    rec.updatedDate = NOW_STR();
                  }
                  appendAuditLog(prev, {
                    user: actor,
                    method: 'POST /srm/supplier/invite/send',
                    content: `发送供应商注册邀请邮件至 ${row.email}（邀请码：${row.inviteCode}）`,
                    docNo: row.inviteCode,
                    actionType: '发送注册邀请',
                  });
                  return prev;
                });
                ctx?.notify?.(`已向 ${row.email} 发送注册链接（邀请码：${row.inviteCode}）`);
              },
            },
            isValidPending && {
              label: '供方注册验收',
              onClick: () =>
                setRegModal({
                  invite: row,
                  companyName: '',
                  contactName: '',
                  mobile: '13826889912',
                  email: row.email,
                }),
            },
            {
              label: '删除',
              danger: true,
              disabled: !canDel,
              reason: !canDel ? '已注册邀请码不可删除' : undefined,
              onClick: () => setConfirmDel(row),
            },
          ].filter(Boolean);
        }}
      />

      {createOpen && (
        <QqtDialog
          open
          title="新增供应商注册邀请码"
          width={560}
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <QqtButton onClick={() => setCreateOpen(false)}>取 消</QqtButton>
              <QqtButton onClick={() => saveInvite(false)}>保 存</QqtButton>
              <QqtButton tone="primary" icon={Send} onClick={() => saveInvite(true)}>保存并发送邮件</QqtButton>
            </>
          }
        >
          <div className="space-y-3.5">
            <div>
              <div className="text-[12.5px] text-[#595959] mb-1">10位专属邀请码（系统自动生成）：</div>
              <div className="flex items-center gap-2">
                <input type="text" readOnly value={draft.inviteCode} className="qqt-input flex-1 font-mono font-bold text-[#0958d9] bg-[#f5f5f5]" />
                <QqtButton icon={RefreshCw} onClick={() => setDraft(old => ({ ...old, inviteCode: genInviteCode() }))}>换一组</QqtButton>
              </div>
            </div>
            <div>
              <div className="text-[12.5px] text-[#595959] mb-1"><em className="qqt-req-star">*</em>发送邮箱（供应商接收注册链接）：</div>
              <input
                type="email"
                value={draft.email}
                onChange={e => setDraft(old => ({ ...old, email: e.target.value }))}
                placeholder="如 sales@supplier-3c.com"
                className="qqt-input w-full"
              />
            </div>
            <div>
              <div className="text-[12.5px] text-[#595959] mb-1"><em className="qqt-req-star">*</em>有效截止时间：</div>
              <input
                type="date"
                value={draft.expireDate}
                onChange={e => setDraft(old => ({ ...old, expireDate: e.target.value }))}
                className="qqt-input w-full"
              />
            </div>
          </div>
        </QqtDialog>
      )}

      {regModal && (
        <QqtDialog
          open
          title={`供方凭邀请码完成自主注册 · ${regModal.invite.inviteCode}`}
          width={580}
          onClose={() => setRegModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setRegModal(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                icon={UserCheck}
                onClick={() => {
                  if (!regModal.companyName.trim() || !regModal.contactName.trim() || !regModal.mobile.trim()) {
                    ctx?.notify?.('请完整填写注册企业名称、联系人姓名与手机号', 'error');
                    return;
                  }
                  try {
                    const res = dispatch({
                      type: 'COMPLETE_INVITE_REGISTER',
                      inviteId: regModal.invite.id,
                      companyName: regModal.companyName.trim(),
                      contactName: regModal.contactName.trim(),
                      mobile: regModal.mobile.trim(),
                      email: regModal.email.trim(),
                      actor,
                    });
                    ctx?.notify?.(
                      `邀请码 ${regModal.invite.inviteCode} 已完成供方注册！自动分配 ELS=${res?.supplier?.elsAccount} / 子账号 1001 并建档至潜在供应商`
                    );
                    setRegModal(null);
                  } catch (err) {
                    ctx?.notify?.(err.message || '邀请注册失败', 'error');
                  }
                }}
              >
                提交注册并分配ELS账号
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[12.5px]">
            <div className="px-3 py-2 bg-[#f0f7ff] border border-[#bae0ff] rounded text-[#0958d9]">
              模拟供应商点击邀请邮件链接后完成自主注册：提交后自动回填领取ELS号、领取子账号 <strong>1001</strong>，并在供应商主数据中建档（来源方式=邀请注册）。
            </div>
            <QqtFormGrid
              editable
              values={regModal}
              onChange={(k, v) => setRegModal(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'inviteCodeEcho', label: '核验邀请码', readOnly: true, value: regModal.invite.inviteCode },
                { key: 'email', label: '注册接收邮箱', required: true },
                { key: 'mobile', label: '管理员手机号', required: true },
                { key: 'companyName', label: '供应商企业全称', required: true, span: 2, placeholder: '如 深圳芯海快充微电子有限公司' },
                { key: 'contactName', label: '企业管理员姓名', required: true, placeholder: '如 林海波' },
              ]}
            />
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(confirmDel)}
        title="删除注册邀请码确认"
        message={confirmDel ? `确定删除邀请码【${confirmDel.inviteCode}】(${confirmDel.email}) 吗？` : ''}
        tone="danger"
        onClose={() => setConfirmDel(null)}
        onConfirm={() => {
          if (!confirmDel) return;
          commit(prev => {
            prev.inviteRegisters = prev.inviteRegisters.filter(x => x.id !== confirmDel.id);
            appendAuditLog(prev, {
              user: actor,
              method: 'DELETE /srm/supplier/invite',
              content: `删除未注册邀请码 ${confirmDel.inviteCode}`,
              actionType: '删除邀请码',
            });
            return prev;
          });
          ctx?.notify?.(`已删除邀请码 ${confirmDel.inviteCode}`);
        }}
      />
    </>
  );
}

/* ============================================================================
 * 2. 代注册 (replaceRegister) —— 3列×4行12字段 + 全局脏状态离开确认 + 查重 + 自动建1001子账号
 * ========================================================================== */
const SUP_TEMPLATES = [
  { code: 'TC2026011001', name: '原厂制造商标准模板', version: '1' },
  { code: 'TC2026011002', name: '授权代理商标准模板', version: '1' },
  { code: 'TC2026011003', name: 'OEM/PCBA委外代工模板', version: '2' },
];

const EMPTY_REPLACE_FORM = {
  typeCode: 'TC2026011001',
  typeName: '原厂制造商标准模板',
  typeVersion: '1',
  companyName: '',
  contactName: '',
  mobile: '',
  email: '',
  password: '',
  confirmPassword: '',
  stage: '潜在供应商',
  nonAIC: '否',
  collabMode: 'SRM协同',
};

export function ReplaceRegisterPage({ ctx }) {
  const { dispatch } = useSrmStore();
  const actor = getActor(ctx, 'chenyaping_陈雅萍');
  const [form, setForm] = useState(EMPTY_REPLACE_FORM);
  const [isDirty, setIsDirty] = useState(false);
  const [leaveTarget, setLeaveTarget] = useState(null); // 'reset' | 'master' | null
  const [tplPickerOpen, setTplPickerOpen] = useState(false);
  const [createdResult, setCreatedResult] = useState(null);

  // 同步全局脏状态：用户点击左侧菜单或顶部Tab切换时同样触发《离开编辑态确认弹窗》
  useEffect(() => {
    ctx?.setDirty?.(isDirty);
    return () => ctx?.setDirty?.(false);
  }, [isDirty, ctx?.setDirty]);

  const [formErrors, setFormErrors] = useState({});

  const updateField = (k, v) => {
    setIsDirty(true);
    setCreatedResult(null);
    if (formErrors[k]) setFormErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
    setForm(old => {
      const next = { ...old, [k]: v };
      if (k === 'typeCode') {
        const found = SUP_TEMPLATES.find(t => t.code === v);
        if (found) {
          next.typeName = found.name;
          next.typeVersion = found.version;
        }
      }
      return next;
    });
  };

  const handleSubmit = goMasterEdit => {
    const errs = {};
    if (!form.typeCode) errs.typeCode = '请选择供应商类型编码';
    if (!form.companyName.trim()) errs.companyName = '请输入企业名称';
    if (!form.contactName.trim()) errs.contactName = '请输入联系人姓名';
    if (!form.mobile.trim()) errs.mobile = '请输入手机号';
    if (!form.email.trim()) errs.email = '请输入邮箱';
    if (!form.password) errs.password = '请输入初始登录密码';
    if (form.password && form.password !== form.confirmPassword) errs.confirmPassword = '两次输入的密码不一致';
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      const labels = { typeCode: '供应商类型编码', companyName: '企业名称', contactName: '联系人姓名', mobile: '手机号', email: '邮箱', password: '密码', confirmPassword: '确认密码' };
      const msg = errs.confirmPassword && Object.keys(errs).length === 1
        ? '两次输入的密码不一致，请核对后重试'
        : `请完善必填项：${Object.keys(errs).map(k => labels[k]).join('、')}`;
      ctx?.notify?.(msg, 'error');
      return;
    }
    setFormErrors({});
    try {
      const newSup = dispatch({
        type: 'REPLACE_REGISTER_SUPPLIER',
        form,
        actor,
        checkDuplicate: true,
      });
      setIsDirty(false);
      ctx?.setDirty?.(false);
      setCreatedResult(newSup);
      setForm(EMPTY_REPLACE_FORM);
      if (goMasterEdit && newSup) {
        ctx?.notify?.(`代注册成功！已分配 ELS 账号 ${newSup.elsAccount}，正在打开供应商主数据档案`);
        ctx?.navigate?.('supplierMaster', newSup.id);
      } else if (newSup) {
        ctx?.notify?.(`代注册保存成功！新供应商 ELS=${newSup.elsAccount}（已建管理员子账号 1001，来源=采购代注册）`);
      }
    } catch (err) {
      ctx?.notify?.(err.message || '代注册失败', 'error');
    }
  };

  const tryLeave = target => {
    if (isDirty) {
      setLeaveTarget(target);
    } else if (target === 'master') {
      ctx?.navigate?.('supplierMaster');
    } else {
      setForm(EMPTY_REPLACE_FORM);
    }
  };

  return (
    <div className="qqt-card">
      <div className="qqt-detail-head">
        <div className="qqt-detail-title">
          <span>编辑代注册</span>
          {isDirty && <span className="text-[11.5px] font-normal text-[#fa8c16] bg-[#fff7e6] border border-[#ffd591] px-2 py-0.5 rounded">编辑中(未保存)</span>}
        </div>
        <div className="flex items-center gap-2">
          <QqtButton
            onClick={() => {
              setIsDirty(true);
              setFormErrors({});
              setForm({
                typeCode: 'TC2026011001',
                typeName: '原厂制造商标准模板',
                typeVersion: '1',
                companyName: '东莞瑞声氮化镓磁性元件有限公司',
                contactName: '周明华',
                mobile: '13826995518',
                email: 'zhoumh@aac-magnetics.com',
                password: 'Qst@2026User',
                confirmPassword: 'Qst@2026User',
                stage: '潜在供应商',
                nonAIC: '否',
                collabMode: 'SRM协同',
              });
            }}
          >
            一键填入3C新供方示例
          </QqtButton>
          <QqtButton icon={RotateCcw} onClick={() => tryLeave('reset')}>取消 / 重置</QqtButton>
          <QqtButton onClick={() => tryLeave('master')}>返回供应商主数据</QqtButton>
        </div>
      </div>

      {createdResult && (
        <div className="mx-4 mt-3 px-4 py-2.5 bg-[#f6ffed] border border-[#b7eb8f] rounded-[2px] flex items-center justify-between text-[13px] text-[#389e0d]">
          <span>
            ✓ 代注册建档完成：<strong>{createdResult.name}</strong>，自动分配 ELS 租户号 <strong className="font-mono">{createdResult.elsAccount}</strong> + 管理员子账号 <strong className="font-mono">1001</strong>（状态：{createdResult.stage}）
          </span>
          <button type="button" onClick={() => ctx?.navigate?.('supplierMaster', createdResult.id)} className="qqt-link font-semibold">
            立即前往查看该供应商档案 →
          </button>
        </div>
      )}

      <div className="px-4 pt-4 pb-2 flex items-center gap-2">
        <span className="w-5 h-5 rounded-full bg-[var(--qqt-primary)] text-white text-[12px] font-bold grid place-items-center">1</span>
        <span className="font-semibold text-[13.5px] text-[#262626]">注册信息</span>
        <span className="text-[12px] text-[#8c8c8c] ml-2">（带 * 号字段为必录项，代注册默认来源方式 = 采购代注册，提交自动查重并建 1001 管理员子账号）</span>
      </div>

      <div className="px-4 pb-5">
        <div className="qqt-form-grid">
          <div className={`qqt-form-cell ${formErrors.typeCode ? 'is-error' : ''}`}>
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>供应商类型编码：</span></div>
            <div className="qqt-form-val">
              <div className="flex items-center gap-1.5 w-full">
                <QqtSelect
                  value={form.typeCode}
                  onChange={v => updateField('typeCode', v)}
                  options={SUP_TEMPLATES.map(t => ({ value: t.code, label: `${t.code} (${t.name})` }))}
                  className="flex-1"
                />
                <button type="button" title="弹窗选择类型模板" onClick={() => setTplPickerOpen(true)} className="qqt-btn px-2">
                  <Search size={13} />
                </button>
              </div>
              {formErrors.typeCode && <span className="qqt-form-error">{formErrors.typeCode}</span>}
            </div>
          </div>
          <div className="qqt-form-cell">
            <div className="qqt-form-label"><span>供应商类型名称：</span></div>
            <div className="qqt-form-val">
              <input type="text" disabled value={form.typeName} placeholder="自动带出供应商类型名称" className="qqt-input w-full" />
            </div>
          </div>
          <div className="qqt-form-cell">
            <div className="qqt-form-label"><span>供应商类型版本：</span></div>
            <div className="qqt-form-val">
              <input type="text" disabled value={form.typeVersion} placeholder="自动带出版本号" className="qqt-input w-full" />
            </div>
          </div>

          <div className={`qqt-form-cell ${formErrors.companyName ? 'is-error' : ''}`}>
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>企业名称：</span></div>
            <div className="qqt-form-val">
              <input
                type="text"
                value={form.companyName}
                onChange={e => updateField('companyName', e.target.value)}
                placeholder="请输入企业工商注册全称"
                className="qqt-input w-full"
              />
              {formErrors.companyName && <span className="qqt-form-error">{formErrors.companyName}</span>}
            </div>
          </div>
          <div className={`qqt-form-cell ${formErrors.contactName ? 'is-error' : ''}`}>
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>联系人姓名：</span></div>
            <div className="qqt-form-val">
              <input
                type="text"
                value={form.contactName}
                onChange={e => updateField('contactName', e.target.value)}
                placeholder="请输入联系人姓名"
                className="qqt-input w-full"
              />
              {formErrors.contactName && <span className="qqt-form-error">{formErrors.contactName}</span>}
            </div>
          </div>
          <div className={`qqt-form-cell ${formErrors.mobile ? 'is-error' : ''}`}>
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>手机号：</span></div>
            <div className="qqt-form-val">
              <input
                type="tel"
                value={form.mobile}
                onChange={e => updateField('mobile', e.target.value)}
                placeholder="请输入手机号"
                className="qqt-input w-full"
              />
              {formErrors.mobile && <span className="qqt-form-error">{formErrors.mobile}</span>}
            </div>
          </div>

          <div className={`qqt-form-cell ${formErrors.email ? 'is-error' : ''}`}>
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>邮箱：</span></div>
            <div className="qqt-form-val">
              <input
                type="email"
                value={form.email}
                onChange={e => updateField('email', e.target.value)}
                placeholder="请输入邮箱"
                className="qqt-input w-full"
              />
              {formErrors.email && <span className="qqt-form-error">{formErrors.email}</span>}
            </div>
          </div>
          <div className={`qqt-form-cell ${formErrors.password ? 'is-error' : ''}`}>
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>密码：</span></div>
            <div className="qqt-form-val">
              <input
                type="password"
                value={form.password}
                onChange={e => updateField('password', e.target.value)}
                placeholder="请输入初始登录密码"
                className="qqt-input w-full"
              />
              {formErrors.password && <span className="qqt-form-error">{formErrors.password}</span>}
            </div>
          </div>
          <div className={`qqt-form-cell ${formErrors.confirmPassword ? 'is-error' : ''}`}>
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>确认密码：</span></div>
            <div className="qqt-form-val">
              <input
                type="password"
                value={form.confirmPassword}
                onChange={e => updateField('confirmPassword', e.target.value)}
                placeholder="请再次输入密码"
                className="qqt-input w-full"
              />
              {formErrors.confirmPassword && <span className="qqt-form-error">{formErrors.confirmPassword}</span>}
            </div>
          </div>

          <div className="qqt-form-cell">
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>添加为：</span></div>
            <div className="qqt-form-val">
              <QqtSelect
                value={form.stage}
                onChange={v => updateField('stage', v)}
                options={['陌生供应商', '潜在供应商', '合格供应商']}
                className="w-full"
              />
            </div>
          </div>
          <div className="qqt-form-cell">
            <div className="qqt-form-label"><em className="qqt-req-star">*</em><span>是否非工商注册：</span></div>
            <div className="qqt-form-val">
              <QqtSelect
                value={form.nonAIC}
                onChange={v => updateField('nonAIC', v)}
                options={['否', '是']}
                className="w-full"
              />
            </div>
          </div>
          <div className="qqt-form-cell">
            <div className="qqt-form-label"><span>供应商协同方式：</span></div>
            <div className="qqt-form-val">
              <QqtSelect
                value={form.collabMode}
                onChange={v => updateField('collabMode', v)}
                options={['SRM协同', '不协同']}
                className="w-full"
              />
            </div>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-[#f0f0f0] flex items-center justify-center gap-4">
          <QqtButton tone="primary" className="px-6 h-[34px]" onClick={() => handleSubmit(true)}>
            编辑供应商主数据
          </QqtButton>
          <QqtButton tone="primary" className="px-8 h-[34px]" onClick={() => handleSubmit(false)}>
            保 存
          </QqtButton>
        </div>
      </div>

      <PickerModal
        open={tplPickerOpen}
        onClose={() => setTplPickerOpen(false)}
        title="选择供应商类型模板"
        multiple={false}
        rowKey="code"
        rows={SUP_TEMPLATES}
        columns={[
          { key: 'code', title: '供应商类型编码', width: 180 },
          { key: 'name', title: '供应商类型名称', width: 260 },
          { key: 'version', title: '版本号', width: 100, align: 'center' },
        ]}
        onConfirm={picked => {
          if (picked) updateField('typeCode', picked.code);
        }}
      />

      {leaveTarget && (
        <QqtDialog
          open
          title="提示"
          width={420}
          onClose={() => setLeaveTarget(null)}
          footer={
            <>
              <QqtButton onClick={() => setLeaveTarget(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  const dest = leaveTarget;
                  setLeaveTarget(null);
                  setIsDirty(false);
                  ctx?.setDirty?.(false);
                  setForm(EMPTY_REPLACE_FORM);
                  if (dest === 'master') ctx?.navigate?.('supplierMaster');
                }}
              >
                确 定
              </QqtButton>
            </>
          }
        >
          <div className="py-4 px-2 flex items-center gap-3.5">
            <div className="w-9 h-9 rounded-full bg-[#fffbe6] border border-[#ffe58f] text-[#faad14] grid place-items-center shrink-0">
              <CircleHelp size={22} />
            </div>
            <div className="text-[14px] text-[#262626] font-medium">当前处于编辑状态，是否确定离开？</div>
          </div>
        </QqtDialog>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. 资质审查 (quaReview) —— 7状态Tab + 17列 + 严守多环节准入逻辑(不再绕过YP/FI)
 * ========================================================================== */
export function QuaReviewPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx, 'zhangwei_张伟');
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);

  const [detail, setDetail] = useState(null); // { mode, data, subTab, dirty }
  const [rejectTarget, setRejectTarget] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.quaReviews,
    (r, id) => r.id === id || r.reviewNo === id,
    found => setDetail({ mode: 'view', data: structuredClone(found), subTab: 'supFiles', dirty: false }),
    () => setDetail(null)
  );

  const openCreate = () => {
    const potSup = state.suppliers.find(s => s.stage === '潜在供应商') || state.suppliers[0];
    const pubStrat = state.accessStrategies.find(s => s.status === '已发布') || state.accessStrategies[0];
    setDetail({
      mode: 'create',
      subTab: 'buyerFiles',
      dirty: true,
      data: {
        reviewNo: nextDocNo('AMQ', state.quaReviews.map(r => r.reviewNo)),
        title: `${potSup.shortName || potSup.name}准入体系与环保资质审查`,
        status: '新建',
        supplierEls: potSup.elsAccount,
        supplierName: potSup.name,
        purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
        strategyNo: pubStrat?.strategyNo || 'AMS202601150001',
        strategyTitle: pubStrat?.title || '3C主控IC与高倍率电芯A类供方准入策略',
        categoryCode: pubStrat?.categoryCodes?.split(',')[0] || '3C01',
        categoryName: pubStrat?.categoryNames?.split(',')[0] || '功率与快充半导体IC',
        templateName: '电子元器件标准资质模板',
        templateCode: 'TC2026032209',
        accessNo: '',
        opinion: '',
        files: [],
      },
    });
  };

  const handleReviewDecision = (row, pass, opinionText) => {
    const linkedAmsm = row.accessNo
      ? state.supplierAccesses.find(a => a.accessNo === row.accessNo)
      : null;
    dispatch({
      type: 'REVIEW_QUA_ACCESS',
      id: row.id,
      pass,
      opinion: opinionText ?? row.opinion,
      actor,
      autoPromote: false,
    });
    if (pass) {
      ctx?.notify?.(
        linkedAmsm
          ? `资质审查单 ${row.reviewNo} 已审查通过！请前往准入主单 ${linkedAmsm.accessNo} 继续完成全部必经环节后综合审批转正。`
          : `资质审查单 ${row.reviewNo} 已审查通过`
      );
    } else {
      ctx?.notify?.(`资质审查单 ${row.reviewNo} 已审查拒绝，已通知供应商端补充重交`, 'warn');
    }
    clearRouteDoc();
  };

  if (detail) {
    const d = detail.data;
    const editable = detail.mode === 'create' || (detail.mode === 'edit' && d.status === '新建');
    const canAudit = d.status === '未审查';

    return (
      <QqtDetailShell
        title={detail.mode === 'create' ? '新建资质审查单' : `资质审查详情 · ${d.reviewNo}`}
        subtitle={d.supplierName}
        copyValue={d.reviewNo}
        status={d.status}
        dirty={editable && detail.dirty}
        onDirtyChange={ctx?.setDirty}
        onBack={clearRouteDoc}
        actions={[
          editable && {
            label: '保存草稿',
            onClick: () => {
              commit(prev => {
                if (detail.mode === 'create') {
                  prev.quaReviews.unshift({ ...d, id: `AMQ-${Date.now()}`, createdBy: actor, createdDate: NOW_STR(), updatedBy: actor, updatedDate: NOW_STR() });
                } else {
                  const idx = prev.quaReviews.findIndex(x => x.id === d.id);
                  if (idx >= 0) prev.quaReviews[idx] = { ...d, updatedBy: actor, updatedDate: NOW_STR() };
                }
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/quaReview/save',
                  content: `保存资质审查单草稿 ${d.reviewNo}`,
                  docNo: d.reviewNo,
                  actionType: '保存草稿',
                });
                return prev;
              });
              ctx?.notify?.(`已保存资质审查单 ${d.reviewNo}`);
              clearRouteDoc();
            },
          },
          (editable || d.status === '新建') && {
            label: '发送供应商回复',
            tone: 'primary',
            icon: Send,
            onClick: () => {
              commit(prev => {
                const payload = { ...d, status: '待回复', updatedBy: actor, updatedDate: NOW_STR() };
                if (detail.mode === 'create') {
                  prev.quaReviews.unshift({ ...payload, id: `AMQ-${Date.now()}`, createdBy: actor, createdDate: NOW_STR() });
                } else {
                  const idx = prev.quaReviews.findIndex(x => x.id === d.id);
                  if (idx >= 0) prev.quaReviews[idx] = payload;
                }
                pushMessage(prev, {
                  sender: actor,
                  receiverRole: 'supplier',
                  supplierEls: d.supplierEls,
                  title: `【资质准入待回复】${d.reviewNo} ${d.title}`,
                  content: '采购方已下发准入资质审查任务，请前往【资质准入】上传资料并回复。',
                  bizType: '资质准入',
                  actionType: '下发待回复',
                  route: 'supQuaAccess',
                  docNo: d.reviewNo,
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/quaReview/send',
                  content: `发送资质审查单 ${d.reviewNo} 至供应商 ${d.supplierName}`,
                  docNo: d.reviewNo,
                  actionType: '发送供应商',
                });
                return prev;
              });
              ctx?.notify?.(`资质审查单 ${d.reviewNo} 已下发至供应商门户【资质准入】待回传！`);
              clearRouteDoc();
            },
          },
          canAudit && {
            label: '审查通过',
            tone: 'primary',
            icon: CheckCircle2,
            onClick: () => handleReviewDecision(d, true, d.opinion || 'ISO9001及原厂代理授权原件核验合格，准予通过'),
          },
          canAudit && {
            label: '审查拒绝',
            tone: 'danger',
            icon: XCircle,
            onClick: () => setRejectTarget(d),
          },
        ]}
      >
        <div className="p-3.5 space-y-3">
          <QqtFormGrid
            editable={editable}
            values={d}
            onElsClick={ctx?.onElsClick}
            onChange={(k, v) => {
              setDetail(old => {
                const nx = { ...old.data, [k]: v };
                if (k === 'supplierEls') {
                  const sup = state.suppliers.find(s => s.elsAccount === v);
                  if (sup) nx.supplierName = sup.name;
                }
                if (k === 'strategyNo') {
                  const st = state.accessStrategies.find(s => s.strategyNo === v);
                  if (st) {
                    nx.strategyTitle = st.title;
                    nx.categoryCode = st.categoryCodes?.split(',')[0] || nx.categoryCode;
                    nx.categoryName = st.categoryNames?.split(',')[0] || nx.categoryName;
                  }
                }
                return { ...old, data: nx, dirty: true };
              });
            }}
            fields={[
              { key: 'reviewNo', label: '资质审查编号', readOnly: true },
              { key: 'title', label: '资质审查标题', required: true },
              { key: 'status', label: '资质审查状态', readOnly: true },
              {
                key: 'supplierEls',
                label: '供应商ELS账号',
                required: true,
                isEls: true,
                type: 'select',
                options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}(${s.stage})` })),
              },
              { key: 'supplierName', label: '供应商名称', readOnly: true },
              { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: orgOpts.purchaseOrgs },
              {
                key: 'accessNo',
                label: '关联准入单号(AMSM)',
                readOnly: true,
                onClick: (_, val) => val && ctx?.navigate?.('supplierAccess', val),
              },
              {
                key: 'strategyNo',
                label: '准入策略编号(AMS)',
                type: 'select',
                options: state.accessStrategies.filter(s => s.status === '已发布' || s.strategyNo === d.strategyNo).map(s => ({ value: s.strategyNo, label: `${s.strategyNo}_${s.title}` })),
              },
              { key: 'categoryName', label: '准入物料分类', readOnly: !editable },
              { key: 'templateName', label: '模板名称', readOnly: !editable },
              {
                key: 'opinion',
                label: '审查意见 / 驳回备注',
                span: 2,
                render: canAudit
                  ? val => (
                      <input
                        type="text"
                        value={val ?? ''}
                        onChange={e => setDetail(old => ({ ...old, data: { ...old.data, opinion: e.target.value } }))}
                        placeholder="请录入SQE资质核验审查结论或驳回修改意见..."
                        className="qqt-input w-full !border-[#91d5ff] bg-[#f0f7ff]"
                      />
                    )
                  : undefined,
              },
            ]}
          />

          <QqtTabs
            active={detail.subTab}
            onChange={t => setDetail(old => ({ ...old, subTab: t }))}
            tabs={[
              { key: 'buyerFiles', label: '采购商要求附件', badge: 2 },
              { key: 'supFiles', label: '供应商回传资质附件及调查表项', badge: d.files?.length || 0 },
            ]}
          />

          {detail.subTab === 'buyerFiles' ? (
            <QqtDataTable
              caption="采购商要求附件"
              selectable={false}
              hidePagination
              rows={[
                { seq: 1, reqType: '必传协议', fileName: '强盛科技供应商CSR廉洁与环保RoHS2.0承诺函模板.pdf', format: 'pdf', size: '386KB', remark: '下载加盖公章后于供应商附件页签回传' },
                { seq: 2, reqType: '必传调查表', fileName: '3C电子元器件制程品质与体系自评调查表_V3.xlsx', format: 'xlsx', size: '124KB', remark: '如实填写产线良率与检测设备清单' },
              ]}
              columns={[
                { key: 'reqType', title: '要求类型', width: 120 },
                {
                  key: 'fileName',
                  title: '模板文件名称',
                  width: 360,
                  onClick: r => ctx?.openPreview?.({ file: { name: r.fileName, fileType: r.reqType, docNo: d.reviewNo, size: r.size } }),
                },
                { key: 'format', title: '格式', width: 90, align: 'center' },
                { key: 'size', title: '大小', width: 100 },
                { key: 'remark', title: '填报说明', width: 280 },
              ]}
            />
          ) : (
            <QqtDataTable
              caption="供应商回传资质附件表"
              selectable={false}
              hidePagination
              rows={d.files || []}
              columns={[
                { key: 'fileType', title: '文件类型', width: 210 },
                {
                  key: 'fileName',
                  title: '文件名称',
                  width: 270,
                  onClick: r => ctx?.openPreview?.({ file: { name: r.fileName, fileType: r.fileType, docNo: d.reviewNo, uploader: r.uploader, uploadTime: r.uploadTime } }),
                },
                { key: 'format', title: '格式', width: 76, align: 'center' },
                { key: 'size', title: '文件大小', width: 96 },
                { key: 'validFrom', title: '有效期起始', width: 112 },
                { key: 'validTo', title: '有效期截止', width: 112 },
                { key: 'uploadTime', title: '上传时间', width: 158 },
                { key: 'uploader', title: '上传人', width: 120 },
                {
                  key: 'auditItem',
                  title: '单项核验判定',
                  width: 130,
                  align: 'center',
                  render: () => <QqtStatusBadge value={d.status === '审查拒绝' ? '已驳回' : d.status === '审查通过' ? '核验合格' : '待审查'} />,
                },
              ]}
              rowActions={r => [
                {
                  label: '在线预览',
                  onClick: () => ctx?.openPreview?.({ file: { name: r.fileName, fileType: r.fileType, docNo: d.reviewNo, uploader: r.uploader, uploadTime: r.uploadTime } }),
                },
              ]}
              actionWidth={100}
            />
          )}
        </div>

        <QqtConfirmDialog
          open={Boolean(rejectTarget)}
          title="资质审查拒绝确认"
          message={rejectTarget ? `确定将资质审查单【${rejectTarget.reviewNo}】判定为审查拒绝并退回供应商补充吗？` : ''}
          tone="danger"
          requireReason
          reasonLabel="拒绝与退回补充意见"
          defaultReason={rejectTarget?.opinion || ''}
          onClose={() => setRejectTarget(null)}
          onConfirm={reason => rejectTarget && handleReviewDecision(rejectTarget, false, reason)}
        />
      </QqtDetailShell>
    );
  }

  const columns = [
    { key: 'reviewNo', title: '资质审查编号', width: 156, fixed: 'left', onClick: row => setDetail({ mode: 'view', data: structuredClone(row), subTab: 'supFiles', dirty: false }) },
    { key: 'title', title: '资质审查标题', width: 255 },
    { key: 'status', title: '资质审查状态', width: 112, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'supplierEls', title: '供应商ELS账号', width: 124, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 205 },
    { key: 'purchaseOrg', title: '采购组织', width: 185 },
    { key: 'strategyNo', title: '准入策略编号', width: 150, onClick: row => row.strategyNo && ctx?.navigate?.('accessStrategy', row.strategyNo) },
    { key: 'strategyTitle', title: '准入策略标题', width: 225 },
    { key: 'templateName', title: '模板名称', width: 165 },
    { key: 'templateCode', title: '模板编号', width: 132 },
    { key: 'createdBy', title: '创建人', width: 136 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 136 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="SupplierAccessMgmtQuaReviewList"
        caption="资质审查列表"
        rows={state.quaReviews}
        onElsClick={ctx?.onElsClick}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '待回复', label: '待回复' },
          { key: '未审查', label: '未审查' },
          { key: '审查通过', label: '审查通过' },
          { key: '审查拒绝', label: '审查拒绝' },
          { key: '作废', label: '作废' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '资质审查编号/资质审查标题/供应商', keys: ['reviewNo', 'title', 'supplierEls', 'supplierName'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: openCreate },
          { label: '更多', dropdownItems: [{ label: '导出资质审查记录', onClick: () => exportCsv('资质审查台账') }] },
        ]}
        columns={columns}
        actionWidth={206}
        rowActions={row => {
          const isNew = row.status === '新建';
          const canVoid = row.status === '待回复' || row.status === '未审查';
          const canAudit = row.status === '未审查';
          return [
            { label: '查看', onClick: () => setDetail({ mode: 'view', data: structuredClone(row), subTab: 'supFiles', dirty: false }) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态可编辑' : undefined,
              onClick: () => setDetail({ mode: 'edit', data: structuredClone(row), subTab: 'buyerFiles', dirty: false }),
            },
            {
              label: '作废',
              danger: true,
              disabled: !canVoid,
              reason: !canVoid ? '仅待回复/未审查状态允许作废' : undefined,
              onClick: () => setVoidTarget(row),
            },
            {
              label: '更多',
              items: [
                isNew && {
                  label: '发送供应商',
                  onClick: () => {
                    commit(prev => {
                      const r = prev.quaReviews.find(x => x.id === row.id);
                      if (r) {
                        r.status = '待回复';
                        r.updatedBy = actor;
                        r.updatedDate = NOW_STR();
                      }
                      pushMessage(prev, {
                        sender: actor,
                        receiverRole: 'supplier',
                        supplierEls: row.supplierEls,
                        title: `【资质准入待回复】${row.reviewNo}`,
                        content: '请登录供方端【资质准入】上传资质文件并回复。',
                        bizType: '资质准入',
                        actionType: '发送供应商',
                        route: 'supQuaAccess',
                        docNo: row.reviewNo,
                      });
                      return prev;
                    });
                    ctx?.notify?.(`已发送 ${row.reviewNo} 至供应商协同端`);
                  },
                },
                canAudit && { label: '审查通过', onClick: () => handleReviewDecision(row, true) },
                canAudit && { label: '审查拒绝', danger: true, onClick: () => setRejectTarget(row) },
              ].filter(Boolean),
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(rejectTarget)}
        title="资质审查拒绝确认"
        message={rejectTarget ? `确定拒绝资质审查单【${rejectTarget.reviewNo}】并退回供方补充吗？` : ''}
        tone="danger"
        requireReason
        reasonLabel="审查拒绝意见"
        onClose={() => setRejectTarget(null)}
        onConfirm={reason => rejectTarget && handleReviewDecision(rejectTarget, false, reason)}
      />

      <QqtConfirmDialog
        open={Boolean(voidTarget)}
        title="作废资质审查单确认"
        message={voidTarget ? `确定作废资质审查单【${voidTarget.reviewNo}】吗？` : ''}
        tone="danger"
        requireReason
        reasonLabel="作废原因"
        onClose={() => setVoidTarget(null)}
        onConfirm={reason => {
          if (!voidTarget) return;
          commit(prev => {
            const r = prev.quaReviews.find(x => x.id === voidTarget.id);
            if (r) {
              r.status = '作废';
              r.opinion = `已作废：${reason}`;
              r.updatedBy = actor;
              r.updatedDate = NOW_STR();
            }
            appendAuditLog(prev, {
              user: actor,
              method: 'POST /srm/quaReview/void',
              content: `作废资质审查单 ${voidTarget.reviewNo}，原因：${reason}`,
              docNo: voidTarget.reviewNo,
              actionType: '作废',
            });
            return prev;
          });
          ctx?.notify?.(`已作废资质审查单 ${voidTarget.reviewNo}`, 'warn');
        }}
      />
    </>
  );
}

/* ============================================================================
 * 4. 准入策略管理 (accessStrategy) —— 4状态Tab + 17列 + 动态采购组织 + 状态守卫
 * ========================================================================== */
export function AccessStrategyPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx, 'linxiaowei_林晓薇');
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);
  const [modal, setModal] = useState(null);
  const [confirmVoid, setConfirmVoid] = useState(null);

  const openModal = (mode, row) => {
    setModal({
      mode,
      data: row
        ? {
            ...row,
            catArr: row.categoryCodes ? row.categoryCodes.split(',') : [],
            grpArr: row.accountGroups ? row.accountGroups.split(',') : ['普通供应商'],
            stepArr: row.requiredSteps ? row.requiredSteps.split(',') : ['资质审查', '样品检测'],
          }
        : {
            strategyNo: nextDocNo('AMS', state.accessStrategies.map(s => s.strategyNo)),
            title: '',
            status: '新建',
            strategyType: '新增供应商',
            purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
            catArr: ['3C01'],
            grpArr: ['普通供应商'],
            stepArr: ['资质审查', '样品检测'],
            needApproval: '是',
            remark: '',
          },
    });
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.accessStrategies,
    (s, id) => s.id === id || s.strategyNo === id,
    found => openModal('view', found),
    () => setModal(null)
  );

  const saveStrategy = publishNow => {
    const d = modal.data;
    if (!d.title?.trim() || !d.catArr.length || !d.stepArr.length) {
      ctx?.notify?.('请填写准入策略标题，并至少选择1个适用物料分类与1个必须准入环节', 'error');
      return;
    }
    const categoryCodes = d.catArr.join(',');
    const categoryNames = d.catArr
      .map(code => state.matCategories.find(c => c.code === code)?.name || code)
      .join(',');
    const accountGroups = d.grpArr.join(',');
    const requiredSteps = d.stepArr.join(',');

    commit(prev => {
      const payload = {
        id: d.id || `AMS-${Date.now()}`,
        strategyNo: d.strategyNo,
        title: d.title,
        status: publishNow ? '已发布' : d.status,
        strategyType: d.strategyType,
        purchaseOrg: d.purchaseOrg,
        categoryCodes,
        categoryNames,
        accountGroups,
        requiredSteps,
        needApproval: d.needApproval,
        remark: d.remark,
        createdBy: d.createdBy || actor,
        createdDate: d.createdDate || NOW_STR(),
        updatedBy: actor,
        updatedDate: NOW_STR(),
      };
      if (modal.mode === 'create') {
        prev.accessStrategies.unshift(payload);
      } else {
        const idx = prev.accessStrategies.findIndex(x => x.id === d.id);
        if (idx >= 0) prev.accessStrategies[idx] = payload;
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/accessStrategy/save',
        content: `${publishNow ? '发布' : '保存'}准入策略 ${d.strategyNo}（${d.title}）`,
        docNo: d.strategyNo,
        actionType: publishNow ? '发布策略' : '保存草稿',
      });
      return prev;
    });
    ctx?.notify?.(publishNow ? `准入策略 ${d.strategyNo} 已正式发布生效！` : `准入策略 ${d.strategyNo} 已保存为新建草稿`);
    clearRouteDoc();
  };

  const columns = [
    { key: 'strategyNo', title: '准入策略编号', width: 155, fixed: 'left', onClick: row => openModal('view', row) },
    { key: 'title', title: '准入策略标题', width: 245 },
    { key: 'status', title: '准入策略状态', width: 108, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'strategyType', title: '准入策略类型', width: 120, align: 'center' },
    { key: 'purchaseOrg', title: '采购组织', width: 185 },
    { key: 'categoryCodes', title: '适用的物料分类', width: 140 },
    { key: 'categoryNames', title: '物料分类名称', width: 240 },
    { key: 'accountGroups', title: '适用的供应商账户组', width: 165 },
    { key: 'requiredSteps', title: '必须的准入环节', width: 185 },
    { key: 'remark', title: '备注', width: 205 },
    { key: 'createdBy', title: '创建人', width: 136 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 136 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="SupplierAccessMgmtStrategyList"
        caption="准入策略管理列表"
        rows={state.accessStrategies}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '已发布', label: '已发布' },
          { key: '作废', label: '作废' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '准入策略编号/准入策略标题', keys: ['strategyNo', 'title', 'categoryCodes', 'categoryNames'] },
        ]}
        toolbarActions={[
          { label: '+ 新增', tone: 'primary', onClick: () => openModal('create') },
        ]}
        columns={columns}
        actionWidth={196}
        rowActions={row => {
          const isNew = row.status === '新建';
          const isPub = row.status === '已发布';
          return [
            { label: '查看', onClick: () => openModal('view', row) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态策略允许编辑' : undefined,
              onClick: () => openModal('edit', row),
            },
            {
              label: '作废',
              danger: true,
              disabled: !isPub,
              reason: !isPub ? '仅已发布策略可执行作废' : undefined,
              onClick: () => setConfirmVoid(row),
            },
            {
              label: '更多',
              items: isNew
                ? [
                    {
                      label: '发布',
                      onClick: () => {
                        commit(prev => {
                          const st = prev.accessStrategies.find(x => x.id === row.id);
                          if (st) {
                            st.status = '已发布';
                            st.updatedBy = actor;
                            st.updatedDate = NOW_STR();
                          }
                          appendAuditLog(prev, { user: actor, method: 'POST /srm/accessStrategy/publish', content: `发布准入策略 ${row.strategyNo}`, docNo: row.strategyNo, actionType: '发布' });
                          return prev;
                        });
                        ctx?.notify?.(`准入策略 ${row.strategyNo} 已发布生效`);
                      },
                    },
                    {
                      label: '删除',
                      danger: true,
                      onClick: () => {
                        commit(prev => {
                          prev.accessStrategies = prev.accessStrategies.filter(x => x.id !== row.id);
                          return prev;
                        });
                        ctx?.notify?.(`已删除草稿策略 ${row.strategyNo}`);
                      },
                    },
                  ]
                : [{ label: '复制新建', onClick: () => openModal('create', { ...row, id: undefined, strategyNo: nextDocNo('AMS', state.accessStrategies.map(s => s.strategyNo)), status: '新建', title: `${row.title}(副本)` }) }],
            },
          ];
        }}
      />

      {modal && (
        <QqtDialog
          open
          title={modal.mode === 'create' ? '新增准入策略' : modal.mode === 'edit' ? '编辑准入策略' : `查看准入策略 · ${modal.data.strategyNo}`}
          width={800}
          onClose={clearRouteDoc}
          footer={
            modal.mode === 'view' ? (
              <QqtButton tone="primary" onClick={clearRouteDoc}>关 闭</QqtButton>
            ) : (
              <>
                <QqtButton onClick={clearRouteDoc}>取 消</QqtButton>
                <QqtButton onClick={() => saveStrategy(false)}>保 存</QqtButton>
                <QqtButton tone="primary" onClick={() => saveStrategy(true)}>保存并发布</QqtButton>
              </>
            )
          }
        >
          <QqtFormGrid
            editable={modal.mode !== 'view'}
            values={modal.data}
            onChange={(k, v) => setModal(old => ({ ...old, data: { ...old.data, [k]: v } }))}
            fields={[
              { key: 'strategyNo', label: '准入策略编号', readOnly: true },
              { key: 'title', label: '准入策略标题', required: true },
              { key: 'strategyType', label: '准入策略类型', required: true, type: 'select', options: ['新增供应商', '新增物料分类'] },
              { key: 'purchaseOrg', label: '适用采购组织', type: 'select', options: [{ value: '', label: '集团全采购组织适用' }, ...orgOpts.purchaseOrgs] },
              { key: 'needApproval', label: '是否需要审批', type: 'select', options: ['是', '否'] },
              { key: 'status', label: '策略状态', readOnly: true },
              {
                key: 'catArr',
                label: '适用的物料分类',
                required: true,
                span: 3,
                render: () => (
                  <div className="flex flex-wrap gap-3 py-1">
                    {state.matCategories.filter(c => c.status === '正常').map(cat => {
                      const checked = modal.data.catArr?.includes(cat.code);
                      return (
                        <span key={cat.code} className="inline-flex items-center gap-1.5 text-[12.5px]">
                          <QqtCheckbox
                            label={cat.name}
                            disabled={modal.mode === 'view'}
                            checked={checked}
                            onChange={v => {
                              setModal(old => ({
                                ...old,
                                data: {
                                  ...old.data,
                                  catArr: v ? [...old.data.catArr, cat.code] : old.data.catArr.filter(x => x !== cat.code),
                                },
                              }));
                            }}
                          />
                          <span>{cat.code}_{cat.name}</span>
                        </span>
                      );
                    })}
                  </div>
                ),
              },
              {
                key: 'grpArr',
                label: '适用的账户组',
                required: true,
                span: 3,
                render: () => (
                  <div className="flex flex-wrap gap-4 py-1">
                    {['普通供应商', '临时供应商', '一次性供应商', '内部供应商'].map(grp => {
                      const checked = modal.data.grpArr?.includes(grp);
                      return (
                        <span key={grp} className="inline-flex items-center gap-1.5 text-[12.5px]">
                          <QqtCheckbox
                            label={grp}
                            disabled={modal.mode === 'view'}
                            checked={checked}
                            onChange={v =>
                              setModal(old => ({
                                ...old,
                                data: {
                                  ...old.data,
                                  grpArr: v ? [...old.data.grpArr, grp] : old.data.grpArr.filter(x => x !== grp),
                                },
                              }))
                            }
                          />
                          <span>{grp}</span>
                        </span>
                      );
                    })}
                  </div>
                ),
              },
              {
                key: 'stepArr',
                label: '必须的准入环节',
                required: true,
                span: 3,
                render: () => (
                  <div className="flex flex-wrap gap-5 py-1">
                    {['资质审查', '样品检测', '现场考察'].map(st => {
                      const checked = modal.data.stepArr?.includes(st);
                      return (
                        <span key={st} className="inline-flex items-center gap-1.5 text-[12.5px] font-medium">
                          <QqtCheckbox
                            label={st}
                            disabled={modal.mode === 'view'}
                            checked={checked}
                            onChange={v =>
                              setModal(old => ({
                                ...old,
                                data: {
                                  ...old.data,
                                  stepArr: v ? [...old.data.stepArr, st] : old.data.stepArr.filter(x => x !== st),
                                },
                              }))
                            }
                          />
                          <span>{st}</span>
                        </span>
                      );
                    })}
                  </div>
                ),
              },
              { key: 'remark', label: '备注说明', type: 'textarea', span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(confirmVoid)}
        title="作废准入策略确认"
        message={confirmVoid ? `确定作废准入策略【${confirmVoid.strategyNo}】吗？` : ''}
        tone="danger"
        requireReason
        reasonLabel="作废原因"
        onClose={() => setConfirmVoid(null)}
        onConfirm={reason => {
          if (!confirmVoid) return;
          commit(prev => {
            const st = prev.accessStrategies.find(x => x.id === confirmVoid.id);
            if (st) {
              st.status = '作废';
              st.remark = `${st.remark ? `${st.remark}；` : ''}作废：${reason}`;
              st.updatedBy = actor;
              st.updatedDate = NOW_STR();
            }
            appendAuditLog(prev, { user: actor, method: 'POST /srm/accessStrategy/void', content: `作废准入策略 ${confirmVoid.strategyNo}`, docNo: confirmVoid.strategyNo, actionType: '作废' });
            return prev;
          });
          ctx?.notify?.(`准入策略 ${confirmVoid.strategyNo} 已作废`, 'warn');
        }}
      />
    </>
  );
}

/* ============================================================================
 * 5. 供应商准入 (supplierAccess) —— 3状态Tab + 22列 + AMQ/YP/FI真实闭环校验与买方评审弹窗
 * ========================================================================== */
export function SupplierAccessPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx, 'chenyaping_陈雅萍');
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);

  const [detail, setDetail] = useState(null); // { mode, data, tab, dirty }
  const [ypModal, setYpModal] = useState(null); // { yp, labScore, opinion }
  const [fiModal, setFiModal] = useState(null); // { accessNo, supplierEls, supplierName, score, result, inspector, checkDate, remark }

  const openDetail = (mode, row) => {
    const potSup = state.suppliers.find(s => s.stage !== '合格供应商') || state.suppliers[0];
    const base = row
      ? structuredClone(row)
      : {
          accessNo: nextDocNo('AMSM', state.supplierAccesses.map(a => a.accessNo)),
          status: '新建',
          title: `${potSup.shortName || potSup.name}新供方准入立项`,
          accessType: '新增供应商',
          supplierEls: potSup.elsAccount,
          supplierName: potSup.name,
          purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
          categoryCodes: '3C01',
          categoryNames: '功率与快充半导体IC',
          strategyNo: 'AMS202601150001',
          requiredSteps: '资质审查,样品检测,现场考察',
          remark: '',
          owner: actor,
          needApproval: '是',
          approvalStatus: '未审批',
        };
    if (!base.checkItems?.length) {
      base.checkItems = [
        { id: 1, req: '是', qType: '单选', question: '是否具备有效期内 ISO9001 / IATF16949 质量管理体系认证？', answer: '具备且年审合格', rule: '原厂审核必过项', needFile: '是', score: 25, remark: '已核验SGS证书', maxScore: 25 },
        { id: 2, req: '是', qType: '手输', question: 'RoHS 2.0十项有害物质及HF无卤管控XRF实验室设备配置情况', answer: '配备岛津EDX-7200光谱仪2台，批批留样检测', rule: '≥20分合格', needFile: '是', score: 24, remark: '符合强盛环保规范', maxScore: 25 },
        { id: 3, req: '否', qType: '手输', question: '月度峰值机动产能与深圳/东莞4小时应急补货保障方案', answer: '预留15%安全产能与塘厦周转仓', rule: '交付弹性评分', needFile: '否', score: 23, remark: '良', maxScore: 25 },
      ];
    }
    if (!base.attachments?.length) {
      base.attachments = [
        { id: 'ATT-A1', name: `${base.accessNo}_新供方寻源背景调查与TCO立项报告.pdf`, fileType: '立项报告PDF', size: 931840, uploader: base.owner || actor, uploadTime: base.createdDate || NOW_STR(), remark: '立项评审归档' },
        { id: 'ATT-A2', name: `${base.supplierName}_SQE产线质量体系稽核评分表.xlsx`, fileType: '稽核评分表', size: 250880, uploader: 'zhangwei_张伟', uploadTime: base.createdDate || NOW_STR(), remark: 'SQE稽核记录' },
      ];
    }
    setDetail({ mode, data: base, tab: 'base', dirty: mode === 'create' });
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.supplierAccesses,
    (a, id) => a.id === id || a.accessNo === id,
    found => openDetail('view', found),
    () => setDetail(null)
  );

  const openBpmForAccess = acc => {
    const task = (state.bpmTasks || []).find(t => t.bizNo === acc.accessNo);
    ctx?.openBpmFlow?.({
      docNo: acc.accessNo,
      bizType: '供应商准入综合评审流',
      status: acc.approvalStatus,
      logs: task?.logs,
    });
  };

  const publishAccess = targetRow => {
    commit(prev => {
      const item = prev.supplierAccesses.find(x => x.id === targetRow.id);
      const doc = item || targetRow;
      if (item) {
        item.status = '已发布';
        item.approvalStatus = item.needApproval === '是' ? '审批中' : '无需审批';
        item.updatedBy = actor;
        item.updatedDate = NOW_STR();
      } else {
        prev.supplierAccesses.unshift({
          ...doc,
          id: `AMSM-${Date.now()}`,
          status: '已发布',
          approvalStatus: doc.needApproval === '是' ? '审批中' : '无需审批',
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
        });
      }
      if (doc.requiredSteps?.includes('资质审查') && !prev.quaReviews.some(q => q.accessNo === doc.accessNo)) {
        prev.quaReviews.unshift({
          id: `AMQ-${Date.now()}`,
          reviewNo: nextDocNo('AMQ', prev.quaReviews.map(q => q.reviewNo)),
          title: `${doc.title} · 资质审查子单`,
          status: '待回复',
          supplierEls: doc.supplierEls,
          supplierName: doc.supplierName,
          purchaseOrg: doc.purchaseOrg,
          strategyNo: doc.strategyNo,
          strategyTitle: '策略驱动自动派发',
          categoryCode: doc.categoryCodes?.split(',')[0] || '3C01',
          categoryName: doc.categoryNames?.split(',')[0] || '电子元器件',
          templateName: '电子元器件标准资质模板',
          templateCode: 'TC2026032209',
          accessNo: doc.accessNo,
          opinion: '请按准入要求上传体系认证与环保报告',
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
          files: [],
        });
      }
      if (doc.requiredSteps?.includes('样品检测') && !prev.sampleAccesses.some(y => y.supplierEls === doc.supplierEls && y.status === '未回复')) {
        const mat = prev.materials.find(m => m.category.startsWith((doc.categoryCodes || '').split(',')[0])) || prev.materials[0];
        prev.sampleAccesses.unshift({
          id: `YP-${Date.now()}`,
          sampleNo: nextDocNo('YP', prev.sampleAccesses.map(y => y.sampleNo), 5),
          supplierEls: doc.supplierEls,
          supplierName: doc.supplierName,
          materialCode: mat.code,
          materialName: `${mat.name}(准入封样测试件)`,
          status: '未回复',
          reqQty: 30,
          reportFile: '',
          carrier: '',
          trackingNo: '',
          lotNo: '',
          createdBy: actor,
          createdDate: NOW_STR(),
          remark: `由准入单 ${doc.accessNo} 自动下发打样送检任务`,
        });
      }
      pushMessage(prev, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: doc.supplierEls,
        title: `【新准入任务】${doc.accessNo} ${doc.title}`,
        content: `已派发必经环节：${doc.requiredSteps}，请及时前往【资质准入】【样品准入】办理。`,
        bizType: '供应商准入',
        actionType: '发布准入任务',
        route: 'supQuaAccess',
        docNo: doc.accessNo,
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/supplierAccess/publish',
        content: `发布供应商准入单 ${doc.accessNo}，自动派发 AMQ/YP 子单`,
        docNo: doc.accessNo,
        actionType: '发布准入任务',
      });
      return prev;
    });

    if (targetRow.needApproval === '是') {
      dispatch({
        type: 'CREATE_BPM_TASK',
        actor,
        bizType: '供应商准入综合审批',
        bizNo: targetRow.accessNo,
        route: 'supplierAccess',
        theme: `${targetRow.supplierName}（${targetRow.categoryCodes}_${targetRow.categoryNames}）准入审批`,
      });
    }
    ctx?.notify?.(`准入单 ${targetRow.accessNo} 已发布！已自动派发【资质审查(AMQ)】【样品准入(YP)】并推送待办`);
    clearRouteDoc();
  };

  if (detail) {
    const d = detail.data;
    const editable = detail.mode !== 'view' && d.status === '新建';
    const linkedAmq = state.quaReviews.filter(q => q.accessNo === d.accessNo || q.supplierEls === d.supplierEls);
    const linkedYp = state.sampleAccesses.filter(y => y.supplierEls === d.supplierEls);
    const linkedFi = (state.fieldInspections || []).filter(f => f.accessNo === d.accessNo || f.supplierEls === d.supplierEls);

    const patch = (k, v) => {
      setDetail(old => {
        const nx = { ...old.data, [k]: v };
        if (k === 'supplierEls') {
          const sup = state.suppliers.find(s => s.elsAccount === v);
          if (sup) nx.supplierName = sup.name;
        }
        if (k === 'categoryCodes') {
          const cat = state.matCategories.find(c => c.code === v);
          if (cat) nx.categoryNames = cat.name;
          const matchedSt = state.accessStrategies.find(
            s => s.status === '已发布' && s.strategyType === nx.accessType && s.categoryCodes.includes(v)
          ) || state.accessStrategies.find(s => s.status === '已发布');
          if (matchedSt) {
            nx.strategyNo = matchedSt.strategyNo;
            nx.requiredSteps = matchedSt.requiredSteps;
            nx.needApproval = matchedSt.needApproval;
          }
        }
        return { ...old, data: nx, dirty: true };
      });
    };

    return (
      <QqtDetailShell
        title={detail.mode === 'create' ? '新建供应商准入申请单' : `供应商准入详情 · ${d.accessNo}`}
        subtitle={`${d.accessType} · ${d.supplierName}`}
        copyValue={d.accessNo}
        status={d.status}
        dirty={editable && detail.dirty}
        onDirtyChange={ctx?.setDirty}
        onBack={clearRouteDoc}
        actions={[
          detail.mode === 'view' && d.status === '新建' && {
            label: '编 辑',
            icon: Pencil,
            onClick: () => setDetail(old => ({ ...old, mode: 'edit' })),
          },
          editable && {
            label: '保存草稿',
            onClick: () => {
              commit(prev => {
                if (detail.mode === 'create') {
                  prev.supplierAccesses.unshift({ ...d, id: `AMSM-${Date.now()}`, createdBy: actor, createdDate: NOW_STR(), updatedBy: actor, updatedDate: NOW_STR() });
                } else {
                  const idx = prev.supplierAccesses.findIndex(x => x.id === d.id);
                  if (idx >= 0) prev.supplierAccesses[idx] = { ...d, updatedBy: actor, updatedDate: NOW_STR() };
                }
                (d.attachments || []).forEach(att =>
                  syncAttachmentToGlobal(prev, att, { docNo: d.accessNo, bizType: '供应商准入附件', supplierEls: d.supplierEls })
                );
                return prev;
              });
              ctx?.notify?.(`已保存准入申请单 ${d.accessNo}`);
              clearRouteDoc();
            },
          },
          (editable || d.status === '新建') && {
            label: '发布准入任务',
            tone: 'primary',
            icon: Send,
            onClick: () => publishAccess(d),
          },
          d.status === '已发布' && d.approvalStatus !== '审批通过' && {
            label: '综合审批通过(回写准入品类)',
            tone: 'primary',
            icon: CheckCircle2,
            onClick: () => {
              try {
                dispatch({ type: 'APPROVE_SUPPLIER_ACCESS', id: d.id, actor });
                ctx?.notify?.(`准入单 ${d.accessNo} 全环节校验通过并完成终审！已自动晋升合格供应商并回写准入品类【${d.categoryCodes}_${d.categoryNames}】`);
                clearRouteDoc();
              } catch (err) {
                ctx?.notify?.(err.message || '准入综合审批校验未通过', 'error');
              }
            },
          },
          d.status === '已发布' && {
            label: '查看流程',
            onClick: () => openBpmForAccess(d),
          },
        ]}
      >
        <QqtTabs
          active={detail.tab}
          onChange={t => setDetail(old => ({ ...old, tab: t }))}
          tabs={[
            { key: 'base', label: '基本信息 & 评分检查单' },
            { key: 'steps', label: '准入环节执行明细 (AMQ/YP/FI)', badge: linkedAmq.length + linkedYp.length + linkedFi.length },
            { key: 'files', label: '立项与条例附件', badge: d.attachments?.length || 0 },
          ]}
        />

        <div className="p-3.5 space-y-3">
          {detail.tab === 'base' && (
            <>
              <QqtFormGrid
                editable={editable}
                values={d}
                onElsClick={ctx?.onElsClick}
                onChange={patch}
                fields={[
                  { key: 'accessNo', label: '准入编号', readOnly: true },
                  { key: 'title', label: '准入标题', required: true },
                  { key: 'accessType', label: '准入类型', required: true, type: 'select', options: ['新增供应商', '新增物料分类'] },
                  {
                    key: 'supplierEls',
                    label: '供应商ELS账号',
                    required: true,
                    isEls: true,
                    type: 'select',
                    options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}(${s.stage})` })),
                  },
                  { key: 'supplierName', label: '供应商名称', readOnly: true },
                  { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: orgOpts.purchaseOrgs },
                  {
                    key: 'categoryCodes',
                    label: '准入物料分类',
                    required: true,
                    type: 'select',
                    options: state.matCategories.filter(c => c.status === '正常').map(c => ({ value: c.code, label: `${c.code}_${c.name}` })),
                  },
                  { key: 'categoryNames', label: '物料分类名称', readOnly: true },
                  { key: 'strategyNo', label: '匹配准入策略(AMS)', readOnly: true },
                  { key: 'requiredSteps', label: '必须的准入环节', readOnly: true },
                  { key: 'owner', label: '采购负责人' },
                  { key: 'approvalStatus', label: '审批状态', readOnly: true },
                  { key: 'remark', label: '准入策略备注', type: 'textarea', span: 3 },
                ]}
              />

              <QqtAccordion title="准入检查单行信息（条例打分表 · 支持行内编辑与增删）" defaultOpen>
                <QqtEditableLineTable
                  rowKey="id"
                  editable={editable}
                  rows={d.checkItems || []}
                  addLabel="新增评分条例"
                  onAddRow={() =>
                    patch('checkItems', [
                      ...(d.checkItems || []),
                      { id: Date.now(), req: '否', qType: '手输', question: '新增现场/体系核查项', answer: '', rule: '人工评分', needFile: '否', score: 0, remark: '', maxScore: 20 },
                    ])
                  }
                  onChangeRow={(idx, key, val) =>
                    patch('checkItems', (d.checkItems || []).map((x, i) => (i === idx ? { ...x, [key]: val } : x)))
                  }
                  onDeleteRow={row => patch('checkItems', (d.checkItems || []).filter(x => x.id !== row.id))}
                  showSummary
                  summaryLabel="合计"
                  columns={[
                    { key: 'req', title: '是否必填', width: 90, align: 'center', editable: true, editType: 'select', options: ['是', '否'] },
                    { key: 'qType', title: '题目类型', width: 95, align: 'center', editable: true, editType: 'select', options: ['单选', '手输', '附件上传'] },
                    { key: 'question', title: '题目（条例描述）', width: 280, editable: true },
                    { key: 'answer', title: '输入答案', width: 185, editable: true },
                    { key: 'rule', title: '评分标准说明', width: 140, editable: true },
                    { key: 'needFile', title: '是否需附件', width: 100, align: 'center', editable: true, editType: 'select', options: ['是', '否'] },
                    { key: 'score', title: '得分', width: 88, type: 'number', editable: true, editType: 'number', min: 0, summary: 'sum' },
                    { key: 'maxScore', title: '满分', width: 80, type: 'number', editable: true, editType: 'number', min: 1, summary: 'sum' },
                    { key: 'remark', title: '备注', width: 140, editable: true },
                  ]}
                />
              </QqtAccordion>
            </>
          )}

          {detail.tab === 'steps' && (
            <div className="space-y-3">
              <div className="px-3.5 py-2.5 bg-[#f0f7ff] border border-[#91d5ff] rounded-[2px] flex items-center justify-between gap-2 flex-wrap text-[12.5px] text-[#0958d9]">
                <span>
                  策略驱动准入引擎：绑定策略 <strong>{d.strategyNo}</strong>，必须闭环环节：【{d.requiredSteps}】。所有必经环节全部通过后方可点击「综合审批通过」。
                </span>
                {d.requiredSteps?.includes('现场考察') && (
                  <QqtButton
                    tone="primary"
                    icon={ClipboardCheck}
                    onClick={() => {
                      const exist = linkedFi[0];
                      setFiModal({
                        accessNo: d.accessNo,
                        supplierEls: d.supplierEls,
                        supplierName: d.supplierName,
                        score: exist?.score ?? 88,
                        result: exist?.status || '审查通过',
                        inspector: exist?.inspector || 'zhangwei_张伟(SQE)',
                        checkDate: exist?.checkDate || TODAY,
                        remark: exist?.remark || '现场查验SMT产线ESD接地、MSL防潮柜与IQC检验室，综合表现达标。',
                      });
                    }}
                  >
                    {linkedFi.length ? '编辑现场考察(FI)评分' : '+ 录入现场考察(FI)评分'}
                  </QqtButton>
                )}
              </div>

              <div className="qqt-table-wrap">
                <table className="qqt-table">
                  <thead>
                    <tr>
                      <th className="w-14 text-center">序号</th>
                      <th>准入环节类型</th>
                      <th>关联子单据号 (点击操作)</th>
                      <th>当前执行状态</th>
                      <th>责任部门/处理人</th>
                      <th>审核结论与回传摘要</th>
                      <th className="w-32 text-center">环节操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linkedAmq.map((amq, idx) => (
                      <tr key={amq.id}>
                        <td className="text-center">{idx + 1}</td>
                        <td className="font-medium">资质审查 (AMQ)</td>
                        <td>
                          <button type="button" onClick={() => ctx?.navigate?.('quaReview', amq.id)} className="qqt-link font-mono font-semibold">
                            {amq.reviewNo} <ArrowUpRight size={13} />
                          </button>
                        </td>
                        <td><QqtStatusBadge value={amq.status} /></td>
                        <td>{amq.updatedBy || 'SQE品质岗'}</td>
                        <td className="!whitespace-normal">{amq.opinion || `已归档附件 ${amq.files?.length || 0} 份`}</td>
                        <td className="text-center">
                          <button type="button" onClick={() => ctx?.navigate?.('quaReview', amq.id)} className="qqt-link">
                            去审查
                          </button>
                        </td>
                      </tr>
                    ))}

                    {linkedYp.map((yp, idx) => (
                      <tr key={yp.id}>
                        <td className="text-center">{linkedAmq.length + idx + 1}</td>
                        <td className="font-medium">样品准入检测 (YP)</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => setYpModal({ yp, labScore: yp.labScore ?? 92, opinion: yp.reviewOpinion || '' })}
                            className="qqt-link font-mono font-semibold"
                          >
                            {yp.sampleNo} <Eye size={13} />
                          </button>
                        </td>
                        <td><QqtStatusBadge value={yp.status} /></td>
                        <td>{yp.reviewedBy || yp.createdBy}</td>
                        <td className="!whitespace-normal">
                          {yp.materialCode} ({yp.reqQty}件) · {yp.trackingNo ? `单号 ${yp.trackingNo} · ` : ''}
                          {yp.reviewOpinion || yp.reportFile || yp.remark}
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => setYpModal({ yp, labScore: yp.labScore ?? 92, opinion: yp.reviewOpinion || '' })}
                            className="qqt-link"
                          >
                            {yp.status === '已回复' ? '实验室评审' : '查看详情'}
                          </button>
                        </td>
                      </tr>
                    ))}

                    {linkedFi.map((fi, idx) => (
                      <tr key={fi.id}>
                        <td className="text-center">{linkedAmq.length + linkedYp.length + idx + 1}</td>
                        <td className="font-medium">现场考察验厂 (FI)</td>
                        <td className="font-mono font-semibold text-[#0958d9]">{fi.fiNo}</td>
                        <td><QqtStatusBadge value={fi.status} /></td>
                        <td>{fi.inspector}</td>
                        <td className="!whitespace-normal">
                          得分 <strong>{fi.score}</strong> 分 · {fi.checkDate} · {fi.remark}
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setFiModal({
                                accessNo: d.accessNo,
                                supplierEls: d.supplierEls,
                                supplierName: d.supplierName,
                                score: fi.score,
                                result: fi.status,
                                inspector: fi.inspector,
                                checkDate: fi.checkDate,
                                remark: fi.remark,
                              })
                            }
                            className="qqt-link"
                          >
                            修改评分
                          </button>
                        </td>
                      </tr>
                    ))}

                    {d.requiredSteps?.includes('现场考察') && linkedFi.length === 0 && (
                      <tr>
                        <td className="text-center">{linkedAmq.length + linkedYp.length + 1}</td>
                        <td className="font-medium">现场考察验厂 (FI)</td>
                        <td className="text-[#8c8c8c]">待建档</td>
                        <td><QqtStatusBadge value="待录入" /></td>
                        <td>SQE验厂小组</td>
                        <td className="text-[#d48806]">尚未录入真实现场考察得分与报告，请点击右上方按钮录入</td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setFiModal({
                                accessNo: d.accessNo,
                                supplierEls: d.supplierEls,
                                supplierName: d.supplierName,
                                score: 88,
                                result: '审查通过',
                                inspector: 'zhangwei_张伟(SQE)',
                                checkDate: TODAY,
                                remark: '产线制程与实验室体系审核合格。',
                              })
                            }
                            className="qqt-link"
                          >
                            立即录入
                          </button>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detail.tab === 'files' && (
            <QqtAttachmentPanel
              files={d.attachments || []}
              editable={editable}
              docNo={d.accessNo}
              bizType="供应商准入附件"
              defaultFileType="准入立项PDF"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => patch('attachments', [...(d.attachments || []), entry])}
              onDelete={item => patch('attachments', (d.attachments || []).filter(a => (a.id || a.name) !== (item.id || item.name)))}
            />
          )}
        </div>

        {/* 买方样品准入评审弹窗 */}
        {ypModal && (
          <QqtDialog
            open
            title={`样品准入检测单详情与实验室评审 · ${ypModal.yp.sampleNo}`}
            width={720}
            onClose={() => setYpModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setYpModal(null)}>关 闭</QqtButton>
                {ypModal.yp.status === '已回复' && (
                  <>
                    <QqtButton
                      tone="danger"
                      onClick={() => {
                        dispatch({
                          type: 'REVIEW_SAMPLE_ACCESS',
                          id: ypModal.yp.id,
                          pass: false,
                          labScore: ypModal.labScore,
                          opinion: ypModal.opinion || '样品可靠性测试未达标，请整改后重新送样',
                          actor,
                        });
                        ctx?.notify?.(`样品单 ${ypModal.yp.sampleNo} 已驳回并通知供应商重新送样`, 'warn');
                        setYpModal(null);
                      }}
                    >
                      驳回重送样
                    </QqtButton>
                    <QqtButton
                      tone="primary"
                      onClick={() => {
                        dispatch({
                          type: 'REVIEW_SAMPLE_ACCESS',
                          id: ypModal.yp.id,
                          pass: true,
                          labScore: ypModal.labScore,
                          opinion: ypModal.opinion || '实验室电性能、温升及RoHS复测全部通过',
                          actor,
                        });
                        ctx?.notify?.(`样品单 ${ypModal.yp.sampleNo} 已评审通过！`);
                        setYpModal(null);
                      }}
                    >
                      实验室评审通过
                    </QqtButton>
                  </>
                )}
              </>
            }
          >
            <div className="space-y-3">
              <QqtFormGrid
                editable={false}
                values={ypModal.yp}
                fields={[
                  { key: 'sampleNo', label: '样品单号' },
                  { key: 'status', label: '单据状态' },
                  { key: 'supplierName', label: '送样供应商' },
                  { key: 'materialCode', label: '打样物料编码' },
                  { key: 'materialName', label: '打样物料名称' },
                  { key: 'reqQty', label: '要求送样数' },
                  { key: 'carrier', label: '物流承运商' },
                  { key: 'trackingNo', label: '快递单号' },
                  { key: 'lotNo', label: '样品生产批次' },
                  {
                    key: 'reportFile',
                    label: '供方自检报告',
                    span: 3,
                    onClick: (_, val) => val && ctx?.openPreview?.({ file: { name: val, fileType: '供方自检报告', docNo: ypModal.yp.sampleNo } }),
                  },
                  { key: 'remark', label: '送样与测试备注', span: 3 },
                ]}
              />
              {ypModal.yp.status === '已回复' && (
                <div className="p-3 bg-[#f0f7ff] border border-[#bae0ff] rounded space-y-2.5">
                  <div className="font-semibold text-[12.5px] text-[#0958d9]">买方 SQE / 实验室样品评审录入</div>
                  <div className="grid grid-cols-3 gap-3 items-center">
                    <div>
                      <div className="text-[12px] text-[#595959] mb-1">实验室测试评分(0-100)：</div>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={ypModal.labScore}
                        onChange={e => setYpModal(old => ({ ...old, labScore: Number(e.target.value) }))}
                        className="qqt-input w-full"
                      />
                    </div>
                    <div className="col-span-2">
                      <div className="text-[12px] text-[#595959] mb-1">实验室评审意见：</div>
                      <input
                        type="text"
                        value={ypModal.opinion}
                        onChange={e => setYpModal(old => ({ ...old, opinion: e.target.value }))}
                        placeholder="请输入电性能/温升/安规复测结论..."
                        className="qqt-input w-full"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </QqtDialog>
        )}

        {/* 现场考察 FI 录入弹窗 */}
        {fiModal && (
          <QqtDialog
            open
            title={`现场考察验厂 (FI) 评分录入 · ${fiModal.accessNo}`}
            width={740}
            onClose={() => setFiModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setFiModal(null)}>取 消</QqtButton>
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    dispatch({
                      type: 'SAVE_FIELD_INSPECTION',
                      ...fiModal,
                      actor,
                    });
                    ctx?.notify?.(`现场考察单已保存（得分 ${fiModal.score}，结论：${fiModal.result}）`);
                    setFiModal(null);
                  }}
                >
                  保存现场考察结果
                </QqtButton>
              </>
            }
          >
            <QqtFormGrid
              editable
              values={fiModal}
              onChange={(k, v) =>
                setFiModal(old => {
                  const nx = { ...old, [k]: v };
                  if (k === 'score') nx.result = Number(v) >= 80 ? '审查通过' : '审查拒绝';
                  return nx;
                })
              }
              fields={[
                { key: 'accessNo', label: '关联准入单', readOnly: true },
                { key: 'supplierName', label: '受审供应商', readOnly: true },
                { key: 'checkDate', label: '验厂日期', type: 'date', required: true },
                { key: 'inspector', label: '主审SQE/专家', required: true },
                { key: 'score', label: '综合验厂得分(≥80通过)', type: 'number', required: true },
                { key: 'result', label: '验厂结论', type: 'select', options: ['审查通过', '审查拒绝'] },
                { key: 'remark', label: '现场审核摘要与改善项', type: 'textarea', span: 3 },
              ]}
            />
          </QqtDialog>
        )}
      </QqtDetailShell>
    );
  }

  const columns = [
    { key: 'accessNo', title: '准入编号', width: 155, fixed: 'left', onClick: row => openDetail('view', row) },
    { key: 'status', title: '准入状态', width: 96, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'title', title: '准入标题', width: 245 },
    { key: 'accessType', title: '准入类型', width: 118, align: 'center' },
    { key: 'supplierEls', title: '供应商ELS账号', width: 124, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 205 },
    { key: 'purchaseOrg', title: '采购组织', width: 185 },
    { key: 'categoryCodes', title: '物料分类编码', width: 122 },
    { key: 'categoryNames', title: '物料分类名称', width: 205 },
    { key: 'strategyNo', title: '准入策略编号(AMS)', width: 155, onClick: r => r.strategyNo && ctx?.navigate?.('accessStrategy', r.strategyNo) },
    { key: 'requiredSteps', title: '必须的准入环节', width: 185 },
    { key: 'remark', title: '准入策略备注', width: 195 },
    { key: 'owner', title: '采购负责人', width: 136 },
    { key: 'needApproval', title: '审批策略', width: 90, align: 'center' },
    { key: 'approvalStatus', title: '审批状态', width: 105, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'createdBy', title: '创建人', width: 136 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 136 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
  ];

  return (
    <StandardListPage
      tableCode="SupplierAccessMgmtList"
      caption="供应商准入申请列表"
      rows={state.supplierAccesses}
      onElsClick={ctx?.onElsClick}
      statusField="status"
      statusTabs={[
        { key: 'ALL', label: '全部' },
        { key: '新建', label: '新建' },
        { key: '已发布', label: '已发布' },
      ]}
      queryFields={[
        { key: 'kw', label: '关键字', placeholder: '准入编号/准入标题/供应商', keys: ['accessNo', 'title', 'supplierName', 'supplierEls'] },
      ]}
      toolbarActions={({ exportCsv }) => [
        { label: '+ 新增', tone: 'primary', onClick: () => openDetail('create') },
        { label: '更多', dropdownItems: [{ label: '导出准入台账', onClick: () => exportCsv('供应商准入台账') }] },
      ]}
      columns={columns}
      actionWidth={204}
      rowActions={row => {
        const isNew = row.status === '新建';
        return [
          { label: '查看', onClick: () => openDetail('view', row) },
          {
            label: '编辑',
            disabled: !isNew,
            reason: !isNew ? '已发布准入单不可编辑' : undefined,
            onClick: () => openDetail('edit', row),
          },
          {
            label: '复制',
            onClick: () =>
              openDetail('create', {
                ...row,
                id: undefined,
                accessNo: nextDocNo('AMSM', state.supplierAccesses.map(a => a.accessNo)),
                status: '新建',
                approvalStatus: '未审批',
                title: `${row.title}(复制)`,
              }),
          },
          {
            label: '更多',
            items: isNew
              ? [
                  { label: '发布', onClick: () => publishAccess(row) },
                  {
                    label: '删除',
                    danger: true,
                    onClick: () => {
                      commit(prev => {
                        prev.supplierAccesses = prev.supplierAccesses.filter(x => x.id !== row.id);
                        return prev;
                      });
                      ctx?.notify?.(`已删除草稿准入单 ${row.accessNo}`);
                    },
                  },
                ]
              : [
                  { label: '查看流程', onClick: () => openBpmForAccess(row) },
                ],
          },
        ];
      }}
    />
  );
}

/* ============================================================================
 * 6. 供应商发现 (supplierDiscovery)
 * ========================================================================== */
const DISCOVERY_POOL = [
  { id: 'DISC-1', elsAccount: '31095108', name: '东莞安洁散热新材料股份有限公司', industry: '导热石墨片与VC均热板', city: '广东省东莞市', regCapital: '15,000万人民币', certTags: 'ISO9001 / IATF16949 / UL94-V0', contactName: '林志远', mobile: '13829105108', email: 'linzy@anjie-thermal.com' },
  { id: 'DISC-2', elsAccount: '31096219', name: '珠海博杰智能ATE自动化设备有限公司', industry: '3C快充ICT/FCT测试治具', city: '广东省珠海市', regCapital: '13,900万人民币', certTags: '国家级专精特新小巨人 / ISO9001', contactName: '唐伟铭', mobile: '13926906219', email: 'tangwm@bojay-ate.com' },
  { id: 'DISC-3', elsAccount: '31097325', name: '深圳顺络精密电感元件有限公司', industry: '一体成型功率电感与共模滤波', city: '广东省深圳市', regCapital: '80,600万人民币', certTags: 'AEC-Q200车规认证 / Sony GP绿色伙伴', contactName: '袁敏', mobile: '13715107325', email: 'yuanm@sunlord-3c.com' },
];

export function SupplierDiscoveryPage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const actor = getActor(ctx, 'chenyaping_陈雅萍');

  return (
    <StandardListPage
      tableCode="SupplierDiscoveryPool"
      caption="企企通全网3C供应链寻源发现库"
      rows={DISCOVERY_POOL}
      onElsClick={ctx?.onElsClick}
      queryFields={[{ key: 'kw', label: '全网企业检索', placeholder: '输入公司名称/主营品类/ELS号', keys: ['name', 'industry', 'elsAccount', 'certTags'] }]}
      columns={[
        { key: 'elsAccount', title: '平台ELS账号', width: 126 },
        { key: 'name', title: '企业名称', width: 245 },
        { key: 'industry', title: '主营3C细分品类', width: 205 },
        { key: 'city', title: '所在地', width: 135 },
        { key: 'regCapital', title: '注册资本', width: 135 },
        { key: 'certTags', title: '已认证资质标签', width: 255 },
        { key: 'contactName', title: '公开商务接口人', width: 130 },
      ]}
      actionWidth={210}
      rowActions={row => {
        const alreadyIn = state.suppliers.some(s => s.name === row.name || s.elsAccount === row.elsAccount);
        return [
          {
            label: alreadyIn ? '已入库' : '转潜在供应商',
            disabled: alreadyIn,
            onClick: () => {
              const created = dispatch({
                type: 'REPLACE_REGISTER_SUPPLIER',
                actor,
                sourceWay: '寻源发现转入',
                form: {
                  typeCode: 'TC2026011001',
                  typeName: '原厂制造商',
                  typeVersion: '1',
                  companyName: row.name,
                  contactName: row.contactName,
                  mobile: row.mobile,
                  email: row.email,
                  stage: '潜在供应商',
                  nonAIC: '否',
                  collabMode: 'SRM协同',
                  industry: row.industry,
                  regCapital: row.regCapital,
                },
              });
              ctx?.notify?.(`已将【${row.name}】转入本企业【潜在供应商】库（ELS: ${created?.elsAccount}）`);
            },
          },
          {
            label: '在线沟通',
            onClick: () => ctx?.openImChat?.({ company: row.name, name: row.contactName, id: `IM-${row.elsAccount}` }),
          },
        ];
      }}
    />
  );
}
