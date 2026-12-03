import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { QqtFormGrid } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { appendAuditLog, useSrmStore } from '../../store/srmStore';
import { getDocLogs } from './financeHelpers';

/* ============================================================================
 * 采购方开票信息（完整宽表，支持增删改查、组织联动与审计记录）
 * ========================================================================== */
export function BuyerInvoiceProfilesView({ helpers }) {
  const { state, commit } = useSrmStore();
  const { isSupplier, actor, toast, companyOptions, purchaseOrgOptions, purchaseGroupOptions } = helpers;

  const [modal, setModal] = useState(null); // { mode: 'create' | 'edit' | 'view', data }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [auditRow, setAuditRow] = useState(null);

  const rows = state.invoiceProfiles?.buyer || [];

  const openEditor = (mode, row) => {
    setModal({
      mode,
      data: row ? { ...row } : {
        id: null,
        elsAccount: state.tenant?.elsAccount || '31088801',
        companyName: state.tenant?.companyName || '深圳强盛科技股份有限公司',
        company: companyOptions[0],
        purchaseOrg: purchaseOrgOptions[0],
        purchaseGroup: purchaseGroupOptions[0]?.split('_')[0] || 'Z01',
        taxNo: '91440300MA5QST8801',
        regAddress: '深圳市南山区粤海街道高新南九道强盛科技大厦18F',
        regPhone: '0755-86998801',
        bankName: '招商银行深圳高新园支行',
        bankAccount: '7559482019880101',
        owner: actor,
        pushMode: '邮箱+手机',
        pushMobile: '13823508805',
        pushEmail: 'ap-invoice@qstech.com',
        createdBy: actor,
      },
    });
  };

  const handleSave = () => {
    const d = modal.data;
    if (!d.taxNo?.trim() || !d.companyName?.trim() || !d.bankName?.trim() || !d.bankAccount?.trim()) {
      toast('请完善必填项：公司名称、纳税人识别号、开户银行及银行账号', 'error');
      return;
    }
    commit(prev => {
      if (!prev.invoiceProfiles) prev.invoiceProfiles = { buyer: [] };
      if (modal.mode === 'edit') {
        prev.invoiceProfiles.buyer = prev.invoiceProfiles.buyer.map(x => (x.id === d.id ? d : x));
      } else {
        prev.invoiceProfiles.buyer.unshift({ ...d, id: `BIP-${Date.now()}`, createdBy: actor });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/invoiceProfile/save',
        content: `${modal.mode === 'edit' ? '编辑' : '新增'}采购方开票抬头 ${d.companyName}（税号 ${d.taxNo}）`,
        docNo: d.taxNo,
        actionType: modal.mode === 'edit' ? '编辑开票抬头' : '新增开票抬头',
      });
      return prev;
    });
    setModal(null);
    toast(modal.mode === 'edit' ? '采购方开票信息已更新' : '已新增采购方开票抬头资料');
  };

  const pgCodes = useMemo(
    () => purchaseGroupOptions.map(x => (typeof x === 'string' ? x.split('_')[0] : x.value || x)),
    [purchaseGroupOptions]
  );

  return (
    <>
      <StandardListPage
        tableCode="BuyerInvoiceProfileList"
        caption="采购方开票信息"
        rows={rows}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '纳税人识别号/公司名称/开户行', keys: ['taxNo', 'companyName', 'company', 'bankName'] },
        ]}
        toolbarActions={({ exportCsv }) => (isSupplier ? [
          { label: '导出', icon: Download, onClick: () => exportCsv('采购方开票信息') },
        ] : [
          { label: '+ 新增', tone: 'primary', onClick: () => openEditor('create') },
          { label: '导出', icon: Download, onClick: () => exportCsv('采购方开票信息') },
        ])}
        columns={[
          { key: 'elsAccount', title: '采购商ELS账号', width: 125 },
          { key: 'companyName', title: '采购方公司名称', width: 215 },
          { key: 'company', title: '公司', width: 215 },
          { key: 'purchaseOrg', title: '采购组织', width: 185 },
          { key: 'purchaseGroup', title: '采购组', width: 90, align: 'center' },
          { key: 'taxNo', title: '纳税人识别号', width: 180 },
          { key: 'regAddress', title: '注册地址', width: 260 },
          { key: 'regPhone', title: '注册电话', width: 135 },
          { key: 'bankName', title: '开户银行', width: 190 },
          { key: 'bankAccount', title: '银行账号', width: 175 },
          { key: 'owner', title: '采购方负责人', width: 135 },
          { key: 'pushMode', title: '推送方式', width: 105 },
          { key: 'pushMobile', title: '推送手机', width: 125 },
          { key: 'pushEmail', title: '推送邮箱', width: 180 },
          { key: 'createdBy', title: '创建人', width: 130 },
        ]}
        actionWidth={isSupplier ? 90 : 200}
        rowActions={row => (isSupplier ? [
          { label: '查看', onClick: () => openEditor('view', row) },
        ] : [
          { label: '查看', onClick: () => openEditor('view', row) },
          { label: '编辑', onClick: () => openEditor('edit', row) },
          { label: '删除', danger: true, onClick: () => setDeleteTarget(row) },
          { label: '记录', onClick: () => setAuditRow(row) },
        ])}
      />

      {modal && (
        <QqtDialog
          open={Boolean(modal)}
          title={modal.mode === 'view' ? '查看采购方开票信息' : modal.mode === 'edit' ? '编辑采购方开票信息' : '新增采购方开票信息'}
          width={800}
          onClose={() => setModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setModal(null)}>{modal.mode === 'view' ? '关闭' : '取消'}</QqtButton>
              {modal.mode !== 'view' && <QqtButton tone="primary" onClick={handleSave}>保存</QqtButton>}
            </>
          }
        >
          <QqtFormGrid
            editable={modal.mode !== 'view'}
            values={modal.data}
            onChange={(k, v) => setModal(old => ({ ...old, data: { ...old.data, [k]: v } }))}
            fields={[
              { key: 'company', label: '公司', type: 'select', required: true, options: companyOptions },
              { key: 'purchaseOrg', label: '采购组织', type: 'select', options: purchaseOrgOptions },
              { key: 'purchaseGroup', label: '采购组', type: 'select', options: pgCodes },
              { key: 'companyName', label: '采购方公司名称', required: true },
              { key: 'taxNo', label: '纳税人识别号', required: true },
              { key: 'regPhone', label: '注册电话' },
              { key: 'bankName', label: '开户银行', required: true },
              { key: 'bankAccount', label: '银行账号', required: true },
              { key: 'owner', label: '采购方负责人' },
              { key: 'pushMode', label: '电子票推送方式', type: 'select', options: ['邮箱+手机', '邮箱', '手机'] },
              { key: 'pushMobile', label: '推送手机' },
              { key: 'pushEmail', label: '推送邮箱' },
              { key: 'regAddress', label: '注册地址', span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除采购方开票信息"
        message={`确定删除 ${deleteTarget?.companyName}（税号 ${deleteTarget?.taxNo}）的开票抬头配置吗？`}
        tone="danger"
        confirmText="确认删除"
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          commit(prev => {
            prev.invoiceProfiles.buyer = prev.invoiceProfiles.buyer.filter(x => x.id !== target.id);
            appendAuditLog(prev, {
              user: actor,
              method: 'DELETE /srm/invoiceProfile',
              content: `删除采购方开票信息：${target.companyName}（${target.taxNo}）`,
              docNo: target.taxNo,
              actionType: '删除开票抬头',
            });
            return prev;
          });
          toast('开票信息记录已删除');
        }}
      />

      <QqtAuditLogModal
        open={Boolean(auditRow)}
        onClose={() => setAuditRow(null)}
        docNo={auditRow?.taxNo}
        title="采购方开票抬头维护记录"
        logs={
          auditRow
            ? (getDocLogs(state, auditRow.taxNo).length
              ? getDocLogs(state, auditRow.taxNo)
              : [{ action: '维护生效', detail: `税号 ${auditRow.taxNo} 开户行 ${auditRow.bankName} 生效启用`, actor: auditRow.createdBy || actor, time: '2026-01-15 09:00:00' }])
            : []
        }
      />
    </>
  );
}

