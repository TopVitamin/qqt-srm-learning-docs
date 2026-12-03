import { useMemo, useState } from 'react';
import {
  Bell, Bot, Check, CircleHelp, Clock3, FileImage, Folder, Headphones, Info, Megaphone,
  MessageSquare, Mic, Paperclip, Plus, Search, Send, Smile, Sparkles, Users, Video,
  Volume2, VolumeX, X,
} from 'lucide-react';
import { QqtButton, QqtDialog, QqtDrawer, QqtSelect, QqtSwitch } from './Primitives';
import { QqtStatusBadge } from './StatusBadge';

export const OFFICIAL_12_THEMES = [
  { name: '薄暮红', hex: '#F52127' },
  { name: '火山橙', hex: '#FD531C' },
  { name: '日暮黄', hex: '#FBB00A' },
  { name: '明青', hex: '#0FC6C2' },
  { name: '极光绿', hex: '#57C31A' },
  { name: '拂晓蓝(默认)', hex: '#1890FF' },
  { name: '极客蓝', hex: '#2A54EE' },
  { name: '酱紫', hex: '#712ED6' },
  { name: '浅商务蓝', hex: '#428FF9' },
  { name: '黛蓝灰', hex: '#588D99' },
  { name: '灰暮紫', hex: '#695996' },
  { name: '砖红色', hex: '#BC5A5B' },
];

export function ThemeDrawer({ open, onClose, prefs, onUpdatePrefs, role = 'buyer' }) {
  const effectiveStyle = prefs.siderStyle === 'auto' ? (role === 'buyer' ? 'light' : 'dark') : prefs.siderStyle;

  return (
    <QqtDrawer open={open} title="整体风格设置" width={316} onClose={onClose}>
      <div className="space-y-6 text-[13px]">
        <section>
          <div className="flex items-center justify-between mb-2.5">
            <span className="font-semibold">整体风格设置</span>
            <span className="text-[11px] text-[#8c8c8c]">
              {prefs.siderStyle === 'auto' ? '随采供端自动' : prefs.siderStyle === 'dark' ? '固定暗色' : '固定亮色'}
            </span>
          </div>
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              title="暗色菜单风格"
              onClick={() => onUpdatePrefs({ siderStyle: 'dark' })}
              className={`relative w-14 h-11 rounded border overflow-hidden bg-[#f0f2f5] p-0 ${
                effectiveStyle === 'dark' && prefs.siderStyle !== 'auto' ? 'border-[var(--qqt-primary)] ring-2 ring-[var(--qqt-primary)]/20' : 'border-[#d9d9d9]'
              }`}
            >
              <span className="absolute inset-y-0 left-0 w-4 bg-[#363a3d]" />
              <span className="absolute top-0 left-4 right-0 h-2.5 bg-white" />
              {effectiveStyle === 'dark' && <Check size={14} className="absolute right-1.5 bottom-1.5 text-[var(--qqt-primary)]" />}
            </button>

            <button
              type="button"
              title="亮色菜单风格"
              onClick={() => onUpdatePrefs({ siderStyle: 'light' })}
              className={`relative w-14 h-11 rounded border overflow-hidden bg-[#f0f2f5] p-0 ${
                effectiveStyle === 'light' && prefs.siderStyle !== 'auto' ? 'border-[var(--qqt-primary)] ring-2 ring-[var(--qqt-primary)]/20' : 'border-[#d9d9d9]'
              }`}
            >
              <span className="absolute inset-y-0 left-0 w-4 bg-white border-r border-[#e8e8e8]" />
              <span className="absolute top-0 inset-x-0 h-2.5 bg-[var(--qqt-primary)]" />
              {effectiveStyle === 'light' && <Check size={14} className="absolute right-1.5 bottom-1.5 text-[var(--qqt-primary)]" />}
            </button>

            <button
              type="button"
              title="跟随采供端自动切换（采购亮色 / 供方深色）"
              onClick={() => onUpdatePrefs({ siderStyle: 'auto' })}
              className={`relative px-2.5 h-11 rounded border text-[11.5px] font-medium flex flex-col items-center justify-center ${
                prefs.siderStyle === 'auto'
                  ? 'border-[var(--qqt-primary)] bg-[#e6f7ff] text-[var(--qqt-primary)]'
                  : 'border-[#d9d9d9] bg-white text-[#595959] hover:border-[var(--qqt-primary)]'
              }`}
            >
              <span>双端自动</span>
              <span className="text-[10px] opacity-80">{prefs.siderStyle === 'auto' ? '已启用' : '推荐'}</span>
            </button>
          </div>
        </section>

        <section>
          <div className="font-semibold mb-2.5">主题色</div>
          <div className="grid grid-cols-6 gap-2">
            {OFFICIAL_12_THEMES.map(swatch => {
              const active = prefs.primaryColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.name}
                  aria-label={swatch.name}
                  onClick={() => onUpdatePrefs({ primaryColor: swatch.hex })}
                  style={{ background: swatch.hex }}
                  className="w-7 h-7 rounded-[3px] border-0 grid place-items-center text-white shadow-xs"
                >
                  {active && <Check size={14} strokeWidth={3} />}
                </button>
              );
            })}
          </div>
        </section>

        <section className="pt-2 border-t border-[#f0f0f0]">
          <div className="font-semibold mb-2.5">导航模式</div>
          <div className="flex items-center gap-4 mb-4">
            <button
              type="button"
              title="侧边栏导航"
              onClick={() => onUpdatePrefs({ navMode: 'side' })}
              className={`relative w-14 h-11 rounded border overflow-hidden bg-[#f0f2f5] p-0 ${
                prefs.navMode !== 'top' ? 'border-[var(--qqt-primary)] ring-2 ring-[var(--qqt-primary)]/20' : 'border-[#d9d9d9]'
              }`}
            >
              <span className="absolute inset-y-0 left-0 w-4 bg-[#001529]" />
              {prefs.navMode !== 'top' && <Check size={15} className="absolute right-1.5 bottom-1.5 text-[var(--qqt-primary)]" />}
            </button>
            <button
              type="button"
              title="顶部栏导航"
              onClick={() => onUpdatePrefs({ navMode: 'top' })}
              className={`relative w-14 h-11 rounded border overflow-hidden bg-[#f0f2f5] p-0 ${
                prefs.navMode === 'top' ? 'border-[var(--qqt-primary)] ring-2 ring-[var(--qqt-primary)]/20' : 'border-[#d9d9d9]'
              }`}
            >
              <span className="absolute top-0 inset-x-0 h-3 bg-[#001529]" />
              {prefs.navMode === 'top' && <Check size={15} className="absolute right-1.5 bottom-1.5 text-[var(--qqt-primary)]" />}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[#595959]">内容区域宽度</span>
            <QqtSelect
              ariaLabel="内容区域宽度"
              value={prefs.contentWidth || 'fluid'}
              onChange={v => onUpdatePrefs({ contentWidth: v })}
              options={[
                { value: 'fixed', label: '固定' },
                { value: 'fluid', label: '流式' },
              ]}
              className="w-24"
            />
          </div>
        </section>

        <section className="pt-2 border-t border-[#f0f0f0] space-y-3.5">
          <div className="font-semibold">其他设置</div>
          <div className="flex items-center justify-between">
            <span className="text-[#595959]">色弱模式</span>
            <QqtSwitch label="色弱模式" checked={prefs.colorWeak} onChange={v => onUpdatePrefs({ colorWeak: v })} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#595959]">多页签模式</span>
            <QqtSwitch label="多页签模式" checked={prefs.multiTab !== false} onChange={v => onUpdatePrefs({ multiTab: v })} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#595959]">展开第一个层级菜单</span>
            <QqtSwitch label="展开第一个层级菜单" checked={Boolean(prefs.autoExpandFirst)} onChange={v => onUpdatePrefs({ autoExpandFirst: v })} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#595959]">防泄密水印</span>
            <QqtSwitch label="防泄密水印" checked={prefs.watermark !== false} onChange={v => onUpdatePrefs({ watermark: v })} />
          </div>
        </section>
      </div>
    </QqtDrawer>
  );
}

