import { useState } from 'react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtFormGrid } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { NOW_STR, TODAY, useSrmStore } from '../../store/srmStore';

/* ============================================================================
 * 1. 数量容差配置（qtyTolerances · 支持小数如 2.5）
 * ========================================================================== */
export function QtyTolerancesView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { actor, toast } = helpers;

  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const rows = state.performance?.qtyTolerances || [];

  const handleSave = () => {
    const sup = state.suppliers.find(s => s.elsAccount === modal.supplierEls) || state.suppliers[0];
    const tol = Number(modal.tolerance);
    if (!Number.isFinite(tol) || tol < 0) {
      toast('请输入合法的非负数量容差数值（支持小数如 2.5）', 'error');
      return;
    }
    commit(prev => {
      if (modal.id) {
        prev.performance.qtyTolerances = prev.performance.qtyTolerances.map(q => (q.id === modal.id ? {
          ...q,
          supplierEls: sup.elsAccount,
          supplierName: sup.name,
          supplierErp: sup.erpCode || 'V20260101',
          accountGroup: modal.accountGroup,
          tolerance: tol,
          updatedBy: actor,
          updatedDate: NOW_STR(),
        } : q));
      } else {
        prev.performance.qtyTolerances.unshift({
          id: `QT-${Date.now()}`,
          supplierEls: sup.elsAccount,
          supplierName: sup.name,
          supplierErp: sup.erpCode || 'V20260101',
          accountGroup: modal.accountGroup || '普通供应商',
          tolerance: tol,
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
        });
      }
      return prev;
    });
    setModal(null);
    toast('数量容差配置已保存生效');
  };

  return (
    <>
      <StandardListPage
        tableCode="ElsQuantityToleranceSettingList"
        caption="数量容差配置"
        rows={rows}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '供应商名称/供应商ELS号', keys: ['supplierEls', 'supplierName', 'supplierErp'] },
        ]}
        toolbarActions={[
          {
            label: '+ 新增',
            tone: 'primary',
            onClick: () => setModal({ id: null, supplierEls: '31037902', accountGroup: '普通供应商', tolerance: 2.5 }),
          },
        ]}
        columns={[
          { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 225 },
          { key: 'supplierErp', title: '供应商ERP编码', width: 125 },
          { key: 'accountGroup', title: '供应商账户组', width: 120 },
          { key: 'tolerance', title: '数量容差(%)', width: 115, type: 'number', render: v => <strong className="font-mono text-[#0958d9]">±{v}%</strong> },
          { key: 'createdBy', title: '创建人', width: 140 },
          { key: 'createdDate', title: '创建时间', width: 165 },
          { key: 'updatedBy', title: '修改人', width: 140 },
          { key: 'updatedDate', title: '修改时间', width: 165 },
        ]}
        actionWidth={135}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '编辑', onClick: () => setModal({ ...row }) },
          { label: '删除', danger: true, onClick: () => setDeleteTarget(row) },
        ]}
      />

      {modal && (
        <QqtDialog
          open
          title={modal.id ? '编辑数量容差配置' : '新增数量容差配置'}
          width={680}
          onClose={() => setModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSave}>确定</QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={modal}
            onChange={(k, v) => setModal(old => ({ ...old, [k]: v }))}
            fields={[
              {
                key: 'supplierEls',
                label: '供应商ELS账号',
                type: 'select',
                required: true,
                span: 2,
                options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
              },
              { key: 'accountGroup', label: '供应商账户组', type: 'select', options: ['普通供应商', '一次性供应商', '临时供应商'] },
              { key: 'tolerance', label: '数量容差(%)', type: 'number', required: true, span: 3, placeholder: '支持输入小数如 2.5 表示允许 ±2.5% 交货偏差' },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除数量容差规则"
        message={`确定删除供应商 ${deleteTarget?.supplierName} 的数量容差规则吗？`}
        tone="danger"
        confirmText="确认删除"
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          commit(prev => {
            prev.performance.qtyTolerances = prev.performance.qtyTolerances.filter(q => q.id !== target.id);
            return prev;
          });
          toast('数量容差规则已删除');
        }}
      />
    </>
  );
}

/* ============================================================================
 * 2. 时间容差设置（timeTolerances · 版本自动递增 + 13列《历史版本》弹窗）
 * ========================================================================== */
