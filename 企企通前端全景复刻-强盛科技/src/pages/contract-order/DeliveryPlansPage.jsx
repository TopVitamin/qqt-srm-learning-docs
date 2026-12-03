// 交货计划协同（采购端 / 供应商端）+ 滚动交货预测协同（W1-W4 Rolling Forecast 双端联动）
import { useMemo, useState } from 'react';
import { CalendarClock, Check, Download, Edit3, Plus, Truck, X } from 'lucide-react';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtTabs } from '../../components/DetailLayout';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { getActor, resolveSupplier, TODAY, useSrmStore } from '../../store/srmStore';

export function DeliveryPlansPage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const isSupplier = ctx.role === 'supplier';
  const curSupplier = resolveSupplier(ctx, state.suppliers);
  const actor = getActor(ctx);

  const [viewMode, setViewMode] = useState('plans'); // 'plans' | 'forecasts'
  const [rejectTargets, setRejectTargets] = useState([]);
  const [editPlan, setEditPlan] = useState(null);
  const [shipPlan, setShipPlan] = useState(null);
  const [shipForm, setShipForm] = useState({ shipQty: 0, carrier: '顺丰速运专配', trackingNo: '', planDate: TODAY });
  const [forecastEdit, setForecastEdit] = useState(null);

  // 展平全部交货计划行（保留真实工厂、库位、单价，供发运时精准回写）
  const planRows = useMemo(() => {
    const out = [];
    for (const po of state.purchaseOrders || []) {
      if (isSupplier && (po.supplierEls !== curSupplier.elsAccount || po.publishStatus === '未发布')) continue;
      for (const dp of po.deliveryPlans || []) {
        const line = (po.items || []).find(i => i.lineNo === dp.lineNo) || po.items?.[0];
        if (!line) continue;
        const planQty = Number(dp.planQty) || 0;
        const recv = Number(dp.receivedQty) || 0;
        const inTransit = Number(dp.inTransitQty) || 0;
        out.push({
          id: `${po.id}__${dp.planNo}`,
          poId: po.id,
          poNo: po.poNo,
          orderStatus: po.orderStatus,
          frozenFlag: po.frozenFlag,
          supplierEls: po.supplierEls,
          supplierName: po.supplierName,
          buyerOwner: po.buyerOwner,
          deliveryAddress: po.deliveryAddress,
          materialCode: line.materialCode,
          materialName: line.materialName,
          unit: line.unit,
          priceGross: line.priceGross,
          factory: line.factory,
          storageLocation: line.storageLocation,
          deliveryArrangement: line.deliveryArrangement,
          ...dp,
          shippableQty: Math.max(0, planQty - recv - inTransit),
        });
      }
    }
    return out;
  }, [state.purchaseOrders, isSupplier, curSupplier.elsAccount]);

  const forecastRows = useMemo(() => {
    const list = state.deliveryForecasts || [];
    if (!isSupplier) return list;
    return list.filter(f => f.supplierEls === curSupplier.elsAccount);
  }, [state.deliveryForecasts, isSupplier, curSupplier.elsAccount]);

  const openShipModal = row => {
    setShipPlan(row);
    setShipForm({
      shipQty: row.shippableQty || Math.max(1, (Number(row.planQty) || 0) - (Number(row.receivedQty) || 0)),
      carrier: '顺丰冷链防静电专配',
      trackingNo: `SF${Date.now().toString().slice(-10)}`,
      planDate: row.planDate || TODAY,
    });
  };

  const handleCreateAsnFromPlan = () => {
    if (!shipPlan) return;
    const qty = Number(shipForm.shipQty) || 0;
    if (qty <= 0 || qty > shipPlan.shippableQty) {
      ctx.notify?.(`本次发运数量须在 1 ~ ${shipPlan.shippableQty} 之间`, 'error');
      return;
    }
    try {
      const dn = dispatch({
        type: 'CREATE_ASN_SHIPMENT',
        supplierEls: shipPlan.supplierEls,
        supplierName: shipPlan.supplierName,
        deliveryMode: '物流',
        carrier: shipForm.carrier,
        trackingNo: shipForm.trackingNo,
        planDate: shipForm.planDate,
        address: shipPlan.deliveryAddress,
        factory: shipPlan.factory,
        storageLocation: shipPlan.storageLocation,
        lines: [
          {
            line_no: 1,
            po_no: shipPlan.poNo,
            po_line: shipPlan.lineNo,
            material_code: shipPlan.materialCode,
            material_name: shipPlan.materialName,
            unit: shipPlan.unit,
            ship_qty: qty,
            received_qty: 0,
            price_gross: shipPlan.priceGross,
            factory: shipPlan.factory,
            storageLocation: shipPlan.storageLocation,
            lot_no: `LOT${TODAY.replaceAll('-', '')}A`,
          },
        ],
        actor,
      });
      setShipPlan(null);
      ctx.notify?.(`已按交货计划 ${shipPlan.planNo} 生成 ASN 发货单 ${dn.dn_no}！`);
    } catch (err) {
      ctx.notify?.(err.message || '创建ASN发运失败', 'error');
    }
  };

  return (
    <div className="space-y-3">
      <div className="qqt-list-block">
        <QqtTabs
          active={viewMode}
          onChange={setViewMode}
          tabs={[
            { key: 'plans', label: '交货计划协同', badge: planRows.length },
            { key: 'forecasts', label: '滚动交货预测协同 (W1-W4 Rolling Forecast)', badge: forecastRows.length },
          ]}
        />
      </div>

      {viewMode === 'plans' ? (
        <StandardListPage
          tableCode={isSupplier ? 'SupplierDeliveryPlanList' : 'BuyerDeliveryPlanList'}
          caption="交货计划协同列表"
          rows={planRows}
          statusField="confirmStatus"
          statusTabs={[
            { key: 'ALL', label: '全部' },
            { key: '待采购确认', label: '待采购确认' },
            { key: '待供应商确认', label: '待供应商确认' },
            { key: '已确认', label: '已确认' },
            { key: '新建', label: '新建' },
          ]}
          queryFields={[
            { key: 'kw', label: '关键字', placeholder: '计划号 / 订单号 / 物料 / 供应商', keys: ['planNo', 'poNo', 'materialCode', 'materialName', 'supplierName'] },
            { key: 'deliveryArrangement', label: '送货模式', type: 'select', options: ['交货计划', '送货通知', '订单行'] },
            { key: 'planDate', label: '承诺交期', type: 'dateRange' },
          ]}
          toolbarActions={({ selectedRows, exportCsv, clearSelection }) =>
            isSupplier
              ? [{ label: '导出', icon: Download, onClick: () => exportCsv('交货计划列表') }]
              : [
                  {
                    label: '确认计划',
                    tone: 'primary',
                    icon: Check,
                    disabled: !selectedRows.length,
                    onClick: () => {
                      const eligible = selectedRows.filter(r => r.confirmStatus !== '已确认');
                      if (!eligible.length) {
                        ctx.notify?.('所选计划均已确认', 'warn');
                        return;
                      }
                      try {
                        dispatch({
                          type: 'DECIDE_DELIVERY_PLANS',
                          targets: eligible.map(r => ({ poId: r.poId, planNo: r.planNo })),
                          accept: true,
                          actor,
                        });
                        clearSelection();
                        ctx.notify?.(`已确认通过 ${eligible.length} 条交货计划！`);
                      } catch (err) {
                        ctx.notify?.(err.message, 'error');
                      }
                    },
                  },
                  {
                    label: '驳回重排',
                    tone: 'danger',
                    icon: X,
                    disabled: !selectedRows.length,
                    onClick: () => {
                      const locked = selectedRows.find(
                        r => r.confirmStatus === '已确认' || (Number(r.receivedQty) || 0) > 0 || (Number(r.inTransitQty) || 0) > 0
                      );
                      if (locked) {
                        ctx.notify?.(`计划 ${locked.planNo} 已确认或已有在途/收货量，禁止驳回`, 'error');
                        return;
                      }
                      setRejectTargets(selectedRows);
                    },
                  },
                  { label: '导出', icon: Download, onClick: () => exportCsv('采购交货计划') },
                ]
          }
          onElsClick={ctx.onElsClick}
          columns={[
            { key: 'planNo', title: '计划号', width: 112, fixed: 'left' },
            { key: 'poNo', title: '订单号', width: 146, fixed: 'left', onClick: row => ctx.navigate?.('purchaseOrders', row.poId) },
            { key: 'lineNo', title: '行号', width: 58, align: 'center' },
            { key: 'materialCode', title: '物料编码', width: 130 },
            { key: 'materialName', title: '物料名称', width: 185 },
            { key: 'confirmStatus', title: '确认状态', width: 114, render: v => <QqtStatusBadge value={v} /> },
            { key: 'reqDate', title: '要求交期', width: 105 },
            { key: 'planDate', title: '承诺交期', width: 105 },
            { key: 'planQty', title: '计划数量', width: 92, type: 'number' },
            { key: 'inTransitQty', title: '在途数', width: 82, type: 'number' },
            { key: 'receivedQty', title: '已收货', width: 82, type: 'number' },
            { key: 'shippableQty', title: '可发余量', width: 88, type: 'number' },
            { key: 'unit', title: '单位', width: 58, align: 'center' },
            { key: 'deliveryArrangement', title: '送货模式', width: 92 },
            ...(!isSupplier
              ? [
                  { key: 'supplierEls', title: '供应商ELS', width: 102, isEls: true },
                  { key: 'supplierName', title: '供应商名称', width: 188 },
                ]
              : []),
            { key: 'supplierRemark', title: '供方排产备注', width: 185 },
            { key: 'buyerRemark', title: '采购批复备注', width: 175 },
          ]}
          actionWidth={210}
          rowActions={row => {
            if (isSupplier) {
              const canShip =
                row.confirmStatus === '已确认'
                && ['已确认', '部分确认'].includes(row.orderStatus)
                && row.frozenFlag !== '已冻结'
                && row.shippableQty > 0;
              return [
                {
                  label: '按计划发运',
                  disabled: !canShip,
                  reason: row.shippableQty <= 0 ? '无可发余量' : '仅已确认且未冻结的交货计划可发运',
                  onClick: () => openShipModal(row),
                },
                { label: '查看订单', onClick: () => ctx.navigate?.('purchaseOrders', row.poId) },
              ];
            }
            const canDecide = row.confirmStatus === '待采购确认';
            return [
              {
                label: '确认',
                disabled: !canDecide,
                reason: '仅待采购确认计划可批复',
                onClick: () => {
                  dispatch({ type: 'DECIDE_DELIVERY_PLANS', targets: [{ poId: row.poId, planNo: row.planNo }], accept: true, actor });
                  ctx.notify?.(`已确认通过交货计划 ${row.planNo}！`);
                },
              },
              {
                label: '调整',
                disabled: (Number(row.receivedQty) || 0) >= (Number(row.planQty) || 0),
                onClick: () => setEditPlan({ ...row }),
              },
              {
                label: '更多',
                items: [
                  {
                    label: '驳回重排',
                    danger: true,
                    disabled: row.confirmStatus === '已确认' || (Number(row.receivedQty) || 0) > 0 || (Number(row.inTransitQty) || 0) > 0,
                    onClick: () => setRejectTargets([row]),
                  },
                  {
                    label: 'IM沟通',
                    onClick: () => ctx.openImChat?.({ bizNo: row.poNo, company: row.supplierName, name: row.supplierName }),
                  },
                  { label: '查看订单', onClick: () => ctx.navigate?.('purchaseOrders', row.poId) },
                ],
              },
            ];
          }}
        />
      ) : (
        <StandardListPage
          tableCode={isSupplier ? 'SupplierForecastList' : 'BuyerForecastList'}
          caption="滚动交货预测协同 (W1-W4 Rolling Forecast)"
          rows={forecastRows}
          statusField="status"
          statusTabs={[
            { key: 'ALL', label: '全部预测' },
            { key: '待供方确认', label: '待供方确认' },
            { key: '供方已承诺', label: '供方已承诺' },
          ]}
          queryFields={[
            { key: 'kw', label: '关键字', placeholder: '物料编码 / 物料名称 / 供应商', keys: ['materialCode', 'materialName', 'supplierName', 'forecastNo'] },
          ]}
          toolbarActions={({ exportCsv }) => [
            ...(!isSupplier
              ? [
                  {
                    label: '发布新滚动预测',
                    tone: 'primary',
                    icon: Plus,
                    onClick: () =>
                      setForecastEdit({
                        isNew: true,
                        forecastNo: 'FC202612W2',
                        version: 'V2026.12W2',
                        materialCode: 'IC-PD-2388',
                        materialName: 'USB PD3.1快充协议芯片',
                        unit: '颗',
                        supplierEls: '31015852',
                        supplierName: '深圳纳芯微源半导体有限公司',
                        factory: 'D01_东莞塘厦智能制造一厂',
                        w1Qty: 5000,
                        w2Qty: 6000,
                        w3Qty: 8000,
                        w4Qty: 8000,
                        commitW1: 5000,
                        commitW2: 6000,
                        commitW3: 8000,
                        commitW4: 8000,
                        supplierRemark: '',
                      }),
                  },
                ]
              : []),
            { label: '导出预测表', icon: Download, onClick: () => exportCsv('滚动交货预测协同表') },
          ]}
          columns={[
            { key: 'version', title: '预测周期版本', width: 118, fixed: 'left' },
            { key: 'materialCode', title: '物料编码', width: 132, fixed: 'left' },
            { key: 'materialName', title: '物料名称', width: 190 },
            { key: 'supplierName', title: '供应商', width: 195 },
            { key: 'status', title: '协同状态', width: 112, render: v => <QqtStatusBadge value={v} /> },
            {
              key: 'w1Qty',
              title: 'W1 预测 / 承诺',
              width: 128,
              render: (_v, r) => (
                <span className={`font-mono ${r.commitW1 < r.w1Qty ? 'text-[#d46b08] font-semibold' : ''}`}>
                  {r.w1Qty} / {r.commitW1}
                </span>
              ),
            },
            {
              key: 'w2Qty',
              title: 'W2 预测 / 承诺',
              width: 128,
              render: (_v, r) => (
                <span className={`font-mono ${r.commitW2 < r.w2Qty ? 'text-[#d46b08] font-semibold' : ''}`}>
                  {r.w2Qty} / {r.commitW2}
                </span>
              ),
            },
            {
              key: 'w3Qty',
              title: 'W3 预测 / 承诺',
              width: 128,
              render: (_v, r) => (
                <span className={`font-mono ${r.commitW3 < r.w3Qty ? 'text-[#d46b08] font-semibold' : ''}`}>
                  {r.w3Qty} / {r.commitW3}
                </span>
              ),
            },
            {
              key: 'w4Qty',
              title: 'W4 预测 / 承诺',
              width: 128,
              render: (_v, r) => (
                <span className={`font-mono ${r.commitW4 < r.w4Qty ? 'text-[#d46b08] font-semibold' : ''}`}>
                  {r.w4Qty} / {r.commitW4}
                </span>
              ),
            },
            { key: 'supplierRemark', title: '供方产能缺口说明', width: 225 },
            { key: 'updatedDate', title: '更新时间', width: 150 },
          ]}
          actionWidth={135}
          rowActions={row => [
            {
              label: isSupplier ? '产能承诺回复' : '调整预测',
              onClick: () => setForecastEdit({ ...row, isNew: false }),
            },
          ]}
        />
      )}

      {/* 驳回交货计划确认弹窗 */}
      <QqtConfirmDialog
        open={rejectTargets.length > 0}
        title={`驳回交货计划 (${rejectTargets.length} 条)`}
        message="驳回后交货计划状态将退回「待供应商确认」，请填写调整要求。"
        tone="danger"
        confirmText="确认驳回"
        requireReason
        reasonLabel="驳回原因"
        onClose={() => setRejectTargets([])}
        onConfirm={reason => {
          try {
            dispatch({
              type: 'DECIDE_DELIVERY_PLANS',
              targets: rejectTargets.map(r => ({ poId: r.poId, planNo: r.planNo })),
              accept: false,
              reason,
              actor,
            });
            ctx.notify?.(`已驳回 ${rejectTargets.length} 条交货计划！`, 'warn');
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />

      {/* 采购调整交货计划弹窗 */}
      {editPlan && (
        <QqtDialog
          open={Boolean(editPlan)}
          title={`调整交货计划 · ${editPlan.planNo} (${editPlan.poNo})`}
          width={560}
          onClose={() => setEditPlan(null)}
          footer={
            <>
              <QqtButton onClick={() => setEditPlan(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                icon={Edit3}
                onClick={() => {
                  try {
                    dispatch({
                      type: 'UPDATE_DELIVERY_PLAN',
                      poId: editPlan.poId,
                      planNo: editPlan.planNo,
                      patch: {
                        planDate: editPlan.planDate,
                        planQty: Number(editPlan.planQty),
                        buyerRemark: editPlan.buyerRemark || '',
                      },
                      actor,
                    });
                    setEditPlan(null);
                    ctx.notify?.(`已更新交货计划 ${editPlan.planNo}！`);
                  } catch (err) {
                    ctx.notify?.(err.message, 'error');
                  }
                }}
              >
                保存调整
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div className="bg-[#fafafa] border border-[#e8e8e8] p-2.5 rounded text-[12.5px]">
              物料：<strong>{editPlan.materialCode}</strong> {editPlan.materialName}（已收 {editPlan.receivedQty || 0} / 在途 {editPlan.inTransitQty || 0}）
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-[#595959] mb-1">承诺/计划交期：</label>
                <input
                  type="date"
                  value={editPlan.planDate || ''}
                  onChange={e => setEditPlan(old => ({ ...old, planDate: e.target.value }))}
                  className="qqt-input w-full"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[#595959] mb-1">计划交货数量 ({editPlan.unit})：</label>
                <input
                  type="number"
                  min={1}
                  value={editPlan.planQty ?? 0}
                  onChange={e => setEditPlan(old => ({ ...old, planQty: Number(e.target.value) || 0 }))}
                  className="qqt-input w-full"
                />
              </div>
            </div>
            <div>
              <label className="block text-[12px] text-[#595959] mb-1">采购调整说明：</label>
              <input
                type="text"
                value={editPlan.buyerRemark || ''}
                onChange={e => setEditPlan(old => ({ ...old, buyerRemark: e.target.value }))}
                className="qqt-input w-full"
              />
            </div>
          </div>
        </QqtDialog>
      )}

      {/* 供应商按交货计划一键创建ASN发运弹窗 */}
      {shipPlan && (
        <QqtDialog
          open={Boolean(shipPlan)}
          title={`按交货计划创建 ASN 发运 · ${shipPlan.planNo}`}
          width={600}
          onClose={() => setShipPlan(null)}
          footer={
            <>
              <QqtButton onClick={() => setShipPlan(null)}>取 消</QqtButton>
              <QqtButton tone="primary" icon={Truck} onClick={handleCreateAsnFromPlan}>
                确认发运生成ASN
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[12.5px]">
            <div className="bg-[#f0f7ff] border border-[#91d5ff] p-3 rounded space-y-1">
              <div><strong>订单号：</strong><span className="font-mono">{shipPlan.poNo}</span> 行{shipPlan.lineNo} · <strong>物料：</strong>{shipPlan.materialCode} {shipPlan.materialName}</div>
              <div><strong>目标仓：</strong>{shipPlan.factory} / {shipPlan.storageLocation}</div>
              <div><strong>含税单价：</strong>¥{shipPlan.priceGross} · <strong>本次最大可发：</strong>{shipPlan.shippableQty} {shipPlan.unit}</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#595959] mb-1"><em className="qqt-req-star">*</em>本次发运数量 ({shipPlan.unit})：</label>
                <input
                  type="number"
                  min={1}
                  max={shipPlan.shippableQty}
                  value={shipForm.shipQty}
                  onChange={e => setShipForm(old => ({ ...old, shipQty: Number(e.target.value) || 0 }))}
                  className="qqt-input w-full"
                />
              </div>
              <div>
                <label className="block text-[#595959] mb-1">预计到货日期：</label>
                <input
                  type="date"
                  value={shipForm.planDate}
                  onChange={e => setShipForm(old => ({ ...old, planDate: e.target.value }))}
                  className="qqt-input w-full"
                />
              </div>
              <div>
                <label className="block text-[#595959] mb-1">承运商/物流方式：</label>
                <input
                  type="text"
                  value={shipForm.carrier}
                  onChange={e => setShipForm(old => ({ ...old, carrier: e.target.value }))}
                  className="qqt-input w-full"
                />
              </div>
              <div>
                <label className="block text-[#595959] mb-1">物流运单号/车牌：</label>
                <input
                  type="text"
                  value={shipForm.trackingNo}
                  onChange={e => setShipForm(old => ({ ...old, trackingNo: e.target.value }))}
                  className="qqt-input w-full font-mono"
                />
              </div>
            </div>
          </div>
        </QqtDialog>
      )}

      {/* 滚动预测回复 / 新建弹窗 */}
      {forecastEdit && (
        <QqtDialog
          open={Boolean(forecastEdit)}
          title={forecastEdit.isNew ? '发布新滚动交货预测 (W1-W4)' : isSupplier ? `供方产能承诺回复 · ${forecastEdit.materialCode}` : `调整滚动预测 · ${forecastEdit.materialCode}`}
          width={680}
          onClose={() => setForecastEdit(null)}
          footer={
            <>
              <QqtButton onClick={() => setForecastEdit(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                icon={CalendarClock}
                onClick={() => {
                  dispatch({
                    type: 'UPDATE_DELIVERY_FORECAST',
                    id: forecastEdit.id,
                    isNew: forecastEdit.isNew,
                    patch: {
                      ...forecastEdit,
                      status: isSupplier ? '供方已承诺' : '待供方确认',
                    },
                    actor,
                  });
                  setForecastEdit(null);
                  ctx.notify?.(isSupplier ? '已提交 W1-W4 滚动预测产能承诺！' : '已发布滚动交货预测至供应商！');
                }}
              >
                {isSupplier ? '确认提交承诺' : '确认发布预测'}
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[12.5px]">
            {forecastEdit.isNew && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#595959] mb-1">物料编码：</label>
                  <select
                    value={forecastEdit.materialCode}
                    onChange={e => {
                      const mat = (state.materials || []).find(m => m.code === e.target.value);
                      setForecastEdit(old => ({ ...old, materialCode: e.target.value, materialName: mat?.name || '', unit: mat?.unit || 'PCS' }));
                    }}
                    className="qqt-select w-full"
                  >
                    {(state.materials || []).filter(m => m.groupDeleted !== '是').map(m => (
                      <option key={m.code} value={m.code}>{m.code} · {m.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[#595959] mb-1">协同供应商：</label>
                  <select
                    value={forecastEdit.supplierEls}
                    onChange={e => {
                      const sup = (state.suppliers || []).find(s => s.elsAccount === e.target.value);
                      setForecastEdit(old => ({ ...old, supplierEls: e.target.value, supplierName: sup?.name || '' }));
                    }}
                    className="qqt-select w-full"
                  >
                    {(state.suppliers || []).filter(s => s.collabMode === 'SRM协同').map(s => (
                      <option key={s.elsAccount} value={s.elsAccount}>{s.elsAccount} · {s.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <div className="grid grid-cols-4 gap-2.5">
              {['W1', 'W2', 'W3', 'W4'].map((w, idx) => {
                const reqKey = `w${idx + 1}Qty`;
                const comKey = `commitW${idx + 1}`;
                return (
                  <div key={w} className="border border-[#e8e8e8] rounded p-2 bg-[#fafafa] space-y-1.5">
                    <div className="font-semibold text-center text-[#0958d9]">{w} 周</div>
                    <div>
                      <span className="text-[11px] text-[#8c8c8c]">需求预测</span>
                      <input
                        type="number"
                        disabled={isSupplier}
                        value={forecastEdit[reqKey] ?? 0}
                        onChange={e => setForecastEdit(old => ({ ...old, [reqKey]: Number(e.target.value) || 0 }))}
                        className="qqt-input w-full h-7 text-right font-mono"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] text-[#8c8c8c]">供方承诺</span>
                      <input
                        type="number"
                        disabled={!isSupplier}
                        value={forecastEdit[comKey] ?? 0}
                        onChange={e => setForecastEdit(old => ({ ...old, [comKey]: Number(e.target.value) || 0 }))}
                        className="qqt-input w-full h-7 text-right font-mono"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div>
              <label className="block text-[#595959] mb-1">供方产能/交期保障说明：</label>
              <textarea
                rows={2}
                value={forecastEdit.supplierRemark || ''}
                onChange={e => setForecastEdit(old => ({ ...old, supplierRemark: e.target.value }))}
                placeholder="如有某周产能缺口，请在此注明补产安排..."
                className="qqt-input w-full h-auto py-1.5"
              />
            </div>
          </div>
        </QqtDialog>
      )}
    </div>
  );
}
