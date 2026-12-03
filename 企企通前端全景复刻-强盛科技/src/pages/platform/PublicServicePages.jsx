import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Send, Star, Upload } from 'lucide-react';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog, QqtEmpty, QqtSelect } from '../../components/Primitives';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { appendAuditLog, getActor, nextDocNo, NOW_STR, pushMessage, TODAY, useSrmStore } from '../../store/srmStore';

const ORG_TYPE_CODE_MAP = {
  公司: 'COMPANY',
  采购组织: 'PURCHASE_ORG',
  工厂: 'FACTORY',
  库存地点: 'STORAGE_LOCATION',
  采购组: 'PURCHASE_GROUP',
  部门: 'DEPARTMENT',
};

const SAMPLE_ORG_CSV = [
  '组织编码,组织名称,组织简称,组织类型,上级组织编码,记账本位币,业务组织负责人,业务组织地区,组织描述',
  'K03,深圳光明精密结构件中心仓,光明结构仓,库存地点,D02,人民币,lifeng_李峰,深圳市光明区B栋1F,存放CNC铝壳与注塑模具件',
  'Z04,海外储能与安规认证采购组,储能采购组,采购组,C01,人民币,chenyaping_陈雅萍,深圳市南山区,负责户外储能高压继电器与逆变模组寻源',
].join('\n');

function parseOrgCsv(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const startIdx = /组织编码|orgCode/i.test(lines[0]) ? 1 : 0;
  const parsed = [];
  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = lines[i].split(/[,，\t]/).map(c => c.replace(/^"|"$/g, '').trim());
    const [orgCode, orgName, shortName, orgType, parentCode, currency, manager, region, orgDesc] = cols;
    if (!orgCode || !orgName) continue;
    const typeText = orgType || '库存地点';
    parsed.push({
      orgCode,
      orgName,
      shortName: shortName || orgName.slice(0, 8),
      orgType: typeText,
      orgTypeCode: ORG_TYPE_CODE_MAP[typeText] || 'CUSTOM',
      parentCode: parentCode || 'G01',
      currency: currency || '人民币',
      manager: manager || '—',
      region: region || '深圳市南山区',
      orgDesc: orgDesc || '批量CSV导入组织单元',
    });
  }
  return parsed;
}

function StarRatingRow({ label, value, onChange, readOnly = false }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-[#f0f0f0] last:border-b-0">
      <span className="text-[13px] text-[#262626] font-medium">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
            type="button"
            disabled={readOnly}
            aria-label={`${label} ${n}星`}
            onClick={() => !readOnly && onChange?.(n)}
            className={`border-0 bg-transparent p-0.5 ${readOnly ? 'cursor-default' : 'cursor-pointer hover:scale-110 transition-transform'}`}
          >
            <Star
              size={18}
              className={n <= value ? 'text-[#faad14] fill-[#faad14]' : 'text-[#d9d9d9]'}
            />
          </button>
        ))}
        <span className="ml-1.5 font-mono text-[12px] text-[#595959] w-8 text-right">{value || 0}分</span>
      </div>
    </div>
  );
}

