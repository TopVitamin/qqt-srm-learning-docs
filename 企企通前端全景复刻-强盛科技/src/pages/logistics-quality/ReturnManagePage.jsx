import { useMemo, useState } from 'react';
import {
  CheckCircle2, Download, GitBranch, History, Plus,
  Send, Truck, Upload, XCircle,
} from 'lucide-react';
import { QqtButton } from '../../components/Primitives';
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
import { ErpSyncDialog, getDocLogs, runAction, SupplierSwitchBanner } from './LogisticsModals';

function normalizeReturnItems(th, vouchers = [], purchaseOrders = []) {
  const raw = Array.isArray(th?.items) && th.items.length
    ? th.items
    : th?.materialCode
    ? [{
        lineNo: 1,
        voucherNo: th.voucherNo || '',
        poNo: th.poNo || '',
        poLineNo: 1,
        materialCode: th.materialCode,
        materialName: th.materialName || '',
        qty: Number(th.qty) || 0,
        unit: th.unit || '件',
        priceGross: Number(th.priceGross) || 0,
        reason: th.reason || '',
      }]
    : [];

  return raw.map((it, idx) => {
    const qty = Math.abs(Number(it.qty) || 0);
    const vn = vouchers.find(v => v.voucherNo === it.voucherNo);
    const po = purchaseOrders.find(p => p.poNo === it.poNo);
    const pol = po?.items?.find(l => Number(l.lineNo) === Number(it.poLineNo || 1) || l.materialCode === it.materialCode);
    const priceGross = Number(it.priceGross) || Number(vn?.priceGross) || Number(pol?.priceGross) || 0;
    return {
      ...it,
      lineNo: idx + 1,
      qty,
      priceGross,
      amountGross: Number((qty * priceGross).toFixed(4)),
    };
  });
}

