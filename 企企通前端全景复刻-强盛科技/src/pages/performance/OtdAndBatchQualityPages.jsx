import { useMemo, useState } from 'react';
import { Download, Send } from 'lucide-react';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtDirectionBadge, QqtStatusBadge } from '../../components/StatusBadge';
import { appendAuditLog, NOW_STR, pushMessage, TODAY, useSrmStore } from '../../store/srmStore';
import { addDaysStr } from '../finance/financeHelpers';

/* ============================================================================
 * 1. 绩效报表-准时交货率（OTD 26列宽表 · 拆清绩效判定与申诉状态两列 · 采供申诉批复闭环）
 * ========================================================================== */
export function OtdReportView({ ctx, helpers }) {
  const { state, commit } = useSrmStore();
  const { isSupplier, supEls, actor, toast, openImChat } = helpers;

  const [appealModal, setAppealModal] = useState(null); // { row, reason, supplierNote }
  const [rejectConfirm, setRejectConfirm] = useState(null); // { ids, clearSelection }

  const rows = useMemo(() => {
    const all = state.performance?.otdRecords || [];
    return isSupplier ? all.filter(r => r.supplierEls === supEls) : all;
  }, [state.performance?.otdRecords, isSupplier, supEls]);

  const applyBuyerReply = (ids, accept, buyerNote = '') => {
    commit(prev => {
      prev.performance.otdRecords.forEach(rec => {
        if (ids.includes(rec.id) && rec.appealStatus === '申诉中') {
          rec.appealStatus = accept ? '申诉成功' : '申诉驳回';
          if (accept) rec.perfJudge = '合格';
          rec.approver = actor;
          rec.buyerNote = buyerNote || (accept ? '经核实属采方改版/变更原因，同意免责修正为合格' : '现场排产证据不足，维持延迟判定');
          rec.updatedDate = NOW_STR();
          appendAuditLog(prev, {
            user: actor,
            method: 'POST /srm/otd/reply',
            content: `OTD 申诉批复（${rec.noticeNo}）：${rec.appealStatus}${accept ? '，绩效判定自动修正为合格' : ''}`,
            docNo: rec.noticeNo,
            actionType: rec.appealStatus,
          });
          pushMessage(prev, {
            senderEls: '31088801',
            sender: actor,
            receiverRole: 'supplier',
            supplierEls: rec.supplierEls,
            title: `【OTD申诉${rec.appealStatus}】${rec.noticeNo}`,
            content: rec.buyerNote,
            bizType: '准时交货率申诉',
            actionType: rec.appealStatus,
            route: 'otdReport',
            docNo: rec.noticeNo,
          });
        }
      });
      return prev;
    });
    toast(
      accept
        ? `已同意 ${ids.length} 条 OTD 申诉：状态变更为【申诉成功】，绩效判定已自动修正为【合格】！`
        : `已驳回 ${ids.length} 条 OTD 申诉：状态变更为【申诉驳回】`,
      accept ? 'success' : 'warn'
    );
  };

  const handleSubmitSupplierAppeal = () => {
    if (!appealModal?.reason?.trim()) {
      toast('请填写必填项：申诉理由', 'error');
      return;
    }
    const replyWin = (state.performance?.timeWindows || []).find(
      w => w.supplierEls === appealModal.row.supplierEls && w.windowType === '绩效批复'
    );
    const replyDays = replyWin?.days ?? 3;
    const deadline = addDaysStr(TODAY, replyDays);

    commit(prev => {
      const rec = prev.performance.otdRecords.find(r => r.id === appealModal.row.id);
      if (rec) {
        rec.appealStatus = '申诉中';
        rec.appealTime = NOW_STR();
        rec.appellant = actor;
        rec.appealReason = appealModal.reason.trim();
        rec.supplierNote = appealModal.supplierNote || '';
        rec.replyDeadline = deadline;
        rec.updatedDate = NOW_STR();
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/otd/appeal',
          content: `供应商对送货通知单 ${rec.noticeNo} 发起 OTD 延期免责申诉`,
          docNo: rec.noticeNo,
          actionType: '提交OTD申诉',
        });
        pushMessage(prev, {
          senderEls: rec.supplierEls,
          sender: actor,
          receiverRole: 'buyer',
          title: `【OTD异常申诉待批复】${rec.noticeNo} (${rec.supplierName})`,
          content: `申诉理由：${rec.appealReason}（截止批复日：${deadline}）`,
          bizType: '绩效报表-准时交货率',
          actionType: '发起申诉',
          route: 'otdReport',
          docNo: rec.noticeNo,
        });
      }
      return prev;
    });
    setAppealModal(null);
    toast(`申诉已提交！状态已更新为【申诉中】，采购批复截止日期：${deadline}`);
  };

  // 独立拆清「绩效判定」与「申诉状态」两列，杜绝双徽标堆叠拥挤
  const columns = [
    { key: 'noticeNo', title: '送货通知单号', width: 155, onClick: r => ctx?.navigate?.('deliveryNotices', r.noticeNo) },
    { key: 'supplierName', title: '供应商名称', width: 215 },
    { key: 'perfJudge', title: '绩效判定', width: 95, render: v => <QqtStatusBadge value={v} /> },
    { key: 'appealStatus', title: '申诉状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
    { key: 'timeJudge', title: '时间判定', width: 90, render: v => <QqtStatusBadge value={v} /> },
    { key: 'diffDays', title: '差异天数', width: 90, type: 'number' },
    { key: 'qtyJudge', title: '数量判定', width: 90, render: v => <QqtStatusBadge value={v} /> },
    { key: 'reqQty', title: '需求数量', width: 95, type: 'number' },
    { key: 'recvQty', title: '收货数量', width: 95, type: 'number' },
    { key: 'baseDate', title: '绩效基准日期', width: 115 },
    { key: 'arrivalTime', title: '到场确认时间', width: 160 },
    { key: 'voucherNo', title: '物料凭证号', width: 150, onClick: r => ctx?.navigate?.('vouchers', r.voucherNo) },
    { key: 'postDate', title: '过账凭证日期', width: 115 },
    { key: 'replyDeadline', title: '答复截止时间', width: 115 },
    { key: 'appealTime', title: '申诉时间', width: 160 },
    { key: 'appellant', title: '申诉人', width: 120 },
    { key: 'approver', title: '批复人', width: 135 },
    { key: 'appealReason', title: '申诉理由', width: 260 },
    { key: 'moveCode', title: '移动类型', width: 85, align: 'center' },
    { key: 'direction', title: '借贷方向', width: 80, align: 'center', render: v => <QqtDirectionBadge dir={v} /> },
    { key: 'supplierNote', title: '供应商备注', width: 200 },
    { key: 'buyerNote', title: '采购备注', width: 220 },
    { key: 'updatedDate', title: '更新时间', width: 160, render: (_, r) => r.updatedDate || r.appealTime || `${r.postDate} 18:00:00` },
  ];

  return (
    <>
      <StandardListPage
        tableCode="ElsPerformanceDetailReport"
        caption={isSupplier ? '准时交货率申诉' : '绩效报表-准时交货率'}
        rows={rows}
        statusField="appealStatus"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '未申诉', label: '未申诉' },
          { key: '申诉中', label: '申诉中' },
          { key: '申诉成功', label: '申诉成功' },
          { key: '申诉驳回', label: '申诉驳回' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '供应商ELS号/名称/通知单号/凭证号', keys: ['supplierEls', 'supplierName', 'noticeNo', 'voucherNo'] },
          { key: 'perfJudge', label: '绩效判定', type: 'select', options: ['合格', '不合格'] },
        ]}
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => {
          if (isSupplier) {
            return [{ label: '导出', icon: Download, onClick: () => exportCsv('准时交货率明细') }];
          }
          const appealingSelected = selectedRows.filter(r => r.appealStatus === '申诉中');
          return [
            {
              label: '批量同意申诉',
              tone: 'primary',
              disabled: appealingSelected.length === 0,
              onClick: () => {
                applyBuyerReply(appealingSelected.map(r => r.id), true);
                clearSelection();
              },
            },
            {
              label: '批量驳回申诉',
              disabled: appealingSelected.length === 0,
              onClick: () => setRejectConfirm({ ids: appealingSelected.map(r => r.id), clearSelection }),
            },
            { label: '导出', icon: Download, onClick: () => exportCsv('OTD准时交货率报表') },
          ];
        }}
        columns={columns}
        actionWidth={isSupplier ? 145 : 195}
        rowActions={row => {
          if (isSupplier) {
            const canAppeal = row.perfJudge === '不合格' && row.appealStatus === '未申诉';
            return [
              {
                label: '申诉',
                disabled: !canAppeal,
                reason: canAppeal ? '发起异常延期免责申诉' : '仅不合格且未申诉记录允许发起申诉',
                onClick: () => setAppealModal({ row, reason: '', supplierNote: '' }),
              },
              {
                label: '沟通',
                onClick: () => openImChat({ bizNo: row.noticeNo, company: row.supplierName, name: actor }),
              },
            ];
          }
          return [
            row.appealStatus === '申诉中' && { label: '同意申诉', onClick: () => applyBuyerReply([row.id], true) },
            row.appealStatus === '申诉中' && { label: '驳回', danger: true, onClick: () => setRejectConfirm({ ids: [row.id] }) },
            {
              label: '沟通',
              onClick: () => openImChat({ bizNo: row.noticeNo, company: row.supplierName, name: actor }),
            },
          ];
        }}
      />

      {appealModal && (
        <QqtDialog
          open
          title={`准时交货率异常免责申诉 · ${appealModal.row.noticeNo}`}
          width={640}
          onClose={() => setAppealModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setAppealModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" icon={Send} onClick={handleSubmitSupplierAppeal}>提交申诉</QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <div className="bg-[#fffbe6] border border-[#ffe58f] rounded p-2.5 text-[12px] text-[#595959]">
              收货凭证 <strong>{appealModal.row.voucherNo}</strong>：基准日期 {appealModal.row.baseDate}，实际到场 {appealModal.row.arrivalTime}（延迟 {appealModal.row.diffDays} 天）。当前处于【绩效申诉】开放时间窗口内。
            </div>
            <label className="block space-y-1 text-[13px]">
              <span><em className="qqt-req-star">*</em>申诉理由：</span>
              <textarea
                rows={3}
                value={appealModal.reason}
                onChange={e => setAppealModal(old => ({ ...old, reason: e.target.value }))}
                placeholder="例如：因强盛研发ECN临时变更治具固件参数，经采购邮件确认顺延交期3天..."
                className="qqt-input w-full"
              />
            </label>
            <label className="block space-y-1 text-[13px]">
              <span>供应商举证备注：</span>
              <input
                type="text"
                value={appealModal.supplierNote}
                onChange={e => setAppealModal(old => ({ ...old, supplierNote: e.target.value }))}
                placeholder="例如：已附双方微信/邮件改期确认截图"
                className="qqt-input w-full"
              />
            </label>
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(rejectConfirm)}
        title="驳回供应商准时交货率申诉"
        message={`确定驳回选中的 ${rejectConfirm?.ids?.length || 0} 条 OTD 免责申诉吗？`}
        description="驳回后绩效判定维持【不合格】，将直接影响本期交付维度自动算分。"
        tone="danger"
        confirmText="确认驳回"
        requireReason
        reasonLabel="驳回依据"
        reasonPlaceholder="请输入驳回依据，维持原延迟不合格判定..."
        onClose={() => setRejectConfirm(null)}
        onConfirm={reason => {
          applyBuyerReply(rejectConfirm.ids, false, reason);
          rejectConfirm.clearSelection?.();
        }}
      />
    </>
  );
}

/* ============================================================================
 * 2. 批次质检明细（batchQualityReport · 16列只读底表，联动凭证与来料检测）
 * ========================================================================== */
export function BatchQualityReportView({ ctx }) {
  const { state } = useSrmStore();

  const rows = useMemo(() => {
    return (state.vouchers || [])
      .filter(v => v.moveCode === '101')
      .map(v => {
        const ck = (state.incomingChecks || []).find(c => c.voucherNo === v.voucherNo);
        const passQty = ck ? ck.passQty : v.qty;
        const failQty = ck ? ck.failQty : 0;
        const rate = v.qty > 0 ? ((passQty / v.qty) * 100).toFixed(2) : '100.00';
        return {
          id: `BQR-${v.id}`,
          moveCode: v.moveCode,
          voucherNo: v.voucherNo,
          lineNo: v.lineNo || 1,
          voucherStatus: v.status,
          checkNo: ck?.checkNo || '免检直入',
          ckStatus: ck?.status || '免检放行',
          materialCode: v.materialCode,
          materialName: v.materialName,
          qty: v.qty,
          passQty,
          failQty,
          passRate: `${rate}%`,
          voucherDate: v.voucherDate,
          supplierEls: v.supplierEls,
          supplierName: v.supplierName,
          factory: v.factory,
          purchaseOrg: v.purchaseOrg,
          purchaseGroup: 'Z01_IC与功率半导体组',
        };
      });
  }, [state.vouchers, state.incomingChecks]);

  return (
    <StandardListPage
      tableCode="ElsQualityDetailReport"
      caption="批次质检明细"
      rows={rows}
      queryFields={[
        { key: 'kw', label: '关键字', placeholder: '供应商名称/ELS/凭证号/料号', keys: ['supplierEls', 'supplierName', 'voucherNo', 'materialCode', 'materialName'] },
        { key: 'voucherDate', label: '凭证日期', type: 'dateRange', field: 'voucherDate' },
      ]}
      toolbarActions={({ exportCsv }) => [
        { label: '导出', icon: Download, onClick: () => exportCsv('批次质检明细底表') },
      ]}
      columns={[
        { key: 'moveCode', title: '移动类型', width: 85, align: 'center' },
        { key: 'voucherNo', title: '凭证号', width: 155, onClick: r => ctx?.navigate?.('vouchers', r.voucherNo) },
        { key: 'lineNo', title: '凭证行号', width: 85, align: 'center' },
        { key: 'voucherStatus', title: '凭证状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
        { key: 'checkNo', title: '检验单号', width: 150, onClick: r => r.checkNo.startsWith('CK') && ctx?.navigate?.('incomingChecks', r.checkNo) },
        { key: 'ckStatus', title: '检验单状态', width: 110, render: v => <QqtStatusBadge value={v} /> },
        { key: 'materialCode', title: '物料编码', width: 140 },
        { key: 'materialName', title: '物料名称', width: 215 },
        { key: 'qty', title: '凭证数量', width: 100, type: 'number' },
        { key: 'passQty', title: '合格数量', width: 100, type: 'number' },
        { key: 'failQty', title: '不良数量', width: 95, type: 'number' },
        {
          key: 'passRate',
          title: '来料合格率',
          width: 110,
          align: 'right',
          render: v => <strong className={`font-mono ${parseFloat(v) < 95 ? 'text-[#cf1322]' : 'text-[#389e0d]'}`}>{v}</strong>,
        },
        { key: 'voucherDate', title: '凭证日期', width: 115 },
        { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
        { key: 'supplierName', title: '供应商名称', width: 215 },
        { key: 'factory', title: '工厂', width: 185 },
        { key: 'purchaseOrg', title: '采购组织', width: 185 },
        { key: 'purchaseGroup', title: '采购组', width: 165 },
      ]}
      onElsClick={ctx?.onElsClick}
    />
  );
}
