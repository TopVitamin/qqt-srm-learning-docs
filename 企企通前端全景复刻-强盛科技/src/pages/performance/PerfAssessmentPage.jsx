import { useMemo, useState } from 'react';
import { Check, FileClock, Pencil, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { fmtNum, QqtGradeBadge, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { appendAuditLog, nextDocNo, NOW_STR, useSrmStore } from '../../store/srmStore';
import { calcGradeFromScore } from '../../store/actions/financePerfActions';
import { getDocLogs } from '../finance/financeHelpers';

const DIM_MAP = {
  成本: { key: 'cost', label: '成本' },
  交付: { key: 'delivery', label: '交付' },
  质量: { key: 'quality', label: '质量' },
  技术: { key: 'tech', label: '技术' },
  服务: { key: 'service', label: '服务' },
};

function computeSupplierDimScores(state, sup, prevDim = {}) {
  // 1. 交付：直接从 OTD 准时交货率底表计算
  const otdRows = (state.performance?.otdRecords || []).filter(r => r.supplierEls === sup.elsAccount);
  const delivery = otdRows.length > 0
    ? Math.round((otdRows.filter(r => r.perfJudge === '合格').length / otdRows.length) * 100)
    : (prevDim.delivery ?? sup.radarScores?.delivery ?? 85);

  // 2. 质量：直接从收货凭证(101) + 来料检验单计算批次合格率
  const vRows = (state.vouchers || []).filter(v => v.moveCode === '101' && v.supplierEls === sup.elsAccount);
  let quality = prevDim.quality ?? sup.radarScores?.quality ?? 88;
  if (vRows.length > 0) {
    let totalQty = 0;
    let totalPass = 0;
    vRows.forEach(v => {
      const ck = (state.incomingChecks || []).find(c => c.voucherNo === v.voucherNo);
      totalQty += Number(v.qty) || 0;
      totalPass += ck ? (Number(ck.passQty) || 0) : (Number(v.qty) || 0);
    });
    if (totalQty > 0) quality = Math.round((totalPass / totalQty) * 100);
  }

  // 3. 成本：优先取既有成本分或供应商档案基准分
  const cost = prevDim.cost ?? sup.radarScores?.price ?? 85;
  // 4. 技术 & 服务：手工评分维度
  const tech = prevDim.tech ?? sup.radarScores?.tech ?? 82;
  const service = prevDim.service ?? sup.radarScores?.service ?? 84;

  return { cost, delivery, quality, tech, service };
}

function calcWeightedTotal(dimScores, weights) {
  const w = weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
  const sum = (w.成本 + w.交付 + w.质量 + w.技术 + w.服务) || 100;
  const val = (
    (Number(dimScores?.cost) || 0) * (w.成本 / sum)
    + (Number(dimScores?.delivery) || 0) * (w.交付 / sum)
    + (Number(dimScores?.quality) || 0) * (w.质量 / sum)
    + (Number(dimScores?.tech) || 0) * (w.技术 / sum)
    + (Number(dimScores?.service) || 0) * (w.服务 / sum)
  );
  return Number(val.toFixed(1));
}

export function PerfAssessmentsView({ ctx, helpers }) {
  const { state, commit, dispatch } = useSrmStore();
  const { actor, toast, purchaseOrgOptions } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('base');
  const [formModal, setFormModal] = useState(null); // { mode: 'create'|'edit', id?, name, orgFull, perfTplNo, period, periodRange, supplierCategory, selectedSupEls[] }
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [auditDocNo, setAuditDocNo] = useState(null);

  const rows = state.performance?.assessments || [];
  const templates = (state.performance?.templates || []).filter(t => t.status !== '作废');
  const validNorms = (state.performance?.norms || []).filter(n => n.status === '有效');

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    rows,
    (p, id) => p.id === id || p.ptNo === id,
    hit => { setDetailId(hit.id); setDetailTab('base'); },
    () => setDetailId(null)
  );

  const activePt = detailId ? rows.find(p => p.id === detailId) || null : null;

  const openCreateModal = existing => {
    const defTpl = templates[0];
    if (existing) {
      setFormModal({
        mode: 'edit',
        id: existing.id,
        ptNo: existing.ptNo,
        name: existing.name,
        orgFull: `${existing.orgCode}_${existing.orgName}`,
        perfTplNo: existing.perfTplNo,
        period: existing.period,
        periodRange: existing.periodRange,
        supplierCategory: existing.supplierCategory,
        selectedSupEls: (existing.vendors || []).map(v => v.supplierEls),
      });
    } else {
      setFormModal({
        mode: 'create',
        name: '2026年12月核心生产性物料供应商QCDTS月度考评',
        orgFull: purchaseOrgOptions[0] || 'C01_强盛集团战略采购中心',
        perfTplNo: defTpl?.perfTplNo || 'T2026011501',
        period: '月度',
        periodRange: '2026-12',
        supplierCategory: '3C生产性核心物料类',
        selectedSupEls: (state.suppliers || []).filter(s => s.stage === '合格供应商').slice(0, 4).map(s => s.elsAccount),
      });
    }
  };

  // 彻底修复旧代码闭包竞态：直接用形参 startImmediately 控制新建草稿 vs 立即发起评分
  const handleSavePt = startImmediately => {
    if (!formModal) return;
    if (!formModal.name?.trim()) {
      toast('请填写绩效考评单名称', 'error');
      return;
    }
    if (!formModal.selectedSupEls?.length) {
      toast('请至少勾选一家参与考评的供应商', 'error');
      return;
    }
    const tpl = (state.performance?.templates || []).find(t => t.perfTplNo === formModal.perfTplNo) || templates[0];
    const weights = tpl?.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
    const [orgCode, ...orgRest] = String(formModal.orgFull || 'C01_强盛集团战略采购中心').split('_');
    const orgName = orgRest.join('_') || orgCode;

    let targetId = formModal.id;
    let savedPtNo = formModal.ptNo;

    commit(prev => {
      const existingPt = formModal.id ? prev.performance.assessments.find(x => x.id === formModal.id) : null;
      const vendors = formModal.selectedSupEls.map(els => {
        const sup = prev.suppliers.find(s => s.elsAccount === els) || prev.suppliers[0];
        const oldVendor = existingPt?.vendors?.find(v => v.supplierEls === els);
        const dimScores = computeSupplierDimScores(prev, sup, oldVendor?.dimScores);
        const score = calcWeightedTotal(dimScores, weights);
        return {
          supplierEls: sup.elsAccount,
          supplierErp: sup.erpCode || 'V20260101',
          supplierName: sup.name,
          category: sup.category || formModal.supplierCategory,
          dimScores,
          score,
          grade: calcGradeFromScore(score),
        };
      });

      if (existingPt) {
        Object.assign(existingPt, {
          name: formModal.name.trim(),
          status: startImmediately ? '评分中' : '新建',
          execTime: startImmediately ? NOW_STR() : existingPt.execTime,
          orgCode,
          orgName,
          perfTplNo: tpl?.perfTplNo || formModal.perfTplNo,
          perfTplName: tpl?.perfTplName || '强盛3C生产性核心物料月度QCDTS考评模板',
          supplierCategory: formModal.supplierCategory,
          period: formModal.period,
          periodRange: formModal.periodRange,
          vendors,
        });
      } else {
        savedPtNo = nextDocNo('PT', (prev.performance.assessments || []).map(p => p.ptNo), 2);
        targetId = `PT-${Date.now()}`;
        prev.performance.assessments.unshift({
          id: targetId,
          ptNo: savedPtNo,
          name: formModal.name.trim(),
          status: startImmediately ? '评分中' : '新建',
          orgType: '采购组织',
          execTime: startImmediately ? NOW_STR() : '',
          orgCode,
          orgName,
          perfTplNo: tpl?.perfTplNo || formModal.perfTplNo,
          perfTplName: tpl?.perfTplName || '强盛3C生产性核心物料月度QCDTS考评模板',
          supplierCategory: formModal.supplierCategory,
          period: formModal.period,
          periodRange: formModal.periodRange,
          vendors,
        });
      }

      if (tpl) {
        const t = prev.performance.templates.find(x => x.perfTplNo === tpl.perfTplNo);
        if (t && t.status === '未使用') t.status = '已使用';
      }

      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/performance/savePt',
        content: `${formModal.mode === 'edit' ? '编辑' : '新建'}绩效考评单 ${savedPtNo}（${vendors.length}家供方，状态：${startImmediately ? '评分中' : '新建'}）`,
        docNo: savedPtNo,
        actionType: startImmediately ? '发起绩效评分' : '保存考评草稿',
      });
      return prev;
    });

    setFormModal(null);
    setDetailId(targetId);
    setDetailTab(startImmediately ? 'scores' : 'base');
    toast(startImmediately ? `绩效考评单 ${savedPtNo} 已发起并自动采集 OTD/质量系统指标！` : `绩效考评草稿 ${savedPtNo} 已保存`);
  };

  // 手工维度精准写入（严格只更新被修改的维度 key，基于当前模板真实权重重算总分与等级！）
  const handleUpdateManualDim = (pt, supplierEls, dimKey, rawVal) => {
    const val = Math.max(0, Math.min(100, Number(rawVal) || 0));
    const tpl = (state.performance?.templates || []).find(t => t.perfTplNo === pt.perfTplNo);
    const weights = tpl?.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };

    commit(prev => {
      const target = prev.performance.assessments.find(x => x.id === pt.id);
      if (!target) return prev;
      const v = (target.vendors || []).find(item => item.supplierEls === supplierEls);
      if (v) {
        const nextDim = {
          ...(v.dimScores || { cost: v.score, delivery: v.score, quality: v.score, tech: v.score, service: v.score }),
          [dimKey]: val,
        };
        v.dimScores = nextDim;
        v.score = calcWeightedTotal(nextDim, weights);
        v.grade = calcGradeFromScore(v.score);
      }
      return prev;
    });
  };

  // 重新从 OTD / 批次质检底表采集系统计算维度
  const handleRefreshSystemScores = pt => {
    const tpl = (state.performance?.templates || []).find(t => t.perfTplNo === pt.perfTplNo);
    const weights = tpl?.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
    commit(prev => {
      const target = prev.performance.assessments.find(x => x.id === pt.id);
      if (!target) return prev;
      (target.vendors || []).forEach(v => {
        const sup = prev.suppliers.find(s => s.elsAccount === v.supplierEls) || { elsAccount: v.supplierEls };
        const fresh = computeSupplierDimScores(prev, sup, v.dimScores);
        v.dimScores = {
          ...(v.dimScores || {}),
          delivery: fresh.delivery,
          quality: fresh.quality,
          cost: fresh.cost,
        };
        v.score = calcWeightedTotal(v.dimScores, weights);
        v.grade = calcGradeFromScore(v.score);
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/performance/recalc',
        content: `考评单 ${pt.ptNo} 重新采集 OTD 准时交货率与批次质检合格率，已刷新加权总分`,
        docNo: pt.ptNo,
        actionType: '重算系统指标',
      });
      return prev;
    });
    toast('已基于最新 OTD 申诉结果与来料质检底表重算交付/质量维度得分！');
  };

  const handleCompletePt = pt => {
    const res = dispatch({ type: 'COMPLETE_PERF_ASSESSMENT', id: pt.id, actor });
    toast(`考评单 ${pt.ptNo} 已评分完成，1对N自动拆单生成 ${res?.createdCount || 0} 份供应商绩效报告(BG)！`);
  };

  if (activePt) {
    const tpl = (state.performance?.templates || []).find(t => t.perfTplNo === activePt.perfTplNo);
    const weights = tpl?.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
    const isScoring = activePt.status === '评分中';
    const isDraft = activePt.status === '新建';

    // 构建「供应商 × 考核指标」细项打分矩阵
    const scoreMatrixRows = (activePt.vendors || []).flatMap(v => {
      const ds = v.dimScores || { cost: v.score, delivery: v.score, quality: v.score, tech: v.score, service: v.score };
      return validNorms.map(n => {
        const meta = DIM_MAP[n.normType] || { key: 'service', label: n.normType };
        const rawScore = Number(ds[meta.key] ?? 80);
        const dimWeight = weights[n.normType] ?? 20;
        return {
          rowId: `${v.supplierEls}_${n.id}`,
          supplierEls: v.supplierEls,
          supplierName: v.supplierName,
          normNo: n.normNo,
          normName: n.name,
          normType: n.normType,
          dimKey: meta.key,
          scoreMode: n.scoreMode,
          dimWeight,
          rawScore,
          weightedPart: Number(((rawScore * dimWeight) / 100).toFixed(1)),
        };
      });
    });

    const generatedBgs = (state.performance?.reports || []).filter(r => r.ptNo === activePt.ptNo);

    return (
      <>
        <QqtDetailShell
          title={`供应商绩效考评单 · ${activePt.ptNo}`}
          subtitle={`${activePt.name} (${activePt.period} · ${activePt.periodRange})`}
          status={activePt.status}
          copyValue={activePt.ptNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            isDraft && {
              label: '编辑草稿',
              icon: Pencil,
              onClick: () => openCreateModal(activePt),
            },
            isDraft && {
              label: '发起评分',
              tone: 'primary',
              icon: Play,
              onClick: () => {
                commit(prev => {
                  const target = prev.performance.assessments.find(x => x.id === activePt.id);
                  if (target) {
                    target.status = '评分中';
                    target.execTime = NOW_STR();
                  }
                  appendAuditLog(prev, {
                    user: actor,
                    method: 'POST /srm/performance/start',
                    content: `发起考评单 ${activePt.ptNo} 进入评分中`,
                    docNo: activePt.ptNo,
                    actionType: '发起评分',
                  });
                  return prev;
                });
                setDetailTab('scores');
                toast(`考评单 ${activePt.ptNo} 已进入【评分中】，请完成手工维度打分`);
              },
            },
            isScoring && {
              label: '重新采集系统指标',
              icon: RefreshCw,
              onClick: () => handleRefreshSystemScores(activePt),
            },
            isScoring && {
              label: '完成评分并1对N拆单BG',
              tone: 'primary',
              icon: Check,
              onClick: () => setConfirmDlg({
                title: '确认完成绩效评分并生成报告',
                message: `确定结束考评单 ${activePt.ptNo} 的评分吗？`,
                description: `系统将按模板【${activePt.perfTplName}】的五维权重为 ${(activePt.vendors || []).length} 家供应商自动生成独立 BG 绩效报告，并同步更新供应商主数据绩效等级。`,
                tone: 'primary',
                confirmText: '完成评分并拆单',
                onConfirm: () => handleCompletePt(activePt),
              }),
            },
            activePt.status === '评分完成' && {
              label: `查看已拆单报告 (${generatedBgs.length})`,
              tone: 'primary',
              onClick: () => ctx?.navigate?.('perfReports'),
            },
            { label: '操作日志', icon: FileClock, onClick: () => setAuditDocNo(activePt.ptNo) },
          ].filter(Boolean)}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'base', label: '① 基础信息' },
              { key: 'vendors', label: '② 考评供应商汇总', badge: (activePt.vendors || []).length },
              { key: 'scores', label: '③ 指标打分明细', badge: scoreMatrixRows.length },
              { key: 'weights', label: '④ 模板权重配置', badge: 5 },
              { key: 'reports', label: '⑤ 拆单绩效报告(BG)', badge: generatedBgs.length },
            ]}
          />

          <div className="p-3.5">
            {detailTab === 'base' && (
              <QqtFormGrid
                editable={false}
                values={activePt}
                fields={[
                  { key: 'ptNo', label: '考评单编号', required: true },
                  { key: 'name', label: '绩效考核名称', span: 2, required: true },
                  { key: 'status', label: '考核状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'period', label: '考核周期' },
                  { key: 'periodRange', label: '考核时间范围', required: true },
                  { key: 'perfTplNo', label: '引用模板编号', onClick: () => ctx?.navigate?.('perfTemplates', activePt.perfTplNo) },
                  { key: 'perfTplName', label: '引用绩效模板', span: 2 },
                  { key: 'orgType', label: '组织维度' },
                  { key: 'orgCode', label: '采购组织编码' },
                  { key: 'orgName', label: '采购组织名称' },
                  { key: 'supplierCategory', label: '考评品类范围' },
                  { key: 'vendorCount', label: '参评供应商家数', value: `${(activePt.vendors || []).length} 家` },
                  { key: 'execTime', label: '最近算分/执行时间', value: activePt.execTime || '待发起评分' },
                ]}
              />
            )}

            {detailTab === 'vendors' && (
              <QqtDataTable
                caption="参评供应商五维汇总得分"
                selectable={false}
                hidePagination
                rows={(activePt.vendors || []).map(v => ({
                  ...v,
                  cost: v.dimScores?.cost ?? v.score,
                  delivery: v.dimScores?.delivery ?? v.score,
                  quality: v.dimScores?.quality ?? v.score,
                  tech: v.dimScores?.tech ?? v.score,
                  service: v.dimScores?.service ?? v.score,
                }))}
                rowKey="supplierEls"
                onElsClick={ctx?.onElsClick}
                columns={[
                  { key: 'supplierEls', title: '供应商ELS号', width: 120, isEls: true },
                  { key: 'supplierName', title: '供应商名称', width: 220 },
                  { key: 'category', title: '供货品类', width: 145 },
                  { key: 'cost', title: `成本(${weights.成本}%)`, width: 95, type: 'number' },
                  { key: 'delivery', title: `交付(${weights.交付}%)`, width: 95, type: 'number' },
                  { key: 'quality', title: `质量(${weights.质量}%)`, width: 95, type: 'number' },
                  { key: 'tech', title: `技术(${weights.技术}%)`, width: 95, type: 'number' },
                  { key: 'service', title: `服务(${weights.服务}%)`, width: 95, type: 'number' },
                  {
                    key: 'score',
                    title: '加权综合得分',
                    width: 115,
                    type: 'number',
                    render: v => <strong className="font-mono text-[#0958d9]">{fmtNum(v, 1)}</strong>,
                  },
                  { key: 'grade', title: '评定等级', width: 105, render: v => <QqtGradeBadge grade={v} /> },
                ]}
              />
            )}

            {detailTab === 'scores' && (
              <div className="space-y-2.5">
                <div className="px-3 py-2 rounded bg-[#f0f7ff] border border-[#91d5ff] text-[12px] text-[#0958d9]">
                  {isScoring
                    ? '当前处于【评分中】：标有「系统计算」的成本/交付/质量指标由 OTD 准时交货率与批次质检底表自动采集锁定；标有「手工填写」的技术/服务维度可直接行内打分（0-100），加权总分与等级实时联动重算！'
                    : '当前单据为非评分态，明细数据只读展示。'}
                </div>
                <QqtDataTable
                  caption="指标维度打分明细"
                  selectable={false}
                  hidePagination
                  rows={scoreMatrixRows}
                  rowKey="rowId"
                  columns={[
                    { key: 'supplierName', title: '供应商名称', width: 210 },
                    { key: 'normType', title: '维度', width: 75, align: 'center' },
                    { key: 'normName', title: '考核指标名称', width: 230 },
                    { key: 'scoreMode', title: '评分方式', width: 105, render: v => <QqtStatusBadge value={v} /> },
                    { key: 'dimWeight', title: '维度权重%', width: 95, type: 'number' },
                    {
                      key: 'rawScore',
                      title: '维度得分 (0-100)',
                      width: 140,
                      align: 'right',
                      render: (v, r) => (
                        isScoring && r.scoreMode === '手工填写' ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            aria-label={`${r.supplierName}-${r.normType}得分`}
                            value={v}
                            onChange={e => handleUpdateManualDim(activePt, r.supplierEls, r.dimKey, e.target.value)}
                            className="qqt-input w-24 h-[26px] text-right font-mono !bg-[#fdeeee] !border-[#ffccc7]"
                          />
                        ) : (
                          <span className="font-mono font-semibold text-[#262626]">{v}</span>
                        )
                      ),
                    },
                    { key: 'weightedPart', title: '折算加权分', width: 105, type: 'number', precision: 1 },
                  ]}
                />
              </div>
            )}

            {detailTab === 'weights' && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                {Object.entries(weights).map(([dim, val]) => (
                  <div key={dim} className="border border-[#e8e8e8] bg-[#fafafa] rounded p-3 text-center">
                    <div className="text-[12px] text-[#595959]">{dim}维度权重</div>
                    <div className="text-[20px] font-bold font-mono text-[#0958d9] mt-1">{val}%</div>
                  </div>
                ))}
              </div>
            )}

            {detailTab === 'reports' && (
              <QqtDataTable
                caption="已1对N拆单生成的供应商绩效报告 (BG)"
                selectable={false}
                hidePagination
                rows={generatedBgs}
                rowKey="id"
                columns={[
                  { key: 'bgNo', title: '绩效报告编号', width: 165, onClick: r => ctx?.navigate?.('perfReports', r.id) },
                  { key: 'supplierName', title: '供应商名称', width: 225 },
                  { key: 'score', title: '综合得分(取整)', width: 120, type: 'number', render: v => <strong className="font-mono text-[#0958d9]">{v}</strong> },
                  { key: 'grade', title: '绩效等级', width: 105, render: v => <QqtGradeBadge grade={v} /> },
                  { key: 'publishStatus', title: '发布状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'publishTime', title: '发布时间', width: 165 },
                ]}
              />
            )}
          </div>
        </QqtDetailShell>

        {renderModals()}
      </>
    );
  }

  function renderModals() {
    return (
      <>
        {formModal && (
          <QqtDialog
            open
            title={formModal.mode === 'edit' ? `编辑绩效考评草稿 · ${formModal.ptNo}` : '新建供应商绩效考评单 (PT)'}
            width={820}
            onClose={() => setFormModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setFormModal(null)}>取消</QqtButton>
                <QqtButton onClick={() => handleSavePt(false)}>保存草稿(新建)</QqtButton>
                <QqtButton tone="primary" icon={Play} onClick={() => handleSavePt(true)}>创建并立即发起评分</QqtButton>
              </>
            }
          >
            <div className="space-y-3">
              <QqtFormGrid
                editable
                values={formModal}
                onChange={(k, v) => setFormModal(old => ({ ...old, [k]: v }))}
                fields={[
                  { key: 'name', label: '考核方案名称', required: true, span: 3 },
                  { key: 'orgFull', label: '考核采购组织', type: 'select', required: true, options: purchaseOrgOptions },
                  {
                    key: 'perfTplNo',
                    label: '引用绩效模板',
                    type: 'select',
                    required: true,
                    span: 2,
                    options: templates.map(t => ({ value: t.perfTplNo, label: `${t.perfTplNo}_${t.perfTplName}` })),
                  },
                  { key: 'period', label: '考核周期', type: 'select', required: true, options: ['月度', '季度', '半年度', '年度'] },
                  { key: 'periodRange', label: '考核时间范围', required: true, placeholder: '如 2026-12 或 2026-Q4' },
                  { key: 'supplierCategory', label: '考评品类范围' },
                ]}
              />

              <div className="border border-[#e8e8e8] rounded p-3 bg-[#fafafa] space-y-2">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-semibold text-[#262626]">
                    勾选参与本期考评的供应商（已选 {formModal.selectedSupEls.length} 家）
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="qqt-link text-[12px]"
                      onClick={() => setFormModal(old => ({
                        ...old,
                        selectedSupEls: (state.suppliers || []).filter(s => s.stage === '合格供应商').map(s => s.elsAccount),
                      }))}
                    >
                      全选合格供方
                    </button>
                    <button
                      type="button"
                      className="qqt-link text-[12px]"
                      onClick={() => setFormModal(old => ({ ...old, selectedSupEls: [] }))}
                    >
                      清空
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto">
                  {(state.suppliers || []).map(sup => {
                    const checked = formModal.selectedSupEls.includes(sup.elsAccount);
                    return (
                      <label
                        key={sup.elsAccount}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-[12px] cursor-pointer ${
                          checked ? 'bg-[#e6f7ff] border-[#91d5ff]' : 'bg-white border-[#e8e8e8]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={e => {
                            const on = e.target.checked;
                            setFormModal(old => ({
                              ...old,
                              selectedSupEls: on
                                ? [...old.selectedSupEls, sup.elsAccount]
                                : old.selectedSupEls.filter(x => x !== sup.elsAccount),
                            }));
                          }}
                        />
                        <span className="font-mono text-[#595959]">{sup.elsAccount}</span>
                        <span className="truncate flex-1">{sup.name}</span>
                        <QqtStatusBadge value={sup.stage} />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(confirmDlg)}
          title={confirmDlg?.title}
          message={confirmDlg?.message}
          description={confirmDlg?.description}
          tone={confirmDlg?.tone || 'warning'}
          confirmText={confirmDlg?.confirmText || '确认'}
          onClose={() => setConfirmDlg(null)}
          onConfirm={() => confirmDlg?.onConfirm?.()}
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

  return (
    <>
      <StandardListPage
        tableCode="PurchasePerformanceAssessmentList"
        caption="绩效管理（批量考评单）"
        rows={rows}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '评分中', label: '评分中' },
          { key: '评分完成', label: '评分完成' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '考评单编号/名称/模板', keys: ['ptNo', 'name', 'perfTplName', 'periodRange'] },
          { key: 'period', label: '考核周期', type: 'select', options: ['月度', '季度', '半年度', '年度'] },
        ]}
        toolbarActions={[
          { label: '新增考评单', tone: 'primary', icon: Plus, onClick: () => openCreateModal(null) },
        ]}
        columns={[
          { key: 'ptNo', title: '考评单编号', width: 135, onClick: r => { setDetailId(r.id); setDetailTab('base'); } },
          { key: 'name', title: '绩效考核名称', width: 290 },
          { key: 'status', title: '考核状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
          { key: 'period', title: '考核周期', width: 85, align: 'center' },
          { key: 'periodRange', title: '考核范围', width: 100, align: 'center' },
          { key: 'vendorCount', title: '参评供方', width: 95, align: 'center', render: (_, r) => `${(r.vendors || []).length} 家` },
          { key: 'perfTplName', title: '引用绩效模板', width: 245 },
          { key: 'orgName', title: '考核组织', width: 175 },
          { key: 'execTime', title: '最近执行时间', width: 165 },
        ]}
        actionWidth={220}
        rowActions={row => [
          { label: row.status === '评分中' ? '去打分' : '详情', onClick: () => { setDetailId(row.id); setDetailTab(row.status === '评分中' ? 'scores' : 'base'); } },
          row.status === '新建' && { label: '编辑', onClick: () => openCreateModal(row) },
          row.status === '评分中' && {
            label: '完成拆单',
            onClick: () => setConfirmDlg({
              title: '确认完成绩效评分并拆单',
              message: `确定完成考评单 ${row.ptNo} 并为 ${(row.vendors || []).length} 家供应商拆单生成 BG 报告吗？`,
              tone: 'primary',
              confirmText: '完成拆单',
              onConfirm: () => handleCompletePt(row),
            }),
          },
          row.status === '新建' && {
            label: '删除',
            danger: true,
            icon: Trash2,
            onClick: () => setConfirmDlg({
              title: '删除绩效考评草稿',
              message: `确定删除新建考评单 ${row.ptNo} 吗？`,
              tone: 'danger',
              confirmText: '确认删除',
              onConfirm: () => {
                commit(prev => {
                  prev.performance.assessments = prev.performance.assessments.filter(x => x.id !== row.id);
                  return prev;
                });
                toast('绩效考评草稿已删除');
              },
            }),
          },
        ]}
      />

      {renderModals()}
    </>
  );
}
