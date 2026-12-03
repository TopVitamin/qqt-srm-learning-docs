import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell, Building2, ChevronDown, ChevronLeft, ChevronRight, Coins, Compass, Cpu,
  Headphones, LogOut, Menu, MessageSquare, Palette, RotateCcw, Search, Settings,
  ShoppingBag, Store, X,
} from 'lucide-react';
import { BUYER_MENUS, BUYER_ROUTE_MAP, getPageMeta, SUPPLIER_MENUS, SUPPLIER_ROUTE_MAP } from '../data/menus';
import { buildDocTraceChain, NOW_STR, TODAY, useSrmStore } from '../store/srmStore';
import { QqtDialog, QqtDropdown, QqtToast, QqtWatermark } from './Primitives';
import { QqtConfirmDialog } from './ConfirmDialog';
import { AsnPrintModal, BpmFlowModal, DocPreviewModal, DocTraceModal } from './Modals';
import { LayImWidget, SmartServiceModal, SsoPortalModal, ThemeDrawer } from './ShellWidgets';

const PREFS_STORAGE_KEY = 'qst-qqt-srm-ui-prefs-v2';
const TABS_STORAGE_KEY = 'qst-qqt-srm-open-tabs-v2';

const DEFAULT_PREFS = {
  primaryColor: '#1890FF',
  siderStyle: 'auto', // auto = 采购亮色 + 供方深色
  navMode: 'side', // 'side' | 'top'
  contentWidth: 'fluid',
  colorWeak: false,
  multiTab: true,
  autoExpandFirst: false, // 首页默认折叠子菜单，使9大一级菜单在1440x900首屏全部露出 (#13 P2-3)
  watermark: true,
  lang: 'zh-CN',
};

function readJsonStorage(key, fallback) {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, val) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    /* ignore */
  }
}

function parseHash() {
  if (typeof window === 'undefined') return { role: 'buyer', pageKey: 'home', docId: null };
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [rawRole, rawPage, ...rest] = raw.split('/');
  const role = rawRole === 'supplier' ? 'supplier' : 'buyer';
  const map = role === 'supplier' ? SUPPLIER_ROUTE_MAP : BUYER_ROUTE_MAP;
  const pageKey = map[rawPage] ? rawPage : 'home';
  const docId = rest.length ? decodeURIComponent(rest.join('/')) : null;
  return { role, pageKey, docId };
}

function formatSupplierOptionLabel(s) {
  const cleanShort = String(s.shortName || s.name || '').replace(/[（(][^）)]*[）)]$/, '').trim();
  const stageShort = String(s.stage || '').replace(/供应商$/, '').trim();
  return `${s.elsAccount} · ${cleanShort}${stageShort ? ` (${stageShort})` : ''}`;
}