export function TimeTolerancesView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { actor, toast } = helpers;

  const [editModal, setEditModal] = useState(null);
  const [historyRow, setHistoryRow] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const rows = state.performance?.timeTolerances || [];

  const handleSaveTimeTol = () => {
    const sup = state.suppliers.find(s => s.elsAccount === editModal.supplierEls) || state.suppliers[0];
    const early = Number(editModal.earlyDiff) || 0;
    const late = Number(editModal.lateDiff) || 0;
    const unit = editModal.unit || '天';

    commit(prev => {
      if (editModal.id) {
        prev.performance.timeTolerances = prev.performance.timeTolerances.map(item => {
          if (item.id !== editModal.id) return item;
          const nextVer = (Number(item.version) || 1) + 1;
          const prevHist = (item.history || []).map((h, i) => (i === 0 ? { ...h, validTo: TODAY } : h));
          const newHistEntry = {
            version: nextVer,
            earlyDiff: early,
            lateDiff: late,
            unit,
            validFrom: TODAY,
            validTo: '2099-12-31',
            by: actor,
            createdTime: NOW_STR(),
          };
          return {
            ...item,
            supplierEls: sup.elsAccount,
            supplierName: sup.name,
            supplierErp: sup.erpCode || 'V20260101',
            accountGroup: editModal.accountGroup || item.accountGroup || '普通供应商',
            earlyDiff: early,
            lateDiff: late,
            unit,
            version: nextVer,
            updatedBy: actor,
            updatedDate: NOW_STR(),
            history: [newHistEntry, ...prevHist],
          };
        });
      } else {
        const nowStr = NOW_STR();
        prev.performance.timeTolerances.unshift({
          id: `TT-${Date.now()}`,
          supplierEls: sup.elsAccount,
          supplierName: sup.name,
          supplierErp: sup.erpCode || 'V20260101',
          accountGroup: editModal.accountGroup || '普通供应商',
          earlyDiff: early,
          lateDiff: late,
          unit,
          version: 1,
          createdBy: actor,
          createdDate: nowStr,
          updatedBy: actor,
          updatedDate: nowStr,
          history: [
            { version: 1, earlyDiff: early, lateDiff: late, unit, validFrom: TODAY, validTo: '2099-12-31', by: actor, createdTime: nowStr },
          ],
        });
      }
      return prev;
    });
    setEditModal(null);
    toast(editModal.id ? '时间容差修改成功，已自动递增生成新历史版本号！' : '时间容差配置已新增（版本号 V1）');
  };

  return (
    <>
      <StandardListPage
        tableCode="ElsTimeToleranceSettingList"
        caption="时间容差设置"
        rows={rows}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '供应商名称/供应商ELS号', keys: ['supplierEls', 'supplierName', 'supplierErp'] },
        ]}
        toolbarActions={[
          {
            label: '+ 新增',
            tone: 'primary',
            onClick: () => setEditModal({ id: null, supplierEls: '31026801', accountGroup: '普通供应商', earlyDiff: 2, lateDiff: 1, unit: '天' }),
          },
        ]}
        columns={[
          { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 225 },
          { key: 'supplierErp', title: '供应商ERP编码', width: 125 },
          { key: 'accountGroup', title: '供应商账户组', width: 120 },
          { key: 'earlyDiff', title: '提前差', width: 90, type: 'number' },
          { key: 'lateDiff', title: '延迟差', width: 90, type: 'number' },
          { key: 'unit', title: '时间判定单位', width: 115, align: 'center' },
          { key: 'version', title: '当前版本', width: 90, align: 'center', render: v => <span className="font-mono text-[#0958d9]">V{v || 1}</span> },
          { key: 'createdBy', title: '创建人', width: 140 },
          { key: 'createdDate', title: '创建时间', width: 165 },
          { key: 'updatedBy', title: '修改人', width: 140 },
          { key: 'updatedDate', title: '修改时间', width: 165 },
        ]}
        actionWidth={190}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '编辑', onClick: () => setEditModal({ ...row }) },
          { label: '历史记录', onClick: () => setHistoryRow(row) },
          { label: '删除', danger: true, onClick: () => setDeleteTarget(row) },
        ]}
      />

      {editModal && (
        <QqtDialog
          open
          title={editModal.id ? `编辑时间容差（保存后升级为 V${(Number(editModal.version) || 1) + 1}）` : '新增时间容差设置'}
          width={740}
          onClose={() => setEditModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setEditModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSaveTimeTol}>保存</QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={editModal}
            onChange={(k, v) => setEditModal(old => ({ ...old, [k]: v }))}
            fields={[
              {
                key: 'supplierEls',
                label: '供应商ELS账号',
                type: 'select',
                required: true,
                span: 2,
                options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
              },
              { key: 'accountGroup', label: '供应商账户组', type: 'select', options: ['普通供应商', '一次性供应商', '临时供应商'] },
              { key: 'earlyDiff', label: '提前差', type: 'number', required: true },
              { key: 'lateDiff', label: '延迟差', type: 'number', required: true },
              { key: 'unit', label: '时间判定单位', type: 'select', required: true, options: ['天', '小时'] },
            ]}
          />
        </QqtDialog>
      )}

      {historyRow && (
        <QqtDialog
          open
          title={`时间容差历史版本 · ${historyRow.supplierName}`}
          width={1060}
          onClose={() => setHistoryRow(null)}
          footer={<QqtButton tone="primary" onClick={() => setHistoryRow(null)}>确定</QqtButton>}
        >
          <QqtDataTable
            caption="时间容差历史版本记录"
            selectable={false}
            hidePagination
            rows={(historyRow.history || []).map((h, i) => ({
              id: `${historyRow.id}-V${h.version}-${i}`,
              supplierName: historyRow.supplierName,
              accountGroup: historyRow.accountGroup || '普通供应商',
              supplierEls: historyRow.supplierEls,
              supplierErp: historyRow.supplierErp || 'V20260101',
              earlyDiff: h.earlyDiff,
              lateDiff: h.lateDiff,
              validFrom: h.validFrom,
              validTo: h.validTo,
              version: h.version,
              unit: h.unit || historyRow.unit || '天',
              createdBy: historyRow.createdBy,
              createdDate: h.createdTime || historyRow.createdDate,
              updatedBy: h.by || historyRow.updatedBy,
            }))}
            columns={[
              { key: 'supplierName', title: '供应商名称', width: 215 },
              { key: 'accountGroup', title: '账户组', width: 110 },
              { key: 'supplierEls', title: '供应商ELS账号', width: 125 },
              { key: 'supplierErp', title: '供应商ERP编码', width: 125 },
              { key: 'earlyDiff', title: '提前差', width: 85, type: 'number' },
              { key: 'lateDiff', title: '延迟差', width: 85, type: 'number' },
              { key: 'validFrom', title: '生效时间', width: 115 },
              { key: 'validTo', title: '失效时间', width: 115 },
              { key: 'version', title: '版本号', width: 80, align: 'center', render: v => `V${v}` },
              { key: 'unit', title: '时间判定单位', width: 110, align: 'center' },
              { key: 'createdBy', title: '创建人', width: 135 },
              { key: 'createdDate', title: '创建时间', width: 160 },
              { key: 'updatedBy', title: '修改人', width: 135 },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除时间容差配置"
        message={`确定删除供应商 ${deleteTarget?.supplierName} 的时间容差配置吗？`}
        tone="danger"
        confirmText="确认删除"
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          commit(prev => {
            prev.performance.timeTolerances = prev.performance.timeTolerances.filter(x => x.id !== target.id);
            return prev;
          });
          toast('时间容差配置已删除');
        }}
      />
    </>
  );
}

