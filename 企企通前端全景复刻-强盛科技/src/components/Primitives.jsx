import { createContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, ChevronDown, CircleAlert, Inbox, Info, Minus, X } from 'lucide-react';

export const QqtSurfaceContext = createContext({ surface: 'page', width: null });

// 追踪当前处于 Top Layer 的模态 dialog/drawer，使 QqtToast 始终挂在最顶层可交互容器内且不被 backdrop 压暗
const activeTopDialogs = [];
const topDialogListeners = new Set();
let topDialogSnapshot = null;

function notifyTopDialogs() {
  topDialogSnapshot = activeTopDialogs.length ? activeTopDialogs[activeTopDialogs.length - 1] : null;
  topDialogListeners.forEach(fn => fn());
}

function registerTopDialog(el) {
  if (!el) return;
  const idx = activeTopDialogs.indexOf(el);
  if (idx >= 0) activeTopDialogs.splice(idx, 1);
  activeTopDialogs.push(el);
  notifyTopDialogs();
}

function unregisterTopDialog(el) {
  if (!el) return;
  const idx = activeTopDialogs.indexOf(el);
  if (idx >= 0) {
    activeTopDialogs.splice(idx, 1);
    notifyTopDialogs();
  }
}

function subscribeTopDialog(cb) {
  topDialogListeners.add(cb);
  return () => topDialogListeners.delete(cb);
}

function getTopDialogSnapshot() {
  return topDialogSnapshot;
}

export function QqtButton({ tone = 'default', icon: Icon, children, className = '', ...props }) {
  const toneClass = tone === 'primary' ? 'qqt-btn-primary'
    : tone === 'success' ? 'qqt-btn-success'
    : tone === 'warning' ? 'qqt-btn-warning'
    : tone === 'danger' ? 'qqt-btn-danger'
    : '';
  return (
    <button type="button" className={`qqt-btn ${toneClass} ${className}`} {...props}>
      {Icon && <Icon size={14} aria-hidden="true" />}
      {children}
    </button>
  );
}

