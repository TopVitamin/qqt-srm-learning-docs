import { useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import { QqtButton, QqtDialog, QqtEmpty } from './Primitives';
import { QqtStatusBadge } from './StatusBadge';

/**
 * 全站统一操作日志 / 变更审计记录弹窗
 * 自动兼容 { action, detail, actor, time } 或 { type, content, user, createdDate } 字段格式
 */
export function QqtAuditLogModal({
  open,
  onClose,
  title = '单据操作日志与审计记录',
  docNo,
  logs = [],
  records,
}) {
  const [kw, setKw] = useState('');
  const source = Array.isArray(records) ? records : logs;

  const normalized = useMemo(() => {
    const list = (source || []).map((item, idx) => ({
      id: item.id || idx,
      action: item.action || item.actionType || item.type || item.changeType || '业务操作',
      detail: item.detail || item.content || item.opinion || item.remark || `${item.field || ''} ${item.oldVal || ''} → ${item.newVal || ''}`.trim() || '—',
      actor: item.actor || item.user || item.by || item.createdBy || '系统',
      time: item.time || item.createdDate || item.handleTime || '—',
    }));
    const needle = kw.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(r =>
      r.action.toLowerCase().includes(needle)
      || r.detail.toLowerCase().includes(needle)
      || r.actor.toLowerCase().includes(needle)
    );
  }, [source, kw]);

  if (!open) return null;

  return (
    <QqtDialog
      open={open}
      title={docNo ? `${title} · ${docNo}` : title}
      width={780}
      onClose={onClose}
      footer={<QqtButton tone="primary" onClick={onClose}>关 闭</QqtButton>}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1.5 text-[12px] text-[#595959]">
            <History size={14} className="text-[var(--qqt-primary)]" />
            <span>共 <strong className="text-[#262626]">{normalized.length}</strong> 条留痕记录</span>
          </div>
          <label className="relative inline-flex items-center">
            <Search size={13} className="absolute left-2.5 text-[#8c8c8c] pointer-events-none" />
            <input
              type="text"
              value={kw}
              onChange={e => setKw(e.target.value)}
              placeholder="检索操作类型、内容或操作人..."
              className="qqt-input pl-7 w-60 h-7 text-[12px]"
            />
          </label>
        </div>

        <div className="qqt-table-wrap max-h-[380px]">
          <table className="qqt-table">
            <thead>
              <tr>
                <th className="w-12 text-center">序号</th>
                <th className="w-32">操作类型</th>
                <th>操作内容与变更说明</th>
                <th className="w-36">操作人</th>
                <th className="w-40">操作时间</th>
              </tr>
            </thead>
            <tbody>
              {normalized.map((lg, idx) => (
                <tr key={lg.id}>
                  <td className="text-center">{idx + 1}</td>
                  <td><QqtStatusBadge value={lg.action} /></td>
                  <td className="!whitespace-normal !max-w-[360px] py-1.5 leading-snug">{lg.detail}</td>
                  <td>{lg.actor}</td>
                  <td className="font-mono text-[12px] text-[#595959]">{lg.time}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {normalized.length === 0 && <QqtEmpty text="暂无操作审计记录" />}
        </div>
      </div>
    </QqtDialog>
  );
}
