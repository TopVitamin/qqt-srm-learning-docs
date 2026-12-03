import { useEffect, useState } from 'react';
import { AlertTriangle, CircleHelp, Info } from 'lucide-react';
import { QqtButton, QqtDialog } from './Primitives';

/**
 * 统一企业级二次确认 / 原因输入弹窗
 * 支持：普通确认、危险态确认（作废/删除/驳回）、可选或必填原因输入框
 */
export function QqtConfirmDialog({
  open,
  title = '操作确认',
  message = '',
  description = '',
  tone = 'warning', // 'warning' | 'danger' | 'primary'
  confirmText = '确 定',
  cancelText = '取 消',
  requireReason = false,
  showReason = false,
  reasonLabel = '操作说明/原因',
  reasonPlaceholder = '请输入具体原因或说明...',
  defaultReason = '',
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState(defaultReason);
  const [reasonErr, setReasonErr] = useState('');

  useEffect(() => {
    if (open) {
      setReason(defaultReason || '');
      setReasonErr('');
    }
  }, [open, defaultReason]);

  if (!open) return null;

  const needInput = requireReason || showReason;
  const Icon = tone === 'danger' ? AlertTriangle : tone === 'primary' ? Info : CircleHelp;
  const iconColor = tone === 'danger' ? 'text-[#ff4d4f]' : tone === 'primary' ? 'text-[#1890ff]' : 'text-[#faad14]';

  return (
    <QqtDialog
      open={open}
      title={title}
      width={480}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>{cancelText}</QqtButton>
          <QqtButton
            tone={tone === 'danger' ? 'danger' : 'primary'}
            onClick={() => {
              if (requireReason && !reason.trim()) {
                setReasonErr(`请填写${reasonLabel}`);
                return;
              }
              setReasonErr('');
              onConfirm?.(reason.trim());
              onClose?.();
            }}
          >
            {confirmText}
          </QqtButton>
        </>
      }
    >
      <div className="space-y-3 py-1">
        <div className="flex items-start gap-3">
          <Icon size={22} className={`${iconColor} shrink-0 mt-0.5`} />
          <div className="space-y-1 text-[13px] min-w-0">
            {message && <div className="font-semibold text-[#262626] leading-snug">{message}</div>}
            {description && <p className="text-[#595959] text-[12.5px] m-0 leading-relaxed">{description}</p>}
          </div>
        </div>
        {needInput && (
          <div className="pt-1">
            <label className="block text-[12.5px] text-[#595959] mb-1">
              {requireReason && <em className="qqt-req-star">*</em>}
              {reasonLabel}：
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={e => {
                setReason(e.target.value);
                if (reasonErr && e.target.value.trim()) setReasonErr('');
              }}
              placeholder={reasonPlaceholder}
              className={`qqt-input w-full ${reasonErr ? '!border-[#ff4d4f]' : ''}`}
            />
            {reasonErr && <div className="qqt-form-error">{reasonErr}</div>}
          </div>
        )}
      </div>
    </QqtDialog>
  );
}