export function ReturnManagePage({ ctx }) {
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
    const base = isSupplier
      ? state.returnOrders.filter(r => r.supplierEls === supEls && r.status !== '新建')
      : state.returnOrders;
    return base.map(r => {
      const items = normalizeReturnItems(r, state.vouchers, state.purchaseOrders);
      const totalQty = items.reduce((s, i) => s + i.qty, 0);
      const totalAmt = Number(items.reduce((s, i) => s + i.amountGross, 0).toFixed(4));
      return {
        ...r,
        items,
        qty: totalQty || Number(r.qty) || 0,
        amountGross: totalAmt || Number(r.amountGross) || 0,
      };
    });
  }, [state.returnOrders, state.vouchers, state.purchaseOrders, isSupplier, supEls]);

  // pageView: null | { mode: 'view'|'create'|'edit', id?: string, draft?: object }
  const [pageView, setPageView] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.returnOrders.find(t => t.id === ctx.docId || t.returnNo === ctx.docId);
    return hit ? { mode: 'view', id: hit.id } : null;
  });
  const [isDirty, setIsDirty] = useState(false);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.returnOrders,
    (t, id) => t.id === id || t.returnNo === id,
    hit => {
      setIsDirty(false);
      setPageView({ mode: 'view', id: hit.id });
    },
    () => {
      setIsDirty(false);
      setPageView(null);
    }
  );

  const [detailTab, setDetailTab] = useState('basic');
  const [vnPickerOpen, setVnPickerOpen] = useState(false);
  const [erpModal, setErpModal] = useState(null);
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [logDocNo, setLogDocNo] = useState(null);

  const openCreateReturn = () => {
    const sup = state.suppliers[3] || state.suppliers[0];
    setDetailTab('basic');
    setIsDirty(false);
    setPageView({
      mode: 'create',
      draft: {
        id: `TH-${Date.now()}`,
        returnNo: nextDocNo('TH', state.returnOrders.map(t => t.returnNo)),
        templateName: '正常质量不良退货模板',
        buyerName: state.tenant?.companyName || '深圳强盛科技股份有限公司',
        supplierEls: sup.elsAccount,
        supplierName: sup.name,
        docType: '正常退货',
        desc: '来料抽检不良退货通知申请',
        returnMode: '物流',
        returnTime: TODAY,
        planArrivalDate: '2026-12-08',
        company: companyOptions[0],
        factory: factoryOptions[0],
        storageLocation: locationOptions[0],
        status: '新建',
        erpSync: '待推送ERP',
        attachments: [],
        items: [],
      },
    });
  };

  const confirmReturnBySupplier = th => {
    const res = runAction(dispatch, { type: 'SUPPLIER_CONFIRM_RETURN', id: th.id, actor }, ctx?.notify);
    if (res.ok) {
      ctx?.notify?.(`已确认退货单 ${th.returnNo}，采购端仓库【出库】按钮现已解锁！`, 'success');
    }
  };

  const triggerSupplierReject = th => {
    setConfirmDlg({
      title: `拒绝退货通知单 · ${th.returnNo}`,
      message: `确定拒绝退货通知单 ${th.returnNo}？`,
      description: '拒绝后状态将流转为「已退回」，系统将自动解冻关联的冻结收货凭证并通知采购方。',
      tone: 'danger',
      requireReason: true,
      reasonLabel: '供应商拒绝原因',
      reasonPlaceholder: '如：经核实不良批次非我司生产周期，请复核Lot批次标签...',
      onConfirm: reason => {
        const res = runAction(
          dispatch,
          { type: 'CANCEL_RETURN_ORDER', id: th.id, nextStatus: '已退回', reason, actor },
          ctx?.notify
        );
        if (res.ok) {
          ctx?.notify?.(`退货单 ${th.returnNo} 已拒绝退回，关联冻结凭证已自动解冻恢复正常！`, 'warn');
        }
      },
    });
  };

  const triggerBuyerVoid = th => {
    setConfirmDlg({
      title: `作废退货通知单 · ${th.returnNo}`,
      message: `确定作废退货通知单 ${th.returnNo}？`,
      description: '作废后系统将自动解冻关联的冻结收货凭证，使其恢复「正常」状态可正常对账。',
      tone: 'danger',
      showReason: true,
      reasonLabel: '作废原因说明',
      reasonPlaceholder: '如：已协商改为现场挑选返工，无需退货出库...',
      onConfirm: reason => {
        const res = runAction(
          dispatch,
          { type: 'CANCEL_RETURN_ORDER', id: th.id, nextStatus: '作废', reason: reason || '采购方作废退货单', actor },
          ctx?.notify
        );
        if (res.ok) {
          ctx?.notify?.(`退货单 ${th.returnNo} 已作废，关联冻结凭证已自动解冻！`, 'warn');
        }
      },
    });
  };

  const triggerWarehouseOutbound = th => {
    const items = normalizeReturnItems(th, state.vouchers, state.purchaseOrders);
    const totalAmt = items.reduce((s, i) => s + i.amountGross, 0);
    setConfirmDlg({
      title: `退货出库过账 · ${th.returnNo}`,
      message: `确认对退货单 ${th.returnNo}（共 ${items.length} 行，含税总额 ¥${fmtNum(totalAmt, 2)}）执行仓库退货出库？`,
      description: '提交后将按每行真实含税单价自动生成 SAP 122/- 负数退货凭证，并自动解冻原冻结收货凭证！',
      tone: 'primary',
      confirmText: '确认出库过账',
      onConfirm: () => {
        const res = runAction(dispatch, { type: 'EXECUTE_RETURN_OUTBOUND', id: th.id, actor }, ctx?.notify);
        if (res.ok) {
          const vns = res.data?.vouchers || [];
          ctx?.notify?.(
            `退货出库成功！已生成 ${vns.length} 张 SAP 122/- 负数退货凭证（${vns.map(v => v.voucherNo).join('、')}），关联冻结凭证已解冻！`,
            'success'
          );
        }
      },
    });
  };

  if (pageView) {
    const liveTh = pageView.id ? state.returnOrders.find(t => t.id === pageView.id) : null;
    const rawDoc = pageView.draft || liveTh;
    if (!rawDoc) {
      return null;
    }
    const items = normalizeReturnItems(rawDoc, state.vouchers, state.purchaseOrders);
    const totalQty = items.reduce((s, i) => s + i.qty, 0);
    const totalAmt = Number(items.reduce((s, i) => s + i.amountGross, 0).toFixed(4));
    const th = { ...rawDoc, items, qty: totalQty, amountGross: totalAmt };

    const isEdit = pageView.mode === 'create' || pageView.mode === 'edit';
    const patchDraft = change => {
      setIsDirty(true);
      setPageView(old => ({ ...old, draft: { ...(old.draft || structuredClone(th)), ...change } }));
    };

    const saveReturnOrder = publishNow => {
      const currentItems = normalizeReturnItems(pageView.draft || th, state.vouchers, state.purchaseOrders);
      if (!currentItems.length) {
        setDetailTab('lines');
        return ctx?.notify?.('请至少添加 1 条退货明细行（可点击「选择收货凭证」导入）！', 'warn');
      }
      const badQty = currentItems.find(it => Number(it.qty) <= 0);
      if (badQty) {
        setDetailTab('lines');
        return ctx?.notify?.(`第 ${badQty.lineNo} 行退货数量必须大于 0！`, 'warn');
      }
      const payload = {
        ...structuredClone(pageView.draft || th),
        status: publishNow ? '待确认' : '新建',
        items: currentItems,
      };
      const res = runAction(
        dispatch,
        { type: 'SAVE_RETURN_ORDER', data: payload, isNew: pageView.mode === 'create', actor },
        ctx?.notify
      );
      if (!res.ok) return;
      ctx?.notify?.(
        publishNow
          ? `退货单 ${res.data?.returnNo} 已发布推送供应商确认（含税总额 ¥${fmtNum(res.data?.amountGross, 2)}）！`
          : `退货单草稿 ${res.data?.returnNo} 已保存`,
        'success'
      );
      setIsDirty(false);
      setPageView({ mode: 'view', id: res.data?.id || payload.id });
    };

    const actions = [];
    if (isEdit) {
      actions.push({ label: '保存草稿', tone: 'default', onClick: () => saveReturnOrder(false) });
      actions.push({ label: '保存并发布', tone: 'primary', icon: Send, onClick: () => saveReturnOrder(true) });
    } else {
      if (!isSupplier && th.status === '新建') {
        actions.push({ label: '编辑', tone: 'default', onClick: () => { setIsDirty(false); setPageView({ mode: 'edit', id: th.id, draft: structuredClone(th) }); } });
        actions.push({
          label: '发布送确认',
          tone: 'primary',
          icon: Send,
          onClick: () => {
            const res = runAction(
              dispatch,
              { type: 'SAVE_RETURN_ORDER', data: { ...th, status: '待确认' }, isNew: false, actor },
              ctx?.notify
            );
            if (res.ok) ctx?.notify?.(`退货单 ${th.returnNo} 已发布（状态：待确认）`, 'success');
          },
        });
      }
      if (!isSupplier && th.status === '已确认') {
        actions.push({ label: '执行退货出库', tone: 'primary', icon: Truck, onClick: () => triggerWarehouseOutbound(th) });
      }
      if (!isSupplier && ['待确认', '已确认'].includes(th.status)) {
        actions.push({ label: '作废退货单', tone: 'default', icon: XCircle, onClick: () => triggerBuyerVoid(th) });
      }
      if (isSupplier && th.status === '待确认') {
        actions.push({ label: '确认接收退货', tone: 'primary', icon: CheckCircle2, onClick: () => confirmReturnBySupplier(th) });
        actions.push({ label: '拒绝退回', tone: 'default', icon: XCircle, onClick: () => triggerSupplierReject(th) });
      }
      actions.push({ label: '审计日志', tone: 'default', icon: History, onClick: () => setLogDocNo(th.returnNo) });
      actions.push({ label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(th.returnNo) });
    }

    const lineColumns = [
      {
        key: 'voucherNo',
        title: '关联收货凭证',
        width: 146,
        render: v =>
          v ? (
            <button type="button" className="qqt-link font-mono" onClick={() => ctx?.navigate?.('vouchers', v)}>
              {v}
            </button>
          ) : '—',
      },
      {
        key: 'poNo',
        title: '采购订单号',
        width: 144,
        render: v =>
          v ? (
            <button type="button" className="qqt-link font-mono" onClick={() => ctx?.navigate?.('purchaseOrders', v)}>
              {v}
            </button>
          ) : '—',
      },
      { key: 'materialCode', title: '物料编码', width: 128, render: v => <span className="font-mono">{v}</span> },
      { key: 'materialName', title: '物料名称', width: 180 },
      { key: 'unit', title: '单位', width: 64, align: 'center' },
      {
        key: 'qty',
        title: '退货数量',
        width: 104,
        type: 'number',
        editable: isEdit,
        required: isEdit,
        min: 1,
        summary: 'sum',
      },
      {
        key: 'priceGross',
        title: '含税单价(¥)',
        width: 108,
        type: 'number',
        precision: 4,
        editable: isEdit,
        step: 0.01,
      },
      {
        key: 'amountGross',
        title: '含税金额(¥)',
        width: 118,
        type: 'number',
        precision: 2,
        summary: 'sum',
        render: v => <span className="font-mono font-semibold text-[#262626]">{fmtNum(v, 2)}</span>,
      },
      {
        key: 'reason',
        title: '退货原因说明',
        width: 210,
        editable: isEdit,
      },
    ];

    return (
      <>
        <QqtDetailShell
          title={isEdit ? (pageView.mode === 'create' ? '新建退货通知单' : `编辑退货通知单 · ${th.returnNo}`) : `退货通知单详情 · ${th.returnNo}`}
          subtitle={`退货方式：${th.returnMode} · 含税总额：¥${fmtNum(th.amountGross, 2)}`}
          status={th.status}
          copyValue={th.returnNo}
          dirty={isDirty}
          onDirtyChange={ctx?.setDirty}
          onBack={clearRouteDoc}
          actions={actions}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'basic', label: '基础信息' },
              { key: 'lines', label: '退货行信息', badge: th.items.length },
              { key: 'files', label: '不良影像与附件', badge: th.attachments?.length || 0 },
            ]}
          />
          <div className="p-4">
            {detailTab === 'basic' && (
              <QqtFormGrid
                editable={isEdit}
                values={th}
                onElsClick={ctx?.onElsClick}
                onChange={(k, v) => {
                  if (k === 'supplierEls') {
                    const s = state.suppliers.find(x => x.elsAccount === v);
                    patchDraft({ supplierEls: v, supplierName: s?.name || '' });
                  } else {
                    patchDraft({ [k]: v });
                  }
                }}
                fields={[
                  { key: 'returnNo', label: '退货单号', readOnly: true },
                  {
                    key: 'supplierEls', label: '对方ELS账号', required: true, isEls: true,
                    type: 'select', options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                  },
                  { key: 'supplierName', label: '供应商名称', readOnly: true },
                  { key: 'docType', label: '退货单据类型', type: 'select', options: ['正常退货', '退换货', '寄售退货'] },
                  { key: 'returnMode', label: '退货方式', required: true, type: 'select', options: ['物流', '自提'] },
                  { key: 'status', label: '单据状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'returnTime', label: '退货申请日期', type: 'date' },
                  { key: 'planArrivalDate', label: '计划退抵日期', type: 'date' },
                  { key: 'erpSync', label: 'ERP同步状态', readOnly: true, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
                  { key: 'company', label: '公司', type: 'select', options: companyOptions, value: th.company || companyOptions[0] },
                  { key: 'factory', label: '退货工厂', type: 'select', options: factoryOptions, value: th.factory || factoryOptions[0] },
                  { key: 'storageLocation', label: '退货库位', type: 'select', options: locationOptions, value: th.storageLocation || locationOptions[0] },
                  { key: 'qty', label: '合计退货数量', readOnly: true },
                  { key: 'amountGross', label: '含税退货总额(¥)', readOnly: true, precision: 2 },
                  { key: 'outboundTime', label: '出库过账时间', readOnly: true },
                  { key: 'desc', label: '退货单描述', required: true, span: 3 },
                  ...(th.rejectReason ? [{ key: 'rejectReason', label: '退回/作废原因', readOnly: true, span: 3 }] : []),
                ]}
              />
            )}

            {detailTab === 'lines' && (
              <QqtEditableLineTable
                title="退货明细行（支持多收货凭证合并退货，按真实含税单价自动核算金额）"
                columns={lineColumns}
                rows={th.items}
                rowKey="lineNo"
                editable={isEdit}
                showSummary
                onChangeRow={(idx, key, val) => {
                  const nextItems = th.items.map((row, i) => {
                    if (i !== idx) return row;
                    const updated = { ...row, [key]: val };
                    const q = Math.abs(Number(updated.qty) || 0);
                    const p = Number(updated.priceGross) || 0;
                    return { ...updated, qty: q, priceGross: p, amountGross: Number((q * p).toFixed(4)) };
                  });
                  patchDraft({ items: nextItems });
                }}
                onDeleteRow={isEdit ? (_r, idx) => patchDraft({ items: th.items.filter((_, i) => i !== idx) }) : undefined}
                extraToolbar={
                  isEdit ? (
                    <QqtButton tone="primary" icon={Plus} onClick={() => setVnPickerOpen(true)}>
                      添加 · 选择收货凭证(支持多选)
                    </QqtButton>
                  ) : null
                }
                emptyText="暂无退货明细行，请点击右上角「添加 · 选择收货凭证」"
              />
            )}

            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={th.attachments || []}
                editable={!['已完成', '作废'].includes(th.status)}
                docNo={th.returnNo}
                bizType="退货管理"
                defaultFileType="不良品影像与MRB单"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  const nextFiles = [...(th.attachments || []), entry];
                  if (isEdit) {
                    patchDraft({ attachments: nextFiles });
                  } else {
                    commit(prev => {
                      const target = prev.returnOrders.find(x => x.id === th.id);
                      if (target) target.attachments = nextFiles;
                      return prev;
                    });
                  }
                }}
                onDelete={(_raw, idx) => {
                  const nextFiles = (th.attachments || []).filter((_, i) => i !== idx);
                  if (isEdit) {
                    patchDraft({ attachments: nextFiles });
                  } else {
                    commit(prev => {
                      const target = prev.returnOrders.find(x => x.id === th.id);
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

        {vnPickerOpen && (
          <PickerModal
            open={vnPickerOpen}
            title="选择可退货收货凭证（支持多选生成多行退货单）"
            multiple
            columns={[
              { key: 'voucherNo', title: '凭证号', width: 146 },
              { key: 'supplierName', title: '供应商名称', width: 200 },
              { key: 'poNo', title: '订单号', width: 142 },
              { key: 'materialCode', title: '物料编码', width: 130 },
              { key: 'materialName', title: '物料名称', width: 185 },
              { key: 'priceGross', title: '含税单价', width: 92, type: 'number', precision: 4 },
              { key: 'qty', title: '收货数量', width: 90, type: 'number' },
            ]}
            rows={state.vouchers.filter(v => v.moveDesc === '收货' && v.qty > 0 && v.status === '正常' && v.reconFlag !== '已对账')}
            onClose={() => setVnPickerOpen(false)}
            onConfirm={pickedList => {
              const list = Array.isArray(pickedList) ? pickedList : pickedList ? [pickedList] : [];
              if (!list.length) return;
              const first = list[0];
              const mapped = list.map((p, idx) => {
                const qty = Math.abs(Number(p.qty) || 0);
                const priceGross = Number(p.priceGross) || 0;
                return {
                  lineNo: th.items.length + idx + 1,
                  voucherNo: p.voucherNo,
                  poNo: p.poNo,
                  poLineNo: p.poLineNo || 1,
                  materialCode: p.materialCode,
                  materialName: p.materialName,
                  qty,
                  unit: p.unit || '件',
                  priceGross,
                  amountGross: Number((qty * priceGross).toFixed(4)),
                  reason: '批次抽检不良申请退货补料',
                };
              });
              patchDraft({
                supplierEls: first.supplierEls || th.supplierEls,
                supplierName: first.supplierName || th.supplierName,
                factory: first.factory || th.factory,
                items: [...th.items, ...mapped],
              });
            }}
          />
        )}

        <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
        <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
      </>
    );
  }

  const tabs = isSupplier
    ? [
        { key: 'ALL', label: '全部' },
        { key: '待确认', label: '待确认' },
        { key: '已确认', label: '已确认' },
        { key: '已退回', label: '已退回' },
        { key: '已完成', label: '已完成', match: r => ['已完成', '全部退货'].includes(r.status) },
        { key: '作废', label: '作废' },
      ]
    : [
        { key: 'ALL', label: '全部' },
        { key: '新建', label: '新建' },
        { key: '待确认', label: '待确认' },
        { key: '已确认', label: '已确认' },
        { key: '已退回', label: '已退回' },
        { key: '已完成', label: '已完成', match: r => ['已完成', '全部退货'].includes(r.status) },
        { key: '作废', label: '作废' },
      ];

  // 对照 Q3 21-退货管理-列表.png 黄金首屏列序（前10列在1440px内清晰完整展示）
  const columns = [
    { key: 'returnNo', title: '退货单号', width: 144, onClick: r => setPageView({ mode: 'view', id: r.id }) },
    { key: 'docType', title: '退货单据类型', width: 96 },
    { key: 'desc', title: '退货单描述', width: 178 },
    { key: 'status', title: '单据状态', width: 92, render: v => <QqtStatusBadge value={v} /> },
    { key: 'supplierEls', title: '供应商ELS账号', width: 108, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 168 },
    {
      key: 'voucherNo',
      title: '关联凭证',
      width: 140,
      render: v =>
        v ? (
          <button
            type="button"
            className="qqt-link font-mono"
            onClick={e => {
              e.stopPropagation();
              ctx?.navigate?.('vouchers', v);
            }}
          >
            {v}
          </button>
        ) : '—',
    },
    {
      key: 'poNo',
      title: '采购订单号',
      width: 140,
      render: v =>
        v ? (
          <button
            type="button"
            className="qqt-link font-mono"
            onClick={e => {
              e.stopPropagation();
              ctx?.navigate?.('purchaseOrders', v);
            }}
          >
            {v}
          </button>
        ) : '—',
    },
    { key: 'qty', title: '退货数量', width: 84, type: 'number' },
    { key: 'amountGross', title: '含税总额', width: 104, type: 'number', precision: 2 },
    { key: 'returnMode', title: '退货方式', width: 86, align: 'center' },
    { key: 'returnTime', title: '退货时间', width: 108 },
    { key: 'planArrivalDate', title: '计划到货日期', width: 112 },
    { key: 'erpSync', title: 'ERP同步', width: 102, render: v => <QqtStatusBadge value={v || '待推送ERP'} /> },
    { key: 'buyerName', title: '采购方名称', width: 185 },
  ];

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupReturnNoticeList' : 'PurchaseRefundsDeliveryHeadList'}
        caption={isSupplier ? '退货通知' : '退货管理'}
        rows={visibleRows}
        statusField="status"
        statusTabs={tabs}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '请输入退货单号/描述/凭证号/供应商' },
          { key: 'returnMode', label: '退货方式', type: 'select', options: ['自提', '物流'] },
        ]}
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) =>
          isSupplier
            ? [{ label: '导出', icon: Download, onClick: () => exportCsv('供应商退货通知清单') }]
            : [
                { label: '+ 新增', tone: 'primary', onClick: openCreateReturn },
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
                { label: '导出', icon: Download, onClick: () => exportCsv('退货管理清单') },
              ]
        }
        columns={columns}
        actionWidth={210}
        onElsClick={ctx?.onElsClick}
        extraBanner={
          isSupplier && visibleRows.length === 0 ? (
            <SupplierSwitchBanner
              currentSupplier={currentSupplier}
              targetHint="提示：可切换至「31048205_苏州领益精密」确认待确认退货单 TH202612020001，或在采购端【凭证管理】勾选凭证一键转退货通知单。"
            />
          ) : null
        }
        rowActions={row => {
          if (isSupplier) {
            const canOp = row.status === '待确认';
            return [
              { label: '查看', onClick: () => setPageView({ mode: 'view', id: row.id }) },
              {
                label: '确认',
                disabled: !canOp,
                reason: !canOp ? '仅待确认状态可执行确认' : undefined,
                onClick: () => confirmReturnBySupplier(row),
              },
              {
                label: '拒绝退回',
                disabled: !canOp,
                danger: true,
                reason: !canOp ? '仅待确认状态可拒绝退回' : undefined,
                onClick: () => triggerSupplierReject(row),
              },
            ];
          }
          const isNew = row.status === '新建';
          const canOutbound = row.status === '已确认';
          const canVoid = ['待确认', '已确认'].includes(row.status);
          return [
            { label: '查看', onClick: () => setPageView({ mode: 'view', id: row.id }) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态可编辑' : undefined,
              onClick: () => { setIsDirty(false); setPageView({ mode: 'edit', id: row.id, draft: structuredClone(row) }); },
            },
            {
              label: '出库',
              disabled: !canOutbound,
              reason: !canOutbound ? '仅供应商【已确认】状态的退货单允许执行退货出库' : undefined,
              onClick: () => triggerWarehouseOutbound(row),
            },
            {
              label: '更多',
              items: [
                {
                  label: '发布送确认',
                  disabled: !isNew,
                  onClick: () => {
                    const res = runAction(
                      dispatch,
                      { type: 'SAVE_RETURN_ORDER', data: { ...row, status: '待确认' }, isNew: false, actor },
                      ctx?.notify
                    );
                    if (res.ok) ctx?.notify?.(`退货单 ${row.returnNo} 已发布（状态：待确认）`, 'success');
                  },
                },
                {
                  label: '作废(解冻凭证)',
                  disabled: !canVoid,
                  danger: true,
                  onClick: () => triggerBuyerVoid(row),
                },
                {
                  label: '删除草稿',
                  disabled: !isNew,
                  danger: true,
                  onClick: () =>
                    setConfirmDlg({
                      title: `删除退货草稿 · ${row.returnNo}`,
                      message: `确定删除草稿退货单 ${row.returnNo}？`,
                      tone: 'danger',
                      onConfirm: () => {
                        commit(prev => {
                          prev.returnOrders = prev.returnOrders.filter(x => x.id !== row.id);
                          return prev;
                        });
                        ctx?.notify?.(`退货草稿 ${row.returnNo} 已删除`, 'success');
                      },
                    }),
                },
                { label: '审计日志', onClick: () => setLogDocNo(row.returnNo) },
                { label: '单据联查', onClick: () => ctx?.openDocTrace?.(row.returnNo) },
              ],
            },
          ];
        }}
      />

      <ErpSyncDialog
        open={Boolean(erpModal)}
        onClose={() => setErpModal(null)}
        mode={erpModal?.mode || 'push'}
        title={erpModal?.mode === 'pull' ? '从 SAP ERP 同步 122 退货队列状态' : '推送退货通知单至 SAP ERP'}
        collection="returnOrders"
        prefix="SAP_RET122"
        rows={state.returnOrders}
        initialSelectedIds={erpModal?.selectedIds || []}
        actor={actor}
        notify={ctx?.notify}
        onDone={() => erpModal?.clearSelection?.()}
      />
      <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
      <QqtAuditLogModal open={Boolean(logDocNo)} onClose={() => setLogDocNo(null)} docNo={logDocNo} logs={getDocLogs(state, logDocNo)} />
    </>
  );
}
