import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Send, Upload, X } from 'lucide-react';
import { QqtButton, QqtEmpty, QqtSelect } from '../../components/Primitives';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtAccordion, QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtAttachmentPanel, triggerFileBlobDownload } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog,
  getActor,
  nextDocNo,
  NOW_STR,
  pushMessage,
  resolveSupplier,
  TODAY,
  useSrmStore,
} from '../../store/srmStore';
import { syncAttachmentToGlobal } from './sharedHelpers';

/* ============================================================================
 * 1. 供应商端专属：企业基本信息维护 (supProfile) —— 10个水平Tab + 按当前供方真实隔离 + SCN审批闭环
 * ========================================================================== */
const CONTROLLED_FIELDS = [
  { key: 'name', label: '企业全称' },
  { key: 'enterpriseNature', label: '企业性质' },
  { key: 'regAddress', label: '公司地址' },
  { key: 'creditCode', label: '社会信用代码' },
  { key: 'foundDate', label: '成立时间' },
  { key: 'legalPerson', label: '法人代表' },
  { key: 'factoryAddress', label: '工厂地址' },
  { key: 'contactName', label: '业务联系人' },
  { key: 'regMobile', formKey: 'mobile', label: '电话/手机' },
  { key: 'contactEmail', formKey: 'email', label: '传真/E-mail' },
];

function buildSupProfileState(sup) {
  const ext = sup?.profileExt || {};
  return {
    elsAccount: sup.elsAccount,
    name: sup.name || '',
    enterpriseNature: sup.enterpriseNature || '原厂制造商',
    countryCode: ext.countryCode || 'CN_中国',
    province: ext.province || '广东省',
    city: ext.city || '深圳市',
    regAddress: sup.regAddress || '',
    creditCode: sup.creditCode || '',
    foundDate: sup.foundDate || '2018-01-01',
    reconSubject: sup.reconAccount || '2202010100_应付账款-生产性材料',
    accountGroup: sup.accountGroup || '普通供应商',
    legalPerson: sup.legalPerson || '',
    factoryAddress: sup.factoryAddress || '',
    trademark: sup.authBrand || '自有品牌',
    massProdDate: ext.massProdDate || sup.foundDate || '2019-01-01',
    siteNature: ext.siteNature || '长期租赁标准厂房',
    landArea: sup.landArea || '8,000',
    buildArea: sup.buildArea || '14,000',
    contactName: sup.contactName || '',
    mobile: sup.regMobile || '',
    email: sup.contactEmail || '',
    annualOutput: ext.annualOutput || '—',
    rdRatio: ext.rdRatio || '—',
    exportRatio: ext.exportRatio || '—',
    erpSystem: ext.erpSystem || '—',
    dppmTarget: ext.dppmTarget || '—',
    eightDLead: ext.eightDLead || '—',
    patents: ext.patents || '—',
    stdLeadDays: ext.stdLeadDays || '—',
    carrier: ext.carrier || '—',
    vmiCap: ext.vmiCap || '—',
    introText: sup.businessScope || '',
  };
}

