// 采购端：采购订单详情与编辑器（保留3×12=36字段头信息；纯查看态清爽无框无红星，编辑态展示必填*与标准输入框；上下联动订单行+交货计划、BOM/附加费用可编辑、版本对比与打印预览）
import { useMemo, useState } from 'react';
import {
  CreditCard, Edit3, FileCheck, GitCompare, Lock, Plus, Printer,
  RefreshCw, Save, Send, Sparkles, Trash2, Truck,
} from 'lucide-react';
import { QqtButton } from '../../components/Primitives';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { QqtDataTable } from '../../components/DataGrid';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { PickerModal } from '../../components/Modals';
import {
  calcOrderTotals, getActor, nextDocNo, selectOrgOptions, TODAY, useSrmStore,
} from '../../store/srmStore';
import {
  CURRENCY_OPTIONS, DELIVERY_ARRANGEMENT_OPTIONS, PAYMENT_METHOD_OPTIONS,
  PAYMENT_TERMS_OPTIONS, PO_TYPE_OPTIONS, TAX_OPTIONS, taxRateByCode,
} from './constants';
import { OrderPrintModal, PoUpgradeModal, PoVersionDiffModal } from './PoModals';

export function BuyerPoDetailView({ mode = 'view', po, ctx, onBack, onSwitchEdit }) {
  const { state, dispatch, commit } = useSrmStore();
  const actor = getActor(ctx);
  const editable = mode === 'create' || mode === 'edit';

  const [draft, setDraft] = useState(() => structuredClone(po));
  const [dirty, setDirty] = useState(false);
  const [activeTab, setActiveTab] = useState('basic');
  const [activeLineNo, setActiveLineNo] = useState(() => po?.items?.[0]?.lineNo ?? 1);
  const [selectedLineNos, setSelectedLineNos] = useState([]);
  const [matPickerOpen, setMatPickerOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [errors, setErrors] = useState({});

  const orgs = useMemo(() => selectOrgOptions(state), [state]);
  const livePo = useMemo(() => {
    if (editable) return draft;
    return (state.purchaseOrders || []).find(p => p.id === po.id) || draft;
  }, [editable, draft, state.purchaseOrders, po.id]);

  const totals = useMemo(() => calcOrderTotals(livePo.items || []), [livePo.items]);

  const supplierOpts = useMemo(
    () =>
      (state.suppliers || [])
        .filter(s => s.stage !== '黑名单' && s.stage !== '淘汰供应商')
        .map(s => ({ value: s.elsAccount, label: `${s.elsAccount} (${s.name})` })),
    [state.suppliers]
  );

  const supplierContracts = useMemo(
    () =>
      (state.contracts || [])
        .filter(c => c.supplierEls === livePo.supplierEls && !['作废', '已作废'].includes(c.status))
        .map(c => ({ value: c.contractNo, label: `${c.contractNo} · ${c.contractName}` })),
    [state.contracts, livePo.supplierEls]
  );

  const patchHeader = (key, val) => {
    setDirty(true);
    setErrors(prev => ({ ...prev, [key]: undefined }));
    setDraft(prev => {
      const next = { ...prev, [key]: val };
      if (key === 'supplierEls') {
        const sup = (state.suppliers || []).find(s => s.elsAccount === val);
        if (sup) {
          next.supplierName = sup.name;
          next.supplierCompanyCode = sup.erpCode?.slice(-4) || 'SUP1';
          next.sellerOwner = sup.contactName || '';
        }
      }
      if (key === 'contractNo') {
        const con = (state.contracts || []).find(c => c.contractNo === val);
        next.contractName = con ? con.contractName : '';
      }
      return next;
    });
  };

  const updateOrderItem = (lineNo, patch) => {
    setDirty(true);
    setDraft(prev => {
      const items = (prev.items || []).map(it => {
        if (it.lineNo !== lineNo) return it;
        const merged = { ...it, ...patch };
        if (patch.taxCode) {
          merged.taxRate = taxRateByCode(patch.taxCode);
        }
        const rate = Number(merged.taxRate) || 13;
        merged.priceNet = Number(((Number(merged.priceGross) || 0) / (1 + rate / 100)).toFixed(4));
        return merged;
      });
      // 若订单数量或要求交期改变，且该行仅1条交货计划，自动同步计划数量/要求交期
      let deliveryPlans = prev.deliveryPlans || [];
      if (patch.orderQty !== undefined || patch.reqDate !== undefined) {
        const linePlans = deliveryPlans.filter(dp => dp.lineNo === lineNo);
        if (linePlans.length === 1) {
          deliveryPlans = deliveryPlans.map(dp => {
            if (dp.lineNo !== lineNo) return dp;
            const nq = patch.orderQty !== undefined ? Number(patch.orderQty) || 0 : dp.planQty;
            return {
              ...dp,
              planQty: nq,
              undeliveredQty: Math.max(0, nq - (Number(dp.receivedQty) || 0)),
              reqDate: patch.reqDate || dp.reqDate,
              planDate: patch.reqDate || dp.planDate,
            };
          });
        }
      }
      return { ...prev, items, deliveryPlans };
    });
  };

  const handleAddMaterials = pickedMats => {
    if (!pickedMats?.length) return;
    setDirty(true);
    setDraft(prev => {
      let maxLine = (prev.items || []).reduce((m, i) => Math.max(m, Number(i.lineNo) || 0), 0);
      const newItems = [];
      const newPlans = [];
      const defaultFactory = orgs.factories[0]?.value || 'D01_东莞塘厦智能制造一厂';
      const defaultStorage = orgs.storageLocations[0]?.value || 'K01_塘厦电子元器件恒温中心仓';

      for (const mat of pickedMats) {
        maxLine += 1;
        const pc =
          (state.priceRecords || []).find(p => p.status === '生效' && p.materialCode === mat.code && p.supplierEls === prev.supplierEls)
          || (state.priceRecords || []).find(p => p.status === '生效' && p.materialCode === mat.code);
        const pg = Number(pc?.priceGross) || 15.0;
        const rate = Number(pc?.taxRate) || 13;
        const qty = 1000;
        const reqDate = '2026-12-20';
        newItems.push({
          lineNo: maxLine,
          taxCode: rate === 9 ? 'J9' : rate === 6 ? 'J6' : rate === 0 ? 'J0' : 'J13',
          taxRate: rate,
          factory: defaultFactory,
          storageLocation: defaultStorage,
          materialCode: mat.code,
          materialName: mat.name,
          materialSpec: mat.spec || '',
          purchaseType: mat.purchaseType || '标准采购',
          orderQty: qty,
          shippedQty: 0,
          receivedQty: 0,
          unit: mat.unit || 'PCS',
          priceNet: Number((pg / (1 + rate / 100)).toFixed(4)),
          priceGross: pg,
          reqDate,
          deliveryArrangement: '送货通知',
          jitFlag: '否',
          lineStatus: '新建',
          publishStatus: '未发布',
          rejectReason: '',
          respParty: '',
          respReason: '',
          closeFlag: '否',
          deleteFlag: '否',
          freezeFlag: '未冻结',
          returnFlag: '否',
          progressCheck: false,
        });
        newPlans.push({
          planNo: `DP-${Date.now().toString().slice(-4)}-${maxLine}`,
          lineNo: maxLine,
          reqDate,
          planDate: reqDate,
          planQty: qty,
          undeliveredQty: qty,
          firstCommitDate: reqDate,
          firstCommitQty: qty,
          receivedQty: 0,
          inTransitQty: 0,
          confirmStatus: '新建',
          supplierRemark: '',
          buyerRemark: '',
        });
      }
      setActiveLineNo(newItems[0].lineNo);
      return {
        ...prev,
        items: [...(prev.items || []), ...newItems],
        deliveryPlans: [...(prev.deliveryPlans || []), ...newPlans],
      };
    });
    ctx.notify?.(`已添加 ${pickedMats.length} 行物料并同步生成交货计划行`);
  };

  const handleMatchPrices = () => {
    const targets = selectedLineNos.length
      ? draft.items.filter(i => selectedLineNos.includes(i.lineNo))
      : draft.items;
    if (!targets.length) {
      ctx.notify?.('请先添加订单物料行', 'warn');
      return;
    }
    let matched = 0;
    setDirty(true);
    setDraft(prev => ({
      ...prev,
      items: prev.items.map(it => {
        if (selectedLineNos.length && !selectedLineNos.includes(it.lineNo)) return it;
        const pc =
          (state.priceRecords || []).find(p => p.status === '生效' && p.materialCode === it.materialCode && p.supplierEls === prev.supplierEls)
          || (state.priceRecords || []).find(p => p.status === '生效' && p.materialCode === it.materialCode);
        if (!pc) return it;
        matched += 1;
        const rate = Number(pc.taxRate ?? it.taxRate ?? 13);
        const pg = Number(pc.priceGross);
        return {
          ...it,
          taxRate: rate,
          taxCode: rate === 9 ? 'J9' : rate === 6 ? 'J6' : rate === 0 ? 'J0' : 'J13',
          priceGross: pg,
          priceNet: Number((pg / (1 + rate / 100)).toFixed(4)),
        };
      }),
    }));
    ctx.notify?.(matched ? `已从生效价格主数据自动匹配 ${matched} 行含税单价！` : '未检索到生效价格记录，请手工核定单价', matched ? 'ok' : 'warn');
  };

  const validatePoDraft = () => {
    const reqChecks = [
      ['supplierEls', '对方ELS账号'],
      ['poType', '订单类型'],
      ['isUrgent', '紧急订单'],
      ['companyCode', '公司'],
      ['purchaseOrg', '采购组织'],
      ['paymentTerms', '付款条件'],
      ['paymentMethod', '付款方式'],
      ['currency', '币别'],
      ['buyerOwner', '采购负责人'],
    ];
    const nextErrs = {};
    for (const [k, label] of reqChecks) {
      if (!draft[k]) nextErrs[k] = `请填写${label}`;
    }
    if (Object.keys(nextErrs).length) {
      setErrors(nextErrs);
      setActiveTab('basic');
      ctx.notify?.('请完整填写标红必填项后重试', 'error');
      return false;
    }
    if (!draft.items?.length) {
      setActiveTab('lines');
      ctx.notify?.('请至少添加 1 条采购订单行明细', 'error');
      return false;
    }
    return true;
  };

  const handleSave = (publishAfter = false) => {
    if (!validatePoDraft()) return;
    try {
      const payload = {
        ...draft,
        title: draft.title || `${(draft.supplierName || '供应商').slice(0, 6)}_${draft.items[0]?.materialName || '物料'}采购单`,
      };
      const saved = dispatch({ type: 'SAVE_PO_DRAFT', data: payload, isNew: mode === 'create', validatePlans: true, actor });
      setDirty(false);
      if (publishAfter) {
        const published = dispatch({ type: 'PUBLISH_PO', id: saved.id, actor });
        ctx.notify?.(`采购订单 ${saved.poNo} (V${published?.version || saved.version}) 已发布至供应商协同端！`);
      } else {
        ctx.notify?.(`采购订单 ${saved.poNo} 已保存！`);
      }
      onBack?.();
    } catch (err) {
      ctx.notify?.(err.message || '保存订单失败', 'error');
    }
  };

  const handleIssueNotice = () => {
    const eligible = (livePo.items || []).filter(i => i.deleteFlag !== '是' && i.orderQty > (i.receivedQty || 0));
    if (!eligible.length) {
      ctx.notify?.('当前订单暂无可下发送货通知的未完结明细行', 'warn');
      return;
    }
    try {
      const tz = dispatch({
        type: 'SAVE_DELIVERY_NOTICE',
        isNew: true,
        actor,
        data: {
          supplierEls: livePo.supplierEls,
          supplierName: livePo.supplierName,
          status: '待供应商确认',
          publishStatus: '已发布',
          isUrgent: livePo.isUrgent || '否',
          sourceType: 'SRM订单协同',
          factory: eligible[0].factory,
          storageLocation: eligible[0].storageLocation,
          address: livePo.deliveryAddress,
          items: eligible.map((it, idx) => ({
            lineNo: idx + 1,
            poNo: livePo.poNo,
            poLineNo: it.lineNo,
            materialCode: it.materialCode,
            materialName: it.materialName,
            spec: it.materialSpec || '',
            unit: it.unit,
            priceGross: it.priceGross,
            reqQty: Math.max(1, (Number(it.orderQty) || 0) - (Number(it.receivedQty) || 0)),
            remainShipQty: Math.max(1, (Number(it.orderQty) || 0) - (Number(it.receivedQty) || 0)),
            reqDate: it.reqDate,
            replyDate: '',
            replyQty: 0,
            respParty: '',
          })),
        },
      });
      ctx.notify?.(`已为订单 ${livePo.poNo} 下发送货通知 ${tz.noticeNo}！`);
    } catch (err) {
      ctx.notify?.(err.message, 'error');
    }
  };

  const handleGeneratePrepayment = () => {
    const sup = (state.suppliers || []).find(s => s.elsAccount === livePo.supplierEls);
    const prepayAmt = Number((totals.totalGross * 0.3).toFixed(4)) || totals.totalGross;
    let paNo = '';
    let paId = '';
    commit(prev => {
      paNo = nextDocNo('PA', (prev.paymentApplies || []).map(p => p.paNo));
      paId = `PA-${Date.now()}`;
      prev.paymentApplies.unshift({
        id: paId,
        paNo,
        supplierEls: livePo.supplierEls,
        supplierName: livePo.supplierName,
        payType: '预付款',
        applyDate: TODAY,
        status: '未付清',
        approvalStatus: '审批中',
        companyCode: livePo.companyCode,
        purchaseOrg: livePo.purchaseOrg,
        currency: livePo.currency,
        baseCurrency: livePo.baseCurrency || '人民币',
        payMethod: livePo.paymentMethod || '银行电汇',
        paymentTerms: livePo.paymentTerms,
        bankName: sup?.bankName || '招商银行深圳高新园支行',
        bankAccount: sup?.bankAccount || '7559482019880101',
        amountGross: prepayAmt,
        sourceDocNo: livePo.poNo,
        invNo: '预付款无票',
        sentToSupplier: '否',
        owner: actor,
      });
      return prev;
    });
    dispatch({
      type: 'CREATE_BPM_TASK',
      bizType: '付款申请审批',
      bizNo: paNo,
      route: 'paymentApplies',
      theme: `${livePo.supplierName} ${livePo.poNo} 30%预付款申请(¥${fmtNum(prepayAmt, 2)})`,
      currentNode: '供应链采购总监复核',
      starter: actor,
      actor,
    });
    ctx.notify?.(`已生成预付款申请 ${paNo}（¥${fmtNum(prepayAmt, 2)}）并推送审批中心！`);
    ctx.navigate?.('paymentApplies', paId);
  };

  // Tab1 保留 3列×12行 = 36字段（编辑态展示必填红星，查看态干净只读）
  const poHeader36Fields = [
    { key: 'poNo', label: '订单号', readOnly: true },
    { key: 'supplierEls', label: '对方ELS账号', required: true, isEls: true, type: 'select', options: supplierOpts },
    { key: 'supplierName', label: '供应商名称', readOnly: true },
    { key: 'supplierCompanyCode', label: '供应商公司代码', readOnly: true },
    { key: 'poType', label: '订单类型', required: true, type: 'select', options: PO_TYPE_OPTIONS },
    { key: 'title', label: '订单描述' },
    { key: 'poDate', label: '订单日期', type: 'date' },
    { key: 'version', label: '订单版本', readOnly: true, render: v => <span className="font-mono font-semibold">V{v || 1}.0</span> },
    { key: 'orderStatus', label: '订单状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
    { key: 'deliveryStatus', label: '交货状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
    { key: 'approvalStatus', label: '审批状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
    { key: 'isUrgent', label: '紧急订单', required: true, type: 'select', options: ['否', '是'] },
    { key: 'companyCode', label: '公司', required: true, type: 'select', options: orgs.companies },
    { key: 'purchaseOrg', label: '采购组织', required: true, type: 'select', options: orgs.purchaseOrgs },
    { key: 'purchaseGroup', label: '采购组', type: 'select', options: orgs.purchaseGroups },
    { key: 'paymentTerms', label: '付款条件', required: true, type: 'select', options: PAYMENT_TERMS_OPTIONS },
    { key: 'paymentMethod', label: '付款方式', required: true, type: 'select', options: PAYMENT_METHOD_OPTIONS },
    { key: 'currency', label: '币别', required: true, type: 'select', options: CURRENCY_OPTIONS },
    { key: 'baseCurrency', label: '本位币', readOnly: true },
    { key: 'exchangeRate', label: '汇率', readOnly: true },
    { key: 'totalGross', label: '含税总金额', value: totals.totalGross, precision: 4, readOnly: true },
    { key: 'totalNet', label: '未税总金额', value: totals.totalNet, precision: 4, readOnly: true },
    { key: 'frozenFlag', label: '冻结标识', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
    {
      key: 'contractNo',
      label: '合同单号',
      type: 'select',
      options: supplierContracts,
      onClick: !editable && livePo.contractNo ? () => ctx.navigate?.('contracts', livePo.contractNo) : undefined,
    },
    { key: 'contractName', label: '合同名称', readOnly: true },
    { key: 'deliveryAddress', label: '交货地址' },
    { key: 'receiver', label: '收货联系人' },
    { key: 'receiverPhone', label: '收货联系电话' },
    { key: 'buyerOwner', label: '采购负责人', required: true, type: 'select', options: (state.buyerAccounts || []).map(a => a.accountCode) },
    { key: 'sellerOwner', label: '供方负责人' },
    { key: 'buyerRemark', label: '需方备注' },
    { key: 'sellerRemark', label: '供方备注', readOnly: true },
    { key: 'publishStatus', label: '发送状态', readOnly: true, render: v => <QqtStatusBadge value={v} /> },
    { key: 'autoSend', label: '审批后是否自动发送', type: 'select', options: ['是', '否'] },
    { key: 'needApproval', label: '是否需要审批', type: 'select', options: ['否', '是'] },
    { key: 'sourceType', label: '来源类型', readOnly: true },
  ];

  const lineRows = useMemo(
    () =>
      (livePo.items || []).map(it => {
        const qty = Number(it.orderQty) || 0;
        const pg = Number(it.priceGross) || 0;
        const pn = Number(it.priceNet) || pg / (1 + (Number(it.taxRate) || 13) / 100);
        return {
          ...it,
          poNo: livePo.poNo,
          deleteFlag: it.deleteFlag || '否',
          lineAmountNet: Number((qty * pn).toFixed(4)),
          lineAmountGross: Number((qty * pg).toFixed(4)),
        };
      }),
    [livePo.items, livePo.poNo]
  );

  const activeLine = lineRows.find(l => l.lineNo === activeLineNo) || lineRows[0];
  const linkedPlans = useMemo(
    () => (livePo.deliveryPlans || []).filter(dp => dp.lineNo === (activeLine?.lineNo ?? activeLineNo)),
    [livePo.deliveryPlans, activeLine?.lineNo, activeLineNo]
  );
  const linkedPlansSum = linkedPlans.reduce((s, p) => s + (Number(p.planQty) || 0), 0);

  // 修复 #13 P1-QA09：仅在 editable=true 时挂 editable:true 显示铅笔与输入态；查看态仅用 highlight:'pink' 做Q3语义底色，绝不出现误导铅笔！
  const lineColumns = [
    { key: 'lineNo', title: '行号', width: 64, align: 'center', fixed: 'left' },
    { key: 'materialCode', title: '物料编码', width: 132, fixed: 'left' },
    { key: 'materialName', title: '物料名称', width: 185 },
    { key: 'taxCode', title: '税码', width: 100, highlight: 'pink', editable, editType: 'select', options: TAX_OPTIONS.map(t => t.value) },
    { key: 'factory', title: '工厂', width: 195, highlight: 'pink', editable, editType: 'select', options: orgs.factories },
    { key: 'storageLocation', title: '库存地点', width: 205, highlight: 'pink', editable, editType: 'select', options: orgs.storageLocations },
    { key: 'materialSpec', title: '物料描述', width: 185 },
    { key: 'purchaseType', title: '采购类型', width: 110 },
    {
      key: 'orderQty',
      title: '订单数量',
      width: 108,
      type: 'number',
      highlight: editable ? 'pink' : undefined,
      render: editable
        ? (val, row) => (
            <input
              type="number"
              min={1}
              value={val ?? 0}
              onClick={e => e.stopPropagation()}
              onChange={e => updateOrderItem(row.lineNo, { orderQty: Math.max(0, Number(e.target.value) || 0) })}
              className="qqt-input h-[26px] text-[12px] w-full text-right"
            />
          )
        : undefined,
    },
    { key: 'shippedQty', title: '在途/已发', width: 92, type: 'number' },
    { key: 'receivedQty', title: '已收货数量', width: 96, type: 'number' },
    { key: 'unit', title: '单位', width: 64, align: 'center' },
    { key: 'taxRate', title: '税率(%)', width: 78, type: 'number' },
    { key: 'priceNet', title: '未税单价', width: 112, type: 'number', precision: 4 },
    {
      key: 'priceGross',
      title: '含税单价',
      width: 118,
      type: 'number',
      precision: 4,
      highlight: editable ? 'pink' : undefined,
      render: editable
        ? (val, row) => (
            <input
              type="number"
              step="0.01"
              min={0}
              value={val ?? 0}
              onClick={e => e.stopPropagation()}
              onChange={e => updateOrderItem(row.lineNo, { priceGross: Math.max(0, Number(e.target.value) || 0) })}
              className="qqt-input h-[26px] text-[12px] w-full text-right"
            />
          )
        : undefined,
    },
    { key: 'lineAmountNet', title: '未税金额', width: 120, type: 'number', precision: 2 },
    { key: 'lineAmountGross', title: '含税金额', width: 120, type: 'number', precision: 2 },
    {
      key: 'reqDate',
      title: '要求交期',
      width: 136,
      highlight: editable ? 'pink' : undefined,
      render: editable
        ? (val, row) => (
            <input
              type="date"
              value={val || ''}
              onClick={e => e.stopPropagation()}
              onChange={e => updateOrderItem(row.lineNo, { reqDate: e.target.value })}
              className="qqt-input h-[26px] text-[12px] w-full"
            />
          )
        : undefined,
    },
    {
      key: 'deliveryArrangement',
      title: '送货安排',
      width: 112,
      editable,
      editType: 'select',
      options: DELIVERY_ARRANGEMENT_OPTIONS,
    },
    { key: 'jitFlag', title: 'JIT标识', width: 80, align: 'center', editable, editType: 'select', options: ['否', '是'] },
    { key: 'lineStatus', title: '行状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
    { key: 'rejectReason', title: '供方异议', width: 115, render: v => (v ? <span className="text-[#cf1322]">{v}</span> : '—') },
    { key: 'respReason', title: '异议原因说明', width: 185 },
    { key: 'deleteFlag', title: '删除标识', width: 85, align: 'center' },
    { key: 'closeFlag', title: '关闭标识', width: 85, align: 'center' },
    { key: 'freezeFlag', title: '冻结标识', width: 90, render: v => <QqtStatusBadge value={v} /> },
  ];

  // 顶部动作栏（仅主操作为蓝色 tone:'primary'，其余默认白底，契合Q3视觉层级）
  const headerActions = [];
  if (editable) {
    headerActions.push({ label: '保存草稿', tone: 'primary', icon: Save, onClick: () => handleSave(false) });
    headerActions.push({ label: '保存并发布', icon: Send, onClick: () => handleSave(true) });
  } else {
    const canPublish = livePo.publishStatus === '未发布' || livePo.publishStatus === '变更未发布' || livePo.orderStatus === '变更中';
    if (canPublish) {
      headerActions.push({
        label: livePo.orderStatus === '变更中' ? '变更发布' : '整单发布',
        tone: 'primary',
        icon: Send,
        onClick: () => {
          try {
            dispatch({ type: 'PUBLISH_PO', id: livePo.id, actor });
            ctx.notify?.(`采购订单 ${livePo.poNo} 已发布至供应商协同端！`);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        },
      });
      headerActions.push({ label: '编辑', icon: Edit3, onClick: () => onSwitchEdit?.(livePo.id) });
    }
    if (livePo.needApproval === '是' && livePo.approvalStatus === '未审批') {
      headerActions.push({
        label: '提交审批',
        icon: FileCheck,
        onClick: () => {
          try {
            dispatch({ type: 'SUBMIT_PO_APPROVAL', id: livePo.id, actor });
            ctx.notify?.(`订单 ${livePo.poNo} 已提交审批中心！`);
            ctx.openBpmFlow?.({ docNo: livePo.poNo, bizType: '采购订单审批', status: '审批中' });
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        },
      });
    }
    // 所有已发布订单均支持【更新版本】（修复仅部分状态可升版的局限）
    if (livePo.publishStatus !== '未发布') {
      headerActions.push({
        label: '更新版本',
        tone: livePo.orderStatus === '供应商已拒绝' || livePo.orderStatus === '待采购确认' ? 'primary' : 'default',
        icon: RefreshCw,
        onClick: () => setUpgradeOpen(true),
      });
    }
    if (Number(livePo.version) > 1 || livePo.prevVersionSnapshot) {
      headerActions.push({ label: '版本对比', icon: GitCompare, onClick: () => setDiffOpen(true) });
    }
    if (['已确认', '部分确认'].includes(livePo.orderStatus)) {
      headerActions.push({ label: '下发送货通知', icon: Truck, onClick: handleIssueNotice });
      headerActions.push({ label: '发起预付款', icon: CreditCard, onClick: handleGeneratePrepayment });
    }
    headerActions.push({ label: '单据联查', onClick: () => ctx.openDocTrace?.(livePo.poNo) });
    headerActions.push({ label: '审批流', onClick: () => ctx.openBpmFlow?.({ docNo: livePo.poNo, bizType: '采购订单审批', status: livePo.approvalStatus }) });
    headerActions.push({ label: '打印订单', icon: Printer, onClick: () => setPrintOpen(true) });
  }

  return (
    <>
      <QqtDetailShell
        title={mode === 'create' ? '新建采购订单' : '采购订单详情'}
        subtitle={`${livePo.poNo} · V${livePo.version}.0 · ${livePo.supplierName}`}
        copyValue={livePo.poNo}
        status={livePo.orderStatus}
        dirty={editable && dirty}
        onDirtyChange={ctx.setDirty}
        onBack={onBack}
        actions={headerActions}
      >
        {livePo.frozenFlag === '已冻结' && (
          <div className="mx-4 mt-3 px-3.5 py-2 rounded-[2px] bg-[#fffbe6] border border-[#ffe58f] text-[#ad6800] text-[12.5px] flex items-center gap-2">
            <Lock size={14} />
            <span>当前订单处于「变更中/已冻结」状态，供应商端操作已锁定；完成修订后点击右上角「变更发布」即可自动升版 V{Number(livePo.version) + 1} 并解锁。</span>
          </div>
        )}

        <QqtTabs
          active={activeTab}
          onChange={setActiveTab}
          tabs={[
            { key: 'basic', label: '基础信息' },
            { key: 'lines', label: '订单行信息', badge: (livePo.items || []).length },
            { key: 'bom', label: 'BOM', badge: (livePo.bomItems || []).length },
            { key: 'fees', label: '附加费用', badge: (livePo.feeItems || []).length },
            { key: 'attachments', label: '说明附件', badge: (livePo.attachments || []).length },
            { key: 'logs', label: '变更记录', badge: (livePo.changeLogs || []).length },
          ]}
        />

        <div className="p-4">
          {activeTab === 'basic' && (
            <QqtFormGrid
              editable={editable}
              values={livePo}
              errors={errors}
              onChange={patchHeader}
              onElsClick={ctx.onElsClick}
              fields={poHeader36Fields}
            />
          )}

          {activeTab === 'lines' && (
            <div className="space-y-4">
              {editable && (
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <QqtButton tone="primary" icon={Plus} onClick={() => setMatPickerOpen(true)}>添加物料行</QqtButton>
                    <QqtButton icon={Sparkles} onClick={handleMatchPrices}>匹配生效价格</QqtButton>
                    <QqtButton
                      tone="danger"
                      icon={Trash2}
                      disabled={!selectedLineNos.length}
                      onClick={() => {
                        setDirty(true);
                        setDraft(prev => ({
                          ...prev,
                          items: prev.items.filter(i => !selectedLineNos.includes(i.lineNo)),
                          deliveryPlans: (prev.deliveryPlans || []).filter(p => !selectedLineNos.includes(p.lineNo)),
                        }));
                        setSelectedLineNos([]);
                      }}
                    >
                      删除选中行 ({selectedLineNos.length})
                    </QqtButton>
                  </div>
                  <span className="text-[12px] text-[#595959]">
                    浅粉底列支持行内直接编辑；点击任意订单行可在下方维护对应交货计划
                  </span>
                </div>
              )}

              <QqtDataTable
                caption="采购订单行信息"
                rowKey="lineNo"
                columns={lineColumns}
                rows={lineRows}
                selectable={editable}
                selectedIds={selectedLineNos}
                onSelectChange={setSelectedLineNos}
                activeRowId={activeLine?.lineNo}
                onRowClick={row => setActiveLineNo(row.lineNo)}
                onCellEdit={editable ? (row, key, val) => updateOrderItem(row.lineNo, { [key]: val }) : undefined}
                hidePagination
                maxHeight="310px"
              />

              {/* 下半区：当前选中订单行的交货计划明细 */}
              <div className="border border-[#e8e8e8] rounded-[2px] bg-white p-3">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className="font-semibold text-[#262626]">
                      关联交货计划行（行 {activeLine?.lineNo || '—'} · {activeLine?.materialCode || ''} {activeLine?.materialName || ''}）
                    </span>
                    {activeLine && (
                      <span
                        className={`text-[11.5px] px-2 py-0.5 rounded border font-mono ${
                          Math.abs(linkedPlansSum - Number(activeLine.orderQty || 0)) < 0.001
                            ? 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]'
                            : 'bg-[#fff1f0] border-[#ffa39e] text-[#cf1322]'
                        }`}
                      >
                        计划合计 {linkedPlansSum} / 订单量 {activeLine.orderQty} {activeLine.unit}
                      </span>
                    )}
                  </div>
                  {editable && activeLine && (
                    <QqtButton
                      icon={Plus}
                      onClick={() => {
                        setDirty(true);
                        setDraft(prev => ({
                          ...prev,
                          deliveryPlans: [
                            ...(prev.deliveryPlans || []),
                            {
                              planNo: `DP-${Date.now().toString().slice(-4)}`,
                              lineNo: activeLine.lineNo,
                              reqDate: activeLine.reqDate || TODAY,
                              planDate: activeLine.reqDate || TODAY,
                              planQty: Math.max(0, (Number(activeLine.orderQty) || 0) - linkedPlansSum),
                              undeliveredQty: Math.max(0, (Number(activeLine.orderQty) || 0) - linkedPlansSum),
                              firstCommitDate: activeLine.reqDate || TODAY,
                              firstCommitQty: 0,
                              receivedQty: 0,
                              inTransitQty: 0,
                              confirmStatus: '新建',
                              supplierRemark: '',
                              buyerRemark: '',
                            },
                          ],
                        }));
                      }}
                    >
                      新增分批计划
                    </QqtButton>
                  )}
                </div>

                <QqtEditableLineTable
                  rowKey="planNo"
                  editable={editable}
                  rows={linkedPlans}
                  onChangeRow={(_idx, key, val, row) => {
                    setDirty(true);
                    setDraft(prev => ({
                      ...prev,
                      deliveryPlans: (prev.deliveryPlans || []).map(dp =>
                        dp.planNo === row.planNo
                          ? {
                              ...dp,
                              [key]: val,
                              undeliveredQty: key === 'planQty' ? Math.max(0, (Number(val) || 0) - (Number(dp.receivedQty) || 0)) : dp.undeliveredQty,
                            }
                          : dp
                      ),
                    }));
                  }}
                  onDeleteRow={editable && linkedPlans.length > 1 ? row => {
                    setDirty(true);
                    setDraft(prev => ({ ...prev, deliveryPlans: (prev.deliveryPlans || []).filter(dp => dp.planNo !== row.planNo) }));
                  } : undefined}
                  columns={[
                    { key: 'planNo', title: '计划号', width: 115 },
                    { key: 'reqDate', title: '要求交期', width: 125, editable: true, editType: 'date' },
                    { key: 'planDate', title: '承诺交期', width: 125, editable: true, editType: 'date' },
                    { key: 'planQty', title: '计划数量', width: 105, type: 'number', editable: true, summary: 'sum' },
                    { key: 'inTransitQty', title: '在途数量', width: 95, type: 'number', summary: 'sum' },
                    { key: 'receivedQty', title: '已收货数', width: 95, type: 'number', summary: 'sum' },
                    { key: 'undeliveredQty', title: '未交余量', width: 95, type: 'number', summary: 'sum' },
                    { key: 'confirmStatus', title: '确认状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
                    { key: 'supplierRemark', title: '供方排产备注', width: 185 },
                    { key: 'buyerRemark', title: '采购备注', width: 185, editable: true },
                  ]}
                  emptyText="当前订单行暂无交货计划"
                />
              </div>
            </div>
          )}

          {activeTab === 'bom' && (
            <QqtEditableLineTable
              title="委外订单 BOM 耗料组件清单"
              rowKey="bomLine"
              editable={editable}
              rows={livePo.bomItems || []}
              addLabel="新增BOM组件行"
              onAddRow={() => {
                setDirty(true);
                setDraft(prev => {
                  const list = prev.bomItems || [];
                  return {
                    ...prev,
                    enableBom: '是',
                    bomItems: [
                      ...list,
                      {
                        lineNo: activeLine?.lineNo || 1,
                        bomLine: (list.length + 1) * 10,
                        materialCode: 'RAW-COMP-001',
                        materialDesc: '委外配套原材料组件',
                        reqDate: prev.items?.[0]?.reqDate || TODAY,
                        unit: 'KG',
                        reqQty: 100,
                        isVirtual: '否',
                      },
                    ],
                  };
                });
              }}
              onChangeRow={(idx, key, val) => {
                setDirty(true);
                setDraft(prev => ({
                  ...prev,
                  bomItems: (prev.bomItems || []).map((b, i) => (i === idx ? { ...b, [key]: val } : b)),
                }));
              }}
              onDeleteRow={(_r, idx) => {
                setDirty(true);
                setDraft(prev => ({ ...prev, bomItems: (prev.bomItems || []).filter((_, i) => i !== idx) }));
              }}
              columns={[
                { key: 'lineNo', title: '订单行号', width: 90, type: 'number', editable: true },
                { key: 'bomLine', title: 'BOM项目号', width: 100, type: 'number', editable: true },
                { key: 'materialCode', title: '组件物料编码', width: 165, editable: true },
                { key: 'materialDesc', title: '组件物料描述', width: 240, editable: true },
                { key: 'reqDate', title: '发料需求日期', width: 135, editable: true, editType: 'date' },
                { key: 'reqQty', title: '需求数量', width: 110, type: 'number', editable: true, summary: 'sum' },
                { key: 'unit', title: '单位', width: 80, editable: true },
                { key: 'isVirtual', title: '虚拟件', width: 85, editable: true, editType: 'select', options: ['否', '是'] },
              ]}
              emptyText="当前订单未启用委外 BOM 组件"
            />
          )}

          {activeTab === 'fees' && (
            <QqtEditableLineTable
              title="订单附加费用明细"
              rowKey="seq"
              editable={editable}
              rows={livePo.feeItems || []}
              addLabel="新增附加费用行"
              onAddRow={() => {
                setDirty(true);
                setDraft(prev => {
                  const list = prev.feeItems || [];
                  return {
                    ...prev,
                    feeItems: [
                      ...list,
                      {
                        seq: list.length + 1,
                        feeCode: `F0${list.length + 1}`,
                        feeType: '加急专车物流费',
                        amountNet: 884.9558,
                        amountGross: 1000,
                        taxable: '是',
                        taxCode: 'J13',
                        taxRate: 13,
                        target: '独立对账结算',
                      },
                    ],
                  };
                });
              }}
              onChangeRow={(idx, key, val) => {
                setDirty(true);
                setDraft(prev => ({
                  ...prev,
                  feeItems: (prev.feeItems || []).map((f, i) => {
                    if (i !== idx) return f;
                    const merged = { ...f, [key]: val };
                    if (key === 'taxCode') merged.taxRate = taxRateByCode(val);
                    if (key === 'amountGross' || key === 'taxCode' || key === 'taxRate') {
                      merged.amountNet = Number(((Number(merged.amountGross) || 0) / (1 + (Number(merged.taxRate) || 13) / 100)).toFixed(4));
                    }
                    return merged;
                  }),
                }));
              }}
              onDeleteRow={(_r, idx) => {
                setDirty(true);
                setDraft(prev => ({ ...prev, feeItems: (prev.feeItems || []).filter((_, i) => i !== idx) }));
              }}
              columns={[
                { key: 'feeCode', title: '费用代码', width: 95, editable: true },
                { key: 'feeType', title: '费用类型', width: 185, editable: true },
                { key: 'taxable', title: '是否含税', width: 90, editable: true, editType: 'select', options: ['是', '否'] },
                { key: 'taxCode', title: '税码', width: 100, editable: true, editType: 'select', options: TAX_OPTIONS.map(t => t.value) },
                { key: 'taxRate', title: '税率(%)', width: 85, type: 'number' },
                { key: 'amountNet', title: '未税金额', width: 120, type: 'number', precision: 2, summary: 'sum' },
                { key: 'amountGross', title: '含税金额', width: 120, type: 'number', precision: 2, editable: true, summary: 'sum' },
                { key: 'target', title: '结算归属', width: 135, editable: true, editType: 'select', options: ['含入单价', '独立对账结算', '由供方承担'] },
              ]}
              emptyText="当前订单无附加费用"
            />
          )}

          {activeTab === 'attachments' && (
            <QqtAttachmentPanel
              files={livePo.attachments || []}
              editable
              docNo={livePo.poNo}
              bizType="采购订单"
              defaultFileType="订单说明附件"
              uploader={actor}
              onUpload={entry => {
                if (editable) {
                  setDirty(true);
                  setDraft(prev => ({ ...prev, attachments: [...(prev.attachments || []), entry] }));
                } else {
                  dispatch({
                    type: 'SAVE_PO_DRAFT',
                    data: { ...livePo, attachments: [...(livePo.attachments || []), entry] },
                    isNew: false,
                    actor,
                  });
                }
              }}
              onDelete={(_raw, idx) => {
                if (editable) {
                  setDirty(true);
                  setDraft(prev => ({ ...prev, attachments: (prev.attachments || []).filter((_, i) => i !== idx) }));
                } else {
                  dispatch({
                    type: 'SAVE_PO_DRAFT',
                    data: { ...livePo, attachments: (livePo.attachments || []).filter((_, i) => i !== idx) },
                    isNew: false,
                    actor,
                  });
                }
              }}
              ctx={ctx}
            />
          )}

          {activeTab === 'logs' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] text-[#595959]">共记录 {(livePo.changeLogs || []).length} 条采供双端变更轨迹</span>
                {(Number(livePo.version) > 1 || livePo.prevVersionSnapshot) && (
                  <QqtButton tone="primary" icon={GitCompare} onClick={() => setDiffOpen(true)}>
                    打开 V{Number(livePo.version) - 1} vs V{livePo.version} 版本并排对比
                  </QqtButton>
                )}
              </div>
              <QqtDataTable
                caption="采购订单变更记录"
                rowKey="seq"
                selectable={false}
                hidePagination
                rows={livePo.changeLogs || []}
                columns={[
                  { key: 'lineNo', title: '行号', width: 70, align: 'center' },
                  { key: 'changeType', title: '变更类型', width: 135, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'field', title: '变更字段', width: 120 },
                  { key: 'materialCode', title: '物料编码', width: 135 },
                  { key: 'oldVal', title: '变更前', width: 140 },
                  { key: 'newVal', title: '变更后', width: 240 },
                  { key: 'side', title: '操作方', width: 85, align: 'center' },
                  { key: 'actor', title: '操作人', width: 135 },
                  { key: 'time', title: '操作时间', width: 160 },
                ]}
              />
            </div>
          )}
        </div>
      </QqtDetailShell>

      {matPickerOpen && (
        <PickerModal
          open={matPickerOpen}
          title="选择3C物料主数据添加至采购订单"
          rows={(state.materials || []).filter(m => m.groupDeleted !== '是')}
          columns={[
            { key: 'code', title: '物料编码', width: 140 },
            { key: 'name', title: '物料名称', width: 210 },
            { key: 'spec', title: '规格型号', width: 240 },
            { key: 'unit', title: '单位', width: 70, align: 'center' },
            { key: 'category', title: '物料品类', width: 180 },
          ]}
          onClose={() => setMatPickerOpen(false)}
          onConfirm={handleAddMaterials}
        />
      )}

      <PoVersionDiffModal open={diffOpen} onClose={() => setDiffOpen(false)} po={livePo} />
      <OrderPrintModal open={printOpen} onClose={() => setPrintOpen(false)} orders={[livePo]} />
      <PoUpgradeModal
        key={`upg-${livePo.id}-${livePo.version}`}
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        po={livePo}
        onStartFullEdit={target => {
          try {
            dispatch({ type: 'START_PO_VERSION_UPGRADE', id: target.id, actor });
            ctx.notify?.(`订单 ${target.poNo} 已临时冻结进入版本变更编辑态，修改完成后点击「变更发布」即可升版！`, 'warn');
            onSwitchEdit?.(target.id);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
        onQuickUpgrade={({ lineUpdates, note }) => {
          try {
            const updated = dispatch({
              type: 'BUYER_UPGRADE_PO_VERSION',
              id: livePo.id,
              lineUpdates,
              note,
              actor,
            });
            ctx.notify?.(`采购订单 ${updated.poNo} 已升版至 V${updated.version} 并变更发布至供应商！`);
          } catch (err) {
            ctx.notify?.(err.message, 'error');
          }
        }}
      />
    </>
  );
}
