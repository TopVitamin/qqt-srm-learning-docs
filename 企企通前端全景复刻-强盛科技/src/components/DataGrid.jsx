import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  ChevronsUpDown, ChevronUp, CircleHelp, Filter, Maximize2, Minimize2, Pencil, Printer,
  RotateCcw, Search,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDropdown, QqtEmpty, QqtSelect } from './Primitives';

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

export function exportRowsToCsv(filename, columns, rows, columnSettings = {}) {
  const esc = val => {
    const str = val === null || val === undefined ? '' : String(val);
    return `"${(/^[=+\-@\t\r]/.test(str) ? "'" : '') + str.replaceAll('"', '""')}"`;
  };
  const visibleCols = columns
    .map((c, idx) => {
      const custom = columnSettings?.[c.key];
      return { ...c, ...(custom || {}), _idx: custom?.order ?? idx };
    })
    .filter(c => !c.hidden)
    .sort((a, b) => a._idx - b._idx);

  const header = ['序号', ...visibleCols.map(c => c.title)];
  const body = rows.map((row, idx) => [
    idx + 1,
    ...visibleCols.map(col => {
      const raw = col.exportValue ? col.exportValue(row) : row[col.key];
      return raw ?? '';
    }),
  ]);
  const csv = [header, ...body].map(r => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function QqtStatusTabs({ tabs = [], active, onChange }) {
  if (!tabs.length) return null;
  return (
    <div className="qqt-status-strip" role="region" aria-label="单据状态筛选">
      {tabs.map(item => {
        const countText = item.count > 99 ? '99+' : String(item.count ?? 0);
        const isCurrent = active === item.key;
        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={isCurrent}
            onClick={() => onChange?.(item.key)}
            className={`qqt-status-btn ${isCurrent ? 'is-active' : ''}`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && <span className="qqt-status-count">({countText})</span>}
          </button>
        );
      })}
    </div>
  );
}

export function QqtQueryBar({
  fields = [],
  values = {},
  onChange,
  onSearch,
  onReset,
  onOpenAdvanced,
  hideAdvanced = false,
  advancedCount = 0,
}) {
  const [expanded, setExpanded] = useState(false);
  if (!fields.length) return null;
  const primaryFields = expanded ? fields : fields.slice(0, 3);

  return (
    <form
      className="qqt-query-bar"
      onSubmit={e => {
        e.preventDefault();
        onSearch?.();
      }}
    >
      <div className="qqt-query-fields">
        {primaryFields.map(field => (
          <div key={field.key} className="qqt-query-item">
            <span>{field.label}：</span>
            {field.type === 'select' ? (
              <QqtSelect
                ariaLabel={field.label}
                value={values[field.key] ?? ''}
                options={field.options || []}
                placeholder={field.placeholder ?? '请选择'}
                onChange={val => onChange?.(field.key, val)}
                className="w-[178px]"
              />
            ) : field.type === 'checkbox' ? (
              <span className="inline-flex items-center gap-1.5 h-[30px]">
                <QqtCheckbox
                  label={field.label}
                  checked={Boolean(values[field.key])}
                  onChange={val => onChange?.(field.key, val)}
                />
                <span className="text-[12.5px] text-[#333]">{field.checkLabel || '是'}</span>
              </span>
            ) : field.type === 'dateRange' ? (
              <span className="inline-flex items-center gap-1">
                <input
                  type="date"
                  aria-label={`${field.label}起`}
                  value={values[field.key]?.from ?? ''}
                  onChange={e => onChange?.(field.key, { ...(values[field.key] || {}), from: e.target.value })}
                  className="qqt-input w-[134px]"
                />
                <span className="text-[#8c8c8c]">~</span>
                <input
                  type="date"
                  aria-label={`${field.label}止`}
                  value={values[field.key]?.to ?? ''}
                  onChange={e => onChange?.(field.key, { ...(values[field.key] || {}), to: e.target.value })}
                  className="qqt-input w-[134px]"
                />
              </span>
            ) : field.type === 'date' ? (
              <input
                type="date"
                aria-label={field.label}
                value={values[field.key] ?? ''}
                onChange={e => onChange?.(field.key, e.target.value)}
                className="qqt-input w-[154px]"
              />
            ) : (
              <input
                type="text"
                aria-label={field.label}
                value={values[field.key] ?? ''}
                placeholder={field.placeholder || `请输入${field.label}`}
                onChange={e => onChange?.(field.key, e.target.value)}
                className="qqt-input w-[215px]"
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <QqtButton type="submit" tone="primary" icon={Search}>查询</QqtButton>
        {!hideAdvanced && (
          <QqtButton onClick={onOpenAdvanced}>
            高级»{advancedCount > 0 ? `(${advancedCount})` : ''}
          </QqtButton>
        )}
        <QqtButton icon={RotateCcw} onClick={onReset}>重置</QqtButton>
        {fields.length > 3 && (
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            className="qqt-link text-[12.5px] ml-1"
          >
            {expanded ? <>收起 <ChevronUp size={13} /></> : <>展开 <ChevronDown size={13} /></>}
          </button>
        )}
      </div>
    </form>
  );
}

export function QqtToolbar({
  actions = [],
  secondRowActions = [],
  selectedCount = 0,
  onClearSelection,
  onPrint,
  fullscreen = false,
  onToggleFullscreen,
}) {
  const renderBtn = item => {
    if (!item) return null;
    if (item.dropdownItems) {
      return (
        <QqtDropdown
          key={item.label}
          variant="button"
          label={item.label}
          icon={item.icon}
          items={item.dropdownItems}
          disabled={item.disabled}
          align="left"
        />
      );
    }
    return (
      <QqtButton
        key={item.label}
        tone={item.tone || 'default'}
        icon={item.icon}
        disabled={item.disabled}
        onClick={item.onClick}
      >
        {item.label}
      </QqtButton>
    );
  };

  return (
    <div className="bg-white">
      <div className="qqt-toolbar">
        <div className="qqt-toolbar-left">
          {actions.map(renderBtn)}
          {selectedCount > 0 && (
            <span className="text-[12px] text-[#595959] bg-[#e6f7ff] border border-[#91d5ff] px-2.5 py-0.5 rounded-[2px] inline-flex items-center gap-2">
              已选 <strong className="text-[var(--qqt-primary)]">{selectedCount}</strong> 项
              {onClearSelection && (
                <button type="button" onClick={onClearSelection} className="qqt-link text-[12px]">清空</button>
              )}
            </span>
          )}
        </div>
        <div className="qqt-toolbar-right">
          <button
            type="button"
            title="打印列表"
            aria-label="打印列表"
            onClick={() => (onPrint ? onPrint() : window.print())}
            className="qqt-btn px-2"
          >
            <Printer size={14} />
          </button>
          {onToggleFullscreen && (
            <button
              type="button"
              title={fullscreen ? '退出表格全屏' : '表格全屏'}
              aria-label={fullscreen ? '退出表格全屏' : '表格全屏'}
              onClick={onToggleFullscreen}
              className="qqt-btn px-2"
            >
              {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          )}
        </div>
      </div>
      {secondRowActions.length > 0 && (
        <div className="px-3.5 pb-2 flex items-center gap-2 flex-wrap">
          {secondRowActions.map(renderBtn)}
        </div>
      )}
    </div>
  );
}

export function QqtDataTable({
  caption = '业务数据列表',
  columns = [],
  rows = [],
  rowKey = 'id',
  selectable = true,
  showSeq = true,
  selectedIds = [],
  onSelectChange,
  onRowClick,
  activeRowId,
  rowActions,
  actionWidth = 176,
  columnSettings = {},
  pageSizeOptions = [10, 20, 50, 100],
  defaultPageSize = 20,
  hidePagination = false,
  maxHeight = 'calc(100vh - 305px)',
  onCellEdit,
  onElsClick,
  resetPageKey,
}) {
  const captionId = useId();
  const [sort, setSort] = useState(null);
  const [colFilters, setColFilters] = useState({});
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [page, setPage] = useState(1);
  const [jumpInput, setJumpInput] = useState('');
  const [isEditingJump, setIsEditingJump] = useState(false);
  const [dragWidths, setDragWidths] = useState({});
  const dragRef = useRef(null);

  // 当筛选条件、状态Tab或数据源切换时自动回到第1页
  useEffect(() => {
    setPage(1);
  }, [resetPageKey, rows.length]);

  // 合并列自定义配置（宽、对齐、固定左/右、隐藏、顺序），并按 left -> normal -> right 分区排序
  const { orderedCols, stickyMeta } = useMemo(() => {
    const merged = columns
      .map((col, idx) => {
        const custom = columnSettings?.[col.key] || {};
        const width = dragWidths[col.key] ?? custom.width ?? col.width ?? 132;
        const fixed = custom.fixed !== undefined ? custom.fixed : (col.fixed || '');
        const align = custom.align ?? col.align;
        const hidden = custom.hidden !== undefined ? Boolean(custom.hidden) : Boolean(col.hidden);
        const order = custom.order ?? idx;
        return { ...col, width, fixed, align, hidden, order };
      })
      .filter(col => !col.hidden)
      .sort((a, b) => a.order - b.order);

    const leftCols = merged.filter(c => c.fixed === 'left');
    const midCols = merged.filter(c => c.fixed !== 'left' && c.fixed !== 'right');
    const rightCols = merged.filter(c => c.fixed === 'right');
    const finalCols = [...leftCols, ...midCols, ...rightCols];

    const meta = {};
    let leftOffset = (selectable ? 40 : 0) + (showSeq ? 52 : 0);
    leftCols.forEach((c, idx) => {
      meta[c.key] = {
        fixed: 'left',
        offset: leftOffset,
        isEdge: idx === leftCols.length - 1,
      };
      leftOffset += Number(c.width) || 132;
    });

    let rightOffset = rowActions ? actionWidth : 0;
    for (let i = rightCols.length - 1; i >= 0; i--) {
      const c = rightCols[i];
      meta[c.key] = {
        fixed: 'right',
        offset: rightOffset,
        isEdge: i === 0,
      };
      rightOffset += Number(c.width) || 132;
    }

    return { orderedCols: finalCols, stickyMeta: meta };
  }, [columns, columnSettings, dragWidths, selectable, showSeq, rowActions, actionWidth]);

  // 表头列筛选
  const colFilteredRows = useMemo(() => {
    const activeEntries = Object.entries(colFilters).filter(([, v]) => v !== '' && v !== undefined && v !== null);
    if (!activeEntries.length) return rows;
    return rows.filter(row => activeEntries.every(([k, v]) => String(row[k] ?? '') === String(v)));
  }, [rows, colFilters]);

  const sortedRows = useMemo(() => {
    if (!sort) return colFilteredRows;
    const col = orderedCols.find(c => c.key === sort.key);
    const factor = sort.dir === 'ascending' ? 1 : -1;
    return [...colFilteredRows].sort((a, b) => {
      const va = a[sort.key];
      const vb = b[sort.key];
      if (col?.type === 'number' || (typeof va === 'number' && typeof vb === 'number')) {
        return ((Number(va) || 0) - (Number(vb) || 0)) * factor;
      }
      return collator.compare(String(va ?? ''), String(vb ?? '')) * factor;
    });
  }, [colFilteredRows, sort, orderedCols]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = hidePagination ? sortedRows : sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const getKey = (row, i) => (typeof rowKey === 'function' ? rowKey(row, i) : row[rowKey] ?? i);
  const pageIds = pagedRows.map(getKey);
  const allChecked = pageIds.length > 0 && pageIds.every(id => selectedIds.includes(id));
  const someChecked = !allChecked && pageIds.some(id => selectedIds.includes(id));

  const toggleAll = () => {
    if (!onSelectChange) return;
    if (allChecked) {
      onSelectChange(selectedIds.filter(id => !pageIds.includes(id)));
    } else {
      onSelectChange([...new Set([...selectedIds, ...pageIds])]);
    }
  };

  const toggleOne = id => {
    if (!onSelectChange) return;
    onSelectChange(selectedIds.includes(id) ? selectedIds.filter(x => x !== id) : [...selectedIds, id]);
  };

  const handleSort = key => {
    setSort(prev => {
      if (!prev || prev.key !== key) return { key, dir: 'ascending' };
      if (prev.dir === 'ascending') return { key, dir: 'descending' };
      return null;
    });
  };

  const startResize = (e, colKey, startW) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    dragRef.current = { colKey, startX, startW };
    const onMove = ev => {
      if (!dragRef.current) return;
      const nextW = Math.max(68, Math.min(520, dragRef.current.startW + (ev.clientX - dragRef.current.startX)));
      setDragWidths(old => ({ ...old, [dragRef.current.colKey]: nextW }));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const formatCell = (col, row, idx) => {
    const val = row[col.key];
    if (col.render) return col.render(val, row, idx);
    if (col.editable && onCellEdit) {
      if (col.editType === 'select') {
        return (
          <select
            aria-label={`${col.title} 行${idx + 1}`}
            value={val ?? ''}
            onClick={e => e.stopPropagation()}
            onChange={e => onCellEdit(row, col.key, e.target.value)}
            className="qqt-select h-[26px] text-[12px] w-full bg-white/95"
          >
            <option value="">请选择</option>
            {(col.options || []).map(opt => {
              const ov = typeof opt === 'object' ? opt.value : opt;
              const ol = typeof opt === 'object' ? opt.label : opt;
              return <option key={ov} value={ov}>{ol}</option>;
            })}
          </select>
        );
      }
      return (
        <input
          type={col.editType || 'text'}
          aria-label={`${col.title} 行${idx + 1}`}
          value={val ?? ''}
          onClick={e => e.stopPropagation()}
          onChange={e => onCellEdit(row, col.key, col.editType === 'number' ? Number(e.target.value) : e.target.value)}
          className="qqt-input h-[26px] text-[12px] w-full bg-white/95"
        />
      );
    }
    if (val === undefined || val === null || val === '') return '—';
    if (col.isEls && onElsClick) {
      return (
        <button type="button" onClick={e => { e.stopPropagation(); onElsClick(val, row); }} className="qqt-link">
          {val}
        </button>
      );
    }
    if (col.onClick) {
      return (
        <button type="button" onClick={e => { e.stopPropagation(); col.onClick(row, val); }} className="qqt-link">
          {val}
        </button>
      );
    }
    if (col.precision !== undefined && Number.isFinite(Number(val))) {
      return Number(val).toLocaleString('zh-CN', {
        minimumFractionDigits: col.precision,
        maximumFractionDigits: col.precision,
      });
    }
    if (typeof val === 'boolean') return val ? '是' : '否';
    return String(val);
  };

  const hasLeftFixedCols = orderedCols.some(c => c.fixed === 'left');
  const hasRightFixedCols = orderedCols.some(c => c.fixed === 'right');

  return (
    <div>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        style={{ maxHeight }}
        className="qqt-table-wrap"
      >
        <table className="qqt-table">
          <caption id={captionId} className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {selectable && (
                <th scope="col" className={`qqt-col-check ${!showSeq && !hasLeftFixedCols ? 'qqt-sticky-left-edge' : ''}`}>
                  <QqtCheckbox label="全选当前页" checked={allChecked} mixed={someChecked} onChange={toggleAll} />
                </th>
              )}
              {showSeq && (
                <th
                  scope="col"
                  className={`qqt-col-seq ${!hasLeftFixedCols ? 'qqt-sticky-left-edge' : ''}`}
                  style={!selectable ? { left: 0 } : undefined}
                >
                  序号
                </th>
              )}
              {orderedCols.map(col => {
                const sortedDir = sort?.key === col.key ? sort.dir : undefined;
                const sortable = col.sortable !== false;
                const isPink = col.highlight === 'pink' || Boolean(col.editable);
                const showPencil = Boolean(col.editable && onCellEdit);
                const alignStyle = col.align === 'right' || col.type === 'number'
                  ? { textAlign: 'right' }
                  : col.align === 'center' ? { textAlign: 'center' } : undefined;

                const sm = stickyMeta[col.key];
                const stickyCls = sm?.fixed === 'left'
                  ? `qqt-col-sticky-left ${sm.isEdge ? 'qqt-sticky-left-edge' : ''}`
                  : sm?.fixed === 'right'
                  ? `qqt-col-sticky-right ${sm.isEdge ? 'qqt-sticky-right-edge' : ''}`
                  : '';
                const stickyStyle = sm?.fixed === 'left'
                  ? { left: sm.offset }
                  : sm?.fixed === 'right'
                  ? { right: sm.offset }
                  : undefined;

                const filterOpts = col.filterOptions || (col.filterable
                  ? [...new Set(rows.map(r => r[col.key]).filter(v => v !== undefined && v !== null && v !== ''))]
                  : null);

                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={sortedDir}
                    style={{ width: col.width, minWidth: col.width, maxWidth: col.width, ...alignStyle, ...stickyStyle }}
                    className={`${isPink ? 'is-editable-col' : ''} ${stickyCls}`}
                  >
                    <div className="qqt-th-inner flex items-center h-full min-w-0">
                      {sortable ? (
                        <button
                          type="button"
                          aria-description="可点击排序"
                          onClick={() => handleSort(col.key)}
                          className="qqt-sort-btn flex-1 min-w-0"
                        >
                          <span className="inline-flex items-center gap-1 truncate">
                            {showPencil && <Pencil size={11} className="text-[#cf1322] shrink-0" aria-hidden="true" />}
                            <span className="truncate">{col.title}</span>
                            {col.tooltip && (
                              <span title={col.tooltip} className="text-[#8c8c8c] shrink-0">
                                <CircleHelp size={11} />
                              </span>
                            )}
                          </span>
                          <span className="text-[#bfbfbf] shrink-0" aria-hidden="true">
                            {sortedDir === 'ascending' ? <ArrowUp size={12} className="text-[var(--qqt-primary)]" />
                              : sortedDir === 'descending' ? <ArrowDown size={12} className="text-[var(--qqt-primary)]" />
                              : <ChevronsUpDown size={12} />}
                          </span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 truncate flex-1">
                          {showPencil && <Pencil size={11} className="text-[#cf1322] shrink-0" aria-hidden="true" />}
                          <span className="truncate">{col.title}</span>
                          {col.tooltip && (
                            <span title={col.tooltip} className="text-[#8c8c8c] shrink-0">
                              <CircleHelp size={11} />
                            </span>
                          )}
                        </span>
                      )}

                      {filterOpts && filterOpts.length > 0 && (
                        <span className="pr-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                          <QqtDropdown
                            label=""
                            icon={Filter}
                            items={[
                              { label: '全部（清除筛选）', onClick: () => setColFilters(old => ({ ...old, [col.key]: '' })) },
                              ...filterOpts.map(opt => {
                                const ov = typeof opt === 'object' ? opt.value : opt;
                                const ol = typeof opt === 'object' ? opt.label : opt;
                                return {
                                  label: `${colFilters[col.key] === String(ov) ? '✓ ' : ''}${ol}`,
                                  onClick: () => setColFilters(old => ({ ...old, [col.key]: String(ov) })),
                                };
                              }),
                            ]}
                          />
                        </span>
                      )}
                    </div>
                    <span
                      role="separator"
                      aria-label={`调整 ${col.title} 列宽`}
                      onPointerDown={e => startResize(e, col.key, Number(col.width) || 132)}
                      className="qqt-col-resizer"
                    />
                  </th>
                );
              })}
              {rowActions && (
                <th
                  scope="col"
                  className={`qqt-col-actions ${hasRightFixedCols ? '!shadow-none' : ''}`}
                  style={{ width: actionWidth, minWidth: actionWidth }}
                >
                  操作
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((row, idx) => {
              const id = getKey(row, idx);
              const seqNo = (safePage - 1) * pageSize + idx + 1;
              const isSelected = selectedIds.includes(id) || activeRowId === id;
              const actions = typeof rowActions === 'function' ? rowActions(row, idx) : [];
              return (
                <tr
                  key={String(id)}
                  onClick={() => onRowClick?.(row)}
                  className={`${isSelected ? 'is-selected' : ''} ${onRowClick ? 'cursor-pointer' : ''}`}
                >
                  {selectable && (
                    <td
                      className={`qqt-col-check ${!showSeq && !hasLeftFixedCols ? 'qqt-sticky-left-edge' : ''}`}
                      onClick={e => e.stopPropagation()}
                    >
                      <QqtCheckbox label={`选择第${seqNo}行`} checked={selectedIds.includes(id)} onChange={() => toggleOne(id)} />
                    </td>
                  )}
                  {showSeq && (
                    <td
                      className={`qqt-col-seq ${!hasLeftFixedCols ? 'qqt-sticky-left-edge' : ''}`}
                      style={!selectable ? { left: 0 } : undefined}
                    >
                      {seqNo}
                    </td>
                  )}
                  {orderedCols.map(col => {
                    const content = formatCell(col, row, idx);
                    const isPink = col.highlight === 'pink' || Boolean(col.editable);
                    const alignClass = col.align === 'right' || col.type === 'number'
                      ? 'text-right'
                      : col.align === 'center' ? 'text-center' : '';
                    const sm = stickyMeta[col.key];
                    const stickyCls = sm?.fixed === 'left'
                      ? `qqt-col-sticky-left ${sm.isEdge ? 'qqt-sticky-left-edge' : ''}`
                      : sm?.fixed === 'right'
                      ? `qqt-col-sticky-right ${sm.isEdge ? 'qqt-sticky-right-edge' : ''}`
                      : '';
                    const stickyStyle = sm?.fixed === 'left'
                      ? { left: sm.offset }
                      : sm?.fixed === 'right'
                      ? { right: sm.offset }
                      : undefined;

                    return (
                      <td
                        key={col.key}
                        title={typeof content === 'string' ? content : undefined}
                        style={{ width: col.width, minWidth: col.width, maxWidth: col.width, ...stickyStyle }}
                        className={`${alignClass} ${isPink ? 'is-editable-col' : ''} ${stickyCls}`}
                      >
                        {content}
                      </td>
                    );
                  })}
                  {rowActions && (
                    <td
                      className={`qqt-col-actions text-center ${hasRightFixedCols ? '!shadow-none' : ''}`}
                      style={{ width: actionWidth, minWidth: actionWidth }}
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="qqt-row-actions">
                        {actions.filter(Boolean).map(act => {
                          if (act.items) {
                            return <QqtDropdown key={act.label || '更多'} label={act.label || '更多'} items={act.items} disabled={act.disabled} />;
                          }
                          return (
                            <button
                              key={act.label}
                              type="button"
                              disabled={act.disabled}
                              title={act.reason}
                              onClick={() => act.onClick?.(row)}
                              className={`qqt-link ${act.danger && !act.disabled ? '!text-[#ff4d4f]' : ''}`}
                            >
                              {act.label}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {pagedRows.length === 0 && <QqtEmpty text="暂无数据" />}
      </div>

      {!hidePagination && (
        <div className="qqt-pagination">
          <button type="button" aria-label="首页" disabled={safePage <= 1} onClick={() => setPage(1)} className="qqt-page-btn">
            <ChevronsLeft size={13} />
          </button>
          <button type="button" aria-label="上一页" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="qqt-page-btn">
            <ChevronLeft size={13} />
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1)
            .filter(p => p === 1 || p === totalPages || Math.abs(p - safePage) <= 2)
            .map((p, idx, arr) => (
              <span key={p} className="inline-flex items-center gap-1.5">
                {idx > 0 && p - arr[idx - 1] > 1 && <span className="px-1 text-[#bfbfbf]">•••</span>}
                <button
                  type="button"
                  aria-current={p === safePage ? 'page' : undefined}
                  onClick={() => setPage(p)}
                  className={`qqt-page-btn ${p === safePage ? 'is-current' : ''}`}
                >
                  {p}
                </button>
              </span>
            ))}
          <button type="button" aria-label="下一页" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} className="qqt-page-btn">
            <ChevronRight size={13} />
          </button>
          <button type="button" aria-label="末页" disabled={safePage >= totalPages} onClick={() => setPage(totalPages)} className="qqt-page-btn">
            <ChevronsRight size={13} />
          </button>
          <QqtSelect
            ariaLabel="每页显示条数"
            value={pageSize}
            options={pageSizeOptions.map(n => ({ value: n, label: `${n}条/页` }))}
            onChange={v => { setPageSize(Number(v)); setPage(1); }}
            className="w-[92px]"
          />
          <span className="inline-flex items-center gap-1">
            前往
            <input
              type="number"
              aria-label="跳转页码"
              min={1}
              max={totalPages}
              value={isEditingJump ? jumpInput : String(safePage)}
              onFocus={() => { setIsEditingJump(true); setJumpInput(String(safePage)); }}
              onBlur={() => {
                if (jumpInput.trim()) {
                  const target = Math.max(1, Math.min(totalPages, Number(jumpInput) || 1));
                  setPage(target);
                }
                setIsEditingJump(false);
              }}
              onChange={e => setJumpInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  const target = Math.max(1, Math.min(totalPages, Number(jumpInput) || 1));
                  setPage(target);
                  setIsEditingJump(false);
                  e.currentTarget.blur();
                }
              }}
              className="qqt-input w-11 h-7 text-center px-1"
            />
            页 / {totalPages}
          </span>
          <span className="ml-1">共 {sortedRows.length} 条记录</span>
        </div>
      )}
    </div>
  );
}