export function QqtCheckbox({ checked, mixed = false, onChange, label, disabled = false }) {
  return (
    <label className={`inline-grid place-items-center w-4 h-4 relative align-middle ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}>
      <input
        type="checkbox"
        aria-label={label}
        checked={Boolean(checked)}
        disabled={disabled}
        ref={el => { if (el) el.indeterminate = Boolean(mixed); }}
        onChange={e => onChange?.(e.target.checked, e)}
        className="opacity-0 absolute inset-0 m-0 cursor-inherit"
      />
      <span
        className={`w-3.5 h-3.5 rounded-[2px] border grid place-items-center pointer-events-none transition-colors ${
          checked || mixed
            ? 'bg-[var(--qqt-primary)] border-[var(--qqt-primary)] text-white'
            : 'bg-white border-[#d9d9d9] text-transparent'
        }`}
      >
        {mixed ? <Minus size={10} strokeWidth={3} /> : <Check size={10} strokeWidth={3} />}
      </span>
    </label>
  );
}

export function QqtSwitch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange?.(!checked)}
      className={`relative inline-flex h-[20px] w-[38px] shrink-0 items-center rounded-full border-0 transition-colors ${
        checked ? 'bg-[var(--qqt-primary)]' : 'bg-[#bfbfbf]'
      } ${disabled ? 'opacity-50' : ''}`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[19px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

export function QqtSelect({ value, onChange, options = [], placeholder, className = '', disabled = false, ariaLabel }) {
  return (
    <span className={`relative inline-flex items-center min-w-0 ${className}`}>
      <select
        aria-label={ariaLabel || placeholder}
        value={value ?? ''}
        disabled={disabled}
        onChange={e => onChange?.(e.target.value, e)}
        className="qqt-select w-full min-w-0 appearance-none"
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map(opt => {
          const val = typeof opt === 'object' ? opt.value : opt;
          const text = typeof opt === 'object' ? opt.label : opt;
          return <option key={String(val)} value={val}>{text}</option>;
        })}
      </select>
      <ChevronDown size={13} className="absolute right-2.5 text-[#8c8c8c] pointer-events-none" aria-hidden="true" />
    </span>
  );
}

export function QqtDialog({ open = true, title, onClose, width = 760, fullscreen = false, footer, children }) {
  const ref = useRef(null);
  const titleId = useId();
  const numericWidth = fullscreen ? 1200 : (typeof width === 'number' ? width : parseInt(width, 10) || 760);
  const surfaceCtx = useMemo(() => ({ surface: 'dialog', width: numericWidth }), [numericWidth]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      registerTopDialog(dialog);
      return () => {
        unregisterTopDialog(dialog);
      };
    }
    if (dialog.open) dialog.close();
    unregisterTopDialog(dialog);
    return undefined;
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); onClose?.(); }}
      onPointerDown={e => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
            onClose?.();
          }
        }
      }}
      style={fullscreen ? { width: '96vw', maxWidth: '96vw', height: '92vh', maxHeight: '92vh' } : { width: `min(${width}px, 94vw)`, maxHeight: '88vh' }}
      className="qqt-dialog m-auto p-0 rounded-[4px] border border-[#d9d9d9] bg-white text-[#262626] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="qqt-dialog-header flex items-center justify-between px-[22px] h-12 border-b border-[#e8e8e8] bg-white shrink-0">
        <h2 id={titleId} className="text-[15px] font-semibold text-[#262626] m-0 truncate pr-3">{title}</h2>
        <button type="button" aria-label="关闭弹窗" onClick={onClose} className="w-7 h-7 grid place-items-center border-0 bg-transparent text-[#8c8c8c] hover:text-[#262626] hover:bg-[#f5f5f5] rounded shrink-0 transition-colors">
          <X size={16} />
        </button>
      </div>
      <QqtSurfaceContext.Provider value={surfaceCtx}>
        <div className="qqt-dialog-body qqt-surface-modal overflow-y-auto flex-1 min-h-0">{children}</div>
      </QqtSurfaceContext.Provider>
      {footer && (
        <div className="qqt-dialog-footer">
          {footer}
        </div>
      )}
    </dialog>
  );
}

export function QqtDrawer({ open, title, onClose, width = 320, children, footer }) {
  const ref = useRef(null);
  const titleId = useId();
  const numericWidth = typeof width === 'number' ? width : parseInt(width, 10) || 320;
  const surfaceCtx = useMemo(() => ({ surface: 'drawer', width: numericWidth }), [numericWidth]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      registerTopDialog(dialog);
      return () => {
        unregisterTopDialog(dialog);
      };
    }
    if (dialog.open) dialog.close();
    unregisterTopDialog(dialog);
    return undefined;
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); onClose?.(); }}
      onPointerDown={e => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
            onClose?.();
          }
        }
      }}
      style={{ width: `min(${width}px, 92vw)` }}
      className="qqt-drawer ml-auto mr-0 my-0 h-screen max-h-screen p-0 border-0 border-l border-[#e8e8e8] bg-white text-[#262626] shadow-2xl flex flex-col"
    >
      <div className="qqt-drawer-header flex items-center justify-between px-[22px] h-12 border-b border-[#e8e8e8] shrink-0">
        <h2 id={titleId} className="text-[15px] font-semibold text-[#262626] m-0 truncate pr-3">{title}</h2>
        <button type="button" aria-label="关闭抽屉" onClick={onClose} className="w-7 h-7 grid place-items-center border-0 bg-transparent text-[#8c8c8c] hover:text-[#262626] hover:bg-[#f5f5f5] rounded shrink-0 transition-colors">
          <X size={16} />
        </button>
      </div>
      <QqtSurfaceContext.Provider value={surfaceCtx}>
        <div className="qqt-drawer-body qqt-surface-drawer overflow-y-auto flex-1 min-h-0">{children}</div>
      </QqtSurfaceContext.Provider>
      {footer && <div className="qqt-drawer-footer">{footer}</div>}
    </dialog>
  );
}

/**
 * Portal 化智能防裁切下拉菜单：
 * - 渲染至 document.body（position: fixed; z-index: 120），彻底解决表格操作列 td { overflow: hidden } 裁切 31 处「更多 ∨」的 P0 Bug
 * - 自动检测底部空间，不足时智能向上翻转
 * - 支持 variant="link"（表格操作列默认）与 variant="button"（工具栏完整按钮热区）
 */
export function QqtDropdown({ label = '更多', items = [], disabled = false, variant = 'link', icon: Icon, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  const visibleItems = useMemo(() => (items || []).filter(Boolean), [items]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current || typeof window === 'undefined') return;
    const rect = btnRef.current.getBoundingClientRect();
    const estHeight = Math.min(320, visibleItems.length * 32 + 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < estHeight && rect.top > estHeight;
    const menuWidth = 148;
    let left = align === 'left' ? rect.left : rect.right - menuWidth;
    left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, left));
    const top = flipUp ? Math.max(8, rect.top - estHeight - 4) : rect.bottom + 4;
    setCoords({ top, left, minWidth: Math.max(126, rect.width), flipUp });
  }, [open, visibleItems.length, align]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onPointerDown = e => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = e => { if (e.key === 'Escape') setOpen(false); };
    const onScrollOrResize = () => setOpen(false);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  if (!visibleItems.length) {
    return variant === 'button'
      ? <QqtButton disabled>{label}</QqtButton>
      : <span className="text-[#bfbfbf] text-[12.5px]">{label}</span>;
  }

  const triggerClass = variant === 'button' ? 'qqt-btn' : 'qqt-link';

  return (
    <span className="inline-flex">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={e => {
          e.stopPropagation();
          setOpen(v => !v);
        }}
        className={triggerClass}
      >
        {Icon && <Icon size={14} aria-hidden="true" />}
        <span>{label}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>

      {open && coords && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="menu"
          style={{ position: 'fixed', top: coords.top, left: coords.left, minWidth: coords.minWidth, zIndex: 120 }}
          className="bg-white border border-[#e8e8e8] rounded-[3px] shadow-xl py-1 text-left max-h-[320px] overflow-y-auto"
          onClick={e => e.stopPropagation()}
        >
          {visibleItems.map(item => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              title={item.reason}
              onClick={e => {
                e.stopPropagation();
                setOpen(false);
                item.onClick?.();
              }}
              className={`w-full px-3 py-1.5 text-left text-[12.5px] border-0 bg-transparent block whitespace-nowrap ${
                item.disabled
                  ? 'text-[#bfbfbf]'
                  : item.danger
                  ? 'text-[#ff4d4f] hover:bg-[#fff1f0]'
                  : 'text-[#262626] hover:bg-[#e6f7ff] hover:text-[var(--qqt-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </span>
  );
}

export function QqtEmpty({ text = '暂无数据', subtext }) {
  return (
    <div className="py-12 px-4 flex flex-col items-center justify-center text-[#8c8c8c] gap-2 select-none">
      <div className="w-14 h-12 rounded bg-[#fafafa] border border-[#f0f0f0] grid place-items-center text-[#d9d9d9]">
        <Inbox size={28} strokeWidth={1.4} />
      </div>
      <span className="text-[13px]">{text}</span>
      {subtext && <small className="text-[12px] text-[#bfbfbf]">{subtext}</small>}
    </div>
  );
}

/**
 * 纯 SVG Data-URI 背景平铺水印：
 * 零文本节点进入 DOM，彻底避免污染无障碍树（修复 #13 P2-4）
 */
export function QqtWatermark({ text, enabled = true }) {
  const bgStyle = useMemo(() => {
    if (!enabled || !text) return null;
    const safe = String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="340" height="190"><text x="170" y="95" text-anchor="middle" fill="#000000" fill-opacity="0.055" font-size="13" font-family="-apple-system,PingFang SC,Microsoft YaHei,sans-serif" transform="rotate(-18 170 95)">${safe}</text></svg>`;
    return { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` };
  }, [text, enabled]);

  if (!enabled || !text || !bgStyle) return null;
  return <div className="qqt-watermark" aria-hidden="true" role="presentation" style={bgStyle} />;
}

export function QqtToast({ toast, onClear }) {
  const toastRef = useRef(null);
  const topDialog = useSyncExternalStore(subscribeTopDialog, getTopDialogSnapshot, () => null);

  useLayoutEffect(() => {
    const el = toastRef.current;
    if (!toast || !el || typeof el.showPopover !== 'function') return;
    try {
      if (el.matches?.(':popover-open')) el.hidePopover?.();
      el.showPopover();
    } catch {
      /* fallback to fixed positioning when popover API unavailable */
    }
    return () => {
      try {
        if (el.matches?.(':popover-open')) el.hidePopover?.();
      } catch {
        /* noop */
      }
    };
  }, [toast, topDialog]);

  if (!toast) return null;
  const isError = toast.tone === 'error';
  const isWarn = toast.tone === 'warn';
  const node = (
    <div
      ref={toastRef}
      popover="manual"
      role="status"
      aria-live="polite"
      className={`qqt-toast-popover flex items-center gap-2 px-4 py-2 rounded-[3px] shadow-xl border text-[13px] ${
        isError ? 'bg-[#fff2f0] border-[#ffccc7] text-[#cf1322]'
        : isWarn ? 'bg-[#fffbe6] border-[#ffe58f] text-[#d48806]'
        : 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]'
      }`}
    >
      {isError ? <CircleAlert size={15} className="shrink-0" /> : isWarn ? <Info size={15} className="shrink-0" /> : <CheckCircle2 size={15} className="shrink-0" />}
      <span>{toast.message}</span>
      <button type="button" aria-label="关闭提示" onClick={onClear} className="border-0 bg-transparent text-current opacity-65 hover:opacity-100 ml-1 p-0.5 inline-flex items-center">
        <X size={13} />
      </button>
    </div>
  );

  if (typeof document === 'undefined') return node;
  const target = topDialog && topDialog.isConnected && topDialog.open ? topDialog : document.body;
  return createPortal(node, target);
}
