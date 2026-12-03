import { useMemo, useState } from 'react';
import {
  CalendarClock, CheckCircle2, ChevronDown, ChevronRight, GitBranch,
  History, MapPin, PackageCheck, Printer,
} from 'lucide-react';
import { QqtButton, QqtDialog, QqtEmpty } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { getActor, NOW_STR, useSrmStore } from '../../store/srmStore';
import {
  BatchAsnPrintModal, getDocLogs, LogisticsTimelineModal,
  runAction, TransportPlanModal,
} from './LogisticsModals';

export function ArrivalManagePage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  const inTransitRows = useMemo(
    () => state.deliveryNotes.filter(d => d.status === '发货在途'),
    [state.deliveryNotes]
  );

  const allBookings = state.deliveryBookings || [];
  const pendingBookings = useMemo(
    () => allBookings.filter(b => b.status === '待审批'),
    [allBookings]
  );

  const [detailId, setDetailId] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.deliveryNotes.find(d => d.id === ctx.docId || d.dn_no === ctx.docId);
    return hit ? hit.id : null;
  });
  const [bookingPanelOpen, setBookingPanelOpen] = useState(() =>
    Boolean(ctx?.docId && allBookings.some(b => b.id === ctx.docId || b.bookingNo === ctx.docId))
  );
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [approveBooking, setApproveBooking] = useState(null); // { booking, dockNo, remark }
  const [confirmDlg, setConfirmDlg] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    [...state.deliveryNotes, ...allBookings],
    (item, id) => item.id === id || item.dn_no === id || item.bookingNo === id,
    hit => {
      if (hit.bookingNo) {
        setDetailId(null);
        setBookingPanelOpen(true);
        setBookingModalOpen(true);
      } else {
        setDetailId(hit.id);
      }
    },
    () => {
      setDetailId(null);
    }
  );

  const [detailTab, setDetailTab] = useState('basic');
  const [traceDn, setTraceDn] = useState(null);
  const [planDn, setPlanDn] = useState(null);
  const [printDns, setPrintDns] = useState(null);
  const [confirmModalRows, setConfirmModalRows] = useState(null);
  const [logDocNo, setLogDocNo] = useState(null);

  const openRejectBooking = bk => {
    setConfirmDlg({
      title: `驳回送货月台预约 · ${bk.bookingNo}`,
      message: `确定驳回 ${bk.supplierName} 的入园月台预约（${bk.bookDate} ${bk.timeSlot}）？`,
      description: '驳回原因将通过站内消息同步至供应商，方便供方重新选择空余时段。',
      tone: 'danger',
      requireReason: true,
      reasonLabel: '驳回原因',
      reasonPlaceholder: '如：该时段月台已排满，请改约 15:30-17:00 时段...',
      onConfirm: reason => {
        const res = runAction(
          dispatch,
          { type: 'DECIDE_DELIVERY_BOOKING', id: bk.id, accept: false, remark: reason, actor },
          ctx?.notify
        );
        if (res.ok) ctx?.notify?.(`已驳回送货预约 ${bk.bookingNo}`, 'warn');
      },
    });
  };

  if (detailId) {
    const dn = state.deliveryNotes.find(d => d.id === detailId);
    if (!dn) {
      return null;
    }
    return (
      <>
        <QqtDetailShell
          title={`到货单详情 · ${dn.dn_no}`}
          subtitle={`配送方式：${dn.delivery_mode} · 工厂：${dn.factory || 'D01_东莞塘厦智能制造一厂'}`}
          status={dn.status}
          copyValue={dn.dn_no}
          onBack={clearRouteDoc}
          actions={[
            dn.status === '发货在途' && {
              label: '到货确认',
              tone: 'primary',
              icon: PackageCheck,
              onClick: () => {
                const res = runAction(dispatch, { type: 'CONFIRM_ARRIVAL', ids: [dn.id], actor }, ctx?.notify);
                if (res.ok) {
                  ctx?.notify?.(`发货单 ${dn.dn_no} 已确认到场（状态：已到货），请前往【收货管理】清点入库！`, 'success');
                  clearRouteDoc();
                }
              },
            },
            { label: '打印送货单', tone: 'default', icon: Printer, onClick: () => setPrintDns([dn]) },
            { label: 'GPS物流轨迹', tone: 'default', icon: MapPin, onClick: () => setTraceDn(dn) },
            { label: '审计日志', tone: 'default', icon: History, onClick: () => setLogDocNo(dn.dn_no) },
            { label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(dn.dn_no) },
          ]}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'basic', label: '基本信息' },
              { key: 'lines', label: '发货/到货行信息', badge: dn.items?.length || 0 },
              { key: 'files', label: '随车单据与附件', badge: dn.attachments?.length || 0 },
            ]}
          />
          <div className="p-4">
            {detailTab === 'basic' && (
              <QqtFormGrid
                values={dn}
                onElsClick={ctx?.onElsClick}
                fields={[
                  { key: 'dn_no', label: '发货单号' },
                  { key: 'supplier_els', label: '供应商ELS账号', isEls: true },
                  { key: 'supplier_erp', label: '供应商ERP编码' },
                  { key: 'supplier_name', label: '供应商名称' },
                  { key: 'status', label: '单据状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'delivery_mode', label: '配送方式' },
                  { key: 'carrier', label: '承运商/车辆' },
                  { key: 'tracking_no', label: '运单号' },
                  { key: 'ship_date', label: '发货时间' },
                  { key: 'plan_arrival_date', label: '计划到货日期' },
                  { key: 'dockGate', label: '预约月台', value: dn.dockGate || 'A1栋1楼恒温仓2号卸货月台' },
                  { key: 'factory', label: '收货工厂' },
                  { key: 'storageLocation', label: '收货库位' },
                  { key: 'address', label: '收货地址', span: 2 },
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
                      <th>物料名称</th>
                      <th>生产批次(Lot)</th>
                      <th className="text-right">发货在途数量</th>
                      <th className="w-16 text-center">单位</th>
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
                        <td className="font-mono">{it.lot_no || '—'}</td>
                        <td className="text-right font-semibold">{Number(it.ship_qty || 0).toLocaleString()}</td>
                        <td className="text-center">{it.unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={dn.attachments || []}
                editable
                docNo={dn.dn_no}
                bizType="到货管理"
                defaultFileType="随车送货附件"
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
        <LogisticsTimelineModal open={Boolean(traceDn)} onClose={() => setTraceDn(null)} dn={traceDn} />
        <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
      </>
    );
  }

  const renderBookingTable = list => (
    <div className="qqt-table-wrap bg-white">
      <table className="qqt-table">
        <thead>
          <tr>
            <th>预约单号</th>
            <th>关联发货单</th>
            <th>供应商名称</th>
            <th>工厂/月台</th>
            <th>预约时段</th>
            <th>车牌/司机</th>
            <th className="text-right">托数</th>
            <th>审批状态</th>
            <th className="qqt-col-actions w-40 text-center">操作</th>
          </tr>
        </thead>
        <tbody>
          {list.map(bk => {
            const isPending = bk.status === '待审批';
            return (
              <tr key={bk.id}>
                <td className="font-mono font-semibold text-[var(--qqt-primary)]">{bk.bookingNo}</td>
                <td className="font-mono">{bk.dnNo || '—'}</td>
                <td>{bk.supplierName}</td>
                <td>{bk.dockNo}</td>
                <td className="font-mono">{bk.bookDate} {bk.timeSlot}</td>
                <td>{bk.plateNo} · {bk.driverName}</td>
                <td className="text-right">{bk.pallets}</td>
                <td><QqtStatusBadge value={bk.status} /></td>
                <td className="qqt-col-actions text-center">
                  <div className="qqt-row-actions">
                    <button
                      type="button"
                      disabled={!isPending}
                      onClick={() => setApproveBooking({ booking: bk, dockNo: bk.dockNo, remark: '月台已预留，准予按预约时段入园卸货' })}
                      className="qqt-link"
                    >
                      审批通过
                    </button>
                    <button
                      type="button"
                      disabled={!isPending}
                      onClick={() => openRejectBooking(bk)}
                      className="qqt-link !text-[#ff4d4f]"
                    >
                      驳回
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {list.length === 0 && <QqtEmpty text="暂无送货月台预约单" />}
    </div>
  );

  return (
    <>
      <StandardListPage
        tableCode="PurchaseArrivalHeadList"
        caption="到货管理（仅展示发货在途ASN单据）"
        rows={inTransitRows}
        statusTabs={undefined}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入单据描述或发货单号' },
          { key: 'delivery_mode', label: '配送方式', type: 'select', options: ['自送', '物流'] },
        ]}
        extraBanner={
          <div className="bg-[#fffbe6] border-b border-[#ffe58f]">
            <div className="px-3.5 py-2 flex items-center justify-between gap-2 flex-wrap text-[12.5px]">
              <button
                type="button"
                onClick={() => setBookingPanelOpen(v => !v)}
                className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 font-semibold text-[#ad6800]"
              >
                {bookingPanelOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <CalendarClock size={14} />
                <span>
                  待审批送货预约：{pendingBookings.length} 条（全部预约 {allBookings.length} 条）
                </span>
              </button>
              <div className="flex items-center gap-2">
                <QqtButton icon={CalendarClock} onClick={() => setBookingModalOpen(true)}>
                  全部预约审批 ({allBookings.length})
                </QqtButton>
              </div>
            </div>
            {bookingPanelOpen && (
              <div className="px-3.5 pb-3">
                {renderBookingTable(pendingBookings.length ? pendingBookings : allBookings)}
              </div>
            )}
          </div>
        }
        toolbarActions={({ selectedRows, clearSelection }) => [
          {
            label: '到货确认',
            tone: 'primary',
            icon: PackageCheck,
            onClick: () => {
              if (!selectedRows.length) {
                return ctx?.notify?.('请先勾选已抵达园区门岗的【发货在途】ASN单据！', 'warn');
              }
              setConfirmModalRows({ rows: selectedRows, clearSelection });
            },
          },
          {
            label: `送货预约审批${pendingBookings.length ? ` (${pendingBookings.length})` : ''}`,
            icon: CalendarClock,
            onClick: () => setBookingModalOpen(true),
          },
          {
            label: '批量打印',
            icon: Printer,
            onClick: () => {
              if (!selectedRows.length) return ctx?.notify?.('请先勾选需要打印的在途发货单', 'warn');
              setPrintDns(selectedRows);
            },
          },
        ]}
        columns={[
          { key: 'dn_no', title: '发货单号', width: 152, onClick: r => setDetailId(r.id) },
          { key: 'supplier_els', title: '供应商ELS账号', width: 120, isEls: true },
          { key: 'supplier_erp', title: '供应商ERP编码', width: 120 },
          { key: 'supplier_name', title: '供应商名称', width: 205 },
          { key: 'ship_date', title: '发货时间', width: 160 },
          { key: 'plan_arrival_date', title: '计划到货日期', width: 120 },
          { key: 'status', title: '单据状态', width: 108, render: v => <QqtStatusBadge value={v} /> },
          { key: 'delivery_mode', title: '配送方式', width: 92, align: 'center' },
          { key: 'carrier', title: '承运商/车辆', width: 185 },
          { key: 'tracking_no', title: '运单号', width: 145 },
          { key: 'factory', title: '收货工厂', width: 175 },
        ]}
        actionWidth={240}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          const isLogistics = row.delivery_mode === '物流';
          const canPlan = isLogistics && Boolean(row.plan_arrival_date);
          const canTrace = (row.traces?.length || 0) > 0;
          return [
            { label: '查看', onClick: () => setDetailId(row.id) },
            {
              label: '运输规划',
              disabled: !canPlan,
              reason: !canPlan ? '仅配送方式=物流且已维护计划到货日期可用' : undefined,
              onClick: () => setPlanDn(row),
            },
            {
              label: '物流信息',
              disabled: !canTrace,
              reason: !canTrace ? '暂无物流轨迹记录' : undefined,
              onClick: () => setTraceDn(row),
            },
            {
              label: '更多',
              items: [
                {
                  label: '到货确认',
                  onClick: () => setConfirmModalRows({ rows: [row], clearSelection: () => {} }),
                },
                { label: '打印箱唛样张', onClick: () => setPrintDns([row]) },
                { label: '审计日志', onClick: () => setLogDocNo(row.dn_no) },
                { label: '单据联查', onClick: () => ctx?.openDocTrace?.(row.dn_no) },
              ],
            },
          ];
        }}
      />

      <BatchAsnPrintModal open={Boolean(printDns)} onClose={() => setPrintDns(null)} dns={printDns || []} />
      <LogisticsTimelineModal open={Boolean(traceDn)} onClose={() => setTraceDn(null)} dn={traceDn} />
      <TransportPlanModal
        open={Boolean(planDn)}
        onClose={() => setPlanDn(null)}
        dn={planDn}
        onSave={patch => {
          commit(prev => {
            const target = prev.deliveryNotes.find(x => x.id === planDn.id);
            if (target) Object.assign(target, patch);
            return prev;
          });
          ctx?.notify?.(`已更新 ${planDn.dn_no} 的到货月台与运输预约规划`, 'success');
        }}
      />

      {/* 全部送货预约审批弹窗 */}
      {bookingModalOpen && (
        <QqtDialog
          open={bookingModalOpen}
          title={`送货月台预约审批台（待审批 ${pendingBookings.length} / 全部 ${allBookings.length}）`}
          width={980}
          onClose={() => setBookingModalOpen(false)}
          footer={<QqtButton tone="primary" onClick={() => setBookingModalOpen(false)}>关 闭</QqtButton>}
        >
          {renderBookingTable(allBookings)}
        </QqtDialog>
      )}

      {/* 审批通过并指派月台弹窗 */}
      {approveBooking && (
        <QqtDialog
          open={Boolean(approveBooking)}
          title={`审批通过送货预约 · ${approveBooking.booking.bookingNo}`}
          width={580}
          onClose={() => setApproveBooking(null)}
          footer={
            <>
              <QqtButton onClick={() => setApproveBooking(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                icon={CheckCircle2}
                onClick={() => {
                  const res = runAction(
                    dispatch,
                    {
                      type: 'DECIDE_DELIVERY_BOOKING',
                      id: approveBooking.booking.id,
                      accept: true,
                      dockNo: approveBooking.dockNo,
                      remark: approveBooking.remark,
                      actor,
                    },
                    ctx?.notify
                  );
                  if (res.ok) {
                    ctx?.notify?.(`预约单 ${approveBooking.booking.bookingNo} 已审批通过，已通知供应商按时段入园！`, 'success');
                    setApproveBooking(null);
                  }
                }}
              >
                确认通过预约
              </QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={{
              bookingNo: approveBooking.booking.bookingNo,
              supplierName: approveBooking.booking.supplierName,
              slot: `${approveBooking.booking.bookDate} ${approveBooking.booking.timeSlot}`,
              dockNo: approveBooking.dockNo,
              remark: approveBooking.remark,
            }}
            onChange={(k, v) => setApproveBooking(old => ({ ...old, [k]: v }))}
            fields={[
              { key: 'bookingNo', label: '预约单号', readOnly: true },
              { key: 'supplierName', label: '供应商名称', readOnly: true, span: 2 },
              { key: 'slot', label: '预约到厂时段', readOnly: true },
              {
                key: 'dockNo',
                label: '核准卸货月台',
                required: true,
                span: 2,
                type: 'select',
                options: [
                  'A1栋-1号恒温仓卸货月台',
                  'A1栋-2号防静电卸货月台',
                  'C栋锂电芯防爆专库独立月台',
                  'B2栋包材立体仓3号高台',
                  '光明二厂B栋1楼收货月台',
                ],
              },
              { key: 'remark', label: '门岗放行备注', span: 3, type: 'textarea' },
            ]}
          />
        </QqtDialog>
      )}

      {confirmModalRows && (
        <QqtDialog
          open={Boolean(confirmModalRows)}
          title="园区门岗/收货台到货确认"
          width={560}
          onClose={() => setConfirmModalRows(null)}
          footer={
            <>
              <QqtButton onClick={() => setConfirmModalRows(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  const ids = confirmModalRows.rows.map(r => r.id);
                  const res = runAction(dispatch, { type: 'CONFIRM_ARRIVAL', ids, actor }, ctx?.notify);
                  if (res.ok) {
                    confirmModalRows.clearSelection?.();
                    setConfirmModalRows(null);
                    ctx?.notify?.(`已完成 ${ids.length} 张发货单到场签到，单据流转为【已到货】！`, 'success');
                  }
                }}
              >
                确认已到货
              </QqtButton>
            </>
          }
        >
          <div className="space-y-2.5 text-[13px]">
            <p className="m-0 text-[#262626]">
              即将对以下 <strong>{confirmModalRows.rows.length}</strong> 张在途ASN送货单登记实际到场时间（<code>{NOW_STR()}</code>），确认后单据将从【到货管理】移入【收货管理（已到货）】：
            </p>
            <ul className="bg-[#fafafa] border border-[#e8e8e8] rounded p-3 m-0 list-disc pl-6 space-y-1 text-[12.5px]">
              {confirmModalRows.rows.map(r => (
                <li key={r.id}>
                  <span className="font-mono font-semibold text-[var(--qqt-primary)]">{r.dn_no}</span> — {r.supplier_name}（{r.delivery_mode}：{r.carrier}）
                </li>
              ))}
            </ul>
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
      <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
    </>
  );
}
