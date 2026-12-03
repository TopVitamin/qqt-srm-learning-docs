import { useMemo, useState } from 'react';
import { Check, Download, FileClock, MessageSquare, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { appendAuditLog, nextDocNo, pushMessage, TODAY, useSrmStore } from '../../store/srmStore';
import { getDocLogs, getTaxRate, TAX_CODE_OPTIONS } from './financeHelpers';

const ADD_COST_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '待确认', label: '待确认' },
  { key: '已确认', label: '已确认' },
  { key: '已拒绝', label: '已拒绝' },
];

export function AddCostsView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { isSupplier, supEls, supObj, actor, toast, openImChat, companyOptions, purchaseOrgOptions } = helpers;

  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('base');
  const [editModal, setEditModal] = useState(null); // null | formObj
  const [rejectTarget, setRejectTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [auditDocNo, setAuditDocNo] = useState(null);

  const visibleList = useMemo(() => {
    const all = state.addCosts || [];
    if (!isSupplier) return all;
    return all.filter(a => a.supplierEls === supEls);
  }, [state.addCosts, isSupplier, supEls]);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    visibleList,
    (a, id) => a.id === id || a.acNo === id,
    hit => { setDetailId(hit.id); setDetailTab('base'); },
    () => setDetailId(null)
  );

  const activeAc = detailId ? (state.addCosts || []).find(a => a.id === detailId) : null;

  const openEditor = existing => {
    setEditModal(existing ? { ...existing } : {
      id: null,
      feeType: '加急空运运费',
      company: companyOptions[0],
      purchaseOrg: purchaseOrgOptions[0],
      taxCode: 'J09',
      taxRate: 9,
      amountGross: 1200,
      refDocNo: state.purchaseOrders?.[0]?.poNo || 'PO202612020001',
      remark: '',
    });
  };

  const handleSave = (publishNow = false) => {
    if (!editModal) return;
    const amt = Number(editModal.amountGross) || 0;
    if (amt <= 0) {
      toast('含税费用金额必须大于 0', 'error');
      return;
    }
    const taxRate = getTaxRate(editModal.taxCode);
    const targetStatus = publishNow ? '待确认' : '新建';
    let savedNo = editModal.acNo;

    commit(prev => {
      if (editModal.id) {
        const hit = prev.addCosts.find(a => a.id === editModal.id);
        if (hit) {
          Object.assign(hit, {
            feeType: editModal.feeType,
            company: editModal.company,
            purchaseOrg: editModal.purchaseOrg,
            taxCode: editModal.taxCode,
            taxRate,
            amountGross: amt,
            refDocNo: editModal.refDocNo,
            remark: editModal.remark,
            status: targetStatus,
            rejectReason: publishNow ? '' : hit.rejectReason,
          });
          savedNo = hit.acNo;
        }
      } else {
        savedNo = nextDocNo('AC', (prev.addCosts || []).map(a => a.acNo));
        prev.addCosts.unshift({
          id: `AC-${Date.now()}`,
          acNo: savedNo,
          templateCode: 'TC2026041401',
          templateName: '供应端附加费用单',
          version: '1',
          reconFlag: '未对账',
          status: targetStatus,
          purchaseOrg: editModal.purchaseOrg,
          company: editModal.company,
          supplierEls: supEls,
          supplierName: supObj?.name || '深圳纳芯微源半导体有限公司',
          feeType: editModal.feeType,
          taxCode: editModal.taxCode,
          taxRate,
          amountGross: amt,
          refDocNo: editModal.refDocNo,
          feeDate: TODAY,
          remark: editModal.remark || '供方申请附加费用结算',
          rejectReason: '',
          attachments: [],
        });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/addCost/save',
        content: `${editModal.id ? '编辑' : '新建'}附加费用单 ${savedNo}（${editModal.feeType} ¥${amt.toFixed(2)}，状态：${targetStatus}）`,
        docNo: savedNo,
        actionType: publishNow ? '提交采方确认' : '保存草稿',
      });
      if (publishNow) {
        pushMessage(prev, {
          senderEls: supEls,
          sender: actor,
          receiverRole: 'buyer',
          title: `【附加费用待确认】${savedNo} ${editModal.feeType} ¥${amt.toFixed(2)}`,
          content: `供应商 ${supObj?.name || supEls} 提交了附加费用申请，请采购核对确认。`,
          bizType: '附加费用管理',
          actionType: '提交确认',
          route: 'addCosts',
          docNo: savedNo,
        });
      }
      return prev;
    });
    setEditModal(null);
    toast(publishNow ? `附加费用单 ${savedNo} 已提交采购方确认` : `附加费用单 ${savedNo} 已保存为新建草稿`);
  };

  const handleConfirm = (ac, accept, reason = '') => {
    commit(prev => {
      const hit = prev.addCosts.find(a => a.id === ac.id);
      if (hit) {
        hit.status = accept ? '已确认' : '已拒绝';
        hit.rejectReason = accept ? '' : (reason || '费用凭证不充分，请补充说明');
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/addCost/confirm',
          content: `采购端对附加费用单 ${hit.acNo} 执行【${hit.status}】${!accept ? `（原因：${hit.rejectReason}）` : ''}`,
          docNo: hit.acNo,
          actionType: hit.status,
        });
        pushMessage(prev, {
          senderEls: '31088801',
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: hit.supplierEls,
          title: `【附加费用${hit.status}】${hit.acNo}`,
          content: accept ? '采购方已确认通过，纳入下期库存对账结算。' : `退回原因：${hit.rejectReason}`,
          bizType: '附加费用管理',
          actionType: hit.status,
          route: 'addCosts',
          docNo: hit.acNo,
        });
      }
      return prev;
    });
    toast(accept ? `附加费用单 ${ac.acNo} 已确认，可纳入下期库存对账` : `附加费用单 ${ac.acNo} 已拒绝退回供应商`);
  };

  const handleAttachmentAdd = (ac, entry) => {
    commit(prev => {
      const hit = prev.addCosts.find(a => a.id === ac.id);
      if (hit) {
        hit.attachments = [...(hit.attachments || []), entry];
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/addCost/upload',
          content: `附加费用单 ${hit.acNo} 上传凭证附件 ${entry.name}`,
          docNo: hit.acNo,
          actionType: '上传附件',
        });
      }
      return prev;
    });
  };

  const handleAttachmentDelete = (ac, raw) => {
    commit(prev => {
      const hit = prev.addCosts.find(a => a.id === ac.id);
      if (hit) {
        hit.attachments = (hit.attachments || []).filter(f => f.id !== raw.id);
      }
      return prev;
    });
    toast('附件已删除');
  };

  if (activeAc) {
    const rate = (Number(activeAc.taxRate) || getTaxRate(activeAc.taxCode)) / 100;
    const netAmt = Number(activeAc.amountGross || 0) / (1 + rate);
    const taxAmt = Number(activeAc.amountGross || 0) - netAmt;

    return (
      <>
        <QqtDetailShell
          title={`附加费用单详情 · ${activeAc.acNo}`}
          subtitle={activeAc.feeType}
          status={activeAc.status}
          copyValue={activeAc.acNo}
          onBack={() => { setDetailId(null); clearRouteDoc(); }}
          actions={[
            !isSupplier && activeAc.status === '待确认' && {
              label: '确认费用',
              tone: 'primary',
              icon: Check,
              onClick: () => handleConfirm(activeAc, true),
            },
            !isSupplier && activeAc.status === '待确认' && {
              label: '拒绝退回',
              tone: 'danger',
              icon: X,
              onClick: () => setRejectTarget(activeAc),
            },
            isSupplier && ['新建', '已拒绝'].includes(activeAc.status) && {
              label: '编辑',
              icon: Pencil,
              onClick: () => openEditor(activeAc),
            },
            isSupplier && ['新建', '已拒绝'].includes(activeAc.status) && {
              label: '提交采方确认',
              tone: 'primary',
              icon: Send,
              onClick: () => {
                commit(prev => {
                  const hit = prev.addCosts.find(a => a.id === activeAc.id);
                  if (hit) { hit.status = '待确认'; hit.rejectReason = ''; }
                  appendAuditLog(prev, {
                    user: actor,
                    method: 'POST /srm/addCost/submit',
                    content: `供应商提交附加费用单 ${activeAc.acNo} 待采购方确认`,
                    docNo: activeAc.acNo,
                    actionType: '提交确认',
                  });
                  return prev;
                });
                toast(`附加费用单 ${activeAc.acNo} 已提交采购方确认`);
              },
            },
            {
              label: '操作日志',
              icon: FileClock,
              onClick: () => setAuditDocNo(activeAc.acNo),
            },
            {
              label: '在线沟通',
              icon: MessageSquare,
              onClick: () => openImChat({ bizNo: activeAc.acNo, company: activeAc.supplierName, name: actor }),
            },
          ].filter(Boolean)}
        >
          <QqtTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { key: 'base', label: '费用基本信息' },
              { key: 'attach', label: '证明附件', badge: (activeAc.attachments || []).length },
            ]}
          />

          <div className="p-3.5 space-y-3">
            {activeAc.status === '已拒绝' && activeAc.rejectReason && (
              <div className="px-3 py-2 rounded bg-[#fff2f0] border border-[#ffccc7] text-[12.5px] text-[#cf1322]">
                <strong>采方拒绝原因：</strong>{activeAc.rejectReason}
              </div>
            )}

            {detailTab === 'base' ? (
              <QqtFormGrid
                editable={false}
                values={activeAc}
                onElsClick={ctx?.onElsClick}
                fields={[
                  { key: 'acNo', label: '附加费用单号', required: true },
                  { key: 'reconFlag', label: '对账状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'status', label: '确认状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'supplierEls', label: '供应商ELS账号', isEls: true },
                  { key: 'supplierName', label: '供应商名称' },
                  { key: 'feeType', label: '费用类型', required: true },
                  { key: 'company', label: '公司代码' },
                  { key: 'purchaseOrg', label: '采购组织' },
                  { key: 'refDocNo', label: '关联单据号', onClick: () => activeAc.refDocNo?.startsWith('PO') && ctx?.navigate?.('purchaseOrders', activeAc.refDocNo) },
                  { key: 'taxCode', label: '税码 / 税率', value: `${activeAc.taxCode} (${activeAc.taxRate ?? getTaxRate(activeAc.taxCode)}%)` },
                  { key: 'amountGross', label: '含税金额(CNY)', value: `¥${fmtNum(activeAc.amountGross, 4)}`, required: true },
                  { key: 'amountNet', label: '不含税金额 / 税额', value: `¥${fmtNum(netAmt, 2)} / 税 ¥${fmtNum(taxAmt, 2)}` },
                  { key: 'feeDate', label: '发生日期', value: activeAc.feeDate || TODAY },
                  { key: 'version', label: '单据版本', value: `V${activeAc.version || '1'}` },
                  { key: 'templateName', label: '单据模板' },
                  { key: 'remark', label: '费用发生事由', span: 3 },
                ]}
              />
            ) : (
              <QqtAttachmentPanel
                files={activeAc.attachments || []}
                editable={isSupplier && ['新建', '已拒绝'].includes(activeAc.status)}
                docNo={activeAc.acNo}
                bizType="附加费用证明"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => handleAttachmentAdd(activeAc, entry)}
                onDelete={raw => handleAttachmentDelete(activeAc, raw)}
              />
            )}
          </div>
        </QqtDetailShell>

        {renderModals()}
      </>
    );
  }

  function renderModals() {
    const modalRate = editModal ? getTaxRate(editModal.taxCode) : 13;
    const modalGross = Number(editModal?.amountGross || 0);
    const modalNet = modalGross / (1 + modalRate / 100);

    return (
      <>
        {editModal && (
          <QqtDialog
            open
            title={editModal.id ? `编辑附加费用单 · ${editModal.acNo}` : '新建供应商附加费用申请单'}
            width={780}
            onClose={() => setEditModal(null)}
            footer={
              <>
                <QqtButton onClick={() => setEditModal(null)}>取消</QqtButton>
                <QqtButton onClick={() => handleSave(false)}>保存草稿(新建)</QqtButton>
                <QqtButton tone="primary" icon={Send} onClick={() => handleSave(true)}>提交采方确认</QqtButton>
              </>
            }
          >
            <div className="space-y-3">
              <QqtFormGrid
                editable
                values={{ ...editModal, taxRate: modalRate }}
                onChange={(k, v) => {
                  if (k === 'taxCode') {
                    setEditModal(old => ({ ...old, taxCode: v, taxRate: getTaxRate(v) }));
                  } else {
                    setEditModal(old => ({ ...old, [k]: v }));
                  }
                }}
                fields={[
                  { key: 'feeType', label: '费用类型', type: 'select', required: true, options: ['加急空运运费', '模具分摊/改模费', '测试治具定制费', '防静电专用包装费', '返工检验人工费'] },
                  { key: 'company', label: '公司代码', type: 'select', required: true, options: companyOptions },
                  { key: 'purchaseOrg', label: '采购组织', type: 'select', required: true, options: purchaseOrgOptions },
                  { key: 'taxCode', label: '税码', type: 'select', required: true, options: TAX_CODE_OPTIONS },
                  { key: 'taxRate', label: '适用税率(%)', value: `${modalRate}%`, readOnly: true },
                  { key: 'amountGross', label: '含税金额(CNY)', type: 'number', required: true },
                  { key: 'refDocNo', label: '关联采购订单/发货单' },
                  { key: 'calcNet', label: '折算不含税 / 税额', value: `¥${fmtNum(modalNet, 2)} / 税 ¥${fmtNum(modalGross - modalNet, 2)}`, readOnly: true, span: 2 },
                  { key: 'remark', label: '费用发生说明', type: 'textarea', span: 3, placeholder: '请填写费用产生背景、客户指令单号或物流底单号' },
                ]}
              />
            </div>
          </QqtDialog>
        )}

        <QqtConfirmDialog
          open={Boolean(rejectTarget)}
          title="拒绝附加费用单"
          message={`确认退回供应商附加费用单 ${rejectTarget?.acNo}（¥${fmtNum(rejectTarget?.amountGross, 2)}）吗？`}
          description="拒绝后该费用单不会纳入库存对账，供应商可修改后重新提交。"
          tone="danger"
          confirmText="确认拒绝"
          requireReason
          reasonLabel="拒绝原因"
          reasonPlaceholder="请说明核验差异或缺少的费用证明材料..."
          onClose={() => setRejectTarget(null)}
          onConfirm={reason => handleConfirm(rejectTarget, false, reason)}
        />

        <QqtConfirmDialog
          open={Boolean(deleteTarget)}
          title="删除附加费用草稿"
          message={`确定删除附加费用单 ${deleteTarget?.acNo} 吗？`}
          tone="danger"
          confirmText="确认删除"
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => {
            const target = deleteTarget;
            commit(prev => {
              prev.addCosts = prev.addCosts.filter(a => a.id !== target.id);
              appendAuditLog(prev, {
                user: actor,
                method: 'DELETE /srm/addCost',
                content: `删除附加费用草稿 ${target.acNo}`,
                docNo: target.acNo,
                actionType: '删除草稿',
              });
              return prev;
            });
            toast('附加费用草稿已删除');
          }}
        />

        <QqtAuditLogModal
          open={Boolean(auditDocNo)}
          onClose={() => setAuditDocNo(null)}
          docNo={auditDocNo}
          logs={getDocLogs(state, auditDocNo)}
        />
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode={isSupplier ? 'SupAddCostList' : 'BuyerAddCostList'}
        caption="附加费用管理"
        rows={visibleList}
        statusField="status"
        statusTabs={ADD_COST_TABS}
        extraBanner={
          !isSupplier ? (
            <div className="px-3.5 py-2 text-[12px] text-[#0958d9] bg-[#e6f7ff] border-b border-[#91d5ff]">
              业务规则提示：附加费用单由<strong>供应商端</strong>发起申报并提交，采购端仅执行核对确认/拒绝（确认后的未对账附加费将在库存对账中自动提取计入应开票与应付金额）。
            </div>
          ) : null
        }
        queryFields={[
          { key: 'kw', label: '单号/供应商/事由', placeholder: '附加费用单号/关联单号/供应商', keys: ['acNo', 'supplierName', 'supplierEls', 'feeType', 'refDocNo', 'remark'] },
          { key: 'reconFlag', label: '对账状态', type: 'select', options: ['未对账', '已对账'] },
        ]}
        // 严格权限守卫：仅供应商端提供 +新增；采购端无 +新增按钮
        toolbarActions={({ exportCsv }) => (isSupplier ? [
          { label: '新增附加费用', tone: 'primary', icon: Plus, onClick: () => openEditor(null) },
          { label: '导出', icon: Download, onClick: () => exportCsv('附加费用列表') },
        ] : [
          { label: '导出', icon: Download, onClick: () => exportCsv('附加费用列表') },
        ])}
        columns={[
          { key: 'acNo', title: '附加费用单号', width: 155, onClick: r => { setDetailId(r.id); setDetailTab('base'); } },
          { key: 'status', title: '确认状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
          { key: 'reconFlag', title: '对账状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
          { key: 'supplierEls', title: '供应商ELS号', width: 120, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 220 },
          { key: 'feeType', title: '费用类型', width: 150 },
          { key: 'amountGross', title: '含税金额(CNY)', width: 135, type: 'number', precision: 4 },
          { key: 'taxCode', title: '税码', width: 75, align: 'center' },
          { key: 'taxRate', title: '税率%', width: 75, align: 'center', render: (v, r) => `${v ?? getTaxRate(r.taxCode)}%` },
          { key: 'refDocNo', title: '关联单号', width: 150, onClick: r => r.refDocNo?.startsWith('PO') && ctx?.navigate?.('purchaseOrders', r.refDocNo) },
          { key: 'company', title: '公司', width: 205 },
          { key: 'purchaseOrg', title: '采购组织', width: 185 },
          { key: 'remark', title: '费用说明', width: 240 },
        ]}
        actionWidth={220}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '详情', onClick: () => { setDetailId(row.id); setDetailTab('base'); } },
          !isSupplier && row.status === '待确认' && { label: '确认', onClick: () => handleConfirm(row, true) },
          !isSupplier && row.status === '待确认' && { label: '拒绝', danger: true, onClick: () => setRejectTarget(row) },
          isSupplier && ['新建', '已拒绝'].includes(row.status) && { label: '编辑', onClick: () => openEditor(row) },
          isSupplier && row.status === '新建' && { label: '删除', danger: true, icon: Trash2, onClick: () => setDeleteTarget(row) },
        ]}
      />

      {renderModals()}
    </>
  );
}
