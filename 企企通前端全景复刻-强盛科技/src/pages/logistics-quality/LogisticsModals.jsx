import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Check, Clock, CloudDownload, CloudUpload,
  MapPin, Navigation, Printer, RefreshCw, Truck,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtEmpty } from '../../components/Primitives';
import { QqtFormGrid } from '../../components/DetailLayout';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { selectOrgOptions, TODAY, useSrmStore } from '../../store/srmStore';

/* ==========================================================================
 * 物流与质量域共享辅助函数与公共弹窗
 * ========================================================================== */

export function getDocLogs(state, docNo) {
  if (!docNo) return [];
  const direct = state?.docAuditLogs?.[docNo] || [];
  if (direct.length) return direct;
  return (state?.auditLogs || []).filter(l => String(l.content || '').includes(String(docNo)));
}

export function runAction(dispatch, action, notify) {
  try {
    return { ok: true, data: dispatch(action) };
  } catch (err) {
    notify?.(err?.message || '业务校验未通过，操作已取消', 'error');
    return { ok: false, error: err };
  }
}

export function SupplierSwitchBanner({ currentSupplier, targetHint }) {
  return (
    <div className="px-3.5 py-2 bg-[#fffbe6] border-b border-[#ffe58f] text-[12px] text-[#8c6d1f] flex items-center gap-2">
      <AlertTriangle size={14} className="shrink-0 text-[#faad14]" />
      <span>
        当前登录供方为 <strong>{currentSupplier?.name || '深圳纳芯微源半导体有限公司'} ({currentSupplier?.elsAccount || '31015852'})</strong>。
        {targetHint}
      </span>
    </div>
  );
}

/* 确定性 SVG Code128 风格条码生成器（SSR 安全、可高清打印） */
function SvgCode128Barcode({ code = 'DN202612020001', width = 180, height = 38 }) {
  const bars = useMemo(() => {
    const str = String(code || 'QST000001');
    const out = [];
    let x = 4;
    [2, 1, 1, 2, 1, 4].forEach((w, i) => {
      if (i % 2 === 0) out.push({ x, w });
      x += w;
    });
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      const pattern = [
        ((ch >> 0) & 1) + 1,
        ((ch >> 1) & 1) + 1,
        ((ch >> 2) & 2) + 1,
        ((ch >> 3) & 1) + 1,
        ((ch >> 4) & 1) + 1,
        ((ch >> 5) & 1) + 1,
      ];
      pattern.forEach((w, idx) => {
        if (idx % 2 === 0) out.push({ x, w });
        x += w;
      });
    }
    [2, 3, 1, 1, 1, 2, 2].forEach((w, i) => {
      if (i % 2 === 0) out.push({ x, w });
      x += w;
    });
    return { items: out, totalW: x + 4 };
  }, [code]);

  return (
    <svg viewBox={`0 0 ${bars.totalW} ${height}`} width={width} height={height} className="block mx-auto" role="img" aria-label={`条形码 ${code}`}>
      <rect width={bars.totalW} height={height} fill="#ffffff" />
      {bars.items.map((b, idx) => (
        <rect key={idx} x={b.x} y={2} width={b.w} height={height - 4} fill="#111827" />
      ))}
    </svg>
  );
}

/* 确定性 21×21 SVG 二维码矩阵（含三枚标准定位角标，SSR 安全） */
function SvgQrCode({ value = 'QST-MAT-01', size = 72 }) {
  const cells = useMemo(() => {
    const N = 21;
    const grid = Array.from({ length: N }, () => Array(N).fill(0));
    const drawFinder = (r0, c0) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const border = r === 0 || r === 6 || c === 0 || c === 6;
          const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = border || center ? 1 : 0;
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, N - 7);
    drawFinder(N - 7, 0);
    for (let i = 8; i < N - 8; i++) {
      grid[6][i] = i % 2 === 0 ? 1 : 0;
      grid[i][6] = i % 2 === 0 ? 1 : 0;
    }
    const str = String(value || 'QST');
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const inFinder = (r < 8 && c < 8) || (r < 8 && c >= N - 8) || (r >= N - 8 && c < 8) || r === 6 || c === 6;
        if (inFinder) continue;
        const mix = Math.imul(hash ^ ((r * 31 + c * 17) * 2654435761), 1597334677) >>> 0;
        grid[r][c] = (mix >>> 19) & 1;
      }
    }
    const rects = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (grid[r][c]) rects.push([c, r]);
      }
    }
    return rects;
  }, [value]);

  return (
    <svg viewBox="0 0 23 23" width={size} height={size} className="block mx-auto" role="img" aria-label={`二维码 ${value}`}>
      <rect width="23" height="23" fill="#ffffff" />
      {cells.map(([c, r], idx) => (
        <rect key={idx} x={c + 1} y={r + 1} width="1" height="1" fill="#111827" />
      ))}
    </svg>
  );
}

