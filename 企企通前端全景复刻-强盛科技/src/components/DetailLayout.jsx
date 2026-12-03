import { useContext, useEffect, useId, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, CircleHelp, Copy } from 'lucide-react';
import { QqtButton, QqtSelect, QqtSurfaceContext, QqtSwitch } from './Primitives';
import { QqtStatusBadge } from './StatusBadge';
import { QqtConfirmDialog } from './ConfirmDialog';

/**
 * 企企通标准详情页容器：
 * - 头部动作按钮默认白底次要按钮（tone='default'），仅核心主操作显式传 tone='primary'（修复全蓝失衡 #11 P2-11 & #13 P2-1）
 * - 支持 status 徽标、copyValue 单号复制、dirty 离开编辑态确认弹窗（对标 Q3 06-离开编辑态确认弹窗.png）
 */
export function QqtDetailShell({
  title = '详情',
  subtitle,
  status,
  copyValue,
  backText = '返 回',
  onBack,
  dirty = false,
  onDirtyChange,
  actions = [],
  children,
}) {
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    onDirtyChange?.(Boolean(dirty));
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const handleBackClick = () => {
    if (dirty) {
      setLeaveConfirm(true);
    } else {
      onBack?.();
    }
  };

  const handleCopy = () => {
    if (!copyValue || typeof navigator === 'undefined') return;
    navigator.clipboard?.writeText?.(String(copyValue)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="qqt-card">
      <div className="qqt-detail-head">
        <div className="qqt-detail-title">
          {onBack && (
            <button
              type="button"
              aria-label="返回列表"
              onClick={handleBackClick}
              className="border-0 bg-transparent text-[#595959] hover:text-[var(--qqt-primary)] inline-flex items-center p-0"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <span className="text-[var(--qqt-primary)]">{title}</span>
          {subtitle && <span className="text-[12.5px] font-normal text-[#595959] font-mono">{subtitle}</span>}
          {copyValue && (
            <button
              type="button"
              title="复制单号"
              onClick={handleCopy}
              className="border-0 bg-transparent text-[#8c8c8c] hover:text-[var(--qqt-primary)] inline-flex items-center p-0.5"
            >
              {copied ? <Check size={13} className="text-[#52c41a]" /> : <Copy size={13} />}
            </button>
          )}
          {status && <QqtStatusBadge value={status} />}
          {dirty && (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#fffbe6] border border-[#ffe58f] text-[#d48806] font-normal">
              有未保存修改
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {actions.filter(Boolean).map(act => (
            <QqtButton
              key={act.label}
              tone={act.tone || 'default'}
              icon={act.icon}
              disabled={act.disabled}
              onClick={act.onClick}
            >
              {act.label}
            </QqtButton>
          ))}
          {onBack && <QqtButton onClick={handleBackClick}>{backText}</QqtButton>}
        </div>
      </div>
      {children}

      <QqtConfirmDialog
        open={leaveConfirm}
        title="离开编辑态确认"
        message="当前单据存在尚未保存的修改，是否确定放弃更改并返回？"
        description="点击「确认离开」将丢弃当前未提交的表单内容。"
        tone="warning"
        confirmText="确认离开"
        cancelText="继续编辑"
        onClose={() => setLeaveConfirm(false)}
        onConfirm={() => {
          onDirtyChange?.(false);
          onBack?.();
        }}
      />
    </div>
  );
}

export function QqtTabs({ tabs = [], active, onChange, label = '详情页签' }) {
  return (
    <div role="tablist" aria-label={label} className="qqt-tabs">
      {tabs.map(tab => {
        const selected = active === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange?.(tab.key)}
            className="qqt-tab-btn"
          >
            {tab.label}
            {tab.badge !== undefined && (
              <span className="ml-1.5 text-[11px] px-1.5 py-0.5 rounded-full bg-[#f0f2f5] text-[#595959]">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function estimateModalLabelPx(field, editable = false) {
  const clean = String(field?.label || '').replace(/[：:]$/, '');
  if (!clean) return 0;
  let px = 0;
  for (const ch of clean) {
    if (ch.charCodeAt(0) > 255) px += 13.2;
    else if (/[A-Z]/.test(ch)) px += 9.5;
    else px += 7.6;
  }
  if (editable && !field?.readOnly && field?.required) px += 11; // 仅可编辑必填项计入红星 * + 2px 间距
  px += 13.5; // 全角中文冒号 ：
  if (field?.tooltip) px += 16;
  return Math.ceil(px);
}

export function QqtFormGrid({
  fields = [],
  values = {},
  editable = false,
  errors = {},
  onChange,
  onElsClick,
  columns = 'auto',
  variant = 'auto',
  labelWidth,
}) {
  const { surface, width: surfaceWidth } = useContext(QqtSurfaceContext);
  const isModalForm = variant === 'modal' || (variant === 'auto' && (surface === 'dialog' || surface === 'drawer'));

  const rawMaxLabelPx = isModalForm
    ? fields.reduce((max, f) => Math.max(max, estimateModalLabelPx(f, editable)), 0)
    : 0;

  const effW = surfaceWidth ?? 720;
  const resolvedCols = (() => {
    if (!isModalForm) return 3;
    if (columns === 1 || columns === 2 || columns === 3) return columns;
    if (effW < 600 || fields.length <= 4) return 1;
    if (effW < 920) return 2;
    return fields.length >= 9 && rawMaxLabelPx <= 112 ? 3 : 2;
  })();

  const resolvedLabelWidth = (() => {
    if (!isModalForm) return undefined;
    if (labelWidth !== undefined) return labelWidth;
    const innerW = Math.max(320, effW - 46);
    const maxCap = resolvedCols === 1
      ? Math.min(180, Math.floor(innerW - 260))
      : resolvedCols === 2
      ? Math.max(96, Math.min(156, Math.floor((innerW - 20) / 2 - 196)))
      : Math.max(92, Math.min(120, Math.floor((innerW - 36) / 3 - 190)));
    const snapped = Math.ceil((rawMaxLabelPx + 6) / 4) * 4;
    return Math.min(maxCap, Math.max(92, snapped));
  })();

  // 仅全屏详情页的 3 列网格自动计算末尾缺口并封口补白；弹窗模式绝不补空白格
  const totalSlots = isModalForm
    ? 0
    : fields.reduce((acc, f) => acc + (f.span === 3 ? 3 : f.span === 2 ? 2 : 1), 0);
  const trailingPad = isModalForm ? 0 : (totalSlots % 3 === 0 ? 0 : 3 - (totalSlots % 3));

  const gridClass = isModalForm
    ? `qqt-form-grid is-modal-form cols-${resolvedCols}`
    : 'qqt-form-grid';
  const gridStyle = isModalForm && resolvedLabelWidth
    ? { '--qqt-modal-label-w': `${resolvedLabelWidth}px` }
    : undefined;

  return (
    <div className={gridClass} style={gridStyle}>
      {fields.map((field, index) => {
        const key = field.key || `f_${index}`;
        const rawVal = field.value !== undefined ? field.value : values[field.key];
        const canEdit = editable && !field.readOnly;
        const errMsg = errors?.[field.key];

        let spanClass = '';
        if (isModalForm) {
          const isAutoFullTextarea = field.type === 'textarea' && field.span !== 1;
          if (resolvedCols === 1) {
            spanClass = '';
          } else if (isAutoFullTextarea || (field.span && field.span >= resolvedCols)) {
            spanClass = 'span-full';
          } else if (field.span === 2 && resolvedCols === 3) {
            spanClass = 'span-2';
          }
        } else {
          spanClass = field.span === 3 ? 'span-3' : field.span === 2 ? 'span-2' : '';
        }

        const showReqStar = canEdit && Boolean(field.required);

        let content;
        if (field.render) {
          content = field.render(rawVal, values);
        } else if (canEdit) {
          if (field.type === 'select') {
            content = (
              <QqtSelect
                ariaLabel={field.label}
                value={rawVal ?? ''}
                options={field.options || []}
                placeholder={field.placeholder ?? '请选择'}
                onChange={v => onChange?.(field.key, v)}
                className="w-full"
              />
            );
          } else if (field.type === 'textarea') {
            content = (
              <textarea
                rows={field.rows || (isModalForm ? 3 : 2)}
                value={rawVal ?? ''}
                placeholder={field.placeholder || `请输入${field.label}`}
                onChange={e => onChange?.(field.key, e.target.value)}
                className="qqt-input w-full"
              />
            );
          } else if (field.type === 'switch') {
            content = (
              <div className="flex items-center min-h-[32px]">
                <QqtSwitch
                  label={field.label}
                  checked={rawVal === true || rawVal === '是'}
                  onChange={v => onChange?.(field.key, typeof rawVal === 'string' ? (v ? '是' : '否') : v)}
                />
              </div>
            );
          } else {
            content = (
              <input
                type={field.type || 'text'}
                value={rawVal ?? ''}
                placeholder={field.placeholder || `请输入${field.label}`}
                onChange={e => onChange?.(field.key, field.type === 'number' ? Number(e.target.value) : e.target.value)}
                className="qqt-input w-full"
              />
            );
          }
        } else {
          const display = rawVal === undefined || rawVal === null || rawVal === ''
            ? ''
            : typeof rawVal === 'boolean' ? (rawVal ? '是' : '否')
            : field.precision !== undefined && Number.isFinite(Number(rawVal))
              ? Number(rawVal).toFixed(field.precision)
              : String(rawVal);

          const inner = field.isEls && display && onElsClick ? (
            <button type="button" onClick={() => onElsClick(display, values)} className="qqt-link">
              {display}
            </button>
          ) : field.onClick && display ? (
            <button type="button" onClick={() => field.onClick(values, display)} className="qqt-link">
              {display}
            </button>
          ) : (
            <span>{display || (isModalForm ? '—' : '')}</span>
          );

          content = isModalForm ? <div className="qqt-modal-readonly-box">{inner}</div> : inner;
        }

        const cleanLabel = String(field.label || '').replace(/[：:]$/, '');

        return (
          <div key={key} className={`qqt-form-cell ${spanClass} ${errMsg ? 'is-error' : ''}`}>
            <div className="qqt-form-label">
              {isModalForm ? (
                <>
                  <span className="qqt-form-label-inner">
                    {showReqStar && <em className="qqt-req-star">*</em>}
                    {cleanLabel}
                    {cleanLabel ? '：' : ''}
                  </span>
                  {field.tooltip && (
                    <span title={field.tooltip} className="text-[#8c8c8c] shrink-0">
                      <CircleHelp size={12} />
                    </span>
                  )}
                </>
              ) : (
                <>
                  {showReqStar && <em className="qqt-req-star">*</em>}
                  <span>{field.label}</span>
                  {field.tooltip && (
                    <span title={field.tooltip} className="text-[#8c8c8c] shrink-0">
                      <CircleHelp size={12} />
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="qqt-form-val">
              {content}
              {errMsg && <span className={isModalForm ? 'qqt-form-error' : 'text-[11px] text-[#ff4d4f] mt-0.5 leading-tight'}>{errMsg}</span>}
            </div>
          </div>
        );
      })}
      {Array.from({ length: trailingPad }, (_, i) => (
        <div key={`pad-${i}`} className="qqt-form-cell hidden lg:grid" aria-hidden="true">
          <div className="qqt-form-label" />
          <div className="qqt-form-val" />
        </div>
      ))}
    </div>
  );
}

export function QqtSteps({ steps = [], current = 0, onStepClick }) {
  return (
    <div className="flex items-center justify-between gap-2 px-6 py-3.5 bg-[#fafafa] border-b border-[#e8e8e8] overflow-x-auto">
      {steps.map((step, idx) => {
        const done = idx < current;
        const active = idx === current;
        return (
          <div key={step} className="flex items-center gap-2 flex-1 min-w-fit">
            <button
              type="button"
              onClick={() => onStepClick?.(idx)}
              className="inline-flex items-center gap-2 border-0 bg-transparent p-0 text-left"
            >
              <span
                className={`w-6 h-6 rounded-full text-[12px] font-semibold grid place-items-center ${
                  active ? 'bg-[var(--qqt-primary)] text-white'
                  : done ? 'bg-[#e6f7ff] text-[var(--qqt-primary)] border border-[var(--qqt-primary)]'
                  : 'bg-white text-[#8c8c8c] border border-[#d9d9d9]'
                }`}
              >
                {idx + 1}
              </span>
              <span className={`text-[13px] whitespace-nowrap ${active ? 'font-semibold text-[#262626]' : done ? 'text-[#262626]' : 'text-[#8c8c8c]'}`}>
                {step}
              </span>
            </button>
            {idx < steps.length - 1 && (
              <div className={`flex-1 h-[1px] min-w-[28px] mx-2 ${done ? 'bg-[var(--qqt-primary)]' : 'bg-[#d9d9d9]'}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function QqtAccordion({ title, defaultOpen = true, extra, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <div className="border border-[#e8e8e8] rounded-[2px] bg-white mb-3">
      <div className="flex items-center justify-between px-3.5 h-9 bg-[#fafafa] border-b border-[#e8e8e8]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(v => !v)}
          className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 font-semibold text-[13px] text-[#262626]"
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{title}</span>
        </button>
        {extra && <div className="flex items-center gap-2">{extra}</div>}
      </div>
      {open && <div id={bodyId} className="p-3">{children}</div>}
    </div>
  );
}
