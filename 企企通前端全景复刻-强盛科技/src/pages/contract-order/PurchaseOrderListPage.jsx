// 采购订单管理（采购端） / 销售订单管理（供应商端）列表页（对齐Q3 1440px首屏列序、ERP真实同步、多单打印预览、按行升版与IM正确传参）
import { useMemo, useState } from 'react';
import {
  CheckCircle2, Download, Plus, Printer, Send, Server,
} from 'lucide-react';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { calcOrderTotals, getActor, resolveSupplier, useSrmStore } from '../../store/srmStore';
import { createBlankPo } from './constants';
import { BuyerPoDetailView } from './BuyerPoDetailView';
import { SupplierSoDetailView } from './SupplierSoDetailView';
import { ErpSyncOrderModal, OrderPrintModal, PoUpgradeModal, PoVersionDiffModal } from './PoModals';

export function PurchaseOrderListPage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const isSupplier = ctx.role === 'supplier';
  const curSupplier = resolveSupplier(ctx, state.suppliers);
  const actor = getActor(ctx);

  const [viewState, setViewState] = useState(null); // { mode: 'view'|'edit'|'create', id? }
  const [printOrders, setPrintOrders] = useState([]);
  const [diffPo, setDiffPo] = useState(null);
  const [upgradePo, setUpgradePo] = useState(null);
  const [erpSyncRows, setErpSyncRows] = useState([]);
  const [confirmState, setConfirmState] = useState(null); // { type: 'delete'|'close'|'wholeReturn', row }

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.purchaseOrders,
    (p, docId) => p.id === docId || p.poNo === docId,
    found => setViewState({ mode: 'view', id: found.id }),
    () => setViewState(null)
  );

  const enrichedOrders = useMemo(() => {
    const base = isSupplier
      ? (state.purchaseOrders || []).filter(p => p.supplierEls === curSupplier.elsAccount && p.publishStatus !== '未发布')
      : (state.purchaseOrders || []);
    return base.map(p => {
      const tot = calcOrderTotals(p.items || []);
      return {
        ...p,
        buyerEls: '31088801',
        totalGross: tot.totalGross,
        totalNet: tot.totalNet,
        lineCount: (p.items || []).length,
      };
    });
  }, [state.purchaseOrders, isSupplier, curSupplier.elsAccount]);

  if (viewState) {
    const activePo =
      viewState.mode === 'create'
        ? createBlankPo(state, actor)
        : (state.purchaseOrders || []).find(p => p.id === viewState.id);
    if (activePo) {
      if (isSupplier) {
        return <SupplierSoDetailView key={activePo.id} po={activePo} ctx={ctx} onBack={clearRouteDoc} />;
      }
      return (
        <BuyerPoDetailView
          key={`${viewState.mode}-${activePo.id}`}
          mode={viewState.mode}
          po={activePo}
          ctx={ctx}
          onBack={clearRouteDoc}
          onSwitchEdit={id => setViewState({ mode: 'edit', id })}
        />
      );
    }
  }

  if (isSupplier) {
    return (
      <>
        <StandardListPage
          tableCode="SupplierSalesOrderList"
          caption="销售订单管理列表"
          rows={enrichedOrders}
          statusField="orderStatus"
          statusTabs={[
            { key: 'ALL', label: '全部' },
            { key: '待供应商确认', label: '待确认' },
            { key: '待采购确认', label: '待采购确认' },
            { key: '部分确认', label: '部分确认' },
            { key: '已确认', label: '已确认' },
            { key: '供应商已拒绝', label: '已拒绝/退回' },
            { key: '变更中', label: '变更中' },
          ]}
          queryFields={[
            { key: 'kw', label: '关键字', placeholder: '订单号 / 订单描述 / 物料', keys: ['poNo', 'title', 'contractNo'] },
            { key: 'deliveryStatus', label: '交货状态', type: 'select', options: ['未交货', '部分收货', '全部收货'] },
            { key: 'poDate', label: '订单日期', type: 'dateRange' },
          ]}
          toolbarActions={({ selectedRows, exportCsv, clearSelection }) => [
            {
              label: '批量确认',
              tone: 'primary',
              icon: CheckCircle2,
              disabled: !selectedRows.length,
              onClick: () => {
                let ok = 0;
                for (const r of selectedRows) {
                  if (['待供应商确认', '部分确认'].includes(r.orderStatus) && r.frozenFlag !== '已冻结') {
                    try {
                      dispatch({ type: 'SUPPLIER_CONFIRM_PO', id: r.id, actor });
                      ok += 1;
                    } catch (err) {
                      ctx.notify?.(err.message, 'error');
                    }
                  }
                }
                clearSelection();
                ctx.notify?.(ok ? `已批量确认 ${ok} 张销售订单！` : '所选订单无处于「待确认」且未冻结的单据', ok ? 'ok' : 'warn');
              },
            },
            {
              label: '批量打印',
              icon: Printer,
              disabled: !selectedRows.length,
              onClick: () => setPrintOrders(selectedRows),
            },
            { label: '导出', icon: Download, onClick: () => exportCsv('销售订单列表') },
          ]}
          onElsClick={ctx.onElsClick}
          columns={[
            { key: 'poNo', title: '订单号', width: 148, fixed: 'left', onClick: row => setViewState({ mode: 'view', id: row.id }) },
            { key: 'buyerEls', title: '采购方ELS', width: 105, isEls: true },
            { key: 'companyCode', title: '采购方公司', width: 195 },
            { key: 'poDate', title: '订单日期', width: 105 },
            { key: 'version', title: '版本', width: 66, align: 'center', render: v => <span className="font-mono font-semibold">V{v || 1}</span> },
            { key: 'orderStatus', title: '确认状态', width: 118, render: v => <QqtStatusBadge value={v} /> },
            { key: 'publishStatus', title: '发送状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
            { key: 'deliveryStatus', title: '交货状态', width: 96, render: v => <QqtStatusBadge value={v} /> },
            { key: 'totalGross', title: '含税总金额', width: 128, type: 'number', precision: 2 },
            { key: 'title', title: '订单描述', width: 240 },
            { key: 'paymentTerms', title: '付款条件', width: 118 },
            { key: 'buyerOwner', title: '采购负责人', width: 130 },
          ]}
          actionWidth={225}
          rowActions={row => {
            const frozen = row.frozenFlag === '已冻结' || row.orderStatus === '变更中';
            const canConfirm = !frozen && row.orderStatus !== '已确认' && row.orderStatus !== '已关闭';
            return [
              { label: '协同详情', onClick: () => setViewState({ mode: 'view', id: row.id }) },
              {
                label: '整单确认',
                disabled: !canConfirm,
                reason: frozen ? '变更冻结中' : '已确认',
                onClick: () => {
                  try {
                    dispatch({ type: 'SUPPLIER_CONFIRM_PO', id: row.id, actor });
                    ctx.notify?.(`已整单确认销售订单 ${row.poNo}！`);
                  } catch (err) {
                    ctx.notify?.(err.message, 'error');
                  }
                },
              },
              {
                label: '更多',
                items: [
                  {
                    label: '整单退回',
                    danger: true,
                    disabled: !canConfirm,
                    onClick: () => setConfirmState({ type: 'wholeReturn', row }),
                  },
                  {
                    label: '版本对比',
                    disabled: !(Number(row.version) > 1 || row.prevVersionSnapshot),
                    onClick: () => setDiffPo(row),
                  },
                  {
                    label: '联系采购(IM)',
                    onClick: () => ctx.openImChat?.({ bizNo: row.poNo, company: '深圳强盛科技股份有限公司', name: row.buyerOwner || '强盛采购' }),
                  },
                  { label: '单据联查', onClick: () => ctx.openDocTrace?.(row.poNo) },
                  { label: '打印订单', onClick: () => setPrintOrders([row]) },
                ],
              },
            ];
          }}
        />

        <PoVersionDiffModal open={Boolean(diffPo)} onClose={() => setDiffPo(null)} po={diffPo} />
        <OrderPrintModal open={printOrders.length > 0} onClose={() => setPrintOrders([])} orders={printOrders} isSupplier />
        <QqtConfirmDialog
          open={confirmState?.type === 'wholeReturn'}
          title={`整单退回销售订单 · ${confirmState?.row?.poNo || ''}`}
          message="确认将整张订单退回给强盛科技？"
          tone="danger"
          confirmText="确认退回"
          requireReason
          reasonLabel="整单退回原因"
          onClose={() => setConfirmState(null)}
          onConfirm={reason => {
            try {
              dispatch({ type: 'SUPPLIER_RETURN_WHOLE_PO', id: confirmState.row.id, reason, actor });
              ctx.notify?.(`已整单退回 ${confirmState.row.poNo}`, 'warn');
            } catch (err) {
              ctx.notify?.(err.message, 'error');
            }
          }}
        />
      </>
    );
  }

  // 采购端：采购订单列表（严格对齐 Q3 07-采购订单-列表.png 1440px 首屏核心列！）
  return (
    <>
      <StandardListPage
        tableCode="PurchaseOrderHeadList"
        caption="采购订单管理列表"
        rows={enrichedOrders}
        statusField="orderStatus"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '待供应商确认', label: '待供应商确认' },
          { key: '待采购确认', label: '待采购确认' },
          { key: '部分确认', label: '部分确认' },
          { key: '已确认', label: '已确认' },
          { key: '供应商已拒绝', label: '供应商已拒绝' },
          { key: '变更中', label: '变更中' },
          { key: '已关闭', label: '已关闭' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '订单号 / 供应商 / 描述 / 合同号', keys: ['poNo', 'supplierName', 'supplierEls', 'title', 'contractNo'] },
          { key: 'deliveryStatus', label: '交货状态', type: 'select', options: ['未交货', '部分收货', '全部收货'] },
          { key: 'poDate', label: '订单日期', type: 'dateRange' },
          { key: 'approvalStatus', label: '审批状态', type: 'select', options: ['无需审批', '未审批', '审批中', '审批通过', '审批拒绝'] },
        ]}
        toolbarActions={({ selectedRows, exportCsv, clearSelection }) => [
          { label: '新增订单', tone: 'primary', icon: Plus, onClick: () => setViewState({ mode: 'create' }) },
          {
            label: '批量发布',
            icon: Send,
            disabled: !selectedRows.length,
            onClick: () => {
              let ok = 0;
              for (const r of selectedRows) {
                if (r.publishStatus === '未发布' || r.publishStatus === '变更未发布' || r.orderStatus === '变更中') {
                  try {
                    dispatch({ type: 'PUBLISH_PO', id: r.id, actor });
                    ok += 1;
                  } catch (err) {
                    ctx.notify?.(`${r.poNo}：${err.message}`, 'error');
                  }
                }
              }
              clearSelection();
              if (ok) ctx.notify?.(`已批量发布 ${ok} 张采购订单至供应商协同端！`);
            },
          },
          {
            label: '推送ERP',
            icon: Server,
            disabled: !selectedRows.length,
            onClick: () => setErpSyncRows(selectedRows),
          },
          {
            label: '批量打印',
            icon: Printer,
            disabled: !selectedRows.length,
            onClick: () => setPrintOrders(selectedRows),
          },
          { label: '导出', icon: Download, onClick: () => exportCsv('采购订单列表') },
        ]}
        onElsClick={ctx.onElsClick}
        columns={[
          // 1440px 首屏核心列（总宽 ~1080px，全量直览无隐藏）
          { key: 'poNo', title: '订单号', width: 146, fixed: 'left', onClick: row => setViewState({ mode: 'view', id: row.id }) },
          { key: 'supplierEls', title: '供应商ELS账号', width: 112, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 196 },
          { key: 'poDate', title: '订单日期', width: 102 },
          { key: 'version', title: '版本', width: 64, align: 'center', render: v => <span className="font-mono font-semibold">V{v || 1}</span> },
          { key: 'orderStatus', title: '订单状态', width: 116, render: v => <QqtStatusBadge value={v} /> },
          { key: 'publishStatus', title: '发布状态', width: 102, render: v => <QqtStatusBadge value={v} /> },
          { key: 'deliveryStatus', title: '交货状态', width: 92, render: v => <QqtStatusBadge value={v} /> },
          { key: 'approvalStatus', title: '审批状态', width: 96, render: v => <QqtStatusBadge value={v} /> },
          { key: 'totalGross', title: '含税总金额', width: 122, type: 'number', precision: 2 },
          // 扩展明细列
          { key: 'poType', title: '订单类型', width: 95 },
          { key: 'isUrgent', title: '紧急', width: 65, align: 'center', render: v => (v === '是' ? <QqtStatusBadge value="高" /> : '否') },
          { key: 'enableBom', title: '启用BOM', width: 82, align: 'center' },
          { key: 'title', title: '订单描述', width: 245 },
          { key: 'contractNo', title: '关联合同号', width: 145, onClick: row => row.contractNo && ctx.navigate?.('contracts', row.contractNo) },
          { key: 'erpSync', title: 'ERP同步', width: 102, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
          { key: 'purchaseOrg', title: '采购组织', width: 185 },
          { key: 'buyerOwner', title: '采购负责人', width: 135 },
        ]}
        actionWidth={228}
        rowActions={row => {
          const canEdit = row.publishStatus === '未发布' || row.orderStatus === '变更中' || row.publishStatus === '变更未发布';
          return [
            { label: '查看', onClick: () => setViewState({ mode: 'view', id: row.id }) },
            {
              label: canEdit ? '编辑' : '更新版本',
              onClick: () => (canEdit ? setViewState({ mode: 'edit', id: row.id }) : setUpgradePo(row)),
            },
            {
              label: '更多',
              items: [
                {
                  label: row.orderStatus === '变更中' ? '变更发布' : '整单发布',
                  disabled: !canEdit,
                  onClick: () => {
                    try {
                      dispatch({ type: 'PUBLISH_PO', id: row.id, actor });
                      ctx.notify?.(`已发布采购订单 ${row.poNo}！`);
                    } catch (err) {
                      ctx.notify?.(err.message, 'error');
                    }
                  },
                },
                {
                  label: '版本对比',
                  disabled: !(Number(row.version) > 1 || row.prevVersionSnapshot),
                  onClick: () => setDiffPo(row),
                },
                {
                  label: '提交审批',
                  disabled: !(row.needApproval === '是' && row.approvalStatus === '未审批'),
                  onClick: () => {
                    try {
                      dispatch({ type: 'SUBMIT_PO_APPROVAL', id: row.id, actor });
                      ctx.notify?.(`已提交 ${row.poNo} 审批流`);
                      ctx.openBpmFlow?.({ docNo: row.poNo, bizType: '采购订单审批', status: '审批中' });
                    } catch (err) {
                      ctx.notify?.(err.message, 'error');
                    }
                  },
                },
                {
                  label: row.frozenFlag === '已冻结' ? '解除冻结' : '冻结订单',
                  onClick: () => {
                    dispatch({ type: 'TOGGLE_PO_FLAG', id: row.id, mode: row.frozenFlag === '已冻结' ? 'unfreeze' : 'freeze', actor });
                    ctx.notify?.(`订单 ${row.poNo} 已${row.frozenFlag === '已冻结' ? '解冻' : '冻结'}`);
                  },
                },
                {
                  label: '协同群聊(IM)',
                  onClick: () => ctx.openImChat?.({ bizNo: row.poNo, company: row.supplierName, name: row.supplierName }),
                },
                { label: '单据联查', onClick: () => ctx.openDocTrace?.(row.poNo) },
                { label: '打印订单', onClick: () => setPrintOrders([row]) },
                {
                  label: '关闭订单',
                  danger: true,
                  disabled: row.orderStatus === '已关闭',
                  onClick: () => setConfirmState({ type: 'close', row }),
                },
                {
                  label: '删除草稿',
                  danger: true,
                  disabled: !(row.orderStatus === '新建' && row.publishStatus === '未发布'),
                  onClick: () => setConfirmState({ type: 'delete', row }),
                },
              ],
            },
          ];
        }}
      />

      <PoVersionDiffModal open={Boolean(diffPo)} onClose={() => setDiffPo(null)} po={diffPo} />
      <OrderPrintModal open={printOrders.length > 0} onClose={() => setPrintOrders([])} orders={printOrders} />
      <PoUpgradeModal
        key={`list-upg-${upgradePo?.id}-${upgradePo?.version}`}
        open={Boolean(upgradePo)}
        onClose={() => setUpgradePo(null)}
        po={upgradePo}
        onStartFullEdit={target => {
          try {
            dispatch({ type: 'START_PO_VERSION_UPGRADE', id: target.id, actor });
            ctx.notify?.(`订单 ${target.poNo} 已冻结进入全字段版本变更编辑态！`, 'warn');
            setViewState({ mode: 'edit', id: target.id });
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
        onQuickUpgrade={({ lineUpdates, note }) => {
          try {
            const updated = dispatch({ type: 'BUYER_UPGRADE_PO_VERSION', id: upgradePo.id, lineUpdates, note, actor });
            ctx.notify?.(`采购订单 ${updated.poNo} 已升级至 V${updated.version} 并变更发布！`);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />
      <ErpSyncOrderModal
        open={erpSyncRows.length > 0}
        onClose={() => setErpSyncRows([])}
        rows={erpSyncRows}
        onConfirmSync={ids => {
          const synced = dispatch({ type: 'SYNC_ERP_DOCS', collection: 'purchaseOrders', ids, prefix: 'SAP_EBELN', actor });
          ctx.notify?.(`已成功推送 ${synced.length} 张采购订单至 SAP ERP 并回写凭证号！`);
        }}
      />

      <QqtConfirmDialog
        open={confirmState?.type === 'delete'}
        title={`删除订单草稿 · ${confirmState?.row?.poNo || ''}`}
        message="确认永久删除该新建且未发布的采购订单草稿？"
        tone="danger"
        confirmText="确认删除"
        onClose={() => setConfirmState(null)}
        onConfirm={() => {
          try {
            dispatch({ type: 'TOGGLE_PO_FLAG', id: confirmState.row.id, mode: 'delete', actor });
            ctx.notify?.(`已删除订单草稿 ${confirmState.row.poNo}`);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />
      <QqtConfirmDialog
        open={confirmState?.type === 'close'}
        title={`关闭采购订单 · ${confirmState?.row?.poNo || ''}`}
        message="关闭后该订单将不再允许继续排程或发货，是否继续？"
        tone="danger"
        confirmText="确认关闭"
        showReason
        reasonLabel="关闭原因"
        onClose={() => setConfirmState(null)}
        onConfirm={reason => {
          try {
            dispatch({ type: 'TOGGLE_PO_FLAG', id: confirmState.row.id, mode: 'close', reason, actor });
            ctx.notify?.(`采购订单 ${confirmState.row.poNo} 已关闭！`, 'warn');
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />
    </>
  );
}
