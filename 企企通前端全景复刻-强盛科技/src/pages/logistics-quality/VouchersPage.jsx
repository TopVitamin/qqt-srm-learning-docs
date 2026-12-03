import { useMemo, useState } from 'react';
import {
  CheckCircle2, Download, GitBranch, History, RotateCcw, Upload,
} from 'lucide-react';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { fmtNum, QqtDirectionBadge, QqtStatusBadge } from '../../components/StatusBadge';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { getActor, resolveSupplier, useSrmStore } from '../../store/srmStore';
import { ErpSyncDialog, getDocLogs, runAction } from './LogisticsModals';

const REVERSIBLE_CODES = new Set(['101', '122', '161']);
const REVERSIBLE_DESCS = new Set(['收货', '退货', '退货单收货']);

function getReverseMeta(row) {
  const code = String(row?.moveCode || '');
  const map = {
    '101': { targetCode: '102', targetDesc: '冲销收货', targetDir: '-' },
    '122': { targetCode: '123', targetDesc: '冲销退货', targetDir: '+' },
    '161': { targetCode: '162', targetDesc: '冲销退货单收货', targetDir: '+' },
  };
  return map[code] || map['101'];
}

function calcReversibleQty(row) {
  if (!row) return 0;
  const absTotal = Math.abs(Number(row.qty) || 0);
  const alreadyRev = Number(row.reversedQty) || 0;
  return Math.max(0, absTotal - alreadyRev);
}

function canReverseVoucher(row) {
  if (!row) return false;
  const allowedType = REVERSIBLE_CODES.has(String(row.moveCode)) || REVERSIBLE_DESCS.has(row.moveDesc);
  return row.status === '正常' && row.reconFlag !== '已对账' && allowedType && calcReversibleQty(row) > 0;
}

