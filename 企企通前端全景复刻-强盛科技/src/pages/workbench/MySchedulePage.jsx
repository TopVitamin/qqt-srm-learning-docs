import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, Plus, Trash2 } from 'lucide-react';
import { QqtButton, QqtDialog, QqtSelect } from '../../components/Primitives';
import { TODAY, useSrmStore } from '../../store/srmStore';

const EVENT_TONES = {
  招标开标: 'bg-[#fff7e6] text-[#d46b08] border-[#ffd591]',
  询价截标: 'bg-[#e6f7ff] text-[#0958d9] border-[#91d5ff]',
  供应商准入: 'bg-[#f6ffed] text-[#389e0d] border-[#b7eb8f]',
  质量协同: 'bg-[#fff1f0] text-[#cf1322] border-[#ffa39e]',
  财务对账: 'bg-[#f9f0ff] text-[#531dab] border-[#d3adf7]',
};

export function MySchedulePage({ ctx }) {
  const { state, commit } = useSrmStore();
  const [year, setYear] = useState('2026');
  const [month, setMonth] = useState('12');
  const [editModal, setEditModal] = useState(null);
  const [titleError, setTitleError] = useState(''); // { id?, date, time, title, type }

  const cells = useMemo(() => {
    const y = Number(year);
    const m = Number(month) - 1;
    const first = new Date(y, m, 1);
    const startOffset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const prevDays = new Date(y, m, 0).getDate();
    const arr = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      arr.push({ day: prevDays - i, current: false, dateStr: '' });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      arr.push({ day: d, current: true, dateStr });
    }
    while (arr.length < 42) {
      arr.push({ day: arr.length - startOffset - daysInMonth + 1, current: false, dateStr: '' });
    }
    return arr;
  }, [year, month]);

  const handleSave = () => {
    if (!editModal) return;
    if (!editModal.title?.trim()) {
      setTitleError('请输入日程标题');
      ctx.notify('请填写日程标题后再保存', 'error');
      return;
    }
    setTitleError('');
    commit(prev => {
      if (editModal.id) {
        const target = prev.schedules.find(s => s.id === editModal.id);
        if (target) {
          target.date = editModal.date;
          target.time = editModal.time;
          target.title = editModal.title.trim();
          target.type = editModal.type;
        }
      } else {
        prev.schedules.push({
          id: `SCH-${Date.now()}`,
          date: editModal.date,
          time: editModal.time,
          title: editModal.title.trim(),
          type: editModal.type,
        });
      }
      return prev;
    });
    ctx.notify(editModal.id ? '日程事项已更新' : '日程事项已添加');
    setEditModal(null);
  };

  const handleDelete = () => {
    if (!editModal?.id) return;
    commit(prev => {
      prev.schedules = prev.schedules.filter(s => s.id !== editModal.id);
      return prev;
    });
    ctx.notify('日程事项已删除');
    setEditModal(null);
  };

  return (
    <div className="qqt-card p-4">
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#e8e8e8] flex-wrap gap-2">
        <div className="flex items-center gap-2 font-semibold text-[14px]">
          <CalendarIcon size={16} className="text-[var(--qqt-primary)]" />
          <span>我的日程（采供截标、审厂与对账日历）</span>
        </div>
        <div className="flex items-center gap-2">
          <QqtButton
            tone="primary"
            icon={Plus}
            onClick={() => { setTitleError(''); setEditModal({ date: TODAY, time: '10:00', title: '', type: '采购协同' }); }}
          >
            新增日程
          </QqtButton>
          <QqtSelect ariaLabel="选择年份" value={year} onChange={setYear} options={['2025', '2026', '2027'].map(y => ({ value: y, label: `${y}年` }))} className="w-24" />
          <QqtSelect ariaLabel="选择月份" value={month} onChange={setMonth} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}月` }))} className="w-20" />
        </div>
      </div>

      <div className="grid grid-cols-7 border-t border-l border-[#e8e8e8]">
        {['一', '二', '三', '四', '五', '六', '日'].map(w => (
          <div key={w} className="h-9 bg-[#fafafa] border-r border-b border-[#e8e8e8] flex items-center justify-end pr-3 font-semibold text-[#595959]">
            {w}
          </div>
        ))}
        {cells.map((cell, idx) => {
          const isToday = cell.dateStr === TODAY;
          const items = cell.dateStr ? state.schedules.filter(s => s.date === cell.dateStr) : [];
          return (
            <div
              key={idx}
              onClick={() => { if (cell.current) { setTitleError(''); setEditModal({ date: cell.dateStr, time: '10:00', title: '', type: '采购协同' }); } }}
              className={`min-h-[96px] p-1.5 border-r border-b border-[#e8e8e8] transition-colors ${
                !cell.current ? 'bg-[#fafafa] text-[#bfbfbf]'
                : isToday ? 'bg-[#e6f7ff]/60 border-t-2 border-t-[var(--qqt-primary)] cursor-pointer'
                : 'bg-white hover:bg-[#f5f9ff] cursor-pointer'
              }`}
            >
              <div className={`text-right text-[12px] mb-1 ${isToday ? 'font-bold text-[var(--qqt-primary)]' : ''}`}>
                {cell.day}
              </div>
              <div className="space-y-1">
                {items.map(ev => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={e => { e.stopPropagation(); setTitleError(''); setEditModal({ ...ev }); }}
                    className={`w-full text-left px-1.5 py-0.5 rounded-[2px] border text-[11px] truncate block ${
                      EVENT_TONES[ev.type] || 'bg-[#e6f7ff] text-[#0958d9] border-[#91d5ff]'
                    }`}
                    title={`${ev.time} [${ev.type}] ${ev.title}`}
                  >
                    {ev.time} {ev.title}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {editModal && (
        <QqtDialog
          open
          title={`${editModal.id ? '编辑日程事项' : '新增日程事项'} · ${editModal.date}`}
          width={520}
          onClose={() => { setTitleError(''); setEditModal(null); }}
          footer={
            <div className="w-full flex items-center justify-between">
              <div>
                {editModal.id && (
                  <QqtButton tone="danger" icon={Trash2} onClick={handleDelete}>删除日程</QqtButton>
                )}
              </div>
              <div className="flex items-center gap-2">
                <QqtButton onClick={() => { setTitleError(''); setEditModal(null); }}>取消</QqtButton>
                <QqtButton tone="primary" onClick={handleSave}>保存</QqtButton>
              </div>
            </div>
          }
        >
          <div className="space-y-3">
            <label className="block">
              <span className="block mb-1 text-[#595959]">日期与时间：</span>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={editModal.date} onChange={e => setEditModal(f => ({ ...f, date: e.target.value }))} className="qqt-input w-full" />
                <input type="time" value={editModal.time} onChange={e => setEditModal(f => ({ ...f, time: e.target.value }))} className="qqt-input w-full" />
              </div>
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">事项类型：</span>
              <QqtSelect
                value={editModal.type}
                onChange={v => setEditModal(f => ({ ...f, type: v }))}
                options={['招标开标', '询价截标', '供应商准入', '质量协同', '财务对账', '采购协同']}
                className="w-full"
              />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>日程标题：</span>
              <input
                type="text"
                value={editModal.title}
                onChange={e => {
                  if (titleError) setTitleError('');
                  setEditModal(f => ({ ...f, title: e.target.value }));
                }}
                placeholder="例如：140W快充PCBA试产评审会"
                className={`qqt-input w-full ${titleError ? '!border-[#ff4d4f]' : ''}`}
              />
              {titleError && <div className="qqt-form-error">{titleError}</div>}
            </label>
          </div>
        </QqtDialog>
      )}
    </div>
  );
}
