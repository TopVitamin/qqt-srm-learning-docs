import { useMemo, useState } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUp, Award, CheckCircle2, ClipboardCheck, Download,
  FileSpreadsheet, FileText, Maximize2, Minimize2, Minus, Play, Plus, Printer,
  RefreshCw, Search, ShieldCheck, Square, Trash2, UserCheck, XCircle, ZoomIn, ZoomOut,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtEmpty, QqtSelect, QqtSwitch } from './Primitives';
import { QqtDataTable } from './DataGrid';
import { QqtStatusBadge } from './StatusBadge';
import { triggerFileBlobDownload } from './AttachmentPanel';
import { useSrmStore } from '../store/srmStore';

const MATCH_OPS = [
  { value: 'contains', label: '包含' },
  { value: 'eq', label: '等于' },
  { value: 'neq', label: '不等于' },
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '大于等于' },
  { value: 'lt', label: '小于' },
  { value: 'lte', label: '小于等于' },
];

export function evaluateAdvancedFilter(rows, advConfig) {
  if (!advConfig || !advConfig.rules?.length) return rows;
  const activeRules = advConfig.rules.filter(r => r.field && String(r.value ?? '').trim() !== '');
  if (!activeRules.length) return rows;
  const isAnd = advConfig.logic !== 'OR';

  const testRule = (row, rule) => {
    const raw = row[rule.field];
    const target = String(rule.value).trim().toLowerCase();
    const cellStr = String(raw ?? '').toLowerCase();
    const numCell = Number(raw);
    const numTarget = Number(rule.value);
    const bothNum = Number.isFinite(numCell) && Number.isFinite(numTarget) && String(raw ?? '') !== '';
    switch (rule.op) {
      case 'eq': return cellStr === target;
      case 'neq': return cellStr !== target;
      case 'gt': return bothNum ? numCell > numTarget : cellStr > target;
      case 'gte': return bothNum ? numCell >= numTarget : cellStr >= target;
      case 'lt': return bothNum ? numCell < numTarget : cellStr < target;
      case 'lte': return bothNum ? numCell <= numTarget : cellStr <= target;
      default: return cellStr.includes(target);
    }
  };

  return rows.filter(row =>
    isAnd ? activeRules.every(r => testRule(row, r)) : activeRules.some(r => testRule(row, r))
  );
}

/**
 * 高级查询弹窗（类型感知：日期字段出日期框，状态/枚举字段出下拉框，数值字段出数字框）
 */