export function VouchersPage({ ctx }) {
  const { state, dispatch } = useSrmStore();
  const isSupplier = ctx?.role === 'supplier';
  const currentSupplier = resolveSupplier(ctx, state.suppliers);
  const supEls = currentSupplier?.elsAccount || '31015852';
  const actor = getActor(ctx);

  const visibleRows = useMemo(() => {
    if (isSupplier) return state.vouchers.filter(v => v.supplierEls === supEls);
    return state.vouchers;
  }, [state.vouchers, isSupplier, supEls]);

  const [detailId, setDetailId] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.vouchers.find(v => v.id === ctx.docId || v.voucherNo === ctx.docId);
    return hit ? hit.id : null;
  });

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.vouchers,
    (v, id) => v.id === id || v.voucherNo === id,
    hit => setDetailId(hit.id),
    () => setDetailId(null)
  );

  const [reverseModal, setReverseModal] = useState(null); // { row }
  const [returnTplModal, setReturnTplModal] = useState(null); // { rows, templateName, returnMode, planArrivalDate, reason, clearSelection }
  const [greenBanner, setGreenBanner] = useState('');
  const [recordRow, setRecordRow] = useState(null);
  const [erpModal, setErpModal] = useState(null);

  // 修复供方跨端跳转 Bug：DN... 供方跳 shipments，采购方跳 receivingManage；TH... 跳 returnManage
  const navigateRefDoc = refDocNo => {
    if (!refDocNo) return;
    if (String(refDocNo).startsWith('TH')) {
      ctx?.navigate?.('returnManage', refDocNo);
    } else {
      ctx?.navigate?.(isSupplier ? 'shipments' : 'receivingManage', refDocNo);
    }
  };

  const buildVoucherLogs = row => {
    if (!row) return [];
    const base = [
      {
        action: `SAP ${row.moveCode} (${row.moveDesc})`,
        detail: `数量 ${row.qty} ${row.unit} · 累计已冲销 ${row.reversedQty || 0} · 状态：${row.status} · 对账：${row.reconFlag}`,
        actor: row.sourceType || '系统过账',
        time: row.voucherDate,
      },
      ...state.incomingChecks
        .filter(c => c.voucherNo === row.voucherNo)
        .map(c => ({
          action: '关联IQC来料检测',
          detail: `${c.checkNo} · 检验状态：${c.status} · 结论：${c.decision} (${c.result})`,
          actor: c.owner,
          time: c.checkDate,
        })),
    ];
    return [...getDocLogs(state, row.voucherNo), ...base];
  };

  if (detailId) {
    const vn = state.vouchers.find(v => v.id === detailId);
    if (!vn) {
      return null;
    }
    const canRev = !isSupplier && canReverseVoucher(vn);
    const revMeta = getReverseMeta(vn);
    const remainRev = calcReversibleQty(vn);

    return (
      <>
        <QqtDetailShell
          title={`物料凭证详情 · ${vn.voucherNo}`}
          subtitle={`SAP移动类型：${vn.moveCode} (${vn.moveDesc} / ${vn.direction}) · 可冲销余量：${remainRev}`}
          status={vn.status}
          copyValue={vn.voucherNo}
          onBack={clearRouteDoc}
          actions={[
            canRev && {
              label: `冲销凭证(${revMeta.targetCode}/${revMeta.targetDir})`,
              tone: 'primary',
              icon: RotateCcw,
              onClick: () => setReverseModal({ row: vn }),
            },
            { label: '审计日志', tone: 'default', icon: History, onClick: () => setRecordRow(vn) },
            { label: '单据联查', tone: canRev ? 'default' : 'primary', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(vn.voucherNo) },
          ]}
        >
          <div className="p-4 space-y-4">
            <QqtFormGrid
              values={vn}
              onElsClick={ctx?.onElsClick}
              fields={[
                { key: 'voucherNo', label: '凭证单号' },
                { key: 'lineNo', label: '凭证行号' },
                { key: 'status', label: '凭证状态', render: v => <QqtStatusBadge value={v} /> },
                {
                  key: 'refDocNo',
                  label: '关联收/退货单号',
                  onClick: vn.refDocNo ? () => navigateRefDoc(vn.refDocNo) : undefined,
                },
                { key: 'poNo', label: '关联采购订单', onClick: vn.poNo ? () => ctx?.navigate?.('purchaseOrders', vn.poNo) : undefined },
                { key: 'reconFlag', label: '财务对账标识', render: v => <QqtStatusBadge value={v} /> },
                { key: 'supplierEls', label: '供应商ELS账号', isEls: true },
                { key: 'supplierErp', label: '供应商ERP编码' },
                { key: 'supplierName', label: '供应商名称' },
                { key: 'moveDesc', label: '移动类型描述' },
                { key: 'moveCode', label: 'SAP移动类型' },
                { key: 'direction', label: '借贷方向', render: v => <QqtDirectionBadge dir={v} /> },
                { key: 'voucherDate', label: '过账凭证日期' },
                { key: 'factory', label: '工厂' },
                { key: 'purchaseOrg', label: '采购组织' },
                { key: 'erpSync', label: 'ERP同步状态', render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
                { key: 'erpMsg', label: 'SAP过账回执' },
                { key: 'sourceType', label: '凭证来源' },
                ...(vn.remark ? [{ key: 'remark', label: '过账/冲销说明', span: 3 }] : []),
              ]}
            />
            <div className="font-semibold text-[13px]">物料过账行金额明细</div>
            <div className="qqt-table-wrap">
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th className="w-14 text-center">行号</th>
                    <th>物料编码</th>
                    <th>物料名称</th>
                    <th className="w-20 text-center">移动类型</th>
                    <th className="w-20 text-center">借贷方向</th>
                    <th className="text-right">凭证数量</th>
                    <th className="text-right">累计已冲销</th>
                    <th className="w-16 text-center">单位</th>
                    <th className="text-right">含税单价(¥)</th>
                    <th className="text-right">含税金额(¥)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="text-center">{vn.lineNo}</td>
                    <td className="font-mono">{vn.materialCode}</td>
                    <td>{vn.materialName}</td>
                    <td className="text-center font-mono">{vn.moveCode}</td>
                    <td className="text-center"><QqtDirectionBadge dir={vn.direction} /></td>
                    <td className={`text-right font-semibold ${vn.qty < 0 ? 'text-[#cf1322]' : 'text-[#262626]'}`}>
                      {Number(vn.qty).toLocaleString()}
                    </td>
                    <td className="text-right text-[#d46b08]">{Number(vn.reversedQty || 0).toLocaleString()}</td>
                    <td className="text-center">{vn.unit}</td>
                    <td className="text-right font-mono">{Number(vn.priceGross || 0).toFixed(4)}</td>
                    <td className={`text-right font-mono font-semibold ${vn.amountGross < 0 ? 'text-[#cf1322]' : 'text-[#262626]'}`}>
                      {fmtNum(vn.amountGross, 2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </QqtDetailShell>

        {reverseModal && (
          <VoucherReverseDialog
            modal={reverseModal}
            onClose={() => setReverseModal(null)}
            onConfirm={(qty, reason) => {
              const res = runAction(
                dispatch,
                { type: 'REVERSE_VOUCHER', id: reverseModal.row.id, qty, reason, actor },
                ctx?.notify
              );
              if (res.ok) {
                const revVn = res.data;
                setReverseModal(null);
                ctx?.notify?.(
                  `凭证冲销成功！已生成 ${revVn?.moveCode}/${revVn?.direction} 冲销凭证 ${revVn?.voucherNo || ''}（数量 ${revVn?.qty}）`,
                  'success'
                );
                if (revVn?.id) setDetailId(revVn.id);
              }
            }}
            notify={ctx?.notify}
          />
        )}

        <QqtAuditLogModal
          open={Boolean(recordRow)}
          onClose={() => setRecordRow(null)}
          title="物料凭证关联流水与审计记录"
          docNo={recordRow?.voucherNo}
          logs={buildVoucherLogs(recordRow)}
        />
      </>
    );
  }

  // 对照 Q3 22-凭证管理-列表.png 高密度首屏列序（前13列在1440px首屏精准呈现）
  const columns = [
    { key: 'voucherNo', title: '凭证单号', width: 144, onClick: r => setDetailId(r.id) },
    { key: 'lineNo', title: '行号', width: 54, align: 'center' },
    {
      key: 'refDocNo',
      title: '收/退货单号',
      width: 140,
      render: val =>
        val ? (
          <button
            type="button"
            className="qqt-link font-mono"
            onClick={e => {
              e.stopPropagation();
              navigateRefDoc(val);
            }}
          >
            {val}
          </button>
        ) : '—',
    },
    { key: 'supplierEls', title: '供应商ELS账号', width: 102, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 162 },
    { key: 'voucherDate', title: '凭证日期', width: 98 },
    { key: 'status', title: '凭证状态', width: 82, render: v => <QqtStatusBadge value={v} /> },
    { key: 'moveDesc', title: '移动类型描述', width: 92 },
    { key: 'moveCode', title: '移动类型', width: 72, align: 'center', render: v => <span className="font-mono font-semibold">{v}</span> },
    { key: 'direction', title: '借贷方向', width: 70, align: 'center', render: v => <QqtDirectionBadge dir={v} /> },
    {
      key: 'qty',
      title: '数量',
      width: 84,
      type: 'number',
      render: v => <span className={`font-semibold ${Number(v) < 0 ? 'text-[#cf1322]' : 'text-[#262626]'}`}>{Number(v).toLocaleString()}</span>,
    },
    { key: 'amountGross', title: '含税金额', width: 108, type: 'number', precision: 2 },
    { key: 'reconFlag', title: '对账标识', width: 80, render: v => <QqtStatusBadge value={v} /> },
    { key: 'materialCode', title: '物料编码', width: 130 },
    { key: 'materialName', title: '物料名称', width: 185 },
    { key: 'unit', title: '单位', width: 64, align: 'center' },
    { key: 'reversedQty', title: '已冲销数', width: 88, type: 'number' },
    { key: 'poNo', title: '订单号', width: 144, onClick: r => ctx?.navigate?.('purchaseOrders', r.poNo) },
    { key: 'poLineNo', title: '订单行号', width: 82, align: 'center' },
    { key: 'refLineNo', title: '收/退货行号', width: 96, align: 'center' },
    { key: 'supplierErp', title: '供应商ERP编码', width: 120 },
    { key: 'factory', title: '工厂', width: 175 },
    { key: 'purchaseOrg', title: '采购组织', width: 180 },
    { key: 'erpSync', title: 'ERP同步', width: 100, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
    { key: 'sourceType', title: '凭证来源', width: 112 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="VoucherHeadList"
        caption={isSupplier ? '收货凭证查询' : '凭证管理'}
        rows={visibleRows}
        statusField="moveDesc"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '收货', label: '收货' },
          { key: '冲销收货', label: '冲销收货' },
          { key: '退货', label: '退货' },
          { key: '冲销退货', label: '冲销退货' },
          { key: '退货单收货', label: '退货单收货' },
          { key: '冲销退货单收货', label: '冲销退货单收货' },
        ]}
        queryFields={[
          { key: 'kw', label: '凭证号', placeholder: '请输入凭证号/订单号/供应商名称' },
          { key: 'status', label: '凭证状态', type: 'select', options: ['正常', '质检中', '冻结'] },
          { key: 'reconFlag', label: '对账标识', type: 'select', options: ['未对账', '已对账'] },
        ]}
        extraBanner={
          greenBanner ? (
            <div className="px-3.5 py-2 bg-[#f6ffed] border-b border-[#b7eb8f] text-[12.5px] text-[#389e0d] flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-medium">
                <CheckCircle2 size={15} />
                {greenBanner}
              </span>
              <button type="button" className="qqt-link text-[12px]" onClick={() => setGreenBanner('')}>关闭</button>
            </div>
          ) : null
        }
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => {
          if (isSupplier) {
            return [{ label: '导出', icon: Download, onClick: () => exportCsv('收货凭证查询清单') }];
          }
          return [
            {
              label: '创建退货通知单',
              tone: 'primary',
              onClick: () => {
                if (!selectedRows.length) {
                  return ctx?.notify?.('请勾选需要转退货通知单的正常物料凭证！', 'warn');
                }
                const invalid = selectedRows.find(v => {
                  if (v.status !== '正常' || v.reconFlag === '已对账') return true;
                  const path1 = v.moveDesc === '收货';
                  const path2 = v.moveDesc === '冲销收货' && v.sourceType === '质检收货';
                  return !path1 && !path2;
                });
                if (invalid) {
                  return ctx?.notify?.(
                    `凭证 ${invalid.voucherNo}（${invalid.status}/${invalid.moveDesc}/${invalid.reconFlag}）不满足转退货条件！仅【正常+未对账的收货凭证】或【质检冲销收货凭证】可转退货。`,
                    'error'
                  );
                }
                setReturnTplModal({
                  rows: selectedRows,
                  templateName: '正常质量不良退货模板',
                  returnMode: '物流',
                  planArrivalDate: '2026-12-08',
                  reason: '批次抽检不良转退货，原凭证已自动冻结',
                  clearSelection,
                });
              },
            },
            {
              label: '获取ERP数据',
              icon: Download,
              onClick: () => setErpModal({ mode: 'pull', selectedIds: selectedRows.map(r => r.id), clearSelection }),
            },
            {
              label: '推送到ERP',
              icon: Upload,
              onClick: () => setErpModal({ mode: 'push', selectedIds: selectedRows.map(r => r.id), clearSelection }),
            },
            { label: '导出', icon: Download, onClick: () => exportCsv('物料凭证台账') },
          ];
        }}
        columns={columns}
        actionWidth={isSupplier ? 140 : 185}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          if (isSupplier) {
            return [
              { label: '查看', onClick: () => setDetailId(row.id) },
              { label: '联查', onClick: () => ctx?.openDocTrace?.(row.voucherNo) },
            ];
          }
          const canRev = canReverseVoucher(row);
          const remainRev = calcReversibleQty(row);
          return [
            { label: '查看', onClick: () => setDetailId(row.id) },
            {
              label: '冲销',
              disabled: !canRev,
              reason: !canRev
                ? `仅【正常 + 未对账 + 收货(101)/退货(122)/退货单收货(161) + 可冲销余量>0】凭证允许冲销（当前：${row.status}/${row.moveCode}/${row.reconFlag}/余量${remainRev}）`
                : undefined,
              onClick: () => setReverseModal({ row }),
            },
            { label: '记录', onClick: () => setRecordRow(row) },
          ];
        }}
      />

      {reverseModal && (
        <VoucherReverseDialog
          modal={reverseModal}
          onClose={() => setReverseModal(null)}
          onConfirm={(qty, reason) => {
            const res = runAction(
              dispatch,
              { type: 'REVERSE_VOUCHER', id: reverseModal.row.id, qty, reason, actor },
              ctx?.notify
            );
            if (res.ok) {
              const revVn = res.data;
              setReverseModal(null);
              ctx?.notify?.(
                `冲销成功！已生成 ${revVn?.moveCode}/${revVn?.direction} 冲销凭证 ${revVn?.voucherNo || ''}（数量 ${revVn?.qty}）`,
                'success'
              );
            }
          }}
          notify={ctx?.notify}
        />
      )}

      {returnTplModal && (
        <QqtDialog
          open={Boolean(returnTplModal)}
          title="由物料凭证下推退货通知单"
          width={700}
          onClose={() => setReturnTplModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setReturnTplModal(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  const ids = returnTplModal.rows.map(r => r.id);
                  const res = runAction(
                    dispatch,
                    {
                      type: 'CREATE_RETURN_FROM_VOUCHER',
                      voucherIds: ids,
                      templateName: returnTplModal.templateName,
                      returnMode: returnTplModal.returnMode,
                      planArrivalDate: returnTplModal.planArrivalDate,
                      reason: returnTplModal.reason,
                      actor,
                    },
                    ctx?.notify
                  );
                  if (!res.ok) return;
                  const createdList = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
                  const actualNos = createdList.map(t => t.returnNo).filter(Boolean);
                  returnTplModal.clearSelection?.();
                  setReturnTplModal(null);
                  const msg = `转退货通知单成功！共生成 ${actualNos.length} 单，单号：${actualNos.join('、')}（原收货凭证已自动冻结）`;
                  setGreenBanner(msg);
                  ctx?.notify?.(msg, 'success');
                }}
              >
                确认下推退货单
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div className="px-3 py-2 bg-[#fff7e6] border border-[#ffd591] rounded-[2px] text-[12px] text-[#d46b08]">
              状态联动说明：确认生成 <code>TH</code> 退货通知单后，所选原收货凭证 <strong>{returnTplModal.rows.map(r => r.voucherNo).join('、')}</strong> 将立即翻转为【冻结】状态，防止重复冲销或重复对账。
            </div>
            <QqtFormGrid
              editable
              columns={2}
              values={returnTplModal}
              onChange={(k, v) => setReturnTplModal(old => ({ ...old, [k]: v }))}
              fields={[
                {
                  key: 'templateName',
                  label: '退货业务模板',
                  required: true,
                  span: 2,
                  type: 'select',
                  options: [
                    '正常质量不良退货模板',
                    'IQC批次抽检不良退换货模板',
                    '产线停料退库处理模板',
                  ],
                },
                { key: 'returnMode', label: '退货方式', required: true, type: 'select', options: ['物流', '自提'] },
                { key: 'planArrivalDate', label: '计划退抵日期', required: true, type: 'date' },
                { key: 'reason', label: '退货原因说明', span: 2, required: true },
              ]}
            />
          </div>
        </QqtDialog>
      )}

      <ErpSyncDialog
        open={Boolean(erpModal)}
        onClose={() => setErpModal(null)}
        mode={erpModal?.mode || 'push'}
        title={erpModal?.mode === 'pull' ? '从 SAP MATDOC 拉取物料凭证状态' : '推送物料凭证至 SAP ERP'}
        collection="vouchers"
        prefix="SAP_MATDOC"
        rows={state.vouchers}
        initialSelectedIds={erpModal?.selectedIds || []}
        actor={actor}
        notify={ctx?.notify}
        onDone={() => erpModal?.clearSelection?.()}
      />

      <QqtAuditLogModal
        open={Boolean(recordRow)}
        onClose={() => setRecordRow(null)}
        title="物料凭证关联流水与审计记录"
        docNo={recordRow?.voucherNo}
        logs={buildVoucherLogs(recordRow)}
      />
    </>
  );
}

