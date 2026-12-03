import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileClock, Send } from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtRadarChart } from '../../components/ChartKit';
import { QqtGradeBadge, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { appendAuditLog, nextDocNo, NOW_STR, pushMessage, TODAY, useSrmStore } from '../../store/srmStore';
import { getDocLogs } from '../finance/financeHelpers';

const RADAR_AXES = [
  { key: 'cost', label: '成本 (Cost)' },
  { key: 'delivery', label: '交付 (Delivery)' },
  { key: 'quality', label: '质量 (Quality)' },
  { key: 'tech', label: '技术 (Tech)' },
  { key: 'service', label: '服务 (Service)' },
];

function extractNormalizedDimScores(report, state) {
  if (report?.dimScores) return report.dimScores;
  const tpl = (state.performance?.templates || []).find(t => t.perfTplNo === report?.perfTplNo);
  const w = report?.weights || tpl?.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
  const scale = (weighted, weightPct) => {
    const pct = Number(weightPct) || 20;
    return Math.min(100, Math.max(0, Math.round((Number(weighted || 0) / pct) * 100)));
  };
  return {
    cost: scale(report?.costScore, w.成本),
    delivery: scale(report?.deliveryScore, w.交付),
    quality: scale(report?.qualityScore, w.质量),
    tech: scale(report?.techScore, w.技术),
    service: scale(report?.serviceScore, w.服务),
  };
}

export function PerfReportsView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { isSupplier, supEls, actor, toast } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('overview');
  const [auditDocNo, setAuditDocNo] = useState(null);

  // 供应商端严格只读已发布的本公司绩效报告
  const visibleRows = useMemo(() => {
    const all = state.performance?.reports || [];
    if (!isSupplier) return all;
    return all.filter(r => r.supplierEls === supEls && r.publishStatus === '已发布');
  }, [state.performance?.reports, isSupplier, supEls]);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    visibleRows,
    (r, id) => r.id === id || r.bgNo === id,
    hit => { setDetailId(hit.id); setDetailTab('overview'); },
    () => setDetailId(null)
  );

  const activeBg = detailId ? (state.performance?.reports || []).find(r => r.id === detailId) || null : null;

  const handlePublish = ids => {
    const now = NOW_STR();
    let count = 0;
    commit(prev => {
      (prev.performance.reports || []).forEach(r => {
        if (ids.includes(r.id) && r.publishStatus !== '已发布') {
          r.publishStatus = '已发布';
          r.publishTime = now;
          count += 1;
          appendAuditLog(prev, {
            user: actor,
            method: 'POST /srm/performance/publishReport',
            content: `发布供应商绩效报告 ${r.bgNo}（${r.supplierName}，${r.score}分/${r.grade}级）`,
            docNo: r.bgNo,
            actionType: '发布绩效报告',
          });
          pushMessage(prev, {
            senderEls: '31088801',
            sender: actor,
            receiverRole: 'supplier',
            supplierEls: r.supplierEls,
            title: `【绩效报告已发布】${r.periodRange} 综合得分 ${r.score} 分（${r.grade}级）`,
            content: `报告单号 ${r.bgNo} 已正式发布，请登录【供应商绩效报告】查阅五维评分雷达图。`,
            bizType: '绩效报告',
            actionType: '发布报告',
            route: 'perfReports',
            docNo: r.bgNo,
          });
        }
      });
      return prev;
    });
    toast(count > 0 ? `已正式发布 ${count} 份绩效报告并站内信推送至供应商端！` : '所选绩效报告均为已发布状态', count > 0 ? 'success' : 'warn');
  };

  // C/D 级绩效预警：一键发起 8D 供应商整改单 (ZG)
  const handleTriggerRectification = bg => {
    let createdZgNo = '';
    commit(prev => {
      const existing = (prev.rectifications || []).find(z => z.sourceNo === bg.bgNo);
      if (existing) {
        createdZgNo = existing.rectNo;
        return prev;
      }
      const rectNo = nextDocNo('ZG', (prev.rectifications || []).map(z => z.rectNo));
      createdZgNo = rectNo;
      prev.rectifications.unshift({
        id: `ZG-${Date.now()}`,
        rectNo,
        sourceType: '绩效不达标预警',
        sourceNo: bg.bgNo,
        supplierEls: bg.supplierEls,
        supplierName: bg.supplierName,
        status: '整改中',
        problemDesc: `${bg.periodRange} 绩效综合评定 ${bg.score} 分（${bg.grade}级），低于 B 级准入红线，须提交 8D 根本原因分析与交付/质量改善计划`,
        requiredDate: TODAY,
        owner: actor,
        createdDate: NOW_STR(),
        steps8D: {
          d1: '成立跨部门绩效改善小组',
          d2: `本期绩效得分 ${bg.score} 分（交付贡献 ${bg.deliveryScore} / 质量贡献 ${bg.qualityScore}）`,
          d3: '增加出货前全检与排产双日历跟踪',
          d4: '',
          d5: '',
          d6: '',
          d7: '',
          d8: '',
        },
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/rectification/fromPerf',
        content: `针对 ${bg.grade} 级绩效报告 ${bg.bgNo} 发起 8D 整改单 ${rectNo}`,
        docNo: bg.bgNo,
        actionType: '发起绩效整改',
      });
      return prev;
    });
    toast(`已针对 ${bg.supplierName}（${bg.grade}级）生成整改单 ${createdZgNo}，正在跳转质量整改模块`);
    ctx?.navigate?.('rectifications', createdZgNo);
  };

  if (activeBg) {
    const normDim = extractNormalizedDimScores(activeBg, state);
    const tpl = (state.performance?.templates || []).find(t => t.perfTplNo === activeBg.perfTplNo);
    const w = activeBg.weights || tpl?.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
    const dimRows = [
      { dim: '成本 (Cost)', weight: `${w.成本}%`, rawScore: normDim.cost, weightedScore: activeBg.costScore, remark: '季度锁价降本率与价格竞争力表现' },
      { dim: '交付 (Delivery)', weight: `${w.交付}%`, rawScore: normDim.delivery, weightedScore: activeBg.deliveryScore, remark: 'OTD 准时交货率与应急插单配合度' },
      { dim: '质量 (Quality)', weight: `${w.质量}%`, rawScore: normDim.quality, weightedScore: activeBg.qualityScore, remark: '来料批次合格率与 8D 整改闭环时效' },
      { dim: '技术 (Tech)', weight: `${w.技术}%`, rawScore: normDim.tech, weightedScore: activeBg.techScore, remark: '打样一次通过率与工程 ECN 响应' },
      { dim: '服务 (Service)', weight: `${w.服务}%`, rawScore: normDim.service, weightedScore: activeBg.serviceScore, remark: '对账开票协同效率与客诉服务响应' },
    ];

    return (
      <>
        <QqtDetailShell
          title={`供应商绩效报告详情 · ${activeBg.bgNo}`}
          subtitle={`${activeBg.supplierName} · ${activeBg.periodRange}`}
          status={activeBg.publishStatus}
          copyValue={activeBg.bgNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            !isSupplier && activeBg.publishStatus !== '已发布' && {
              label: '发布给供应商',
              tone: 'primary',
              icon: Send,
              onClick: () => handlePublish([activeBg.id]),
            },
            !isSupplier && ['C', 'D'].includes(activeBg.grade) && {
              label: '发起8D绩效整改(ZG)',
              tone: 'danger',
              icon: AlertTriangle,
              onClick: () => handleTriggerRectification(activeBg),
            },
            { label: '操作日志', icon: FileClock, onClick: () => setAuditDocNo(activeBg.bgNo) },
          ].filter(Boolean)}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'overview', label: '绩效总览与五维雷达图' },
              { key: 'breakdown', label: 'QCDTS得分明细', badge: 5 },
            ]}
          />

          <div className="p-3.5 space-y-4">
            {detailTab === 'overview' && (
              <>
                <QqtFormGrid
                  editable={false}
                  values={activeBg}
                  onElsClick={ctx?.onElsClick}
                  fields={[
                    { key: 'bgNo', label: '绩效报告编号', required: true },
                    { key: 'ptNo', label: '源考评单号', onClick: () => !isSupplier && ctx?.navigate?.('perfAssessments', activeBg.ptNo) },
                    { key: 'publishStatus', label: '发布状态', render: v => <QqtStatusBadge value={v} /> },
                    { key: 'supplierEls', label: '供应商ELS账号', isEls: true },
                    { key: 'supplierName', label: '供应商名称' },
                    { key: 'category', label: '供货品类' },
                    { key: 'score', label: '综合得分', render: v => <strong className="font-mono text-[16px] text-[#0958d9]">{v} 分</strong> },
                    { key: 'grade', label: '绩效评定等级', render: v => <QqtGradeBadge grade={v} /> },
                    { key: 'periodRange', label: '考核时间范围', value: `${activeBg.period} · ${activeBg.periodRange}` },
                    { key: 'perfTplName', label: '采用考评模板', span: 2 },
                    { key: 'publishTime', label: '正式发布时间', value: activeBg.publishTime || '尚未发布' },
                  ]}
                />

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-6 border border-[#e8e8e8] rounded-[2px] p-3 bg-white">
                    <div className="text-[13px] font-semibold text-[#262626] mb-1">
                      QCDTS 五维绩效能力雷达图（百分制维度得分 vs 强盛标杆线）
                    </div>
                    <QqtRadarChart
                      axes={RADAR_AXES}
                      height={310}
                      series={[
                        { id: activeBg.bgNo, name: activeBg.supplierName, color: '#1890FF', values: normDim },
                        { id: 'benchmark', name: '强盛A级标杆(85分)', color: '#52C41A', values: { cost: 85, delivery: 85, quality: 85, tech: 85, service: 85 } },
                      ]}
                    />
                  </div>
                  <div className="lg:col-span-6 space-y-2.5">
                    <div className="border border-[#e8e8e8] rounded-[2px] p-3 bg-[#fafafa]">
                      <div className="text-[12.5px] font-semibold text-[#262626] mb-2">综合评定与管控动作建议</div>
                      <div className="text-[12.5px] text-[#595959] leading-relaxed">
                        {activeBg.grade === 'A' && '【A级 优秀】核心战略合作伙伴：优先开放新机种定点寻源、配额份额倾斜及优质账期权益。'}
                        {activeBg.grade === 'B' && '【B级 良好】履约稳定合格供应商：维持正常量产供货配额，重点巩固短板维度提升至A级。'}
                        {activeBg.grade === 'C' && '【C级 预警】绩效预警辅导对象：须限期提交 8D 改善计划，下季度缩减 20% 非核心物料配额并加强 SQE 驻厂稽核。'}
                        {activeBg.grade === 'D' && '【D级 不合格】红牌淘汰预警：立即冻结新项目定点资格并强制启动 8D 整改评审，连续两期 D 级将转入淘汰供应商库。'}
                      </div>
                    </div>
                    <QqtDataTable
                      caption="五维贡献一览"
                      selectable={false}
                      hidePagination
                      rows={dimRows}
                      rowKey="dim"
                      columns={[
                        { key: 'dim', title: '考核维度', width: 135 },
                        { key: 'weight', title: '权重', width: 70, align: 'center' },
                        { key: 'rawScore', title: '维度得分', width: 90, type: 'number' },
                        { key: 'weightedScore', title: '加权贡献分', width: 100, type: 'number' },
                      ]}
                    />
                  </div>
                </div>
              </>
            )}

            {detailTab === 'breakdown' && (
              <QqtDataTable
                caption="QCDTS 五维加权得分明细"
                selectable={false}
                hidePagination
                rows={dimRows}
                rowKey="dim"
                columns={[
                  { key: 'dim', title: '考核维度', width: 165 },
                  { key: 'weight', title: '模板权重', width: 100, align: 'center' },
                  { key: 'rawScore', title: '原始百分制得分', width: 130, type: 'number' },
                  { key: 'weightedScore', title: '折算加权得分', width: 130, type: 'number' },
                  { key: 'remark', title: '维度评估口径', width: 320 },
                ]}
              />
            )}
          </div>
        </QqtDetailShell>

        <QqtAuditLogModal
          open={Boolean(auditDocNo)}
          onClose={() => setAuditDocNo(null)}
          docNo={auditDocNo}
          logs={getDocLogs(state, auditDocNo)}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupPerfReportList' : 'BuyerPerfReportList'}
        caption={isSupplier ? '供应商绩效报告' : '绩效报告管理'}
        rows={visibleRows}
        statusField="publishStatus"
        statusTabs={isSupplier ? undefined : [
          { key: 'ALL', label: '全部' },
          { key: '未发布', label: '未发布' },
          { key: '已发布', label: '已发布' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '报告单号/供应商名称/ELS/考评单号', keys: ['bgNo', 'ptNo', 'supplierName', 'supplierEls', 'periodRange'] },
          { key: 'grade', label: '绩效等级', type: 'select', options: ['A', 'B', 'C', 'D'] },
          { key: 'period', label: '考核周期', type: 'select', options: ['月度', '季度', '半年度', '年度'] },
        ]}
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => {
          if (isSupplier) {
            return [{ label: '导出绩效报告', icon: Download, onClick: () => exportCsv('供应商绩效报告') }];
          }
          const unpublished = selectedRows.filter(r => r.publishStatus !== '已发布');
          return [
            {
              label: `批量发布 (${unpublished.length})`,
              tone: 'primary',
              icon: Send,
              disabled: unpublished.length === 0,
              onClick: () => {
                handlePublish(unpublished.map(r => r.id));
                clearSelection();
              },
            },
            { label: '导出', icon: Download, onClick: () => exportCsv('供应商绩效报告台账') },
          ];
        }}
        // 严格对齐 #13 P1-QA05：1440px 首屏优先展示 报告单号、供应商名称、得分、等级、发布状态、考核范围
        columns={[
          { key: 'bgNo', title: '报告单编号', width: 155, onClick: r => { setDetailId(r.id); setDetailTab('overview'); } },
          { key: 'supplierName', title: '供应商名称', width: 220 },
          { key: 'score', title: '综合得分', width: 95, type: 'number', render: v => <strong className="font-mono text-[#0958d9]">{v}</strong> },
          { key: 'grade', title: '绩效等级', width: 105, render: v => <QqtGradeBadge grade={v} /> },
          { key: 'publishStatus', title: '发布状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
          { key: 'periodRange', title: '考核时间范围', width: 115, align: 'center' },
          { key: 'period', title: '考核周期', width: 85, align: 'center' },
          { key: 'ptNo', title: '源考评单号', width: 130, onClick: r => !isSupplier && ctx?.navigate?.('perfAssessments', r.ptNo) },
          { key: 'supplierEls', title: '供应商ELS账号', width: 125, isEls: true },
          { key: 'category', title: '供货品类', width: 150 },
          { key: 'perfTplName', title: '考核模板', width: 235 },
          { key: 'publishTime', title: '发布时间', width: 160 },
        ]}
        actionWidth={isSupplier ? 105 : 225}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '详情与雷达图', onClick: () => { setDetailId(row.id); setDetailTab('overview'); } },
          !isSupplier && row.publishStatus !== '已发布' && { label: '发布', onClick: () => handlePublish([row.id]) },
          !isSupplier && ['C', 'D'].includes(row.grade) && { label: '发起整改', danger: true, onClick: () => handleTriggerRectification(row) },
        ]}
      />

      <QqtAuditLogModal
        open={Boolean(auditDocNo)}
        onClose={() => setAuditDocNo(null)}
        docNo={auditDocNo}
        logs={getDocLogs(state, auditDocNo)}
      />
    </>
  );
}
