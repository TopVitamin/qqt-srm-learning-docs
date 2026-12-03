import { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRightLeft, Download, History, Plus, RefreshCw, Send,
  Settings2, ShoppingBag, Split, Trash2, Undo2, Upload,
} from 'lucide-react';
import { QqtButton, QqtDialog, QqtSelect } from '../../components/Primitives';
import { exportRowsToCsv, QqtDataTable } from '../../components/DataGrid';
import { QqtAccordion, QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { ColumnSettingModal, PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog, checkSupplierFrozen, getActor, nextDocNo, NOW_STR,
  selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';

/* 浅粉底受控列样式 */
function PinkCell({ children, isLink, onClick }) {
  return (
    <div className="-mx-2 -my-1 px-2 py-1 bg-[#fdeeee] border-l-2 border-[#ffccc7] rounded-[1px]">
      {isLink ? (
        <button type="button" onClick={e => { e.stopPropagation(); onClick?.(); }} className="qqt-link font-medium">
          {children}
        </button>
      ) : (
        <span className="text-[#a8071a] font-medium">{children || '—'}</span>
      )}
    </div>
  );
}

/* ============================================================================
 * 1. 采购申请管理（purchaseRequests）
 *    - 10 状态 Tab、21 列宽表、17 字段标准头信息、入池自动判价分流
 *    - 修复 P0-DS01/DS02/DS04：useDocRouteSync、QqtAttachmentPanel、needApproval 分流审批中心、退回态可编辑重提
 * ============================================================================ */

const PR_STATUS_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '作废', label: '作废' },
  { key: '部分退回', label: '部分退回' },
  { key: '已转需求', label: '已转需求' },
  { key: '全部退回', label: '全部退回' },
  { key: '预算校验通过', label: '预算校验通过' },
  { key: '预算校验失败', label: '预算校验失败' },
  { key: '无需预算校验', label: '无需预算校验' },
  {
    key: '预算校验通过且审批通过',
    label: '预算校验通过且审批...',
    match: r => r.status === '预算校验通过且审批通过' || (r.isPlanned === '是' && r.approvalStatus === '审批通过'),
  },
];

const EDITABLE_PR_STATUSES = new Set(['新建', '部分退回', '全部退回', '已驳回']);

