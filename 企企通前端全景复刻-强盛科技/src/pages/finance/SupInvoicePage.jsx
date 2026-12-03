import { useMemo, useState } from 'react';
import { Download, ScanLine, Send } from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtFormGrid, QqtSteps } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { fmtNum, QqtStatusBadge } from '../../components/StatusBadge';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import { NOW_STR, TODAY, useSrmStore } from '../../store/srmStore';

const SUP_INVOICE_TABS = [
  { key: 'ALL', label: '全部' },
  { key: '新建', label: '新建' },
  { key: '待确认', label: '待确认' },
  { key: '已确认', label: '已确认' },
  { key: '已驳回', label: '已驳回', match: r => r.status === '已驳回' || r.status === '已退回' },
  { key: '变更待确认', label: '变更待确认' },
  { key: '变更已确认', label: '变更已确认' },
  { key: '变更已驳回', label: '变更已驳回' },
];

export function SupInvoicesView({ ctx, helpers }) {
  const { state, commit, dispatch } = useSrmStore();
  const { isSupplier, supEls, actor, toast, openPreview } = helpers;

  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [viewInv, setViewInv] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [wizardFiles, setWizardFiles] = useState([]);

  const eligibleRecons = useMemo(() => {
    const all = state.reconciliations || [];
    const list = isSupplier ? all.filter(r => r.supplierEls === supEls) : all;
    return list.filter(r => ['待开票', '待供应商确认', '发票待确认'].includes(r.status));
  }, [state.reconciliations, isSupplier, supEls]);

  const [invForm, setInvForm] = useState({
    reconId: '',
    invCode: '044032600881',
    invNo: '26890312',
    invDate: TODAY,
    invType: '增值税专用发票(数电票)',
    amountGross: 101500,
    taxRate: 13,
  });

  const rows = useMemo(() => {
    const list = [];
    for (const rec of state.reconciliations || []) {
      if (isSupplier && rec.supplierEls !== supEls) continue;
      const rate = (Number(rec.taxRate) || 13) / 100;
      (rec.invoices || []).forEach((inv, i) => {
        const gross = Number(inv.amountGross) || 0;
        const net = gross / (1 + rate);
        list.push({
          id: `RINV-${rec.id}-${i}`,
          reconId: rec.id,
          reconNo: rec.reconNo,
          buyerEls: state.tenant?.elsAccount || '31088801',
          supplierEls: rec.supplierEls,
          supplierName: rec.supplierName,
          seqNo: i + 1,
          invCode: inv.invCode || '044002600111',
          invNo: inv.invNo,
          invDate: inv.invDate || TODAY,
          invType: '增值税专用发票',
          amountGross: gross,
          taxAmount: Number((gross - net).toFixed(4)),
          taxLabel: `${rec.taxCode || 'J13'} / ${rec.taxRate ?? 13}%`,
          status: inv.status === '已退回' ? '已驳回' : (inv.status || '待确认'),
          sendStatus: inv.status === '新建' ? '未发送' : '已发送',
          items: rec.voucherItems || [],
        });
      });
    }
    for (const draft of state.supDraftInvoices || []) {
      if (isSupplier && draft.supplierEls !== supEls) continue;
      list.unshift(draft);
    }
    return list;
  }, [state.reconciliations, state.supDraftInvoices, state.tenant?.elsAccount, isSupplier, supEls]);

  useDocRouteSync(
    ctx,
    rows,
    (r, id) => r.id === id || r.invNo === id,
    hit => setViewInv(hit),
    () => setViewInv(null)
  );

  const openNewInvoiceWizard = withOcr => {
    const defRec = eligibleRecons[0] || (state.reconciliations || []).find(r => !isSupplier || r.supplierEls === supEls);
    const autoNo = String(26950000 + Math.floor(Math.random() * 45000));
    setInvForm({
      reconId: defRec?.id || '',
      invCode: withOcr ? '044032600998' : '044032600881',
      invNo: autoNo,
      invDate: TODAY,
      invType: '增值税专用发票(数电票)',
      amountGross: defRec?.shouldInvoiceAmount || 101500,
      taxRate: defRec?.taxRate || 13,
    });
    setWizardFiles([{
      id: `INVF-${Date.now()}`,
      name: `数电专票_${autoNo}_91440300MA5QST8801.pdf`,
      fileType: '数电专票PDF/OFD',
      size: 251904,
      uploader: actor,
      uploadTime: NOW_STR(),
      remark: withOcr ? 'OCR识别自动挂载' : '系统模板归档',
    }]);
    setStep(withOcr ? 1 : 0);
    setWizardOpen(true);
    if (withOcr) {
      toast(`数电专票 OCR 自动填单完成（发票号 ${autoNo}），已自动匹配对账单 ${defRec?.reconNo || ''}`);
    }
  };

  const selectedReconObj = (state.reconciliations || []).find(r => r.id === invForm.reconId);

  const handleFinishWizard = sendNow => {
    const gross = Number(invForm.amountGross) || 0;
    if (!invForm.invNo?.trim() || !invForm.invCode?.trim()) {
      toast('请填写完整的发票代码和发票号码', 'error');
      return;
    }
    if (gross <= 0) {
      toast('发票含税总金额必须大于 0', 'error');
      return;
    }
    try {
      if (sendNow) {
        if (!selectedReconObj) {
          toast('发送确认前请选择关联对账单', 'error');
          return;
        }
        if (selectedReconObj.status === '待供应商确认') {
          dispatch({ type: 'CONFIRM_RECONCILIATION', id: selectedReconObj.id, accept: true, side: 'supplier', actor });
        }
        dispatch({
          type: 'SUBMIT_RECON_INVOICE',
          id: selectedReconObj.id,
          invCode: invForm.invCode,
          invNo: invForm.invNo,
          invDate: invForm.invDate,
          amountGross: gross,
          saveDraftOnly: false,
          actor,
        });
        setWizardOpen(false);
        toast(`专票 ${invForm.invNo} 已关联对账单 ${selectedReconObj.reconNo} 发送强盛财务确认！`);
      } else {
        const rate = (Number(invForm.taxRate) || 13) / 100;
        commit(prev => {
          if (!prev.supDraftInvoices) prev.supDraftInvoices = [];
          prev.supDraftInvoices.unshift({
            id: `DINV-${Date.now()}`,
            reconId: selectedReconObj?.id || '',
            reconNo: selectedReconObj?.reconNo || '待关联',
            buyerEls: prev.tenant?.elsAccount || '31088801',
            supplierEls: supEls,
            seqNo: 1,
            invCode: invForm.invCode,
            invNo: invForm.invNo,
            invDate: invForm.invDate,
            invType: invForm.invType,
            amountGross: gross,
            taxAmount: Number((gross - gross / (1 + rate)).toFixed(4)),
            taxLabel: `J${invForm.taxRate || 13} / ${invForm.taxRate || 13}%`,
            status: '新建',
            sendStatus: '未发送',
            items: selectedReconObj?.voucherItems || [],
          });
          return prev;
        });
        setWizardOpen(false);
        toast(`发票草稿 ${invForm.invNo} 已保存至【新建】列表`);
      }
    } catch (err) {
      toast(err.message || '提交发票失败', 'error');
    }
  };

  return (
    <>
      <StandardListPage
        tableCode="SupInvoiceManageList"
        caption="发票管理"
        rows={rows}
        statusField="status"
        statusTabs={SUP_INVOICE_TABS}
        queryFields={[
          { key: 'kw', label: '发票号码/对账单号', placeholder: '请输入发票号、代码或对账单号', keys: ['invNo', 'invCode', 'reconNo'] },
          { key: 'invDate', label: '开票日期', type: 'dateRange', field: 'invDate' },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '+ 新增', tone: 'primary', onClick: () => openNewInvoiceWizard(false) },
          { label: 'OCR识别新建', icon: ScanLine, onClick: () => openNewInvoiceWizard(true) },
          { label: '导出', icon: Download, onClick: () => exportCsv('供应商发票列表') },
        ]}
        columns={[
          { key: 'buyerEls', title: '采购方ELS号', width: 115 },
          { key: 'supplierEls', title: '供应商ELS号', width: 120 },
          { key: 'seqNo', title: '发票序号', width: 85, align: 'center' },
          { key: 'reconNo', title: '关联对账单号', width: 155, onClick: r => r.reconId && ctx?.navigate?.('reconciliations', r.reconId) },
          { key: 'invCode', title: '发票代码', width: 135 },
          { key: 'invNo', title: '发票号码', width: 135, onClick: r => setViewInv(r) },
          { key: 'invType', title: '发票类型', width: 150 },
          { key: 'invDate', title: '开票时间', width: 115 },
          { key: 'amountGross', title: '发票总金额', width: 135, type: 'number', precision: 4 },
          { key: 'taxAmount', title: '税额', width: 120, type: 'number', precision: 4 },
          { key: 'taxLabel', title: '税码/税率', width: 100, align: 'center' },
          { key: 'status', title: '单据状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
          { key: 'sendStatus', title: '发送状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
        ]}
        actionWidth={195}
        rowActions={row => [
          { label: '查看', onClick: () => setViewInv(row) },
          row.sendStatus === '未发送' && {
            label: '发送确认',
            onClick: () => {
              try {
                if (row.reconId) {
                  dispatch({
                    type: 'SUBMIT_RECON_INVOICE',
                    id: row.reconId,
                    invCode: row.invCode,
                    invNo: row.invNo,
                    invDate: row.invDate,
                    amountGross: row.amountGross,
                    saveDraftOnly: false,
                    actor,
                  });
                }
                commit(prev => {
                  prev.supDraftInvoices = (prev.supDraftInvoices || []).filter(d => d.id !== row.id);
                  return prev;
                });
                toast(`发票 ${row.invNo} 已发送采购方确认！`);
              } catch (err) {
                toast(err.message || '发送确认失败', 'error');
              }
            },
          },
          {
            label: '删除',
            danger: true,
            disabled: row.sendStatus !== '未发送',
            reason: '仅新建/未发送发票允许删除',
            onClick: () => setDeleteTarget(row),
          },
        ]}
      />

      {wizardOpen && (
        <QqtDialog
          open={wizardOpen}
          title="新建增值税专用发票向导（支持数电专票 OCR 识别）"
          width={920}
          onClose={() => setWizardOpen(false)}
          footer={
            <div className="w-full flex items-center justify-between">
              <QqtButton
                icon={ScanLine}
                onClick={() => {
                  const autoNo = `264491${Math.floor(1000 + Math.random() * 8999)}`;
                  setInvForm(old => ({
                    ...old,
                    invCode: '044032600998',
                    invNo: autoNo,
                    amountGross: selectedReconObj?.shouldInvoiceAmount || old.amountGross,
                  }));
                  toast(`OCR 自动识别票面成功：发票号 ${autoNo}`);
                }}
              >
                OCR识别填充票头
              </QqtButton>
              <div className="flex items-center gap-2">
                <QqtButton onClick={() => setWizardOpen(false)}>取消</QqtButton>
                {step > 0 && <QqtButton onClick={() => setStep(s => s - 1)}>上一步</QqtButton>}
                {step < 3 ? (
                  <QqtButton tone="primary" onClick={() => setStep(s => s + 1)}>下一步</QqtButton>
                ) : (
                  <>
                    <QqtButton onClick={() => handleFinishWizard(false)}>保存新建草稿</QqtButton>
                    <QqtButton tone="primary" icon={Send} onClick={() => handleFinishWizard(true)}>完成并发送确认</QqtButton>
                  </>
                )}
              </div>
            </div>
          }
        >
          <div className="-mx-[22px] -mt-[18px] mb-4">
            <QqtSteps steps={['① 基本信息', '② 物料明细(关联对账单)', '③ 电子票附件', '④ 完成提交']} current={step} onStepClick={setStep} />
          </div>

          {step === 0 && (
            <QqtFormGrid
              editable
              values={invForm}
              onChange={(k, v) => {
                if (k === 'reconId') {
                  const rec = (state.reconciliations || []).find(r => r.id === v);
                  setInvForm(old => ({
                    ...old,
                    reconId: v,
                    amountGross: rec?.shouldInvoiceAmount || old.amountGross,
                    taxRate: rec?.taxRate || 13,
                  }));
                } else {
                  setInvForm(old => ({ ...old, [k]: v }));
                }
              }}
              fields={[
                { key: 'buyerEls', label: '采购方ELS号', value: `${state.tenant?.elsAccount || '31088801'}_${state.tenant?.companyName || '深圳强盛科技股份有限公司'}`, readOnly: true },
                {
                  key: 'reconId',
                  label: '选择对账单',
                  type: 'select',
                  required: true,
                  options: (state.reconciliations || [])
                    .filter(r => (!isSupplier || r.supplierEls === supEls) && r.status !== '已作废')
                    .map(r => ({ value: r.id, label: `${r.reconNo} (应开票 ¥${fmtNum(r.shouldInvoiceAmount, 2)} · ${r.status})` })),
                },
                { key: 'invType', label: '发票类型', type: 'select', required: true, options: ['增值税专用发票(数电票)', '增值税专用发票(纸质)', '增值税普通发票'] },
                { key: 'invCode', label: '发票代码', required: true },
                { key: 'invNo', label: '发票号码', required: true },
                { key: 'invDate', label: '开票时间', type: 'date', required: true },
                { key: 'amountGross', label: '发票总金额(含税)', type: 'number', required: true },
                { key: 'creator', label: '创建人', value: actor, readOnly: true },
                { key: 'sendState', label: '发送状态', value: '未发送', readOnly: true },
              ]}
            />
          )}

          {step === 1 && (
            <div className="space-y-2.5">
              <div className="text-[12px] text-[#595959]">
                已关联对账单 <strong>{selectedReconObj?.reconNo || '—'}</strong>（应开票金额：¥{fmtNum(selectedReconObj?.shouldInvoiceAmount || invForm.amountGross, 2)}）
              </div>
              <QqtDataTable
                caption="发票物料明细行"
                selectable={false}
                hidePagination
                rows={(selectedReconObj?.voucherItems || []).map(vi => ({
                  ...vi,
                  priceNet: Number(vi.priceGross) / (1 + (Number(invForm.taxRate) || 13) / 100),
                }))}
                rowKey={(r, i) => `${r.voucherNo}_${i}`}
                columns={[
                  { key: 'poNo', title: '订单号', width: 155 },
                  { key: 'materialCode', title: '物料编号', width: 140 },
                  { key: 'materialName', title: '物料名称', width: 220 },
                  { key: 'voucherNo', title: '项目文本(凭证号)', width: 160 },
                  { key: 'priceNet', title: '不含税单价', width: 120, type: 'number', precision: 4 },
                  { key: 'priceGross', title: '含税单价', width: 120, type: 'number', precision: 4 },
                  { key: 'amountGross', title: '分行含税金额', width: 135, type: 'number', precision: 4 },
                ]}
              />
            </div>
          )}

          {step === 2 && (
            <QqtAttachmentPanel
              files={wizardFiles}
              editable
              docNo={invForm.invNo}
              bizType="增值税专用发票"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => setWizardFiles(old => [...old, entry])}
              onDelete={raw => setWizardFiles(old => old.filter(x => x.id !== raw.id))}
            />
          )}

          {step === 3 && (
            <div className="bg-[#f6ffed] border border-[#b7eb8f] rounded p-4 space-y-2 text-[13px]">
              <div className="font-semibold text-[#389e0d]">增值税专用发票三单匹配校验通过</div>
              <div>发票代码/号码：<strong className="font-mono">{invForm.invCode} / {invForm.invNo}</strong></div>
              <div>
                关联对账单：<strong>{selectedReconObj?.reconNo || '—'}</strong> · 价税合计：
                <strong className="text-[#cf1322]">¥{fmtNum(invForm.amountGross, 2)}</strong>
              </div>
              <div className="text-[12px] text-[#595959]">已挂载 {wizardFiles.length} 份电子票原件附件，发送后将直推送强盛财务AP核验。</div>
            </div>
          )}
        </QqtDialog>
      )}

      {viewInv && (
        <QqtDialog
          open={Boolean(viewInv)}
          title={`增值税专用发票详情 · ${viewInv.invNo}`}
          width={740}
          onClose={() => setViewInv(null)}
          footer={
            <>
              <QqtButton onClick={() => openPreview({ name: `数电专票_${viewInv.invNo}.pdf`, fileType: '数电专票PDF', docNo: viewInv.reconNo })}>
                预览电子票面
              </QqtButton>
              <QqtButton tone="primary" onClick={() => setViewInv(null)}>关闭</QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable={false}
            values={viewInv}
            fields={[
              { key: 'invCode', label: '发票代码' },
              { key: 'invNo', label: '发票号码', required: true },
              { key: 'invDate', label: '开票日期', required: true },
              { key: 'reconNo', label: '关联对账单号', onClick: () => viewInv.reconId && ctx?.navigate?.('reconciliations', viewInv.reconId) },
              { key: 'amountGross', label: '发票含税总额', value: fmtNum(viewInv.amountGross, 4), required: true },
              { key: 'taxAmount', label: '增值税税额', value: fmtNum(viewInv.taxAmount, 4) },
              { key: 'buyerTitle', label: '购买方名称', value: state.tenant?.companyName || '深圳强盛科技股份有限公司' },
              { key: 'status', label: '确认状态', render: () => <QqtStatusBadge value={viewInv.status} /> },
              { key: 'sendStatus', label: '发送状态', render: () => <QqtStatusBadge value={viewInv.sendStatus} /> },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除发票草稿"
        message={`确定删除未发送发票草稿 ${deleteTarget?.invNo} 吗？`}
        tone="danger"
        confirmText="确认删除"
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          commit(prev => {
            prev.supDraftInvoices = (prev.supDraftInvoices || []).filter(d => d.id !== target.id);
            return prev;
          });
          toast('未发送发票草稿已删除');
        }}
      />
    </>
  );
}