export function AdvancedQueryModal({ open, onClose, columns = [], rows = [], value, onApply, savedQueries = [], onSaveQuery, onDeleteQuery }) {
  const fieldOpts = useMemo(
    () => columns.map(c => ({ value: c.key, label: c.title })),
    [columns]
  );
  const colMetaMap = useMemo(() => {
    const map = {};
    for (const col of columns) {
      const isDate = col.type === 'date' || /date|time/i.test(col.key) || /日期|时间/.test(col.title);
      const isNum = col.type === 'number' || col.precision !== undefined;
      const isStatusLike = /status|state|stage|type|mode|grade|flag|result/i.test(col.key) || /状态|阶段|类型|方式|等级|标识/.test(col.title);
      let enumOpts = col.options || col.filterOptions || null;
      if (!enumOpts && isStatusLike && rows.length > 0) {
        const uniq = [...new Set(rows.map(r => r[col.key]).filter(v => v !== undefined && v !== null && v !== ''))];
        if (uniq.length > 0 && uniq.length <= 16) enumOpts = uniq;
      }
      map[col.key] = { isDate, isNum, enumOpts };
    }
    return map;
  }, [columns, rows]);

  const [logic, setLogic] = useState(value?.logic || 'AND');
  const [rules, setRules] = useState(() =>
    value?.rules?.length ? value.rules : [{ id: 1, field: fieldOpts[0]?.value || '', op: 'contains', value: '' }]
  );
  const [saveName, setSaveName] = useState('');

  const addRule = () => {
    setRules(prev => [...prev, { id: Date.now() + Math.random(), field: fieldOpts[0]?.value || '', op: 'contains', value: '' }]);
  };
  const removeRule = id => {
    setRules(prev => (prev.length <= 1 ? [{ id: 1, field: fieldOpts[0]?.value || '', op: 'contains', value: '' }] : prev.filter(r => r.id !== id)));
  };
  const updateRule = (id, patch) => {
    setRules(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)));
  };

  return (
    <QqtDialog
      open={open}
      title="高级查询"
      width={880}
      onClose={onClose}
      footer={
        <div className="w-full flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <QqtButton onClick={() => {
              const reset = [{ id: 1, field: fieldOpts[0]?.value || '', op: 'contains', value: '' }];
              setRules(reset);
              setLogic('AND');
              onApply?.({ logic: 'AND', rules: [] });
            }}>重置</QqtButton>
            <input
              type="text"
              value={saveName}
              onChange={e => setSaveName(e.target.value)}
              placeholder="输入方案名称..."
              className="qqt-input w-[150px]"
            />
            <QqtButton
              disabled={!saveName.trim()}
              onClick={() => {
                onSaveQuery?.({ name: saveName.trim(), logic, rules });
                setSaveName('');
              }}
            >
              保存查询条件
            </QqtButton>
          </div>
          <div className="flex items-center gap-2">
            <QqtButton onClick={onClose}>关闭</QqtButton>
            <QqtButton tone="primary" onClick={() => { onApply?.({ logic, rules }); onClose?.(); }}>查询</QqtButton>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-4 min-h-[250px]">
        <div className="space-y-3 pr-2 md:border-r md:border-[#e8e8e8]">
          <div className="flex items-center gap-2">
            <span className="text-[#595959]">过滤条件匹配：</span>
            <QqtSelect
              value={logic}
              onChange={setLogic}
              options={[
                { value: 'AND', label: 'AND (所有条件都要求匹配)' },
                { value: 'OR', label: 'OR (任意一个条件匹配)' },
              ]}
              className="w-[240px]"
            />
          </div>
          <div className="space-y-2.5">
            {rules.map(rule => {
              const meta = colMetaMap[rule.field] || {};
              return (
                <div key={rule.id} className="flex items-center gap-2 flex-wrap">
                  <QqtSelect
                    value={rule.field}
                    options={fieldOpts}
                    placeholder="选择查询字段"
                    onChange={v => {
                      const nextMeta = colMetaMap[v] || {};
                      updateRule(rule.id, {
                        field: v,
                        op: nextMeta.enumOpts ? 'eq' : nextMeta.isDate ? 'gte' : 'contains',
                        value: '',
                      });
                    }}
                    className="w-[175px]"
                  />
                  <QqtSelect
                    value={rule.op}
                    options={MATCH_OPS}
                    onChange={v => updateRule(rule.id, { op: v })}
                    className="w-[118px]"
                  />
                  {meta.enumOpts ? (
                    <QqtSelect
                      value={rule.value}
                      options={meta.enumOpts}
                      placeholder="请选择字典值"
                      onChange={v => updateRule(rule.id, { value: v })}
                      className="flex-1 min-w-[140px]"
                    />
                  ) : meta.isDate ? (
                    <input
                      type="date"
                      value={rule.value}
                      onChange={e => updateRule(rule.id, { value: e.target.value })}
                      className="qqt-input flex-1 min-w-[140px]"
                    />
                  ) : (
                    <input
                      type={meta.isNum ? 'number' : 'text'}
                      value={rule.value}
                      placeholder="请输入值"
                      onChange={e => updateRule(rule.id, { value: e.target.value })}
                      className="qqt-input flex-1 min-w-[140px]"
                    />
                  )}
                  <button type="button" aria-label="添加条件" onClick={addRule} className="qqt-btn px-2"><Plus size={14} /></button>
                  <button type="button" aria-label="删除条件" onClick={() => removeRule(rule.id)} className="qqt-btn px-2"><Minus size={14} /></button>
                </div>
              );
            })}
          </div>
        </div>
        <div>
          <div className="font-semibold text-[13px] pb-2 border-b border-[#e8e8e8] mb-2">保存的查询</div>
          {savedQueries.length === 0 ? (
            <QqtEmpty text="没有保存任何查询" />
          ) : (
            <ul className="space-y-1.5 m-0 p-0 list-none">
              {savedQueries.map((sq, idx) => (
                <li key={sq.name + idx} className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#fafafa] hover:bg-[#e6f7ff] text-[12.5px]">
                  <button
                    type="button"
                    onClick={() => { setLogic(sq.logic); setRules(sq.rules); }}
                    className="qqt-link flex-1"
                  >
                    {sq.name} ({sq.logic})
                  </button>
                  <button
                    type="button"
                    aria-label={`删除查询方案 ${sq.name}`}
                    onClick={() => onDeleteQuery?.(idx)}
                    className="border-0 bg-transparent text-[#8c8c8c] hover:text-[#ff4d4f]"
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </QqtDialog>
  );
}

/**
 * 列自定义弹窗（修复表头全选死控件 + 支持列顺序上移/下移 + 左右固定真实生效）
 */
export function ColumnSettingModal({ open, onClose, tableCode = 'PurchaseBusinessHead', columns = [], settings = {}, onSave }) {
  const [rowsDraft, setRowsDraft] = useState(() =>
    columns
      .map((col, idx) => ({
        key: col.key,
        title: col.title,
        width: settings[col.key]?.width ?? col.width ?? 140,
        align: settings[col.key]?.align ?? col.align ?? 'left',
        fixed: settings[col.key]?.fixed ?? col.fixed ?? '',
        hidden: Boolean(settings[col.key]?.hidden ?? col.hidden),
        order: settings[col.key]?.order ?? idx,
      }))
      .sort((a, b) => a.order - b.order)
  );

  const patchRow = (key, change) => {
    setRowsDraft(prev => prev.map(r => (r.key === key ? { ...r, ...change } : r)));
  };

  const moveRow = (idx, delta) => {
    setRowsDraft(prev => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next.map((r, i) => ({ ...r, order: i }));
    });
  };

  const visibleCount = rowsDraft.filter(r => !r.hidden).length;
  const allVisible = visibleCount === rowsDraft.length && rowsDraft.length > 0;
  const someVisible = visibleCount > 0 && !allVisible;

  const toggleAllVisible = checked => {
    setRowsDraft(prev => prev.map(r => ({ ...r, hidden: !checked })));
  };

  const buildSavePayload = () => {
    const out = {};
    rowsDraft.forEach((r, idx) => {
      out[r.key] = {
        width: Number(r.width) || 132,
        align: r.align,
        fixed: r.fixed,
        hidden: r.hidden,
        order: idx,
      };
    });
    return out;
  };

  return (
    <QqtDialog
      open={open}
      title={`表格编码:${tableCode}`}
      width={920}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={() => {
            setRowsDraft(columns.map((col, idx) => ({
              key: col.key,
              title: col.title,
              width: col.width || 140,
              align: col.align || 'left',
              fixed: col.fixed || '',
              hidden: Boolean(col.hidden),
              order: idx,
            })));
          }}>重置</QqtButton>
          <QqtButton onClick={onClose}>取消</QqtButton>
          <QqtButton tone="primary" onClick={() => { onSave?.(buildSavePayload()); onClose?.(); }}>确认</QqtButton>
        </>
      }
    >
      <div className="mb-2.5 px-3 py-1.5 bg-[#e6f7ff] border border-[#91d5ff] rounded-[2px] text-[12px] text-[#595959]">
        提示：个人列设置初始化时跟随企业级设置，若无企业级设置则取平台默认设置；支持配置列序、列宽、对齐、左/右固定及显隐，点击「重置」恢复默认。
      </div>
      <div className="qqt-table-wrap max-h-[420px]">
        <table className="qqt-table">
          <thead>
            <tr>
              <th className="w-10 text-center">
                <QqtCheckbox label="全选显示列" checked={allVisible} mixed={someVisible} onChange={toggleAllVisible} />
              </th>
              <th className="w-14 text-center">序号</th>
              <th className="w-20 text-center">排序</th>
              <th className="w-40">列编码</th>
              <th className="w-40">列名称</th>
              <th className="w-28">✎ 列宽</th>
              <th className="w-32">✎ 对齐方式</th>
              <th className="w-32">✎ 固定方式</th>
              <th className="w-24 text-center">✎ 是否隐藏</th>
            </tr>
          </thead>
          <tbody>
            {rowsDraft.map((cfg, i) => (
              <tr key={cfg.key}>
                <td className="text-center">
                  <QqtCheckbox label={cfg.title} checked={!cfg.hidden} onChange={v => patchRow(cfg.key, { hidden: !v })} />
                </td>
                <td className="text-center">{i + 1}</td>
                <td className="text-center">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`上移 ${cfg.title}`}
                      disabled={i === 0}
                      onClick={() => moveRow(i, -1)}
                      className="qqt-btn h-6 px-1 text-[#595959]"
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      aria-label={`下移 ${cfg.title}`}
                      disabled={i === rowsDraft.length - 1}
                      onClick={() => moveRow(i, 1)}
                      className="qqt-btn h-6 px-1 text-[#595959]"
                    >
                      <ArrowDown size={12} />
                    </button>
                  </div>
                </td>
                <td className="font-mono text-[12px] text-[#595959]">{cfg.key}</td>
                <td>{cfg.title}</td>
                <td>
                  <input
                    type="number"
                    min={68}
                    max={480}
                    value={cfg.width}
                    onChange={e => patchRow(cfg.key, { width: Number(e.target.value) || 120 })}
                    className="qqt-input w-20 h-7 text-center"
                  />
                </td>
                <td>
                  <QqtSelect
                    value={cfg.align}
                    onChange={v => patchRow(cfg.key, { align: v })}
                    options={[
                      { value: 'left', label: '左对齐' },
                      { value: 'center', label: '中间对齐' },
                      { value: 'right', label: '右对齐' },
                    ]}
                    className="w-28"
                  />
                </td>
                <td>
                  <QqtSelect
                    value={cfg.fixed}
                    onChange={v => patchRow(cfg.key, { fixed: v })}
                    options={[
                      { value: '', label: '不固定' },
                      { value: 'left', label: '左固定' },
                      { value: 'right', label: '右固定' },
                    ]}
                    className="w-28"
                  />
                </td>
                <td className="text-center">
                  <QqtSwitch label={`隐藏 ${cfg.title}`} checked={cfg.hidden} onChange={v => patchRow(cfg.key, { hidden: v })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </QqtDialog>
  );
}

/**
 * 单据联查弹窗（修复右侧工具栏不漂移 + 节点点击真实跳转 + 向右箭头 → + 追溯报告导出）
 */
export function DocTraceModal({ open, onClose, chain = [], currentNo, onNavigate }) {
  const [zoom, setZoom] = useState(100);
  const [fullscreen, setFullscreen] = useState(false);
  const [collapsedCols, setCollapsedCols] = useState({});

  const stages = useMemo(() => {
    const groups = [
      { key: 'demand', title: '需求阶段' },
      { key: 'sourcing', title: '寻源与合同' },
      { key: 'order', title: '订单协同' },
      { key: 'logistics', title: '送货与收货' },
      { key: 'voucher', title: '凭证与质检退货' },
      { key: 'finance', title: '对账开票与付款' },
    ];
    return groups
      .map(g => ({ ...g, nodes: chain.filter(n => n.stage === g.key) }))
      .filter(g => g.nodes.length > 0);
  }, [chain]);

  const handleDownloadTrace = () => {
    const lines = [
      `深圳强盛科技 SRM 单据全链路联查追溯表`,
      `当前单据：${currentNo || '—'}`,
      `节点总数：${chain.length}`,
      '----------------------------------------',
      ...stages.flatMap(st => [
        `[${st.title}]`,
        ...st.nodes.map(n => `  - ${n.type} | ${n.no} | 状态：${n.status || '—'}`),
      ]),
    ];
    triggerFileBlobDownload(`单据联查_${currentNo || 'SRM'}.txt`, lines.join('\n'));
  };

  return (
    <QqtDialog
      open={open}
      title={`单据联查 · ${currentNo || ''}`}
      width={1080}
      fullscreen={fullscreen}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[12px] text-[#8c8c8c]">点击蓝色单据卡片可直接穿透跳转至目标单据详情</span>
          <QqtButton onClick={onClose}>关 闭</QqtButton>
          <QqtButton tone="primary" onClick={onClose}>确 定</QqtButton>
        </>
      }
    >
      {/* 外层 relative 容器固定右侧工具栏，内层 overflow-auto 独立滚动绝不带偏工具栏 */}
      <div className="relative bg-[#fafcff] border border-[#e8e8e8] rounded overflow-hidden">
        <div className="min-h-[430px] max-h-[66vh] overflow-auto p-8 pr-20 flex items-center">
          <div
            style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'left center' }}
            className="flex items-center gap-6 transition-transform"
          >
            {stages.length === 0 ? (
              <QqtEmpty text="当前单据暂无上下游关联单据" />
            ) : (
              stages.map((stage, sIdx) => {
                const isCollapsed = Boolean(collapsedCols[stage.key]);
                return (
                  <div key={stage.key} className="flex items-center gap-3">
                    <div className="flex flex-col gap-3">
                      <div className="text-[11px] text-[#8c8c8c] text-center font-medium tracking-wide">{stage.title}</div>
                      {!isCollapsed ? stage.nodes.map(node => {
                        const isCurrent = node.no === currentNo;
                        const clickable = Boolean(node.route && !node.readonlyInRole);
                        return (
                          <button
                            key={node.no + node.type}
                            type="button"
                            disabled={!clickable}
                            title={clickable ? `点击跳转至 ${node.type} ${node.no}` : '当前门户角色无该上游菜单权限'}
                            onClick={() => {
                              if (!clickable) return;
                              onClose?.();
                              onNavigate?.(node.route, node.id || node.no);
                            }}
                            className={`min-w-[168px] px-3.5 py-2.5 rounded-[6px] text-white text-center shadow transition-transform border-2 ${
                              clickable ? 'hover:scale-[1.03] cursor-pointer' : 'opacity-75 cursor-not-allowed'
                            } ${
                              isCurrent
                                ? 'bg-[#1677ff] border-[#faad14] ring-4 ring-[#faad14]/25'
                                : 'bg-[#409eff] border-[#409eff] hover:bg-[#1890ff]'
                            }`}
                          >
                            <div className="text-[12.5px] font-semibold leading-snug">{node.type}</div>
                            <div className="text-[11.5px] font-mono opacity-95 mt-0.5">{node.no}</div>
                            {node.status && (
                              <div className="text-[10.5px] mt-1 px-1.5 py-0.5 bg-white/20 rounded inline-block">
                                {node.status}
                              </div>
                            )}
                          </button>
                        );
                      }) : (
                        <div className="px-3 py-2 rounded border border-dashed border-[#91d5ff] bg-[#f0f7ff] text-[12px] text-[#1890ff]">
                          已折叠 ({stage.nodes.length})
                        </div>
                      )}
                    </div>

                    {sIdx < stages.length - 1 && (
                      <div className="flex items-center text-[#409eff]">
                        <div className="w-4 h-[1.5px] bg-[#69b1ff]" />
                        <button
                          type="button"
                          title={collapsedCols[stages[sIdx + 1].key] ? '展开下游节点' : '折叠下游节点'}
                          onClick={() => setCollapsedCols(old => ({ ...old, [stages[sIdx + 1].key]: !old[stages[sIdx + 1].key] }))}
                          className="w-5 h-5 rounded-full bg-[#e6f7ff] border border-[#69b1ff] text-[#1890ff] grid place-items-center hover:bg-[#1890ff] hover:text-white transition-colors"
                        >
                          <ArrowRight size={11} />
                        </button>
                        <div className="w-4 h-[1.5px] bg-[#69b1ff]" />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 右侧固定浮动工具栏（独立于滚动区之外） */}
        <div className="absolute right-3 top-1/2 -translate-y-1/2 bg-white border border-[#d9d9d9] rounded shadow-md flex flex-col items-center py-1.5 px-1 gap-1.5 text-[11px] text-[#595959] z-10">
          <button type="button" onClick={() => setFullscreen(v => !v)} className="border-0 bg-transparent hover:text-[var(--qqt-primary)] flex flex-col items-center gap-0.5 p-1">
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}<span>全屏</span>
          </button>
          <button type="button" onClick={() => setZoom(z => Math.min(145, z + 15))} className="border-0 bg-transparent hover:text-[var(--qqt-primary)] flex flex-col items-center gap-0.5 p-1">
            <ZoomIn size={14} /><span>放大</span>
          </button>
          <span className="font-mono text-[10.5px] text-[#262626]">{zoom}%</span>
          <button type="button" onClick={() => setZoom(z => Math.max(65, z - 15))} className="border-0 bg-transparent hover:text-[var(--qqt-primary)] flex flex-col items-center gap-0.5 p-1">
            <ZoomOut size={14} /><span>缩小</span>
          </button>
          <button type="button" onClick={() => { setZoom(100); setCollapsedCols({}); }} className="border-0 bg-transparent hover:text-[var(--qqt-primary)] flex flex-col items-center gap-0.5 p-1">
            <RefreshCw size={14} /><span>刷新</span>
          </button>
          <button type="button" onClick={handleDownloadTrace} className="border-0 bg-transparent hover:text-[var(--qqt-primary)] flex flex-col items-center gap-0.5 p-1">
            <Download size={14} /><span>下载</span>
          </button>
        </div>
      </div>
    </QqtDialog>
  );
}

/**
 * 审批流可视化弹窗（按 bizType 与真实 state.bpmTasks 动态派生节点与记录，待办态支持直接审批闭环）
 */
export function BpmFlowModal({ open, onClose, docNo = 'PO202612030001', bizType = '采购业务审批流', status = '审批中', logs = [], actor, onDecisionDone }) {
  const { state, dispatch } = useSrmStore();
  const [opinion, setOpinion] = useState('');

  const matchedTask = useMemo(
    () => (state.bpmTasks || []).find(t => t.bizNo === docNo),
    [state.bpmTasks, docNo]
  );

  const effectiveStatus = matchedTask ? (matchedTask.result || matchedTask.status || status) : status;
  const effectiveBizType = matchedTask?.bizType || bizType;
  const finished = /通过|已确认|已完成|已生效|已归档|无需审批|已结束/.test(effectiveStatus);
  const rejected = /拒绝|驳回/.test(effectiveStatus);
  const canInlineApprove = Boolean(matchedTask && (matchedTask.box === 'todo' || matchedTask.box === 'transferred'));

  // 按业务类型动态装配真实流程节点
  const nodeActors = useMemo(() => {
    if (/付款|对账|财务|发票/.test(effectiveBizType)) {
      return [
        { name: 'AP应付复核', actor: 'wangfang_王芳' },
        { name: '供应链财务终审', actor: 'linxiaowei_林晓薇' },
      ];
    }
    if (/准入|资质|质量|整改|检测/.test(effectiveBizType)) {
      return [
        { name: 'SQE品质会签', actor: 'zhangwei_张伟' },
        { name: '采购总监审批', actor: 'linxiaowei_林晓薇' },
      ];
    }
    if (/合同/.test(effectiveBizType)) {
      return [
        { name: '法务合规会签', actor: '法务专员_周律' },
        { name: '供应链总监终审', actor: 'linxiaowei_林晓薇' },
      ];
    }
    return [
      { name: '采购经理初审', actor: 'chenyaping_陈雅萍' },
      { name: '采购总监复核', actor: 'linxiaowei_林晓薇' },
    ];
  }, [effectiveBizType]);

  const steps = [
    { id: 1, name: '流程发起', kind: 'start', done: true, actor: matchedTask?.starter || '业务发起人' },
    { id: 2, name: nodeActors[0].name, kind: 'task', done: true, active: !finished && !rejected && !matchedTask?.transferBy, actor: nodeActors[0].actor },
    { id: 3, name: matchedTask?.currentNode && !finished ? matchedTask.currentNode : nodeActors[1].name, kind: 'task', done: finished, rejected, active: !finished && !rejected && Boolean(matchedTask?.transferBy || matchedTask?.box === 'todo'), actor: nodeActors[1].actor },
    { id: 4, name: rejected ? '流程驳回结束' : '流程归档结束', kind: 'end', done: finished || rejected, rejected, actor: '系统归档' },
  ];

  const displayLogs = useMemo(() => {
    if (logs && logs.length) return logs;
    if (matchedTask?.logs?.length) return matchedTask.logs;
    return [
      {
        node: '发起提交',
        actor: matchedTask?.starter || 'chenyaping_陈雅萍',
        action: '提交审批',
        opinion: matchedTask?.theme || `${effectiveBizType}（${docNo}）提交审核`,
        time: matchedTask?.arriveTime || '2026-12-01 09:32:10',
      },
      {
        node: nodeActors[1].name,
        actor: nodeActors[1].actor,
        action: rejected ? '审批拒绝' : finished ? '审批通过' : '待审批处理',
        opinion: rejected ? '退回补充单据材料' : finished ? '核验合规，同意执行' : '当前审批任务在途，待责任人批复',
        time: finished || rejected ? (matchedTask?.handleTime || '2026-12-01 11:05:44') : '—',
      },
    ];
  }, [logs, matchedTask, effectiveBizType, docNo, nodeActors, finished, rejected]);

  const handleQuickDecision = mode => {
    if (!matchedTask) return;
    const res = dispatch({
      type: 'HANDLE_BPM_TASK',
      taskId: matchedTask.id,
      mode,
      opinion: opinion.trim() || (mode === 'approve' ? '同意通过' : '驳回修改'),
      actor: actor || 'linxiaowei_林晓薇',
    });
    setOpinion('');
    onDecisionDone?.(mode, res);
    onClose?.();
  };

  return (
    <QqtDialog
      open={open}
      title={`查看流程 · ${effectiveBizType} (${docNo})`}
      width={860}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>关 闭</QqtButton>
          {canInlineApprove ? (
            <>
              <QqtButton tone="danger" icon={XCircle} onClick={() => handleQuickDecision('reject')}>审批拒绝</QqtButton>
              <QqtButton tone="primary" icon={CheckCircle2} onClick={() => handleQuickDecision('approve')}>审批通过</QqtButton>
            </>
          ) : (
            <QqtButton tone="primary" onClick={onClose}>确 定</QqtButton>
          )}
        </>
      }
    >
      <div className="bg-[#fcfdff] border border-[#e8e8e8] rounded p-6 mb-4 flex items-center justify-center gap-3 overflow-x-auto">
        {steps.map((node, idx) => (
          <div key={node.id} className="flex items-center gap-3">
            <div className="flex flex-col items-center gap-1.5 min-w-[116px]">
              <span className="text-[11px] text-[#8c8c8c] h-4">{node.kind === 'task' ? `节点 ${idx}` : ''}</span>
              <div
                className={`w-11 h-11 rounded-full border-2 grid place-items-center ${
                  node.kind === 'start'
                    ? 'border-[#8c8c8c] text-[#8c8c8c] bg-white'
                    : node.rejected
                    ? 'border-[#ff4d4f] text-[#ff4d4f] bg-[#fff1f0]'
                    : node.kind === 'end'
                    ? (node.done ? 'border-[#52c41a] text-[#52c41a] bg-[#f6ffed]' : 'border-[#d9d9d9] text-[#bfbfbf] bg-white')
                    : node.active
                    ? 'border-[#1890ff] text-[#1890ff] bg-[#e6f7ff] ring-4 ring-[#1890ff]/15'
                    : node.done
                    ? 'border-[#52c41a] text-[#52c41a] bg-[#f6ffed]'
                    : 'border-[#d9d9d9] text-[#bfbfbf] bg-white'
                }`}
              >
                {node.kind === 'start' ? <Play size={16} />
                  : node.kind === 'end' ? <Square size={14} fill="currentColor" />
                  : node.rejected ? <XCircle size={18} />
                  : node.done && !node.active ? <CheckCircle2 size={18} />
                  : <UserCheck size={18} />}
              </div>
              <div className={`text-[12.5px] font-medium text-center ${node.active ? 'text-[#1890ff]' : 'text-[#262626]'}`}>
                {node.name}
              </div>
              <div className="text-[11px] text-[#8c8c8c]">{node.actor}</div>
            </div>
            {idx < steps.length - 1 && (
              <div className={`w-14 h-[2px] -mt-5 ${node.done ? 'bg-[#1890ff]' : 'bg-[#d9d9d9]'}`} />
            )}
          </div>
        ))}
      </div>

      {canInlineApprove && (
        <div className="mb-4 p-3 bg-[#f0f7ff] border border-[#91d5ff] rounded flex items-center gap-3">
          <span className="text-[12.5px] font-medium text-[#0958d9] shrink-0">当前待办批复意见：</span>
          <input
            type="text"
            value={opinion}
            onChange={e => setOpinion(e.target.value)}
            placeholder="输入审批意见（将同步回写源业务单据状态）..."
            className="qqt-input flex-1"
          />
        </div>
      )}

      <div className="font-semibold text-[13px] mb-2">审批流转记录</div>
      <div className="qqt-table-wrap">
        <table className="qqt-table">
          <thead>
            <tr>
              <th className="w-12 text-center">序号</th>
              <th>节点名称</th>
              <th>处理人</th>
              <th>审批操作</th>
              <th>审批意见</th>
              <th>处理时间</th>
            </tr>
          </thead>
          <tbody>
            {displayLogs.map((item, i) => (
              <tr key={i}>
                <td className="text-center">{i + 1}</td>
                <td>{item.node}</td>
                <td>{item.actor}</td>
                <td><QqtStatusBadge value={item.action} /></td>
                <td className="!whitespace-normal !max-w-[300px] py-1.5">{item.opinion}</td>
                <td className="font-mono text-[12px] text-[#595959]">{item.time}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </QqtDialog>
  );
}

export function PickerModal({ open, title = '选择数据', columns = [], rows = [], rowKey = 'id', multiple = true, onClose, onConfirm }) {
  const [kw, setKw] = useState('');
  const [selected, setSelected] = useState([]);

  const filtered = useMemo(() => {
    const q = kw.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r => Object.values(r).some(v => String(v ?? '').toLowerCase().includes(q)));
  }, [rows, kw]);

  return (
    <QqtDialog
      open={open}
      title={title}
      width={920}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton
            tone="primary"
            disabled={selected.length === 0}
            onClick={() => {
              const picked = rows.filter(r => selected.includes(r[rowKey]));
              onConfirm?.(multiple ? picked : picked[0]);
              onClose?.();
            }}
          >
            确 定 ({selected.length})
          </QqtButton>
        </>
      }
    >
      <div className="flex items-center gap-2 mb-3">
        <input
          type="text"
          value={kw}
          onChange={e => setKw(e.target.value)}
          placeholder="输入编码、名称或单号快速筛选..."
          className="qqt-input w-72"
        />
        <QqtButton tone="primary" icon={Search}>搜索</QqtButton>
      </div>
      <QqtDataTable
        caption={title}
        columns={columns}
        rows={filtered}
        rowKey={rowKey}
        selectable
        selectedIds={selected}
        onSelectChange={ids => setSelected(multiple ? ids : ids.slice(-1))}
        onRowClick={row => {
          const id = row[rowKey];
          if (multiple) setSelected(old => (old.includes(id) ? old.filter(x => x !== id) : [...old, id]));
          else setSelected([id]);
        }}
        defaultPageSize={10}
        maxHeight="360px"
      />
    </QqtDialog>
  );
}

/**
 * 多业务类型在线文档预览弹窗（彻底修复 #11 P0-3：兼容 {file}/{name}/camelCase/snake_case，按类型渲染真实业务文档）
 */
export function DocPreviewModal({ open, onClose, file, contract }) {
  const [scale, setScale] = useState(100);
  if (!open) return null;

  const normFile = file || {};
  const c = contract || null;
  const docName = normFile.name || normFile.fileName || c?.contractName || c?.contract_name || '业务附件预览.pdf';
  const hint = `${docName} ${normFile.fileType || ''} ${normFile.bizType || ''}`;

  const kind = c || /合同|协议|框架/.test(hint) ? 'contract'
    : /发票|专票|税票|回单|水单|付款/.test(hint) ? 'invoice'
    : /8D|整改|改善/.test(hint) ? '8d'
    : /IQC|OQC|检测|检验|COA|抽检|样品/.test(hint) ? 'qc'
    : /ISO|RoHS|REACH|UL|3C|认证|证书|营业执照|开户|授权/.test(hint) ? 'cert'
    : /图纸|Gerber|STEP|BOM|规格书|SPEC|3D|模板/.test(hint) ? 'spec'
    : 'generic';

  const cNo = c?.contractNo || c?.contract_no || normFile.docNo || 'CN202612010006';
  const cName = c?.contractName || c?.contract_name || docName;
  const cVer = c?.version || c?.contract_version || 1;
  const cSup = c?.supplierName || c?.supplier_name || normFile.supplierName || '深圳纳芯微源半导体有限公司';
  const cOrg = c?.purchaseOrg || c?.purchase_org_code || 'C01_强盛集团战略采购中心';
  const cStart = c?.effectiveDate || c?.effective_date || '2026-12-01';
  const cEnd = c?.expiryDate || c?.expiry_date || '2027-11-30';
  const cSign = c?.signDate || c?.sign_date || '2026-12-02';

  return (
    <QqtDialog
      open={open}
      title={`在线文档预览 · ${docName}`}
      width={980}
      onClose={onClose}
      footer={
        <div className="w-full flex items-center justify-between">
          <div className="flex items-center gap-2 text-[12px] text-[#595959]">
            <QqtButton onClick={() => setScale(s => Math.max(75, s - 10))}><ZoomOut size={13} /></QqtButton>
            <span className="font-mono w-10 text-center">{scale}%</span>
            <QqtButton onClick={() => setScale(s => Math.min(125, s + 10))}><ZoomIn size={13} /></QqtButton>
          </div>
          <div className="flex items-center gap-2">
            <QqtButton icon={Download} onClick={() => triggerFileBlobDownload(docName)}>下载原件</QqtButton>
            <QqtButton icon={Printer} onClick={() => window.print()}>打印</QqtButton>
            <QqtButton tone="primary" onClick={onClose}>关 闭</QqtButton>
          </div>
        </div>
      }
    >
      <div className="bg-[#3c4146] p-6 rounded min-h-[500px] flex justify-center overflow-auto">
        <div
          style={{ transform: `scale(${scale / 100})`, transformOrigin: 'top center' }}
          className="bg-white w-[740px] p-10 shadow-2xl text-[#262626] relative transition-transform"
        >
          {kind === 'contract' && (
            <>
              <div className="flex items-center justify-between border-b-2 border-[#262626] pb-3 mb-6">
                <div>
                  <div className="text-[11px] text-[#8c8c8c]">QST-SRM ELECTRONIC CONTRACT</div>
                  <h3 className="text-[19px] font-bold m-0 mt-1">{cName}</h3>
                </div>
                <div className="text-right font-mono text-[12px]">
                  <div>合同编号：{cNo}</div>
                  <div>版本号：V{cVer}.0</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-[13px] mb-6 bg-[#fafafa] p-3.5 border border-[#e8e8e8]">
                <div><strong>甲方（采购方）：</strong>深圳强盛科技股份有限公司（ELS: 31088801）</div>
                <div><strong>乙方（供货方）：</strong>{cSup}</div>
                <div><strong>采购组织：</strong>{cOrg}</div>
                <div><strong>有效期限：</strong>{cStart} 至 {cEnd}</div>
              </div>
              <div className="space-y-3 text-[12.5px] leading-relaxed text-[#333]">
                <p><strong>第一条 标的物与质量标准：</strong>乙方所供GaN氮化镓芯片、PD3.1协议IC、电芯及精密组件须符合RoHS 2.0、REACH、UL94-V0及强盛科技《3C数码严选来料检验规范（QST-IQC-2026）》，批次DPPM不得高于150。</p>
                <p><strong>第二条 交货安排与容差：</strong>按SRM平台下发的采购订单（送货通知/交货计划/订单行三轨模式）执行，外箱与最小包装须张贴SRM标准二维条码箱唛标签。</p>
                <p><strong>第三条 对账与结算：</strong>双方于每月25日前在强盛SRM库存对账模块核对收退货凭证、附加费用及票扣/账扣明细，结算无误后开具13%增值税专用发票。</p>
              </div>
              <div className="mt-10 pt-6 border-t border-dashed border-[#d9d9d9] flex justify-between items-center">
                <div className="space-y-1 text-[12.5px]">
                  <div>甲方代表签章：深圳强盛科技股份有限公司</div>
                  <div className="text-[#8c8c8c]">签署日期：{cSign}</div>
                </div>
                <div className="w-28 h-28 rounded-full border-4 border-[#cf1322]/75 text-[#cf1322]/80 flex flex-col items-center justify-center rotate-[-14deg] select-none font-bold">
                  <ShieldCheck size={22} />
                  <span className="text-[11px] mt-0.5">强盛科技合同章</span>
                  <span className="text-[9px] font-mono">e签宝已验签</span>
                </div>
                <div className="space-y-1 text-[12.5px]">
                  <div>乙方代表签章：{cSup}</div>
                  <div className="text-[#8c8c8c]">状态：{c?.status || '有效'}</div>
                </div>
              </div>
            </>
          )}

          {kind === 'invoice' && (
            <div className="border-2 border-[#b55a2c] p-5 bg-[#fffcf7]">
              <div className="text-center border-b-2 border-[#b55a2c] pb-3 mb-4">
                <div className="text-[19px] font-bold text-[#9c3f14] tracking-widest">电子发票（增值税专用发票）</div>
                <div className="text-[11.5px] text-[#8c5230] mt-1 font-mono">文件：{docName} · 国家税务总局数电票验真通过</div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-[12.5px] border border-[#e3b79c] p-3 mb-4 bg-white">
                <div><strong className="text-[#9c3f14]">购买方名称：</strong>深圳强盛科技股份有限公司</div>
                <div><strong className="text-[#9c3f14]">销售方名称：</strong>{cSup}</div>
                <div><strong className="text-[#9c3f14]">购方税号：</strong><span className="font-mono">91440300MA5QST8801</span></div>
                <div><strong className="text-[#9c3f14]">开票日期：</strong><span className="font-mono">{normFile.uploadTime?.slice(0, 10) || '2026-12-02'}</span></div>
              </div>
              <table className="w-full border-collapse text-[12px] mb-4">
                <thead>
                  <tr className="bg-[#fdf2ea] text-[#9c3f14]">
                    <th className="border border-[#e3b79c] p-2">货物或应税劳务名称</th>
                    <th className="border border-[#e3b79c] p-2 text-right">金额（不含税）</th>
                    <th className="border border-[#e3b79c] p-2 text-center">税率</th>
                    <th className="border border-[#e3b79c] p-2 text-right">税额</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-[#e3b79c] p-2">*电子元器件* 3C快充功率半导体及配套组件结算</td>
                    <td className="border border-[#e3b79c] p-2 text-right font-mono">¥146,017.70</td>
                    <td className="border border-[#e3b79c] p-2 text-center">13%</td>
                    <td className="border border-[#e3b79c] p-2 text-right font-mono">¥18,982.30</td>
                  </tr>
                </tbody>
              </table>
              <div className="flex justify-between items-center text-[12.5px] pt-2 border-t border-[#e3b79c]">
                <span>价税合计（大写）：<strong>壹拾陆万伍仟元整</strong></span>
                <span className="font-mono font-bold text-[15px] text-[#9c3f14]">¥165,000.00</span>
              </div>
            </div>
          )}

          {kind === 'cert' && (
            <div className="border-4 double border-[#1d39c4]/40 p-8 bg-[#fcfdff] text-center">
              <Award size={44} className="mx-auto text-[#1890ff] mb-2" />
              <div className="text-[11px] tracking-[4px] text-[#8c8c8c]">QUALIFICATION & COMPLIANCE CERTIFICATE</div>
              <h3 className="text-[20px] font-bold my-2 text-[#1d39c4]">{docName}</h3>
              <div className="w-24 h-0.5 bg-[#1890ff] mx-auto my-4" />
              <div className="text-left max-w-lg mx-auto space-y-2.5 text-[13px] bg-white p-5 border border-[#e8e8e8] rounded">
                <div><strong>持证企业主体：</strong>{cSup}</div>
                <div><strong>认证/合规类别：</strong>{normFile.fileType || '体系与环保合规证书'}</div>
                <div><strong>核验状态：</strong><span className="text-[#389e0d] font-semibold">原件核验有效 · 符合 RoHS 2.0 / ISO9001 准入要求</span></div>
                <div><strong>归档时间：</strong><span className="font-mono">{normFile.uploadTime || '2026-12-01 10:00:00'}</span></div>
                <div><strong>备注说明：</strong>{normFile.remark || '供方准入与年度合规评审留档电子扫描件'}</div>
              </div>
            </div>
          )}

          {(kind === 'qc' || kind === '8d') && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b-2 border-[#1890ff] pb-3">
                <div className="flex items-center gap-2.5">
                  <ClipboardCheck size={24} className="text-[#1890ff]" />
                  <div>
                    <h3 className="text-[18px] font-bold m-0">{kind === '8d' ? '供应商 8D 质量改善闭环报告' : 'IQC / OQC 来料品质检测报告'}</h3>
                    <div className="text-[12px] text-[#8c8c8c] font-mono">{docName}</div>
                  </div>
                </div>
                <QqtStatusBadge value="已归档核验" />
              </div>
              <div className="grid grid-cols-2 gap-3 bg-[#fafafa] border border-[#e8e8e8] p-3.5 text-[12.5px]">
                <div><strong>关联单据：</strong><span className="font-mono">{normFile.docNo || 'CK202612010002'}</span></div>
                <div><strong>责任方/提交人：</strong>{normFile.uploader || 'zhangwei_张伟'}</div>
                <div><strong>检测依据：</strong>QST-IQC-2026 / AQL 0.4 严格抽样标准</div>
                <div><strong>归档日期：</strong><span className="font-mono">{normFile.uploadTime || '2026-12-01'}</span></div>
              </div>
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="bg-[#f0f7ff]">
                    <th className="border border-[#d9d9d9] p-2">序号</th>
                    <th className="border border-[#d9d9d9] p-2">{kind === '8d' ? '8D阶段' : '检验项目'}</th>
                    <th className="border border-[#d9d9d9] p-2">{kind === '8d' ? '改善对策摘要' : '实测数据/标准要求'}</th>
                    <th className="border border-[#d9d9d9] p-2 text-center">判定</th>
                  </tr>
                </thead>
                <tbody>
                  {kind === '8d' ? (
                    <>
                      <tr><td className="border border-[#d9d9d9] p-2 text-center">D3</td><td className="border border-[#d9d9d9] p-2">临时围堵措施</td><td className="border border-[#d9d9d9] p-2">库存及在途批次100%全检隔离挑出不良品</td><td className="border border-[#d9d9d9] p-2 text-center text-[#389e0d]">已完成</td></tr>
                      <tr><td className="border border-[#d9d9d9] p-2 text-center">D4-D5</td><td className="border border-[#d9d9d9] p-2">根因分析与永久纠正</td><td className="border border-[#d9d9d9] p-2">优化工装治具夹持点并更新SOP作业指导书，首件CPK≥1.67</td><td className="border border-[#d9d9d9] p-2 text-center text-[#389e0d]">已验证</td></tr>
                    </>
                  ) : (
                    <>
                      <tr><td className="border border-[#d9d9d9] p-2 text-center">1</td><td className="border border-[#d9d9d9] p-2">外观与尺寸全检</td><td className="border border-[#d9d9d9] p-2">公差 ±0.03mm 内，A级外观面无划伤露白</td><td className="border border-[#d9d9d9] p-2 text-center text-[#389e0d]">PASS</td></tr>
                      <tr><td className="border border-[#d9d9d9] p-2 text-center">2</td><td className="border border-[#d9d9d9] p-2">电性能与可靠性抽检</td><td className="border border-[#d9d9d9] p-2">X-Ray 空洞率 2.4% (&lt;5%)，耐压/温升合格</td><td className="border border-[#d9d9d9] p-2 text-center text-[#389e0d]">PASS</td></tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {(kind === 'spec' || kind === 'generic') && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#e8e8e8] pb-3">
                <div className="flex items-center gap-2.5">
                  {kind === 'spec' ? <FileSpreadsheet size={24} className="text-[#1890ff]" /> : <FileText size={24} className="text-[#1890ff]" />}
                  <div>
                    <h3 className="text-[17px] font-bold m-0">{docName}</h3>
                    <div className="text-[12px] text-[#8c8c8c]">
                      类型：{normFile.fileType || (kind === 'spec' ? '技术规格书与工程图纸包' : 'SRM 电子协同归档文件')}
                    </div>
                  </div>
                </div>
                <QqtStatusBadge value="在线预览" />
              </div>
              <div className="grid grid-cols-2 gap-3 bg-[#fafafa] border border-[#e8e8e8] p-3.5 text-[12.5px]">
                <div><strong>业务来源：</strong>{normFile.bizType || '强盛科技 SRM 协同平台'}</div>
                <div><strong>关联单号：</strong><span className="font-mono">{normFile.docNo || '—'}</span></div>
                <div><strong>上传人：</strong>{normFile.uploader || 'chenyaping_陈雅萍'}</div>
                <div><strong>上传时间：</strong><span className="font-mono">{normFile.uploadTime || '2026-12-02 10:00:00'}</span></div>
              </div>
              {kind === 'spec' ? (
                <div className="border border-dashed border-[#91d5ff] bg-[#f7fbff] p-6 rounded">
                  <div className="font-semibold text-[13px] text-[#0958d9] mb-2">工程技术参数受控摘要（PLM/SRM 受控版）</div>
                  <ul className="text-[12.5px] text-[#333] space-y-1.5 pl-4 m-0">
                    <li>适用产线：东莞塘厦智能制造一厂 / 深圳光明精密电子二厂</li>
                    <li>关键受控特性：RoHS 2.0 无卤环保、UL94-V0 阻燃、尺寸公差按 ISO 2768-mK 执行</li>
                    <li>签收要求：供应商须在 SRM 确认最新受控图纸版本后方可排产打样</li>
                  </ul>
                </div>
              ) : (
                <div className="border border-[#e8e8e8] bg-[#fafafa] p-6 rounded text-[13px] text-[#595959] leading-7">
                  <p className="m-0">本文件已通过强盛科技 SRM 文档中心病毒查杀与完整性校验（SHA-256）。您可缩放查看页面内容，或点击下方「下载原件」导出本地存档。</p>
                  {normFile.remark && <p className="mt-2 mb-0 text-[#262626]"><strong>文件备注：</strong>{normFile.remark}</p>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </QqtDialog>
  );
}

/* 确定性 SVG Code128 风格条码生成器（无外部依赖，清晰可打印） */
function SvgCode128Barcode({ code = 'DN202612020001', width = 186, height = 40 }) {
  const bars = useMemo(() => {
    const str = String(code || 'QST000001');
    const out = [];
    let x = 4;
    // Start pattern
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
    // Stop pattern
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

/* 确定性 21×21 SVG 二维码矩阵（含三枚标准定位角标，彻底替代假棋盘格 #13 P1-QA07） */
function SvgQrCode({ value = 'QST-MAT-01', size = 76 }) {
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

    // Timing patterns
    for (let i = 8; i < N - 8; i++) {
      grid[6][i] = i % 2 === 0 ? 1 : 0;
      grid[i][6] = i % 2 === 0 ? 1 : 0;
    }

    // Deterministic payload hash bits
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

/**
 * 供应商送货单(ASN)及外箱条码箱唛打印预览弹窗
 * 升级：确定性 SVG Code128 条码 + 真定位角标 SVG QR 码 + 全量多行箱唛动态箱号 i/N + 签收栏，移除内部文档字样
 */
export function AsnPrintModal({ open, onClose, dn }) {
  if (!open || !dn) return null;
  const items = dn.items || [];
  const totalBoxes = Math.max(1, items.length);

  return (
    <QqtDialog
      open={open}
      title={`送货单及外箱条码标签打印 · ${dn.dn_no}`}
      width={900}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>关闭</QqtButton>
          <QqtButton tone="primary" icon={Printer} onClick={() => window.print()}>立即打印</QqtButton>
        </>
      }
    >
      <div className="border border-[#262626] p-5 bg-white text-[#262626] mb-5">
        <div className="flex items-start justify-between border-b-2 border-[#262626] pb-3 mb-3 gap-4">
          <div>
            <h3 className="text-[18px] font-bold m-0">深圳强盛科技股份有限公司 · 供应商送货单 (ASN)</h3>
            <div className="text-[12px] text-[#595959] mt-1">收货地址：{dn.address || '东莞市塘厦镇强盛智能制造产业园A区1号立体仓'}</div>
          </div>
          <div className="border border-[#d9d9d9] px-2.5 py-1.5 text-center shrink-0 bg-white">
            <SvgCode128Barcode code={dn.dn_no} width={176} height={36} />
            <div className="font-mono text-[11px] font-semibold mt-0.5 tracking-wider">{dn.dn_no}</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-[12px] mb-3.5">
          <div><strong>供应商：</strong>{dn.supplier_name} ({dn.supplier_els})</div>
          <div><strong>配送方式：</strong>{dn.delivery_mode} · {dn.carrier || '专车送货'}</div>
          <div><strong>运单/车牌：</strong><span className="font-mono">{dn.tracking_no || '粤B·88692D'}</span></div>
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

        {/* 签收确认栏 */}
        <div className="grid grid-cols-3 gap-4 mt-4 pt-3 border-t border-dashed border-[#8c8c8c] text-[12px] text-[#595959]">
          <div>送货人签字：__________________</div>
          <div>仓库收货员签收：______________</div>
          <div>IQC质检核验/日期：____________</div>
        </div>
      </div>

      <div className="flex items-center justify-between mb-2">
        <span className="font-semibold text-[13px]">外箱物料二维条码箱唛（共 {items.length} 张）</span>
        <span className="text-[11.5px] text-[#8c8c8c]">建议热转印 100×60mm / A6 不干胶标签打印</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.map((it, idx) => {
          const qrPayload = `${dn.dn_no}|${it.po_no}|${it.material_code}|${it.lot_no || 'LOT202612A01'}|${it.ship_qty}`;
          return (
            <div key={idx} className="border-2 border-[#262626] p-3 text-[11.5px] bg-[#fffef9] grid grid-cols-[1fr_98px] gap-2.5">
              <div className="space-y-1 min-w-0">
                <div className="font-bold text-[13px] border-b border-[#d9d9d9] pb-1">强盛科技 QST 来料标识卡 (RoHS/HF)</div>
                <div>PO单号：<span className="font-mono">{it.po_no}</span></div>
                <div>料号：<span className="font-mono font-bold">{it.material_code}</span></div>
                <div className="truncate">品名：{it.material_name}</div>
                <div>数量：<strong>{it.ship_qty} {it.unit}</strong> · 箱号：<strong>{idx + 1}/{totalBoxes}</strong></div>
                <div>批次(Lot)：<span className="font-mono">{it.lot_no || 'LOT202612A01'}</span> · COA：已附</div>
              </div>
              <div className="border border-[#262626] flex flex-col items-center justify-center p-1.5 bg-white text-center">
                <SvgQrCode value={qrPayload} size={74} />
                <span className="font-mono text-[9px] text-[#595959] mt-0.5 truncate max-w-[84px]">{it.material_code}</span>
              </div>
            </div>
          );
        })}
      </div>
    </QqtDialog>
  );
}
