// 采购简式合同管理（采购端） / 销售合同管理（供应商端）列表页
import { useMemo, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { getActor, resolveSupplier, useSrmStore } from '../../store/srmStore';
import { createBlankContract } from './constants';
import { ContractDetailView } from './ContractDetailView';

export function ContractListPage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const isSupplier = ctx.role === 'supplier';
  const curSupplier = resolveSupplier(ctx, state.suppliers);
  const actor = getActor(ctx);

  const [viewState, setViewState] = useState(null); // { mode: 'view'|'edit'|'create', id? }
  const [historyContract, setHistoryContract] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.contracts,
    (c, docId) => c.id === docId || c.contractNo === docId,
    found => setViewState({ mode: 'view', id: found.id }),
    () => setViewState(null)
  );

  const visibleContracts = useMemo(() => {
    const base = isSupplier
      ? (state.contracts || []).filter(c => c.supplierEls === curSupplier.elsAccount && c.status !== '新建')
      : (state.contracts || []);
    return base.map(c => ({ ...c, buyerEls: '31088801' }));
  }, [state.contracts, isSupplier, curSupplier.elsAccount]);

  if (viewState) {
    const activeDoc =
      viewState.mode === 'create'
        ? createBlankContract(state, actor)
        : (state.contracts || []).find(c => c.id === viewState.id);
    if (activeDoc) {
      return (
        <ContractDetailView
          key={`${viewState.mode}-${activeDoc.id}`}
          mode={viewState.mode}
          contract={activeDoc}
          isSupplier={isSupplier}
          ctx={ctx}
          onBack={clearRouteDoc}
          onSwitchEdit={id => setViewState({ mode: 'edit', id })}
        />
      );
    }
  }

  const historyRecords = historyContract
    ? [
        ...(historyContract.historyLogs || []).map((h, i) => ({
          id: `HL-${i}`,
          action: `${h.action} (V${h.version || 1})`,
          detail: h.detail,
          actor: h.actor,
          time: h.time,
        })),
        ...(state.docAuditLogs?.[historyContract.contractNo] || []),
      ]
    : [];

  if (isSupplier) {
    return (
      <>
        <StandardListPage
          tableCode="SupplierSalesContractList"
          caption="销售合同管理列表"
          rows={visibleContracts}
          statusField="status"
          statusTabs={[
            { key: 'ALL', label: '全部' },
            { key: '待供应商确认', label: '待供应商确认' },
            { key: '供应商退回', label: '供应商退回' },
            { key: '已归档', label: '已归档' },
            { key: '作废', label: '已作废', match: r => r.status === '作废' || r.status === '已作废' },
            { key: '已签署', label: '双方已签署', match: r => r.signStatus === '双方已签署' },
          ]}
          queryFields={[
            { key: 'kw', label: '关键字', placeholder: '请输入合同单号或合同名称', keys: ['contractNo', 'contractName'] },
            { key: 'status', label: '合同状态', type: 'select', options: ['待供应商确认', '供应商退回', '已归档', '作废'] },
          ]}
          toolbarActions={({ exportCsv }) => [
            { label: '导出', icon: Download, onClick: () => exportCsv('销售合同列表') },
          ]}
          onElsClick={ctx.onElsClick}
          columns={[
            { key: 'contractNo', title: '合同单号', width: 150, fixed: 'left', onClick: row => setViewState({ mode: 'view', id: row.id }) },
            { key: 'contractName', title: '合同名称', width: 245 },
            { key: 'status', title: '合同状态', width: 120, render: v => <QqtStatusBadge value={v} /> },
            { key: 'signStatus', title: '签署状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
            { key: 'version', title: '版本', width: 70, align: 'center', render: v => `V${v || 1}` },
            { key: 'companyCode', title: '采购方公司', width: 200 },
            { key: 'buyerEls', title: '采购方ELS账号', width: 125, isEls: true },
            { key: 'currency', title: '币别', width: 75 },
            { key: 'totalAmount', title: '含税总金额', width: 135, type: 'number', precision: 2 },
            { key: 'effectiveDate', title: '生效日期', width: 110 },
            { key: 'expiryDate', title: '失效日期', width: 110 },
          ]}
          actionWidth={225}
          rowActions={row => {
            const canAct = row.status === '待供应商确认';
            return [
              { label: '查看', onClick: () => setViewState({ mode: 'view', id: row.id }) },
              {
                label: '确认签署',
                disabled: !canAct,
                reason: '仅待供应商确认状态可签章确认',
                onClick: () => {
                  try {
                    dispatch({ type: 'SUPPLIER_CONFIRM_CONTRACT', id: row.id, actor });
                    ctx.notify?.(`已完成合同 ${row.contractNo} 签章确认并归档生效！`);
                  } catch (err) {
                    ctx.notify?.(err.message, 'error');
                  }
                },
              },
              {
                label: '退回',
                danger: true,
                disabled: !canAct,
                reason: '仅待供应商确认状态可退回',
                onClick: () => setReturnTarget(row),
              },
              {
                label: '预览',
                onClick: () => ctx.openPreview?.({ contract: row }),
              },
            ];
          }}
        />

        <QqtConfirmDialog
          open={Boolean(returnTarget)}
          title={`退回销售合同 · ${returnTarget?.contractNo || ''}`}
          message="退回后采购方将收到站内通知并可发起条款修订升版。"
          tone="danger"
          confirmText="确认退回"
          requireReason
          reasonLabel="退回原因"
          reasonPlaceholder="请输入具体的条款修改诉求或退回说明..."
          onClose={() => setReturnTarget(null)}
          onConfirm={reason => {
            try {
              dispatch({ type: 'SUPPLIER_RETURN_CONTRACT', id: returnTarget.id, reason, actor });
              ctx.notify?.(`合同 ${returnTarget.contractNo} 已退回采购方！`, 'warn');
            } catch (err) {
              ctx.notify?.(err.message, 'error');
            }
          }}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchaseContractHeadListSimple"
        caption="采购简式合同管理列表"
        rows={visibleContracts}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '审批中', label: '审批中' },
          { key: '待供应商确认', label: '待供应商确认' },
          { key: '供应商退回', label: '供应商退回' },
          { key: '已归档', label: '已归档' },
          { key: '作废', label: '已作废', match: r => r.status === '作废' || r.status === '已作废' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '合同单号 / 名称 / 供应商', keys: ['contractNo', 'contractName', 'supplierName', 'supplierEls'] },
          { key: 'approvalStatus', label: '审批状态', type: 'select', options: ['未审批', '审批中', '审批通过', '审批拒绝', '无需审批'] },
          { key: 'signDate', label: '签署日期', type: 'dateRange' },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '新增合同', tone: 'primary', icon: Plus, onClick: () => setViewState({ mode: 'create' }) },
          { label: '导出', icon: Download, onClick: () => exportCsv('采购简式合同列表') },
        ]}
        onElsClick={ctx.onElsClick}
        columns={[
          { key: 'contractNo', title: '合同单号', width: 150, fixed: 'left', onClick: row => setViewState({ mode: 'view', id: row.id }) },
          { key: 'contractName', title: '合同名称', width: 245 },
          { key: 'supplierEls', title: '供应商ELS账号', width: 120, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 200 },
          { key: 'status', title: '合同状态', width: 120, render: v => <QqtStatusBadge value={v} /> },
          { key: 'approvalStatus', title: '审批状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
          { key: 'signStatus', title: '签章状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
          { key: 'version', title: '版本', width: 70, align: 'center', render: v => `V${v || 1}` },
          { key: 'totalAmount', title: '含税总金额', width: 135, type: 'number', precision: 2 },
          { key: 'currency', title: '币别', width: 75 },
          { key: 'performMode', title: '履约方式', width: 145 },
          { key: 'templateName', title: '合同模板', width: 185 },
          { key: 'returnReason', title: '供应商退回原因', width: 210, render: v => (v ? <span className="text-[#cf1322]">{v}</span> : '—') },
          { key: 'effectiveDate', title: '生效日期', width: 108 },
          { key: 'expiryDate', title: '失效日期', width: 108 },
          { key: 'createdBy', title: '创建人', width: 130 },
        ]}
        actionWidth={225}
        rowActions={row => [
          { label: '查看', onClick: () => setViewState({ mode: 'view', id: row.id }) },
          {
            label: '编辑',
            disabled: row.status !== '新建',
            reason: '仅新建草稿状态允许编辑',
            onClick: () => setViewState({ mode: 'edit', id: row.id }),
          },
          {
            label: '更多',
            items: [
              {
                label: '提交审批',
                disabled: row.status !== '新建',
                onClick: () => {
                  try {
                    dispatch({ type: 'SUBMIT_CONTRACT_APPROVAL', id: row.id, actor });
                    ctx.notify?.(`合同 ${row.contractNo} 已提交审批中心待办！`);
                    ctx.openBpmFlow?.({ docNo: row.contractNo, bizType: '简式合同审批', status: '审批中' });
                  } catch (err) {
                    ctx.notify?.(err.message, 'error');
                  }
                },
              },
              {
                label: '发布签署',
                disabled: row.status !== '新建',
                onClick: () => {
                  try {
                    dispatch({ type: 'PUBLISH_CONTRACT', id: row.id, actor });
                    ctx.notify?.(`合同 ${row.contractNo} 已发布至供应商协同端！`);
                  } catch (err) {
                    ctx.notify?.(err.message, 'error');
                  }
                },
              },
              {
                label: '变更升版',
                disabled: !['供应商退回', '已归档'].includes(row.status),
                onClick: () => {
                  dispatch({ type: 'UPGRADE_CONTRACT_VERSION', id: row.id, reason: '列表触发条款升版', actor });
                  ctx.notify?.(`合同 ${row.contractNo} 已升级为 V${Number(row.version) + 1}，进入编辑态`);
                  setViewState({ mode: 'edit', id: row.id });
                },
              },
              {
                label: '历史变更记录',
                onClick: () => setHistoryContract(row),
              },
              {
                label: '查看审批流',
                onClick: () => ctx.openBpmFlow?.({ docNo: row.contractNo, bizType: '简式合同审批', status: row.approvalStatus }),
              },
              {
                label: '单据联查',
                onClick: () => ctx.openDocTrace?.(row.contractNo),
              },
              {
                label: '在线预览',
                onClick: () => ctx.openPreview?.({ contract: row }),
              },
              {
                label: '删除草稿',
                danger: true,
                disabled: row.status !== '新建',
                onClick: () => setDeleteTarget(row),
              },
            ],
          },
        ]}
      />

      <QqtAuditLogModal
        open={Boolean(historyContract)}
        onClose={() => setHistoryContract(null)}
        title="合同版本历史与变更留痕"
        docNo={historyContract?.contractNo}
        records={historyRecords}
      />

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title={`删除合同草稿 · ${deleteTarget?.contractNo || ''}`}
        message="确认永久删除该新建态合同草稿？"
        tone="danger"
        confirmText="确认删除"
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          try {
            dispatch({ type: 'DELETE_CONTRACT', id: deleteTarget.id, actor });
            ctx.notify?.(`已删除合同草稿 ${deleteTarget.contractNo}`);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />
    </>
  );
}