function AsnPrintableSheet({ dn, sheetIndex, totalSheets }) {
  const items = dn.items || [];
  const totalBoxes = Math.max(1, items.length);

  return (
    <div className="space-y-4">
      <div className="border border-[#262626] p-5 bg-white text-[#262626]">
        <div className="flex items-start justify-between border-b-2 border-[#262626] pb-3 mb-3 gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[17px] font-bold m-0">深圳强盛科技股份有限公司 · 供应商送货单 (ASN)</h3>
              {totalSheets > 1 && (
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#f0f2f5] text-[#595959]">
                  第 {sheetIndex + 1}/{totalSheets} 单
                </span>
              )}
            </div>
            <div className="text-[12px] text-[#595959] mt-1">收货地址：{dn.address || '东莞市塘厦镇强盛智能制造产业园A1栋1F恒温IC中心仓'}</div>
          </div>
          <div className="border border-[#d9d9d9] px-2.5 py-1.5 text-center shrink-0 bg-white">
            <SvgCode128Barcode code={dn.dn_no} width={172} height={36} />
            <div className="font-mono text-[11px] font-semibold mt-0.5 tracking-wider">{dn.dn_no}</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-[12px] mb-3.5">
          <div><strong>供应商：</strong>{dn.supplier_name} ({dn.supplier_els})</div>
          <div><strong>配送方式：</strong>{dn.delivery_mode} · {dn.carrier || '专车送货'}</div>
          <div><strong>运单/车牌：</strong><span className="font-mono">{dn.tracking_no || '—'}</span></div>
          <div><strong>发货日期：</strong><span className="font-mono">{dn.ship_date}</span></div>
          <div><strong>预计到货：</strong><span className="font-mono">{dn.plan_arrival_date}</span></div>
          <div><strong>单据状态：</strong>{dn.status}</div>
        </div>

        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="bg-[#f5f5f5]">
              <th className="border border-[#595959] p-1.5">行号</th>
              <th className="border border-[#595959] p-1.5">采购订单号</th>
              <th className="border border-[#595959] p-1.5">物料编码</th>
              <th className="border border-[#595959] p-1.5">物料名称/规格</th>
              <th className="border border-[#595959] p-1.5">生产批次(Lot)</th>
              <th className="border border-[#595959] p-1.5 text-right">发货数量</th>
              <th className="border border-[#595959] p-1.5">单位</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={idx}>
                <td className="border border-[#595959] p-1.5 text-center">{it.line_no || idx + 1}</td>
                <td className="border border-[#595959] p-1.5 font-mono">{it.po_no}</td>
                <td className="border border-[#595959] p-1.5 font-mono">{it.material_code}</td>
                <td className="border border-[#595959] p-1.5">{it.material_name}</td>
                <td className="border border-[#595959] p-1.5 font-mono">{it.lot_no || 'LOT202612A01'}</td>
                <td className="border border-[#595959] p-1.5 text-right font-semibold font-mono">{it.ship_qty}</td>
                <td className="border border-[#595959] p-1.5 text-center">{it.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="grid grid-cols-3 gap-4 mt-4 pt-3 border-t border-dashed border-[#8c8c8c] text-[12px] text-[#595959]">
          <div>送货人签字：__________________</div>
          <div>仓库收货员签收：______________</div>
          <div>IQC质检核验/日期：____________</div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="font-semibold text-[12.5px]">
            外箱物料二维条码箱唛 · {dn.dn_no}（共 {items.length} 张）
          </span>
          <span className="text-[11.5px] text-[#8c8c8c]">热转印 100×60mm / A6 标签</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((it, idx) => {
            const qrPayload = `${dn.dn_no}|${it.po_no}|${it.material_code}|${it.lot_no || 'LOT202612A01'}|${it.ship_qty}`;
            return (
              <div key={idx} className="border-2 border-[#262626] p-3 text-[11.5px] bg-[#fffef9] grid grid-cols-[1fr_92px] gap-2.5">
                <div className="space-y-1 min-w-0">
                  <div className="font-bold text-[12.5px] border-b border-[#d9d9d9] pb-1">强盛科技 QST 来料标识卡 (RoHS/HF)</div>
                  <div>PO单号：<span className="font-mono">{it.po_no}</span></div>
                  <div>料号：<span className="font-mono font-bold">{it.material_code}</span></div>
                  <div className="truncate">品名：{it.material_name}</div>
                  <div>数量：<strong>{it.ship_qty} {it.unit}</strong> · 箱号：<strong>{idx + 1}/{totalBoxes}</strong></div>
                  <div>批次(Lot)：<span className="font-mono">{it.lot_no || 'LOT202612A01'}</span> · COA：已附</div>
                </div>
                <div className="border border-[#262626] flex flex-col items-center justify-center p-1.5 bg-white text-center">
                  <SvgQrCode value={qrPayload} size={70} />
                  <span className="font-mono text-[9px] text-[#595959] mt-0.5 truncate max-w-[82px]">{it.material_code}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * 批量 ASN 送货单与条码箱唛打印预览弹窗：
 * 支持多选 DN 顶部标签切换或全部展开连续预览，彻底消灭批量打印只打首行缺陷
 */
export function BatchAsnPrintModal({ open, onClose, dns = [] }) {
  const list = Array.isArray(dns) ? dns.filter(Boolean) : [];
  const [activeIdx, setActiveIdx] = useState(0);
  const [viewMode, setViewMode] = useState('tabs'); // 'tabs' | 'all'

  useEffect(() => {
    if (open) {
      setActiveIdx(0);
      setViewMode(list.length > 1 ? 'tabs' : 'all');
    }
  }, [open, list.length]);

  if (!open || list.length === 0) return null;

  const safeIdx = Math.min(activeIdx, list.length - 1);
  const totalLines = list.reduce((s, d) => s + (d.items?.length || 0), 0);

  return (
    <QqtDialog
      open={open}
      title={list.length === 1 ? `送货单及条码箱唛打印 · ${list[0].dn_no}` : `批量打印送货单及条码箱唛（共 ${list.length} 单 / ${totalLines} 张箱唛）`}
      width={940}
      onClose={onClose}
      footer={
        <div className="w-full flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[12px] text-[#8c8c8c]">
            共选中 <strong className="text-[#262626]">{list.length}</strong> 张 ASN 送货单，合计 <strong className="text-[#262626]">{totalLines}</strong> 张二维条码箱唛
          </span>
          <div className="flex items-center gap-2">
            <QqtButton onClick={onClose}>关 闭</QqtButton>
            <QqtButton
              tone="primary"
              icon={Printer}
              onClick={() => {
                if (typeof window !== 'undefined') window.print();
              }}
            >
              {list.length > 1 ? `打印全部 ${list.length} 单` : '立即打印'}
            </QqtButton>
          </div>
        </div>
      }
    >
      {list.length > 1 && (
        <div className="mb-4 pb-3 border-b border-[#e8e8e8] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {list.map((d, idx) => (
              <button
                key={d.id || d.dn_no}
                type="button"
                onClick={() => {
                  setViewMode('tabs');
                  setActiveIdx(idx);
                }}
                className={`px-2.5 py-1 text-[12px] font-mono rounded-[2px] border transition-colors ${
                  viewMode === 'tabs' && safeIdx === idx
                    ? 'bg-[#e6f7ff] border-[#1890ff] text-[#0958d9] font-semibold'
                    : 'bg-white border-[#d9d9d9] text-[#595959] hover:border-[#1890ff]'
                }`}
              >
                {d.dn_no} ({d.items?.length || 0}行)
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1.5">
            <QqtButton
              tone={viewMode === 'tabs' ? 'primary' : 'default'}
              onClick={() => setViewMode('tabs')}
            >
              按单切换
            </QqtButton>
            <QqtButton
              tone={viewMode === 'all' ? 'primary' : 'default'}
              onClick={() => setViewMode('all')}
            >
              全部展开预览 ({list.length})
            </QqtButton>
          </div>
        </div>
      )}

      {viewMode === 'all' ? (
        <div className="space-y-8">
          {list.map((dn, idx) => (
            <div key={dn.id || dn.dn_no} className={idx > 0 ? 'pt-6 border-t-2 border-dashed border-[#bfbfbf]' : ''}>
              <AsnPrintableSheet dn={dn} sheetIndex={idx} totalSheets={list.length} />
            </div>
          ))}
        </div>
      ) : (
        <AsnPrintableSheet dn={list[safeIdx]} sheetIndex={safeIdx} totalSheets={list.length} />
      )}
    </QqtDialog>
  );
}

/**
 * 真实 SAP ERP 同步/推送对话框：
 * 勾选待同步单据后 dispatch SYNC_ERP_DOCS 真实回写 erpSync='同步成功'、erpMsg 与审计日志
 */
export function ErpSyncDialog({
  open,
  onClose,
  mode = 'push', // 'push' | 'pull'
  title,
  collection,
  prefix = 'SAP_DOC',
  rows = [],
  initialSelectedIds = [],
  actor,
  notify,
  onDone,
}) {
  const { dispatch } = useSrmStore();
  const [checkedIds, setCheckedIds] = useState([]);

  const getDocNo = r => r.dn_no || r.voucherNo || r.returnNo || r.checkNo || r.poNo || r.id;
  const getSupplier = r => r.supplier_name || r.supplierName || '—';
  const getStatus = r => r.status || '—';

  useEffect(() => {
    if (!open) return;
    if (initialSelectedIds?.length) {
      setCheckedIds(initialSelectedIds);
    } else {
      const pending = rows.filter(r => r.erpSync !== '同步成功').map(r => r.id);
      setCheckedIds(pending.length ? pending : rows.slice(0, 5).map(r => r.id));
    }
  }, [open, rows, initialSelectedIds]);

  if (!open) return null;

  const isPush = mode === 'push';
  const allChecked = rows.length > 0 && rows.every(r => checkedIds.includes(r.id));
  const someChecked = !allChecked && rows.some(r => checkedIds.includes(r.id));

  const handleConfirm = () => {
    if (!checkedIds.length) {
      notify?.('请至少勾选 1 条需要同步的单据！', 'warn');
      return;
    }
    const res = runAction(
      dispatch,
      {
        type: 'SYNC_ERP_DOCS',
        collection,
        ids: checkedIds,
        prefix: isPush ? prefix : `${prefix}_PULL`,
        actor,
      },
      notify
    );
    if (res.ok) {
      const syncedNos = Array.isArray(res.data) ? res.data : [];
      notify?.(
        isPush
          ? `已成功推送 ${syncedNos.length} 条单据至 SAP ERP（回执前缀 ${prefix}）：${syncedNos.slice(0, 3).join('、')}${syncedNos.length > 3 ? ' 等' : ''}`
          : `已从 SAP ERP 拉取并核对 ${syncedNos.length} 条单据接口状态，已全部更新为【同步成功】`,
        'success'
      );
      onDone?.(syncedNos);
      onClose?.();
    }
  };

  return (
    <QqtDialog
      open={open}
      title={title || (isPush ? '推送业务单据至 SAP ERP' : '从 SAP ERP 获取并同步单据状态')}
      width={780}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[12px] text-[#8c8c8c]">
            接口通道：SAP S/4HANA RFC · 凭证前缀 <code className="font-mono">{prefix}</code>
          </span>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton
            tone="primary"
            icon={isPush ? CloudUpload : CloudDownload}
            disabled={checkedIds.length === 0}
            onClick={handleConfirm}
          >
            {isPush ? `确认推送 (${checkedIds.length})` : `确认同步拉取 (${checkedIds.length})`}
          </QqtButton>
        </>
      }
    >
      <div className="space-y-3">
        <div className="px-3 py-2 bg-[#e6f7ff] border border-[#91d5ff] rounded-[2px] text-[12px] text-[#0958d9] flex items-center gap-2">
          <RefreshCw size={14} className="shrink-0" />
          <span>
            {isPush
              ? '勾选需要推送至 SAP ERP 的业务单据，提交后将回写「同步成功」、SAP回执单号、同步时间并记入审计日志。'
              : '勾选需要与 SAP ERP 接口对账同步的单据，拉取后自动核销差异并更新单据同步状态与审计留痕。'}
          </span>
        </div>

        <div className="qqt-table-wrap max-h-[340px]">
          <table className="qqt-table">
            <thead>
              <tr>
                <th className="w-10 text-center">
                  <QqtCheckbox
                    label="全选同步单据"
                    checked={allChecked}
                    mixed={someChecked}
                    onChange={() => setCheckedIds(allChecked ? [] : rows.map(r => r.id))}
                  />
                </th>
                <th className="w-12 text-center">序号</th>
                <th>业务单据号</th>
                <th>供应商名称</th>
                <th>业务状态</th>
                <th>当前ERP状态</th>
                <th>SAP回执号</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={r.id}>
                  <td className="text-center">
                    <QqtCheckbox
                      label={getDocNo(r)}
                      checked={checkedIds.includes(r.id)}
                      onChange={checked =>
                        setCheckedIds(old => (checked ? [...old, r.id] : old.filter(x => x !== r.id)))
                      }
                    />
                  </td>
                  <td className="text-center">{idx + 1}</td>
                  <td className="font-mono text-[var(--qqt-primary)]">{getDocNo(r)}</td>
                  <td>{getSupplier(r)}</td>
                  <td><QqtStatusBadge value={getStatus(r)} /></td>
                  <td><QqtStatusBadge value={r.erpSync || '待推送ERP'} /></td>
                  <td className="font-mono text-[12px] text-[#595959]">{r.erpMsg || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <QqtEmpty text="当前无可同步的业务单据" />}
        </div>
      </div>
    </QqtDialog>
  );
}

/**
 * GPS 物流轨迹追踪弹窗：
 * 按工厂/库位/状态动态派生 GPS 坐标与节点，移除固定 h-7 竖线防止长文本错位
 */
export function LogisticsTimelineModal({ open, onClose, dn }) {
  if (!open || !dn) return null;

  const isGuangming = String(dn.factory || dn.address || '').includes('光明') || String(dn.factory || '').startsWith('D02');
  const isBattery = String(dn.storageLocation || '').includes('K02') || String(dn.address || '').includes('防爆');
  const isVoid = dn.status === '已作废';
  const isArrived = Boolean(dn.actualArrivalTime) || ['已到货', '部分收货', '全部收货', '已关闭'].includes(dn.status);
  const isReceived = ['部分收货', '全部收货', '已关闭'].includes(dn.status);

  const gpsText = isVoid
    ? '单据已作废 · 运单轨迹追踪已终止'
    : isGuangming
    ? (isArrived
        ? '经度 113.9362°E · 纬度 22.7489°N (深圳光明二厂B栋园区电子围栏内)'
        : '经度 113.9518°E · 纬度 22.7310°N (南光高速光明出口 2.4km)')
    : (isArrived
        ? '经度 114.0885°E · 纬度 22.7968°N (东莞塘厦强盛产业园电子围栏内)'
        : '经度 114.0928°E · 纬度 22.7915°N (珠三角环线高速塘厦出口 3.2km)');

  const transitDesc = dn.delivery_mode === '自送'
    ? (isBattery ? '危化防爆专车直达 · 温湿监控正常' : '供方自派专车直达 · 北斗在线')
    : '干线快运集散 · 车厢恒温 22℃';

  const destLabel = isGuangming ? '深圳光明二厂门岗' : '东莞塘厦园区门岗';
  const destSub = isVoid
    ? '已取消入园'
    : dn.actualArrivalTime
    ? `已签到 ${String(dn.actualArrivalTime).slice(5, 16)}`
    : `预计 ${dn.plan_arrival_date || TODAY} 抵达`;

  const warehouseSub = isVoid
    ? '未入库'
    : dn.status === '全部收货'
    ? '已全部清点过账'
    : dn.status === '部分收货'
    ? '已部分清点入库'
    : (dn.storageLocation || '待分配月台');

  const gpsStops = [
    {
      label: '供方出厂发运',
      sub: (dn.supplier_name || '供应商仓').slice(0, 10),
      done: dn.status !== '新建' && !isVoid,
    },
    {
      label: dn.delivery_mode === '自送' ? '专车在途运输' : '深莞干线集散',
      sub: transitDesc,
      done: dn.status !== '新建' && !isVoid,
    },
    {
      label: destLabel,
      sub: destSub,
      done: isArrived && !isVoid,
    },
    {
      label: '仓库月台收货过账',
      sub: warehouseSub,
      done: isReceived && !isVoid,
    },
  ];

  const traces = dn.traces?.length
    ? dn.traces
    : [
        `${dn.ship_date || TODAY} 供应商仓库装车扫描出库（${dn.carrier || '专配车辆'}）`,
        `${TODAY} 08:15 ${transitDesc}`,
      ];

  return (
    <QqtDialog
      open={open}
      title={`GPS物流在途轨迹追踪 · ${dn.dn_no}`}
      width={740}
      onClose={onClose}
      footer={<QqtButton tone="primary" onClick={onClose}>关 闭</QqtButton>}
    >
      <div className="bg-[#f7fbff] border border-[#bae0ff] rounded-[2px] p-3.5 mb-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-[12px]">
        <div>
          <div className="text-[#8c8c8c]">承运商/车牌</div>
          <div className="font-semibold text-[#262626] mt-0.5 break-words">{dn.carrier || '顺丰专配'}</div>
        </div>
        <div>
          <div className="text-[#8c8c8c]">运单编号</div>
          <div className="font-mono font-semibold text-[var(--qqt-primary)] mt-0.5">{dn.tracking_no || '—'}</div>
        </div>
        <div>
          <div className="text-[#8c8c8c]">目标工厂</div>
          <div className="font-semibold text-[#262626] mt-0.5 truncate" title={dn.factory}>{dn.factory || 'D01_东莞塘厦智能制造一厂'}</div>
        </div>
        <div>
          <div className="text-[#8c8c8c]">当前单据状态</div>
          <div className="mt-0.5"><QqtStatusBadge value={dn.status} /></div>
        </div>
      </div>

      <div className="border border-[#e8e8e8] rounded-[2px] p-4 mb-4 bg-gradient-to-r from-[#fafcff] to-[#f0f7ff]">
        <div className="flex items-center justify-between flex-wrap gap-2 text-[12px] text-[#595959] mb-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#262626]">
            <Navigation size={13} className="text-[var(--qqt-primary)]" />
            电子围栏与GPS实时定位路径
          </span>
          <span className="font-mono text-[11px] text-[#0958d9]">{gpsText}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {gpsStops.map((st, idx) => (
            <div key={st.label} className="flex flex-col items-center text-center">
              <div
                className={`w-7 h-7 rounded-full grid place-items-center text-[12px] font-bold border-2 ${
                  st.done ? 'bg-[var(--qqt-primary)] border-[var(--qqt-primary)] text-white' : 'bg-white border-[#d9d9d9] text-[#8c8c8c]'
                }`}
              >
                {st.done ? <Check size={13} /> : idx + 1}
              </div>
              <div className="text-[12px] font-medium text-[#262626] mt-1.5">{st.label}</div>
              <div className="text-[11px] text-[#8c8c8c] leading-snug mt-0.5">{st.sub}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="font-semibold text-[13px] mb-2.5 flex items-center gap-1.5">
        <Clock size={14} className="text-[var(--qqt-primary)]" />
        物流扫描时间轴明细
      </div>
      <ol className="relative ml-2.5 border-l-2 border-[#e8e8e8] space-y-3 pl-5 m-0 list-none">
        {[...traces].reverse().map((item, idx) => (
          <li key={idx} className="relative">
            <span
              className={`absolute -left-[27px] top-1 w-2.5 h-2.5 rounded-full ${
                idx === 0 ? 'bg-[var(--qqt-primary)] ring-4 ring-[#1890ff]/20' : 'bg-[#bfbfbf]'
              }`}
            />
            <div className={`text-[12.5px] leading-relaxed break-words ${idx === 0 ? 'font-semibold text-[#262626]' : 'text-[#595959]'}`}>
              {item}
            </div>
          </li>
        ))}
      </ol>
    </QqtDialog>
  );
}

/**
 * 到货运输与月台规划弹窗（采购端到货管理使用）
 */
export function TransportPlanModal({ open, onClose, dn, onSave }) {
  const defaultDock = String(dn?.storageLocation || '').includes('K02')
    ? 'C栋锂电芯防爆专库独立月台'
    : String(dn?.factory || '').includes('D02')
    ? '光明二厂B栋1楼收货月台'
    : 'A1栋1楼恒温仓2号卸货月台';

  const [dock, setDock] = useState(dn?.dockGate || defaultDock);
  const [planWindow, setPlanWindow] = useState(dn?.planWindow || '14:00 - 16:00');
  const [driverPhone, setDriverPhone] = useState(dn?.driverPhone || '13823991028');
  const [note, setNote] = useState(dn?.planNote || '需提前开启防静电风淋通道及尾板升降台');

  useEffect(() => {
    if (!dn) return;
    setDock(dn.dockGate || defaultDock);
    setPlanWindow(dn.planWindow || '14:00 - 16:00');
    setDriverPhone(dn.driverPhone || '13823991028');
    setNote(dn.planNote || '需提前开启防静电风淋通道及尾板升降台');
  }, [dn, defaultDock]);

  if (!open || !dn) return null;
  return (
    <QqtDialog
      open={open}
      title={`到货运输与月台预约规划 · ${dn.dn_no}`}
      width={740}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton
            tone="primary"
            onClick={() => {
              onSave?.({ dockGate: dock, planWindow, driverPhone, planNote: note });
              onClose?.();
            }}
          >
            保存运输规划
          </QqtButton>
        </>
      }
    >
      <QqtFormGrid
        editable
        values={{
          dn_no: dn.dn_no,
          supplier_name: dn.supplier_name,
          carrier: dn.carrier,
          tracking_no: dn.tracking_no,
          plan_arrival_date: dn.plan_arrival_date,
          dock,
          planWindow,
          driverPhone,
          note,
        }}
        onChange={(k, v) => {
          if (k === 'dock') setDock(v);
          if (k === 'planWindow') setPlanWindow(v);
          if (k === 'driverPhone') setDriverPhone(v);
          if (k === 'note') setNote(v);
        }}
        fields={[
          { key: 'dn_no', label: '发货单号', readOnly: true },
          { key: 'supplier_name', label: '供应商名称', readOnly: true, span: 2 },
          { key: 'carrier', label: '承运商', readOnly: true },
          { key: 'tracking_no', label: '物流运单号', readOnly: true },
          { key: 'plan_arrival_date', label: '计划到货日期', readOnly: true },
          {
            key: 'dock', label: '分配卸货月台', required: true, type: 'select',
            options: [
              'A1栋1楼恒温仓1号卸货月台',
              'A1栋1楼恒温仓2号卸货月台',
              'C栋锂电芯防爆专库独立月台',
              'B2栋包材立体仓3号高台',
              '光明二厂B栋1楼收货月台',
            ],
          },
          {
            key: 'planWindow', label: '入园时段窗口', required: true, type: 'select',
            options: ['09:00 - 11:30', '14:00 - 16:00', '16:00 - 18:00', '夜间绿通 19:00 - 21:00'],
          },
          { key: 'driverPhone', label: '司机联系电话' },
          { key: 'note', label: '物流调度说明', span: 3, type: 'textarea' },
        ]}
      />
    </QqtDialog>
  );
}

/**
 * 供应商端送货月台预约创建弹窗（调用 CREATE_DELIVERY_BOOKING）
 */
export function DeliveryBookingModal({
  open,
  onClose,
  supplier,
  dnOptions = [],
  defaultDn,
  actor,
  notify,
  onCreated,
}) {
  const { state, dispatch } = useSrmStore();
  const factoryOpts = useMemo(() => {
    const opts = selectOrgOptions(state, '工厂').map(o => o.value);
    return opts.length ? opts : ['D01_东莞塘厦智能制造一厂', 'D02_深圳光明精密电子二厂'];
  }, [state]);

  const [form, setForm] = useState({
    dnNo: '',
    factory: factoryOpts[0],
    dockNo: 'A1栋-2号防静电卸货月台',
    bookDate: TODAY,
    timeSlot: '14:00-15:30',
    plateNo: '粤B·88692D',
    driverName: '陈师傅',
    driverPhone: '13800138901',
    pallets: 4,
    remark: '',
  });

  useEffect(() => {
    if (!open) return;
    setForm({
      dnNo: defaultDn?.dn_no || dnOptions[0]?.dn_no || '',
      factory: defaultDn?.factory || factoryOpts[0],
      dockNo: String(defaultDn?.storageLocation || '').includes('K02')
        ? 'C栋锂电芯防爆专库独立月台'
        : 'A1栋-2号防静电卸货月台',
      bookDate: defaultDn?.plan_arrival_date || TODAY,
      timeSlot: '14:00-15:30',
      plateNo: '粤B·88692D',
      driverName: '陈师傅',
      driverPhone: '13800138901',
      pallets: Math.max(1, (defaultDn?.items?.length || 1) * 2),
      remark: defaultDn ? `关联发货单 ${defaultDn.dn_no} 预约入园卸货` : '提前申请入园卸货月台与防静电通道',
    });
  }, [open, defaultDn, dnOptions, factoryOpts]);

  if (!open) return null;

  const handleSubmit = () => {
    if (!form.bookDate || !form.plateNo?.trim() || !form.driverName?.trim()) {
      notify?.('请完整填写预约日期、车牌号与司机姓名！', 'warn');
      return;
    }
    const res = runAction(
      dispatch,
      {
        type: 'CREATE_DELIVERY_BOOKING',
        actor,
        supplierEls: supplier?.elsAccount || '31015852',
        supplierName: supplier?.name || '深圳纳芯微源半导体有限公司',
        ...form,
        pallets: Number(form.pallets) || 1,
      },
      notify
    );
    if (res.ok) {
      notify?.(`送货月台预约 ${res.data?.bookingNo || ''} 已提交，待采购仓库门岗审批！`, 'success');
      onCreated?.(res.data);
      onClose?.();
    }
  };

  return (
    <QqtDialog
      open={open}
      title="新建送货月台预约（入园排队申报）"
      width={760}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton tone="primary" icon={Truck} onClick={handleSubmit}>提交月台预约</QqtButton>
        </>
      }
    >
      <div className="space-y-3">
        <div className="px-3 py-2 bg-[#f0f7ff] border border-[#91d5ff] rounded-[2px] text-[12px] text-[#0958d9] flex items-center gap-2">
          <MapPin size={14} className="shrink-0" />
          <span>提交后将实时推送至采购端【到货管理 → 待审批送货预约】，审批通过后门岗放行直达指定月台。</span>
        </div>
        <QqtFormGrid
          editable
          values={form}
          onChange={(k, v) => {
            if (k === 'dnNo') {
              const hit = dnOptions.find(d => d.dn_no === v);
              setForm(old => ({
                ...old,
                dnNo: v,
                factory: hit?.factory || old.factory,
                bookDate: hit?.plan_arrival_date || old.bookDate,
              }));
            } else {
              setForm(old => ({ ...old, [k]: v }));
            }
          }}
          fields={[
            {
              key: 'dnNo',
              label: '关联发货单(ASN)',
              type: 'select',
              placeholder: '可选关联在途发货单',
              options: dnOptions.map(d => ({ value: d.dn_no, label: `${d.dn_no} (${d.status})` })),
            },
            { key: 'factory', label: '送货工厂', required: true, type: 'select', options: factoryOpts },
            {
              key: 'dockNo',
              label: '期望卸货月台',
              required: true,
              type: 'select',
              options: [
                'A1栋-1号恒温仓卸货月台',
                'A1栋-2号防静电卸货月台',
                'C栋锂电芯防爆专库独立月台',
                'B2栋包材立体仓3号高台',
                '光明二厂B栋1楼收货月台',
              ],
            },
            { key: 'bookDate', label: '预约到厂日期', required: true, type: 'date' },
            {
              key: 'timeSlot',
              label: '入园时段',
              required: true,
              type: 'select',
              options: ['09:00-10:30', '10:30-12:00', '14:00-15:30', '15:30-17:00', '19:00-20:30(夜班绿通)'],
            },
            { key: 'pallets', label: '预计卡板/托数', required: true, type: 'number' },
            { key: 'plateNo', label: '送货车牌号', required: true },
            { key: 'driverName', label: '司机姓名', required: true },
            { key: 'driverPhone', label: '司机手机号', required: true },
            { key: 'remark', label: '预约特殊说明', span: 3, type: 'textarea' },
          ]}
        />
      </div>
    </QqtDialog>
  );
}