export function PurchaseRequestsPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [mode, setMode] = useState('list'); // 'list' | 'detail' | 'edit' | 'create'
  const [activeId, setActiveId] = useState(null);
  const [subTab, setSubTab] = useState('items');
  const [matPickerOpen, setMatPickerOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [auditModalDoc, setAuditModalDoc] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.purchaseRequests,
    (r, id) => r.id === id || r.prNo === id,
    hit => {
      setActiveId(hit.id);
      setMode('detail');
    },
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const currentPr = useMemo(
    () => state.purchaseRequests.find(r => r.id === activeId),
    [state.purchaseRequests, activeId]
  );

  const defaultCompany = orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司';
  const defaultPurchaseOrg = orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心';
  const defaultFactory = orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂';
  const defaultStorage = orgOpts.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓';

  const openCreate = () => {
    const newNo = nextDocNo('PR', state.purchaseRequests.map(r => r.prNo));
    setDraft({
      id: `PR-${Date.now()}`,
      prNo: newNo,
      reqType: '生产性BOM备料',
      status: '新建',
      title: '强盛2027春季PD3.1多口桌面充试产IC与结构件请购单',
      sourceType: 'SRM',
      matCodeRequired: '是',
      companyCode: defaultCompany,
      reqDate: TODAY,
      dept: '802_供应链计划部(PMC)',
      applicant: actor,
      buyerOwner: state.buyerAccounts[1]?.accountCode || actor,
      paymentStatus: '未付清',
      isPlanned: '是',
      needApproval: '是',
      approvalStatus: '未审批',
      purchaseMode: '集中采购',
      purchaseOrg: defaultPurchaseOrg,
      remark: '提交需求池后自动校验有效价格记录分流待订单或待寻源',
      createdBy: actor,
      createdDate: NOW_STR(),
      updatedBy: actor,
      updatedDate: NOW_STR(),
      erpSync: '待同步',
      erpMsg: '—',
      mallSync: '无需同步',
      mallMsg: '—',
      items: [
        {
          lineNo: 10,
          lineStatus: '新建',
          factory: defaultFactory,
          storageLocation: defaultStorage,
          purchaseType: '标准采购',
          materialGroup: '功率半导体',
          materialCode: 'IC-GAN-0650',
          materialName: 'GaN氮化镓功率芯片',
          materialSpec: 'DFN8×8 / 650V 150mΩ / 高频合封',
          qty: 4000,
          orderedQty: 0,
          unit: '颗',
          reqDate: '2026-12-22',
          estPrice: 12.50,
        },
        {
          lineNo: 20,
          lineStatus: '新建',
          factory: defaultFactory,
          storageLocation: defaultStorage,
          purchaseType: '设备资产采购',
          materialGroup: '产线非标测试设备',
          materialCode: 'EQP-ATE-PD31',
          materialName: 'PD3.1多协议快充自动化综合测试治具',
          materialSpec: '16工位并行 / 自动上传MES',
          qty: 1,
          orderedQty: 0,
          unit: '台',
          reqDate: '2026-12-30',
          estPrice: 46000.00,
        },
      ],
      attachments: [],
    });
    setSubTab('items');
    setMode('create');
  };

  const openEdit = row => {
    setDraft(structuredClone({
      ...row,
      matCodeRequired: row.matCodeRequired || '是',
      buyerOwner: row.buyerOwner || state.buyerAccounts[1]?.accountCode || actor,
      attachments: row.attachments || [],
    }));
    setActiveId(row.id);
    setSubTab('items');
    setMode('edit');
  };

  const triggerPrSubmit = (prId, prObj) => {
    // 若存在已退回行，先重置为新建以便重新分流入池
    commit(prev => {
      const target = prev.purchaseRequests.find(r => r.id === prId);
      if (target) {
        target.items = (target.items || []).map(ln => (
          ln.lineStatus === '已退回' ? { ...ln, lineStatus: '新建' } : ln
        ));
      }
      return prev;
    });

    if (prObj.needApproval === '是') {
      dispatch({ type: 'SUBMIT_PR_APPROVAL', id: prId, actor });
      ctx?.notify?.(`采购申请 ${prObj.prNo} 已提交内部审批流，已推送至【审批中心-待办审批】核准后入需求池`);
    } else {
      dispatch({ type: 'SUBMIT_PR_TO_POOL', id: prId, actor });
      const orderCnt = (prObj.items || []).filter(it =>
        state.priceRecords.some(p => p.materialCode === it.materialCode && p.status === '生效' && (!p.validTo || p.validTo >= TODAY))
      ).length;
      const srcCnt = (prObj.items || []).length - orderCnt;
      ctx?.notify?.(`申请单 ${prObj.prNo} 已直通转入需求池：${orderCnt} 行进入【待订单】、${srcCnt} 行进入【待寻源】`);
    }
  };

  const saveDraftToStore = (submitAfter = false) => {
    if (!draft?.title?.trim()) {
      ctx?.notify?.('请填写采购申请标题', 'warn');
      return;
    }
    if (!draft?.items?.length) {
      ctx?.notify?.('请至少维护一条采购申请行明细', 'warn');
      return;
    }
    if (draft.items.some(it => Number(it.qty) <= 0)) {
      ctx?.notify?.('每行采购申请数量必须大于 0', 'warn');
      return;
    }
    const targetId = draft.id;
    const savedDoc = {
      ...draft,
      updatedBy: actor,
      updatedDate: NOW_STR(),
    };
    commit(prev => {
      const idx = prev.purchaseRequests.findIndex(r => r.id === targetId);
      if (idx >= 0) prev.purchaseRequests[idx] = savedDoc;
      else prev.purchaseRequests.unshift(savedDoc);
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/pr/save',
        content: `${idx >= 0 ? '编辑保存' : '新建'}采购申请 ${savedDoc.prNo}（共 ${savedDoc.items.length} 行）`,
        docNo: savedDoc.prNo,
        actionType: idx >= 0 ? '编辑申请' : '新建申请',
      });
      return prev;
    });

    if (submitAfter) {
      triggerPrSubmit(targetId, savedDoc);
    } else {
      ctx?.notify?.(`采购申请 ${savedDoc.prNo} 已保存`);
    }
    setActiveId(targetId);
    setMode('detail');
  };

  if (mode !== 'list') {
    const editable = mode === 'create' || mode === 'edit';
    const doc = editable ? draft : currentPr;
    if (!doc) {
      return null;
    }
    const files = doc.attachments || [];
    const canEditOrResubmit = EDITABLE_PR_STATUSES.has(doc.status);

    const headFields = [
      { key: 'prNo', label: '申请单编号', readOnly: true },
      { key: 'reqType', label: '采购申请类型', required: true, type: 'select', options: ['生产性BOM备料', '年度项目备料', '研发试产请购', '物资材料', '原料采购', '原辅材料'] },
      { key: 'title', label: '标题', required: true },
      { key: 'status', label: '申请单状态', readOnly: true },
      { key: 'sourceType', label: '来源类型', readOnly: true },
      { key: 'matCodeRequired', label: '物料编号必填', value: doc.matCodeRequired || '是', type: 'select', options: ['是', '否'] },
      { key: 'companyCode', label: '公司代码', required: true, type: 'select', options: orgOpts.companies.map(o => o.value) },
      { key: 'reqDate', label: '申请日期', required: true, type: 'date' },
      { key: 'dept', label: '申请组织', type: 'select', options: ['802_供应链计划部(PMC)', '801_充电研发中心', '804_生产制造一部', '803_来料品质部(IQC)'] },
      { key: 'applicant', label: '申请人' },
      { key: 'buyerOwner', label: '采购负责人', value: doc.buyerOwner || state.buyerAccounts[1]?.accountCode || actor, type: 'select', options: state.buyerAccounts.map(b => b.accountCode) },
      { key: 'paymentStatus', label: '付款状态', readOnly: true },
      { key: 'isPlanned', label: '是否计划内', type: 'switch' },
      { key: 'needApproval', label: '是否审批', type: 'switch' },
      { key: 'purchaseMode', label: '采购方式', type: 'select', options: ['集中采购', '分散采购', '框架协议采购'] },
      { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
      { key: 'approvalStatus', label: '审批状态', readOnly: true },
      { key: 'remark', label: '备注', span: 2 },
    ];

    const lineColumns = [
      {
        key: 'lineStatus',
        title: '采购申请单行状态',
        width: 130,
        render: val => <PinkCell>{val || '新建'}</PinkCell>,
      },
      {
        key: 'factory',
        title: '工厂编码',
        width: 185,
        editable,
        editType: 'select',
        options: orgOpts.factories.map(o => o.value),
      },
      {
        key: 'storageLocation',
        title: '库存地点',
        width: 185,
        editable,
        editType: 'select',
        options: orgOpts.storageLocations.map(o => o.value),
      },
      { key: 'purchaseType', title: '采购类型', width: 120, editable, editType: 'select', options: ['标准采购', '委外/OEM采购', '设备资产采购'] },
      {
        key: 'materialCode',
        title: '物料编码',
        width: 145,
        render: (val, r) => (
          <PinkCell isLink onClick={() => ctx?.notify?.(`物料 ${val}：${r.materialName} (${r.materialSpec || '标准'})`)}>
            {val}
          </PinkCell>
        ),
      },
      { key: 'materialName', title: '物料名称', width: 185 },
      { key: 'materialSpec', title: '物料描述', width: 205 },
      { key: 'materialGroup', title: '物料组', width: 130 },
      { key: 'qty', title: '申请数量', width: 110, type: 'number', editable, editType: 'number', min: 1, summary: 'sum' },
      { key: 'orderedQty', title: '已转单数量', width: 105, type: 'number', summary: 'sum' },
      { key: 'unit', title: '单位', width: 70, align: 'center' },
      { key: 'reqDate', title: '需求日期', width: 135, editable, editType: 'date' },
      { key: 'estPrice', title: '预估单价', width: 110, type: 'number', precision: 2, editable, editType: 'number' },
      {
        key: 'downstreamNo',
        title: '下游单据',
        width: 145,
        render: (_, r) => {
          const no = r.linkedPo || r.linkedEnquiry || r.linkedEb || r.linkedTender;
          if (!no) return '—';
          const targetRoute = r.linkedPo ? 'purchaseOrders' : r.linkedEnquiry ? 'enquiries' : r.linkedEb ? 'ebiddings' : 'tenders';
          return (
            <button type="button" onClick={() => ctx?.navigate?.(targetRoute, no)} className="qqt-link font-mono">
              {no}
            </button>
          );
        },
      },
    ];

    const topActions = editable
      ? [
          { label: '保 存', tone: 'default', onClick: () => saveDraftToStore(false) },
          doc.needApproval === '是'
            ? { label: '提交审批', tone: 'primary', icon: Send, onClick: () => saveDraftToStore(true) }
            : { label: '提交需求池', tone: 'primary', icon: Send, onClick: () => saveDraftToStore(true) },
        ]
      : [
          canEditOrResubmit && { label: '编 辑', tone: 'default', onClick: () => openEdit(doc) },
          canEditOrResubmit && (
            doc.needApproval === '是'
              ? { label: doc.status === '新建' ? '提交审批' : '重新提交审批', tone: 'primary', icon: Send, onClick: () => triggerPrSubmit(doc.id, doc) }
              : { label: doc.status === '新建' ? '提交需求池' : '重新提交入池', tone: 'primary', icon: Send, onClick: () => triggerPrSubmit(doc.id, doc) }
          ),
          { label: '跳转需求池', tone: 'default', onClick: () => ctx?.navigate?.('demandPool') },
          { label: '操作日志', tone: 'default', icon: History, onClick: () => setAuditModalDoc(doc) },
          { label: '单据联查', tone: 'default', onClick: () => ctx?.openDocTrace?.(doc.prNo) },
          { label: '查看流程', tone: 'default', onClick: () => ctx?.openBpmFlow?.({ docNo: doc.prNo, bizType: '采购申请审批流', status: doc.approvalStatus }) },
        ];

    return (
      <>
        <QqtDetailShell
          title={mode === 'create' ? '新增采购申请' : mode === 'edit' ? `编辑采购申请 · ${doc.prNo}` : `采购申请详情 · ${doc.prNo}`}
          subtitle={doc.companyCode}
          status={doc.status}
          copyValue={doc.prNo}
          onBack={clearRouteDoc}
          actions={topActions}
        >
          <div className="p-3.5 bg-[#f5f7fa]">
            <QqtAccordion title="基本信息" defaultOpen>
              <QqtFormGrid
                fields={headFields}
                values={doc}
                editable={editable}
                onChange={(k, v) => setDraft(old => ({ ...old, [k]: v }))}
                onElsClick={ctx?.onElsClick}
              />
            </QqtAccordion>

            <div className="bg-white border border-[#e8e8e8] rounded-[2px]">
              <QqtTabs
                tabs={[
                  { key: 'items', label: '采购申请行信息', badge: doc.items?.length || 0 },
                  { key: 'files', label: '附件', badge: files.length },
                ]}
                active={subTab}
                onChange={setSubTab}
              />
              <div className="p-3">
                {subTab === 'items' ? (
                  <QqtEditableLineTable
                    title="采购申请明细行"
                    columns={lineColumns}
                    rows={doc.items || []}
                    rowKey="lineNo"
                    editable={editable}
                    showSummary
                    onAddRow={editable ? () => setMatPickerOpen(true) : undefined}
                    addLabel="选择主数据物料增行"
                    extraToolbar={editable ? (
                      <QqtButton
                        onClick={() => {
                          const nextLine = (doc.items.reduce((m, i) => Math.max(m, i.lineNo || 0), 0) || 0) + 10;
                          setDraft(old => ({
                            ...old,
                            items: [
                              ...old.items,
                              {
                                lineNo: nextLine,
                                lineStatus: '新建',
                                factory: defaultFactory,
                                storageLocation: defaultStorage,
                                purchaseType: '标准采购',
                                materialGroup: '电子化工辅料',
                                materialCode: 'THM-GEL-30W',
                                materialName: '高导热有机硅灌封胶(AB双组份)',
                                materialSpec: '导热率3.0W/m·K / 10KG桶装',
                                qty: 500,
                                orderedQty: 0,
                                unit: 'KG',
                                reqDate: '2026-12-25',
                                estPrice: 68.00,
                              },
                            ],
                          }));
                        }}
                      >
                        快速添加无价待寻源物料
                      </QqtButton>
                    ) : null}
                    onChangeRow={(rowIdx, key, val) => {
                      setDraft(old => ({
                        ...old,
                        items: old.items.map((it, idx) => (idx === rowIdx ? { ...it, [key]: val } : it)),
                      }));
                    }}
                    onDeleteRow={editable ? row => {
                      setDraft(old => ({ ...old, items: old.items.filter(i => i.lineNo !== row.lineNo) }));
                    } : undefined}
                  />
                ) : (
                  <QqtAttachmentPanel
                    files={files}
                    editable={editable}
                    docNo={doc.prNo}
                    bizType="采购申请"
                    uploader={actor}
                    ctx={ctx}
                    onUpload={entry => {
                      setDraft(old => ({ ...old, attachments: [...(old.attachments || []), entry] }));
                    }}
                    onDelete={(_, idx) => {
                      setDraft(old => ({ ...old, attachments: (old.attachments || []).filter((__, i) => i !== idx) }));
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {matPickerOpen && (
            <PickerModal
              open={matPickerOpen}
              title="选择物料主数据加入采购申请行"
              columns={[
                { key: 'code', title: '物料编码', width: 145 },
                { key: 'name', title: '物料名称', width: 200 },
                { key: 'spec', title: '规格型号', width: 230 },
                { key: 'group', title: '物料组', width: 125 },
                { key: 'unit', title: '单位', width: 70 },
                {
                  key: 'hasPc',
                  title: '生效价格记录',
                  width: 130,
                  render: (_, m) => {
                    const pc = state.priceRecords.find(p => p.materialCode === m.code && p.status === '生效');
                    return pc ? <QqtStatusBadge value={`有价 ¥${pc.priceGross}`} tone="success" /> : <QqtStatusBadge value="无价(待寻源)" tone="warning" />;
                  },
                },
              ]}
              rows={state.materials.filter(m => m.groupDeleted !== '是')}
              rowKey="id"
              onClose={() => setMatPickerOpen(false)}
              onConfirm={picked => {
                let maxLine = draft.items.reduce((m, i) => Math.max(m, i.lineNo || 0), 0);
                const added = picked.map(m => {
                  maxLine += 10;
                  const pc = state.priceRecords.find(p => p.materialCode === m.code && p.status === '生效');
                  return {
                    lineNo: maxLine,
                    lineStatus: '新建',
                    factory: defaultFactory,
                    storageLocation: defaultStorage,
                    purchaseType: m.purchaseType || '标准采购',
                    materialGroup: m.group,
                    materialCode: m.code,
                    materialName: m.name,
                    materialSpec: m.spec,
                    qty: 1000,
                    orderedQty: 0,
                    unit: m.unit,
                    reqDate: '2026-12-26',
                    estPrice: pc ? pc.priceGross : 25.00,
                  };
                });
                setDraft(old => ({ ...old, items: [...old.items, ...added] }));
                ctx?.notify?.(`已添加 ${added.length} 条物料至采购申请行`);
              }}
            />
          )}
        </QqtDetailShell>

        {auditModalDoc && (
          <QqtAuditLogModal
            open={Boolean(auditModalDoc)}
            onClose={() => setAuditModalDoc(null)}
            docNo={auditModalDoc.prNo}
            logs={[
              ...(state.docAuditLogs?.[auditModalDoc.prNo] || []),
              ...(state.auditLogs || []).filter(l => String(l.content || '').includes(auditModalDoc.prNo)),
            ]}
          />
        )}
      </>
    );
  }

  const columns = [
    { key: 'prNo', title: '申请单编号', width: 155, onClick: row => { setActiveId(row.id); setMode('detail'); } },
    { key: 'reqType', title: '采购申请类型', width: 135 },
    { key: 'status', title: '申请单状态', width: 115, render: val => <QqtStatusBadge value={val} /> },
    { key: 'title', title: '标题', width: 255 },
    { key: 'sourceType', title: '来源类型', width: 100 },
    { key: 'companyCode', title: '公司代码', width: 200 },
    { key: 'reqDate', title: '申请日期', width: 115 },
    { key: 'dept', title: '申请部门', width: 165 },
    { key: 'applicant', title: '申请人', width: 140 },
    { key: 'paymentStatus', title: '付款状态', width: 100 },
    { key: 'approvalStatus', title: '审批状态', width: 110, render: val => <QqtStatusBadge value={val} /> },
    { key: 'purchaseOrg', title: '采购组织', width: 185 },
    { key: 'remark', title: '备注', width: 210 },
    { key: 'createdBy', title: '创建人', width: 135 },
    { key: 'createdDate', title: '创建时间', width: 160 },
    { key: 'updatedBy', title: '修改人', width: 135 },
    { key: 'updatedDate', title: '修改时间', width: 160 },
    { key: 'erpSync', title: '接口状态', width: 110, render: val => <QqtStatusBadge value={val} /> },
    { key: 'erpMsg', title: '接口返回信息', width: 145 },
    { key: 'mallSync', title: '商城接口状态', width: 115 },
    { key: 'mallMsg', title: '商城接口返回信息', width: 140 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="PurchaseRequestHeadList"
        caption="采购申请管理列表"
        rows={state.purchaseRequests}
        statusField="status"
        statusTabs={PR_STATUS_TABS}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入标题或采购申请单号', keys: ['prNo', 'title'] },
          {
            key: 'reqType',
            label: '采购申请类型',
            type: 'select',
            options: ['生产性BOM备料', '年度项目备料', '研发试产请购', '物资材料', '原料采购', '原辅材料'],
          },
          { key: 'sourceType', label: '来源类型', type: 'select', options: ['SRM', 'ERP导入'] },
        ]}
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: openCreate },
          { label: '导出', icon: Download, onClick: () => exportCsv('强盛科技_采购申请单') },
          {
            label: '导入',
            icon: Upload,
            onClick: () => {
              const newNo = nextDocNo('PR', state.purchaseRequests.map(r => r.prNo));
              commit(prev => {
                prev.purchaseRequests.unshift({
                  id: `PR-IMP-${Date.now()}`,
                  prNo: newNo,
                  reqType: '原辅材料',
                  status: '新建',
                  title: 'Excel批量导入：USB4全功能连接器与阻燃PC壳月度补货请购',
                  sourceType: 'SRM',
                  companyCode: defaultCompany,
                  reqDate: TODAY,
                  dept: '802_供应链计划部(PMC)',
                  applicant: actor,
                  paymentStatus: '未付清',
                  isPlanned: '是',
                  needApproval: '否',
                  approvalStatus: '无需审批',
                  purchaseMode: '集中采购',
                  purchaseOrg: orgOpts.purchaseOrgs[1]?.value || defaultPurchaseOrg,
                  remark: 'Excel标准模板导入',
                  createdBy: actor,
                  createdDate: NOW_STR(),
                  updatedBy: actor,
                  updatedDate: NOW_STR(),
                  erpSync: '待同步',
                  erpMsg: '—',
                  mallSync: '无需同步',
                  mallMsg: '—',
                  items: [
                    { lineNo: 10, lineStatus: '新建', factory: defaultFactory, storageLocation: defaultStorage, purchaseType: '标准采购', materialGroup: '精密连接器', materialCode: 'CON-USBC-24P', materialName: 'USB4全功能Type-C母座连接器', materialSpec: '24Pin夹板式 / 40Gbps', qty: 15000, orderedQty: 0, unit: 'PCS', reqDate: '2026-12-24', estPrice: 2.35 },
                  ],
                  attachments: [],
                });
                appendAuditLog(prev, { user: actor, method: 'POST /srm/pr/import', content: `Excel导入新建采购申请 ${newNo}`, docNo: newNo, actionType: '导入申请' });
                return prev;
              });
              ctx?.notify?.(`已成功导入采购申请单 ${newNo}（新建状态）`);
            },
          },
          {
            label: '获取ERP数据',
            icon: RefreshCw,
            onClick: () => {
              const newNo = nextDocNo('PR', state.purchaseRequests.map(r => r.prNo));
              commit(prev => {
                prev.purchaseRequests.unshift({
                  id: `PR-ERP-${Date.now()}`,
                  prNo: newNo,
                  reqType: '生产性BOM备料',
                  status: '已转需求',
                  title: 'SAP MRP夜间跑批同步：240W编织线与灌封胶生产请购单',
                  sourceType: 'ERP导入',
                  companyCode: defaultCompany,
                  reqDate: TODAY,
                  dept: '802_供应链计划部(PMC)',
                  applicant: 'SAP_MRP',
                  paymentStatus: '未付清',
                  isPlanned: '是',
                  needApproval: '否',
                  approvalStatus: '无需审批',
                  purchaseMode: '集中采购',
                  purchaseOrg: orgOpts.purchaseOrgs[1]?.value || defaultPurchaseOrg,
                  remark: 'SAP S/4HANA BANFN接口自动拉取入池',
                  createdBy: 'SAP_MRP',
                  createdDate: NOW_STR(),
                  updatedBy: actor,
                  updatedDate: NOW_STR(),
                  erpSync: '同步成功',
                  erpMsg: `BANFN_${Math.floor(10050000 + Math.random() * 9000)}`,
                  mallSync: '无需同步',
                  mallMsg: '—',
                  items: [
                    { lineNo: 10, lineStatus: '待订单', factory: defaultFactory, storageLocation: orgOpts.storageLocations[2]?.value || defaultStorage, purchaseType: '标准采购', materialGroup: '成品线材', materialCode: 'CAB-240W-15M', materialName: '240W双Type-C液态硅胶编织数据线', materialSpec: '1.5m钛空灰 / E-Marker', qty: 3000, orderedQty: 0, unit: '条', reqDate: '2026-12-21', estPrice: 16.50 },
                    { lineNo: 20, lineStatus: '待寻源', factory: defaultFactory, storageLocation: defaultStorage, purchaseType: '标准采购', materialGroup: '电子化工辅料', materialCode: 'THM-GEL-30W', materialName: '高导热有机硅灌封胶(AB双组份)', materialSpec: '导热率3.0W/m·K / 10KG桶装', qty: 400, orderedQty: 0, unit: 'KG', reqDate: '2026-12-23', estPrice: 68.00 },
                  ],
                  attachments: [],
                });
                appendAuditLog(prev, { user: actor, method: 'POST /srm/pr/syncErp', content: `拉取SAP ERP采购申请 ${newNo} 并入池`, docNo: newNo, actionType: '获取ERP数据' });
                return prev;
              });
              ctx?.notify?.(`已从 SAP ERP 拉取采购申请 ${newNo} 并自动拆行进入需求池`);
            },
          },
          {
            label: '推送到ERP',
            icon: Send,
            onClick: () => {
              const targets = selectedRows.length ? selectedRows : state.purchaseRequests.filter(r => r.erpSync !== '同步成功');
              if (!targets.length) {
                ctx?.notify?.('所有采购申请均已同步至 SAP ERP', 'warn');
                return;
              }
              const ids = targets.map(t => t.id);
              commit(prev => {
                prev.purchaseRequests.forEach(r => {
                  if (ids.includes(r.id)) {
                    r.erpSync = '同步成功';
                    r.erpMsg = `BANFN_10049${Math.floor(100 + Math.random() * 899)}`;
                  }
                });
                appendAuditLog(prev, { user: actor, method: 'POST /srm/pr/pushErp', content: `批量推送 ${ids.length} 张采购申请至 SAP ERP`, actionType: '推送ERP' });
                return prev;
              });
              clearSelection();
              ctx?.notify?.(`已将 ${ids.length} 张采购申请推送至 SAP S/4HANA`);
            },
          },
          {
            label: '推送到商城',
            icon: ShoppingBag,
            onClick: () => {
              const targets = selectedRows.length ? selectedRows : state.purchaseRequests.slice(0, 1);
              const ids = targets.map(t => t.id);
              commit(prev => {
                prev.purchaseRequests.forEach(r => {
                  if (ids.includes(r.id)) {
                    r.mallSync = '同步成功';
                    r.mallMsg = 'QST_MALL_PUSHED';
                  }
                });
                appendAuditLog(prev, { user: actor, method: 'POST /srm/pr/pushMall', content: `推送 ${ids.length} 张采购申请至企业内购商城`, actionType: '推送商城' });
                return prev;
              });
              clearSelection();
              ctx?.notify?.(`已将 ${ids.length} 张目录化需求单推送至企企通企业内购商城`);
            },
          },
          {
            label: '更多',
            dropdownItems: [
              {
                label: '批量提交（按审批策略入池）',
                onClick: () => {
                  const submittable = selectedRows.filter(r => EDITABLE_PR_STATUSES.has(r.status));
                  if (!submittable.length) {
                    ctx?.notify?.('请先勾选【新建/部分退回/全部退回】状态的采购申请单', 'warn');
                    return;
                  }
                  submittable.forEach(d => triggerPrSubmit(d.id, d));
                  clearSelection();
                },
              },
            ],
          },
        ]}
        columns={columns}
        actionWidth={205}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          const canEdit = EDITABLE_PR_STATUSES.has(row.status);
          const hasDownstream = row.items?.some(i => (i.orderedQty || 0) > 0 || i.linkedPo || i.linkedEnquiry || i.linkedEb || i.linkedTender);
          const canVoid = row.status !== '新建' && row.status !== '作废' && !hasDownstream;
          return [
            { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
            { label: '编辑', disabled: !canEdit, reason: '仅新建、部分退回、全部退回状态允许编辑', onClick: () => openEdit(row) },
            {
              label: '作废',
              disabled: !canVoid,
              reason: row.status === '新建' ? '新建草稿请使用更多-删除' : hasDownstream ? '已有下游寻源或订单关联不可作废' : '',
              onClick: () => setConfirmState({
                title: '确认作废采购申请',
                message: `确定要作废采购申请单 ${row.prNo} 吗？`,
                description: '作废后该申请单及全部明细行将移出需求池且不可恢复。',
                tone: 'danger',
                requireReason: true,
                onConfirm: reason => {
                  commit(prev => {
                    const target = prev.purchaseRequests.find(p => p.id === row.id);
                    if (target) {
                      target.status = '作废';
                      target.remark = `[作废原因] ${reason}`;
                      target.items.forEach(i => { i.lineStatus = '作废'; });
                    }
                    appendAuditLog(prev, { user: actor, method: 'POST /srm/pr/void', content: `作废采购申请 ${row.prNo}：${reason}`, docNo: row.prNo, actionType: '作废申请' });
                    return prev;
                  });
                  ctx?.notify?.(`采购申请 ${row.prNo} 已作废`);
                },
              }),
            },
            {
              label: '更多',
              items: [
                {
                  label: row.needApproval === '是' ? (row.status === '新建' ? '提交审批' : '重提审批') : (row.status === '新建' ? '提交需求池' : '重填入池'),
                  disabled: !canEdit,
                  onClick: () => triggerPrSubmit(row.id, row),
                },
                { label: '单据联查', onClick: () => ctx?.openDocTrace?.(row.prNo) },
                { label: '查看日志', onClick: () => setAuditModalDoc(row) },
                {
                  label: '删除',
                  danger: true,
                  disabled: row.status !== '新建',
                  onClick: () => setConfirmState({
                    title: '确认删除采购申请草稿',
                    message: `确定要永久删除草稿 ${row.prNo} 吗？`,
                    tone: 'danger',
                    onConfirm: () => {
                      commit(prev => {
                        prev.purchaseRequests = prev.purchaseRequests.filter(p => p.id !== row.id);
                        return prev;
                      });
                      ctx?.notify?.(`已删除草稿申请单 ${row.prNo}`);
                    },
                  }),
                },
              ],
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        description={confirmState?.description}
        tone={confirmState?.tone || 'warning'}
        requireReason={Boolean(confirmState?.requireReason)}
        onClose={() => setConfirmState(null)}
        onConfirm={reason => confirmState?.onConfirm?.(reason)}
      />

      {auditModalDoc && (
        <QqtAuditLogModal
          open={Boolean(auditModalDoc)}
          onClose={() => setAuditModalDoc(null)}
          docNo={auditModalDoc.prNo}
          logs={[
            ...(state.docAuditLogs?.[auditModalDoc.prNo] || []),
            ...(state.auditLogs || []).filter(l => String(l.content || '').includes(auditModalDoc.prNo)),
          ]}
        />
      )}
    </>
  );
}

/* ============================================================================
 * 2. 需求池转订单多供方拆分/合单弹窗（ConvertToPoModal）
 *    - 修复 P0-DS05：校验物料 sourceListEnabled 匹配货源清单 + 有效价格主数据 + 冻结拦截
 *    - 支持单行拆给多家供应商 + 多行勾选按供应商自动合单生成多行 PO
 * ============================================================================ */

export function ConvertToPoModal({ open, rows = [], onClose, ctx }) {
  const { state, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  const buildRowCandidates = poolRow => {
    const mat = state.materials.find(m => m.code === poolRow.materialCode);
    const needSL = mat?.sourceListEnabled === '是';
    const validSLs = (state.sourceLists || []).filter(
      sl => sl.materialCode === poolRow.materialCode && sl.status === '生效' && (!sl.validTo || sl.validTo >= TODAY)
    );
    const validPCs = (state.priceRecords || []).filter(
      p => p.materialCode === poolRow.materialCode && p.status === '生效' && (!p.validTo || p.validTo >= TODAY)
    );

    const candidates = [];
    const seen = new Set();

    // 1. 若启用货源清单，优先展示生效货源清单匹配供方
    for (const sl of validSLs) {
      const pc = validPCs.find(p => p.supplierEls === sl.supplierEls) || null;
      const freeze = checkSupplierFrozen(state, sl.supplierEls, '采购订单');
      seen.add(sl.supplierEls);
      candidates.push({
        supplierEls: sl.supplierEls,
        supplierName: sl.supplierName,
        priceGross: Number(pc?.priceGross ?? sl.priceGross ?? poolRow.estPrice ?? 10),
        taxRate: Number(pc?.taxRate ?? sl.taxRate ?? 13),
        taxCode: pc?.taxCode || `J${sl.taxRate || 13}`,
        sourceTag: `货源清单(${sl.quotaRatio || 100}%)`,
        recordNo: pc?.recordNo || sl.priceRecordNo || sl.slNo,
        frozen: !freeze.ok,
        freezeReason: freeze.reason,
      });
    }

    // 2. 补充其他有效价格主数据供方
    for (const pc of validPCs) {
      if (seen.has(pc.supplierEls)) continue;
      const freeze = checkSupplierFrozen(state, pc.supplierEls, '采购订单');
      seen.add(pc.supplierEls);
      candidates.push({
        supplierEls: pc.supplierEls,
        supplierName: pc.supplierName,
        priceGross: Number(pc.priceGross) || Number(poolRow.estPrice) || 10,
        taxRate: Number(pc.taxRate) || 13,
        taxCode: pc.taxCode || 'J13',
        sourceTag: needSL ? '有效价(未入货源清单)' : '生效价格主数据',
        recordNo: pc.recordNo,
        frozen: !freeze.ok,
        freezeReason: freeze.reason,
      });
    }

    // 3. 兜底合格供应商（供演示拆单测试）
    if (candidates.length === 0) {
      for (const s of state.suppliers.filter(x => x.stage === '合格供应商').slice(0, 4)) {
        const freeze = checkSupplierFrozen(state, s.elsAccount, '采购订单');
        candidates.push({
          supplierEls: s.elsAccount,
          supplierName: s.name,
          priceGross: Number(poolRow.estPrice) || 10,
          taxRate: 13,
          taxCode: 'J13',
          sourceTag: '预估价',
          recordNo: '无生效PC',
          frozen: !freeze.ok,
          freezeReason: freeze.reason,
        });
      }
    }

    return { needSL, hasValidSL: validSLs.length > 0, candidates };
  };

  // 初始化每个需求池行的分配子项列表（支持单行拆多供方）
  const [allocMap, setAllocMap] = useState(() => {
    const init = {};
    for (const r of rows) {
      const { candidates } = buildRowCandidates(r);
      const best = candidates.find(c => !c.frozen) || candidates[0];
      init[r.poolId] = [
        {
          splitId: `${r.poolId}_0`,
          supplierEls: best?.supplierEls || state.suppliers[0]?.elsAccount || '31015852',
          qty: r.remainQty,
          deliveryArrangement: '送货通知',
        },
      ];
    }
    return init;
  });

  if (!open || !rows.length) return null;

  // 实时汇总按供应商合单预览
  const allAllocations = [];
  let hasError = false;
  for (const r of rows) {
    const { candidates } = buildRowCandidates(r);
    const splits = allocMap[r.poolId] || [];
    const sumQty = splits.reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
    if (sumQty <= 0 || sumQty > r.remainQty + 0.0001) hasError = true;
    for (const sp of splits) {
      const cand = candidates.find(c => c.supplierEls === sp.supplierEls);
      const freeze = checkSupplierFrozen(state, sp.supplierEls, '采购订单');
      if (!freeze.ok || Number(sp.qty) <= 0) hasError = true;
      allAllocations.push({
        prId: r.prId,
        prNo: r.prNo,
        lineNo: r.lineNo,
        materialCode: r.materialCode,
        qty: Number(sp.qty) || 0,
        supplierEls: sp.supplierEls,
        priceGross: cand?.priceGross ?? r.estPrice ?? 10,
        taxRate: cand?.taxRate ?? 13,
        taxCode: cand?.taxCode || 'J13',
        deliveryArrangement: sp.deliveryArrangement || '送货通知',
      });
    }
  }
  const uniqueSupplierCount = new Set(allAllocations.map(a => a.supplierEls).filter(Boolean)).size;

  const handleAddSplit = poolRow => {
    const { candidates } = buildRowCandidates(poolRow);
    setAllocMap(old => {
      const list = old[poolRow.poolId] || [];
      const usedEls = new Set(list.map(x => x.supplierEls));
      const nextCand = candidates.find(c => !usedEls.has(c.supplierEls) && !c.frozen)
        || state.suppliers.find(s => !usedEls.has(s.elsAccount) && s.stage === '合格供应商' && checkSupplierFrozen(state, s.elsAccount, '采购订单').ok);
      const nextEls = nextCand?.supplierEls || nextCand?.elsAccount || list[0]?.supplierEls || '31015852';
      // 智能把第 1 行余量对半分给新拆行
      const updated = list.map((item, idx) => {
        if (idx === list.length - 1 && Number(item.qty) >= 2) {
          const half = Math.floor(Number(item.qty) / 2);
          return { ...item, qty: Number(item.qty) - half };
        }
        return item;
      });
      const prevSum = updated.reduce((s, x) => s + (Number(x.qty) || 0), 0);
      const newQty = Math.max(1, poolRow.remainQty - prevSum);
      return {
        ...old,
        [poolRow.poolId]: [
          ...updated,
          { splitId: `${poolRow.poolId}_${Date.now()}`, supplierEls: nextEls, qty: newQty, deliveryArrangement: '送货通知' },
        ],
      };
    });
  };

  const handleConfirm = () => {
    for (const r of rows) {
      const splits = allocMap[r.poolId] || [];
      const sumQty = splits.reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
      if (sumQty <= 0 || sumQty > r.remainQty + 0.0001) {
        ctx?.notify?.(`物料 ${r.materialCode} 分配合计(${sumQty})须大于 0 且不超过剩余可转数量(${r.remainQty})`, 'error');
        return;
      }
      for (const sp of splits) {
        if (Number(sp.qty) <= 0) {
          ctx?.notify?.(`物料 ${r.materialCode} 存在数量 ≤ 0 的拆分行`, 'error');
          return;
        }
        const freeze = checkSupplierFrozen(state, sp.supplierEls, '采购订单');
        if (!freeze.ok) {
          ctx?.notify?.(freeze.reason, 'error');
          return;
        }
      }
    }

    try {
      const createdOrders = dispatch({
        type: 'CONVERT_DEMAND_TO_PO',
        allocations: allAllocations,
        actor,
      });
      const list = Array.isArray(createdOrders) ? createdOrders : (createdOrders ? [createdOrders] : []);
      onClose?.();
      if (list.length === 1) {
        ctx?.notify?.(`成功合单生成采购订单 ${list[0].poNo}（含 ${list[0].items?.length || 1} 行），正在跳转详情...`);
        ctx?.navigate?.('purchaseOrders', list[0].id);
      } else if (list.length > 1) {
        ctx?.notify?.(`成功按供应商合单生成 ${list.length} 张采购订单：${list.map(p => p.poNo).join('、')}`);
        ctx?.navigate?.('purchaseOrders', list[0].id);
      }
    } catch (err) {
      ctx?.notify?.(err.message || '转采购订单失败', 'error');
    }
  };

  return (
    <QqtDialog
      open={open}
      title="需求池转采购订单 · 货源清单与有效价格匹配（支持多供方拆单/合单）"
      width={1060}
      onClose={onClose}
      footer={
        <div className="w-full flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[12.5px] text-[#0958d9]">
            合单预览：共 <strong>{allAllocations.length}</strong> 条分配，将按供应商自动合并生成 <strong>{uniqueSupplierCount}</strong> 张采购订单
          </span>
          <div className="flex items-center gap-2">
            <QqtButton onClick={onClose}>取 消</QqtButton>
            <QqtButton tone="primary" disabled={hasError} onClick={handleConfirm}>
              确认生成采购订单 ({uniqueSupplierCount})
            </QqtButton>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="px-3 py-2 bg-[#e6f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
          匹配规则：若物料启用【货源清单管控】，优先匹配生效货源清单(SL)及生效价格记录(PC)并自动校验供应商冻结状态；支持点击【拆分供方】将单行需求拆给多家供应商，同供应商跨行自动合单为一张多行 PO。
        </div>

        <div className="space-y-3">
          {rows.map(r => {
            const { needSL, hasValidSL, candidates } = buildRowCandidates(r);
            const splits = allocMap[r.poolId] || [];
            const sumQty = splits.reduce((acc, s) => acc + (Number(s.qty) || 0), 0);
            const overLimit = sumQty > r.remainQty + 0.0001 || sumQty <= 0;

            // 构建完整下拉选项（含货源/价格匹配供方 + 其他合格供方方便拆单）
            const extraSups = state.suppliers
              .filter(s => s.stage === '合格供应商' && !candidates.some(c => c.supplierEls === s.elsAccount))
              .map(s => {
                const fr = checkSupplierFrozen(state, s.elsAccount, '采购订单');
                return {
                  supplierEls: s.elsAccount,
                  supplierName: s.name,
                  priceGross: Number(r.estPrice) || 10,
                  sourceTag: '备选合格供方',
                  recordNo: '预估价',
                  frozen: !fr.ok,
                };
              });
            const allOpts = [...candidates, ...extraSups].map(c => ({
              value: c.supplierEls,
              label: `${c.frozen ? '[已冻结] ' : ''}${c.supplierName} · ${c.sourceTag} · ¥${Number(c.priceGross).toFixed(2)} (${c.recordNo})`,
            }));

            return (
              <div key={r.poolId} className="border border-[#e8e8e8] rounded bg-white overflow-hidden">
                <div className="px-3 py-2 bg-[#fafafa] border-b border-[#e8e8e8] flex items-center justify-between flex-wrap gap-2 text-[12.5px]">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-mono font-semibold text-[#0958d9]">{r.prNo} #{r.lineNo}</span>
                    <span className="font-mono font-semibold">{r.materialCode}</span>
                    <span>{r.materialName}</span>
                    {needSL && (
                      <QqtStatusBadge value={hasValidSL ? '货源清单已匹配' : '货源清单缺项'} tone={hasValidSL ? 'success' : 'warning'} />
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span>
                      剩余可转：<strong className="font-mono text-[#0958d9]">{r.remainQty} {r.unit}</strong>
                      {' / '}
                      当前分配：<strong className={`font-mono ${overLimit ? 'text-[#cf1322]' : 'text-[#389e0d]'}`}>{sumQty} {r.unit}</strong>
                    </span>
                    <QqtButton icon={Split} onClick={() => handleAddSplit(r)}>拆分供方</QqtButton>
                  </div>
                </div>

                <div className="qqt-table-wrap">
                  <table className="qqt-table">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">拆分</th>
                        <th>目标供应商与匹配价格记录</th>
                        <th className="w-32">交货安排</th>
                        <th className="w-28 text-right">匹配含税价</th>
                        <th className="is-editable-col w-32 text-right">✎ 分配数量</th>
                        <th className="w-32 text-right">含税小计(元)</th>
                        <th className="w-16 text-center">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {splits.map((sp, idx) => {
                        const cand = candidates.find(c => c.supplierEls === sp.supplierEls);
                        const pg = Number(cand?.priceGross ?? r.estPrice ?? 10);
                        const freeze = checkSupplierFrozen(state, sp.supplierEls, '采购订单');
                        return (
                          <tr key={sp.splitId}>
                            <td className="text-center font-mono text-[12px]">#{idx + 1}</td>
                            <td>
                              <QqtSelect
                                value={sp.supplierEls}
                                options={allOpts}
                                onChange={val => setAllocMap(old => ({
                                  ...old,
                                  [r.poolId]: old[r.poolId].map(x => (x.splitId === sp.splitId ? { ...x, supplierEls: val } : x)),
                                }))}
                                className="w-full"
                              />
                              {!freeze.ok && (
                                <div className="text-[11px] text-[#cf1322] mt-1 flex items-center gap-1">
                                  <AlertTriangle size={12} /> {freeze.reason}
                                </div>
                              )}
                            </td>
                            <td>
                              <QqtSelect
                                value={sp.deliveryArrangement}
                                options={['送货通知', '交货计划', '订单行']}
                                onChange={val => setAllocMap(old => ({
                                  ...old,
                                  [r.poolId]: old[r.poolId].map(x => (x.splitId === sp.splitId ? { ...x, deliveryArrangement: val } : x)),
                                }))}
                                className="w-28"
                              />
                            </td>
                            <td className="text-right font-mono font-semibold text-[#389e0d]">¥{pg.toFixed(4)}</td>
                            <td className="is-editable-col">
                              <input
                                type="number"
                                min={1}
                                max={r.remainQty}
                                value={sp.qty}
                                onChange={e => setAllocMap(old => ({
                                  ...old,
                                  [r.poolId]: old[r.poolId].map(x => (x.splitId === sp.splitId ? { ...x, qty: e.target.value } : x)),
                                }))}
                                className="qqt-input w-28 text-right bg-white"
                              />
                            </td>
                            <td className="text-right font-mono">
                              ¥{((Number(sp.qty) || 0) * pg).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="text-center">
                              {splits.length > 1 ? (
                                <button
                                  type="button"
                                  onClick={() => setAllocMap(old => ({
                                    ...old,
                                    [r.poolId]: old[r.poolId].filter(x => x.splitId !== sp.splitId),
                                  }))}
                                  className="qqt-link !text-[#ff4d4f]"
                                >
                                  <Trash2 size={12} />
                                </button>
                              ) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </QqtDialog>
  );
}

/* ============================================================================
 * 3. 需求池管理（demandPool）
 *    - 11 状态 Tab、双排 12 按钮、27 列宽表、1:1 拆行、转办、退回联动上游 PR
 *    - 修复 P0-DS05：ConvertToPoModal 多供方拆合单、转招标区分单包/多包/项目立项且仅选生效模板、推送商城真实持久化
 * ============================================================================ */

const DEMAND_POOL_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '待寻源', label: '待寻源' },
  { key: '待订单', label: '待订单' },
  { key: '已建询价', label: '已建询价' },
  { key: '已建竞价', label: '已建竞价' },
  { key: '已建招标', label: '已建招标' },
  { key: '询价完成', label: '询价完成' },
  { key: '竞价完成', label: '竞价完成' },
  { key: '招标完成', label: '招标完成' },
  { key: '部分转订单', label: '部分转订单' },
  { key: '全部转订单', label: '全部转订单' },
];

export function DemandPoolPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [colModalOpen, setColModalOpen] = useState(false);
  const [convertPoRows, setConvertPoRows] = useState(null);
  const [convertTenderCtx, setConvertTenderCtx] = useState(null); // { rows, modeLabel, clearSelection }
  const [tenderForm, setTenderForm] = useState({ evalTplNo: '', tenderType: '公开招标', lotCount: 2, projectNo: '' });
  const [transferTargetRows, setTransferTargetRows] = useState(null);
  const [transferBuyer, setTransferBuyer] = useState(() => state.buyerAccounts[2]?.accountCode || 'lifeng_李峰');
  const [returnTargetRows, setReturnTargetRows] = useState(null);
  const [returnReason, setReturnReason] = useState('物料规格参数需研发重新确认，退回请购人修订');
  const [opLogsOpen, setOpLogsOpen] = useState(false);

  const activeEvalTemplates = useMemo(
    () => (state.evalTemplates || []).filter(t => t.status === '生效'),
    [state.evalTemplates]
  );

  // 1:1 拆行入池（过滤掉未入池的 新建/审批中/作废/已退回/已驳回 行）
  const poolRows = useMemo(() => {
    const out = [];
    for (const pr of state.purchaseRequests) {
      if (['新建', '审批中', '作废', '全部退回', '已驳回'].includes(pr.status)) continue;
      for (const it of pr.items || []) {
        if (['新建', '作废', '已退回'].includes(it.lineStatus)) continue;
        const mat = state.materials.find(m => m.code === it.materialCode);
        out.push({
          poolId: `${pr.id}_${it.lineNo}`,
          prId: pr.id,
          prNo: pr.prNo,
          lineNo: it.lineNo,
          lineStatus: it.lineStatus,
          materialGroup: it.materialGroup || mat?.group || '标准件',
          materialCode: it.materialCode,
          materialSpec: it.materialSpec || mat?.spec || '',
          materialName: it.materialName,
          purchaseType: it.purchaseType || '标准采购',
          reqType: pr.reqType,
          qty: it.qty,
          orderedQty: it.orderedQty || 0,
          remainQty: Math.max(0, (Number(it.qty) || 0) - (Number(it.orderedQty) || 0)),
          unit: it.unit,
          reqDate: it.reqDate,
          estPrice: it.estPrice,
          buyerOwner: it.buyerOwner || pr.buyerOwner || 'chenyaping_陈雅萍',
          companyCode: pr.companyCode,
          purchaseOrg: pr.purchaseOrg,
          companyFactory: `${String(pr.companyCode || '').split('_')[0]} / ${it.factory}`,
          factory: it.factory,
          storageLocation: it.storageLocation || orgOpts.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓',
          downstreamNo: it.linkedPo || it.linkedEnquiry || it.linkedEb || it.linkedTender || pr.prNo,
          sourceType: pr.sourceType,
          approvalStatus: pr.approvalStatus,
          remark: pr.remark,
          createdBy: pr.createdBy,
          createdDate: pr.createdDate,
          updatedBy: pr.updatedBy,
          updatedDate: pr.updatedDate,
          mallSync: it.mallSync || pr.mallSync || '无需同步',
          mallMsg: it.mallMsg || pr.mallMsg || '—',
          isCatalog: mat?.syncMall === '是' ? '是' : '否',
        });
      }
    }
    return out;
  }, [state.purchaseRequests, state.materials, orgOpts.storageLocations]);

  const isRowLocked = row =>
    ['已建询价', '已建竞价', '已建招标', '全部转订单', '询价完成', '竞价完成', '招标完成'].includes(row.lineStatus);

  const openConvertPoModal = rows => {
    const eligible = rows.filter(r => r.lineStatus === '待订单' || r.lineStatus === '部分转订单');
    if (!eligible.length) {
      ctx?.notify?.('请勾选行状态为【待订单】或【部分转订单】的需求池明细行；无有效价格物料请先转寻源', 'warn');
      return;
    }
    setConvertPoRows(eligible);
  };

  const handleConvertRfq = (rows, clearSelection) => {
    const eligible = rows.filter(r => r.lineStatus === '待寻源');
    if (!eligible.length) {
      ctx?.notify?.('请勾选行状态为【待寻源】的需求明细行发起询比价', 'warn');
      return;
    }
    try {
      const createdRfq = dispatch({ type: 'CONVERT_DEMAND_TO_RFQ', items: eligible, actor });
      clearSelection?.();
      ctx?.notify?.(`已由需求池生成询价单 ${createdRfq?.rfqNo}`);
      if (createdRfq) ctx?.navigate?.('enquiries', createdRfq.id);
    } catch (err) {
      ctx?.notify?.(err.message || '转询价失败', 'error');
    }
  };

  const handleConvertEbidding = (rows, clearSelection) => {
    const eligible = rows.filter(r => r.lineStatus === '待寻源' || r.lineStatus === '待订单');
    if (!eligible.length) {
      ctx?.notify?.('请先勾选【待寻源】或【待订单】的需求池行再转电子竞价', 'warn');
      return;
    }
    const ebNo = nextDocNo('EB', state.ebiddings.map(e => e.ebNo));
    const startTotal = Number(eligible.reduce((s, r) => s + Number(r.qty || 0) * Number(r.estPrice || 100), 0).toFixed(2));
    const validSups = state.suppliers.filter(s => s.stage === '合格供应商' && checkSupplierFrozen(state, s.elsAccount, '寻源').ok).slice(0, 2);
    const newEb = {
      id: `EB-${Date.now()}`,
      ebNo,
      roundNo: 1,
      title: `${eligible[0].materialName}等${eligible.length}项需求池转反向竞价`,
      templateName: '英式反向降价模板',
      bidMethod: '英式竞价',
      bidType: '反向竞价',
      quoteMode: '逐条竞价',
      status: '竞价中',
      approvalStatus: '审批通过',
      resultApproval: '未审批',
      category: eligible[0].materialGroup,
      companyCode: eligible[0].companyCode || orgOpts.companies[0]?.value,
      purchaseOrg: eligible[0].purchaseOrg || orgOpts.purchaseOrgs[0]?.value,
      purchaseGroup: orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体采购组',
      owner: actor,
      startMode: '自动启动',
      startTime: NOW_STR(),
      durationMin: 60,
      endTime: `${TODAY} 18:00:00`,
      remainingSec: 3600,
      intervalMin: 1,
      stepValue: 1,
      stepUnit: '百分比(%)',
      delayRule: '结束前3分钟出价自动顺延5分钟',
      maxDelayCount: 5,
      curDelayCount: 0,
      startTotalGross: startTotal,
      paymentTerms: '月结60天(60 DAYS AMS)',
      priceGenerated: false,
      sourcePrNo: eligible[0].prNo,
      items: eligible.map((r, i) => ({
        lineNo: i + 1,
        materialCode: r.materialCode,
        materialName: r.materialName,
        spec: r.materialSpec,
        factory: r.factory,
        storageLocation: r.storageLocation,
        qty: r.qty,
        unit: r.unit,
        startPrice: Number(r.estPrice) || 100,
        currentBest: Number(r.estPrice) || 100,
        bestSupplierEls: '',
        awardSupplierEls: '',
      })),
      suppliers: validSups.map((s, idx) => ({
        supplierEls: s.elsAccount,
        erpCode: s.erpCode || '',
        supplierName: s.name,
        collabMode: s.collabMode || 'SRM协同',
        acceptStatus: '待应标',
        linePrices: {},
        latestTotal: 0,
        rank: idx + 1,
      })),
      confirmItems: [],
      files: [],
      awardOpinions: [],
      collusionLogs: [],
    };
    commit(prev => {
      prev.ebiddings.unshift(newEb);
      for (const r of eligible) {
        const pr = prev.purchaseRequests.find(p => p.id === r.prId);
        const ln = pr?.items.find(l => l.lineNo === r.lineNo);
        if (ln) {
          ln.lineStatus = '已建竞价';
          ln.linkedEb = ebNo;
        }
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/demand/convertEbidding',
        content: `需求池 ${eligible.length} 行转生成电子竞价单 ${ebNo}`,
        docNo: ebNo,
        actionType: '需求转竞价',
      });
      return prev;
    });
    clearSelection?.();
    ctx?.notify?.(`已生成电子竞价单 ${ebNo}`);
    ctx?.navigate?.('ebiddings', newEb.id);
  };

  const openConvertTenderModal = (rows, tenderMode, clearSelection) => {
    const eligible = rows.filter(r => r.lineStatus === '待寻源' || r.lineStatus === '待订单');
    if (!eligible.length) {
      ctx?.notify?.(`请先勾选【待寻源】或【待订单】行再执行转招标（${tenderMode}）`, 'warn');
      return;
    }
    if (!activeEvalTemplates.length) {
      ctx?.notify?.('当前无【生效】状态的评标模板，请先前往【评标模板】维护并审批生效后再转招标', 'error');
      return;
    }
    setTenderForm({
      evalTplNo: activeEvalTemplates[0].tplNo,
      tenderType: tenderMode === '项目立项' ? '公开招标' : '邀请招标',
      lotCount: tenderMode === '多包' ? Math.max(2, eligible.length) : 1,
      projectNo: `PRJ-2026-${Date.now().toString().slice(-4)}`,
    });
    setConvertTenderCtx({ rows: eligible, tenderMode, clearSelection });
  };

  const handleConfirmConvertTender = () => {
    if (!convertTenderCtx) return;
    const { rows: eligible, tenderMode, clearSelection } = convertTenderCtx;
    const tpl = activeEvalTemplates.find(t => t.tplNo === tenderForm.evalTplNo);
    if (!tpl) {
      ctx?.notify?.('必须选择一个【生效】态评标模板', 'error');
      return;
    }
    const tenderNo = nextDocNo('ZB', state.tenders.map(t => t.tenderNo));
    const defaultSup = state.suppliers.find(s => s.stage === '合格供应商' && checkSupplierFrozen(state, s.elsAccount, '寻源').ok);
    const newZb = {
      id: `ZB-${Date.now()}`,
      tenderNo,
      shortTitle: `${eligible[0].materialName}（${tenderMode}招标）`,
      templateName: tenderMode === '多包' ? `多标包(${tenderForm.lotCount}包)` : tenderMode === '项目立项' ? '项目立项招标' : '标准类型',
      tenderMode,
      lotCount: tenderMode === '多包' ? Number(tenderForm.lotCount) || 2 : 1,
      evalTplName: tpl.name,
      evalTplNo: tpl.tplNo,
      projectName: `强盛科技${eligible[0].materialName}${tenderMode === '项目立项' ? '立项集采' : '集中招标'}项目`,
      projectNo: tenderForm.projectNo || `PRJ-2026-${Date.now().toString().slice(-4)}`,
      publishTime: NOW_STR(),
      publisher: actor,
      status: '招标中',
      approvalStatus: '审批通过',
      resultApproval: '未审批',
      tenderType: tenderForm.tenderType,
      budgetAmount: Number(eligible.reduce((s, r) => s + Number(r.qty || 0) * Number(r.estPrice || 1000), 0).toFixed(2)),
      depositAmount: 20000,
      docFee: 200,
      bidStartTime: NOW_STR(),
      bidEndTime: '2026-12-16 18:00:00',
      openTime: '2026-12-17 09:30:00',
      actualOpenTime: '',
      evalEndTime: '2026-12-19 18:00:00',
      companyCode: eligible[0].companyCode || orgOpts.companies[0]?.value,
      purchaseOrg: eligible[0].purchaseOrg || orgOpts.purchaseOrgs[0]?.value,
      purchaseGroup: orgOpts.purchaseGroups[1]?.value || 'Z02_电芯与电源模组采购组',
      paymentTerms: '月结60天(60 DAYS AMS)',
      incoterms: 'DDP 东莞塘厦智能制造一厂',
      owner: actor,
      roundNo: 1,
      sourcePrNo: eligible[0].prNo,
      memberIds: state.specialists.slice(0, 2).map(s => s.id),
      memberDuties: {},
      awardJustification: '',
      awardNoticeSent: false,
      linkedContractNo: '',
      items: eligible.map((r, i) => {
        const mat = state.materials.find(m => m.code === r.materialCode);
        return {
          lineNo: i + 1,
          materialCode: r.materialCode,
          materialName: r.materialName,
          categoryCode: String(mat?.category || '').split('_')[0] || '3C01',
          category: mat?.category || r.materialGroup,
          brand: mat?.brand || '原厂认证品牌',
          factory: r.factory,
          qty: r.qty,
          unit: r.unit,
        };
      }),
      bidders: tenderForm.tenderType === '邀请招标' && defaultSup ? [
        {
          supplierEls: defaultSup.elsAccount,
          erpCode: defaultSup.erpCode || '',
          supplierName: defaultSup.name,
          responseStatus: '待应标',
          responseTime: '—',
          contact: defaultSup.contactName || '',
          mobile: defaultSup.regMobile || '',
          email: defaultSup.contactEmail || '',
          quaStatus: '审查通过',
          docPerm: true,
          bidPerm: true,
          itemPrices: {},
          totalBid: 0,
          evalDetails: {},
          techScore: 0,
          bizScore: 0,
          priceScore: 0,
          totalScore: 0,
          rank: 1,
          attachments: [],
        },
      ] : [],
      reqFiles: [],
      files: [],
    };
    commit(prev => {
      prev.tenders.unshift(newZb);
      for (const r of eligible) {
        const pr = prev.purchaseRequests.find(p => p.id === r.prId);
        const ln = pr?.items.find(l => l.lineNo === r.lineNo);
        if (ln) {
          ln.lineStatus = '已建招标';
          ln.linkedTender = tenderNo;
        }
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/demand/convertTender',
        content: `需求池 ${eligible.length} 行按【${tenderMode}】模式生成招标单 ${tenderNo}（评标模板：${tpl.tplNo}）`,
        docNo: tenderNo,
        actionType: `转招标(${tenderMode})`,
      });
      return prev;
    });
    clearSelection?.();
    setConvertTenderCtx(null);
    ctx?.notify?.(`已按【${tenderMode}】模式生成招标单 ${tenderNo}（关联生效模板 ${tpl.tplNo}）`);
    ctx?.navigate?.('tenders', newZb.id);
  };

  const columns = [
    { key: 'prNo', title: '采购申请单号', width: 150, onClick: row => ctx?.navigate?.('purchaseRequests', row.prId) },
    { key: 'lineStatus', title: '行状态', width: 115, render: val => <QqtStatusBadge value={val} /> },
    { key: 'materialGroup', title: '物料组', width: 135 },
    {
      key: 'materialCode',
      title: '物料编码',
      width: 145,
      onClick: row => ctx?.notify?.(`物料 ${row.materialCode}：${row.materialName} | 规格：${row.materialSpec}`),
    },
    { key: 'materialSpec', title: '物料描述', width: 215 },
    { key: 'materialName', title: '物料名称', width: 190 },
    { key: 'purchaseType', title: '采购类型', width: 120 },
    { key: 'reqType', title: '采购申请类型', width: 135 },
    { key: 'qty', title: '需求数量', width: 105, type: 'number' },
    { key: 'unit', title: '单位', width: 70, align: 'center' },
    { key: 'reqDate', title: '需求日期', width: 115 },
    { key: 'buyerOwner', title: '经办采购员', width: 145 },
    { key: 'companyFactory', title: '公司/工厂', width: 205 },
    { key: 'storageLocation', title: '库存地点', width: 195 },
    { key: 'orderedQty', title: '已转订单数量', width: 115, type: 'number' },
    {
      key: 'downstreamNo',
      title: '来源/关联单号',
      width: 150,
      onClick: row => {
        const no = String(row.downstreamNo || '').split(',')[0];
        if (no.startsWith('PO')) ctx?.navigate?.('purchaseOrders', no);
        else if (no.startsWith('PE')) ctx?.navigate?.('enquiries', no);
        else if (no.startsWith('EB')) ctx?.navigate?.('ebiddings', no);
        else if (no.startsWith('ZB')) ctx?.navigate?.('tenders', no);
        else ctx?.navigate?.('purchaseRequests', row.prId);
      },
    },
    { key: 'lineNo', title: '来源单行号', width: 95, align: 'center' },
    { key: 'sourceType', title: '来源类型', width: 100 },
    { key: 'approvalStatus', title: '审批状态', width: 105 },
    { key: 'remark', title: '备注', width: 200 },
    { key: 'createdBy', title: '创建人', width: 130 },
    { key: 'createdDate', title: '创建时间', width: 155 },
    { key: 'updatedBy', title: '修改人', width: 130 },
    { key: 'updatedDate', title: '修改时间', width: 155 },
    { key: 'mallSync', title: '商城接口状态', width: 115, render: val => <QqtStatusBadge value={val} /> },
    { key: 'mallMsg', title: '商城接口返回信息', width: 140 },
    { key: 'isCatalog', title: '是否目录化', width: 95, align: 'center' },
  ];

  const colSettings = state.columnConfigs?.PurchaseDemandPoolList || {};

  return (
    <>
      <StandardListPage
        tableCode="PurchaseDemandPoolList"
        caption="需求池管理列表"
        rows={poolRows}
        rowKey="poolId"
        statusField="lineStatus"
        statusTabs={DEMAND_POOL_TABS}
        includeColumnBtn={false}
        queryFields={[
          { key: 'materialName', label: '物料名称', placeholder: '请输入物料名称', keys: ['materialName'] },
          { key: 'materialCode', label: '物料编码', placeholder: '请输入物料编码', keys: ['materialCode'] },
          { key: 'prNo', label: '采购申请单号', placeholder: '请输入采购申请单号', keys: ['prNo'] },
        ]}
        toolbarActions={({ selectedRows, clearSelection }) => [
          { label: '转询价', tone: 'primary', onClick: () => handleConvertRfq(selectedRows, clearSelection) },
          { label: '转竞价', onClick: () => handleConvertEbidding(selectedRows, clearSelection) },
          { label: '转招标（单包）', onClick: () => openConvertTenderModal(selectedRows, '单包', clearSelection) },
          { label: '转招标（多包）', onClick: () => openConvertTenderModal(selectedRows, '多包', clearSelection) },
          { label: '转招标（项目立项）', onClick: () => openConvertTenderModal(selectedRows, '项目立项', clearSelection) },
          { label: '转订单', tone: 'primary', onClick: () => openConvertPoModal(selectedRows) },
          {
            label: '批量转办',
            icon: ArrowRightLeft,
            onClick: () => {
              const unlocked = selectedRows.filter(r => !isRowLocked(r));
              if (!unlocked.length) {
                ctx?.notify?.('请勾选未锁定的【待寻源/待订单/部分转订单】明细行执行转办', 'warn');
                return;
              }
              setTransferTargetRows(unlocked);
            },
          },
          {
            label: '批量退回',
            icon: Undo2,
            onClick: () => {
              const unlocked = selectedRows.filter(r => !isRowLocked(r) && (r.orderedQty || 0) === 0);
              if (!unlocked.length) {
                ctx?.notify?.('请勾选尚未转单/寻源的【待寻源/待订单】明细行执行退回', 'warn');
                return;
              }
              setReturnTargetRows(unlocked);
            },
          },
          {
            label: '推送到商城',
            icon: ShoppingBag,
            onClick: () => {
              if (!selectedRows.length) {
                ctx?.notify?.('请先勾选需推送商城的需求行', 'warn');
                return;
              }
              commit(prev => {
                for (const r of selectedRows) {
                  const pr = prev.purchaseRequests.find(p => p.id === r.prId);
                  const ln = pr?.items.find(l => l.lineNo === r.lineNo);
                  if (pr) {
                    pr.mallSync = '同步成功';
                    pr.mallMsg = 'MALL_POOL_SYNCED';
                  }
                  if (ln) {
                    ln.mallSync = '同步成功';
                    ln.mallMsg = `MALL_${TODAY.replaceAll('-', '')}`;
                  }
                }
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/demand/pushMall',
                  content: `需求池推送 ${selectedRows.length} 行需求至企业商城选品池（${selectedRows.map(x => `${x.prNo}#${x.lineNo}`).join('、')}）`,
                  docNo: selectedRows[0]?.prNo,
                  actionType: '推送商城',
                });
                return prev;
              });
              clearSelection();
              ctx?.notify?.(`已将 ${selectedRows.length} 行需求推送至企业商城选品池并更新商城接口状态`);
            },
          },
        ]}
        secondToolbarActions={({ selectedRows, filteredRows }) => [
          {
            label: '导出',
            icon: Download,
            onClick: () => exportRowsToCsv('强盛科技_需求池明细', columns, selectedRows.length ? selectedRows : filteredRows, colSettings),
          },
          { label: '操作记录', icon: History, onClick: () => setOpLogsOpen(true) },
          { label: '列自定义', icon: Settings2, onClick: () => setColModalOpen(true) },
        ]}
        columns={columns}
        actionWidth={205}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          const locked = isRowLocked(row);
          return [
            {
              label: '转办',
              disabled: locked,
              reason: locked ? '已建寻源或已全部转单行锁定不可转办' : '',
              onClick: () => setTransferTargetRows([row]),
            },
            {
              label: '退回',
              disabled: locked || row.orderedQty > 0,
              reason: locked ? '已建寻源或已转单行锁定不可退回' : '',
              onClick: () => setReturnTargetRows([row]),
            },
            { label: '单据联查', onClick: () => ctx?.openDocTrace?.(String(row.downstreamNo || row.prNo).split(',')[0]) },
            {
              label: '更多',
              items: [
                { label: '查看操作记录', onClick: () => setOpLogsOpen(true) },
                !locked && (row.lineStatus === '待订单' || row.lineStatus === '部分转订单')
                  ? { label: '立即转采购订单', onClick: () => openConvertPoModal([row]) }
                  : null,
                !locked && row.lineStatus === '待寻源'
                  ? { label: '立即转询价单', onClick: () => handleConvertRfq([row]) }
                  : null,
              ],
            },
          ];
        }}
      />

      {convertPoRows && (
        <ConvertToPoModal
          open={Boolean(convertPoRows)}
          rows={convertPoRows}
          onClose={() => setConvertPoRows(null)}
          ctx={ctx}
        />
      )}

      {/* 转招标模式与生效评标模板配置弹窗 */}
      {convertTenderCtx && (
        <QqtDialog
          open={Boolean(convertTenderCtx)}
          title={`需求池转招标（${convertTenderCtx.tenderMode}）· 评标模板与立项配置`}
          width={560}
          onClose={() => setConvertTenderCtx(null)}
          footer={
            <>
              <QqtButton onClick={() => setConvertTenderCtx(null)}>取 消</QqtButton>
              <QqtButton tone="primary" onClick={handleConfirmConvertTender}>确认生成招标单</QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div className="px-3 py-2 bg-[#f0f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
              已选 <strong>{convertTenderCtx.rows.length}</strong> 行需求 · 招标模式：<strong>{convertTenderCtx.tenderMode}</strong>（仅允许引用状态为【生效】的评标模板）
            </div>
            <label className="block space-y-1">
              <span className="font-medium"><em className="qqt-req-star">*</em>选择生效评标模板：</span>
              <QqtSelect
                value={tenderForm.evalTplNo}
                onChange={v => setTenderForm(o => ({ ...o, evalTplNo: v }))}
                options={activeEvalTemplates.map(t => ({ value: t.tplNo, label: `${t.tplNo} · ${t.name} (技${t.techWeight}%/商${t.bizWeight}%)` }))}
                className="w-full"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-medium">招标方式：</span>
                <QqtSelect
                  value={tenderForm.tenderType}
                  onChange={v => setTenderForm(o => ({ ...o, tenderType: v }))}
                  options={['邀请招标', '公开招标']}
                  className="w-full"
                />
              </label>
              {convertTenderCtx.tenderMode === '多包' ? (
                <label className="block space-y-1">
                  <span className="font-medium">划分标包数：</span>
                  <input
                    type="number"
                    min={2}
                    max={10}
                    value={tenderForm.lotCount}
                    onChange={e => setTenderForm(o => ({ ...o, lotCount: e.target.value }))}
                    className="qqt-input w-full"
                  />
                </label>
              ) : (
                <label className="block space-y-1">
                  <span className="font-medium">项目立项编号：</span>
                  <input
                    type="text"
                    value={tenderForm.projectNo}
                    onChange={e => setTenderForm(o => ({ ...o, projectNo: e.target.value }))}
                    className="qqt-input w-full"
                  />
                </label>
              )}
            </div>
          </div>
        </QqtDialog>
      )}

      {/* 批量/单行转办弹窗 */}
      {transferTargetRows && (
        <QqtDialog
          open={Boolean(transferTargetRows)}
          title={`需求池转办经办采购员（已选 ${transferTargetRows.length} 行）`}
          width={500}
          onClose={() => setTransferTargetRows(null)}
          footer={
            <>
              <QqtButton onClick={() => setTransferTargetRows(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  commit(prev => {
                    for (const r of transferTargetRows) {
                      const pr = prev.purchaseRequests.find(p => p.id === r.prId);
                      const ln = pr?.items.find(l => l.lineNo === r.lineNo);
                      if (ln) ln.buyerOwner = transferBuyer;
                    }
                    appendAuditLog(prev, {
                      user: actor,
                      method: 'POST /srm/demand/transfer',
                      content: `需求池转办 ${transferTargetRows.length} 行给 ${transferBuyer}（${transferTargetRows.map(x => `${x.prNo}#${x.lineNo}`).join('、')}）`,
                      docNo: transferTargetRows[0]?.prNo,
                      actionType: '需求转办',
                    });
                    return prev;
                  });
                  setTransferTargetRows(null);
                  ctx?.notify?.(`已成功转办给采购员 ${transferBuyer}`);
                }}
              >
                确认转办
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <div className="text-[13px] text-[#595959]">请选择接收该需求明细行的目标经办采购员：</div>
            <QqtSelect
              value={transferBuyer}
              onChange={setTransferBuyer}
              options={state.buyerAccounts.map(b => ({ value: b.accountCode, label: `${b.accountCode}（${b.roleName}）` }))}
              className="w-full"
            />
          </div>
        </QqtDialog>
      )}

      {/* 批量/单行退回弹窗 */}
      {returnTargetRows && (
        <QqtDialog
          open={Boolean(returnTargetRows)}
          title={`退回采购申请需求行（已选 ${returnTargetRows.length} 行）`}
          width={520}
          onClose={() => setReturnTargetRows(null)}
          footer={
            <>
              <QqtButton onClick={() => setReturnTargetRows(null)}>取 消</QqtButton>
              <QqtButton
                tone="danger"
                onClick={() => {
                  if (!returnReason.trim()) {
                    ctx?.notify?.('请填写退回原因', 'warn');
                    return;
                  }
                  commit(prev => {
                    const touchedPrIds = new Set();
                    for (const r of returnTargetRows) {
                      const pr = prev.purchaseRequests.find(p => p.id === r.prId);
                      const ln = pr?.items.find(l => l.lineNo === r.lineNo);
                      if (ln) {
                        ln.lineStatus = '已退回';
                        touchedPrIds.add(pr.id);
                      }
                    }
                    for (const pid of touchedPrIds) {
                      const pr = prev.purchaseRequests.find(p => p.id === pid);
                      if (pr) {
                        const allReturned = pr.items.every(i => i.lineStatus === '已退回');
                        pr.status = allReturned ? '全部退回' : '部分退回';
                        pr.remark = `[需求池退回] ${returnReason.trim()}`;
                        pr.updatedBy = actor;
                        pr.updatedDate = NOW_STR();
                      }
                    }
                    appendAuditLog(prev, {
                      user: actor,
                      method: 'POST /srm/demand/return',
                      content: `需求池退回 ${returnTargetRows.length} 行至上游采购申请：${returnReason.trim()}`,
                      docNo: returnTargetRows[0]?.prNo,
                      actionType: '需求退回',
                    });
                    return prev;
                  });
                  setReturnTargetRows(null);
                  ctx?.notify?.('需求行已退回上游采购申请，上游单据已联动更新为部分退回/全部退回且支持重新编辑提交');
                }}
              >
                确认退回
              </QqtButton>
            </>
          }
        >
          <div className="space-y-2">
            <div className="text-[12.5px] text-[#595959]">退回后对应采购申请单头状态将自动翻转为【部分退回】或【全部退回】，请购人可在采购申请列表直接修订重提：</div>
            <textarea
              rows={3}
              value={returnReason}
              onChange={e => setReturnReason(e.target.value)}
              placeholder="请输入退回意见（必填）..."
              className="qqt-input w-full"
            />
          </div>
        </QqtDialog>
      )}

      {/* 操作记录弹窗（统一接入 QqtAuditLogModal） */}
      {opLogsOpen && (
        <QqtAuditLogModal
          open={opLogsOpen}
          onClose={() => setOpLogsOpen(false)}
          title="需求池流转操作记录"
          logs={(state.auditLogs || []).filter(l => /需求|采购申请|PR202|转订单|转询价|转竞价|转招标|推送商城/.test(`${l.content || ''} ${l.method || ''}`))}
        />
      )}

      {colModalOpen && (
        <ColumnSettingModal
          open={colModalOpen}
          onClose={() => setColModalOpen(false)}
          tableCode="PurchaseDemandPoolList"
          columns={columns}
          settings={colSettings}
          onSave={nextCfg => {
            commit(prev => {
              prev.columnConfigs.PurchaseDemandPoolList = nextCfg;
              return prev;
            });
          }}
        />
      )}
    </>
  );
}
