import { useMemo, useState } from 'react';
import {
  Check, ChevronDown, ChevronRight, KeyRound, Plus, Save, Settings2, Shield, Trash2,
} from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtCheckbox, QqtDialog, QqtDrawer, QqtEmpty, QqtSelect, QqtSwitch } from '../../components/Primitives';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { BUYER_MENUS, SUPPLIER_MENUS } from '../../data/menus';
import { appendAuditLog, getActor, NOW_STR, TODAY, useSrmStore } from '../../store/srmStore';

const ALL_ACTION_BTNS = [
  '新增单据', '修改草稿', '删除草稿', '发布供应商', '导出Excel',
  '获取ERP数据', '推送到ERP', '冲销凭证', '确认对账', '确认发票',
];

const DATA_RULE_FIELDS = [
  'purchase_org_code(采购组织)',
  'company_code(公司代码)',
  'purchase_group_code(采购组)',
  'factory_code(工厂编码)',
  'supplier_group(供应商分组)',
];

const DATA_RULE_OPS = ['=', 'IN', '!=', 'LIKE'];

const DEFAULT_DATA_RULES = [
  { id: 'DR-DEF-1', conn: 'AND', leftParen: '(', field: 'purchase_org_code(采购组织)', op: 'IN', value: 'C01, C02', rightParen: ')' },
  { id: 'DR-DEF-2', conn: 'AND', leftParen: '(', field: 'company_code(公司代码)', op: '=', value: 'G01', rightParen: ')' },
];

const DEFAULT_CODE_RULES = [
  { id: 'CR-01', bizObject: '采购订单', prefix: 'PO', dateFormat: 'YYYYMMDD', seqDigits: 4, resetCycle: '按日重置', sample: 'PO202612030001', enabled: true },
  { id: 'CR-02', bizObject: '采购库存对账单', prefix: 'PR', dateFormat: 'YYYYMMDD', seqDigits: 4, resetCycle: '按日重置', sample: 'PR202612030001', enabled: true },
  { id: 'CR-03', bizObject: '销售库存对账单', prefix: 'SR', dateFormat: 'YYYYMMDD', seqDigits: 4, resetCycle: '按日重置', sample: 'SR202612030001', enabled: true },
  { id: 'CR-04', bizObject: '付款申请单', prefix: 'PA', dateFormat: 'YYYYMMDD', seqDigits: 4, resetCycle: '按日重置', sample: 'PA202612030001', enabled: true },
  { id: 'CR-05', bizObject: '绩效考评单 / 绩效报告', prefix: 'PT', dateFormat: 'YYYYMMDD', seqDigits: 2, resetCycle: '按月重置', sample: 'PT2026120301', enabled: true },
  { id: 'CR-06', bizObject: '支持工单', prefix: 'WO', dateFormat: 'YYYYMMDD', seqDigits: 6, resetCycle: '按日重置', sample: 'WO20261203000001', enabled: true },
];

const DEFAULT_BIZ_PARAMS = [
  { id: 'BP-01', group: '财务协同', paramKey: 'recon.invoice.tolerance', label: '发票价税尾差容差(元)', value: '0.05', desc: '供方提交专票总额与应开票金额允许的最大尾差阈值' },
  { id: 'BP-02', group: '财务协同', paramKey: 'payment.require.invoiceConfirmed', label: '月结款强制校验发票已确认', value: 'true', desc: '开启后仅【发票已确认】且有未付余额的对账单允许生成月结付款申请' },
  { id: 'BP-03', group: '财务协同', paramKey: 'deduct.default.needApproval', label: '扣款单默认开启BPM内部审批', value: 'false', desc: '开启后新增采购扣款单发布前须先经审批中心核准' },
  { id: 'BP-04', group: '绩效管理', paramKey: 'perf.bg.roundMode', label: '绩效报告(BG)得分取整策略', value: '四舍五入取整', desc: 'PT考评明细保留1位小数，1对N拆单生成BG时自动取整' },
  { id: 'BP-05', group: '审批与安全', paramKey: 'bpm.allow.withdrawRunning', label: '允许撤回未结束审批流程', value: 'true', desc: '已办列表中仍处于【流转中】的单据允许原审批人撤回重审' },
];

/* ---- 4级递归菜单树工具 ---- */
function collectLeafKeys(nodes) {
  const out = [];
  const walk = list => {
    (list || []).forEach(n => {
      if (n.children?.length) walk(n.children);
      else out.push(n.key);
    });
  };
  walk(nodes);
  return out;
}

function collectNodeLeaves(node) {
  if (!node?.children?.length) return [node.key];
  return collectLeafKeys(node.children);
}

function resolveInitialMenusForAccount(state, acc, menuTree) {
  const allLeaves = collectLeafKeys(menuTree);
  const stored = state.accountPerms?.[acc.id]?.menus;
  if (Array.isArray(stored)) {
    return stored.includes('all') ? allLeaves : stored;
  }
  const roleObj = (state.roles || []).find(r => r.roleCode === acc.roleCode);
  if (roleObj?.menuKeys?.includes('all') || acc.isAdmin === '是') return allLeaves;
  if (Array.isArray(roleObj?.menuKeys) && roleObj.menuKeys.length) return [...roleObj.menuKeys];
  return ['home'];
}

function resolveInitialActionsForAccount(state, acc) {
  const stored = state.accountPerms?.[acc.id]?.actions;
  if (Array.isArray(stored)) return [...stored];
  return acc.isAdmin === '是' ? [...ALL_ACTION_BTNS] : ['新增单据', '修改草稿', '导出Excel'];
}

function resolveInitialDataRulesForAccount(state, acc) {
  const stored = state.accountPerms?.[acc.id]?.dataRules;
  if (Array.isArray(stored)) return stored.map(r => ({ ...r }));
  return DEFAULT_DATA_RULES.map(r => ({ ...r }));
}

function buildCodeRuleSample({ prefix, dateFormat, seqDigits }) {
  const cleanPrefix = String(prefix || 'DOC').trim().split('/')[0].trim() || 'DOC';
  const ymd = TODAY.replaceAll('-', '');
  const datePart =
    dateFormat === 'YYYYMMDD'
      ? ymd
      : dateFormat === 'YYYYMM'
      ? ymd.slice(0, 6)
      : dateFormat === 'YYMMDD'
      ? ymd.slice(2)
      : '';
  const digits = Math.max(2, Math.min(8, Number(seqDigits) || 4));
  const seqPart = '1'.padStart(digits, '0');
  return `${cleanPrefix}${datePart}${seqPart}`;
}

