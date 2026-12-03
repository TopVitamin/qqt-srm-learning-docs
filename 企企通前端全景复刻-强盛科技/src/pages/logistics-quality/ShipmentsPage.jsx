import { useMemo, useState } from 'react';
import {
  CalendarClock, ChevronDown, ChevronRight, GitBranch, History,
  Plus, Printer, Send, Truck,
} from 'lucide-react';
import { QqtButton, QqtEmpty } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  getActor, nextDocNo, NOW_STR, resolveSupplier, selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';
import {
  BatchAsnPrintModal, DeliveryBookingModal, getDocLogs, LogisticsTimelineModal,
  runAction, SupplierSwitchBanner,
} from './LogisticsModals';

export function ShipmentsPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const isSupplier = ctx?.role === 'supplier';
  const currentSupplier = resolveSupplier(ctx, state.suppliers);
  const supEls = currentSupplier?.elsAccount || '31015852';
  const actor = getActor(ctx);

  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);
  const factoryOptions = useMemo(
    () => (orgOpts.factories.length ? orgOpts.factories.map(o => o.value) : ['D01_东莞塘厦智能制造一厂', 'D02_深圳光明精密电子二厂']),
    [orgOpts.factories]
  );

  const rows = useMemo(() => {
    const list = isSupplier
      ? state.deliveryNotes.filter(d => d.supplier_els === supEls)
      : state.deliveryNotes;
    return list.map(d => ({
      ...d,
      buyerInfo: `${state.tenant?.elsAccount || '31088801'}_${state.tenant?.companyName || '深圳强盛科技股份有限公司'}`,
      poSummary: d.items?.[0]?.po_no || '—',
      totalShipQty: (d.items || []).reduce((s, it) => s + (Number(it.ship_qty) || 0), 0),
    }));
  }, [state.deliveryNotes, state.tenant, isSupplier, supEls]);

  const myBookings = useMemo(() => {
    const list = state.deliveryBookings || [];
    return isSupplier ? list.filter(b => b.supplierEls === supEls) : list;
  }, [state.deliveryBookings, isSupplier, supEls]);

  // editor: null | { mode: 'view'|'create'|'edit', id?: string, draft?: object }
  const [editor, setEditor] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.deliveryNotes.find(d => d.id === ctx.docId || d.dn_no === ctx.docId);
    return hit ? { mode: 'view', id: hit.id } : null;
  });
  const [isDirty, setIsDirty] = useState(false);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.deliveryNotes,
    (d, id) => d.id === id || d.dn_no === id,
    hit => {
      setIsDirty(false);
      setEditor({ mode: 'view', id: hit.id });
    },
    () => {
      setIsDirty(false);
      setEditor(null);
    }
  );

  const [detailTab, setDetailTab] = useState('basic');
  const [orderPickerOpen, setOrderPickerOpen] = useState(false);
  const [printDns, setPrintDns] = useState(null); // array of DNs for BatchAsnPrintModal
  const [bookingModal, setBookingModal] = useState(null); // { defaultDn? }
  const [bookingsExpanded, setBookingsExpanded] = useState(false);
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [logDocNo, setLogDocNo] = useState(null);
  const [traceDn, setTraceDn] = useState(null);

  const openNewShipment = () => {
    const sup = currentSupplier || state.suppliers[0];
    setIsDirty(false);
    setEditor({
      mode: 'create',
      draft: {
        id: `DN-${Date.now()}`,
        dn_no: nextDocNo('DN', state.deliveryNotes.map(d => d.dn_no)),
        noticeNo: '',
        supplier_els: sup.elsAccount,
        supplier_erp: sup.erpCode || 'V20260101',
        supplier_name: sup.name,
        status: '新建',
        shipType: '按订单发货',
        delivery_mode: '物流',
        carrier: '顺丰冷链防静电专配',
        tracking_no: `SF${Date.now().toString().slice(-10)}`,
        ship_date: NOW_STR(),
        plan_arrival_date: TODAY,
        address: state.deliveryAddresses[0]?.address || '东莞市塘厦镇强盛智能制造产业园A1栋1F恒温IC中心仓',
        factory: factoryOptions[0],
        storageLocation: state.deliveryAddresses[0]?.orgName || 'K01_塘厦电子元器件恒温中心仓',
        createdBy: actor,
        createdDate: NOW_STR(),
        erpSync: '待推送ERP',
        attachments: [],
        traces: [],
        items: [],
      },
    });
  };

  const calcLineRemain = (poNo, it) => {
    const orderQty = Number(it.orderQty) || 0;
    const shippedQty = Number(it.shippedQty) || 0;
    const receivedQty = Number(it.receivedQty) || 0;
    const activeInTransit = (state.deliveryNotes || [])
      .filter(d => ['发货在途', '已到货', '部分收货'].includes(d.status))
      .reduce((sum, d) => sum + (d.items || [])
        .filter(x => x.po_no === poNo && Number(x.po_line || 1) === Number(it.lineNo))
        .reduce((ls, x) => ls + Math.max(0, (Number(x.ship_qty) || 0) - (Number(x.received_qty) || 0)), 0), 0);
    return Math.max(0, orderQty - Math.max(shippedQty, receivedQty + activeInTransit));
  };

  // 严格过滤源单行：仅展示「已确认/部分确认」、未冻结、未关闭、未删除且可发余量 > 0 的订单行
  const shippableOrderLines = useMemo(() => {
    const list = [];
    for (const po of state.purchaseOrders) {
      if (isSupplier && po.supplierEls !== supEls) continue;
      if (!['已确认', '部分确认'].includes(po.orderStatus)) continue;
      if (po.frozenFlag === '已冻结' || po.orderStatus === '变更中') continue;
      for (const it of po.items || []) {
        if (it.lineStatus !== '已确认') continue;
        if (it.freezeFlag === '已冻结' || it.closeFlag === '是' || it.deleteFlag === '是') continue;
        const orderQty = Number(it.orderQty) || 0;
        const shippedQty = Number(it.shippedQty) || 0;
        const rem = calcLineRemain(po.poNo, it);
        if (rem > 0) {
          list.push({
            pickId: `${po.poNo}-${it.lineNo}`,
            po_no: po.poNo,
            po_line: it.lineNo,
            material_code: it.materialCode,
            material_name: it.materialName,
            spec: it.materialSpec || '标准件',
            unit: it.unit,
            order_qty: orderQty,
            shipped_qty: shippedQty,
            remain_qty: rem,
            price_gross: Number(it.priceGross) || 0,
            factory: it.factory || factoryOptions[0],
            storageLocation: it.storageLocation || 'K01_塘厦电子元器件恒温中心仓',
          });
        }
      }
    }
    return list;
  }, [state.purchaseOrders, state.deliveryNotes, isSupplier, supEls, factoryOptions]);

  const computeLiveRemain = (poNo, poLine, fallbackRemain) => {
    const hit = shippableOrderLines.find(x => x.po_no === poNo && Number(x.po_line) === Number(poLine));
    if (hit) return hit.remain_qty;
    const po = state.purchaseOrders.find(p => p.poNo === poNo);
    const it = po?.items?.find(i => Number(i.lineNo) === Number(poLine));
    if (it) return calcLineRemain(poNo, it);
    return Number(fallbackRemain) || 0;
  };

  if (editor) {
    const liveDn = editor.id ? state.deliveryNotes.find(d => d.id === editor.id) : null;
    const dn = editor.draft || liveDn;
    if (!dn) {
      return null;
    }

    // 承承供方手册上下一体新建/编辑工作台
    if (editor.mode === 'create' || editor.mode === 'edit') {
      const patchDraft = change => {
        setIsDirty(true);
        setEditor(old => ({ ...old, draft: { ...old.draft, ...change } }));
      };

      const handlePersist = sendNow => {
        if (!dn.plan_arrival_date || !dn.address) {
          return ctx?.notify?.('请填写预计到货日期与收货地址！', 'warn');
        }
        if (!dn.items?.length) {
          return ctx?.notify?.('请点击【添加行（选择订单）】加载至少一条已确认待发订单明细！', 'warn');
        }
        // 严格校验每行 0 < ship_qty <= remain
        for (const it of dn.items) {
          const q = Number(it.ship_qty) || 0;
          const rem = computeLiveRemain(it.po_no, it.po_line, it.remain_qty);
          if (q <= 0 || q > rem) {
            return ctx?.notify?.(
              `订单 ${it.po_no} 行${it.po_line}（${it.material_code}）本次发货数(${q})必须满足 0 < 发货数 <= 可发余量(${rem})！`,
              'error'
            );
          }
        }

        if (sendNow) {
          const oldDraftId = editor.mode === 'edit' ? dn.id : null;
          const res = runAction(
            dispatch,
            {
              type: 'CREATE_ASN_SHIPMENT',
              actor,
              supplierEls: dn.supplier_els,
              supplierName: dn.supplier_name,
              noticeNo: dn.noticeNo,
              deliveryMode: dn.delivery_mode,
              carrier: dn.carrier,
              trackingNo: dn.tracking_no,
              planDate: dn.plan_arrival_date,
              address: dn.address,
              factory: dn.factory,
              storageLocation: dn.storageLocation,
              attachments: dn.attachments || [],
              lines: dn.items.map((it, idx) => ({
                ...it,
                line_no: idx + 1,
                ship_qty: Number(it.ship_qty),
                received_qty: 0,
              })),
            },
            ctx?.notify
          );
          if (!res.ok) return;
          if (oldDraftId) {
            commit(prev => {
              prev.deliveryNotes = prev.deliveryNotes.filter(x => x.id !== oldDraftId);
              return prev;
            });
          }
          ctx?.notify?.(`ASN发货单 ${res.data?.dn_no || dn.dn_no} 已发送（状态：发货在途），已回写订单在途量！`, 'success');
          setIsDirty(false);
          setEditor({ mode: 'view', id: res.data?.id || dn.id });
          return;
        }

        const nextDoc = structuredClone(dn);
        nextDoc.status = '新建';
        commit(prev => {
          const idx = prev.deliveryNotes.findIndex(x => x.id === nextDoc.id);
          if (idx >= 0) prev.deliveryNotes[idx] = nextDoc;
          else prev.deliveryNotes.unshift(nextDoc);
          return prev;
        });
        ctx?.notify?.(`发货单草稿 ${nextDoc.dn_no} 已保存（新建状态可继续编辑或删除）`, 'success');
        setIsDirty(false);
        setEditor({ mode: 'view', id: nextDoc.id });
      };

      return (
        <>
          <QqtDetailShell
            title={editor.mode === 'create' ? '新建ASN发货单（承承供方上下一体工作台）' : `编辑发货单 · ${dn.dn_no}`}
            subtitle="仅可关联「已确认/部分确认、未冻结、未关闭且可发余量>0」的订单行"
            status={dn.status}
            copyValue={dn.dn_no}
            dirty={isDirty}
            onDirtyChange={ctx?.setDirty}
            onBack={clearRouteDoc}
            actions={[
              { label: '保 存', tone: 'default', onClick: () => handlePersist(false) },
              { label: '发 送', tone: 'primary', icon: Send, onClick: () => handlePersist(true) },
            ]}
          >
            <div className="p-4 space-y-4">
              <QqtFormGrid
                editable
                values={dn}
                onChange={(k, v) => {
                  if (k === 'address') {
                    const ad = state.deliveryAddresses.find(a => a.address === v);
                    patchDraft({ address: v, storageLocation: ad?.orgName || dn.storageLocation });
                  } else {
                    patchDraft({ [k]: v });
                  }
                }}
                fields={[
                  { key: 'plan_arrival_date', label: '预计到货日期', required: true, type: 'date' },
                  { key: 'supplier_erp', label: '供应商编码', readOnly: true },
                  {
                    key: 'address', label: '收货地址', required: true, type: 'select',
                    options: state.deliveryAddresses.map(a => a.address),
                  },
                  { key: 'dn_no', label: '发货单号', readOnly: true },
                  { key: 'status', label: '单据状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'createdDate', label: '创建时间', readOnly: true },
                  { key: 'shipType', label: '发货单类型', type: 'select', options: ['按订单发货', '按送货通知发货'] },
                  { key: 'delivery_mode', label: '配送方式', required: true, type: 'select', options: ['物流', '自送'] },
                  { key: 'carrier', label: '物流公司/车牌', required: dn.delivery_mode === '物流' },
                  { key: 'tracking_no', label: '物流单号', required: dn.delivery_mode === '物流' },
                  { key: 'factory', label: '目标收货工厂', type: 'select', options: factoryOptions },
                  { key: 'storageLocation', label: '目标库位', readOnly: true },
                ]}
              />

              <div>
                <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                  <div className="font-semibold text-[13px] text-[#262626]">
                    发货单行明细（13列承承供方标准工作台 · 当前可选源单行 {shippableOrderLines.length} 条）
                  </div>
                  <QqtButton tone="primary" icon={Plus} onClick={() => setOrderPickerOpen(true)}>
                    添加行（选择已确认订单）
                  </QqtButton>
                </div>
                <div className="qqt-table-wrap">
                  <table className="qqt-table">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">行号</th>
                        <th>物料编号</th>
                        <th>物料描述</th>
                        <th>物料名称</th>
                        <th>订单号</th>
                        <th className="w-20 text-center">订单行号</th>
                        <th className="text-right">订单数量</th>
                        <th className="text-right is-editable-col">*发货数量</th>
                        <th className="text-right">剩余可发数量</th>
                        <th className="is-editable-col">生产批次(Lot)</th>
                        <th className="is-editable-col">备注</th>
                        <th className="text-right">已收数量</th>
                        <th>ERP/WMS入库单号</th>
                        <th className="w-20 text-center">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(dn.items || []).map((it, idx) => {
                        const liveRem = computeLiveRemain(it.po_no, it.po_line, it.remain_qty);
                        const qtyInvalid = Number(it.ship_qty) <= 0 || Number(it.ship_qty) > liveRem;
                        return (
                          <tr key={idx}>
                            <td className="text-center">{idx + 1}</td>
                            <td className="font-mono">{it.material_code}</td>
                            <td>{it.spec || 'RoHS 2.0标准件'}</td>
                            <td>{it.material_name}</td>
                            <td>
                              <button
                                type="button"
                                className="qqt-link font-mono"
                                onClick={() => ctx?.navigate?.('purchaseOrders', it.po_no)}
                              >
                                {it.po_no}
                              </button>
                            </td>
                            <td className="text-center">{it.po_line || 1}</td>
                            <td className="text-right">{Number(it.order_qty ?? it.ship_qty).toLocaleString()}</td>
                            <td className="text-right is-editable-col">
                              <input
                                type="number"
                                min={1}
                                max={liveRem}
                                value={it.ship_qty}
                                onChange={e => {
                                  const q = Number(e.target.value) || 0;
                                  const nextItems = dn.items.map((x, i) => (i === idx ? { ...x, ship_qty: q } : x));
                                  patchDraft({ items: nextItems });
                                }}
                                className={`qqt-input w-24 h-7 text-right bg-white ${qtyInvalid ? '!border-[#ff4d4f] text-[#cf1322]' : ''}`}
                              />
                            </td>
                            <td className="text-right font-semibold text-[#0958d9]">{liveRem.toLocaleString()}</td>
                            <td className="is-editable-col">
                              <input
                                type="text"
                                value={it.lot_no || ''}
                                onChange={e => {
                                  const nextItems = dn.items.map((x, i) => (i === idx ? { ...x, lot_no: e.target.value } : x));
                                  patchDraft({ items: nextItems });
                                }}
                                className="qqt-input w-32 h-7 font-mono bg-white"
                              />
                            </td>
                            <td className="is-editable-col">
                              <input
                                type="text"
                                value={it.remark || ''}
                                placeholder="选填包装箱数"
                                onChange={e => {
                                  const nextItems = dn.items.map((x, i) => (i === idx ? { ...x, remark: e.target.value } : x));
                                  patchDraft({ items: nextItems });
                                }}
                                className="qqt-input w-28 h-7 bg-white"
                              />
                            </td>
                            <td className="text-right">{it.received_qty || 0}</td>
                            <td className="font-mono text-[#8c8c8c]">{it.wmsNo || '待收货回写'}</td>
                            <td className="text-center">
                              <button
                                type="button"
                                className="qqt-link !text-[#ff4d4f]"
                                onClick={() => patchDraft({ items: dn.items.filter((_, i) => i !== idx) })}
                              >
                                删除
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {(!dn.items || dn.items.length === 0) && (
                    <QqtEmpty text="请点击右上角「添加行（选择已确认订单）」载入待发货订单明细" />
                  )}
                </div>
              </div>
            </div>
          </QqtDetailShell>

          {orderPickerOpen && (
            <PickerModal
              open={orderPickerOpen}
              title="选择已确认且未冻结可发订单行"
              rowKey="pickId"
              columns={[
                { key: 'po_no', title: '订单号', width: 150 },
                { key: 'po_line', title: '行号', width: 70 },
                { key: 'material_code', title: '物料编码', width: 132 },
                { key: 'material_name', title: '物料名称', width: 195 },
                { key: 'price_gross', title: '含税单价', width: 92, type: 'number', precision: 4 },
                { key: 'order_qty', title: '订单数量', width: 92, type: 'number' },
                { key: 'shipped_qty', title: '已发数量', width: 92, type: 'number' },
                { key: 'remain_qty', title: '剩余可发', width: 92, type: 'number' },
              ]}
              rows={shippableOrderLines}
              onClose={() => setOrderPickerOpen(false)}
              onConfirm={picked => {
                const mapped = picked.map((p, idx) => ({
                  line_no: (dn.items?.length || 0) + idx + 1,
                  po_no: p.po_no,
                  po_line: p.po_line,
                  material_code: p.material_code,
                  material_name: p.material_name,
                  spec: p.spec,
                  unit: p.unit,
                  order_qty: p.order_qty,
                  remain_qty: p.remain_qty,
                  ship_qty: p.remain_qty,
                  received_qty: 0,
                  price_gross: p.price_gross,
                  factory: p.factory,
                  storageLocation: p.storageLocation,
                  lot_no: `LOT261203B${String((dn.items?.length || 0) + idx + 1).padStart(2, '0')}`,
                  remark: '防潮真空箱装',
                }));
                const firstPicked = picked[0];
                patchDraft({
                  factory: firstPicked?.factory || dn.factory,
                  storageLocation: firstPicked?.storageLocation || dn.storageLocation,
                  items: [...(dn.items || []), ...mapped],
                });
              }}
            />
          )}
        </>
      );
    }

    // 3-Tab 查看详情
    const canVoid = dn.status === '发货在途';
    return (
      <>
        <QqtDetailShell
          title={`ASN发货单详情 · ${dn.dn_no}`}
          subtitle={`配送方式：${dn.delivery_mode} · 工厂：${dn.factory || 'D01_东莞塘厦智能制造一厂'}`}
          status={dn.status}
          copyValue={dn.dn_no}
          onBack={clearRouteDoc}
          actions={[
            dn.status === '新建' && { label: '编辑', tone: 'primary', onClick: () => { setIsDirty(false); setEditor({ mode: 'edit', id: dn.id, draft: structuredClone(dn) }); } },
            dn.status !== '新建' && dn.status !== '已作废' && { label: '打印送货单与箱唛', tone: 'primary', icon: Printer, onClick: () => setPrintDns([dn]) },
            dn.status === '发货在途' && { label: '送货预约', tone: 'default', icon: CalendarClock, onClick: () => setBookingModal({ defaultDn: dn }) },
            canVoid && {
              label: '作废发运',
              tone: 'default',
              onClick: () =>
                setConfirmDlg({
                  title: `作废ASN发货单 · ${dn.dn_no}`,
                  message: `确定作废在途发货单 ${dn.dn_no}？`,
                  description: '作废后将自动回滚关联送货通知可发量及采购订单在途数量。',
                  tone: 'danger',
                  requireReason: true,
                  reasonLabel: '作废原因',
                  reasonPlaceholder: '如：装车批次有误需重新打包发运...',
                  onConfirm: reason => {
                    const res = runAction(dispatch, { type: 'VOID_ASN_SHIPMENT', id: dn.id, reason, actor }, ctx?.notify);
                    if (res.ok) ctx?.notify?.(`发货单 ${dn.dn_no} 已作废，关联通知与订单在途量已回滚`, 'warn');
                  },
                }),
            },
            { label: '物流轨迹', tone: 'default', icon: Truck, onClick: () => setTraceDn(dn) },
            { label: '审计日志', tone: 'default', icon: History, onClick: () => setLogDocNo(dn.dn_no) },
            { label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(dn.dn_no) },
          ]}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'basic', label: '基础信息' },
              { key: 'lines', label: '发货行信息', badge: dn.items?.length || 0 },
              { key: 'files', label: '出货检验CoC与附件', badge: dn.attachments?.length || 0 },
            ]}
          />
          <div className="p-4">
            {detailTab === 'basic' && (
              <QqtFormGrid
                values={dn}
                onElsClick={ctx?.onElsClick}
                fields={[
                  { key: 'dn_no', label: '发货单号' },
                  { key: 'status', label: '单据状态', render: v => <QqtStatusBadge value={v} /> },
                  {
                    key: 'noticeNo',
                    label: '关联送货通知单',
                    onClick: dn.noticeNo ? () => ctx?.navigate?.('deliveryNotices', dn.noticeNo.split(',')[0]) : undefined,
                  },
                  { key: 'supplier_els', label: '供应商ELS账号', isEls: true },
                  { key: 'supplier_name', label: '供应商名称' },
                  { key: 'delivery_mode', label: '配送方式' },
                  { key: 'carrier', label: '物流公司/车牌' },
                  { key: 'tracking_no', label: '物流运单号' },
                  { key: 'ship_date', label: '发货时间' },
                  { key: 'plan_arrival_date', label: '计划到货日期' },
                  { key: 'actualArrivalTime', label: '实际到场时间' },
                  { key: 'factory', label: '收货工厂' },
                  { key: 'storageLocation', label: '收货库位' },
                  { key: 'erpSync', label: 'ERP同步状态', render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
                  { key: 'address', label: '收货地址', span: 3 },
                ]}
              />
            )}
            {detailTab === 'lines' && (
              <div className="qqt-table-wrap">
                <table className="qqt-table">
                  <thead>
                    <tr>
                      <th className="w-12 text-center">行号</th>
                      <th>采购订单号</th>
                      <th className="w-20 text-center">订单行号</th>
                      <th>物料编码</th>
                      <th>物料描述</th>
                      <th className="w-16 text-center">单位</th>
                      <th className="text-right">含税单价(¥)</th>
                      <th>生产批次(Lot)</th>
                      <th className="text-right">本次发货数量</th>
                      <th className="text-right">已收货数量</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(dn.items || []).map((it, idx) => (
                      <tr key={idx}>
                        <td className="text-center">{it.line_no || idx + 1}</td>
                        <td>
                          <button
                            type="button"
                            className="qqt-link font-mono"
                            onClick={() => ctx?.navigate?.('purchaseOrders', it.po_no)}
                          >
                            {it.po_no}
                          </button>
                        </td>
                        <td className="text-center">{it.po_line || 1}</td>
                        <td className="font-mono">{it.material_code}</td>
                        <td>{it.material_name}</td>
                        <td className="text-center">{it.unit}</td>
                        <td className="text-right font-mono">{Number(it.price_gross || 0).toFixed(4)}</td>
                        <td className="font-mono">{it.lot_no || 'LOT202612A01'}</td>
                        <td className="text-right font-semibold">{Number(it.ship_qty || 0).toLocaleString()}</td>
                        <td className="text-right text-[#389e0d] font-semibold">{Number(it.received_qty || 0).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={dn.attachments || []}
                editable={dn.status !== '已作废'}
                docNo={dn.dn_no}
                bizType="ASN发货单"
                defaultFileType="出货CoC检验报告"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  commit(prev => {
                    const target = prev.deliveryNotes.find(x => x.id === dn.id);
                    if (target) target.attachments = [...(target.attachments || []), entry];
                    return prev;
                  });
                }}
                onDelete={(_raw, idx) => {
                  commit(prev => {
                    const target = prev.deliveryNotes.find(x => x.id === dn.id);
                    if (target) target.attachments = (target.attachments || []).filter((_, i) => i !== idx);
                    return prev;
                  });
                  ctx?.notify?.('附件已删除', 'success');
                }}
              />
            )}
          </div>
        </QqtDetailShell>

        <BatchAsnPrintModal open={Boolean(printDns)} onClose={() => setPrintDns(null)} dns={printDns || []} />
        <DeliveryBookingModal
          open={Boolean(bookingModal)}
          onClose={() => setBookingModal(null)}
          supplier={currentSupplier}
          dnOptions={rows.filter(r => r.status === '发货在途')}
          defaultDn={bookingModal?.defaultDn}
          actor={actor}
          notify={ctx?.notify}
        />
        <LogisticsTimelineModal open={Boolean(traceDn)} onClose={() => setTraceDn(null)} dn={traceDn} />
        <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
        <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
      </>
    );
  }

  const pendingBkCount = myBookings.filter(b => b.status === '待审批').length;

  return (
    <>
      <StandardListPage
        tableCode="SupplierShipmentManageList"
        caption="供方发货管理"
        rows={rows}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '发货在途', label: '发货在途' },
          { key: '已到货', label: '已到货' },
          { key: '部分收货', label: '部分收货' },
          { key: '全部收货', label: '全部收货' },
          { key: '已关闭', label: '已关闭' },
          { key: '已作废', label: '已作废' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入发货单号/订单号/运单号' },
          { key: 'delivery_mode', label: '配送方式', type: 'select', options: ['物流', '自送'] },
        ]}
        extraBanner={
          <div>
            {isSupplier && rows.length === 0 && (
              <SupplierSwitchBanner currentSupplier={currentSupplier} targetHint="提示：可切换至「31015852_深圳纳芯微源半导体」查看在途发货单及月台预约记录。" />
            )}
            <div className="bg-[#f7fbff] border-b border-[#d6e4ff]">
              <div className="px-3.5 py-2 flex items-center justify-between gap-2 flex-wrap text-[12.5px]">
                <button
                  type="button"
                  onClick={() => setBookingsExpanded(v => !v)}
                  className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 font-semibold text-[#0958d9]"
                >
                  {bookingsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <CalendarClock size={14} />
                  <span>送货月台预约状态（共 {myBookings.length} 条{pendingBkCount ? ` · 待审批 ${pendingBkCount} 条` : ''}）</span>
                </button>
                <QqtButton icon={CalendarClock} onClick={() => setBookingModal({})}>
                  发起送货预约
                </QqtButton>
              </div>
              {bookingsExpanded && (
                <div className="px-3.5 pb-3">
                  {myBookings.length === 0 ? (
                    <div className="text-[12px] text-[#8c8c8c] py-2">暂无送货预约记录，点击右上角「发起送货预约」申报入园卸货时段。</div>
                  ) : (
                    <div className="qqt-table-wrap bg-white">
                      <table className="qqt-table">
                        <thead>
                          <tr>
                            <th>预约单号</th>
                            <th>关联发货单</th>
                            <th>目标工厂</th>
                            <th>预约日期/时段</th>
                            <th>卸货月台</th>
                            <th>车牌/司机</th>
                            <th className="text-right">托数</th>
                            <th>审批状态</th>
                            <th>审批备注</th>
                          </tr>
                        </thead>
                        <tbody>
                          {myBookings.map(bk => (
                            <tr key={bk.id}>
                              <td className="font-mono font-semibold text-[var(--qqt-primary)]">{bk.bookingNo}</td>
                              <td className="font-mono">{bk.dnNo || '—'}</td>
                              <td>{bk.factory}</td>
                              <td className="font-mono">{bk.bookDate} {bk.timeSlot}</td>
                              <td>{bk.dockNo}</td>
                              <td>{bk.plateNo} · {bk.driverName}</td>
                              <td className="text-right">{bk.pallets}</td>
                              <td><QqtStatusBadge value={bk.status} /></td>
                              <td className="text-[#595959]">{bk.approveRemark || bk.remark || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        }
        toolbarActions={({ selectedRows }) => [
          { label: '+ 新建', tone: 'primary', onClick: openNewShipment },
          {
            label: '送货预约',
            icon: CalendarClock,
            onClick: () => setBookingModal({ defaultDn: selectedRows.find(r => r.status === '发货在途') || rows.find(r => r.status === '发货在途') }),
          },
          {
            label: '批量打印',
            icon: Printer,
            onClick: () => {
              const valid = selectedRows.filter(r => r.status !== '新建' && r.status !== '已作废');
              if (!valid.length) return ctx?.notify?.('请勾选已发布的发货单打印送货单及二维条码箱唛！', 'warn');
              setPrintDns(valid);
            },
          },
        ]}
        columns={[
          { key: 'dn_no', title: '发货单号', width: 150, onClick: r => setEditor({ mode: 'view', id: r.id }) },
          {
            key: 'poSummary',
            title: '关联采购订单',
            width: 146,
            render: v =>
              v && v !== '—' ? (
                <button
                  type="button"
                  className="qqt-link font-mono"
                  onClick={e => {
                    e.stopPropagation();
                    ctx?.navigate?.('purchaseOrders', v);
                  }}
                >
                  {v}
                </button>
              ) : '—',
          },
          { key: 'status', title: '单据状态', width: 108, render: v => <QqtStatusBadge value={v} /> },
          { key: 'totalShipQty', title: '发货总量', width: 92, type: 'number' },
          { key: 'delivery_mode', title: '配送方式', width: 90, align: 'center' },
          { key: 'carrier', title: '承运商/车牌', width: 180 },
          { key: 'tracking_no', title: '物流单号', width: 142 },
          { key: 'ship_date', title: '发货时间', width: 158 },
          { key: 'plan_arrival_date', title: '预计到货日期', width: 118 },
          { key: 'buyerInfo', title: '采购方编码/名称', width: 220 },
          { key: 'createdBy', title: '创建人', width: 110 },
        ]}
        actionWidth={256}
        rowActions={row => {
          const isNew = row.status === '新建';
          const canPrint = !['新建', '已作废'].includes(row.status);
          const canVoid = row.status === '发货在途';
          const canClose = ['已到货', '部分收货'].includes(row.status);
          return [
            { label: '查看', onClick: () => setEditor({ mode: 'view', id: row.id }) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态可编辑' : undefined,
              onClick: () => { setIsDirty(false); setEditor({ mode: 'edit', id: row.id, draft: structuredClone(row) }); },
            },
            {
              label: '打印',
              disabled: !canPrint,
              reason: !canPrint ? '发布后方可打印箱唛' : undefined,
              onClick: () => setPrintDns([row]),
            },
            {
              label: '更多',
              items: [
                {
                  label: '送货预约',
                  disabled: row.status !== '发货在途',
                  onClick: () => setBookingModal({ defaultDn: row }),
                },
                {
                  label: '物流轨迹',
                  disabled: isNew,
                  onClick: () => setTraceDn(row),
                },
                {
                  label: '作废发运',
                  disabled: !canVoid,
                  danger: true,
                  reason: !canVoid ? '仅发货在途状态可作废' : undefined,
                  onClick: () =>
                    setConfirmDlg({
                      title: `作废ASN发货单 · ${row.dn_no}`,
                      message: `确定作废在途发货单 ${row.dn_no}？`,
                      description: '系统将自动回滚关联送货通知可发量及采购订单在途数量。',
                      tone: 'danger',
                      requireReason: true,
                      reasonLabel: '作废原因',
                      onConfirm: reason => {
                        const res = runAction(dispatch, { type: 'VOID_ASN_SHIPMENT', id: row.id, reason, actor }, ctx?.notify);
                        if (res.ok) ctx?.notify?.(`发货单 ${row.dn_no} 已作废，关联通知与订单在途量已回滚`, 'warn');
                      },
                    }),
                },
                {
                  label: '关闭尾数',
                  disabled: !canClose,
                  onClick: () =>
                    setConfirmDlg({
                      title: `关闭发货单尾数 · ${row.dn_no}`,
                      message: `确定关闭发货单 ${row.dn_no} 剩余尾数？`,
                      tone: 'warning',
                      onConfirm: () => {
                        commit(prev => {
                          const target = prev.deliveryNotes.find(x => x.id === row.id);
                          if (target) target.status = '已关闭';
                          return prev;
                        });
                        ctx?.notify?.(`发货单 ${row.dn_no} 已关闭尾数`, 'success');
                      },
                    }),
                },
                {
                  label: '删除草稿',
                  disabled: !isNew,
                  danger: true,
                  onClick: () =>
                    setConfirmDlg({
                      title: `删除草稿 · ${row.dn_no}`,
                      message: `确定删除发货单草稿 ${row.dn_no}？`,
                      tone: 'danger',
                      onConfirm: () => {
                        commit(prev => {
                          prev.deliveryNotes = prev.deliveryNotes.filter(x => x.id !== row.id);
                          return prev;
                        });
                        ctx?.notify?.(`发货单草稿 ${row.dn_no} 已删除`, 'success');
                      },
                    }),
                },
                { label: '审计日志', onClick: () => setLogDocNo(row.dn_no) },
                { label: '单据联查', onClick: () => ctx?.openDocTrace?.(row.dn_no) },
              ],
            },
          ];
        }}
      />

      <BatchAsnPrintModal open={Boolean(printDns)} onClose={() => setPrintDns(null)} dns={printDns || []} />
      <DeliveryBookingModal
        open={Boolean(bookingModal)}
        onClose={() => setBookingModal(null)}
        supplier={currentSupplier}
        dnOptions={rows.filter(r => r.status === '发货在途')}
        defaultDn={bookingModal?.defaultDn}
        actor={actor}
        notify={ctx?.notify}
      />
      <LogisticsTimelineModal open={Boolean(traceDn)} onClose={() => setTraceDn(null)} dn={traceDn} />
      <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
      <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
    </>
  );
}