export function SupProfilePage({ ctx }) {
  const { state, commit } = useSrmStore();
  const liveSup = resolveSupplier(ctx, state.suppliers);
  const supEls = liveSup.elsAccount;
  const actor = getActor(ctx, `1001_${liveSup.contactName || '管理员'}`);

  const [activeTab, setActiveTab] = useState('t1');
  const [dirty, setDirty] = useState(false);
  const [form, setForm] = useState(() => buildSupProfileState(liveSup));
  const [products, setProducts] = useState(() => structuredClone(liveSup.profileExt?.products || []));
  const [topCustomers, setTopCustomers] = useState(() => structuredClone(liveSup.profileExt?.topCustomers || []));
  const [financials, setFinancials] = useState(() => structuredClone(liveSup.profileExt?.financials || []));
  const [equipments, setEquipments] = useState(() => structuredClone(liveSup.profileExt?.equipments || []));
  const [introFiles, setIntroFiles] = useState(() => structuredClone(liveSup.profileExt?.introFiles || []));

  // 切换供应商身份时完整重载该供应商的真实 10 维档案（杜绝纳芯微源数据泄漏到其他供应商！）
  useEffect(() => {
    setForm(buildSupProfileState(liveSup));
    setProducts(structuredClone(liveSup.profileExt?.products || []));
    setTopCustomers(structuredClone(liveSup.profileExt?.topCustomers || []));
    setFinancials(structuredClone(liveSup.profileExt?.financials || []));
    setEquipments(structuredClone(liveSup.profileExt?.equipments || []));
    setIntroFiles(structuredClone(liveSup.profileExt?.introFiles || []));
    setDirty(false);
  }, [supEls]);

  const patch = (k, v) => {
    setDirty(true);
    setForm(old => ({ ...old, [k]: v }));
  };

  const buildExtPayload = () => ({
    countryCode: form.countryCode,
    province: form.province,
    city: form.city,
    massProdDate: form.massProdDate,
    siteNature: form.siteNature,
    annualOutput: form.annualOutput,
    rdRatio: form.rdRatio,
    exportRatio: form.exportRatio,
    erpSystem: form.erpSystem,
    dppmTarget: form.dppmTarget,
    eightDLead: form.eightDLead,
    patents: form.patents,
    stdLeadDays: form.stdLeadDays,
    carrier: form.carrier,
    vmiCap: form.vmiCap,
    products,
    topCustomers,
    financials,
    equipments,
    introFiles,
  });

  const handleSaveProfile = submitAudit => {
    if (!form.name.trim() || !form.regAddress.trim() || !form.legalPerson.trim() || !form.factoryAddress.trim() || !form.contactName.trim()) {
      ctx?.notify?.('请完整填写所有带 * 号的必填企业基本信息字段', 'error');
      return;
    }

    const extPatch = buildExtPayload();

    if (!submitAudit) {
      // 仅保存扩展档案草稿，严禁越权篡改采购方受控核心主数据（工商名称/法人/信用代码/工厂地址等须走提交SCN审核）
      commit(prev => {
        const target = prev.suppliers.find(s => s.elsAccount === supEls);
        if (target) {
          target.landArea = form.landArea;
          target.buildArea = form.buildArea;
          target.authBrand = form.trademark;
          target.businessScope = form.introText;
          target.profileExt = { ...(target.profileExt || {}), ...extPatch };
          target.updatedDate = NOW_STR();
        }
        introFiles.forEach(att =>
          syncAttachmentToGlobal(prev, att, { docNo: supEls, bizType: '供应商企业介绍资料', supplierEls: supEls })
        );
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/supProfile/saveDraft',
          content: `供应商 ${liveSup.name}(${supEls}) 保存10维企业扩展资料草稿`,
          docNo: supEls,
          actionType: '保存企业档案草稿',
        });
        return prev;
      });
      setDirty(false);
      ctx?.notify?.('扩展企业档案草稿已保存（若修改了企业名称/法人/地址/联系人等核心主数据，请点击「提 交」发起采购变更审核）');
      return;
    }

    // 「提 交」：比对受控核心字段差异，生成正式 SCN 变更申请单（待采购确认审批通过后方回写主数据）
    const changes = [];
    const patchObj = {};
    CONTROLLED_FIELDS.forEach(cf => {
      const fKey = cf.formKey || cf.key;
      const oldVal = String(liveSup[cf.key] ?? '').trim();
      const newVal = String(form[fKey] ?? '').trim();
      if (newVal !== oldVal) {
        changes.push({ fieldKey: cf.key, fieldLabel: cf.label, oldValue: oldVal || '—', newValue: newVal });
        patchObj[cf.key] = newVal;
      }
    });

    if (changes.length === 0) {
      changes.push({
        fieldKey: 'businessScope',
        fieldLabel: '10维企业产能/财务/设备档案例行更新',
        oldValue: `${liveSup.profileExt?.annualOutput || '历史档案'} / 设备 ${(liveSup.profileExt?.equipments || []).length} 类`,
        newValue: `${form.annualOutput} / 设备 ${equipments.length} 类 / 产品线 ${products.length} 类`,
        patchObj: { landArea: form.landArea, buildArea: form.buildArea, authBrand: form.trademark, businessScope: form.introText },
        profileExtPatch: extPatch,
      });
    } else {
      changes[0].patchObj = { ...patchObj, landArea: form.landArea, buildArea: form.buildArea, authBrand: form.trademark, businessScope: form.introText };
      changes[0].profileExtPatch = extPatch;
    }

    let createdScnNo = '';
    commit(prev => {
      createdScnNo = nextDocNo('SCN', prev.infoChanges.map(c => c.changeNo));
      prev.infoChanges.unshift({
        id: `SCN-${Date.now()}`,
        changeNo: createdScnNo,
        supplierEls: supEls,
        supplierName: liveSup.name,
        status: '待确认',
        needApproval: '是',
        approvalStatus: '未审批',
        initiatorEls: supEls,
        flowName: '供方企业核心资料变更审核流',
        fieldLabel: changes.length === 1 ? changes[0].fieldLabel : `核心资料批量变更(${changes.length}项)`,
        oldValue: changes.map(c => `${c.fieldLabel}:${c.oldValue}`).join('；'),
        newValue: changes.map(c => `${c.fieldLabel}:${c.newValue}`).join('；'),
        changes,
        reason: '供应商门户《企业基本信息》资料变更提交，请强盛科技采购方核验生效',
        createdBy: actor,
        createdDate: NOW_STR(),
        updatedBy: actor,
        updatedDate: NOW_STR(),
      });
      pushMessage(prev, {
        sender: actor,
        receiverRole: 'buyer',
        title: `【供方资料变更待确认】${createdScnNo} ${liveSup.name}`,
        content: `涉及 ${changes.length} 项变更：${changes.map(c => c.fieldLabel).join('、')}`,
        bizType: '信息变更',
        actionType: '提交资料变更',
        route: 'supplierChange',
        docNo: createdScnNo,
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/supProfile/submitChange',
        content: `供应商 ${liveSup.name} 提交资料变更申请单 ${createdScnNo}（待采购端确认审核）`,
        docNo: createdScnNo,
        actionType: '提交变更申请',
      });
      return prev;
    });
    setDirty(false);
    ctx?.notify?.(`已生成信息变更单 ${createdScnNo} 并推送采购端【待确认】！审核生效前原主数据保持受控不变。`);
  };

  const myCerts = useMemo(
    () => state.certifications.filter(c => c.supplierEls === supEls && (c.creatorEls === supEls || c.isSent === '是')),
    [state.certifications, supEls]
  );

  return (
    <QqtDetailShell
      title="企业基本信息维护"
      subtitle={`${supEls} · ${liveSup.name}`}
      status={liveSup.stage}
      dirty={dirty}
      onDirtyChange={ctx?.setDirty}
      actions={[
        { label: '保 存', onClick: () => handleSaveProfile(false) },
        { label: '提 交(发起变更审核)', tone: 'primary', icon: Send, onClick: () => handleSaveProfile(true) },
      ]}
    >
      <QqtTabs
        active={activeTab}
        onChange={setActiveTab}
        tabs={[
          { key: 't1', label: '企业基本信息' },
          { key: 't2', label: '公司经营情况' },
          { key: 't3', label: '认证信息', badge: myCerts.length },
          { key: 't4', label: '业务覆盖产品', badge: products.length },
          { key: 't5', label: '前五大客户及主供产品', badge: topCustomers.length },
          { key: 't6', label: '公司财务信息', badge: financials.length },
          { key: 't7', label: '质量、技术基本情况' },
          { key: 't8', label: '供货基本情况' },
          { key: 't9', label: '主要设备情况', badge: equipments.length },
          { key: 't10', label: '企业介绍资料', badge: introFiles.length },
        ]}
      />

      <div className="p-3.5">
        {activeTab === 't1' && (
          <div className="space-y-2.5">
            <div className="px-3 py-1.5 bg-[#fffbe6] border border-[#ffe58f] rounded text-[12px] text-[#ad6800]">
              管控提示：修改企业全称、法人、社会信用代码、注册/工厂地址或业务联系人后，需点击右上角「提 交」生成 SCN 变更申请单，经采购方确认并审批通过后正式生效。
            </div>
            <QqtFormGrid
              editable
              values={form}
              onChange={patch}
              fields={[
                { key: 'elsAccount', label: 'ELS账号', readOnly: true },
                { key: 'name', label: '企业全称', required: true },
                { key: 'enterpriseNature', label: '企业性质', type: 'select', options: ['原厂制造商', '授权代理商', 'OEM代工厂', '加工厂', '贸易现货商'] },

                { key: 'countryCode', label: '国家代码', type: 'select', options: ['CN_中国', 'DE_德国', 'JP_日本', 'US_美国'] },
                { key: 'province', label: '省', type: 'select', options: ['广东省', '江苏省', '浙江省', '上海市', '福建省'] },
                { key: 'city', label: '城市', type: 'select', options: ['深圳市', '东莞市', '惠州市', '珠海市', '中山市', '苏州市'] },

                { key: 'regAddress', label: '公司地址', required: true },
                { key: 'creditCode', label: '社会信用代码' },
                { key: 'foundDate', label: '成立时间', type: 'date' },

                { key: 'reconSubject', label: '统驭科目', readOnly: true },
                { key: 'accountGroup', label: '科目组', readOnly: true },
                { key: 'legalPerson', label: '法人代表', required: true },

                { key: 'factoryAddress', label: '工厂地址', required: true },
                { key: 'trademark', label: '注册商标' },
                { key: 'massProdDate', label: '量产时间', type: 'date' },

                { key: 'siteNature', label: '经营产地性质', type: 'select', options: ['自有产权工业园厂房', '自有产权制造基地', '自有产权印刷产业园', '长期租赁标准厂房', '保税区恒温专仓', '商务写字楼办公'] },
                { key: 'landArea', label: '占地面积（㎡）' },
                { key: 'buildArea', label: '建筑面积（㎡）' },

                { key: 'contactName', label: '业务联系人', required: true },
                { key: 'mobile', label: '电话/手机', required: true },
                { key: 'email', label: '传真/E-mail', required: true },
              ]}
            />
          </div>
        )}

        {activeTab === 't2' && (
          <QqtFormGrid
            editable
            values={form}
            onChange={patch}
            fields={[
              { key: 'annualOutput', label: '近一年总产值规模' },
              { key: 'rdRatio', label: '研发技术团队占比' },
              { key: 'exportRatio', label: '出口及海外品牌配套比' },
              { key: 'erpSystem', label: 'ERP/MES数字化系统', span: 3 },
            ]}
          />
        )}

        {activeTab === 't3' && (
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[12.5px] text-[#595959]">以下为您在本企业《认证资料管理》中维护的体系与产品安规证书：</span>
              <QqtButton tone="primary" onClick={() => ctx?.navigate?.('certifications')}>前往认证资料管理维护</QqtButton>
            </div>
            <QqtDataTable
              caption="本企业认证信息"
              selectable={false}
              hidePagination
              rows={myCerts}
              columns={[
                { key: 'certType', title: '认证类型', width: 210 },
                { key: 'certNo', title: '证书编号', width: 155 },
                { key: 'agency', title: '发证机构', width: 185 },
                { key: 'validFrom', title: '生效日期', width: 115 },
                { key: 'validTo', title: '失效日期', width: 115 },
                { key: 'isSent', title: '已同步采购方', width: 110, align: 'center', render: v => <QqtStatusBadge value={v} /> },
              ]}
            />
          </div>
        )}

        {activeTab === 't4' && (
          <QqtEditableLineTable
            title="业务覆盖产品清单"
            rowKey="id"
            editable
            rows={products}
            addLabel="新增主营产品线"
            onAddRow={() => {
              setDirty(true);
              setProducts(prev => [...prev, { id: Date.now(), cat: '新增3C产品线', model: '标准型号', cap: '100万件/月', tech: '常规工艺与认证', app: '智能充电/数码配件' }]);
            }}
            onChangeRow={(idx, key, val) => {
              setDirty(true);
              setProducts(prev => prev.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
            }}
            onDeleteRow={row => {
              setDirty(true);
              setProducts(prev => prev.filter(x => x.id !== row.id));
            }}
            columns={[
              { key: 'cat', title: '产品大类', width: 150, editable: true },
              { key: 'model', title: '代表系列/型号', width: 230, editable: true },
              { key: 'cap', title: '标准月产能', width: 130, editable: true },
              { key: 'tech', title: '核心工艺与认证优势', width: 260, editable: true },
              { key: 'app', title: '典型3C终端场景', width: 200, editable: true },
            ]}
          />
        )}

        {activeTab === 't5' && (
          <QqtEditableLineTable
            title="前五大客户及主供产品"
            rowKey="id"
            editable
            rows={topCustomers}
            addLabel="新增主要客户行"
            onAddRow={() => {
              setDirty(true);
              setTopCustomers(prev => [...prev, { id: Date.now(), custName: '新增标杆客户', years: '2年', mainProd: '配套组件', annualSales: '2,000万元', share: '5.0%' }]);
            }}
            onChangeRow={(idx, key, val) => {
              setDirty(true);
              setTopCustomers(prev => prev.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
            }}
            onDeleteRow={row => {
              setDirty(true);
              setTopCustomers(prev => prev.filter(x => x.id !== row.id));
            }}
            columns={[
              { key: 'custName', title: '客户企业名称', width: 240, editable: true },
              { key: 'years', title: '合作年限', width: 100, editable: true },
              { key: 'mainProd', title: '主供物料/产品类别', width: 240, editable: true },
              { key: 'annualSales', title: '年度交易规模', width: 140, editable: true },
              { key: 'share', title: '占总营收比例', width: 120, editable: true },
            ]}
          />
        )}

        {activeTab === 't6' && (
          <QqtEditableLineTable
            title="近三年经审计财务核心指标"
            rowKey="year"
            editable
            rows={financials}
            addLabel="新增财务年度"
            onAddRow={() => {
              setDirty(true);
              setFinancials(prev => [{ year: '2026预测', rev: '—', profit: '—', debtRatio: '—', creditLine: '—', firm: '—' }, ...prev]);
            }}
            onChangeRow={(idx, key, val) => {
              setDirty(true);
              setFinancials(prev => prev.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
            }}
            onDeleteRow={row => {
              setDirty(true);
              setFinancials(prev => prev.filter(x => x.year !== row.year));
            }}
            columns={[
              { key: 'year', title: '财务年度', width: 115, editable: true },
              { key: 'rev', title: '营业总收入', width: 150, editable: true },
              { key: 'profit', title: '净利润', width: 140, editable: true },
              { key: 'debtRatio', title: '资产负债率', width: 120, editable: true },
              { key: 'creditLine', title: '银行综合授信额度', width: 220, editable: true },
              { key: 'firm', title: '审计会计师事务所', width: 240, editable: true },
            ]}
          />
        )}

        {activeTab === 't7' && (
          <QqtFormGrid
            editable
            values={form}
            onChange={patch}
            fields={[
              { key: 'dppmTarget', label: '出货批次DPPM目标' },
              { key: 'eightDLead', label: '8D品质异常闭环时效', span: 2 },
              { key: 'patents', label: '有效授权专利数', span: 3 },
            ]}
          />
        )}

        {activeTab === 't8' && (
          <QqtFormGrid
            editable
            values={form}
            onChange={patch}
            fields={[
              { key: 'stdLeadDays', label: '标准交货周期(L/T)', span: 2 },
              { key: 'carrier', label: '主力签约物流商' },
              { key: 'vmiCap', label: 'VMI/JIT协同备库能力', span: 3 },
            ]}
          />
        )}

        {activeTab === 't9' && (
          <QqtEditableLineTable
            title="主要生产及检测设备清单"
            rowKey="id"
            editable
            rows={equipments}
            addLabel="新增产线/实验设备"
            emptyText="该企业当前暂无自有产线或实验设备记录"
            onAddRow={() => {
              setDirty(true);
              setEquipments(prev => [...prev, { id: Date.now(), eqName: '岛津XRF无卤荧光分析仪', model: 'EDX-7200', qty: 1, origin: '日本', year: '2025', spec: 'RoHS 2.0及卤素精测' }]);
            }}
            onChangeRow={(idx, key, val) => {
              setDirty(true);
              setEquipments(prev => prev.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
            }}
            onDeleteRow={row => {
              setDirty(true);
              setEquipments(prev => prev.filter(x => x.id !== row.id));
            }}
            columns={[
              { key: 'eqName', title: '设备名称', width: 235, editable: true },
              { key: 'model', title: '品牌与规格型号', width: 170, editable: true },
              { key: 'qty', title: '拥有台数', width: 95, type: 'number', editable: true, editType: 'number', min: 1 },
              { key: 'origin', title: '设备产地', width: 105, editable: true },
              { key: 'year', title: '投产年份', width: 100, editable: true },
              { key: 'spec', title: '制程精度/测试指标', width: 245, editable: true },
            ]}
          />
        )}

        {activeTab === 't10' && (
          <div className="space-y-3">
            <div>
              <div className="text-[12.5px] text-[#595959] mb-1">企业综合实力与主营业务简介：</div>
              <textarea
                rows={4}
                value={form.introText}
                onChange={e => patch('introText', e.target.value)}
                className="qqt-input w-full h-auto py-2"
              />
            </div>
            <QqtAttachmentPanel
              files={introFiles}
              editable
              docNo={supEls}
              bizType="供应商企业介绍资料"
              defaultFileType="企业画册PDF"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => {
                setDirty(true);
                setIntroFiles(prev => [...prev, entry]);
              }}
              onDelete={item => {
                setDirty(true);
                setIntroFiles(prev => prev.filter(f => (f.id || f.name) !== (item.id || item.name)));
              }}
            />
          </div>
        )}
      </div>
    </QqtDetailShell>
  );
}

/* ============================================================================
 * 2. 供应商端专属：资质准入 (supQuaAccess) —— 动态品类 + 真本地文件选择上传 + 11列规范附件表
 * ========================================================================== */
export function SupQuaAccessPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const liveSup = resolveSupplier(ctx, state.suppliers);
  const supEls = liveSup.elsAccount;
  const uploader = getActor(ctx, `1001_${liveSup.contactName || '管理员'}`);

  const myReviews = useMemo(
    () => state.quaReviews.filter(r => r.supplierEls === supEls && r.status !== '新建'),
    [state.quaReviews, supEls]
  );

  const [detail, setDetail] = useState(null); // { data, subTab, editingSeq }
  const uploadInputRef = useRef(null);
  const uploadTargetIdxRef = useRef(null);

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    myReviews,
    (r, id) => r.id === id || r.reviewNo === id,
    found => setDetail({ data: structuredClone(found), subTab: 'sup', editingSeq: null }),
    () => setDetail(null)
  );

  const saveOrSend = sendToBuyer => {
    const d = detail.data;
    if (sendToBuyer && (!d.files?.length || d.files.some(f => !f.fileName || f.uploader === '待上传'))) {
      ctx?.notify?.('请先为所有资质行点击【上传】完成扫描件回传后再点击发送！', 'error');
      return;
    }
    commit(prev => {
      const idx = prev.quaReviews.findIndex(x => x.id === d.id);
      if (idx >= 0) {
        prev.quaReviews[idx] = {
          ...d,
          status: sendToBuyer ? '未审查' : d.status,
          updatedBy: uploader,
          updatedDate: NOW_STR(),
        };
      }
      (d.files || []).forEach(f => {
        if (f.fileName) {
          syncAttachmentToGlobal(prev, { name: f.fileName, fileType: f.fileType, size: f.size, uploader: f.uploader, uploadTime: f.uploadTime }, { docNo: d.reviewNo, bizType: '资质准入回传附件', supplierEls: supEls });
        }
      });
      if (sendToBuyer) {
        pushMessage(prev, {
          sender: uploader,
          receiverRole: 'buyer',
          title: `【供方已回传资质】${d.reviewNo} ${liveSup.name}`,
          content: `已回传 ${d.files?.length || 0} 份资质扫描件，请前往【资质审查】审核。`,
          bizType: '资质准入',
          actionType: '供方回传',
          route: 'quaReview',
          docNo: d.reviewNo,
        });
      }
      appendAuditLog(prev, {
        user: uploader,
        method: 'POST /srm/supQuaAccess/reply',
        content: `${sendToBuyer ? '发送回复' : '保存草稿'}资质准入单 ${d.reviewNo}（${d.files?.length || 0}份附件）`,
        docNo: d.reviewNo,
        actionType: sendToBuyer ? '发送资质回复' : '保存资质草稿',
      });
      return prev;
    });
    ctx?.notify?.(
      sendToBuyer
        ? `已成功发送资质准入单 ${d.reviewNo}！状态已更新为【未审查】，已通知强盛科技SQE审核。`
        : `资质准入单 ${d.reviewNo} 附件草稿已保存`
    );
    if (sendToBuyer) clearRouteDoc();
  };

  if (detail) {
    const d = detail.data;
    const canModify = d.status === '待回复' || d.status === '审查拒绝';
    const orgCode = d.purchaseOrg?.split('_')[0] || 'C01';
    const orgName = d.purchaseOrg?.split('_')[1] || d.purchaseOrg || '强盛集团战略采购中心';
    // 动态获取真实准入品类与编码（彻底消灭写死的 '3C01'！）
    const linkedAccess = state.supplierAccesses.find(a => a.accessNo === d.accessNo);
    const linkedStrat = state.accessStrategies.find(s => s.strategyNo === d.strategyNo);
    const catCode = d.categoryCode || linkedAccess?.categoryCodes || linkedStrat?.categoryCodes || '—';
    const catName = d.categoryName || linkedAccess?.categoryNames || linkedStrat?.categoryNames || '综合准入品类';

    const handleLocalFilePicked = e => {
      const file = e.target.files?.[0];
      const idx = uploadTargetIdxRef.current;
      if (!file || idx === null || idx === undefined) return;
      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const kb = Math.max(12, Math.round((file.size || 240000) / 1024));
      setDetail(old => ({
        ...old,
        data: {
          ...old.data,
          files: old.data.files.map((item, i) =>
            i === idx
              ? {
                  ...item,
                  fileName: file.name,
                  format: ext,
                  size: `${kb}KB`,
                  uploadTime: NOW_STR(),
                  uploader,
                }
              : item
          ),
        },
      }));
      ctx?.notify?.(`已选取并上传本地文件：${file.name}`);
      e.target.value = '';
    };

    return (
      <div className="qqt-card">
        <input ref={uploadInputRef} type="file" onChange={handleLocalFilePicked} className="hidden" />

        <div className="qqt-detail-head">
          <div className="flex items-center gap-2.5">
            <span className="text-[16px] font-bold font-mono text-[#262626]">{d.reviewNo}</span>
            <QqtStatusBadge value={d.status} />
            <span className="text-[12.5px] text-[#595959]">{d.title}</span>
          </div>
          <div className="flex items-center gap-2">
            <QqtButton icon={X} onClick={clearRouteDoc}>取 消</QqtButton>
            <QqtButton tone="primary" icon={Send} disabled={!canModify} onClick={() => saveOrSend(true)}>
              发 送
            </QqtButton>
            <QqtButton icon={Check} disabled={!canModify} onClick={() => saveOrSend(false)}>
              保 存
            </QqtButton>
          </div>
        </div>

        <div className="p-3.5 pb-2">
          <div className="grid grid-cols-1 md:grid-cols-4 border-t border-l border-[#e8e8e8] text-[12.5px]">
            {[
              { label: '准入组织', val: orgName },
              { label: '准入组织编码', val: orgCode },
              { label: '准入品类', val: catName },
              { label: '准入品类编码', val: catCode },
              { label: '采购商', val: state.tenant?.companyName || '深圳强盛科技股份有限公司' },
              { label: '采购商els号', val: state.tenant?.elsAccount || '31088801' },
              { label: '模板名称', val: d.templateName },
              { label: '模板编号', val: d.templateCode },
            ].map(cell => (
              <div key={cell.label} className="grid grid-cols-[112px_1fr] border-r border-b border-[#e8e8e8] min-h-[38px]">
                <div className="bg-[#fafafa] px-2.5 py-2 text-[#595959] border-r border-[#e8e8e8] flex items-center">{cell.label}</div>
                <div className="px-2.5 py-2 text-[#262626] flex items-center font-medium">{cell.val}</div>
              </div>
            ))}
            <div className="md:col-span-4 grid grid-cols-[112px_1fr] border-r border-b border-[#e8e8e8] min-h-[38px]">
              <div className="bg-[#fafafa] px-2.5 py-2 text-[#595959] border-r border-[#e8e8e8] flex items-center">审查/驳回备注</div>
              <div className={`px-2.5 py-2 flex items-center ${d.status === '审查拒绝' ? 'text-[#cf1322] font-medium' : 'text-[#595959]'}`}>{d.opinion || '—'}</div>
            </div>
          </div>
        </div>

        <QqtTabs
          active={detail.subTab}
          onChange={t => setDetail(old => ({ ...old, subTab: t }))}
          tabs={[
            { key: 'buyer', label: '采购商附件', badge: 2 },
            { key: 'sup', label: '供应商附件', badge: d.files?.length || 0 },
          ]}
        />

        <div className="p-3.5">
          {detail.subTab === 'buyer' ? (
            <QqtDataTable
              caption="采购商准入标准模板附件"
              selectable={false}
              hidePagination
              rows={[
                { id: 1, type: '准入承诺书', name: '深圳强盛科技供应商质量与RoHS2.0保证协议.pdf', fmt: 'pdf', size: '386.0KB', date: d.createdDate },
                { id: 2, type: '体系调查表', name: '强盛科技3C核心供方制程能力调查问卷.xlsx', fmt: 'xlsx', size: '94.2KB', date: d.createdDate },
              ]}
              columns={[
                { key: 'type', title: '文件类型', width: 150 },
                {
                  key: 'name',
                  title: '文件名称',
                  width: 360,
                  onClick: r => ctx?.openPreview?.({ file: { name: r.name, fileType: r.type, docNo: d.reviewNo, size: r.size } }),
                },
                { key: 'fmt', title: '文件格式', width: 100, align: 'center' },
                { key: 'size', title: '文件大小', width: 110 },
                { key: 'date', title: '下发时间', width: 165 },
              ]}
              rowActions={r => [
                { label: '下载模板', onClick: () => triggerFileBlobDownload(r.name) },
              ]}
              actionWidth={100}
            />
          ) : (
            <div>
              {canModify && (
                <div className="mb-2.5">
                  <QqtButton
                    tone="primary"
                    icon={Plus}
                    onClick={() => {
                      const nextSeq = (d.files?.length || 0) + 1;
                      setDetail(old => ({
                        ...old,
                        editingSeq: nextSeq,
                        data: {
                          ...old.data,
                          files: [
                            ...(old.data.files || []),
                            {
                              seq: nextSeq,
                              fileType: 'AEC-Q100车规级可靠性测试报告',
                              fileName: '',
                              format: '—',
                              size: '—',
                              validFrom: TODAY,
                              validTo: '2029-12-02',
                              uploadTime: '—',
                              uploader: '待上传',
                            },
                          ],
                        },
                      }));
                    }}
                  >
                    新增行
                  </QqtButton>
                </div>
              )}

              <div className="qqt-table-wrap">
                <table className="qqt-table">
                  <thead>
                    <tr>
                      <th className="w-14 text-center">序号</th>
                      <th className="w-56">文件类型</th>
                      <th className="w-60">文件名称</th>
                      <th className="w-24 text-center">文件格式</th>
                      <th className="w-24">文件大小</th>
                      <th className="w-36">有效期开始时间</th>
                      <th className="w-36">有效期结束时间</th>
                      <th className="w-40">上传时间</th>
                      <th className="w-32">上传人</th>
                      <th className="w-36 text-center">文件</th>
                      <th className="w-44 text-center">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(d.files || []).map((f, idx) => {
                      const isEditing = detail.editingSeq === f.seq && canModify;
                      const updateRow = patchObj => {
                        setDetail(old => ({
                          ...old,
                          data: {
                            ...old.data,
                            files: old.data.files.map((item, i) => (i === idx ? { ...item, ...patchObj } : item)),
                          },
                        }));
                      };
                      return (
                        <tr key={f.seq || idx}>
                          <td className="text-center">{idx + 1}</td>
                          <td>
                            {isEditing ? (
                              <QqtSelect
                                value={f.fileType}
                                onChange={v => updateRow({ fileType: v })}
                                options={[
                                  'ISO9001/IATF16949体系证书',
                                  'AEC-Q100车规级可靠性测试报告',
                                  'SGS RoHS 2.0十项检测报告',
                                  '原厂一级代理授权书(OEM Auth)',
                                  '商标注册证书/商标授权书',
                                ]}
                                className="w-full"
                              />
                            ) : (
                              f.fileType
                            )}
                          </td>
                          <td>
                            {f.fileName ? (
                              <button
                                type="button"
                                onClick={() => ctx?.openPreview?.({ file: { name: f.fileName, fileType: f.fileType, docNo: d.reviewNo, uploader: f.uploader, uploadTime: f.uploadTime } })}
                                className="qqt-link"
                              >
                                {f.fileName}
                              </button>
                            ) : (
                              <span className="text-[#fa8c16]">请点击右侧[上传]选择证书扫描件</span>
                            )}
                          </td>
                          <td className="text-center font-mono">{f.format}</td>
                          <td className="font-mono">{f.size}</td>
                          <td>
                            {isEditing ? (
                              <input type="date" value={f.validFrom} onChange={e => updateRow({ validFrom: e.target.value })} className="qqt-input h-7 w-full" />
                            ) : (
                              f.validFrom
                            )}
                          </td>
                          <td>
                            {isEditing ? (
                              <input type="date" value={f.validTo} onChange={e => updateRow({ validTo: e.target.value })} className="qqt-input h-7 w-full" />
                            ) : (
                              f.validTo
                            )}
                          </td>
                          <td className="font-mono text-[12px]">{f.uploadTime}</td>
                          <td>{f.uploader}</td>
                          <td className="text-center">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!canModify}
                                onClick={() => {
                                  uploadTargetIdxRef.current = idx;
                                  uploadInputRef.current?.click();
                                }}
                                className="qqt-link"
                              >
                                上传
                              </button>
                              <button
                                type="button"
                                disabled={!f.fileName}
                                onClick={() => triggerFileBlobDownload(f.fileName)}
                                className="qqt-link"
                              >
                                下载
                              </button>
                            </div>
                          </td>
                          <td className="text-center">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!canModify}
                                onClick={() => setDetail(old => ({ ...old, editingSeq: isEditing ? null : f.seq }))}
                                className="qqt-link"
                              >
                                {isEditing ? '完成' : '编辑'}
                              </button>
                              <button
                                type="button"
                                disabled={!canModify}
                                onClick={() => {
                                  updateRow({ fileName: '', format: '—', size: '—', uploadTime: '—', uploader: '待上传' });
                                  ctx?.notify?.('已清除该行附件，可重新上传', 'warn');
                                }}
                                className={canModify ? 'qqt-link !text-[#fa8c16]' : 'qqt-link'}
                              >
                                清除
                              </button>
                              <button
                                type="button"
                                disabled={!canModify}
                                onClick={() =>
                                  setDetail(old => ({
                                    ...old,
                                    data: { ...old.data, files: old.data.files.filter((_, i) => i !== idx) },
                                  }))
                                }
                                className={canModify ? 'qqt-link !text-[#ff4d4f]' : 'qqt-link'}
                              >
                                删行
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {(!d.files || d.files.length === 0) && <QqtEmpty text="暂无附件行，请点击上方「新增行」添加资质文件" />}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <StandardListPage
      tableCode="SupQuaAccessList"
      caption="供应商资质准入协同列表"
      rows={myReviews}
      statusField="status"
      statusTabs={[
        { key: 'ALL', label: '全部' },
        { key: '待回复', label: '待回复' },
        { key: '未审查', label: '未审查(已回传)' },
        { key: '审查通过', label: '审查通过' },
        { key: '审查拒绝', label: '审查拒绝' },
      ]}
      queryFields={[
        { key: 'kw', label: '单据关键字', placeholder: '请输入资质准入单号/标题', keys: ['reviewNo', 'title', 'purchaseOrg'] },
      ]}
      columns={[
        {
          key: 'reviewNo',
          title: '资质准入单号',
          width: 165,
          fixed: 'left',
          onClick: row => setDetail({ data: structuredClone(row), subTab: 'sup', editingSeq: null }),
        },
        { key: 'title', title: '准入审查标题', width: 280 },
        { key: 'status', title: '单据状态', width: 115, align: 'center', render: v => <QqtStatusBadge value={v} /> },
        { key: 'buyerName', title: '采购商名称', width: 215, render: () => state.tenant?.companyName || '深圳强盛科技股份有限公司' },
        { key: 'purchaseOrg', title: '准入采购组织', width: 195 },
        { key: 'categoryName', title: '准入品类', width: 185, render: v => v || '—' },
        { key: 'templateName', title: '资质模板名称', width: 175 },
        { key: 'createdDate', title: '下发时间', width: 165 },
      ]}
      actionWidth={150}
      rowActions={row => [
        {
          label: row.status === '待回复' || row.status === '审查拒绝' ? '上传回复' : '查看详情',
          onClick: () => setDetail({ data: structuredClone(row), subTab: 'sup', editingSeq: null }),
        },
      ]}
    />
  );
}

/* ============================================================================
 * 3. 供应商端专属：样品准入 (supSampleAccess) —— 独立持久化物流字段 + 本地文件上传 + 评审结果回显
 * ========================================================================== */
export function SupSampleAccessPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const liveSup = resolveSupplier(ctx, state.suppliers);
  const supEls = liveSup.elsAccount;
  const actor = getActor(ctx, `1001_${liveSup.contactName || '管理员'}`);

  const mySamples = useMemo(
    () => state.sampleAccesses.filter(s => s.supplierEls === supEls),
    [state.sampleAccesses, supEls]
  );

  const [detail, setDetail] = useState(null); // { data, dirty }
  const reportInputRef = useRef(null);

  const openSample = row => {
    const cloned = structuredClone(row);
    cloned.carrier = cloned.carrier || '顺丰速运(SF工业快件)';
    cloned.trackingNo = cloned.trackingNo || '';
    cloned.lotNo = cloned.lotNo || `LOT-${TODAY.replaceAll('-', '')}-SP01`;
    setDetail({ data: cloned, dirty: false });
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    mySamples,
    (s, id) => s.id === id || s.sampleNo === id,
    found => openSample(found),
    () => setDetail(null)
  );

  const submitSampleReply = sendNow => {
    const d = detail.data;
    if (sendNow && (!String(d.trackingNo || '').trim() || !d.reportFile)) {
      ctx?.notify?.('请填写快递送样单号并上传《样品出厂自检报告》后再发送回复！', 'error');
      return;
    }
    commit(prev => {
      const idx = prev.sampleAccesses.findIndex(x => x.id === d.id);
      if (idx >= 0) {
        prev.sampleAccesses[idx] = {
          ...prev.sampleAccesses[idx],
          carrier: d.carrier,
          trackingNo: String(d.trackingNo || '').trim(),
          lotNo: String(d.lotNo || '').trim(),
          reportFile: d.reportFile,
          status: sendNow ? '已回复' : prev.sampleAccesses[idx].status,
          updatedBy: actor,
          updatedDate: NOW_STR(),
        };
      }
      if (d.reportFile) {
        syncAttachmentToGlobal(prev, { name: d.reportFile, fileType: '样品自检报告PDF', uploader: actor, uploadTime: NOW_STR() }, { docNo: d.sampleNo, bizType: '样品准入自检报告', supplierEls: supEls });
      }
      if (sendNow) {
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'buyer',
          title: `【供方已送样回复】${d.sampleNo} ${liveSup.name}`,
          content: `物料 ${d.materialCode}，物流 ${d.carrier} 单号 ${d.trackingNo}，请前往【供应商准入】进行实验室样品评审。`,
          bizType: '样品准入',
          actionType: '送样回复',
          route: 'supplierAccess',
          docNo: d.sampleNo,
        });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/supSampleAccess/reply',
        content: `${sendNow ? '发送送样回复' : '保存送样草稿'} ${d.sampleNo}（单号：${d.trackingNo || '未填'}）`,
        docNo: d.sampleNo,
        actionType: sendNow ? '样品送检回复' : '保存送样草稿',
      });
      return prev;
    });
    ctx?.notify?.(sendNow ? `样品单 ${d.sampleNo} 送样单号与自检报告已回复强盛科技实验室！` : '送样信息草稿已保存');
    if (sendNow) clearRouteDoc();
    else setDetail(old => (old ? { ...old, dirty: false } : null));
  };

  if (detail) {
    const d = detail.data;
    const canReply = d.status === '未回复' || d.status === '已驳回' || d.status === '已发送';

    return (
      <QqtDetailShell
        title={`样品准入协同回复 · ${d.sampleNo}`}
        subtitle={`${d.materialCode} ${d.materialName}`}
        copyValue={d.sampleNo}
        status={d.status}
        dirty={canReply && detail.dirty}
        onDirtyChange={ctx?.setDirty}
        onBack={clearRouteDoc}
        actions={[
          canReply && { label: '保 存', onClick: () => submitSampleReply(false) },
          canReply && { label: '发送回复', tone: 'primary', icon: Send, onClick: () => submitSampleReply(true) },
        ]}
      >
        <input
          ref={reportInputRef}
          type="file"
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0];
            if (!file) return;
            setDetail(old => ({ ...old, dirty: true, data: { ...old.data, reportFile: file.name } }));
            ctx?.notify?.(`已选取并关联本地自检报告：${file.name}`);
            e.target.value = '';
          }}
        />

        <div className="p-3.5 space-y-3.5">
          {d.reviewOpinion && (
            <div
              className={`px-3.5 py-2.5 rounded border text-[12.5px] ${
                d.status === '已通过'
                  ? 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]'
                  : 'bg-[#fff1f0] border-[#ffa39e] text-[#cf1322]'
              }`}
            >
              <strong>买方实验室评审结论（{d.status}{d.labScore !== undefined ? ` · ${d.labScore}分` : ''}）：</strong>
              {d.reviewOpinion}
            </div>
          )}

          <QqtAccordion title="① 采购方打样需求与技术规范说明" defaultOpen>
            <QqtFormGrid
              editable={false}
              values={{
                ...d,
                buyerName: state.tenant?.companyName || '深圳强盛科技股份有限公司',
                specFile: `${d.materialCode}_强盛科技打样承认书与极限温升测试标准.pdf`,
              }}
              fields={[
                { key: 'sampleNo', label: '样品单号' },
                { key: 'buyerName', label: '采购商名称' },
                { key: 'status', label: '当前单据状态' },
                { key: 'materialCode', label: '打样物料编码' },
                { key: 'materialName', label: '打样物料名称' },
                { key: 'reqQty', label: '要求送样数量' },
                {
                  key: 'specFile',
                  label: '采购方打样要求附件',
                  span: 3,
                  onClick: (_, v) => ctx?.openPreview?.({ file: { name: v, fileType: '打样技术标准PDF', docNo: d.sampleNo } }),
                },
                { key: 'remark', label: '实验室送样要求说明', span: 3 },
              ]}
            />
          </QqtAccordion>

          <QqtAccordion title="② 供应商送样物流单号与出厂自检报告回传" defaultOpen>
            <QqtFormGrid
              editable={canReply}
              values={d}
              onChange={(k, v) => setDetail(old => ({ ...old, dirty: true, data: { ...old.data, [k]: v } }))}
              fields={[
                { key: 'carrier', label: '承运快递/送样方式', required: true, type: 'select', options: ['顺丰速运(SF工业快件)', '跨越速运专车', '工程师驻厂亲送'] },
                { key: 'trackingNo', label: '送样快递单号', required: true, placeholder: '请输入顺丰/跨越运单号，如 SF1688990231' },
                { key: 'lotNo', label: '样品生产批次(Lot)', required: true },
                {
                  key: 'reportFile',
                  label: '样品自检报告附件',
                  required: true,
                  span: 3,
                  render: val => (
                    <div className="flex items-center gap-3 w-full flex-wrap">
                      {val ? (
                        <button
                          type="button"
                          onClick={() => ctx?.openPreview?.({ file: { name: val, fileType: '供方自检报告PDF', docNo: d.sampleNo } })}
                          className="qqt-link font-medium"
                        >
                          {val}
                        </button>
                      ) : (
                        <span className="text-[#8c8c8c]">尚未上传样品自检报告（如温升/尺寸CPK/RoHS实测数据）</span>
                      )}
                      {canReply && (
                        <QqtButton tone="primary" icon={Upload} onClick={() => reportInputRef.current?.click()}>
                          选择上传自检报告
                        </QqtButton>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </QqtAccordion>
        </div>
      </QqtDetailShell>
    );
  }

  return (
    <StandardListPage
      tableCode="SupSampleAccessList"
      caption="供应商样品准入列表"
      rows={mySamples}
      statusField="status"
      statusTabs={[
        { key: 'ALL', label: '全部' },
        { key: '未回复', label: '未回复', match: r => r.status === '未回复' || r.status === '已发送' },
        { key: '已回复', label: '已回复' },
        { key: '已通过', label: '已通过' },
        { key: '已驳回', label: '已驳回' },
      ]}
      queryFields={[
        { key: 'kw', label: '样品单号', placeholder: '请输入YP样品准入单号/物料编码', keys: ['sampleNo', 'materialCode', 'materialName'] },
      ]}
      columns={[
        { key: 'sampleNo', title: '样品单号', width: 190, fixed: 'left', onClick: openSample },
        { key: 'materialCode', title: '打样物料编码', width: 140 },
        { key: 'materialName', title: '打样物料名称', width: 220 },
        { key: 'status', title: '单据状态', width: 115, align: 'center', render: v => <QqtStatusBadge value={v} /> },
        { key: 'trackingNo', title: '送样快递单号', width: 155, render: v => v || '—' },
        { key: 'createdBy', title: '创建人', width: 150 },
        { key: 'createdDate', title: '创建时间', width: 175 },
      ]}
      actionWidth={145}
      rowActions={row => [
        { label: row.status === '未回复' || row.status === '已驳回' ? '送样回复' : '查看详情', onClick: () => openSample(row) },
      ]}
    />
  );
}
