import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2, FileSpreadsheet, GitBranch, History, Lock, Plus,
  Send, Split, Trash2, Truck, Upload, XCircle,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtEmpty } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { PickerModal } from '../../components/Modals';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  getActor, nextDocNo, NOW_STR, resolveSupplier, selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';
import { getDocLogs, runAction, SupplierSwitchBanner } from './LogisticsModals';

function lookupPoLinePrice(purchaseOrders, poNo, poLineNo, materialCode) {
  const po = (purchaseOrders || []).find(p => p.poNo === poNo);
  if (!po) return 0;
  const line = (po.items || []).find(
    it => Number(it.lineNo) === Number(poLineNo) || it.materialCode === materialCode
  );
  return Number(line?.priceGross) || 0;
}

export function DeliveryNoticesPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const isSupplier = ctx?.role === 'supplier';
  const currentSupplier = resolveSupplier(ctx, state.suppliers);
  const supEls = currentSupplier?.elsAccount || '31015852';
  const actor = getActor(ctx);

  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);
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
      ? state.deliveryNotices.filter(r => r.supplierEls === supEls && r.status !== '新建')
      : state.deliveryNotices;
    return base.map(r => {
      const first = r.items?.[0] || {};
      const reqQtySum = (r.items || []).reduce((s, i) => s + (Number(i.reqQty) || 0), 0);
      const remainShipSum = (r.items || []).reduce((s, i) => s + (Number(i.remainShipQty) || 0), 0);
      const replyQtySum = (r.items || []).reduce((s, i) => s + (Number(i.replyQty) || 0), 0);
      return {
        ...r,
        buyerEls: state.tenant?.elsAccount || '31088801',
        lockFlag: r.lockFlag || '未锁定',
        poNoSummary: first.poNo || '—',
        materialCodeSummary: first.materialCode || '—',
        materialNameSummary: first.materialName || '—',
        reqDateSummary: first.reqDate || '—',
        replyDateSummary: first.replyDate || '—',
        reqQtySum,
        remainShipSum,
        replyQtySum,
      };
    });
  }, [state.deliveryNotices, state.tenant, isSupplier, supEls]);

  // viewState: null | { mode: 'view'|'create'|'edit'|'supReply', id?: string, draft?: object }
  const [viewState, setViewState] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.deliveryNotices.find(t => t.id === ctx.docId || t.noticeNo === ctx.docId);
    return hit ? { mode: 'view', id: hit.id } : null;
  });
  const [isDirty, setIsDirty] = useState(false);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.deliveryNotices,
    (t, id) => t.id === id || t.noticeNo === id,
    hit => {
      setIsDirty(false);
      setViewState({ mode: 'view', id: hit.id });
    },
    () => {
      setIsDirty(false);
      setViewState(null);
    }
  );

  const [detailTab, setDetailTab] = useState('basic');
  const [poPickerOpen, setPoPickerOpen] = useState(false);
  const [changeModal, setChangeModal] = useState(null); // { id, noticeNo, isUrgent, lines }
  const [createAsnModal, setCreateAsnModal] = useState(null);
  const [confirmDlg, setConfirmDlg] = useState(null);
  const [logDocNo, setLogDocNo] = useState(null);
  const [importModal, setImportModal] = useState(null); // { rows: [], selectedIdx: [] }
  const importFileRef = useRef(null);

  const openCreateDraft = () => {
    const defAddr = state.deliveryAddresses[0];
    const defSup = state.suppliers[0];
    setDetailTab('basic');
    setIsDirty(false);
    setViewState({
      mode: 'create',
      draft: {
        id: `TZ-${Date.now()}`,
        noticeNo: nextDocNo('TZ', state.deliveryNotices.map(t => t.noticeNo)),
        supplierEls: defSup?.elsAccount || '31015852',
        supplierName: defSup?.name || '深圳纳芯微源半导体有限公司',
        buyerName: state.tenant?.companyName || '深圳强盛科技股份有限公司',
        status: '新建',
        publishStatus: '未发布',
        arrangement: '送货通知',
        isUrgent: '否',
        sourceType: 'SRM手工创建',
        factory: factoryOptions[0],
        storageLocation: defAddr?.orgName || locationOptions[0],
        address: defAddr?.address || '东莞市塘厦镇强盛智能制造产业园A1栋1F恒温IC中心仓',
        inTransitQty: 0,
        receivedQty: 0,
        lockFlag: '未锁定',
        createdDate: NOW_STR(),
        attachments: [],
        items: [],
      },
    });
  };

  const openImportPreview = () => {
    // 从当前已确认采购订单生成可编辑预导入批次，支持本地CSV上传覆盖
    const seedRows = [];
    for (const po of state.purchaseOrders) {
      if (!['已确认', '部分确认'].includes(po.orderStatus) || po.frozenFlag === '已冻结') continue;
      for (const it of po.items || []) {
        const rem = Math.max(0, (Number(it.orderQty) || 0) - (Number(it.receivedQty) || 0));
        if (rem > 0 && seedRows.length < 4) {
          seedRows.push({
            idx: seedRows.length + 1,
            supplierEls: po.supplierEls,
            supplierName: po.supplierName,
            poNo: po.poNo,
            poLineNo: it.lineNo,
            materialCode: it.materialCode,
            materialName: it.materialName,
            spec: it.materialSpec || '',
            unit: it.unit || '颗',
            priceGross: Number(it.priceGross) || 0,
            reqQty: Math.min(rem, 1500),
            reqDate: it.reqDate || TODAY,
            factory: it.factory || factoryOptions[0],
            storageLocation: it.storageLocation || locationOptions[0],
            address: po.deliveryAddress || state.deliveryAddresses[0]?.address || '',
            isUrgent: po.isUrgent || '否',
          });
        }
      }
    }
    setImportModal({
      fileName: '强盛送货通知排程批量导入模板V2.csv',
      rows: seedRows,
      selectedIdx: seedRows.map(r => r.idx),
    });
  };

  const handleImportCsvFile = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const text = String(ev.target?.result || '');
      const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const parsed = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map(c => c.replace(/^"|"$/g, '').trim());
        const [poNo, materialCode, reqQtyStr, reqDate] = cols;
        if (!poNo) continue;
        const po = state.purchaseOrders.find(p => p.poNo === poNo) || state.purchaseOrders[0];
        const pol = po?.items?.find(x => x.materialCode === materialCode) || po?.items?.[0];
        parsed.push({
          idx: parsed.length + 1,
          supplierEls: po?.supplierEls || '31015852',
          supplierName: po?.supplierName || '深圳纳芯微源半导体有限公司',
          poNo: po?.poNo || poNo,
          poLineNo: pol?.lineNo || 1,
          materialCode: pol?.materialCode || materialCode || 'IC-GAN-0650',
          materialName: pol?.materialName || '导入物料',
          spec: pol?.materialSpec || '',
          unit: pol?.unit || '颗',
          priceGross: Number(pol?.priceGross) || 0,
          reqQty: Math.max(1, Number(reqQtyStr) || 500),
          reqDate: reqDate || TODAY,
          factory: pol?.factory || factoryOptions[0],
          storageLocation: pol?.storageLocation || locationOptions[0],
          address: po?.deliveryAddress || state.deliveryAddresses[0]?.address || '',
          isUrgent: '否',
        });
      }
      if (parsed.length) {
        setImportModal({ fileName: file.name, rows: parsed, selectedIdx: parsed.map(r => r.idx) });
        ctx?.notify?.(`已解析文件「${file.name}」共 ${parsed.length} 条排程记录，请核对后确认导入`, 'success');
      } else {
        ctx?.notify?.(`文件「${file.name}」未解析出有效明细行（格式：PO单号,物料编码,需求数量,要求交期）`, 'warn');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const publishNotices = ids => {
    const res = runAction(dispatch, { type: 'PUBLISH_DELIVERY_NOTICE', ids, actor }, ctx?.notify);
    if (res.ok && res.data?.length) {
      ctx?.notify?.(`已整单发布 ${res.data.length} 张送货通知单（${res.data.join('、')}），已推送供应商待确认`, 'success');
    }
  };

  const confirmByBuyer = ids => {
    const res = runAction(dispatch, { type: 'BUYER_DECIDE_DELIVERY_NOTICE', ids, accept: true, actor }, ctx?.notify);
    if (res.ok && res.data?.length) {
      ctx?.notify?.(`已确认 ${res.data.length} 张送货通知单（状态：采购已确认）`, 'success');
    }
  };

  const confirmBySupplier = notices => {
    const locked = notices.find(n => n.lockFlag === '已锁定');
    if (locked) {
      return ctx?.notify?.(`送货通知 ${locked.noticeNo} 已被采购方锁定，禁止确认！`, 'error');
    }
    let okCount = 0;
    for (const tz of notices) {
      const res = runAction(
        dispatch,
        { type: 'SUPPLIER_REPLY_DELIVERY_NOTICE', id: tz.id, mode: 'confirm', actor },
        ctx?.notify
      );
      if (res.ok) okCount += 1;
    }
    if (okCount > 0) {
      ctx?.notify?.(`已确认 ${okCount} 张送货通知单（状态：采购已确认），现可创建 ASN 发货单！`, 'success');
    }
  };

  const openChangeModalForRow = row => {
    const lines = (row.items || []).map(it => {
      const reqQty = Number(it.reqQty) || 0;
      const remainShipQty = Number(it.remainShipQty) || 0;
      const alreadyShipped = Math.max(0, reqQty - remainShipQty);
      return {
        lineNo: it.lineNo,
        poNo: it.poNo,
        materialCode: it.materialCode,
        materialName: it.materialName,
        unit: it.unit || '颗',
        alreadyShipped,
        reqQty,
        reqDate: it.reqDate || TODAY,
      };
    });
    setChangeModal({
      id: row.id,
      noticeNo: row.noticeNo,
      isUrgent: row.isUrgent || '否',
      lines,
    });
  };

  const openAsnDialogForNotices = notices => {
    const locked = notices.find(n => n.lockFlag === '已锁定');
    if (locked) {
      return ctx?.notify?.(`送货通知 ${locked.noticeNo} 已被采购方锁定，暂不可创建发运！`, 'error');
    }
    const valid = notices.filter(
      n =>
        n.status === '采购已确认'
        && n.lockFlag !== '已锁定'
        && (n.items || []).reduce((s, i) => s + (Number(i.remainShipQty) || 0), 0) > 0
    );
    if (!valid.length) {
      return ctx?.notify?.('请勾选【采购已确认】、未锁定且【可发货数量 > 0】的送货通知单！', 'warn');
    }
    const supplierSet = new Set(valid.map(v => v.supplierEls));
    if (supplierSet.size > 1) {
      return ctx?.notify?.('合并创建发货单仅支持同一供应商的送货通知！', 'warn');
    }
    const first = valid[0];
    let seq = 0;
    const lines = valid.flatMap(tz =>
      (tz.items || [])
        .filter(i => (Number(i.remainShipQty) || 0) > 0)
        .map(i => {
          seq += 1;
          const realPrice = Number(i.priceGross) || lookupPoLinePrice(state.purchaseOrders, i.poNo, i.poLineNo, i.materialCode);
          return {
            line_no: seq,
            noticeId: tz.id,
            noticeNo: tz.noticeNo,
            po_no: i.poNo,
            po_line: i.poLineNo || 1,
            material_code: i.materialCode,
            material_name: i.materialName,
            spec: i.spec || '',
            unit: i.unit || '颗',
            req_qty: Number(i.reqQty) || 0,
            remain_qty: Number(i.remainShipQty) || 0,
            ship_qty: Number(i.remainShipQty) || 0,
            received_qty: 0,
            price_gross: realPrice,
            factory: tz.factory || factoryOptions[0],
            storageLocation: tz.storageLocation || locationOptions[0],
            lot_no: `LOT${TODAY.replaceAll('-', '').slice(2)}A${String(seq).padStart(2, '0')}`,
          };
        })
    );
    setCreateAsnModal({
      notices: valid,
      tpl: 'TC_ASN_STD_01 (强盛标准送货单模板)',
      deliveryMode: '物流',
      carrier: '顺丰冷链防静电专配',
      trackingNo: `SF${Date.now().toString().slice(-10)}`,
      planDate: TODAY,
      address: first.address || state.deliveryAddresses[0]?.address || '东莞市塘厦镇强盛智能制造产业园A1栋1F恒温IC中心仓',
      lines,
    });
  };

  // Candidate PO lines for Buyer creating delivery notice
  const candidatePoLines = useMemo(() => {
    const out = [];
    for (const po of state.purchaseOrders) {
      if (po.orderStatus === '新建' || po.frozenFlag === '已冻结') continue;
      for (const it of po.items || []) {
        if (it.deleteFlag === '是' || it.closeFlag === '是') continue;
        const rem = Math.max(0, (Number(it.orderQty) || 0) - (Number(it.receivedQty) || 0));
        if (rem > 0) {
          out.push({
            pickKey: `${po.poNo}-${it.lineNo}`,
            poNo: po.poNo,
            poLineNo: it.lineNo,
            supplierEls: po.supplierEls,
            supplierName: po.supplierName,
            materialCode: it.materialCode,
            materialName: it.materialName,
            spec: it.materialSpec,
            unit: it.unit,
            priceGross: Number(it.priceGross) || 0,
            remainQty: rem,
            reqDate: it.reqDate,
            arrangement: it.deliveryArrangement,
          });
        }
      }
    }
    return out;
  }, [state.purchaseOrders]);

  // Detail / Create / Edit / Supplier Split-Reply View
  const renderDetailView = () => {
    if (!viewState) return null;
    const liveRow = viewState.id ? state.deliveryNotices.find(t => t.id === viewState.id) : null;
    const doc = viewState.draft || liveRow;
    if (!doc) {
      return null;
    }
    const editableHeader = viewState.mode === 'create' || viewState.mode === 'edit';
    const isSupReply = viewState.mode === 'supReply';
    const isLocked = doc.lockFlag === '已锁定';

    const updateDraft = patch => {
      setIsDirty(true);
      setViewState(prev => ({
        ...prev,
        draft: { ...(prev.draft || structuredClone(doc)), ...patch },
      }));
    };

    const saveNotice = andPublish => {
      const data = structuredClone(viewState.draft || doc);
      if (!data.items?.length) {
        ctx?.notify?.('请至少添加 1 条送货通知明细行！', 'warn');
        setDetailTab('lines');
        return;
      }
      const res = runAction(
        dispatch,
        { type: 'SAVE_DELIVERY_NOTICE', data, isNew: viewState.mode === 'create', actor },
        ctx?.notify
      );
      if (!res.ok) return;
      const saved = res.data;
      if (andPublish && saved?.id) {
        const pub = runAction(dispatch, { type: 'PUBLISH_DELIVERY_NOTICE', ids: [saved.id], actor }, ctx?.notify);
        if (!pub.ok) return;
        ctx?.notify?.(`送货通知单 ${saved.noticeNo} 已整单发布！`, 'success');
      } else {
        ctx?.notify?.(`送货通知单 ${saved?.noticeNo || data.noticeNo} 已保存草稿`, 'success');
      }
      setIsDirty(false);
      setViewState({ mode: 'view', id: saved?.id || data.id });
    };

    const submitSupSplitReply = asSplit => {
      if (isLocked) {
        return ctx?.notify?.(`送货通知 ${doc.noticeNo} 已被采购方锁定，禁止提交回复！`, 'error');
      }
      const data = structuredClone(viewState.draft || doc);
      const totalReq = (liveRow?.items || data.items).reduce((s, i) => s + (Number(i.origReqQty ?? i.reqQty) || 0), 0);
      const totalReply = (data.items || []).reduce((s, i) => s + (Number(i.replyQty) || 0), 0);
      if (totalReply <= 0) {
        ctx?.notify?.('请填写有效的回复数量与回复交期！', 'warn');
        return;
      }
      if (asSplit && totalReply !== totalReq) {
        ctx?.notify?.(`拆行回复合计数量(${totalReply})须等于原需求总量(${totalReq})！`, 'warn');
        return;
      }
      const normalizedItems = data.items.map((it, idx) => ({
        ...it,
        lineNo: idx + 1,
        reqQty: Number(it.replyQty) || Number(it.reqQty) || 0,
        remainShipQty: Number(it.replyQty) || Number(it.remainShipQty) || 0,
        replyDate: it.replyDate || it.reqDate || TODAY,
        replyQty: Number(it.replyQty) || Number(it.reqQty) || 0,
      }));
      const res = runAction(
        dispatch,
        {
          type: 'SUPPLIER_REPLY_DELIVERY_NOTICE',
          id: doc.id,
          mode: asSplit ? 'split' : 'confirm',
          items: normalizedItems,
          actor,
        },
        ctx?.notify
      );
      if (res.ok) {
        ctx?.notify?.(
          asSplit
            ? `已提交分批拆行交期回复（共 ${normalizedItems.length} 行），等待采购确认！`
            : `送货通知单 ${doc.noticeNo} 已确认通过（状态：采购已确认）！`,
          'success'
        );
        setIsDirty(false);
        setViewState({ mode: 'view', id: doc.id });
      }
    };

    const activeAsnCount = state.deliveryNotes.filter(
      d => (d.noticeNo === doc.noticeNo || (d.items || []).some(i => i.noticeId === doc.id)) && d.status !== '已作废'
    ).length;

    const topActions = [];
    if (editableHeader) {
      topActions.push({ label: '保存草稿', tone: 'default', onClick: () => saveNotice(false) });
      topActions.push({ label: '保存并整单发布', tone: 'primary', icon: Send, onClick: () => saveNotice(true) });
    } else if (isSupReply) {
      topActions.push({ label: '提交拆行分批回复', tone: 'primary', icon: Split, onClick: () => submitSupSplitReply(true) });
      topActions.push({ label: '按原期直接确认', tone: 'default', icon: CheckCircle2, onClick: () => submitSupSplitReply(false) });
    } else {
      if (!isSupplier && doc.status === '新建') {
        topActions.push({ label: '编辑', tone: 'default', onClick: () => { setIsDirty(false); setViewState({ mode: 'edit', id: doc.id, draft: structuredClone(doc) }); } });
        topActions.push({ label: '整单发布', tone: 'primary', icon: Send, onClick: () => publishNotices([doc.id]) });
      }
      if (!isSupplier && ['待供应商确认', '供应商已确认', '待采购确认'].includes(doc.status)) {
        topActions.push({ label: '确认供方回复', tone: 'primary', icon: CheckCircle2, onClick: () => confirmByBuyer([doc.id]) });
      }
      if (!isSupplier && ['待供应商确认', '待采购确认'].includes(doc.status)) {
        topActions.push({
          label: '拒绝回复',
          tone: 'default',
          icon: XCircle,
          onClick: () =>
            setConfirmDlg({
              title: `拒绝送货通知回复 · ${doc.noticeNo}`,
              message: `确定拒绝送货通知 ${doc.noticeNo} 的当前交期/回复？`,
              description: '拒绝后单据状态将变更为「采购已拒绝」并记录审计日志。',
              tone: 'danger',
              requireReason: true,
              reasonLabel: '拒绝原因',
              reasonPlaceholder: '请填写具体交期或数量驳回原因...',
              onConfirm: reason => {
                const res = runAction(
                  dispatch,
                  { type: 'BUYER_DECIDE_DELIVERY_NOTICE', ids: [doc.id], accept: false, reason, actor },
                  ctx?.notify
                );
                if (res.ok) ctx?.notify?.(`送货通知 ${doc.noticeNo} 已拒绝`, 'warn');
              },
            }),
        });
      }
      if (!isSupplier && doc.publishStatus === '已发布' && !['已关闭', '已作废'].includes(doc.status)) {
        topActions.push({ label: '变更通知', tone: 'default', onClick: () => openChangeModalForRow(doc) });
        topActions.push({
          label: isLocked ? '解锁通知' : '锁定通知',
          tone: 'default',
          icon: Lock,
          onClick: () => {
            const res = runAction(dispatch, { type: 'LOCK_DELIVERY_NOTICE', ids: [doc.id], lock: !isLocked, actor }, ctx?.notify);
            if (res.ok) ctx?.notify?.(`送货通知 ${doc.noticeNo} 已${isLocked ? '解锁' : '锁定'}`, 'success');
          },
        });
      }
      if (isSupplier && ['待供应商确认', '待确认'].includes(doc.status)) {
        topActions.push({
          label: '确认接单',
          tone: 'primary',
          icon: CheckCircle2,
          disabled: isLocked,
          onClick: () => confirmBySupplier([doc]),
        });
        topActions.push({
          label: '拆行交期回复',
          tone: 'default',
          icon: Split,
          disabled: isLocked,
          onClick: () => {
            const cloned = structuredClone(doc);
            cloned.items = cloned.items.map(i => ({ ...i, origReqQty: i.reqQty, replyQty: i.replyQty || i.reqQty, replyDate: i.replyDate || i.reqDate }));
            setDetailTab('lines');
            setIsDirty(false);
            setViewState({ mode: 'supReply', id: doc.id, draft: cloned });
          },
        });
        topActions.push({
          label: '拒绝通知',
          tone: 'default',
          icon: XCircle,
          disabled: isLocked,
          onClick: () =>
            setConfirmDlg({
              title: `拒绝送货通知 · ${doc.noticeNo}`,
              message: `确定拒绝执行送货通知 ${doc.noticeNo}？`,
              description: '请填写具体产能或物料异常原因，系统将推送消息通知采购方协商。',
              tone: 'danger',
              requireReason: true,
              reasonLabel: '拒绝原因',
              onConfirm: reason => {
                const res = runAction(
                  dispatch,
                  { type: 'SUPPLIER_REPLY_DELIVERY_NOTICE', id: doc.id, mode: 'reject', reason, actor },
                  ctx?.notify
                );
                if (res.ok) ctx?.notify?.(`送货通知 ${doc.noticeNo} 已拒绝并反馈采购方`, 'warn');
              },
            }),
        });
      }
      if (isSupplier && doc.status === '采购已确认' && (doc.items || []).some(i => Number(i.remainShipQty) > 0)) {
        topActions.push({
          label: '创建发货单(ASN)',
          tone: 'primary',
          icon: Truck,
          disabled: isLocked,
          onClick: () => openAsnDialogForNotices([doc]),
        });
      }
      topActions.push({ label: '审计日志', tone: 'default', icon: History, onClick: () => setLogDocNo(doc.noticeNo) });
      topActions.push({ label: '单据联查', tone: 'default', icon: GitBranch, onClick: () => ctx?.openDocTrace?.(doc.noticeNo) });
    }

    const lineColumns = [
      {
        key: 'poNo',
        title: '采购订单号',
        width: 146,
        render: v =>
          v ? (
            <button
              type="button"
              className="qqt-link font-mono"
              onClick={() => ctx?.navigate?.('purchaseOrders', v)}
            >
              {v}
            </button>
          ) : '—',
      },
      { key: 'poLineNo', title: '订单行号', width: 76, align: 'center' },
      { key: 'materialCode', title: '物料编码', width: 132, render: v => <span className="font-mono">{v}</span> },
      { key: 'materialName', title: '物料描述', width: 185 },
      { key: 'spec', title: '物料规格', width: 150 },
      { key: 'unit', title: '单位', width: 64, align: 'center' },
      { key: 'priceGross', title: '含税单价(¥)', width: 102, type: 'number', precision: 4 },
      {
        key: 'reqQty',
        title: '需求数量',
        width: 108,
        type: 'number',
        editable: editableHeader,
        required: editableHeader,
        min: 1,
        summary: 'sum',
      },
      {
        key: 'remainShipQty',
        title: '可发货数量',
        width: 108,
        type: 'number',
        summary: 'sum',
        render: v => <span className="font-semibold text-[#0958d9]">{Number(v || 0).toLocaleString()}</span>,
      },
      {
        key: 'reqDate',
        title: '要求交期',
        width: 132,
        editable: editableHeader,
        editType: 'date',
      },
      {
        key: 'replyDate',
        title: '回复日期',
        width: 132,
        editable: isSupReply,
        editType: 'date',
      },
      {
        key: 'replyQty',
        title: '回复数量',
        width: 108,
        type: 'number',
        editable: isSupReply,
        min: 1,
        summary: 'sum',
      },
      { key: 'respParty', title: '责任方', width: 92 },
    ];

    if (isSupReply) {
      lineColumns.push({
        key: '_splitAction',
        title: '拆批操作',
        width: 112,
        align: 'center',
        render: (_v, row, idx) => (
          <div className="qqt-row-actions">
            <button
              type="button"
              className="qqt-link"
              onClick={() => {
                const curQty = Number(row.replyQty ?? row.reqQty) || 0;
                const half = Math.max(1, Math.floor(curQty / 2));
                const rest = Math.max(1, curQty - half);
                const nextItems = [...(doc.items || [])];
                nextItems[idx] = { ...row, replyQty: half };
                nextItems.splice(idx + 1, 0, {
                  ...row,
                  lineNo: nextItems.length + 1,
                  origReqQty: 0,
                  isSplitChild: true,
                  replyQty: rest,
                  replyDate: '2026-12-20',
                });
                updateDraft({ items: nextItems });
              }}
            >
              拆分
            </button>
            {row.isSplitChild && (
              <button
                type="button"
                className="qqt-link !text-[#ff4d4f]"
                onClick={() => updateDraft({ items: doc.items.filter((_, i) => i !== idx) })}
              >
                删行
              </button>
            )}
          </div>
        ),
      });
    }

    return (
      <>
        <QqtDetailShell
          title={editableHeader ? (viewState.mode === 'create' ? '新建订单送货通知单' : `编辑送货通知单 · ${doc.noticeNo}`) : `送货通知单详情 · ${doc.noticeNo}`}
          subtitle={`发布：${doc.publishStatus} · 锁定：${doc.lockFlag || '未锁定'}`}
          status={doc.status}
          copyValue={doc.noticeNo}
          dirty={isDirty}
          onDirtyChange={ctx?.setDirty}
          onBack={clearRouteDoc}
          actions={topActions}
        >
          {isLocked && (
            <div className="px-4 py-2 bg-[#fff2f0] border-b border-[#ffccc7] text-[12.5px] text-[#cf1322] flex items-center gap-2">
              <Lock size={14} className="shrink-0" />
              <span>
                <strong>锁定提示：</strong>该送货通知单当前处于【已锁定】状态，供应商端「确认 / 拆行回复 / 拒绝 / 创建发运」操作已被系统禁用，请联系采购方解锁后再操作。
              </span>
            </div>
          )}

          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'basic', label: '基础信息' },
              { key: 'lines', label: '通知单行信息', badge: doc.items?.length || 0 },
              { key: 'files', label: '附件', badge: doc.attachments?.length || 0 },
            ]}
          />
          <div className="p-4">
            {detailTab === 'basic' && (
              <QqtFormGrid
                editable={editableHeader}
                values={{ ...doc, activeAsnCount }}
                onElsClick={ctx?.onElsClick}
                onChange={(k, v) => {
                  if (k === 'supplierEls') {
                    const s = state.suppliers.find(x => x.elsAccount === v);
                    updateDraft({ supplierEls: v, supplierName: s?.name || '' });
                  } else if (k === 'storageLocation') {
                    const ad = state.deliveryAddresses.find(a => a.orgName === v);
                    updateDraft({ storageLocation: v, address: ad?.address || doc.address });
                  } else {
                    updateDraft({ [k]: v });
                  }
                }}
                fields={[
                  { key: 'noticeNo', label: '通知单号', readOnly: true },
                  {
                    key: 'supplierEls', label: '对方ELS账号', required: true, isEls: true,
                    type: 'select', options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                  },
                  { key: 'supplierName', label: '供应商名称', readOnly: true },
                  { key: 'buyerName', label: '采购方名称', readOnly: true },
                  { key: 'status', label: '单据状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'publishStatus', label: '发布状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'lockFlag', label: '锁定状态', readOnly: true, render: v => <QqtStatusBadge value={v || '未锁定'} /> },
                  { key: 'isUrgent', label: '是否紧急', type: 'select', options: ['否', '是'] },
                  { key: 'factory', label: '工厂', required: true, type: 'select', options: factoryOptions },
                  { key: 'storageLocation', label: '库存地点', required: true, type: 'select', options: locationOptions },
                  { key: 'address', label: '收货地址(自动匹配仓库)', span: 2, required: true },
                  { key: 'activeAsnCount', label: '有效关联ASN数量', readOnly: true },
                  ...(doc.rejectReason ? [{ key: 'rejectReason', label: '供方拒绝原因', readOnly: true, span: 2 }] : []),
                  ...(doc.buyerNote ? [{ key: 'buyerNote', label: '采购批复说明', readOnly: true, span: 2 }] : []),
                ]}
              />
            )}

            {detailTab === 'lines' && (
              <QqtEditableLineTable
                title={
                  isSupReply
                    ? '拆行分批交期回复（合计回复数量须等于原需求总量）'
                    : '送货通知单行明细（点击蓝色采购订单号可穿透直达订单详情）'
                }
                columns={lineColumns}
                rows={doc.items || []}
                rowKey={(r, i) => `${r.poNo || 'L'}-${r.lineNo || i}-${i}`}
                editable={editableHeader || isSupReply}
                showSummary
                onChangeRow={(idx, key, val) => {
                  const nextItems = (doc.items || []).map((x, i) => {
                    if (i !== idx) return x;
                    if (key === 'reqQty') {
                      const q = Number(val) || 0;
                      return { ...x, reqQty: q, remainShipQty: q };
                    }
                    return { ...x, [key]: val };
                  });
                  updateDraft({ items: nextItems });
                }}
                onDeleteRow={editableHeader ? (_r, idx) => updateDraft({ items: doc.items.filter((_, i) => i !== idx) }) : undefined}
                extraToolbar={
                  editableHeader ? (
                    <QqtButton tone="primary" icon={Plus} onClick={() => setPoPickerOpen(true)}>
                      从采购订单选行
                    </QqtButton>
                  ) : null
                }
                emptyText="暂无通知单行，请点击右上角「从采购订单选行」"
              />
            )}

            {detailTab === 'files' && (
              <QqtAttachmentPanel
                files={doc.attachments || []}
                editable={!isLocked}
                docNo={doc.noticeNo}
                bizType="送货通知"
                defaultFileType="送货排程附件"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => {
                  const nextFiles = [...(doc.attachments || []), entry];
                  if (editableHeader || isSupReply) {
                    updateDraft({ attachments: nextFiles });
                  } else {
                    runAction(dispatch, { type: 'SAVE_DELIVERY_NOTICE', data: { ...doc, attachments: nextFiles }, isNew: false, actor }, ctx?.notify);
                  }
                }}
                onDelete={(_raw, idx) => {
                  const nextFiles = (doc.attachments || []).filter((_, i) => i !== idx);
                  if (editableHeader || isSupReply) {
                    updateDraft({ attachments: nextFiles });
                  } else {
                    runAction(dispatch, { type: 'SAVE_DELIVERY_NOTICE', data: { ...doc, attachments: nextFiles }, isNew: false, actor }, ctx?.notify);
                  }
                  ctx?.notify?.('附件已删除', 'success');
                }}
              />
            )}
          </div>
        </QqtDetailShell>

        {poPickerOpen && (
          <PickerModal
            open={poPickerOpen}
            title="选择已发布采购订单明细行"
            rowKey="pickKey"
            columns={[
              { key: 'poNo', title: '订单号', width: 148 },
              { key: 'poLineNo', title: '行号', width: 66 },
              { key: 'supplierName', title: '供应商名称', width: 205 },
              { key: 'materialCode', title: '物料编码', width: 130 },
              { key: 'materialName', title: '物料名称', width: 185 },
              { key: 'priceGross', title: '含税单价', width: 92, type: 'number', precision: 4 },
              { key: 'remainQty', title: '未收数量', width: 96, type: 'number' },
              { key: 'reqDate', title: '要求交期', width: 112 },
            ]}
            rows={candidatePoLines}
            onClose={() => setPoPickerOpen(false)}
            onConfirm={picked => {
              const first = picked[0];
              const mapped = picked.map((p, idx) => ({
                lineNo: (doc.items?.length || 0) + idx + 1,
                poNo: p.poNo,
                poLineNo: p.poLineNo,
                materialCode: p.materialCode,
                materialName: p.materialName,
                spec: p.spec,
                unit: p.unit,
                priceGross: p.priceGross,
                reqQty: p.remainQty,
                remainShipQty: p.remainQty,
                reqDate: p.reqDate,
                replyDate: '',
                replyQty: 0,
                respParty: '',
              }));
              updateDraft({
                supplierEls: first?.supplierEls || doc.supplierEls,
                supplierName: first?.supplierName || doc.supplierName,
                items: [...(doc.items || []), ...mapped],
              });
            }}
          />
        )}
      </>
    );
  };

  const buyerColumns = [
    { key: 'noticeNo', title: '通知单号', width: 148, onClick: r => setViewState({ mode: 'view', id: r.id }) },
    { key: 'supplierEls', title: '供应商ELS账号', width: 118, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 195 },
    { key: 'status', title: '单据状态', width: 112, render: v => <QqtStatusBadge value={v} /> },
    { key: 'publishStatus', title: '发布状态', width: 98, render: v => <QqtStatusBadge value={v} /> },
    { key: 'lockFlag', title: '锁定状态', width: 92, render: v => <QqtStatusBadge value={v} /> },
    { key: 'isUrgent', title: '是否紧急', width: 82, align: 'center', render: v => (v === '是' ? <span className="text-[#cf1322] font-semibold">是</span> : '否') },
    { key: 'inTransitQty', title: '在途数量', width: 96, type: 'number' },
    { key: 'receivedQty', title: '收货数量', width: 96, type: 'number' },
    { key: 'factory', title: '工厂', width: 175 },
    { key: 'storageLocation', title: '库存地点', width: 185 },
    { key: 'arrangement', title: '送货安排', width: 96 },
    { key: 'sourceType', title: '来源类型', width: 115 },
    { key: 'buyerName', title: '采购方名称', width: 185 },
    { key: 'createdDate', title: '创建时间', width: 158 },
  ];

  const supplierColumns = [
    { key: 'noticeNo', title: '通知单号', width: 148, onClick: r => setViewState({ mode: 'view', id: r.id }) },
    { key: 'status', title: '单据状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
    { key: 'lockFlag', title: '锁定状态', width: 90, render: v => <QqtStatusBadge value={v} /> },
    {
      key: 'poNoSummary',
      title: '采购订单号',
      width: 146,
      render: v =>
        v && v !== '—' ? (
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
    { key: 'materialCodeSummary', title: '物料编码', width: 132 },
    { key: 'materialNameSummary', title: '物料描述', width: 185 },
    { key: 'reqQtySum', title: '需求数量', width: 96, type: 'number' },
    { key: 'remainShipSum', title: '可发货数量', width: 102, type: 'number' },
    { key: 'reqDateSummary', title: '要求交期', width: 108 },
    { key: 'replyQtySum', title: '回复数量', width: 96, type: 'number' },
    { key: 'replyDateSummary', title: '回复日期', width: 108 },
    { key: 'isUrgent', title: '是否紧急', width: 82, align: 'center' },
    { key: 'buyerEls', title: '采购方ELS号', width: 112 },
    { key: 'buyerName', title: '采购方名称', width: 185 },
  ];

  const statusTabs = isSupplier
    ? [
        { key: 'ALL', label: '全部' },
        { key: '待确认', label: '待确认', match: r => r.status === '待供应商确认' || r.status === '待确认' },
        { key: '待采购确认', label: '待采购确认', match: r => ['待采购确认', '供应商已确认'].includes(r.status) },
        { key: '采购已确认', label: '采购已确认' },
        { key: '已拒绝', label: '已拒绝', match: r => ['供应商拒绝', '供应商已拒绝', '采购已拒绝'].includes(r.status) },
        { key: '已关闭', label: '已关闭' },
        { key: '已作废', label: '已作废' },
      ]
    : [
        { key: 'ALL', label: '全部' },
        { key: '新建', label: '新建' },
        { key: '待供应商确认', label: '待供应商确认' },
        { key: '待采购确认', label: '待采购确认', match: r => ['待采购确认', '供应商已确认'].includes(r.status) },
        { key: '已确认', label: '采购已确认', match: r => ['采购已确认', '已确认'].includes(r.status) },
        { key: '已拒绝', label: '已拒绝', match: r => ['供应商拒绝', '供应商已拒绝', '采购已拒绝'].includes(r.status) },
        { key: '已关闭', label: '已关闭' },
        { key: '已作废', label: '已作废' },
      ];

  return (
    <>
      {viewState ? renderDetailView() : (
        <StandardListPage
          tableCode={isSupplier ? 'SupDeliveryNoticeList' : 'PurchaseDeliveryNoticeByOrderList'}
          caption={isSupplier ? '供方送货通知单' : '订单送货通知'}
        rows={visibleRows}
        statusField="status"
        statusTabs={statusTabs}
        queryFields={[
          {
            key: 'kw',
            label: '关键字',
            placeholder: isSupplier ? '请输入通知单号/订单号/物料名称...' : '请输入通知单号/供应商账号/供应商...',
          },
          { key: 'lockFlag', label: '锁定状态', type: 'select', options: ['未锁定', '已锁定'] },
        ]}
        includeColumnBtn
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => {
          if (isSupplier) {
            return [
              {
                label: '确认',
                tone: 'primary',
                icon: CheckCircle2,
                onClick: () => {
                  const targets = selectedRows.filter(r => ['待供应商确认', '待确认'].includes(r.status));
                  if (!targets.length) {
                    return ctx?.notify?.('请勾选【待确认/待供应商确认】状态的通知单！', 'warn');
                  }
                  if (targets.some(t => t.lockFlag === '已锁定')) {
                    return ctx?.notify?.('所选通知单包含【已锁定】单据，禁止执行确认！', 'error');
                  }
                  confirmBySupplier(targets);
                  clearSelection();
                },
              },
              {
                label: '拆行回复',
                icon: Split,
                onClick: () => {
                  const target = selectedRows.find(r => ['待供应商确认', '待确认'].includes(r.status));
                  if (!target) {
                    return ctx?.notify?.('请勾选 1 张【待确认/待供应商确认】通知单执行拆行回复！', 'warn');
                  }
                  if (target.lockFlag === '已锁定') {
                    return ctx?.notify?.(`送货通知 ${target.noticeNo} 已被采购锁定，禁止拆行回复！`, 'error');
                  }
                  const cloned = structuredClone(target);
                  cloned.items = cloned.items.map(i => ({ ...i, origReqQty: i.reqQty, replyQty: i.replyQty || i.reqQty, replyDate: i.replyDate || i.reqDate }));
                  setDetailTab('lines');
                  setIsDirty(false);
                  setViewState({ mode: 'supReply', id: target.id, draft: cloned });
                },
              },
              {
                label: '创建发货单',
                icon: Truck,
                onClick: () => openAsnDialogForNotices(selectedRows),
              },
            ];
          }
          return [
            { label: '+ 新增', tone: 'primary', onClick: openCreateDraft },
            {
              label: '+ 确认',
              onClick: () => {
                const valid = selectedRows.filter(r => ['待供应商确认', '待采购确认', '供应商已确认'].includes(r.status));
                if (!valid.length) return ctx?.notify?.('请勾选已发布的待确认送货通知单', 'warn');
                confirmByBuyer(valid.map(v => v.id));
                clearSelection();
              },
            },
            {
              label: '+ 拒绝',
              onClick: () => {
                const valid = selectedRows.filter(r => ['待采购确认', '待供应商确认'].includes(r.status));
                if (!valid.length) {
                  return ctx?.notify?.('仅【待采购确认 / 待供应商确认】状态的通知单支持拒绝！', 'warn');
                }
                setConfirmDlg({
                  title: `批量拒绝送货通知（共 ${valid.length} 张）`,
                  message: `确定拒绝所选通知单（${valid.map(v => v.noticeNo).join('、')}）？`,
                  description: '拒绝后单据状态更新为「采购已拒绝」，原因将记入审计日志。',
                  tone: 'danger',
                  requireReason: true,
                  reasonLabel: '拒绝原因',
                  reasonPlaceholder: '请填写驳回交期或数量的原因...',
                  onConfirm: reason => {
                    const res = runAction(
                      dispatch,
                      { type: 'BUYER_DECIDE_DELIVERY_NOTICE', ids: valid.map(v => v.id), accept: false, reason, actor },
                      ctx?.notify
                    );
                    if (res.ok) {
                      clearSelection();
                      ctx?.notify?.(`已拒绝 ${valid.length} 张送货通知单`, 'warn');
                    }
                  },
                });
              },
            },
            {
              label: '+ 变更',
              onClick: () => {
                if (selectedRows.length !== 1) return ctx?.notify?.('请勾选 1 张送货通知单执行变更', 'warn');
                openChangeModalForRow(selectedRows[0]);
              },
            },
            {
              label: '+ 锁定/解锁',
              icon: Lock,
              onClick: () => {
                if (!selectedRows.length) return ctx?.notify?.('请先勾选需要锁定或解锁的通知单', 'warn');
                const lockTargets = selectedRows.filter(r => r.lockFlag !== '已锁定').map(r => r.id);
                const unlockTargets = selectedRows.filter(r => r.lockFlag === '已锁定').map(r => r.id);
                if (lockTargets.length) {
                  runAction(dispatch, { type: 'LOCK_DELIVERY_NOTICE', ids: lockTargets, lock: true, actor }, ctx?.notify);
                }
                if (unlockTargets.length) {
                  runAction(dispatch, { type: 'LOCK_DELIVERY_NOTICE', ids: unlockTargets, lock: false, actor }, ctx?.notify);
                }
                clearSelection();
                ctx?.notify?.(
                  `已切换锁定状态（锁定 ${lockTargets.length} 张，解锁 ${unlockTargets.length} 张）`,
                  'success'
                );
              },
            },
            {
              label: '批量删除',
              icon: Trash2,
              onClick: () => {
                const drafts = selectedRows.filter(r => r.status === '新建');
                if (!drafts.length) return ctx?.notify?.('仅【新建】且未发运的通知单允许批量删除！', 'warn');
                setConfirmDlg({
                  title: '删除送货通知草稿',
                  message: `确定删除所选 ${drafts.length} 张新建草稿通知单？`,
                  description: `涉及单号：${drafts.map(d => d.noticeNo).join('、')}`,
                  tone: 'danger',
                  onConfirm: () => {
                    const res = runAction(dispatch, { type: 'DELETE_DELIVERY_NOTICE', ids: drafts.map(d => d.id), actor }, ctx?.notify);
                    if (res.ok) {
                      clearSelection();
                      ctx?.notify?.(`已删除 ${drafts.length} 张新建送货通知草稿`, 'success');
                    }
                  },
                });
              },
            },
            { label: '导入', icon: Upload, onClick: openImportPreview },
            {
              label: '⋮ 更多',
              dropdownItems: [
                {
                  label: '批量整单发布',
                  onClick: () => {
                    const drafts = selectedRows.filter(r => r.status === '新建');
                    if (!drafts.length) return ctx?.notify?.('请勾选【新建】状态的通知单', 'warn');
                    publishNotices(drafts.map(d => d.id));
                    clearSelection();
                  },
                },
                { label: '导出Excel', onClick: () => exportCsv('订单送货通知清单') },
              ],
            },
          ];
        }}
        columns={isSupplier ? supplierColumns : buyerColumns}
        actionWidth={isSupplier ? 228 : 215}
        onElsClick={ctx?.onElsClick}
        extraBanner={
          isSupplier && visibleRows.length === 0 ? (
            <SupplierSwitchBanner currentSupplier={currentSupplier} targetHint="提示：可切换至「31015852_深圳纳芯微源半导体」体验送货通知确认与一键创建ASN发货单。" />
          ) : null
        }
        rowActions={row => {
          const locked = row.lockFlag === '已锁定';
          if (isSupplier) {
            const canConfirm = !locked && ['待供应商确认', '待确认'].includes(row.status);
            const canShip = !locked && row.status === '采购已确认' && row.remainShipSum > 0;
            return [
              { label: '查看', onClick: () => setViewState({ mode: 'view', id: row.id }) },
              {
                label: '确认',
                disabled: !canConfirm,
                reason: locked ? '采购方已锁定该送货通知，禁止确认' : !canConfirm ? '仅待确认状态可用' : undefined,
                onClick: () => confirmBySupplier([row]),
              },
              {
                label: '拆行回复',
                disabled: !canConfirm,
                reason: locked ? '采购方已锁定该送货通知，禁止拆行回复' : !canConfirm ? '仅待确认状态可用' : undefined,
                onClick: () => {
                  const cloned = structuredClone(row);
                  cloned.items = cloned.items.map(i => ({ ...i, origReqQty: i.reqQty, replyQty: i.replyQty || i.reqQty, replyDate: i.replyDate || i.reqDate }));
                  setDetailTab('lines');
                  setIsDirty(false);
                  setViewState({ mode: 'supReply', id: row.id, draft: cloned });
                },
              },
              {
                label: '发运',
                disabled: !canShip,
                reason: locked ? '采购方已锁定该送货通知，禁止创建发运' : !canShip ? '需采购已确认且可发货数>0' : undefined,
                onClick: () => openAsnDialogForNotices([row]),
              },
            ];
          }
          const isNew = row.status === '新建';
          const canClose = row.publishStatus !== '未发布' && (row.inTransitQty || 0) === 0 && !['已关闭', '已作废'].includes(row.status);
          const canVoid = canClose && (row.receivedQty || 0) === 0;
          return [
            { label: '查看', onClick: () => setViewState({ mode: 'view', id: row.id }) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态可编辑' : undefined,
              onClick: () => { setIsDirty(false); setViewState({ mode: 'edit', id: row.id, draft: structuredClone(row) }); },
            },
            {
              label: '整单发布',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态可整单发布' : undefined,
              onClick: () => publishNotices([row.id]),
            },
            {
              label: '更多',
              items: [
                {
                  label: '确认供方回复',
                  disabled: !['待供应商确认', '供应商已确认', '待采购确认'].includes(row.status),
                  onClick: () => confirmByBuyer([row.id]),
                },
                { label: '变更明细', disabled: ['已关闭', '已作废'].includes(row.status), onClick: () => openChangeModalForRow(row) },
                {
                  label: locked ? '解锁通知' : '锁定通知',
                  onClick: () => {
                    const res = runAction(dispatch, { type: 'LOCK_DELIVERY_NOTICE', ids: [row.id], lock: !locked, actor }, ctx?.notify);
                    if (res.ok) ctx?.notify?.(`送货通知 ${row.noticeNo} 已${locked ? '解锁' : '锁定'}`, 'success');
                  },
                },
                { label: '审计日志', onClick: () => setLogDocNo(row.noticeNo) },
                { label: '单据联查', onClick: () => ctx?.openDocTrace?.(row.noticeNo) },
                {
                  label: '关闭',
                  disabled: !canClose,
                  onClick: () => {
                    commit(prev => {
                      const t = prev.deliveryNotices.find(x => x.id === row.id);
                      if (t) t.status = '已关闭';
                      return prev;
                    });
                    ctx?.notify?.(`通知单 ${row.noticeNo} 已关闭`, 'success');
                  },
                },
                {
                  label: '作废',
                  disabled: !canVoid,
                  danger: true,
                  onClick: () =>
                    setConfirmDlg({
                      title: `作废送货通知 · ${row.noticeNo}`,
                      message: `确定作废送货通知 ${row.noticeNo}？`,
                      tone: 'danger',
                      onConfirm: () => {
                        commit(prev => {
                          const t = prev.deliveryNotices.find(x => x.id === row.id);
                          if (t) t.status = '已作废';
                          return prev;
                        });
                        ctx?.notify?.(`通知单 ${row.noticeNo} 已作废`, 'warn');
                      },
                    }),
                },
                {
                  label: '删除',
                  disabled: !isNew,
                  danger: true,
                  onClick: () =>
                    setConfirmDlg({
                      title: `删除草稿 · ${row.noticeNo}`,
                      message: `确定删除草稿送货通知 ${row.noticeNo}？`,
                      tone: 'danger',
                      onConfirm: () => {
                        const res = runAction(dispatch, { type: 'DELETE_DELIVERY_NOTICE', ids: [row.id], actor }, ctx?.notify);
                        if (res.ok) ctx?.notify?.(`草稿 ${row.noticeNo} 已删除`, 'success');
                      },
                    }),
                },
              ],
            },
          ];
        }}
        />
      )}

      {/* 采购端 +变更 全明细行编辑弹窗（dispatch UPDATE_DELIVERY_NOTICE，严守已发运数量） */}
      {changeModal && (
        <QqtDialog
          open={Boolean(changeModal)}
          title={`送货通知单变更 · ${changeModal.noticeNo}`}
          width={860}
          onClose={() => setChangeModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setChangeModal(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  for (const ln of changeModal.lines) {
                    if (Number(ln.reqQty) <= 0 || Number(ln.reqQty) < Number(ln.alreadyShipped)) {
                      return ctx?.notify?.(
                        `行${ln.lineNo} 变更后需求数量(${ln.reqQty})不可小于已发运数量(${ln.alreadyShipped})！`,
                        'error'
                      );
                    }
                  }
                  const res = runAction(
                    dispatch,
                    {
                      type: 'UPDATE_DELIVERY_NOTICE',
                      id: changeModal.id,
                      isUrgent: changeModal.isUrgent,
                      lineUpdates: changeModal.lines.map(l => ({
                        lineNo: l.lineNo,
                        reqQty: Number(l.reqQty),
                        reqDate: l.reqDate,
                      })),
                      actor,
                    },
                    ctx?.notify
                  );
                  if (res.ok) {
                    setChangeModal(null);
                    ctx?.notify?.(`通知单 ${changeModal.noticeNo} 已完成明细变更（已保留已发运数量并重算剩余可发量）`, 'success');
                  }
                }}
              >
                确认变更并重发
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <QqtFormGrid
              editable
              columns={2}
              values={{ noticeNo: changeModal.noticeNo, isUrgent: changeModal.isUrgent }}
              onChange={(k, v) => setChangeModal(old => ({ ...old, [k]: v }))}
              fields={[
                { key: 'noticeNo', label: '通知单号', readOnly: true },
                { key: 'isUrgent', label: '是否加急', type: 'select', options: ['否', '是'] },
                { key: '_tip', label: '变更守卫', readOnly: true, value: '变更后要货数不得小于已发运数' },
              ]}
            />
            <QqtEditableLineTable
              title={`通知单全部明细行（共 ${changeModal.lines.length} 行）`}
              rows={changeModal.lines}
              rowKey="lineNo"
              editable
              onChangeRow={(idx, key, val) => {
                setChangeModal(old => ({
                  ...old,
                  lines: old.lines.map((l, i) => (i === idx ? { ...l, [key]: val } : l)),
                }));
              }}
              columns={[
                { key: 'poNo', title: '采购订单号', width: 140 },
                { key: 'materialCode', title: '物料编码', width: 124 },
                { key: 'materialName', title: '物料描述', width: 170 },
                { key: 'alreadyShipped', title: '已发运数量', width: 96, type: 'number' },
                { key: 'reqQty', title: '变更后要货数量', width: 118, type: 'number', editable: true, required: true, min: 1 },
                {
                  key: '_newRemain',
                  title: '变更后可发余量',
                  width: 112,
                  type: 'number',
                  render: (_v, row) => {
                    const diff = (Number(row.reqQty) || 0) - (Number(row.alreadyShipped) || 0);
                    return <span className={diff < 0 ? 'text-[#cf1322] font-semibold' : 'text-[#0958d9] font-semibold'}>{diff}</span>;
                  },
                },
                { key: 'reqDate', title: '变更后要求交期', width: 132, editable: true, editType: 'date', required: true },
              ]}
            />
          </div>
        </QqtDialog>
      )}

      {/* 采购端 真实批量导入预览确认弹窗（批量写入 SAVE_DELIVERY_NOTICE） */}
      {importModal && (
        <QqtDialog
          open={Boolean(importModal)}
          title="送货通知排程批量导入预览"
          width={920}
          onClose={() => setImportModal(null)}
          footer={
            <div className="w-full flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleImportCsvFile}
                  className="hidden"
                />
                <QqtButton icon={FileSpreadsheet} onClick={() => importFileRef.current?.click()}>
                  选择本地CSV文件
                </QqtButton>
                <span className="text-[12px] text-[#8c8c8c]">当前数据源：{importModal.fileName}</span>
              </div>
              <div className="flex items-center gap-2">
                <QqtButton onClick={() => setImportModal(null)}>取 消</QqtButton>
                <QqtButton
                  tone="primary"
                  icon={Upload}
                  disabled={!importModal.selectedIdx.length}
                  onClick={() => {
                    const picked = importModal.rows.filter(r => importModal.selectedIdx.includes(r.idx));
                    if (!picked.length) return ctx?.notify?.('请至少勾选 1 行导入记录', 'warn');
                    const createdNos = [];
                    for (const row of picked) {
                      const res = runAction(
                        dispatch,
                        {
                          type: 'SAVE_DELIVERY_NOTICE',
                          isNew: true,
                          actor,
                          data: {
                            supplierEls: row.supplierEls,
                            supplierName: row.supplierName,
                            status: '新建',
                            publishStatus: '未发布',
                            arrangement: '送货通知',
                            isUrgent: row.isUrgent || '否',
                            sourceType: 'Excel批量导入',
                            factory: row.factory,
                            storageLocation: row.storageLocation,
                            address: row.address,
                            items: [
                              {
                                lineNo: 1,
                                poNo: row.poNo,
                                poLineNo: row.poLineNo,
                                materialCode: row.materialCode,
                                materialName: row.materialName,
                                spec: row.spec,
                                unit: row.unit,
                                priceGross: row.priceGross,
                                reqQty: Number(row.reqQty) || 0,
                                remainShipQty: Number(row.reqQty) || 0,
                                reqDate: row.reqDate || TODAY,
                                replyDate: '',
                                replyQty: 0,
                                respParty: '',
                              },
                            ],
                          },
                        },
                        ctx?.notify
                      );
                      if (res.ok && res.data?.noticeNo) createdNos.push(res.data.noticeNo);
                    }
                    setImportModal(null);
                    if (createdNos.length) {
                      ctx?.notify?.(`已批量导入并创建 ${createdNos.length} 张送货通知草稿：${createdNos.join('、')}`, 'success');
                    }
                  }}
                >
                  确认批量导入 ({importModal.selectedIdx.length} 条)
                </QqtButton>
              </div>
            </div>
          }
        >
          <div className="space-y-3">
            <div className="px-3 py-2 bg-[#f6ffed] border border-[#b7eb8f] rounded-[2px] text-[12px] text-[#389e0d]">
              校验通过：共 {importModal.rows.length} 行待导入排程。确认后将逐条写入【新建】态送货通知单并记入审计日志，支持勾选核对或上传本地 CSV（列序：PO单号,物料编码,需求数量,要求交期）。
            </div>
            <div className="qqt-table-wrap max-h-[340px]">
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th className="w-10 text-center">
                      <QqtCheckbox
                        label="全选导入行"
                        checked={importModal.rows.length > 0 && importModal.selectedIdx.length === importModal.rows.length}
                        mixed={importModal.selectedIdx.length > 0 && importModal.selectedIdx.length < importModal.rows.length}
                        onChange={checked =>
                          setImportModal(old => ({ ...old, selectedIdx: checked ? old.rows.map(r => r.idx) : [] }))
                        }
                      />
                    </th>
                    <th className="w-12 text-center">行</th>
                    <th>供应商名称</th>
                    <th>关联PO单号</th>
                    <th>物料编码</th>
                    <th>物料名称</th>
                    <th className="text-right is-editable-col">要货数量</th>
                    <th className="is-editable-col">要求交期</th>
                  </tr>
                </thead>
                <tbody>
                  {importModal.rows.map((r, i) => (
                    <tr key={r.idx}>
                      <td className="text-center">
                        <QqtCheckbox
                          label={`选择第${r.idx}行`}
                          checked={importModal.selectedIdx.includes(r.idx)}
                          onChange={checked =>
                            setImportModal(old => ({
                              ...old,
                              selectedIdx: checked ? [...old.selectedIdx, r.idx] : old.selectedIdx.filter(x => x !== r.idx),
                            }))
                          }
                        />
                      </td>
                      <td className="text-center">{r.idx}</td>
                      <td>{r.supplierName}</td>
                      <td className="font-mono text-[var(--qqt-primary)]">{r.poNo}</td>
                      <td className="font-mono">{r.materialCode}</td>
                      <td>{r.materialName}</td>
                      <td className="text-right is-editable-col">
                        <input
                          type="number"
                          min={1}
                          value={r.reqQty}
                          onChange={e => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setImportModal(old => ({
                              ...old,
                              rows: old.rows.map((x, idx) => (idx === i ? { ...x, reqQty: val } : x)),
                            }));
                          }}
                          className="qqt-input w-24 h-7 text-right bg-white"
                        />
                      </td>
                      <td className="is-editable-col">
                        <input
                          type="date"
                          value={r.reqDate}
                          onChange={e => {
                            setImportModal(old => ({
                              ...old,
                              rows: old.rows.map((x, idx) => (idx === i ? { ...x, reqDate: e.target.value } : x)),
                            }));
                          }}
                          className="qqt-input w-34 h-7 bg-white"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {importModal.rows.length === 0 && <QqtEmpty text="暂无可导入的已确认订单排程行" />}
            </div>
          </div>
        </QqtDialog>
      )}

      {/* 供应商端 创建发货单(ASN) 弹窗（支持多通知合单，每行透传真实 noticeId 与 PO 行 priceGross） */}
      {createAsnModal && (
        <QqtDialog
          open={Boolean(createAsnModal)}
          title={`创建ASN送货单（关联 ${createAsnModal.notices.length} 张送货通知）`}
          width={920}
          onClose={() => setCreateAsnModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setCreateAsnModal(null)}>取 消</QqtButton>
              <QqtButton
                tone="primary"
                icon={Truck}
                onClick={() => {
                  const shipLines = createAsnModal.lines.filter(l => Number(l.ship_qty) > 0);
                  if (!shipLines.length) return ctx?.notify?.('本次发货数量必须大于 0！', 'warn');
                  const over = shipLines.find(l => Number(l.ship_qty) > Number(l.remain_qty));
                  if (over) {
                    return ctx?.notify?.(`物料 ${over.material_code} 本次发货数(${over.ship_qty})不能超过可发货数(${over.remain_qty})！`, 'warn');
                  }
                  const firstNotice = createAsnModal.notices[0];
                  const res = runAction(
                    dispatch,
                    {
                      type: 'CREATE_ASN_SHIPMENT',
                      actor,
                      supplierEls: firstNotice.supplierEls,
                      supplierName: firstNotice.supplierName,
                      noticeId: createAsnModal.notices.length === 1 ? firstNotice.id : undefined,
                      noticeNo: createAsnModal.notices.map(n => n.noticeNo).join(','),
                      deliveryMode: createAsnModal.deliveryMode,
                      carrier: createAsnModal.carrier,
                      trackingNo: createAsnModal.trackingNo,
                      planDate: createAsnModal.planDate,
                      address: createAsnModal.address,
                      factory: firstNotice.factory,
                      storageLocation: firstNotice.storageLocation,
                      lines: shipLines.map((l, i) => ({
                        line_no: i + 1,
                        noticeId: l.noticeId,
                        po_no: l.po_no,
                        po_line: l.po_line,
                        material_code: l.material_code,
                        material_name: l.material_name,
                        unit: l.unit,
                        ship_qty: Number(l.ship_qty),
                        received_qty: 0,
                        price_gross: Number(l.price_gross) || lookupPoLinePrice(state.purchaseOrders, l.po_no, l.po_line, l.material_code),
                        factory: l.factory,
                        storageLocation: l.storageLocation,
                        lot_no: l.lot_no,
                      })),
                    },
                    ctx?.notify
                  );
                  if (res.ok) {
                    setCreateAsnModal(null);
                    ctx?.notify?.(
                      `ASN发货单 ${res.data?.dn_no || ''} 创建成功（状态：发货在途），已回写全部关联送货通知并同步采购端【到货管理】！`,
                      'success'
                    );
                    ctx?.navigate?.('shipments', res.data?.id);
                  }
                }}
              >
                生成DN发货单并发运
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <QqtFormGrid
              editable
              values={createAsnModal}
              onChange={(k, v) => setCreateAsnModal(old => ({ ...old, [k]: v }))}
              fields={[
                {
                  key: 'tpl', label: '发货单模板', required: true, type: 'select',
                  options: ['TC_ASN_STD_01 (强盛标准送货单模板)', 'TC_ASN_IC_MSL3 (晶圆IC防潮箱唛模板)'],
                },
                { key: 'deliveryMode', label: '配送方式', required: true, type: 'select', options: ['物流', '自送'] },
                { key: 'planDate', label: '预计到货日期', required: true, type: 'date' },
                { key: 'carrier', label: '物流公司/车牌', required: true },
                { key: 'trackingNo', label: '物流运单号', required: true },
                { key: 'address', label: '收货地址', required: true },
              ]}
            />
            <QqtEditableLineTable
              title="本次发货明细（多通知合并发货按行回写对应通知可发余量与真实 PO 单价）"
              rows={createAsnModal.lines}
              rowKey="line_no"
              editable
              showSummary
              onChangeRow={(idx, key, val) => {
                setCreateAsnModal(old => ({
                  ...old,
                  lines: old.lines.map((x, i) => (i === idx ? { ...x, [key]: val } : x)),
                }));
              }}
              columns={[
                { key: 'noticeNo', title: '通知单号', width: 140 },
                { key: 'po_no', title: '采购订单号', width: 140 },
                { key: 'material_code', title: '物料编码', width: 122 },
                { key: 'material_name', title: '物料描述', width: 165 },
                { key: 'price_gross', title: '含税单价(¥)', width: 98, type: 'number', precision: 4 },
                { key: 'remain_qty', title: '可发货数量', width: 96, type: 'number', summary: 'sum' },
                { key: 'ship_qty', title: '本次发货数量', width: 112, type: 'number', editable: true, required: true, min: 1, summary: 'sum' },
                { key: 'lot_no', title: '生产批次(Lot)', width: 138, editable: true, required: true },
              ]}
            />
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(confirmDlg)}
        {...(confirmDlg || {})}
        onClose={() => setConfirmDlg(null)}
      />
      <QqtAuditLogModal
        open={Boolean(logDocNo)}
        onClose={() => setLogDocNo(null)}
        docNo={logDocNo}
        logs={getDocLogs(state, logDocNo)}
      />
    </>
  );
}
