import { useState } from 'react';
import {
  Download, GitBranch, History, PackageCheck, Printer, Upload,
} from 'lucide-react';
import { QqtSwitch } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { getActor, TODAY, useSrmStore } from '../../store/srmStore';
import {
  BatchAsnPrintModal, ErpSyncDialog, getDocLogs,
  LogisticsTimelineModal, runAction,
} from './LogisticsModals';

export function ReceivingManagePage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  // execState: null | { mode: 'view'|'receive', id: string }
  const [execState, setExecState] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.deliveryNotes.find(d => d.id === ctx.docId || d.dn_no === ctx.docId);
    return hit ? { mode: 'view', id: hit.id } : null;
  });

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.deliveryNotes,
    (d, id) => d.id === id || d.dn_no === id,
    hit => setExecState({ mode: 'view', id: hit.id }),
    () => setExecState(null)
  );

  const [detailTab, setDetailTab] = useState('lines');
  const [multiReceive, setMultiReceive] = useState(false);
  const [recvDate, setRecvDate] = useState(TODAY);
  const [recvNote, setRecvNote] = useState('');
  const [quantities, setQuantities] = useState({});
  const [traceDn, setTraceDn] = useState(null);
  const [printDns, setPrintDns] = useState(null);
  const [erpModal, setErpModal] = useState(null); // { mode: 'push'|'pull', selectedIds }
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [logDocNo, setLogDocNo] = useState(null);

  const openReceivePage = row => {
    const initQty = {};
    (row.items || []).forEach(it => {
      initQty[it.line_no] = Math.max(0, (Number(it.ship_qty) || 0) - (Number(it.received_qty) || 0));
    });
    setQuantities(initQty);
    // 严格修复：仅「部分收货」状态默认开启多次分批收货，「已到货/在途」默认整单收货
    setMultiReceive(row.status === '部分收货');
    setRecvDate(TODAY);
    setRecvNote('');
    setDetailTab('lines');
    setExecState({ mode: 'receive', id: row.id });
  };

  if (execState) {
    const dn = state.deliveryNotes.find(d => d.id === execState.id);
    if (!dn) {
      return null;
    }
    const isRecvMode = execState.mode === 'receive' && !['全部收货', '已关闭', '已作废'].includes(dn.status);

    const submitReceiving = () => {
      const hasAny = (dn.items || []).some(it => Number(quantities[it.line_no]) > 0);
      if (!hasAny) {
        return ctx?.notify?.('请至少输入一行大于 0 的本次收货数量！', 'warn');
      }
      for (const it of dn.items || []) {
        const rem = Math.max(0, (Number(it.ship_qty) || 0) - (Number(it.received_qty) || 0));
        const q = Number(quantities[it.line_no]) || 0;
        if (q > rem) {
          return ctx?.notify?.(`第 ${it.line_no} 行本次收货数量(${q})不能大于剩余待收数量(${rem})！`, 'warn');
        }
      }
      const res = runAction(
        dispatch,
        {
          type: 'RECEIVE_ASN',
          dnId: dn.id,
          quantities,
          recvDate: recvDate || TODAY,
          recvNote: recvNote.trim(),
          actor,
        },
        ctx?.notify
      );
      if (!res.ok) return;
      const createdVn = res.data;
      if (createdVn?.status === '质检中') {
        ctx?.notify?.(
          `收货成功！已生成 101/+ 物料凭证 ${createdVn.voucherNo}（状态：质检中，过账日 ${recvDate}），并自动下推生成 CK 来料检测单！`,
          'success'
        );
      } else {
        ctx?.notify?.(`收货过账成功！已生成 101/+ 正常物料凭证 ${createdVn?.voucherNo || ''}（过账日 ${recvDate}）`, 'success');
      }
      setExecState({ mode: 'view', id: dn.id });
    };

    return (
      <>
        <QqtDetailShell
          title={isRecvMode ? `ASN收货过账执行 · ${dn.dn_no}` : `收货单详情 · ${dn.dn_no}`}
          subtitle={`仓库：${dn.storageLocation || 'K01_塘厦电子元器件恒温中心仓'} · ERP：${dn.erpSync || '待推送ERP'}`}
          status={dn.status}
          copyValue={dn.dn_no}
          onBack={clearRouteDoc}
          actions={[
            isRecvMode && { label: '收货过账', tone: 'primary', icon: PackageCheck, onClick: submitReceiving },
            !isRecvMode && !['全部收货', '已关闭', '已作废'].includes(dn.status) && {
              label: '进入收货',
              tone: 'primary',
              icon: PackageCheck,
              onClick: () => openReceivePage(dn),
            },
            { label: '打印送货单', tone: 'default', icon: Printer, onClick: () => setPrintDns([dn]) },
            { label: '审计日志', tone: 'default', icon: History, onClick: () => setLogDocNo(dn.dn_no) },
            { label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(dn.dn_no) },
          ]}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'basic', label: '基本信息' },
              { key: 'lines', label: '收货行信息', badge: dn.items?.length || 0 },
              { key: 'files', label: '收货附件与影像', badge: dn.attachments?.length || 0 },
            ]}
          />
          <div className="p-4">
            {isRecvMode && (
              <div className="mb-3 px-3.5 py-2.5 bg-[#e6f7ff] border border-[#91d5ff] rounded-[2px] flex items-center justify-between flex-wrap gap-3 text-[12.5px]">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-semibold text-[#0958d9]">是否多次收货（分批清点开关）：</span>
                  <QqtSwitch
                    label="是否多次收货"
                    checked={multiReceive}
                    onChange={val => {
                      setMultiReceive(val);
                      if (!val) {
                        const full = {};
                        (dn.items || []).forEach(it => {
                          full[it.line_no] = Math.max(0, (Number(it.ship_qty) || 0) - (Number(it.received_qty) || 0));
                        });
                        setQuantities(full);
                      }
                    }}
                  />
                  <span className="text-[#595959]">
                    {multiReceive ? '已开启：可修改【本次收货数量】分批过账' : '已关闭：按剩余待收数一次性整单全收'}
                  </span>
                </div>
                <span className="text-[#0958d9]">提交后自动生成 SAP 101/+ 物料凭证 VN；需检物料自动置为【质检中】并下推 IQC 来料检测单 CK</span>
              </div>
            )}

            {detailTab === 'basic' && (
              <QqtFormGrid
                editable={isRecvMode}
                values={{
                  ...dn,
                  multiReceive,
                  recvDate,
                  recvNote,
                }}
                onElsClick={ctx?.onElsClick}
                onChange={(k, v) => {
                  if (k === 'multiReceive') {
                    const flag = Boolean(v);
                    setMultiReceive(flag);
                    if (!flag) {
                      const full = {};
                      (dn.items || []).forEach(it => {
                        full[it.line_no] = Math.max(0, (Number(it.ship_qty) || 0) - (Number(it.received_qty) || 0));
                      });
                      setQuantities(full);
                    }
                  }
                  if (k === 'recvDate') setRecvDate(v);
                  if (k === 'recvNote') setRecvNote(v);
                }}
                fields={[
                  { key: 'dn_no', label: '发货单号', readOnly: true },
                  { key: 'status', label: '单据状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'multiReceive', label: '是否多次收货', type: 'switch' },
                  { key: 'supplier_els', label: '供应商ELS账号', readOnly: true, isEls: true },
                  { key: 'supplier_name', label: '供应商名称', readOnly: true },
                  { key: 'delivery_mode', label: '配送方式', readOnly: true },
                  { key: 'recvDate', label: '收货过账日期', required: true, type: 'date' },
                  { key: 'factory', label: '收货工厂', readOnly: true },
                  { key: 'storageLocation', label: '库存地点', readOnly: true },
                  { key: 'erpSync', label: 'ERP同步状态', readOnly: true, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
                  { key: 'erpMsg', label: 'SAP过账凭证号', readOnly: true },
                  { key: 'actualArrivalTime', label: '实际到场时间', readOnly: true },
                  { key: 'recvNote', label: '收货清点备注', span: 3, placeholder: '外箱完好、防潮铝箔袋湿度指示卡正常...' },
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
                      <th>IQC质检策略</th>
                      <th className="w-16 text-center">单位</th>
                      <th className="text-right">发货数量</th>
                      <th className="text-right">已收货数量</th>
                      <th className="text-right">剩余待收</th>
                      {isRecvMode && <th className="text-right is-editable-col">*本次收货数量</th>}
                      <th>生产批次(Lot)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(dn.items || []).map((it, idx) => {
                      const mat = state.materials.find(m => m.code === it.material_code);
                      const needIqc = mat && !mat.inspectMode.includes('免检');
                      const rem = Math.max(0, (Number(it.ship_qty) || 0) - (Number(it.received_qty) || 0));
                      return (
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
                          <td>
                            <QqtStatusBadge value={mat?.inspectMode || '免检入库'} tone={needIqc ? 'warning' : 'success'} />
                          </td>
                          <td className="text-center">{it.unit}</td>
                          <td className="text-right">{Number(it.ship_qty || 0).toLocaleString()}</td>
                          <td className="text-right text-[#389e0d]">{Number(it.received_qty || 0).toLocaleString()}</td>
                          <td className="text-right font-semibold text-[#0958d9]">{rem.toLocaleString()}</td>
                          {isRecvMode && (
                            <td className="text-right is-editable-col">
                              <input
                                type="number"
                                min={0}
                                max={rem}
                                disabled={!multiReceive}
                                value={quantities[it.line_no] ?? rem}
                                onChange={e => {
                                  const v = Math.max(0, Number(e.target.value) || 0);
                                  setQuantities(old => ({ ...old, [it.line_no]: v }));
                                }}
                                className="qqt-input w-28 h-7 text-right bg-white font-semibold"
                              />
                            </td>
                          )}
                          <td className="font-mono">{it.lot_no || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={dn.attachments || []}
                editable
                docNo={dn.dn_no}
                bizType="收货管理"
                defaultFileType="收货单据与影像"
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
        <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchaseDeliveryHeadList"
        caption="收货管理"
        rows={state.deliveryNotes}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '发货在途', label: '发货在途' },
          { key: '已到货', label: '已到货' },
          { key: '部分收货', label: '部分收货' },
          { key: '全部收货', label: '全部收货' },
          { key: '已关闭', label: '已关闭' },
          { key: '已作废', label: '已作废' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入单据描述或发货单号' },
          { key: 'delivery_mode', label: '配送方式', type: 'select', options: ['自送', '物流'] },
          { key: 'erpSync', label: 'ERP同步状态', type: 'select', options: ['待推送ERP', '同步成功'] },
        ]}
        toolbarActions={({ selectedRows, clearSelection }) => [
          {
            label: '获取ERP数据',
            icon: Download,
            onClick: () => setErpModal({ mode: 'pull', selectedIds: selectedRows.map(r => r.id), clearSelection }),
          },
          {
            label: '推送到ERP',
            tone: 'primary',
            icon: Upload,
            onClick: () => setErpModal({ mode: 'push', selectedIds: selectedRows.map(r => r.id), clearSelection }),
          },
          {
            label: '批量打印',
            icon: Printer,
            onClick: () => {
              if (!selectedRows.length) return ctx?.notify?.('请先勾选需要打印的收货单据', 'warn');
              setPrintDns(selectedRows);
            },
          },
        ]}
        columns={[
          { key: 'dn_no', title: '发货单号', width: 152, onClick: r => setExecState({ mode: 'view', id: r.id }) },
          { key: 'supplier_els', title: '供应商ELS账号', width: 120, isEls: true },
          { key: 'supplier_erp', title: '供应商ERP编码', width: 120 },
          { key: 'supplier_name', title: '供应商名称', width: 205 },
          { key: 'status', title: '单据状态', width: 108, render: v => <QqtStatusBadge value={v} /> },
          { key: 'erpSync', title: 'ERP同步', width: 104, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
          { key: 'ship_date', title: '发货时间', width: 158 },
          { key: 'plan_arrival_date', title: '计划到货日期', width: 118 },
          { key: 'delivery_mode', title: '配送方式', width: 92, align: 'center' },
          { key: 'storageLocation', title: '收货库位', width: 192 },
        ]}
        actionWidth={228}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          const disableReceive = ['全部收货', '已关闭', '已作废'].includes(row.status);
          const hasTrace = (row.traces?.length || 0) > 0;
          const canClose = ['已到货', '部分收货'].includes(row.status);
          return [
            { label: '查看', onClick: () => setExecState({ mode: 'view', id: row.id }) },
            {
              label: '收货',
              disabled: disableReceive,
              reason: disableReceive ? `单据处于【${row.status}】，不可继续收货` : undefined,
              onClick: () => openReceivePage(row),
            },
            {
              label: '物流信息',
              disabled: !hasTrace,
              reason: !hasTrace ? '无物流轨迹记录' : undefined,
              onClick: () => setTraceDn(row),
            },
            {
              label: '更多',
              items: [
                {
                  label: '关闭尾数',
                  disabled: !canClose,
                  onClick: () =>
                    setConfirmDlg({
                      title: `关闭收货单尾数 · ${row.dn_no}`,
                      message: `确定关闭发货单 ${row.dn_no} 未收尾数？`,
                      tone: 'warning',
                      onConfirm: () => {
                        commit(prev => {
                          const d = prev.deliveryNotes.find(x => x.id === row.id);
                          if (d) d.status = '已关闭';
                          return prev;
                        });
                        ctx?.notify?.(`单据 ${row.dn_no} 已执行尾数关闭`, 'success');
                      },
                    }),
                },
                { label: '打印送货单', onClick: () => setPrintDns([row]) },
                { label: '审计日志', onClick: () => setLogDocNo(row.dn_no) },
                { label: '单据联查', onClick: () => ctx?.openDocTrace?.(row.dn_no) },
              ],
            },
          ];
        }}
      />

      <BatchAsnPrintModal open={Boolean(printDns)} onClose={() => setPrintDns(null)} dns={printDns || []} />
      <LogisticsTimelineModal open={Boolean(traceDn)} onClose={() => setTraceDn(null)} dn={traceDn} />
      <ErpSyncDialog
        open={Boolean(erpModal)}
        onClose={() => setErpModal(null)}
        mode={erpModal?.mode || 'push'}
        title={erpModal?.mode === 'pull' ? '从 SAP S/4HANA 拉取收货过账状态' : '推送收货过账单据至 SAP MIGO'}
        collection="deliveryNotes"
        prefix="SAP_MIGO"
        rows={state.deliveryNotes}
        initialSelectedIds={erpModal?.selectedIds || []}
        actor={actor}
        notify={ctx?.notify}
        onDone={() => erpModal?.clearSelection?.()}
      />
      <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
      <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
    </>
  );
}