/* ========================= 1. 企业组织架构配置 ========================= */
export function OrgConfigPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const csvFileRef = useRef(null);

  const [modal, setModal] = useState(null);
  const [orgErrors, setOrgErrors] = useState({});
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_ORG_CSV);

  const previewRows = useMemo(() => parseOrgCsv(csvText), [csvText]);

  const handleImportOrgs = () => {
    if (!previewRows.length) {
      ctx.notify('未解析到有效组织行，请检查CSV格式（至少包含 组织编码,组织名称）', 'warn');
      return;
    }
    const existingCodes = new Set((state.orgUnits || []).map(o => o.orgCode));
    const toInsert = previewRows.filter(r => !existingCodes.has(r.orgCode));
    const skipped = previewRows.length - toInsert.length;

    if (!toInsert.length) {
      ctx.notify(`解析到的 ${previewRows.length} 条组织编码均已存在，未新增重复记录`, 'warn');
      return;
    }

    const now = NOW_STR();
    commit(prev => {
      if (!Array.isArray(prev.orgUnits)) prev.orgUnits = [];
      toInsert.forEach((item, idx) => {
        prev.orgUnits.unshift({
          ...item,
          id: `ORG-${Date.now()}-${idx}`,
          status: '正常',
          freezeTime: '',
          mallSync: '待同步',
          mallMsg: 'CSV导入待推送',
          erpSync: '待同步',
          erpMsg: 'PENDING',
          createdBy: actor,
          createdDate: now,
          updatedBy: actor,
          updatedDate: now,
        });
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/org/importCsv',
        content: `批量导入组织架构 ${toInsert.length} 条（编码：${toInsert.map(x => x.orgCode).join(', ')}）${skipped ? `，跳过重复 ${skipped} 条` : ''}`,
        actionType: '导入组织架构',
      });
      return prev;
    });

    setImportOpen(false);
    ctx.notify(`已成功导入 ${toInsert.length} 个组织单元${skipped ? `（跳过重复 ${skipped} 条）` : ''}`);
  };

  return (
    <>
      <StandardListPage
        tableCode="PurchaseOrganizationInfoList"
        caption="企业组织架构配置列表"
        rows={state.orgUnits || []}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '正常', label: '正常' },
          { key: '冻结', label: '冻结' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '组织编码/组织名称/负责人', keys: ['orgCode', 'orgName', 'orgType', 'manager'] },
          { key: 'orgType', label: '组织类型', type: 'select', options: ['公司', '采购组织', '工厂', '库存地点', '采购组', '部门'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          {
            label: '+ 新增',
            tone: 'primary',
            onClick: () =>
              setModal({
                orgCode: '',
                orgName: '',
                shortName: '',
                orgType: '库存地点',
                parentCode: 'D01',
                currency: '人民币',
                manager: actor,
                region: '东莞塘厦',
                orgDesc: '',
              }),
          },
          {
            label: '导入组织架构',
            icon: Upload,
            onClick: () => {
              setCsvText(SAMPLE_ORG_CSV);
              setImportOpen(true);
            },
          },
          {
            label: '↓ 获取ERP数据',
            onClick: () => {
              commit(prev => {
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/org/syncFromErp',
                  content: '从SAP S/4HANA同步公司/采购组织/工厂/库存地点结构',
                  actionType: '获取ERP数据',
                });
                return prev;
              });
              ctx.notify('已从SAP S/4HANA同步最新公司/采购组织/工厂/库位结构');
            },
          },
          {
            label: '↑ 推送到ERP',
            onClick: () => {
              commit(prev => {
                (prev.orgUnits || []).forEach(o => {
                  if (o.erpSync === '待同步') {
                    o.erpSync = '同步成功';
                    o.erpMsg = `SAP_${o.orgCode}`;
                    o.updatedBy = actor;
                    o.updatedDate = NOW_STR();
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/org/pushToErp',
                  content: '推送企业组织映射关系至SAP ERP',
                  actionType: '推送到ERP',
                });
                return prev;
              });
              ctx.notify('组织映射关系已推送至ERP');
            },
          },
          { label: '↓ 导出', onClick: () => exportCsv('强盛科技SAP组织配置') },
          { label: '清除缓存', onClick: () => ctx.notify('组织权限字典缓存已刷新') },
        ]}
        columns={[
          { key: 'orgCode', title: '组织编码', width: 100 },
          { key: 'orgName', title: '组织名称', width: 220 },
          { key: 'shortName', title: '组织简称', width: 130 },
          { key: 'orgDesc', title: '组织描述', width: 220 },
          { key: 'orgType', title: '组织类型', width: 105 },
          { key: 'orgTypeCode', title: '组织类型编码', width: 135 },
          { key: 'parentCode', title: '上级组织编码', width: 110 },
          { key: 'currency', title: '记账本位币', width: 100 },
          { key: 'manager', title: '业务组织负责人', width: 145 },
          { key: 'region', title: '业务组织地区', width: 160 },
          { key: 'status', title: '状态', width: 85, render: v => <QqtStatusBadge value={v} /> },
          { key: 'freezeTime', title: '冻结时间', width: 145 },
          { key: 'mallSync', title: '商城接口状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'erpSync', title: 'ERP接口状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'createdBy', title: '创建人', width: 130 },
          { key: 'createdDate', title: '创建时间', width: 160 },
          { key: 'updatedBy', title: '修改人', width: 130 },
          { key: 'updatedDate', title: '修改时间', width: 160 },
        ]}
        actionWidth={175}
        rowActions={row => [
          { label: '查看', onClick: () => setModal({ ...row, readOnly: true }) },
          { label: '编辑', onClick: () => setModal({ ...row }) },
          {
            label: row.status === '冻结' ? '解冻' : '冻结',
            danger: row.status !== '冻结',
            onClick: () => {
              const nextStatus = row.status === '冻结' ? '正常' : '冻结';
              const now = NOW_STR();
              commit(prev => {
                const target = (prev.orgUnits || []).find(o => o.id === row.id);
                if (target) {
                  target.status = nextStatus;
                  target.freezeTime = nextStatus === '冻结' ? now : '';
                  target.updatedBy = actor;
                  target.updatedDate = now;
                }
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/org/toggleFreeze',
                  content: `${nextStatus === '冻结' ? '冻结' : '解冻'}组织单元 ${row.orgCode}_${row.orgName}`,
                  docNo: row.orgCode,
                  actionType: nextStatus === '冻结' ? '冻结组织' : '解冻组织',
                });
                return prev;
              });
              ctx.notify(`组织 ${row.orgCode} 已${nextStatus === '冻结' ? '冻结' : '解冻'}`);
            },
          },
        ]}
      />

      {/* 新建 / 编辑 / 查看组织弹窗 */}
      {modal && (
        <QqtDialog
          open
          title={modal.readOnly ? '查看组织单元' : modal.id ? `编辑组织单元 · ${modal.orgCode}` : '新增SAP组织单元'}
          width={760}
          onClose={() => { setOrgErrors({}); setModal(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setOrgErrors({}); setModal(null); }}>关闭</QqtButton>
              {!modal.readOnly && (
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    const errs = {};
                    if (!modal.orgCode?.trim()) errs.orgCode = '请输入组织编码';
                    if (!modal.orgName?.trim()) errs.orgName = '请输入组织名称';
                    if (!modal.orgType) errs.orgType = '请选择组织类型';
                    if (Object.keys(errs).length > 0) {
                      setOrgErrors(errs);
                      const labels = { orgCode: '组织编码', orgName: '组织名称', orgType: '组织类型' };
                      ctx.notify(`请完善必填项：${Object.keys(errs).map(k => labels[k]).join('、')}`, 'error');
                      return;
                    }
                    setOrgErrors({});
                    const now = NOW_STR();
                    const isEdit = Boolean(modal.id);
                    commit(prev => {
                      if (!Array.isArray(prev.orgUnits)) prev.orgUnits = [];
                      if (isEdit) {
                        prev.orgUnits = prev.orgUnits.map(o =>
                          o.id === modal.id
                            ? {
                                ...o,
                                ...modal,
                                orgTypeCode: ORG_TYPE_CODE_MAP[modal.orgType] || o.orgTypeCode || 'CUSTOM',
                                updatedBy: actor,
                                updatedDate: now,
                              }
                            : o
                        );
                        appendAuditLog(prev, {
                          user: actor,
                          method: 'PUT /srm/org/update',
                          content: `编辑组织单元 ${modal.orgCode}_${modal.orgName}`,
                          docNo: modal.orgCode,
                          actionType: '编辑组织',
                        });
                      } else {
                        prev.orgUnits.unshift({
                          ...modal,
                          id: `ORG-${Date.now()}`,
                          orgTypeCode: ORG_TYPE_CODE_MAP[modal.orgType] || 'CUSTOM',
                          status: '正常',
                          freezeTime: '',
                          mallSync: '待同步',
                          mallMsg: '—',
                          erpSync: '待同步',
                          erpMsg: 'PENDING',
                          createdBy: actor,
                          createdDate: now,
                          updatedBy: actor,
                          updatedDate: now,
                        });
                        appendAuditLog(prev, {
                          user: actor,
                          method: 'POST /srm/org/create',
                          content: `新增组织单元 ${modal.orgCode}_${modal.orgName} (${modal.orgType})`,
                          docNo: modal.orgCode,
                          actionType: '新增组织',
                        });
                      }
                      return prev;
                    });
                    setModal(null);
                    ctx.notify(isEdit ? '组织配置已更新并记录审计日志' : '新组织单元已保存并记录审计日志');
                  }}
                >
                  保存
                </QqtButton>
              )}
            </>
          }
        >
          <QqtFormGrid
            editable={!modal.readOnly}
            values={modal}
            errors={orgErrors}
            onChange={(k, v) => {
              if (orgErrors[k]) setOrgErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
              setModal(old => ({ ...old, [k]: v }));
            }}
            fields={[
              { key: 'orgCode', label: '组织编码', required: true, readOnly: Boolean(modal.id) },
              { key: 'orgName', label: '组织名称', required: true },
              { key: 'shortName', label: '组织简称' },
              { key: 'orgType', label: '组织类型', required: true, type: 'select', options: ['公司', '采购组织', '工厂', '库存地点', '采购组', '部门'] },
              { key: 'parentCode', label: '上级组织编码' },
              { key: 'currency', label: '记账本位币' },
              { key: 'manager', label: '业务组织负责人' },
              { key: 'region', label: '业务组织地区' },
              { key: 'orgDesc', label: '组织描述', span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      {/* 批量导入组织架构 CSV 弹窗 */}
      {importOpen && (
        <QqtDialog
          open
          title="批量导入企业组织架构 (CSV)"
          width={780}
          onClose={() => setImportOpen(false)}
          footer={
            <>
              <QqtButton onClick={() => setImportOpen(false)}>取消</QqtButton>
              <QqtButton tone="primary" icon={FileSpreadsheet} disabled={!previewRows.length} onClick={handleImportOrgs}>
                确认导入 ({previewRows.length} 条)
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[12px] text-[#595959]">
                字段顺序：组织编码, 组织名称, 组织简称, 组织类型, 上级组织编码, 币种, 负责人, 地区, 组织描述
              </span>
              <div className="flex items-center gap-2">
                <input
                  ref={csvFileRef}
                  type="file"
                  accept=".csv,.txt"
                  className="hidden"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (!file || typeof FileReader === 'undefined') return;
                    const reader = new FileReader();
                    reader.onload = ev => setCsvText(String(ev.target?.result || ''));
                    reader.readAsText(file, 'utf-8');
                    e.target.value = '';
                  }}
                />
                <QqtButton icon={Upload} onClick={() => csvFileRef.current?.click()}>上传CSV文件</QqtButton>
                <QqtButton onClick={() => setCsvText(SAMPLE_ORG_CSV)}>载入标准示例</QqtButton>
              </div>
            </div>
            <textarea
              rows={5}
              value={csvText}
              onChange={e => setCsvText(e.target.value)}
              placeholder="粘贴CSV文本内容..."
              className="qqt-input w-full h-auto py-2 font-mono text-[12px]"
            />
            <div className="border border-[#e8e8e8] rounded overflow-hidden">
              <div className="px-3 py-1.5 bg-[#fafafa] border-b border-[#e8e8e8] text-[12px] font-semibold">
                实时解析预览（{previewRows.length} 条有效记录）
              </div>
              <div className="max-h-[180px] overflow-auto">
                <table className="qqt-table w-full text-[12px]">
                  <thead>
                    <tr>
                      <th>组织编码</th>
                      <th>组织名称</th>
                      <th>组织类型</th>
                      <th>上级编码</th>
                      <th>负责人</th>
                      <th>地区</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((r, i) => (
                      <tr key={`${r.orgCode}-${i}`}>
                        <td className="font-mono">{r.orgCode}</td>
                        <td>{r.orgName}</td>
                        <td>{r.orgType}</td>
                        <td className="font-mono">{r.parentCode}</td>
                        <td>{r.manager}</td>
                        <td>{r.region}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {previewRows.length === 0 && <QqtEmpty text="暂无解析行，请粘贴CSV内容" />}
              </div>
            </div>
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 2. 支持工单管理 ========================= */
export function WorkOrderPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);

  const [detailId, setDetailId] = useState(null);
  const [tab, setTab] = useState('base');
  const [reply, setReply] = useState('');

  // 新建 / 编辑工单共用弹窗（新建默认状态为「新建」，绝不误触发提交）
  const [formModal, setFormModal] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  // 填写处理方案并转待验证弹窗
  const [solveModal, setSolveModal] = useState(null); // { id, woNo, handler, solution }
  const [solveError, setSolveError] = useState('');
  // 关闭前3维满意度评分弹窗
  const [closeModal, setCloseModal] = useState(null); // { id, woNo, ratingSpeed, ratingQuality, ratingAttitude, comment }
  // 删除二次确认
  const [deleteTarget, setDeleteTarget] = useState(null);

  const workOrders = state.workOrders || [];
  const curDetail = workOrders.find(w => w.id === detailId);

  const openCreateModal = () => {
    setFormModal({
      title: '',
      bizModule: '订单协同',
      menuName: '采购订单',
      woType: '功能咨询',
      severity: '一般',
      urgency: '中',
      expectDate: '2026-12-12',
      content: '',
    });
  };

  const handleSaveForm = () => {
    if (!formModal) return;
    if (!formModal.title?.trim()) {
      setFormErrors({ title: '请输入工单标题' });
      ctx.notify('请填写工单标题后再保存', 'error');
      return;
    }
    setFormErrors({});
    const now = NOW_STR();
    const isEdit = Boolean(formModal.id);

    commit(prev => {
      if (!Array.isArray(prev.workOrders)) prev.workOrders = [];
      if (isEdit) {
        prev.workOrders = prev.workOrders.map(w =>
          w.id === formModal.id
            ? {
                ...w,
                title: formModal.title.trim(),
                bizModule: formModal.bizModule,
                menuName: formModal.menuName || formModal.bizModule,
                woType: formModal.woType,
                severity: formModal.severity,
                urgency: formModal.urgency,
                expectDate: formModal.expectDate,
                content: formModal.content || '',
                updatedBy: actor,
                updatedDate: now,
              }
            : w
        );
        appendAuditLog(prev, {
          user: actor,
          method: 'PUT /srm/workorder/update',
          content: `编辑新建工单 ${formModal.woNo}：${formModal.title.trim()}`,
          docNo: formModal.woNo,
          actionType: '编辑工单',
        });
      } else {
        const woNo = nextDocNo('WO', prev.workOrders.map(w => w.woNo), 6);
        const isSup = ctx.role === 'supplier';
        prev.workOrders.unshift({
          id: `WO-${Date.now()}`,
          elsAccount: '31088801',
          companyName: isSup ? (ctx.currentSupplier?.name || '协同供应商') : '深圳强盛科技股份有限公司',
          projectName: '强盛SRM二期深化项目',
          projectType: 'V5 SRM',
          woNo,
          title: formModal.title.trim(),
          menuName: formModal.menuName || formModal.bizModule,
          bizModule: formModal.bizModule,
          woType: formModal.woType,
          status: '新建',
          handler: '待分配',
          solution: '',
          severity: formModal.severity || '一般',
          urgency: formModal.urgency || '中',
          submitEls: isSup ? (ctx.currentSupplier?.elsAccount || '31015852') : '31088801',
          submitter: actor,
          expectDate: formModal.expectDate || '2026-12-12',
          completeTime: '',
          ratingSpeed: 0,
          ratingQuality: 0,
          ratingAttitude: 0,
          createdBy: actor,
          createdDate: now,
          updatedBy: actor,
          updatedDate: now,
          content: formModal.content || '',
          messages: [],
        });
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/workorder/create',
          content: `新建支持工单草稿 ${woNo}：${formModal.title.trim()}`,
          docNo: woNo,
          actionType: '新建工单',
        });
      }
      return prev;
    });

    setFormModal(null);
    ctx.notify(isEdit ? '新建工单修改已保存' : '支持工单已保存为「新建」草稿，可编辑或点击【提交确认】');
  };

  const transitionWorkOrder = (wo, nextStatus, { note = '', handler, solution, ratings } = {}) => {
    const now = NOW_STR();
    commit(prev => {
      const target = (prev.workOrders || []).find(w => w.id === wo.id);
      if (!target) return prev;
      target.status = nextStatus;
      if (handler) target.handler = handler;
      if (solution !== undefined) target.solution = solution;
      if (nextStatus === '已关闭') {
        target.completeTime = now;
        if (ratings) {
          target.ratingSpeed = ratings.ratingSpeed;
          target.ratingQuality = ratings.ratingQuality;
          target.ratingAttitude = ratings.ratingAttitude;
        }
      }
      target.updatedBy = actor;
      target.updatedDate = now;
      if (!Array.isArray(target.messages)) target.messages = [];
      if (note) {
        target.messages.push({
          sender: actor,
          time: now,
          text: note,
          self: true,
        });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/workorder/transition',
        content: `工单 ${target.woNo} 状态流转至「${nextStatus}」${note ? `：${note}` : ''}`,
        docNo: target.woNo,
        actionType: `工单${nextStatus}`,
      });
      pushMessage(prev, {
        sender: actor,
        receiverRole: 'buyer',
        title: `【工单进展】${target.woNo} 已进入「${nextStatus}」`,
        content: note || target.title,
        bizType: '工单管理',
        actionType: nextStatus,
        route: 'workOrders',
        docNo: target.woNo,
      });
      return prev;
    });
    ctx.notify(`工单 ${wo.woNo} 已流转至「${nextStatus}」`);
  };

  const renderWorkflowActions = row => {
    const acts = [];
    if (row.status === '新建') {
      acts.push({
        label: '提交确认',
        tone: 'primary',
        onClick: () =>
          transitionWorkOrder(row, '确认中', {
            handler: row.handler && row.handler !== '待分配' ? row.handler : '实施顾问_周工',
            note: '工单已提交确认，等待实施团队受理。',
          }),
      });
    } else if (row.status === '确认中') {
      acts.push({
        label: '受理处理',
        tone: 'primary',
        onClick: () =>
          transitionWorkOrder(row, '处理中', {
            handler: row.handler && row.handler !== '待分配' ? row.handler : actor,
            note: '已受理该工单并启动排查与配置处理。',
          }),
      });
    } else if (row.status === '处理中') {
      acts.push({
        label: '填写方案并转待验证',
        tone: 'primary',
        onClick: () =>
          setSolveModal({
            id: row.id,
            woNo: row.woNo,
            handler: row.handler || actor,
            solution: row.solution || '',
          }),
      });
    } else if (row.status === '待验证') {
      acts.push(
        {
          label: '验证关闭(评分)',
          tone: 'primary',
          onClick: () =>
            setCloseModal({
              id: row.id,
              woNo: row.woNo,
              ratingSpeed: 5,
              ratingQuality: 5,
              ratingAttitude: 5,
              comment: '问题已按预期解决，验证通过。',
            }),
        },
        {
          label: '退回重处理',
          onClick: () =>
            transitionWorkOrder(row, '处理中', {
              note: '验证未通过，退回处理中请继续完善方案。',
            }),
        }
      );
    }
    return acts;
  };

  if (curDetail) {
    return (
      <>
        <QqtDetailShell
          title="支持工单详情"
          subtitle={curDetail.woNo}
          status={curDetail.status}
          copyValue={curDetail.woNo}
          onBack={() => setDetailId(null)}
          actions={[
            ...(curDetail.status === '新建'
              ? [{ label: '编辑', onClick: () => setFormModal({ ...curDetail }) }]
              : []),
            ...renderWorkflowActions(curDetail),
          ]}
        >
          <QqtTabs
            active={tab}
            onChange={setTab}
            tabs={[
              { key: 'base', label: '基本信息与方案' },
              { key: 'chat', label: '沟通记录', badge: curDetail.messages?.length || 0 },
            ]}
          />
          <div className="p-4">
            {tab === 'base' ? (
              <div className="space-y-4">
                <QqtFormGrid
                  values={curDetail}
                  fields={[
                    { key: 'woNo', label: '工单单号' },
                    { key: 'title', label: '工单标题', span: 2 },
                    { key: 'submitter', label: '提交人' },
                    { key: 'submitEls', label: '提交方ELS账号' },
                    { key: 'status', label: '工单状态', render: v => <QqtStatusBadge value={v} /> },
                    { key: 'woType', label: '工单类型' },
                    { key: 'bizModule', label: '业务模块' },
                    { key: 'menuName', label: '菜单名称' },
                    { key: 'handler', label: '工单处理人' },
                    { key: 'severity', label: '严重程度', render: v => <QqtStatusBadge value={v} /> },
                    { key: 'urgency', label: '紧急程度', render: v => <QqtStatusBadge value={v} /> },
                    { key: 'expectDate', label: '期望完成时间' },
                    { key: 'completeTime', label: '实际办结时间' },
                    { key: 'createdDate', label: '创建时间' },
                  ]}
                />
                <div className="border border-[#e8e8e8] p-3 rounded bg-white">
                  <div className="font-semibold text-[12.5px] mb-1.5 text-[#595959]">问题描述</div>
                  <p className="m-0 text-[13px] whitespace-pre-wrap">{curDetail.content || '—'}</p>
                </div>
                <div className="border border-[#e8e8e8] p-3 rounded bg-[#fafcff]">
                  <div className="font-semibold text-[12.5px] mb-1.5 text-[#0958d9]">处理方案与实施结果</div>
                  <p className="m-0 text-[13px] whitespace-pre-wrap">{curDetail.solution || '尚未填写处理方案'}</p>
                </div>
                {curDetail.status === '已关闭' && (
                  <div className="border border-[#b7eb8f] bg-[#f6ffed]/60 p-3.5 rounded">
                    <div className="font-semibold text-[13px] text-[#389e0d] mb-2 flex items-center gap-1.5">
                      <CheckCircle2 size={15} /> 服务满意度评价（办结时间：{curDetail.completeTime || '—'}）
                    </div>
                    <div className="max-w-md">
                      <StarRatingRow label="处理速度" value={curDetail.ratingSpeed || 0} readOnly />
                      <StarRatingRow label="服务质量" value={curDetail.ratingQuality || 0} readOnly />
                      <StarRatingRow label="服务态度" value={curDetail.ratingAttitude || 0} readOnly />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-[#f5f7fa] border border-[#e8e8e8] rounded p-4 space-y-3 min-h-[240px]">
                  {(curDetail.messages || []).map((m, idx) => (
                    <div key={idx} className={`flex flex-col ${m.self ? 'items-end' : 'items-start'}`}>
                      <span className="text-[11px] text-[#8c8c8c] mb-1">{m.time} · {m.sender}</span>
                      <div
                        className={`px-3.5 py-2 rounded-[6px] max-w-[72%] text-[13px] ${
                          m.self ? 'bg-[#95ec69] text-[#1f1f1f]' : 'bg-white border border-[#e8e8e8]'
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  ))}
                  {(!curDetail.messages || curDetail.messages.length === 0) && <QqtEmpty text="暂无沟通记录" />}
                </div>
                {curDetail.status !== '已关闭' && (
                  <div className="flex items-center gap-2">
                    <input
                      value={reply}
                      onChange={e => setReply(e.target.value)}
                      placeholder="输入工单回复消息..."
                      className="qqt-input flex-1"
                    />
                    <QqtButton
                      tone="primary"
                      icon={Send}
                      disabled={!reply.trim()}
                      onClick={() => {
                        const now = NOW_STR();
                        commit(prev => {
                          const target = (prev.workOrders || []).find(w => w.id === curDetail.id);
                          if (target) {
                            if (!Array.isArray(target.messages)) target.messages = [];
                            target.messages.push({
                              sender: actor,
                              time: now,
                              text: reply.trim(),
                              self: true,
                            });
                            target.updatedBy = actor;
                            target.updatedDate = now;
                          }
                          return prev;
                        });
                        setReply('');
                        ctx.notify('工单回复消息已发送');
                      }}
                    >
                      回复消息
                    </QqtButton>
                  </div>
                )}
              </div>
            )}
          </div>
        </QqtDetailShell>

        {renderSharedDialogs()}
      </>
    );
  }

  function renderSharedDialogs() {
    return (
      <>
        {/* 新建 / 编辑支持工单弹窗 */}
        {formModal && (
          <QqtDialog
            open
            title={formModal.id ? `编辑新建工单 · ${formModal.woNo}` : '新增支持工单（默认新建状态）'}
            width={740}
            onClose={() => { setFormErrors({}); setFormModal(null); }}
            footer={
              <>
                <QqtButton onClick={() => { setFormErrors({}); setFormModal(null); }}>取消</QqtButton>
                <QqtButton tone="primary" onClick={handleSaveForm}>
                  {formModal.id ? '保存修改' : '保存为新建'}
                </QqtButton>
              </>
            }
          >
            <QqtFormGrid
              editable
              values={formModal}
              errors={formErrors}
              onChange={(k, v) => {
                if (formErrors[k]) setFormErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
                setFormModal(old => ({ ...old, [k]: v }));
              }}
              fields={[
                { key: 'title', label: '工单标题', required: true, span: 3 },
                { key: 'bizModule', label: '业务模块', type: 'select', options: ['供应商管理', '寻源协同', '订单协同', '物流协同', '财务协同', '绩效管理', '系统管理'] },
                { key: 'menuName', label: '菜单名称' },
                { key: 'woType', label: '工单类型', type: 'select', options: ['缺陷反馈', '功能咨询', '需求优化', '接口联调'] },
                { key: 'severity', label: '严重程度', type: 'select', options: ['紧急', '重要', '一般'] },
                { key: 'urgency', label: '紧急程度', type: 'select', options: ['高', '中', '低'] },
                { key: 'expectDate', label: '期望完成时间', type: 'date' },
                { key: 'content', label: '问题描述', type: 'textarea', span: 3 },
              ]}
            />
          </QqtDialog>
        )}

        {/* 填写处理方案并转待验证弹窗 */}
        {solveModal && (
          <QqtDialog
            open
            title={`提交处理方案 · ${solveModal.woNo}`}
            width={560}
            onClose={() => { setSolveError(''); setSolveModal(null); }}
            footer={
              <>
                <QqtButton onClick={() => { setSolveError(''); setSolveModal(null); }}>取消</QqtButton>
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    if (!solveModal.solution?.trim()) {
                      setSolveError('请填写处理方案与实施说明');
                      ctx.notify('请填写处理方案与实施说明后再提交', 'error');
                      return;
                    }
                    setSolveError('');
                    const wo = workOrders.find(w => w.id === solveModal.id);
                    if (wo) {
                      transitionWorkOrder(wo, '待验证', {
                        handler: solveModal.handler || actor,
                        solution: solveModal.solution.trim(),
                        note: `处理方案已提交待验证：${solveModal.solution.trim()}`,
                      });
                    }
                    setSolveModal(null);
                  }}
                >
                  提交并转待验证
                </QqtButton>
              </>
            }
          >
            <div className="space-y-3 text-[13px]">
              <label className="block">
                <span className="block mb-1 text-[#595959]">处理负责人：</span>
                <input
                  value={solveModal.handler}
                  onChange={e => setSolveModal(old => ({ ...old, handler: e.target.value }))}
                  className="qqt-input w-full"
                />
              </label>
              <label className="block">
                <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>处理方案与实施说明：</span>
                <textarea
                  rows={4}
                  value={solveModal.solution}
                  onChange={e => {
                    if (solveError) setSolveError('');
                    setSolveModal(old => ({ ...old, solution: e.target.value }));
                  }}
                  placeholder="请详细填写根因定位、配置变更或接口联调结果..."
                  className={`qqt-input w-full ${solveError ? '!border-[#ff4d4f]' : ''}`}
                />
                {solveError && <div className="qqt-form-error">{solveError}</div>}
              </label>
            </div>
          </QqtDialog>
        )}

        {/* 关闭前3维满意度评分弹窗 */}
        {closeModal && (
          <QqtDialog
            open
            title={`验证关闭与服务满意度评分 · ${closeModal.woNo}`}
            width={500}
            onClose={() => setCloseModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setCloseModal(null)}>取消</QqtButton>
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    const wo = workOrders.find(w => w.id === closeModal.id);
                    if (wo) {
                      transitionWorkOrder(wo, '已关闭', {
                        ratings: {
                          ratingSpeed: closeModal.ratingSpeed,
                          ratingQuality: closeModal.ratingQuality,
                          ratingAttitude: closeModal.ratingAttitude,
                        },
                        note: `验证通过并关闭工单（速度${closeModal.ratingSpeed}星 / 质量${closeModal.ratingQuality}星 / 态度${closeModal.ratingAttitude}星）。${closeModal.comment || ''}`,
                      });
                    }
                    setCloseModal(null);
                  }}
                >
                  提交评分并关闭工单
                </QqtButton>
              </>
            }
          >
            <div className="space-y-3">
              <div className="p-3 border border-[#e8e8e8] rounded bg-[#fafafa]">
                <StarRatingRow
                  label="处理速度满意度"
                  value={closeModal.ratingSpeed}
                  onChange={v => setCloseModal(old => ({ ...old, ratingSpeed: v }))}
                />
                <StarRatingRow
                  label="服务质量满意度"
                  value={closeModal.ratingQuality}
                  onChange={v => setCloseModal(old => ({ ...old, ratingQuality: v }))}
                />
                <StarRatingRow
                  label="服务态度满意度"
                  value={closeModal.ratingAttitude}
                  onChange={v => setCloseModal(old => ({ ...old, ratingAttitude: v }))}
                />
              </div>
              <label className="block text-[13px]">
                <span className="block mb-1 text-[#595959]">验证评价备注：</span>
                <textarea
                  rows={2}
                  value={closeModal.comment}
                  onChange={e => setCloseModal(old => ({ ...old, comment: e.target.value }))}
                  className="qqt-input w-full h-auto py-1.5"
                />
              </label>
            </div>
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(deleteTarget)}
          title="删除新建工单确认"
          message={deleteTarget ? `确认删除新建工单 ${deleteTarget.woNo}？` : ''}
          description="删除后无法恢复，仅新建态草稿工单支持删除。"
          tone="danger"
          confirmText="确认删除"
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => {
            if (!deleteTarget) return;
            commit(prev => {
              prev.workOrders = (prev.workOrders || []).filter(w => w.id !== deleteTarget.id);
              appendAuditLog(prev, {
                user: actor,
                method: 'DELETE /srm/workorder/delete',
                content: `删除新建工单 ${deleteTarget.woNo}`,
                docNo: deleteTarget.woNo,
                actionType: '删除工单',
              });
              return prev;
            });
            ctx.notify(`新建工单 ${deleteTarget.woNo} 已删除`);
          }}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="WorkOrderList"
        caption="支持工单管理"
        rows={workOrders}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '确认中', label: '确认中' },
          { key: '处理中', label: '处理中' },
          { key: '待验证', label: '待验证' },
          { key: '已关闭', label: '已关闭' },
        ]}
        queryFields={[
          { key: 'comp', label: '公司名称', placeholder: '请输入公司名称', keys: ['companyName'] },
          { key: 'kw', label: '关键字', placeholder: '请输入工单单号/工单标题/处理人', keys: ['woNo', 'title', 'handler'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '+ 新增工单', tone: 'primary', onClick: openCreateModal },
          { label: '导出工单', onClick: () => exportCsv('支持工单台账') },
        ]}
        columns={[
          { key: 'elsAccount', title: 'ELS账号', width: 105 },
          { key: 'companyName', title: '公司名称', width: 205 },
          { key: 'projectName', title: '项目名称', width: 165 },
          { key: 'woNo', title: '工单单号', width: 170, onClick: r => { setTab('base'); setDetailId(r.id); } },
          { key: 'title', title: '工单标题', width: 250 },
          { key: 'bizModule', title: '业务模块', width: 105 },
          { key: 'woType', title: '工单类型', width: 100 },
          { key: 'status', title: '工单状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
          { key: 'handler', title: '工单处理人', width: 125 },
          { key: 'severity', title: '严重程度', width: 90, render: v => <QqtStatusBadge value={v} /> },
          { key: 'urgency', title: '紧急程度', width: 90, render: v => <QqtStatusBadge value={v} /> },
          { key: 'expectDate', title: '期望完成时间', width: 120 },
          { key: 'completeTime', title: '办结时间', width: 160 },
          { key: 'createdBy', title: '创建人', width: 130 },
          { key: 'createdDate', title: '创建时间', width: 160 },
        ]}
        actionWidth={280}
        rowActions={row => {
          const isNew = row.status === '新建';
          const flowActs = renderWorkflowActions(row);
          return [
            { label: '查看', onClick: () => { setTab('base'); setDetailId(row.id); } },
            ...(isNew
              ? [
                  { label: '编辑', onClick: () => setFormModal({ ...row }) },
                  ...flowActs,
                  { label: '删除', danger: true, onClick: () => setDeleteTarget(row) },
                ]
              : flowActs),
          ];
        }}
      />

      {renderSharedDialogs()}
    </>
  );
}

/* ========================= 3. 投诉与建议 ========================= */
export function AdvicePage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);

  const [createOpen, setCreateOpen] = useState(false);
  const [adviceErrors, setAdviceErrors] = useState({});
  const [draft, setDraft] = useState({
    projectName: '阳光采购廉洁与体验箱',
    needCallback: '是',
    title: '',
    content: '',
  });
  const [viewId, setViewId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [replyError, setReplyError] = useState('');

  const advices = state.advices || [];
  const activeAdvice = advices.find(a => a.id === viewId);

  const openDetail = row => {
    setViewId(row.id);
    setReplyError('');
    setReplyText(row.reply && row.reply !== '待处理' ? row.reply : '');
  };

  const handleCreate = () => {
    const errs = {};
    if (!draft.projectName?.trim()) errs.projectName = '请输入项目名称';
    if (!draft.title?.trim()) errs.title = '请输入单据标题';
    if (Object.keys(errs).length > 0) {
      setAdviceErrors(errs);
      const labels = { projectName: '项目名称', title: '单据标题' };
      ctx.notify(`请完善必填项：${Object.keys(errs).map(k => labels[k]).join('、')}`, 'error');
      return;
    }
    setAdviceErrors({});
    const now = NOW_STR();
    const isSup = ctx.role === 'supplier';
    const docNo = nextDocNo('TS', advices.map(a => a.docNo));

    commit(prev => {
      if (!Array.isArray(prev.advices)) prev.advices = [];
      prev.advices.unshift({
        id: `ADV-${Date.now()}`,
        elsAccount: isSup ? (ctx.currentSupplier?.elsAccount || '31015852') : '31088801',
        companyName: isSup ? (ctx.currentSupplier?.name || '协同供应商') : '深圳强盛科技股份有限公司',
        projectName: draft.projectName.trim() || '阳光采购廉洁与体验箱',
        projectType: 'SRM门户',
        docNo,
        status: '新建',
        title: draft.title.trim(),
        content: draft.content.trim() || draft.title.trim(),
        needCallback: draft.needCallback || '是',
        handler: '',
        handleTime: '',
        reply: '待处理',
        createdBy: actor,
        createdDate: now,
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/advice/create',
        content: `提交意见建议单 ${docNo}：${draft.title.trim()}`,
        docNo,
        actionType: '提交意见建议',
      });
      return prev;
    });

    setDraft({ projectName: '阳光采购廉洁与体验箱', needCallback: '是', title: '', content: '' });
    setCreateOpen(false);
    ctx.notify(`意见建议单 ${docNo} 已提交`);
  };

  const handleTransitionAdvice = (adv, nextStatus) => {
    if (nextStatus === '已关闭' && !replyText.trim()) {
      setReplyError('请填写正式处理回复内容');
      ctx.notify('关闭前请填写正式处理回复内容', 'error');
      return;
    }
    setReplyError('');
    const now = NOW_STR();
    const finalReply = replyText.trim() || (nextStatus === '处理中' ? '已受理并转交相关部门核查跟进' : adv.reply);

    commit(prev => {
      const target = (prev.advices || []).find(a => a.id === adv.id);
      if (!target) return prev;
      target.status = nextStatus;
      target.handler = actor;
      target.handleTime = now;
      target.reply = finalReply;

      if (target.elsAccount && target.elsAccount !== '31088801') {
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: target.elsAccount,
          title: `【意见建议${nextStatus}】${target.docNo} ${target.title}`,
          content: `处理回复：${finalReply}`,
          bizType: '投诉与建议',
          actionType: nextStatus,
          route: 'advices',
          docNo: target.docNo,
        });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/advice/handle',
        content: `意见建议 ${target.docNo} 转为「${nextStatus}」，回复：${finalReply}`,
        docNo: target.docNo,
        actionType: nextStatus === '已关闭' ? '回复并关闭建议' : '受理建议',
      });
      return prev;
    });

    ctx.notify(`单据 ${adv.docNo} 已转为「${nextStatus}」`);
    if (nextStatus === '已关闭') setViewId(null);
  };

  return (
    <>
      <StandardListPage
        tableCode="AdviceList"
        caption="投诉与建议"
        rows={advices}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '处理中', label: '处理中' },
          { key: '已关闭', label: '已关闭' },
        ]}
        queryFields={[
          { key: 'comp', label: '公司名称', placeholder: '请输入公司名称', keys: ['companyName'] },
          { key: 'kw', label: '关键字', placeholder: '请输入单号/标题/内容', keys: ['docNo', 'title', 'content', 'projectName'] },
        ]}
        toolbarActions={[{ label: '+ 新增建议/投诉', tone: 'primary', onClick: () => setCreateOpen(true) }]}
        columns={[
          { key: 'elsAccount', title: 'ELS账号', width: 110 },
          { key: 'companyName', title: '公司名称', width: 215 },
          { key: 'projectName', title: '项目名称', width: 175 },
          { key: 'docNo', title: '单据单号', width: 150, onClick: r => openDetail(r) },
          { key: 'status', title: '单据状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
          { key: 'title', title: '单据标题', width: 280 },
          { key: 'needCallback', title: '是否回传', width: 90, align: 'center', render: v => <QqtStatusBadge value={v} /> },
          { key: 'handler', title: '受理人', width: 135 },
          { key: 'reply', title: '处理回复', width: 230 },
          { key: 'createdBy', title: '创建人', width: 120 },
          { key: 'createdDate', title: '创建时间', width: 160 },
        ]}
        actionWidth={150}
        rowActions={row => [
          { label: row.status === '已关闭' ? '查看详情' : '查看 / 处理', onClick: () => openDetail(row) },
        ]}
      />

      {/* 新建意见建议弹窗（完整字段） */}
      {createOpen && (
        <QqtDialog
          open
          title="新增廉洁投诉与协同建议"
          width={700}
          onClose={() => { setAdviceErrors({}); setCreateOpen(false); }}
          footer={
            <>
              <QqtButton onClick={() => { setAdviceErrors({}); setCreateOpen(false); }}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleCreate}>
                提交保存
              </QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            columns={2}
            values={draft}
            errors={adviceErrors}
            onChange={(k, v) => {
              if (adviceErrors[k]) setAdviceErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
              setDraft(old => ({ ...old, [k]: v }));
            }}
            fields={[
              { key: 'projectName', label: '项目名称', required: true },
              { key: 'needCallback', label: '是否需要回传', type: 'select', options: ['是', '否'] },
              { key: 'title', label: '单据标题', required: true, span: 3, placeholder: '请输入建议或投诉主题...' },
              { key: 'content', label: '详细内容描述', type: 'textarea', span: 3, placeholder: '请详细描述场景、业务单号或改进建议...' },
            ]}
          />
        </QqtDialog>
      )}

      {/* 意见建议详情与采方受理/回复关闭弹窗 */}
      {activeAdvice && (
        <QqtDialog
          open
          title={`意见建议详情 · ${activeAdvice.docNo}`}
          width={720}
          onClose={() => setViewId(null)}
          footer={
            <>
              <QqtButton onClick={() => setViewId(null)}>关闭</QqtButton>
              {ctx.role === 'buyer' && activeAdvice.status === '新建' && (
                <QqtButton onClick={() => handleTransitionAdvice(activeAdvice, '处理中')}>
                  受理（转处理中）
                </QqtButton>
              )}
              {ctx.role === 'buyer' && activeAdvice.status !== '已关闭' && (
                <QqtButton
                  tone="primary"
                  onClick={() => handleTransitionAdvice(activeAdvice, '已关闭')}
                >
                  回复并关闭
                </QqtButton>
              )}
            </>
          }
        >
          <div className="space-y-4">
            <QqtFormGrid
              values={activeAdvice}
              fields={[
                { key: 'docNo', label: '单据单号' },
                { key: 'status', label: '单据状态', render: v => <QqtStatusBadge value={v} /> },
                { key: 'needCallback', label: '是否回传', render: v => <QqtStatusBadge value={v} /> },
                { key: 'companyName', label: '提交企业', span: 2 },
                { key: 'elsAccount', label: 'ELS账号' },
                { key: 'projectName', label: '项目名称', span: 2 },
                { key: 'createdBy', label: '创建人' },
                { key: 'createdDate', label: '创建时间' },
                { key: 'handler', label: '受理人' },
                { key: 'handleTime', label: '处理时间' },
              ]}
            />
            <div className="p-3 border border-[#e8e8e8] rounded bg-[#fafafa]">
              <div className="font-semibold text-[13px] mb-1">{activeAdvice.title}</div>
              <p className="m-0 text-[12.5px] text-[#595959] whitespace-pre-wrap">{activeAdvice.content || activeAdvice.title}</p>
            </div>
            {ctx.role === 'buyer' && activeAdvice.status !== '已关闭' ? (
              <label className="block text-[13px]">
                <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>采方受理回复内容：</span>
                <textarea
                  rows={3}
                  value={replyText}
                  onChange={e => {
                    if (replyError) setReplyError('');
                    setReplyText(e.target.value);
                  }}
                  placeholder="请输入受理意见或正式处理答复（点击「回复并关闭」将同步回传给提单方）..."
                  className={`qqt-input w-full ${replyError ? '!border-[#ff4d4f]' : ''}`}
                />
                {replyError && <div className="qqt-form-error">{replyError}</div>}
              </label>
            ) : (
              <div className="p-3 border border-[#b7eb8f] bg-[#f6ffed]/60 rounded text-[12.5px]">
                <div className="font-semibold text-[#389e0d] mb-1">官方处理回复</div>
                <div>{activeAdvice.reply || '待处理'}</div>
              </div>
            )}
          </div>
        </QqtDialog>
      )}
    </>
  );
}