/* ---- 通用 4 级递归菜单权限树组件 ---- */
function MenuPermTree({ tree, checkedKeys, onChange }) {
  const allLeaves = useMemo(() => collectLeafKeys(tree), [tree]);
  const [expandedMap, setExpandedMap] = useState(() => {
    const init = {};
    (tree || []).forEach(n => {
      if (n.children?.length) init[n.key] = true;
    });
    return init;
  });

  const checkedSet = useMemo(() => new Set(checkedKeys || []), [checkedKeys]);

  const toggleNode = node => {
    const leaves = collectNodeLeaves(node);
    const allSelected = leaves.every(k => checkedSet.has(k));
    const next = new Set(checkedSet);
    if (allSelected) {
      leaves.forEach(k => next.delete(k));
    } else {
      leaves.forEach(k => next.add(k));
    }
    onChange(Array.from(next));
  };

  const renderNodes = (nodes, depth = 0) =>
    (nodes || []).map(node => {
      const hasChildren = Boolean(node.children?.length);
      const leaves = collectNodeLeaves(node);
      const selectedCount = leaves.filter(k => checkedSet.has(k)).length;
      const isChecked = leaves.length > 0 && selectedCount === leaves.length;
      const isMixed = selectedCount > 0 && selectedCount < leaves.length;
      const isOpen = expandedMap[node.key] ?? depth < 2;

      return (
        <div key={node.key} style={{ marginLeft: depth > 0 ? 18 : 0 }} className="my-0.5">
          <div className="flex items-center gap-1.5 py-1 px-1.5 rounded hover:bg-[#f5f9ff]">
            {hasChildren ? (
              <button
                type="button"
                aria-label={isOpen ? `折叠 ${node.label}` : `展开 ${node.label}`}
                onClick={() => setExpandedMap(old => ({ ...old, [node.key]: !isOpen }))}
                className="w-4 h-4 grid place-items-center border-0 bg-transparent text-[#8c8c8c] hover:text-[#262626] p-0 shrink-0"
              >
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}
            <QqtCheckbox
              label={node.label}
              checked={isChecked}
              mixed={isMixed}
              onChange={() => toggleNode(node)}
            />
            <span
              onClick={() => toggleNode(node)}
              className={`cursor-pointer select-none flex-1 truncate ${
                depth === 0 ? 'font-semibold text-[13px] text-[#262626]' : depth === 1 ? 'font-medium text-[12.5px] text-[#333]' : 'text-[12px] text-[#595959]'
              }`}
            >
              {node.label}
            </span>
            {hasChildren && (
              <span className="text-[11px] font-mono text-[#8c8c8c] shrink-0">
                {selectedCount}/{leaves.length}
              </span>
            )}
          </div>
          {hasChildren && isOpen && (
            <div className="border-l border-dashed border-[#e8e8e8] ml-2 pl-1">
              {renderNodes(node.children, depth + 1)}
            </div>
          )}
        </div>
      );
    });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[12px] bg-[#fafafa] border border-[#e8e8e8] rounded px-2.5 py-1.5">
        <span className="text-[#595959]">
          已授权叶子菜单 <strong className="font-mono text-[var(--qqt-primary)]">{checkedKeys.length}</strong> / {allLeaves.length}
        </span>
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={() => onChange(allLeaves)} className="qqt-link text-[12px]">全选</button>
          <button type="button" onClick={() => onChange(['home'])} className="qqt-link text-[12px]">仅首页</button>
          <button type="button" onClick={() => onChange([])} className="qqt-link text-[12px]">清空</button>
        </div>
      </div>
      <div className="border border-[#e8e8e8] rounded p-2 max-h-[420px] overflow-y-auto bg-white">
        {renderNodes(tree, 0)}
      </div>
    </div>
  );
}

/* ========================= 1. 消息管理 ========================= */
export function MessageManagePage({ ctx }) {
  const { state, commit } = useSrmStore();
  const mySupEls = ctx.currentSupplier?.elsAccount;

  const isVisibleToMe = m =>
    ctx.role === 'buyer'
      ? m.receiverRole === 'buyer'
      : m.receiverRole === 'supplier' && m.supplierEls === mySupEls;

  const rows = useMemo(
    () => (state.messages || []).filter(isVisibleToMe),
    [state.messages, ctx.role, mySupEls]
  );

  const bizTypeOptions = useMemo(() => {
    const base = ['采购订单', '销售订单', '库存对账管理', '销售对账管理', '供应商信息变更', '付款申请审批', '问卷调查', '物料文档管理'];
    const dynamic = rows.map(r => r.bizType).filter(Boolean);
    return [...new Set([...base, ...dynamic])];
  }, [rows]);

  const markSingleRead = msgId => {
    commit(prev => {
      const target = (prev.messages || []).find(m => m.id === msgId);
      if (target && target.readStatus !== '已读') {
        target.readStatus = '已读';
        target.readTime = NOW_STR();
      }
      return prev;
    });
  };

  return (
    <StandardListPage
      tableCode="MessageNoticeList"
      caption="站内消息管理"
      rows={rows}
      statusField="readStatus"
      statusTabs={[
        { key: 'ALL', label: '全部消息' },
        { key: '未读', label: '未读' },
        { key: '已读', label: '已读' },
      ]}
      queryFields={[
        { key: 'kw', label: '标题/单号', placeholder: '输入消息标题、内容或单号', keys: ['title', 'content', 'docNo', 'sender'] },
        { key: 'bizType', label: '业务类型', type: 'select', options: bizTypeOptions },
        { key: 'readStatus', label: '阅读状态', type: 'select', options: ['未读', '已读'] },
      ]}
      toolbarActions={[
        {
          label: '一键阅读',
          tone: 'primary',
          icon: Check,
          disabled: !rows.some(m => m.readStatus === '未读'),
          onClick: () => {
            const now = NOW_STR();
            let marked = 0;
            commit(prev => {
              (prev.messages || []).forEach(m => {
                if (isVisibleToMe(m) && m.readStatus !== '已读') {
                  m.readStatus = '已读';
                  m.readTime = now;
                  marked += 1;
                }
              });
              return prev;
            });
            ctx.notify(`已将当前视角下 ${marked} 条未读站内消息标为已读（不影响对端未读状态）`);
          },
        },
      ]}
      columns={[
        { key: 'senderEls', title: '发送人ELS账号', width: 125 },
        { key: 'senderSub', title: '发送人子账号', width: 110 },
        { key: 'sender', title: '发送人', width: 140 },
        {
          key: 'title',
          title: '消息标题',
          width: 320,
          onClick: r => {
            markSingleRead(r.id);
            if (r.route) ctx.navigate(r.route, r.docNo);
          },
        },
        { key: 'content', title: '消息内容', width: 260 },
        { key: 'bizType', title: '业务类型', width: 125 },
        { key: 'actionType', title: '操作类型', width: 110 },
        {
          key: 'docNo',
          title: '关联单号',
          width: 155,
          onClick: r => {
            markSingleRead(r.id);
            if (r.route) ctx.navigate(r.route, r.docNo);
          },
        },
        { key: 'sendTime', title: '发送时间', width: 160 },
        { key: 'readStatus', title: '阅读状态', width: 90, render: v => <QqtStatusBadge value={v} /> },
        { key: 'readTime', title: '阅读时间', width: 160 },
      ]}
      actionWidth={165}
      rowActions={row => [
        {
          label: '查看单据',
          onClick: () => {
            markSingleRead(row.id);
            if (row.route) ctx.navigate(row.route, row.docNo);
          },
        },
        ...(row.readStatus === '未读'
          ? [{ label: '标为已读', onClick: () => { markSingleRead(row.id); ctx.notify('消息已标为已读'); } }]
          : []),
      ]}
    />
  );
}

/* ========================= 2. IM消息记录 ========================= */
export function ImRecordsPage({ ctx }) {
  const { state } = useSrmStore();
  const imGroups = state.imGroups || [];

  const bizTypeOptions = useMemo(() => {
    const base = ['询价管理', '采购订单', '库存对账', '合同管理', '质量协同', '在线协同'];
    const dynamic = imGroups.map(g => g.bizType).filter(Boolean);
    return [...new Set([...base, ...dynamic])];
  }, [imGroups]);

  return (
    <StandardListPage
      tableCode="ImChatGroupList"
      caption="IM消息记录"
      hideAdvanced
      rows={imGroups}
      queryFields={[
        { key: 'name', label: '群组/单号', placeholder: '请输入群组名称、单号或群主', keys: ['name', 'bizNo', 'owner', 'lastMsg'] },
        { key: 'bizType', label: 'IM群聊单据类型', type: 'select', options: bizTypeOptions },
      ]}
      columns={[
        { key: 'groupId', title: '群组ID', width: 145 },
        { key: 'bizType', title: 'IM单据类型', width: 120, render: v => <QqtStatusBadge value={v || '在线协同'} tone="info" /> },
        { key: 'name', title: '群组名称', width: 265 },
        { key: 'owner', title: '群主', width: 145 },
        { key: 'bizNo', title: '群组业务单号', width: 160 },
        { key: 'createdTime', title: '创建时间', width: 160 },
        { key: 'lastMsg', title: '最新消息内容', width: 300 },
        { key: 'lastTime', title: '最新消息时间', width: 160 },
      ]}
      rowActions={row => [
        {
          label: '打开会话',
          onClick: () =>
            ctx.openImChat({
              bizNo: row.bizNo,
              company: row.name,
              name: row.owner,
            }),
        },
      ]}
    />
  );
}

/* ========================= 3. 子账户与权限管理 ========================= */
export function AccountManagePage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const buyer = ctx.role === 'buyer';
  const menuTree = buyer ? BUYER_MENUS : SUPPLIER_MENUS;

  const sideRoles = useMemo(
    () => (state.roles || []).filter(r => r.side === ctx.role),
    [state.roles, ctx.role]
  );

  const rows = useMemo(
    () =>
      buyer
        ? (state.buyerAccounts || [])
        : (state.supplierAccounts || []).filter(a => a.supplierEls === ctx.currentSupplier?.elsAccount),
    [buyer, state.buyerAccounts, state.supplierAccounts, ctx.currentSupplier]
  );

  const [editModal, setEditModal] = useState(null);
  const [editErrors, setEditErrors] = useState({});
  const [pwdModal, setPwdModal] = useState(null); // { acc, oldPwd, newPwd, confirmPwd }
  const [pwdErrors, setPwdErrors] = useState({});
  const [permDrawer, setPermDrawer] = useState(null); // { acc, tab, checkedMenus, roleCode }
  const [actionModal, setActionModal] = useState(null); // { acc, checkedActions }
  const [dataPermModal, setDataPermModal] = useState(null); // { acc, rules }

  const openPermDrawer = acc => {
    setPermDrawer({
      acc,
      tab: 'menu',
      checkedMenus: resolveInitialMenusForAccount(state, acc, menuTree),
      roleCode: acc.roleCode || sideRoles[0]?.roleCode || '',
    });
  };

  const openActionModal = acc => {
    setActionModal({
      acc,
      checkedActions: resolveInitialActionsForAccount(state, acc),
    });
  };

  const openDataPermModal = acc => {
    setDataPermModal({
      acc,
      rules: resolveInitialDataRulesForAccount(state, acc),
    });
  };

  const handleSaveAccount = () => {
    if (!editModal) return;
    const errs = {};
    if (!editModal.name?.trim()) errs.name = '请输入姓名';
    if (!editModal.roleCode) errs.roleCode = '请选择基本角色';
    if (!editModal.validUntil) errs.validUntil = '请选择有效期';
    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      const labels = { name: '姓名', roleCode: '基本角色', validUntil: '有效期' };
      ctx.notify(`请完善必填项：${Object.keys(errs).map(k => labels[k]).join('、')}`, 'error');
      return;
    }
    setEditErrors({});
    const matchedRole = sideRoles.find(r => r.roleCode === editModal.roleCode);
    const finalRoleCode = matchedRole?.roleCode || editModal.roleCode || sideRoles[0]?.roleCode || '';
    const finalRoleName = matchedRole?.roleName || editModal.roleName || '';
    const isEdit = Boolean(editModal.id);

    commit(prev => {
      const listKey = buyer ? 'buyerAccounts' : 'supplierAccounts';
      if (!Array.isArray(prev[listKey])) prev[listKey] = [];
      const rec = {
        ...editModal,
        id: editModal.id || `ACC-${Date.now()}`,
        roleCode: finalRoleCode,
        roleName: finalRoleName,
        accountCode: `${editModal.subAccount}_${editModal.name.trim()}`,
        supplierEls: buyer ? undefined : ctx.currentSupplier?.elsAccount,
      };
      if (isEdit) {
        prev[listKey] = prev[listKey].map(a => (a.id === editModal.id ? rec : a));
      } else {
        prev[listKey].push(rec);
      }
      appendAuditLog(prev, {
        user: actor,
        method: isEdit ? 'PUT /sys/user/update' : 'POST /sys/user/create',
        content: `${isEdit ? '编辑' : '新建'}子账号 ${rec.subAccount}_${rec.name}（角色：${finalRoleCode} ${finalRoleName}）`,
        docNo: rec.subAccount,
        actionType: isEdit ? '编辑子账号' : '新建子账号',
      });
      return prev;
    });
    setEditModal(null);
    ctx.notify(`子账号信息已保存（角色：${finalRoleName}）`);
  };

  const handleSavePassword = () => {
    if (!pwdModal) return;
    const { acc, oldPwd, newPwd, confirmPwd } = pwdModal;
    const errs = {};
    if (!oldPwd.trim()) errs.oldPwd = '请输入当前旧密码';
    if (newPwd.length < 6) errs.newPwd = '新密码长度不能少于 6 位';
    else if (newPwd === oldPwd) errs.newPwd = '新密码不能与旧密码相同';
    if (newPwd !== confirmPwd) errs.confirmPwd = '两次输入的新密码不一致';
    if (Object.keys(errs).length > 0) {
      setPwdErrors(errs);
      ctx.notify(Object.values(errs)[0], 'error');
      return;
    }
    setPwdErrors({});

    commit(prev => {
      const listKey = buyer ? 'buyerAccounts' : 'supplierAccounts';
      const target = (prev[listKey] || []).find(a => a.id === acc.id);
      if (target) target.pwdUpdatedAt = NOW_STR();
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /sys/user/changePassword',
        content: `修改子账号 ${acc.subAccount}_${acc.name} 登录密码成功`,
        docNo: acc.subAccount,
        actionType: '修改密码',
      });
      return prev;
    });
    setPwdModal(null);
    ctx.notify(`子账号 ${acc.subAccount}_${acc.name} 密码修改成功，已记录安全审计日志`);
  };

  const handleSavePermDrawer = () => {
    if (!permDrawer) return;
    const { acc, checkedMenus, roleCode } = permDrawer;
    const roleObj = sideRoles.find(r => r.roleCode === roleCode);

    commit(prev => {
      if (!prev.accountPerms || typeof prev.accountPerms !== 'object') prev.accountPerms = {};
      const existing = prev.accountPerms[acc.id] || {};
      prev.accountPerms[acc.id] = {
        actions: existing.actions || resolveInitialActionsForAccount(prev, acc),
        dataRules: existing.dataRules || resolveInitialDataRulesForAccount(prev, acc),
        menus: [...checkedMenus],
      };

      if (roleObj) {
        const listKey = buyer ? 'buyerAccounts' : 'supplierAccounts';
        const target = (prev[listKey] || []).find(a => a.id === acc.id);
        if (target) {
          target.roleCode = roleObj.roleCode;
          target.roleName = roleObj.roleName;
        }
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /sys/perm/menus',
        content: `更新子账号 ${acc.subAccount}_${acc.name} 菜单权限（${checkedMenus.length} 项）及绑定角色 ${roleObj?.roleCode || roleCode}`,
        docNo: acc.subAccount,
        actionType: '配置菜单权限',
      });
      return prev;
    });
    setPermDrawer(null);
    ctx.notify(`已保存 ${acc.subAccount}_${acc.name} 的 ${checkedMenus.length} 项菜单授权与角色绑定`);
  };

  const handleSaveActions = () => {
    if (!actionModal) return;
    const { acc, checkedActions } = actionModal;
    commit(prev => {
      if (!prev.accountPerms || typeof prev.accountPerms !== 'object') prev.accountPerms = {};
      const existing = prev.accountPerms[acc.id] || {};
      prev.accountPerms[acc.id] = {
        menus: existing.menus || resolveInitialMenusForAccount(prev, acc, menuTree),
        dataRules: existing.dataRules || resolveInitialDataRulesForAccount(prev, acc),
        actions: [...checkedActions],
      };
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /sys/perm/actions',
        content: `更新子账号 ${acc.subAccount}_${acc.name} 按钮级操作权限（已授权 ${checkedActions.length} 项）`,
        docNo: acc.subAccount,
        actionType: '配置操作权限',
      });
      return prev;
    });
    setActionModal(null);
    ctx.notify(`子账号 ${acc.subAccount} 的 ${checkedActions.length} 项按钮级操作权限已保存`);
  };

  const handleSaveDataRules = () => {
    if (!dataPermModal) return;
    const { acc, rules } = dataPermModal;
    commit(prev => {
      if (!prev.accountPerms || typeof prev.accountPerms !== 'object') prev.accountPerms = {};
      const existing = prev.accountPerms[acc.id] || {};
      prev.accountPerms[acc.id] = {
        menus: existing.menus || resolveInitialMenusForAccount(prev, acc, menuTree),
        actions: existing.actions || resolveInitialActionsForAccount(prev, acc),
        dataRules: rules.map(r => ({ ...r })),
      };
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /sys/perm/dataRules',
        content: `更新子账号 ${acc.subAccount}_${acc.name} 数据行权限规则（共 ${rules.length} 条）`,
        docNo: acc.subAccount,
        actionType: '配置数据权限',
      });
      return prev;
    });
    setDataPermModal(null);
    ctx.notify(`子账号 ${acc.subAccount} 的 ${rules.length} 条数据行权限规则已持久化生效`);
  };

  return (
    <>
      <StandardListPage
        tableCode="SubAccountManageList"
        caption="子账户与权限管理"
        rows={rows}
        queryFields={[{ key: 'kw', label: '子账号/姓名/角色', placeholder: '输入姓名、手机号或角色', keys: ['subAccount', 'name', 'mobile', 'roleName', 'empNo'] }]}
        toolbarActions={({ exportCsv }) => [
          {
            label: '+ 新建子账号',
            tone: 'primary',
            onClick: () => {
              const defRole = sideRoles.find(r => r.roleCode === (buyer ? 'R02' : 'SR02')) || sideRoles[0] || { roleCode: 'R02', roleName: '寻源与订单采购岗' };
              setEditErrors({});
              setEditModal({
                subAccount: String(1000 + rows.length + 1),
                name: '',
                isAdmin: '否',
                roleCode: defRole.roleCode,
                roleName: defRole.roleName,
                mobile: '',
                email: '',
                empNo: '',
                validUntil: '2099-12-31',
              });
            },
          },
          { label: '导出子账号', onClick: () => exportCsv('强盛科技子账号列表') },
        ]}
        columns={[
          { key: 'subAccount', title: '子账号', width: 95 },
          { key: 'name', title: '姓名', width: 110 },
          { key: 'isAdmin', title: '管理员', width: 80, align: 'center', render: v => <QqtStatusBadge value={v} /> },
          { key: 'roleCode', title: '角色编码', width: 95 },
          { key: 'roleName', title: '基本角色', width: 185 },
          { key: 'mobile', title: '手机号', width: 130 },
          { key: 'email', title: '邮箱', width: 195 },
          { key: 'empNo', title: '工号', width: 105 },
          { key: 'validUntil', title: '有效期', width: 115 },
        ]}
        actionWidth={390}
        rowActions={row => [
          { label: '编辑', onClick: () => { setEditErrors({}); setEditModal({ ...row }); } },
          { label: '配置菜单', onClick: () => openPermDrawer(row) },
          { label: '操作权限', onClick: () => openActionModal(row) },
          { label: '数据权限', onClick: () => openDataPermModal(row) },
          {
            label: '更多',
            items: [
              {
                label: '修改密码',
                onClick: () => setPwdModal({ acc: row, oldPwd: '', newPwd: '', confirmPwd: '' }),
              },
              {
                label: '权限缓存刷新',
                onClick: () => ctx.notify(`子账号 ${row.subAccount}_${row.name} RBAC权限缓存已实时刷新`),
              },
              {
                label: '删除子账号',
                danger: true,
                disabled: row.isAdmin === '是',
                reason: row.isAdmin === '是' ? '主管理员账号禁止删除' : undefined,
                onClick: () => {
                  commit(prev => {
                    const listKey = buyer ? 'buyerAccounts' : 'supplierAccounts';
                    prev[listKey] = (prev[listKey] || []).filter(a => a.id !== row.id);
                    appendAuditLog(prev, {
                      user: actor,
                      method: 'DELETE /sys/user/delete',
                      content: `删除子账号 ${row.subAccount}_${row.name}`,
                      docNo: row.subAccount,
                      actionType: '删除子账号',
                    });
                    return prev;
                  });
                  ctx.notify(`子账号 ${row.subAccount} 已删除`);
                },
              },
            ],
          },
        ]}
      />

      {/* 新建 / 编辑子账号弹窗（基本角色绑定 state.roles 下拉并同步 roleCode & roleName） */}
      {editModal && (
        <QqtDialog
          open
          title={editModal.id ? `编辑子账号 · ${editModal.subAccount}` : '新增企业子账号'}
          width={760}
          onClose={() => { setEditErrors({}); setEditModal(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setEditErrors({}); setEditModal(null); }}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSaveAccount}>
                保存
              </QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={editModal}
            errors={editErrors}
            onChange={(k, v) => {
              if (editErrors[k]) setEditErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
              if (k === 'roleCode') {
                const matched = sideRoles.find(r => r.roleCode === v);
                setEditModal(old => ({ ...old, roleCode: v, roleName: matched?.roleName || old.roleName }));
              } else {
                setEditModal(old => ({ ...old, [k]: v }));
              }
            }}
            fields={[
              { key: 'subAccount', label: '子账号', readOnly: true },
              { key: 'name', label: '姓名', required: true },
              { key: 'isAdmin', label: '管理员', type: 'switch' },
              {
                key: 'roleCode',
                label: '基本角色',
                required: true,
                type: 'select',
                options: sideRoles.map(r => ({ value: r.roleCode, label: `${r.roleCode} · ${r.roleName}` })),
              },
              { key: 'mobile', label: '手机号' },
              { key: 'email', label: '邮箱' },
              { key: 'empNo', label: '工号' },
              { key: 'validUntil', label: '有效期', required: true, type: 'date' },
            ]}
          />
        </QqtDialog>
      )}

      {/* 修改密码弹窗 */}
      {pwdModal && (
        <QqtDialog
          open
          title={`修改密码 · ${pwdModal.acc.subAccount}_${pwdModal.acc.name}`}
          width={460}
          onClose={() => { setPwdErrors({}); setPwdModal(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setPwdErrors({}); setPwdModal(null); }}>取消</QqtButton>
              <QqtButton tone="primary" icon={KeyRound} onClick={handleSavePassword}>
                确认修改密码
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>当前旧密码：</span>
              <input
                type="password"
                value={pwdModal.oldPwd}
                onChange={e => {
                  if (pwdErrors.oldPwd) setPwdErrors(prev => { const next = { ...prev }; delete next.oldPwd; return next; });
                  setPwdModal(old => ({ ...old, oldPwd: e.target.value }));
                }}
                placeholder="请输入原登录密码"
                className={`qqt-input w-full ${pwdErrors.oldPwd ? '!border-[#ff4d4f]' : ''}`}
              />
              {pwdErrors.oldPwd && <div className="qqt-form-error">{pwdErrors.oldPwd}</div>}
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>新密码（不少于6位）：</span>
              <input
                type="password"
                value={pwdModal.newPwd}
                onChange={e => {
                  if (pwdErrors.newPwd) setPwdErrors(prev => { const next = { ...prev }; delete next.newPwd; return next; });
                  setPwdModal(old => ({ ...old, newPwd: e.target.value }));
                }}
                placeholder="请输入新密码"
                className={`qqt-input w-full ${pwdErrors.newPwd ? '!border-[#ff4d4f]' : ''}`}
              />
              {pwdErrors.newPwd && <div className="qqt-form-error">{pwdErrors.newPwd}</div>}
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>确认新密码：</span>
              <input
                type="password"
                value={pwdModal.confirmPwd}
                onChange={e => {
                  if (pwdErrors.confirmPwd) setPwdErrors(prev => { const next = { ...prev }; delete next.confirmPwd; return next; });
                  setPwdModal(old => ({ ...old, confirmPwd: e.target.value }));
                }}
                placeholder="请再次输入新密码"
                className={`qqt-input w-full ${pwdErrors.confirmPwd ? '!border-[#ff4d4f]' : ''}`}
              />
              {pwdErrors.confirmPwd && <div className="qqt-form-error">{pwdErrors.confirmPwd}</div>}
            </label>
          </div>
        </QqtDialog>
      )}

      {/* 4级递归菜单权限 + 角色绑定抽屉 */}
      {permDrawer && (
        <QqtDrawer
          open
          title={`权限配置 · ${permDrawer.acc.subAccount}_${permDrawer.acc.name}`}
          width={480}
          onClose={() => setPermDrawer(null)}
          footer={
            <>
              <QqtButton onClick={() => setPermDrawer(null)}>取消</QqtButton>
              <QqtButton tone="primary" icon={Save} onClick={handleSavePermDrawer}>
                保存授权
              </QqtButton>
            </>
          }
        >
          <QqtTabs
            active={permDrawer.tab}
            onChange={t => setPermDrawer(old => ({ ...old, tab: t }))}
            tabs={[
              { key: 'menu', label: '4级菜单权限树', badge: permDrawer.checkedMenus.length },
              { key: 'role', label: '基本角色绑定' },
            ]}
          />
          {permDrawer.tab === 'menu' ? (
            <div className="pt-3">
              <MenuPermTree
                tree={menuTree}
                checkedKeys={permDrawer.checkedMenus}
                onChange={nextKeys => setPermDrawer(old => ({ ...old, checkedMenus: nextKeys }))}
              />
            </div>
          ) : (
            <div className="pt-3 space-y-2.5">
              {sideRoles.map(r => {
                const selected = permDrawer.roleCode === r.roleCode;
                return (
                  <label
                    key={r.id}
                    className={`flex items-start gap-2.5 p-2.5 border rounded cursor-pointer ${
                      selected ? 'border-[var(--qqt-primary)] bg-[#f0f7ff]' : 'border-[#e8e8e8] bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="bindRole"
                      checked={selected}
                      onChange={() => setPermDrawer(old => ({ ...old, roleCode: r.roleCode }))}
                      className="mt-1"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[13px]">{r.roleCode} · {r.roleName}</div>
                      <div className="text-[11.5px] text-[#8c8c8c] mt-0.5">{r.remark || '标准角色'}</div>
                    </div>
                  </label>
                );
              })}
              <QqtButton
                onClick={() => {
                  const roleObj = sideRoles.find(r => r.roleCode === permDrawer.roleCode);
                  if (!roleObj) return;
                  const allLeaves = collectLeafKeys(menuTree);
                  const nextMenus = roleObj.menuKeys?.includes('all') ? allLeaves : [...(roleObj.menuKeys || ['home'])];
                  setPermDrawer(old => ({ ...old, checkedMenus: nextMenus, tab: 'menu' }));
                  ctx.notify(`已从角色「${roleObj.roleName}」加载默认菜单权限`);
                }}
              >
                按所选角色加载默认菜单
              </QqtButton>
            </div>
          )}
        </QqtDrawer>
      )}

      {/* 按钮级操作权限弹窗（真实受控持久化） */}
      {actionModal && (
        <QqtDialog
          open
          title={`按钮级操作权限 · ${actionModal.acc.subAccount}_${actionModal.acc.name}`}
          width={580}
          onClose={() => setActionModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setActionModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" icon={Save} onClick={handleSaveActions}>
                保存操作权限 ({actionModal.checkedActions.length})
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[12px] text-[#595959]">
              <span>已勾选 {actionModal.checkedActions.length} / {ALL_ACTION_BTNS.length} 项按钮权限</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActionModal(old => ({ ...old, checkedActions: [...ALL_ACTION_BTNS] }))}
                  className="qqt-link text-[12px]"
                >
                  全部勾选
                </button>
                <button
                  type="button"
                  onClick={() => setActionModal(old => ({ ...old, checkedActions: [] }))}
                  className="qqt-link text-[12px]"
                >
                  全部取消
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {ALL_ACTION_BTNS.map(btn => {
                const checked = actionModal.checkedActions.includes(btn);
                return (
                  <label
                    key={btn}
                    className={`flex items-center gap-2 p-2.5 border rounded cursor-pointer text-[13px] ${
                      checked ? 'border-[#91d5ff] bg-[#f0f7ff]/60' : 'border-[#e8e8e8] bg-white'
                    }`}
                  >
                    <QqtCheckbox
                      label={btn}
                      checked={checked}
                      onChange={v =>
                        setActionModal(old => ({
                          ...old,
                          checkedActions: v
                            ? [...new Set([...old.checkedActions, btn])]
                            : old.checkedActions.filter(x => x !== btn),
                        }))
                      }
                    />
                    <span>{btn}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </QqtDialog>
      )}

      {/* 数据行权限条件表弹窗（增删改条件行 + 持久化） */}
      {dataPermModal && (
        <QqtDialog
          open
          title={`数据行权限规则配置 · ${dataPermModal.acc.subAccount}_${dataPermModal.acc.name}`}
          width={860}
          onClose={() => setDataPermModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setDataPermModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" icon={Save} onClick={handleSaveDataRules}>
                保存数据规则 ({dataPermModal.rules.length}条)
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[#595959]">配置组织/公司/工厂维度的数据隔离规则，支持动态增删条件行：</span>
              <QqtButton
                tone="primary"
                icon={Plus}
                onClick={() =>
                  setDataPermModal(old => ({
                    ...old,
                    rules: [
                      ...old.rules,
                      {
                        id: `DR-${Date.now()}`,
                        conn: 'AND',
                        leftParen: '(',
                        field: DATA_RULE_FIELDS[0],
                        op: 'IN',
                        value: 'C01',
                        rightParen: ')',
                      },
                    ],
                  }))
                }
              >
                新增条件行
              </QqtButton>
            </div>

            <div className="qqt-table-wrap">
              <table className="qqt-table w-full">
                <thead>
                  <tr>
                    <th className="w-24">连接符</th>
                    <th className="w-20">左括号</th>
                    <th className="w-60">属性编码</th>
                    <th className="w-24">逻辑符</th>
                    <th>字段条件值</th>
                    <th className="w-20">右括号</th>
                    <th className="w-16 text-center">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {dataPermModal.rules.map((rule, idx) => (
                    <tr key={rule.id || idx}>
                      <td>
                        <QqtSelect
                          value={rule.conn}
                          onChange={v =>
                            setDataPermModal(old => ({
                              ...old,
                              rules: old.rules.map((r, i) => (i === idx ? { ...r, conn: v } : r)),
                            }))
                          }
                          options={['AND', 'OR']}
                          className="w-full"
                        />
                      </td>
                      <td>
                        <QqtSelect
                          value={rule.leftParen}
                          onChange={v =>
                            setDataPermModal(old => ({
                              ...old,
                              rules: old.rules.map((r, i) => (i === idx ? { ...r, leftParen: v } : r)),
                            }))
                          }
                          options={[{ value: '', label: '无' }, { value: '(', label: '(' }]}
                          className="w-full"
                        />
                      </td>
                      <td>
                        <QqtSelect
                          value={rule.field}
                          onChange={v =>
                            setDataPermModal(old => ({
                              ...old,
                              rules: old.rules.map((r, i) => (i === idx ? { ...r, field: v } : r)),
                            }))
                          }
                          options={DATA_RULE_FIELDS}
                          className="w-full"
                        />
                      </td>
                      <td>
                        <QqtSelect
                          value={rule.op}
                          onChange={v =>
                            setDataPermModal(old => ({
                              ...old,
                              rules: old.rules.map((r, i) => (i === idx ? { ...r, op: v } : r)),
                            }))
                          }
                          options={DATA_RULE_OPS}
                          className="w-full"
                        />
                      </td>
                      <td>
                        <input
                          value={rule.value}
                          onChange={e =>
                            setDataPermModal(old => ({
                              ...old,
                              rules: old.rules.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)),
                            }))
                          }
                          placeholder="多个值用英文逗号分隔，如 C01, C02"
                          className="qqt-input w-full"
                        />
                      </td>
                      <td>
                        <QqtSelect
                          value={rule.rightParen}
                          onChange={v =>
                            setDataPermModal(old => ({
                              ...old,
                              rules: old.rules.map((r, i) => (i === idx ? { ...r, rightParen: v } : r)),
                            }))
                          }
                          options={[{ value: '', label: '无' }, { value: ')', label: ')' }]}
                          className="w-full"
                        />
                      </td>
                      <td className="text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setDataPermModal(old => ({
                              ...old,
                              rules: old.rules.filter((_, i) => i !== idx),
                            }))
                          }
                          className="qqt-link !text-[#ff4d4f]"
                          title="删除条件行"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {dataPermModal.rules.length === 0 && <QqtEmpty text="暂无数据行权限限制，点击右上角「+ 新增条件行」添加" />}
            </div>
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 4. 角色权限管理 ========================= */
export function RoleManagePage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const buyer = ctx.role === 'buyer';
  const menuTree = buyer ? BUYER_MENUS : SUPPLIER_MENUS;
  const allLeaves = useMemo(() => collectLeafKeys(menuTree), [menuTree]);

  const roles = useMemo(
    () => (state.roles || []).filter(r => r.side === ctx.role),
    [state.roles, ctx.role]
  );
  const accounts = buyer ? (state.buyerAccounts || []) : (state.supplierAccounts || []);

  const [viewRole, setViewRole] = useState(null);
  const [createRole, setCreateRole] = useState(null);
  const [roleErrors, setRoleErrors] = useState({});
  const [rolePermDrawer, setRolePermDrawer] = useState(null); // { role, checkedMenus }
  const [deleteTarget, setDeleteTarget] = useState(null);

  const openRolePermDrawer = role => {
    const initKeys = role.menuKeys?.includes('all') ? allLeaves : [...(role.menuKeys || [])];
    setRolePermDrawer({ role, checkedMenus: initKeys });
  };

  const handleSaveRolePerms = () => {
    if (!rolePermDrawer) return;
    const { role, checkedMenus } = rolePermDrawer;
    const isAll = checkedMenus.length === allLeaves.length && allLeaves.length > 0;
    const storedKeys = isAll ? ['all'] : [...checkedMenus];

    commit(prev => {
      prev.roles = (prev.roles || []).map(r => (r.id === role.id ? { ...r, menuKeys: storedKeys } : r));
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /sys/role/perms',
        content: `配置角色 ${role.roleCode}_${role.roleName} 默认菜单权限（${isAll ? '全部菜单' : `${checkedMenus.length} 项`}）`,
        docNo: role.roleCode,
        actionType: '配置角色权限',
      });
      return prev;
    });
    setRolePermDrawer(null);
    ctx.notify(`角色【${role.roleName}】默认菜单权限已保存`);
  };

  return (
    <>
      <StandardListPage
        tableCode="RoleManageList"
        caption="角色权限管理"
        rows={roles}
        queryFields={[{ key: 'kw', label: '角色编码/名称', placeholder: '输入角色编码、名称或说明', keys: ['roleCode', 'roleName', 'remark'] }]}
        toolbarActions={[{ label: '+ 新建角色', tone: 'primary', onClick: () => { setRoleErrors({}); setCreateRole({ roleCode: '', roleName: '', remark: '' }); } }]}
        columns={[
          { key: 'roleCode', title: '角色编码', width: 120 },
          { key: 'roleName', title: '角色名称', width: 220 },
          {
            key: 'permCount',
            title: '默认菜单权限',
            width: 145,
            render: (_, r) => {
              const isAll = r.menuKeys?.includes('all');
              const txt = isAll ? `全部菜单 (${allLeaves.length})` : `${r.menuKeys?.length || 0} 项菜单`;
              return (
                <button type="button" onClick={() => openRolePermDrawer(r)} className="qqt-link">
                  {txt}
                </button>
              );
            },
          },
          {
            key: 'linked',
            title: '关联账户',
            width: 130,
            render: (_, r) => {
              const cnt = accounts.filter(a => a.roleCode === r.roleCode).length;
              return (
                <button type="button" onClick={() => setViewRole(r)} className="qqt-link">
                  查看 ({cnt}人)
                </button>
              );
            },
          },
          { key: 'remark', title: '角色职责说明', width: 320 },
        ]}
        actionWidth={245}
        rowActions={row => {
          const linkedCount = accounts.filter(a => a.roleCode === row.roleCode).length;
          return [
            { label: '配置角色权限', onClick: () => openRolePermDrawer(row) },
            { label: '编辑', onClick: () => { setRoleErrors({}); setCreateRole({ ...row }); } },
            {
              label: '删除',
              danger: true,
              disabled: linkedCount > 0,
              reason: linkedCount > 0 ? `该角色已关联 ${linkedCount} 个子账号，禁止删除` : '无关联子账号，允许删除',
              onClick: () => setDeleteTarget(row),
            },
          ];
        }}
      />

      {viewRole && (
        <QqtDialog open title={`关联子账号列表 · ${viewRole.roleName}`} width={560} onClose={() => setViewRole(null)}>
          <QqtDataTable
            selectable={false}
            hidePagination
            rows={accounts.filter(a => a.roleCode === viewRole.roleCode)}
            columns={[
              { key: 'subAccount', title: '子账号', width: 100 },
              { key: 'name', title: '姓名', width: 130 },
              { key: 'mobile', title: '手机号', width: 150 },
              { key: 'email', title: '邮箱', width: 190 },
            ]}
          />
        </QqtDialog>
      )}

      {createRole && (
        <QqtDialog
          open
          title={createRole.id ? `编辑角色 · ${createRole.roleCode}` : '新建系统角色'}
          width={560}
          onClose={() => { setRoleErrors({}); setCreateRole(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setRoleErrors({}); setCreateRole(null); }}>取消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  const errs = {};
                  if (!createRole.roleCode?.trim()) errs.roleCode = '请输入角色编码';
                  if (!createRole.roleName?.trim()) errs.roleName = '请输入角色名称';
                  if (!createRole.id && roles.some(r => r.roleCode === createRole.roleCode?.trim())) {
                    errs.roleCode = `角色编码 ${createRole.roleCode.trim()} 已存在`;
                  }
                  if (Object.keys(errs).length > 0) {
                    setRoleErrors(errs);
                    const dupMsg = errs.roleCode && errs.roleCode.includes('已存在') ? errs.roleCode : '';
                    const missing = [
                      !createRole.roleCode?.trim() ? '角色编码' : '',
                      !createRole.roleName?.trim() ? '角色名称' : '',
                    ].filter(Boolean);
                    ctx.notify(dupMsg || `请完善必填项：${missing.join('、')}`, 'error');
                    return;
                  }
                  setRoleErrors({});
                  const isEdit = Boolean(createRole.id);
                  const cleanRole = { ...createRole, roleCode: createRole.roleCode.trim(), roleName: createRole.roleName.trim() };
                  commit(prev => {
                    if (!Array.isArray(prev.roles)) prev.roles = [];
                    if (isEdit) {
                      prev.roles = prev.roles.map(r => (r.id === cleanRole.id ? { ...r, ...cleanRole } : r));
                    } else {
                      prev.roles.push({ ...cleanRole, id: `ROLE-${Date.now()}`, side: ctx.role, menuKeys: ['home'] });
                    }
                    appendAuditLog(prev, {
                      user: actor,
                      method: isEdit ? 'PUT /sys/role/update' : 'POST /sys/role/create',
                      content: `${isEdit ? '编辑' : '新建'}角色 ${cleanRole.roleCode}_${cleanRole.roleName}`,
                      docNo: cleanRole.roleCode,
                      actionType: isEdit ? '编辑角色' : '新建角色',
                    });
                    return prev;
                  });
                  setCreateRole(null);
                  ctx.notify('角色信息已保存');
                }}
              >
                保存
              </QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={createRole}
            errors={roleErrors}
            onChange={(k, v) => {
              if (roleErrors[k]) setRoleErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
              setCreateRole(old => ({ ...old, [k]: v }));
            }}
            fields={[
              { key: 'roleCode', label: '角色编码', required: true, span: 3, readOnly: Boolean(createRole.id) },
              { key: 'roleName', label: '角色名称', required: true, span: 3 },
              { key: 'remark', label: '职责说明', type: 'textarea', span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      {rolePermDrawer && (
        <QqtDrawer
          open
          title={`配置角色默认权限 · ${rolePermDrawer.role.roleCode} ${rolePermDrawer.role.roleName}`}
          width={480}
          onClose={() => setRolePermDrawer(null)}
          footer={
            <>
              <QqtButton onClick={() => setRolePermDrawer(null)}>取消</QqtButton>
              <QqtButton tone="primary" icon={Shield} onClick={handleSaveRolePerms}>
                保存角色权限
              </QqtButton>
            </>
          }
        >
          <div className="mb-3 p-2.5 bg-[#f0f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
            勾选该角色默认可访问的菜单集合，新建子账号或按角色同步菜单时将自动继承此处配置。
          </div>
          <MenuPermTree
            tree={menuTree}
            checkedKeys={rolePermDrawer.checkedMenus}
            onChange={nextKeys => setRolePermDrawer(old => ({ ...old, checkedMenus: nextKeys }))}
          />
        </QqtDrawer>
      )}

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除角色确认"
        message={deleteTarget ? `确认删除空角色「${deleteTarget.roleCode} · ${deleteTarget.roleName}」？` : ''}
        description="该角色当前未关联任何子账号，删除后不可恢复。"
        tone="danger"
        confirmText="确认删除"
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          commit(prev => {
            prev.roles = (prev.roles || []).filter(r => r.id !== deleteTarget.id);
            appendAuditLog(prev, {
              user: actor,
              method: 'DELETE /sys/role/delete',
              content: `删除空角色 ${deleteTarget.roleCode}_${deleteTarget.roleName}`,
              docNo: deleteTarget.roleCode,
              actionType: '删除角色',
            });
            return prev;
          });
          ctx.notify(`空角色 ${deleteTarget.roleName} 已删除`);
        }}
      />
    </>
  );
}

/* ========================= 5. 企业系统管理工作台（审计日志 + 编码规则 + 业务参数） ========================= */
export function AuditLogPage({ ctx = {} }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);

  const [topTab, setTopTab] = useState('logs'); // 'logs' | 'codeRules' | 'bizParams'
  const [editingRule, setEditingRule] = useState(null);
  const [codeRuleError, setCodeRuleError] = useState('');

  const codeRules = useMemo(
    () => (Array.isArray(state.sysSettings?.codeRules) && state.sysSettings.codeRules.length ? state.sysSettings.codeRules : DEFAULT_CODE_RULES),
    [state.sysSettings?.codeRules]
  );

  const storedBizParams = useMemo(
    () => (Array.isArray(state.sysSettings?.bizParams) && state.sysSettings.bizParams.length ? state.sysSettings.bizParams : DEFAULT_BIZ_PARAMS),
    [state.sysSettings?.bizParams]
  );

  const [paramDraftMap, setParamDraftMap] = useState({});

  const effectiveParams = useMemo(
    () => storedBizParams.map(p => (paramDraftMap[p.id] !== undefined ? { ...p, value: paramDraftMap[p.id] } : p)),
    [storedBizParams, paramDraftMap]
  );

  const groupedParams = useMemo(() => {
    const map = new Map();
    effectiveParams.forEach(p => {
      const grp = p.group || '通用配置';
      if (!map.has(grp)) map.set(grp, []);
      map.get(grp).push(p);
    });
    return Array.from(map.entries());
  }, [effectiveParams]);

  const dirtyParamCount = useMemo(
    () => storedBizParams.filter(p => paramDraftMap[p.id] !== undefined && String(paramDraftMap[p.id]) !== String(p.value)).length,
    [storedBizParams, paramDraftMap]
  );

  const handleToggleCodeRule = (rule, enabled) => {
    commit(prev => {
      if (!prev.sysSettings || typeof prev.sysSettings !== 'object') prev.sysSettings = {};
      const list = Array.isArray(prev.sysSettings.codeRules) && prev.sysSettings.codeRules.length
        ? prev.sysSettings.codeRules
        : DEFAULT_CODE_RULES.map(r => ({ ...r }));
      prev.sysSettings.codeRules = list.map(r => (r.id === rule.id ? { ...r, enabled } : r));
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /sys/codeRule/toggle',
        content: `${enabled ? '启用' : '停用'}单据编码规则【${rule.bizObject}】(${rule.prefix})`,
        docNo: rule.id,
        actionType: '编码规则开关',
      });
      return prev;
    });
    ctx.notify?.(`编码规则【${rule.bizObject}】已${enabled ? '启用' : '停用'}`);
  };

  const handleSaveCodeRule = () => {
    if (!editingRule) return;
    if (!editingRule.prefix?.trim()) {
      setCodeRuleError('请输入单号前缀');
      ctx.notify?.('请填写单号前缀后再保存', 'error');
      return;
    }
    setCodeRuleError('');
    const nextSample = buildCodeRuleSample(editingRule);
    commit(prev => {
      if (!prev.sysSettings || typeof prev.sysSettings !== 'object') prev.sysSettings = {};
      const list = Array.isArray(prev.sysSettings.codeRules) && prev.sysSettings.codeRules.length
        ? prev.sysSettings.codeRules
        : DEFAULT_CODE_RULES.map(r => ({ ...r }));
      prev.sysSettings.codeRules = list.map(r =>
        r.id === editingRule.id
          ? {
              ...r,
              prefix: editingRule.prefix.trim(),
              dateFormat: editingRule.dateFormat,
              seqDigits: Number(editingRule.seqDigits) || 4,
              resetCycle: editingRule.resetCycle,
              enabled: Boolean(editingRule.enabled),
              sample: nextSample,
            }
          : r
      );
      appendAuditLog(prev, {
        user: actor,
        method: 'PUT /sys/codeRule/save',
        content: `修改单据编码规则【${editingRule.bizObject}】：前缀 ${editingRule.prefix.trim()} / 日期 ${editingRule.dateFormat} / ${editingRule.seqDigits}位流水 / ${editingRule.resetCycle}（示例：${nextSample}）`,
        docNo: editingRule.id,
        actionType: '编辑编码规则',
      });
      return prev;
    });
    setEditingRule(null);
    ctx.notify?.(`编码规则已更新，新单号示例：${nextSample}`);
  };

  const handleSaveBizParams = () => {
    const changedItems = storedBizParams.filter(
      p => paramDraftMap[p.id] !== undefined && String(paramDraftMap[p.id]) !== String(p.value)
    );
    if (!changedItems.length) {
      ctx.notify?.('当前未修改任何业务参数', 'warn');
      return;
    }

    commit(prev => {
      if (!prev.sysSettings || typeof prev.sysSettings !== 'object') prev.sysSettings = {};
      const list = Array.isArray(prev.sysSettings.bizParams) && prev.sysSettings.bizParams.length
        ? prev.sysSettings.bizParams
        : DEFAULT_BIZ_PARAMS.map(p => ({ ...p }));
      prev.sysSettings.bizParams = list.map(p =>
        paramDraftMap[p.id] !== undefined ? { ...p, value: String(paramDraftMap[p.id]) } : p
      );
      appendAuditLog(prev, {
        user: actor,
        method: 'PUT /sys/bizParams/save',
        content: `更新 ${changedItems.length} 项企业业务参数：${changedItems.map(c => `${c.paramKey}=${paramDraftMap[c.id]}`).join('; ')}`,
        actionType: '更新业务参数',
      });
      return prev;
    });
    setParamDraftMap({});
    ctx.notify?.(`已保存 ${changedItems.length} 项业务参数配置并写入审计日志`);
  };

  return (
    <div className="space-y-3">
      {/* 顶层 3 标签页系统管理工作台 */}
      <div className="qqt-card overflow-hidden">
        <QqtTabs
          label="系统管理工作台"
          active={topTab}
          onChange={setTopTab}
          tabs={[
            { key: 'logs', label: '① 系统审计日志', badge: (state.auditLogs || []).length },
            { key: 'codeRules', label: '② 单据编码规则配置', badge: codeRules.length },
            { key: 'bizParams', label: '③ 企业业务参数配置', badge: storedBizParams.length },
          ]}
        />
      </div>

      {/* Tab 1: 审计日志（使用 StandardListPage 支持全部/登录/操作、关键字搜索、CSV导出） */}
      {topTab === 'logs' && (
        <StandardListPage
          tableCode="SysAuditLogList"
          caption="系统操作与安全审计日志"
          rows={state.auditLogs || []}
          statusField="tab"
          statusTabs={[
            { key: 'ALL', label: '全部审计日志' },
            { key: 'login', label: '登录日志' },
            { key: 'operate', label: '操作日志' },
          ]}
          queryFields={[
            { key: 'kw', label: '日志关键字', placeholder: '搜索日志内容、操作用户、接口或IP', keys: ['content', 'user', 'method', 'ip'] },
          ]}
          toolbarActions={({ exportCsv }) => [
            { label: '导出审计日志 CSV', tone: 'primary', onClick: () => exportCsv(`强盛科技系统审计日志_${TODAY}`) },
          ]}
          columns={[
            {
              key: 'tab',
              title: '日志类型',
              width: 100,
              render: v => <QqtStatusBadge value={v === 'login' ? '登录日志' : '操作日志'} tone={v === 'login' ? 'info' : 'success'} />,
              exportValue: r => (r.tab === 'login' ? '登录日志' : '操作日志'),
            },
            { key: 'content', title: '日志内容', width: 390 },
            { key: 'user', title: '操作用户', width: 165 },
            { key: 'ip', title: '来源IP', width: 140 },
            { key: 'method', title: '请求类型/接口', width: 220 },
            { key: 'costMs', title: '耗时(ms)', width: 100, type: 'number' },
            { key: 'time', title: '记录时间', width: 165 },
          ]}
        />
      )}

      {/* Tab 2: 编码规则配置 */}
      {topTab === 'codeRules' && (
        <div className="qqt-card p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-[15px] font-semibold m-0 text-[#262626]">单据自动编码规则引擎</h3>
              <p className="text-[12px] text-[#8c8c8c] m-0 mt-0.5">
                统一管理采购订单、库存对账单、付款申请、绩效报告及工单的前缀、日期分段与流水号归零周期。
              </p>
            </div>
          </div>
          <QqtDataTable
            selectable={false}
            hidePagination
            rows={codeRules}
            columns={[
              { key: 'bizObject', title: '单据业务对象', width: 185 },
              { key: 'prefix', title: '单号前缀', width: 110, render: v => <span className="font-mono font-semibold text-[#0958d9]">{v}</span> },
              { key: 'dateFormat', title: '日期格式', width: 120 },
              { key: 'seqDigits', title: '流水位数', width: 95, type: 'number' },
              { key: 'resetCycle', title: '重置周期', width: 115 },
              { key: 'sample', title: '单号实时示例', width: 220, render: v => <span className="font-mono bg-[#fafafa] border border-[#e8e8e8] px-2 py-0.5 rounded text-[12px]">{v}</span> },
              {
                key: 'enabled',
                title: '启用状态',
                width: 105,
                align: 'center',
                render: (v, r) => (
                  <QqtSwitch
                    label={`启用 ${r.bizObject}`}
                    checked={Boolean(v)}
                    onChange={checked => handleToggleCodeRule(r, checked)}
                  />
                ),
              },
            ]}
            actionWidth={120}
            rowActions={row => [
              { label: '编辑规则', onClick: () => setEditingRule({ ...row }) },
            ]}
          />
        </div>
      )}

      {/* Tab 3: 业务参数配置 */}
      {topTab === 'bizParams' && (
        <div className="qqt-card p-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[#f0f0f0]">
            <div>
              <h3 className="text-[15px] font-semibold m-0 text-[#262626] flex items-center gap-1.5">
                <Settings2 size={16} className="text-[var(--qqt-primary)]" /> 企业级SRM核心业务参数配置
              </h3>
              <p className="text-[12px] text-[#8c8c8c] m-0 mt-0.5">
                按模块维护财务容差、发票核验、绩效取整与审批安全策略，保存后即时生效并记入审计日志。
              </p>
            </div>
            <div className="flex items-center gap-2">
              {dirtyParamCount > 0 && (
                <QqtButton onClick={() => setParamDraftMap({})}>放弃未保存修改 ({dirtyParamCount})</QqtButton>
              )}
              <QqtButton tone="primary" icon={Save} disabled={dirtyParamCount === 0} onClick={handleSaveBizParams}>
                保存全部业务参数 {dirtyParamCount > 0 ? `(${dirtyParamCount})` : ''}
              </QqtButton>
            </div>
          </div>

          <div className="space-y-4">
            {groupedParams.map(([groupName, items]) => (
              <div key={groupName} className="border border-[#e8e8e8] rounded overflow-hidden">
                <div className="px-3.5 py-2 bg-[#fafafa] border-b border-[#e8e8e8] font-semibold text-[13px] text-[#262626]">
                  {groupName}（{items.length}项）
                </div>
                <div className="divide-y divide-[#f0f0f0] bg-white">
                  {items.map(param => {
                    const isBool = param.value === 'true' || param.value === 'false';
                    const isDirty = paramDraftMap[param.id] !== undefined && String(paramDraftMap[param.id]) !== String(storedBizParams.find(x => x.id === param.id)?.value);
                    return (
                      <div key={param.id} className={`px-4 py-3 flex items-center justify-between gap-4 flex-wrap ${isDirty ? 'bg-[#fffbe6]/50' : ''}`}>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-[13px] text-[#262626]">{param.label}</span>
                            <span className="font-mono text-[11px] px-1.5 py-0.5 bg-[#f5f5f5] border border-[#e8e8e8] rounded text-[#595959]">
                              {param.paramKey}
                            </span>
                            {isDirty && <QqtStatusBadge value="待保存" tone="warning" />}
                          </div>
                          <div className="text-[12px] text-[#8c8c8c] mt-1">{param.desc}</div>
                        </div>
                        <div className="w-60 shrink-0 flex justify-end">
                          {isBool ? (
                            <div className="inline-flex items-center gap-2">
                              <QqtSwitch
                                label={param.label}
                                checked={param.value === 'true'}
                                onChange={v => setParamDraftMap(old => ({ ...old, [param.id]: v ? 'true' : 'false' }))}
                              />
                              <span className="text-[12px] font-mono text-[#595959] w-10">
                                {param.value === 'true' ? '开启' : '关闭'}
                              </span>
                            </div>
                          ) : param.paramKey === 'perf.bg.roundMode' ? (
                            <QqtSelect
                              value={param.value}
                              onChange={v => setParamDraftMap(old => ({ ...old, [param.id]: v }))}
                              options={['四舍五入取整', '向上取整', '保留1位小数', '保留2位小数']}
                              className="w-full"
                            />
                          ) : (
                            <input
                              value={param.value}
                              onChange={e => setParamDraftMap(old => ({ ...old, [param.id]: e.target.value }))}
                              className="qqt-input w-full font-mono text-right"
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 编辑编码规则弹窗（带实时单号示例预览） */}
      {editingRule && (
        <QqtDialog
          open
          title={`编辑单据编码规则 · ${editingRule.bizObject}`}
          width={580}
          onClose={() => { setCodeRuleError(''); setEditingRule(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setCodeRuleError(''); setEditingRule(null); }}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSaveCodeRule}>
                保存规则
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3.5 text-[13px]">
            <div className="p-3 bg-[#f0f7ff] border border-[#91d5ff] rounded flex items-center justify-between">
              <span className="text-[#0958d9] font-medium">实时预览单号示例：</span>
              <span className="font-mono font-bold text-[15px] text-[#0958d9] bg-white px-2.5 py-0.5 rounded border border-[#91d5ff]">
                {buildCodeRuleSample(editingRule)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>单号前缀：</span>
                <input
                  value={editingRule.prefix}
                  onChange={e => {
                    if (codeRuleError) setCodeRuleError('');
                    setEditingRule(old => ({ ...old, prefix: e.target.value }));
                  }}
                  className={`qqt-input w-full font-mono ${codeRuleError ? '!border-[#ff4d4f]' : ''}`}
                />
                {codeRuleError && <div className="qqt-form-error">{codeRuleError}</div>}
              </label>
              <label className="block">
                <span className="block mb-1 text-[#595959]">日期格式分段：</span>
                <QqtSelect
                  value={editingRule.dateFormat}
                  onChange={v => setEditingRule(old => ({ ...old, dateFormat: v }))}
                  options={[
                    { value: 'YYYYMMDD', label: 'YYYYMMDD (如20261203)' },
                    { value: 'YYYYMM', label: 'YYYYMM (如202612)' },
                    { value: 'YYMMDD', label: 'YYMMDD (如261203)' },
                    { value: '无', label: '无日期分段' },
                  ]}
                  className="w-full"
                />
              </label>
              <label className="block">
                <span className="block mb-1 text-[#595959]">流水号位数 (2-8位)：</span>
                <input
                  type="number"
                  min={2}
                  max={8}
                  value={editingRule.seqDigits}
                  onChange={e => setEditingRule(old => ({ ...old, seqDigits: Math.max(2, Math.min(8, Number(e.target.value) || 4)) }))}
                  className="qqt-input w-full font-mono"
                />
              </label>
              <label className="block">
                <span className="block mb-1 text-[#595959]">流水重置周期：</span>
                <QqtSelect
                  value={editingRule.resetCycle}
                  onChange={v => setEditingRule(old => ({ ...old, resetCycle: v }))}
                  options={['按日重置', '按月重置', '按年重置', '永不重置']}
                  className="w-full"
                />
              </label>
            </div>

            <div className="flex items-center justify-between p-2.5 border border-[#e8e8e8] rounded bg-[#fafafa]">
              <span>启用该单据自动编号规则</span>
              <QqtSwitch
                label="启用编码规则"
                checked={Boolean(editingRule.enabled)}
                onChange={v => setEditingRule(old => ({ ...old, enabled: v }))}
              />
            </div>
          </div>
        </QqtDialog>
      )}
    </div>
  );
}
