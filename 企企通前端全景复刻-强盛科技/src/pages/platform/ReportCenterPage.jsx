import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Download, Printer, RotateCcw, Search,
} from 'lucide-react';
import { exportRowsToCsv, QqtDataTable } from '../../components/DataGrid';
import { QqtButton, QqtCheckbox, QqtEmpty } from '../../components/Primitives';
import { CHART_PALETTE, QqtBarLineChart, QqtDonutChart, QqtHorizontalBarChart, QqtRadarChart } from '../../components/ChartKit';
import { fmtNum, QqtGradeBadge, QqtStatusBadge } from '../../components/StatusBadge';
import { calcOrderTotals, TODAY, useSrmStore } from '../../store/srmStore';

const REPORT_META = {
  rptSupplierInfo: { title: '供应商信息汇总报表', placeholder: '输入ELS/ERP/名称/信用代码/负责人' },
  rptPoAmount: { title: '供应商采购订单金额汇总表', placeholder: '输入供应商ELS/ERP/名称或月份(如2026-11)' },
  rptPoDetail: { title: '采购订单执行明细报表', placeholder: '输入采购订单号/供应商/物料编码或名称' },
  rptPaidAmount: { title: '供应商已付款金额统计报表', placeholder: '输入付款单号/供应商ELS/名称/款项类型' },
  rptUnpaidAmount: { title: '未付款金额账龄统计表', placeholder: '输入对账单号/供应商ELS/名称/账龄区间' },
  rptSupplierPerf: { title: '供应商绩效考核报表', placeholder: '输入报告单号/供应商ELS/名称/绩效等级' },
  rptPerfRadar: { title: '绩效评价维度分析雷达图', placeholder: '按供应商ELS/名称筛选参评供应商' },
  rptCostDown: { title: '采供降本额统计报表', placeholder: '输入采购负责人/月份/关联单号或物料' },
};

const RADAR_AXES = [
  { key: 'cert', label: '物料认证合格度' },
  { key: 'cost', label: '成本' },
  { key: 'event', label: '重大事件零违规' },
  { key: 'delivery', label: '交付' },
  { key: 'tech', label: '技术' },
  { key: 'service', label: '服务' },
  { key: 'batch', label: '批次合格率达标' },
  { key: 'quality', label: '质量' },
];

const SCALE_MODES = [
  { key: '90', label: '90% 紧凑', cls: 'text-[11.5px] leading-snug' },
  { key: '100', label: '100% 标准', cls: 'text-[12.5px] leading-normal' },
  { key: '110', label: '110% 舒适', cls: 'text-[13.5px] leading-relaxed' },
];

function diffDaysFromToday(dateStr) {
  if (!dateStr) return 0;
  const t1 = Date.parse(`${TODAY}T00:00:00Z`);
  const t2 = Date.parse(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.max(0, Math.floor((t1 - t2) / 86400000));
}

function resolveAgingBucket(days) {
  if (days <= 30) return '0-30天';
  if (days <= 60) return '31-60天';
  if (days <= 90) return '61-90天';
  return '90天+';
}

function agingBucketTone(bucket) {
  if (bucket === '0-30天') return 'success';
  if (bucket === '31-60天') return 'info';
  if (bucket === '61-90天') return 'warning';
  return 'danger';
}

function avgRadarScore(sup) {
  const vals = RADAR_AXES.map(a => Number(sup.radarScores?.[a.key]) || 0);
  return vals.reduce((s, n) => s + n, 0) / RADAR_AXES.length;
}

function JimuPager({ page, pageSize, total, onPageChange, onPageSizeChange }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const [inputVal, setInputVal] = useState(String(safePage));
  const [editing, setEditing] = useState(false);

  const startIdx = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(total, safePage * pageSize);

  const commitJump = raw => {
    const num = Math.max(1, Math.min(totalPages, Number(raw) || 1));
    onPageChange(num);
    setInputVal(String(num));
    setEditing(false);
  };

  return (
    <div className="px-4 py-2.5 border-t border-[#e8e8e8] bg-[#fafafa] flex items-center justify-between gap-3 flex-wrap text-[12px] text-[#595959]">
      <div className="font-mono text-[#8c8c8c]">
        {total > 0 ? `当前显示第 ${startIdx} - ${endIdx} 条，共 ${total} 条记录` : '共 0 条记录'}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(1)}
          className="qqt-btn h-7 px-2 text-[12px] disabled:opacity-40"
        >
          <ChevronsLeft size={13} /> 首页
        </button>
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="qqt-btn h-7 px-2 text-[12px] disabled:opacity-40"
        >
          <ChevronLeft size={13} /> 上一页
        </button>
        <span className="inline-flex items-center gap-1 px-1">
          <input
            type="number"
            aria-label="当前页码"
            min={1}
            max={totalPages}
            value={editing ? inputVal : String(safePage)}
            onFocus={() => {
              setEditing(true);
              setInputVal(String(safePage));
            }}
            onChange={e => setInputVal(e.target.value)}
            onBlur={() => commitJump(inputVal)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                commitJump(inputVal);
                e.currentTarget.blur();
              }
            }}
            className="qqt-input w-12 h-7 text-center px-1 font-mono"
          />
          <span className="font-mono text-[#8c8c8c]">/ {totalPages}</span>
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="qqt-btn h-7 px-2 text-[12px] disabled:opacity-40"
        >
          下一页 <ChevronRight size={13} />
        </button>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(totalPages)}
          className="qqt-btn h-7 px-2 text-[12px] disabled:opacity-40"
        >
          末页 <ChevronsRight size={13} />
        </button>
        <select
          aria-label="每页显示条数"
          value={pageSize}
          onChange={e => {
            onPageSizeChange(Number(e.target.value));
            onPageChange(1);
          }}
          className="qqt-select h-7 text-[12px] px-2 ml-1"
        >
          <option value={5}>每页 5 条</option>
          <option value={10}>每页 10 条</option>
          <option value={20}>每页 20 条</option>
          <option value={50}>每页 50 条</option>
        </select>
      </div>
    </div>
  );
}

