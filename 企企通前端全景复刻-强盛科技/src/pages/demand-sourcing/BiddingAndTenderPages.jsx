import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Award, Clock, Eye, Gavel, History, KeyRound, Layers, Plus,
  Send, ShieldAlert, TrendingDown, UserCheck,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtEmpty, QqtSelect, QqtSwitch } from '../../components/Primitives';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtSteps, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog, checkSupplierFrozen, getActor, nextDocNo, NOW_STR,
  pushMessage, resolveSupplier, selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';
import {
  calcStepDelta, calcTenderSaving, computeEbiddingRankings, computeEvalScores,
  detectCollusion, formatCountdown, grossToNet, recomputeRegReferenceFlags, validateEbidPrice,
} from './sourcingCalculators';

function PinkCell({ children }) {
  return (
    <div className="-mx-2 -my-1 px-2 py-1 bg-[#fdeeee] border-l-2 border-[#ffccc7] rounded-[1px]">
      <span className="text-[#a8071a] font-medium">{children || '—'}</span>
    </div>
  );
}

/**
 * SSR 安全实时倒计时 Hook（严格仅在客户端 useEffect 内启动 setInterval）
 */
function useEbidCountdown(isRunning, seedSeconds = 0, resetKey = '') {
  const [sec, setSec] = useState(() => (isRunning ? Math.max(0, Number(seedSeconds) || 0) : 0));

  useEffect(() => {
    setSec(isRunning ? Math.max(0, Number(seedSeconds) || 0) : 0);
  }, [isRunning, seedSeconds, resetKey]);

  useEffect(() => {
    if (!isRunning || typeof window === 'undefined') return undefined;
    const timer = window.setInterval(() => {
      setSec(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, resetKey]);

  return [sec, setSec];
}

/* ============================================================================
 * 1. 电子竞价（采购端 BuyerEbiddingsPage & 供方端 SupplierEbiddingsPage）
 *    - 修复 P0-DS01/DS02/DS08 & #13 P1-QA10：
 *      1) 真实 setInterval 倒计时（SSR安全）+ 末 3 分钟出价自动顺延 +5 分钟且 curDelayCount+1
 *      2) 严格步幅/起拍价/方向及供应商冻结校验
 *      3) 按 quoteMode 区分【逐条竞价】(按行排榜与按行授标) vs 【打包竞价】(按总价排榜)
 *      4) 修复供方竞价状态 Tab 计数穿帮（互斥状态映射，绝不重复计数）
 *      5) 确认项支持供方逐条单选回写；采购新建升级为 4 步向导；分离授标与生成价格记录并回写需求池
 * ============================================================================ */

const EBID_STATUS_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '待应标', label: '待应标' },
  { key: '待竞价', label: '待竞价' },
  { key: '竞价中', label: '竞价中' },
  { key: '竞价结束', label: '竞价结束' },
  { key: '已授标', label: '已授标' },
  { key: '已流标', label: '已流标' },
  { key: '已建新轮次', label: '已建新轮次' },
  { key: '已作废', label: '已作废' },
  { key: '已悔标', label: '已悔标' },
];

function BuyerEbiddingHallView({ eb, onBack, onCreateNewRound, onAwardEb, onGenPrice, ctx }) {
  const { commit } = useSrmStore();
  const actor = getActor(ctx);
  const rankings = useMemo(() => computeEbiddingRankings(eb), [eb]);
  const [countdownSec] = useEbidCountdown(
    eb.status === '竞价中',
    eb.remainingSec ?? 175,
    `${eb.id}_${eb.curDelayCount}_${eb.remainingSec}`
  );

  const handleSimulateBid = () => {
    const canDelay = eb.delayRule !== '不允许延期' && countdownSec <= 180 && (eb.curDelayCount || 0) < (eb.maxDelayCount || 5);
    commit(prev => {
      const t = prev.ebiddings.find(x => x.id === eb.id);
      if (!t) return prev;
      const firstIt = t.items[0];
      if (!firstIt) return prev;
      const targetSup = t.suppliers.find(s => s.acceptStatus === '已应标') || t.suppliers[0];
      if (!targetSup) return prev;
      const step = calcStepDelta(firstIt.currentBest || firstIt.startPrice, t.stepValue, t.stepUnit);
      const nextPrice = t.bidType === '正向竞价'
        ? Number(((firstIt.currentBest || firstIt.startPrice) + step).toFixed(2))
        : Number(Math.max(0.1, (firstIt.currentBest || firstIt.startPrice) - step).toFixed(2));

      targetSup.linePrices = { ...(targetSup.linePrices || {}), [firstIt.materialCode]: nextPrice };
      firstIt.currentBest = nextPrice;
      firstIt.bestSupplierEls = targetSup.supplierEls;
      targetSup.latestTotal = t.items.reduce(
        (sum, it) => sum + (Number(targetSup.linePrices?.[it.materialCode]) || 0) * (Number(it.qty) || 0),
        0
      );

      if (canDelay) {
        t.curDelayCount = (t.curDelayCount || 0) + 1;
        t.remainingSec = Math.max(countdownSec, 60) + 300;
      }
      const nextRanks = computeEbiddingRankings(t);
      for (const br of nextRanks.bundleRankings) {
        const sObj = t.suppliers.find(s => s.supplierEls === br.supplierEls);
        if (sObj) sObj.rank = br.rank;
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/ebidding/simBid',
        content: `竞价大厅模拟出价：${targetSup.supplierName} 对 ${firstIt.materialCode} 出价 ¥${nextPrice.toFixed(2)}${canDelay ? '（触发末3分钟自动顺延+5分钟）' : ''}`,
        docNo: t.ebNo,
        actionType: '实时出价',
      });
      return prev;
    });
    ctx?.notify?.(
      canDelay
        ? '收到最新梯度出价！已触发末 3 分钟防狙击自动顺延（+5分钟，顺延次数 +1）'
        : '收到供应商最新梯度出价，实时排榜与节支数据已刷新'
    );
  };

  return (
    <QqtDetailShell
      title={`竞价大厅 · ${eb.ebNo} 第${eb.roundNo}轮`}
      subtitle={`${eb.bidMethod} · ${eb.bidType} · ${eb.quoteMode} · ${eb.delayRule}`}
      status={eb.status}
      copyValue={eb.ebNo}
      onBack={onBack}
      actions={[
        eb.status === '竞价中' && {
          label: '模拟供方出价(验证顺延)',
          tone: 'default',
          icon: TrendingDown,
          onClick: handleSimulateBid,
        },
        eb.status === '竞价中' && {
          label: '结束本轮竞价',
          tone: 'warning',
          onClick: () => {
            commit(prev => {
              const t = prev.ebiddings.find(x => x.id === eb.id);
              if (t) {
                t.status = '竞价结束';
                t.remainingSec = 0;
              }
              return prev;
            });
            ctx?.notify?.(`竞价单 ${eb.ebNo} 已收盘结束，可执行授标或发起新轮次`);
          },
        },
        { label: '发起新轮次', tone: 'default', onClick: () => onCreateNewRound(eb) },
        eb.status !== '已授标' && {
          label: rankings.isPerItem ? '一键按行授标榜首' : '一键打包授标榜首',
          tone: 'primary',
          icon: Award,
          onClick: () => onAwardEb(eb, rankings.isPerItem ? null : rankings.bundleRankings[0]),
        },
        eb.status === '已授标' && {
          label: eb.priceGenerated ? '已生成价格记录' : '生成价格记录(PC)',
          tone: 'primary',
          disabled: Boolean(eb.priceGenerated),
          onClick: () => onGenPrice(eb),
        },
      ]}
    >
      <div className="p-4 space-y-4 bg-[#f5f7fa]">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="bg-white border border-[#e8e8e8] rounded p-3.5">
            <div className="text-[12px] text-[#8c8c8c] flex items-center gap-1"><Clock size={13} /> 实时竞拍倒计时与顺延监控</div>
            <div className={`text-[22px] font-bold font-mono mt-1 ${countdownSec <= 180 && eb.status === '竞价中' ? 'text-[#cf1322]' : 'text-[#0958d9]'}`}>
              {eb.status === '竞价中' ? formatCountdown(countdownSec) : '00:00:00 (已收盘)'}
            </div>
            <div className="text-[11.5px] text-[#595959] mt-1">
              自动顺延：{eb.curDelayCount || 0}/{eb.maxDelayCount || 0} 次
              {countdownSec <= 180 && eb.status === '竞价中' && eb.delayRule !== '不允许延期' && (
                <span className="ml-1 text-[#cf1322] font-medium">· 末3分钟顺延窗口</span>
              )}
            </div>
          </div>
          <div className="bg-white border border-[#e8e8e8] rounded p-3.5">
            <div className="text-[12px] text-[#8c8c8c]">起拍控制总额（含税）</div>
            <div className="text-[20px] font-bold font-mono mt-1">¥{rankings.startTotalGross.toLocaleString()}</div>
            <div className="text-[11.5px] text-[#8c8c8c] mt-1">调价步幅：{eb.stepValue} {eb.stepUnit}</div>
          </div>
          <div className="bg-white border border-[#e8e8e8] rounded p-3.5">
            <div className="text-[12px] text-[#8c8c8c]">{rankings.isPerItem ? '逐行最优汇总总额' : '当前全场最优打包总价'}</div>
            <div className="text-[20px] font-bold font-mono text-[#389e0d] mt-1">¥{rankings.bestTotal.toLocaleString()}</div>
            <div className="text-[11.5px] text-[#389e0d] mt-1">
              {rankings.isPerItem ? `共 ${eb.items?.length || 0} 个物料行独立排榜` : `领先供方：${rankings.bundleRankings[0]?.supplierName || '—'}`}
            </div>
          </div>
          <div className="bg-white border border-[#e8e8e8] rounded p-3.5">
            <div className="text-[12px] text-[#8c8c8c]">实时动态节支战果</div>
            <div className="text-[20px] font-bold font-mono text-[#0958d9] mt-1">¥{rankings.totalSaving.toLocaleString()} ({rankings.savingPct}%)</div>
            <div className="text-[11.5px] text-[#595959] mt-1">报价模式：<strong>{eb.quoteMode}</strong></div>
          </div>
        </div>

        {rankings.isPerItem ? (
          <div className="space-y-3">
            {(eb.items || []).map(it => {
              const lineRank = rankings.perItemRankings[it.materialCode];
              return (
                <div key={it.materialCode} className="bg-white border border-[#e8e8e8] rounded p-3.5 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="text-[13px] font-semibold">
                      <span className="font-mono text-[#0958d9] mr-2">{it.materialCode}</span>
                      <span>{it.materialName}</span>
                      <span className="ml-3 text-[12px] font-normal text-[#595959]">
                        数量：{it.qty} {it.unit} · 起拍价：¥{Number(it.startPrice).toFixed(2)} · 当前最优：<strong className="text-[#389e0d]">¥{Number(lineRank?.bestPrice || it.startPrice).toFixed(2)}</strong>
                      </span>
                    </div>
                    {it.awardSupplierEls && <QqtStatusBadge value={`已授标: ${it.awardSupplierEls}`} tone="success" />}
                  </div>
                  <div className="qqt-table-wrap">
                    <table className="qqt-table">
                      <thead>
                        <tr>
                          <th className="w-16 text-center">行排名</th>
                          <th>供应商名称</th>
                          <th className="w-24 text-center">应标状态</th>
                          <th className="text-right">最新含税单价</th>
                          <th className="text-right">本行含税总额</th>
                          <th className="w-28 text-center">按行授标</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(lineRank?.entries || []).map((e, idx) => (
                          <tr key={e.supplierEls}>
                            <td className="text-center font-bold">
                              <span className={`inline-block w-6 h-6 leading-6 rounded-full text-[12px] ${idx === 0 ? 'bg-[#faad14] text-white' : 'bg-[#f0f0f0] text-[#595959]'}`}>
                                {e.rank}
                              </span>
                            </td>
                            <td>
                              <span className="font-medium">{e.supplierName}</span>
                              <span className="ml-2 font-mono text-[11px] text-[#8c8c8c]">({e.supplierEls})</span>
                            </td>
                            <td className="text-center"><QqtStatusBadge value={e.acceptStatus} /></td>
                            <td className="text-right font-mono font-semibold text-[#389e0d]">¥{e.unitPrice.toFixed(2)}</td>
                            <td className="text-right font-mono font-semibold text-[#0958d9]">¥{e.lineTotal.toLocaleString()}</td>
                            <td className="text-center">
                              <button
                                type="button"
                                disabled={eb.status === '已授标'}
                                onClick={() => onAwardEb(eb, e, it.materialCode)}
                                className="qqt-link font-semibold"
                              >
                                {it.awardSupplierEls === e.supplierEls ? '已选定' : '授标本行'}
                              </button>
                            </td>
                          </tr>
                        ))}
                        {(!lineRank?.entries || lineRank.entries.length === 0) && (
                          <tr><td colSpan={6}><QqtEmpty text="该物料行暂无供应商出价记录" /></td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white border border-[#e8e8e8] rounded p-3.5">
              <div className="font-semibold text-[13.5px] mb-2.5">打包竞价实时夺标排行榜</div>
              <div className="qqt-table-wrap">
                <table className="qqt-table">
                  <thead>
                    <tr>
                      <th className="w-16 text-center">排名</th>
                      <th>供应商名称</th>
                      <th className="w-24 text-center">应标状态</th>
                      <th className="text-right">打包含税总额</th>
                      <th className="w-24 text-center">定标操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankings.bundleRankings.map((s, idx) => (
                      <tr key={s.supplierEls}>
                        <td className="text-center font-bold">
                          <span className={`inline-block w-6 h-6 leading-6 rounded-full text-[12px] ${idx === 0 ? 'bg-[#faad14] text-white' : 'bg-[#f0f0f0] text-[#595959]'}`}>
                            {s.rank}
                          </span>
                        </td>
                        <td>
                          <div className="font-medium">{s.supplierName}</div>
                          <div className="text-[11px] font-mono text-[#8c8c8c]">ELS: {s.supplierEls}</div>
                        </td>
                        <td className="text-center"><QqtStatusBadge value={s.acceptStatus} /></td>
                        <td className="text-right font-mono font-semibold text-[#0958d9]">¥{(s.effectiveTotal || 0).toLocaleString()}</td>
                        <td className="text-center">
                          <button
                            type="button"
                            disabled={eb.status === '已授标' || s.effectiveTotal <= 0}
                            onClick={() => onAwardEb(eb, s)}
                            className="qqt-link font-semibold"
                          >
                            授标
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-[#e8e8e8] rounded p-3.5">
              <div className="font-semibold text-[13.5px] mb-2.5">竞价标的物明细</div>
              <div className="qqt-table-wrap">
                <table className="qqt-table">
                  <thead>
                    <tr>
                      <th>物料编码</th>
                      <th>物料名称</th>
                      <th className="text-right">数量</th>
                      <th className="text-right">起拍单价</th>
                      <th className="text-right">当前最优单价</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(eb.items || []).map(it => (
                      <tr key={it.lineNo}>
                        <td className="font-mono">{it.materialCode}</td>
                        <td>{it.materialName}</td>
                        <td className="text-right">{it.qty} {it.unit}</td>
                        <td className="text-right font-mono text-[#8c8c8c]">¥{Number(it.startPrice).toFixed(2)}</td>
                        <td className="text-right font-mono font-bold text-[#389e0d]">¥{Number(it.currentBest).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </QqtDetailShell>
  );
}

export function BuyerEbiddingsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [mode, setMode] = useState('list'); // 'list' | 'detail' | 'hall' | 'create'
  const [activeId, setActiveId] = useState(null);
  const [detailTab, setDetailTab] = useState('basic');
  const [createStep, setCreateStep] = useState(0);
  const [draft, setDraft] = useState(null);
  const [matPickerOpen, setMatPickerOpen] = useState(false);
  const [supPickerOpen, setSupPickerOpen] = useState(false);
  const [confirmState, setConfirmState] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.ebiddings,
    (e, id) => e.id === id || e.ebNo === id,
    hit => {
      setActiveId(hit.id);
      setMode('detail');
    },
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const curEb = useMemo(
    () => state.ebiddings.find(e => e.id === activeId),
    [state.ebiddings, activeId]
  );

  const openCreate = existing => {
    if (existing) {
      setDraft(structuredClone(existing));
    } else {
      const ebNo = nextDocNo('EB', state.ebiddings.map(e => e.ebNo));
      setDraft({
        id: `EB-${Date.now()}`,
        ebNo,
        roundNo: 1,
        title: '强盛100W折叠脚AC五金插脚与Type-C母座反向电子竞价单',
        templateName: '英式反向降价模板',
        bidMethod: '英式竞价',
        bidType: '反向竞价',
        quoteMode: '逐条竞价',
        status: '新建',
        approvalStatus: '未审批',
        resultApproval: '未审批',
        category: '连接器与安规五金',
        companyCode: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
        purchaseOrg: orgOpts.purchaseOrgs[1]?.value || orgOpts.purchaseOrgs[0]?.value || 'C02_智能充电事业部采购部',
        purchaseGroup: orgOpts.purchaseGroups[2]?.value || orgOpts.purchaseGroups[0]?.value || 'Z03_精密结构与连接器线材组',
        owner: actor,
        startMode: '自动启动',
        startTime: `${TODAY} 14:00:00`,
        durationMin: 45,
        endTime: `${TODAY} 14:45:00`,
        remainingSec: 2700,
        intervalMin: 2,
        stepValue: 0.15,
        stepUnit: '金额(元)',
        delayRule: '结束前3分钟出价自动顺延5分钟',
        maxDelayCount: 5,
        curDelayCount: 0,
        startTotalGross: 84000,
        paymentTerms: '月结60天(60 DAYS AMS)',
        priceGenerated: false,
        items: [
          { lineNo: 1, materialCode: 'STR-PIN-CNUS', materialName: '折叠式国标/美规AC插脚组件', spec: 'H65黄铜镀亮镍 / 3C&UL认证', factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂', storageLocation: orgOpts.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓', qty: 30000, unit: '套', startPrice: 2.80, currentBest: 2.80, bestSupplierEls: '', awardSupplierEls: '' },
        ],
        suppliers: [
          { supplierEls: '31048205', erpCode: 'V20260104', supplierName: '苏州领益精密模塑科技有限公司', collabMode: 'SRM协同', acceptStatus: '待应标', linePrices: {}, latestTotal: 0, rank: 1 },
          { supplierEls: '31037902', erpCode: 'V20260103', supplierName: '东莞立讯精密线缆组件有限公司', collabMode: 'SRM协同', acceptStatus: '待应标', linePrices: {}, latestTotal: 0, rank: 2 },
        ],
        confirmItems: [
          { seq: 1, supplierEls: 'ALL', supplierName: '全部受邀供方', acceptStatus: '待确认', desc: '承诺耐压3000V安规零击穿及模具寿命保障', required: '是', inputType: '单选', options: '同意/不同意', result: '待回复' },
        ],
        files: [],
        awardOpinions: [],
        collusionLogs: [],
      });
    }
    setCreateStep(0);
    setMode('create');
  };

  const handleCreateNewRound = eb => {
    const newId = `EB-R-${Date.now()}`;
    const nextRound = (Number(eb.roundNo) || 1) + 1;
    commit(prev => {
      const old = prev.ebiddings.find(x => x.id === eb.id);
      if (old) old.status = '已建新轮次';
      prev.ebiddings.unshift({
        ...structuredClone(eb),
        id: newId,
        roundNo: nextRound,
        status: '竞价中',
        curDelayCount: 0,
        remainingSec: (Number(eb.durationMin) || 45) * 60,
        priceGenerated: false,
        title: `${eb.title.replace(/\(第\d+轮\)$/, '')}(第${nextRound}轮)`,
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/ebidding/newRound',
        content: `复用竞价单号 ${eb.ebNo} 创建第 ${nextRound} 轮竞价（原轮次置为已建新轮次）`,
        docNo: eb.ebNo,
        actionType: '创建新轮次',
      });
      return prev;
    });
    setActiveId(newId);
    ctx?.notify?.(`已复用竞价单号 ${eb.ebNo} 创建第 ${nextRound} 轮竞价（原轮次已置为【已建新轮次】）`);
  };

  const handleAwardEb = (eb, winnerSup, materialCode = null) => {
    const rankings = computeEbiddingRankings(eb);
    commit(prev => {
      const target = prev.ebiddings.find(x => x.id === eb.id);
      if (!target) return prev;

      if (rankings.isPerItem) {
        if (materialCode && winnerSup) {
          const it = target.items.find(i => i.materialCode === materialCode);
          if (it) it.awardSupplierEls = winnerSup.supplierEls;
          const allAwarded = target.items.every(i => i.awardSupplierEls);
          if (allAwarded) {
            target.status = '已授标';
            target.resultApproval = '审批通过';
          }
        } else {
          // 一键按行授标每行榜首
          for (const it of target.items) {
            const top = rankings.perItemRankings[it.materialCode]?.entries?.[0];
            if (top) {
              it.awardSupplierEls = top.supplierEls;
              it.currentBest = top.unitPrice;
            }
          }
          target.status = '已授标';
          target.resultApproval = '审批通过';
        }
        const winSet = new Set(target.items.map(i => i.awardSupplierEls).filter(Boolean));
        target.suppliers.forEach(s => {
          if (target.status === '已授标') {
            s.acceptStatus = winSet.has(s.supplierEls) ? '已授标' : '未中标';
          }
        });
      } else {
        const win = winnerSup || rankings.bundleRankings[0];
        if (!win) return prev;
        target.status = '已授标';
        target.resultApproval = '审批通过';
        target.items.forEach(it => { it.awardSupplierEls = win.supplierEls; });
        target.suppliers.forEach(s => {
          s.acceptStatus = s.supplierEls === win.supplierEls ? '已授标' : '未中标';
        });
      }

      // 若已授标，同步回写上游需求池行为【竞价完成】
      if (target.status === '已授标') {
        for (const pr of prev.purchaseRequests || []) {
          for (const ln of pr.items || []) {
            if (ln.linkedEb === target.ebNo) ln.lineStatus = '竞价完成';
          }
        }
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/ebidding/award',
          content: `电子竞价单 ${target.ebNo} 完成授标（模式：${target.quoteMode}），并同步回写需求池为【竞价完成】`,
          docNo: target.ebNo,
          actionType: '竞价授标',
        });
      }
      return prev;
    });
    ctx?.notify?.(
      materialCode
        ? `已将物料 ${materialCode} 授标给【${winnerSup?.supplierName}】（全部物料行授标后自动转【已授标】）`
        : `竞价单 ${eb.ebNo} 授标完成并回写需求池【竞价完成】！如需同步价格台账请点击【生成价格记录】`
    );
  };

  const handleGenPriceRecords = eb => {
    if (eb.status !== '已授标') {
      ctx?.notify?.('请先在竞价大厅完成授标后再生成价格记录(PC)', 'warn');
      return;
    }
    if (eb.priceGenerated) {
      ctx?.notify?.('该竞价单已生成生效价格主数据(PC)，请勿重复生成', 'warn');
      return;
    }
    let createdCnt = 0;
    commit(prev => {
      const target = prev.ebiddings.find(x => x.id === eb.id);
      if (!target) return prev;
      for (const it of target.items || []) {
        const winEls = it.awardSupplierEls || it.bestSupplierEls || target.suppliers.find(s => s.acceptStatus === '已授标')?.supplierEls;
        const winSup = target.suppliers.find(s => s.supplierEls === winEls);
        const pg = Number(winSup?.linePrices?.[it.materialCode] || it.currentBest || it.startPrice);
        if (!winSup || pg <= 0) continue;
        const pcNo = nextDocNo('PC', prev.priceRecords.map(p => p.recordNo));
        prev.priceRecords.unshift({
          id: `PC-EB-${Date.now()}-${it.lineNo}`,
          recordNo: pcNo,
          recordType: '标准',
          status: '生效',
          approvalStatus: '审批通过',
          supplierEls: winSup.supplierEls,
          supplierName: winSup.supplierName,
          purchaseOrg: target.purchaseOrg,
          purchaseGroup: target.purchaseGroup,
          companyCode: target.companyCode,
          factory: it.factory,
          materialCode: it.materialCode,
          materialName: it.materialName,
          currency: '人民币',
          taxCode: 'J13',
          taxRate: 13,
          priceNet: grossToNet(pg, 13),
          priceGross: pg,
          priceUnit: 1,
          minOrderQty: 1000,
          minPackQty: 100,
          leadDays: 7,
          validFrom: TODAY,
          validTo: '2027-11-30',
          ladderText: `电子竞价第${target.roundNo}轮中标价`,
          sourceDocNo: target.ebNo,
          remark: '竞价授标生成生效价格主数据',
          createdBy: actor,
          createdDate: NOW_STR(),
          updatedBy: actor,
          updatedDate: NOW_STR(),
          erpSync: '同步成功',
          erpMsg: 'EB_PC',
        });
        createdCnt += 1;
      }
      target.priceGenerated = true;
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/ebidding/genPrice',
        content: `竞价单 ${target.ebNo} 生成 ${createdCnt} 条生效价格记录(PC)`,
        docNo: target.ebNo,
        actionType: '生成价格记录',
      });
      return prev;
    });
    ctx?.notify?.(`已成功沉淀 ${createdCnt} 条生效价格主数据(PC)`);
  };

  if (mode === 'create' && draft) {
    const computedStartTotal = Number(
      (draft.items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.startPrice) || 0), 0).toFixed(2)
    );
    const saveEbDraft = publishNow => {
      if (!draft.title?.trim() || !(draft.items || []).length) {
        ctx?.notify?.('请完善竞价主题并至少配置 1 行竞价物料', 'warn');
        return;
      }
      if (publishNow && !(draft.suppliers || []).length) {
        ctx?.notify?.('请至少选择 1 家受邀竞价供应商', 'warn');
        setCreateStep(2);
        return;
      }
      const saved = {
        ...draft,
        startTotalGross: computedStartTotal,
        remainingSec: (Number(draft.durationMin) || 45) * 60,
        status: publishNow ? '竞价中' : '新建',
        approvalStatus: publishNow ? '审批通过' : '未审批',
      };
      commit(prev => {
        const idx = prev.ebiddings.findIndex(x => x.id === saved.id);
        if (idx >= 0) prev.ebiddings[idx] = saved;
        else prev.ebiddings.unshift(saved);
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/ebidding/save',
          content: `${publishNow ? '发布开启' : '保存草稿'}竞价单 ${saved.ebNo}（${saved.items.length}行物料，起拍总额 ¥${computedStartTotal.toLocaleString()}）`,
          docNo: saved.ebNo,
          actionType: publishNow ? '发布竞价' : '保存草稿',
        });
        return prev;
      });
      setActiveId(saved.id);
      setMode(publishNow ? 'hall' : 'detail');
      ctx?.notify?.(publishNow ? `竞价单 ${saved.ebNo} 已正式发布开启` : `竞价单 ${saved.ebNo} 草稿已保存`);
    };

    return (
      <QqtDetailShell
        title={`新建/编辑电子竞价单 · ${draft.ebNo}`}
        subtitle={`第 ${draft.roundNo} 轮 · 起拍总额 ¥${computedStartTotal.toLocaleString()}`}
        status={draft.status}
        onBack={clearRouteDoc}
        actions={[
          createStep > 0 && { label: '上一步', tone: 'default', onClick: () => setCreateStep(s => s - 1) },
          createStep < 3 && { label: '下一步', tone: 'primary', onClick: () => setCreateStep(s => s + 1) },
          { label: '保存草稿', tone: 'default', onClick: () => saveEbDraft(false) },
          { label: '发布并开启竞价', tone: 'primary', icon: Send, onClick: () => saveEbDraft(true) },
        ]}
      >
        <QqtSteps steps={['基本与规则配置', '竞价物料行', '受邀供应商', '前置确认项']} current={createStep} onStepClick={setCreateStep} />
        <div className="p-4">
          {createStep === 0 && (
            <QqtFormGrid
              editable
              values={{ ...draft, startTotalGross: computedStartTotal }}
              onChange={(k, v) => setDraft(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'ebNo', label: '竞价单号', readOnly: true },
                { key: 'title', label: '竞价主题', required: true },
                { key: 'bidType', label: '竞价类型', required: true, type: 'select', options: ['反向竞价', '正向竞价'] },
                { key: 'bidMethod', label: '竞价方式', required: true, type: 'select', options: ['英式竞价', '荷式竞价'] },
                { key: 'quoteMode', label: '报价方式', required: true, type: 'select', options: ['逐条竞价', '打包竞价'] },
                { key: 'startMode', label: '启动方式', required: true, type: 'select', options: ['自动启动', '手动启动'] },
                { key: 'companyCode', label: '公司代码', type: 'select', options: orgOpts.companies.map(o => o.value) },
                { key: 'purchaseOrg', label: '采购组织', type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
                { key: 'purchaseGroup', label: '采购组', type: 'select', options: orgOpts.purchaseGroups.map(o => o.value) },
                { key: 'startTime', label: '开始时间', required: true },
                { key: 'durationMin', label: '持续时间(分钟)', required: true, type: 'number' },
                { key: 'endTime', label: '计划结束时间' },
                { key: 'stepValue', label: '调整幅度', required: true, type: 'number' },
                { key: 'stepUnit', label: '幅度单位', required: true, type: 'select', options: ['金额(元)', '百分比(%)'] },
                { key: 'delayRule', label: '延期规则', required: true, type: 'select', options: ['结束前3分钟出价自动顺延5分钟', '不允许延期'] },
                { key: 'maxDelayCount', label: '最大顺延次数', type: 'number' },
                { key: 'paymentTerms', label: '付款条件' },
                { key: 'startTotalGross', label: '起拍控制总额(自动汇总)', readOnly: true, precision: 2 },
              ]}
            />
          )}

          {createStep === 1 && (
            <QqtEditableLineTable
              title="竞价标的物明细"
              rows={draft.items || []}
              rowKey="lineNo"
              editable
              showSummary
              addLabel="从物料主数据选入"
              onAddRow={() => setMatPickerOpen(true)}
              onChangeRow={(idx, k, v) => {
                setDraft(old => ({
                  ...old,
                  items: old.items.map((it, i) => (
                    i === idx
                      ? { ...it, [k]: v, ...(k === 'startPrice' ? { currentBest: Number(v) || it.currentBest } : {}) }
                      : it
                  )),
                }));
              }}
              onDeleteRow={row => setDraft(old => ({ ...old, items: old.items.filter(i => i.lineNo !== row.lineNo) }))}
              columns={[
                { key: 'lineNo', title: '行号', width: 65, align: 'center' },
                { key: 'materialCode', title: '物料编码', width: 145 },
                { key: 'materialName', title: '物料名称', width: 200 },
                { key: 'factory', title: '工厂', width: 185, editable: true, editType: 'select', options: orgOpts.factories.map(o => o.value) },
                { key: 'qty', title: '竞价数量', width: 105, editable: true, editType: 'number', min: 1, summary: 'sum' },
                { key: 'unit', title: '单位', width: 70, align: 'center' },
                { key: 'startPrice', title: '起拍控制单价', width: 120, editable: true, editType: 'number', precision: 2 },
              ]}
            />
          )}

          {createStep === 2 && (
            <div className="space-y-3">
              <QqtButton tone="primary" icon={Plus} onClick={() => setSupPickerOpen(true)}>选择受邀竞价供应商</QqtButton>
              <QqtDataTable
                caption="受邀竞价供应商"
                selectable={false}
                hidePagination
                rows={draft.suppliers || []}
                rowKey="supplierEls"
                columns={[
                  { key: 'supplierEls', title: 'ELS账号', width: 130 },
                  { key: 'erpCode', title: 'ERP编码', width: 125 },
                  { key: 'supplierName', title: '供应商名称', width: 260 },
                  { key: 'acceptStatus', title: '初始应标态', width: 110, render: v => <QqtStatusBadge value={v} /> },
                ]}
                rowActions={r => [
                  { label: '移除', danger: true, onClick: () => setDraft(old => ({ ...old, suppliers: old.suppliers.filter(s => s.supplierEls !== r.supplierEls) })) },
                ]}
              />
            </div>
          )}

          {createStep === 3 && (
            <QqtEditableLineTable
              title="竞价前置商务/质量确认项"
              rows={draft.confirmItems || []}
              rowKey="seq"
              editable
              addLabel="新增前置确认项"
              onAddRow={() => {
                setDraft(old => ({
                  ...old,
                  confirmItems: [
                    ...(old.confirmItems || []),
                    { seq: (old.confirmItems?.length || 0) + 1, supplierEls: 'ALL', supplierName: '全部受邀供方', acceptStatus: '待确认', desc: '承诺满足强盛科技IQC检验规范及账期要求', required: '是', inputType: '单选', options: '同意/不同意', result: '待回复' },
                  ],
                }));
              }}
              onChangeRow={(idx, k, v) => {
                setDraft(old => ({
                  ...old,
                  confirmItems: old.confirmItems.map((c, i) => (i === idx ? { ...c, [k]: v } : c)),
                }));
              }}
              onDeleteRow={row => setDraft(old => ({ ...old, confirmItems: old.confirmItems.filter(c => c.seq !== row.seq) }))}
              columns={[
                { key: 'desc', title: '确认要点描述', width: 340, editable: true },
                { key: 'required', title: '是否必填', width: 100, align: 'center', editable: true, editType: 'select', options: ['是', '否'] },
                { key: 'inputType', title: '填写类型', width: 100, editable: true, editType: 'select', options: ['单选', '文本'] },
                { key: 'options', title: '预制选项', width: 150, editable: true },
              ]}
            />
          )}
        </div>

        {matPickerOpen && (
          <PickerModal
            open={matPickerOpen}
            title="选择竞价标的物料"
            rows={state.materials.filter(m => m.groupDeleted !== '是')}
            rowKey="id"
            columns={[
              { key: 'code', title: '物料编码', width: 145 },
              { key: 'name', title: '物料名称', width: 210 },
              { key: 'spec', title: '规格型号', width: 220 },
              { key: 'unit', title: '单位', width: 70 },
            ]}
            onClose={() => setMatPickerOpen(false)}
            onConfirm={picked => {
              setDraft(old => {
                let ln = old.items.length;
                const added = picked.map(m => ({
                  lineNo: ++ln,
                  materialCode: m.code,
                  materialName: m.name,
                  spec: m.spec,
                  factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂',
                  storageLocation: orgOpts.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓',
                  qty: 5000,
                  unit: m.unit,
                  startPrice: 10.00,
                  currentBest: 10.00,
                  bestSupplierEls: '',
                  awardSupplierEls: '',
                }));
                return { ...old, items: [...old.items, ...added] };
              });
            }}
          />
        )}

        {supPickerOpen && (
          <PickerModal
            open={supPickerOpen}
            title="选择受邀竞价供应商"
            rows={state.suppliers.filter(s => s.stage !== '淘汰供应商' && s.stage !== '黑名单')}
            rowKey="elsAccount"
            columns={[
              { key: 'elsAccount', title: 'ELS账号', width: 120 },
              { key: 'name', title: '供应商名称', width: 240 },
              { key: 'stage', title: '生命周期阶段', width: 120 },
              { key: 'collabMode', title: '协同方式', width: 110 },
            ]}
            onClose={() => setSupPickerOpen(false)}
            onConfirm={picked => {
              const blocked = [];
              const okList = [];
              for (const p of picked) {
                const fr = checkSupplierFrozen(state, p.elsAccount, '寻源');
                if (!fr.ok) blocked.push(p.name);
                else okList.push(p);
              }
              if (blocked.length) ctx?.notify?.(`已拦截冻结状态供应商：${blocked.join('、')}`, 'warn');
              if (okList.length) {
                setDraft(old => {
                  const map = new Map((old.suppliers || []).map(s => [s.supplierEls, s]));
                  okList.forEach(p => {
                    if (!map.has(p.elsAccount)) {
                      map.set(p.elsAccount, {
                        supplierEls: p.elsAccount,
                        erpCode: p.erpCode || '',
                        supplierName: p.name,
                        collabMode: p.collabMode || 'SRM协同',
                        acceptStatus: '待应标',
                        linePrices: {},
                        latestTotal: 0,
                        rank: map.size + 1,
                      });
                    }
                  });
                  return { ...old, suppliers: Array.from(map.values()) };
                });
              }
            }}
          />
        )}
      </QqtDetailShell>
    );
  }

  if (mode === 'hall' && curEb) {
    return (
      <BuyerEbiddingHallView
        eb={curEb}
        onBack={() => setMode('detail')}
        onCreateNewRound={handleCreateNewRound}
        onAwardEb={handleAwardEb}
        onGenPrice={handleGenPriceRecords}
        ctx={ctx}
      />
    );
  }

  // 竞价 8 大 Tab 详情页
  if (mode === 'detail' && curEb) {
    const rankings = computeEbiddingRankings(curEb);
    const eb36Fields = [
      { key: 'ebNo', label: '竞价单号' },
      { key: 'isTest', label: '是否测试标', value: '否' },
      { key: 'resultApproval', label: '结果审批状态' },
      { key: 'publishTime', label: '发布时间', value: curEb.startTime },
      { key: 'startTime', label: '启动时间' },
      { key: 'owner', label: '发布人' },
      { key: 'status', label: '竞价单状态' },
      { key: 'category', label: '竞价分类' },
      { key: 'bidType', label: '竞价类型', required: true },
      { key: 'bidMethod', label: '竞价方式', required: true },
      { key: 'quoteMode', label: '报价方式', required: true },
      { key: 'startMode', label: '启动方式', required: true },
      { key: 'startTime2', label: '开始时间', value: curEb.startTime, required: true },
      { key: 'durationMin', label: '持续时间(分钟)', required: true },
      { key: 'endTime', label: '结束时间' },
      { key: 'intervalMin', label: '间隔时间(分钟)', required: true },
      { key: 'stepValue', label: '调整幅度', required: true },
      { key: 'stepUnit', label: '幅度单位', required: true },
      { key: 'delayRule', label: '延期规则', required: true },
      { key: 'triggerMin', label: '结束前触发顺延(分钟)', value: curEb.delayRule === '不允许延期' ? 0 : 3 },
      { key: 'extendMin', label: '单次顺延(分钟)', value: curEb.delayRule === '不允许延期' ? 0 : 5 },
      { key: 'maxDelayCount', label: '可以延期次数' },
      { key: 'curDelayCount', label: '当前延期次数' },
      { key: 'paymentTerms', label: '付款条件' },
      { key: 'payMethod', label: '付款方式', value: '银行电汇' },
      { key: 'companyCode', label: '公司' },
      { key: 'purchaseOrg', label: '采购组织' },
      { key: 'incoterms', label: '国贸条件', value: 'DDP 东莞塘厦仓' },
      { key: 'purchaseGroup', label: '采购组' },
      { key: 'buyerMgr', label: '采购负责人', value: curEb.owner },
      { key: 'tel', label: '联系电话', value: state.tenant.phone || '0755-86998801' },
      { key: 'email', label: '邮箱', value: 'sourcing@qstech.com' },
      { key: 'buyerNote', label: '需方备注', value: curEb.title },
      { key: 'hasStartPrice', label: '设置起拍价', value: '是' },
      { key: 'startTotalGross', label: '起拍控制总额', value: rankings.startTotalGross, precision: 2 },
      { key: 'needApproval', label: '审批状态', value: curEb.approvalStatus },
    ];

    return (
      <QqtDetailShell
        title={`竞价单详情 · ${curEb.ebNo}（第${curEb.roundNo}轮）`}
        subtitle={curEb.title}
        status={curEb.status}
        copyValue={curEb.ebNo}
        onBack={clearRouteDoc}
        actions={[
          curEb.status === '新建' && { label: '编 辑', tone: 'default', onClick: () => openCreate(curEb) },
          curEb.status !== '新建' && { label: '竞价大厅', tone: 'primary', icon: Gavel, onClick: () => setMode('hall') },
          {
            label: '围标探测',
            tone: 'default',
            icon: ShieldAlert,
            onClick: () => {
              const res = detectCollusion(curEb.suppliers || []);
              commit(prev => {
                const t = prev.ebiddings.find(x => x.id === curEb.id);
                if (t) {
                  t.collusionLogs = [
                    { seq: (t.collusionLogs?.length || 0) + 1, supplierName: res.pairLabel, result: res.summary, time: NOW_STR(), by: actor },
                    ...(t.collusionLogs || []),
                  ];
                }
                return prev;
              });
              setDetailTab('collusion');
              ctx?.notify?.(res.hasRisk ? `竞价围标发现风险：${res.summary}` : '竞价围标探测完成：出价节律与IP特征正常', res.hasRisk ? 'warn' : 'success');
            },
          },
          { label: '查看流程', tone: 'default', onClick: () => ctx?.openBpmFlow?.({ docNo: curEb.ebNo, bizType: '电子竞价立项与授标审批流', status: curEb.approvalStatus }) },
          curEb.status === '已授标' && {
            label: curEb.priceGenerated ? '已生成价格记录' : '生成价格记录',
            tone: 'primary',
            disabled: Boolean(curEb.priceGenerated),
            onClick: () => handleGenPriceRecords(curEb),
          },
        ]}
      >
        <QqtTabs
          tabs={[
            { key: 'basic', label: '基本信息' },
            { key: 'items', label: '竞价行信息', badge: curEb.items?.length || 0 },
            { key: 'suppliers', label: '供应商信息', badge: curEb.suppliers?.length || 0 },
            { key: 'confirms', label: '确认项', badge: curEb.confirmItems?.length || 0 },
            { key: 'reqFiles', label: '附件需求清单', badge: 1 },
            { key: 'files', label: '附件', badge: curEb.files?.length || 0 },
            { key: 'opinions', label: '授标意见', badge: curEb.awardOpinions?.length || 0 },
            { key: 'collusion', label: '围标探测记录', badge: curEb.collusionLogs?.length || 0 },
          ]}
          active={detailTab}
          onChange={setDetailTab}
        />
        <div className="p-4">
          {detailTab === 'basic' && <QqtFormGrid fields={eb36Fields} values={curEb} editable={false} />}
          {detailTab === 'items' && (
            <QqtDataTable
              caption="竞价行信息"
              selectable={false}
              hidePagination
              rows={curEb.items || []}
              rowKey="lineNo"
              columns={[
                { key: 'lineNo', title: '行号', width: 65, align: 'center' },
                { key: 'lineStatus', title: '行状态', width: 100, render: () => <QqtStatusBadge value={curEb.status} /> },
                { key: 'approvalStatus', title: '审批状态', width: 100, render: () => curEb.approvalStatus },
                { key: 'storageLocation', title: '库存地点', width: 185 },
                { key: 'factory', title: '工厂', width: 185, render: v => <PinkCell>{v}</PinkCell> },
                { key: 'materialCode', title: '物料编码', width: 145 },
                { key: 'materialName', title: '物料描述', width: 220, render: v => <PinkCell>{v}</PinkCell> },
                { key: 'spec', title: '物料规格', width: 195 },
                { key: 'qty', title: '竞价数量', width: 100, type: 'number' },
                { key: 'unit', title: '单位', width: 70, align: 'center' },
                { key: 'startPrice', title: '起拍单价', width: 105, type: 'number', precision: 2 },
                { key: 'currentBest', title: '当前最优价', width: 110, type: 'number', precision: 2 },
              ]}
            />
          )}
          {detailTab === 'suppliers' && (
            <QqtDataTable
              caption="参与竞价供应商"
              selectable={false}
              hidePagination
              rows={curEb.suppliers || []}
              rowKey="supplierEls"
              onElsClick={ctx?.onElsClick}
              columns={[
                { key: 'supplierEls', title: '供应商ELS账号', width: 135, isEls: true },
                { key: 'erpCode', title: '供应商ERP编码', width: 130 },
                { key: 'supplierName', title: '供应商名称', width: 240 },
                { key: 'collabMode', title: '协同方式', width: 110 },
                { key: 'acceptStatus', title: '应标状态', width: 120, render: v => <QqtStatusBadge value={v} /> },
                { key: 'latestTotal', title: '最新竞价总额(元)', width: 150, type: 'number', precision: 2 },
                { key: 'rank', title: '当前排名', width: 95, align: 'center' },
              ]}
              rowActions={s => [
                { label: '授标', disabled: curEb.status === '已授标', onClick: () => handleAwardEb(curEb, s) },
              ]}
            />
          )}
          {detailTab === 'confirms' && (
            <QqtDataTable
              caption="竞价前置条款确认项"
              selectable={false}
              hidePagination
              rows={curEb.confirmItems || []}
              rowKey="seq"
              columns={[
                { key: 'supplierEls', title: '供应商ELS账号', width: 130 },
                { key: 'supplierName', title: '供应商名称', width: 210 },
                { key: 'acceptStatus', title: '确认状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
                { key: 'desc', title: '确认要点描述', width: 280 },
                { key: 'required', title: '是否必填', width: 85, align: 'center' },
                { key: 'inputType', title: '填写类型', width: 85 },
                { key: 'options', title: '预制选项', width: 110 },
                { key: 'result', title: '供应商确认结果', width: 120, render: v => <QqtStatusBadge value={v} /> },
              ]}
            />
          )}
          {detailTab === 'reqFiles' && (
            <QqtDataTable
              caption="附件需求清单"
              selectable={false}
              hidePagination
              rows={[{ id: 1, fileType: '模具寿命及FSC/USB-IF认证随货承诺函', stageType: '应标前置', required: '是', remark: '确认后解锁竞价大厅' }]}
              columns={[
                { key: 'fileType', title: '文件类型', width: 280 },
                { key: 'stageType', title: '阶段类型', width: 130 },
                { key: 'required', title: '是否必填', width: 95 },
                { key: 'remark', title: '备注', width: 240 },
              ]}
            />
          )}
          {detailTab === 'files' && (
            <QqtAttachmentPanel
              files={curEb.files || []}
              editable={curEb.status === '新建' || curEb.status === '竞价中'}
              docNo={curEb.ebNo}
              bizType="竞价附件"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => {
                commit(prev => {
                  const t = prev.ebiddings.find(x => x.id === curEb.id);
                  if (t) t.files = [...(t.files || []), entry];
                  return prev;
                });
              }}
            />
          )}
          {detailTab === 'opinions' && (
            <QqtDataTable
              caption="授标意见"
              selectable={false}
              hidePagination
              rows={curEb.awardOpinions || []}
              rowKey="seq"
              columns={[
                { key: 'opinion', title: '授标意见', width: 420 },
                { key: 'time', title: '创建时间', width: 165 },
                { key: 'by', title: '创建人', width: 145 },
              ]}
            />
          )}
          {detailTab === 'collusion' && (
            <QqtDataTable
              caption="围标探测记录"
              selectable={false}
              hidePagination
              rows={curEb.collusionLogs || []}
              rowKey="seq"
              columns={[
                { key: 'supplierName', title: '比对供应商', width: 240 },
                { key: 'result', title: '围标探测结果', width: 440 },
                { key: 'time', title: '创建时间', width: 165 },
                { key: 'by', title: '创建人', width: 135 },
              ]}
            />
          )}
        </div>
      </QqtDetailShell>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchaseEbiddingList"
        caption="竞价管理列表"
        rows={state.ebiddings}
        statusField="status"
        statusTabs={EBID_STATUS_TABS}
        queryFields={[
          { key: 'ebNo', label: '竞价单号', placeholder: '请输入竞价单号', keys: ['ebNo', 'title'] },
          { key: 'status', label: '竞价单状态', type: 'select', options: ['新建', '待应标', '竞价中', '竞价结束', '已授标', '已建新轮次'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: () => openCreate(null) },
          { label: '更多', dropdownItems: [{ label: '导出竞价列表', onClick: () => exportCsv('强盛科技_竞价单') }] },
        ]}
        columns={[
          { key: 'ebNo', title: '竞价单号', width: 155, onClick: r => { setActiveId(r.id); setMode('detail'); } },
          { key: 'roundNo', title: '轮次', width: 70, align: 'center', render: v => `第${v}轮` },
          { key: 'title', title: '竞价主题', width: 250 },
          { key: 'templateName', title: '竞价模板', width: 145 },
          { key: 'bidMethod', title: '竞价方式', width: 100 },
          { key: 'bidType', title: '竞价类型', width: 100 },
          { key: 'quoteMode', title: '报价方式', width: 100 },
          { key: 'status', title: '竞价单状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'approvalStatus', title: '审批状态', width: 105 },
          { key: 'resultApproval', title: '结果审批状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'category', title: '竞价分类', width: 135 },
          { key: 'companyCode', title: '公司代码', width: 195 },
        ]}
        actionWidth={205}
        rowActions={row => {
          const isNew = row.status === '新建';
          return [
            {
              label: '沟通',
              disabled: isNew,
              onClick: () => ctx?.openImChat?.({
                bizNo: row.ebNo,
                company: row.suppliers?.[0]?.supplierName || '竞价供方组',
                name: row.suppliers?.[0]?.supplierName || row.title,
              }),
            },
            { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
            { label: '编辑', disabled: !isNew, onClick: () => openCreate(row) },
            {
              label: '更多',
              items: [
                { label: '竞价大厅', disabled: isNew, onClick: () => { setActiveId(row.id); setMode('hall'); } },
                { label: '新轮次', disabled: isNew || row.status === '已授标' || row.status === '已建新轮次', onClick: () => handleCreateNewRound(row) },
                {
                  label: '悔标',
                  danger: true,
                  disabled: row.status !== '已授标',
                  onClick: () => setConfirmState({
                    title: '确认竞价悔标',
                    message: `确定对竞价单 ${row.ebNo} 执行悔标吗？`,
                    tone: 'danger',
                    requireReason: true,
                    onConfirm: reason => {
                      commit(prev => {
                        const t = prev.ebiddings.find(x => x.id === row.id);
                        if (t) t.status = '已悔标';
                        appendAuditLog(prev, { user: actor, method: 'POST /srm/ebidding/regret', content: `竞价单 ${row.ebNo} 悔标：${reason}`, docNo: row.ebNo, actionType: '竞价悔标' });
                        return prev;
                      });
                      ctx?.notify?.(`竞价单 ${row.ebNo} 已执行悔标`);
                    },
                  }),
                },
                {
                  label: '删除',
                  danger: true,
                  disabled: !isNew,
                  onClick: () => setConfirmState({
                    title: '确认删除竞价草稿',
                    message: `确定删除竞价草稿 ${row.ebNo} 吗？`,
                    tone: 'danger',
                    onConfirm: () => {
                      commit(prev => {
                        prev.ebiddings = prev.ebiddings.filter(x => x.id !== row.id);
                        return prev;
                      });
                      ctx?.notify?.(`已删除竞价草稿 ${row.ebNo}`);
                    },
                  }),
                },
              ],
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        tone={confirmState?.tone || 'danger'}
        requireReason={Boolean(confirmState?.requireReason)}
        onClose={() => setConfirmState(null)}
        onConfirm={reason => confirmState?.onConfirm?.(reason)}
      />
    </>
  );
}

/* S2. 供应商端：电子竞价应标与实时出价 */
function SupplierEbiddingHallView({ eb, supObj, onBack, ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const supEls = supObj.elsAccount;
  const supName = supObj.name;
  const canBid = eb.status === '竞价中';
  const freeze = checkSupplierFrozen(state, supEls, '寻源');

  const rankings = useMemo(() => computeEbiddingRankings(eb), [eb]);
  const [countdownSec] = useEbidCountdown(canBid, eb.remainingSec ?? 175, `${eb.id}_${eb.curDelayCount}_${eb.remainingSec}`);

  const mySupRec = (eb.suppliers || []).find(s => s.supplierEls === supEls);
  const [bidPrices, setBidPrices] = useState(() => {
    const map = {};
    for (const it of eb.items || []) {
      const myPrev = mySupRec?.linePrices?.[it.materialCode];
      map[it.materialCode] = myPrev > 0 ? myPrev : Number(it.currentBest || it.startPrice);
    }
    return map;
  });

  const myRank = rankings.bundleRankings.find(s => s.supplierEls === supEls)?.rank || mySupRec?.rank || '—';
  const bundleTotal = (eb.items || []).reduce(
    (s, it) => s + (Number(bidPrices[it.materialCode]) || 0) * (Number(it.qty) || 0),
    0
  );

  const handleSubmitBid = () => {
    if (!freeze.ok) {
      ctx?.notify?.(freeze.reason, 'error');
      return;
    }
    const nextLinePrices = {};
    let changedCount = 0;

    for (const it of eb.items || []) {
      const rawVal = bidPrices[it.materialCode];
      if (rawVal === '' || rawVal === undefined || rawVal === null) continue;
      const np = Number(rawVal);
      const myPrev = Number(mySupRec?.linePrices?.[it.materialCode] || 0);
      // 仅对本次变动或首次出价行校验步幅/方向/起拍价
      if (myPrev > 0 && Math.abs(np - myPrev) < 0.0001) {
        nextLinePrices[it.materialCode] = np;
        continue;
      }
      const check = validateEbidPrice({
        bidType: eb.bidType,
        startPrice: it.startPrice,
        refPrice: myPrev,
        newPrice: np,
        stepValue: eb.stepValue,
        stepUnit: eb.stepUnit,
      });
      if (!check.ok) {
        ctx?.notify?.(`物料 ${it.materialCode} 出价校验失败：${check.message}`, 'error');
        return;
      }
      nextLinePrices[it.materialCode] = np;
      changedCount += 1;
    }

    if (changedCount === 0) {
      ctx?.notify?.('请至少调整一个物料行的出价单价（须符合步幅要求）后再提交', 'warn');
      return;
    }

    const triggerDelay = eb.delayRule !== '不允许延期' && countdownSec <= 180 && (eb.curDelayCount || 0) < (eb.maxDelayCount || 5);

    commit(prev => {
      const t = prev.ebiddings.find(x => x.id === eb.id);
      if (!t) return prev;
      let sup = t.suppliers.find(s => s.supplierEls === supEls);
      if (!sup) {
        sup = {
          supplierEls: supEls,
          erpCode: supObj.erpCode || '',
          supplierName: supName,
          collabMode: supObj.collabMode || 'SRM协同',
          acceptStatus: '已应标',
          linePrices: nextLinePrices,
          latestTotal: bundleTotal,
          rank: 1,
        };
        t.suppliers.push(sup);
      } else {
        sup.linePrices = { ...(sup.linePrices || {}), ...nextLinePrices };
        sup.latestTotal = t.items.reduce((s, it) => s + (Number(sup.linePrices?.[it.materialCode]) || 0) * (Number(it.qty) || 0), 0);
        sup.acceptStatus = '已应标';
      }

      const recomputed = computeEbiddingRankings(t);
      for (const it of t.items) {
        const lr = recomputed.perItemRankings[it.materialCode];
        if (lr && lr.bestPrice > 0) {
          it.currentBest = lr.bestPrice;
          it.bestSupplierEls = lr.bestSupplierEls;
        }
      }
      for (const br of recomputed.bundleRankings) {
        const sObj = t.suppliers.find(s => s.supplierEls === br.supplierEls);
        if (sObj) sObj.rank = br.rank;
      }

      if (triggerDelay) {
        t.curDelayCount = (t.curDelayCount || 0) + 1;
        t.remainingSec = Math.max(countdownSec, 60) + 300;
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/ebidding/bid',
        content: `供应商 ${supName} 在竞价单 ${t.ebNo} 提交出价（含税总额 ¥${sup.latestTotal.toLocaleString()}）${triggerDelay ? '，触发末3分钟自动顺延+5分钟' : ''}`,
        docNo: t.ebNo,
        actionType: '供应商出价',
      });
      return prev;
    });

    ctx?.notify?.(
      triggerDelay
        ? `出价成功！因处于结束前 3 分钟内，本轮竞价已自动顺延 5 分钟`
        : `出价成功！我方最新含税总额 ¥${bundleTotal.toLocaleString()} 已同步至采购端实时排行榜`
    );
  };

  return (
    <QqtDetailShell
      title={`供应商竞价大厅 · ${eb.ebNo}（第${eb.roundNo}轮）`}
      subtitle={`当前供方：${supName} | ${eb.quoteMode}`}
      status={eb.status}
      copyValue={eb.ebNo}
      onBack={onBack}
    >
      <div className="p-4 space-y-4 bg-[#f5f7fa]">
        {!freeze.ok && (
          <div className="px-3.5 py-2 bg-[#fff1f0] border border-[#ffa39e] rounded text-[12.5px] text-[#cf1322] flex items-center gap-2">
            <AlertTriangle size={15} /> {freeze.reason}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-white border border-[#e8e8e8] rounded p-4 space-y-1.5 text-[12.5px]">
            <div className="font-semibold text-[14px] text-[#262626] mb-1">竞价概况与步幅防狙击规则</div>
            <div>竞价单号：<strong className="font-mono">{eb.ebNo}</strong> · 模式：<strong>{eb.bidType} / {eb.quoteMode}</strong></div>
            <div>竞拍时段：{eb.startTime} 至 {eb.endTime}</div>
            <div>调价步幅：<strong className="text-[#cf1322]">{eb.stepValue} {eb.stepUnit}</strong>（每次出价须优于上次报价至少 1 个步幅）</div>
            <div>顺延规则：{eb.delayRule}（已顺延 {eb.curDelayCount || 0}/{eb.maxDelayCount || 0} 次）</div>
          </div>
          <div className="bg-white border border-[#e8e8e8] rounded p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-[12px] text-[#8c8c8c]">距离本轮竞价截止剩余倒计时</div>
              <div className="text-[28px] font-bold font-mono text-[#cf1322] mt-1">
                {canBid ? formatCountdown(countdownSec) : '00:00:00'}
              </div>
              <div className="text-[12px] text-[#595959] mt-1">我方综合排名：<strong className="text-[var(--qqt-primary)]">第 {myRank} 名</strong></div>
            </div>
            <div className="text-right">
              <div className="text-[12px] text-[#8c8c8c]">我方本次拟报含税总额</div>
              <div className="text-[22px] font-bold font-mono text-[#389e0d] mt-1">¥{bundleTotal.toLocaleString()}</div>
              <QqtButton tone="primary" icon={TrendingDown} disabled={!canBid || !freeze.ok} onClick={handleSubmitBid} className="mt-2">
                立即提交出价
              </QqtButton>
            </div>
          </div>
        </div>

        <div className="bg-white border border-[#e8e8e8] rounded p-3.5">
          <div className="font-semibold text-[13.5px] mb-2">竞价物料实时出价面板</div>
          <div className="qqt-table-wrap">
            <table className="qqt-table min-w-[920px]">
              <thead>
                <tr>
                  <th>物料编码</th>
                  <th>物料描述</th>
                  <th className="text-right">竞价数量</th>
                  <th className="text-center">单位</th>
                  <th className="text-right">起拍单价</th>
                  <th className="text-right">全场最优单价</th>
                  <th className="text-right">我方上次出价</th>
                  <th className="is-editable-col w-56">✎ 本次含税单价 & 快捷步幅</th>
                  <th className="text-right">本行含税总额</th>
                </tr>
              </thead>
              <tbody>
                {(eb.items || []).map(it => {
                  const curP = Number(bidPrices[it.materialCode] ?? it.currentBest);
                  const myPrev = Number(mySupRec?.linePrices?.[it.materialCode] || 0);
                  const stepDec = calcStepDelta(myPrev || curP, eb.stepValue, eb.stepUnit);
                  const isReverse = eb.bidType !== '正向竞价';
                  return (
                    <tr key={it.lineNo}>
                      <td className="font-mono font-semibold">{it.materialCode}</td>
                      <td>{it.materialName}</td>
                      <td className="text-right">{it.qty}</td>
                      <td className="text-center">{it.unit}</td>
                      <td className="text-right font-mono">¥{Number(it.startPrice).toFixed(2)}</td>
                      <td className="text-right font-mono text-[#0958d9]">¥{Number(it.currentBest).toFixed(2)}</td>
                      <td className="text-right font-mono text-[#595959]">{myPrev > 0 ? `¥${myPrev.toFixed(2)}` : '未出价'}</td>
                      <td className="is-editable-col">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.05"
                            disabled={!canBid || !freeze.ok}
                            value={bidPrices[it.materialCode] ?? ''}
                            onChange={e => setBidPrices(old => ({ ...old, [it.materialCode]: e.target.value }))}
                            className="qqt-input w-28 text-right bg-white"
                          />
                          <QqtButton
                            disabled={!canBid || !freeze.ok}
                            onClick={() => {
                              const nextVal = isReverse
                                ? Number(Math.max(0.05, curP - stepDec).toFixed(2))
                                : Number((curP + stepDec).toFixed(2));
                              setBidPrices(old => ({ ...old, [it.materialCode]: nextVal }));
                            }}
                          >
                            {isReverse ? `-${stepDec.toFixed(2)}` : `+${stepDec.toFixed(2)}`}
                          </QqtButton>
                        </div>
                      </td>
                      <td className="text-right font-mono font-semibold">¥{((Number(curP) || 0) * (Number(it.qty) || 0)).toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </QqtDetailShell>
  );
}

export function SupplierEbiddingsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const supObj = resolveSupplier(ctx, state.suppliers);
  const supEls = supObj.elsAccount;
  const supName = supObj.name;

  const [mode, setMode] = useState('list'); // 'list' | 'confirm' | 'hall'
  const [activeId, setActiveId] = useState(null);
  const [confirmAnswers, setConfirmAnswers] = useState({});

  const supEbs = useMemo(() => {
    return state.ebiddings
      .filter(e => e.status !== '新建' && e.status !== '已建新轮次')
      .map(e => {
        const myRec = (e.suppliers || []).find(s => s.supplierEls === supEls);
        const isClosed = ['已授标', '已流标', '已作废', '竞价结束', '已悔标'].includes(e.status);
        const myAcceptStatus = myRec?.acceptStatus || (isClosed ? '已结束' : '待应标');
        // 严格互斥的 Tab 归属状态（修复 #13 P1-QA10：保证各 Tab 计数相加 <= 全部）
        let tabStatus = e.status;
        if (!isClosed && myAcceptStatus === '待应标') {
          tabStatus = '待应标';
        }
        return {
          ...e,
          myAcceptStatus,
          tabStatus,
          myRank: myRec?.rank || '—',
          myLatestTotal: myRec?.latestTotal || 0,
        };
      });
  }, [state.ebiddings, supEls]);

  const openConfirmView = eb => {
    const myItems = (eb.confirmItems || []).filter(c => c.supplierEls === supEls || c.supplierEls === 'ALL');
    const sourceItems = myItems.length ? myItems : [
      { seq: 1, desc: '承诺满足强盛科技IQC批次DPPM≤150质量红线及月结账期条款', required: '是', options: '同意/不同意', result: '同意' },
    ];
    const initAns = {};
    for (const ci of sourceItems) {
      initAns[ci.seq] = ci.result && ci.result !== '待回复' ? ci.result : '';
    }
    setConfirmAnswers(initAns);
    setActiveId(eb.id);
    setMode('confirm');
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    supEbs,
    (e, id) => e.id === id || e.ebNo === id,
    hit => openConfirmView(hit),
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const activeEb = supEbs.find(e => e.id === activeId);

  if (mode === 'confirm' && activeEb) {
    const freeze = checkSupplierFrozen(state, supEls, '寻源');
    const rawConfirmList = (activeEb.confirmItems || []).filter(c => c.supplierEls === supEls || c.supplierEls === 'ALL');
    const confirmList = rawConfirmList.length ? rawConfirmList : [
      { seq: 1, supplierEls: supEls, supplierName: supName, desc: '承诺满足强盛科技IQC批次DPPM≤150质量红线及月结账期条款', required: '是', inputType: '单选', options: '同意/不同意', result: '' },
    ];
    const isClosed = ['已授标', '已流标', '已作废', '竞价结束', '已悔标'].includes(activeEb.status);

    const handleAcceptConfirm = () => {
      if (!freeze.ok) {
        ctx?.notify?.(freeze.reason, 'error');
        return;
      }
      for (const ci of confirmList) {
        const val = confirmAnswers[ci.seq];
        if (ci.required === '是' && val !== '同意') {
          ctx?.notify?.(`必填确认项 #${ci.seq} 须勾选「同意」后方可确认应标进入竞价大厅`, 'warn');
          return;
        }
      }
      commit(prev => {
        const t = prev.ebiddings.find(x => x.id === activeEb.id);
        if (!t) return prev;
        let s = t.suppliers.find(x => x.supplierEls === supEls);
        if (!s) {
          s = { supplierEls: supEls, erpCode: supObj.erpCode || '', supplierName: supName, collabMode: supObj.collabMode || 'SRM协同', acceptStatus: '已应标', linePrices: {}, latestTotal: 0, rank: t.suppliers.length + 1 };
          t.suppliers.push(s);
        } else {
          s.acceptStatus = '已应标';
        }
        // 回写逐条确认结果
        t.confirmItems = t.confirmItems || [];
        for (const ci of confirmList) {
          const val = confirmAnswers[ci.seq] || '同意';
          const exist = t.confirmItems.find(x => x.seq === ci.seq && x.supplierEls === supEls);
          if (exist) {
            exist.acceptStatus = '已确认';
            exist.result = val;
          } else {
            t.confirmItems.push({
              ...ci,
              seq: ci.seq,
              supplierEls: supEls,
              supplierName: supName,
              acceptStatus: '已确认',
              result: val,
            });
          }
        }
        return prev;
      });
      setMode('hall');
      ctx?.notify?.('已完成全部前置条款确认应标，已进入实时竞价大厅');
    };

    return (
      <QqtDetailShell
        title={`竞价前置条款应标确认 · ${activeEb.ebNo}`}
        subtitle={`我方状态：${activeEb.myAcceptStatus}`}
        status={activeEb.status}
        onBack={clearRouteDoc}
        actions={[
          !isClosed && {
            label: '确认应标并进入竞价大厅',
            tone: 'primary',
            disabled: !freeze.ok,
            onClick: handleAcceptConfirm,
          },
          !isClosed && {
            label: '拒绝应标',
            tone: 'danger',
            onClick: () => {
              commit(prev => {
                const t = prev.ebiddings.find(x => x.id === activeEb.id);
                const s = t?.suppliers.find(x => x.supplierEls === supEls);
                if (s) s.acceptStatus = '已拒绝';
                return prev;
              });
              clearRouteDoc();
              ctx?.notify?.('已拒绝本次竞价邀请', 'warn');
            },
          },
          (activeEb.myAcceptStatus === '已应标' || activeEb.myAcceptStatus === '已授标') && {
            label: '直接进入竞价大厅',
            tone: 'default',
            onClick: () => setMode('hall'),
          },
        ]}
      >
        <div className="p-4 space-y-4">
          <QqtFormGrid
            editable={false}
            values={activeEb}
            fields={[
              { key: 'ebNo', label: '竞价单号' },
              { key: 'title', label: '竞价主题' },
              { key: 'bidMethod', label: '竞价方式' },
              { key: 'quoteMode', label: '报价方式' },
              { key: 'startTime', label: '开始时间' },
              { key: 'endTime', label: '结束时间' },
              { key: 'delayRule', label: '自动顺延规则', span: 3 },
            ]}
          />
          <div className="font-semibold text-[13px]">前置商务与质量确认项（须逐条选择「同意」后解锁竞价大厅）</div>
          <div className="qqt-table-wrap">
            <table className="qqt-table">
              <thead>
                <tr>
                  <th className="w-12 text-center">序号</th>
                  <th>确认要点描述</th>
                  <th className="w-20 text-center">必填</th>
                  <th className="w-48 text-center">我方确认选择</th>
                </tr>
              </thead>
              <tbody>
                {confirmList.map((ci, idx) => {
                  const opts = String(ci.options || '同意/不同意').split('/').map(x => x.trim()).filter(Boolean);
                  const curVal = confirmAnswers[ci.seq] || '';
                  return (
                    <tr key={ci.seq || idx}>
                      <td className="text-center">{idx + 1}</td>
                      <td>{ci.desc}</td>
                      <td className="text-center"><QqtStatusBadge value={ci.required || '是'} /></td>
                      <td className="text-center">
                        <div className="inline-flex items-center gap-3">
                          {opts.map(opt => (
                            <label key={opt} className="inline-flex items-center gap-1 cursor-pointer text-[12.5px]">
                              <input
                                type="radio"
                                name={`confirm_${ci.seq}`}
                                disabled={isClosed}
                                checked={curVal === opt}
                                onChange={() => setConfirmAnswers(old => ({ ...old, [ci.seq]: opt }))}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </QqtDetailShell>
    );
  }

  if (mode === 'hall' && activeEb) {
    return <SupplierEbiddingHallView eb={activeEb} supObj={supObj} onBack={clearRouteDoc} ctx={ctx} />;
  }

  return (
    <StandardListPage
      tableCode="SupplierEbiddingList"
      caption="供应商竞价管理列表"
      rows={supEbs}
      statusField="tabStatus"
      statusTabs={[
        { key: 'ALL', label: '全部' },
        { key: '待应标', label: '待应标' },
        { key: '待竞价', label: '待竞价' },
        { key: '竞价中', label: '竞价中' },
        { key: '竞价结束', label: '竞价结束' },
        { key: '已授标', label: '已授标' },
        { key: '已流标', label: '已流标' },
        { key: '已作废', label: '已作废' },
      ]}
      queryFields={[
        { key: 'ebNo', label: '竞价单号', placeholder: '请输入竞价单号', keys: ['ebNo', 'title'] },
      ]}
      columns={[
        { key: 'ebNo', title: '竞价单号', width: 155, onClick: r => openConfirmView(r) },
        { key: 'roundNo', title: '轮次', width: 70, align: 'center', render: v => `第${v}轮` },
        { key: 'title', title: '竞价主题', width: 250 },
        { key: 'templateName', title: '竞价模板', width: 145 },
        { key: 'bidType', title: '竞价类型', width: 100 },
        { key: 'bidMethod', title: '竞价方式', width: 100 },
        { key: 'quoteMode', title: '报价方式', width: 100 },
        { key: 'status', title: '竞价单状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
        { key: 'myAcceptStatus', title: '我方应标态', width: 110, render: v => <QqtStatusBadge value={v} /> },
        { key: 'startTime', title: '开始时间', width: 160 },
        { key: 'endTime', title: '结束时间', width: 160 },
        { key: 'owner', title: '需方负责人', width: 135 },
      ]}
      actionWidth={195}
      rowActions={row => [
        { label: '应标 / 查看', onClick: () => openConfirmView(row) },
        {
          label: '竞价大厅',
          disabled: row.myAcceptStatus !== '已应标' && row.myAcceptStatus !== '已授标',
          reason: row.myAcceptStatus !== '已应标' ? '请先完成前置条款应标确认后再进入竞价大厅' : '',
          onClick: () => { setActiveId(row.id); setMode('hall'); },
        },
      ]}
    />
  );
}

/* ============================================================================
 * 2. 单标包招标管理（BuyerTenderHallView, BuyerTendersPage, SupplierTendersPage, BidEvalPage）
 *    - 修复 P0-DS09：
 *      1) 招标大厅权限/参与人员/中标通知书全持久化；定标调 AWARD_TENDER_AND_GENERATE(生合同+PC+回写需求池)
 *      2) 新建招标支持物料行/供方/专家且仅可选【生效】评标模板
 *      3) 供方端校验受邀(邀请招标)/SQR通过(公开招标)/bidPerm，按行填真实单价(消灭15.80和91/90假分)
 *      4) BidEvalPage 读取模板 regNos 逐题打分加权汇总；比价表读真实 itemPrices
 *      5) 清除未开标假节支，补齐已开标/流标/废标状态与物料分类编号/邮箱列
 * ============================================================================ */

const TENDER_STATUS_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '招标中', label: '招标中' },
  { key: '已开标', label: '已开标' },
  { key: '评标中', label: '评标中' },
  { key: '定标中', label: '定标中' },
  { key: '已定标', label: '已定标' },
  { key: '流标', label: '流标' },
  { key: '废标', label: '废标' },
  { key: '已创建新轮次', label: '已创建新轮次' },
];

export function BuyerTenderHallView({ tender, onBack, ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  const initStep = tender.status === '已定标' ? 6
    : tender.status === '定标中' ? 5
    : tender.status === '评标中' ? 4
    : tender.status === '已开标' ? 3
    : 0;
  const [hallStep, setHallStep] = useState(initStep);
  const [changeTimes, setChangeTimes] = useState({
    bidEndTime: tender.bidEndTime,
    openTime: tender.openTime,
    evalEndTime: tender.evalEndTime,
    reason: '应潜在投标人技术答疑反馈，统一顺延截标及开标时间48小时',
  });
  const [selectedWinnerEls, setSelectedWinnerEls] = useState(
    () => tender.winnerEls || [...(tender.bidders || [])].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0))[0]?.supplierEls || ''
  );
  const [awardJustification, setAwardJustification] = useState(
    tender.awardJustification || '综合技术标得分、商务履约保障与总持有成本最优，建议授予第一中标候选人年度框架份额。'
  );
  const [genContract, setGenContract] = useState(true);
  const [genPrice, setGenPrice] = useState(true);
  const [expertPickerOpen, setExpertPickerOpen] = useState(false);
  const [failDialog, setFailDialog] = useState(null); // '流标' | '废标'

  const hallSteps = ['开通权限', '设置参与人员', '招标单变更', '开标解密', '评标结果一览', '定标请示', '中标通知书'];

  const assignedSpecialists = useMemo(() => {
    const ids = tender.memberIds || [];
    return state.specialists.filter(sp => ids.includes(sp.id));
  }, [state.specialists, tender.memberIds]);

  const sortedBidders = useMemo(
    () => [...(tender.bidders || [])].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0)),
    [tender.bidders]
  );
  const winner = sortedBidders.find(b => b.supplierEls === (tender.winnerEls || selectedWinnerEls)) || sortedBidders[0];

  const handleTogglePerm = (supplierEls, field, val) => {
    commit(prev => {
      const t = prev.tenders.find(x => x.id === tender.id);
      const b = t?.bidders.find(x => x.supplierEls === supplierEls);
      if (b) b[field] = val;
      return prev;
    });
    ctx?.notify?.(`已${val ? '开启' : '关闭'}供应商 ${supplierEls} 的${field === 'docPerm' ? '标书下载' : '加密投标'}权限（已持久化）`);
  };

  const handleExecuteAward = () => {
    if (!winner) {
      ctx?.notify?.('当前尚无有效投标供应商，无法执行定标', 'warn');
      return;
    }
    try {
      commit(prev => {
        const t = prev.tenders.find(x => x.id === tender.id);
        if (t) t.awardJustification = awardJustification;
        return prev;
      });
      const res = dispatch({
        type: 'AWARD_TENDER_AND_GENERATE',
        tenderId: tender.id,
        winnerEls: winner.supplierEls,
        generateContract: genContract,
        generatePrice: genPrice,
        actor,
      });
      setHallStep(6);
      ctx?.notify?.(
        `招标单 ${tender.tenderNo} 定标成功！${res?.contract ? `已自动起草框架合同 ${res.contract.contractNo}` : ''}${genPrice ? ' 并回写价格主数据(PC)与需求池' : ''}`
      );
    } catch (err) {
      ctx?.notify?.(err.message || '定标执行失败', 'error');
    }
  };

  return (
    <QqtDetailShell
      title={`招标大厅 · ${tender.tenderNo}`}
      subtitle={tender.shortTitle}
      status={tender.status}
      copyValue={tender.tenderNo}
      onBack={onBack}
      actions={[
        hallStep > 0 && { label: '上一阶段', tone: 'default', onClick: () => setHallStep(s => s - 1) },
        hallStep < 6 && { label: '下一阶段', tone: 'primary', onClick: () => setHallStep(s => s + 1) },
      ]}
    >
      <QqtSteps steps={hallSteps} current={hallStep} onStepClick={setHallStep} />
      <div className="p-4 space-y-4">
        {hallStep === 0 && (
          <div className="space-y-3">
            <div className="px-3 py-2 bg-[#e6f7ff] border border-[#91d5ff] rounded text-[12.5px] text-[#0958d9]">
              阶段① 开通权限：核验报名供方标书费及投标保证金（¥{(tender.depositAmount || 0).toLocaleString()}）后，开关实时持久化并控制供应商门户投标入口。
            </div>
            <div className="qqt-table-wrap">
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th>供应商 ELS</th>
                    <th>供应商名称</th>
                    <th className="text-center">资格预审态</th>
                    <th className="text-center">响应状态</th>
                    <th className="text-center">标书查看权限</th>
                    <th className="text-center">投标上传权限</th>
                  </tr>
                </thead>
                <tbody>
                  {(tender.bidders || []).map(b => (
                    <tr key={b.supplierEls}>
                      <td className="font-mono">{b.supplierEls}</td>
                      <td className="font-medium">{b.supplierName}</td>
                      <td className="text-center"><QqtStatusBadge value={b.quaStatus || '审查通过'} /></td>
                      <td className="text-center"><QqtStatusBadge value={b.responseStatus} /></td>
                      <td className="text-center">
                        <QqtSwitch
                          label={`${b.supplierName}标书权限`}
                          checked={b.docPerm !== false}
                          onChange={v => handleTogglePerm(b.supplierEls, 'docPerm', v)}
                        />
                      </td>
                      <td className="text-center">
                        <QqtSwitch
                          label={`${b.supplierName}投标权限`}
                          checked={b.bidPerm !== false}
                          onChange={v => handleTogglePerm(b.supplierEls, 'bidPerm', v)}
                        />
                      </td>
                    </tr>
                  ))}
                  {!(tender.bidders || []).length && (
                    <tr><td colSpan={6}><QqtEmpty text="暂无报名或受邀投标人" /></td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {hallStep === 1 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-semibold text-[13.5px]">阶段② 评标委员会专家组与监标人员配置（持久化至本项目）</span>
              <QqtButton tone="primary" icon={Plus} onClick={() => setExpertPickerOpen(true)}>从专家库抽选增员</QqtButton>
            </div>
            <QqtDataTable
              caption="招标参与人员"
              selectable={false}
              hidePagination
              rows={assignedSpecialists.map(sp => ({
                ...sp,
                duty: tender.memberDuties?.[sp.id] || (sp.category.includes('商务') ? '商务标评审组长' : '技术标评审专家'),
              }))}
              rowKey="id"
              columns={[
                { key: 'subAccount', title: '子账号', width: 100 },
                { key: 'name', title: '专家姓名', width: 140 },
                { key: 'level', title: '专家级别', width: 130 },
                { key: 'category', title: '专家类别', width: 170 },
                { key: 'matCategory', title: '评审专业领域', width: 220 },
                {
                  key: 'duty',
                  title: '本项目分工角色',
                  width: 170,
                  render: (val, r) => (
                    <QqtSelect
                      value={val}
                      options={['商务标评审组长', '技术标评审专家', '特聘技术专家', '开标监标人']}
                      onChange={v => {
                        commit(prev => {
                          const t = prev.tenders.find(x => x.id === tender.id);
                          if (t) t.memberDuties = { ...(t.memberDuties || {}), [r.id]: v };
                          return prev;
                        });
                      }}
                      className="w-40"
                    />
                  ),
                },
              ]}
              rowActions={r => [
                {
                  label: '移除',
                  danger: true,
                  onClick: () => {
                    commit(prev => {
                      const t = prev.tenders.find(x => x.id === tender.id);
                      if (t) t.memberIds = (t.memberIds || []).filter(id => id !== r.id);
                      return prev;
                    });
                    ctx?.notify?.(`已从本项目移出专家 ${r.name}`);
                  },
                },
              ]}
            />
          </div>
        )}

        {hallStep === 2 && (
          <div className="space-y-3 max-w-3xl">
            <div className="px-3 py-2 bg-[#fffbe6] border border-[#ffe58f] rounded text-[12.5px] text-[#ad6800]">
              阶段③ 招标单变更：调整时间节点提交后，系统将自动向全体投标人发布一条正式【澄清公告(CN)】！
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1 text-[12.5px]">
                <span className="font-medium">新投标截止时间：</span>
                <input type="text" value={changeTimes.bidEndTime} onChange={e => setChangeTimes(o => ({ ...o, bidEndTime: e.target.value }))} className="qqt-input w-full" />
              </label>
              <label className="space-y-1 text-[12.5px]">
                <span className="font-medium">新计划开标时间：</span>
                <input type="text" value={changeTimes.openTime} onChange={e => setChangeTimes(o => ({ ...o, openTime: e.target.value }))} className="qqt-input w-full" />
              </label>
              <label className="space-y-1 text-[12.5px]">
                <span className="font-medium">新评标截止时间：</span>
                <input type="text" value={changeTimes.evalEndTime} onChange={e => setChangeTimes(o => ({ ...o, evalEndTime: e.target.value }))} className="qqt-input w-full" />
              </label>
            </div>
            <textarea rows={2} value={changeTimes.reason} onChange={e => setChangeTimes(o => ({ ...o, reason: e.target.value }))} className="qqt-input w-full h-auto py-1.5" />
            <QqtButton
              tone="primary"
              onClick={() => {
                const clarNo = nextDocNo('CN', state.clarifications.map(c => c.clarNo));
                commit(prev => {
                  const t = prev.tenders.find(x => x.id === tender.id);
                  if (t) {
                    t.bidEndTime = changeTimes.bidEndTime;
                    t.openTime = changeTimes.openTime;
                    t.evalEndTime = changeTimes.evalEndTime;
                  }
                  prev.clarifications.unshift({
                    id: `CLF-AUTO-${Date.now()}`,
                    clarNo,
                    bizType: '招标',
                    bizNo: tender.tenderNo,
                    bizDesc: tender.shortTitle,
                    snowId: tender.id,
                    title: `【系统变更公告】${tender.tenderNo} 截标与开标时间节点顺延通知`,
                    status: '已发布',
                    content: `变更内容：投标截止调整为 ${changeTimes.bidEndTime}，计划开标调整为 ${changeTimes.openTime}，评标截止调整为 ${changeTimes.evalEndTime}。原因：${changeTimes.reason}`,
                    remark: '招标大厅时间变更自动生成',
                    createdBy: actor,
                    createdDate: NOW_STR(),
                    attachments: [],
                  });
                  appendAuditLog(prev, {
                    user: actor,
                    method: 'POST /srm/tender/changeTime',
                    content: `招标单 ${tender.tenderNo} 时间变更并自动发布澄清公告 ${clarNo}`,
                    docNo: tender.tenderNo,
                    actionType: '招标变更发澄清',
                  });
                  return prev;
                });
                ctx?.notify?.(`招标时间变更已生效，并自动生成发布澄清公告 ${clarNo}`);
              }}
            >
              提交变更并自动发布澄清公告
            </QqtButton>
          </div>
        )}

        {hallStep === 3 && (
          <div className="p-6 bg-[#fafcff] border border-[#e8e8e8] rounded text-center space-y-3">
            <div className="text-[14px] font-semibold">阶段④ 在线密封开标解密与异常处置台</div>
            <div className="text-[12.5px] text-[#595959]">
              计划开标时间：<strong className="font-mono">{tender.openTime}</strong> · 实际开标时间：<strong className="font-mono">{tender.actualOpenTime || '待开标'}</strong> · 已投标家数：<strong>{(tender.bidders || []).filter(b => b.responseStatus === '已投标').length} / {(tender.bidders || []).length} 家</strong>
            </div>
            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
              {tender.status === '招标中' && (
                <QqtButton
                  tone="primary"
                  icon={KeyRound}
                  onClick={() => {
                    commit(prev => {
                      const t = prev.tenders.find(x => x.id === tender.id);
                      if (t) {
                        t.status = '已开标';
                        t.actualOpenTime = NOW_STR();
                      }
                      appendAuditLog(prev, { user: actor, method: 'POST /srm/tender/open', content: `招标单 ${tender.tenderNo} 完成密封开标解密`, docNo: tender.tenderNo, actionType: '开标解密' });
                      return prev;
                    });
                    ctx?.notify?.(`招标单 ${tender.tenderNo} 开标解密完成，状态已更新为【已开标】`);
                  }}
                >
                  执行开标解密（转已开标）
                </QqtButton>
              )}
              {(tender.status === '已开标' || tender.status === '招标中') && (
                <QqtButton
                  tone="success"
                  onClick={() => {
                    commit(prev => {
                      const t = prev.tenders.find(x => x.id === tender.id);
                      if (t) {
                        t.status = '评标中';
                        if (!t.actualOpenTime) t.actualOpenTime = NOW_STR();
                      }
                      return prev;
                    });
                    setHallStep(4);
                    ctx?.notify?.(`招标单 ${tender.tenderNo} 已推送专家组进入【评标中】`);
                  }}
                >
                  进入专家评标阶段
                </QqtButton>
              )}
              {!['已定标', '流标', '废标'].includes(tender.status) && (
                <>
                  <QqtButton tone="warning" onClick={() => setFailDialog('流标')}>判定流标</QqtButton>
                  <QqtButton tone="danger" onClick={() => setFailDialog('废标')}>判定废标</QqtButton>
                </>
              )}
            </div>
          </div>
        )}

        {hallStep === 4 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-semibold text-[13.5px]">阶段⑤ 评标结果一览表（模板：{tender.evalTplName}）</span>
              <QqtButton tone="primary" onClick={() => ctx?.navigate?.('bidEval', tender.id)}>前往【评标管理】专家逐题打分</QqtButton>
            </div>
            <QqtDataTable
              caption="评标结果一览表"
              selectable={false}
              hidePagination
              rows={sortedBidders}
              rowKey="supplierEls"
              columns={[
                { key: 'rank', title: '评分排名', width: 90, align: 'center' },
                { key: 'supplierName', title: '投标供应商名称', width: 240 },
                { key: 'contact', title: '投标人', width: 100 },
                { key: 'mobile', title: '手机', width: 125 },
                { key: 'totalBid', title: '投标含税总额(元)', width: 160, type: 'number', precision: 2 },
                { key: 'techScore', title: '技术分', width: 90, type: 'number' },
                { key: 'bizScore', title: '商务分', width: 90, type: 'number' },
                { key: 'totalScore', title: '评估总得分', width: 110, type: 'number', precision: 1 },
              ]}
            />
          </div>
        )}

        {hallStep === 5 && (
          <div className="space-y-3 max-w-3xl">
            <div className="font-semibold text-[13.5px]">阶段⑥ 定标请示与决标生单确认</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block space-y-1 text-[12.5px]">
                <span className="font-medium">选定中标候选供应商：</span>
                <QqtSelect
                  value={selectedWinnerEls}
                  onChange={setSelectedWinnerEls}
                  disabled={tender.status === '已定标'}
                  options={sortedBidders.map(b => ({
                    value: b.supplierEls,
                    label: `第${b.rank}名 · ${b.supplierName}（总分 ${b.totalScore} · ¥${(b.totalBid || 0).toLocaleString()}）`,
                  }))}
                  className="w-full"
                />
              </label>
              <div className="flex items-end gap-4 pb-1 text-[12.5px]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <QqtCheckbox label="自动生成框架合同" checked={genContract} disabled={tender.status === '已定标'} onChange={setGenContract} />
                  <span>定标自动起草框架合同(CN)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <QqtCheckbox label="自动生成价格主数据" checked={genPrice} disabled={tender.status === '已定标'} onChange={setGenPrice} />
                  <span>回写价格记录(PC)</span>
                </label>
              </div>
            </div>
            <textarea
              rows={3}
              disabled={tender.status === '已定标'}
              value={awardJustification}
              onChange={e => setAwardJustification(e.target.value)}
              className="qqt-input w-full h-auto py-2"
            />
            <QqtButton
              tone="primary"
              icon={Award}
              disabled={tender.status === '已定标' || !winner}
              onClick={handleExecuteAward}
            >
              {tender.status === '已定标' ? '已完成定标' : '确认定标并触发下游合同与价格回写'}
            </QqtButton>
          </div>
        )}

        {hallStep === 6 && (
          <div className="border-2 border-[#cf1322] rounded p-6 bg-[#fffef9] max-w-3xl mx-auto space-y-4">
            <div className="text-center border-b-2 border-[#cf1322] pb-3">
              <div className="text-[11px] tracking-[3px] text-[#cf1322] font-semibold">SHENZHEN QIANGSHENG TECH · AWARD NOTICE</div>
              <h3 className="text-[20px] font-bold text-[#cf1322] m-0 mt-1">深圳强盛科技股份有限公司 · 中标通知书</h3>
            </div>
            <div className="text-[13px] leading-relaxed space-y-2 text-[#262626]">
              <p>致：<strong>{tender.winnerName || winner?.supplierName || '待定标'}</strong>（ELS: {tender.winnerEls || winner?.supplierEls || '—'}）：</p>
              <p>
                贵司于我司组织的《<strong>{tender.projectName}</strong>》（招标编号：<span className="font-mono">{tender.tenderNo}</span>）评标中，经评标委员会技术与商务综合评审及定标委员会核准，正式确定贵司为<strong>中标单位</strong>，中标含税总金额为 <strong>¥{(winner?.totalBid || tender.budgetAmount || 0).toLocaleString()} 元</strong>。
              </p>
              {tender.linkedContractNo && (
                <p>
                  系统已自动生成采购框架合同草案：
                  <button type="button" onClick={() => ctx?.navigate?.('contracts', tender.linkedContractNo)} className="qqt-link font-mono font-semibold ml-1">
                    {tender.linkedContractNo}（点击跳转合同管理）
                  </button>
                </p>
              )}
              <div className="text-[12px] text-[#595959]">
                发出状态：<QqtStatusBadge value={tender.awardNoticeSent ? '已发送' : '未发送'} />
                {tender.awardTime && <span className="ml-3 font-mono">定标时间：{tender.awardTime}</span>}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <QqtButton
                tone="primary"
                icon={Send}
                disabled={tender.status !== '已定标'}
                onClick={() => {
                  commit(prev => {
                    const t = prev.tenders.find(x => x.id === tender.id);
                    if (t) {
                      t.awardNoticeSent = true;
                      t.awardTime = t.awardTime || NOW_STR();
                    }
                    pushMessage(prev, {
                      sender: actor,
                      receiverRole: 'supplier',
                      supplierEls: tender.winnerEls || winner?.supplierEls || '',
                      title: `【中标通知书】${tender.tenderNo} · ${tender.shortTitle}`,
                      content: `恭喜贵司中标！中标金额 ¥${(winner?.totalBid || 0).toLocaleString()}，请登录签署框架合同。`,
                      bizType: '招投标管理',
                      actionType: '中标通知',
                      route: 'tenders',
                      docNo: tender.tenderNo,
                    });
                    return prev;
                  });
                  ctx?.notify?.(`已向中标人【${tender.winnerName || winner?.supplierName}】发送正式中标通知书并持久化留痕`);
                }}
              >
                {tender.awardNoticeSent ? '重发中标通知书' : '发送中标/未中标通知书'}
              </QqtButton>
            </div>
          </div>
        )}
      </div>

      {expertPickerOpen && (
        <PickerModal
          open={expertPickerOpen}
          title="从专家库抽选评标专家"
          rows={state.specialists}
          rowKey="id"
          columns={[
            { key: 'subAccount', title: '子账号', width: 95 },
            { key: 'name', title: '姓名', width: 130 },
            { key: 'level', title: '级别', width: 120 },
            { key: 'category', title: '类别', width: 170 },
            { key: 'matCategory', title: '专业品类', width: 220 },
          ]}
          onClose={() => setExpertPickerOpen(false)}
          onConfirm={picked => {
            commit(prev => {
              const t = prev.tenders.find(x => x.id === tender.id);
              if (t) {
                t.memberIds = [...new Set([...(t.memberIds || []), ...picked.map(p => p.id)])];
              }
              return prev;
            });
            ctx?.notify?.(`已抽选 ${picked.length} 名专家加入本项目评标组`);
          }}
        />
      )}

      <QqtConfirmDialog
        open={Boolean(failDialog)}
        title={`确认判定招标项目【${failDialog || ''}】`}
        message={`确定将招标单 ${tender.tenderNo} 判定为【${failDialog || ''}】吗？`}
        tone="danger"
        requireReason
        reasonLabel={`${failDialog || ''}原因`}
        onClose={() => setFailDialog(null)}
        onConfirm={reason => {
          commit(prev => {
            const t = prev.tenders.find(x => x.id === tender.id);
            if (t) {
              t.status = failDialog;
              t.awardJustification = `[${failDialog}] ${reason}`;
            }
            appendAuditLog(prev, { user: actor, method: 'POST /srm/tender/terminate', content: `招标单 ${tender.tenderNo} 判定【${failDialog}】：${reason}`, docNo: tender.tenderNo, actionType: failDialog });
            return prev;
          });
          ctx?.notify?.(`招标单 ${tender.tenderNo} 已置为【${failDialog}】`, 'warn');
        }}
      />
    </QqtDetailShell>
  );
}

export function BuyerTendersPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [mode, setMode] = useState('list'); // 'list' | 'detail' | 'hall' | 'create'
  const [activeId, setActiveId] = useState(null);
  const [detailTab, setDetailTab] = useState('project');
  const [createTab, setCreateTab] = useState('basic');
  const [draft, setDraft] = useState(null);
  const [matPickerOpen, setMatPickerOpen] = useState(false);
  const [supPickerOpen, setSupPickerOpen] = useState(false);
  const [expPickerOpen, setExpPickerOpen] = useState(false);
  const [confirmState, setConfirmState] = useState(null);

  const activeEvalTemplates = useMemo(
    () => (state.evalTemplates || []).filter(t => t.status === '生效'),
    [state.evalTemplates]
  );

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.tenders,
    (t, id) => t.id === id || t.tenderNo === id,
    hit => {
      setActiveId(hit.id);
      setMode('detail');
    },
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const curTender = useMemo(
    () => state.tenders.find(t => t.id === activeId),
    [state.tenders, activeId]
  );

  const openCreate = existing => {
    if (existing) {
      setDraft(structuredClone(existing));
    } else {
      const tenderNo = nextDocNo('ZB', state.tenders.map(t => t.tenderNo));
      const defTpl = activeEvalTemplates[0] || { tplNo: '', name: '' };
      setDraft({
        id: `ZB-${Date.now()}`,
        tenderNo,
        shortTitle: '2027年度氮化镓快充SMT高速贴片委外框架招标',
        templateName: '标准类型',
        tenderMode: '单包',
        evalTplName: defTpl.name,
        evalTplNo: defTpl.tplNo,
        projectName: '强盛科技2027年度3C电源PCBA核心产能战略招标项目',
        projectNo: `PRJ-2027-SMT-${Date.now().toString().slice(-3)}`,
        publishTime: '',
        publisher: actor,
        status: '新建',
        approvalStatus: '未审批',
        resultApproval: '未审批',
        tenderType: '邀请招标',
        budgetAmount: 3600000,
        depositAmount: 50000,
        docFee: 300,
        bidStartTime: '2026-12-04 09:00:00',
        bidEndTime: '2026-12-18 18:00:00',
        openTime: '2026-12-19 10:00:00',
        actualOpenTime: '',
        evalEndTime: '2026-12-22 18:00:00',
        companyCode: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
        purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
        purchaseGroup: orgOpts.purchaseGroups[1]?.value || 'Z02_电芯与电源模组采购组',
        paymentTerms: '月结60天(60 DAYS AMS)',
        incoterms: 'DDP 东莞塘厦智能制造一厂',
        owner: actor,
        roundNo: 1,
        memberIds: state.specialists.slice(0, 2).map(s => s.id),
        memberDuties: {},
        awardJustification: '',
        awardNoticeSent: false,
        linkedContractNo: '',
        items: [
          { lineNo: 1, materialCode: 'PCBA-GAN-140W', materialName: '140W氮化镓三口快充PCBA模组', categoryCode: '3C03', category: '3C03_PCBA主板与无线充模组', brand: '强盛自研版图V4', factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂', qty: 60000, unit: '套' },
        ],
        bidders: [
          { supplierEls: '31015852', erpCode: 'V20260101', supplierName: '深圳纳芯微源半导体有限公司', responseStatus: '待应标', responseTime: '—', contact: '赵怡', mobile: '13922801585', email: 'zhaoyi@nanocore-ic.com', quaStatus: '审查通过', docPerm: true, bidPerm: true, itemPrices: {}, totalBid: 0, evalDetails: {}, techScore: 0, bizScore: 0, priceScore: 0, totalScore: 0, rank: 1, attachments: [] },
        ],
        reqFiles: [],
        files: [],
      });
    }
    setCreateTab('basic');
    setMode('create');
  };

  if (mode === 'hall' && curTender) {
    return <BuyerTenderHallView tender={curTender} onBack={() => setMode('detail')} ctx={ctx} />;
  }

  if (mode === 'create' && draft) {
    const saveTenderDraft = publishNow => {
      if (!draft.shortTitle?.trim() || !draft.projectName?.trim()) {
        ctx?.notify?.('请完善单据简称与项目名称', 'warn');
        return;
      }
      const chosenTpl = activeEvalTemplates.find(t => t.tplNo === draft.evalTplNo);
      if (!chosenTpl) {
        ctx?.notify?.('请选择有效的【生效】态评标模板', 'error');
        return;
      }
      if (!(draft.items || []).length) {
        ctx?.notify?.('请至少配置 1 行招标标的物料', 'warn');
        setCreateTab('items');
        return;
      }
      if (publishNow && draft.tenderType === '邀请招标' && !(draft.bidders || []).length) {
        ctx?.notify?.('邀请招标必须至少选择 1 家受邀投标供应商', 'warn');
        setCreateTab('bidders');
        return;
      }
      const saved = {
        ...draft,
        evalTplNo: chosenTpl.tplNo,
        evalTplName: chosenTpl.name,
        status: publishNow ? '招标中' : '新建',
        approvalStatus: publishNow ? '审批通过' : '未审批',
        publishTime: publishNow ? NOW_STR() : '',
      };
      commit(prev => {
        const idx = prev.tenders.findIndex(x => x.id === saved.id);
        if (idx >= 0) prev.tenders[idx] = saved;
        else prev.tenders.unshift(saved);
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/tender/save',
          content: `${publishNow ? '发布公告' : '保存草稿'}招标单 ${saved.tenderNo}（模板 ${saved.evalTplNo}）`,
          docNo: saved.tenderNo,
          actionType: publishNow ? '发布招标' : '保存草稿',
        });
        return prev;
      });
      setActiveId(saved.id);
      setMode('detail');
      ctx?.notify?.(publishNow ? `招标单 ${saved.tenderNo} 已正式发布` : `招标单 ${saved.tenderNo} 草稿已保存`);
    };

    const pickedExperts = state.specialists.filter(s => (draft.memberIds || []).includes(s.id));

    return (
      <QqtDetailShell
        title={`新建/编辑单标包招标单 · ${draft.tenderNo}`}
        status={draft.status}
        onBack={clearRouteDoc}
        actions={[
          { label: '保存草稿', tone: 'default', onClick: () => saveTenderDraft(false) },
          { label: '正式发布招标公告', tone: 'primary', icon: Send, onClick: () => saveTenderDraft(true) },
        ]}
      >
        <QqtTabs
          tabs={[
            { key: 'basic', label: '基本与日程配置' },
            { key: 'items', label: '招标物料行', badge: draft.items?.length || 0 },
            { key: 'bidders', label: '受邀投标供应商', badge: draft.bidders?.length || 0 },
            { key: 'experts', label: '评标专家小组', badge: pickedExperts.length },
          ]}
          active={createTab}
          onChange={setCreateTab}
        />
        <div className="p-4">
          {createTab === 'basic' && (
            <QqtFormGrid
              editable
              values={draft}
              onChange={(k, v) => {
                setDraft(old => {
                  const next = { ...old, [k]: v };
                  if (k === 'evalTplNo') {
                    const hit = activeEvalTemplates.find(t => t.tplNo === v);
                    if (hit) next.evalTplName = hit.name;
                  }
                  return next;
                });
              }}
              fields={[
                { key: 'tenderNo', label: '招标单号', readOnly: true },
                { key: 'shortTitle', label: '单据简称', required: true },
                { key: 'projectName', label: '项目名称', required: true },
                { key: 'projectNo', label: '项目编号', required: true },
                { key: 'tenderType', label: '招标类型', required: true, type: 'select', options: ['邀请招标', '公开招标'] },
                {
                  key: 'evalTplNo',
                  label: '评标模板（仅生效）',
                  required: true,
                  type: 'select',
                  options: activeEvalTemplates.map(t => ({ value: t.tplNo, label: `${t.tplNo} · ${t.name}` })),
                },
                { key: 'companyCode', label: '公司代码', type: 'select', options: orgOpts.companies.map(o => o.value) },
                { key: 'purchaseOrg', label: '采购组织', type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
                { key: 'purchaseGroup', label: '采购组', type: 'select', options: orgOpts.purchaseGroups.map(o => o.value) },
                { key: 'budgetAmount', label: '预算金额(元)', required: true, type: 'number' },
                { key: 'depositAmount', label: '保证金(元)', required: true, type: 'number' },
                { key: 'docFee', label: '标书费(元)', type: 'number' },
                { key: 'bidStartTime', label: '投标开始时间', required: true },
                { key: 'bidEndTime', label: '投标截止时间', required: true },
                { key: 'openTime', label: '计划开标时间', required: true },
                { key: 'evalEndTime', label: '评标截止时间', required: true },
                { key: 'paymentTerms', label: '付款条件' },
                { key: 'owner', label: '采购负责人', required: true },
              ]}
            />
          )}

          {createTab === 'items' && (
            <QqtEditableLineTable
              title="招标标的物明细"
              rows={draft.items || []}
              rowKey="lineNo"
              editable
              addLabel="选择主数据物料"
              onAddRow={() => setMatPickerOpen(true)}
              onChangeRow={(idx, k, v) => setDraft(old => ({ ...old, items: old.items.map((it, i) => (i === idx ? { ...it, [k]: v } : it)) }))}
              onDeleteRow={row => setDraft(old => ({ ...old, items: old.items.filter(i => i.lineNo !== row.lineNo) }))}
              columns={[
                { key: 'lineNo', title: '行号', width: 65, align: 'center' },
                { key: 'categoryCode', title: '物料分类编号', width: 115 },
                { key: 'materialCode', title: '物料编码', width: 145 },
                { key: 'materialName', title: '物料名称', width: 200 },
                { key: 'factory', title: '工厂', width: 185, editable: true, editType: 'select', options: orgOpts.factories.map(o => o.value) },
                { key: 'qty', title: '招标预估数量', width: 120, editable: true, editType: 'number', min: 1 },
                { key: 'unit', title: '单位', width: 70, align: 'center' },
                { key: 'brand', title: '品牌要求', width: 140, editable: true },
              ]}
            />
          )}

          {createTab === 'bidders' && (
            <div className="space-y-3">
              {draft.tenderType === '公开招标' && (
                <div className="px-3 py-2 bg-[#f6ffed] border border-[#b7eb8f] rounded text-[12.5px] text-[#389e0d]">
                  公开招标发布后，门户供应商可在线报名并通过【寻源资质审查】参与投标；您也可预设首批邀请单位。
                </div>
              )}
              <QqtButton tone="primary" icon={Plus} onClick={() => setSupPickerOpen(true)}>添加投标供应商</QqtButton>
              <QqtDataTable
                caption="受邀供应商"
                selectable={false}
                hidePagination
                rows={draft.bidders || []}
                rowKey="supplierEls"
                columns={[
                  { key: 'supplierEls', title: 'ELS账号', width: 125 },
                  { key: 'supplierName', title: '供应商名称', width: 240 },
                  { key: 'contact', title: '联系人', width: 100 },
                  { key: 'mobile', title: '手机', width: 130 },
                  { key: 'email', title: '邮箱', width: 190 },
                ]}
                rowActions={r => [
                  { label: '移除', danger: true, onClick: () => setDraft(old => ({ ...old, bidders: old.bidders.filter(b => b.supplierEls !== r.supplierEls) })) },
                ]}
              />
            </div>
          )}

          {createTab === 'experts' && (
            <div className="space-y-3">
              <QqtButton tone="primary" icon={Plus} onClick={() => setExpPickerOpen(true)}>抽选评标专家</QqtButton>
              <QqtDataTable
                caption="已抽选专家"
                selectable={false}
                hidePagination
                rows={pickedExperts}
                rowKey="id"
                columns={[
                  { key: 'subAccount', title: '子账号', width: 100 },
                  { key: 'name', title: '专家姓名', width: 130 },
                  { key: 'level', title: '级别', width: 125 },
                  { key: 'category', title: '专家类别', width: 170 },
                  { key: 'matCategory', title: '评审专业领域', width: 230 },
                ]}
                rowActions={r => [
                  { label: '移除', danger: true, onClick: () => setDraft(old => ({ ...old, memberIds: (old.memberIds || []).filter(id => id !== r.id) })) },
                ]}
              />
            </div>
          )}
        </div>

        {matPickerOpen && (
          <PickerModal
            open={matPickerOpen}
            title="选择招标物料"
            rows={state.materials.filter(m => m.groupDeleted !== '是')}
            rowKey="id"
            columns={[
              { key: 'code', title: '物料编码', width: 145 },
              { key: 'name', title: '物料名称', width: 210 },
              { key: 'category', title: '物料分类', width: 190 },
              { key: 'unit', title: '单位', width: 70 },
            ]}
            onClose={() => setMatPickerOpen(false)}
            onConfirm={picked => {
              setDraft(old => {
                let ln = old.items.length;
                const added = picked.map(m => ({
                  lineNo: ++ln,
                  materialCode: m.code,
                  materialName: m.name,
                  categoryCode: String(m.category || '').split('_')[0] || '3C01',
                  category: m.category || m.group,
                  brand: m.brand || '原厂认证',
                  factory: orgOpts.factories[0]?.value || 'D01_东莞塘厦智能制造一厂',
                  qty: 10000,
                  unit: m.unit,
                }));
                return { ...old, items: [...old.items, ...added] };
              });
            }}
          />
        )}

        {supPickerOpen && (
          <PickerModal
            open={supPickerOpen}
            title="选择受邀投标供应商"
            rows={state.suppliers.filter(s => s.stage !== '淘汰供应商' && s.stage !== '黑名单')}
            rowKey="elsAccount"
            columns={[
              { key: 'elsAccount', title: 'ELS账号', width: 120 },
              { key: 'name', title: '供应商名称', width: 240 },
              { key: 'contactName', title: '联系人', width: 100 },
              { key: 'contactEmail', title: '邮箱', width: 190 },
            ]}
            onClose={() => setSupPickerOpen(false)}
            onConfirm={picked => {
              const blocked = [];
              const okList = [];
              for (const p of picked) {
                const fr = checkSupplierFrozen(state, p.elsAccount, '寻源');
                if (!fr.ok) blocked.push(p.name);
                else okList.push(p);
              }
              if (blocked.length) ctx?.notify?.(`已拦截冻结状态供应商：${blocked.join('、')}`, 'warn');
              if (okList.length) {
                setDraft(old => {
                  const map = new Map((old.bidders || []).map(b => [b.supplierEls, b]));
                  okList.forEach(p => {
                    if (!map.has(p.elsAccount)) {
                      map.set(p.elsAccount, {
                        supplierEls: p.elsAccount,
                        erpCode: p.erpCode || '',
                        supplierName: p.name,
                        responseStatus: '待应标',
                        responseTime: '—',
                        contact: p.contactName || '',
                        mobile: p.regMobile || '',
                        email: p.contactEmail || '',
                        quaStatus: '审查通过',
                        docPerm: true,
                        bidPerm: true,
                        itemPrices: {},
                        totalBid: 0,
                        evalDetails: {},
                        techScore: 0,
                        bizScore: 0,
                        priceScore: 0,
                        totalScore: 0,
                        rank: map.size + 1,
                        attachments: [],
                      });
                    }
                  });
                  return { ...old, bidders: Array.from(map.values()) };
                });
              }
            }}
          />
        )}

        {expPickerOpen && (
          <PickerModal
            open={expPickerOpen}
            title="抽选评标专家"
            rows={state.specialists}
            rowKey="id"
            columns={[
              { key: 'subAccount', title: '子账号', width: 95 },
              { key: 'name', title: '姓名', width: 130 },
              { key: 'level', title: '级别', width: 120 },
              { key: 'category', title: '类别', width: 170 },
            ]}
            onClose={() => setExpPickerOpen(false)}
            onConfirm={picked => {
              setDraft(old => ({ ...old, memberIds: [...new Set([...(old.memberIds || []), ...picked.map(p => p.id)])] }));
            }}
          />
        )}
      </QqtDetailShell>
    );
  }

  // 招标 8 大 Tab 详情页（动态数据驱动，杜绝未开标假节支与硬编码穿帮）
  if (mode === 'detail' && curTender) {
    const saving = calcTenderSaving(curTender);
    const assignedMembers = state.specialists.filter(sp => (curTender.memberIds || []).includes(sp.id));

    const projectFields = [
      { key: 'projectNo', label: '项目编号' },
      { key: 'projectName', label: '项目名称' },
      { key: 'templateName', label: '招标模式/模板' },
      { key: 'paymentTerms', label: '付款条件', value: curTender.paymentTerms || '月结60天(60 DAYS AMS)' },
      { key: 'incoterms', label: '交货条件', value: curTender.incoterms || 'DDP 强盛智能制造基地' },
      { key: 'publishTime', label: '发布时间', value: curTender.publishTime || '未发布' },
      { key: 'publisher', label: '发布人' },
      { key: 'approvalStatus', label: '审批状态', value: curTender.approvalStatus || '未审批' },
      { key: 'companyCode', label: '公司代码' },
      { key: 'owner', label: '采购负责人', required: true },
      { key: 'purchaseOrg', label: '采购组织' },
      { key: 'purchaseGroup', label: '采购组' },
      { key: 'tel', label: '联系电话', value: state.tenant.phone || '0755-86998801' },
      { key: 'addr', label: '联系地址', value: state.tenant.address },
      { key: 'roundText', label: '当前轮次', value: `第 ${curTender.roundNo || 1} 轮` },
      { key: 'linkedContractNo', label: '关联合同编号', value: curTender.linkedContractNo || '尚未生成', onClick: curTender.linkedContractNo ? () => ctx?.navigate?.('contracts', curTender.linkedContractNo) : undefined },
      { key: 'buyerMemo', label: '需方备注', value: curTender.shortTitle, span: 2 },
    ];

    const sublotFields = [
      { key: 'tenderNo', label: '分包单号' },
      { key: 'shortTitle', label: '分包名称' },
      { key: 'tenderType', label: '招标类型', required: true },
      { key: 'budgetAmount', label: '预算金额', precision: 2 },
      { key: 'quoteBasis', label: '报价项', value: '含税价' },
      { key: 'evalMethod', label: '评标方式', value: '线上综合评分法' },
      { key: 'awardMethod', label: '授标方式', value: '手动授标' },
      { key: 'decideMethod', label: '定标方式', value: '综合决标' },
      { key: 'tenderMode', label: '发标方式', value: curTender.tenderMode || '单包' },
    ];

    const noticeFields = [
      { key: 'evalTplName', label: '评标模板名称', required: true },
      { key: 'evalTplNo', label: '评标模板编码', onClick: () => ctx?.navigate?.('evalTemplates', curTender.evalTplNo) },
      { key: 'pubScope', label: '公开范围', value: curTender.tenderType === '公开招标' ? 'SRM门户、企企通阳光招采网' : '受邀供应商门户' },
      { key: 'docFee', label: '标书费用', precision: 2 },
      { key: 'depositAmount', label: '保证金', required: true, precision: 2 },
      { key: 'bidStartTime', label: '投标开始时间', required: true },
      { key: 'bidEndTime', label: '投标截止时间', required: true },
      { key: 'openTime', label: '计划开标时间', required: true },
      { key: 'evalEndTime', label: '评标截止时间', required: true },
      { key: 'actualOpen', label: '实际开标时间', value: curTender.actualOpenTime || '待开标' },
      { key: 'status', label: '招标单状态' },
      { key: 'roundNo', label: '轮次' },
      { key: 'resultApproval', label: '结果审批状态', value: curTender.resultApproval || '未审批' },
      { key: 'savingAmt', label: '节支金额', value: saving.savingAmtText },
      { key: 'savingRate', label: '节支率', value: saving.savingRateText },
    ];

    const timeline6 = [
      { stage: '1. 在线报名', time: curTender.publishTime || '待发布', done: curTender.status !== '新建' },
      { stage: '2. 标书与保证金', time: curTender.bidStartTime, done: curTender.status !== '新建' },
      { stage: '3. 投标响应截止', time: curTender.bidEndTime, done: ['已开标', '评标中', '定标中', '已定标'].includes(curTender.status) },
      { stage: '4. 密封开标解密', time: curTender.actualOpenTime || curTender.openTime, done: ['已开标', '评标中', '定标中', '已定标'].includes(curTender.status) },
      { stage: '5. 专家技术商务评标', time: curTender.evalEndTime, done: ['定标中', '已定标'].includes(curTender.status) },
      { stage: '6. 决标与中标通知', time: curTender.awardTime || '待定标', done: curTender.status === '已定标' },
    ];

    const enrichedBidders = (curTender.bidders || []).map(b => {
      const sup = state.suppliers.find(s => s.elsAccount === b.supplierEls);
      return { ...b, email: b.email || sup?.contactEmail || '—', mobile: b.mobile || sup?.regMobile || '—' };
    });

    return (
      <QqtDetailShell
        title={`单标包招标详情 · ${curTender.tenderNo}`}
        subtitle={curTender.shortTitle}
        status={curTender.status}
        copyValue={curTender.tenderNo}
        onBack={clearRouteDoc}
        actions={[
          curTender.status === '新建' && { label: '编 辑', tone: 'default', onClick: () => openCreate(curTender) },
          curTender.status !== '新建' && { label: '招标大厅', tone: 'primary', icon: Layers, onClick: () => setMode('hall') },
          { label: '单据联查', tone: 'default', onClick: () => ctx?.openDocTrace?.(curTender.tenderNo) },
          { label: '查看流程', tone: 'default', onClick: () => ctx?.openBpmFlow?.({ docNo: curTender.tenderNo, bizType: '单标包招标立项审批流', status: curTender.approvalStatus || '审批通过' }) },
        ]}
      >
        <QqtTabs
          tabs={[
            { key: 'project', label: '项目信息' },
            { key: 'sublot', label: '分包信息' },
            { key: 'notice', label: '公告信息与时间轴' },
            { key: 'items', label: '招标行信息', badge: curTender.items?.length || 0 },
            { key: 'suppliers', label: '供应商信息', badge: enrichedBidders.length },
            { key: 'members', label: '参与人员', badge: assignedMembers.length },
            { key: 'reqFiles', label: '附件需求清单', badge: curTender.reqFiles?.length || 0 },
            { key: 'files', label: '附件', badge: curTender.files?.length || 0 },
          ]}
          active={detailTab}
          onChange={setDetailTab}
        />

        <div className="p-4 space-y-4">
          {detailTab === 'project' && <QqtFormGrid fields={projectFields} values={curTender} editable={false} />}
          {detailTab === 'sublot' && <QqtFormGrid fields={sublotFields} values={curTender} editable={false} />}
          {detailTab === 'notice' && (
            <div className="space-y-4">
              <div className="p-3.5 bg-[#f7f9fc] border border-[#d6e4ff] rounded">
                <div className="text-[12.5px] font-semibold text-[#1d39c4] mb-2.5">招投标全生命周期 6 阶段里程碑</div>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
                  {timeline6.map(st => (
                    <div key={st.stage} className={`p-2.5 rounded border text-[12px] ${st.done ? 'bg-[#f6ffed] border-[#b7eb8f]' : 'bg-white border-[#e8e8e8]'}`}>
                      <div className="font-semibold text-[#262626]">{st.stage}</div>
                      <div className="font-mono text-[11px] text-[#595959] mt-1">{st.time}</div>
                    </div>
                  ))}
                </div>
              </div>
              <QqtFormGrid fields={noticeFields} values={curTender} editable={false} />
            </div>
          )}
          {detailTab === 'items' && (
            <QqtDataTable
              caption="招标行信息"
              selectable={false}
              hidePagination
              rows={curTender.items || []}
              rowKey="lineNo"
              columns={[
                { key: 'lineNo', title: '序号', width: 65, align: 'center' },
                { key: 'status', title: '行状态', width: 105, render: () => <QqtStatusBadge value={curTender.status} /> },
                { key: 'factory', title: '工厂', width: 195, render: v => <PinkCell>{v}</PinkCell> },
                { key: 'brand', title: '品牌', width: 130 },
                { key: 'categoryCode', title: '物料分类编号', width: 115, render: (v, r) => v || String(r.category || '').split('_')[0] || '—' },
                { key: 'category', title: '物料分类', width: 185 },
                { key: 'materialCode', title: '物料编码', width: 150 },
                { key: 'materialName', title: '物料描述', width: 225 },
                { key: 'qty', title: '招标预估数量', width: 120, type: 'number' },
                { key: 'unit', title: '单位', width: 70, align: 'center' },
              ]}
            />
          )}
          {detailTab === 'suppliers' && (
            <QqtDataTable
              caption="投标供应商信息"
              selectable={false}
              hidePagination
              rows={enrichedBidders}
              rowKey="supplierEls"
              onElsClick={ctx?.onElsClick}
              columns={[
                { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
                { key: 'erpCode', title: '供应商ERP编码', width: 125 },
                { key: 'supplierName', title: '供应商名称', width: 230 },
                { key: 'quaStatus', title: '资质状态', width: 105, render: v => <QqtStatusBadge value={v || '审查通过'} /> },
                { key: 'responseStatus', title: '响应状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
                { key: 'responseTime', title: '响应时间', width: 160 },
                { key: 'contact', title: '联系人', width: 95 },
                { key: 'mobile', title: '手机号', width: 125 },
                { key: 'email', title: '邮箱', width: 185 },
              ]}
            />
          )}
          {detailTab === 'members' && (
            <QqtDataTable
              caption="评标专家及项目小组成员"
              selectable={false}
              hidePagination
              rows={assignedMembers}
              rowKey="id"
              columns={[
                { key: 'subAccount', title: '子账号', width: 100 },
                { key: 'name', title: '姓名', width: 130 },
                { key: 'level', title: '专家级别', width: 130 },
                { key: 'category', title: '专家类别', width: 180 },
                { key: 'duty', title: '项目分工', width: 150, render: (_, r) => curTender.memberDuties?.[r.id] || '评标专家' },
                { key: 'matCategory', title: '负责评审范畴', width: 230 },
              ]}
            />
          )}
          {detailTab === 'reqFiles' && (
            <QqtDataTable
              caption="投标文件需求清单"
              selectable={false}
              hidePagination
              rows={curTender.reqFiles || []}
              columns={[
                { key: 'fileType', title: '文件类型', width: 290 },
                { key: 'stageType', title: '阶段类型', width: 120 },
                { key: 'required', title: '是否必填', width: 90, align: 'center' },
                { key: 'remark', title: '备注', width: 220 },
              ]}
            />
          )}
          {detailTab === 'files' && (
            <QqtAttachmentPanel
              files={curTender.files || []}
              editable={curTender.status === '新建' || curTender.status === '招标中'}
              docNo={curTender.tenderNo}
              bizType="招标文件"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => {
                commit(prev => {
                  const t = prev.tenders.find(x => x.id === curTender.id);
                  if (t) t.files = [...(t.files || []), entry];
                  return prev;
                });
              }}
            />
          )}
        </div>
      </QqtDetailShell>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchaseBiddingHeadList"
        caption="单标包招标管理列表"
        rows={state.tenders}
        statusField="status"
        statusTabs={TENDER_STATUS_TABS}
        queryFields={[
          { key: 'tenderNo', label: '招标单号', placeholder: '请输入招标单号', keys: ['tenderNo', 'shortTitle', 'projectName'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: () => openCreate(null) },
          { label: '更多', dropdownItems: [{ label: '导出招标项目', onClick: () => exportCsv('强盛科技_招标管理') }] },
        ]}
        columns={[
          { key: 'tenderNo', title: '招标单号', width: 155, onClick: r => { setActiveId(r.id); setMode('detail'); } },
          { key: 'shortTitle', title: '单据简称', width: 235 },
          { key: 'status', title: '招标状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
          { key: 'tenderType', title: '招标类型', width: 100 },
          { key: 'templateName', title: '模板名称', width: 110 },
          { key: 'evalTplName', title: '评标模板名称', width: 235 },
          { key: 'evalTplNo', title: '评标模板编码', width: 150, onClick: r => ctx?.navigate?.('evalTemplates', r.evalTplNo) },
          { key: 'projectName', title: '项目名称', width: 240 },
          { key: 'projectNo', title: '项目编号', width: 155 },
          { key: 'publishTime', title: '发布时间', width: 160 },
          { key: 'publisher', title: '发布人', width: 135 },
        ]}
        actionWidth={205}
        rowActions={row => {
          const isNew = row.status === '新建';
          return [
            {
              label: '沟通',
              disabled: isNew,
              onClick: () => ctx?.openImChat?.({
                bizNo: row.tenderNo,
                company: row.bidders?.[0]?.supplierName || '投标人组',
                name: row.bidders?.[0]?.supplierName || row.shortTitle,
              }),
            },
            { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
            { label: '编辑', disabled: !isNew, onClick: () => openCreate(row) },
            {
              label: '更多',
              items: [
                { label: '招标大厅', disabled: isNew, onClick: () => { setActiveId(row.id); setMode('hall'); } },
                {
                  label: '新轮次',
                  disabled: isNew || row.status === '已定标' || row.status === '已创建新轮次',
                  onClick: () => {
                    commit(prev => {
                      const old = prev.tenders.find(x => x.id === row.id);
                      if (old) old.status = '已创建新轮次';
                      prev.tenders.unshift({
                        ...structuredClone(row),
                        id: `ZB-R-${Date.now()}`,
                        roundNo: (row.roundNo || 1) + 1,
                        status: '招标中',
                        actualOpenTime: '',
                        awardNoticeSent: false,
                      });
                      return prev;
                    });
                    ctx?.notify?.(`已创建招标单 ${row.tenderNo} 新一轮招标`);
                  },
                },
                {
                  label: '删除',
                  danger: true,
                  disabled: !isNew,
                  onClick: () => setConfirmState({
                    title: '确认删除招标草稿',
                    message: `确定永久删除草稿 ${row.tenderNo} 吗？`,
                    tone: 'danger',
                    onConfirm: () => {
                      commit(prev => {
                        prev.tenders = prev.tenders.filter(x => x.id !== row.id);
                        return prev;
                      });
                      ctx?.notify?.(`已删除草稿 ${row.tenderNo}`);
                    },
                  }),
                },
              ],
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        tone={confirmState?.tone || 'danger'}
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm?.()}
      />
    </>
  );
}

/* S3. 供应商端：招投标管理与投标大厅 */
export function SupplierTendersPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const supObj = resolveSupplier(ctx, state.suppliers);
  const supEls = supObj.elsAccount;
  const supName = supObj.name;
  const actor = getActor(ctx);

  const [mode, setMode] = useState('list'); // 'list' | 'hall'
  const [activeId, setActiveId] = useState(null);
  const [unitPrices, setUnitPrices] = useState({});
  const [bidAttachments, setBidAttachments] = useState([]);
  const [askModalTender, setAskModalTender] = useState(null);
  const [askForm, setAskForm] = useState({ title: '', question: '' });

  // 邀请招标严格按受邀名单隔离；公开招标对全门户可见
  const supTenders = useMemo(() => {
    return state.tenders
      .filter(t => t.status !== '新建' && (t.tenderType === '公开招标' || (t.bidders || []).some(b => b.supplierEls === supEls)))
      .map(t => {
        const myB = (t.bidders || []).find(b => b.supplierEls === supEls);
        const mySqr = (state.sourcingQuaReviews || []).find(r => r.sourceNo === t.tenderNo && r.supplierEls === supEls);
        let myStatus = myB?.responseStatus || '待报名';
        if (t.tenderType === '公开招标' && !myB && mySqr) {
          myStatus = mySqr.status === '未审查' ? '资格预审中' : mySqr.status;
        }
        return {
          ...t,
          myStatus,
          myBidTotal: myB?.totalBid || 0,
        };
      });
  }, [state.tenders, state.sourcingQuaReviews, supEls]);

  const openBidHall = t => {
    const myB = (t.bidders || []).find(b => b.supplierEls === supEls);
    const map = {};
    (t.items || []).forEach(it => {
      map[it.materialCode] = myB?.itemPrices?.[it.materialCode] > 0 ? myB.itemPrices[it.materialCode] : '';
    });
    setUnitPrices(map);
    setBidAttachments(myB?.attachments || []);
    setActiveId(t.id);
    setMode('hall');
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    supTenders,
    (t, id) => t.id === id || t.tenderNo === id,
    hit => openBidHall(hit),
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const activeTender = supTenders.find(t => t.id === activeId);

  const handleEnrollPublicTender = t => {
    const freeze = checkSupplierFrozen(state, supEls, '寻源');
    if (!freeze.ok) {
      ctx?.notify?.(freeze.reason, 'error');
      return;
    }
    const existSqr = (state.sourcingQuaReviews || []).find(r => r.sourceNo === t.tenderNo && r.supplierEls === supEls);
    if (existSqr && existSqr.status === '未审查') {
      ctx?.notify?.(`已提交资格预审（${existSqr.reviewNo}），请等待采购方审核`, 'warn');
      return;
    }
    if (t.tenderType === '公开招标') {
      const reviewNo = nextDocNo('SQR', (state.sourcingQuaReviews || []).map(q => q.reviewNo));
      commit(prev => {
        prev.sourcingQuaReviews.unshift({
          id: `SQR-${Date.now()}`,
          reviewNo,
          supplierEls: supEls,
          supplierName: supName,
          status: '未审查',
          bidder: supObj.contactName || '授权代表',
          sourceType: '招标',
          sourceNo: t.tenderNo,
          remark: '供应商门户在线报名公开招标，请采购方审核资质',
          createdBy: actor,
          createdDate: NOW_STR(),
          attachments: [
            { id: `SQRATT-${Date.now()}`, name: `${supName}_${t.tenderNo}_投标资格预审包.pdf`, fileName: `${supName}_${t.tenderNo}_投标资格预审包.pdf`, fileType: '资质预审文件', fileSize: 615000, uploader: actor, uploadTime: NOW_STR(), remark: '公开招标报名' },
          ],
        });
        return prev;
      });
      ctx?.notify?.(`已提交公开招标资格预审报名（${reviewNo}），待采购方【寻源资质审查】通过后即可解锁投标`);
    } else {
      commit(prev => {
        const target = prev.tenders.find(x => x.id === t.id);
        const myB = target?.bidders.find(b => b.supplierEls === supEls);
        if (myB && myB.responseStatus === '待应标') {
          myB.responseStatus = '已报名应标';
          myB.responseTime = NOW_STR();
        }
        return prev;
      });
      ctx?.notify?.('已确认应标邀请');
    }
  };

  if (mode === 'hall' && activeTender) {
    const freeze = checkSupplierFrozen(state, supEls, '寻源');
    const myB = (activeTender.bidders || []).find(b => b.supplierEls === supEls);
    const mySqr = (state.sourcingQuaReviews || []).find(r => r.sourceNo === activeTender.tenderNo && r.supplierEls === supEls);
    const sqrPassed = activeTender.tenderType === '邀请招标'
      ? Boolean(myB)
      : (myB?.quaStatus === '审查通过' || mySqr?.status === '审查通过');
    const bidPermOk = myB ? myB.bidPerm !== false : sqrPassed;
    const canBid = activeTender.status === '招标中' && sqrPassed && bidPermOk && freeze.ok;

    const totalAmt = (activeTender.items || []).reduce(
      (s, it) => s + (Number(unitPrices[it.materialCode]) || 0) * (Number(it.qty) || 0),
      0
    );

    const handleSubmitTenderBid = () => {
      const itemPrices = {};
      for (const it of activeTender.items || []) {
        const up = Number(unitPrices[it.materialCode]);
        if (!Number.isFinite(up) || up <= 0) {
          ctx?.notify?.(`请完整填写物料 ${it.materialCode}（${it.materialName}）的有效含税投标单价（须大于 0）`, 'warn');
          return;
        }
        itemPrices[it.materialCode] = Number(up.toFixed(4));
      }

      commit(prev => {
        const t = prev.tenders.find(x => x.id === activeTender.id);
        if (!t) return prev;
        let b = t.bidders.find(x => x.supplierEls === supEls);
        if (!b) {
          b = {
            supplierEls: supEls,
            erpCode: supObj.erpCode || '',
            supplierName: supName,
            responseStatus: '已投标',
            responseTime: NOW_STR(),
            contact: supObj.contactName || '',
            mobile: supObj.regMobile || '',
            email: supObj.contactEmail || '',
            quaStatus: '审查通过',
            docPerm: true,
            bidPerm: true,
            itemPrices,
            totalBid: Number(totalAmt.toFixed(2)),
            evalDetails: {},
            techScore: 0,
            bizScore: 0,
            priceScore: 0,
            totalScore: 0,
            rank: t.bidders.length + 1,
            attachments: bidAttachments,
          };
          t.bidders.push(b);
        } else {
          b.responseStatus = '已投标';
          b.responseTime = NOW_STR();
          b.itemPrices = itemPrices;
          b.totalBid = Number(totalAmt.toFixed(2));
          b.attachments = bidAttachments;
        }
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/tender/bid',
          content: `供应商 ${supName} 加密投递招标单 ${t.tenderNo}（含税总报价 ¥${totalAmt.toLocaleString()}）`,
          docNo: t.tenderNo,
          actionType: '加密投标',
        });
        return prev;
      });
      ctx?.notify?.(`标书加密投递成功！含税总报价 ¥${totalAmt.toLocaleString()} 已封存等待开标解密与专家评标`);
      clearRouteDoc();
    };

    return (
      <QqtDetailShell
        title={`供应商在线投标大厅 · ${activeTender.tenderNo}`}
        subtitle={`${activeTender.projectName} | 截标：${activeTender.bidEndTime}`}
        status={activeTender.status}
        copyValue={activeTender.tenderNo}
        onBack={clearRouteDoc}
        actions={[
          !sqrPassed && activeTender.status === '招标中' && {
            label: mySqr?.status === '未审查' ? '资格预审审核中' : '在线报名提交资质审查',
            tone: 'primary',
            icon: UserCheck,
            disabled: mySqr?.status === '未审查' || !freeze.ok,
            onClick: () => handleEnrollPublicTender(activeTender),
          },
          { label: '发起寻源答疑(MN)', tone: 'default', onClick: () => setAskModalTender(activeTender) },
          {
            label: '正式加密投递标书',
            tone: 'primary',
            icon: Send,
            disabled: !canBid,
            onClick: handleSubmitTenderBid,
          },
        ]}
      >
        <div className="p-4 space-y-4">
          {!freeze.ok && (
            <div className="p-3 bg-[#fff1f0] border border-[#ffa39e] rounded text-[12.5px] text-[#cf1322] flex items-center gap-2">
              <AlertTriangle size={15} /> {freeze.reason}
            </div>
          )}
          {!sqrPassed && (
            <div className="p-3 bg-[#fffbe6] border border-[#ffe58f] rounded text-[12.5px] text-[#ad6800]">
              {activeTender.tenderType === '公开招标'
                ? (mySqr?.status === '未审查'
                    ? `贵司资格预审单 ${mySqr.reviewNo} 正在审核中，采购方审查通过后自动解锁投标。`
                    : '公开招标须先在线报名并通过采购方【寻源资质审查(SQR)】后方可上传报价标书。')
                : '贵司未在本次邀请招标受邀名单内。'}
            </div>
          )}
          {sqrPassed && !bidPermOk && (
            <div className="p-3 bg-[#fff1f0] border border-[#ffa39e] rounded text-[12.5px] text-[#cf1322]">
              采购方当前已在【招标大厅】关闭贵司的投标上传权限（请核验保证金到账情况并联系采购负责人开启）。
            </div>
          )}
          {activeTender.status === '已定标' && (
            <div className="p-3.5 bg-[#f6ffed] border border-[#b7eb8f] rounded text-[13px] text-[#389e0d]">
              本项目已完成定标决标！中标单位：<strong>{activeTender.winnerName || '已公示'}</strong>。
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="font-semibold text-[13.5px]">1. 物料分项投标报价信息（按物料行填报真实含税单价）</span>
            <span className="text-[13px]">投标含税总额：<strong className="font-mono text-[#0958d9] text-[15px]">¥{totalAmt.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
          </div>
          <div className="qqt-table-wrap">
            <table className="qqt-table">
              <thead>
                <tr>
                  <th className="w-12 text-center">序号</th>
                  <th>物料编码</th>
                  <th>物料描述</th>
                  <th className="text-right">招标数量</th>
                  <th className="text-center">单位</th>
                  <th className="is-editable-col w-40 text-right">✎ 含税投标单价(元)</th>
                  <th className="text-right">含税总金额(元)</th>
                </tr>
              </thead>
              <tbody>
                {(activeTender.items || []).map(it => {
                  const raw = unitPrices[it.materialCode] ?? '';
                  const up = Number(raw) || 0;
                  return (
                    <tr key={it.materialCode}>
                      <td className="text-center">{it.lineNo}</td>
                      <td className="font-mono font-semibold">{it.materialCode}</td>
                      <td>{it.materialName}</td>
                      <td className="text-right">{Number(it.qty).toLocaleString()}</td>
                      <td className="text-center">{it.unit}</td>
                      <td className="is-editable-col">
                        <input
                          type="number"
                          step="0.01"
                          disabled={!canBid}
                          placeholder="请输入含税单价"
                          value={raw}
                          onChange={e => setUnitPrices(old => ({ ...old, [it.materialCode]: e.target.value }))}
                          className="qqt-input w-32 text-right bg-white"
                        />
                      </td>
                      <td className="text-right font-mono font-semibold">
                        {up > 0 ? `¥${(up * Number(it.qty)).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="font-semibold text-[13.5px]">2. 商务标、技术标与电子投标保函上传区</div>
          <QqtAttachmentPanel
            editable={canBid}
            docNo={activeTender.tenderNo}
            bizType="供应商投标文件"
            uploader={actor}
            ctx={ctx}
            files={bidAttachments}
            onUpload={entry => setBidAttachments(old => [...old, entry])}
            onDelete={(_, idx) => setBidAttachments(old => old.filter((__, i) => i !== idx))}
            emptyText="请上传技术标正本、分项报价表及电子投标保函扫描件"
          />
        </div>
      </QqtDetailShell>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="SupplierTenderList"
        caption="供应商招投标管理"
        rows={supTenders}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '招标中', label: '投标中' },
          { key: '已开标', label: '已开标' },
          { key: '评标中', label: '评标中' },
          { key: '定标中', label: '定标中' },
          { key: '已定标', label: '已定标' },
          { key: '流标', label: '流标/废标', match: r => r.status === '流标' || r.status === '废标' },
        ]}
        queryFields={[
          { key: 'tenderNo', label: '招标单号', placeholder: '请输入招标单号', keys: ['tenderNo', 'shortTitle'] },
        ]}
        toolbarActions={() => [
          { label: '答疑列表 / 发起提问', tone: 'primary', onClick: () => ctx?.navigate?.('mentorings') },
        ]}
        columns={[
          { key: 'tenderNo', title: '招标单号', width: 155, onClick: r => openBidHall(r) },
          { key: 'tenderType', title: '招标类型', width: 100 },
          { key: 'shortTitle', title: '单据简称', width: 240 },
          { key: 'evalTplName', title: '评标模板名称', width: 230 },
          { key: 'projectName', title: '项目名称', width: 235 },
          { key: 'myStatus', title: '我方投标状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
          { key: 'status', title: '项目阶段', width: 105, render: v => <QqtStatusBadge value={v} /> },
          { key: 'publishTime', title: '发布时间', width: 160 },
          { key: 'publisher', title: '发布人', width: 130 },
        ]}
        actionWidth={205}
        rowActions={row => [
          {
            label: '报名应标',
            disabled: row.status !== '招标中',
            onClick: () => handleEnrollPublicTender(row),
          },
          { label: '投标大厅', onClick: () => openBidHall(row) },
          { label: '提问', onClick: () => setAskModalTender(row) },
        ]}
      />

      {askModalTender && (
        <QqtDialog
          open={Boolean(askModalTender)}
          title={`向采购方发起寻源提问 · ${askModalTender.tenderNo}`}
          width={540}
          onClose={() => setAskModalTender(null)}
          footer={
            <>
              <QqtButton onClick={() => setAskModalTender(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  if (!askForm.title.trim() || !askForm.question.trim()) {
                    ctx?.notify?.('请填写提问标题与具体疑问内容', 'warn');
                    return;
                  }
                  const mnNo = nextDocNo('MN', state.mentorings.map(m => m.mnNo));
                  commit(prev => {
                    prev.mentorings.unshift({
                      id: `MN-${Date.now()}`,
                      mnNo,
                      supplierEls: supEls,
                      supplierName: supName,
                      bizType: '招标',
                      bizNo: askModalTender.tenderNo,
                      bizDesc: askModalTender.shortTitle,
                      bizId: askModalTender.id,
                      title: askForm.title.trim(),
                      question: askForm.question.trim(),
                      targetScope: '全部供应商',
                      readStatus: '未读',
                      contactSub: '1001',
                      contactName: supObj.contactName || '授权代表',
                      contactMobile: supObj.regMobile || '—',
                      contactEmail: supObj.contactEmail || '—',
                      receiveTime: NOW_STR(),
                      attachments: [],
                      replies: [],
                    });
                    return prev;
                  });
                  setAskModalTender(null);
                  setAskForm({ title: '', question: '' });
                  ctx?.notify?.(`已生成寻源答疑单 ${mnNo} 并推送采购端`);
                }}
              >
                提交提问
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <input
              type="text"
              placeholder="* 请输入提问标题"
              value={askForm.title}
              onChange={e => setAskForm(o => ({ ...o, title: e.target.value }))}
              className="qqt-input w-full"
            />
            <textarea
              rows={4}
              placeholder="* 请详细描述技术或商务疑问内容..."
              value={askForm.question}
              onChange={e => setAskForm(o => ({ ...o, question: e.target.value }))}
              className="qqt-input w-full"
            />
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* 评标管理（BidEvalPage）—— 逐题条例动态打分加权汇总 + 真实 itemPrices 比价表 */
export function BidEvalPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const [activeId, setActiveId] = useState(null);
  const [evalView, setEvalView] = useState('result'); // 'openList' | 'result' | 'priceCompare'
  const [scoringBidder, setScoringBidder] = useState(null);
  const [evalAnswers, setEvalAnswers] = useState({});

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.tenders,
    (t, id) => t.id === id || t.tenderNo === id,
    hit => setActiveId(hit.id),
    () => setActiveId(null)
  );

  const evalRows = useMemo(
    () => state.tenders.filter(t => ['已开标', '评标中', '定标中', '已定标'].includes(t.status)),
    [state.tenders]
  );

  const curTender = state.tenders.find(t => t.id === activeId);

  if (curTender) {
    const tpl = state.evalTemplates.find(x => x.tplNo === curTender.evalTplNo) || { techWeight: 60, bizWeight: 40, regNos: [] };
    const assembledRegs = (state.evalRegulations || []).filter(r => (tpl.regNos || []).includes(r.regNo));
    const techRegs = assembledRegs.filter(r => r.regType === '技术');
    const bizRegs = assembledRegs.filter(r => r.regType === '商务');
    const priceWeight = Math.max(0, 100 - (Number(tpl.techWeight) || 0) - (Number(tpl.bizWeight) || 0));
    const validBids = (curTender.bidders || []).map(b => Number(b.totalBid)).filter(v => v > 0);
    const lowestBid = validBids.length ? Math.min(...validBids) : 0;

    const liveScoringPreview = scoringBidder
      ? computeEvalScores({
          tpl,
          regulations: state.evalRegulations,
          evalDetails: evalAnswers,
          bidderTotalBid: scoringBidder.totalBid,
          lowestTotalBid: lowestBid,
        })
      : null;

    const openScoringModal = bidder => {
      setScoringBidder(bidder);
      setEvalAnswers(structuredClone(bidder.evalDetails || {}));
    };

    const handleSaveExpertScore = () => {
      if (!scoringBidder || !liveScoringPreview) return;
      commit(prev => {
        const t = prev.tenders.find(x => x.id === curTender.id);
        const targetB = t?.bidders.find(x => x.supplierEls === scoringBidder.supplierEls);
        if (targetB) {
          targetB.evalDetails = structuredClone(evalAnswers);
          targetB.techScore = liveScoringPreview.techScore;
          targetB.bizScore = liveScoringPreview.bizScore;
          targetB.priceScore = liveScoringPreview.priceScore;
          targetB.totalScore = liveScoringPreview.totalScore;
        }
        t?.bidders.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0)).forEach((x, idx) => { x.rank = idx + 1; });
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/tender/evalScore',
          content: `招标单 ${curTender.tenderNo} 评标打分【${scoringBidder.supplierName}】：技术 ${liveScoringPreview.techScore} / 商务 ${liveScoringPreview.bizScore} / 综合 ${liveScoringPreview.totalScore}`,
          docNo: curTender.tenderNo,
          actionType: '专家评标打分',
        });
        return prev;
      });
      setScoringBidder(null);
      ctx?.notify?.(`已保存【${scoringBidder.supplierName}】逐题评分，综合得分 ${liveScoringPreview.totalScore} 分，排名已重算`);
    };

    return (
      <QqtDetailShell
        title={`在线评标专家工作台 · ${curTender.tenderNo}`}
        subtitle={`模板：${curTender.evalTplName}（技术 ${tpl.techWeight}% / 商务 ${tpl.bizWeight}%${priceWeight > 0 ? ` / 价格 ${priceWeight}%` : ''}）`}
        status={curTender.status}
        copyValue={curTender.tenderNo}
        onBack={clearRouteDoc}
        actions={[
          { label: '启动打分提醒', tone: 'default', onClick: () => ctx?.notify?.('已向评标委员会全体专家发送在线逐题打分待办') },
          {
            label: '完成评标（推送定标）',
            tone: 'primary',
            disabled: curTender.status === '已定标',
            onClick: () => {
              commit(prev => {
                const t = prev.tenders.find(x => x.id === curTender.id);
                if (t) t.status = '定标中';
                return prev;
              });
              ctx?.notify?.(`评标汇总完成，招标单 ${curTender.tenderNo} 已流转至【定标中】，请前往招标大厅定标`);
            },
          },
        ]}
      >
        <div className="p-4 space-y-3.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="inline-flex rounded-[2px] border border-[#d9d9d9] overflow-hidden">
              {[
                { key: 'openList', label: '开标一览表' },
                { key: 'result', label: '评标结果一览表' },
                { key: 'priceCompare', label: '分项比价表' },
              ].map(v => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setEvalView(v.key)}
                  className={`px-4 py-1.5 text-[12.5px] border-0 border-r last:border-r-0 border-[#d9d9d9] ${
                    evalView === v.key ? 'bg-[var(--qqt-primary)] text-white font-semibold' : 'bg-white text-[#262626]'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <span className="text-[12px] text-[#595959]">点击操作列【逐题打分】按评标模板关联的 {assembledRegs.length} 条条例逐题评分并自动加权排榜</span>
          </div>

          {evalView === 'openList' && (
            <QqtDataTable
              caption="开标一览表"
              selectable={false}
              hidePagination
              rows={curTender.bidders || []}
              rowKey="supplierEls"
              columns={[
                { key: 'supplierEls', title: '投标人ELS', width: 120 },
                { key: 'supplierName', title: '供应商名称', width: 250 },
                { key: 'contact', title: '授权代表', width: 100 },
                { key: 'responseTime', title: '标书解密时间', width: 165 },
                { key: 'responseStatus', title: '响应状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
                { key: 'totalBid', title: '唱标含税总价(元)', width: 165, type: 'number', precision: 2 },
              ]}
            />
          )}

          {evalView === 'result' && (
            <QqtDataTable
              caption="评标结果一览表"
              selectable={false}
              hidePagination
              rows={curTender.bidders || []}
              rowKey="supplierEls"
              columns={[
                { key: 'rank', title: '评分排名', width: 85, align: 'center' },
                { key: 'supplierName', title: '供应商名称', width: 235 },
                { key: 'contact', title: '投标人', width: 95 },
                { key: 'totalBid', title: '报价总额(元)', width: 145, type: 'number', precision: 2 },
                {
                  key: 'techProg',
                  title: '技术题进度',
                  width: 105,
                  align: 'center',
                  render: (_, r) => {
                    const cnt = techRegs.filter(reg => r.evalDetails?.[reg.regNo] !== undefined).length;
                    return `${cnt}/${techRegs.length}`;
                  },
                },
                { key: 'techScore', title: '技术分', width: 85, type: 'number', precision: 1 },
                {
                  key: 'bizProg',
                  title: '商务题进度',
                  width: 105,
                  align: 'center',
                  render: (_, r) => {
                    const cnt = bizRegs.filter(reg => r.evalDetails?.[reg.regNo] !== undefined).length;
                    return `${cnt}/${bizRegs.length}`;
                  },
                },
                { key: 'bizScore', title: '商务分', width: 85, type: 'number', precision: 1 },
                ...(priceWeight > 0 ? [{ key: 'priceScore', title: '价格分', width: 85, type: 'number', precision: 1 }] : []),
                { key: 'totalScore', title: '加权总得分', width: 110, type: 'number', precision: 1 },
              ]}
              rowActions={b => [
                { label: '逐题专家打分', onClick: () => openScoringModal(b) },
              ]}
            />
          )}

          {evalView === 'priceCompare' && (
            <QqtDataTable
              caption="招标物料分项比价表"
              selectable={false}
              hidePagination
              rows={(curTender.items || []).map(it => {
                const row = { ...it };
                (curTender.bidders || []).forEach((b, idx) => {
                  const realPrice = Number(b.itemPrices?.[it.materialCode] || 0);
                  row[`sup_${idx}`] = realPrice > 0 ? realPrice : null;
                });
                return row;
              })}
              rowKey="lineNo"
              columns={[
                { key: 'materialCode', title: '物料编码', width: 150 },
                { key: 'materialName', title: '物料名称', width: 220 },
                { key: 'qty', title: '招标数量', width: 115, type: 'number' },
                { key: 'unit', title: '单位', width: 70, align: 'center' },
                ...(curTender.bidders || []).map((b, idx) => ({
                  key: `sup_${idx}`,
                  title: `${b.supplierName.slice(0, 8)} 投标单价`,
                  width: 175,
                  align: 'right',
                  render: val => (val !== null && val > 0 ? <span className="font-mono font-semibold text-[#0958d9]">¥{Number(val).toFixed(2)}</span> : <span className="text-[#8c8c8c]">未填报分项价</span>),
                })),
              ]}
            />
          )}
        </div>

        {/* 逐题动态打分弹窗 */}
        {scoringBidder && (
          <QqtDialog
            open={Boolean(scoringBidder)}
            title={`专家逐题评标打分 · ${scoringBidder.supplierName}`}
            width={760}
            onClose={() => setScoringBidder(null)}
            footer={
              <div className="w-full flex items-center justify-between flex-wrap gap-2">
                <div className="text-[12.5px] text-[#262626]">
                  技术折算 <strong>{liveScoringPreview?.techScore ?? 0}</strong> ({tpl.techWeight}%) · 商务折算 <strong>{liveScoringPreview?.bizScore ?? 0}</strong> ({tpl.bizWeight}%)
                  {priceWeight > 0 && <> · 价格分 <strong>{liveScoringPreview?.priceScore ?? 0}</strong> ({priceWeight}%)</>}
                  {' → '}加权总得分：<strong className="text-[17px] font-mono text-[#389e0d]">{liveScoringPreview?.totalScore ?? 0}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <QqtButton onClick={() => setScoringBidder(null)}>取 消</QqtButton>
                  <QqtButton tone="primary" onClick={handleSaveExpertScore}>保存评分并重算排名</QqtButton>
                </div>
              </div>
            }
          >
            <div className="space-y-4">
              <div className="px-3 py-2 bg-[#e6f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
                关联模板：{curTender.evalTplName}（{curTender.evalTplNo}）· 共 {assembledRegs.length} 道评分条例，按维度满分折算为百分制后再按权重汇总。
              </div>

              {assembledRegs.length === 0 ? (
                <QqtEmpty text="当前评标模板未装配具体评分条例，请先在【评标模板】维护条例" />
              ) : (
                ['技术', '商务'].map(dim => {
                  const list = assembledRegs.filter(r => r.regType === dim);
                  if (!list.length) return null;
                  return (
                    <div key={dim} className="space-y-2.5">
                      <div className="font-semibold text-[13px] text-[#262626] border-l-3 border-[var(--qqt-primary)] pl-2">
                        {dim}标评分项（权重 {dim === '技术' ? tpl.techWeight : tpl.bizWeight}%）
                      </div>
                      {list.map((reg, idx) => {
                        const ans = evalAnswers[reg.regNo] || {};
                        return (
                          <div key={reg.regNo} className="border border-[#e8e8e8] rounded p-3 bg-[#fafafa] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-medium text-[13px]">
                                {idx + 1}. {reg.name}
                                <span className="ml-2 text-[11.5px] text-[#8c8c8c] font-mono">({reg.regNo} · 满分 {reg.fullScore} 分)</span>
                              </div>
                              <span className="font-mono font-semibold text-[#0958d9]">本题得分：{ans.score ?? 0} / {reg.fullScore}</span>
                            </div>
                            <div className="text-[12px] text-[#595959]">{reg.desc}</div>
                            {reg.inputType === '单选' && (reg.options || []).length > 0 ? (
                              <div className="space-y-1.5 pt-1">
                                {reg.options.map(opt => (
                                  <label key={opt.code} className={`flex items-center justify-between px-2.5 py-1.5 rounded border cursor-pointer bg-white text-[12.5px] ${ans.optionCode === opt.code ? 'border-[var(--qqt-primary)] bg-[#f0f7ff]' : 'border-[#e8e8e8]'}`}>
                                    <span className="inline-flex items-center gap-2">
                                      <input
                                        type="radio"
                                        name={`reg_${reg.regNo}`}
                                        checked={ans.optionCode === opt.code}
                                        onChange={() => setEvalAnswers(old => ({ ...old, [reg.regNo]: { optionCode: opt.code, score: Number(opt.score) || 0 } }))}
                                      />
                                      <span><strong>{opt.code}.</strong> {opt.label}</span>
                                    </span>
                                    <span className="font-mono text-[#389e0d] font-semibold">{opt.score} 分</span>
                                  </label>
                                ))}
                              </div>
                            ) : reg.inputType === '多选' && (reg.options || []).length > 0 ? (
                              <div className="space-y-1.5 pt-1">
                                {reg.options.map(opt => {
                                  const picked = Array.isArray(ans.optionCodes) ? ans.optionCodes : [];
                                  const checked = picked.includes(opt.code);
                                  return (
                                    <label key={opt.code} className="flex items-center justify-between px-2.5 py-1.5 rounded border cursor-pointer bg-white text-[12.5px] border-[#e8e8e8]">
                                      <span className="inline-flex items-center gap-2">
                                        <QqtCheckbox
                                          label={opt.label}
                                          checked={checked}
                                          onChange={v => {
                                            const nextCodes = v ? [...picked, opt.code] : picked.filter(c => c !== opt.code);
                                            const sum = Math.min(reg.fullScore, reg.options.filter(o => nextCodes.includes(o.code)).reduce((s, o) => s + (Number(o.score) || 0), 0));
                                            setEvalAnswers(old => ({ ...old, [reg.regNo]: { optionCodes: nextCodes, score: sum } }));
                                          }}
                                        />
                                        <span><strong>{opt.code}.</strong> {opt.label}</span>
                                      </span>
                                      <span className="font-mono text-[#389e0d]">+{opt.score} 分</span>
                                    </label>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="flex items-center gap-3 pt-1">
                                <span className="text-[12px] text-[#595959]">专家手输打分（0 ~ {reg.fullScore}）：</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={reg.fullScore}
                                  value={ans.score ?? ''}
                                  onChange={e => setEvalAnswers(old => ({ ...old, [reg.regNo]: { score: Math.min(reg.fullScore, Math.max(0, Number(e.target.value) || 0)) } }))}
                                  className="qqt-input w-28 text-right bg-white"
                                />
                                {reg.refAnswer && <span className="text-[11.5px] text-[#8c8c8c]">参考：{reg.refAnswer}</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          </QqtDialog>
        )}
      </QqtDetailShell>
    );
  }

  return (
    <StandardListPage
      tableCode="PurchaseEvaluationOfBidList"
      caption="评标管理列表"
      rows={evalRows}
      statusField="status"
      statusTabs={[
        { key: 'ALL', label: '全部' },
        { key: '已开标', label: '已开标' },
        { key: '评标中', label: '评标中' },
        { key: '定标中', label: '定标中' },
        { key: '已定标', label: '已定标' },
      ]}
      queryFields={[
        { key: 'tenderNo', label: '招标单号', placeholder: '请输入招标单号', keys: ['tenderNo', 'shortTitle'] },
      ]}
      columns={[
        { key: 'tenderNo', title: '招标单号', width: 155, onClick: r => setActiveId(r.id) },
        { key: 'shortTitle', title: '单据简称', width: 240 },
        { key: 'status', title: '当前阶段', width: 105, render: v => <QqtStatusBadge value={v} /> },
        { key: 'templateName', title: '模板名称', width: 105 },
        { key: 'evalTplName', title: '评标模板名称', width: 235 },
        { key: 'evalTplNo', title: '评标模板编码', width: 150 },
        { key: 'projectName', title: '项目名称', width: 235 },
        { key: 'projectNo', title: '项目编号', width: 150 },
        { key: 'publishTime', title: '发布时间', width: 160 },
        { key: 'publisher', title: '发布人', width: 130 },
      ]}
      actionWidth={155}
      rowActions={row => [
        { label: '评标工作台', onClick: () => setActiveId(row.id) },
        { label: '查看', onClick: () => setActiveId(row.id) },
      ]}
    />
  );
}

/* ============================================================================
 * 3. 评标模板（EvalTemplatesPage）
 *    - 修复 P1：权重改为 bizWeight + techWeight <= 100（剩余为价格分权重）；置无效/移除/删除重算条例引用锁
 * ============================================================================ */

export function EvalTemplatesPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [mode, setMode] = useState('list');
  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('basic');
  const [draft, setDraft] = useState(null);
  const [regPickerOpen, setRegPickerOpen] = useState(false);
  const [confirmState, setConfirmState] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.evalTemplates,
    (t, id) => t.id === id || t.tplNo === id,
    hit => {
      setActiveId(hit.id);
      setMode('detail');
    },
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const curTpl = state.evalTemplates.find(t => t.id === activeId);

  const openEdit = existing => {
    if (existing) {
      setDraft(structuredClone({ ...existing, attachments: existing.attachments || [] }));
    } else {
      const tplNo = nextDocNo('BET', state.evalTemplates.map(t => t.tplNo));
      setDraft({
        id: `BET-${Date.now()}`,
        tplNo,
        name: '2027新型氮化镓磁性器件综合评标模板',
        companyCode: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
        needApproval: '是',
        status: '未生效',
        purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
        approvalStatus: '未审批',
        baseType: '标准类型',
        bizWeight: 30,
        techWeight: 50,
        regNos: ['BR202602010001', 'BR202602050003'],
        attachments: [],
      });
    }
    setTab('basic');
    setMode('edit');
  };

  const saveTpl = activateNow => {
    const bw = Number(draft.bizWeight) || 0;
    const tw = Number(draft.techWeight) || 0;
    if (bw < 0 || tw < 0 || bw + tw > 100) {
      ctx?.notify?.(`商务权重(${bw}%)与技术权重(${tw}%)之和不得超过 100%（剩余权重自动分配给客观价格分）`, 'error');
      return;
    }
    const saved = {
      ...draft,
      bizWeight: bw,
      techWeight: tw,
      status: activateNow ? '生效' : '未生效',
      approvalStatus: activateNow ? '审批通过' : draft.approvalStatus,
    };
    commit(prev => {
      const idx = prev.evalTemplates.findIndex(x => x.id === saved.id);
      if (idx >= 0) prev.evalTemplates[idx] = saved;
      else prev.evalTemplates.unshift(saved);
      prev.evalRegulations = recomputeRegReferenceFlags(prev.evalRegulations, prev.evalTemplates);
      return prev;
    });
    setActiveId(saved.id);
    setMode('detail');
    ctx?.notify?.(activateNow ? `评标模板 ${saved.tplNo} 已审批生效，条例引用锁已同步更新` : `评标模板 ${saved.tplNo} 已保存`);
  };

  const handleInvalidateTpl = tpl => {
    commit(prev => {
      const t = prev.evalTemplates.find(x => x.id === tpl.id);
      if (t) t.status = '无效';
      prev.evalRegulations = recomputeRegReferenceFlags(prev.evalRegulations, prev.evalTemplates);
      return prev;
    });
    ctx?.notify?.(`模板 ${tpl.tplNo} 已置为【无效】，未被其他有效模板引用的评标条例已自动释放锁定`);
  };

  if (mode !== 'list') {
    const editable = mode === 'edit';
    const doc = editable ? draft : curTpl;
    if (!doc) return null;
    const assembledRegs = state.evalRegulations.filter(r => (doc.regNos || []).includes(r.regNo));
    const priceW = Math.max(0, 100 - (Number(doc.bizWeight) || 0) - (Number(doc.techWeight) || 0));

    return (
      <QqtDetailShell
        title={editable ? `维护评标模板 · ${doc.tplNo}` : `评标模板详情 · ${doc.tplNo}`}
        subtitle={`商务 ${doc.bizWeight}% + 技术 ${doc.techWeight}% + 价格分 ${priceW}%`}
        status={doc.status}
        copyValue={doc.tplNo}
        onBack={clearRouteDoc}
        actions={editable ? [
          { label: '保 存', tone: 'default', onClick: () => saveTpl(false) },
          { label: '提交审批并生效', tone: 'primary', onClick: () => saveTpl(true) },
        ] : [
          doc.status === '未生效' && { label: '编 辑', tone: 'default', onClick: () => openEdit(doc) },
          doc.status === '生效' && { label: '置为无效', tone: 'danger', onClick: () => handleInvalidateTpl(doc) },
        ]}
      >
        <QqtTabs
          tabs={[
            { key: 'basic', label: '基本信息' },
            { key: 'regs', label: '评标条例装配', badge: assembledRegs.length },
            { key: 'files', label: '条例附件', badge: doc.attachments?.length || 0 },
          ]}
          active={tab}
          onChange={setTab}
        />
        <div className="p-4">
          {tab === 'basic' && (
            <QqtFormGrid
              editable={editable}
              values={{ ...doc, priceWeight: priceW }}
              onChange={(k, v) => setDraft(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'tplNo', label: '评估项编码', readOnly: true },
                { key: 'name', label: '评标模板名称', required: true },
                { key: 'companyCode', label: '公司', type: 'select', options: orgOpts.companies.map(o => o.value) },
                { key: 'purchaseOrg', label: '采购组织', type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
                { key: 'needApproval', label: '是否需要审批', type: 'switch' },
                { key: 'approvalStatus', label: '审批状态', readOnly: true },
                { key: 'status', label: '模板状态', readOnly: true },
                { key: 'bizWeight', label: '商务权重(%)', type: 'number', required: true },
                { key: 'techWeight', label: '技术权重(%)', type: 'number', required: true },
                { key: 'priceWeight', label: '价格分权重(自动余量%)', readOnly: true },
              ]}
            />
          )}
          {tab === 'regs' && (
            <div className="space-y-2.5">
              {editable && (
                <QqtButton tone="primary" icon={Plus} onClick={() => setRegPickerOpen(true)}>从题库选入评标条例</QqtButton>
              )}
              <QqtDataTable
                caption="评标条例明细"
                selectable={false}
                hidePagination
                rows={assembledRegs}
                rowKey="regNo"
                columns={[
                  { key: 'tplCode', title: '评估项编码', width: 150, render: () => doc.tplNo },
                  { key: 'regNo', title: '条例编号', width: 150 },
                  { key: 'name', title: '条例名称', width: 240 },
                  { key: 'regType', title: '维度', width: 95, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'desc', title: '条例描述', width: 250 },
                  { key: 'inputType', title: '题目类型', width: 95 },
                  { key: 'refAnswer', title: '手输题参考答案', width: 185 },
                  { key: 'fullScore', title: '满分', width: 80, type: 'number' },
                ]}
                rowActions={editable ? r => [
                  {
                    label: '移除',
                    danger: true,
                    onClick: () => setDraft(old => ({ ...old, regNos: (old.regNos || []).filter(x => x !== r.regNo) })),
                  },
                ] : undefined}
              />
            </div>
          )}
          {tab === 'files' && (
            <QqtAttachmentPanel
              editable={editable}
              docNo={doc.tplNo}
              bizType="评标模板导则"
              uploader={actor}
              ctx={ctx}
              files={doc.attachments || []}
              onUpload={entry => setDraft(old => ({ ...old, attachments: [...(old.attachments || []), entry] }))}
              onDelete={(_, idx) => setDraft(old => ({ ...old, attachments: (old.attachments || []).filter((__, i) => i !== idx) }))}
            />
          )}
        </div>

        {regPickerOpen && (
          <PickerModal
            open={regPickerOpen}
            title="选择评标条例装配至模板"
            rows={state.evalRegulations}
            rowKey="regNo"
            columns={[
              { key: 'regNo', title: '条例编号', width: 150 },
              { key: 'name', title: '条例名称', width: 240 },
              { key: 'regType', title: '维度', width: 90 },
              { key: 'fullScore', title: '满分', width: 80 },
            ]}
            onClose={() => setRegPickerOpen(false)}
            onConfirm={picked => {
              setDraft(old => ({ ...old, regNos: [...new Set([...(old.regNos || []), ...picked.map(p => p.regNo)])] }));
            }}
          />
        )}
      </QqtDetailShell>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="BiddingEvaluationTemplate"
        caption="评标模板列表"
        rows={state.evalTemplates}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '评标模板编码或名称', keys: ['tplNo', 'name'] },
        ]}
        toolbarActions={() => [
          { label: '+ 新增', tone: 'primary', onClick: () => openEdit(null) },
        ]}
        columns={[
          { key: 'tplNo', title: '评标模板编码', width: 155, onClick: r => { setActiveId(r.id); setMode('detail'); } },
          { key: 'name', title: '评标模板名称', width: 260 },
          { key: 'companyCode', title: '公司代码', width: 200 },
          { key: 'needApproval', title: '是否需要审批', width: 110, align: 'center' },
          { key: 'status', title: '模板状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
          { key: 'purchaseOrg', title: '采购组织代码', width: 190 },
          { key: 'approvalStatus', title: '审批状态', width: 110 },
          { key: 'baseType', title: '模板类型', width: 110 },
          { key: 'bizWeight', title: '商务权重(%)', width: 105, type: 'number' },
          { key: 'techWeight', title: '技术权重(%)', width: 105, type: 'number' },
          { key: 'priceW', title: '价格分权重(%)', width: 115, align: 'right', render: (_, r) => Math.max(0, 100 - (Number(r.bizWeight) || 0) - (Number(r.techWeight) || 0)) },
        ]}
        actionWidth={195}
        rowActions={row => {
          const isDraft = row.status === '未生效';
          const isActive = row.status === '生效';
          return [
            { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
            { label: '编辑', disabled: !isDraft, reason: '仅未生效模板允许编辑', onClick: () => openEdit(row) },
            {
              label: '置无效',
              disabled: !isActive,
              reason: '仅生效状态模板可置为无效',
              onClick: () => handleInvalidateTpl(row),
            },
            {
              label: '更多',
              items: [
                {
                  label: '删除',
                  danger: true,
                  disabled: !isDraft,
                  onClick: () => setConfirmState({
                    title: '确认删除评标模板',
                    message: `确定永久删除未生效评标模板 ${row.tplNo} 吗？`,
                    tone: 'danger',
                    onConfirm: () => {
                      commit(prev => {
                        prev.evalTemplates = prev.evalTemplates.filter(x => x.id !== row.id);
                        prev.evalRegulations = recomputeRegReferenceFlags(prev.evalRegulations, prev.evalTemplates);
                        return prev;
                      });
                      ctx?.notify?.(`已删除评标模板 ${row.tplNo} 并重算条例引用锁`);
                    },
                  }),
                },
              ],
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        tone="danger"
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm?.()}
      />
    </>
  );
}

/* ============================================================================
 * 4. 评标条例（EvalRegulationsPage）
 *    - 保留亮点：isReferenced===true 严禁编辑与删除
 *    - 修复 P1：选项支持删除 + 满分校验 + QqtAttachmentPanel 真实附件 + 预览弹窗
 * ============================================================================ */

export function EvalRegulationsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [mode, setMode] = useState('list');
  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('basic');
  const [draft, setDraft] = useState(null);
  const [previewReg, setPreviewReg] = useState(null);
  const [confirmState, setConfirmState] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.evalRegulations,
    (r, id) => r.id === id || r.regNo === id,
    hit => {
      setActiveId(hit.id);
      setMode('detail');
    },
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const curReg = state.evalRegulations.find(r => r.id === activeId);

  const openEdit = existing => {
    if (existing?.isReferenced) {
      ctx?.notify?.('该评标条例已被评标模板引用，禁止编辑', 'error');
      return;
    }
    if (existing) {
      setDraft(structuredClone({ ...existing, attachments: existing.attachments || [] }));
    } else {
      const regNo = nextDocNo('BR', state.evalRegulations.map(r => r.regNo));
      setDraft({
        id: `BR-${Date.now()}`,
        regNo,
        name: 'RoHS 2.0及PFAS全氟化合物零检出环保评分条例',
        regType: '技术',
        typeName: '环保合规类',
        desc: '提供近 1 年内 SGS/CTI 第三方实验室检测原件',
        inputType: '单选',
        refAnswer: '全项零检出得满分',
        needFile: '是',
        mustFlag: '是',
        companyCode: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
        purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
        fullScore: 30,
        isReferenced: false,
        options: [
          { code: 'A', label: '提供SGS/CTI全套无卤&PFAS零检出报告', score: 30 },
          { code: 'B', label: '仅提供基础RoHS 2.0自我声明', score: 15 },
          { code: 'C', label: '无有效环保检测文件', score: 0 },
        ],
        attachments: [],
      });
    }
    setTab('basic');
    setMode('edit');
  };

  if (mode !== 'list') {
    const editable = mode === 'edit';
    const doc = editable ? draft : curReg;
    if (!doc) return null;

    const handleSaveReg = () => {
      if (!draft.name?.trim()) {
        ctx?.notify?.('请填写条例名称', 'warn');
        return;
      }
      const full = Number(draft.fullScore) || 0;
      if (full <= 0) {
        ctx?.notify?.('条例满分必须大于 0', 'error');
        return;
      }
      if (draft.inputType === '单选' && (draft.options || []).length > 0) {
        const overOpt = draft.options.find(o => Number(o.score) > full);
        if (overOpt) {
          ctx?.notify?.(`选项 ${overOpt.code} 分值(${overOpt.score})不能超过条例满分(${full})`, 'error');
          setTab('options');
          return;
        }
        const maxOpt = Math.max(...draft.options.map(o => Number(o.score) || 0));
        if (maxOpt < full) {
          ctx?.notify?.(`单选条例须至少有一个选项等于满分(${full}分)，当前最高选项为 ${maxOpt} 分`, 'error');
          setTab('options');
          return;
        }
      }
      commit(prev => {
        const idx = prev.evalRegulations.findIndex(x => x.id === draft.id);
        if (idx >= 0) prev.evalRegulations[idx] = draft;
        else prev.evalRegulations.unshift(draft);
        return prev;
      });
      setActiveId(draft.id);
      setMode('detail');
      ctx?.notify?.(`评标条例 ${draft.regNo} 已保存`);
    };

    return (
      <>
        <QqtDetailShell
          title={editable ? `维护评标条例 · ${doc.regNo}` : `评标条例详情 · ${doc.regNo}`}
          subtitle={doc.isReferenced ? '已被评标模板引用（只读锁定）' : '未被引用（可编辑/删除）'}
          status={doc.isReferenced ? '已锁定' : '正常'}
          copyValue={doc.regNo}
          onBack={clearRouteDoc}
          actions={[
            { label: '预览试题', tone: 'default', icon: Eye, onClick: () => setPreviewReg(doc) },
            ...(editable
              ? [{ label: '保 存', tone: 'primary', onClick: handleSaveReg }]
              : [{ label: '编 辑', tone: 'default', disabled: Boolean(doc.isReferenced), onClick: () => openEdit(doc) }]),
          ]}
        >
          <QqtTabs
            tabs={[
              { key: 'basic', label: '基本信息' },
              { key: 'options', label: '条例选项与分值', badge: doc.options?.length || 0 },
              { key: 'files', label: '附件', badge: doc.attachments?.length || 0 },
            ]}
            active={tab}
            onChange={setTab}
          />
          <div className="p-4">
            {tab === 'basic' && (
              <QqtFormGrid
                editable={editable}
                values={doc}
                onChange={(k, v) => setDraft(old => ({ ...old, [k]: v }))}
                fields={[
                  { key: 'regNo', label: '条例编号', readOnly: true },
                  { key: 'name', label: '条例名称', required: true },
                  { key: 'regType', label: '条例类型', required: true, type: 'select', options: ['技术', '商务'] },
                  { key: 'typeName', label: '类型名称' },
                  { key: 'desc', label: '条例描述', required: true },
                  { key: 'inputType', label: '题目类型', required: true, type: 'select', options: ['单选', '多选', '手输'] },
                  { key: 'refAnswer', label: '手输题参考答案' },
                  { key: 'needFile', label: '是否需要附件', required: true, type: 'select', options: ['是', '否'] },
                  { key: 'companyCode', label: '公司代码', type: 'select', options: orgOpts.companies.map(o => o.value) },
                  { key: 'purchaseOrg', label: '采购组织代码', type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
                  { key: 'fullScore', label: '满分', required: true, type: 'number' },
                  { key: 'mustFlag', label: '是否必填', type: 'select', options: ['是', '否'] },
                ]}
              />
            )}
            {tab === 'options' && (
              <QqtEditableLineTable
                title="评分选项与分值校验（单选最高项须等于满分）"
                rows={doc.options || []}
                rowKey="code"
                editable={editable}
                addLabel="添加评分选项"
                onAddRow={editable ? () => {
                  const nextCode = String.fromCharCode(65 + (draft.options?.length || 0));
                  setDraft(old => ({
                    ...old,
                    options: [...(old.options || []), { code: nextCode, label: '新增评分档位说明', score: 10 }],
                  }));
                } : undefined}
                onChangeRow={(idx, k, v) => {
                  setDraft(old => ({
                    ...old,
                    options: old.options.map((o, i) => (i === idx ? { ...o, [k]: v } : o)),
                  }));
                }}
                onDeleteRow={editable ? row => {
                  setDraft(old => ({
                    ...old,
                    options: old.options
                      .filter(o => o.code !== row.code)
                      .map((o, i) => ({ ...o, code: String.fromCharCode(65 + i) })),
                  }));
                } : undefined}
                columns={[
                  { key: 'code', title: '选项编号', width: 110, align: 'center' },
                  { key: 'label', title: '选项值描述', width: 380, editable: true },
                  { key: 'score', title: '选项分值', width: 130, type: 'number', editable: true, editType: 'number', min: 0 },
                ]}
              />
            )}
            {tab === 'files' && (
              <QqtAttachmentPanel
                editable={editable}
                docNo={doc.regNo}
                bizType="评标条例参考文件"
                uploader={actor}
                ctx={ctx}
                files={doc.attachments || []}
                onUpload={entry => setDraft(old => ({ ...old, attachments: [...(old.attachments || []), entry] }))}
                onDelete={(_, idx) => setDraft(old => ({ ...old, attachments: (old.attachments || []).filter((__, i) => i !== idx) }))}
              />
            )}
          </div>
        </QqtDetailShell>

        {previewReg && (
          <QqtDialog
            open={Boolean(previewReg)}
            title={`评标条例试题预览 · ${previewReg.regNo}`}
            width={620}
            onClose={() => setPreviewReg(null)}
            footer={<QqtButton tone="primary" onClick={() => setPreviewReg(null)}>关 闭</QqtButton>}
          >
            <div className="p-4 bg-[#fafcff] border border-[#d6e4ff] rounded space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[15px]">{previewReg.name}</span>
                <QqtStatusBadge value={`${previewReg.regType} · 满分 ${previewReg.fullScore} 分`} tone="info" />
              </div>
              <div className="text-[12.5px] text-[#595959]">{previewReg.desc}</div>
              {(previewReg.options || []).length > 0 ? (
                <div className="space-y-1.5">
                  {previewReg.options.map(o => (
                    <div key={o.code} className="flex items-center justify-between px-3 py-2 bg-white border border-[#e8e8e8] rounded text-[12.5px]">
                      <span><strong>{o.code}.</strong> {o.label}</span>
                      <span className="font-mono text-[#389e0d] font-semibold">{o.score} 分</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 bg-white border border-dashed border-[#d9d9d9] rounded text-[12.5px] text-[#595959]">
                  手输评分框（0 ~ {previewReg.fullScore} 分）· 参考标准：{previewReg.refAnswer || '由专家据实打分'}
                </div>
              )}
            </div>
          </QqtDialog>
        )}
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="BiddingEvaluationRegulation"
        caption="评标条例题库列表"
        rows={state.evalRegulations}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '条例编号或名称', keys: ['regNo', 'name', 'desc'] },
        ]}
        toolbarActions={() => [
          { label: '+ 新增', tone: 'primary', onClick: () => openEdit(null) },
        ]}
        columns={[
          { key: 'regNo', title: '条例编号', width: 150, onClick: r => { setActiveId(r.id); setMode('detail'); } },
          { key: 'name', title: '条例名称', width: 255 },
          { key: 'regType', title: '条例类型', width: 95, render: v => <QqtStatusBadge value={v} /> },
          { key: 'typeName', title: '类型名称', width: 125 },
          { key: 'desc', title: '条例描述', width: 250 },
          { key: 'inputType', title: '填写类型', width: 95 },
          { key: 'refAnswer', title: '手输题参考答案', width: 185 },
          { key: 'needFile', title: '是否需要附件', width: 105, align: 'center' },
          { key: 'companyCode', title: '公司代码', width: 180 },
          { key: 'purchaseOrg', title: '采购组织代码', width: 185 },
          { key: 'fullScore', title: '满分', width: 80, type: 'number' },
          { key: 'isReferenced', title: '模板引用状态', width: 125, render: val => <QqtStatusBadge value={val ? '已锁定' : '未引用'} tone={val ? 'warning' : 'success'} /> },
        ]}
        actionWidth={205}
        rowActions={row => {
          const locked = Boolean(row.isReferenced);
          return [
            { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
            { label: '预览', onClick: () => setPreviewReg(row) },
            { label: '编辑', disabled: locked, reason: locked ? '该条例已被评标模板引用，严禁编辑' : '', onClick: () => openEdit(row) },
            {
              label: '删除',
              danger: true,
              disabled: locked,
              reason: locked ? '该条例已被评标模板引用，严禁删除' : '',
              onClick: () => setConfirmState({
                title: '确认删除评标条例',
                message: `确定永久删除未引用条例 ${row.regNo} 吗？`,
                tone: 'danger',
                onConfirm: () => {
                  commit(prev => {
                    prev.evalRegulations = prev.evalRegulations.filter(x => x.id !== row.id);
                    return prev;
                  });
                  ctx?.notify?.(`已删除评标条例 ${row.regNo}`);
                },
              }),
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        tone="danger"
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm?.()}
      />

      {previewReg && (
        <QqtDialog
          open={Boolean(previewReg)}
          title={`评标条例试题预览 · ${previewReg.regNo}`}
          width={620}
          onClose={() => setPreviewReg(null)}
          footer={<QqtButton tone="primary" onClick={() => setPreviewReg(null)}>关 闭</QqtButton>}
        >
          <div className="p-4 bg-[#fafcff] border border-[#d6e4ff] rounded space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[15px]">{previewReg.name}</span>
              <QqtStatusBadge value={`${previewReg.regType} · 满分 ${previewReg.fullScore} 分`} tone="info" />
            </div>
            <div className="text-[12.5px] text-[#595959]">{previewReg.desc}</div>
            {(previewReg.options || []).length > 0 ? (
              <div className="space-y-1.5">
                {previewReg.options.map(o => (
                  <div key={o.code} className="flex items-center justify-between px-3 py-2 bg-white border border-[#e8e8e8] rounded text-[12.5px]">
                    <span><strong>{o.code}.</strong> {o.label}</span>
                    <span className="font-mono text-[#389e0d] font-semibold">{o.score} 分</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 bg-white border border-dashed border-[#d9d9d9] rounded text-[12.5px] text-[#595959]">
                手输评分框（0 ~ {previewReg.fullScore} 分）· 参考标准：{previewReg.refAnswer || '由专家据实打分'}
              </div>
            )}
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* ============================================================================
 * 5. 专家管理（SpecialistsPage）
 *    - 修复 P1：全部 18 字段绑定 draft 可保存、专家类别多选、历史寻源按参与招标动态过滤、
 *      专家成果/教育经历/职业履历持久化且支持增删改
 * ============================================================================ */

const SPECIALIST_CATEGORY_OPTIONS = ['技术专家', '商务专家', '质量专家', '审计专家', '财务专家', '法务专家'];

export function SpecialistsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [mode, setMode] = useState('list');
  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState('basic');
  const [draft, setDraft] = useState(null);
  const [confirmState, setConfirmState] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.specialists,
    (s, id) => s.id === id || s.subAccount === id,
    hit => {
      setActiveId(hit.id);
      setMode('detail');
    },
    () => {
      setMode('list');
      setActiveId(null);
    }
  );

  const curExp = state.specialists.find(s => s.id === activeId);

  const openEdit = existing => {
    if (existing) {
      setDraft(structuredClone({
        ...existing,
        achievements: existing.achievements || [],
        educations: existing.educations || [],
        careers: existing.careers || [],
      }));
    } else {
      setDraft({
        id: `EXP-${Date.now()}`,
        subAccount: `100${state.specialists.length + 5}`,
        name: '何敬源',
        gender: '男',
        birthday: '1984-03-19',
        level: '高级专家',
        expType: '内部专家',
        category: '技术专家,质量专家',
        tel: '0755-86998818',
        mobile: '13823508818',
        email: 'hejy@qstech.com',
        org: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
        matCode: '3C03',
        matCategory: '3C03_PCBA主板与热管理结构',
        idType: '居民身份证',
        idNo: '4403051984********',
        region: '广东省深圳市南山区',
        edu: '哈尔滨工业大学 · 机械电子工程硕士',
        career: '10年消费电子热仿真与精密模塑DFM评审专家',
        achievements: [],
        educations: [],
        careers: [],
      });
    }
    setTab('basic');
    setMode('edit');
  };

  if (mode !== 'list') {
    const editable = mode === 'edit';
    const doc = editable ? draft : curExp;
    if (!doc) return null;

    const participatedTenders = state.tenders.filter(t => (t.memberIds || []).includes(doc.id));
    const selectedCats = String(doc.category || '').split(',').map(x => x.trim()).filter(Boolean);

    const exp18Fields = [
      { key: 'subAccount', label: '子账号', required: true },
      { key: 'name', label: '名称', required: true },
      { key: 'gender', label: '性别', required: true, type: 'select', options: ['男', '女'] },
      { key: 'birthday', label: '生日', type: 'date' },
      { key: 'level', label: '专家级别', required: true, type: 'select', options: ['高级专家', '特聘首席专家', '中级专家'] },
      { key: 'expType', label: '专家类型', required: true, type: 'select', options: ['内部专家', '外部专家'] },
      {
        key: 'category',
        label: '专家类别',
        required: true,
        span: 3,
        render: () => editable ? (
          <div className="flex items-center gap-3 flex-wrap py-0.5">
            {SPECIALIST_CATEGORY_OPTIONS.map(cat => {
              const checked = selectedCats.includes(cat);
              return (
                <label key={cat} className="inline-flex items-center gap-1.5 cursor-pointer text-[12.5px]">
                  <QqtCheckbox
                    label={cat}
                    checked={checked}
                    onChange={v => {
                      const next = v ? [...new Set([...selectedCats, cat])] : selectedCats.filter(x => x !== cat);
                      setDraft(old => ({ ...old, category: next.join(',') }));
                    }}
                  />
                  <span>{cat}</span>
                </label>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 flex-wrap">
            {selectedCats.length ? selectedCats.map(c => <QqtStatusBadge key={c} value={c} tone="info" />) : '—'}
          </div>
        ),
      },
      { key: 'tel', label: '固定电话' },
      { key: 'mobile', label: '移动电话' },
      { key: 'email', label: '邮箱' },
      { key: 'idType', label: '证件类型', type: 'select', options: ['居民身份证', '护照', '港澳台居住证'] },
      { key: 'idNo', label: '证件号' },
      { key: 'org', label: '采购组织', type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
      { key: 'matCode', label: '物料分类编码' },
      { key: 'matCategory', label: '物料分类名称' },
      { key: 'edu', label: '专家学历专业' },
      { key: 'region', label: '地域' },
      { key: 'career', label: '履历摘要备注', span: 2 },
    ];

    return (
      <QqtDetailShell
        title={editable ? `维护评标专家档案 · ${doc.name}` : `评标专家档案 · ${doc.name}`}
        subtitle={`${doc.level} | ${doc.expType}`}
        copyValue={doc.subAccount}
        onBack={clearRouteDoc}
        actions={editable ? [
          {
            label: '保存专家档案',
            tone: 'primary',
            onClick: () => {
              if (!draft.name?.trim() || !draft.category?.trim()) {
                ctx?.notify?.('请填写专家姓名并至少勾选 1 项专家类别', 'warn');
                return;
              }
              commit(prev => {
                const idx = prev.specialists.findIndex(x => x.id === draft.id);
                if (idx >= 0) prev.specialists[idx] = draft;
                else prev.specialists.unshift(draft);
                return prev;
              });
              setActiveId(draft.id);
              setMode('detail');
              ctx?.notify?.(`专家 ${draft.name} 档案已保存`);
            },
          },
        ] : [
          { label: '编 辑', tone: 'default', onClick: () => openEdit(doc) },
        ]}
      >
        <QqtTabs
          tabs={[
            { key: 'basic', label: '基本信息' },
            { key: 'history', label: '历史寻源信息', badge: participatedTenders.length },
            { key: 'achieve', label: '专家成果', badge: doc.achievements?.length || 0 },
            { key: 'edu', label: '教育经历', badge: doc.educations?.length || 0 },
            { key: 'career', label: '职业履历', badge: doc.careers?.length || 0 },
          ]}
          active={tab}
          onChange={setTab}
        />
        <div className="p-4">
          {tab === 'basic' && (
            <QqtFormGrid
              editable={editable}
              values={doc}
              onChange={(k, v) => setDraft(old => ({ ...old, [k]: v }))}
              fields={exp18Fields}
            />
          )}
          {tab === 'history' && (
            <QqtDataTable
              caption="历史参与寻源评标项目"
              selectable={false}
              hidePagination
              rows={participatedTenders}
              rowKey="id"
              columns={[
                { key: 'tenderNo', title: '招标单号', width: 155, onClick: r => ctx?.navigate?.('tenders', r.id) },
                { key: 'projectName', title: '项目名称', width: 260 },
                { key: 'status', title: '招标状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
                { key: 'roleDuty', title: '担任评标角色', width: 155, render: (_, r) => r.memberDuties?.[doc.id] || selectedCats[0] || '评标专家' },
                { key: 'openTime', title: '评标时间', width: 165 },
              ]}
            />
          )}
          {tab === 'achieve' && (
            <QqtEditableLineTable
              title="专家成果与专利标准"
              rows={doc.achievements || []}
              rowKey="id"
              editable={editable}
              addLabel="新增专家成果"
              onAddRow={editable ? () => setDraft(old => ({
                ...old,
                achievements: [...(old.achievements || []), { id: `ACH-${Date.now()}`, type: '发明专利/行业标准', title: '', year: '2026', org: '' }],
              })) : undefined}
              onChangeRow={(idx, k, v) => setDraft(old => ({ ...old, achievements: old.achievements.map((a, i) => (i === idx ? { ...a, [k]: v } : a)) }))}
              onDeleteRow={editable ? row => setDraft(old => ({ ...old, achievements: old.achievements.filter(a => a.id !== row.id) })) : undefined}
              columns={[
                { key: 'type', title: '成果类别', width: 160, editable: true },
                { key: 'title', title: '成果/专利/标准名称', width: 340, editable: true },
                { key: 'year', title: '取得年份', width: 100, align: 'center', editable: true },
                { key: 'org', title: '颁发/发表机构', width: 220, editable: true },
              ]}
            />
          )}
          {tab === 'edu' && (
            <QqtEditableLineTable
              title="教育经历"
              rows={doc.educations || []}
              rowKey="id"
              editable={editable}
              addLabel="新增教育经历"
              onAddRow={editable ? () => setDraft(old => ({
                ...old,
                educations: [...(old.educations || []), { id: `EDU-${Date.now()}`, from: '2012-09', to: '2015-06', school: '', exp: '全日制硕士', pos: '', degree: '工学硕士', certNo: '' }],
              })) : undefined}
              onChangeRow={(idx, k, v) => setDraft(old => ({ ...old, educations: old.educations.map((e, i) => (i === idx ? { ...e, [k]: v } : e)) }))}
              onDeleteRow={editable ? row => setDraft(old => ({ ...old, educations: old.educations.filter(e => e.id !== row.id) })) : undefined}
              columns={[
                { key: 'from', title: '时间从', width: 105, editable: true },
                { key: 'to', title: '时间至', width: 105, editable: true },
                { key: 'school', title: '学校或机构', width: 200, editable: true },
                { key: 'exp', title: '教育经历', width: 145, editable: true },
                { key: 'pos', title: '专业/职务', width: 130, editable: true },
                { key: 'degree', title: '学位', width: 120, editable: true },
                { key: 'certNo', title: '学位证书编号', width: 155, editable: true },
              ]}
            />
          )}
          {tab === 'career' && (
            <QqtEditableLineTable
              title="职业履历"
              rows={doc.careers || []}
              rowKey="id"
              editable={editable}
              addLabel="新增职业履历"
              onAddRow={editable ? () => setDraft(old => ({
                ...old,
                careers: [...(old.careers || []), { id: `CAR-${Date.now()}`, from: '2022-01', to: '至今', company: '深圳强盛科技股份有限公司', title: '', fileUrl: '', remark: '' }],
              })) : undefined}
              onChangeRow={(idx, k, v) => setDraft(old => ({ ...old, careers: old.careers.map((c, i) => (i === idx ? { ...c, [k]: v } : c)) }))}
              onDeleteRow={editable ? row => setDraft(old => ({ ...old, careers: old.careers.filter(c => c.id !== row.id) })) : undefined}
              columns={[
                { key: 'from', title: '时间从', width: 105, editable: true },
                { key: 'to', title: '时间至', width: 105, editable: true },
                { key: 'company', title: '工作单位', width: 220, editable: true },
                { key: 'title', title: '职位', width: 150, editable: true },
                { key: 'fileUrl', title: '聘书/附件名', width: 175, editable: true },
                { key: 'remark', title: '履历说明', width: 250, editable: true },
              ]}
            />
          )}
        </div>
      </QqtDetailShell>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="SpecialistInfoList"
        caption="专家管理列表"
        rows={state.specialists}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '专家姓名、账号或类别', keys: ['name', 'subAccount', 'category'] },
        ]}
        toolbarActions={() => [
          { label: '+ 新增', tone: 'primary', onClick: () => openEdit(null) },
        ]}
        columns={[
          { key: 'subAccount', title: '绑定子账号', width: 105 },
          { key: 'name', title: '专家名字', width: 135, onClick: r => { setActiveId(r.id); setMode('detail'); } },
          { key: 'gender', title: '性别', width: 70, align: 'center' },
          { key: 'birthday', title: '生日', width: 115 },
          { key: 'level', title: '专家级别', width: 125 },
          { key: 'expType', title: '专家类型', width: 110, render: v => <QqtStatusBadge value={v} /> },
          { key: 'category', title: '专家类别', width: 185 },
          { key: 'tel', title: '固定电话', width: 135 },
          { key: 'mobile', title: '移动电话', width: 130 },
          { key: 'email', title: '邮箱', width: 185 },
          { key: 'org', title: '采购组织', width: 190 },
          { key: 'matCategory', title: '专业品类', width: 205 },
        ]}
        actionWidth={185}
        rowActions={row => [
          { label: '查看', onClick: () => { setActiveId(row.id); setMode('detail'); } },
          { label: '编辑', onClick: () => openEdit(row) },
          {
            label: '删除',
            danger: true,
            onClick: () => setConfirmState({
              title: '确认移除专家档案',
              message: `确定永久移除专家 ${row.name}（${row.subAccount}）吗？`,
              tone: 'danger',
              onConfirm: () => {
                commit(prev => {
                  prev.specialists = prev.specialists.filter(x => x.id !== row.id);
                  return prev;
                });
                ctx?.notify?.(`已移除专家 ${row.name}`);
              },
            }),
          },
        ]}
      />

      <QqtConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        tone="danger"
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm?.()}
      />
    </>
  );
}
