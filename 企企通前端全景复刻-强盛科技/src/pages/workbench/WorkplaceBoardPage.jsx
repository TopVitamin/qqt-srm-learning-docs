import { useMemo } from 'react';
import {
  QqtBarLineChart, QqtDonutChart, QqtHorizontalBarChart, QqtRadarChart,
} from '../../components/ChartKit';
import { fmtNum } from '../../components/StatusBadge';
import { calcOrderTotals, useSrmStore } from '../../store/srmStore';

const RADAR_AXES = [
  { key: 'cert', label: '资质认证' },
  { key: 'cost', label: '价格成本' },
  { key: 'delivery', label: '准时交付' },
  { key: 'quality', label: '来料品质' },
  { key: 'tech', label: '技术协同' },
  { key: 'service', label: '售后响应' },
  { key: 'batch', label: '批次良率' },
  { key: 'event', label: '风险合规' },
];

/**
 * 业务看板 —— 我的看板（100% 实时从 srmStore 聚合计算 + 统一 ChartKit 可视化，修复 #11 P1-8 & #13 P1-QA12）
 */
export function WorkplaceBoardPage({ ctx }) {
  const { state } = useSrmStore();

  const metrics = useMemo(() => {
    const pos = state.purchaseOrders || [];
    const totalPoSpend = pos.reduce((s, p) => s + calcOrderTotals(p.items).totalGross, 0);
    const confirmedPoSpend = pos
      .filter(p => p.orderStatus === '已确认')
      .reduce((s, p) => s + calcOrderTotals(p.items).totalGross, 0);

    const suppliers = state.suppliers || [];
    const qualifiedCount = suppliers.filter(s => s.stage === '合格供应商').length;
    const collabCount = suppliers.filter(s => s.collabMode === 'SRM协同').length;
    const collabRate = suppliers.length ? ((collabCount / suppliers.length) * 100).toFixed(1) : '0.0';

    // 实时统计 IQC 批次合格率 (LAR)
    const checks = state.incomingChecks || [];
    const totalCheckQty = checks.reduce((s, c) => s + Number(c.checkQty || 0), 0);
    const totalPassQty = checks.reduce((s, c) => s + Number(c.passQty || 0), 0);
    const larPct = totalCheckQty > 0 ? ((totalPassQty / totalCheckQty) * 100).toFixed(2) : '100.00';

    // 实时统计已对账结算总额与未付总额
    const recons = state.reconciliations || [];
    const totalRecon = recons.reduce((s, r) => s + Number(r.settlementAmount || 0), 0);
    const totalUnpaid = recons.reduce((s, r) => s + Number(r.unpaidAmount || 0), 0);

    // 实时按物料大类聚合 PO 支出（100% 同源）
    const matMap = new Map((state.materials || []).map(m => [m.code, m]));
    const catTotals = new Map();
    for (const po of pos) {
      for (const it of po.items || []) {
        const mat = matMap.get(it.materialCode);
        const cat = mat?.category || it.materialName || '其他3C物料';
        const lineAmt = (Number(it.orderQty) || 0) * (Number(it.priceGross) || 0);
        catTotals.set(cat, (catTotals.get(cat) || 0) + lineAmt);
      }
    }
    const categorySpend = [...catTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, value]) => ({
        label,
        value: Number(value.toFixed(2)),
        pct: totalPoSpend > 0 ? Math.round((value / totalPoSpend) * 100) : 0,
      }));

    // 实时按供应商聚合 PO 金额与对账金额
    const supMap = new Map();
    for (const po of pos) {
      const cur = supMap.get(po.supplierEls) || { els: po.supplierEls, label: po.supplierName.slice(0, 6), poAmt: 0, reconAmt: 0 };
      cur.poAmt += calcOrderTotals(po.items).totalGross;
      supMap.set(po.supplierEls, cur);
    }
    for (const r of recons) {
      const cur = supMap.get(r.supplierEls) || { els: r.supplierEls, label: r.supplierName.slice(0, 6), poAmt: 0, reconAmt: 0 };
      cur.reconAmt += Number(r.settlementAmount || 0);
      supMap.set(r.supplierEls, cur);
    }
    const supplierBarData = [...supMap.values()]
      .sort((a, b) => b.poAmt - a.poAmt)
      .slice(0, 6)
      .map(item => ({
        label: item.label,
        value: Math.round(item.poAmt),
        lineValue: Math.round(item.reconAmt),
        els: item.els,
      }));

    // 实时统计供应商生命周期分布（环形图）
    const stageCounts = new Map();
    for (const s of suppliers) {
      stageCounts.set(s.stage, (stageCounts.get(s.stage) || 0) + 1);
    }
    const stageDonut = [...stageCounts.entries()].map(([label, value]) => ({ label, value }));

    // 实时取前3家核心合格供应商做 8 维能力雷达对比
    const topRadarSeries = suppliers
      .filter(s => s.radarScores && s.stage === '合格供应商')
      .slice(0, 3)
      .map(s => ({
        id: s.elsAccount,
        name: s.shortName,
        values: s.radarScores,
      }));

    return {
      totalPoSpend,
      confirmedPoSpend,
      poCount: pos.length,
      qualifiedCount,
      totalSuppliers: suppliers.length,
      collabRate,
      larPct,
      totalRecon,
      totalUnpaid,
      categorySpend,
      supplierBarData,
      stageDonut,
      topRadarSeries,
    };
  }, [state]);

  return (
    <div className="space-y-3">
      {/* 顶部4张实时聚合 KPI 卡 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="qqt-card p-4">
          <div className="text-[#8c8c8c] text-[12px]">在途与执行 PO 含税总额（{metrics.poCount}单）</div>
          <div className="text-[22px] font-bold text-[#1890ff] mt-1 font-mono">¥{fmtNum(metrics.totalPoSpend, 2)}</div>
          <div className="text-[11.5px] text-[#52c41a] mt-1">
            其中已确认订单：¥{fmtNum(metrics.confirmedPoSpend, 2)}
          </div>
        </div>
        <div className="qqt-card p-4">
          <div className="text-[#8c8c8c] text-[12px]">合格供应商 / 供应商总数</div>
          <div className="text-[22px] font-bold text-[#262626] mt-1 font-mono">
            {metrics.qualifiedCount} <span className="text-[13px] font-normal text-[#8c8c8c]">/ {metrics.totalSuppliers} 家</span>
          </div>
          <div className="text-[11.5px] text-[#8c8c8c] mt-1">SRM 在线协同覆盖率 {metrics.collabRate}%</div>
        </div>
        <div className="qqt-card p-4">
          <div className="text-[#8c8c8c] text-[12px]">库存对账结算总额</div>
          <div className="text-[22px] font-bold text-[#389e0d] mt-1 font-mono">¥{fmtNum(metrics.totalRecon, 2)}</div>
          <div className="text-[11.5px] text-[#8c8c8c] mt-1">待付结算余额：¥{fmtNum(metrics.totalUnpaid, 2)}</div>
        </div>
        <div className="qqt-card p-4">
          <div className="text-[#8c8c8c] text-[12px]">IQC 来料检验数量合格率 (LAR)</div>
          <div className="text-[22px] font-bold text-[#fa8c16] mt-1 font-mono">{metrics.larPct}%</div>
          <div className="text-[11.5px] text-[#8c8c8c] mt-1">实时汇总自 {state.incomingChecks.length} 笔来料检测单</div>
        </div>
      </div>

      {/* 中部双图：品类支出排行 + 供应商生命周期占比 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="qqt-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[14px] font-semibold m-0">3C 物料品类实时采购支出分布</h3>
            <button type="button" onClick={() => ctx.navigate('rptPoAmount')} className="qqt-link text-[12px]">打开积木报表 »</button>
          </div>
          <QqtHorizontalBarChart
            data={metrics.categorySpend}
            unit="¥"
            onRowClick={() => ctx.navigate('purchaseOrders')}
          />
        </div>

        <div className="qqt-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[14px] font-semibold m-0">供应商全生命周期结构分布</h3>
            <button type="button" onClick={() => ctx.navigate('supplierMaster')} className="qqt-link text-[12px]">供应商主数据 »</button>
          </div>
          <QqtDonutChart
            data={metrics.stageDonut}
            centerTitle="供应商总数"
            centerValue={`${metrics.totalSuppliers}家`}
          />
        </div>
      </div>

      {/* 下部双图：核心供应商订单vs对账柱折图 + 8维能力雷达图（彻底消灭40%空白屏） */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="qqt-card p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[14px] font-semibold m-0">核心供应商订单金额 vs 对账金额</h3>
            <button type="button" onClick={() => ctx.navigate('reconciliations')} className="qqt-link text-[12px]">库存对账管理 »</button>
          </div>
          <QqtBarLineChart
            data={metrics.supplierBarData}
            barLabel="采购订单额(¥)"
            lineLabel="已对账结算额(¥)"
            unit="¥"
            height={265}
            onBarClick={d => {
              const sup = state.suppliers.find(s => s.elsAccount === d.els);
              if (sup) ctx.navigate('supplierMaster', sup.id);
            }}
          />
        </div>

        <div className="qqt-card p-4">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-[14px] font-semibold m-0">战略合格供应商 8 维综合画像对比</h3>
            <button type="button" onClick={() => ctx.navigate('rptPerfRadar')} className="qqt-link text-[12px]">完整绩效雷达图 »</button>
          </div>
          <QqtRadarChart
            axes={RADAR_AXES}
            series={metrics.topRadarSeries}
            height={275}
          />
        </div>
      </div>
    </div>
  );
}
