import { useMemo, useState } from 'react';
import { ListChecks, Pencil, RefreshCw, TrendingUp, Upload } from 'lucide-react';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge, fmtNum } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog,
  checkSupplierFrozen,
  getActor,
  nextDocNo,
  NOW_STR,
  selectOrgOptions,
  TODAY,
  useSrmStore,
} from '../../store/srmStore';
import { PriceTrendModal } from './PriceTrendModal';
import { CsvBatchImportModal, getTaxRateByCode, syncAttachmentToGlobal } from './sharedHelpers';

/* ============================================================================
 * 1. 物料分类 (matCategories) —— 18列原序全齐 + 作废守卫 + 真实批量导入与ERP同步
 * ========================================================================== */
export function MatCategoriesPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx, 'chenyaping_陈雅萍');
  const [modal, setModal] = useState(null); // { mode: 'create'|'edit'|'view', data }
  const [modalErrors, setModalErrors] = useState({});
  const [logRow, setLogRow] = useState(null);
  const [confirmVoid, setConfirmVoid] = useState(null);
  const [importOpen, setImportOpen] = useState(false);

  const openModal = (mode, row) => {
    setModalErrors({});
    setModal({
      mode,
      data: row
        ? { ...row }
        : {
            code: `3C${String(state.matCategories.length + 1).padStart(2, '0')}`,
            name: '',
            levelCode: '2',
            quotaStrategy: '否',
            parentCategory: '3C00_电子元器件大类',
            erpMsg: '',
            remark: '',
          },
    });
  };

  const saveModal = () => {
    const d = modal.data;
    const errs = {};
    if (!d.code?.trim()) errs.code = '请输入物料分类编码';
    if (!d.name?.trim()) errs.name = '请输入物料分类名称';
    if (modal.mode === 'create' && d.code?.trim() && state.matCategories.some(c => c.code === d.code.trim())) {
      errs.code = `物料分类编码 ${d.code.trim()} 已存在`;
    }
    if (Object.keys(errs).length > 0) {
      setModalErrors(errs);
      if (errs.code && errs.code.includes('已存在')) {
        ctx?.notify?.(errs.code, 'error');
      } else {
        const labels = { code: '物料分类编码', name: '物料分类名称' };
        ctx?.notify?.(`请完善必填项：${Object.keys(errs).map(k => labels[k]).join('、')}`, 'error');
      }
      return;
    }
    setModalErrors({});
    commit(prev => {
      if (modal.mode === 'create') {
        prev.matCategories.unshift({
          ...d,
          code: d.code.trim(),
          name: d.name.trim(),
          id: `MC-${Date.now()}`,
          status: '正常',
          mallSync: '待推送',
          mallMsg: '—',
          erpSync: '待同步',
          erpMsg: d.erpMsg || `MATKL_${d.code.trim()}`,
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
        });
      } else {
        const idx = prev.matCategories.findIndex(x => x.id === d.id);
        if (idx >= 0) {
          prev.matCategories[idx] = { ...prev.matCategories[idx], ...d, updatedBy: actor, updatedDate: NOW_STR() };
        }
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/matCategory/save',
        content: `${modal.mode === 'create' ? '新增' : '编辑'}物料分类 ${d.code}（${d.name}）`,
        docNo: d.code,
        actionType: modal.mode === 'create' ? '新建' : '修改',
      });
      return prev;
    });
    ctx?.notify?.(modal.mode === 'create' ? `已新增物料分类 ${d.code}` : `已更新物料分类 ${d.code}`);
    setModal(null);
  };

  const toggleFreeze = row => {
    const nextStatus = row.status === '冻结' ? '正常' : '冻结';
    commit(prev => {
      const target = prev.matCategories.find(x => x.id === row.id);
      if (target) {
        target.status = nextStatus;
        target.mallSync = nextStatus === '冻结' ? '已下架' : '同步成功';
        target.mallMsg = nextStatus === '冻结' ? 'FROZEN' : 'OK';
        target.updatedBy = actor;
        target.updatedDate = NOW_STR();
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/matCategory/freeze',
        content: `物料分类 ${row.code} ${nextStatus === '冻结' ? '冻结' : '解冻恢复'}`,
        docNo: row.code,
        actionType: nextStatus,
      });
      return prev;
    });
    ctx?.notify?.(`物料分类 ${row.code} 已${nextStatus === '冻结' ? '冻结（新物料主数据不可引用）' : '解冻恢复'}`);
  };

  const voidCategory = (row, reason) => {
    commit(prev => {
      const target = prev.matCategories.find(x => x.id === row.id);
      if (target) {
        target.status = '作废';
        target.mallSync = '已作废';
        target.remark = reason ? `${target.remark ? `${target.remark}；` : ''}作废原因：${reason}` : target.remark;
        target.updatedBy = actor;
        target.updatedDate = NOW_STR();
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/matCategory/void',
        content: `作废物料分类 ${row.code}（${row.name}）${reason ? `，原因：${reason}` : ''}`,
        docNo: row.code,
        actionType: '作废',
      });
      return prev;
    });
    ctx?.notify?.(`物料分类 ${row.code} 已作废，编辑与冻结操作已锁定`, 'warn');
  };

  const columns = [
    { key: 'code', title: '物料分类编码', width: 126, fixed: 'left', onClick: row => openModal('view', row) },
    { key: 'name', title: '物料分类名称', width: 185 },
    { key: 'levelCode', title: '物料分类级别编码', width: 132, align: 'center' },
    { key: 'quotaStrategy', title: '配额协议策略', width: 112, align: 'center' },
    { key: 'parentCategory', title: '上级物料分类', width: 175 },
    { key: 'remark', title: '备注', width: 220 },
    { key: 'status', title: '状态', width: 92, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'mallSync', title: '商城接口状态', width: 118, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'mallMsg', title: '商城接口返回信息', width: 132 },
    { key: 'createdBy', title: '创建人', width: 136 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 136 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
    { key: 'erpSync', title: '接口状态', width: 110, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'erpMsg', title: '接口返回信息', width: 132 },
  ];

  const logRecords = useMemo(() => {
    if (!logRow) return [];
    const persisted = state.docAuditLogs?.[logRow.code] || [];
    return [
      ...persisted,
      { action: logRow.status, detail: `当前分类状态：${logRow.status}，ERP映射码 ${logRow.erpMsg}`, actor: logRow.updatedBy, time: logRow.updatedDate },
      { action: '新建', detail: `初始化创建物料分类节点（上级：${logRow.parentCategory}）`, actor: logRow.createdBy, time: logRow.createdDate },
    ];
  }, [logRow, state.docAuditLogs]);

  return (
    <>
      <StandardListPage
        tableCode="PurchaseMaterialCodeList"
        caption="物料分类列表"
        rows={state.matCategories}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '正常', label: '正常' },
          { key: '冻结', label: '冻结' },
          { key: '作废', label: '作废' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '物料分类编码/物料分类名称', keys: ['code', 'name', 'parentCategory', 'remark'] },
        ]}
        toolbarActions={({ selectedIds, clearSelection }) => [
          { label: '+ 新增', tone: 'primary', onClick: () => openModal('create') },
          {
            label: '↓ 获取ERP数据',
            icon: RefreshCw,
            onClick: () => {
              commit(prev => {
                prev.matCategories.forEach(c => {
                  c.erpSync = '同步成功';
                  c.erpMsg = c.erpMsg && c.erpMsg !== '—' ? c.erpMsg : `MATKL_${c.code}`;
                  c.updatedBy = 'SAP_RFC_SYNC';
                  c.updatedDate = NOW_STR();
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/matCategory/syncFromErp',
                  content: `从 SAP S/4HANA (T023物料组) 拉取并校对 ${prev.matCategories.length} 条物料分类`,
                  actionType: 'ERP增量拉取',
                });
                return prev;
              });
              ctx?.notify?.(`已从 SAP S/4HANA (T023) 同步校对 ${state.matCategories.length} 条物料分类并更新时间戳`);
            },
          },
          {
            label: '↑ 推送到ERP',
            onClick: () => {
              commit(prev => {
                let cnt = 0;
                prev.matCategories.forEach(c => {
                  if (!selectedIds.length || selectedIds.includes(c.id)) {
                    c.erpSync = '同步成功';
                    c.erpMsg = `MATKL_${c.code}`;
                    c.updatedBy = actor;
                    c.updatedDate = NOW_STR();
                    cnt++;
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/matCategory/pushErp',
                  content: `推送 ${cnt} 条物料分类至 SAP ERP`,
                  actionType: '推送ERP',
                });
                return prev;
              });
              clearSelection();
              ctx?.notify?.('已成功推送物料分类至 SAP ERP');
            },
          },
          {
            label: '↑ 推送到商城',
            onClick: () => {
              commit(prev => {
                let cnt = 0;
                prev.matCategories.forEach(c => {
                  if ((!selectedIds.length || selectedIds.includes(c.id)) && c.status === '正常') {
                    c.mallSync = '同步成功';
                    c.mallMsg = 'OK';
                    cnt++;
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/matCategory/pushMall',
                  content: `推送 ${cnt} 条正常态物料分类至企企通内采商城`,
                  actionType: '推送商城',
                });
                return prev;
              });
              clearSelection();
              ctx?.notify?.('已推送有效物料分类至企企通内采商城目录树');
            },
          },
          {
            label: '导入',
            icon: Upload,
            onClick: () => setImportOpen(true),
          },
        ]}
        columns={columns}
        actionWidth={206}
        rowActions={row => {
          const isVoid = row.status === '作废';
          return [
            { label: '查看', onClick: () => openModal('view', row) },
            { label: '编辑', disabled: isVoid, reason: isVoid ? '作废态禁止编辑' : undefined, onClick: () => openModal('edit', row) },
            {
              label: row.status === '冻结' ? '解冻' : '冻结',
              disabled: isVoid,
              reason: isVoid ? '作废态禁止冻结/解冻' : undefined,
              onClick: () => toggleFreeze(row),
            },
            {
              label: '更多',
              items: [
                { label: '作废', danger: true, disabled: isVoid, onClick: () => setConfirmVoid(row) },
                { label: '记录', onClick: () => setLogRow(row) },
              ],
            },
          ];
        }}
      />

      {modal && (
        <QqtDialog
          open
          title={modal.mode === 'create' ? '新增物料分类' : modal.mode === 'edit' ? '编辑物料分类' : '查看物料分类详情'}
          width={760}
          onClose={() => { setModalErrors({}); setModal(null); }}
          footer={
            modal.mode === 'view' ? (
              <QqtButton tone="primary" onClick={() => { setModalErrors({}); setModal(null); }}>关 闭</QqtButton>
            ) : (
              <>
                <QqtButton onClick={() => { setModalErrors({}); setModal(null); }}>取 消</QqtButton>
                <QqtButton tone="primary" onClick={saveModal}>保 存</QqtButton>
              </>
            )
          }
        >
          <QqtFormGrid
            editable={modal.mode !== 'view'}
            values={modal.data}
            errors={modalErrors}
            onChange={(k, v) => {
              if (modalErrors[k]) setModalErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
              setModal(old => ({ ...old, data: { ...old.data, [k]: v } }));
            }}
            fields={[
              { key: 'code', label: '物料分类编码', required: true, readOnly: modal.mode === 'edit' },
              { key: 'name', label: '物料分类名称', required: true },
              {
                key: 'parentCategory',
                label: '上级物料分类',
                type: 'select',
                options: ['3C00_电子元器件大类', '3C10_结构与互连组件', '3C20_包装与辅料', '3C30_MRO与研发设备'],
              },
              { key: 'levelCode', label: '物料分类级别编码', type: 'select', options: ['1', '2', '3'] },
              { key: 'quotaStrategy', label: '配额协议策略', type: 'select', options: ['是', '否'] },
              { key: 'erpMsg', label: 'ERP分类编码', placeholder: '如 MATKL_3C10' },
              { key: 'remark', label: '备注', type: 'textarea', span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(confirmVoid)}
        title="作废物料分类确认"
        message={confirmVoid ? `确定作废物料分类【${confirmVoid.code} ${confirmVoid.name}】吗？` : ''}
        description="作废后该分类将永久锁定，不可再执行编辑、冻结或新建物料引用。"
        tone="danger"
        requireReason
        reasonLabel="作废原因"
        onClose={() => setConfirmVoid(null)}
        onConfirm={reason => confirmVoid && voidCategory(confirmVoid, reason)}
      />

      <CsvBatchImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="批量导入物料分类"
        templateFileName="物料分类标准导入模板.csv"
        columns={[
          { key: 'code', label: '物料分类编码', sample: '3C10' },
          { key: 'name', label: '物料分类名称', sample: '导热硅胶与屏蔽罩材料' },
          { key: 'levelCode', label: '级别编码', sample: '2', defaultValue: '2' },
          { key: 'quotaStrategy', label: '配额协议策略', sample: '是', defaultValue: '否' },
          { key: 'parentCategory', label: '上级物料分类', sample: '3C10_结构与互连组件', defaultValue: '3C00_电子元器件大类' },
          { key: 'remark', label: '备注', sample: '批量导入新建分类' },
        ]}
        onImport={rows => {
          let added = 0;
          commit(prev => {
            rows.forEach((r, i) => {
              if (!r.code || !r.name) return;
              if (prev.matCategories.some(x => x.code === r.code)) return;
              prev.matCategories.unshift({
                id: `MC-IMP-${Date.now()}-${i}`,
                code: r.code,
                name: r.name,
                levelCode: r.levelCode || '2',
                quotaStrategy: r.quotaStrategy === '是' ? '是' : '否',
                parentCategory: r.parentCategory || '3C00_电子元器件大类',
                remark: r.remark || '批量导入',
                status: '正常',
                mallSync: '待推送',
                mallMsg: '—',
                erpSync: '待同步',
                erpMsg: `MATKL_${r.code}`,
                createdBy: actor,
                createdDate: NOW_STR(),
                updatedBy: actor,
                updatedDate: NOW_STR(),
              });
              added++;
            });
            appendAuditLog(prev, {
              user: actor,
              method: 'POST /srm/matCategory/import',
              content: `批量导入新增 ${added} 条物料分类`,
              actionType: '批量导入',
            });
            return prev;
          });
          ctx?.notify?.(added ? `已成功导入 ${added} 条物料分类` : '未导入新记录（编码为空或已存在）', added ? 'success' : 'warn');
        }}
      />

      <QqtAuditLogModal
        open={Boolean(logRow)}
        onClose={() => setLogRow(null)}
        title="物料分类变更记录"
        docNo={logRow ? `${logRow.code} ${logRow.name}` : ''}
        records={logRecords}
      />
    </>
  );
}

/* ============================================================================
 * 2. 物料主数据 (materials) —— 28列（补齐ERP接口状态/返回信息）+ groupDeleted守卫 + 4大Tab详情页
 * ========================================================================== */
export function MaterialsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx, 'chenyaping_陈雅萍');
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);

  const [detail, setDetail] = useState(null); // { mode, data, tab, dirty }
  const [logRow, setLogRow] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [importKind, setImportKind] = useState(null); // 'org' | 'uom'

  const openDetail = (mode, row) => {
    const defFac = orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂';
    const defFac2 = orgOpts.factories[1]?.value || defFac;
    const defOrg = orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心';
    const defOrg2 = orgOpts.purchaseOrgs[1]?.value || defOrg;
    const defGrp = orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体组';
    const defLoc = orgOpts.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓';

    const base = row
      ? structuredClone(row)
      : {
          code: `MAT-3C-${String(state.materials.length + 1).padStart(3, '0')}`,
          name: '',
          spec: '',
          group: '功率半导体',
          inspectMode: 'IQC正常抽检(AQL 0.65)',
          category: '3C01_功率与快充半导体IC',
          levelCode: '2',
          brand: '强盛严选定制',
          groupDeleted: '否',
          unit: '颗',
          purchaseType: '标准采购',
          sourceListEnabled: '是',
          underTol: 0,
          overTol: 2,
          erpCode: `10080${900 + state.materials.length}`,
          erpSync: '待同步',
          erpMsg: '—',
          syncMall: '否',
          remark: '',
        };
    if (!base.orgViews?.length) {
      base.orgViews = [
        { id: 1, factory: defFac, purchaseOrg: defOrg, purchaseGroup: defGrp, storageLoc: defLoc, safetyStock: 5000, moq: 3000, mrpOwner: 'MRP_D01', status: '正常供货' },
        { id: 2, factory: defFac2, purchaseOrg: defOrg2, purchaseGroup: orgOpts.purchaseGroups[2]?.value || defGrp, storageLoc: defLoc, safetyStock: 2000, moq: 1500, mrpOwner: 'MRP_D02', status: '正常供货' },
      ];
    }
    if (!base.uomConversions?.length) {
      base.uomConversions = [
        { id: 1, baseUnit: base.unit || '颗', bizUnit: '盘(Reel)', num: 3000, den: 1, formula: `1 盘(Reel) = 3000 ${base.unit || '颗'}` },
        { id: 2, baseUnit: base.unit || '颗', bizUnit: '外箱(CTN)', num: 15000, den: 1, formula: `1 外箱(CTN) = 15000 ${base.unit || '颗'}` },
      ];
    }
    if (!base.attachments?.length) {
      base.attachments = [
        { id: 'ATT-M1', name: `${base.code}_强盛科技承认书与规格Datasheet_V2.pdf`, fileType: '规格承认书PDF', size: 1530880, uploader: base.createdBy || actor, uploadTime: `${TODAY} 10:00:00`, remark: '受控研发规格书' },
        { id: 'ATT-M2', name: `${base.code}_RoHS2.0与HF无卤管控标准检验卡.pdf`, fileType: '环保检验卡PDF', size: 532480, uploader: 'zhangwei_张伟', uploadTime: `${TODAY} 11:30:00`, remark: 'IQC入料检验依据' },
      ];
    }
    setDetail({ mode, data: base, tab: 'base', dirty: mode === 'create' });
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.materials,
    (m, id) => m.id === id || m.code === id,
    found => openDetail('view', found),
    () => setDetail(null)
  );

  const saveDetail = () => {
    const d = detail.data;
    if (!d.code?.trim() || !d.name?.trim()) {
      ctx?.notify?.('请填写必填项：物料编码与物料名称', 'error');
      return;
    }
    if (detail.mode === 'create' && state.materials.some(m => m.code === d.code.trim())) {
      ctx?.notify?.(`物料编码 ${d.code} 已存在`, 'error');
      return;
    }
    commit(prev => {
      if (detail.mode === 'create') {
        prev.materials.unshift({
          ...d,
          code: d.code.trim(),
          name: d.name.trim(),
          id: `MAT-${Date.now()}`,
          mallSync: d.syncMall === '是' ? '同步成功' : '未推送',
          mallMsg: d.syncMall === '是' ? `SKU_${d.code.trim()}` : '生产性BOM物料',
          erpSync: d.erpSync || '待同步',
          erpMsg: d.erpMsg || `MARA_${d.erpCode}`,
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
        });
      } else {
        const idx = prev.materials.findIndex(x => x.id === d.id);
        if (idx >= 0) {
          prev.materials[idx] = { ...prev.materials[idx], ...d, updatedBy: actor, updatedDate: NOW_STR() };
        }
      }
      (d.attachments || []).forEach(att =>
        syncAttachmentToGlobal(prev, att, { docNo: d.code, bizType: '物料技术规范' })
      );
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/material/save',
        content: `${detail.mode === 'create' ? '新建' : '修改'}物料主数据 ${d.code}（${d.name}）`,
        docNo: d.code,
        actionType: detail.mode === 'create' ? '新建物料' : '修改物料',
      });
      return prev;
    });
    ctx?.notify?.(detail.mode === 'create' ? `物料主数据 ${d.code} 创建成功` : `物料主数据 ${d.code} 保存成功`);
    clearRouteDoc();
  };

  if (detail) {
    const editable = detail.mode !== 'view';
    const d = detail.data;
    const patch = (k, v) => {
      setDetail(old => {
        const next = { ...old.data, [k]: v };
        if (k === 'category') {
          const codePrefix = String(v).split('_')[0];
          const foundCat = state.matCategories.find(c => c.code === codePrefix);
          if (foundCat) next.levelCode = foundCat.levelCode;
        }
        return { ...old, data: next, dirty: true };
      });
    };

    return (
      <QqtDetailShell
        title={detail.mode === 'create' ? '新建物料主数据' : detail.mode === 'edit' ? `编辑物料主数据 · ${d.code}` : `物料主数据详情 · ${d.code}`}
        subtitle={d.name}
        copyValue={d.code}
        status={d.groupDeleted === '是' ? '已停用' : '正常'}
        dirty={editable && detail.dirty}
        onDirtyChange={ctx?.setDirty}
        onBack={clearRouteDoc}
        actions={[
          detail.mode === 'view' && d.groupDeleted !== '是' && {
            label: '编 辑',
            icon: Pencil,
            onClick: () => setDetail(old => ({ ...old, mode: 'edit' })),
          },
          editable && { label: '保 存', tone: 'primary', onClick: saveDetail },
        ]}
      >
        <QqtTabs
          active={detail.tab}
          onChange={t => setDetail(old => ({ ...old, tab: t }))}
          tabs={[
            { key: 'base', label: '基础信息' },
            { key: 'org', label: '物料行/组织工厂视图', badge: d.orgViews?.length || 0 },
            { key: 'uom', label: '计量单位换算', badge: d.uomConversions?.length || 0 },
            { key: 'files', label: '附件', badge: d.attachments?.length || 0 },
          ]}
        />

        <div className="p-3.5">
          {detail.tab === 'base' && (
            <QqtFormGrid
              editable={editable}
              values={d}
              onChange={patch}
              fields={[
                { key: 'code', label: '物料编码', required: true, readOnly: detail.mode === 'edit' },
                { key: 'name', label: '物料名称', required: true },
                { key: 'spec', label: '物料描述/规格', required: true },
                {
                  key: 'group',
                  label: '物料组',
                  type: 'select',
                  options: ['功率半导体', '协议控制IC', '圆柱锂电芯', '聚合物电芯', '电源主板模组', '无线充模组', '精密连接器', '成品/半成品线材', 'CNC五金件', '精密注塑件', '电子化工辅料', '精品零售彩盒', '产线非标测试设备'],
                },
                {
                  key: 'category',
                  label: '物料分类',
                  required: true,
                  type: 'select',
                  options: state.matCategories.filter(c => c.status === '正常' || d.category?.startsWith(c.code)).map(c => `${c.code}_${c.name}`),
                },
                { key: 'levelCode', label: '物料分类级别编码', readOnly: true },
                { key: 'brand', label: '物料品牌' },
                { key: 'purchaseType', label: '采购类型', type: 'select', options: ['标准采购', '委外/OEM采购', '寄售采购', '设备资产采购'] },
                { key: 'unit', label: '基本计量单位', required: true, type: 'select', options: ['颗', '节', '片', '套', 'PCS', '条', '件', 'KG', '只', '台'] },
                { key: 'sourceListEnabled', label: '是否启用货源清单', type: 'select', options: ['是', '否'] },
                {
                  key: 'inspectMode',
                  label: '检验方式',
                  type: 'select',
                  options: ['IQC严格抽检(AQL 0.4)', 'IQC正常抽检(AQL 0.65)', 'IQC全检内阻压差+抽检容量', 'IQC功能ATE抽检+ATE报告核验', '免检入库(驻厂首件签样)', '设备工程部+IQC联合验收'],
                },
                { key: 'erpCode', label: 'ERP料号' },
                { key: 'underTol', label: '欠量容差率(%)', type: 'number' },
                { key: 'overTol', label: '超量容差率(%)', type: 'number' },
                { key: 'syncMall', label: '是否传入ERP/商城', type: 'select', options: ['是', '否'] },
                { key: 'groupDeleted', label: '集团级删除', readOnly: true },
                { key: 'erpSync', label: 'ERP接口状态', readOnly: true },
                { key: 'erpMsg', label: 'ERP返回信息', readOnly: true },
                { key: 'createdBy', label: '创建人', readOnly: true },
                { key: 'updatedDate', label: '最后修改时间', readOnly: true },
                { key: 'remark', label: '技术与包装备注', type: 'textarea', span: 3 },
              ]}
            />
          )}

          {detail.tab === 'org' && (
            <QqtEditableLineTable
              title="物料行组织工厂视图"
              rowKey="id"
              editable={editable}
              rows={d.orgViews || []}
              addLabel="新增组织工厂行"
              onAddRow={() =>
                patch('orgViews', [
                  ...(d.orgViews || []),
                  {
                    id: Date.now(),
                    factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂',
                    purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
                    purchaseGroup: orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体组',
                    storageLoc: orgOpts.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓',
                    safetyStock: 1000,
                    moq: 500,
                    mrpOwner: 'MRP_01',
                    status: '正常供货',
                  },
                ])
              }
              onChangeRow={(idx, key, val) =>
                patch('orgViews', (d.orgViews || []).map((r, i) => (i === idx ? { ...r, [key]: val } : r)))
              }
              onDeleteRow={row => patch('orgViews', (d.orgViews || []).filter(x => x.id !== row.id))}
              columns={[
                { key: 'factory', title: '工厂', width: 200, editable: true, editType: 'select', options: orgOpts.factories },
                { key: 'purchaseOrg', title: '采购组织', width: 200, editable: true, editType: 'select', options: orgOpts.purchaseOrgs },
                { key: 'purchaseGroup', title: '采购组', width: 190, editable: true, editType: 'select', options: orgOpts.purchaseGroups },
                { key: 'storageLoc', title: '默认库存地点', width: 205, editable: true, editType: 'select', options: orgOpts.storageLocations },
                { key: 'safetyStock', title: '安全库存', width: 110, type: 'number', editable: true, editType: 'number', min: 0 },
                { key: 'moq', title: '最小起订量', width: 110, type: 'number', editable: true, editType: 'number', min: 1 },
                { key: 'mrpOwner', title: 'MRP控制者', width: 110, editable: true },
                { key: 'status', title: '工厂供货状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
              ]}
            />
          )}

          {detail.tab === 'uom' && (
            <QqtEditableLineTable
              title="计量单位换算关系"
              rowKey="id"
              editable={editable}
              rows={d.uomConversions || []}
              addLabel="新增单位换算"
              onAddRow={() =>
                patch('uomConversions', [
                  ...(d.uomConversions || []),
                  { id: Date.now(), baseUnit: d.unit || 'PCS', bizUnit: '托盘(Pallet)', num: 1000, den: 1, formula: `1 托盘(Pallet) = 1000 ${d.unit || 'PCS'}` },
                ])
              }
              onChangeRow={(idx, key, val) =>
                patch(
                  'uomConversions',
                  (d.uomConversions || []).map((r, i) => {
                    if (i !== idx) return r;
                    const updated = { ...r, [key]: val };
                    updated.formula = `${updated.den || 1} ${updated.bizUnit || ''} = ${updated.num || 0} ${updated.baseUnit || ''}`;
                    return updated;
                  })
                )
              }
              onDeleteRow={row => patch('uomConversions', (d.uomConversions || []).filter(x => x.id !== row.id))}
              columns={[
                { key: 'baseUnit', title: '基本计量单位', width: 130 },
                { key: 'bizUnit', title: '业务/采购单位', width: 160, editable: true },
                { key: 'num', title: '换算分子(基本单位数)', width: 165, type: 'number', editable: true, editType: 'number', min: 1 },
                { key: 'den', title: '换算分母(业务单位数)', width: 165, type: 'number', editable: true, editType: 'number', min: 1 },
                { key: 'formula', title: '换算公式说明', width: 260 },
              ]}
            />
          )}

          {detail.tab === 'files' && (
            <QqtAttachmentPanel
              files={d.attachments || []}
              editable={editable}
              docNo={d.code}
              bizType="物料技术规范"
              defaultFileType="技术规格书PDF"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => patch('attachments', [...(d.attachments || []), entry])}
              onDelete={item => patch('attachments', (d.attachments || []).filter(a => (a.id || a.name) !== (item.id || item.name)))}
            />
          )}
        </div>
      </QqtDetailShell>
    );
  }

  const columns = [
    { key: 'code', title: '物料编码', width: 138, fixed: 'left', onClick: row => openDetail('view', row) },
    { key: 'name', title: '物料名称', width: 196 },
    { key: 'spec', title: '物料描述', width: 230 },
    { key: 'group', title: '物料组', width: 126 },
    { key: 'inspectMode', title: '检验方式', width: 185 },
    { key: 'category', title: '物料分类', width: 186 },
    { key: 'levelCode', title: '物料分类级别编码', width: 132, align: 'center' },
    { key: 'brand', title: '物料品牌', width: 146 },
    {
      key: 'groupDeleted',
      title: '集团级删除',
      width: 102,
      align: 'center',
      render: v => (
        <span className={v === '是' ? 'text-[#cf1322] font-semibold bg-[#fff1f0] px-2 py-0.5 rounded border border-[#ffa39e]' : 'text-[#595959]'}>
          {v}
        </span>
      ),
    },
    { key: 'unit', title: '基本计量单位', width: 108, align: 'center' },
    { key: 'purchaseType', title: '采购类型', width: 118 },
    { key: 'sourceListEnabled', title: '是否启用货源清单', width: 132, align: 'center' },
    { key: 'underTol', title: '欠量容差率', width: 104, type: 'number' },
    { key: 'overTol', title: '超量容差率', width: 104, type: 'number' },
    { key: 'erpCode', title: 'ERP料号', width: 118 },
    { key: 'syncMall', title: '是否传入ERP/商城', width: 136, align: 'center' },
    { key: 'remark', title: '备注', width: 220 },
    { key: 'mallSync', title: '商城接口状态', width: 112, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'mallMsg', title: '商城接口返回信息', width: 136 },
    { key: 'erpSync', title: 'ERP接口状态', width: 112, align: 'center', render: v => <QqtStatusBadge value={v || '同步成功'} /> },
    { key: 'erpMsg', title: 'ERP返回信息', width: 140 },
    { key: 'createdBy', title: '创建人', width: 136 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 136 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
  ];

  const logRecords = useMemo(() => {
    if (!logRow) return [];
    const persisted = state.docAuditLogs?.[logRow.code] || [];
    return [
      ...persisted,
      { action: logRow.groupDeleted === '是' ? '已停用' : '生效', detail: `ERP料号 ${logRow.erpCode}，检验方式：${logRow.inspectMode}`, actor: logRow.updatedBy, time: logRow.updatedDate },
      { action: 'SAP建档', detail: `物料分类 ${logRow.category}，创建人 ${logRow.createdBy}`, actor: logRow.createdBy, time: logRow.createdDate },
    ];
  }, [logRow, state.docAuditLogs]);

  return (
    <>
      <StandardListPage
        tableCode="PurchaseMaterialHeadList"
        caption="物料主数据列表"
        rows={state.materials}
        queryFields={[
          { key: 'code', label: '物料编码', placeholder: '请输入物料编号/ERP料号', keys: ['code', 'erpCode'] },
          { key: 'name', label: '物料名称', placeholder: '请输入物料名称/规格/分类', keys: ['name', 'spec', 'category'] },
          {
            key: 'groupDeleted',
            label: '集团级删除',
            type: 'select',
            options: ['否', '是'],
          },
        ]}
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: () => openDetail('create') },
          {
            label: '批量删除',
            disabled: selectedRows.length === 0,
            onClick: () => setConfirmDel({ rows: selectedRows, clearSelection }),
          },
          { label: '导入物料行', icon: Upload, onClick: () => setImportKind('org') },
          { label: '导入计量单位', icon: Upload, onClick: () => setImportKind('uom') },
          {
            label: '↓ 获取ERP数据',
            icon: RefreshCw,
            onClick: () => {
              commit(prev => {
                prev.materials.forEach(m => {
                  m.erpSync = '同步成功';
                  m.erpMsg = `MARA_${m.erpCode || m.code}`;
                  m.updatedBy = 'SAP_MARA_JOB';
                  m.updatedDate = NOW_STR();
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/material/syncFromErp',
                  content: `从 SAP MARA/MARC 接口增量校对 ${prev.materials.length} 条物料主数据`,
                  actionType: 'ERP同步',
                });
                return prev;
              });
              ctx?.notify?.(`已从 SAP MARA/MARC 同步校对 ${state.materials.length} 条物料档案`);
            },
          },
          {
            label: '↑ 推送到ERP',
            onClick: () => {
              const targetIds = new Set(selectedRows.map(r => r.id));
              commit(prev => {
                let cnt = 0;
                prev.materials.forEach(m => {
                  if (!targetIds.size || targetIds.has(m.id)) {
                    m.erpSync = '同步成功';
                    m.erpMsg = `MARA_${m.erpCode || m.code}`;
                    m.updatedBy = actor;
                    m.updatedDate = NOW_STR();
                    cnt++;
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/material/pushErp',
                  content: `推送 ${cnt} 条物料主数据至 SAP ERP`,
                  actionType: '推送ERP',
                });
                return prev;
              });
              clearSelection();
              ctx?.notify?.('已将所选物料同步回写至 SAP ERP');
            },
          },
          {
            label: '↑ 推送到商城',
            onClick: () => {
              commit(prev => {
                let cnt = 0;
                prev.materials.forEach(m => {
                  if (m.syncMall === '是' && m.groupDeleted !== '是') {
                    m.mallSync = '同步成功';
                    m.mallMsg = `SKU_${m.code}`;
                    cnt++;
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/material/pushMall',
                  content: `推送 ${cnt} 条商城物料至企企通内采商城`,
                  actionType: '推送商城',
                });
                return prev;
              });
              ctx?.notify?.('已将允许上架物料推送至内采商城');
            },
          },
          {
            label: '更多',
            dropdownItems: [
              { label: '导出Excel/CSV', onClick: () => exportCsv('强盛科技物料主数据') },
            ],
          },
        ]}
        columns={columns}
        actionWidth={188}
        rowActions={row => {
          const locked = row.groupDeleted === '是';
          return [
            { label: '查看', onClick: () => openDetail('view', row) },
            {
              label: '编辑',
              disabled: locked,
              reason: locked ? '集团级删除=是，已锁定禁止编辑' : undefined,
              onClick: () => openDetail('edit', row),
            },
            {
              label: '删除',
              danger: true,
              disabled: locked,
              reason: locked ? '集团级删除=是，已锁定禁止删除' : undefined,
              onClick: () => setConfirmDel({ rows: [row] }),
            },
            { label: '记录', onClick: () => setLogRow(row) },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmDel)}
        title="删除物料主数据确认"
        message={confirmDel ? `确定删除所选 ${confirmDel.rows.length} 条物料主数据吗？` : ''}
        description="集团级删除=是的锁定物料将被自动跳过。"
        tone="danger"
        onClose={() => setConfirmDel(null)}
        onConfirm={() => {
          const rows = confirmDel.rows || [];
          const locked = rows.filter(r => r.groupDeleted === '是');
          const deletable = rows.filter(r => r.groupDeleted !== '是');
          if (!deletable.length) {
            ctx?.notify?.(`所选物料 ${locked.map(x => x.code).join(',')} 为集团级删除锁定状态，禁止删除！`, 'error');
            return;
          }
          commit(prev => {
            const delIds = new Set(deletable.map(x => x.id));
            prev.materials = prev.materials.filter(m => !delIds.has(m.id));
            appendAuditLog(prev, {
              user: actor,
              method: 'DELETE /srm/material',
              content: `删除物料主数据：${deletable.map(x => x.code).join('、')}`,
              actionType: '删除物料',
            });
            return prev;
          });
          confirmDel.clearSelection?.();
          ctx?.notify?.(
            locked.length
              ? `已删除 ${deletable.length} 条物料（跳过 ${locked.length} 条集团级锁定物料）`
              : `已删除 ${deletable.length} 条物料主数据`
          );
        }}
      />

      <CsvBatchImportModal
        open={importKind === 'org'}
        onClose={() => setImportKind(null)}
        title="批量导入物料行/组织工厂视图"
        templateFileName="物料行组织工厂视图导入模板.csv"
        columns={[
          { key: 'materialCode', label: '物料编码', sample: 'IC-GAN-0650' },
          { key: 'factory', label: '工厂', sample: 'D02_深圳光明精密电子二厂' },
          { key: 'purchaseOrg', label: '采购组织', sample: 'C02_智能充电事业部采购部' },
          { key: 'purchaseGroup', label: '采购组', sample: 'Z01_IC与功率半导体组' },
          { key: 'safetyStock', label: '安全库存', sample: '3000', defaultValue: '2000' },
          { key: 'moq', label: '最小起订量', sample: '1500', defaultValue: '1000' },
        ]}
        onImport={rows => {
          let updated = 0;
          commit(prev => {
            rows.forEach((r, i) => {
              const mat = prev.materials.find(m => m.code === r.materialCode);
              if (!mat) return;
              if (!Array.isArray(mat.orgViews)) mat.orgViews = [];
              mat.orgViews.push({
                id: Date.now() + i,
                factory: r.factory || orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂',
                purchaseOrg: r.purchaseOrg || orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
                purchaseGroup: r.purchaseGroup || orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体组',
                storageLoc: orgOpts.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓',
                safetyStock: Number(r.safetyStock) || 1000,
                moq: Number(r.moq) || 500,
                mrpOwner: 'MRP_IMP',
                status: '正常供货',
              });
              mat.updatedBy = actor;
              mat.updatedDate = NOW_STR();
              updated++;
            });
            appendAuditLog(prev, {
              user: actor,
              method: 'POST /srm/material/importOrgViews',
              content: `批量导入 ${updated} 条物料行工厂视图`,
              actionType: '导入物料行',
            });
            return prev;
          });
          ctx?.notify?.(updated ? `已导入 ${updated} 条物料工厂视图` : '未匹配到有效物料编码，请核对第一列物料编码', updated ? 'success' : 'warn');
        }}
      />

      <CsvBatchImportModal
        open={importKind === 'uom'}
        onClose={() => setImportKind(null)}
        title="批量导入计量单位换算关系"
        templateFileName="物料计量单位换算模板.csv"
        columns={[
          { key: 'materialCode', label: '物料编码', sample: 'IC-GAN-0650' },
          { key: 'bizUnit', label: '业务采购单位', sample: '大箱(MasterCTN)' },
          { key: 'num', label: '换算分子(基本单位数)', sample: '30000', defaultValue: '1000' },
          { key: 'den', label: '换算分母(业务单位数)', sample: '1', defaultValue: '1' },
        ]}
        onImport={rows => {
          let updated = 0;
          commit(prev => {
            rows.forEach((r, i) => {
              const mat = prev.materials.find(m => m.code === r.materialCode);
              if (!mat || !r.bizUnit) return;
              if (!Array.isArray(mat.uomConversions)) mat.uomConversions = [];
              const num = Number(r.num) || 1000;
              const den = Number(r.den) || 1;
              mat.uomConversions.push({
                id: Date.now() + i,
                baseUnit: mat.unit || 'PCS',
                bizUnit: r.bizUnit,
                num,
                den,
                formula: `${den} ${r.bizUnit} = ${num} ${mat.unit || 'PCS'}`,
              });
              updated++;
            });
            appendAuditLog(prev, {
              user: actor,
              method: 'POST /srm/material/importUom',
              content: `批量导入 ${updated} 条物料计量单位换算关系`,
              actionType: '导入计量单位',
            });
            return prev;
          });
          ctx?.notify?.(updated ? `已导入 ${updated} 条计量单位换算记录` : '未匹配到有效物料编码', updated ? 'success' : 'warn');
        }}
      />

      <QqtAuditLogModal
        open={Boolean(logRow)}
        onClose={() => setLogRow(null)}
        title="物料主数据同步与变更日志"
        docNo={logRow?.code}
        records={logRecords}
      />
    </>
  );
}