const QUICK_EMOJIS = ['👍', '👌', '✅', '🙏', '📦', '📄', '⚡', '🔔'];

export function LayImWidget({
  openPanel,
  onClosePanel,
  activeChat,
  onOpenChat,
  onCloseChat,
  currentUserLabel,
  contacts = [],
  groups = [],
  onSendMessage,
  onCreateGroup,
}) {
  const [tab, setTab] = useState('friends');
  const [draft, setDraft] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [historyKw, setHistoryKw] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [contactKw, setContactKw] = useState('');
  const [muted, setMuted] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const filteredContacts = useMemo(() => {
    const q = contactKw.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(c => c.company.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q));
  }, [contacts, contactKw]);

  const filteredGroups = useMemo(() => {
    const q = contactKw.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(g => g.name.toLowerCase().includes(q) || (g.bizNo || '').toLowerCase().includes(q));
  }, [groups, contactKw]);

  const sessionList = useMemo(() => {
    const list = [...groups, ...contacts.slice(0, 4)];
    if (activeChat && !list.some(item => item.id === activeChat.id)) {
      return [activeChat, ...list];
    }
    return list;
  }, [groups, contacts, activeChat]);

  const historyMessages = useMemo(() => {
    const msgs = activeChat?.messages || [];
    const q = historyKw.trim().toLowerCase();
    if (!q) return msgs;
    return msgs.filter(m => m.text.toLowerCase().includes(q) || m.sender.toLowerCase().includes(q));
  }, [activeChat, historyKw]);

  const sendNow = () => {
    if (!draft.trim() || !activeChat) return;
    onSendMessage?.(activeChat.id, draft.trim(), activeChat);
    setDraft('');
    setShowEmoji(false);
  };

  const insertSnippet = text => {
    setDraft(old => (old ? `${old} ${text}` : text));
    setShowEmoji(false);
  };

  return (
    <>
      {openPanel && (
        <div className="fixed right-3 top-14 w-[280px] h-[520px] bg-white rounded-[6px] shadow-2xl border border-[#d9d9d9] z-50 flex flex-col overflow-hidden">
          <div className="bg-gradient-to-r from-[#2f80ed] to-[#4696ff] text-white p-3.5 relative">
            <button type="button" aria-label="关闭IM面板" onClick={onClosePanel} className="absolute right-2.5 top-2.5 border-0 bg-transparent text-white/80 hover:text-white">
              <X size={15} />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-full bg-white/25 border border-white/60 grid place-items-center font-bold text-[15px]">
                强盛
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-[13.5px] truncate">强盛SRM协同通</div>
                <div className="text-[11px] text-white/85 truncate">{currentUserLabel}</div>
              </div>
            </div>
            <div className="mt-3 bg-white text-[#595959] rounded-[4px] h-8 grid grid-cols-3 items-center text-center shadow-sm">
              <button type="button" aria-label="联系人" onClick={() => setTab('friends')} className={`h-full grid place-items-center border-0 bg-transparent ${tab === 'friends' ? 'text-[var(--qqt-primary)]' : ''}`}>
                <Users size={15} />
              </button>
              <button type="button" aria-label="单据群组" onClick={() => setTab('groups')} className={`h-full grid place-items-center border-0 bg-transparent ${tab === 'groups' ? 'text-[var(--qqt-primary)]' : ''}`}>
                <MessageSquare size={15} />
              </button>
              <button type="button" aria-label="历史会话" onClick={() => setTab('recent')} className={`h-full grid place-items-center border-0 bg-transparent ${tab === 'recent' ? 'text-[var(--qqt-primary)]' : ''}`}>
                <Clock3 size={15} />
              </button>
            </div>
          </div>

          {searchOpen && (
            <div className="p-2 border-b border-[#f0f0f0] bg-[#fafafa]">
              <input
                type="text"
                value={contactKw}
                onChange={e => setContactKw(e.target.value)}
                placeholder="搜索联系人、公司名或单据号..."
                className="qqt-input w-full h-7 text-[12px]"
              />
            </div>
          )}

          {showInfo && (
            <div className="px-3 py-2 bg-[#e6f7ff] border-b border-[#91d5ff] text-[11.5px] text-[#0958d9] flex items-center justify-between">
              <span>SRM 协同消息自动留档至 IM 消息记录</span>
              <button type="button" onClick={() => setShowInfo(false)} className="border-0 bg-transparent text-current p-0"><X size={12} /></button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-2 text-[12.5px]">
            {tab === 'friends' && (
              <div>
                <div className="px-2 py-1 text-[#8c8c8c] text-[12px]">▾ 协同供应商联系人 ({filteredContacts.length})</div>
                {filteredContacts.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenChat(c)}
                    className="w-full flex items-center gap-2.5 p-2 rounded hover:bg-[#f0f7ff] border-0 bg-transparent text-left"
                  >
                    <span className="w-8 h-8 rounded-full bg-[#e6f7ff] text-[#1890ff] font-semibold grid place-items-center shrink-0">
                      {c.name.slice(0, 1)}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate font-medium text-[#262626]">{c.company}</span>
                      <span className="block truncate text-[11px] text-[#8c8c8c]">{c.code}</span>
                    </span>
                    <span className="text-[11px] text-[#52c41a]">在线</span>
                  </button>
                ))}
              </div>
            )}
            {tab === 'groups' && (
              <div>
                <div className="px-2 py-1 text-[#8c8c8c] text-[12px]">▾ 单据协同群聊 ({filteredGroups.length})</div>
                {filteredGroups.map(g => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onOpenChat(g)}
                    className="w-full flex items-center gap-2.5 p-2 rounded hover:bg-[#f0f7ff] border-0 bg-transparent text-left"
                  >
                    <span className="w-8 h-8 rounded bg-[#fff7e6] text-[#fa8c16] font-semibold grid place-items-center shrink-0 text-[11px]">
                      群聊
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate font-medium text-[#262626]">{g.name}</span>
                      <span className="block truncate text-[11px] text-[#8c8c8c]">{g.bizNo} · {g.lastMsg}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {tab === 'recent' && (
              <div className="space-y-1">
                {sessionList.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenChat(item)}
                    className="w-full flex items-center gap-2 p-2 rounded hover:bg-[#f0f7ff] border-0 bg-transparent text-left"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#e6f7ff] text-[#1890ff] grid place-items-center text-[11px] font-bold shrink-0">会话</span>
                    <span className="flex-1 truncate">{item.name || item.company}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="h-9 border-t border-[#e8e8e8] bg-[#fafafa] grid grid-cols-4 place-items-center text-[#595959]">
            <button
              type="button"
              title="搜索联系人或单据群"
              onClick={() => setSearchOpen(v => !v)}
              className={`w-full h-full grid place-items-center border-0 bg-transparent hover:text-[var(--qqt-primary)] ${searchOpen ? 'text-[var(--qqt-primary)]' : ''}`}
            >
              <Search size={14} />
            </button>
            <button
              type="button"
              title={muted ? '开启消息提示音' : '静音消息提示音'}
              onClick={() => setMuted(v => !v)}
              className={`w-full h-full grid place-items-center border-0 bg-transparent hover:text-[var(--qqt-primary)] ${muted ? 'text-[#ff4d4f]' : ''}`}
            >
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button
              type="button"
              title="发起新业务协同群"
              onClick={() => {
                setTab('groups');
                onCreateGroup?.();
              }}
              className="w-full h-full grid place-items-center border-0 bg-transparent hover:text-[var(--qqt-primary)]"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              title="关于强盛SRM协同通"
              onClick={() => setShowInfo(v => !v)}
              className={`w-full h-full grid place-items-center border-0 bg-transparent hover:text-[var(--qqt-primary)] ${showInfo ? 'text-[var(--qqt-primary)]' : ''}`}
            >
              <Info size={14} />
            </button>
          </div>
        </div>
      )}

      {activeChat && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(780px,95vw)] h-[490px] rounded-[8px] shadow-2xl z-[60] flex overflow-hidden border border-[#2f80ed]">
          <div className="w-[200px] bg-[#2a7de1] text-white flex flex-col shrink-0">
            <div className="p-3.5 flex items-center gap-2 font-bold text-[14.5px] border-b border-white/15">
              <MessageSquare size={17} />
              <span>强盛 SRM IM</span>
            </div>
            <div className="p-2 space-y-1 overflow-y-auto flex-1">
              {sessionList.map(sess => {
                const isCur = sess.id === activeChat.id;
                return (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => onOpenChat(sess)}
                    className={`w-full text-left rounded p-2 text-[12px] border-0 transition-colors ${
                      isCur ? 'bg-white/25 text-white' : 'bg-transparent text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <div className="font-semibold truncate">{sess.company || sess.name}</div>
                    <div className="text-[10.5px] text-white/75 truncate">{sess.code || sess.bizNo || '实时协同'}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 bg-white flex flex-col min-w-0 relative">
            <div className="h-12 px-4 border-b border-[#e8e8e8] flex items-center justify-between">
              <div className="min-w-0">
                <div className="font-semibold text-[13.5px] truncate">{activeChat.company || activeChat.name}</div>
                <div className="text-[11px] text-[#8c8c8c] truncate">
                  {activeChat.code || (activeChat.bizNo ? `关联单据：${activeChat.bizNo}` : '实时采供协同会话')}
                </div>
              </div>
              <button type="button" aria-label="关闭聊天窗口" onClick={onCloseChat} className="border-0 bg-transparent text-[#8c8c8c] hover:text-[#262626]">
                <X size={17} />
              </button>
            </div>

            <div className="flex-1 bg-[#f5f7fa] p-3.5 overflow-y-auto space-y-3">
              {(activeChat.messages || []).map((msg, i) => (
                <div key={i} className={`flex flex-col ${msg.self ? 'items-end' : 'items-start'}`}>
                  <span className="text-[11px] text-[#8c8c8c] mb-1">{msg.sender} · {msg.time}</span>
                  <div className={`max-w-[75%] px-3 py-2 rounded-[6px] text-[12.5px] ${
                    msg.self ? 'bg-[#1890ff] text-white' : 'bg-white border border-[#e8e8e8] text-[#262626]'
                  }`}>
                    {msg.text}
                  </div>
                </div>
              ))}
            </div>

            {showEmoji && (
              <div className="px-3 py-2 bg-white border-t border-[#e8e8e8] flex items-center gap-2">
                {QUICK_EMOJIS.map(em => (
                  <button key={em} type="button" onClick={() => insertSnippet(em)} className="border-0 bg-transparent hover:bg-[#f0f7ff] rounded px-1.5 py-0.5 text-[15px]">
                    {em}
                  </button>
                ))}
              </div>
            )}

            <div className="h-9 px-3 border-t border-[#e8e8e8] flex items-center justify-between text-[#595959]">
              <div className="flex items-center gap-1.5">
                <button type="button" title="插入表情" onClick={() => setShowEmoji(v => !v)} className="border-0 bg-transparent p-1 rounded hover:bg-[#f0f7ff] hover:text-[var(--qqt-primary)]"><Smile size={15} /></button>
                <button type="button" title="发送质检/现场图片说明" onClick={() => insertSnippet('[图片：来料批次外观与箱唛照片.jpg]')} className="border-0 bg-transparent p-1 rounded hover:bg-[#f0f7ff] hover:text-[var(--qqt-primary)]"><FileImage size={15} /></button>
                <button type="button" title="发送关联单据文件" onClick={() => insertSnippet(`[文件：${activeChat.bizNo || '业务单据'}_确认函.pdf]`)} className="border-0 bg-transparent p-1 rounded hover:bg-[#f0f7ff] hover:text-[var(--qqt-primary)]"><Folder size={15} /></button>
                <button type="button" title="插入交期催办常用语" onClick={() => insertSnippet('请确认本批次交期与预计发运ASN运单号，谢谢！')} className="border-0 bg-transparent p-1 rounded hover:bg-[#f0f7ff] hover:text-[var(--qqt-primary)]"><Mic size={15} /></button>
                <button type="button" title="预约视频审厂连线" onClick={() => insertSnippet('[邀请：强盛SRM视频审厂/品质连线会议]')} className="border-0 bg-transparent p-1 rounded hover:bg-[#f0f7ff] hover:text-[var(--qqt-primary)]"><Video size={15} /></button>
                <button type="button" title="引用当前单号" onClick={() => insertSnippet(activeChat.bizNo ? `【单据号 ${activeChat.bizNo}】` : '【单据协同】')} className="border-0 bg-transparent p-1 rounded hover:bg-[#f0f7ff] hover:text-[var(--qqt-primary)]"><Paperclip size={15} /></button>
              </div>
              <button type="button" onClick={() => setShowHistory(v => !v)} className="qqt-link text-[12px]">
                <Clock3 size={13} /> 聊天记录 ({(activeChat.messages || []).length})
              </button>
            </div>

            <div className="p-2.5 flex flex-col gap-2">
              <textarea
                rows={2}
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendNow(); } }}
                placeholder="输入协同沟通内容，按 Enter 发送（自动归档至 IM 消息记录）..."
                className="w-full border-0 outline-0 resize-none text-[13px] px-1"
              />
              <div className="flex justify-end">
                <QqtButton tone="primary" icon={Send} onClick={sendNow}>发 送</QqtButton>
              </div>
            </div>
          </div>

          {showHistory && (
            <div className="w-[230px] border-l border-[#e8e8e8] bg-[#fafafa] p-3 text-[12px] flex flex-col">
              <div className="font-semibold mb-2">归档聊天记录</div>
              <input
                type="text"
                value={historyKw}
                onChange={e => setHistoryKw(e.target.value)}
                placeholder="搜索历史消息..."
                className="qqt-input w-full h-7 text-[11.5px] mb-2"
              />
              <div className="flex-1 overflow-y-auto space-y-2">
                {historyMessages.map((m, idx) => (
                  <div key={idx} className="p-2 bg-white border border-[#f0f0f0] rounded">
                    <div className="text-[10.5px] text-[#8c8c8c]">{m.sender} · {m.time}</div>
                    <div className="text-[#262626] mt-0.5 leading-snug">{m.text}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function SmartServiceModal({ open, onClose }) {
  const [human, setHuman] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [input, setInput] = useState('');
  const [msgs, setMsgs] = useState([
    { from: 'bot', time: '10:00:01', text: '您好！我是强盛科技SRM智能客服 lsw。您可以咨询：供应商资质准入、阶梯报价录入、送货条码打印、库存对账票扣规则等问题。' },
  ]);

  if (!open) return null;

  const ask = () => {
    const q = input.trim();
    if (!q) return;
    const reply = q.includes('对账') || q.includes('票扣')
      ? '库存对账勾稽公式：结算金额 = 收货含税总额 + 附加费用 - 票扣金额；应付金额 = 结算金额 - 账扣金额 - 预付核销。'
      : q.includes('发货') || q.includes('送货')
      ? '请确认订单行「送货安排」类型：送货通知行需先确认TZ通知单后建DN发货单；交货计划行可在供应商交货计划页直接勾选建发货单。'
      : '已记录您的问题，您可在「公共服务 → 工单管理」提交支持工单，或点击上方「转人工客服」由供应链IT专员协助。';
    setMsgs(prev => [
      ...prev,
      { from: 'me', time: new Date().toTimeString().slice(0, 8), text: q },
      { from: 'bot', time: new Date().toTimeString().slice(0, 8), text: reply },
    ]);
    setInput('');
  };

  return (
    <QqtDialog open={open} title={`智能客服 · ${human ? '供应链人工专员' : 'lsw'}`} width={historyOpen ? 760 : 540} onClose={onClose}>
      <div className="flex gap-3 h-[370px]">
        <div className="flex-1 flex flex-col border border-[#e8e8e8] rounded overflow-hidden">
          <div className="px-3 py-2 bg-[#f0f7ff] border-b border-[#e8e8e8] flex items-center justify-between">
            <span className="inline-flex items-center gap-2 font-medium text-[12.5px]">
              <Bot size={16} className="text-[#1890ff]" />
              {human ? '人工坐席（工号8012）在线' : '智能助手 lsw 服务中'}
            </span>
            <div className="flex items-center gap-2">
              <QqtButton tone="success" onClick={() => setHuman(v => !v)}>
                <Headphones size={13} /> {human ? '转智能客服' : '转人工客服'}
              </QqtButton>
              <button type="button" onClick={() => setHistoryOpen(v => !v)} className="qqt-link text-[12px]">聊天记录</button>
            </div>
          </div>
          <div className="flex-1 p-3 overflow-y-auto space-y-2.5 bg-[#fafafa]">
            {msgs.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.from === 'me' ? 'items-end' : 'items-start'}`}>
                <span className="text-[10.5px] text-[#8c8c8c]">{m.time}</span>
                <div className={`px-3 py-1.5 rounded max-w-[82%] text-[12.5px] ${
                  m.from === 'me' ? 'bg-[#52c41a] text-white' : 'bg-white border border-[#e8e8e8]'
                }`}>
                  {m.text}
                </div>
              </div>
            ))}
          </div>
          <div className="p-2 bg-white border-t border-[#e8e8e8] flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') ask(); }}
              placeholder="输入业务咨询关键字（如：对账、送货、准入）..."
              className="qqt-input flex-1"
            />
            <QqtButton tone="success" onClick={ask}>发送</QqtButton>
          </div>
        </div>
        {historyOpen && (
          <div className="w-[210px] border border-[#e8e8e8] rounded p-3 bg-[#fafafa] text-[12px] overflow-y-auto">
            <div className="font-semibold pb-2 border-b border-[#e8e8e8] mb-2">与 lsw 的聊天记录</div>
            <div className="space-y-1.5">
              {msgs.map((m, i) => (
                <div key={i} className="text-[11px] text-[#595959] border-b border-[#f0f0f0] pb-1">
                  <span className="font-mono text-[#8c8c8c]">{m.time}</span> {m.text.slice(0, 34)}...
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </QqtDialog>
  );
}

const SELLER_APPS = [
  { name: '发布商品', desc: '维护3C标品SKU、规格与阶梯目录价', count: '128 个在架SKU' },
  { name: '商品管理', desc: '管理强盛集团协议目录上下架状态', count: '14 条待审核' },
  { name: '商品分组', desc: '按GaN芯片/电芯/线材/包材分类展示', count: '8 个品类组' },
  { name: '目录化上架', desc: '一键同步至强盛内采商城员工自助下单', count: '已同步 96 项' },
  { name: '电子画册', desc: '发布年度新品3C器件选型手册PDF', count: '3 册在线' },
  { name: '询盘商机池', desc: '实时承接平台公开招标与现货寻源商机', count: '6 条新商机' },
  { name: '公开标讯', desc: '订阅强盛科技及生态企业公开招标公告', count: '2 条进行中' },
  { name: '我的客户', desc: '查看已绑定协同采购方ELS租户关系', count: '3 家绑定企业' },
  { name: '企业认证', desc: '管理ISO9001/IATF16949/RoHS在线档案', count: '核验通过' },
  { name: '店铺装修', desc: '定制企业门户Banner与核心产能实景', count: '已发布 V2' },
];

export function SsoPortalModal({ portal, onClose, notices = [], onSelectNotice, onNotify }) {
  const [inviteCode, setInviteCode] = useState('QST2026VIP');
  const [joined, setJoined] = useState(false);
  const [ssoEntered, setSsoEntered] = useState(false);
  const [activeSellerApp, setActiveSellerApp] = useState(SELLER_APPS[0]);

  if (!portal) return null;

  if (portal.type === 'mall_sso' || portal.type === 'finance_sso') {
    const isMall = portal.type === 'mall_sso';
    return (
      <QqtDialog
        open
        title={isMall ? '强盛内采商城 (SSO 单点登录)' : '供应链金融保理云 (SSO 单点登录)'}
        width={ssoEntered ? 720 : 450}
        onClose={() => { setSsoEntered(false); onClose?.(); }}
        footer={
          ssoEntered ? (
            <QqtButton tone="primary" onClick={() => { setSsoEntered(false); onClose?.(); }}>返回 SRM 工作台</QqtButton>
          ) : (
            <>
              <QqtButton onClick={onClose}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  setSsoEntered(true);
                  onNotify?.(isMall ? '已通过 JWT SSO 鉴权进入强盛内采商城' : '已通过 JWT SSO 鉴权进入供应链金融保理云');
                }}
              >
                确认静默登录
              </QqtButton>
            </>
          )
        }
      >
        {!ssoEntered ? (
          <div className="flex items-start gap-3 py-3">
            <CircleHelp size={24} className="text-[#faad14] shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-[13px]">
              <div className="font-semibold">
                {isMall ? '请点击确认通过SSO单点登录「强盛内采商城」' : '请点击确认跳转「供应链金融保理云平台」'}
              </div>
              <p className="text-[#595959] m-0 text-[12px]">
                当前租户ELS：31088801（深圳强盛科技股份有限公司），将携带 JWT 凭证静默鉴权。
              </p>
            </div>
          </div>
        ) : isMall ? (
          <div className="space-y-3">
            <div className="p-3 bg-[#f6ffed] border border-[#b7eb8f] rounded text-[12.5px] text-[#389e0d] flex items-center justify-between">
              <span>SSO 鉴权通过 · 租户 31088801（深圳强盛科技股份有限公司）</span>
              <QqtStatusBadge value="已开通" />
            </div>
            <div className="grid grid-cols-3 gap-3 text-[12.5px]">
              {[
                { name: '240W双C液态硅胶编织线', sku: 'SKU_CAB240', price: '¥16.50 / 条', vendor: '东莞立讯精密' },
                { name: '高导热有机硅灌封胶 10KG', sku: 'SKU_THM30', price: '¥68.00 / KG', vendor: '陶熙授权商' },
                { name: '140W氮化镓天地盖彩盒', sku: 'SKU_BOX140', price: '¥4.20 / 只', vendor: '深圳裕同雅彩' },
              ].map(p => (
                <div key={p.sku} className="p-3 border border-[#e8e8e8] rounded bg-[#fafafa] space-y-1">
                  <div className="font-semibold text-[#262626]">{p.name}</div>
                  <div className="text-[11px] font-mono text-[#8c8c8c]">{p.sku} · {p.vendor}</div>
                  <div className="text-[14px] font-bold text-[#1890ff] font-mono pt-1">{p.price}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="p-3 bg-[#e6f7ff] border border-[#91d5ff] rounded text-[12.5px] text-[#0958d9]">
              强盛科技链属应付账款保理额度池：总额度 <strong>¥5,000万</strong> · 已用 <strong>¥1,280万</strong> · 合作银行：招商银行/平安银行
            </div>
            <div className="grid grid-cols-2 gap-3 text-[12.5px]">
              <div className="p-3 border border-[#e8e8e8] rounded">
                <div className="font-semibold mb-1">可融资确权对账单</div>
                <div className="text-[#595959]">当前 2 笔已确认对账单可凭电子债权凭证申请 T+0 低息贴现（年化 3.45% 起）。</div>
              </div>
              <div className="p-3 border border-[#e8e8e8] rounded">
                <div className="font-semibold mb-1">电子债权签发状态</div>
                <div className="text-[#595959]">已对接 e签宝 CA 确权签章，到期日自动由强盛科技财务结算清偿。</div>
              </div>
            </div>
          </div>
        )}
      </QqtDialog>
    );
  }

  if (portal.type === 'enterprise_home') {
    return (
      <QqtDialog open title="企业门户主页 · /tenant/homepage?elsAccount=31088801" width={920} onClose={onClose}>
        <div className="rounded overflow-hidden border border-[#e8e8e8]">
          <div className="bg-gradient-to-r from-[#1677ff] via-[#2f54eb] to-[#722ed1] text-white px-8 py-10">
            <div className="text-[12px] opacity-80 tracking-wider">QIANGSHENG TECH GLOBAL SUPPLY CHAIN PORTAL</div>
            <h3 className="text-[24px] font-bold m-0 mt-1">深圳强盛科技股份有限公司 · 全球供应商协同门户</h3>
            <p className="text-[13px] opacity-90 mt-2 max-w-2xl">
              聚焦智能充电（GaN氮化镓快充/无线磁吸储能）、高速传输（USB4/雷电扩展坞）与移动数码周边，携手核心供应链伙伴共建敏捷、透明、零缺陷的数字化采供网络。
            </p>
          </div>
          <div className="p-6 bg-white grid grid-cols-1 md:grid-cols-3 gap-4 text-[12.5px]">
            <div className="p-4 border border-[#e8e8e8] rounded">
              <div className="font-semibold text-[14px] mb-1">阳光寻源准则</div>
              <p className="text-[#595959] m-0">所有生产性IC、电芯、模具及包材询比价、竞价、招投标全程在线留痕并开启围标探测。</p>
            </div>
            <div className="p-4 border border-[#e8e8e8] rounded">
              <div className="font-semibold text-[14px] mb-1">严选品质标准</div>
              <p className="text-[#595959] m-0">全面执行RoHS 2.0/UL/PSE/CE/3C认证准入及IQC来料批次追溯、8D闭环改善。</p>
            </div>
            <div className="p-4 border border-[#e8e8e8] rounded">
              <div className="font-semibold text-[14px] mb-1">公开注册与投标通道</div>
              <p className="text-[#595959] m-0">潜在供应商可通过邀请码注册或公开招标公告在线报名提交资质预审。</p>
            </div>
          </div>
        </div>
      </QqtDialog>
    );
  }

  if (portal.type === 'seller_center') {
    return (
      <QqtDialog open title="强盛生态营销云卖家工作台 · /portal/seller-center" width={920} onClose={onClose}>
        <div className="space-y-4">
          {!joined ? (
            <div className="p-4 bg-[#fffbe6] border border-[#ffe58f] rounded flex items-center justify-between gap-3 flex-wrap">
              <div className="text-[12.5px]">
                <strong>加入企业协同网络：</strong>请输入采购方管理员下发的企业邀请码绑定专属目录化店铺
              </div>
              <div className="flex items-center gap-2">
                <input value={inviteCode} onChange={e => setInviteCode(e.target.value)} className="qqt-input w-40" placeholder="* 企业邀请码" />
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    setJoined(true);
                    onNotify?.(`已通过邀请码 ${inviteCode} 绑定强盛科技协同店铺`);
                  }}
                >
                  加入企业
                </QqtButton>
              </div>
            </div>
          ) : (
            <div className="p-3 bg-[#f6ffed] border border-[#b7eb8f] rounded text-[12.5px] text-[#389e0d] flex items-center gap-2">
              <Sparkles size={15} /> 已绑定「深圳强盛科技股份有限公司 (ELS: 31088801)」协议目录店铺，邀请码：{inviteCode}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {SELLER_APPS.map(item => {
              const active = activeSellerApp.name === item.name;
              return (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => setActiveSellerApp(item)}
                  className={`p-3 border rounded text-left transition-colors ${
                    active
                      ? 'border-[var(--qqt-primary)] bg-[#e6f7ff] text-[var(--qqt-primary)]'
                      : 'border-[#e8e8e8] bg-[#fafafa] text-[#262626] hover:border-[var(--qqt-primary)]'
                  }`}
                >
                  <div className="text-[12.5px] font-semibold">{item.name}</div>
                  <div className="text-[11px] text-[#8c8c8c] mt-1">{item.count}</div>
                </button>
              );
            })}
          </div>

          <div className="p-4 border border-[#e8e8e8] rounded bg-white flex items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-[13.5px] text-[#262626]">{activeSellerApp.name}</div>
              <div className="text-[12.5px] text-[#595959] mt-1">{activeSellerApp.desc}（当前状态：{activeSellerApp.count}）</div>
            </div>
            <QqtButton
              tone="primary"
              onClick={() => onNotify?.(`已同步更新【${activeSellerApp.name}】数据至营销云工作台`)}
            >
              同步刷新
            </QqtButton>
          </div>
        </div>
      </QqtDialog>
    );
  }

  if (portal.type === 'notices') {
    const active = notices.find(n => n.id === portal.noticeId);
    return (
      <QqtDialog open title="强盛科技 SRM 平台公告门户" width={920} onClose={onClose}>
        <div className="bg-[#f5f7fa] border border-[#e8e8e8] rounded overflow-hidden">
          <div className="bg-gradient-to-r from-[#1890ff] to-[#396aff] text-white px-6 py-6 flex items-center justify-between">
            <div>
              <h3 className="text-[20px] font-bold m-0">QST SRM 平台公告中心</h3>
              <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-white/20 text-[11.5px]">
                发布最新采购寻源公告、收货安排与供应商合规通知
              </span>
            </div>
            <Megaphone size={34} className="opacity-80" />
          </div>

          {active ? (
            <div className="p-6 bg-white">
              <button type="button" onClick={() => onSelectNotice?.(null)} className="qqt-link mb-3 text-[12.5px]">
                ← 返回公告列表
              </button>
              <h4 className="text-[18px] font-bold text-center m-0">{active.title}</h4>
              <div className="text-center text-[12px] text-[#1890ff] bg-[#f0f7ff] py-1.5 my-4 rounded">
                创建者：{active.author || 'linxiaowei_林晓薇'} &nbsp;|&nbsp; 发布时间：{active.publishTime || active.date} &nbsp;|&nbsp; 公告类型：{active.category}
              </div>
              <div className="text-[13px] leading-7 text-[#333] whitespace-pre-line px-4 pb-4">
                {active.content}
              </div>
            </div>
          ) : (
            <div className="p-4 bg-white divide-y divide-[#f0f0f0]">
              {notices.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNotice?.(item.id)}
                  className="w-full py-2.5 px-2 flex items-center gap-2.5 border-0 bg-transparent hover:bg-[#f5f9ff] text-left"
                >
                  <span className="px-1.5 py-0.5 text-[11px] bg-[#f0f0f0] text-[#595959] rounded-[2px] shrink-0">常</span>
                  <span className="px-1.5 py-0.5 text-[11px] bg-[#e6f7ff] text-[#1890ff] rounded-[2px] shrink-0">{item.category}</span>
                  <span className="flex-1 text-[13px] text-[#1890ff] truncate">{item.title}</span>
                  <span className="text-[12px] text-[#8c8c8c] font-mono shrink-0">{item.date}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </QqtDialog>
    );
  }

  return null;
}
