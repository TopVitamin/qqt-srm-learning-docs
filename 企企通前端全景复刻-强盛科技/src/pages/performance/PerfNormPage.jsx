import { useState } from 'react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtAccordion, QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { appendAuditLog, nextDocNo, useSrmStore } from '../../store/srmStore';

const DEFAULT_RULES = [
  { seq: 1, minVal: 0, maxVal: 60, score: 40, desc: '严重不达标，触发红牌预警' },
  { seq: 2, minVal: 60, maxVal: 85, score: 75, desc: '基本达标，需持续改善' },
  { seq: 3, minVal: 85, maxVal: 95, score: 90, desc: '表现良好，符合强盛S级标准' },
  { seq: 4, minVal: 95, maxVal: 100, score: 100, desc: '卓越标杆，享配额倾斜激励' },
];

export function PerfNormsView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { actor, toast } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('base');
  const [modal, setModal] = useState(null); // { mode: 'create'|'edit', data }
  const [confirmAction, setConfirmAction] = useState(null);

  const rows = state.performance?.norms || [];

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    rows,
    (n, id) => n.id === id || n.normNo === id,
    hit => { setDetailId(hit.id); setDetailTab('base'); },
    () => setDetailId(null)
  );

  const activeNorm = detailId ? rows.find(n => n.id === detailId) || null : null;

  const openEditModal = (mode, norm) => {
    setModal({
      mode,
      data: norm ? { ...norm, rules: norm.rules || DEFAULT_RULES } : {
        id: null,
        tplName: '标准模板',
        tplCode: 'TC20260101',
        tplVer: '1',
        status: '有效',
        name: '',
        normType: '质量',
        isExtra: '否',
        detail: '合格接收批次数 / 总送检批次数 × 100%',
        scoreMode: '系统计算',
        formula: '${合格接收批次}/${总送检批次}',
        rules: DEFAULT_RULES,
        attachments: [],
      },
    });
  };

  const handleSaveNorm = () => {
    const d = modal.data;
    if (!d.name?.trim()) {
      toast('请输入考核指标名称', 'error');
      return;
    }
    if (d.scoreMode === '系统计算' && !/\$\{.+\}\s*\/\s*\$\{.+\}/.test(d.formula || '')) {
      toast('系统计算指标必须配置标准公式格式，如 ${分子指标}/${分母指标}', 'error');
      return;
    }
    commit(prev => {
      if (modal.mode === 'edit') {
        prev.performance.norms = prev.performance.norms.map(n => (n.id === d.id ? d : n));
      } else {
        const normNo = nextDocNo('PN', prev.performance.norms.map(n => n.normNo));
        prev.performance.norms.unshift({ ...d, id: `PN-${Date.now()}`, normNo });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/perfNorm/save',
        content: `${modal.mode === 'edit' ? '更新' : '新建'}绩效考核指标：${d.name}（${d.normType} / ${d.scoreMode}）`,
        docNo: d.normNo || 'PN',
        actionType: modal.mode === 'edit' ? '编辑指标' : '新建指标',
      });
      return prev;
    });
    setModal(null);
    toast(modal.mode === 'edit' ? '考核指标已更新' : '新考核指标创建成功');
  };

  const handleVoidNorm = norm => {
    commit(prev => {
      const n = prev.performance.norms.find(x => x.id === norm.id);
      if (n) n.status = '作废';
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/perfNorm/void',
        content: `作废绩效考核指标 ${norm.normNo}（${norm.name}）`,
        docNo: norm.normNo,
        actionType: '作废指标',
      });
      return prev;
    });
    toast(`指标 ${norm.normNo} 已作废，后续新建绩效模板不可再引用`, 'warn');
  };

  if (activeNorm) {
    const normFiles = activeNorm.attachments?.length ? activeNorm.attachments : [{
      id: 'PN-DOC-1',
      name: '强盛科技供应商QCDTS月度指标采集与计算白皮书_V2026.pdf',
      fileType: '考核口径规范PDF',
      size: 628400,
      uploader: 'linxiaowei_林晓薇',
      uploadTime: '2026-01-10 09:30:00',
      remark: '体系标准规范文档',
    }];

    return (
      <>
        <QqtDetailShell
          title={`考核指标详情 · ${activeNorm.normNo}`}
          subtitle={`${activeNorm.normType}维度 · ${activeNorm.scoreMode}`}
          status={activeNorm.status}
          copyValue={activeNorm.normNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            activeNorm.status === '有效' && {
              label: '编辑指标',
              tone: 'primary',
              onClick: () => openEditModal('edit', activeNorm),
            },
            activeNorm.status === '有效' && {
              label: '作废指标',
              tone: 'danger',
              onClick: () => setConfirmAction({
                title: '作废考核指标',
                message: `确定作废指标 ${activeNorm.normNo}（${activeNorm.name}）吗？`,
                description: '作废后新建绩效模板不可再引用此指标，已产生的历史绩效数据不受影响。',
                onConfirm: () => handleVoidNorm(activeNorm),
              }),
            },
          ].filter(Boolean)}
        >
          <QqtTabs
            tabs={[
              { key: 'base', label: '基础信息' },
              { key: 'rules', label: '评分细则(区间映射)', badge: (activeNorm.rules || DEFAULT_RULES).length },
              { key: 'att', label: '规范附件', badge: normFiles.length },
            ]}
            active={detailTab}
            onChange={setDetailTab}
          />
          <div className="p-3.5">
            {detailTab === 'base' && (
              <div className="space-y-3">
                <QqtFormGrid
                  editable={false}
                  values={activeNorm}
                  fields={[
                    { key: 'normNo', label: '指标编码', value: activeNorm.normNo },
                    { key: 'name', label: '指标名称', value: activeNorm.name, required: true },
                    { key: 'normType', label: '指标类型(QCDTS)', value: activeNorm.normType, required: true },
                    { key: 'isExtra', label: '是否附加指标', value: activeNorm.isExtra },
                    { key: 'scoreMode', label: '评分方式', value: activeNorm.scoreMode, required: true },
                    { key: 'status', label: '指标状态', render: () => <QqtStatusBadge value={activeNorm.status} /> },
                    {
                      key: 'formula',
                      label: '系统计算公式',
                      span: 3,
                      render: () => (
                        <code className="px-2.5 py-1 bg-[#f0f5ff] border border-[#adc6ff] text-[#1d39c4] rounded font-mono text-[12.5px]">
                          {activeNorm.formula || '手工录入分值（无自动计算公式）'}
                        </code>
                      ),
                    },
                    { key: 'detail', label: '指标口径说明', value: activeNorm.detail, span: 3 },
                  ]}
                />
                {activeNorm.scoreMode === '系统计算' && (
                  <QqtAccordion title="公式配置行信息（指标基数数据源映射）">
                    <QqtDataTable
                      caption="公式基数行"
                      selectable={false}
                      hidePagination
                      rows={[
                        { seq: 1, paramName: (activeNorm.formula?.match(/\$\{([^}]+)\}/g)?.[0] || '${分子基数}').replace(/[${}]/g, ''), sourceTable: '批次质检明细 / OTD准时率底表', aggMode: 'COUNT / SUM 合格记录' },
                        { seq: 2, paramName: (activeNorm.formula?.match(/\$\{([^}]+)\}/g)?.[1] || '${分母基数}').replace(/[${}]/g, ''), sourceTable: '物料收货凭证表(101)', aggMode: 'COUNT / SUM 考核期全部凭证' },
                      ]}
                      rowKey="seq"
                      columns={[
                        { key: 'paramName', title: '指标基数变量名', width: 200 },
                        { key: 'sourceTable', title: '取值业务底表', width: 260 },
                        { key: 'aggMode', title: '聚合汇总逻辑', width: 260 },
                      ]}
                    />
                  </QqtAccordion>
                )}
              </div>
            )}
            {detailTab === 'rules' && (
              <QqtDataTable
                caption="指标区间评分细则"
                selectable={false}
                hidePagination
                rows={activeNorm.rules || DEFAULT_RULES}
                rowKey="seq"
                columns={[
                  { key: 'minVal', title: '开始区间(%)', width: 140, type: 'number' },
                  { key: 'maxVal', title: '结束区间(%)', width: 140, type: 'number' },
                  { key: 'score', title: '对应评分分值', width: 140, type: 'number' },
                  { key: 'desc', title: '区间描述说明', width: 360 },
                ]}
              />
            )}
            {detailTab === 'att' && (
              <QqtAttachmentPanel
                files={normFiles}
                editable={activeNorm.status === '有效'}
                docNo={activeNorm.normNo}
                bizType="考核指标规范"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  commit(prev => {
                    const hit = prev.performance.norms.find(x => x.id === activeNorm.id);
                    if (hit) hit.attachments = [...(hit.attachments || normFiles), entry];
                    return prev;
                  });
                }}
                onDelete={raw => {
                  commit(prev => {
                    const hit = prev.performance.norms.find(x => x.id === activeNorm.id);
                    if (hit) hit.attachments = (hit.attachments || normFiles).filter(f => f.id !== raw.id);
                    return prev;
                  });
                  toast('规范文档已移除');
                }}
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
        {modal && (
          <QqtDialog
            open
            title={modal.mode === 'edit' ? `编辑考核指标 · ${modal.data.normNo}` : '新增考核指标 (PN)'}
            width={760}
            onClose={() => setModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setModal(null)}>取消</QqtButton>
                <QqtButton tone="primary" onClick={handleSaveNorm}>保存指标</QqtButton>
              </>
            }
          >
            <div className="space-y-3">
              <QqtFormGrid
                editable
                values={modal.data}
                onChange={(k, v) => setModal(old => ({ ...old, data: { ...old.data, [k]: v } }))}
                fields={[
                  { key: 'name', label: '指标名称', required: true },
                  { key: 'normType', label: '指标类型', type: 'select', required: true, options: ['质量', '交付', '成本', '技术', '服务'] },
                  { key: 'isExtra', label: '是否附加指标', type: 'select', options: ['否', '是'] },
                  { key: 'scoreMode', label: '评分方式', type: 'select', required: true, options: ['系统计算', '手工填写'] },
                  {
                    key: 'formula',
                    label: '系统计算公式',
                    span: 2,
                    required: modal.data.scoreMode === '系统计算',
                    readOnly: modal.data.scoreMode !== '系统计算',
                    placeholder: '格式示例：${合格接收批次}/${总送检批次}',
                  },
                  { key: 'detail', label: '指标明细描述', type: 'textarea', span: 3 },
                ]}
              />
              {modal.data.scoreMode === '系统计算' && (
                <div className="flex items-center gap-2 flex-wrap text-[12px] text-[#595959]">
                  <span>快捷公式模板：</span>
                  {[
                    '${合格接收批次}/${总送检批次}',
                    '${双合格凭证数}/${收货凭证总数}',
                    '${本季均价}/${基线价格}',
                  ].map(tpl => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setModal(old => ({ ...old, data: { ...old.data, formula: tpl } }))}
                      className="px-2 py-0.5 bg-[#e6f7ff] border border-[#91d5ff] text-[#0958d9] rounded font-mono"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(confirmAction)}
          title={confirmAction?.title}
          message={confirmAction?.message}
          description={confirmAction?.description}
          tone="danger"
          confirmText="确认执行"
          onClose={() => setConfirmAction(null)}
          onConfirm={() => confirmAction?.onConfirm?.()}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchasePerformanceNormList"
        caption="考核指标管理"
        rows={rows}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '有效', label: '有效' },
          { key: '作废', label: '作废' },
        ]}
        queryFields={[
          { key: 'normNo', label: '指标单号', placeholder: '请输入指标单号', keys: ['normNo'] },
          { key: 'name', label: '指标名称', placeholder: '请输入指标名称', keys: ['name', 'detail'] },
          { key: 'normType', label: '指标类型', type: 'select', options: ['成本', '交付', '质量', '技术', '服务'] },
        ]}
        toolbarActions={[
          { label: '+ 新增', tone: 'primary', onClick: () => openEditModal('create') },
        ]}
        columns={[
          { key: 'normNo', title: '指标编码', width: 155, onClick: r => { setDetailId(r.id); setDetailTab('base'); } },
          { key: 'name', title: '指标名称', width: 240 },
          { key: 'normType', title: '指标类型', width: 95, align: 'center' },
          { key: 'scoreMode', title: '评分方式', width: 110, render: v => <QqtStatusBadge value={v} /> },
          { key: 'status', title: '指标状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
          { key: 'isExtra', title: '附加指标', width: 90, align: 'center' },
          { key: 'detail', title: '指标明细', width: 260 },
          { key: 'tplName', title: '模板名称', width: 115 },
          { key: 'tplCode', title: '模板编码', width: 120 },
          { key: 'tplVer', title: '版本', width: 70, align: 'center' },
        ]}
        actionWidth={205}
        rowActions={row => [
          { label: '查看', onClick: () => { setDetailId(row.id); setDetailTab('base'); } },
          {
            label: '编辑',
            disabled: row.status === '作废',
            reason: '作废后的指标禁止编辑',
            onClick: () => openEditModal('edit', row),
          },
          {
            label: '复制',
            onClick: () => openEditModal('create', { ...row, id: null, status: '有效', name: `${row.name}_副本` }),
          },
          {
            label: '更多',
            items: [
              {
                label: '作废',
                danger: true,
                disabled: row.status === '作废',
                onClick: () => setConfirmAction({
                  title: '作废考核指标',
                  message: `确定作废指标 ${row.normNo}（${row.name}）吗？`,
                  onConfirm: () => handleVoidNorm(row),
                }),
              },
              {
                label: '删除',
                danger: true,
                disabled: row.status === '作废',
                onClick: () => {
                  const usedByTpl = ['PN-01', 'PN-02', 'PN-03', 'PN-04', 'PN-05'].includes(row.id);
                  if (usedByTpl) {
                    toast('该指标已被有效绩效模板引用，禁止物理删除，可执行【作废】！', 'warn');
                    return;
                  }
                  commit(prev => {
                    prev.performance.norms = prev.performance.norms.filter(x => x.id !== row.id);
                    return prev;
                  });
                  toast('考核指标已删除');
                },
              },
            ],
          },
        ]}
      />

      {renderModals()}
    </>
  );
}