function SidebarTree({ menus, activeKey, collapsed, mobileOpen, onCloseMobile, onSelect, autoExpandFirst }) {
  const [kw, setKw] = useState('');
  const [openMap, setOpenMap] = useState(() => {
    const init = {};
    if (autoExpandFirst) {
      const firstParent = menus.find(m => m.children?.length);
      if (firstParent) init[firstParent.key] = true;
    }
    return init;
  });

  // 动态响应主题抽屉「展开第一个层级菜单」开关 (#11 P1-6)
  useEffect(() => {
    const firstParent = menus.find(m => m.children?.length);
    if (!firstParent) return;
    setOpenMap(old => ({ ...old, [firstParent.key]: Boolean(autoExpandFirst) }));
  }, [autoExpandFirst, menus]);

  const term = kw.trim().toLowerCase();

  const nodeMatches = node => {
    if (!term) return true;
    if (node.label.toLowerCase().includes(term)) return true;
    return node.children?.some(nodeMatches) || false;
  };

  const hasActiveDescendant = node => {
    if (node.key === activeKey) return true;
    return node.children?.some(hasActiveDescendant) || false;
  };

  const renderNode = (node, depth = 0) => {
    if (!nodeMatches(node)) return null;
    const Icon = node.icon;
    const hasChildren = Boolean(node.children?.length);
    const padLeft = collapsed ? 0 : 14 + depth * 15;

    if (!hasChildren) {
      const active = node.key === activeKey;
      return (
        <button
          key={node.key}
          type="button"
          title={collapsed ? node.label : node.url}
          aria-current={active ? 'page' : undefined}
          onClick={() => {
            onSelect(node.key);
            onCloseMobile?.();
          }}
          style={collapsed ? { justifyContent: 'center', padding: 0 } : { paddingLeft: `${padLeft}px` }}
          className={`qqt-menu-item ${active ? 'is-active' : ''}`}
        >
          {Icon && <Icon size={15} className="shrink-0" />}
          {!collapsed && <span className="truncate flex-1">{node.label}</span>}
        </button>
      );
    }

    const activeBranch = hasActiveDescendant(node);
    const expanded = term ? true : (openMap[node.key] ?? activeBranch);

    if (collapsed) {
      const firstLeaf = (function findFirst(n) {
        return n.children ? findFirst(n.children[0]) : n.key;
      })(node);
      return (
        <button
          key={node.key}
          type="button"
          title={node.label}
          onClick={() => onSelect(firstLeaf)}
          className={`qqt-menu-item justify-center !p-0 ${activeBranch ? 'text-[var(--qqt-primary)]' : ''}`}
        >
          {Icon ? <Icon size={16} /> : <span className="text-[11px] font-bold">{node.label.slice(0, 2)}</span>}
        </button>
      );
    }

    return (
      <div key={node.key}>
        <button
          type="button"
          aria-expanded={Boolean(expanded)}
          onClick={() => setOpenMap(old => ({ ...old, [node.key]: !expanded }))}
          style={{ paddingLeft: `${padLeft}px` }}
          className={`qqt-menu-item ${activeBranch ? 'font-semibold text-[var(--qqt-primary)]' : ''}`}
        >
          {Icon && <Icon size={15} className="shrink-0" />}
          <span className="truncate flex-1">{node.label}</span>
          {expanded ? <ChevronDown size={13} className="opacity-70 shrink-0" /> : <ChevronRight size={13} className="opacity-70 shrink-0" />}
        </button>
        {expanded && (
          <div>
            {node.children.map(child => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 top-[52px] bg-black/40 z-20 md:hidden"
        />
      )}
      <aside className={`qqt-sider ${mobileOpen ? 'is-mobile-open' : ''}`}>
        {!collapsed && (
          <div className="qqt-sider-search">
            <label>
              <Search size={13} />
              <input
                type="text"
                aria-label="菜单搜索"
                value={kw}
                onChange={e => setKw(e.target.value)}
                placeholder="请输入查询关键字"
              />
              {kw && (
                <button type="button" aria-label="清空菜单搜索" onClick={() => setKw('')} className="border-0 bg-transparent text-current p-0">
                  <X size={12} />
                </button>
              )}
            </label>
          </div>
        )}
        <nav aria-label="系统主菜单" className="qqt-sider-nav">
          {menus.map(node => renderNode(node, 0))}
        </nav>
      </aside>
    </>
  );
}

/* 顶部栏导航模式（navMode === 'top'）的横向一级菜单 + 悬浮二级/三级面板 */
function TopNavStrip({ menus, activeKey, onSelect }) {
  const [openKey, setOpenKey] = useState(null);
  const stripRef = useRef(null);

  useEffect(() => {
    if (!openKey) return;
    const close = e => {
      if (stripRef.current && !stripRef.current.contains(e.target)) setOpenKey(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [openKey]);

  const collectLeaves = (node, groupLabel = '') => {
    if (!node.children?.length) return [{ ...node, group: groupLabel }];
    return node.children.flatMap(ch => collectLeaves(ch, groupLabel || ch.label));
  };

  const hasActive = node => node.key === activeKey || node.children?.some(hasActive);
  const openNode = menus.find(m => m.key === openKey);

  return (
    <div ref={stripRef} className="relative">
      <nav aria-label="顶部横向主菜单" className="qqt-top-nav-strip">
        {menus.map(node => {
          const Icon = node.icon;
          const active = hasActive(node);
          const hasKids = Boolean(node.children?.length);
          return (
            <button
              key={node.key}
              type="button"
              onClick={() => {
                if (!hasKids) {
                  setOpenKey(null);
                  onSelect(node.key);
                } else {
                  setOpenKey(old => (old === node.key ? null : node.key));
                }
              }}
              className={`h-8 px-3 rounded-[3px] border-0 inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-colors ${
                active || openKey === node.key
                  ? 'bg-[#e6f7ff] text-[var(--qqt-primary)] font-medium'
                  : 'bg-transparent text-inherit hover:bg-black/5 hover:text-[var(--qqt-primary)]'
              }`}
            >
              {Icon && <Icon size={14} />}
              <span>{node.label}</span>
              {hasKids && <ChevronDown size={12} className="opacity-70" />}
            </button>
          );
        })}
      </nav>

      {openNode?.children?.length > 0 && (
        <div className="fixed top-[92px] left-4 right-4 max-w-[1160px] bg-white text-[#262626] border border-[#d9d9d9] rounded-[4px] shadow-2xl p-4 z-50 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 max-h-[65vh] overflow-y-auto">
          {openNode.children.map(child => {
            if (!child.children?.length) {
              return (
                <button
                  key={child.key}
                  type="button"
                  onClick={() => { setOpenKey(null); onSelect(child.key); }}
                  className={`px-3 py-2 rounded border text-left text-[12.5px] ${
                    child.key === activeKey
                      ? 'border-[var(--qqt-primary)] bg-[#e6f7ff] text-[var(--qqt-primary)] font-medium'
                      : 'border-[#f0f0f0] bg-[#fafafa] hover:border-[var(--qqt-primary)] hover:text-[var(--qqt-primary)]'
                  }`}
                >
                  {child.label}
                </button>
              );
            }
            const leaves = collectLeaves(child);
            return (
              <div key={child.key} className="space-y-1.5">
                <div className="text-[12px] font-semibold text-[#8c8c8c] pb-1 border-b border-[#f0f0f0]">
                  {child.label}
                </div>
                <div className="flex flex-col gap-1">
                  {leaves.map(leaf => (
                    <button
                      key={leaf.key}
                      type="button"
                      onClick={() => { setOpenKey(null); onSelect(leaf.key); }}
                      className={`px-2 py-1 rounded border-0 text-left text-[12.5px] ${
                        leaf.key === activeKey
                          ? 'bg-[#e6f7ff] text-[var(--qqt-primary)] font-medium'
                          : 'bg-transparent text-[#333] hover:bg-[#f5f9ff] hover:text-[var(--qqt-primary)]'
                      }`}
                    >
                      {leaf.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* Cmd+K 全局快捷搜索（同时检索全部菜单页 + 核心单据号 PO/PR/PE/CN/DN/VN/REC/SUP） */
function GlobalSearchModal({ open, onClose, role, state, onNavigate }) {
  const [kw, setKw] = useState('');
  const routeMap = role === 'supplier' ? SUPPLIER_ROUTE_MAP : BUYER_ROUTE_MAP;

  const results = useMemo(() => {
    const q = kw.trim().toLowerCase();
    const menus = Object.values(routeMap)
      .filter(m => !q || m.label.toLowerCase().includes(q) || m.trail.join('/').toLowerCase().includes(q) || m.url.toLowerCase().includes(q))
      .slice(0, 12);

    const docs = [];
    if (q.length >= 2) {
      const pushIf = (list, keyField, label, route, titleField) => {
        for (const item of list || []) {
          const code = String(item[keyField] || '');
          const name = String(item[titleField] || '');
          if (code.toLowerCase().includes(q) || name.toLowerCase().includes(q)) {
            docs.push({ label, code, title: name, route, id: item.id || code });
            if (docs.length >= 10) return;
          }
        }
      };
      pushIf(state.purchaseOrders, 'poNo', '采购订单', 'purchaseOrders', 'title');
      pushIf(state.contracts, 'contractNo', '采购合同', 'contracts', 'contractName');
      pushIf(state.enquiries, 'rfqNo', '询价单', 'enquiries', 'title');
      pushIf(state.reconciliations, 'reconNo', '库存对账', 'reconciliations', 'supplierName');
      pushIf(state.deliveryNotes, 'dn_no', 'ASN发货单', 'receivingManage', 'supplier_name');
      if (role === 'buyer') {
        pushIf(state.purchaseRequests, 'prNo', '采购申请', 'purchaseRequests', 'title');
        pushIf(state.suppliers, 'elsAccount', '供应商档案', 'supplierMaster', 'name');
      }
    }
    return { menus, docs };
  }, [kw, routeMap, state, role]);

  if (!open) return null;

  return (
    <QqtDialog open={open} title="全局快捷搜索（菜单与业务单据 · Cmd+K）" width={620} onClose={onClose}>
      <div className="space-y-3">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-2.5 text-[#8c8c8c]" />
          <input
            type="text"
            autoFocus
            value={kw}
            onChange={e => setKw(e.target.value)}
            placeholder="输入菜单名（如：对账、绩效、发货）或单号（如：PO2026、CN2026、纳芯）..."
            className="qqt-input w-full pl-9 h-9"
          />
        </div>

        {results.docs.length > 0 && (
          <div>
            <div className="text-[11.5px] font-semibold text-[#8c8c8c] mb-1.5">匹配业务单据 ({results.docs.length})</div>
            <div className="divide-y divide-[#f0f0f0] border border-[#e8e8e8] rounded">
              {results.docs.map(d => (
                <button
                  key={d.label + d.code}
                  type="button"
                  onClick={() => { onClose(); onNavigate(d.route, d.id); }}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 border-0 bg-white hover:bg-[#f0f7ff] text-left text-[12.5px]"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.5 text-[11px] bg-[#e6f7ff] text-[#1890ff] rounded shrink-0">{d.label}</span>
                    <span className="font-mono font-medium text-[#262626] shrink-0">{d.code}</span>
                    <span className="truncate text-[#595959]">{d.title}</span>
                  </span>
                  <ChevronRight size={13} className="text-[#8c8c8c] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="text-[11.5px] font-semibold text-[#8c8c8c] mb-1.5">功能菜单 ({results.menus.length})</div>
          <div className="grid grid-cols-2 gap-1.5 max-h-[260px] overflow-y-auto">
            {results.menus.map(m => (
              <button
                key={m.key}
                type="button"
                onClick={() => { onClose(); onNavigate(m.key); }}
                className="px-3 py-2 rounded border border-[#f0f0f0] bg-[#fafafa] hover:border-[var(--qqt-primary)] hover:bg-[#f0f7ff] text-left"
              >
                <div className="text-[12.5px] font-medium text-[#262626]">{m.label}</div>
                <div className="text-[11px] text-[#8c8c8c] truncate">{m.trail.join(' / ')}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </QqtDialog>
  );
}

export function AppShell({ renderPage }) {
  const { state, commit, resetAll } = useSrmStore();
  const [route, setRoute] = useState(parseHash);
  const { role, pageKey, docId } = route;
  const buyer = role === 'buyer';

  const [buyerAccountId, setBuyerAccountId] = useState('BA-1001');
  const [supplierEls, setSupplierEls] = useState('31015852');
  const [openTabs, setOpenTabs] = useState(() => readJsonStorage(TABS_STORAGE_KEY, { buyer: ['home'], supplier: ['home'] }));
  const [prefs, setPrefs] = useState(() => readJsonStorage(PREFS_STORAGE_KEY, DEFAULT_PREFS));
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pageRefreshNonce, setPageRefreshNonce] = useState(0);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const tabScrollRef = useRef(null);
  const activeTabElRef = useRef(null);

  // 全局编辑态离开确认守卫
  const [isPageDirty, setIsPageDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState(null);

  // Global overlays
  const [themeOpen, setThemeOpen] = useState(false);
  const [imPanelOpen, setImPanelOpen] = useState(false);
  const [activeChat, setActiveChat] = useState(null);
  const [smartServiceOpen, setSmartServiceOpen] = useState(false);
  const [portalModal, setPortalModal] = useState(null);
  const [traceDocNo, setTraceDocNo] = useState(null);
  const [bpmModal, setBpmModal] = useState(null);
  const [previewModal, setPreviewModal] = useState(null);
  const [asnPrintDn, setAsnPrintDn] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);

  // 关闭所有悬浮层（切换路由/角色/供应商时调用，根治 #13 P0-QA03 残留遮挡）
  const closeAllOverlays = () => {
    setUserMenuOpen(false);
    setThemeOpen(false);
    setPortalModal(null);
    setTraceDocNo(null);
    setBpmModal(null);
    setPreviewModal(null);
    setAsnPrintDn(null);
    setSmartServiceOpen(false);
    setSearchOpen(false);
    setActiveChat(null);
    setImPanelOpen(false);
  };

  useEffect(() => {
    document.documentElement.style.setProperty('--qqt-primary', prefs.primaryColor);
    writeJsonStorage(PREFS_STORAGE_KEY, prefs);
  }, [prefs]);

  useEffect(() => {
    writeJsonStorage(TABS_STORAGE_KEY, openTabs);
  }, [openTabs]);

  // 快捷键 Cmd/Ctrl + K 打开全局搜索
  useEffect(() => {
    const onKeyDown = e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(v => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const syncRoute = () => {
      closeAllOverlays();
      setRoute(parseHash());
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return;
    const close = e => { if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [userMenuOpen]);

  const currentUser = useMemo(() => {
    if (buyer) return state.buyerAccounts.find(a => a.id === buyerAccountId) || state.buyerAccounts[0];
    return state.supplierAccounts.find(a => a.supplierEls === supplierEls) || {
      subAccount: '1001',
      accountCode: `1001_${state.suppliers.find(s => s.elsAccount === supplierEls)?.contactName || '管理员'}`,
      name: state.suppliers.find(s => s.elsAccount === supplierEls)?.contactName || '管理员',
    };
  }, [buyer, buyerAccountId, supplierEls, state.buyerAccounts, state.supplierAccounts, state.suppliers]);

  const currentSupplier = useMemo(
    () => state.suppliers.find(s => s.elsAccount === supplierEls) || state.suppliers[0],
    [state.suppliers, supplierEls]
  );

  const performNavigate = (nextPageKey, nextDocId = null, nextRole = role, options = null) => {
    closeAllOverlays();
    setIsPageDirty(false);

    if (options?.status && typeof window !== 'undefined') {
      window.__QQT_NAV_FILTER__ = { status: options.status, pageKey: nextPageKey };
    }

    const hash = `#/${nextRole}/${nextPageKey}${nextDocId ? `/${encodeURIComponent(nextDocId)}` : ''}`;
    if (typeof window !== 'undefined' && window.location.hash !== hash) {
      window.history.pushState(null, '', hash);
    }

    // 如果在当前页（含本地详情态或带 docId 详情态）重点击同一菜单项，清空 docId 并刷新回列表视图 (#13 P1-QA11)
    if (nextRole === role && nextPageKey === pageKey && !nextDocId) {
      setPageRefreshNonce(n => n + 1);
    }

    setRoute({ role: nextRole, pageKey: nextPageKey, docId: nextDocId || null });
    setOpenTabs(prev => {
      const list = prev[nextRole] || ['home'];
      return list.includes(nextPageKey) ? prev : { ...prev, [nextRole]: [...list, nextPageKey] };
    });
  };

  const navigate = (nextPageKey, nextDocId = null, nextRole = role, options = null) => {
    const isLeaving = nextPageKey !== pageKey || nextRole !== role || !nextDocId;
    if (isPageDirty && isLeaving) {
      setPendingNav({ nextPageKey, nextDocId, nextRole, options });
      return;
    }
    performNavigate(nextPageKey, nextDocId, nextRole, options);
  };

  useEffect(() => {
    const meta = getPageMeta(role, pageKey);
    document.title = `${meta.label} · 强盛科技 SRM`;
    setOpenTabs(prev => {
      const list = prev[role] || ['home'];
      return list.includes(pageKey) ? prev : { ...prev, [role]: [...list, pageKey] };
    });
  }, [role, pageKey]);

  // 激活页签溢出时自动平滑滚动进入可视区 (#13 P1-QA11)
  useEffect(() => {
    activeTabElRef.current?.scrollIntoView?.({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [pageKey, role, openTabs]);

  const notify = (message, tone = 'success') => {
    const msgText = typeof message === 'object' ? message.message : message;
    const msgTone = typeof message === 'object' ? (message.tone || 'success') : tone;
    clearTimeout(toastTimer.current);
    setToast({ message: msgText, tone: msgTone });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  const closeTab = key => {
    if (key === 'home') return;
    const list = openTabs[role] || ['home'];
    const nextList = list.filter(k => k !== key);
    setOpenTabs(prev => ({ ...prev, [role]: nextList.length ? nextList : ['home'] }));
    if (pageKey === key) {
      const fallback = nextList[Math.max(0, list.indexOf(key) - 1)] || 'home';
      navigate(fallback);
    }
  };

  const unreadMsgCount = state.messages.filter(m =>
    m.readStatus === '未读' && (buyer ? m.receiverRole === 'buyer' : m.receiverRole === 'supplier' && m.supplierEls === supplierEls)
  ).length;

  const imContacts = useMemo(() =>
    state.suppliers.filter(s => s.collabMode === 'SRM协同').map(s => ({
      id: `IM-${s.elsAccount}`,
      company: s.name,
      name: s.contactName,
      code: `${s.shortName}_${s.elsAccount}_1001`,
      messages: [
        { sender: `${s.contactName}(${s.shortName})`, time: '09:30:00', text: `您好！${s.name} 在线协同待命。`, self: false },
      ],
    })),
  [state.suppliers]);

  // 归一化 openImChat：同时兼容对象({bizNo/docNo, company/supplierName/peerName, supplierEls})、纯字符串(供应商名或单号)、位置参数 (#11 P0-3)
  const handleOpenImChat = (target, arg2, arg3) => {
    if (!target) {
      setImPanelOpen(true);
      return;
    }

    let norm;
    if (typeof target === 'string') {
      const looksLikeDoc = /^[A-Z]{2,4}\d{6,}/.test(target.trim());
      norm = {
        bizNo: looksLikeDoc ? target.trim() : '',
        company: arg2 || (!looksLikeDoc ? target.trim() : ''),
        supplierEls: arg3 || '',
      };
    } else {
      norm = {
        id: target.id,
        bizNo: target.bizNo || target.docNo || '',
        company: target.company || target.supplierName || target.peerName || target.name || '',
        name: target.name || target.title || '',
        supplierEls: target.supplierEls || '',
      };
    }

    // 优先匹配已存在的 IM 单据群
    const existingGroup = state.imGroups.find(g =>
      (norm.id && g.id === norm.id)
      || (norm.bizNo && g.bizNo === norm.bizNo)
    );
    if (existingGroup) {
      setActiveChat(existingGroup);
      return;
    }

    // 其次匹配协同供应商联系人
    const supMatch = state.suppliers.find(s =>
      (norm.supplierEls && s.elsAccount === String(norm.supplierEls))
      || (norm.company && (s.name === norm.company || s.shortName === norm.company))
    );
    const contact = imContacts.find(c =>
      c.id === norm.id
      || (supMatch && c.id === `IM-${supMatch.elsAccount}`)
      || (norm.company && c.company === norm.company)
    );

    if (contact && !norm.bizNo) {
      setActiveChat(contact);
      return;
    }

    const displayCompany = norm.company || supMatch?.name || (buyer ? '协同供应商' : state.tenant.companyName);
    const chatObj = {
      id: `CHAT-${norm.bizNo || supMatch?.elsAccount || Date.now()}`,
      company: displayCompany,
      name: norm.bizNo ? `${norm.bizNo}_${displayCompany}` : (norm.name || displayCompany),
      bizNo: norm.bizNo || '',
      code: supMatch ? `${supMatch.shortName}_${supMatch.elsAccount}_1001` : '',
      messages: [
        {
          sender: '系统提示',
          time: new Date().toTimeString().slice(0, 8),
          text: norm.bizNo
            ? `已针对单据 ${norm.bizNo} 与【${displayCompany}】建立即时协同会话`
            : `已与【${displayCompany}】建立在线沟通会话`,
          self: false,
        },
      ],
    };
    setActiveChat(chatObj);
  };

  // 发送 IM 消息：自动创建或追加至 state.imGroups，实时归档至「系统管理 → IM消息记录」
  const handleSendImMessage = (chatId, text, chatMeta) => {
    const timeStr = new Date().toTimeString().slice(0, 8);
    const newMsg = { sender: currentUser.accountCode, time: timeStr, text, self: true };
    setActiveChat(old => (old ? { ...old, messages: [...(old.messages || []), newMsg] } : old));
    commit(prev => {
      let grp = prev.imGroups.find(g => g.id === chatId || (chatMeta?.bizNo && g.bizNo === chatMeta.bizNo));
      if (!grp) {
        grp = {
          id: chatId || `IMG-${Date.now()}`,
          groupId: `GRP-${Date.now().toString().slice(-8)}`,
          name: chatMeta?.name || chatMeta?.company || '采供即时协同会话',
          owner: currentUser.accountCode,
          bizNo: chatMeta?.bizNo || '即时通讯',
          bizType: '在线协同',
          createdTime: NOW_STR(),
          lastMsg: text,
          lastTime: NOW_STR(),
          messages: [...(chatMeta?.messages || []), newMsg],
        };
        prev.imGroups.unshift(grp);
      } else {
        grp.messages.push(newMsg);
        grp.lastMsg = text;
        grp.lastTime = NOW_STR();
      }
      return prev;
    });
  };

  // 归一化 openPreview：兼容 { file, contract }、扁平 { name, fileType, docNo }、纯字符串文件名 (#11 P0-3)
  const handleOpenPreview = info => {
    if (!info) return;
    if (typeof info === 'string') {
      setPreviewModal({ file: { name: info }, contract: null });
      return;
    }
    if (info.file || info.contract) {
      setPreviewModal({ file: info.file || null, contract: info.contract || null });
      return;
    }
    // 兼容历史扁平对象 { name: 'xxx.pdf', ... }
    setPreviewModal({ file: { ...info, name: info.name || info.fileName || '文档预览.pdf' }, contract: null });
  };

  // 归一化 openBpmFlow：兼容对象 { docNo, bizType, status, logs } 与 3位置参数 (docNo, bizType, status) (#11 P0-3)
  const handleOpenBpmFlow = (info, bizTypeArg, statusArg) => {
    if (!info) return;
    if (typeof info === 'string') {
      setBpmModal({ docNo: info, bizType: bizTypeArg || '采购业务审批流', status: statusArg || '审批中', logs: [] });
      return;
    }
    setBpmModal({
      docNo: info.docNo || info.bizNo || 'PO202612030001',
      bizType: info.bizType || '采购业务审批流',
      status: info.status || '审批中',
      logs: info.logs || [],
    });
  };

  const ctx = {
    pageKey,
    role,
    docId,
    currentSupplier,
    currentUser,
    navigate,
    notify,
    setDirty: setIsPageDirty,
    openPortal: setPortalModal,
    openDocTrace: no => setTraceDocNo(no),
    openBpmFlow: handleOpenBpmFlow,
    openImChat: handleOpenImChat,
    openPreview: handleOpenPreview,
    openAsnPrint: dn => setAsnPrintDn(dn),
    onElsClick: els => {
      if (buyer) {
        const sup = state.suppliers.find(s => s.elsAccount === String(els));
        navigate('supplierMaster', sup ? sup.id : String(els));
      } else {
        notify(`企业ELS租户号：${els}`);
      }
    },
  };

  const useDarkSider = prefs.siderStyle === 'dark' || (prefs.siderStyle === 'auto' && !buyer);
  const shellThemeClass = useDarkSider
    ? (buyer ? 'qqt-buyer-dark-sider' : 'qqt-dark-sider')
    : '';

  const activeTabs = openTabs[role] || ['home'];
  const menus = buyer ? BUYER_MENUS : SUPPLIER_MENUS;

  const pageInstanceKey = `${role}:${pageKey}:${pageRefreshNonce}`;

  const watermarkText = buyer
    ? `${state.tenant.elsAccount}_${currentUser.subAccount}_${currentUser.name} ${TODAY.replaceAll('-', '/')}`
    : `${currentSupplier.elsAccount}_${currentUser.subAccount}_${currentSupplier.shortName} ${TODAY.replaceAll('-', '/')}`;

  const langLabel = prefs.lang === 'en-US' ? 'EN' : prefs.lang === 'zh-TW' ? '繁體' : '中文';

  return (
    <div
      className={`qqt-app ${shellThemeClass} ${collapsed && prefs.navMode !== 'top' ? 'is-sider-collapsed' : ''} ${
        prefs.navMode === 'top' ? 'qqt-top-nav-mode' : ''
      } ${prefs.colorWeak ? 'qqt-color-weak' : ''}`}
    >
      {/* Top Header */}
      <header className="qqt-header">
        <div className="qqt-brand-zone">
          {/* 左侧品牌区块：供方端自动与深色侧栏通顶一体 (#13 P1-QA10) */}
          <div className="qqt-header-brand-block">
            <button type="button" onClick={() => navigate('home')} className="qqt-logo-btn">
              <span className="qqt-logo-mark">
                <Cpu size={16} />
              </span>
              {(!collapsed || prefs.navMode === 'top') && (
                <span className="text-[16px] font-bold tracking-tight">
                  强盛 <span className="font-extrabold">SRM</span>
                </span>
              )}
            </button>
          </div>

          {prefs.navMode !== 'top' && (
            <button
              type="button"
              aria-label="折叠或展开侧边菜单"
              onClick={() => {
                if (typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches) setMobileOpen(v => !v);
                else setCollapsed(v => !v);
              }}
              className="w-8 h-8 grid place-items-center border-0 bg-transparent text-current opacity-85 hover:opacity-100 rounded hover:bg-black/10 shrink-0"
            >
              <Menu size={18} />
            </button>
          )}

          {/* 精简版双端段控胶囊 + 身份视角切换器 */}
          <div className="hidden sm:flex items-center gap-2 min-w-0">
            <div
              role="group"
              aria-label="采供门户视角切换"
              className={`inline-flex rounded-[3px] p-0.5 text-[12px] shrink-0 ${
                useDarkSider && !buyer ? 'bg-[#f0f2f5] border border-[#e0e0e0]' : 'bg-black/15'
              }`}
            >
              <button
                type="button"
                onClick={() => !buyer && navigate('home', null, 'buyer')}
                className={`h-6 px-2.5 rounded-[2px] border-0 font-medium transition-colors ${
                  buyer
                    ? 'bg-white text-[var(--qqt-primary)] shadow-xs'
                    : (useDarkSider && !buyer ? 'bg-transparent text-[#595959] hover:text-[#262626]' : 'bg-transparent text-white/85 hover:text-white')
                }`}
              >
                采购端
              </button>
              <button
                type="button"
                onClick={() => buyer && navigate('home', null, 'supplier')}
                className={`h-6 px-2.5 rounded-[2px] border-0 font-medium transition-colors ${
                  !buyer
                    ? (useDarkSider ? 'bg-[var(--qqt-primary)] text-white shadow-xs' : 'bg-white text-[var(--qqt-primary)] shadow-xs')
                    : 'bg-transparent text-white/85 hover:text-white'
                }`}
              >
                供方端
              </button>
            </div>

            {buyer ? (
              <select
                aria-label="切换采购端子账号视角"
                value={buyerAccountId}
                onChange={e => {
                  closeAllOverlays();
                  setBuyerAccountId(e.target.value);
                  notify('已切换采购端操作员身份');
                }}
                className="h-7 px-2 rounded-[3px] border border-white/35 bg-white/15 text-white text-[12px] outline-0 min-w-[228px]"
              >
                {state.buyerAccounts.map(acc => (
                  <option key={acc.id} value={acc.id} className="text-[#262626] bg-white">
                    {acc.subAccount}_{acc.name} · {acc.roleName}
                  </option>
                ))}
              </select>
            ) : (
              <select
                aria-label="切换登录供应商企业视角"
                value={supplierEls}
                onChange={e => {
                  const nextEls = e.target.value;
                  closeAllOverlays();
                  setSupplierEls(nextEls);
                  // 切供应商企业时若停留在详情页，自动清除 docId 回到列表防止跨供方数据串看
                  if (docId) {
                    performNavigate(pageKey, null, 'supplier');
                  }
                  notify(`已切换为供应商 ${nextEls} 视角`);
                }}
                className={`h-7 px-2 rounded-[3px] border text-[12px] outline-0 min-w-[215px] max-w-[260px] ${
                  useDarkSider
                    ? 'border-[#d9d9d9] bg-[#fafafa] text-[#262626]'
                    : 'border-white/35 bg-white/15 text-white'
                }`}
              >
                {state.suppliers.filter(s => s.collabMode === 'SRM协同').map(s => (
                  <option key={s.elsAccount} value={s.elsAccount} className="text-[#262626] bg-white">
                    {formatSupplierOptionLabel(s)}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Right Ecosystem Icons + Global Search + Lang + Welcome User Menu */}
        <div className="qqt-header-tools">
          <button
            type="button"
            title="全局快捷搜索 (Cmd+K)"
            aria-label="全局快捷搜索"
            onClick={() => setSearchOpen(true)}
            className="qqt-eco-circle"
          >
            <Search size={14} />
          </button>

          <div className="hidden xl:flex items-center gap-1.5">
            <button type="button" title="企业门户主页" onClick={() => setPortalModal({ type: 'enterprise_home' })} className="qqt-eco-circle">
              <Building2 size={14} />
            </button>
            <button type="button" title="强盛企采内采商城(SSO)" onClick={() => setPortalModal({ type: 'mall_sso' })} className="qqt-eco-circle">
              <ShoppingBag size={14} />
            </button>
            <button type="button" title="生态营销云卖家工作台" onClick={() => setPortalModal({ type: 'seller_center' })} className="qqt-eco-circle">
              <Store size={14} />
            </button>
            <button type="button" title="供应链金融保理云(SSO)" onClick={() => setPortalModal({ type: 'finance_sso' })} className="qqt-eco-circle">
              <Coins size={14} />
            </button>
            <button type="button" title="平台公开招标与公告大厅" onClick={() => setPortalModal({ type: 'notices', noticeId: null })} className="qqt-eco-circle">
              <Compass size={14} />
            </button>
          </div>

          <button type="button" title="企业IM即时协同" onClick={() => setImPanelOpen(v => !v)} className="qqt-eco-circle">
            <MessageSquare size={14} />
          </button>
          <button type="button" title="智能客服 lsw" onClick={() => setSmartServiceOpen(true)} className="qqt-eco-circle">
            <Headphones size={14} />
          </button>
          <button type="button" title="站内消息管理" onClick={() => navigate('messages')} className="qqt-eco-circle">
            <Bell size={14} />
            {unreadMsgCount > 0 && <span className="qqt-badge-dot">{unreadMsgCount > 99 ? '99+' : unreadMsgCount}</span>}
          </button>

          {/* 真实语言下拉切换器 */}
          <span className="hidden md:inline-flex">
            <QqtDropdown
              variant="button"
              label={langLabel}
              items={[
                { label: `${prefs.lang === 'zh-CN' ? '✓ ' : ''}简体中文 (zh-CN)`, onClick: () => { setPrefs(p => ({ ...p, lang: 'zh-CN' })); notify('已切换界面语言：简体中文'); } },
                { label: `${prefs.lang === 'zh-TW' ? '✓ ' : ''}繁體中文 (zh-TW)`, onClick: () => { setPrefs(p => ({ ...p, lang: 'zh-TW' })); notify('已切换界面语言：繁體中文（演示模式保持中文业务术语）'); } },
                { label: `${prefs.lang === 'en-US' ? '✓ ' : ''}English (en-US)`, onClick: () => { setPrefs(p => ({ ...p, lang: 'en-US' })); notify('Language preference saved: English (Demo retains CN labels)'); } },
              ]}
            />
          </span>

          <div ref={userMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen(v => !v)}
              className="flex items-center gap-2 border-0 bg-transparent text-current py-1 px-1.5 rounded hover:bg-black/10"
            >
              <span className={`w-7 h-7 rounded-full font-bold text-[12px] grid place-items-center shrink-0 ${
                useDarkSider && !buyer ? 'bg-[#e6f7ff] text-[#1890ff]' : 'bg-white/90 text-[#1890ff]'
              }`}>
                {currentUser.name.slice(0, 1)}
              </span>
              <span className="hidden lg:inline text-[12.5px] max-w-[195px] truncate">
                欢迎，{buyer ? state.tenant.companyName : currentSupplier.name}
              </span>
              <ChevronDown size={13} />
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-44 bg-white text-[#262626] border border-[#e8e8e8] rounded-[2px] shadow-xl py-1 z-50 text-[13px]">
                <button
                  type="button"
                  onClick={() => { setUserMenuOpen(false); setThemeOpen(true); }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 border-0 bg-transparent hover:bg-[#e6f7ff] hover:text-[var(--qqt-primary)] text-left"
                >
                  <Palette size={14} /> <span>整体风格</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setUserMenuOpen(false); navigate('personalSettings'); }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 border-0 bg-transparent hover:bg-[#e6f7ff] hover:text-[var(--qqt-primary)] text-left"
                >
                  <Settings size={14} /> <span>个人设置</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    resetAll();
                    notify('已恢复强盛科技全套初始演示单据');
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 border-0 bg-transparent hover:bg-[#fff7e6] text-[#d46b08] text-left"
                >
                  <RotateCcw size={14} /> <span>重置演示数据</span>
                </button>
                <div className="my-1 border-t border-[#f0f0f0]" />
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    navigate('home', null, buyer ? 'supplier' : 'buyer');
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 border-0 bg-transparent hover:bg-[#fff1f0] text-[#cf1322] text-left"
                >
                  <LogOut size={14} /> <span>切换至{buyer ? '供应商端' : '采购端'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Navigation: Side Tree OR Top Horizontal Bar (#11 P0-4) */}
      {prefs.navMode === 'top' ? (
        <TopNavStrip menus={menus} activeKey={pageKey} onSelect={key => navigate(key)} />
      ) : (
        <SidebarTree
          key={role}
          menus={menus}
          activeKey={pageKey}
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
          onSelect={key => navigate(key)}
          autoExpandFirst={prefs.autoExpandFirst}
        />
      )}

      {/* Main Content Area */}
      <main className="qqt-main">
        {prefs.multiTab && (
          <div className="qqt-tabbar">
            <button
              type="button"
              aria-label="向左滚动页签"
              onClick={() => tabScrollRef.current?.scrollBy({ left: -200, behavior: 'smooth' })}
              className="w-7 border-0 border-r border-[#f0f0f0] bg-white text-[#8c8c8c] hover:text-[#262626] grid place-items-center shrink-0"
            >
              <ChevronLeft size={14} />
            </button>
            <div ref={tabScrollRef} className="qqt-tabbar-scroll">
              {activeTabs.map(k => {
                const meta = getPageMeta(role, k);
                const isActive = k === pageKey;
                return (
                  <div
                    key={k}
                    ref={isActive ? activeTabElRef : null}
                    className={`qqt-ws-tab ${isActive ? 'is-active' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => navigate(k)}
                      className="border-0 bg-transparent text-inherit p-0 h-full inline-flex items-center"
                    >
                      {meta.label}
                    </button>
                    {k !== 'home' && (
                      <button
                        type="button"
                        aria-label={`关闭 ${meta.label}`}
                        onClick={e => { e.stopPropagation(); closeTab(k); }}
                        className="w-4 h-4 rounded-full border-0 bg-transparent text-[#8c8c8c] hover:bg-black/10 hover:text-[#262626] grid place-items-center p-0"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="向右滚动页签"
              onClick={() => tabScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' })}
              className="w-7 border-0 border-l border-[#f0f0f0] bg-white text-[#8c8c8c] hover:text-[#262626] grid place-items-center shrink-0"
            >
              <ChevronRight size={14} />
            </button>
            <div className="px-2.5 border-l border-[#f0f0f0] flex items-center bg-white">
              <QqtDropdown
                label="页签操作"
                items={[
                  {
                    label: '刷新当前页',
                    onClick: () => setPageRefreshNonce(n => n + 1),
                  },
                  {
                    label: '关闭当前页签',
                    disabled: pageKey === 'home',
                    onClick: () => closeTab(pageKey),
                  },
                  {
                    label: '关闭右侧页签',
                    disabled: activeTabs.indexOf(pageKey) === activeTabs.length - 1,
                    onClick: () => {
                      const idx = activeTabs.indexOf(pageKey);
                      setOpenTabs(prev => ({ ...prev, [role]: activeTabs.slice(0, idx + 1) }));
                    },
                  },
                  {
                    label: '关闭其他页签',
                    onClick: () => setOpenTabs(prev => ({ ...prev, [role]: pageKey === 'home' ? ['home'] : ['home', pageKey] })),
                  },
                  {
                    label: '关闭全部页签',
                    onClick: () => {
                      setOpenTabs(prev => ({ ...prev, [role]: ['home'] }));
                      navigate('home');
                    },
                  },
                ]}
              />
            </div>
          </div>
        )}

        <div className={`qqt-page-body ${prefs.contentWidth === 'fixed' ? 'max-w-[1440px] w-full mx-auto' : ''}`}>
          {renderPage?.(ctx, pageInstanceKey)}
        </div>
      </main>

      {/* Global Overlays & Authentic Enterprise Modals */}
      <QqtWatermark text={watermarkText} enabled={prefs.watermark} />
      <QqtToast toast={toast} onClear={() => setToast(null)} />

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        role={role}
        state={state}
        onNavigate={(rKey, dId) => navigate(rKey, dId)}
      />

      <QqtConfirmDialog
        open={Boolean(pendingNav)}
        title="离开编辑态确认"
        message="当前页面存在尚未保存的表单修改，确定切换至其他页面吗？"
        description="离开后未保存的草稿改动将会丢失。"
        tone="warning"
        confirmText="确认离开"
        cancelText="留在当前页"
        onClose={() => setPendingNav(null)}
        onConfirm={() => {
          const target = pendingNav;
          setPendingNav(null);
          if (target) performNavigate(target.nextPageKey, target.nextDocId, target.nextRole, target.options);
        }}
      />

      <ThemeDrawer
        open={themeOpen}
        onClose={() => setThemeOpen(false)}
        prefs={prefs}
        role={role}
        onUpdatePrefs={patch => setPrefs(old => ({ ...old, ...patch }))}
      />

      <LayImWidget
        openPanel={imPanelOpen}
        onClosePanel={() => setImPanelOpen(false)}
        activeChat={activeChat}
        onOpenChat={chat => setActiveChat(chat)}
        onCloseChat={() => setActiveChat(null)}
        currentUserLabel={buyer ? `${state.tenant.shortName}_${state.tenant.elsAccount}_${currentUser.subAccount}` : `${currentSupplier.shortName}_${currentSupplier.elsAccount}_1001`}
        contacts={imContacts}
        groups={state.imGroups}
        onSendMessage={handleSendImMessage}
        onCreateGroup={() => {
          const newGrp = {
            id: `IMG-${Date.now()}`,
            groupId: `GRP-${Date.now().toString().slice(-8)}`,
            name: `强盛采供临时协同群_${new Date().toTimeString().slice(0, 5)}`,
            owner: currentUser.accountCode,
            bizNo: '协同专群',
            bizType: '采供即时协同',
            createdTime: NOW_STR(),
            lastMsg: '协同群已创建，欢迎交流！',
            lastTime: NOW_STR(),
            messages: [{ sender: '系统提示', time: new Date().toTimeString().slice(0, 8), text: '协同专群已创建，所有消息自动归档备查。', self: false }],
          };
          commit(prev => {
            prev.imGroups.unshift(newGrp);
            return prev;
          });
          setActiveChat(newGrp);
          notify('已创建新的采供协同群');
        }}
      />

      <SmartServiceModal open={smartServiceOpen} onClose={() => setSmartServiceOpen(false)} />

      <SsoPortalModal
        portal={portalModal}
        onClose={() => setPortalModal(null)}
        notices={state.notices}
        onSelectNotice={id => setPortalModal({ type: 'notices', noticeId: id })}
        onNotify={notify}
      />

      {traceDocNo && (
        <DocTraceModal
          open={Boolean(traceDocNo)}
          currentNo={traceDocNo}
          chain={buildDocTraceChain(state, traceDocNo, role)}
          onClose={() => setTraceDocNo(null)}
          onNavigate={(rKey, dId) => navigate(rKey, dId)}
        />
      )}

      {bpmModal && (
        <BpmFlowModal
          open={Boolean(bpmModal)}
          docNo={bpmModal.docNo}
          bizType={bpmModal.bizType}
          status={bpmModal.status}
          logs={bpmModal.logs}
          actor={currentUser.accountCode}
          onDecisionDone={(mode, res) => {
            const syncMsg = res?.syncInfo ? `，已同步更新${res.syncInfo.entity}(${res.syncInfo.docNo})` : '';
            notify(`审批已${mode === 'approve' ? '通过' : '拒绝'}${syncMsg}`);
          }}
          onClose={() => setBpmModal(null)}
        />
      )}

      {previewModal && (
        <DocPreviewModal
          open={Boolean(previewModal)}
          file={previewModal.file}
          contract={previewModal.contract}
          onClose={() => setPreviewModal(null)}
        />
      )}

      {asnPrintDn && (
        <AsnPrintModal
          open={Boolean(asnPrintDn)}
          dn={asnPrintDn}
          onClose={() => setAsnPrintDn(null)}
        />
      )}
    </div>
  );
}
