import { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, ClipboardCheck, FileText, FolderKanban,
  PackageCheck, ShieldCheck, ShoppingCart, Truck, Wallet,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtEmpty } from '../../components/Primitives';
import { QqtStatusBadge, fmtNum } from '../../components/StatusBadge';
import { BUYER_ROUTE_MAP, SUPPLIER_ROUTE_MAP } from '../../data/menus';
import { useSrmStore } from '../../store/srmStore';

const KPI_COLORS = [
  'linear-gradient(135deg, #3886F5 0%, #5B9EFF 100%)',
  'linear-gradient(135deg, #F6885A 0%, #FFA378 100%)',
  'linear-gradient(135deg, #3BDBCC 0%, #25C4B5 100%)',
  'linear-gradient(135deg, #FACD64 0%, #F5B841 100%)',
];

export function HomeWorkbench({ ctx }) {
  const { role, currentSupplier, navigate, notify, openPortal, openBpmFlow } = ctx;
  const { state, commit } = useSrmStore();
  const buyer = role === 'buyer';
  const supEls = currentSupplier?.elsAccount || '31015852';

  const [bpmTab, setBpmTab] = useState('todo');
  const [quickModal, setQuickModal] = useState(false);
  const [quickDraft, setQuickDraft] = useState([]);
  const kpiScrollRef = useRef(null);

  const kpiCards = useMemo(() => {
    if (buyer) {
      const inTransit = state.deliveryNotes.filter(d => d.status === '发货在途').length;
      const arrived = state.deliveryNotes.filter(d => d.status === '已到货').length;
      const partialRecv = state.deliveryNotes.filter(d => d.status === '部分收货').length;
      const iqcChecking = state.incomingChecks.filter(c => c.status === '检测中').length;
      const addCostPending = state.addCosts.filter(a => a.status === '待确认').length;
      const poRejected = state.purchaseOrders.filter(p => ['供应商已拒绝', '待采购确认'].includes(p.orderStatus)).length;
      const reconPending = state.reconciliations.filter(r => ['待采购确认', '发票待确认'].includes(r.status)).length;
      const quaPending = state.quaReviews.filter(q => q.status === '未审查').length;
      return [
        { label: '到货管理(发货在途)', count: inTransit, route: 'arrivalManage', targetStatus: '发货在途', icon: Truck },
        { label: '收货管理(发货在途)', count: inTransit, route: 'receivingManage', targetStatus: '发货在途', icon: PackageCheck },
        { label: '收货管理(已到货)', count: arrived, route: 'receivingManage', targetStatus: '已到货', icon: PackageCheck },
        { label: '收货管理(部分收货)', count: partialRecv, route: 'receivingManage', targetStatus: '部分收货', icon: PackageCheck },
        { label: '来料检测(检测中)', count: iqcChecking, route: 'incomingChecks', targetStatus: '检测中', icon: ShieldCheck },
        { label: '附加费用(待确认)', count: addCostPending, route: 'addCosts', targetStatus: '待确认', icon: Wallet },
        { label: '异常订单(供方拒绝)', count: poRejected, route: 'purchaseOrders', targetStatus: '供应商已拒绝', icon: ShoppingCart },
        { label: '对账发票(待确认)', count: reconPending, route: 'reconciliations', targetStatus: '发票待确认', icon: FileText },
        { label: '资质审查(未审查)', count: quaPending, route: 'quaReview', targetStatus: '未审查', icon: ClipboardCheck },
      ];
    }

    const myPos = state.purchaseOrders.filter(p => p.supplierEls === supEls && p.publishStatus !== '未发布');
    const pendingPo = myPos.filter(p => ['待供应商确认', '部分确认'].includes(p.orderStatus)).length;
    const pendingTz = state.deliveryNotices.filter(t => t.supplierEls === supEls && ['待供应商确认', '采购已确认'].includes(t.status)).length;
    const pendingRfq = state.enquiries.filter(e => e.status === '报价中' && e.quotes.some(q => q.supplierEls === supEls && q.quoteStatus === '待报价')).length;
    const pendingRecon = state.reconciliations.filter(r => r.supplierEls === supEls && ['待供应商确认', '待开票'].includes(r.status)).length;
    const pendingCon = state.contracts.filter(c => c.supplierEls === supEls && c.status === '待供应商确认').length;
    const pendingZg = state.rectifications.filter(z => z.supplierEls === supEls && z.status === '整改中').length;
    return [
      { label: '销售订单(待确认)', count: pendingPo, route: 'purchaseOrders', targetStatus: '待供应商确认', icon: ShoppingCart },
      { label: '送货通知(待响应/发货)', count: pendingTz, route: 'deliveryNotices', targetStatus: '待供应商确认', icon: Truck },
      { label: '报价管理(待报价)', count: pendingRfq, route: 'enquiries', targetStatus: '待报价', icon: FileText },
      { label: '销售对账(待确认/开票)', count: pendingRecon, route: 'reconciliations', targetStatus: '待供应商确认', icon: Wallet },
      { label: '销售合同(待签署)', count: pendingCon, route: 'contracts', targetStatus: '待供应商确认', icon: FolderKanban },
      { label: '质量整改(待反馈8D)', count: pendingZg, route: 'rectifications', targetStatus: '整改中', icon: ShieldCheck },
    ];
  }, [buyer, state, supEls]);

  const todoBpm = state.bpmTasks.filter(t => t.box === 'todo');
  const unreadBpm = state.bpmTasks.filter(t => t.box === 'unread');

  const supplierCollabRows = useMemo(() => {
    if (buyer) return [];
    const list = [];
    state.purchaseOrders.filter(p => p.supplierEls === supEls && p.orderStatus === '待供应商确认').forEach(p => {
      list.push({ bizType: '销售订单确认', theme: `${p.poNo} · ${p.title}`, node: '待供应商确认交期与数量', time: p.poDate, route: 'purchaseOrders', id: p.id, status: p.orderStatus });
    });
    state.enquiries.filter(e => e.status === '报价中' && e.quotes.some(q => q.supplierEls === supEls && q.quoteStatus === '待报价')).forEach(e => {
      list.push({ bizType: '询价报价邀约', theme: `${e.rfqNo} · ${e.title}`, node: '待录入阶梯/含税报价', time: e.rfqDate, route: 'enquiries', id: e.id, status: '待报价' });
    });
    state.reconciliations.filter(r => r.supplierEls === supEls && ['待供应商确认', '待开票'].includes(r.status)).forEach(r => {
      list.push({ bizType: '销售对账协同', theme: `${r.reconNo} · 结算额 ¥${fmtNum(r.settlementAmount, 2)}`, node: r.status === '待开票' ? '待维护增值税专票' : '待核对收退货与扣款', time: r.endDate, route: 'reconciliations', id: r.id, status: r.status });
    });
    state.contracts.filter(c => c.supplierEls === supEls && c.status === '待供应商确认').forEach(c => {
      list.push({ bizType: '销售框架合同', theme: `${c.contractNo} · ${c.contractName}`, node: '待乙方e签宝确认', time: c.signDate, route: 'contracts', id: c.id, status: c.status });
    });
    return list;
  }, [buyer, state, supEls]);

  const supplierMetrics = useMemo(() => {
    if (buyer) return null;
    const myRecons = state.reconciliations.filter(r => r.supplierEls === supEls);
    const totalSettled = myRecons.reduce((s, r) => s + Number(r.settlementAmount || 0), 0);
    const pendingInvoice = myRecons.filter(r => r.invoiceStatus === '未开票').reduce((s, r) => s + Number(r.shouldInvoiceAmount || 0), 0);
    const inTransitAsn = state.deliveryNotes.filter(d => d.supplier_els === supEls && d.status === '发货在途').length;
    return { totalSettled, pendingInvoice, inTransitAsn };
  }, [buyer, state, supEls]);

  const routeMap = buyer ? BUYER_ROUTE_MAP : SUPPLIER_ROUTE_MAP;
  const quickKeys = state.quickApps?.[role] || [];
  const tableRows = buyer ? (bpmTab === 'todo' ? todoBpm : unreadBpm) : supplierCollabRows;

  return (
    <div className="space-y-3">
      {/* 上部通栏：待办业务 4色渐变 KPI 卡片流（平滑滚动 + 边缘悬浮翻页箭头，还原 Q3 01-首页工作台.png） */}
      <section className="qqt-card p-3.5 relative">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <h2 className="text-[14px] font-semibold m-0 text-[#262626]">待办业务</h2>
            {!buyer && supplierMetrics && (
              <div className="hidden md:flex items-center gap-4 text-[12px] text-[#595959] pl-3 border-l border-[#e8e8e8]">
                <span>本期对账总额：<strong className="font-mono text-[#262626]">¥{fmtNum(supplierMetrics.totalSettled, 2)}</strong></span>
                <span>待开票金额：<strong className="font-mono text-[#fa8c16]">¥{fmtNum(supplierMetrics.pendingInvoice, 2)}</strong></span>
                <span>在途ASN：<strong className="font-mono text-[#1890ff]">{supplierMetrics.inTransitAsn} 票</strong></span>
              </div>
            )}
          </div>
          <span className="text-[11.5px] text-[#8c8c8c]">点击卡片直达对应状态列表</span>
        </div>

        <div className="relative group">
          <button
            type="button"
            aria-label="向左滚动待办卡片"
            onClick={() => kpiScrollRef.current?.scrollBy({ left: -260, behavior: 'smooth' })}
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-7 h-16 rounded-r bg-white/90 hover:bg-white border border-l-0 border-[#e8e8e8] shadow-sm grid place-items-center text-[#595959] opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <ChevronLeft size={16} />
          </button>

          <div ref={kpiScrollRef} className="qqt-kpi-strip pr-8">
            {kpiCards.map((card, idx) => {
              const Icon = card.icon;
              const bg = KPI_COLORS[idx % KPI_COLORS.length];
              return (
                <button
                  key={card.label}
                  type="button"
                  style={{ background: bg }}
                  onClick={() => navigate(card.route, null, role, { status: card.targetStatus })}
                  className="qqt-kpi-card"
                >
                  <div className="w-full flex items-start justify-between">
                    <span className="qqt-kpi-icon">
                      <Icon size={17} />
                    </span>
                    <span className="text-[26px] font-bold leading-none font-mono">{card.count}</span>
                  </div>
                  <div className="text-[13px] font-medium truncate w-full">{card.label}</div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-label="向右滚动待办卡片"
            onClick={() => kpiScrollRef.current?.scrollBy({ left: 260, behavior: 'smooth' })}
            className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-7 h-16 rounded-l bg-white/95 hover:bg-white border border-r-0 border-[#e8e8e8] shadow-sm grid place-items-center text-[#595959] hover:text-[var(--qqt-primary)]"
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </section>

      {/* 下部主次双栏：左宽审批/协同任务 + 右窄快捷应用与平台公告 */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-3 items-start">
        <section className="qqt-card min-h-[400px] flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#e8e8e8]">
            <div className="flex items-center gap-3">
              {buyer ? (
                <>
                  <button
                    type="button"
                    onClick={() => setBpmTab('todo')}
                    className={`px-3.5 h-8 rounded-[3px] border-0 text-[13px] font-medium ${
                      bpmTab === 'todo' ? 'bg-[var(--qqt-primary)] text-white' : 'bg-transparent text-[#595959] hover:text-[var(--qqt-primary)]'
                    }`}
                  >
                    待办审批 ({todoBpm.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBpmTab('unread')}
                    className={`px-3.5 h-8 rounded-[3px] border-0 text-[13px] font-medium ${
                      bpmTab === 'unread' ? 'bg-[var(--qqt-primary)] text-white' : 'bg-transparent text-[#595959] hover:text-[var(--qqt-primary)]'
                    }`}
                  >
                    待阅审批 (<span className={bpmTab === 'unread' ? 'text-white' : 'text-[#ff4d4f]'}>{unreadBpm.length}</span>)
                  </button>
                </>
              ) : (
                <span className="px-3.5 h-8 rounded-[3px] bg-[var(--qqt-primary)] text-white inline-flex items-center text-[13px] font-medium">
                  协同待办事项 ({supplierCollabRows.length})
                </span>
              )}
            </div>
            <QqtButton onClick={() => navigate(buyer ? (bpmTab === 'todo' ? 'bpmTodo' : 'bpmUnread') : 'messages')}>更 多</QqtButton>
          </div>

          <div className="qqt-table-wrap border-t-0 flex-1">
            <table className="qqt-table !w-full table-fixed">
              <thead>
                <tr>
                  <th className="w-[136px]">审批/业务类型</th>
                  <th>流程主题</th>
                  <th className="w-[168px]">节点名称</th>
                  <th className="w-[146px]">节点到达时间</th>
                  {buyer && <th className="w-[82px] text-center">操作</th>}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((item, idx) => (
                  <tr
                    key={item.id || idx}
                    onClick={() => item.route && navigate(item.route, item.bizNo || item.id)}
                    className="cursor-pointer"
                  >
                    <td title={item.bizType}>{item.bizType}</td>
                    <td title={item.theme}>
                      <button type="button" className="qqt-link max-w-full truncate">
                        <span className="truncate">{item.theme}</span>
                      </button>
                    </td>
                    <td title={item.currentNode || item.node}>{item.currentNode || item.node}</td>
                    <td className="font-mono text-[#8c8c8c] text-[12px]">{item.arriveTime || item.time}</td>
                    {buyer && (
                      <td className="text-center" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => openBpmFlow?.({ docNo: item.bizNo, bizType: item.bizType, status: item.status, logs: item.logs })}
                          className="qqt-link text-[12px]"
                        >
                          {bpmTab === 'todo' ? '办理' : '查看'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {tableRows.length === 0 && <QqtEmpty text="暂无数据" />}
          </div>
        </section>

        <div className="space-y-3">
          {/* 快捷应用 */}
          <section className="qqt-card p-3.5 min-h-[200px]">
            <div className="flex items-center justify-between pb-2.5 border-b border-[#f0f0f0] mb-3">
              <h2 className="text-[14px] font-semibold m-0">快捷应用</h2>
              <QqtButton
                onClick={() => {
                  setQuickDraft(quickKeys);
                  setQuickModal(true);
                }}
              >
                设 置
              </QqtButton>
            </div>
            {quickKeys.length === 0 ? (
              <QqtEmpty text="暂无数据" />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {quickKeys.map(k => {
                  const meta = routeMap[k];
                  if (!meta) return null;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => navigate(k)}
                      className="h-9 px-2.5 rounded-[2px] border border-[#e8e8e8] bg-[#fafafa] hover:border-[var(--qqt-primary)] hover:text-[var(--qqt-primary)] hover:bg-[#f0f7ff] text-left text-[12.5px] truncate"
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 平台公告 */}
          <section className="qqt-card p-3.5 min-h-[188px]">
            <div className="flex items-center justify-between pb-2.5 border-b border-[#f0f0f0] mb-2">
              <h2 className="text-[14px] font-semibold m-0">平台公告</h2>
              <QqtButton onClick={() => openPortal?.({ type: 'notices', noticeId: null })}>更 多</QqtButton>
            </div>
            <div className="divide-y divide-[#f5f5f5]">
              {state.notices.map(n => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openPortal?.({ type: 'notices', noticeId: n.id })}
                  className="w-full py-2 flex items-center gap-2 border-0 bg-transparent text-left hover:bg-[#fafafa]"
                >
                  <span className="px-1 py-0.5 bg-[#bfbfbf] text-white text-[10.5px] leading-none rounded-[2px] shrink-0">常</span>
                  <span className="flex-1 text-[12.5px] text-[var(--qqt-primary)] truncate">{n.title}</span>
                  <span className="text-[12px] text-[#8c8c8c] font-mono shrink-0">{n.date.slice(5).replace('-', '/')}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>

      {quickModal && (
        <QqtDialog
          open={quickModal}
          title="快捷应用设置"
          width={680}
          onClose={() => setQuickModal(false)}
          footer={
            <>
              <QqtButton onClick={() => setQuickModal(false)}>取消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  commit(prev => {
                    prev.quickApps[role] = quickDraft;
                    return prev;
                  });
                  setQuickModal(false);
                  notify('快捷应用配置已保存');
                }}
              >
                保存
              </QqtButton>
            </>
          }
        >
          <div className="grid grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto">
            {Object.values(routeMap)
              .filter(m => m.key !== 'home' && m.key !== 'personalSettings')
              .map(m => (
                <label key={m.key} className="flex items-center gap-2 p-2 border border-[#f0f0f0] rounded hover:bg-[#fafafa] cursor-pointer text-[12.5px]">
                  <QqtCheckbox
                    label={m.label}
                    checked={quickDraft.includes(m.key)}
                    onChange={checked =>
                      setQuickDraft(old => (checked ? [...old, m.key] : old.filter(x => x !== m.key)))
                    }
                  />
                  <span className="truncate">{m.label}</span>
                </label>
              ))}
          </div>
        </QqtDialog>
      )}
    </div>
  );
}
