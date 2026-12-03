import { useMemo, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtGradeBadge, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { appendAuditLog, nextDocNo, TODAY, useSrmStore } from '../../store/srmStore';

const DEFAULT_GRADE_INTERVALS = [
  { seq: 1, startScore: 0, endScore: 60, desc: '不合格（冻结新项目定点并发起8D绩效整改）', grade: 'D' },
  { seq: 2, startScore: 60, endScore: 70, desc: '合格（预警辅导，限缩下季度配额）', grade: 'C' },
  { seq: 3, startScore: 70, endScore: 80, desc: '良好（保持正常量产供货配额）', grade: 'B' },
  { seq: 4, startScore: 80, endScore: 100, desc: '优秀（战略S级核心供方，优先授标）', grade: 'A' },
];

export function PerfTemplatesView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { actor, toast } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('base');
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('强盛3C电声与马达专项考评模板,25,25,30,10,10');
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [form, setForm] = useState({
    id: null,
    perfTplName: '强盛3C结构与包材季度QCDTS考评模板',
    validFrom: TODAY,
    validTo: '2027-12-31',
    weights: { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 },
  });

  const rows = useMemo(() => {
    return (state.performance?.templates || []).map(t => ({
      ...t,
      effectiveStatus: t.status === '作废' ? '作废' : (t.validFrom > TODAY ? '未生效' : t.status),
    }));
  }, [state.performance?.templates]);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    rows,
    (t, id) => t.id === id || t.perfTplNo === id,
    hit => { setDetailId(hit.id); setDetailTab('base'); },
    () => setDetailId(null)
  );

  const activeTpl = detailId ? rows.find(t => t.id === detailId) || null : null;
  const weightSum = Object.values(form.weights || {}).reduce((s, v) => s + (Number(v) || 0), 0);

  const handleSaveTpl = () => {
    if (!form.perfTplName?.trim()) {
      toast('请填写绩效模板名称', 'error');
      return;
    }
    if (weightSum !== 100) {
      toast(`QCDTS 五维指标类型权重之和必须等于 100%（当前为 ${weightSum}%）`, 'error');
      return;
    }
    commit(prev => {
      if (form.id) {
        prev.performance.templates = prev.performance.templates.map(t => (t.id === form.id ? {
          ...t,
          perfTplName: form.perfTplName,
          validFrom: form.validFrom,
          validTo: form.validTo,
          weights: { ...form.weights },
        } : t));
      } else {
        const perfTplNo = nextDocNo('T', prev.performance.templates.map(t => t.perfTplNo), 2);
        prev.performance.templates.unshift({
          id: `PTPL-${Date.now()}`,
          tplCode: 'TC2026011501',
          tplName: '标准类型',
          tplVer: '1',
          perfTplNo,
          perfTplName: form.perfTplName,
          perfVer: '1',
          status: form.validFrom > TODAY ? '未生效' : '未使用',
          validFrom: form.validFrom,
          validTo: form.validTo,
          weights: { ...form.weights },
        });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/perfTpl/save',
        content: `${form.id ? '编辑' : '新建'}绩效考评模板：${form.perfTplName}（权重 ${JSON.stringify(form.weights)}）`,
        docNo: form.perfTplName,
        actionType: form.id ? '编辑绩效模板' : '新建绩效模板',
      });
      return prev;
    });
    setCreateOpen(false);
    toast('绩效考评模板已保存生效');
  };

  const handleImportCsv = () => {
    const lines = importText.split('\n').map(l => l.trim()).filter(Boolean);
    let added = 0;
    commit(prev => {
      const nos = prev.performance.templates.map(t => t.perfTplNo);
      lines.forEach((line, idx) => {
        const [name, c = 30, d = 30, q = 20, t = 10, s = 10] = line.split(',').map(x => x.trim());
        const wc = Number(c) || 0, wd = Number(d) || 0, wq = Number(q) || 0, wt = Number(t) || 0, ws = Number(s) || 0;
        if (!name || wc + wd + wq + wt + ws !== 100) return;
        const perfTplNo = nextDocNo('T', nos, 2);
        nos.push(perfTplNo);
        prev.performance.templates.unshift({
          id: `PTPL-${Date.now()}-${idx}`,
          tplCode: 'TC2026011501',
          tplName: '批量导入模板',
          tplVer: '1',
          perfTplNo,
          perfTplName: name,
          perfVer: '1',
          status: '未使用',
          validFrom: TODAY,
          validTo: '2027-12-31',
          weights: { 成本: wc, 交付: wd, 质量: wq, 技术: wt, 服务: ws },
        });
        added += 1;
      });
      return prev;
    });
    if (!added) {
      toast('导入失败：每行格式为「模板名称,成本,交付,质量,技术,服务」且权重之和须为 100', 'error');
      return;
    }
    setImportOpen(false);
    toast(`成功导入 ${added} 份绩效考评模板`);
  };

  if (activeTpl) {
    const w = activeTpl.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
    const normLines = (state.performance?.norms || []).filter(n => n.status === '有效').map(n => ({
      ...n,
      dimWeight: w[n.normType] ?? 20,
      subWeight: 100,
      scorer: n.scoreMode === '系统计算' ? 'SRM系统引擎自动提取' : (n.normType === '技术' ? '研发工程部总监' : 'zhangwei_张伟 (SQE)'),
    }));

    return (
      <>
        <QqtDetailShell
          title={`绩效模板详情 · ${activeTpl.perfTplNo}`}
          subtitle={activeTpl.perfTplName}
          status={activeTpl.effectiveStatus}
          copyValue={activeTpl.perfTplNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            activeTpl.effectiveStatus !== '作废' && {
              label: '编辑权重与有效期',
              tone: 'primary',
              onClick: () => {
                setForm({
                  id: activeTpl.id,
                  perfTplName: activeTpl.perfTplName,
                  validFrom: activeTpl.validFrom,
                  validTo: activeTpl.validTo,
                  weights: { ...w },
                });
                setCreateOpen(true);
              },
            },
          ].filter(Boolean)}
        >
          <QqtTabs
            tabs={[
              { key: 'base', label: '基础信息' },
              { key: 'weights', label: '绩效模板行信息(QCDTS权重及指标)', badge: normLines.length },
              { key: 'grades', label: '评分细则(A/B/C/D等级区间)', badge: 4 },
            ]}
            active={detailTab}
            onChange={setDetailTab}
          />
          <div className="p-3.5">
            {detailTab === 'base' && (
              <QqtFormGrid
                editable={false}
                values={activeTpl}
                fields={[
                  { key: 'perfTplNo', label: '绩效模板编号', value: activeTpl.perfTplNo },
                  { key: 'perfTplName', label: '绩效模板名称', value: activeTpl.perfTplName, required: true },
                  { key: 'perfVer', label: '版本号', value: `V${activeTpl.perfVer}` },
                  { key: 'validFrom', label: '生效日期', value: activeTpl.validFrom, required: true },
                  { key: 'validTo', label: '失效日期', value: activeTpl.validTo },
                  { key: 'effectiveStatus', label: '模板状态', render: () => <QqtStatusBadge value={activeTpl.effectiveStatus} /> },
                  { key: 'scope', label: '适用物料/供方分类', value: '3C生产性核心物料全体合格供应商', span: 3 },
                ]}
              />
            )}

            {detailTab === 'weights' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                  {Object.entries(w).map(([dim, val]) => (
                    <div key={dim} className="border border-[#91d5ff] bg-[#f0f8ff] rounded-[2px] p-2.5 text-center">
                      <div className="text-[12px] text-[#595959]">{dim}维度权重</div>
                      <div className="text-[18px] font-bold text-[#0958d9] font-mono mt-0.5">{val}%</div>
                    </div>
                  ))}
                </div>
                <QqtDataTable
                  caption="模板关联考核指标行"
                  selectable={false}
                  hidePagination
                  rows={normLines}
                  columns={[
                    { key: 'normNo', title: '指标编码', width: 150, onClick: r => ctx?.navigate?.('perfNorms', r.id) },
                    { key: 'name', title: '指标名称', width: 240 },
                    { key: 'normType', title: '指标类型', width: 95, align: 'center' },
                    { key: 'dimWeight', title: '维度权重(%)', width: 110, type: 'number' },
                    { key: 'subWeight', title: '维度内子权重(%)', width: 130, type: 'number' },
                    { key: 'scoreMode', title: '评分方式', width: 110, render: v => <QqtStatusBadge value={v} /> },
                    { key: 'scorer', title: '指定评分人/数据源', width: 210 },
                  ]}
                />
              </div>
            )}

            {detailTab === 'grades' && (
              <QqtDataTable
                caption="A/B/C/D等级映射细则"
                selectable={false}
                hidePagination
                rows={DEFAULT_GRADE_INTERVALS}
                rowKey="seq"
                columns={[
                  { key: 'startScore', title: '开始区间(分)', width: 130, type: 'number' },
                  { key: 'endScore', title: '结束区间(分)', width: 130, type: 'number' },
                  { key: 'grade', title: '绩效等级', width: 140, render: v => <QqtGradeBadge grade={v} /> },
                  { key: 'desc', title: '评分描述及管控策略', width: 420 },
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
        {createOpen && (
          <QqtDialog
            open={createOpen}
            title={form.id ? '编辑绩效考评模板' : '新增绩效考评模板 (QCDTS五维权重)'}
            width={760}
            onClose={() => setCreateOpen(false)}
            footer={
              <>
                <QqtButton onClick={() => setCreateOpen(false)}>取消</QqtButton>
                <QqtButton tone="primary" onClick={handleSaveTpl}>保存模板</QqtButton>
              </>
            }
          >
            <div className="space-y-3">
              <QqtFormGrid
                editable
                columns={2}
                values={form}
                onChange={(k, v) => setForm(old => ({ ...old, [k]: v }))}
                fields={[
                  { key: 'perfTplName', label: '绩效模板名称', required: true, span: 3 },
                  { key: 'validFrom', label: '生效日期', type: 'date', required: true },
                  { key: 'validTo', label: '失效日期', type: 'date', required: true },
                  { key: 'sumCheck', label: '五维权重合计', value: `${weightSum}%`, readOnly: true },
                ]}
              />
              <div className="border border-[#e8e8e8] rounded p-3 bg-[#fafafa]">
                <div className="font-semibold text-[12.5px] mb-2 flex items-center justify-between">
                  <span>QCDTS 五维指标类型权重配置（要求合计 = 100%）</span>
                  <span className={weightSum === 100 ? 'text-[#389e0d]' : 'text-[#cf1322]'}>当前合计：{weightSum}%</span>
                </div>
                <div className="grid grid-cols-5 gap-2.5">
                  {['成本', '交付', '质量', '技术', '服务'].map(dim => (
                    <label key={dim} className="block text-[12px] space-y-1">
                      <span>{dim}权重(%)</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={form.weights[dim] ?? 0}
                        onChange={e => setForm(old => ({
                          ...old,
                          weights: { ...old.weights, [dim]: Number(e.target.value) || 0 },
                        }))}
                        className="qqt-input w-full text-center font-mono"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </QqtDialog>
        )}

        {importOpen && (
          <QqtDialog
            open
            title="批量导入绩效模板 (CSV)"
            width={620}
            onClose={() => setImportOpen(false)}
            footer={
              <>
                <QqtButton onClick={() => setImportOpen(false)}>取消</QqtButton>
                <QqtButton tone="primary" onClick={handleImportCsv}>校验并导入</QqtButton>
              </>
            }
          >
            <div className="space-y-2 text-[12.5px]">
              <p className="text-[#595959] m-0">请按每行一条输入：<code>模板名称,成本权重,交付权重,质量权重,技术权重,服务权重</code>（五项之和须等于100）：</p>
              <textarea
                rows={5}
                value={importText}
                onChange={e => setImportText(e.target.value)}
                className="qqt-input w-full h-auto py-1.5 font-mono text-[12px]"
              />
            </div>
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(confirmDlg)}
          title={confirmDlg?.title}
          message={confirmDlg?.message}
          tone="danger"
          confirmText="确认执行"
          onClose={() => setConfirmDlg(null)}
          onConfirm={() => confirmDlg?.onConfirm?.()}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchasePerformanceTemplateList"
        caption="绩效模板管理"
        rows={rows}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入绩效模板编号/绩效模板名称', keys: ['perfTplNo', 'perfTplName', 'tplCode'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          {
            label: '+ 新增',
            tone: 'primary',
            onClick: () => {
              setForm({
                id: null,
                perfTplName: '强盛3C包材与结构件季度QCDTS考评模板',
                validFrom: TODAY,
                validTo: '2027-12-31',
                weights: { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 },
              });
              setCreateOpen(true);
            },
          },
          { label: '导出', icon: Download, onClick: () => exportCsv('绩效模板') },
          { label: '导入', icon: Upload, onClick: () => setImportOpen(true) },
        ]}
        columns={[
          { key: 'perfTplNo', title: '绩效模板编号', width: 150, onClick: r => { setDetailId(r.id); setDetailTab('base'); } },
          { key: 'perfTplName', title: '绩效模板名称', width: 280 },
          { key: 'effectiveStatus', title: '模板状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
          {
            key: 'weights',
            title: 'QCDTS五维权重',
            width: 240,
            render: w => {
              const x = w || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 };
              return <span className="font-mono text-[12px] text-[#595959]">成{x.成本} / 交{x.交付} / 质{x.质量} / 技{x.技术} / 服{x.服务}</span>;
            },
          },
          { key: 'validFrom', title: '生效日期', width: 115 },
          { key: 'validTo', title: '失效日期', width: 115 },
          { key: 'perfVer', title: '版本', width: 70, align: 'center', render: v => `V${v || 1}` },
          { key: 'tplCode', title: '模板编码', width: 125 },
          { key: 'tplName', title: '模板类型', width: 115 },
        ]}
        actionWidth={205}
        rowActions={row => [
          { label: '查看', onClick: () => { setDetailId(row.id); setDetailTab('base'); } },
          {
            label: '编辑',
            disabled: row.effectiveStatus === '作废',
            onClick: () => {
              setForm({
                id: row.id,
                perfTplName: row.perfTplName,
                validFrom: row.validFrom,
                validTo: row.validTo,
                weights: { ...(row.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 }) },
              });
              setCreateOpen(true);
            },
          },
          {
            label: '复制',
            onClick: () => {
              setForm({
                id: null,
                perfTplName: `${row.perfTplName}_V2`,
                validFrom: TODAY,
                validTo: row.validTo,
                weights: { ...(row.weights || { 成本: 30, 交付: 30, 质量: 20, 技术: 10, 服务: 10 }) },
              });
              setCreateOpen(true);
            },
          },
          {
            label: '更多',
            items: [
              {
                label: '作废',
                danger: true,
                disabled: row.effectiveStatus === '作废',
                onClick: () => setConfirmDlg({
                  title: '作废绩效模板',
                  message: `确定作废绩效模板 ${row.perfTplNo} 吗？`,
                  onConfirm: () => {
                    commit(prev => {
                      const t = prev.performance.templates.find(x => x.id === row.id);
                      if (t) t.status = '作废';
                      return prev;
                    });
                    toast(`模板 ${row.perfTplNo} 已作废`, 'warn');
                  },
                }),
              },
              {
                label: '删除',
                danger: true,
                disabled: row.status === '已使用',
                onClick: () => setConfirmDlg({
                  title: '删除绩效模板',
                  message: `确定删除未使用模板 ${row.perfTplNo} 吗？`,
                  onConfirm: () => {
                    commit(prev => {
                      prev.performance.templates = prev.performance.templates.filter(x => x.id !== row.id);
                      return prev;
                    });
                    toast('模板已删除');
                  },
                }),
              },
            ],
          },
        ]}
      />

      {renderModals()}
    </>
  );
}