/* ============================================================================
 * 3. 价格主数据 (priceRecords) —— 7个Tab + 35列 + 真实货源清单/配额落库 + 税码联动 + BPM审批闭环
 * ========================================================================== */
export function PriceRecordsPage({ ctx }) {
  const { state, dispatch, commit } = useSrmStore();
  const actor = getActor(ctx, 'chenyaping_陈雅萍');
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);

  const [detail, setDetail] = useState(null); // { mode, data, tab, dirty }
  const [trendOpen, setTrendOpen] = useState(false);
  const [trendMat, setTrendMat] = useState('IC-GAN-0650');
  const [sourceListModal, setSourceListModal] = useState(null); // { candidates, ratios }
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerTab, setLedgerTab] = useState('sourceLists');
  const [confirmVoid, setConfirmVoid] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);

  const openDetail = (mode, row) => {
    const base = row
      ? structuredClone(row)
      : {
          recordNo: nextDocNo('PC', state.priceRecords.map(p => p.recordNo)),
          recordType: '标准',
          status: '新建',
          approvalStatus: '未审批',
          supplierEls: '31015852',
          supplierName: '深圳纳芯微源半导体有限公司',
          purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
          purchaseGroup: orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体组',
          companyCode: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
          factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂',
          materialCode: 'IC-GAN-0650',
          materialName: 'GaN氮化镓功率芯片',
          currency: '人民币',
          taxCode: 'J1',
          taxRate: 13,
          priceGross: 12.2,
          priceNet: Number((12.2 / 1.13).toFixed(4)),
          priceUnit: 1,
          minOrderQty: 3000,
          minPackQty: 3000,
          leadDays: 8,
          validFrom: TODAY,
          validTo: '2027-12-02',
          ladderText: '3000+:¥12.20; 10000+:¥11.60',
          sourceDocNo: '手工新建',
          remark: '',
        };
    if (!base.ladders?.length) {
      const rate = Number(base.taxRate ?? getTaxRateByCode(base.taxCode));
      base.ladders = [
        { id: 1, minQty: base.minOrderQty || 1000, maxQty: 9999, taxCode: base.taxCode || 'J1', taxRate: rate, priceGross: base.priceGross, priceNet: base.priceNet },
        { id: 2, minQty: 10000, maxQty: 999999, taxCode: base.taxCode || 'J1', taxRate: rate, priceGross: Number((base.priceGross * 0.95).toFixed(4)), priceNet: Number(((base.priceGross * 0.95) / (1 + rate / 100)).toFixed(4)) },
      ];
    }
    if (!base.attachments?.length) {
      base.attachments = [
        { id: 'ATT-PC1', name: `${base.recordNo}_供应商报价单与BOM成本拆解表(CBD).pdf`, fileType: '核价依据PDF', size: 803840, uploader: base.createdBy || actor, uploadTime: base.createdDate || NOW_STR(), remark: '核价归档依据' },
      ];
    }
    setDetail({ mode, data: base, tab: 'ladders', dirty: mode === 'create' });
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.priceRecords,
    (p, id) => p.id === id || p.recordNo === id,
    found => openDetail('view', found),
    () => setDetail(null)
  );

  const openBpmForRecord = rec => {
    const task = (state.bpmTasks || []).find(t => t.bizNo === rec.recordNo);
    ctx?.openBpmFlow?.({
      docNo: rec.recordNo,
      bizType: '价格主数据核价审批流',
      status: rec.approvalStatus,
      logs: task?.logs,
    });
  };

  const saveDetail = submitApprove => {
    const d = detail.data;
    if (!d.materialCode || !d.supplierEls || !(Number(d.priceGross) > 0)) {
      ctx?.notify?.('请完整填写供应商、物料编码及大于0的含税单价', 'error');
      return;
    }
    if (d.validFrom && d.validTo && d.validFrom > d.validTo) {
      ctx?.notify?.('有效起始日不能晚于有效截止日', 'error');
      return;
    }
    const freezeCheck = checkSupplierFrozen(state, d.supplierEls, '寻源');
    if (submitApprove && !freezeCheck.ok) {
      ctx?.notify?.(`冻结拦截：${freezeCheck.reason}`, 'error');
      return;
    }
    for (const l of d.ladders || []) {
      if (Number(l.minQty) >= Number(l.maxQty)) {
        ctx?.notify?.(`阶梯价格区间校验失败：数量下限(${l.minQty})必须小于数量上限(${l.maxQty})`, 'error');
        return;
      }
    }

    const ladderSummary = (d.ladders || [])
      .map(l => `${l.minQty}+:¥${Number(l.priceGross).toFixed(2)}`)
      .join('; ');
    const finalStatus = submitApprove ? (d.validFrom > TODAY ? '未生效' : '新建') : d.status;
    const finalApproval = submitApprove ? '审批中' : d.approvalStatus;

    commit(prev => {
      const payload = {
        ...d,
        ladderText: ladderSummary || d.ladderText,
        status: finalStatus,
        approvalStatus: finalApproval,
        erpSync: '待同步',
        erpMsg: d.erpMsg || '—',
        updatedBy: actor,
        updatedDate: NOW_STR(),
      };
      if (detail.mode === 'create') {
        prev.priceRecords.unshift({
          ...payload,
          id: `PC-${Date.now()}`,
          createdBy: actor,
          createdDate: NOW_STR(),
        });
      } else {
        const idx = prev.priceRecords.findIndex(x => x.id === d.id);
        if (idx >= 0) prev.priceRecords[idx] = payload;
      }
      (d.attachments || []).forEach(att =>
        syncAttachmentToGlobal(prev, att, { docNo: d.recordNo, bizType: '价格主数据核价附件', supplierEls: d.supplierEls })
      );
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/price/save',
        content: `${submitApprove ? '提交核价审批' : '保存草稿'}：${d.recordNo}（${d.materialCode} / ${d.supplierName} ¥${Number(d.priceGross).toFixed(4)}）`,
        docNo: d.recordNo,
        actionType: submitApprove ? '提交审批' : '保存草稿',
      });
      return prev;
    });

    if (submitApprove) {
      dispatch({
        type: 'CREATE_BPM_TASK',
        actor,
        bizType: '价格信息记录审批',
        bizNo: d.recordNo,
        route: 'priceRecords',
        theme: `${d.materialCode} ${d.materialName} (${d.supplierName}) 含税¥${Number(d.priceGross).toFixed(4)}`,
      });
      ctx?.notify?.(`价格记录 ${d.recordNo} 已提交审批中心，请前往【待办审批】核准生效！`);
    } else {
      ctx?.notify?.(`价格记录 ${d.recordNo} 已保存草稿`);
    }
    clearRouteDoc();
  };

  if (detail) {
    const d = detail.data;
    const editable = detail.mode !== 'view' && (d.status === '新建' || d.status === '审批拒绝') && d.approvalStatus !== '审批中';
    const patch = (k, v) => {
      setDetail(old => {
        const next = { ...old.data, [k]: v };
        if (k === 'supplierEls') {
          const sup = state.suppliers.find(s => s.elsAccount === v);
          if (sup) next.supplierName = sup.name;
        }
        if (k === 'materialCode') {
          const mat = state.materials.find(m => m.code === v);
          if (mat) next.materialName = mat.name;
        }
        if (k === 'taxCode') {
          next.taxRate = getTaxRateByCode(v, next.taxRate ?? 13);
        }
        if (k === 'priceGross' || k === 'taxRate' || k === 'taxCode') {
          const g = Number(next.priceGross) || 0;
          const r = Number(next.taxRate ?? 13);
          next.priceNet = Number((g / (1 + r / 100)).toFixed(4));
        }
        return { ...old, data: next, dirty: true };
      });
    };

    const supFreeze = checkSupplierFrozen(state, d.supplierEls, '寻源');

    return (
      <QqtDetailShell
        title={detail.mode === 'create' ? '新建价格信息记录' : `价格信息记录详情 · ${d.recordNo}`}
        subtitle={`${d.materialCode} ${d.materialName}`}
        copyValue={d.recordNo}
        status={d.status}
        dirty={editable && detail.dirty}
        onDirtyChange={ctx?.setDirty}
        onBack={clearRouteDoc}
        actions={[
          detail.mode === 'view' && (d.status === '新建' || d.status === '审批拒绝') && d.approvalStatus !== '审批中' && {
            label: '编 辑',
            icon: Pencil,
            onClick: () => setDetail(old => ({ ...old, mode: 'edit' })),
          },
          editable && { label: '保 存', onClick: () => saveDetail(false) },
          editable && { label: '提交审批', tone: 'primary', onClick: () => saveDetail(true) },
          {
            label: '价格趋势图',
            icon: TrendingUp,
            onClick: () => {
              setTrendMat(d.materialCode);
              setTrendOpen(true);
            },
          },
          {
            label: '查看流程',
            onClick: () => openBpmForRecord(d),
          },
        ]}
      >
        <div className="p-3.5 space-y-3">
          {!supFreeze.ok && (
            <div className="px-3 py-2 bg-[#fff1f0] border border-[#ffa39e] rounded text-[12.5px] text-[#cf1322]">
              风险预警：{supFreeze.reason}，该供应商当前禁止提交寻源/核价审批。
            </div>
          )}

          <QqtFormGrid
            editable={editable}
            values={d}
            onElsClick={ctx?.onElsClick}
            onChange={patch}
            fields={[
              { key: 'recordNo', label: '价格记录号', readOnly: true },
              { key: 'recordType', label: '价格记录类型', required: true, type: 'select', options: ['标准', '寄售', '委外'] },
              { key: 'status', label: '状态', readOnly: true },
              {
                key: 'supplierEls',
                label: '供应商ELS账号',
                required: true,
                isEls: true,
                type: 'select',
                options: state.suppliers
                  .filter(s => s.stage === '合格供应商' || s.elsAccount === d.supplierEls)
                  .map(s => ({
                    value: s.elsAccount,
                    label: `${s.elsAccount}_${s.name}${!checkSupplierFrozen(state, s.elsAccount, '寻源').ok ? '（已冻结）' : ''}`,
                  })),
              },
              { key: 'supplierName', label: '供应商名称', readOnly: true },
              { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: orgOpts.purchaseOrgs },
              { key: 'purchaseGroup', label: '采购组', type: 'select', options: orgOpts.purchaseGroups },
              { key: 'companyCode', label: '公司代码', type: 'select', options: orgOpts.companies },
              { key: 'factory', label: '工厂', type: 'select', options: orgOpts.factories },
              {
                key: 'materialCode',
                label: '物料编码',
                required: true,
                type: 'select',
                options: state.materials.filter(m => m.groupDeleted !== '是' || m.code === d.materialCode).map(m => ({ value: m.code, label: `${m.code}_${m.name}` })),
              },
              { key: 'materialName', label: '物料名称', readOnly: true },
              { key: 'currency', label: '币别', type: 'select', options: ['人民币', '美元', '港币', '欧元'] },
              { key: 'taxCode', label: '税码', type: 'select', options: ['J1', 'J13', 'J9', 'J6', 'J3', 'J0'] },
              { key: 'taxRate', label: '税率(%)', type: 'number' },
              { key: 'priceGross', label: '含税单价', required: true, type: 'number', precision: 4 },
              { key: 'priceNet', label: '未税单价(自动反算)', readOnly: true, precision: 4 },
              { key: 'priceUnit', label: '价格单位', type: 'number' },
              { key: 'minOrderQty', label: '最小订单数量', type: 'number' },
              { key: 'minPackQty', label: '最小包装量', type: 'number' },
              { key: 'leadDays', label: '计划交货天数', type: 'number' },
              { key: 'validFrom', label: '有效起始日', required: true, type: 'date' },
              { key: 'validTo', label: '有效截止日', required: true, type: 'date' },
              { key: 'sourceDocNo', label: '寻源来源单号', readOnly: true },
              { key: 'approvalStatus', label: '审批状态', readOnly: true },
              { key: 'remark', label: '核价备注', type: 'textarea', span: 3 },
            ]}
          />

          <QqtTabs
            active={detail.tab}
            onChange={t => setDetail(old => ({ ...old, tab: t }))}
            tabs={[
              { key: 'ladders', label: '阶梯价格明细', badge: d.ladders?.length || 0 },
              { key: 'files', label: '核价依据附件', badge: d.attachments?.length || 0 },
            ]}
          />

          {detail.tab === 'ladders' && (
            <QqtEditableLineTable
              title="阶梯价格明细表"
              rowKey="id"
              editable={editable}
              rows={d.ladders || []}
              addLabel="新增阶梯区间"
              onAddRow={() => {
                const last = (d.ladders || [])[(d.ladders || []).length - 1];
                const nextMin = last ? Number(last.maxQty || 10000) + 1 : 1000;
                const nextGross = Number(((last?.priceGross || d.priceGross) * 0.96).toFixed(4));
                const rate = Number(d.taxRate ?? 13);
                patch('ladders', [
                  ...(d.ladders || []),
                  { id: Date.now(), minQty: nextMin, maxQty: nextMin * 5, taxCode: d.taxCode, taxRate: rate, priceGross: nextGross, priceNet: Number((nextGross / (1 + rate / 100)).toFixed(4)) },
                ]);
              }}
              onChangeRow={(idx, key, val) =>
                patch(
                  'ladders',
                  (d.ladders || []).map((x, i) => {
                    if (i !== idx) return x;
                    const nx = { ...x, [key]: val };
                    if (key === 'taxCode') nx.taxRate = getTaxRateByCode(val, nx.taxRate ?? 13);
                    if (key === 'priceGross' || key === 'taxRate' || key === 'taxCode') {
                      nx.priceNet = Number((Number(nx.priceGross || 0) / (1 + (Number(nx.taxRate ?? 13)) / 100)).toFixed(4));
                    }
                    return nx;
                  })
                )
              }
              onDeleteRow={row => patch('ladders', (d.ladders || []).filter(x => x.id !== row.id))}
              columns={[
                { key: 'minQty', title: '数量下限', width: 140, type: 'number', editable: true, editType: 'number', min: 1 },
                { key: 'maxQty', title: '数量上限', width: 140, type: 'number', editable: true, editType: 'number', min: 1 },
                { key: 'taxCode', title: '税码', width: 110, editable: true, editType: 'select', options: ['J1', 'J13', 'J9', 'J6', 'J3', 'J0'] },
                { key: 'taxRate', title: '税率(%)', width: 110, type: 'number', editable: true, editType: 'number', min: 0 },
                { key: 'priceNet', title: '未税单价(4位)', width: 150, type: 'number', precision: 4 },
                { key: 'priceGross', title: '含税单价(4位)', width: 150, type: 'number', precision: 4, editable: true, editType: 'number', step: '0.01' },
              ]}
            />
          )}

          {detail.tab === 'files' && (
            <QqtAttachmentPanel
              files={d.attachments || []}
              editable={editable}
              docNo={d.recordNo}
              bizType="价格主数据核价附件"
              defaultFileType="核价依据PDF"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => patch('attachments', [...(d.attachments || []), entry])}
              onDelete={item => patch('attachments', (d.attachments || []).filter(a => (a.id || a.name) !== (item.id || item.name)))}
            />
          )}
        </div>

        <PriceTrendModal
          open={trendOpen}
          onClose={() => setTrendOpen(false)}
          materials={state.materials}
          priceRecords={state.priceRecords}
          initialMatCode={trendMat}
          onSelectRecord={rec => openDetail('view', rec)}
        />
      </QqtDetailShell>
    );
  }

  const columns = [
    { key: 'recordNo', title: '价格记录号', width: 152, fixed: 'left', onClick: row => openDetail('view', row) },
    { key: 'recordType', title: '价格记录类型', width: 108, align: 'center' },
    { key: 'status', title: '状态', width: 92, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'approvalStatus', title: '审批状态', width: 104, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'supplierEls', title: '供应商ELS账号', width: 124, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 205 },
    { key: 'purchaseOrg', title: '采购组织', width: 185 },
    { key: 'purchaseGroup', title: '采购组', width: 175 },
    { key: 'companyCode', title: '公司代码', width: 195 },
    { key: 'factory', title: '工厂', width: 175 },
    { key: 'materialCode', title: '物料编码', width: 138 },
    { key: 'materialName', title: '物料名称', width: 195 },
    { key: 'currency', title: '币别', width: 84, align: 'center' },
    { key: 'taxCode', title: '税码', width: 78, align: 'center' },
    { key: 'taxRate', title: '税率', width: 78, align: 'right', render: v => `${v}%` },
    { key: 'priceNet', title: '未税单价', width: 118, type: 'number', precision: 4 },
    { key: 'priceGross', title: '含税单价', width: 118, type: 'number', precision: 4 },
    { key: 'priceUnit', title: '价格单位', width: 92, type: 'number' },
    { key: 'minOrderQty', title: '最小订单数量', width: 116, type: 'number' },
    { key: 'minPackQty', title: '最小包装量', width: 106, type: 'number' },
    { key: 'leadDays', title: '计划交货天数', width: 112, type: 'number' },
    { key: 'validFrom', title: '有效起始日', width: 115 },
    { key: 'validTo', title: '有效截止日', width: 115 },
    { key: 'remark', title: '备注', width: 190 },
    {
      key: 'ladderText',
      title: '阶梯价格',
      width: 175,
      render: (v, row) => (
        <button type="button" onClick={e => { e.stopPropagation(); openDetail('view', row); }} className="qqt-link">
          {v || '查看阶梯'}
        </button>
      ),
    },
    {
      key: 'sourceDocNo',
      title: '供应商投标/寻源来源单号',
      width: 175,
      render: v =>
        v && /^(PE|EB|ZB)/.test(v) ? (
          <button type="button" onClick={e => { e.stopPropagation(); ctx?.openDocTrace?.(v); }} className="qqt-link font-mono">
            {v}
          </button>
        ) : (
          <span>{v || '—'}</span>
        ),
    },
    { key: 'createdBy', title: '创建人', width: 136 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 120 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
    { key: 'erpSync', title: '接口状态', width: 108, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'erpMsg', title: '接口返回信息', width: 132 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="PurchaseInformationRecordsList"
        caption="价格主数据列表"
        rows={state.priceRecords}
        onElsClick={ctx?.onElsClick}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '未生效', label: '未生效' },
          { key: '冻结', label: '冻结' },
          { key: '作废', label: '作废' },
          { key: '失效', label: '失效' },
          { key: '生效', label: '生效' },
        ]}
        queryFields={[
          {
            key: 'kw',
            label: '物料编码/物料描述',
            placeholder: '物料编码/物料描述/记录号/供应商',
            keys: ['materialCode', 'materialName', 'recordNo', 'supplierName', 'supplierEls'],
          },
          {
            key: 'purchaseOrg',
            label: '采购组织',
            type: 'select',
            options: orgOpts.purchaseOrgs,
          },
        ]}
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: () => openDetail('create') },
          {
            label: '+ 价格趋势图',
            tone: 'primary',
            icon: TrendingUp,
            onClick: () => {
              if (selectedRows[0]?.materialCode) setTrendMat(selectedRows[0].materialCode);
              setTrendOpen(true);
            },
          },
          {
            label: '批量删除',
            disabled: selectedRows.length === 0,
            onClick: () => setConfirmDel({ rows: selectedRows, clearSelection }),
          },
          {
            label: '+ 生成货源清单',
            icon: ListChecks,
            onClick: () => {
              const candidates = (selectedRows.length ? selectedRows : state.priceRecords).filter(p => p.status === '生效');
              if (!candidates.length) {
                ctx?.notify?.('请至少勾选一条【生效】状态的价格记录生成货源清单', 'warn');
                return;
              }
              const byMat = {};
              candidates.forEach(c => { byMat[c.materialCode] = (byMat[c.materialCode] || 0) + 1; });
              const ratios = {};
              candidates.forEach(c => {
                const existingSl = (state.sourceLists || []).find(s => s.materialCode === c.materialCode && s.supplierEls === c.supplierEls);
                ratios[c.id] = existingSl ? existingSl.quotaRatio : Math.round(100 / (byMat[c.materialCode] || 1));
              });
              setSourceListModal({ candidates, ratios });
            },
          },
          {
            label: `货源清单/配额 (${(state.sourceLists || []).length})`,
            onClick: () => setLedgerOpen(true),
          },
          {
            label: '↓ 获取ERP数据',
            icon: RefreshCw,
            onClick: () => {
              commit(prev => {
                prev.priceRecords.forEach(p => {
                  if (p.status === '生效' || p.status === '未生效') {
                    p.erpSync = '同步成功';
                    p.erpMsg = p.erpMsg && p.erpMsg !== '—' ? p.erpMsg : `INFO_${p.recordNo.slice(-8)}`;
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/price/syncFromErp',
                  content: '从 SAP EINA/EINE 同步校对价格信息记录状态',
                  actionType: 'ERP同步',
                });
                return prev;
              });
              ctx?.notify?.('已从 SAP EINA/EINE 采购信息记录表增量同步核价数据');
            },
          },
          {
            label: '↑ 推送到ERP',
            onClick: () => {
              commit(prev => {
                let cnt = 0;
                prev.priceRecords.forEach(p => {
                  if (p.status === '生效') {
                    p.erpSync = '同步成功';
                    p.erpMsg = p.erpMsg === '—' ? `INFO_${p.recordNo.slice(-8)}` : p.erpMsg;
                    cnt++;
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/price/pushErp',
                  content: `推送 ${cnt} 条生效价格记录至 SAP ERP`,
                  actionType: '推送ERP',
                });
                return prev;
              });
              ctx?.notify?.('已将生效态价格记录推送至 SAP 采购信息记录');
            },
          },
          {
            label: '更多',
            dropdownItems: [
              { label: '导出价格台账CSV', onClick: () => exportCsv('强盛科技价格主数据台账') },
            ],
          },
        ]}
        columns={columns}
        actionWidth={208}
        rowActions={row => {
          const canEditOrDel = (row.status === '新建' || row.status === '审批拒绝') && row.approvalStatus !== '审批中';
          const canFreeze = row.status === '生效' || row.status === '未生效';
          const isFrozen = row.status === '冻结';
          const canVoid = row.status === '生效' || row.status === '未生效' || row.status === '冻结';
          return [
            { label: '查看', onClick: () => openDetail('view', row) },
            {
              label: '编辑',
              disabled: !canEditOrDel,
              reason: !canEditOrDel ? `当前状态[${row.status}/${row.approvalStatus}]禁止编辑` : undefined,
              onClick: () => openDetail('edit', row),
            },
            {
              label: isFrozen ? '解冻' : '冻结',
              disabled: !canFreeze && !isFrozen,
              reason: !canFreeze && !isFrozen ? `当前状态[${row.status}]不可执行冻结` : undefined,
              onClick: () => {
                const nextSt = isFrozen ? '生效' : '冻结';
                commit(prev => {
                  const rec = prev.priceRecords.find(x => x.id === row.id);
                  if (rec) {
                    rec.status = nextSt;
                    rec.updatedBy = actor;
                    rec.updatedDate = NOW_STR();
                  }
                  appendAuditLog(prev, {
                    user: actor,
                    method: 'POST /srm/price/freeze',
                    content: `价格记录 ${row.recordNo} 状态变更为【${nextSt}】`,
                    docNo: row.recordNo,
                    actionType: nextSt,
                  });
                  return prev;
                });
                ctx?.notify?.(`价格记录 ${row.recordNo} 已更新为【${nextSt}】`);
              },
            },
            {
              label: '更多',
              items: [
                canEditOrDel && {
                  label: '提交审批流',
                  onClick: () => {
                    const fr = checkSupplierFrozen(state, row.supplierEls, '寻源');
                    if (!fr.ok) {
                      ctx?.notify?.(`冻结拦截：${fr.reason}`, 'error');
                      return;
                    }
                    commit(prev => {
                      const rec = prev.priceRecords.find(x => x.id === row.id);
                      if (rec) {
                        rec.approvalStatus = '审批中';
                        rec.updatedBy = actor;
                        rec.updatedDate = NOW_STR();
                      }
                      return prev;
                    });
                    dispatch({
                      type: 'CREATE_BPM_TASK',
                      actor,
                      bizType: '价格信息记录审批',
                      bizNo: row.recordNo,
                      route: 'priceRecords',
                      theme: `${row.materialCode} ${row.materialName} (${row.supplierName}) ¥${row.priceGross}`,
                    });
                    ctx?.notify?.(`价格记录 ${row.recordNo} 已推送至审批中心待办`);
                  },
                },
                (canEditOrDel || row.approvalStatus === '审批中') && {
                  label: '快捷审批生效',
                  onClick: () => {
                    const fr = checkSupplierFrozen(state, row.supplierEls, '寻源');
                    if (!fr.ok) {
                      ctx?.notify?.(`冻结拦截：${fr.reason}`, 'error');
                      return;
                    }
                    const task = (state.bpmTasks || []).find(t => t.bizNo === row.recordNo && t.box === 'todo');
                    if (task) {
                      dispatch({ type: 'HANDLE_BPM_TASK', taskId: task.id, mode: 'approve', opinion: '价格主数据核准生效', actor });
                    } else {
                      commit(prev => {
                        const rec = prev.priceRecords.find(x => x.id === row.id);
                        if (rec) {
                          rec.status = rec.validFrom > TODAY ? '未生效' : '生效';
                          rec.approvalStatus = '审批通过';
                          rec.erpSync = '同步成功';
                          rec.erpMsg = `INFO_${row.recordNo.slice(-6)}`;
                          rec.updatedBy = actor;
                          rec.updatedDate = NOW_STR();
                        }
                        appendAuditLog(prev, {
                          user: actor,
                          method: 'POST /srm/price/approve',
                          content: `价格记录 ${row.recordNo} 核准生效`,
                          docNo: row.recordNo,
                          actionType: '审批生效',
                        });
                        return prev;
                      });
                    }
                    ctx?.notify?.(`价格记录 ${row.recordNo} 已审批通过并生效`);
                  },
                },
                canEditOrDel && {
                  label: '删除',
                  danger: true,
                  onClick: () => setConfirmDel({ rows: [row] }),
                },
                canVoid && {
                  label: '作废',
                  danger: true,
                  onClick: () => setConfirmVoid(row),
                },
                {
                  label: '趋势对比图',
                  onClick: () => {
                    setTrendMat(row.materialCode);
                    setTrendOpen(true);
                  },
                },
                {
                  label: '查看审批流',
                  onClick: () => openBpmForRecord(row),
                },
              ],
            },
          ];
        }}
      />

      <PriceTrendModal
        open={trendOpen}
        onClose={() => setTrendOpen(false)}
        materials={state.materials}
        priceRecords={state.priceRecords}
        initialMatCode={trendMat}
        onSelectRecord={rec => openDetail('view', rec)}
      />

      {sourceListModal && (
        <QqtDialog
          open
          title="由生效价格记录生成《货源清单 (Source List)》与供方配额"
          width={920}
          onClose={() => setSourceListModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setSourceListModal(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  const res = dispatch({
                    type: 'GENERATE_SOURCE_LISTS',
                    actor,
                    records: sourceListModal.candidates,
                    quotaRatios: sourceListModal.ratios,
                  });
                  ctx?.notify?.(`已真实落库并激活 ${res?.length || sourceListModal.candidates.length} 条货源清单及配额（需求池转订单可即时匹配）`);
                  setSourceListModal(null);
                  setLedgerOpen(true);
                }}
              >
                确认生成并落库
              </QqtButton>
            </>
          }
        >
          <div className="mb-2.5 px-3 py-2 bg-[#f6ffed] border border-[#b7eb8f] rounded text-[12.5px] text-[#389e0d]">
            已匹配 {sourceListModal.candidates.length} 条【生效】价格记录，可调整各供应商货源配额比例（%）后真实写入系统货源清单与配额台账：
          </div>
          <div className="qqt-table-wrap max-h-[340px]">
            <table className="qqt-table">
              <thead>
                <tr>
                  <th>物料编码</th>
                  <th>物料名称</th>
                  <th>工厂</th>
                  <th>供方ELS</th>
                  <th>合格供应商</th>
                  <th className="text-right">协议含税价</th>
                  <th className="w-28 text-right is-editable-col">配额比例(%)</th>
                  <th>有效期</th>
                </tr>
              </thead>
              <tbody>
                {sourceListModal.candidates.map(c => (
                  <tr key={c.id}>
                    <td className="font-mono">{c.materialCode}</td>
                    <td>{c.materialName}</td>
                    <td>{c.factory}</td>
                    <td className="font-mono">{c.supplierEls}</td>
                    <td>{c.supplierName}</td>
                    <td className="text-right font-mono">¥{fmtNum(c.priceGross, 4)}</td>
                    <td className="is-editable-col">
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={sourceListModal.ratios[c.id] ?? 100}
                        onChange={e =>
                          setSourceListModal(old => ({
                            ...old,
                            ratios: { ...old.ratios, [c.id]: Number(e.target.value) },
                          }))
                        }
                        className="qqt-input h-[26px] w-full text-right bg-white"
                      />
                    </td>
                    <td className="font-mono text-[11.5px]">{c.validFrom} ~ {c.validTo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </QqtDialog>
      )}

      {ledgerOpen && (
        <QqtDialog
          open
          title="标准货源清单 (Source List) 与供方配额台账"
          width={980}
          onClose={() => setLedgerOpen(false)}
          footer={<QqtButton tone="primary" onClick={() => setLedgerOpen(false)}>关 闭</QqtButton>}
        >
          <div className="space-y-3">
            <QqtTabs
              active={ledgerTab}
              onChange={setLedgerTab}
              tabs={[
                { key: 'sourceLists', label: '标准货源清单 (SAP EORD)', badge: (state.sourceLists || []).length },
                { key: 'quotas', label: '物料配额分配台账 (SAP MEQ1)', badge: (state.quotas || []).length },
              ]}
            />
            {ledgerTab === 'sourceLists' && (
              <QqtDataTable
                caption="货源清单台账"
                selectable={false}
                hidePagination
                rows={state.sourceLists || []}
                onElsClick={ctx?.onElsClick}
                columns={[
                  { key: 'slNo', title: '货源清单号', width: 138 },
                  { key: 'materialCode', title: '物料编码', width: 130 },
                  { key: 'materialName', title: '物料名称', width: 175 },
                  { key: 'factory', title: '适用工厂', width: 175 },
                  { key: 'supplierEls', title: '供方ELS', width: 108, isEls: true },
                  { key: 'supplierName', title: '合格供应商', width: 185 },
                  { key: 'priceRecordNo', title: '关联价格记录', width: 145 },
                  { key: 'priceGross', title: '含税单价', width: 100, type: 'number', precision: 4 },
                  { key: 'quotaRatio', title: '配额(%)', width: 88, align: 'right', render: v => `${v ?? 100}%` },
                  { key: 'status', title: '状态', width: 84, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'validTo', title: '有效截止日', width: 110 },
                ]}
              />
            )}
            {ledgerTab === 'quotas' && (
              <QqtEditableLineTable
                title="物料-供应商配额比例维护（支持行内直接调配）"
                rowKey="id"
                editable
                rows={state.quotas || []}
                onChangeRow={(idx, key, val) => {
                  commit(prev => {
                    if (prev.quotas?.[idx]) {
                      prev.quotas[idx][key] = val;
                      prev.quotas[idx].updatedBy = actor;
                      prev.quotas[idx].updatedDate = NOW_STR();
                      // 同步更新对应货源清单配额
                      const sl = (prev.sourceLists || []).find(
                        s => s.materialCode === prev.quotas[idx].materialCode && s.supplierEls === prev.quotas[idx].supplierEls
                      );
                      if (sl && key === 'quotaRatio') sl.quotaRatio = Number(val) || 0;
                    }
                    return prev;
                  });
                }}
                columns={[
                  { key: 'materialCode', title: '物料编码', width: 130 },
                  { key: 'materialName', title: '物料名称', width: 180 },
                  { key: 'factory', title: '工厂', width: 175 },
                  { key: 'supplierName', title: '合格供应商', width: 190 },
                  { key: 'quotaRatio', title: '配额占比(%)', width: 120, type: 'number', editable: true, editType: 'number', min: 0, max: 100 },
                  { key: 'minQty', title: '最小分配量', width: 115, type: 'number', editable: true, editType: 'number', min: 0 },
                  { key: 'validTo', title: '有效期至', width: 112 },
                  { key: 'status', title: '状态', width: 88, render: v => <QqtStatusBadge value={v} /> },
                ]}
              />
            )}
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(confirmDel)}
        title="删除价格记录确认"
        message={confirmDel ? `确定删除所选 ${confirmDel.rows.length} 条价格信息记录吗？` : ''}
        description="状态守卫：仅【新建】或【审批拒绝】且未在审批中的记录允许物理删除。"
        tone="danger"
        onClose={() => setConfirmDel(null)}
        onConfirm={() => {
          const rows = confirmDel.rows || [];
          const bad = rows.filter(r => (r.status !== '新建' && r.status !== '审批拒绝') || r.approvalStatus === '审批中');
          if (bad.length) {
            ctx?.notify?.('状态守卫拦截：存在非新建草稿或正在审批中的价格记录，禁止物理删除！', 'error');
            return;
          }
          commit(prev => {
            const delSet = new Set(rows.map(x => x.id));
            prev.priceRecords = prev.priceRecords.filter(p => !delSet.has(p.id));
            appendAuditLog(prev, {
              user: actor,
              method: 'DELETE /srm/price',
              content: `删除价格记录：${rows.map(r => r.recordNo).join('、')}`,
              actionType: '删除价格记录',
            });
            return prev;
          });
          confirmDel.clearSelection?.();
          ctx?.notify?.(`已删除 ${rows.length} 条新建价格记录`);
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmVoid)}
        title="作废价格记录确认"
        message={confirmVoid ? `确定作废价格记录【${confirmVoid.recordNo}】吗？` : ''}
        description="作废后该价格记录将失效，无法被后续需求池转订单引用。"
        tone="danger"
        requireReason
        reasonLabel="作废原因"
        onClose={() => setConfirmVoid(null)}
        onConfirm={reason => {
          if (!confirmVoid) return;
          commit(prev => {
            const rec = prev.priceRecords.find(x => x.id === confirmVoid.id);
            if (rec) {
              rec.status = '作废';
              rec.remark = `${rec.remark ? `${rec.remark}；` : ''}作废：${reason}`;
              rec.updatedBy = actor;
              rec.updatedDate = NOW_STR();
            }
            appendAuditLog(prev, {
              user: actor,
              method: 'POST /srm/price/void',
              content: `作废价格记录 ${confirmVoid.recordNo}，原因：${reason}`,
              docNo: confirmVoid.recordNo,
              actionType: '作废',
            });
            return prev;
          });
          ctx?.notify?.(`价格记录 ${confirmVoid.recordNo} 已作废`, 'warn');
        }}
      />
    </>
  );
}

/* ============================================================================
 * 4. 汇率维护 (exchangeRates) —— 14列 + 明确直接标价法 + 历次汇率审计 Modal
 * ========================================================================== */
export function ExchangeRatesPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx, 'wangfang_王芳');
  const [modal, setModal] = useState(null);
  const [rateErrors, setRateErrors] = useState({});
  const [historyRow, setHistoryRow] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);

  const openModal = (mode, row) => {
    setRateErrors({});
    setModal({
      mode,
      data: row
        ? { ...row }
        : { year: '2026', baseCurrency: '人民币', targetCurrency: '新加坡元', rate: 5.362, sourceType: '手工维护' },
    });
  };

  const saveRate = () => {
    const d = modal.data;
    const errs = {};
    if (!d.year) errs.year = '请选择汇率年份';
    if (!d.baseCurrency) errs.baseCurrency = '请选择基准货币';
    if (!d.targetCurrency) errs.targetCurrency = '请选择目标货币';
    if (!(Number(d.rate) > 0)) errs.rate = '请输入大于 0 的有效汇率';
    if (Object.keys(errs).length > 0) {
      setRateErrors(errs);
      const labels = { year: '汇率年份', baseCurrency: '基准货币', targetCurrency: '目标货币', rate: '折算汇率（须大于 0）' };
      ctx?.notify?.(`请完善必填项：${Object.keys(errs).map(k => labels[k]).join('、')}`, 'error');
      return;
    }
    setRateErrors({});
    commit(prev => {
      if (modal.mode === 'create') {
        prev.exchangeRates.unshift({
          ...d,
          id: `ER-${Date.now()}`,
          rate: Number(d.rate),
          erpSync: '待同步',
          erpMsg: 'MANUAL_NEW',
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
          history: [{ rate: Number(d.rate), date: TODAY, by: actor, note: '初始化手工维护' }],
        });
      } else {
        const target = prev.exchangeRates.find(x => x.id === d.id);
        if (target) {
          const oldRate = target.rate;
          target.year = d.year;
          target.baseCurrency = d.baseCurrency;
          target.targetCurrency = d.targetCurrency;
          target.rate = Number(d.rate);
          target.updatedBy = actor;
          target.updatedDate = NOW_STR();
          target.history = [
            { rate: Number(d.rate), prevRate: oldRate, date: NOW_STR(), by: actor, note: `由 ${oldRate} 调整为 ${Number(d.rate).toFixed(4)}` },
            ...(target.history || []),
          ];
        }
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/exchangeRate/save',
        content: `维护 ${d.year} 年度汇率：1 ${d.targetCurrency} = ${Number(d.rate).toFixed(4)} ${d.baseCurrency}`,
        actionType: '汇率维护',
      });
      return prev;
    });
    ctx?.notify?.(`已保存汇率：1 ${d.targetCurrency} = ${Number(d.rate).toFixed(4)} ${d.baseCurrency}`);
    setModal(null);
  };

  const columns = [
    { key: 'year', title: '汇率年份', width: 100, align: 'center' },
    { key: 'baseCurrency', title: '基准货币(本位币)', width: 128, align: 'center' },
    { key: 'targetCurrency', title: '目标货币(原币)', width: 124, align: 'center' },
    {
      key: 'rate',
      title: '折算汇率(1目标=X基准)',
      width: 165,
      type: 'number',
      precision: 4,
      render: (v, row) => (
        <span className="font-mono font-semibold text-[#0958d9]" title={`1 ${row.targetCurrency} = ${Number(v).toFixed(4)} ${row.baseCurrency}`}>
          {Number(v).toFixed(4)}
        </span>
      ),
    },
    { key: 'createdBy', title: '创建人', width: 138 },
    { key: 'createdDate', title: '创建时间', width: 162 },
    { key: 'updatedBy', title: '修改人', width: 138 },
    { key: 'updatedDate', title: '修改时间', width: 162 },
    { key: 'sourceType', title: '来源类型', width: 112, align: 'center' },
    { key: 'erpSync', title: '接口状态', width: 112, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'erpMsg', title: '接口返回信息', width: 136 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="BpExchangeRateList"
        caption="汇率维护列表"
        rows={state.exchangeRates}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '汇率年份/货币/汇率', keys: ['year', 'baseCurrency', 'targetCurrency', 'rate'] },
        ]}
        toolbarActions={[
          { label: '+ 新增', tone: 'primary', onClick: () => openModal('create') },
          {
            label: '↓ 获取ERP数据',
            icon: RefreshCw,
            onClick: () => {
              commit(prev => {
                prev.exchangeRates.forEach(r => {
                  r.erpSync = '同步成功';
                  r.erpMsg = `TCURR_${r.year}_OK`;
                  r.updatedBy = 'SAP_TCURR_JOB';
                  r.updatedDate = NOW_STR();
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/exchangeRate/syncErp',
                  content: `从 SAP TCURR 汇率表同步更新 ${prev.exchangeRates.length} 条央行中间价汇率`,
                  actionType: '汇率同步',
                });
                return prev;
              });
              ctx?.notify?.('已从 SAP TCURR 汇率表同步校对最新中间价汇率');
            },
          },
          {
            label: '↑ 推送到ERP',
            onClick: () => {
              commit(prev => {
                prev.exchangeRates.forEach(r => {
                  r.erpSync = '同步成功';
                  r.updatedBy = actor;
                  r.updatedDate = NOW_STR();
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/exchangeRate/pushErp',
                  content: '推送手工维护汇率至 SAP ERP',
                  actionType: '推送ERP',
                });
                return prev;
              });
              ctx?.notify?.('已推送手工维护汇率至 SAP ERP');
            },
          },
        ]}
        columns={columns}
        actionWidth={210}
        rowActions={row => [
          { label: '查看', onClick: () => openModal('view', row) },
          { label: '编辑', onClick: () => openModal('edit', row) },
          { label: '删除', danger: true, onClick: () => setConfirmDel(row) },
          { label: '历史记录', onClick: () => setHistoryRow(row) },
        ]}
      />

      {modal && (
        <QqtDialog
          open
          title={modal.mode === 'create' ? '新增年度汇率' : modal.mode === 'edit' ? '编辑汇率' : '查看汇率详情'}
          width={740}
          onClose={() => { setRateErrors({}); setModal(null); }}
          footer={
            modal.mode === 'view' ? (
              <QqtButton tone="primary" onClick={() => { setRateErrors({}); setModal(null); }}>关 闭</QqtButton>
            ) : (
              <>
                <QqtButton onClick={() => { setRateErrors({}); setModal(null); }}>取 消</QqtButton>
                <QqtButton tone="primary" onClick={saveRate}>保 存</QqtButton>
              </>
            )
          }
        >
          <div className="mb-3 px-3 py-1.5 bg-[#f0f7ff] border border-[#bae0ff] rounded text-[12px] text-[#0958d9]">
            直接标价法换算公式：1 {modal.data.targetCurrency || '目标货币'} = {Number(modal.data.rate || 0).toFixed(4)} {modal.data.baseCurrency || '基准货币'}
          </div>
          <QqtFormGrid
            editable={modal.mode !== 'view'}
            values={modal.data}
            errors={rateErrors}
            onChange={(k, v) => {
              if (rateErrors[k]) setRateErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
              setModal(old => ({ ...old, data: { ...old.data, [k]: v } }));
            }}
            fields={[
              { key: 'year', label: '汇率年份', required: true, type: 'select', options: ['2026', '2027', '2025'] },
              { key: 'baseCurrency', label: '基准货币(本位币)', required: true, type: 'select', options: ['人民币', '美元'] },
              { key: 'targetCurrency', label: '目标货币(原币)', required: true, type: 'select', options: ['美元', '欧元', '港币', '日元', '英镑', '新加坡元'] },
              { key: 'rate', label: '折算汇率(1:X)', tooltip: '直接标价法：1 单位目标货币 = X 单位基准货币', required: true, type: 'number', precision: 4 },
              { key: 'sourceType', label: '来源类型', readOnly: true },
              { key: 'erpMsg', label: 'SAP汇率表标识', readOnly: true },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(confirmDel)}
        title="删除汇率记录确认"
        message={confirmDel ? `确定删除 ${confirmDel.year} 年【${confirmDel.targetCurrency} → ${confirmDel.baseCurrency}】汇率记录吗？` : ''}
        tone="danger"
        onClose={() => setConfirmDel(null)}
        onConfirm={() => {
          if (!confirmDel) return;
          commit(prev => {
            prev.exchangeRates = prev.exchangeRates.filter(x => x.id !== confirmDel.id);
            appendAuditLog(prev, {
              user: actor,
              method: 'DELETE /srm/exchangeRate',
              content: `删除 ${confirmDel.year} 年 ${confirmDel.targetCurrency} 汇率记录`,
              actionType: '删除汇率',
            });
            return prev;
          });
          ctx?.notify?.(`已删除 ${confirmDel.targetCurrency} 汇率记录`);
        }}
      />

      {historyRow && (
        <QqtDialog
          open
          title={`历次汇率修改审计记录 · 1 ${historyRow.targetCurrency} = X ${historyRow.baseCurrency} (${historyRow.year})`}
          width={680}
          onClose={() => setHistoryRow(null)}
          footer={<QqtButton tone="primary" onClick={() => setHistoryRow(null)}>关 闭</QqtButton>}
        >
          <div className="qqt-table-wrap">
            <table className="qqt-table">
              <thead>
                <tr>
                  <th className="w-14 text-center">版本</th>
                  <th>换算关系</th>
                  <th className="text-right">生效汇率</th>
                  <th>修改人</th>
                  <th>生效/修改日期</th>
                  <th>审计说明</th>
                </tr>
              </thead>
              <tbody>
                {(historyRow.history || []).map((h, i) => (
                  <tr key={i}>
                    <td className="text-center">V{(historyRow.history?.length || 1) - i}</td>
                    <td>1 {historyRow.targetCurrency} → {historyRow.baseCurrency}</td>
                    <td className="text-right font-mono font-semibold text-[#0958d9]">{Number(h.rate).toFixed(4)}</td>
                    <td>{h.by}</td>
                    <td className="font-mono">{h.date}</td>
                    <td>{h.note || (i === 0 ? '当前现行有效汇率' : '历史归档汇率')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </QqtDialog>
      )}
    </>
  );
}
