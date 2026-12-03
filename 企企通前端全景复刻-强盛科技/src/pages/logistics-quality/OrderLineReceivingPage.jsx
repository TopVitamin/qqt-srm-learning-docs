import { useMemo, useState } from 'react';
import { GitBranch, History, PackageCheck, ShieldAlert } from 'lucide-react';
import { QqtDetailShell, QqtFormGrid } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { getActor, selectOrgOptions, TODAY, useSrmStore } from '../../store/srmStore';
import { getDocLogs, runAction } from './LogisticsModals';

export function OrderLineReceivingPage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  const locationOptions = useMemo(() => {
    const opts = selectOrgOptions(state, '库存地点').map(o => o.value);
    return opts.length ? opts : ['K01_塘厦电子元器件恒温中心仓', 'K02_塘厦锂电芯防爆专库', 'CK_FG_成品与彩盒包材立体仓'];
  }, [state]);

  const directLines = useMemo(() => {
    const out = [];
    for (const po of state.purchaseOrders) {
      for (const line of po.items || []) {
        if (line.deliveryArrangement === '订单行') {
          const orderQty = Number(line.orderQty) || 0;
          const receivedQty = Number(line.receivedQty) || 0;
          const mat = state.materials.find(m => m.code === line.materialCode);
          out.push({
            id: `${po.id}-${line.lineNo}`,
            poId: po.id,
            poNo: po.poNo,
            lineNo: line.lineNo,
            supplierEls: po.supplierEls,
            supplierName: po.supplierName,
            lineStatus: line.lineStatus || po.orderStatus,
            publishStatus: line.publishStatus || po.publishStatus,
            factory: line.factory,
            storageLocation: line.storageLocation,
            materialCode: line.materialCode,
            materialName: line.materialName,
            materialSpec: line.materialSpec,
            inspectMode: mat?.inspectMode || '免检入库',
            needIqc: Boolean(mat && !mat.inspectMode.includes('免检')),
            unit: line.unit,
            priceGross: line.priceGross,
            reqDate: line.reqDate,
            orderQty,
            receivedQty,
            undeliveredQty: Math.max(0, orderQty - receivedQty),
          });
        }
      }
    }
    return out;
  }, [state.purchaseOrders, state.materials]);

  // activeView: null | { mode: 'view'|'receive', rowId: string }
  const [activeView, setActiveView] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = directLines.find(r => r.id === ctx.docId || r.poNo === ctx.docId);
    return hit ? { mode: 'view', rowId: hit.id } : null;
  });

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    directLines,
    (r, id) => r.id === id || r.poNo === id,
    hit => setActiveView({ mode: 'view', rowId: hit.id }),
    () => setActiveView(null)
  );

  const [recvQty, setRecvQty] = useState(0);
  const [recvDate, setRecvDate] = useState(TODAY);
  const [recvLoc, setRecvLoc] = useState('');
  const [recvRemark, setRecvRemark] = useState('订单行免ASN直收点收无误');
  const [recordModalRow, setRecordModalRow] = useState(null);

  const openDirectReceive = row => {
    setRecvQty(row.undeliveredQty);
    setRecvDate(TODAY);
    setRecvLoc(row.storageLocation || locationOptions[0]);
    setRecvRemark('订单行免ASN直收点收无误');
    setActiveView({ mode: 'receive', rowId: row.id });
  };

  const buildRowLogs = row => {
    if (!row) return [];
    const voucherLogs = state.vouchers
      .filter(v => v.poNo === row.poNo && Number(v.poLineNo) === Number(row.lineNo))
      .map(v => ({
        action: `${v.moveDesc}(${v.moveCode}/${v.direction})`,
        detail: `凭证 ${v.voucherNo} · 数量 ${v.qty} ${v.unit} · 含税 ¥${Number(v.amountGross || 0).toFixed(2)} · 状态：${v.status}${v.remark ? `（${v.remark}）` : ''}`,
        actor: v.sourceType || '仓库过账',
        time: v.voucherDate,
      }));
    return [...voucherLogs, ...getDocLogs(state, row.poNo)];
  };

  if (activeView) {
    const row = directLines.find(r => r.id === activeView.rowId);
    if (!row) {
      return null;
    }
    const isRecv = activeView.mode === 'receive' && row.lineStatus === '已确认' && row.undeliveredQty > 0;

    return (
      <>
        <QqtDetailShell
          title={isRecv ? `订单行免ASN直收 · ${row.poNo} 第${row.lineNo}行` : `订单行直收详情 · ${row.poNo} 第${row.lineNo}行`}
          subtitle={`物料：${row.materialCode} ${row.materialName} · 送货安排：订单行`}
          status={row.lineStatus}
          copyValue={row.poNo}
          onBack={clearRouteDoc}
          actions={[
            isRecv && {
              label: '发布并生成收货凭证',
              tone: 'primary',
              icon: PackageCheck,
              onClick: () => {
                const q = Number(recvQty) || 0;
                if (q <= 0 || q > row.undeliveredQty) {
                  return ctx?.notify?.(`本次直收数量须在 1 ~ ${row.undeliveredQty} 之间！`, 'warn');
                }
                const res = runAction(
                  dispatch,
                  {
                    type: 'RECEIVE_ORDER_LINE_DIRECT',
                    poId: row.poId,
                    lineNo: row.lineNo,
                    qty: q,
                    recvDate: recvDate || TODAY,
                    recvLoc: recvLoc || row.storageLocation,
                    recvRemark: recvRemark.trim(),
                    actor,
                  },
                  ctx?.notify
                );
                if (!res.ok) return;
                const vn = res.data;
                if (vn?.status === '质检中') {
                  ctx?.notify?.(
                    `订单行直收成功！生成 101/+ 凭证 ${vn.voucherNo}（状态：质检中），该物料已自动触发 IQC 来料待检单，请前往【来料检测】录入判定！`,
                    'success'
                  );
                } else {
                  ctx?.notify?.(
                    `订单行免ASN直收成功！已生成 101/+ 正常物料凭证 ${vn?.voucherNo || ''}（入库仓：${recvLoc}）`,
                    'success'
                  );
                }
                clearRouteDoc();
              },
            },
            !isRecv && row.lineStatus === '已确认' && row.undeliveredQty > 0 && {
              label: '执行直收',
              tone: 'primary',
              icon: PackageCheck,
              onClick: () => openDirectReceive(row),
            },
            { label: '过账记录', tone: 'default', icon: History, onClick: () => setRecordModalRow(row) },
            { label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(row.poNo) },
          ]}
        >
          <div className="p-4 space-y-4">
            <div
              className={`px-3.5 py-2.5 rounded-[2px] border text-[12.5px] flex items-start gap-2 ${
                row.needIqc
                  ? 'bg-[#fff7e6] border-[#ffd591] text-[#ad4e00]'
                  : 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]'
              }`}
            >
              {row.needIqc && <ShieldAlert size={15} className="shrink-0 mt-0.5 text-[#fa8c16]" />}
              <div>
                <strong>免ASN直收轨道说明：</strong>当前订单行【送货安排 = 订单行】，无需供方创建 DN 送货单，仓库核对实物后可直接过账生成 <code>101/+</code> 收货凭证。
                {row.needIqc ? (
                  <span className="ml-1 font-semibold">
                    注意：该物料质检策略为【{row.inspectMode}】，直收提交后生成的物料凭证将自动进入【质检中】并触发 IQC 来料待检单（CK）！
                  </span>
                ) : (
                  <span className="ml-1">该物料为免检入库策略，直收后凭证直接为【正常】可对账状态。</span>
                )}
              </div>
            </div>

            <QqtFormGrid
              editable={isRecv}
              values={{
                ...row,
                recvQty,
                recvDate,
                recvLoc,
                recvRemark,
              }}
              onElsClick={ctx?.onElsClick}
              onChange={(k, v) => {
                if (k === 'recvQty') setRecvQty(v);
                if (k === 'recvDate') setRecvDate(v);
                if (k === 'recvLoc') setRecvLoc(v);
                if (k === 'recvRemark') setRecvRemark(v);
              }}
              fields={[
                { key: 'poNo', label: '采购订单号', readOnly: true, onClick: () => ctx?.navigate?.('purchaseOrders', row.poNo) },
                { key: 'lineNo', label: '订单行号', readOnly: true },
                { key: 'lineStatus', label: '订单行状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                { key: 'supplierEls', label: '供应商ELS账号', readOnly: true, isEls: true },
                { key: 'supplierName', label: '供应商名称', readOnly: true },
                { key: 'factory', label: '收货工厂', readOnly: true },
                { key: 'materialCode', label: '物料编码', readOnly: true, onClick: () => ctx?.navigate?.('materials', row.materialCode) },
                { key: 'materialName', label: '物料描述', readOnly: true },
                { key: 'inspectMode', label: 'IQC质检策略', readOnly: true, render: v => <QqtStatusBadge value={v} tone={row.needIqc ? 'warning' : 'success'} /> },
                { key: 'orderQty', label: '订单数量', readOnly: true },
                { key: 'receivedQty', label: '累计已收数量', readOnly: true },
                { key: 'undeliveredQty', label: '未交货可收数量', readOnly: true },
                { key: 'recvQty', label: '本次收货数量', required: true, type: 'number' },
                { key: 'recvDate', label: '本次收货日期', required: true, type: 'date' },
                { key: 'recvLoc', label: '收货库存地点', required: true, type: 'select', options: locationOptions },
                { key: 'recvRemark', label: '直收点收备注', span: 3 },
              ]}
            />
          </div>
        </QqtDetailShell>

        <QqtAuditLogModal
          open={Boolean(recordModalRow)}
          onClose={() => setRecordModalRow(null)}
          title="订单行直收过账记录"
          docNo={recordModalRow ? `${recordModalRow.poNo} #${recordModalRow.lineNo}` : ''}
          logs={buildRowLogs(recordModalRow)}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchaseOrderDeliveryHeadList"
        caption="订单行收货（免ASN直收轨道）"
        rows={directLines}
        statusField="lineStatus"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '未确认', label: '未确认', match: r => ['新建', '未确认'].includes(r.lineStatus) },
          { key: '供应商已拒绝', label: '供应商已拒绝' },
          { key: '待采购确认', label: '待采购确认' },
          { key: '待供应商确认', label: '待供应商确认' },
          { key: '已确认', label: '已确认' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入供应商账号/订单号/物料名称' },
        ]}
        toolbarActions={[]}
        includeColumnBtn
        columns={[
          { key: 'supplierEls', title: '供应商ELS账号', width: 120, isEls: true },
          { key: 'poNo', title: '订单号', width: 148, onClick: r => ctx?.navigate?.('purchaseOrders', r.poId) },
          { key: 'lineNo', title: '订单行号', width: 82, align: 'center' },
          { key: 'lineStatus', title: '行状态', width: 112, render: v => <QqtStatusBadge value={v} /> },
          { key: 'publishStatus', title: '发送状态', width: 102, render: v => <QqtStatusBadge value={v} /> },
          { key: 'materialCode', title: '物料编码', width: 132, onClick: r => ctx?.navigate?.('materials', r.materialCode) },
          { key: 'materialName', title: '物料描述', width: 185 },
          { key: 'inspectMode', title: '质检策略', width: 165, render: (v, r) => <QqtStatusBadge value={v} tone={r.needIqc ? 'warning' : 'success'} /> },
          { key: 'orderQty', title: '订单数量', width: 98, type: 'number' },
          { key: 'receivedQty', title: '已收货数量', width: 102, type: 'number' },
          { key: 'undeliveredQty', title: '未交货数量', width: 102, type: 'number' },
          { key: 'unit', title: '单位', width: 66, align: 'center' },
          { key: 'reqDate', title: '要求交期', width: 110 },
          { key: 'factory', title: '工厂代码', width: 175 },
          { key: 'storageLocation', title: '库存地点', width: 190 },
          { key: 'materialSpec', title: '物料规格', width: 170 },
        ]}
        actionWidth={178}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          const canRecv = row.lineStatus === '已确认' && row.receivedQty < row.orderQty;
          return [
            { label: '查看', onClick: () => setActiveView({ mode: 'view', rowId: row.id }) },
            {
              label: '收货',
              disabled: !canRecv,
              reason: !canRecv ? '仅【已确认】且未全部收满的订单行可直收' : undefined,
              onClick: () => openDirectReceive(row),
            },
            { label: '记录', onClick: () => setRecordModalRow(row) },
          ];
        }}
      />

      <QqtAuditLogModal
        open={Boolean(recordModalRow)}
        onClose={() => setRecordModalRow(null)}
        title="订单行直收过账记录"
        docNo={recordModalRow ? `${recordModalRow.poNo} #${recordModalRow.lineNo}` : ''}
        logs={buildRowLogs(recordModalRow)}
      />
    </>
  );
}