function VoucherReverseDialog({ modal, onClose, onConfirm, notify }) {
  const row = modal.row;
  const absTotal = Math.abs(Number(row?.qty) || 0);
  const alreadyRev = Number(row?.reversedQty) || 0;
  const maxReversible = Math.max(0, absTotal - alreadyRev);
  const meta = getReverseMeta(row);

  const [inputQty, setInputQty] = useState(String(maxReversible));
  const [reason, setReason] = useState(`冲销原 ${row.moveCode} 凭证 ${row.voucherNo}`);

  return (
    <QqtDialog
      open={Boolean(modal)}
      title={`物料凭证冲销 · ${row.voucherNo} (${row.moveCode} → ${meta.targetCode}/${meta.targetDir})`}
      width={520}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton
            tone="primary"
            onClick={() => {
              const q = Number(inputQty);
              if (!Number.isFinite(q) || q <= 0 || q > maxReversible) {
                return notify?.(`本次冲销数量必须大于 0 且不超过可冲销余量(${maxReversible})！`, 'warn');
              }
              onConfirm?.(q, reason.trim());
            }}
          >
            确认冲销 ({meta.targetCode}/{meta.targetDir})
          </QqtButton>
        </>
      }
    >
      <div className="space-y-3 text-[13px]">
        <div className="bg-[#fafafa] border border-[#e8e8e8] rounded-[2px] p-3 text-[12px] space-y-1">
          <div>
            原凭证：<span className="font-mono font-semibold text-[var(--qqt-primary)]">{row.voucherNo}</span>
            （SAP {row.moveCode}/{row.direction} · {row.moveDesc}）
          </div>
          <div>物料：{row.materialCode} · {row.materialName}</div>
          <div>
            原凭证绝对数量：<strong>{absTotal}</strong> · 累计已冲销：<strong>{alreadyRev}</strong> ·
            当前可冲销余量：<strong className="text-[#cf1322]">{maxReversible} {row.unit}</strong>
          </div>
        </div>
        <div>
          <label className="block text-[#595959] mb-1">
            <em className="qqt-req-star">*</em>本次冲销数量（将生成 SAP {meta.targetCode}/{meta.targetDir}「{meta.targetDesc}」凭证）：
          </label>
          <input
            type="number"
            min={1}
            max={maxReversible}
            value={inputQty}
            placeholder={`1 ~ ${maxReversible}`}
            onChange={e => setInputQty(e.target.value)}
            className="qqt-input w-full"
          />
        </div>
        <div>
          <label className="block text-[#595959] mb-1">冲销原因说明：</label>
          <input
            type="text"
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder="请输入冲销业务说明..."
            className="qqt-input w-full"
          />
        </div>
      </div>
    </QqtDialog>
  );
}
