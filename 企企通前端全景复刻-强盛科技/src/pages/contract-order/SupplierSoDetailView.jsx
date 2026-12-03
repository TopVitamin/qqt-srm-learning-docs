// 供应商端：销售订单协同详情（彻底修复P0-QA01拆批确认持久化 + 已确认防篡改锁 + 整单退回 + 责任方联动过滤 + 版本对比与打印预览）
import { useEffect, useMemo, useState } from 'react';
import {
  Check, CheckCircle2, GitCompare, Lock, Printer, RotateCcw, SplitSquareHorizontal, Trash2, X,
} from 'lucide-react';
import { QqtButton } from '../../components/Primitives';
import { QqtAccordion, QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { QqtDataTable } from '../../components/DataGrid';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { calcOrderTotals, getActor, useSrmStore } from '../../store/srmStore';
import { REJECT_REASON_OPTIONS, RESP_PARTY_OPTIONS, RESP_REASON_BY_PARTY } from './constants';
import { OrderPrintModal, PoVersionDiffModal } from './PoModals';

export function SupplierSoDetailView({ po, ctx, onBack }) {
  const { state, dispatch } = useSrmStore();
  const actor = getActor(ctx);

  const livePo = useMemo(
    () => (state.purchaseOrders || []).find(p => p.id === po.id) || po,
    [state.purchaseOrders, po]
  );

  const [subView, setSubView] = useState('collab');
  const [activeLineNo, setActiveLineNo] = useState(() => livePo.items?.[0]?.lineNo ?? 1);
  const [selectedLineNos, setSelectedLineNos] = useState([]);
  const [sellerRemark, setSellerRemark] = useState(livePo.sellerRemark || '');
  const [draftLines, setDraftLines] = useState(() => structuredClone(livePo.items || []));
  const [draftPlans, setDraftPlans] = useState(() => structuredClone(livePo.deliveryPlans || []));
  const [diffOpen, setDiffOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [wholeReturnOpen, setWholeReturnOpen] = useState(false);
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false);

  const liveSyncKey = `${livePo.version}|${livePo.orderStatus}|${livePo.publishStatus}|${livePo.frozenFlag}|${(livePo.items || []).map(i => i.lineStatus).join(',')}|${(livePo.deliveryPlans || []).map(p => `${p.planNo}:${p.confirmStatus}:${p.planQty}`).join(',')}`;

  // Store 中订单版本、任意行状态或计划更新时同步工作草稿
  useEffect(() => {
    setDraftLines(structuredClone(livePo.items || []));
    setDraftPlans(structuredClone(livePo.deliveryPlans || []));
    setSellerRemark(livePo.sellerRemark || '');
  }, [liveSyncKey]);

  const isFrozen = livePo.frozenFlag === '已冻结' || livePo.orderStatus === '变更中' || livePo.publishStatus === '变更未发布';
  const allConfirmed = draftLines.length > 0 && draftLines.every(i => i.lineStatus === '已确认');
  const hasShippedOrRecv = draftLines.some(i => (Number(i.shippedQty) || 0) > 0 || (Number(i.receivedQty) || 0) > 0);
  const totals = useMemo(() => calcOrderTotals(livePo.items || []), [livePo.items]);

  const activeLine = draftLines.find(l => l.lineNo === activeLineNo) || draftLines[0];
  const isActiveLineLocked = isFrozen || activeLine?.lineStatus === '已确认';
  const activePlans = useMemo(
    () => draftPlans.filter(dp => dp.lineNo === (activeLine?.lineNo ?? activeLineNo)),
    [draftPlans, activeLine?.lineNo, activeLineNo]
  );
  const activePlanSum = activePlans.reduce((s, p) => s + (Number(p.planQty) || 0), 0);

  const updateDraftLine = (lineNo, key, value) => {
    setDraftLines(prev =>
      prev.map(l => {
        if (l.lineNo !== lineNo) return l;
        const next = { ...l, [key]: value };
        // 责任方切换时，若原有责任方原因不匹配则自动重置为对应责任方首项
        if (key === 'respParty') {
          const validReasons = RESP_REASON_BY_PARTY[value] || [];
          if (!validReasons.includes(next.respReason)) {
            next.respReason = validReasons[0] || '';
          }
        }
        if (key === 'rejectReason' && !next.respParty) {
          next.respParty = '供应商';
          next.respReason = RESP_REASON_BY_PARTY['供应商'][0];
        }
        return next;
      })
    );
  };

  const handleSplitPlan = targetPlan => {
    if (isActiveLineLocked) return;
    const origQty = Number(targetPlan.planQty) || 0;
    if (origQty < 2) {
      ctx.notify?.('计划数量小于 2，无法继续拆批', 'warn');
      return;
    }
    const half1 = Math.floor(origQty / 2);
    const half2 = origQty - half1;
    setDraftPlans(prev => {
      const idx = prev.findIndex(p => p.planNo === targetPlan.planNo);
      if (idx < 0) return prev;
      const copy = [...prev];
      copy[idx] = { ...targetPlan, planQty: half1, undeliveredQty: Math.max(0, half1 - (Number(targetPlan.receivedQty) || 0)) };
      copy.splice(idx + 1, 0, {
        ...targetPlan,
        planNo: `${targetPlan.planNo}-S${Date.now().toString().slice(-3)}`,
        planQty: half2,
        undeliveredQty: half2,
        receivedQty: 0,
        inTransitQty: 0,
        confirmStatus: '待供应商确认',
        supplierRemark: '拆分批次交货',
      });
      return copy;
    });
    ctx.notify?.(`已将交货计划 ${targetPlan.planNo} 拆分为 ${half1} + ${half2} 两批，可调整日期与数量后点击「整单确认」或「按行拒绝」`);
  };

  const handleDeleteSplitPlan = planNo => {
    if (isActiveLineLocked) return;
    if (activePlans.length <= 1) {
      ctx.notify?.('每个订单行至少保留 1 条交货计划', 'warn');
      return;
    }
    setDraftPlans(prev => {
      const removed = prev.find(p => p.planNo === planNo);
      const rest = prev.filter(p => p.planNo !== planNo);
      // 将删除行的数量回加到同行第一条计划，保持守恒
      const firstSiblingIdx = rest.findIndex(p => p.lineNo === removed?.lineNo);
      if (firstSiblingIdx >= 0 && removed) {
        const mergedQty = (Number(rest[firstSiblingIdx].planQty) || 0) + (Number(removed.planQty) || 0);
        rest[firstSiblingIdx] = {
          ...rest[firstSiblingIdx],
          planQty: mergedQty,
          undeliveredQty: Math.max(0, mergedQty - (Number(rest[firstSiblingIdx].receivedQty) || 0)),
        };
      }
      return rest;
    });
  };

  const patchPlan = (planNo, patch) => {
    if (isActiveLineLocked) return;
    setDraftPlans(prev =>
      prev.map(p => {
        if (p.planNo !== planNo) return p;
        const merged = { ...p, ...patch };
        if (patch.planQty !== undefined) {
          merged.undeliveredQty = Math.max(0, (Number(patch.planQty) || 0) - (Number(merged.receivedQty) || 0));
        }
        return merged;
      })
    );
  };

  // 核心修复 P0-QA01：确认时同时持久化拆批修改后的 draftPlans 与 sellerRemark！
  const executeConfirm = (lineNos = null) => {
    try {
      const targetNos = lineNos?.length
        ? lineNos
        : draftLines.filter(l => l.lineStatus !== '已确认').map(l => l.lineNo);
      if (!targetNos.length) {
        ctx.notify?.('所选订单行已全部确认，无需重复操作', 'warn');
        return;
      }
      dispatch({
        type: 'SUPPLIER_CONFIRM_PO',
        id: livePo.id,
        lineNos: targetNos,
        updatedPlans: draftPlans,
        sellerRemark,
        actor,
      });
      setSelectedLineNos([]);
      ctx.notify?.(
        lineNos?.length
          ? `已完成销售订单 ${livePo.poNo} 行 ${targetNos.join(',')} 确认并同步保存交货计划！`
          : `销售订单 ${livePo.poNo} 已整单确认成功并回写全部交货计划！`
      );
    } catch (err) {
      ctx.notify?.(err.message || '确认订单失败', 'error');
    }
  };

  const triggerRejectValidation = () => {
    const targets = draftLines.filter(l => selectedLineNos.includes(l.lineNo));
    if (!targets.length) {
      ctx.notify?.('请先勾选需要按行拒绝的订单行！', 'warn');
      return;
    }
    const alreadyDone = targets.find(t => t.lineStatus === '已确认');
    if (alreadyDone) {
      ctx.notify?.(`行 ${alreadyDone.lineNo} 已确认，不可再执行按行拒绝`, 'error');
      return;
    }
    for (const t of targets) {
      if (!t.rejectReason) {
        ctx.notify?.(`请先为行 ${t.lineNo} 选择【拒绝原因】`, 'error');
        return;
      }
      if (!t.respParty || !t.respReason) {
        ctx.notify?.(`请为行 ${t.lineNo} 完整选择【责任方】与【责任方原因】`, 'error');
        return;
      }
      if (t.rejectReason === '拒绝交期') {
        const lPlans = draftPlans.filter(p => p.lineNo === t.lineNo);
        const sumQty = lPlans.reduce((s, p) => s + (Number(p.planQty) || 0), 0);
        if (Math.abs(sumQty - Number(t.orderQty)) > 0.001) {
          ctx.notify?.(`行 ${t.lineNo} 拆分交货计划合计(${sumQty})须等于订单数量(${t.orderQty})`, 'error');
          return;
        }
      }
    }
    setRejectConfirmOpen(true);
  };

  const executeRejectLines = () => {
    const targets = draftLines.filter(l => selectedLineNos.includes(l.lineNo));
    const lineRejections = targets.map(t => ({
      lineNo: t.lineNo,
      rejectReason: t.rejectReason,
      respParty: t.respParty,
      respReason: t.respReason,
    }));
    try {
      dispatch({
        type: 'SUPPLIER_REJECT_PO_LINES',
        id: livePo.id,
        lineNos: targets.map(t => t.lineNo),
        lineRejections,
        splitPlans: draftPlans,
        sellerRemark,
        actor,
      });
      setSelectedLineNos([]);
      const allDateReject = targets.every(t => t.rejectReason === '拒绝交期');
      ctx.notify?.(
        allDateReject
          ? '已提交拆分后的新交货计划至采购端【订单明细 / 交货计划】待采购确认！'
          : '已按行提交拒绝异议，通知采购方发起版本升级协商！',
        'warn'
      );
    } catch (err) {
      ctx.notify?.(err.message || '按行拒绝失败', 'error');
    }
  };

  return (
    <>
      <QqtDetailShell
        title="销售订单协同详情"
        subtitle={`${livePo.poNo} · 采购方：深圳强盛科技 (31088801) · V${livePo.version}.0`}
        copyValue={livePo.poNo}
        status={livePo.orderStatus}
        onBack={onBack}
        actions={[
          {
            label: '整单确认',
            tone: 'primary',
            icon: CheckCircle2,
            disabled: isFrozen || allConfirmed,
            onClick: () => executeConfirm(null),
          },
          {
            label: '退回',
            tone: 'warning',
            icon: RotateCcw,
            disabled: isFrozen || allConfirmed || hasShippedOrRecv,
            onClick: () => setWholeReturnOpen(true),
          },
          (Number(livePo.version) > 1 || livePo.prevVersionSnapshot)
            ? { label: '版本对比', icon: GitCompare, onClick: () => setDiffOpen(true) }
            : null,
          { label: '单据联查', onClick: () => ctx.openDocTrace?.(livePo.poNo) },
          { label: '打印', icon: Printer, onClick: () => setPrintOpen(true) },
        ]}
      >
        {isFrozen && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-[2px] bg-[#fff1f0] border border-[#ffa39e] text-[#cf1322] text-[12.5px] flex items-center gap-2">
            <Lock size={15} />
            <span>
              <strong>版本变更冻结锁死守卫：</strong>
              采购方正在修订该订单（发送状态：{livePo.publishStatus}），变更发布前供应商端确认、退回与拆分操作已锁定禁用。
            </span>
          </div>
        )}

        <div className="p-4 pb-2">
          <QqtAccordion title="销售订单头信息（点击折叠/展开）" defaultOpen>
            <QqtFormGrid
              editable={false}
              onElsClick={ctx.onElsClick}
              values={livePo}
              fields={[
                { key: 'poNo', label: '订单号' },
                { key: 'companyCode', label: '采购方公司' },
                { key: 'buyerEls', label: '采购方ELS账号', value: '31088801', isEls: true },
                { key: 'poDate', label: '订单日期' },
                { key: 'version', label: '订单版本', render: v => <span className="font-mono font-semibold">V{v || 1}.0</span> },
                { key: 'orderStatus', label: '确认状态', render: v => <QqtStatusBadge value={v} /> },
                { key: 'publishStatus', label: '发送状态', render: v => <QqtStatusBadge value={v} /> },
                { key: 'paymentTerms', label: '付款条件' },
                { key: 'paymentMethod', label: '付款方式' },
                { key: 'currency', label: '币别' },
                { key: 'totalGross', label: '含税总金额', value: totals.totalGross, precision: 2 },
                { key: 'buyerOwner', label: '采购负责人' },
                { key: 'deliveryAddress', label: '收货地址', span: 2 },
                { key: 'receiverInfo', label: '收货人/电话', value: `${livePo.receiver || ''} ${livePo.receiverPhone || ''}` },
                { key: 'buyerRemark', label: '需方备注', span: 2 },
                {
                  key: 'sellerRemark',
                  label: '供方协同备注',
                  render: () => (
                    <input
                      type="text"
                      disabled={isFrozen || allConfirmed}
                      value={sellerRemark}
                      onChange={e => setSellerRemark(e.target.value)}
                      placeholder="填写排产发车计划或回复说明..."
                      className="qqt-input w-full"
                    />
                  ),
                },
              ]}
            />
          </QqtAccordion>
        </div>

        <QqtTabs
          active={subView}
          onChange={setSubView}
          tabs={[
            { key: 'collab', label: '订单行与交货计划协同', badge: draftLines.length },
            { key: 'bom', label: 'BOM', badge: (livePo.bomItems || []).length },
            { key: 'fees', label: '附加费用', badge: (livePo.feeItems || []).length },
            { key: 'logs', label: '变更记录', badge: (livePo.changeLogs || []).length },
            { key: 'attachments', label: '说明附件', badge: (livePo.attachments || []).length },
          ]}
        />

        <div className="p-4">
          {subView === 'collab' && (
            <div className="space-y-4">
              {/* 上半区：销售订单行 */}
              <div className="border border-[#e8e8e8] rounded-[2px]">
                <div className="px-3.5 py-2 bg-[#fafafa] border-b border-[#e8e8e8] flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <QqtButton
                      tone="primary"
                      icon={Check}
                      disabled={isFrozen || allConfirmed || !selectedLineNos.length}
                      onClick={() => executeConfirm(selectedLineNos)}
                    >
                      按行确认
                    </QqtButton>
                    <QqtButton
                      tone="danger"
                      icon={X}
                      disabled={isFrozen || allConfirmed || !selectedLineNos.length}
                      onClick={triggerRejectValidation}
                    >
                      按行拒绝
                    </QqtButton>
                    <span className="text-[12px] text-[#595959]">
                      {allConfirmed
                        ? '全部订单行已确认锁定；如需调整交期请联系采购方发起版本升级。'
                        : '指引：如需分批交付，可在下方拆分交货计划并调整日期/数量，直接【整单确认】或选【拒绝交期】后【按行拒绝】提交采购审批。'}
                    </span>
                  </div>
                </div>

                <QqtDataTable
                  caption="销售订单行信息"
                  rowKey="lineNo"
                  selectable={!isFrozen && !allConfirmed}
                  selectedIds={selectedLineNos}
                  onSelectChange={setSelectedLineNos}
                  activeRowId={activeLine?.lineNo}
                  onRowClick={row => setActiveLineNo(row.lineNo)}
                  hidePagination
                  maxHeight="270px"
                  rows={draftLines}
                  columns={[
                    { key: 'lineNo', title: '行号', width: 64, align: 'center', fixed: 'left' },
                    { key: 'materialCode', title: '物料编码', width: 132, fixed: 'left' },
                    { key: 'materialName', title: '物料名称', width: 185 },
                    { key: 'orderQty', title: '订单数量', width: 98, type: 'number' },
                    { key: 'unit', title: '单位', width: 62, align: 'center' },
                    { key: 'priceGross', title: '含税单价', width: 108, type: 'number', precision: 4 },
                    { key: 'reqDate', title: '要求交期', width: 112 },
                    { key: 'deliveryArrangement', title: '送货模式', width: 98 },
                    { key: 'lineStatus', title: '行状态', width: 118, render: v => <QqtStatusBadge value={v} /> },
                    {
                      key: 'rejectReason',
                      title: '拒绝原因',
                      width: 130,
                      highlight: !allConfirmed ? 'pink' : undefined,
                      render: (v, row) => {
                        const rowLocked = isFrozen || row.lineStatus === '已确认';
                        if (rowLocked) return v || '—';
                        return (
                          <select
                            aria-label={`行${row.lineNo}拒绝原因`}
                            value={v || ''}
                            onClick={e => e.stopPropagation()}
                            onChange={e => updateDraftLine(row.lineNo, 'rejectReason', e.target.value)}
                            className="qqt-select h-[26px] text-[12px] w-full bg-white"
                          >
                            <option value="">请选择</option>
                            {REJECT_REASON_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        );
                      },
                    },
                    {
                      key: 'respParty',
                      title: '责任方',
                      width: 108,
                      highlight: !allConfirmed ? 'pink' : undefined,
                      render: (v, row) => {
                        const rowLocked = isFrozen || row.lineStatus === '已确认';
                        if (rowLocked) return v || '—';
                        return (
                          <select
                            aria-label={`行${row.lineNo}责任方`}
                            value={v || ''}
                            onClick={e => e.stopPropagation()}
                            onChange={e => updateDraftLine(row.lineNo, 'respParty', e.target.value)}
                            className="qqt-select h-[26px] text-[12px] w-full bg-white"
                          >
                            <option value="">请选择</option>
                            {RESP_PARTY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        );
                      },
                    },
                    {
                      key: 'respReason',
                      title: '责任方原因',
                      width: 215,
                      highlight: !allConfirmed ? 'pink' : undefined,
                      render: (v, row) => {
                        const rowLocked = isFrozen || row.lineStatus === '已确认';
                        if (rowLocked) return v || '—';
                        const opts = RESP_REASON_BY_PARTY[row.respParty] || [
                          ...RESP_REASON_BY_PARTY['采购方'],
                          ...RESP_REASON_BY_PARTY['供应商'],
                        ];
                        return (
                          <select
                            aria-label={`行${row.lineNo}责任方原因`}
                            value={v || ''}
                            onClick={e => e.stopPropagation()}
                            onChange={e => updateDraftLine(row.lineNo, 'respReason', e.target.value)}
                            className="qqt-select h-[26px] text-[12px] w-full bg-white"
                          >
                            <option value="">请选择原因</option>
                            {opts.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        );
                      },
                    },
                  ]}
                />
              </div>

              {/* 下半区：交货计划拆批联动区（已确认行严格只读） */}
              <div className="border border-[#e8e8e8] rounded-[2px] bg-white p-3">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className="font-semibold text-[#262626]">
                      交货计划协同（行 {activeLine?.lineNo || '—'} · {activeLine?.materialCode || ''} {activeLine?.materialName || ''}）
                    </span>
                    {activeLine && (
                      <span
                        className={`text-[11.5px] px-2 py-0.5 rounded border font-mono ${
                          Math.abs(activePlanSum - Number(activeLine.orderQty || 0)) < 0.001
                            ? 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]'
                            : 'bg-[#fff1f0] border-[#ffa39e] text-[#cf1322]'
                        }`}
                      >
                        拆批合计 {activePlanSum} / 订单量 {activeLine.orderQty} {activeLine.unit}
                      </span>
                    )}
                    {isActiveLineLocked && (
                      <span className="text-[11.5px] text-[#389e0d] bg-[#f6ffed] border border-[#b7eb8f] px-2 py-0.5 rounded">
                        已确认锁定
                      </span>
                    )}
                  </div>
                </div>

                <div className="qqt-table-wrap">
                  <table className="qqt-table">
                    <thead>
                      <tr>
                        <th className="w-28">计划号</th>
                        <th className="w-28">要求交期</th>
                        <th className={`w-36 ${!isActiveLineLocked ? 'is-editable-col' : ''}`}>承诺交期</th>
                        <th className={`w-28 text-right ${!isActiveLineLocked ? 'is-editable-col' : ''}`}>承诺数量</th>
                        <th className="w-24 text-right">已收货</th>
                        <th className="w-28 text-center">确认状态</th>
                        <th className={`${!isActiveLineLocked ? 'is-editable-col' : ''}`}>供方排产备注</th>
                        {!isActiveLineLocked && <th className="qqt-col-actions w-32 text-center">拆批操作</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {activePlans.map(dp => (
                        <tr key={dp.planNo}>
                          <td className="font-mono">{dp.planNo}</td>
                          <td className="font-mono">{dp.reqDate}</td>
                          <td className={!isActiveLineLocked ? 'is-editable-col' : ''}>
                            {isActiveLineLocked ? (
                              <span className="font-mono">{dp.planDate}</span>
                            ) : (
                              <input
                                type="date"
                                value={dp.planDate || ''}
                                onChange={e => patchPlan(dp.planNo, { planDate: e.target.value })}
                                className="qqt-input h-[26px] text-[12px] w-full bg-white"
                              />
                            )}
                          </td>
                          <td className={`text-right ${!isActiveLineLocked ? 'is-editable-col' : ''}`}>
                            {isActiveLineLocked ? (
                              <span className="font-mono">{dp.planQty}</span>
                            ) : (
                              <input
                                type="number"
                                min={1}
                                value={dp.planQty ?? 0}
                                onChange={e => patchPlan(dp.planNo, { planQty: Math.max(0, Number(e.target.value) || 0) })}
                                className="qqt-input h-[26px] text-[12px] w-full text-right bg-white"
                              />
                            )}
                          </td>
                          <td className="text-right font-mono">{dp.receivedQty || 0}</td>
                          <td className="text-center"><QqtStatusBadge value={dp.confirmStatus} /></td>
                          <td className={!isActiveLineLocked ? 'is-editable-col' : ''}>
                            {isActiveLineLocked ? (
                              <span>{dp.supplierRemark || '—'}</span>
                            ) : (
                              <input
                                type="text"
                                value={dp.supplierRemark || ''}
                                onChange={e => patchPlan(dp.planNo, { supplierRemark: e.target.value })}
                                placeholder="填写分批排产备注..."
                                className="qqt-input h-[26px] text-[12px] w-full bg-white"
                              />
                            )}
                          </td>
                          {!isActiveLineLocked && (
                            <td className="qqt-col-actions text-center">
                              <div className="qqt-row-actions">
                                <button type="button" onClick={() => handleSplitPlan(dp)} className="qqt-link">
                                  <SplitSquareHorizontal size={12} /> 拆分
                                </button>
                                {activePlans.length > 1 && (
                                  <button type="button" onClick={() => handleDeleteSplitPlan(dp.planNo)} className="qqt-link !text-[#ff4d4f]">
                                    <Trash2 size={12} /> 删
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {subView === 'bom' && (
            <QqtDataTable
              caption="BOM清单"
              rowKey="bomLine"
              selectable={false}
              hidePagination
              rows={livePo.bomItems || []}
              columns={[
                { key: 'lineNo', title: '订单行号', width: 90, align: 'center' },
                { key: 'bomLine', title: 'BOM项目', width: 95, align: 'center' },
                { key: 'materialCode', title: '组件编码', width: 160 },
                { key: 'materialDesc', title: '组件描述', width: 250 },
                { key: 'reqDate', title: '发料日期', width: 120 },
                { key: 'reqQty', title: '需求数量', width: 110, type: 'number' },
                { key: 'unit', title: '单位', width: 75, align: 'center' },
              ]}
            />
          )}

          {subView === 'fees' && (
            <QqtDataTable
              caption="附加费用"
              rowKey="seq"
              selectable={false}
              hidePagination
              rows={livePo.feeItems || []}
              columns={[
                { key: 'feeCode', title: '费用代码', width: 95 },
                { key: 'feeType', title: '费用类型', width: 200 },
                { key: 'taxCode', title: '税码', width: 90 },
                { key: 'amountGross', title: '含税金额', width: 125, type: 'number', precision: 2 },
                { key: 'target', title: '结算归属', width: 140 },
              ]}
            />
          )}

          {subView === 'logs' && (
            <QqtDataTable
              caption="订单变更记录"
              rowKey="seq"
              selectable={false}
              hidePagination
              rows={livePo.changeLogs || []}
              columns={[
                { key: 'lineNo', title: '行号', width: 70, align: 'center' },
                { key: 'changeType', title: '变更类型', width: 135, render: v => <QqtStatusBadge value={v} /> },
                { key: 'field', title: '变更字段', width: 120 },
                { key: 'oldVal', title: '变更前', width: 140 },
                { key: 'newVal', title: '变更后', width: 240 },
                { key: 'actor', title: '操作人', width: 130 },
                { key: 'time', title: '时间', width: 160 },
              ]}
            />
          )}

          {subView === 'attachments' && (
            <QqtAttachmentPanel
              files={livePo.attachments || []}
              editable={!isFrozen}
              docNo={livePo.poNo}
              bizType="销售订单"
              defaultFileType="供方排产确认附件"
              uploader={actor}
              onUpload={entry => {
                dispatch({
                  type: 'SAVE_PO_DRAFT',
                  data: { ...livePo, attachments: [...(livePo.attachments || []), entry] },
                  isNew: false,
                  actor,
                });
              }}
              ctx={ctx}
            />
          )}
        </div>
      </QqtDetailShell>

      <QqtConfirmDialog
        open={rejectConfirmOpen}
        title={`按行拒绝确认 · ${livePo.poNo}`}
        message={`确认提交所选 ${selectedLineNos.length} 行订单异议至采购方？`}
        description="选择「拒绝交期」的订单行将连同下方拆分交货计划一起推回采购端【订单明细】与【交货计划】待批复；其他拒绝类型将退回采购方升版协商。"
        tone="danger"
        confirmText="确认提交拒绝"
        onClose={() => setRejectConfirmOpen(false)}
        onConfirm={executeRejectLines}
      />

      <QqtConfirmDialog
        open={wholeReturnOpen}
        title={`整单退回销售订单 · ${livePo.poNo}`}
        message="确认整单退回该订单给采购方强盛科技？"
        tone="danger"
        confirmText="确认整单退回"
        requireReason
        reasonLabel="整单退回原因"
        reasonPlaceholder="请说明无法承接本订单的具体原因（如停产、价格未达成一致、模具未就绪等）..."
        onClose={() => setWholeReturnOpen(false)}
        onConfirm={reason => {
          try {
            dispatch({ type: 'SUPPLIER_RETURN_WHOLE_PO', id: livePo.id, reason, actor });
            ctx.notify?.(`已整单退回销售订单 ${livePo.poNo} 给采购方！`, 'warn');
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />

      <PoVersionDiffModal open={diffOpen} onClose={() => setDiffOpen(false)} po={livePo} />
      <OrderPrintModal open={printOpen} onClose={() => setPrintOpen(false)} orders={[livePo]} isSupplier />
    </>
  );
}
