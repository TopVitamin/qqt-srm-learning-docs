// 订单协同公共弹窗：版本差异对比弹窗、企业级订单打印预览弹窗、按行版本升版弹窗、ERP真实同步确认弹窗
import { useState } from 'react';
import { ArrowRightLeft, CheckCircle2, Download, GitCompare, Printer, RefreshCw, Server } from 'lucide-react';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { calcOrderTotals } from '../../store/srmStore';
import { downloadHtmlArchive } from './constants';

/**
 * V(n-1) vs V(n) 订单版本并排差异对比弹窗
 */
export function PoVersionDiffModal({ open, onClose, po }) {
  if (!open || !po) return null;
  const prev = po.prevVersionSnapshot || null;
  const curVer = Number(po.version) || 1;
  const prevVer = prev?.version || Math.max(1, curVer - 1);

  const lineDiffs = (po.items || []).map(cur => {
    const old = prev?.items?.find(o => o.lineNo === cur.lineNo) || null;
    return {
      lineNo: cur.lineNo,
      materialCode: cur.materialCode,
      materialName: cur.materialName,
      unit: cur.unit,
      oldQty: old ? old.orderQty : null,
      newQty: cur.orderQty,
      qtyChanged: old ? Number(old.orderQty) !== Number(cur.orderQty) : true,
      oldPrice: old ? old.priceGross : null,
      newPrice: cur.priceGross,
      priceChanged: old ? Number(old.priceGross) !== Number(cur.priceGross) : true,
      oldDate: old ? old.reqDate : null,
      newDate: cur.reqDate,
      dateChanged: old ? old.reqDate !== cur.reqDate : true,
    };
  });

  const curTotals = calcOrderTotals(po.items || []);
  const prevTotals = prev ? calcOrderTotals(prev.items || []) : null;

  return (
    <QqtDialog
      open={open}
      title={`订单版本差异对比 · ${po.poNo} (V${prevVer} → V${curVer})`}
      width={940}
      onClose={onClose}
      footer={<QqtButton tone="primary" onClick={onClose}>关 闭</QqtButton>}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
          <div className="border border-[#d9d9d9] rounded-[2px] p-3 bg-[#fafafa]">
            <div className="font-semibold text-[#595959] mb-1.5 flex items-center justify-between">
              <span>旧版本 V{prevVer}.0（基线快照）</span>
              <span className="font-mono text-[11.5px] text-[#8c8c8c]">{prev?.savedAt || '历史版本'}</span>
            </div>
            <div className="space-y-1 text-[#595959]">
              <div>付款条件：{prev?.paymentTerms || po.paymentTerms}</div>
              <div>含税总额：<span className="font-mono font-semibold">¥{prevTotals ? fmtNum(prevTotals.totalGross, 2) : '—'}</span></div>
              <div>需方备注：{prev?.buyerRemark || '—'}</div>
            </div>
          </div>
          <div className="border border-[#91d5ff] rounded-[2px] p-3 bg-[#f0f7ff]">
            <div className="font-semibold text-[#0958d9] mb-1.5 flex items-center justify-between">
              <span>当前版本 V{curVer}.0（生效版本）</span>
              <QqtStatusBadge value={po.publishStatus} />
            </div>
            <div className="space-y-1 text-[#262626]">
              <div>付款条件：{po.paymentTerms}</div>
              <div>
                含税总额：
                <span className="font-mono font-semibold text-[#cf1322]">¥{fmtNum(curTotals.totalGross, 2)}</span>
                {prevTotals && curTotals.totalGross !== prevTotals.totalGross && (
                  <span className="ml-2 text-[11.5px] text-[#d46b08]">
                    ({curTotals.totalGross > prevTotals.totalGross ? '+' : ''}
                    {fmtNum(curTotals.totalGross - prevTotals.totalGross, 2)})
                  </span>
                )}
              </div>
              <div>需方备注：{po.buyerRemark || '—'}</div>
            </div>
          </div>
        </div>

        <div>
          <div className="font-semibold text-[13px] mb-2 flex items-center gap-1.5">
            <GitCompare size={14} className="text-[var(--qqt-primary)]" />
            <span>订单行级字段变更明细（高亮底色表示较上一版本存在变动）</span>
          </div>
          <div className="qqt-table-wrap">
            <table className="qqt-table">
              <thead>
                <tr>
                  <th className="w-14 text-center">行号</th>
                  <th className="w-32">物料编码</th>
                  <th>物料名称</th>
                  <th className="w-36 text-right">订单数量 (旧 → 新)</th>
                  <th className="w-40 text-right">含税单价 (旧 → 新)</th>
                  <th className="w-48 text-center">要求交期 (旧 → 新)</th>
                </tr>
              </thead>
              <tbody>
                {lineDiffs.map(d => (
                  <tr key={d.lineNo}>
                    <td className="text-center font-mono">{d.lineNo}</td>
                    <td className="font-mono">{d.materialCode}</td>
                    <td>{d.materialName}</td>
                    <td className={`text-right font-mono ${d.qtyChanged ? 'bg-[#fff7e6] font-semibold' : ''}`}>
                      {d.oldQty !== null && d.qtyChanged ? (
                        <><span className="line-through text-[#8c8c8c] mr-1">{d.oldQty}</span>→ <span className="text-[#cf1322]">{d.newQty}</span></>
                      ) : d.newQty} {d.unit}
                    </td>
                    <td className={`text-right font-mono ${d.priceChanged ? 'bg-[#fff7e6] font-semibold' : ''}`}>
                      {d.oldPrice !== null && d.priceChanged ? (
                        <><span className="line-through text-[#8c8c8c] mr-1">{fmtNum(d.oldPrice, 4)}</span>→ <span className="text-[#cf1322]">{fmtNum(d.newPrice, 4)}</span></>
                      ) : fmtNum(d.newPrice, 4)}
                    </td>
                    <td className={`text-center font-mono ${d.dateChanged ? 'bg-[#fff7e6] font-semibold' : ''}`}>
                      {d.oldDate && d.dateChanged ? (
                        <><span className="line-through text-[#8c8c8c] mr-1">{d.oldDate}</span>→ <span className="text-[#cf1322]">{d.newDate}</span></>
                      ) : d.newDate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {(po.changeLogs || []).length > 0 && (
          <div>
            <div className="font-semibold text-[13px] mb-1.5">完整变更留痕（{(po.changeLogs || []).length} 条）</div>
            <div className="qqt-table-wrap max-h-[180px]">
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th className="w-28">变更类型</th>
                    <th className="w-28">变更字段</th>
                    <th className="w-28">变更前</th>
                    <th>变更后</th>
                    <th className="w-28">操作人</th>
                    <th className="w-36">时间</th>
                  </tr>
                </thead>
                <tbody>
                  {po.changeLogs.map((lg, i) => (
                    <tr key={i}>
                      <td><QqtStatusBadge value={lg.changeType} /></td>
                      <td>{lg.field}</td>
                      <td className="font-mono text-[#8c8c8c]">{lg.oldVal}</td>
                      <td className="font-mono text-[#262626] !whitespace-normal">{lg.newVal}</td>
                      <td>{lg.actor}</td>
                      <td className="font-mono text-[12px] text-[#595959]">{lg.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </QqtDialog>
  );
}

/**
 * 采购/销售订单企业级格式化打印预览弹窗（支持单张与多选批量切换打印）
 */
export function OrderPrintModal({ open, onClose, orders = [], isSupplier = false }) {
  const [activeIdx, setActiveIdx] = useState(0);
  if (!open || !orders.length) return null;
  const safeIdx = Math.min(activeIdx, orders.length - 1);
  const po = orders[safeIdx];
  const totals = calcOrderTotals(po.items || []);

  const handleDownloadHtml = () => {
    const rowsHtml = (po.items || [])
      .map(
        it =>
          `<tr><td>${it.lineNo}</td><td>${it.materialCode}</td><td>${it.materialName}</td><td>${it.materialSpec || ''}</td><td class="num">${it.orderQty} ${it.unit}</td><td class="num">${fmtNum(it.priceGross, 4)}</td><td class="num">${fmtNum((it.orderQty || 0) * (it.priceGross || 0), 2)}</td><td>${it.reqDate}</td></tr>`
      )
      .join('');
    downloadHtmlArchive(
      `${po.poNo}_V${po.version}.html`,
      `${po.poNo} 强盛科技采购订单`,
      `<h1>深圳强盛科技股份有限公司 · ${isSupplier ? '销售确认订单 (SO)' : '采购订单 (PO)'} · ${po.poNo} (V${po.version})</h1>
<div class="meta"><div><strong>采购方：</strong>${po.companyCode} (ELS: 31088801)</div><div><strong>供应商：</strong>${po.supplierName} (${po.supplierEls})</div>
<div><strong>订单日期：</strong>${po.poDate}</div><div><strong>付款条件：</strong>${po.paymentTerms} / ${po.paymentMethod}</div>
<div><strong>交货地址：</strong>${po.deliveryAddress}</div><div><strong>收货联系人：</strong>${po.receiver} ${po.receiverPhone}</div></div>
<table><thead><tr><th>行号</th><th>物料编码</th><th>物料名称</th><th>规格描述</th><th>数量</th><th>含税单价</th><th>含税金额</th><th>要求交期</th></tr></thead><tbody>${rowsHtml}</tbody></table>
<p style="text-align:right;font-size:15px"><strong>未税总额：¥${fmtNum(totals.totalNet, 2)} &nbsp;|&nbsp; 价税合计：¥${fmtNum(totals.totalGross, 2)}</strong></p>`
    );
  };

  return (
    <QqtDialog
      open={open}
      title={`${isSupplier ? '销售订单' : '采购订单'}打印预览 · 共 ${orders.length} 份`}
      width={940}
      onClose={onClose}
      footer={
        <div className="w-full flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {orders.length > 1 && orders.map((o, idx) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`px-2.5 py-1 text-[12px] rounded border ${
                  idx === safeIdx
                    ? 'bg-[#e6f7ff] border-[var(--qqt-primary)] text-[var(--qqt-primary)] font-semibold'
                    : 'bg-white border-[#d9d9d9] text-[#595959]'
                }`}
              >
                {o.poNo}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <QqtButton icon={Download} onClick={handleDownloadHtml}>导出HTML归档</QqtButton>
            <QqtButton tone="primary" icon={Printer} onClick={() => window.print()}>立即打印</QqtButton>
            <QqtButton onClick={onClose}>关 闭</QqtButton>
          </div>
        </div>
      }
    >
      <div className="border-2 border-[#262626] p-6 bg-white text-[#262626]">
        <div className="flex items-start justify-between border-b-2 border-[#262626] pb-3 mb-4">
          <div>
            <div className="text-[11px] text-[#8c8c8c] tracking-wider">SHENZHEN QIANGSHENG TECHNOLOGY CO., LTD.</div>
            <h3 className="text-[19px] font-bold m-0 mt-0.5">
              深圳强盛科技股份有限公司 · {isSupplier ? '销售协同订单' : '标准采购订单'}
            </h3>
          </div>
          <div className="text-right font-mono text-[12px] space-y-0.5">
            <div className="font-bold text-[14px]">{po.poNo}</div>
            <div>版本：V{po.version}.0 · 日期：{po.poDate}</div>
            <div>状态：{po.orderStatus} / {po.publishStatus}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[12.5px] bg-[#fafafa] border border-[#d9d9d9] p-3 mb-4">
          <div><strong>采购主体：</strong>{po.companyCode} (ELS: 31088801)</div>
          <div><strong>供方主体：</strong>{po.supplierName} (ELS: {po.supplierEls})</div>
          <div><strong>采购组织：</strong>{po.purchaseOrg}</div>
          <div><strong>付款条件：</strong>{po.paymentTerms} · {po.paymentMethod}</div>
          <div><strong>关联合同：</strong><span className="font-mono">{po.contractNo || '无框架合同'}</span></div>
          <div><strong>结算币别：</strong>{po.currency}（汇率 {po.exchangeRate || 1}）</div>
          <div className="col-span-2"><strong>收货地址：</strong>{po.deliveryAddress}（联系人：{po.receiver} {po.receiverPhone}）</div>
        </div>

        <table className="w-full border-collapse text-[12px] mb-4">
          <thead>
            <tr className="bg-[#f5f5f5]">
              <th className="border border-[#595959] p-1.5 text-center w-12">行号</th>
              <th className="border border-[#595959] p-1.5 w-32">物料编码</th>
              <th className="border border-[#595959] p-1.5">物料名称 / 规格</th>
              <th className="border border-[#595959] p-1.5 text-right w-24">订单数量</th>
              <th className="border border-[#595959] p-1.5 text-center w-14">税率</th>
              <th className="border border-[#595959] p-1.5 text-right w-24">含税单价</th>
              <th className="border border-[#595959] p-1.5 text-right w-28">含税金额</th>
              <th className="border border-[#595959] p-1.5 text-center w-24">要求交期</th>
            </tr>
          </thead>
          <tbody>
            {(po.items || []).map(it => (
              <tr key={it.lineNo}>
                <td className="border border-[#595959] p-1.5 text-center font-mono">{it.lineNo}</td>
                <td className="border border-[#595959] p-1.5 font-mono">{it.materialCode}</td>
                <td className="border border-[#595959] p-1.5">
                  <div className="font-medium">{it.materialName}</div>
                  <div className="text-[11px] text-[#595959]">{it.materialSpec}</div>
                </td>
                <td className="border border-[#595959] p-1.5 text-right font-mono">{it.orderQty} {it.unit}</td>
                <td className="border border-[#595959] p-1.5 text-center font-mono">{it.taxRate || 13}%</td>
                <td className="border border-[#595959] p-1.5 text-right font-mono">{fmtNum(it.priceGross, 4)}</td>
                <td className="border border-[#595959] p-1.5 text-right font-mono font-semibold">
                  {fmtNum((Number(it.orderQty) || 0) * (Number(it.priceGross) || 0), 2)}
                </td>
                <td className="border border-[#595959] p-1.5 text-center font-mono">{it.reqDate}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-between items-center bg-[#f6f9ff] border border-[#91d5ff] px-3.5 py-2 text-[12.5px] mb-5">
          <span>需方备注：{po.buyerRemark || '按强盛QST-IQC规范附CoC报告与外箱QR码交货'}</span>
          <span className="font-mono shrink-0 ml-4">
            未税合计：<strong>¥{fmtNum(totals.totalNet, 2)}</strong> &nbsp;|&nbsp;
            价税合计：<strong className="text-[15px] text-[#0958d9]">¥{fmtNum(totals.totalGross, 2)}</strong>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-6 pt-3 border-t border-dashed border-[#8c8c8c] text-[12px] text-[#595959]">
          <div>采购制单人：{po.buyerOwner}</div>
          <div>采购主管核准：________________</div>
          <div>供应商签章确认：{po.sellerOwner || '________________'}</div>
        </div>
      </div>
    </QqtDialog>
  );
}

/**
 * 采购订单按行版本快速升版弹窗（支持独立修改每行数量/含税单价/要求交期，亦可一键进入全表单变更冻结编辑模式）
 */
export function PoUpgradeModal({ open, onClose, po, onQuickUpgrade, onStartFullEdit }) {
  const [lineDrafts, setLineDrafts] = useState(() =>
    (po?.items || []).map(it => ({
      lineNo: it.lineNo,
      materialCode: it.materialCode,
      materialName: it.materialName,
      unit: it.unit,
      taxRate: it.taxRate || 13,
      orderQty: it.orderQty,
      priceGross: it.priceGross,
      reqDate: it.reqDate,
    }))
  );
  const [note, setNote] = useState('协商一致调整交期/单价升版发布');

  if (!open || !po) return null;

  const patchLine = (lineNo, patch) => {
    setLineDrafts(prev => prev.map(l => (l.lineNo === lineNo ? { ...l, ...patch } : l)));
  };

  return (
    <QqtDialog
      open={open}
      title={`订单版本升级 · ${po.poNo} (当前 V${po.version} → V${Number(po.version) + 1})`}
      width={860}
      onClose={onClose}
      footer={
        <div className="w-full flex items-center justify-between flex-wrap gap-2">
          {onStartFullEdit ? (
            <QqtButton icon={ArrowRightLeft} onClick={() => { onStartFullEdit(po); onClose?.(); }}>
              冻结订单进入全字段编辑态
            </QqtButton>
          ) : <span />}
          <div className="flex items-center gap-2">
            <QqtButton onClick={onClose}>取 消</QqtButton>
            <QqtButton
              tone="primary"
              icon={RefreshCw}
              onClick={() => {
                onQuickUpgrade?.({ lineUpdates: lineDrafts, note: note.trim() || '版本升版发布' });
                onClose?.();
              }}
            >
              确认升版至 V{Number(po.version) + 1} 并变更发布
            </QqtButton>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="px-3 py-2 bg-[#e6f7ff] border border-[#91d5ff] rounded-[2px] text-[12px] text-[#0958d9]">
          提示：可直接按行修订数量、含税单价（按各自税率自动反算未税单价）及要求交期并一键升版发布；系统将自动留存 V{po.version} 快照供双端【版本对比】查看。
        </div>
        <div className="qqt-table-wrap">
          <table className="qqt-table">
            <thead>
              <tr>
                <th className="w-12 text-center">行号</th>
                <th className="w-32">物料编码</th>
                <th>物料名称</th>
                <th className="w-28 text-right is-editable-col">✎ 订单数量</th>
                <th className="w-32 text-right is-editable-col">✎ 含税单价</th>
                <th className="w-36 is-editable-col">✎ 要求交期</th>
              </tr>
            </thead>
            <tbody>
              {lineDrafts.map(ln => (
                <tr key={ln.lineNo}>
                  <td className="text-center font-mono">{ln.lineNo}</td>
                  <td className="font-mono">{ln.materialCode}</td>
                  <td>{ln.materialName}</td>
                  <td className="is-editable-col">
                    <input
                      type="number"
                      min={1}
                      value={ln.orderQty}
                      onChange={e => patchLine(ln.lineNo, { orderQty: Math.max(1, Number(e.target.value) || 1) })}
                      className="qqt-input h-[26px] w-full text-right text-[12px]"
                    />
                  </td>
                  <td className="is-editable-col">
                    <input
                      type="number"
                      step="0.01"
                      min={0.01}
                      value={ln.priceGross}
                      onChange={e => patchLine(ln.lineNo, { priceGross: Math.max(0.01, Number(e.target.value) || 0) })}
                      className="qqt-input h-[26px] w-full text-right text-[12px]"
                    />
                  </td>
                  <td className="is-editable-col">
                    <input
                      type="date"
                      value={ln.reqDate}
                      onChange={e => patchLine(ln.lineNo, { reqDate: e.target.value })}
                      className="qqt-input h-[26px] w-full text-[12px]"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <label className="block text-[12.5px] text-[#595959] mb-1">版本变更说明：</label>
          <input
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="请填写升版原因（将写入变更记录并推送给供应商）"
            className="qqt-input w-full"
          />
        </div>
      </div>
    </QqtDialog>
  );
}

/**
 * SAP ERP 真实同步确认弹窗（彻底消灭纯 toast 假推送）
 */
export function ErpSyncOrderModal({ open, onClose, rows = [], onConfirmSync }) {
  if (!open) return null;
  return (
    <QqtDialog
      open={open}
      title={`推送采购订单至 SAP ERP (${rows.length} 条)`}
      width={680}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton
            tone="primary"
            icon={CheckCircle2}
            disabled={!rows.length}
            onClick={() => {
              onConfirmSync?.(rows.map(r => r.id));
              onClose?.();
            }}
          >
            确认调用 BAPI_PO_CREATE1 同步
          </QqtButton>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-[12.5px] bg-[#f6ffed] border border-[#b7eb8f] text-[#389e0d] px-3 py-2 rounded-[2px]">
          <Server size={15} />
          <span>目标接口：SAP S/4HANA · BAPI_PO_CREATE1（回写 SAP 采购凭证号 EBELN 并写入系统操作日志）</span>
        </div>
        <div className="qqt-table-wrap max-h-[260px]">
          <table className="qqt-table">
            <thead>
              <tr>
                <th className="w-36">订单号</th>
                <th>供应商</th>
                <th className="w-24 text-center">订单状态</th>
                <th className="w-28 text-center">当前同步状态</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="font-mono">{r.poNo}</td>
                  <td>{r.supplierName}</td>
                  <td className="text-center"><QqtStatusBadge value={r.orderStatus} /></td>
                  <td className="text-center"><QqtStatusBadge value={r.erpSync || '待推送ERP'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </QqtDialog>
  );
}
