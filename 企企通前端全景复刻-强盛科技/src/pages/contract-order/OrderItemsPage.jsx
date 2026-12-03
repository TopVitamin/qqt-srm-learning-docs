// 采购订单明细（采购端） / 销售订单明细（供应商端）— 含强状态守卫批复、按物料品类动态生成的MES进度点检与真实催办持久化
import { useMemo, useState } from 'react';
import { Activity, Check, Download, Send, X } from 'lucide-react';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtCheckbox, QqtDialog } from '../../components/Primitives';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { getActor, resolveSupplier, useSrmStore } from '../../store/srmStore';
import { buildMaterialMilestones } from './constants';

export function OrderItemsPage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const isSupplier = ctx.role === 'supplier';
  const curSupplier = resolveSupplier(ctx, state.suppliers);
  const actor = getActor(ctx);

  const [rejectTargets, setRejectTargets] = useState([]);
  const [progressTarget, setProgressTarget] = useState(null); // flatRow
  const [progressNote, setProgressNote] = useState('');
  const [notifySup, setNotifySup] = useState(true);

  const flatRows = useMemo(() => {
    const out = [];
    for (const po of state.purchaseOrders || []) {
      if (isSupplier && (po.supplierEls !== curSupplier.elsAccount || po.publishStatus === '未发布')) continue;
      for (const it of po.items || []) {
        const qty = Number(it.orderQty) || 0;
        const recv = Number(it.receivedQty) || 0;
        out.push({
          id: `${po.id}__${it.lineNo}`,
          poId: po.id,
          poNo: po.poNo,
          poDate: po.poDate,
          version: po.version,
          supplierEls: po.supplierEls,
          supplierName: po.supplierName,
          companyCode: po.companyCode,
          buyerOwner: po.buyerOwner,
          orderStatus: po.orderStatus,
          publishStatus: po.publishStatus,
          ...it,
          remainQty: Math.max(0, qty - recv),
          amountGross: Number((qty * (Number(it.priceGross) || 0)).toFixed(2)),
          _po: po,
        });
      }
    }
    return out;
  }, [state.purchaseOrders, isSupplier, curSupplier.elsAccount]);

  const openProgressModal = row => {
    setProgressTarget(row);
    setProgressNote(row.progressNote || '');
    setNotifySup(true);
  };

  const milestones = progressTarget ? buildMaterialMilestones(progressTarget, progressTarget._po) : [];

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupplierSalesOrderItemList' : 'PurchaseOrderItemList'}
        caption={isSupplier ? '销售订单明细列表' : '采购订单明细列表'}
        rows={flatRows}
        statusField="lineStatus"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '待供应商确认', label: '待供应商确认' },
          { key: '待采购确认', label: '待采购确认' },
          { key: '供应商已拒绝', label: '供应商已拒绝' },
          { key: '已确认', label: '已确认' },
          { key: '新建', label: '新建' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '订单号 / 物料编码 / 名称 / 供应商', keys: ['poNo', 'materialCode', 'materialName', 'supplierName'] },
          { key: 'deliveryArrangement', label: '送货模式', type: 'select', options: ['送货通知', '交货计划', '订单行'] },
          { key: 'reqDate', label: '要求交期', type: 'dateRange' },
        ]}
        toolbarActions={({ selectedRows, exportCsv, clearSelection }) =>
          isSupplier
            ? [{ label: '导出', icon: Download, onClick: () => exportCsv('销售订单明细') }]
            : [
                {
                  label: '批复同意',
                  tone: 'primary',
                  icon: Check,
                  disabled: !selectedRows.length,
                  onClick: () => {
                    const eligible = selectedRows.filter(r => ['待采购确认', '供应商已拒绝', '待供应商确认'].includes(r.lineStatus));
                    if (!eligible.length) {
                      ctx.notify?.('所选订单行已确认或非待批复态', 'warn');
                      return;
                    }
                    try {
                      dispatch({
                        type: 'BUYER_DECIDE_ORDER_ITEMS',
                        targets: eligible.map(r => ({ poId: r.poId, lineNo: r.lineNo })),
                        accept: true,
                        actor,
                      });
                      clearSelection();
                      ctx.notify?.(`已批复同意 ${eligible.length} 行订单异议/拆批计划！`);
                    } catch (err) {
                      ctx.notify?.(err.message, 'error');
                    }
                  },
                },
                {
                  label: '驳回重商',
                  tone: 'danger',
                  icon: X,
                  disabled: !selectedRows.length,
                  onClick: () => {
                    const locked = selectedRows.find(r => r.lineStatus === '已确认' || (Number(r.receivedQty) || 0) > 0);
                    if (locked) {
                      ctx.notify?.(`${locked.poNo} 行${locked.lineNo} 已确认或已产生收货，禁止执行驳回！`, 'error');
                      return;
                    }
                    setRejectTargets(selectedRows);
                  },
                },
                { label: '导出', icon: Download, onClick: () => exportCsv('采购订单明细') },
              ]
        }
        onElsClick={ctx.onElsClick}
        columns={[
          { key: 'poNo', title: '订单号', width: 146, fixed: 'left', onClick: row => ctx.navigate?.('purchaseOrders', row.poId) },
          { key: 'lineNo', title: '行号', width: 60, align: 'center', fixed: 'left' },
          { key: 'materialCode', title: '物料编码', width: 132 },
          { key: 'materialName', title: '物料名称', width: 185 },
          { key: 'lineStatus', title: '行状态', width: 116, render: v => <QqtStatusBadge value={v} /> },
          { key: 'deliveryArrangement', title: '送货模式', width: 95 },
          { key: 'orderQty', title: '订单数量', width: 96, type: 'number' },
          { key: 'shippedQty', title: '在途/已发', width: 90, type: 'number' },
          { key: 'receivedQty', title: '已收货', width: 88, type: 'number' },
          { key: 'remainQty', title: '未交余量', width: 90, type: 'number' },
          { key: 'unit', title: '单位', width: 60, align: 'center' },
          { key: 'priceGross', title: '含税单价', width: 102, type: 'number', precision: 4 },
          { key: 'amountGross', title: '含税金额', width: 118, type: 'number', precision: 2 },
          { key: 'reqDate', title: '要求交期', width: 106 },
          ...(!isSupplier
            ? [
                { key: 'supplierEls', title: '供应商ELS', width: 102, isEls: true },
                { key: 'supplierName', title: '供应商名称', width: 188 },
              ]
            : []),
          { key: 'rejectReason', title: '供方异议', width: 110, render: v => (v ? <span className="text-[#cf1322]">{v}</span> : '—') },
          { key: 'respReason', title: '异议原因说明', width: 180 },
          { key: 'progressNote', title: 'PMC最新跟单巡检', width: 205 },
        ]}
        actionWidth={210}
        rowActions={row => {
          if (isSupplier) {
            return [
              { label: '查看订单', onClick: () => ctx.navigate?.('purchaseOrders', row.poId) },
              {
                label: '联系采购',
                onClick: () => ctx.openImChat?.({ bizNo: row.poNo, company: '深圳强盛科技股份有限公司', name: row.buyerOwner || '强盛采购' }),
              },
            ];
          }
          const canDecide = ['待采购确认', '供应商已拒绝'].includes(row.lineStatus);
          return [
            { label: '进度巡检', onClick: () => openProgressModal(row) },
            {
              label: '批复同意',
              disabled: !canDecide,
              reason: '仅待采购确认或供方拒绝行可批复',
              onClick: () => {
                try {
                  dispatch({
                    type: 'BUYER_DECIDE_ORDER_ITEMS',
                    targets: [{ poId: row.poId, lineNo: row.lineNo }],
                    accept: true,
                    actor,
                  });
                  ctx.notify?.(`已批复同意 ${row.poNo} 行${row.lineNo}！`);
                } catch (err) {
                  ctx.notify?.(err.message, 'error');
                }
              },
            },
            {
              label: '更多',
              items: [
                {
                  label: '驳回重商',
                  danger: true,
                  disabled: row.lineStatus === '已确认' || (Number(row.receivedQty) || 0) > 0,
                  onClick: () => setRejectTargets([row]),
                },
                { label: '查看订单详情', onClick: () => ctx.navigate?.('purchaseOrders', row.poId) },
                {
                  label: 'IM催办供方',
                  onClick: () => ctx.openImChat?.({ bizNo: row.poNo, company: row.supplierName, name: row.supplierName }),
                },
              ],
            },
          ];
        }}
      />

      {/* 驳回重商确认弹窗 */}
      <QqtConfirmDialog
        open={rejectTargets.length > 0}
        title={`驳回订单行异议 (${rejectTargets.length} 行)`}
        message="驳回后将退回给供应商重新确认交期并发送站内通知。"
        tone="danger"
        confirmText="确认驳回"
        requireReason
        reasonLabel="驳回说明"
        reasonPlaceholder="例如：产线排程紧张，首批交期不可晚于12月10日，请压缩排产周期..."
        onClose={() => setRejectTargets([])}
        onConfirm={reason => {
          try {
            dispatch({
              type: 'BUYER_DECIDE_ORDER_ITEMS',
              targets: rejectTargets.map(r => ({ poId: r.poId, lineNo: r.lineNo })),
              accept: false,
              reason,
              actor,
            });
            ctx.notify?.(`已驳回 ${rejectTargets.length} 行订单异议并通知供应商！`, 'warn');
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />

      {/* 按物料品类动态生成的 PMC 制程进度巡检弹窗 */}
      {progressTarget && (
        <QqtDialog
          open={Boolean(progressTarget)}
          title={`PMC 制程进度巡检 · ${progressTarget.poNo} 行${progressTarget.lineNo}`}
          width={700}
          onClose={() => setProgressTarget(null)}
          footer={
            <>
              <QqtButton onClick={() => setProgressTarget(null)}>关 闭</QqtButton>
              <QqtButton
                tone="primary"
                icon={Send}
                onClick={() => {
                  try {
                    const activeStage = milestones.find(m => m.status === '进行中')?.label || milestones.at(-1)?.label;
                    dispatch({
                      type: 'SAVE_PROGRESS_CHECK',
                      poId: progressTarget.poId,
                      lineNo: progressTarget.lineNo,
                      note: progressNote.trim() || `已巡检制程节点【${activeStage}】`,
                      stage: activeStage,
                      notifySupplier: notifySup,
                      actor,
                    });
                    ctx.notify?.(
                      notifySup
                        ? `已保存巡检记录并向 ${progressTarget.supplierName} 发送跟单催办通知！`
                        : '已保存 PMC 跟单巡检记录！'
                    );
                    setProgressTarget(null);
                  } catch (err) {
                    ctx.notify?.(err.message, 'error');
                  }
                }}
              >
                保存巡检记录{notifySup ? '并催办供方' : ''}
              </QqtButton>
            </>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 bg-[#fafafa] border border-[#e8e8e8] p-3 rounded-[2px] text-[12.5px]">
              <div><strong>物料编码：</strong><span className="font-mono">{progressTarget.materialCode}</span></div>
              <div><strong>物料名称：</strong>{progressTarget.materialName}</div>
              <div><strong>供应商：</strong>{progressTarget.supplierName}</div>
              <div><strong>交付进度：</strong>已收 {progressTarget.receivedQty} / 总量 {progressTarget.orderQty} {progressTarget.unit}（要求交期 {progressTarget.reqDate}）</div>
            </div>

            <div>
              <div className="font-semibold text-[13px] mb-2 flex items-center gap-1.5">
                <Activity size={14} className="text-[var(--qqt-primary)]" />
                <span>制程关键工艺节点监控（按物料品类自动适配 MES 工艺路线）</span>
              </div>
              <div className="space-y-2">
                {milestones.map(ms => (
                  <div key={ms.seq} className="flex items-center justify-between gap-3 px-3 py-2 border border-[#f0f0f0] rounded-[2px] bg-white">
                    <div className="flex items-center gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#e6f7ff] text-[var(--qqt-primary)] text-[11.5px] font-semibold grid place-items-center">
                        {ms.seq}
                      </span>
                      <span className="text-[12.5px] font-medium text-[#262626]">{ms.label}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-24 h-2 bg-[#f0f2f5] rounded-full overflow-hidden">
                        <div className="h-full bg-[var(--qqt-primary)]" style={{ width: `${ms.pct}%` }} />
                      </div>
                      <QqtStatusBadge value={ms.status} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[12.5px] text-[#595959] mb-1">跟单点检结论 / 催办要求：</label>
              <textarea
                rows={3}
                value={progressNote}
                onChange={e => setProgressNote(e.target.value)}
                placeholder="例如：请于明日14:00前上传本批次OQC测试报告并安排首车发运..."
                className="qqt-input w-full h-auto py-1.5"
              />
            </div>

            <div className="flex items-center gap-2 text-[12.5px]">
              <QqtCheckbox label="同步推送站内催办消息给供应商" checked={notifySup} onChange={setNotifySup} />
              <span className="text-[#595959]">保存时同步向供应商推送站内催办通知（写入消息中心）</span>
            </div>
          </div>
        </QqtDialog>
      )}
    </>
  );
}
