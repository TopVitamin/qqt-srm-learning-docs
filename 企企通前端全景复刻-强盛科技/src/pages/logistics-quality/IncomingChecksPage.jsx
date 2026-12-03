import { useMemo, useState } from 'react';
import {
  AlertTriangle, ClipboardCheck, Download, GitBranch,
  History, MessageSquareWarning, Plus, Receipt, Send, ShieldAlert,
  Upload, Workflow,
} from 'lucide-react';
import { QqtButton, QqtDialog, QqtEmpty } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  getActor, nextDocNo, resolveSupplier, selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';
import { ErpSyncDialog, getDocLogs, runAction } from './LogisticsModals';

const IQC_DECISIONS = ['接收', '让步接收', '挑选', '判退', '返工', '报废'];

function normalizeIqcItems(ck) {
  if (Array.isArray(ck?.items) && ck.items.length) {
    return ck.items.map((it, idx) => {
      const checkQty = Number(it.checkQty) || 0;
      const decision = it.decision || '待录入';
      const isPass = decision === '接收';
      const failQty = decision === '待录入' ? (Number(it.failQty) || 0) : (isPass ? 0 : Math.min(checkQty, Number(it.failQty) || 0));
      const passQty = Math.max(0, checkQty - failQty);
      const result = decision === '待录入' ? (it.result || '待判定') : (isPass ? '合格' : '不合格');
      return {
        ...it,
        lineNo: idx + 1,
        sourceType: it.sourceType || ck.sourceType || '收货凭证',
        sourceNo: it.sourceNo ?? ck.voucherNo ?? '',
        sourceLineNo: it.sourceLineNo || 1,
        inspectType: it.inspectType || 'AQL 0.4 抽检',
        poNo: it.poNo ?? ck.poNo ?? '',
        poLineNo: it.poLineNo || 1,
        checkQty,
        failQty,
        passQty,
        decision,
        result,
      };
    });
  }
  if (!ck?.materialCode) return [];
  const checkQty = Number(ck.checkQty) || 0;
  const failQty = Number(ck.failQty) || 0;
  return [
    {
      lineNo: 1,
      sourceType: ck.sourceType || '收货凭证',
      sourceNo: ck.voucherNo || '',
      sourceLineNo: 1,
      inspectType: 'AQL 0.4 抽检',
      poNo: ck.poNo || '',
      poLineNo: 1,
      materialCode: ck.materialCode,
      materialName: ck.materialName || '',
      checkQty,
      passQty: Math.max(0, checkQty - failQty),
      failQty,
      decision: ck.decision || '待录入',
      result: ck.result || '待判定',
    },
  ];
}