export function ReportCenterPage({ ctx }) {
  const { pageKey, onElsClick, navigate, notify } = ctx;
  const { state } = useSrmStore();

  const [queryOpen, setQueryOpen] = useState(true);
  const [kw, setKw] = useState('');
  const [scaleMode, setScaleMode] = useState('100');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const suppliers = state.suppliers || [];
  const purchaseOrders = state.purchaseOrders || [];
  const paymentApplies = state.paymentApplies || [];
  const reconciliations = state.reconciliations || [];
  const enquiries = state.enquiries || [];
  const priceRecords = state.priceRecords || [];
  const ebiddings = state.ebiddings || [];
  const perfReports = state.performance?.reports || [];

  const [pickedRadarEls, setPickedRadarEls] = useState(() =>
    suppliers.slice(0, 5).map(s => s.elsAccount)
  );

  // 切换报表时重置页码与搜索关键词，避免跨表污染
  useEffect(() => {
    setPage(1);
    setKw('');
  }, [pageKey]);

  const term = kw.trim().toLowerCase();
  const matchText = (...vals) => !term || vals.some(v => String(v ?? '').toLowerCase().includes(term));

  const supMap = useMemo(() => {
    const map = {};
    suppliers.forEach(s => {
      map[s.elsAccount] = s;
    });
    return map;
  }, [suppliers]);

  // 1. 供应商信息汇总
  const supplierInfoRows = useMemo(
    () =>
      suppliers
        .filter(s =>
          matchText(s.elsAccount, s.erpCode, s.name, s.shortName, s.creditCode, s.stage, s.accessCategories, s.createdBy, s.perfGrade)
        )
        .map(s => ({
          ...s,
          frozenText: s.frozenModules?.length ? `已冻结(${s.frozenModules.length}项)` : '正常',
        })),
    [suppliers, term]
  );

  // 2. 采购订单金额统计（真实按 供应商 + 下单月份 聚合）
  const poAmountAgg = useMemo(() => {
    const bucketMap = new Map();
    purchaseOrders.forEach(po => {
      const month = String(po.poDate || TODAY).slice(0, 7);
      const key = `${po.supplierEls}__${month}`;
      const sup = supMap[po.supplierEls];
      const { totalGross, totalNet } = calcOrderTotals(po.items || []);
      const qty = (po.items || []).reduce((s, it) => s + (Number(it.orderQty) || 0), 0);

      if (!bucketMap.has(key)) {
        bucketMap.set(key, {
          id: key,
          supplierEls: po.supplierEls,
          supplierErp: sup?.erpCode || '—',
          supplierName: po.supplierName || sup?.name || po.supplierEls,
          shortName: sup?.shortName || po.supplierName || po.supplierEls,
          orderMonth: month,
          poCount: 0,
          poNos: [],
          totalGross: 0,
          totalNet: 0,
          totalQty: 0,
        });
      }
      const row = bucketMap.get(key);
      row.poCount += 1;
      row.poNos.push(po.poNo);
      row.totalGross = Number((row.totalGross + totalGross).toFixed(4));
      row.totalNet = Number((row.totalNet + totalNet).toFixed(4));
      row.totalQty = Number((row.totalQty + qty).toFixed(2));
    });

    const list = Array.from(bucketMap.values())
      .filter(r => matchText(r.supplierEls, r.supplierErp, r.supplierName, r.orderMonth, r.poNos.join(',')))
      .sort((a, b) => a.supplierEls.localeCompare(b.supplierEls) || b.orderMonth.localeCompare(a.orderMonth));

    // 右侧图表数据 100% 源自同一聚合表按供应商汇总
    const chartMap = new Map();
    list.forEach(r => {
      if (!chartMap.has(r.supplierEls)) {
        chartMap.set(r.supplierEls, {
          els: r.supplierEls,
          label: r.shortName.replace(/[（(][^）)]*[）)]$/, ''),
          subLabel: r.supplierEls,
          value: 0,
          lineValue: 0,
        });
      }
      const entry = chartMap.get(r.supplierEls);
      entry.value = Number((entry.value + r.totalGross).toFixed(2));
      entry.lineValue = Number((entry.lineValue + r.totalQty).toFixed(2));
    });
    const chartData = Array.from(chartMap.values()).sort((a, b) => b.value - a.value);

    return { rows: list, chartData };
  }, [purchaseOrders, supMap, term]);

  // 3. 采购订单执行明细
  const poDetailRows = useMemo(
    () =>
      purchaseOrders
        .flatMap(p =>
          (p.items || []).map(i => ({
            id: `${p.poNo}-${i.lineNo}`,
            poNo: p.poNo,
            poDate: p.poDate,
            supplierEls: p.supplierEls,
            supplierName: p.supplierName,
            materialCode: i.materialCode,
            materialName: i.materialName,
            orderQty: Number(i.orderQty) || 0,
            shippedQty: Number(i.shippedQty) || 0,
            receivedQty: Number(i.receivedQty) || 0,
            priceGross: Number(i.priceGross) || 0,
            amount: Number(((Number(i.orderQty) || 0) * (Number(i.priceGross) || 0)).toFixed(2)),
            orderStatus: p.orderStatus,
            deliveryStatus: p.deliveryStatus,
          }))
        )
        .filter(r => matchText(r.poNo, r.supplierEls, r.supplierName, r.materialCode, r.materialName, r.orderStatus, r.deliveryStatus)),
    [purchaseOrders, term]
  );

  // 4. 已付款金额统计（仅 status === '已付清'）
  const paidRows = useMemo(
    () =>
      paymentApplies
        .filter(p => p.status === '已付清')
        .filter(p => matchText(p.paNo, p.supplierEls, p.supplierName, p.payType, p.sourceDocNo, p.applyDate)),
    [paymentApplies, term]
  );

  const paidChartData = useMemo(() => {
    const bySup = new Map();
    paidRows.forEach(p => {
      const key = p.supplierEls;
      if (!bySup.has(key)) {
        bySup.set(key, {
          els: key,
          label: `${supMap[key]?.shortName || p.supplierName} (${key})`,
          value: 0,
        });
      }
      bySup.get(key).value = Number((bySup.get(key).value + (Number(p.amountGross) || 0)).toFixed(2));
    });
    return Array.from(bySup.values()).sort((a, b) => b.value - a.value);
  }, [paidRows, supMap]);

  // 5. 未付款金额账龄统计表
  const unpaidRows = useMemo(
    () =>
      reconciliations
        .filter(r => r.status !== '已作废' && Number(r.unpaidAmount) > 0)
        .map(r => {
          const agingDays = diffDaysFromToday(r.endDate || r.startDate);
          const agingBucket = resolveAgingBucket(agingDays);
          return {
            ...r,
            agingDays,
            agingBucket,
          };
        })
        .filter(r => matchText(r.reconNo, r.supplierEls, r.supplierName, r.agingBucket, r.status, r.paymentTerms)),
    [reconciliations, term]
  );

  const unpaidAgingDonut = useMemo(() => {
    const buckets = [
      { label: '0-30天', value: 0, count: 0, color: '#52C41A' },
      { label: '31-60天', value: 0, count: 0, color: '#1890FF' },
      { label: '61-90天', value: 0, count: 0, color: '#FA8C16' },
      { label: '90天+', value: 0, count: 0, color: '#F5222D' },
    ];
    const map = Object.fromEntries(buckets.map(b => [b.label, b]));
    unpaidRows.forEach(r => {
      const b = map[r.agingBucket];
      if (b) {
        b.value = Number((b.value + (Number(r.unpaidAmount) || 0)).toFixed(2));
        b.count += 1;
      }
    });
    const totalUnpaid = unpaidRows.reduce((s, r) => s + (Number(r.unpaidAmount) || 0), 0);
    return {
      totalUnpaid,
      donutData: buckets.map(b => ({
        label: `${b.label} (${b.count}笔)`,
        value: Number((b.value / 10000).toFixed(2)),
        rawAmount: b.value,
        color: b.color,
      })),
    };
  }, [unpaidRows]);

  // 6. 供应商绩效考核报表
  const perfReportRows = useMemo(
    () =>
      perfReports.filter(r =>
        matchText(r.bgNo, r.ptNo, r.supplierEls, r.supplierErp, r.supplierName, r.periodRange, r.grade, r.orgName, r.perfTplName)
      ),
    [perfReports, term]
  );

  // 7. 绩效雷达图
  const filteredRadarSuppliers = useMemo(
    () => suppliers.filter(s => matchText(s.elsAccount, s.name, s.shortName, s.perfGrade, s.stage)),
    [suppliers, term]
  );

  const activeRadarSuppliers = useMemo(
    () => filteredRadarSuppliers.filter(s => pickedRadarEls.includes(s.elsAccount)),
    [filteredRadarSuppliers, pickedRadarEls]
  );

  const radarSeries = useMemo(
    () =>
      activeRadarSuppliers.map((sup, idx) => ({
        id: sup.elsAccount,
        name: `${sup.shortName || sup.name} (${sup.elsAccount})`,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
        values: sup.radarScores || {},
      })),
    [activeRadarSuppliers]
  );

  // 8. 采供降本额统计（100% 源自真实 state.enquiries + state.priceRecords + state.ebiddings）
  const costDownData = useMemo(() => {
    const details = [];

    // 来源 A：询价单 state.enquiries（对比目标含税单价与中标/最低有效报价含税单价 × 数量）
    enquiries.forEach(enq => {
      const month = String(enq.rfqDate || enq.publishTime || TODAY).slice(0, 7);
      const owner = enq.publisher || '未指定采购员';
      (enq.items || []).forEach(item => {
        const targetPrice = Number(item.targetPrice) || 0;
        const qty = Number(item.qty) || 0;
        if (targetPrice <= 0 || qty <= 0) return;
        const itemQuotes = (enq.quotes || []).filter(
          q => q.materialCode === item.materialCode && Number(q.priceGross) > 0
        );
        if (!itemQuotes.length) return;
        const accepted = itemQuotes.find(q => q.awardState === '接受');
        const best = accepted || itemQuotes.reduce((min, q) => (Number(q.priceGross) < Number(min.priceGross) ? q : min), itemQuotes[0]);
        const actualPrice = Number(best.priceGross) || 0;
        const baselineAmount = Number((targetPrice * qty).toFixed(2));
        const actualAmount = Number((actualPrice * qty).toFixed(2));
        const savedAmount = Number((baselineAmount - actualAmount).toFixed(2));
        const savedRate = baselineAmount > 0 ? Number(((savedAmount / baselineAmount) * 100).toFixed(2)) : 0;
        details.push({
          id: `ENQ-${enq.rfqNo}-${item.lineNo}`,
          sourceType: accepted ? '询价定标' : '询价报价',
          docNo: enq.rfqNo,
          route: 'enquiries',
          owner,
          month,
          materialCode: item.materialCode,
          materialName: item.materialName,
          qty,
          baselinePrice: targetPrice,
          actualPrice,
          baselineAmount,
          actualAmount,
          savedAmount,
          savedRate,
        });
      });
    });

    // 来源 B：价格主数据 state.priceRecords（对比现行生效价与同物料历史失效价 × PO订单量或MOQ）
    const poQtyByMat = {};
    purchaseOrders.forEach(po => {
      (po.items || []).forEach(it => {
        poQtyByMat[it.materialCode] = (poQtyByMat[it.materialCode] || 0) + (Number(it.orderQty) || 0);
      });
    });

    const expiredByMat = {};
    priceRecords
      .filter(p => p.status === '失效')
      .forEach(p => {
        if (!expiredByMat[p.materialCode] || Number(p.priceGross) > Number(expiredByMat[p.materialCode].priceGross)) {
          expiredByMat[p.materialCode] = p;
        }
      });

    priceRecords
      .filter(p => p.status === '生效')
      .forEach(p => {
        const hist = expiredByMat[p.materialCode];
        if (!hist) return;
        const baselinePrice = Number(hist.priceGross) || 0;
        const actualPrice = Number(p.priceGross) || 0;
        const qty = poQtyByMat[p.materialCode] || Number(p.minOrderQty) || 1000;
        const baselineAmount = Number((baselinePrice * qty).toFixed(2));
        const actualAmount = Number((actualPrice * qty).toFixed(2));
        const savedAmount = Number((baselineAmount - actualAmount).toFixed(2));
        const savedRate = baselineAmount > 0 ? Number(((savedAmount / baselineAmount) * 100).toFixed(2)) : 0;
        details.push({
          id: `PC-${p.recordNo}`,
          sourceType: '价格记录对比',
          docNo: p.recordNo,
          route: 'priceRecords',
          owner: p.createdBy || '未指定采购员',
          month: String(p.validFrom || p.createdDate || TODAY).slice(0, 7),
          materialCode: p.materialCode,
          materialName: p.materialName,
          qty,
          baselinePrice,
          actualPrice,
          baselineAmount,
          actualAmount,
          savedAmount,
          savedRate,
        });
      });

    // 来源 C：反向竞价 state.ebiddings（对比起拍单价与当前最优/授标单价 × 数量）
    ebiddings.forEach(eb => {
      const month = String(eb.startTime || TODAY).slice(0, 7);
      const owner = eb.owner || '未指定采购员';
      (eb.items || []).forEach(item => {
        const startPrice = Number(item.startPrice) || 0;
        const bestPrice = Number(item.currentBest) || 0;
        const qty = Number(item.qty) || 0;
        if (startPrice <= 0 || bestPrice <= 0 || qty <= 0) return;
        const baselineAmount = Number((startPrice * qty).toFixed(2));
        const actualAmount = Number((bestPrice * qty).toFixed(2));
        const savedAmount = Number((baselineAmount - actualAmount).toFixed(2));
        const savedRate = baselineAmount > 0 ? Number(((savedAmount / baselineAmount) * 100).toFixed(2)) : 0;
        details.push({
          id: `EB-${eb.ebNo}-${item.lineNo}`,
          sourceType: eb.status === '已授标' ? '竞价授标' : '竞价进行中',
          docNo: eb.ebNo,
          route: 'ebiddings',
          owner,
          month,
          materialCode: item.materialCode,
          materialName: item.materialName,
          qty,
          baselinePrice: startPrice,
          actualPrice: bestPrice,
          baselineAmount,
          actualAmount,
          savedAmount,
          savedRate,
        });
      });
    });

    const filteredDetails = details.filter(d =>
      matchText(d.owner, d.month, d.docNo, d.sourceType, d.materialCode, d.materialName)
    );

    // 按采购员 + 月份聚合汇总
    const aggMap = new Map();
    filteredDetails.forEach(d => {
      const key = `${d.owner}__${d.month}`;
      if (!aggMap.has(key)) {
        aggMap.set(key, {
          id: key,
          owner: d.owner,
          month: d.month,
          docCount: 0,
          docs: [],
          baselineAmount: 0,
          actualAmount: 0,
          savedAmount: 0,
          savedRate: 0,
        });
      }
      const g = aggMap.get(key);
      g.docCount += 1;
      if (!g.docs.some(x => x.docNo === d.docNo)) {
        g.docs.push({ docNo: d.docNo, route: d.route });
      }
      g.baselineAmount = Number((g.baselineAmount + d.baselineAmount).toFixed(2));
      g.actualAmount = Number((g.actualAmount + d.actualAmount).toFixed(2));
      g.savedAmount = Number((g.savedAmount + d.savedAmount).toFixed(2));
      g.savedRate = g.baselineAmount > 0 ? Number(((g.savedAmount / g.baselineAmount) * 100).toFixed(2)) : 0;
    });

    const summaryRows = Array.from(aggMap.values()).sort(
      (a, b) => b.month.localeCompare(a.month) || b.savedAmount - a.savedAmount
    );

    // 按采购员汇总降本排行图
    const buyerRankMap = new Map();
    filteredDetails.forEach(d => {
      buyerRankMap.set(d.owner, Number(((buyerRankMap.get(d.owner) || 0) + d.savedAmount).toFixed(2)));
    });
    const buyerRankChart = Array.from(buyerRankMap.entries())
      .map(([owner, value]) => ({ label: owner, value }))
      .sort((a, b) => b.value - a.value);

    return { summaryRows, details: filteredDetails, buyerRankChart };
  }, [enquiries, priceRecords, purchaseOrders, ebiddings, term]);

  // 统一计算当前报表的完整数据行、导出列定义，并应用真实分页
  const activeDataset = useMemo(() => {
    switch (pageKey) {
      case 'rptSupplierInfo':
        return {
          rows: supplierInfoRows,
          exportCols: [
            { key: 'elsAccount', title: '供应商ELS' },
            { key: 'erpCode', title: '供应商ERP' },
            { key: 'name', title: '供应商名称' },
            { key: 'enterpriseNature', title: '企业类型' },
            { key: 'legalPerson', title: '企业法人' },
            { key: 'creditCode', title: '统一社会信用代码' },
            { key: 'regCapital', title: '注册资本' },
            { key: 'foundDate', title: '成立日期' },
            { key: 'sourceWay', title: '来源类型' },
            { key: 'stage', title: '供应商状态' },
            { key: 'frozenText', title: '冻结状态' },
            { key: 'accessCategories', title: '准入品类' },
            { key: 'createdBy', title: '负责人' },
            { key: 'perfGrade', title: '绩效等级' },
          ],
        };
      case 'rptPoAmount':
        return {
          rows: poAmountAgg.rows,
          exportCols: [
            { key: 'supplierEls', title: '供应商ELS账号' },
            { key: 'supplierErp', title: '供应商ERP编码' },
            { key: 'supplierName', title: '供应商名称' },
            { key: 'orderMonth', title: '下单月份' },
            { key: 'poCount', title: '订单笔数' },
            { key: 'totalGross', title: '采购订单含税金额合计(元)' },
            { key: 'totalNet', title: '采购订单不含税金额合计(元)' },
            { key: 'totalQty', title: '订单数量合计' },
          ],
        };
      case 'rptPoDetail':
        return {
          rows: poDetailRows,
          exportCols: [
            { key: 'poNo', title: '采购订单号' },
            { key: 'poDate', title: '订单日期' },
            { key: 'supplierEls', title: '供应商ELS' },
            { key: 'supplierName', title: '供应商名称' },
            { key: 'materialCode', title: '物料编码' },
            { key: 'materialName', title: '物料名称' },
            { key: 'orderQty', title: '订单数量' },
            { key: 'shippedQty', title: '已发货数' },
            { key: 'receivedQty', title: '已收货数' },
            { key: 'priceGross', title: '含税单价' },
            { key: 'amount', title: '价税合计' },
            { key: 'orderStatus', title: '订单状态' },
            { key: 'deliveryStatus', title: '交货状态' },
          ],
        };
      case 'rptPaidAmount':
        return {
          rows: paidRows,
          exportCols: [
            { key: 'paNo', title: '付款申请单号' },
            { key: 'supplierEls', title: '供应商ELS' },
            { key: 'supplierName', title: '供应商名称' },
            { key: 'payType', title: '款项类型' },
            { key: 'payMethod', title: '付款方式' },
            { key: 'applyDate', title: '付款日期' },
            { key: 'sourceDocNo', title: '来源单号' },
            { key: 'amountGross', title: '已付款含税金额(元)' },
            { key: 'status', title: '付款状态' },
          ],
        };
      case 'rptUnpaidAmount':
        return {
          rows: unpaidRows,
          exportCols: [
            { key: 'reconNo', title: '对账单号' },
            { key: 'supplierEls', title: '供应商ELS' },
            { key: 'supplierName', title: '供应商名称' },
            { key: 'endDate', title: '对账截止日期' },
            { key: 'agingDays', title: '账龄天数' },
            { key: 'agingBucket', title: '账龄区间' },
            { key: 'payableAmount', title: '对账应付总额(元)' },
            { key: 'unpaidAmount', title: '未付款余额(元)' },
            { key: 'paymentTerms', title: '账期条款' },
            { key: 'status', title: '对账状态' },
          ],
        };
      case 'rptSupplierPerf':
        return {
          rows: perfReportRows,
          exportCols: [
            { key: 'bgNo', title: '绩效报告单号' },
            { key: 'ptNo', title: '考评单号' },
            { key: 'supplierEls', title: '供应商ELS' },
            { key: 'supplierErp', title: '供应商ERP' },
            { key: 'supplierName', title: '供应商名称' },
            { key: 'period', title: '考核周期' },
            { key: 'periodRange', title: '考核时间范围' },
            { key: 'score', title: '绩效得分' },
            { key: 'grade', title: '绩效等级' },
            { key: 'orgName', title: '绩效组织名称' },
            { key: 'perfTplName', title: '绩效模板名称' },
            { key: 'publishStatus', title: '发布状态' },
          ],
        };
      case 'rptPerfRadar':
        return {
          rows: activeRadarSuppliers.map(s => ({
            id: s.elsAccount,
            elsAccount: s.elsAccount,
            name: s.name,
            perfGrade: s.perfGrade,
            avgScore: Number(avgRadarScore(s).toFixed(1)),
            ...Object.fromEntries(RADAR_AXES.map(a => [a.key, Number(s.radarScores?.[a.key]) || 0])),
          })),
          exportCols: [
            { key: 'elsAccount', title: '供应商ELS' },
            { key: 'name', title: '供应商名称' },
            { key: 'perfGrade', title: '绩效等级' },
            { key: 'avgScore', title: '八维均分' },
            ...RADAR_AXES.map(a => ({ key: a.key, title: a.label })),
          ],
        };
      case 'rptCostDown':
        return {
          rows: costDownData.summaryRows,
          exportCols: [
            { key: 'owner', title: '采购负责人' },
            { key: 'month', title: '统计月份' },
            { key: 'docCount', title: '关联单据/明细数' },
            { key: 'docsText', title: '关联业务单号', exportValue: r => (r.docs || []).map(x => x.docNo).join('; ') },
            { key: 'baselineAmount', title: '目标/历史基线金额(元)' },
            { key: 'actualAmount', title: '实际中标/执行金额(元)' },
            { key: 'savedAmount', title: '真实降本额(元)' },
            { key: 'savedRate', title: '降本率(%)' },
          ],
        };
      default:
        return { rows: [], exportCols: [] };
    }
  }, [pageKey, supplierInfoRows, poAmountAgg.rows, poDetailRows, paidRows, unpaidRows, perfReportRows, activeRadarSuppliers, costDownData.summaryRows]);

  const totalRows = activeDataset.rows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pagedRows = useMemo(
    () => activeDataset.rows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [activeDataset.rows, safePage, pageSize]
  );

  // 计算 rptPoAmount 当前页纵向 rowSpan 合并元数据
  const poAmountSpans = useMemo(() => {
    if (pageKey !== 'rptPoAmount') return [];
    const spans = new Array(pagedRows.length).fill(0);
    let i = 0;
    while (i < pagedRows.length) {
      let j = i + 1;
      while (j < pagedRows.length && pagedRows[j].supplierEls === pagedRows[i].supplierEls) {
        j += 1;
      }
      spans[i] = j - i;
      i = j;
    }
    return spans;
  }, [pageKey, pagedRows]);

  const meta = REPORT_META[pageKey] || { title: '积木报表中心', placeholder: '输入关键字过滤' };
  const scaleCfg = SCALE_MODES.find(m => m.key === scaleMode) || SCALE_MODES[1];
  const cellPadCls = scaleMode === '90' ? '!py-1.5 !px-2' : scaleMode === '110' ? '!py-2.5 !px-3.5' : '!py-2 !px-3';

  const handleExport = () => {
    if (!activeDataset.rows.length) {
      notify?.('当前筛选条件下无可导出数据', 'warn');
      return;
    }
    exportRowsToCsv(`${meta.title}_${TODAY}`, activeDataset.exportCols, activeDataset.rows);
    notify?.(`已导出「${meta.title}」共 ${activeDataset.rows.length} 条记录`);
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const openSourceDoc = docNo => {
    if (!docNo) return;
    if (docNo.startsWith('PO')) navigate('purchaseOrders', docNo);
    else if (docNo.startsWith('PR') || docNo.startsWith('SR')) navigate('reconciliations', docNo);
    else if (docNo.startsWith('PA')) navigate('paymentApplies', docNo);
    else if (docNo.startsWith('PE')) navigate('enquiries', docNo);
    else if (docNo.startsWith('EB')) navigate('ebiddings', docNo);
    else if (docNo.startsWith('PC')) navigate('priceRecords', docNo);
  };

  return (
    <div className="qqt-card overflow-hidden">
      {/* JimuReport 顶部工具栏与查询栏 */}
      <div className="border-b border-[#e8e8e8] bg-[#fafafa]">
        <div className="px-3.5 py-2 flex items-center justify-between border-b border-[#ececec] flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setQueryOpen(v => !v)}
            className="inline-flex items-center gap-1 border-0 bg-transparent text-[12.5px] font-medium text-[#333] p-0"
          >
            {queryOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>查询条件栏</span>
          </button>
          <span className="text-[11.5px] text-[#8c8c8c] font-mono">
            JimuReport Engine · /els/report/jmreport/view/{pageKey}
          </span>
        </div>

        {queryOpen && (
          <form
            onSubmit={e => {
              e.preventDefault();
              setPage(1);
            }}
            className="px-4 py-2.5 bg-white flex items-center gap-3 flex-wrap border-b border-[#ececec]"
          >
            <label className="inline-flex items-center gap-2 text-[12.5px]">
              <span className="text-[#595959] shrink-0">关键字筛选：</span>
              <input
                value={kw}
                onChange={e => {
                  setKw(e.target.value);
                  setPage(1);
                }}
                placeholder={meta.placeholder}
                className="qqt-input w-[320px] max-w-full"
              />
            </label>
            <QqtButton type="submit" tone="primary" icon={Search}>查询</QqtButton>
            <QqtButton
              icon={RotateCcw}
              onClick={() => {
                setKw('');
                setPage(1);
              }}
            >
              重置
            </QqtButton>
          </form>
        )}

        <div className="px-4 py-2 flex items-center justify-between gap-4 text-[12px] text-[#595959] flex-wrap">
          <div className="flex items-center gap-2">
            <QqtButton icon={Printer} onClick={handlePrint}>打印报表</QqtButton>
            <QqtButton tone="primary" icon={Download} onClick={handleExport}>导出 CSV ({totalRows}条)</QqtButton>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[#8c8c8c]">显示比例：</span>
            {SCALE_MODES.map(m => (
              <button
                key={m.key}
                type="button"
                onClick={() => setScaleMode(m.key)}
                className={`px-2 py-0.5 rounded-[2px] border text-[11.5px] transition-colors ${
                  scaleMode === m.key
                    ? 'bg-[#e6f7ff] border-[#91d5ff] text-[#0958d9] font-medium'
                    : 'bg-white border-[#d9d9d9] text-[#595959] hover:border-[var(--qqt-primary)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 报表画布区（严禁 CSS zoom，采用标准字号与间距响应缩放） */}
      <div className={`p-4 bg-white overflow-x-auto ${scaleCfg.cls}`}>
        {/* 1. 供应商信息汇总报表 */}
        {pageKey === 'rptSupplierInfo' && (
          <>
            <h3 className="text-[16px] font-bold text-[#cf1322] mb-3 m-0">{meta.title}</h3>
            <QqtDataTable
              selectable={false}
              hidePagination
              onElsClick={onElsClick}
              rows={pagedRows}
              columns={[
                { key: 'elsAccount', title: '供应商ELS', width: 110, isEls: true },
                { key: 'erpCode', title: '供应商ERP', width: 110 },
                { key: 'name', title: '供应商名称', width: 230 },
                { key: 'enterpriseNature', title: '企业类型', width: 110 },
                { key: 'legalPerson', title: '企业法人', width: 95 },
                { key: 'creditCode', title: '统一社会信用代码', width: 175 },
                { key: 'stockCode', title: '股票代码', width: 115 },
                { key: 'regCapital', title: '注册资本', width: 125 },
                { key: 'foundDate', title: '成立日期', width: 110 },
                { key: 'sourceWay', title: '来源类型', width: 105 },
                { key: 'stage', title: '供应商状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
                { key: 'frozenText', title: '冻结状态', width: 120, render: v => <QqtStatusBadge value={v} tone={v === '正常' ? 'success' : 'warning'} /> },
                { key: 'accountGroup', title: '供应商账户组', width: 115 },
                { key: 'accessCategories', title: '准入品类', width: 220 },
                { key: 'createdBy', title: '负责人', width: 140 },
                { key: 'perfGrade', title: '绩效等级', width: 95, align: 'center', render: v => <QqtGradeBadge grade={v} showDesc={false} /> },
              ]}
            />
          </>
        )}

        {/* 2. 采购订单金额统计表（真实按供应商+月份聚合 + 纵向 rowSpan 合并 + QqtBarLineChart） */}
        {pageKey === 'rptPoAmount' && (
          <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-5 items-start">
            <div>
              <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                <h3 className="text-[16px] font-bold text-[#cf1322] m-0">{meta.title}</h3>
                <span className="text-[12px] text-[#8c8c8c]">
                  含税总额合计：<strong className="font-mono text-[#262626]">¥{fmtNum(poAmountAgg.rows.reduce((s, r) => s + r.totalGross, 0), 2)}</strong>
                </span>
              </div>
              <div className="qqt-table-wrap">
                <table className="qqt-table w-full">
                  <thead>
                    <tr>
                      <th>供应商ELS账号</th>
                      <th>供应商ERP编码</th>
                      <th>供应商名称</th>
                      <th>下单月份</th>
                      <th className="text-center">订单笔数</th>
                      <th className="text-right">采购订单含税金额(元)</th>
                      <th className="text-right">订单数量合计</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRows.map((row, idx) => {
                      const span = poAmountSpans[idx];
                      return (
                        <tr key={row.id}>
                          {span > 0 && (
                            <>
                              <td rowSpan={span} className={`font-mono align-middle bg-[#fafcff] ${cellPadCls}`}>
                                <button type="button" onClick={() => onElsClick?.(row.supplierEls)} className="qqt-link font-mono">
                                  {row.supplierEls}
                                </button>
                              </td>
                              <td rowSpan={span} className={`font-mono align-middle bg-[#fafcff] ${cellPadCls}`}>
                                {row.supplierErp}
                              </td>
                              <td rowSpan={span} className={`align-middle bg-[#fafcff] font-medium ${cellPadCls}`}>
                                {row.supplierName}
                              </td>
                            </>
                          )}
                          <td className={`font-mono ${cellPadCls}`}>{row.orderMonth}</td>
                          <td className={`text-center font-mono ${cellPadCls}`}>
                            <button
                              type="button"
                              onClick={() => navigate('purchaseOrders', row.poNos[0])}
                              className="qqt-link"
                              title={row.poNos.join(', ')}
                            >
                              {row.poCount} 笔
                            </button>
                          </td>
                          <td className={`text-right font-mono font-semibold text-[#262626] ${cellPadCls}`}>
                            {fmtNum(row.totalGross, 2)}
                          </td>
                          <td className={`text-right font-mono ${cellPadCls}`}>{fmtNum(row.totalQty, 2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {pagedRows.length === 0 && <QqtEmpty text="暂无符合条件的采购订单聚合数据" />}
              </div>
            </div>

            <div className="border border-[#e8e8e8] rounded p-4 bg-[#fcfdff]">
              <h3 className="text-[15px] font-bold text-[#cf1322] mb-3 m-0">供应商订单金额与采购数量联动图</h3>
              {poAmountAgg.chartData.length > 0 ? (
                <QqtBarLineChart
                  data={poAmountAgg.chartData}
                  barLabel="含税订单金额(元)"
                  lineLabel="订单数量"
                  unit="¥"
                  height={265}
                  onBarClick={d => d.els && onElsClick?.(d.els)}
                />
              ) : (
                <QqtEmpty text="暂无可绘制订单图表数据" />
              )}
            </div>
          </div>
        )}

        {/* 3. 采购订单执行明细报表 */}
        {pageKey === 'rptPoDetail' && (
          <>
            <h3 className="text-[16px] font-bold text-[#cf1322] mb-3 m-0">{meta.title}</h3>
            <QqtDataTable
              selectable={false}
              hidePagination
              onElsClick={onElsClick}
              rows={pagedRows}
              columns={[
                { key: 'poNo', title: '采购订单号', width: 155, onClick: r => navigate('purchaseOrders', r.poNo) },
                { key: 'poDate', title: '订单日期', width: 110 },
                { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
                { key: 'supplierName', title: '供应商名称', width: 220 },
                { key: 'materialCode', title: '物料编码', width: 140 },
                { key: 'materialName', title: '物料名称', width: 215 },
                { key: 'orderQty', title: '订单数量', width: 105, type: 'number' },
                { key: 'shippedQty', title: '已发货数', width: 105, type: 'number' },
                { key: 'receivedQty', title: '已收货数', width: 105, type: 'number' },
                { key: 'priceGross', title: '含税单价', width: 110, type: 'number', precision: 4 },
                { key: 'amount', title: '价税合计', width: 130, type: 'number', precision: 2 },
                { key: 'orderStatus', title: '订单状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
                { key: 'deliveryStatus', title: '交货状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
              ]}
            />
          </>
        )}

        {/* 4. 已付款金额统计报表 */}
        {pageKey === 'rptPaidAmount' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 xl:grid-cols-[1.4fr_1fr] gap-5 items-start">
              <div>
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <h3 className="text-[16px] font-bold text-[#cf1322] m-0">{meta.title}</h3>
                  <span className="text-[12px] text-[#8c8c8c]">
                    已付清总额：<strong className="font-mono text-[#389e0d]">¥{fmtNum(paidRows.reduce((s, r) => s + (Number(r.amountGross) || 0), 0), 2)}</strong>
                  </span>
                </div>
                <QqtDataTable
                  selectable={false}
                  hidePagination
                  onElsClick={onElsClick}
                  rows={pagedRows}
                  columns={[
                    { key: 'paNo', title: '付款申请单号', width: 160, onClick: r => navigate('paymentApplies', r.paNo) },
                    { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
                    { key: 'supplierName', title: '供应商名称', width: 220 },
                    { key: 'payType', title: '款项类型', width: 100 },
                    { key: 'payMethod', title: '付款方式', width: 100 },
                    { key: 'applyDate', title: '付款日期', width: 115 },
                    { key: 'sourceDocNo', title: '来源单号', width: 155, onClick: r => openSourceDoc(r.sourceDocNo) },
                    { key: 'amountGross', title: '已付款含税金额', width: 145, type: 'number', precision: 2 },
                    { key: 'status', title: '付款状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
                  ]}
                />
              </div>
              <div className="border border-[#e8e8e8] rounded p-4 bg-[#fcfdff]">
                <h3 className="text-[15px] font-bold text-[#cf1322] mb-3 m-0">供应商已付款金额占比排行</h3>
                {paidChartData.length > 0 ? (
                  <QqtHorizontalBarChart
                    data={paidChartData}
                    unit="¥"
                    onRowClick={item => item.els && onElsClick?.(item.els)}
                  />
                ) : (
                  <QqtEmpty text="暂无已付清付款记录" />
                )}
              </div>
            </div>
          </div>
        )}

        {/* 5. 未付款金额账龄统计表（真实账龄天数与区间 + QqtDonutChart） */}
        {pageKey === 'rptUnpaidAmount' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-5 items-start">
              <div>
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <h3 className="text-[16px] font-bold text-[#cf1322] m-0">{meta.title}</h3>
                  <span className="text-[12px] text-[#8c8c8c]">
                    基准日 <span className="font-mono">{TODAY}</span> · 待付余额合计：
                    <strong className="font-mono text-[#cf1322]">¥{fmtNum(unpaidAgingDonut.totalUnpaid, 2)}</strong>
                  </span>
                </div>
                <QqtDataTable
                  selectable={false}
                  hidePagination
                  onElsClick={onElsClick}
                  rows={pagedRows}
                  columns={[
                    { key: 'reconNo', title: '对账单号', width: 155, onClick: r => navigate('reconciliations', r.reconNo) },
                    { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
                    { key: 'supplierName', title: '供应商名称', width: 220 },
                    { key: 'endDate', title: '对账截止日', width: 110 },
                    { key: 'agingDays', title: '账龄(天)', width: 90, type: 'number' },
                    { key: 'agingBucket', title: '账龄区间', width: 100, render: v => <QqtStatusBadge value={v} tone={agingBucketTone(v)} /> },
                    { key: 'payableAmount', title: '对账应付总额', width: 135, type: 'number', precision: 2 },
                    { key: 'unpaidAmount', title: '未付款余额', width: 135, type: 'number', precision: 2 },
                    { key: 'paymentTerms', title: '账期条款', width: 130 },
                    { key: 'status', title: '对账状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
                  ]}
                />
              </div>
              <div className="border border-[#e8e8e8] rounded p-4 bg-[#fcfdff]">
                <h3 className="text-[15px] font-bold text-[#cf1322] mb-3 m-0">未付款余额账龄分布（单位：万元）</h3>
                {unpaidRows.length > 0 ? (
                  <QqtDonutChart
                    data={unpaidAgingDonut.donutData}
                    centerTitle="未付总额"
                    centerValue={`¥${(unpaidAgingDonut.totalUnpaid / 10000).toFixed(1)}万`}
                    size={176}
                  />
                ) : (
                  <QqtEmpty text="当前无未付款对账余额" />
                )}
              </div>
            </div>
          </div>
        )}

        {/* 6. 供应商绩效考核报表 */}
        {pageKey === 'rptSupplierPerf' && (
          <>
            <h3 className="text-[16px] font-bold text-[#cf1322] mb-3 m-0">{meta.title}</h3>
            <QqtDataTable
              selectable={false}
              hidePagination
              onElsClick={onElsClick}
              rows={pagedRows}
              columns={[
                { key: 'bgNo', title: '绩效报告单号', width: 155, onClick: r => navigate('perfReports', r.bgNo) },
                { key: 'ptNo', title: '绩效考评单号', width: 130, onClick: r => navigate('perfAssessments', r.ptNo) },
                { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
                { key: 'supplierErp', title: '供应商ERP', width: 115 },
                { key: 'supplierName', title: '供应商名称', width: 220 },
                { key: 'period', title: '考核周期', width: 90 },
                { key: 'periodRange', title: '考核时间范围', width: 115 },
                { key: 'score', title: '绩效得分', width: 105, type: 'number', precision: 2 },
                { key: 'grade', title: '绩效等级', width: 105, align: 'center', render: v => <QqtGradeBadge grade={v} /> },
                { key: 'orgType', title: '绩效组织类型', width: 115 },
                { key: 'orgName', title: '绩效组织名称', width: 185 },
                { key: 'perfTplName', title: '绩效模板名称', width: 240 },
                { key: 'publishStatus', title: '发布状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
              ]}
            />
          </>
        )}

        {/* 7. 绩效评价维度分析雷达图（直接使用 QqtRadarChart） */}
        {pageKey === 'rptPerfRadar' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h3 className="text-[16px] font-bold text-[#cf1322] m-0">{meta.title}</h3>
              <div className="flex items-center gap-2 flex-wrap">
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    const top3 = [...filteredRadarSuppliers]
                      .sort((a, b) => avgRadarScore(b) - avgRadarScore(a))
                      .slice(0, 3)
                      .map(s => s.elsAccount);
                    setPickedRadarEls(top3);
                    setPage(1);
                  }}
                >
                  仅看Top3
                </QqtButton>
                <QqtButton
                  onClick={() => {
                    setPickedRadarEls(filteredRadarSuppliers.map(s => s.elsAccount));
                    setPage(1);
                  }}
                >
                  全选 ({filteredRadarSuppliers.length})
                </QqtButton>
                <QqtButton
                  onClick={() => {
                    setPickedRadarEls([]);
                    setPage(1);
                  }}
                >
                  清空对比
                </QqtButton>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-5 items-start">
              <div className="border border-[#e8e8e8] rounded p-4 bg-white">
                {radarSeries.length > 0 ? (
                  <QqtRadarChart axes={RADAR_AXES} series={radarSeries} maxValue={100} height={380} showLegend />
                ) : (
                  <QqtEmpty text="请从右侧勾选至少 1 家供应商进行八维雷达对比" />
                )}
              </div>

              <div className="border border-[#e8e8e8] rounded p-4 bg-[#fafafa]">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="font-semibold text-[13px]">参评供应商筛选对比（已选 {activeRadarSuppliers.length} 家）</span>
                  <span className="text-[11.5px] text-[#8c8c8c]">点击ELS查看主数据</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[340px] overflow-y-auto pr-1">
                  {filteredRadarSuppliers.map(sup => {
                    const checked = pickedRadarEls.includes(sup.elsAccount);
                    const activeIdx = activeRadarSuppliers.findIndex(x => x.elsAccount === sup.elsAccount);
                    const swatch = activeIdx >= 0 ? CHART_PALETTE[activeIdx % CHART_PALETTE.length] : '#d9d9d9';
                    return (
                      <div
                        key={sup.elsAccount}
                        className={`flex items-center gap-2 p-2 bg-white border rounded text-[12px] transition-colors ${
                          checked ? 'border-[#91d5ff] bg-[#f0f7ff]/40' : 'border-[#e8e8e8]'
                        }`}
                      >
                        <QqtCheckbox
                          label={sup.name}
                          checked={checked}
                          onChange={v => {
                            setPickedRadarEls(old => (v ? [...new Set([...old, sup.elsAccount])] : old.filter(x => x !== sup.elsAccount)));
                            setPage(1);
                          }}
                        />
                        <span style={{ background: swatch }} className="w-2.5 h-2.5 rounded-full shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[#262626]" title={sup.name}>{sup.shortName || sup.name}</div>
                          <div className="flex items-center gap-2 text-[11px] text-[#8c8c8c]">
                            <button type="button" onClick={() => onElsClick?.(sup.elsAccount)} className="qqt-link text-[11px] font-mono">
                              {sup.elsAccount}
                            </button>
                            <span>均分 {avgRadarScore(sup).toFixed(1)}</span>
                          </div>
                        </div>
                        <QqtGradeBadge grade={sup.perfGrade} showDesc={false} />
                      </div>
                    );
                  })}
                  {filteredRadarSuppliers.length === 0 && <div className="col-span-2"><QqtEmpty text="无匹配供应商" /></div>}
                </div>
              </div>
            </div>

            {/* 对比明细表 */}
            <QqtDataTable
              selectable={false}
              hidePagination
              onElsClick={onElsClick}
              rows={pagedRows}
              columns={[
                { key: 'elsAccount', title: '供应商ELS', width: 110, isEls: true },
                { key: 'name', title: '供应商名称', width: 220 },
                { key: 'perfGrade', title: '等级', width: 75, align: 'center', render: v => <QqtGradeBadge grade={v} showDesc={false} /> },
                { key: 'avgScore', title: '八维均分', width: 95, type: 'number', precision: 1 },
                ...RADAR_AXES.map(a => ({ key: a.key, title: a.label, width: 115, type: 'number' })),
              ]}
            />
          </div>
        )}

        {/* 8. 采供降本额统计报表（100% 源自真实 enquiries / priceRecords / ebiddings + QqtHorizontalBarChart） */}
        {pageKey === 'rptCostDown' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-5 items-start">
              <div>
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <h3 className="text-[16px] font-bold text-[#cf1322] m-0">{meta.title}</h3>
                  <span className="text-[12px] text-[#8c8c8c]">
                    累计真实降本额：
                    <strong className="font-mono text-[#389e0d]">
                      ¥{fmtNum(costDownData.summaryRows.reduce((s, r) => s + r.savedAmount, 0), 2)}
                    </strong>
                  </span>
                </div>
                <QqtDataTable
                  selectable={false}
                  hidePagination
                  rows={pagedRows}
                  columns={[
                    { key: 'owner', title: '采购负责人', width: 165 },
                    { key: 'month', title: '统计月份', width: 105 },
                    { key: 'docCount', title: '核算明细数', width: 100, type: 'number' },
                    {
                      key: 'docs',
                      title: '关联源单号（点击钻取）',
                      width: 240,
                      render: docs => (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {(docs || []).map(d => (
                            <button
                              key={d.docNo}
                              type="button"
                              onClick={() => navigate(d.route, d.docNo)}
                              className="qqt-link font-mono text-[12px]"
                            >
                              {d.docNo}
                            </button>
                          ))}
                        </div>
                      ),
                    },
                    { key: 'baselineAmount', title: '目标/历史基线额(元)', width: 155, type: 'number', precision: 2 },
                    { key: 'actualAmount', title: '实际中标/执行额(元)', width: 155, type: 'number', precision: 2 },
                    {
                      key: 'savedAmount',
                      title: '真实降本额(元)',
                      width: 145,
                      type: 'number',
                      render: v => (
                        <span className={v < 0 ? 'text-[#cf1322] font-mono font-semibold' : 'text-[#389e0d] font-mono font-semibold'}>
                          {v >= 0 ? '+' : ''}{fmtNum(v, 2)}
                        </span>
                      ),
                    },
                    {
                      key: 'savedRate',
                      title: '综合降本率',
                      width: 105,
                      align: 'right',
                      render: v => (
                        <QqtStatusBadge value={`${Number(v).toFixed(2)}%`} tone={v >= 0 ? 'success' : 'danger'} />
                      ),
                    },
                  ]}
                />
              </div>

              <div className="border border-[#e8e8e8] rounded p-4 bg-[#fcfdff]">
                <h3 className="text-[15px] font-bold text-[#cf1322] mb-3 m-0">采购负责人降本贡献排行</h3>
                {costDownData.buyerRankChart.length > 0 ? (
                  <QqtHorizontalBarChart data={costDownData.buyerRankChart} unit="¥" />
                ) : (
                  <QqtEmpty text="暂无可统计的询价/价格/竞价降本记录" />
                )}
              </div>
            </div>

            {/* 底层核算明细台账 */}
            <div className="border border-[#e8e8e8] rounded p-3 bg-[#fafafa]">
              <div className="text-[12.5px] font-semibold text-[#262626] mb-2">
                降本核算源单明细（来源：询价单目标价对比 + 价格主数据历史价对比 + 反向竞价起拍价对比，共 {costDownData.details.length} 条）
              </div>
              <QqtDataTable
                selectable={false}
                hidePagination
                rows={costDownData.details}
                columns={[
                  { key: 'sourceType', title: '来源类型', width: 115, render: v => <QqtStatusBadge value={v} tone="info" /> },
                  { key: 'docNo', title: '业务单号', width: 155, onClick: r => navigate(r.route, r.docNo) },
                  { key: 'owner', title: '采购员', width: 150 },
                  { key: 'month', title: '月份', width: 95 },
                  { key: 'materialCode', title: '物料编码', width: 135 },
                  { key: 'materialName', title: '物料名称', width: 205 },
                  { key: 'qty', title: '核算数量', width: 95, type: 'number' },
                  { key: 'baselinePrice', title: '目标/历史单价', width: 120, type: 'number', precision: 4 },
                  { key: 'actualPrice', title: '中标/现行单价', width: 120, type: 'number', precision: 4 },
                  { key: 'savedAmount', title: '降本额(元)', width: 120, type: 'number', precision: 2 },
                  { key: 'savedRate', title: '降本率(%)', width: 95, type: 'number', precision: 2 },
                ]}
              />
            </div>
          </div>
        )}
      </div>

      {/* 底部真实可交互分页条 */}
      <JimuPager
        page={safePage}
        pageSize={pageSize}
        total={totalRows}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
    </div>
  );
}
