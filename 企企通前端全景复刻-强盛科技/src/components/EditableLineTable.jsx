import { Pencil, Plus, Trash2 } from 'lucide-react';
import { QqtButton, QqtEmpty } from './Primitives';
import { fmtNum } from './StatusBadge';

/**
 * 统一企业级单据行项目编辑器（替代各业务页散落的手写原生 <table>）：
 * - 浅粉底 #fdeeee 标识可编辑列；严格仅在 editable=true 时显示 ✎ 铅笔图标与输入框（修复 #13 P1-QA09）
 * - 支持新增行、删除行、自定义摘要合计行与行内实时校验
 */
export function QqtEditableLineTable({
  title,
  columns = [], // [{ key, title, width, align, editable, editType, options, precision, required, render, summary }]
  rows = [],
  rowKey = 'lineNo',
  editable = false,
  onChangeRow, // (rowIndex, key, value, row) => void
  onAddRow,
  addLabel = '新增行',
  onDeleteRow, // (row, rowIndex) => void
  extraToolbar,
  summaryLabel = '合 计',
  showSummary = false,
  emptyText = '暂无明细行，请点击上方按钮添加',
}) {
  const getKey = (r, i) => (typeof rowKey === 'function' ? rowKey(r, i) : r[rowKey] ?? i);

  const hasSummary = showSummary || columns.some(c => c.summary);

  return (
    <div className="space-y-2">
      {(title || (editable && onAddRow) || extraToolbar) && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {title && <span className="font-semibold text-[13px] text-[#262626]">{title}</span>}
            {editable && (
              <span className="text-[11.5px] text-[#8c8c8c] inline-flex items-center gap-1">
                <span className="inline-block w-2.5 h-2.5 bg-[#fdeeee] border border-[#ffccc7] rounded-[1px]" />
                浅粉底列支持行内编辑
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {extraToolbar}
            {editable && onAddRow && (
              <QqtButton tone="primary" icon={Plus} onClick={onAddRow}>
                {addLabel}
              </QqtButton>
            )}
          </div>
        </div>
      )}

      <div className="qqt-table-wrap">
        <table className="qqt-table">
          <thead>
            <tr>
              <th className="w-12 text-center">序号</th>
              {columns.map(col => {
                const isEditCol = editable && col.editable;
                const alignStyle = col.align === 'right' || col.type === 'number'
                  ? { textAlign: 'right' }
                  : col.align === 'center' ? { textAlign: 'center' } : undefined;
                return (
                  <th
                    key={col.key}
                    style={{ width: col.width || 128, minWidth: col.width || 110, ...alignStyle }}
                    className={isEditCol ? 'is-editable-col' : ''}
                  >
                    <span className="inline-flex items-center gap-1">
                      {isEditCol && <Pencil size={11} className="text-[#cf1322] shrink-0" aria-hidden="true" />}
                      {col.required && editable && <em className="qqt-req-star">*</em>}
                      <span>{col.title}</span>
                    </span>
                  </th>
                );
              })}
              {editable && onDeleteRow && (
                <th className="qqt-col-actions w-20 text-center">操作</th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={String(getKey(row, idx))}>
                <td className="text-center">{idx + 1}</td>
                {columns.map(col => {
                  const val = row[col.key];
                  const isEditCol = editable && col.editable && onChangeRow;
                  const alignCls = col.align === 'right' || col.type === 'number'
                    ? 'text-right'
                    : col.align === 'center' ? 'text-center' : '';

                  let cell;
                  if (col.render) {
                    cell = col.render(val, row, idx, { editable });
                  } else if (isEditCol) {
                    if (col.editType === 'select') {
                      cell = (
                        <select
                          aria-label={`${col.title} 第${idx + 1}行`}
                          value={val ?? ''}
                          onChange={e => onChangeRow(idx, col.key, e.target.value, row)}
                          className="qqt-select h-[26px] text-[12px] w-full bg-white/95"
                        >
                          <option value="">请选择</option>
                          {(col.options || []).map(opt => {
                            const ov = typeof opt === 'object' ? opt.value : opt;
                            const ol = typeof opt === 'object' ? opt.label : opt;
                            return <option key={String(ov)} value={ov}>{ol}</option>;
                          })}
                        </select>
                      );
                    } else {
                      cell = (
                        <input
                          type={col.editType || (col.type === 'number' ? 'number' : 'text')}
                          aria-label={`${col.title} 第${idx + 1}行`}
                          value={val ?? ''}
                          min={col.min}
                          max={col.max}
                          step={col.step}
                          onChange={e => {
                            const nextVal = (col.editType === 'number' || col.type === 'number')
                              ? (e.target.value === '' ? '' : Number(e.target.value))
                              : e.target.value;
                            onChangeRow(idx, col.key, nextVal, row);
                          }}
                          className={`qqt-input h-[26px] text-[12px] w-full bg-white/95 ${alignCls}`}
                        />
                      );
                    }
                  } else if (val === undefined || val === null || val === '') {
                    cell = '—';
                  } else if (col.precision !== undefined && Number.isFinite(Number(val))) {
                    cell = fmtNum(val, col.precision);
                  } else {
                    cell = String(val);
                  }

                  return (
                    <td
                      key={col.key}
                      style={{ width: col.width || 128, maxWidth: Math.max(col.width || 160, 220) }}
                      className={`${alignCls} ${isEditCol ? 'is-editable-col' : ''}`}
                    >
                      {cell}
                    </td>
                  );
                })}
                {editable && onDeleteRow && (
                  <td className="qqt-col-actions text-center">
                    <button
                      type="button"
                      onClick={() => onDeleteRow(row, idx)}
                      className="qqt-link !text-[#ff4d4f]"
                    >
                      <Trash2 size={12} /> 删除
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {hasSummary && rows.length > 0 && (
            <tfoot>
              <tr className="bg-[#fafafa] font-semibold">
                <td className="text-center !bg-[#fafafa]">{summaryLabel}</td>
                {columns.map(col => {
                  const alignCls = col.align === 'right' || col.type === 'number' ? 'text-right' : '';
                  let content = '';
                  if (typeof col.summary === 'function') {
                    content = col.summary(rows);
                  } else if (col.summary === 'sum') {
                    const total = rows.reduce((s, r) => s + (Number(r[col.key]) || 0), 0);
                    content = col.precision !== undefined ? fmtNum(total, col.precision) : fmtNum(total, 0);
                  } else if (col.summary === 'count') {
                    content = `${rows.length} 行`;
                  }
                  return (
                    <td key={col.key} className={`!bg-[#fafafa] font-mono ${alignCls}`}>
                      {content}
                    </td>
                  );
                })}
                {editable && onDeleteRow && <td className="qqt-col-actions !bg-[#fafafa]" />}
              </tr>
            </tfoot>
          )}
        </table>
        {rows.length === 0 && <QqtEmpty text={emptyText} />}
      </div>
    </div>
  );
}