/* ============================================================================
 * 3. 时间窗口设置（timeWindows · 绩效申诉/绩效批复天数）
 * ========================================================================== */
export function TimeWindowsView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { actor, toast } = helpers;

  const [modal, setModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const rows = (state.performance?.timeWindows || []).map(w => ({
    ...w,
    updatedBy: w.updatedBy || w.createdBy,
    updatedDate: w.updatedDate || w.createdDate,
  }));

  const handleSave = () => {
    const sup = state.suppliers.find(s => s.elsAccount === modal.supplierEls) || state.suppliers[0];
    const days = Math.max(1, Math.round(Number(modal.days) || 3));
    const dup = (state.performance?.timeWindows || []).find(
      w => w.id !== modal.id && w.supplierEls === sup.elsAccount && w.accountGroup === modal.accountGroup && w.windowType === modal.windowType
    );
    if (dup) {
      toast(`该供应商【${modal.windowType}】窗口已存在，请直接编辑现有记录`, 'warn');
      return;
    }
    commit(prev => {
      if (modal.id) {
        prev.performance.timeWindows = prev.performance.timeWindows.map(w => (w.id === modal.id ? {
          ...w,
          supplierEls: sup.elsAccount,
          supplierName: sup.name,
          supplierErp: sup.erpCode || 'V20260101',
          accountGroup: modal.accountGroup,
          windowType: modal.windowType,
          days,
          remark: modal.remark,
          updatedBy: actor,
          updatedDate: NOW_STR(),
        } : w));
      } else {
        prev.performance.timeWindows.unshift({
          id: `TW-${Date.now()}`,
          supplierEls: sup.elsAccount,
          supplierName: sup.name,
          supplierErp: sup.erpCode || 'V20260101',
          accountGroup: modal.accountGroup || '普通供应商',
          windowType: modal.windowType || '绩效申诉',
          days,
          remark: modal.remark || '',
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
        });
      }
      return prev;
    });
    setModal(null);
    toast('绩效时间窗口配置已保存');
  };

  return (
    <>
      <StandardListPage
        tableCode="ElsTimeWindowSettingList"
        caption="时间窗口设置"
        rows={rows}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '供应商名称/供应商ELS号', keys: ['supplierEls', 'supplierName'] },
          { key: 'windowType', label: '窗口类型', type: 'select', options: ['绩效申诉', '绩效批复'] },
        ]}
        toolbarActions={[
          {
            label: '+ 新增',
            tone: 'primary',
            onClick: () => setModal({ id: null, supplierEls: '31015852', accountGroup: '普通供应商', windowType: '绩效批复', days: 3, remark: '采购员须在3个工作日内批复OTD申诉' }),
          },
        ]}
        columns={[
          { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 220 },
          { key: 'supplierErp', title: '供应商ERP编码', width: 125 },
          { key: 'accountGroup', title: '供应商账户组', width: 115 },
          { key: 'windowType', title: '窗口类型', width: 115, render: v => <QqtStatusBadge value={v} tone={v === '绩效申诉' ? 'info' : 'warning'} /> },
          { key: 'days', title: '时间窗口(天)', width: 110, type: 'number' },
          { key: 'remark', title: '备注', width: 230 },
          { key: 'createdBy', title: '创建人', width: 130 },
          { key: 'createdDate', title: '创建时间', width: 160 },
          { key: 'updatedBy', title: '修改人', width: 130 },
          { key: 'updatedDate', title: '修改时间', width: 160 },
        ]}
        actionWidth={135}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '编辑', onClick: () => setModal({ ...row }) },
          { label: '删除', danger: true, onClick: () => setDeleteTarget(row) },
        ]}
      />

      {modal && (
        <QqtDialog
          open
          title={modal.id ? '编辑时间窗口设置' : '新增时间窗口设置'}
          width={740}
          onClose={() => setModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSave}>保存</QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={modal}
            onChange={(k, v) => setModal(old => ({ ...old, [k]: v }))}
            fields={[
              {
                key: 'supplierEls',
                label: '供应商ELS账号',
                type: 'select',
                required: true,
                span: 2,
                options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
              },
              { key: 'accountGroup', label: '供应商账户组', type: 'select', options: ['普通供应商', '一次性供应商', '临时供应商'] },
              { key: 'windowType', label: '窗口类型', type: 'select', required: true, options: ['绩效申诉', '绩效批复'] },
              { key: 'days', label: '时间窗口(天)', type: 'number', required: true },
              { key: 'remark', label: '备注说明', span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除时间窗口设置"
        message={`确定删除供应商 ${deleteTarget?.supplierName} 的【${deleteTarget?.windowType}】窗口设置吗？`}
        tone="danger"
        confirmText="确认删除"
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          commit(prev => {
            prev.performance.timeWindows = prev.performance.timeWindows.filter(w => w.id !== target.id);
            return prev;
          });
          toast('时间窗口记录已删除');
        }}
      />
    </>
  );
}
