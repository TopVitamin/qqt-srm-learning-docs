import { useMemo, useState } from 'react';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { QqtFormGrid } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAuditLogModal } from '../../components/AuditLogModal';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog, getActor, NOW_STR, selectOrgOptions, useSrmStore,
} from '../../store/srmStore';
import { getDocLogs } from './LogisticsModals';

export function DeliveryAddressesPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);

  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);
  const companyNames = useMemo(() => {
    const names = orgOpts.companies.map(o => o.name);
    return names.length ? names : ['深圳强盛科技股份有限公司', '东莞强盛智能制造有限公司'];
  }, [orgOpts.companies]);

  const [addrModal, setAddrModal] = useState(() => {
    if (!ctx?.docId) return null;
    const hit = state.deliveryAddresses.find(a => a.id === ctx.docId || a.orgName === ctx.docId);
    return hit ? { mode: 'view', form: structuredClone(hit) } : null;
  });
  const [recordRow, setRecordRow] = useState(null);
  const [confirmDlg, setConfirmDlg] = useState(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.deliveryAddresses,
    (a, id) => a.id === id || a.orgName === id,
    hit => setAddrModal({ mode: 'view', form: structuredClone(hit) }),
    () => setAddrModal(null)
  );

  const resolveOrgNameOptions = orgType => {
    let list = [];
    if (orgType === '库存地点') list = orgOpts.storageLocations.map(o => o.value);
    else if (orgType === '工厂') list = orgOpts.factories.map(o => o.value);
    else if (orgType === '公司') list = orgOpts.companies.map(o => o.value);
    else if (orgType === '采购组织') list = orgOpts.purchaseOrgs.map(o => o.value);
    else list = [...orgOpts.purchaseGroups.map(o => o.value), ...orgOpts.factories.map(o => o.value), ...orgOpts.storageLocations.map(o => o.value)];

    if (!list.length) {
      list = [
        'K01_塘厦电子元器件恒温中心仓',
        'K02_塘厦锂电芯防爆专库',
        'CK_FG_成品与彩盒包材立体仓',
        'D01_东莞塘厦智能制造一厂',
        'D02_深圳光明精密电子二厂',
        'G01_深圳强盛科技股份有限公司',
      ];
    }
    return list;
  };

  const openNewAddr = () => {
    const defaultLoc = orgOpts.storageLocations[2]?.value || orgOpts.storageLocations[0]?.value || 'CK_FG_成品与彩盒包材立体仓';
    setAddrModal({
      mode: 'create',
      form: {
        id: `ADDR-${Date.now()}`,
        orgType: '库存地点',
        orgName: defaultLoc,
        company: companyNames[1] || companyNames[0],
        address: '广东省东莞市塘厦镇科苑城强盛智能制造产业园B2栋立体仓3号门',
        receiver: '李峰',
        phone: '13823508803',
        createdBy: actor,
        createdDate: NOW_STR(),
        updatedBy: actor,
        updatedDate: NOW_STR(),
      },
    });
  };

  const buildAddressLogs = row => {
    if (!row) return [];
    const audit = getDocLogs(state, row.id);
    if (audit.length) return audit;
    return [
      { action: '最近维护更新', detail: `收货人：${row.receiver} (${row.phone}) · ${row.address}`, actor: row.updatedBy, time: row.updatedDate },
      { action: '新建地址档案', detail: `${row.orgType} ${row.orgName} · ${row.address}`, actor: row.createdBy, time: row.createdDate },
    ];
  };

  const currentOrgOptions = addrModal ? resolveOrgNameOptions(addrModal.form.orgType) : [];
  const mergedOrgOptions = addrModal?.form?.orgName && !currentOrgOptions.includes(addrModal.form.orgName)
    ? [addrModal.form.orgName, ...currentOrgOptions]
    : currentOrgOptions;

  return (
    <>
      <StandardListPage
        tableCode="DeliveryOrderAddressList"
        caption="收货地址管理"
        rows={state.deliveryAddresses}
        statusTabs={undefined}
        queryFields={[
          { key: 'orgType', label: '组织类型', type: 'select', options: ['工厂', '库存地点', '采购组织', '部门', '公司'] },
          { key: 'kw', label: '关键字', placeholder: '请输入组织名称/收货地址/收货人' },
        ]}
        toolbarActions={[
          { label: '+ 新增', tone: 'primary', onClick: openNewAddr },
        ]}
        columns={[
          { key: 'orgType', title: '组织类型', width: 105 },
          { key: 'orgName', title: '组织名称', width: 220, onClick: r => setAddrModal({ mode: 'view', form: structuredClone(r) }) },
          { key: 'address', title: '收货地址', width: 320 },
          { key: 'company', title: '收货公司', width: 205 },
          { key: 'createdBy', title: '创建人', width: 115 },
          { key: 'createdDate', title: '创建时间', width: 160 },
          { key: 'updatedBy', title: '修改人', width: 115 },
          { key: 'updatedDate', title: '修改时间', width: 160 },
          { key: 'receiver', title: '收货人', width: 96 },
          { key: 'phone', title: '收货人联系电话', width: 135 },
        ]}
        actionWidth={192}
        rowActions={row => [
          { label: '查看', onClick: () => setAddrModal({ mode: 'view', form: structuredClone(row) }) },
          { label: '编辑', onClick: () => setAddrModal({ mode: 'edit', form: structuredClone(row) }) },
          {
            label: '删除',
            danger: true,
            onClick: () =>
              setConfirmDlg({
                title: '删除收货地址确认',
                message: `确定删除收货地址「${row.orgName}」？`,
                description: `详细地址：${row.address}（删除后将从送货通知/ASN发货地址下拉中移除）`,
                tone: 'danger',
                confirmText: '确认删除',
                onConfirm: () => {
                  commit(prev => {
                    prev.deliveryAddresses = prev.deliveryAddresses.filter(x => x.id !== row.id);
                    appendAuditLog(prev, {
                      user: actor,
                      method: 'DELETE /srm/deliveryAddress',
                      content: `删除收货地址 ${row.orgName}（${row.address}）`,
                      docNo: row.id,
                      actionType: '删除地址',
                    });
                    return prev;
                  });
                  ctx?.notify?.(`已删除收货地址：${row.orgName}`, 'success');
                },
              }),
          },
          { label: '记录', onClick: () => setRecordRow(row) },
        ]}
      />

      {addrModal && (
        <QqtDialog
          open={Boolean(addrModal)}
          title={addrModal.mode === 'create' ? '新增收货地址' : addrModal.mode === 'edit' ? '编辑收货地址' : '收货地址详情'}
          width={740}
          onClose={clearRouteDoc}
          footer={
            addrModal.mode === 'view' ? (
              <QqtButton tone="primary" onClick={clearRouteDoc}>关 闭</QqtButton>
            ) : (
              <>
                <QqtButton onClick={clearRouteDoc}>取 消</QqtButton>
                <QqtButton
                  tone="primary"
                  onClick={() => {
                    const f = addrModal.form;
                    if (!f.orgType || !f.orgName || !f.address?.trim() || !f.receiver?.trim() || !f.phone?.trim()) {
                      return ctx?.notify?.('请完整填写组织类型、组织名称、收货人、联系电话与详细收货地址！', 'warn');
                    }
                    const isCreate = addrModal.mode === 'create';
                    commit(prev => {
                      const updated = { ...f, updatedBy: actor, updatedDate: NOW_STR() };
                      const idx = prev.deliveryAddresses.findIndex(x => x.id === updated.id);
                      if (idx >= 0) prev.deliveryAddresses[idx] = updated;
                      else prev.deliveryAddresses.unshift(updated);
                      appendAuditLog(prev, {
                        user: actor,
                        method: 'POST /srm/deliveryAddress/save',
                        content: `${isCreate ? '新增' : '更新'}收货地址 ${updated.orgName}（${updated.receiver} ${updated.phone} · ${updated.address}）`,
                        docNo: updated.id,
                        actionType: isCreate ? '新增地址' : '编辑地址',
                      });
                      return prev;
                    });
                    clearRouteDoc();
                    ctx?.notify?.('收货地址主数据已保存', 'success');
                  }}
                >
                  保 存
                </QqtButton>
              </>
            )
          }
        >
          <QqtFormGrid
            editable={addrModal.mode !== 'view'}
            values={addrModal.form}
            onChange={(k, v) => {
              if (k === 'orgType') {
                const nextOpts = resolveOrgNameOptions(v);
                setAddrModal(old => ({
                  ...old,
                  form: { ...old.form, orgType: v, orgName: nextOpts[0] || '' },
                }));
              } else {
                setAddrModal(old => ({ ...old, form: { ...old.form, [k]: v } }));
              }
            }}
            fields={[
              { key: 'orgType', label: '组织类型', required: true, type: 'select', options: ['库存地点', '工厂', '采购组织', '部门', '公司'] },
              {
                key: 'orgName',
                label: '组织名称',
                required: true,
                span: 2,
                type: 'select',
                options: mergedOrgOptions,
              },
              {
                key: 'company',
                label: '收货公司',
                type: 'select',
                options: addrModal.form.company && !companyNames.includes(addrModal.form.company)
                  ? [addrModal.form.company, ...companyNames]
                  : companyNames,
              },
              { key: 'receiver', label: '收货人', required: true },
              { key: 'phone', label: '收货人联系电话', required: true },
              { key: 'address', label: '详细收货地址', required: true, span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      <QqtConfirmDialog open={Boolean(confirmDlg)} {...(confirmDlg || {})} onClose={() => setConfirmDlg(null)} />
      <QqtAuditLogModal
        open={Boolean(recordRow)}
        onClose={() => setRecordRow(null)}
        title="收货地址变更记录"
        docNo={recordRow?.orgName}
        logs={buildAddressLogs(recordRow)}
      />
    </>
  );
}