/* ============================================================================
 * 销售方开票信息（采购端严格只读无新增，自动映射供应商税号与银行资料）
 * ========================================================================== */
export function SellerInvoiceProfilesView({ ctx }) {
  const { state } = useSrmStore();
  const [viewRow, setViewRow] = useState(null);

  const rows = useMemo(() => {
    return (state.suppliers || []).map(sup => ({
      id: `SIP-${sup.elsAccount}`,
      supplierEls: sup.elsAccount,
      supplierName: sup.name,
      taxNo: sup.creditCode || `91440300MA5SUP${sup.elsAccount.slice(-4)}`,
      regAddress: sup.regAddress || '广东省深圳市高新产业园区',
      regPhone: sup.regMobile || '0755-88291000',
      bankName: sup.bankName || '招商银行深圳分行',
      bankAccount: sup.bankAccount || `755900${sup.elsAccount}`,
      reviewer: sup.updatedBy || 'wangfang_王芳',
      stage: sup.stage,
    }));
  }, [state.suppliers]);

  return (
    <>
      <StandardListPage
        tableCode="SellerInvoiceProfileList"
        caption="销售方开票信息"
        rows={rows}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '纳税人识别号/供应商名称/ELS', keys: ['taxNo', 'supplierEls', 'supplierName', 'bankName'] },
        ]}
        // 严格只读守卫：无 +新增 按钮
        toolbarActions={({ exportCsv }) => [
          { label: '导出', icon: Download, onClick: () => exportCsv('销售方开票信息') },
        ]}
        columns={[
          { key: 'supplierEls', title: '供应商ELS账号', width: 130, isEls: true },
          { key: 'supplierName', title: '供应商名称', width: 230 },
          { key: 'taxNo', title: '纳税人识别号', width: 190 },
          { key: 'regAddress', title: '注册地址', width: 280 },
          { key: 'regPhone', title: '注册电话', width: 135 },
          { key: 'bankName', title: '开户银行', width: 200 },
          { key: 'bankAccount', title: '银行账号', width: 185 },
          { key: 'reviewer', title: '复核人', width: 140 },
        ]}
        actionWidth={95}
        onElsClick={ctx?.onElsClick}
        rowActions={row => [
          { label: '查看', onClick: () => setViewRow(row) },
        ]}
      />

      {viewRow && (
        <QqtDialog
          open={Boolean(viewRow)}
          title="销售方开票资料详情（企业档案自动同步 · 只读）"
          width={720}
          onClose={() => setViewRow(null)}
          footer={<QqtButton tone="primary" onClick={() => setViewRow(null)}>关闭</QqtButton>}
        >
          <QqtFormGrid
            editable={false}
            values={viewRow}
            onElsClick={ctx?.onElsClick}
            fields={[
              { key: 'supplierEls', label: '供应商ELS账号', isEls: true },
              { key: 'supplierName', label: '供应商名称' },
              { key: 'stage', label: '供应商阶段' },
              { key: 'taxNo', label: '纳税人识别号', required: true },
              { key: 'bankName', label: '开户银行', required: true },
              { key: 'bankAccount', label: '银行账号', required: true },
              { key: 'regPhone', label: '注册电话' },
              { key: 'reviewer', label: '采购复核人' },
              { key: 'syncSource', label: '数据来源', value: '供应商企业主数据变更自动同步' },
              { key: 'regAddress', label: '税务登记地址', span: 3 },
            ]}
          />
        </QqtDialog>
      )}
    </>
  );
}