export function IncomingChecksPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const isSupplier = ctx?.role === 'supplier';
  const currentSupplier = resolveSupplier(ctx, state.suppliers);
  const supEls = currentSupplier?.elsAccount || '31015852';
  const actor = getActor(ctx);

  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);
  const companyOptions = useMemo(
    () => (orgOpts.companies.length ? orgOpts.companies.map(o => o.value) : ['G01_深圳强盛科技股份有限公司', 'G02_东莞强盛智能制造有限公司']),
    [orgOpts.companies]
  );
  const factoryOptions = useMemo(
    () => (orgOpts.factories.length ? orgOpts.factories.map(o => o.value) : ['D01_东莞塘厦智能制造一厂', 'D02_深圳光明精密电子二厂']),
    [orgOpts.factories]
  );
  const locationOptions = useMemo(
    () => (orgOpts.storageLocations.length ? orgOpts.storageLocations.map(o => o.value) : ['K01_塘厦电子元器件恒温中心仓', 'K02_塘厦锂电芯防爆专库', 'CK_FG_成品与彩盒包材立体仓']),
    [orgOpts.storageLocations]
  );

  const visibleRows = useMemo(() => {
    if (isSupplier) {
      return state.incomingChecks
        .filter(c => c.supplierEls === supEls && c.syncSupplier === '是' && (c.status === '检测完成' || (c.appeals?.length || 0) > 0))
        .map(c => ({
          ...c,
          buyerName: state.tenant?.companyName || '深圳强盛科技股份有限公司',
          passRateText: c.checkQty > 0 ? `${((Number(c.passQty || 0) / Number(c.checkQty)) * 100).toFixed(2)}%` : '100.00%',
        }));
    }
    return state.incomingChecks;
  }, [state.incomingChecks, state.tenant, isSupplier, supEls]);

  // view: null | { mode: 'view'|'create'|'edit'|'record', id?: string, draft?: object }
  const [view, setView] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.incomingChecks.find(c => c.id === ctx.docId || c.checkNo === ctx.docId);
    return hit ? { mode: 'view', id: hit.id } : null;
  });
  const [isDirty, setIsDirty] = useState(false);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.incomingChecks,
    (c, id) => c.id === id || c.checkNo === id,
    hit => {
      setIsDirty(false);
      setView({ mode: 'view', id: hit.id });
    },
    () => {
      setIsDirty(false);
      setView(null);
    }
  );

  const [detailTab, setDetailTab] = useState('basic');
  const [matPickerOpen, setMatPickerOpen] = useState(false);
  const [deductModal, setDeductModal] = useState(null); // { ck, deductMode, amountGross, reason }
  const [appealModal, setAppealModal] = useState(null); // { ck, reason, evidenceName }
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [erpModal, setErpModal] = useState(null);
  const [logDocNo, setLogDocNo] = useState(null);

  const supStats = useMemo(() => {
    if (!isSupplier) return null;
    const totalLots = visibleRows.length;
    const passLots = visibleRows.filter(r => r.result === '合格').length;
    const lar = totalLots > 0 ? ((passLots / totalLots) * 100).toFixed(1) : '100.0';
    const totalCheckQty = visibleRows.reduce((s, r) => s + (Number(r.checkQty) || 0), 0);
    const totalPassQty = visibleRows.reduce((s, r) => s + (Number(r.passQty) || 0), 0);
    const ppmYield = totalCheckQty > 0 ? ((totalPassQty / totalCheckQty) * 100).toFixed(2) : '100.00';
    return { totalLots, passLots, lar, totalCheckQty, ppmYield };
  }, [isSupplier, visibleRows]);

  const openManualCreate = () => {
    const sup = state.suppliers[0];
    setDetailTab('basic');
    setIsDirty(false);
    setView({
      mode: 'create',
      draft: {
        id: `CK-${Date.now()}`,
        checkNo: nextDocNo('CK', state.incomingChecks.map(c => c.checkNo)),
        status: '新建',
        templateName: '3C电子来料手动抽检模板',
        voucherNo: '',
        templateCode: 'TC2026092301',
        sourceType: '手动创建',
        owner: 'zhangwei_张伟',
        company: companyOptions[0],
        factory: factoryOptions[0],
        storageLocation: locationOptions[0],
        supplierEls: sup.elsAccount,
        supplierErp: sup.erpCode || 'V20260101',
        supplierName: sup.name,
        poNo: 'PO202611290002',
        materialCode: '',
        materialName: '',
        checkQty: 0,
        passQty: 0,
        failQty: 0,
        decision: '待录入',
        result: '待判定',
        needApproval: '否',
        approvalStatus: '无需审批',
        syncSupplier: '是',
        checkDate: TODAY,
        checkEndDate: TODAY,
        erpSync: '待推送ERP',
        remark: 'SQE驻厂/巡检手动发起IQC来料检测单',
        attachments: [],
        appeals: [],
        items: [],
      },
    });
  };

  const openRecordResult = row => {
    const items = normalizeIqcItems(row).map(it => {
      const dec = it.decision && it.decision !== '待录入' ? it.decision : '接收';
      const isPass = dec === '接收';
      const bad = isPass ? 0 : (Number(it.failQty) > 0 ? Number(it.failQty) : Math.min(20, Number(it.checkQty) || 1));
      return {
        ...it,
        decision: dec,
        failQty: bad,
        passQty: Math.max(0, (Number(it.checkQty) || 0) - bad),
        result: isPass ? '合格' : '不合格',
      };
    });
    setDetailTab('lines');
    setIsDirty(false);
    setView({
      mode: 'record',
      id: row.id,
      draft: {
        ...structuredClone(row),
        items,
      },
    });
  };

  const handlePushToRectification = ck => {
    const res = runAction(dispatch, { type: 'PUSH_IQC_TO_RECTIFICATION', id: ck.id, actor }, ctx?.notify);
    if (res.ok) {
      ctx?.notify?.(`已一键下推 8D 质量整改单 ${res.data?.zgNo || ''}，并站内消息通知供应商！`, 'success');
    }
  };

  const openPushDeductModal = ck => {
    const vn = state.vouchers.find(v => v.voucherNo === ck.voucherNo);
    const estAmt = Number(((Number(ck.failQty) || 1) * (Number(vn?.priceGross) || 15)).toFixed(2));
    setDeductModal({
      ck,
      deductMode: '票扣',
      amountGross: estAmt,
      reason: `来料检测 ${ck.checkNo} 判定「${ck.decision}」，不良数 ${ck.failQty}，触发品质异常索赔扣款`,
    });
  };

  if (view) {
    const liveCk = view.id ? state.incomingChecks.find(c => c.id === view.id) : null;
    const rawDoc = view.draft || liveCk;
    if (!rawDoc) {
      return null;
    }
    const items = normalizeIqcItems(rawDoc);
    const totalCheck = items.reduce((s, i) => s + (Number(i.checkQty) || 0), 0);
    const totalFail = items.reduce((s, i) => s + (Number(i.failQty) || 0), 0);
    const totalPass = items.reduce((s, i) => s + (Number(i.passQty) || 0), 0);
    const anyFail = items.some(i => i.decision !== '待录入' && (i.decision !== '接收' || i.failQty > 0));
    const ck = {
      ...rawDoc,
      items,
      checkQty: totalCheck || Number(rawDoc.checkQty) || 0,
      failQty: items.length ? totalFail : Number(rawDoc.failQty) || 0,
      passQty: items.length ? totalPass : Number(rawDoc.passQty) || 0,
    };

    const isEdit = view.mode === 'create' || view.mode === 'edit';
    const isRecord = view.mode === 'record';
    const hasBpm = ck.needApproval === '是' || (state.bpmTasks || []).some(t => t.bizNo === ck.checkNo);
    const pendingAppeals = (ck.appeals || []).filter(a => a.status === '申诉中');

    const patchDraft = change => {
      setIsDirty(true);
      setView(old => ({ ...old, draft: { ...(old.draft || structuredClone(ck)), ...change } }));
    };

    const saveManualCheck = startNow => {
      const currentItems = normalizeIqcItems(view.draft || ck);
      if (!currentItems.length) {
        setDetailTab('lines');
        return ctx?.notify?.('请至少添加 1 条受检物料明细行！', 'warn');
      }
      const badRow = currentItems.find(it => Number(it.checkQty) <= 0);
      if (badRow) {
        setDetailTab('lines');
        return ctx?.notify?.(`第 ${badRow.lineNo} 行报检数量必须大于 0！`, 'warn');
      }
      const first = currentItems[0];
      const payload = {
        ...structuredClone(view.draft || ck),
        status: startNow ? '检测中' : '新建',
        materialCode: first.materialCode,
        materialName: first.materialName,
        poNo: first.poNo || ck.poNo,
        voucherNo: first.sourceNo || ck.voucherNo,
        items: currentItems,
      };
      const res = runAction(
        dispatch,
        { type: 'SAVE_IQC_CHECK', data: payload, isNew: view.mode === 'create', actor },
        ctx?.notify
      );
      if (!res.ok) return;
      ctx?.notify?.(
        startNow
          ? `来料检测单 ${res.data?.checkNo} 已发检进入【检测中】${payload.needApproval === '是' ? '（已自动生成 BPM 审批待办）' : ''}！`
          : `来料检测草稿 ${res.data?.checkNo} 已保存`,
        'success'
      );
      setIsDirty(false);
      setView({ mode: 'view', id: res.data?.id || payload.id });
    };

    const submitIqcDecision = () => {
      for (const it of ck.items) {
        const isPass = it.decision === '接收';
        const bad = isPass ? 0 : Number(it.failQty) || 0;
        if (!isPass && (bad <= 0 || bad > Number(it.checkQty))) {
          setDetailTab('lines');
          return ctx?.notify?.(`行${it.lineNo} 判定方式为【${it.decision}】时，不合格数量须在 1 ~ ${it.checkQty} 之间！`, 'warn');
        }
      }
      const lineResults = ck.items.map(it => ({
        lineNo: it.lineNo,
        decision: it.decision || '接收',
        failQty: it.decision === '接收' ? 0 : Number(it.failQty) || 0,
      }));
      const badLine = lineResults.find(r => r.decision !== '接收');
      const sumFail = lineResults.reduce((s, r) => s + r.failQty, 0);
      const res = runAction(
        dispatch,
        {
          type: 'RECORD_IQC_RESULT',
          id: ck.id,
          decision: badLine ? badLine.decision : '接收',
          failQty: sumFail,
          remark: ck.remark,
          lineResults,
          needApproval: ck.needApproval,
          actor,
        },
        ctx?.notify
      );
      if (!res.ok) return;
      const updated = res.data;
      const isPassAll = updated?.result === '合格';
      ctx?.notify?.(
        isPassAll
          ? `IQC结果录入完成！检验判定【合格】${updated?.needApproval === '是' ? '（已生成BPM审批待办）' : ''}，关联凭证 ${ck.voucherNo || ''} 已解冻为【正常】！`
          : `IQC结果录入完成！判定【不合格（不良 ${updated?.failQty}）】${updated?.needApproval === '是' ? '（已生成BPM审批待办）' : ''}，已自动生成 SAP 102/- 冲销凭证，支持下推 8D 整改或质量扣款！`,
        isPassAll ? 'success' : 'warn'
      );
      setIsDirty(false);
      setView({ mode: 'view', id: ck.id });
    };

    const topActions = [];
    if (isEdit) {
      topActions.push({ label: '保存草稿', tone: 'default', onClick: () => saveManualCheck(false) });
      topActions.push({
        label: ck.needApproval === '是' ? '发检并提交BPM审批' : '发布进入检测中',
        tone: 'primary',
        icon: Send,
        onClick: () => saveManualCheck(true),
      });
    } else if (isRecord) {
      topActions.push({ label: '提交检验结论并发布', tone: 'primary', icon: ClipboardCheck, onClick: submitIqcDecision });
    } else {
      if (!isSupplier && ck.status === '新建') {
        topActions.push({ label: '编辑', tone: 'primary', onClick: () => { setIsDirty(false); setView({ mode: 'edit', id: ck.id, draft: structuredClone(ck) }); } });
      }
      if (!isSupplier && ck.status === '检测中') {
        topActions.push({ label: '结果录入', tone: 'primary', icon: ClipboardCheck, onClick: () => openRecordResult(ck) });
      }
      if (!isSupplier && ck.status === '检测完成' && ck.result === '不合格') {
        if (ck.linkedZgNo) {
          topActions.push({
            label: `查看8D整改(${ck.linkedZgNo})`,
            tone: 'default',
            icon: ShieldAlert,
            onClick: () => ctx?.navigate?.('rectifications', ck.linkedZgNo),
          });
        } else {
          topActions.push({
            label: '下推8D整改(ZG)',
            tone: 'primary',
            icon: ShieldAlert,
            onClick: () => handlePushToRectification(ck),
          });
        }
        if (ck.linkedDcNo) {
          topActions.push({
            label: `查看扣款单(${ck.linkedDcNo})`,
            tone: 'default',
            icon: Receipt,
            onClick: () => ctx?.navigate?.('deductCosts', ck.linkedDcNo),
          });
        } else {
          topActions.push({
            label: '发起质量扣款(DC)',
            tone: 'default',
            icon: Receipt,
            onClick: () => openPushDeductModal(ck),
          });
        }
      }
      if (isSupplier && ck.result === '不合格' && ck.status === '检测完成') {
        topActions.push({
          label: '质量申诉/复检申请',
          tone: 'primary',
          icon: MessageSquareWarning,
          onClick: () => setAppealModal({ ck, reason: '', evidenceName: `${ck.checkNo}_供方复测佐证报告.pdf` }),
        });
      }
      if (hasBpm) {
        topActions.push({
          label: '查看审批流',
          tone: 'default',
          icon: Workflow,
          onClick: () =>
            ctx?.openBpmFlow?.({
              docNo: ck.checkNo,
              bizType: '来料检测结果审批',
              status: ck.approvalStatus || '审批中',
            }),
        });
      }
      topActions.push({ label: '审计日志', tone: 'default', icon: History, onClick: () => setLogDocNo(ck.checkNo) });
      topActions.push({ label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(ck.voucherNo || ck.checkNo) });
    }

    // 完整对齐 Q3 17-来料检测-详情-行信息.png 14列
    const lineColumns = [
      { key: 'lineNo', title: '行号', width: 62, align: 'center' },
      { key: 'sourceType', title: '来源类型', width: 96 },
      {
        key: 'sourceNo',
        title: '来源单号',
        width: 142,
        render: v =>
          v && String(v).startsWith('VN') ? (
            <button type="button" className="qqt-link font-mono" onClick={() => ctx?.navigate?.('vouchers', v)}>
              {v}
            </button>
          ) : (v || '—'),
      },
      { key: 'sourceLineNo', title: '来源单行号', width: 92, align: 'center' },
      { key: 'inspectType', title: '检验类型', width: 148, editable: isEdit },
      {
        key: 'poNo',
        title: '采购订单号',
        width: 142,
        render: v =>
          v ? (
            <button type="button" className="qqt-link font-mono" onClick={() => ctx?.navigate?.('purchaseOrders', v)}>
              {v}
            </button>
          ) : '—',
      },
      { key: 'poLineNo', title: '订单行号', width: 78, align: 'center' },
      {
        key: 'materialCode',
        title: '物料编码',
        width: 128,
        render: v =>
          v ? (
            <button type="button" className="qqt-link font-mono" onClick={() => ctx?.navigate?.('materials', v)}>
              {v}
            </button>
          ) : '—',
      },
      { key: 'materialName', title: '物料名称', width: 180 },
      {
        key: 'checkQty',
        title: '报检数量',
        width: 98,
        type: 'number',
        editable: isEdit,
        required: isEdit,
        min: 1,
        summary: 'sum',
      },
      {
        key: 'passQty',
        title: '合格数量',
        width: 96,
        type: 'number',
        summary: 'sum',
        render: v => <span className="font-semibold text-[#389e0d]">{Number(v || 0).toLocaleString()}</span>,
      },
      {
        key: 'failQty',
        title: '不合格数量',
        width: 108,
        type: 'number',
        editable: isRecord,
        min: 0,
        summary: 'sum',
        render: isRecord
          ? (v, row, idx) => (
              <input
                type="number"
                aria-label={`不合格数量 第${idx + 1}行`}
                min={0}
                max={row.checkQty}
                disabled={row.decision === '接收'}
                value={row.decision === '接收' ? 0 : v}
                onChange={e => {
                  const bad = Math.max(0, Math.min(Number(row.checkQty) || 0, Number(e.target.value) || 0));
                  const nextItems = ck.items.map((x, i) =>
                    i === idx ? { ...x, failQty: bad, passQty: Math.max(0, (Number(x.checkQty) || 0) - bad) } : x
                  );
                  patchDraft({ items: nextItems });
                }}
                className="qqt-input h-[26px] text-[12px] w-full text-right bg-white font-semibold"
              />
            )
          : v => <span className={Number(v) > 0 ? 'font-semibold text-[#cf1322]' : ''}>{Number(v || 0).toLocaleString()}</span>,
      },
      {
        key: 'decision',
        title: '判定方式',
        width: 124,
        editable: isRecord,
        editType: 'select',
        options: IQC_DECISIONS,
        render: isRecord ? undefined : v => <QqtStatusBadge value={v} />,
      },
      {
        key: 'result',
        title: '检验结果',
        width: 96,
        render: v => <QqtStatusBadge value={v} />,
      },
    ];

    return (
      <>
        <QqtDetailShell
          title={
            isEdit ? (view.mode === 'create' ? '新建来料检测单' : `编辑来料检测单 · ${ck.checkNo}`)
            : isRecord ? `IQC来料检测结果录入 · ${ck.checkNo}`
            : `IQC来料检测报告 · ${ck.checkNo}`
          }
          subtitle={`检验模板：${ck.templateName} · 审批：${ck.approvalStatus || '无需审批'}`}
          status={ck.status}
          copyValue={ck.checkNo}
          dirty={isDirty}
          onDirtyChange={ctx?.setDirty}
          onBack={clearRouteDoc}
          actions={topActions}
        >
          {!isSupplier && pendingAppeals.length > 0 && (
            <div className="px-4 py-2 bg-[#fff7e6] border-b border-[#ffd591] text-[12.5px] text-[#ad4e00] flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <AlertTriangle size={14} className="shrink-0 text-[#fa8c16]" />
                供应商已就该检测单发起 {pendingAppeals.length} 条质量复检申诉，请切换至「质量申诉记录」页签审核（同意复检将重开检测单为检测中）。
              </span>
              <QqtButton onClick={() => setDetailTab('appeals')}>查看并处理申诉</QqtButton>
            </div>
          )}

          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'basic', label: '基本信息' },
              { key: 'lines', label: '行信息（检验判定）', badge: ck.items.length },
              { key: 'appeals', label: '质量申诉记录', badge: ck.appeals?.length || 0 },
              { key: 'files', label: '检验原始记录与附件', badge: ck.attachments?.length || 0 },
            ]}
          />
          <div className="p-4">
            {detailTab === 'basic' && (
              <QqtFormGrid
                editable={isEdit || isRecord}
                values={{
                  ...ck,
                  checkEndDate: ck.checkEndDate || ck.checkDate,
                  needApproval: ck.needApproval || '否',
                  approvalStatus: ck.approvalStatus || '无需审批',
                }}
                onElsClick={ctx?.onElsClick}
                onChange={(k, v) => {
                  if (k === 'supplierEls') {
                    const s = state.suppliers.find(x => x.elsAccount === v);
                    patchDraft({ supplierEls: v, supplierName: s?.name || '', supplierErp: s?.erpCode || '' });
                  } else {
                    patchDraft({ [k]: v });
                  }
                }}
                fields={[
                  { key: 'checkNo', label: '检验单号', readOnly: true },
                  { key: 'status', label: '检验单状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'sourceType', label: '来源类型', readOnly: true },
                  { key: 'owner', label: '责任人(SQE)', readOnly: isRecord },
                  { key: 'company', label: '公司', readOnly: isRecord, type: 'select', options: companyOptions },
                  { key: 'factory', label: '工厂', readOnly: isRecord, type: 'select', options: factoryOptions },
                  { key: 'storageLocation', label: '库存地点', readOnly: isRecord, type: 'select', options: locationOptions },
                  {
                    key: 'supplierEls', label: '对方ELS账号', required: true, readOnly: isRecord, isEls: true,
                    type: 'select', options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                  },
                  { key: 'supplierErp', label: '供应商ERP编码', readOnly: true },
                  { key: 'supplierName', label: '供应商名称', readOnly: true },
                  { key: 'checkDate', label: '检验开始日期', type: 'date' },
                  { key: 'checkEndDate', label: '检验结束日期', type: 'date' },
                  { key: 'needApproval', label: '是否需要审批', type: 'select', options: ['否', '是'] },
                  { key: 'approvalStatus', label: '审批状态', readOnly: true, render: v => <QqtStatusBadge value={v || '无需审批'} /> },
                  { key: 'syncSupplier', label: '结果同步供应商', type: 'select', options: ['是', '否'] },
                  {
                    key: 'voucherNo',
                    label: '收货凭证号',
                    readOnly: true,
                    onClick: ck.voucherNo ? () => ctx?.navigate?.('vouchers', ck.voucherNo) : undefined,
                  },
                  { key: 'result', label: '整单检验结果', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'erpSync', label: 'ERP同步状态', readOnly: true, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
                  ...(ck.linkedZgNo ? [{ key: 'linkedZgNo', label: '关联8D整改单', readOnly: true, onClick: () => ctx?.navigate?.('rectifications', ck.linkedZgNo) }] : []),
                  ...(ck.linkedDcNo ? [{ key: 'linkedDcNo', label: '关联质量扣款单', readOnly: true, onClick: () => ctx?.navigate?.('deductCosts', ck.linkedDcNo) }] : []),
                  { key: 'remark', label: '检验综述备注', span: 3 },
                ]}
              />
            )}

            {detailTab === 'lines' && (
              <div className="space-y-3">
                {isRecord && (
                  <div className="space-y-2">
                    <div
                      className={`px-3.5 py-2.5 rounded-[2px] border text-[12.5px] ${
                        !anyFail
                          ? 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]'
                          : 'bg-[#fff7e6] border-[#ffd591] text-[#d46b08]'
                      }`}
                    >
                      {!anyFail ? (
                        <span>
                          <strong>凭证联动预览：</strong>当前所有行判定方式均为【接收】→ 检验结果【合格】，提交后关联物料凭证 <code>{ck.voucherNo || '—'}</code> 将自动由【质检中】翻转为【正常】可对账状态！
                        </span>
                      ) : (
                        <span>
                          <strong>红字冲销联动预览：</strong>存在不合格行（累计不良 <code>{totalFail}</code>）→ 检验结果【不合格】，提交后自动生成 SAP <code>102/-</code> 冲销凭证，并可在详情页一键下推 8D 整改或质量扣款！
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-[12.5px] bg-[#fafafa] border border-[#e8e8e8] px-3 py-2 rounded-[2px]">
                      <span className="font-medium text-[#262626]">检验结果是否提交 BPM 品质审批流：</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ck.needApproval === '是'}
                          onChange={e => patchDraft({ needApproval: e.target.checked ? '是' : '否' })}
                        />
                        <span>需要审批（勾选后自动推送至审批中心待办，顶部可点击「查看审批流」）</span>
                      </label>
                    </div>
                  </div>
                )}

                <QqtEditableLineTable
                  title="IQC来料检验明细行（支持多行检验判定与汇总统计）"
                  columns={lineColumns}
                  rows={ck.items}
                  rowKey="lineNo"
                  editable={isEdit || isRecord}
                  showSummary
                  onChangeRow={(idx, key, val) => {
                    const nextItems = ck.items.map((x, i) => {
                      if (i !== idx) return x;
                      if (key === 'checkQty') {
                        const q = Math.max(1, Number(val) || 1);
                        return { ...x, checkQty: q, passQty: Math.max(0, q - (Number(x.failQty) || 0)) };
                      }
                      if (key === 'decision') {
                        const pass = val === '接收';
                        const bad = pass ? 0 : (Number(x.failQty) > 0 ? Number(x.failQty) : Math.min(20, Number(x.checkQty) || 1));
                        return {
                          ...x,
                          decision: val,
                          failQty: bad,
                          passQty: Math.max(0, (Number(x.checkQty) || 0) - bad),
                          result: pass ? '合格' : '不合格',
                        };
                      }
                      return { ...x, [key]: val };
                    });
                    patchDraft({ items: nextItems });
                  }}
                  onDeleteRow={isEdit ? (_r, idx) => patchDraft({ items: ck.items.filter((_, i) => i !== idx) }) : undefined}
                  extraToolbar={
                    isEdit ? (
                      <QqtButton tone="primary" icon={Plus} onClick={() => setMatPickerOpen(true)}>
                        添加 · 选择受检物料(多选)
                      </QqtButton>
                    ) : null
                  }
                  emptyText="暂无受检明细行，请点击右上角「添加 · 选择受检物料」"
                />
              </div>
            )}

            {detailTab === 'appeals' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[12.5px] text-[#595959]">
                    供应商对不合格 IQC 判定存在异议时可在线提交复检申诉，采购端 SQE 可选择「同意复检（重开检测中）」或「驳回申诉」。
                  </span>
                  {isSupplier && ck.result === '不合格' && ck.status === '检测完成' && (
                    <QqtButton
                      tone="primary"
                      icon={MessageSquareWarning}
                      onClick={() => setAppealModal({ ck, reason: '', evidenceName: `${ck.checkNo}_供方复测佐证报告.pdf` })}
                    >
                      发起复检申诉
                    </QqtButton>
                  )}
                </div>
                <div className="qqt-table-wrap">
                  <table className="qqt-table">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">序号</th>
                        <th>提交人</th>
                        <th>提交时间</th>
                        <th>申诉理由与复检诉求</th>
                        <th>佐证附件</th>
                        <th>申诉状态</th>
                        <th>SQE复核意见</th>
                        {!isSupplier && <th className="qqt-col-actions w-40 text-center">操作</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(ck.appeals || []).map((a, idx) => {
                        const isPending = a.status === '申诉中';
                        return (
                          <tr key={a.id || idx}>
                            <td className="text-center">{idx + 1}</td>
                            <td>{a.submitter}</td>
                            <td className="font-mono text-[12px]">{a.submitTime}</td>
                            <td className="!whitespace-normal !max-w-[260px] py-1.5">{a.reason}</td>
                            <td>
                              {a.evidenceName ? (
                                <button
                                  type="button"
                                  className="qqt-link"
                                  onClick={() => ctx?.openPreview?.({ file: { name: a.evidenceName, docNo: ck.checkNo, bizType: 'IQC复检申诉' } })}
                                >
                                  {a.evidenceName}
                                </button>
                              ) : '—'}
                            </td>
                            <td><QqtStatusBadge value={a.status} /></td>
                            <td className="!whitespace-normal !max-w-[220px] py-1.5">
                              {a.reply ? `${a.reply}（${a.reviewer || 'SQE'} ${a.reviewTime || ''}）` : '—'}
                            </td>
                            {!isSupplier && (
                              <td className="qqt-col-actions text-center">
                                <div className="qqt-row-actions">
                                  <button
                                    type="button"
                                    disabled={!isPending}
                                    className="qqt-link"
                                    onClick={() =>
                                      setConfirmDlg({
                                        title: `同意供方复检申诉 · ${ck.checkNo}`,
                                        message: '确认同意供应商复检申请并重开 IQC 检测单？',
                                        description: '同意后检验单状态将重置为【检测中】，您可重新录入复检判定结论。',
                                        tone: 'primary',
                                        showReason: true,
                                        reasonLabel: '同意复检说明',
                                        defaultReason: '同意安排加严AQL复检，检测单已重开为检测中',
                                        onConfirm: reply => {
                                          const res = runAction(
                                            dispatch,
                                            { type: 'REVIEW_IQC_APPEAL', id: ck.id, appealId: a.id, accept: true, reply, actor },
                                            ctx?.notify
                                          );
                                          if (res.ok) ctx?.notify?.(`已同意复检申诉，${ck.checkNo} 已重开为【检测中】！`, 'success');
                                        },
                                      })
                                    }
                                  >
                                    同意复检
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!isPending}
                                    className="qqt-link !text-[#ff4d4f]"
                                    onClick={() =>
                                      setConfirmDlg({
                                        title: `驳回供方质量申诉 · ${ck.checkNo}`,
                                        message: '确定驳回该条质量申诉并维持原判定结果？',
                                        tone: 'danger',
                                        requireReason: true,
                                        reasonLabel: '驳回申诉理由',
                                        reasonPlaceholder: '如：留样复测仍超AQL标准，维持原判退结论...',
                                        onConfirm: reply => {
                                          const res = runAction(
                                            dispatch,
                                            { type: 'REVIEW_IQC_APPEAL', id: ck.id, appealId: a.id, accept: false, reply, actor },
                                            ctx?.notify
                                          );
                                          if (res.ok) ctx?.notify?.(`已驳回 ${ck.checkNo} 的质量申诉`, 'warn');
                                        },
                                      })
                                    }
                                  >
                                    驳回申诉
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {(!ck.appeals || ck.appeals.length === 0) && <QqtEmpty text="暂无质量申诉或复检记录" />}
                </div>
              </div>
            )}

            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={ck.attachments || []}
                editable={!isSupplier || ck.result === '不合格'}
                docNo={ck.checkNo}
                bizType="IQC来料检测"
                defaultFileType="IQC检验原始报告"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  const nextFiles = [...(ck.attachments || []), entry];
                  if (isEdit || isRecord) {
                    patchDraft({ attachments: nextFiles });
                  } else {
                    commit(prev => {
                      const target = prev.incomingChecks.find(x => x.id === ck.id);
                      if (target) target.attachments = nextFiles;
                      return prev;
                    });
                  }
                }}
                onDelete={(_raw, idx) => {
                  const nextFiles = (ck.attachments || []).filter((_, i) => i !== idx);
                  if (isEdit || isRecord) {
                    patchDraft({ attachments: nextFiles });
                  } else {
                    commit(prev => {
                      const target = prev.incomingChecks.find(x => x.id === ck.id);
                      if (target) target.attachments = nextFiles;
                      return prev;
                    });
                  }
                  ctx?.notify?.('附件已删除', 'success');
                }}
              />
            )}
          </div>
        </QqtDetailShell>

        {matPickerOpen && (
          <PickerModal
            open={matPickerOpen}
            title="选择受检物料主数据（支持多选生成多行检验单）"
            multiple
            columns={[
              { key: 'code', title: '物料编号', width: 136 },
              { key: 'name', title: '物料名称', width: 205 },
              { key: 'spec', title: '物料规格', width: 215 },
              { key: 'inspectMode', title: '检验类型', width: 190 },
            ]}
            rows={state.materials}
            onClose={() => setMatPickerOpen(false)}
            onConfirm={pickedList => {
              const list = Array.isArray(pickedList) ? pickedList : pickedList ? [pickedList] : [];
              if (!list.length) return;
              const mapped = list.map((m, idx) => ({
                lineNo: ck.items.length + idx + 1,
                sourceType: ck.sourceType || '手动创建',
                sourceNo: ck.voucherNo || '',
                sourceLineNo: idx + 1,
                inspectType: m.inspectMode || 'AQL 0.4 抽检',
                poNo: ck.poNo || 'PO202611290002',
                poLineNo: 1,
                materialCode: m.code,
                materialName: m.name,
                checkQty: 500,
                passQty: 500,
                failQty: 0,
                decision: '待录入',
                result: '待判定',
              }));
              patchDraft({
                materialCode: ck.materialCode || mapped[0].materialCode,
                materialName: ck.materialName || mapped[0].materialName,
                items: [...ck.items, ...mapped],
              });
            }}
          />
        )}

        {/* 发起质量扣款(DC)弹窗 */}
        {deductModal && (
          <QqtDialog
            open={Boolean(deductModal)}
            title={`发起质量索赔扣款单(DC) · ${deductModal.ck.checkNo}`}
            width={720}
            onClose={() => setDeductModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setDeductModal(null)}>取 消</QqtButton>
                <QqtButton
                  tone="primary"
                  icon={Receipt}
                  onClick={() => {
                    if (!(Number(deductModal.amountGross) > 0)) {
                      return ctx?.notify?.('扣款金额必须大于 0！', 'warn');
                    }
                    const res = runAction(
                      dispatch,
                      {
                        type: 'PUSH_IQC_TO_DEDUCT',
                        id: deductModal.ck.id,
                        deductMode: deductModal.deductMode,
                        amountGross: Number(deductModal.amountGross),
                        reason: deductModal.reason,
                        actor,
                      },
                      ctx?.notify
                    );
                    if (res.ok) {
                      ctx?.notify?.(`已成功发起质量扣款单 ${res.data?.dcNo || ''}（${deductModal.deductMode} ¥${fmtNum(deductModal.amountGross, 2)}）！`, 'success');
                      setDeductModal(null);
                    }
                  }}
                >
                  确认生成质量扣款单
                </QqtButton>
              </>
            }
          >
            <QqtFormGrid
              editable
              values={{
                checkNo: deductModal.ck.checkNo,
                supplierName: deductModal.ck.supplierName,
                failQty: deductModal.ck.failQty,
                deductMode: deductModal.deductMode,
                amountGross: deductModal.amountGross,
                reason: deductModal.reason,
              }}
              onChange={(k, v) => setDeductModal(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'checkNo', label: '来源检验单', readOnly: true },
                { key: 'supplierName', label: '责任供应商', readOnly: true, span: 2 },
                { key: 'failQty', label: '不合格数量', readOnly: true },
                { key: 'deductMode', label: '扣款方式', required: true, type: 'select', options: ['票扣', '账扣'] },
                { key: 'amountGross', label: '含税扣款金额(¥)', required: true, type: 'number' },
                { key: 'reason', label: '品质扣款事由', required: true, span: 3, type: 'textarea' },
              ]}
            />
          </QqtDialog>
        )}

        {/* 供应商端 质量申诉/复检申请弹窗 */}
        {appealModal && (
          <QqtDialog
            open={Boolean(appealModal)}
            title={`质量申诉与复检申请 · ${appealModal.ck.checkNo}`}
            width={580}
            onClose={() => setAppealModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setAppealModal(null)}>取 消</QqtButton>
                <QqtButton
                  tone="primary"
                  icon={Send}
                  onClick={() => {
                    if (!appealModal.reason.trim()) {
                      return ctx?.notify?.('请填写具体申诉理由与复检诉求！', 'warn');
                    }
                    const res = runAction(
                      dispatch,
                      {
                        type: 'SUBMIT_IQC_APPEAL',
                        id: appealModal.ck.id,
                        reason: appealModal.reason.trim(),
                        evidenceName: appealModal.evidenceName.trim(),
                        actor,
                      },
                      ctx?.notify
                    );
                    if (res.ok) {
                      ctx?.notify?.(`已提交质量复检申诉，已通知强盛科技 SQE 审核！`, 'success');
                      setAppealModal(null);
                      setDetailTab('appeals');
                    }
                  }}
                >
                  提交复检申诉
                </QqtButton>
              </>
            }
          >
            <QqtFormGrid
              editable
              values={{
                checkNo: appealModal.ck.checkNo,
                materialName: appealModal.ck.materialName,
                decision: `${appealModal.ck.decision} (不良 ${appealModal.ck.failQty})`,
                evidenceName: appealModal.evidenceName,
                reason: appealModal.reason,
              }}
              onChange={(k, v) => setAppealModal(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'checkNo', label: '检验单号', readOnly: true },
                { key: 'materialName', label: '物料名称', readOnly: true },
                { key: 'decision', label: '原IQC判定', readOnly: true },
                { key: 'evidenceName', label: '佐证报告文件名', span: 3, placeholder: '如：原厂出货全检与留样测试对比报告.pdf' },
                { key: 'reason', label: '申诉理由与复检诉求', required: true, span: 3, type: 'textarea', placeholder: '请说明异议点及申请加严复检或共同验证的具体依据...' },
              ]}
            />
          </QqtDialog>
        )}

        <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
        <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
      </>
    );
  }

  const buyerCols = [
    { key: 'checkNo', title: '检验单号', width: 148, onClick: r => setView({ mode: 'view', id: r.id }) },
    { key: 'status', title: '检验单状态', width: 102, render: v => <QqtStatusBadge value={v} /> },
    { key: 'result', title: '检验结果', width: 92, render: v => <QqtStatusBadge value={v} /> },
    { key: 'decision', title: '判定方式', width: 96, render: v => <QqtStatusBadge value={v} /> },
    {
      key: 'voucherNo',
      title: '收货凭证号',
      width: 144,
      render: val =>
        val ? (
          <button type="button" className="qqt-link font-mono" onClick={e => { e.stopPropagation(); ctx?.navigate?.('vouchers', val); }}>
            {val}
          </button>
        ) : '—',
    },
    { key: 'supplierName', title: '供应商名称', width: 195 },
    { key: 'materialName', title: '物料名称', width: 185 },
    { key: 'checkQty', title: '报检数量', width: 92, type: 'number' },
    { key: 'failQty', title: '不良数量', width: 88, type: 'number' },
    { key: 'approvalStatus', title: '审批状态', width: 98, render: v => <QqtStatusBadge value={v || '无需审批'} /> },
    { key: 'appealStatus', title: '申诉状态', width: 96, render: v => (v ? <QqtStatusBadge value={v} /> : '—') },
    { key: 'erpSync', title: 'ERP同步', width: 100, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
    { key: 'sourceType', title: '来源类型', width: 100 },
    { key: 'owner', title: '责任人', width: 112 },
    { key: 'factory', title: '工厂', width: 175 },
    { key: 'storageLocation', title: '库存地点', width: 190 },
  ];

  const supplierCols = [
    { key: 'checkNo', title: '检验单号', width: 148, onClick: r => setView({ mode: 'view', id: r.id }) },
    { key: 'voucherNo', title: '收货凭证号', width: 144, onClick: r => r.voucherNo && ctx?.navigate?.('vouchers', r.voucherNo) },
    { key: 'poNo', title: '订单号', width: 144, onClick: r => r.poNo && ctx?.navigate?.('purchaseOrders', r.poNo) },
    { key: 'materialCode', title: '物料编码', width: 132 },
    { key: 'materialName', title: '物料描述', width: 190 },
    { key: 'checkQty', title: '报检数量', width: 94, type: 'number' },
    { key: 'passQty', title: '合格数量', width: 94, type: 'number' },
    { key: 'failQty', title: '不良数量', width: 94, type: 'number' },
    { key: 'passRateText', title: '批次良率', width: 90, align: 'right' },
    { key: 'decision', title: '判定方式', width: 96, render: v => <QqtStatusBadge value={v} /> },
    { key: 'result', title: '检验结果', width: 92, render: v => <QqtStatusBadge value={v} /> },
    { key: 'appealStatus', title: '申诉状态', width: 96, render: v => (v ? <QqtStatusBadge value={v} /> : '—') },
    { key: 'checkDate', title: '检验日期', width: 110 },
    { key: 'buyerName', title: '采购方名称', width: 190 },
  ];

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupQualityCheckList' : 'PurchaseQualityCheckList'}
        caption={isSupplier ? '供应商来料检测报告' : '来料检测'}
        rows={visibleRows}
        statusField="status"
        statusTabs={
          isSupplier
            ? [
                { key: 'ALL', label: '全部已同步报告' },
                { key: '合格', label: '合格批次', match: r => r.result === '合格' },
                { key: '不合格', label: '不合格批次', match: r => r.result === '不合格' },
              ]
            : [
                { key: 'ALL', label: '全部' },
                { key: '新建', label: '新建' },
                { key: '检测中', label: '检测中' },
                { key: '检测完成', label: '检测完成' },
              ]
        }
        queryFields={[
          { key: 'kw', label: '检测单号', placeholder: '请输入检测单号/凭证号/物料名称' },
          { key: 'result', label: '检验结果', type: 'select', options: ['待判定', '合格', '不合格'] },
        ]}
        extraBanner={
          isSupplier && supStats ? (
            <div className="px-4 py-2.5 bg-[#f7fbff] border-b border-[#d6e4ff] flex items-center justify-between flex-wrap gap-4 text-[12.5px]">
              <div className="flex items-center gap-6 flex-wrap">
                <span>本企业已同步IQC检测报告：<strong className="text-[#262626]">{supStats.totalLots} 批</strong></span>
                <span>合格接收批次：<strong className="text-[#389e0d]">{supStats.passLots} 批</strong></span>
                <span>批次来料合格率(LAR)：<strong className="text-[var(--qqt-primary)] text-[14px]">{supStats.lar}%</strong></span>
                <span>累计抽检个体良率：<strong className="text-[#389e0d]">{supStats.ppmYield}%</strong>（总报检 {supStats.totalCheckQty.toLocaleString()}）</span>
              </div>
              <span className="text-[#8c8c8c] text-[12px]">对不合格报告可进入详情在线发起质量复检申诉</span>
            </div>
          ) : null
        }
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) =>
          isSupplier
            ? [{ label: '导出', icon: Download, onClick: () => exportCsv('供应商IQC来料检测报告') }]
            : [
                { label: '+ 新增', tone: 'primary', onClick: openManualCreate },
                {
                  label: '获取ERP数据',
                  icon: Download,
                  onClick: () => setErpModal({ mode: 'pull', selectedIds: selectedRows.map(r => r.id), clearSelection }),
                },
                {
                  label: '推送到ERP',
                  icon: Upload,
                  onClick: () => setErpModal({ mode: 'push', selectedIds: selectedRows.map(r => r.id), clearSelection }),
                },
                {
                  label: '更多',
                  dropdownItems: [
                    { label: '导出检验台账', onClick: () => exportCsv('IQC来料检测台账') },
                  ],
                },
              ]
        }
        columns={isSupplier ? supplierCols : buyerCols}
        actionWidth={isSupplier ? 156 : 220}
        onElsClick={ctx?.onElsClick}
        rowActions={row => {
          if (isSupplier) {
            return [
              { label: '查看', onClick: () => setView({ mode: 'view', id: row.id }) },
              row.result === '不合格' && row.status === '检测完成' && {
                label: '复检申诉',
                onClick: () => {
                  setView({ mode: 'view', id: row.id });
                  setAppealModal({ ck: row, reason: '', evidenceName: `${row.checkNo}_供方复测佐证报告.pdf` });
                },
              },
            ].filter(Boolean);
          }
          const isNew = row.status === '新建';
          const canRecord = row.status === '检测中';
          const isFailed = row.status === '检测完成' && row.result === '不合格';
          return [
            { label: '查看', onClick: () => setView({ mode: 'view', id: row.id }) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态可编辑' : undefined,
              onClick: () => { setIsDirty(false); setView({ mode: 'edit', id: row.id, draft: structuredClone(row) }); },
            },
            {
              label: '结果录入',
              disabled: !canRecord,
              reason: !canRecord ? `仅【检测中】状态允许录入结果（当前：${row.status}）` : undefined,
              onClick: () => openRecordResult(row),
            },
            {
              label: '更多',
              items: [
                {
                  label: '开始检测',
                  disabled: !isNew,
                  onClick: () => {
                    commit(prev => {
                      const c = prev.incomingChecks.find(x => x.id === row.id);
                      if (c) c.status = '检测中';
                      return prev;
                    });
                    ctx?.notify?.(`检验单 ${row.checkNo} 已转为【检测中】`, 'success');
                  },
                },
                {
                  label: row.linkedZgNo ? `查看8D(${row.linkedZgNo})` : '下推8D整改(ZG)',
                  disabled: !isFailed,
                  onClick: () => (row.linkedZgNo ? ctx?.navigate?.('rectifications', row.linkedZgNo) : handlePushToRectification(row)),
                },
                {
                  label: row.linkedDcNo ? `查看扣款(${row.linkedDcNo})` : '发起质量扣款(DC)',
                  disabled: !isFailed,
                  onClick: () => (row.linkedDcNo ? ctx?.navigate?.('deductCosts', row.linkedDcNo) : openPushDeductModal(row)),
                },
                {
                  label: '查看审批流',
                  disabled: row.needApproval !== '是' && !(state.bpmTasks || []).some(t => t.bizNo === row.checkNo),
                  onClick: () => ctx?.openBpmFlow?.({ docNo: row.checkNo, bizType: '来料检测结果审批', status: row.approvalStatus }),
                },
                { label: '审计日志', onClick: () => setLogDocNo(row.checkNo) },
                {
                  label: '删除草稿',
                  disabled: !isNew,
                  danger: true,
                  onClick: () =>
                    setConfirmDlg({
                      title: `删除检验草稿 · ${row.checkNo}`,
                      message: `确定删除草稿检测单 ${row.checkNo}？`,
                      tone: 'danger',
                      onConfirm: () => {
                        commit(prev => {
                          prev.incomingChecks = prev.incomingChecks.filter(x => x.id !== row.id);
                          return prev;
                        });
                        ctx?.notify?.(`草稿 ${row.checkNo} 已删除`, 'success');
                      },
                    }),
                },
              ],
            },
          ];
        }}
      />

      <ErpSyncDialog
        open={Boolean(erpModal)}
        onClose={() => setErpModal(null)}
        mode={erpModal?.mode || 'push'}
        title={erpModal?.mode === 'pull' ? '从 SAP QM 同步检验批队列' : '推送 IQC 使用决策(UD)至 SAP QM'}
        collection="incomingChecks"
        prefix="SAP_QM"
        rows={state.incomingChecks}
        initialSelectedIds={erpModal?.selectedIds || []}
        actor={actor}
        notify={ctx?.notify}
        onDone={() => erpModal?.clearSelection?.()}
      />

      {deductModal && (
        <QqtDialog
          open={Boolean(deductModal)}
          title={`发起质量索赔扣款单(DC) · ${deductModal.ck.checkNo}`}
          width={720}
          onClose={() => setDeductModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setDeductModal(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                icon={Receipt}
                onClick={() => {
                  if (!(Number(deductModal.amountGross) > 0)) {
                    return ctx?.notify?.('扣款金额必须大于 0！', 'warn');
                  }
                  const res = runAction(
                    dispatch,
                    {
                      type: 'PUSH_IQC_TO_DEDUCT',
                      id: deductModal.ck.id,
                      deductMode: deductModal.deductMode,
                      amountGross: Number(deductModal.amountGross),
                      reason: deductModal.reason,
                      actor,
                    },
                    ctx?.notify
                  );
                  if (res.ok) {
                    ctx?.notify?.(`已成功发起质量扣款单 ${res.data?.dcNo || ''}（${deductModal.deductMode} ¥${fmtNum(deductModal.amountGross, 2)}）！`, 'success');
                    setDeductModal(null);
                  }
                }}
              >
                确认生成质量扣款单
              </QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={{
              checkNo: deductModal.ck.checkNo,
              supplierName: deductModal.ck.supplierName,
              failQty: deductModal.ck.failQty,
              deductMode: deductModal.deductMode,
              amountGross: deductModal.amountGross,
              reason: deductModal.reason,
            }}
            onChange={(k, v) => setDeductModal(old => ({ ...old, [k]: v }))}
            fields={[
              { key: 'checkNo', label: '来源检验单', readOnly: true },
              { key: 'supplierName', label: '责任供应商', readOnly: true, span: 2 },
              { key: 'failQty', label: '不合格数量', readOnly: true },
              { key: 'deductMode', label: '扣款方式', required: true, type: 'select', options: ['票扣', '账扣'] },
              { key: 'amountGross', label: '含税扣款金额(¥)', required: true, type: 'number' },
              { key: 'reason', label: '品质扣款事由', required: true, span: 3, type: 'textarea' },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
      <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
    </>
  );
}
