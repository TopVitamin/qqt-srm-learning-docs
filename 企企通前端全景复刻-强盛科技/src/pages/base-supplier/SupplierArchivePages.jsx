import { useEffect, useMemo, useState } from 'react';
import {
  Check, CheckCircle2, Download, ExternalLink, MessageSquare, Pencil, RefreshCw,
  Send, ShieldAlert, Sparkles, Upload, XCircle,
} from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtDialog, QqtSelect } from '../../components/Primitives';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtDetailShell, QqtFormGrid, QqtTabs } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtStatusBadge, fmtNum } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { QqtAttachmentPanel } from '../../components/AttachmentPanel';
import { QqtEditableLineTable } from '../../components/EditableLineTable';
import { QqtRadarChart } from '../../components/ChartKit';
import { useDocRouteSync } from '../../hooks/useDocRouteSync';
import {
  appendAuditLog,
  getActor,
  nextDocNo,
  NOW_STR,
  pushMessage,
  resolveSupplier,
  selectOrgOptions,
  TODAY,
  useSrmStore,
} from '../../store/srmStore';
import { addHundredYears, CsvBatchImportModal, syncAttachmentToGlobal } from './sharedHelpers';

const FREEZE_MODULES_DEF = [
  { key: '注册', label: '注册/准入', desc: '冻结后禁止该供应商发起新物料分类准入及子账号扩容申请' },
  { key: '寻源', label: '寻源', desc: '冻结后在询价/竞价/招标邀标选择列表中自动屏蔽并阻断报价提交' },
  { key: '采购订单', label: '采购订单', desc: '冻结后需求池转单及手工新建PO拦截该供应商，禁止发布新订单' },
  { key: '送货/收货', label: '送货/收货', desc: '冻结后禁止供方门户创建ASN送货单及仓库扫码收货过账' },
  { key: '对账', label: '对账', desc: '冻结后暂停库存收退货凭证月结对账单生成与增值税专票登记' },
  { key: '付款', label: '付款', desc: '冻结后财务AP应付付款申请单与银企直联排款强制锁定拦截' },
];

/* ============================================================================
 * 1. 供应商精细化模块冻结弹窗（持久化 orgScope/reason/freezeLogs 并联动 orgAllocs）
 * ========================================================================== */
export function SupplierFreezeModal({ open, onClose, supplier, onSave }) {
  const { state } = useSrmStore();
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);

  const [orgScope, setOrgScope] = useState('ALL');
  const [selected, setSelected] = useState(() => supplier?.frozenModules || []);
  const [reason, setReason] = useState('IQC批次质量预警/资质复核期间阶段性业务管控');

  useEffect(() => {
    if (!supplier) return;
    const scoped = supplier.orgFrozenModules?.[orgScope];
    setSelected(Array.isArray(scoped) ? scoped : (supplier.frozenModules || []));
  }, [supplier, orgScope]);

  if (!open || !supplier) return null;

  const toggleMod = key => {
    setSelected(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
  };

  return (
    <QqtDialog
      open={open}
      title={`供应商冻结功能精细化控制 · ${supplier.name} (${supplier.elsAccount})`}
      width={760}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={() => setSelected(FREEZE_MODULES_DEF.map(m => m.key))}>一键全模块冻结</QqtButton>
          <QqtButton onClick={() => setSelected([])}>全部解冻恢复</QqtButton>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton tone="primary" onClick={() => { onSave?.(selected, orgScope, reason); onClose?.(); }}>
            保存并生效 ({selected.length}/6 已冻结)
          </QqtButton>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#fafafa] p-3 border border-[#e8e8e8] rounded-[2px]">
          <div className="text-[12.5px] flex items-center gap-2">
            <span className="text-[#8c8c8c]">当前生命周期状态：</span>
            <QqtStatusBadge value={supplier.stage} />
          </div>
          <div className="flex items-center gap-2 text-[12.5px]">
            <span className="text-[#8c8c8c] shrink-0">管控采购组织：</span>
            <QqtSelect
              value={orgScope}
              onChange={setOrgScope}
              options={[
                { value: 'ALL', label: '全局所有采购组织' },
                ...orgOpts.purchaseOrgs.map(o => ({ value: o.code, label: o.label })),
              ]}
              className="flex-1"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {FREEZE_MODULES_DEF.map(mod => {
            const frozen = selected.includes(mod.key);
            return (
              <div
                key={mod.key}
                onClick={() => toggleMod(mod.key)}
                className={`p-3 rounded-[2px] border cursor-pointer transition-colors flex items-start gap-2.5 ${
                  frozen ? 'bg-[#fff1f0] border-[#ffa39e]' : 'bg-white border-[#e8e8e8] hover:border-[#91d5ff]'
                }`}
              >
                <div className="pt-0.5" onClick={e => e.stopPropagation()}>
                  <QqtCheckbox label={mod.label} checked={frozen} onChange={() => toggleMod(mod.key)} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[13px] text-[#262626]">{mod.label}</span>
                    <QqtStatusBadge value={frozen ? '已冻结' : '正常'} />
                  </div>
                  <div className="text-[11.5px] text-[#8c8c8c] mt-1 leading-snug">{mod.desc}</div>
                </div>
              </div>
            );
          })}
        </div>

        <div>
          <div className="text-[12.5px] text-[#595959] mb-1">冻结/解冻管控原因备注（将写入管控历史与供方通知）：</div>
          <input
            type="text"
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder="请输入冻结或解冻原因..."
            className="qqt-input w-full"
          />
        </div>

        {(supplier.freezeLogs || []).length > 0 && (
          <div className="space-y-1">
            <div className="text-[12px] font-semibold text-[#595959]">历史冻结/解冻管控留痕：</div>
            <div className="qqt-table-wrap max-h-[140px]">
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th className="w-28">操作</th>
                    <th>管控明细与原因</th>
                    <th className="w-32">操作人</th>
                    <th className="w-36">时间</th>
                  </tr>
                </thead>
                <tbody>
                  {supplier.freezeLogs.map((lg, idx) => (
                    <tr key={idx}>
                      <td><QqtStatusBadge value={lg.action} /></td>
                      <td className="!whitespace-normal">{lg.detail}</td>
                      <td>{lg.actor}</td>
                      <td className="font-mono text-[11.5px]">{lg.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </QqtDialog>
  );
}

/* ============================================================================
 * 2. 供应商 360° 全景画像（统一接入 QqtRadarChart，零文字重叠 + 真实PO汇总）
 * ========================================================================== */
export function Supplier360Modal({ open, onClose, supplier, state, onOpenDetail, onOpenChat }) {
  if (!open || !supplier) return null;

  const radarAxes = [
    { key: 'cert', label: '资质体系' },
    { key: 'cost', label: '成本竞争力' },
    { key: 'event', label: '合规零违约' },
    { key: 'delivery', label: '准时交付' },
    { key: 'tech', label: '技术研发' },
    { key: 'service', label: '协同响应' },
    { key: 'batch', label: '批次稳定' },
    { key: 'quality', label: '来料品质' },
  ];
  const scores = supplier.radarScores || { cert: 85, cost: 85, event: 90, delivery: 85, tech: 85, service: 85, batch: 85, quality: 85 };

  const supOrders = (state.purchaseOrders || []).filter(p => p.supplierEls === supplier.elsAccount && p.status !== '已作废');
  const poTotalAmt = supOrders.reduce((sum, po) => {
    const sub = (po.items || []).reduce((s, i) => s + (Number(i.orderQty) || 0) * (Number(i.priceGross) || 0), 0);
    return sum + sub;
  }, 0);
  const catCount = supplier.accessCategories ? supplier.accessCategories.split(/[;,，；]/).filter(Boolean).length : 0;
  const supCerts = (state.certifications || []).filter(c => c.supplierEls === supplier.elsAccount);
  const expiredCerts = supCerts.filter(c => c.isExpired === '是');

  // 基于真实订单按月统计（无订单时诚实展示0）
  const monthMap = {};
  supOrders.forEach(po => {
    const m = String(po.poDate || po.createdDate || '2026-12').slice(0, 7);
    const amt = (po.items || []).reduce((s, i) => s + (Number(i.orderQty) || 0) * (Number(i.priceGross) || 0), 0);
    monthMap[m] = (monthMap[m] || 0) + amt;
  });
  const recentMonths = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
  const monthBars = recentMonths.map(m => ({ m: `${m.slice(5)}月`, amt: monthMap[m] || 0 }));
  const maxBar = Math.max(10000, ...monthBars.map(b => b.amt));

  return (
    <QqtDialog
      open={open}
      title={`供应商 360° 全景数字画像 · ${supplier.name}`}
      width={1060}
      onClose={onClose}
      footer={
        <>
          <QqtButton icon={MessageSquare} onClick={() => { onClose?.(); onOpenChat?.(supplier); }}>发起在线沟通</QqtButton>
          <QqtButton onClick={() => { onClose?.(); onOpenDetail?.(supplier); }}>查看9维全量档案</QqtButton>
          <QqtButton tone="primary" onClick={onClose}>关 闭</QqtButton>
        </>
      }
    >
      <div className="space-y-3.5">
        <div className="p-4 rounded-[3px] bg-gradient-to-r from-[#f0f7ff] via-[#f8fbff] to-white border border-[#bae0ff] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-[6px] bg-[#1890ff] text-white font-bold text-[18px] grid place-items-center shrink-0 shadow-sm">
              {supplier.shortName?.slice(0, 2) || supplier.name?.slice(0, 2)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-bold text-[#262626] m-0">{supplier.name}</h2>
                <QqtStatusBadge value={supplier.stage} />
                <span className="px-2 py-0.5 text-[11.5px] rounded bg-[#1890ff] text-white font-semibold">
                  {supplier.level || '待评级'} · 绩效 {supplier.perfGrade || '—'}
                </span>
                {supplier.frozenModules?.length > 0 && (
                  <span className="px-2 py-0.5 text-[11.5px] rounded bg-[#fff1f0] text-[#cf1322] border border-[#ffa39e]">
                    已冻结 {supplier.frozenModules.length} 项模块
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-[#595959] mt-1.5">
                <span>ELS账号：<strong className="font-mono text-[#262626]">{supplier.elsAccount}</strong></span>
                <span>SAP编码：<strong className="font-mono">{supplier.erpCode || '未分配'}</strong></span>
                <span>统一信用代码：<span className="font-mono">{supplier.creditCode}</span></span>
                <span>法人：{supplier.legalPerson} · 注册资本：{supplier.regCapital}</span>
                <span>主营行业：{supplier.industry}</span>
              </div>
            </div>
          </div>
          <div className="text-right px-3 py-1.5 bg-white rounded border border-[#d6e4ff]">
            <div className="text-[11px] text-[#8c8c8c]">企企通工商征信健康分</div>
            <div className={`text-[24px] font-bold font-mono leading-tight ${supplier.creditScore >= 85 ? 'text-[#389e0d]' : supplier.creditScore >= 65 ? 'text-[#d48806]' : 'text-[#cf1322]'}`}>
              {supplier.creditScore} <span className="text-[12px] font-normal">/ 100</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
          {[
            { label: '已准入品类数', val: `${catCount} 个大类`, sub: supplier.accessCategories || '待准入授权', tone: 'text-[#1890ff]' },
            { label: '有效协同模式', val: supplier.collabMode, sub: `来源：${supplier.sourceWay}`, tone: 'text-[#0958d9]' },
            { label: '系统PO订单总额', val: `¥${fmtNum(poTotalAmt / 10000, 2)}万`, sub: `关联有效订单 ${supOrders.length} 笔`, tone: 'text-[#262626]' },
            { label: '准时交货率(OTD)', val: `${scores.delivery}%`, sub: scores.delivery >= 90 ? '优于集团基准90%' : '需跟催交期承诺', tone: scores.delivery >= 90 ? 'text-[#389e0d]' : 'text-[#d48806]' },
            { label: '来料品质得分', val: `${scores.quality} 分`, sub: `批次稳定度 ${scores.batch}`, tone: scores.quality >= 85 ? 'text-[#389e0d]' : 'text-[#cf1322]' },
            { label: '最新QCDTS绩效', val: `${supplier.perfGrade || '—'} 级`, sub: `账期：${supplier.paymentTerms}`, tone: 'text-[#722ed1]' },
          ].map(kpi => (
            <div key={kpi.label} className="p-2.5 rounded-[2px] border border-[#e8e8e8] bg-[#fafafa]">
              <div className="text-[11.5px] text-[#8c8c8c]">{kpi.label}</div>
              <div className={`text-[16px] font-bold font-mono mt-0.5 ${kpi.tone}`}>{kpi.val}</div>
              <div className="text-[11px] text-[#8c8c8c] truncate mt-0.5" title={kpi.sub}>{kpi.sub}</div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[430px_1fr] gap-3.5">
          <div className="border border-[#e8e8e8] rounded-[2px] p-3 bg-white">
            <div className="w-full flex items-center justify-between mb-1">
              <span className="font-semibold text-[13px]">QCDTS 八维能力雷达图</span>
              <span className="text-[11px] text-[#8c8c8c]">悬浮顶点查看分项得分</span>
            </div>
            <QqtRadarChart
              axes={radarAxes}
              height={295}
              series={[
                { id: supplier.id, name: supplier.shortName || supplier.name, color: '#1890FF', values: scores },
                { id: 'bench', name: '集团A级标杆均值', color: '#FA8C16', values: { cert: 82, cost: 80, event: 85, delivery: 82, tech: 80, service: 82, batch: 84, quality: 83 } },
              ]}
            />
          </div>

          <div className="space-y-3 flex flex-col justify-between">
            <div className="border border-[#e8e8e8] rounded-[2px] p-3 bg-white">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-[13px]">2026下半年系统实际采购订单额（单位：万元）</span>
                <span className="text-[11.5px] text-[#8c8c8c]">实时汇总自采购订单台账</span>
              </div>
              <div className="grid grid-cols-6 gap-3 items-end h-[112px] pt-4 px-2 border-b border-[#f0f0f0]">
                {monthBars.map(item => {
                  const pct = item.amt > 0 ? Math.max(14, Math.round((item.amt / maxBar) * 76)) : 4;
                  return (
                    <div key={item.m} className="flex flex-col items-center gap-1">
                      <span className="text-[11px] font-mono text-[#0958d9] font-semibold">
                        {item.amt > 0 ? `${(item.amt / 10000).toFixed(1)}万` : '0'}
                      </span>
                      <div
                        className={`w-7 rounded-t-[2px] ${item.amt > 0 ? 'bg-gradient-to-t from-[#1890ff] to-[#69b1ff]' : 'bg-[#f0f0f0]'}`}
                        style={{ height: `${pct}px` }}
                      />
                      <span className="text-[11px] text-[#8c8c8c] pb-1">{item.m}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border border-[#e8e8e8] rounded-[2px] p-3 bg-white flex-1">
              <div className="font-semibold text-[13px] mb-2 flex items-center gap-1.5">
                <ShieldAlert size={15} className="text-[#fa8c16]" />
                <span>资质证书到期预警与工商质量风险扫描</span>
              </div>
              <div className="space-y-1.5 text-[12px]">
                {supplier.stage === '黑名单' && (
                  <div className="px-3 py-1.5 rounded bg-[#fff1f0] border border-[#ffa39e] text-[#cf1322]">
                    <strong>【集团红牌黑名单拦截】</strong>{supplier.businessScope}
                  </div>
                )}
                {supplier.stage === '淘汰供应商' && (
                  <div className="px-3 py-1.5 rounded bg-[#fff7e6] border border-[#ffd591] text-[#d46b08]">
                    <strong>【绩效淘汰记录】</strong>连续两季度QCDTS绩效评级为D级且8D整改超期，已冻结新寻源与新PO下达。
                  </div>
                )}
                {expiredCerts.map(ec => (
                  <div key={ec.id} className="px-3 py-1.5 rounded bg-[#fff1f0] border border-[#ffa39e] text-[#cf1322]">
                    <strong>【资质已过期预警】</strong>《{ec.certType}》（编号 {ec.certNo}）已于 {ec.validTo} 过期失效，请督促供方续期重传！
                  </div>
                ))}
                {supplier.stage !== '黑名单' && supplier.stage !== '淘汰供应商' && expiredCerts.length === 0 && (
                  <>
                    <div className="px-3 py-1.5 rounded bg-[#f6ffed] border border-[#b7eb8f] text-[#389e0d]">
                      ✓ 工商司法扫描正常：无经营异常、无失信被执行人记录，参保人数 {supplier.insuredCount} 人。
                    </div>
                    <div className="px-3 py-1.5 rounded bg-[#f0f5ff] border border-[#adc6ff] text-[#1d39c4]">
                      ✓ 体系认证在效：已归档有效认证证书 {supCerts.length} 份。
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </QqtDialog>
  );
}

/* ============================================================================
 * 3. 供应商主数据 (supplierMaster) —— 5生命周期Tab + 40列超宽表 + 9-Tab全量可编辑详情
 * ========================================================================== */
export function SupplierMasterPage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const actor = getActor(ctx, 'linxiaowei_林晓薇');
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);

  const [detail, setDetail] = useState(null); // { mode: 'view'|'edit', supId, draft, tab, dirty }
  const [freezeSupId, setFreezeSupId] = useState(null);
  const [portraitSupId, setPortraitSupId] = useState(null);
  const [homePortalSup, setHomePortalSup] = useState(null);
  const [importKind, setImportKind] = useState(null); // 'supplier' | 'contact' | 'address' | 'bank'
  const [stageAction, setStageAction] = useState(null); // { row, targetStage }
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);

  const openMasterDetail = (mode, sup) => {
    const cloned = structuredClone(sup);
    // 补全可编辑字段默认值（彻底消除 QqtFormGrid 硬编码 field.value 导致不可编辑的 Bug！）
    cloned.legalType = cloned.legalType || '企业法人(大陆)';
    cloned.isMicro = cloned.isMicro || (cloned.staffScale === '50人以下' ? '是' : '否');
    cloned.oldStockName = cloned.oldStockName || '—';
    cloned.regNo = cloned.regNo || (cloned.creditCode ? cloned.creditCode.slice(2, 17) : '440300208819201');
    cloned.regAuthority = cloned.regAuthority || '市场监督管理局商事登记处';
    cloned.approveDate = cloned.approveDate || '2026-04-15';
    cloned.entTags = cloned.entTags || (cloned.stage === '合格供应商' ? '高新技术企业 / RoHS合规' : '待考察企业');
    cloned.taxId = cloned.taxId || cloned.creditCode || '';
    cloned.englishName = cloned.englishName || `${(cloned.contactEmail || 'corp@3c.com').split('@')[1]?.split('.')[0]?.toUpperCase() || 'SUPPLIER'} TECH CO., LTD.`;
    cloned.orgNo = cloned.orgNo || (cloned.creditCode ? cloned.creditCode.slice(8, 17) : 'MA5SUP001');
    cloned.entRunStatus = cloned.entRunStatus || (cloned.stage === '黑名单' ? '风险管控' : '存续（在营、开业、在册）');
    cloned.bizStartDate = cloned.bizStartDate || cloned.foundDate || '2018-01-01';
    cloned.stockType = cloned.stockType || (cloned.stockCode && cloned.stockCode !== '—' ? 'A股关联/科创板' : '非上市民营科技企业');
    cloned.bizEndDate = cloned.bizEndDate || '2099-12-31 (无固定期限)';
    cloned.regionCity = cloned.regionCity || '中国 / 广东省 / 深圳市';
    cloned.website = cloned.website || `https://www.${(cloned.contactEmail || 'supplier.com').split('@')[1] || 'supplier.com'}`;
    cloned.landArea = cloned.landArea || '10,000';
    cloned.buildArea = cloned.buildArea || '18,000';
    cloned.reconAccount = cloned.reconAccount || '2202010100_应付账款-生产性材料';
    cloned.extSmtLines = cloned.extSmtLines ?? '';
    cloned.extRohsLab = cloned.extRohsLab ?? '';
    cloned.extMslCap = cloned.extMslCap ?? '';
    cloned.extEsdLevel = cloned.extEsdLevel ?? '';
    cloned.extMesTrace = cloned.extMesTrace ?? '';
    cloned.extCmrt = cloned.extCmrt ?? '';
    if (!Array.isArray(cloned.customProtocols)) cloned.customProtocols = [];

    if (!cloned.contacts?.length) {
      cloned.contacts = [
        { id: 1, subAccount: '1001', name: cloned.contactName || '管理员', title: '大客户销售总监', mobile: cloned.regMobile, email: cloned.contactEmail, fax: '0755-86220199', isDefault: '是' },
        { id: 2, subAccount: '1002', name: '品质协同主管', title: 'SQE品质接口人', mobile: '13922801988', email: `qa@${(cloned.contactEmail || 'sup.com').split('@')[1] || 'sup.com'}`, fax: '—', isDefault: '否' },
      ];
    }
    if (!cloned.addresses?.length) {
      cloned.addresses = [
        { id: 1, addrType: '注册地址', country: 'CN', prov: '广东省', city: '深圳市', dist: '产业园区', detail: cloned.regAddress, zip: '518118', contact: cloned.legalPerson, phone: cloned.regMobile, isDefault: '是' },
        { id: 2, addrType: '发货/退货工厂地址', country: 'CN', prov: '广东省', city: '东莞/深圳市', dist: '制造基地', detail: cloned.factoryAddress, zip: '523710', contact: cloned.contactName, phone: cloned.regMobile, isDefault: '是' },
      ];
    }
    if (!cloned.banks?.length) {
      cloned.banks = [
        { id: 1, country: 'CN', bankCode: '105584000018', bankName: cloned.bankName, bankAccount: cloned.bankAccount, accountHolder: cloned.name, currency: cloned.currency || '人民币', isDefault: '是', licenseFile: `${cloned.shortName}_基本存款账户开户许可证.pdf` },
      ];
    }
    if (!cloned.orgAllocs?.length) {
      cloned.orgAllocs = [
        { id: 1, purOrgCode: 'C01', purOrgName: '强盛集团战略采购中心', companyCode: cloned.companyCode, purGroup: 'Z01_IC与功率半导体组', paymentTerms: cloned.paymentTerms, currency: cloned.currency, taxCode: cloned.taxCode, orgFreeze: cloned.frozenModules?.length ? '部分冻结' : '正常' },
        { id: 2, purOrgCode: 'C02', purOrgName: '智能充电事业部采购部', companyCode: 'G02_东莞强盛智能制造有限公司', purGroup: 'Z03_精密结构与连接器组', paymentTerms: cloned.paymentTerms, currency: cloned.currency, taxCode: cloned.taxCode, orgFreeze: '正常' },
      ];
    }
    setDetail({ mode, supId: sup.id, draft: cloned, tab: 'tab1', dirty: false });
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    state.suppliers,
    (s, id) => s.id === id || s.elsAccount === String(id),
    found => openMasterDetail('view', found),
    () => setDetail(null)
  );

  const saveMasterDetail = () => {
    const d = detail.draft;
    if (!d.name?.trim()) {
      ctx?.notify?.('企业名称不能为空', 'error');
      return;
    }
    commit(prev => {
      const idx = prev.suppliers.findIndex(s => s.id === d.id);
      if (idx >= 0) {
        const cur = prev.suppliers[idx];
        prev.suppliers[idx] = {
          ...cur,
          ...d,
          // 保留最新冻结态不被旧 draft 覆盖
          frozenModules: cur.frozenModules,
          orgFrozenModules: cur.orgFrozenModules,
          freezeLogs: cur.freezeLogs,
          updatedBy: actor,
          updatedDate: NOW_STR(),
        };
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/supplier/saveMaster',
        content: `更新供应商主数据档案 ${d.name} (${d.elsAccount})`,
        docNo: d.elsAccount,
        actionType: '编辑主数据',
      });
      return prev;
    });
    ctx?.notify?.(`供应商主数据【${d.name} (${d.elsAccount})】保存成功`);
    setDetail(old => (old ? { ...old, mode: 'view', dirty: false } : null));
  };

  const handleSaveFreeze = (mods, orgScope, reason) => {
    if (!freezeSupId) return;
    dispatch({
      type: 'SAVE_SUPPLIER_FREEZE',
      supplierId: freezeSupId,
      frozenModules: mods,
      orgScope,
      reason,
      actor,
    });
    const sup = state.suppliers.find(s => s.id === freezeSupId);
    ctx?.notify?.(`已保存【${sup?.name || ''}】冻结控制（范围：${orgScope === 'ALL' ? '全局' : orgScope}，冻结 ${mods.length}/6 项）`);
  };

  const freezeTarget = state.suppliers.find(s => s.id === freezeSupId);
  const portraitTarget = state.suppliers.find(s => s.id === portraitSupId);

  if (detail) {
    const liveSup = state.suppliers.find(s => s.id === detail.supId) || detail.draft;
    const s = detail.mode === 'edit'
      ? { ...detail.draft, frozenModules: liveSup.frozenModules }
      : { ...detail.draft, frozenModules: liveSup.frozenModules, orgAllocs: liveSup.orgAllocs || detail.draft.orgAllocs };
    const editable = detail.mode === 'edit';
    const patch = (k, v) => setDetail(old => ({ ...old, draft: { ...old.draft, [k]: v }, dirty: true }));
    const supCerts = (state.certifications || []).filter(c => c.supplierEls === s.elsAccount && (c.creatorEls === (state.tenant?.elsAccount || '31088801') || c.isSent === '是'));

    // Tab 1 严格原序：30项工商征信 + 6项地址面积补充，全部绑定 draft[key]（零 hardcoded field.value！）
    const tab1Fields = [
      { key: 'elsAccount', label: '供应商ELS账号', readOnly: true, isEls: true },
      { key: 'name', label: '企业名称', required: true },
      { key: 'creditScore', label: '企业评分', readOnly: true },

      { key: 'staffScale', label: '人员规模', type: 'select', options: ['50人以下', '50-99人', '100-499人', '500-999人', '1000-1999人', '2000人以上'] },
      { key: 'bizStartDate', label: '经营开始时间', type: 'date' },
      { key: 'legalType', label: '法人类型', type: 'select', options: ['企业法人(大陆)', '外商投资法人', '港澳台法人', '个体工商户'] },

      { key: 'stockCode', label: '股票名' },
      { key: 'isMicro', label: '是否微小企业', type: 'select', options: ['否', '是'] },
      { key: 'oldStockName', label: '股票曾用名' },

      { key: 'regNo', label: '注册号' },
      { key: 'regCapital', label: '注册资本' },
      { key: 'regAuthority', label: '登记机关' },

      { key: 'regAddress', label: '注册地址' },
      { key: 'industry', label: '行业' },
      { key: 'approveDate', label: '核准时间', type: 'date' },

      { key: 'updatedDate', label: '修改时间', readOnly: true },
      { key: 'insuredCount', label: '参保人数', type: 'number' },
      { key: 'entTags', label: '企业标签' },

      { key: 'taxId', label: '纳税人识别号' },
      { key: 'businessScope', label: '经营范围' },
      { key: 'englishName', label: '英文名' },

      { key: 'shortName', label: '简称' },
      { key: 'orgNo', label: '组织编号' },
      { key: 'entRunStatus', label: '企业状态', type: 'select', options: ['存续（在营、开业、在册）', '风险管控', '停业整顿', '已注销'] },

      { key: 'foundDate', label: '成立日期', type: 'date' },
      { key: 'stockType', label: '股票类型' },
      { key: 'legalPerson', label: '法人' },

      { key: 'bizEndDate', label: '经营结束时间' },
      { key: 'paidCapital', label: '实收注册资金' },
      { key: 'enterpriseNature', label: '企业类型', type: 'select', options: ['原厂制造商', '授权代理商', 'OEM代工厂', '加工厂', '贸易现货商'] },

      { key: 'creditCode', label: '统一社会信用代码' },
      { key: 'regionCity', label: '国家/省/市' },
      { key: 'website', label: '公司网址' },
      { key: 'factoryAddress', label: '工厂地址' },
      { key: 'landArea', label: '占地面积(㎡)' },
      { key: 'buildArea', label: '建筑面积(㎡)' },
    ];

    return (
      <>
        <QqtDetailShell
          title="供应商主数据详情"
          subtitle={`${s.elsAccount} · ${s.name}`}
          copyValue={s.elsAccount}
          status={s.stage}
          dirty={editable && detail.dirty}
          onDirtyChange={ctx?.setDirty}
          backText="返 回"
          onBack={clearRouteDoc}
          actions={[
            { label: '企业主页', icon: ExternalLink, onClick: () => setHomePortalSup(s) },
            { label: '360°画像', icon: Sparkles, onClick: () => setPortraitSupId(s.id) },
            !editable
              ? { label: '编辑档案', tone: 'primary', icon: Pencil, onClick: () => setDetail(old => ({ ...old, mode: 'edit' })) }
              : { label: '保存修改', tone: 'primary', icon: Check, onClick: saveMasterDetail },
          ]}
        >
          <QqtTabs
            active={detail.tab}
            onChange={t => setDetail(old => ({ ...old, tab: t }))}
            tabs={[
              { key: 'tab1', label: '企业基本信息' },
              { key: 'tab2', label: '拓展信息' },
              { key: 'tab3', label: '联系人信息', badge: s.contacts?.length || 0 },
              { key: 'tab4', label: '地址信息', badge: s.addresses?.length || 0 },
              { key: 'tab5', label: '银行信息', badge: s.banks?.length || 0 },
              { key: 'tab6', label: '组织信息', badge: s.orgAllocs?.length || 0 },
              { key: 'tab7', label: '资质认证', badge: supCerts.length },
              { key: 'tab8', label: '自定义表一(制程能力)' },
              { key: 'tab9', label: '自定义表二(专项协议)', badge: s.customProtocols?.length || 0 },
            ]}
          />

          <div className="p-3.5">
            {detail.tab === 'tab1' && (
              <QqtFormGrid editable={editable} values={s} onElsClick={ctx?.onElsClick} onChange={patch} fields={tab1Fields} />
            )}

            {detail.tab === 'tab2' && (
              <QqtFormGrid
                editable={editable}
                values={s}
                onChange={patch}
                fields={[
                  { key: 'erpCode', label: '供应商ERP编码' },
                  { key: 'stage', label: '供应商状态', type: 'select', options: ['陌生供应商', '潜在供应商', '合格供应商', '淘汰供应商', '黑名单'] },
                  { key: 'sourceWay', label: '来源方式', readOnly: true },
                  { key: 'extApprovalStatus', label: '拓展信息审批状态', type: 'select', options: ['无需审批', '未审批', '审批通过'] },
                  { key: 'accountGroup', label: '供应商账户组', type: 'select', options: ['普通供应商', '临时供应商', '一次性供应商', '内部供应商'] },
                  { key: 'collabMode', label: '供应商协同方式', type: 'select', options: ['SRM协同', '不协同'] },
                  { key: 'supType', label: '供方类型', type: 'select', options: ['A类战略供方', 'A类核心供方', 'B类常规供方', 'B类备选供方', 'D类风险供方'] },
                  { key: 'supplierType', label: '业务细分类型' },
                  { key: 'level', label: '供应商级别', type: 'select', options: ['S级', 'A级', 'B级', 'C级', 'D级', '待评级'] },
                  { key: 'perfGrade', label: '绩效评级', type: 'select', options: ['A', 'B', 'C', 'D', '—'] },
                  { key: 'customerSpecified', label: '客户指定', type: 'select', options: ['是', '否'] },
                  { key: 'authBrand', label: '授权代理品牌' },
                  { key: 'supplierGroup', label: '供应商组' },
                  { key: 'supplierCategory', label: '供应商分类' },
                  { key: 'currency', label: '默认币别', type: 'select', options: ['人民币', '美元', '港币', '欧元'] },
                  { key: 'taxCode', label: '默认税码', type: 'select', options: ['J1', 'J13', 'J9', 'J6', 'J3', 'J0'] },
                  { key: 'paymentTerms', label: '付款条件' },
                  { key: 'reconAccount', label: '统驭科目' },
                  { key: 'accessCategories', label: '准入品类(准入回写)' },
                  { key: 'templateCode', label: '模板编号', readOnly: true },
                  { key: 'templateName', label: '模板名称', readOnly: true },
                  {
                    key: 'frozenModules',
                    label: '冻结功能控制',
                    render: () => (
                      <button type="button" onClick={() => setFreezeSupId(s.id)} className="qqt-link font-medium">
                        查看/配置明细 {s.frozenModules?.length ? `(已冻结: ${s.frozenModules.join('、')})` : '(全部正常未冻结)'}
                      </button>
                    ),
                  },
                ]}
              />
            )}

            {detail.tab === 'tab3' && (
              <QqtEditableLineTable
                title="供应商联系人列表"
                rowKey="id"
                editable={editable}
                rows={s.contacts || []}
                addLabel="新增联系人"
                onAddRow={() =>
                  patch('contacts', [
                    ...(s.contacts || []),
                    { id: Date.now(), subAccount: `100${(s.contacts?.length || 1) + 1}`, name: '新增跟单专员', title: 'PMC跟单', mobile: '13800138000', email: 'pmc@sup.com', fax: '—', isDefault: '否' },
                  ])
                }
                onChangeRow={(idx, key, val) => patch('contacts', (s.contacts || []).map((r, i) => (i === idx ? { ...r, [key]: val } : r)))}
                onDeleteRow={row => patch('contacts', (s.contacts || []).filter(x => x.id !== row.id))}
                columns={[
                  { key: 'subAccount', title: '联系人子账号', width: 120, editable: true },
                  { key: 'name', title: '联系人姓名', width: 135, editable: true },
                  { key: 'title', title: '职务', width: 165, editable: true },
                  { key: 'mobile', title: '手机号', width: 145, editable: true },
                  { key: 'email', title: '电子邮箱', width: 215, editable: true },
                  { key: 'fax', title: '传真', width: 130, editable: true },
                  { key: 'isDefault', title: '是否默认联系人', width: 125, align: 'center', editable: true, editType: 'select', options: ['是', '否'] },
                ]}
              />
            )}

            {detail.tab === 'tab4' && (
              <QqtEditableLineTable
                title="供应商地址信息"
                rowKey="id"
                editable={editable}
                rows={s.addresses || []}
                addLabel="新增地址"
                onAddRow={() =>
                  patch('addresses', [
                    ...(s.addresses || []),
                    { id: Date.now(), addrType: '备件退货地址', country: 'CN', prov: '广东省', city: '东莞市', dist: '塘厦镇', detail: '科苑城VMI前置周转仓2F', zip: '523710', contact: s.contactName, phone: s.regMobile, isDefault: '否' },
                  ])
                }
                onChangeRow={(idx, key, val) => patch('addresses', (s.addresses || []).map((r, i) => (i === idx ? { ...r, [key]: val } : r)))}
                onDeleteRow={row => patch('addresses', (s.addresses || []).filter(x => x.id !== row.id))}
                columns={[
                  { key: 'addrType', title: '地址类型', width: 145, editable: true, editType: 'select', options: ['注册地址', '发货/退货工厂地址', '备件退货地址', '办公总部地址'] },
                  { key: 'country', title: '国家', width: 75, align: 'center', editable: true },
                  { key: 'prov', title: '省', width: 95, editable: true },
                  { key: 'city', title: '市', width: 105, editable: true },
                  { key: 'dist', title: '区', width: 105, editable: true },
                  { key: 'detail', title: '详细地址', width: 260, editable: true },
                  { key: 'zip', title: '邮编', width: 90, editable: true },
                  { key: 'contact', title: '收发货联系人', width: 115, editable: true },
                  { key: 'phone', title: '联系电话', width: 135, editable: true },
                  { key: 'isDefault', title: '是否默认', width: 90, align: 'center', editable: true, editType: 'select', options: ['是', '否'] },
                ]}
              />
            )}

            {detail.tab === 'tab5' && (
              <QqtEditableLineTable
                title="供应商银行结算账户"
                rowKey="id"
                editable={editable}
                rows={s.banks || []}
                addLabel="新增银行账户"
                onAddRow={() =>
                  patch('banks', [
                    ...(s.banks || []),
                    { id: Date.now(), country: 'CN', bankCode: '308584000013', bankName: '招商银行深圳分行', bankAccount: '', accountHolder: s.name, currency: '人民币', isDefault: '否', licenseFile: `${s.shortName}_一般结算账户开户证明.pdf` },
                  ])
                }
                onChangeRow={(idx, key, val) => patch('banks', (s.banks || []).map((r, i) => (i === idx ? { ...r, [key]: val } : r)))}
                onDeleteRow={row => patch('banks', (s.banks || []).filter(x => x.id !== row.id))}
                columns={[
                  { key: 'country', title: '国家代码', width: 85, align: 'center', editable: true },
                  { key: 'bankCode', title: '银行代码/联行号', width: 150, editable: true },
                  { key: 'bankName', title: '开户行名称', width: 215, editable: true },
                  { key: 'bankAccount', title: '银行账号', width: 205, editable: true },
                  { key: 'accountHolder', title: '账户户名', width: 210, editable: true },
                  { key: 'currency', title: '币别', width: 88, align: 'center', editable: true, editType: 'select', options: ['人民币', '美元', '港币', '欧元'] },
                  { key: 'isDefault', title: '是否默认', width: 96, align: 'center', editable: true, editType: 'select', options: ['是', '否'] },
                  {
                    key: 'licenseFile',
                    title: '附件(开户许可证)',
                    width: 220,
                    render: v =>
                      v ? (
                        <button
                          type="button"
                          onClick={() => ctx?.openPreview?.({ file: { name: v, fileType: '开户许可证PDF', docNo: s.elsAccount } })}
                          className="qqt-link"
                        >
                          {v}
                        </button>
                      ) : '—',
                  },
                ]}
              />
            )}

            {detail.tab === 'tab6' && (
              <QqtEditableLineTable
                title="采购组织与公司代码分配表"
                rowKey="id"
                editable={editable}
                rows={s.orgAllocs || []}
                addLabel="新增采购组织分配"
                onAddRow={() => {
                  const pOrg = orgOpts.purchaseOrgs[0];
                  patch('orgAllocs', [
                    ...(s.orgAllocs || []),
                    {
                      id: Date.now(),
                      purOrgCode: pOrg?.code || 'C01',
                      purOrgName: pOrg?.name || '强盛集团战略采购中心',
                      companyCode: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
                      purGroup: orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体组',
                      paymentTerms: s.paymentTerms,
                      currency: s.currency,
                      taxCode: s.taxCode,
                      orgFreeze: '正常',
                    },
                  ]);
                }}
                onChangeRow={(idx, key, val) => patch('orgAllocs', (s.orgAllocs || []).map((r, i) => (i === idx ? { ...r, [key]: val } : r)))}
                onDeleteRow={row => patch('orgAllocs', (s.orgAllocs || []).filter(x => x.id !== row.id))}
                columns={[
                  { key: 'purOrgCode', title: '采购组织编码', width: 115, editable: true },
                  { key: 'purOrgName', title: '采购组织名称', width: 195, editable: true },
                  { key: 'companyCode', title: '公司代码', width: 210, editable: true, editType: 'select', options: orgOpts.companies },
                  { key: 'purGroup', title: '默认采购组', width: 185, editable: true, editType: 'select', options: orgOpts.purchaseGroups },
                  { key: 'paymentTerms', title: '付款条件', width: 170, editable: true },
                  { key: 'currency', title: '结算币种', width: 92, align: 'center', editable: true, editType: 'select', options: ['人民币', '美元', '港币', '欧元'] },
                  { key: 'taxCode', title: '税码', width: 80, align: 'center', editable: true, editType: 'select', options: ['J1', 'J13', 'J9', 'J6', 'J3', 'J0'] },
                  { key: 'orgFreeze', title: '组织级冻结状态', width: 125, align: 'center', render: v => <QqtStatusBadge value={v} /> },
                ]}
              />
            )}

            {detail.tab === 'tab7' && (
              <QqtDataTable
                caption="关联资质认证台账"
                selectable={false}
                hidePagination
                rows={supCerts}
                columns={[
                  { key: 'certType', title: '认证类型', width: 205 },
                  { key: 'certNo', title: '证书编号', width: 155 },
                  { key: 'agency', title: '认证机构', width: 185 },
                  { key: 'standard', title: '认证标准', width: 145 },
                  { key: 'validFrom', title: '生效日期', width: 115 },
                  { key: 'validTo', title: '失效日期', width: 115 },
                  { key: 'isExpired', title: '是否失效', width: 95, align: 'center', render: v => <QqtStatusBadge value={v === '是' ? '失效' : '正常'} /> },
                  {
                    key: 'dl',
                    title: '附件预览',
                    width: 110,
                    render: (_, r) => (
                      <button
                        type="button"
                        onClick={() => ctx?.openPreview?.({ file: { name: `${r.certType}_${r.certNo}.pdf`, fileType: r.certType, docNo: r.certNo } })}
                        className="qqt-link"
                      >
                        预览/下载
                      </button>
                    ),
                  },
                ]}
              />
            )}

            {detail.tab === 'tab8' && (
              <QqtFormGrid
                editable={editable}
                values={s}
                onChange={patch}
                fields={[
                  { key: 'extSmtLines', label: '产线/机台/仓储规模' },
                  { key: 'extRohsLab', label: 'RoHS/HF检验与实验室' },
                  { key: 'extMslCap', label: 'MSL湿敏与包装防护' },
                  { key: 'extEsdLevel', label: 'ESD静电防护体系' },
                  { key: 'extMesTrace', label: 'MES条码追溯深度' },
                  { key: 'extCmrt', label: '环保与冲突矿产(CMRT)' },
                ]}
              />
            )}

            {detail.tab === 'tab9' && (
              <QqtEditableLineTable
                title="自定义表二：专案模具托管与VMI安全备库约定"
                rowKey="id"
                editable={editable}
                rows={s.customProtocols || []}
                addLabel="新增专项协议条款"
                emptyText="该供应商当前无特殊专案模具或VMI备库协议"
                onAddRow={() =>
                  patch('customProtocols', [
                    ...(s.customProtocols || []),
                    { id: Date.now(), item: 'VMI安全备库协议', metric: '保持14天Rolling Forecast成品备料', owner: actor, date: TODAY },
                  ])
                }
                onChangeRow={(idx, key, val) => patch('customProtocols', (s.customProtocols || []).map((r, i) => (i === idx ? { ...r, [key]: val } : r)))}
                onDeleteRow={row => patch('customProtocols', (s.customProtocols || []).filter(x => x.id !== row.id))}
                columns={[
                  { key: 'item', title: '专项协议扩展项', width: 260, editable: true },
                  { key: 'metric', title: '核定管理参数与条款', width: 420, editable: true },
                  { key: 'owner', title: '强盛接口责任人', width: 150, editable: true },
                  { key: 'date', title: '生效日期', width: 125, editable: true, editType: 'date' },
                ]}
              />
            )}
          </div>
        </QqtDetailShell>

        <SupplierFreezeModal open={Boolean(freezeTarget)} onClose={() => setFreezeSupId(null)} supplier={freezeTarget} onSave={handleSaveFreeze} />
        <Supplier360Modal
          open={Boolean(portraitTarget)}
          onClose={() => setPortraitSupId(null)}
          supplier={portraitTarget}
          state={state}
          onOpenDetail={sup => openMasterDetail('view', sup)}
          onOpenChat={sup => ctx?.openImChat?.({ company: sup.name, name: sup.contactName, id: `IM-${sup.elsAccount}` })}
        />
        {homePortalSup && (
          <QqtDialog
            open
            title={`企企通SRM供应商企业门户主页 · ${homePortalSup.name}`}
            width={740}
            onClose={() => setHomePortalSup(null)}
            footer={<QqtButton tone="primary" onClick={() => setHomePortalSup(null)}>关闭门户预览</QqtButton>}
          >
            <div className="p-4 bg-[#f7faff] border border-[#d6e4ff] rounded space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[16px] font-bold text-[#0958d9]">{homePortalSup.name}</div>
                  <div className="text-[12px] text-[#595959] mt-0.5">ELS企业空间号：{homePortalSup.elsAccount} · 所属行业：{homePortalSup.industry}</div>
                </div>
                <QqtStatusBadge value={homePortalSup.stage} />
              </div>
              <div className="text-[12.5px] text-[#262626] leading-relaxed bg-white p-3 rounded border border-[#e8e8e8]">
                <strong>主营业务与核心产线：</strong>{homePortalSup.businessScope}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[12px] text-[#595959]">
                <div>工厂基地：{homePortalSup.factoryAddress}</div>
                <div>授权品牌：{homePortalSup.authBrand}</div>
                <div>商务对接：{homePortalSup.contactName} ({homePortalSup.contactEmail})</div>
                <div>注册资本：{homePortalSup.regCapital}（参保 {homePortalSup.insuredCount} 人）</div>
              </div>
            </div>
          </QqtDialog>
        )}
      </>
    );
  }

  // 40列超宽表（固定首列 + 表头漏斗筛选 + 区分 enterpriseNature 与 supplierType）
  const columns = [
    { key: 'elsAccount', title: '供应商ELS账号', width: 126, fixed: 'left', onClick: row => openMasterDetail('view', row) },
    { key: 'name', title: '供应商名称', width: 215 },
    { key: 'erpCode', title: '供应商ERP编码', width: 126 },
    { key: 'staffScale', title: '人员规模', width: 108 },
    { key: 'enterpriseNature', title: '企业性质', width: 112, filterable: true },
    { key: 'supType', title: '供方类型', width: 118, filterable: true },
    { key: 'stage', title: '供应商状态', width: 112, align: 'center', filterable: true, render: v => <QqtStatusBadge value={v} /> },
    { key: 'extApprovalStatus', title: '拓展信息审批状态', width: 132, align: 'center', filterable: true, render: v => <QqtStatusBadge value={v} /> },
    { key: 'collabMode', title: '供应商协同方式', width: 120, align: 'center', filterable: true, render: v => <QqtStatusBadge value={v} /> },
    { key: 'sourceWay', title: '来源方式', width: 108, align: 'center', filterable: true },
    { key: 'regMobile', title: 'SRM注册手机号', width: 126 },
    { key: 'nonAIC', title: '是否非工商注册', width: 118, align: 'center' },
    { key: 'supplierType', title: '供应商细分类型', width: 145, render: (v, r) => v || r.supplierCategory || r.enterpriseNature },
    { key: 'level', title: '供应商级别', width: 96, align: 'center' },
    { key: 'perfGrade', title: '绩效评级', width: 88, align: 'center' },
    { key: 'accountGroup', title: '供应商账户组', width: 112 },
    {
      key: 'frozenModules',
      title: '冻结功能',
      width: 132,
      align: 'center',
      exportValue: r => (r.frozenModules?.length ? `已冻:${r.frozenModules.join('/')}` : '正常'),
      render: (val, row) => (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            setFreezeSupId(row.id);
          }}
          className={`qqt-link font-medium ${val?.length ? '!text-[#cf1322]' : ''}`}
        >
          查看明细{val?.length ? `(${val.length})` : ''}
        </button>
      ),
    },
    { key: 'interfaceStatus', title: '接口状态', width: 112, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'customerSpecified', title: '客户指定', width: 88, align: 'center' },
    { key: 'templateName', title: '模板名称', width: 108 },
    { key: 'authBrand', title: '授权代理品牌', width: 165 },
    { key: 'templateCode', title: '模板编号', width: 126 },
    { key: 'accessCategories', title: '准入品类', width: 215 },
    { key: 'templateVersion', title: '模板版本', width: 88, align: 'center' },
    { key: 'supplierGroup', title: '供应商组', width: 118 },
    { key: 'supplierCategory', title: '供应商分类', width: 145 },
    { key: 'currency', title: '币别', width: 84, align: 'center' },
    { key: 'taxCode', title: '税码', width: 78, align: 'center' },
    { key: 'paymentTerms', title: '付款条件', width: 165 },
    { key: 'companyCode', title: '公司代码', width: 195 },
    { key: 'interfaceMsg', title: '接口返回信息', width: 155 },
    { key: 'mallSync', title: '商城接口状态', width: 112, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'mallMsg', title: '商城接口返回信息', width: 132 },
    { key: 'createdBy', title: '创建人', width: 136 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 136 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="SupplierMasterList"
        caption="供应商主数据全生命周期列表"
        rows={state.suppliers}
        statusField="stage"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '陌生供应商', label: '陌生供应商' },
          { key: '潜在供应商', label: '潜在供应商' },
          { key: '合格供应商', label: '合格供应商' },
          { key: '淘汰供应商', label: '淘汰供应商' },
          { key: '黑名单', label: '黑名单' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '供应商ELS账号/名称/SAP编码/准入品类', keys: ['elsAccount', 'name', 'shortName', 'erpCode', 'accessCategories'] },
          { key: 'collabMode', label: '协同方式', type: 'select', options: ['SRM协同', '不协同'] },
          { key: 'sourceWay', label: '来源方式', type: 'select', options: ['邀请注册', '采购代注册', '批量导入', '自主注册', '寻源发现转入'] },
        ]}
        toolbarActions={({ exportCsv }) => [
          { label: '供应商导入', icon: Upload, onClick: () => setImportKind('supplier') },
          { label: '列表导出', icon: Download, onClick: () => exportCsv('强盛科技供应商主数据列表') },
          { label: '供应商联系人导入', onClick: () => setImportKind('contact') },
          { label: '供应商地址导入', onClick: () => setImportKind('address') },
          { label: '供应商银行信息导入', onClick: () => setImportKind('bank') },
          { label: '供应商信息导出', onClick: () => exportCsv('供应商9维全档案导出包') },
          {
            label: '↓ 获取ERP数据',
            icon: RefreshCw,
            onClick: () => {
              commit(prev => {
                prev.suppliers.forEach(s => {
                  if (s.stage === '合格供应商') {
                    s.interfaceStatus = '同步成功';
                    s.erpCode = s.erpCode || `V20260${Math.floor(200 + Math.random() * 700)}`;
                    s.interfaceMsg = `SAP_LFA1_${s.erpCode}`;
                    s.updatedBy = 'SAP_LFA1_JOB';
                    s.updatedDate = NOW_STR();
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/supplier/syncErp',
                  content: '从 SAP LFA1/LFB1/LFM1 增量校对合格供应商主数据',
                  actionType: 'ERP同步',
                });
                return prev;
              });
              ctx?.notify?.('已从 SAP LFA1/LFB1/LFM1 增量同步最新供应商主数据并校对LIFNR编码');
            },
          },
        ]}
        secondToolbarActions={({ selectedIds, clearSelection }) => [
          {
            label: '↑ 推送到ERP',
            onClick: () => {
              commit(prev => {
                let cnt = 0;
                prev.suppliers.forEach(s => {
                  if ((!selectedIds.length || selectedIds.includes(s.id)) && s.stage === '合格供应商') {
                    s.interfaceStatus = '同步成功';
                    s.erpCode = s.erpCode || `V20260${Math.floor(100 + Math.random() * 800)}`;
                    s.interfaceMsg = `SAP_LIFNR_${s.erpCode}`;
                    cnt++;
                  }
                });
                appendAuditLog(prev, { user: actor, method: 'POST /srm/supplier/pushErp', content: `推送 ${cnt} 家合格供应商至 SAP ERP`, actionType: '推送ERP' });
                return prev;
              });
              clearSelection();
              ctx?.notify?.('已将合格供应商推送至 SAP ERP 并回填 LIFNR 客商号');
            },
          },
          {
            label: '↑ 推送到商城',
            onClick: () => {
              commit(prev => {
                let cnt = 0;
                prev.suppliers.forEach(s => {
                  if ((!selectedIds.length || selectedIds.includes(s.id)) && s.stage === '合格供应商' && s.collabMode === 'SRM协同') {
                    s.mallSync = '同步成功';
                    s.mallMsg = 'OK';
                    cnt++;
                  }
                });
                appendAuditLog(prev, { user: actor, method: 'POST /srm/supplier/pushMall', content: `推送 ${cnt} 家合格协同供方至企企通商城`, actionType: '推送商城' });
                return prev;
              });
              clearSelection();
              ctx?.notify?.('已同步合格协同供方至企企通商城商户目录');
            },
          },
          {
            label: '↑ 开通商城账号',
            onClick: () => {
              let cnt = 0;
              commit(prev => {
                prev.suppliers.forEach(s => {
                  if ((!selectedIds.length || selectedIds.includes(s.id)) && s.collabMode === 'SRM协同' && s.stage === '合格供应商') {
                    s.mallSync = '已开通';
                    s.mallMsg = `MALL_${s.elsAccount}`;
                    cnt++;
                  }
                });
                appendAuditLog(prev, { user: actor, method: 'POST /srm/supplier/openMall', content: `为 ${cnt} 家SRM协同供应商开通内采商城店铺账号`, actionType: '开通商城账号' });
                return prev;
              });
              clearSelection();
              ctx?.notify?.(cnt ? `已为 ${cnt} 家合格SRM协同供应商开通商城店铺权限` : '请勾选合格且为【SRM协同】的供应商', cnt ? 'success' : 'warn');
            },
          },
          {
            label: `供方配额管理 (${(state.quotas || []).length})`,
            onClick: () => setQuotaModalOpen(true),
          },
          {
            label: '更多',
            dropdownItems: [
              { label: '前往采购代注册建档', onClick: () => ctx?.navigate?.('replaceRegister') },
              { label: '前往邀请注册管理', onClick: () => ctx?.navigate?.('inviteRegister') },
            ],
          },
        ]}
        columns={columns}
        actionWidth={206}
        rowActions={row => [
          { label: '查看', onClick: () => openMasterDetail('view', row) },
          { label: '编辑', onClick: () => openMasterDetail('edit', row) },
          { label: '画像', onClick: () => setPortraitSupId(row.id) },
          {
            label: '更多',
            items: [
              { label: '冻结/解冻模块', onClick: () => setFreezeSupId(row.id) },
              row.stage === '陌生供应商' && {
                label: '转为潜在供应商',
                onClick: () => {
                  commit(prev => {
                    const s = prev.suppliers.find(x => x.id === row.id);
                    if (s) {
                      s.stage = '潜在供应商';
                      s.accountGroup = '临时供应商';
                      s.updatedBy = actor;
                      s.updatedDate = NOW_STR();
                    }
                    appendAuditLog(prev, { user: actor, method: 'POST /srm/supplier/stage', content: `${row.name} 转为潜在供应商`, docNo: row.elsAccount, actionType: '转潜在供应商' });
                    return prev;
                  });
                  ctx?.notify?.(`${row.name} 已转为【潜在供应商】，可发起准入立项`);
                },
              },
              { label: '发起准入申请', onClick: () => ctx?.navigate?.('supplierAccess') },
              row.stage !== '淘汰供应商' && {
                label: '淘汰供应商',
                danger: true,
                onClick: () => setStageAction({ row, targetStage: '淘汰供应商' }),
              },
              row.stage !== '黑名单' && {
                label: '拉入黑名单',
                danger: true,
                onClick: () => setStageAction({ row, targetStage: '黑名单' }),
              },
            ].filter(Boolean),
          },
        ]}
      />

      <SupplierFreezeModal open={Boolean(freezeTarget)} onClose={() => setFreezeSupId(null)} supplier={freezeTarget} onSave={handleSaveFreeze} />

      <Supplier360Modal
        open={Boolean(portraitTarget)}
        onClose={() => setPortraitSupId(null)}
        supplier={portraitTarget}
        state={state}
        onOpenDetail={sup => openMasterDetail('view', sup)}
        onOpenChat={sup => ctx?.openImChat?.({ company: sup.name, name: sup.contactName, id: `IM-${sup.elsAccount}` })}
      />

      {/* 淘汰 / 黑名单原因二次确认弹窗 */}
      <QqtConfirmDialog
        open={Boolean(stageAction)}
        title={stageAction?.targetStage === '黑名单' ? '拉入集团黑名单高危确认' : '淘汰供应商确认'}
        message={stageAction ? `确定将【${stageAction.row.name}】置为【${stageAction.targetStage}】吗？` : ''}
        description={
          stageAction?.targetStage === '黑名单'
            ? '拉入黑名单将立即全量冻结6大业务模块（注册/寻源/订单/收货/对账/付款）并通知供应商。'
            : '淘汰后将冻结【寻源】与【采购订单】模块，禁止发起新寻源及新PO。'
        }
        tone="danger"
        requireReason
        reasonLabel="淘汰/拉黑依据说明"
        onClose={() => setStageAction(null)}
        onConfirm={reason => {
          if (!stageAction) return;
          const { row, targetStage } = stageAction;
          const mods = targetStage === '黑名单' ? FREEZE_MODULES_DEF.map(m => m.key) : ['寻源', '采购订单'];
          commit(prev => {
            const s = prev.suppliers.find(x => x.id === row.id);
            if (s) {
              s.stage = targetStage;
              s.updatedBy = actor;
              s.updatedDate = NOW_STR();
            }
            return prev;
          });
          dispatch({
            type: 'SAVE_SUPPLIER_FREEZE',
            supplierId: row.id,
            frozenModules: mods,
            orgScope: 'ALL',
            reason: `【${targetStage}】${reason}`,
            actor,
          });
          ctx?.notify?.(`已将 ${row.name} 置为【${targetStage}】并生效模块冻结！`, targetStage === '黑名单' ? 'error' : 'warn');
        }}
      />

      {/* 供方配额台账弹窗 */}
      {quotaModalOpen && (
        <QqtDialog
          open
          title="供应商物料配额分配管理 (SAP MEQ1)"
          width={920}
          onClose={() => setQuotaModalOpen(false)}
          footer={<QqtButton tone="primary" onClick={() => setQuotaModalOpen(false)}>关 闭</QqtButton>}
        >
          <QqtEditableLineTable
            title="当前有效供方配额明细（调整配额占比将即时同步货源清单）"
            rowKey="id"
            editable
            rows={state.quotas || []}
            onChangeRow={(idx, key, val) => {
              commit(prev => {
                if (prev.quotas?.[idx]) {
                  prev.quotas[idx][key] = val;
                  prev.quotas[idx].updatedBy = actor;
                  prev.quotas[idx].updatedDate = NOW_STR();
                  const sl = (prev.sourceLists || []).find(
                    s => s.materialCode === prev.quotas[idx].materialCode && s.supplierEls === prev.quotas[idx].supplierEls
                  );
                  if (sl && key === 'quotaRatio') sl.quotaRatio = Number(val) || 0;
                }
                return prev;
              });
            }}
            columns={[
              { key: 'materialCode', title: '物料编码', width: 130 },
              { key: 'materialName', title: '物料名称', width: 185 },
              { key: 'factory', title: '工厂', width: 175 },
              { key: 'supplierEls', title: '供方ELS', width: 105 },
              { key: 'supplierName', title: '合格供应商', width: 190 },
              { key: 'quotaRatio', title: '配额(%)', width: 105, type: 'number', editable: true, editType: 'number', min: 0, max: 100 },
              { key: 'validTo', title: '有效期至', width: 112 },
              { key: 'status', title: '状态', width: 84, render: v => <QqtStatusBadge value={v} /> },
            ]}
          />
        </QqtDialog>
      )}

      {/* 4种批量导入弹窗 */}
      <CsvBatchImportModal
        open={importKind === 'supplier'}
        onClose={() => setImportKind(null)}
        title="供应商档案批量导入"
        templateFileName="供应商主数据导入模板.csv"
        columns={[
          { key: 'companyName', label: '企业名称', sample: '东莞盛邦精密注塑有限公司' },
          { key: 'contactName', label: '联系人姓名', sample: '吴建军' },
          { key: 'mobile', label: '注册手机号', sample: '13825771188' },
          { key: 'email', label: '联系邮箱', sample: 'wujj@shengbang-mold.com' },
          { key: 'stage', label: '初始阶段', sample: '潜在供应商', defaultValue: '潜在供应商' },
          { key: 'collabMode', label: '协同方式', sample: 'SRM协同', defaultValue: 'SRM协同' },
        ]}
        onImport={rows => {
          let added = 0;
          rows.forEach(r => {
            if (!r.companyName) return;
            try {
              dispatch({
                type: 'REPLACE_REGISTER_SUPPLIER',
                actor,
                sourceWay: '批量导入',
                checkDuplicate: true,
                form: {
                  typeCode: 'TC2026011001',
                  typeName: '原厂制造商',
                  typeVersion: '1',
                  companyName: r.companyName,
                  contactName: r.contactName || '管理员',
                  mobile: r.mobile || '13800138000',
                  email: r.email || 'import@supplier.com',
                  stage: r.stage || '潜在供应商',
                  nonAIC: '否',
                  collabMode: r.collabMode || 'SRM协同',
                },
              });
              added++;
            } catch {
              /* skip duplicate */
            }
          });
          ctx?.notify?.(added ? `已批量导入新建 ${added} 家供应商档案及 1001 管理员账号` : '未导入新供应商（已存在重名记录）', added ? 'success' : 'warn');
        }}
      />

      <CsvBatchImportModal
        open={importKind === 'contact'}
        onClose={() => setImportKind(null)}
        title="供应商联系人批量导入"
        templateFileName="供应商联系人导入模板.csv"
        columns={[
          { key: 'elsAccount', label: '供应商ELS账号', sample: '31015852' },
          { key: 'name', label: '联系人姓名', sample: '周敏' },
          { key: 'title', label: '职务', sample: '华南大区FAE工程师' },
          { key: 'mobile', label: '手机号', sample: '13922886655' },
          { key: 'email', label: '电子邮箱', sample: 'zhoumin@nanocore-semi.com' },
        ]}
        onImport={rows => {
          let cnt = 0;
          commit(prev => {
            rows.forEach((r, i) => {
              const sup = prev.suppliers.find(s => s.elsAccount === r.elsAccount);
              if (!sup || !r.name) return;
              if (!Array.isArray(sup.contacts)) sup.contacts = [];
              sup.contacts.push({
                id: Date.now() + i,
                subAccount: `100${sup.contacts.length + 1}`,
                name: r.name,
                title: r.title || '业务跟单',
                mobile: r.mobile || '—',
                email: r.email || '—',
                fax: '—',
                isDefault: '否',
              });
              cnt++;
            });
            appendAuditLog(prev, { user: actor, method: 'POST /srm/supplier/importContacts', content: `批量导入 ${cnt} 条供应商联系人`, actionType: '导入联系人' });
            return prev;
          });
          ctx?.notify?.(cnt ? `已导入 ${cnt} 条供应商联系人` : '未匹配到有效供应商ELS账号', cnt ? 'success' : 'warn');
        }}
      />

      <CsvBatchImportModal
        open={importKind === 'address'}
        onClose={() => setImportKind(null)}
        title="供应商地址库批量导入"
        templateFileName="供应商地址导入模板.csv"
        columns={[
          { key: 'elsAccount', label: '供应商ELS账号', sample: '31015852' },
          { key: 'addrType', label: '地址类型', sample: '备件退货地址' },
          { key: 'prov', label: '省', sample: '广东省' },
          { key: 'city', label: '市', sample: '东莞市' },
          { key: 'detail', label: '详细地址', sample: '塘厦镇电子配套前置周转仓3号门' },
        ]}
        onImport={rows => {
          let cnt = 0;
          commit(prev => {
            rows.forEach((r, i) => {
              const sup = prev.suppliers.find(s => s.elsAccount === r.elsAccount);
              if (!sup || !r.detail) return;
              if (!Array.isArray(sup.addresses)) sup.addresses = [];
              sup.addresses.push({
                id: Date.now() + i,
                addrType: r.addrType || '发货地址',
                country: 'CN',
                prov: r.prov || '广东省',
                city: r.city || '深圳市',
                dist: '—',
                detail: r.detail,
                zip: '518000',
                contact: sup.contactName,
                phone: sup.regMobile,
                isDefault: '否',
              });
              cnt++;
            });
            appendAuditLog(prev, { user: actor, method: 'POST /srm/supplier/importAddresses', content: `批量导入 ${cnt} 条供应商地址`, actionType: '导入地址' });
            return prev;
          });
          ctx?.notify?.(cnt ? `已导入 ${cnt} 条供应商地址` : '未匹配到有效供应商ELS账号', cnt ? 'success' : 'warn');
        }}
      />

      <CsvBatchImportModal
        open={importKind === 'bank'}
        onClose={() => setImportKind(null)}
        title="供应商银行结算账户批量导入"
        templateFileName="供应商银行账户导入模板.csv"
        columns={[
          { key: 'elsAccount', label: '供应商ELS账号', sample: '31015852' },
          { key: 'bankCode', label: '联行号', sample: '308584000013' },
          { key: 'bankName', label: '开户行名称', sample: '招商银行深圳科技园支行' },
          { key: 'bankAccount', label: '银行账号', sample: '755928374610998' },
          { key: 'currency', label: '币别', sample: '人民币', defaultValue: '人民币' },
        ]}
        onImport={rows => {
          let cnt = 0;
          commit(prev => {
            rows.forEach((r, i) => {
              const sup = prev.suppliers.find(s => s.elsAccount === r.elsAccount);
              if (!sup || !r.bankAccount) return;
              if (!Array.isArray(sup.banks)) sup.banks = [];
              sup.banks.push({
                id: Date.now() + i,
                country: 'CN',
                bankCode: r.bankCode || '105584000018',
                bankName: r.bankName || '银行分支行',
                bankAccount: r.bankAccount,
                accountHolder: sup.name,
                currency: r.currency || '人民币',
                isDefault: '否',
                licenseFile: `${sup.shortName}_银行账户开户证明.pdf`,
              });
              cnt++;
            });
            appendAuditLog(prev, { user: actor, method: 'POST /srm/supplier/importBanks', content: `批量导入 ${cnt} 条供应商银行账户`, actionType: '导入银行信息' });
            return prev;
          });
          ctx?.notify?.(cnt ? `已导入 ${cnt} 条供应商银行账户` : '未匹配到有效供应商ELS账号', cnt ? 'success' : 'warn');
        }}
      />
    </>
  );
}

/* ============================================================================
 * 4. 供应商信息变更 (supplierChange，双端共用 + 3个真实差异化页签 + 已确认/BPM闭环)
 * ========================================================================== */
export function SupplierChangePage({ ctx }) {
  const { state, commit, dispatch } = useSrmStore();
  const isSup = ctx?.role === 'supplier';
  const mySup = isSup ? resolveSupplier(ctx, state.suppliers) : null;
  const myEls = isSup ? mySup.elsAccount : (state.tenant?.elsAccount || '31088801');
  const actor = getActor(ctx, isSup ? `1001_${mySup?.contactName || '赵怡'}` : 'lifeng_李峰');

  const [detail, setDetail] = useState(null); // { mode, data, diffTab, dirty }
  const [rejectTarget, setRejectTarget] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);

  const visibleRows = useMemo(() => {
    if (!isSup) return state.infoChanges;
    return state.infoChanges.filter(c => c.supplierEls === myEls);
  }, [state.infoChanges, isSup, myEls]);

  const openChangeDetail = (mode, row) => {
    const base = structuredClone(row);
    if (!base.attachments?.length) {
      base.attachments = [
        { id: 'ATT-SCN1', name: `${base.supplierName}_信息变更公章确认函_${base.changeNo}.pdf`, fileType: '公章确认函PDF', size: 614400, uploader: base.createdBy || actor, uploadTime: base.createdDate || NOW_STR(), remark: '盖章佐证扫描件' },
      ];
    }
    setDetail({ mode, data: base, diffTab: 'diff', dirty: mode === 'create' });
  };

  const { clearRouteDoc } = useDocRouteSync(
    ctx,
    visibleRows,
    (c, id) => c.id === id || c.changeNo === id,
    found => openChangeDetail('view', found),
    () => setDetail(null)
  );

  const openCreate = () => {
    const targetSup = isSup ? mySup : state.suppliers[0];
    openChangeDetail('create', {
      changeNo: nextDocNo('SCN', state.infoChanges.map(c => c.changeNo)),
      supplierEls: targetSup.elsAccount,
      supplierName: targetSup.name,
      status: '新建',
      needApproval: isSup ? '是' : '否',
      approvalStatus: isSup ? '未审批' : '无需审批',
      initiatorEls: myEls,
      flowName: isSup ? '供方核心资料变更审核流' : '采购方直接维护生效',
      fieldLabel: '开户行及银行账号',
      oldValue: `${targetSup.bankName} ${targetSup.bankAccount}`,
      newValue: '',
      reason: '',
    });
  };

  const openBpmForChange = chg => {
    const task = (state.bpmTasks || []).find(t => t.bizNo === chg.changeNo);
    ctx?.openBpmFlow?.({ docNo: chg.changeNo, bizType: chg.flowName, status: chg.approvalStatus, logs: task?.logs });
  };

  const handleConfirm = (row, pass, opinion = '', finalApprove = false) => {
    const res = dispatch({ type: 'CONFIRM_SUPPLIER_CHANGE', id: row.id, pass, opinion, finalApprove, actor });
    if (!pass) {
      ctx?.notify?.(`变更单 ${row.changeNo} 已驳回退回发起方`, 'warn');
    } else if (res?.status === '已确认') {
      ctx?.notify?.(`变更单 ${row.changeNo} 已采购确认并进入【审批中】，已推送审批中心待办（核准后正式回写主数据）`);
    } else {
      ctx?.notify?.(`变更单 ${row.changeNo} 已生效，变更字段已自动回写供应商主数据！`);
    }
    clearRouteDoc();
  };

  const saveChangeDoc = submitNow => {
    const d = detail.data;
    if (!d.newValue?.trim() || !d.reason?.trim()) {
      ctx?.notify?.('请填写变更后新值及变更原因说明', 'error');
      return;
    }
    const targetStatus = !submitNow ? '新建' : isSup ? '待确认' : '生效';
    const targetApproval = !submitNow ? '未审批' : isSup ? '未审批' : '无需审批';

    let savedId = d.id;
    commit(prev => {
      savedId = d.id || `SCN-${Date.now()}`;
      const payload = {
        ...d,
        id: savedId,
        status: targetStatus,
        approvalStatus: targetApproval,
        createdBy: d.createdBy || actor,
        createdDate: d.createdDate || NOW_STR(),
        updatedBy: actor,
        updatedDate: NOW_STR(),
      };
      if (detail.mode === 'create') {
        prev.infoChanges.unshift(payload);
      } else {
        const idx = prev.infoChanges.findIndex(x => x.id === d.id);
        if (idx >= 0) prev.infoChanges[idx] = payload;
      }
      (d.attachments || []).forEach(att =>
        syncAttachmentToGlobal(prev, att, { docNo: d.changeNo, bizType: '供应商信息变更附件', supplierEls: d.supplierEls })
      );
      if (submitNow && isSup) {
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'buyer',
          title: `【供方信息变更待确认】${d.changeNo} ${d.supplierName}`,
          content: `变更项：${d.fieldLabel}，原因：${d.reason}`,
          bizType: '信息变更',
          actionType: '提交待确认',
          route: 'supplierChange',
          docNo: d.changeNo,
        });
      }
      return prev;
    });

    if (submitNow && !isSup) {
      dispatch({ type: 'CONFIRM_SUPPLIER_CHANGE', id: savedId, pass: true, finalApprove: true, actor });
      ctx?.notify?.(`采购方变更单 ${d.changeNo} 已直接生效并回写供应商主数据！`);
    } else if (submitNow) {
      ctx?.notify?.(`变更单 ${d.changeNo} 已推送强盛科技采购端【待确认】！`);
    } else {
      ctx?.notify?.(`变更草稿 ${d.changeNo} 已保存`);
    }
    clearRouteDoc();
  };

  if (detail) {
    const d = detail.data;
    const editable = detail.mode !== 'view' && d.status === '新建';
    const buyerCanConfirm = !isSup && d.status === '待确认';
    const buyerCanFinalApprove = !isSup && d.status === '已确认';
    const targetSup = state.suppliers.find(s => s.elsAccount === d.supplierEls) || state.suppliers[0];

    const diffItems = Array.isArray(d.changes) && d.changes.length
      ? d.changes
      : [{ fieldKey: d.fieldKey, fieldLabel: d.fieldLabel, oldValue: d.oldValue, newValue: d.newValue }];

    const switchFieldPreset = fieldLabel => {
      const sup = state.suppliers.find(s => s.elsAccount === d.supplierEls) || state.suppliers[0];
      let oldVal = `${sup.bankName} ${sup.bankAccount}`;
      if (fieldLabel === '业务联系人及邮箱') oldVal = `${sup.contactName} (${sup.contactEmail})`;
      if (fieldLabel === '发货工厂地址') oldVal = sup.factoryAddress;
      if (fieldLabel === '付款条件') oldVal = sup.paymentTerms;
      setDetail(old => ({ ...old, data: { ...old.data, fieldLabel, oldValue: oldVal }, dirty: true }));
    };

    return (
      <QqtDetailShell
        title={detail.mode === 'create' ? '新建供应商信息变更单' : `供应商信息变更详情 · ${d.changeNo}`}
        subtitle={d.supplierName}
        copyValue={d.changeNo}
        status={d.status}
        dirty={editable && detail.dirty}
        onDirtyChange={ctx?.setDirty}
        onBack={clearRouteDoc}
        actions={[
          editable && { label: '保存草稿', onClick: () => saveChangeDoc(false) },
          editable && { label: isSup ? '提交推送采购确认' : '提交并直接生效', tone: 'primary', icon: Send, onClick: () => saveChangeDoc(true) },
          buyerCanConfirm && {
            label: d.needApproval === '是' ? '确认并送审(BPM)' : '确认并生效',
            tone: 'primary',
            icon: CheckCircle2,
            onClick: () => handleConfirm(d, true),
          },
          buyerCanFinalApprove && {
            label: '快捷审批生效(回写主数据)',
            tone: 'primary',
            icon: CheckCircle2,
            onClick: () => {
              const task = (state.bpmTasks || []).find(t => t.bizNo === d.changeNo && t.box === 'todo');
              if (task) {
                dispatch({ type: 'HANDLE_BPM_TASK', taskId: task.id, mode: 'approve', opinion: '信息变更终审通过并回写主数据', actor });
                ctx?.notify?.(`变更单 ${d.changeNo} 审批通过并已生效回写供应商主数据！`);
                clearRouteDoc();
              } else {
                handleConfirm(d, true, '终审生效', true);
              }
            },
          },
          (buyerCanConfirm || buyerCanFinalApprove) && {
            label: '驳回变更',
            tone: 'danger',
            icon: XCircle,
            onClick: () => setRejectTarget(d),
          },
          { label: '查看审批流', onClick: () => openBpmForChange(d) },
        ]}
      >
        <div className="p-3.5 space-y-3.5">
          <QqtFormGrid
            editable={editable}
            values={d}
            onElsClick={ctx?.onElsClick}
            onChange={(k, v) => {
              if (k === 'fieldLabel') {
                switchFieldPreset(v);
                return;
              }
              setDetail(old => {
                const nx = { ...old.data, [k]: v };
                if (k === 'supplierEls') {
                  const sup = state.suppliers.find(s => s.elsAccount === v);
                  if (sup) {
                    nx.supplierName = sup.name;
                    nx.oldValue = `${sup.bankName} ${sup.bankAccount}`;
                  }
                }
                return { ...old, data: nx, dirty: true };
              });
            }}
            fields={[
              { key: 'changeNo', label: '变更单号', readOnly: true },
              {
                key: 'supplierEls',
                label: '供应商ELS账号',
                required: true,
                readOnly: isSup,
                isEls: true,
                type: 'select',
                options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
              },
              { key: 'supplierName', label: '供应商名称', readOnly: true },
              {
                key: 'initiatorEls',
                label: '发起方ELS',
                readOnly: true,
                render: v => <span>{v} {v === d.supplierEls ? '(供方发起)' : '(采购方发起)'}</span>,
              },
              { key: 'status', label: '单据状态', readOnly: true },
              { key: 'approvalStatus', label: '审批状态', readOnly: true },
              { key: 'needApproval', label: '是否需要审批', type: 'select', options: ['是', '否'] },
              { key: 'flowName', label: '变更审批流程', readOnly: true },
              {
                key: 'fieldLabel',
                label: '变更目标模块字段',
                required: true,
                type: 'select',
                options: ['开户行及银行账号', '业务联系人及邮箱', '发货工厂地址', '付款条件', '企业核心资料批量更新'],
              },
              { key: 'reason', label: '变更原因说明', required: true, span: 3 },
            ]}
          />

          <QqtTabs
            active={detail.diffTab}
            onChange={t => setDetail(old => ({ ...old, diffTab: t }))}
            tabs={[
              { key: 'diff', label: '变更前后字段高亮对比', badge: diffItems.length },
              { key: 'base', label: '企业基本信息基线核对' },
              { key: 'evidence', label: '联系人/地址快照与佐证附件', badge: d.attachments?.length || 0 },
            ]}
          />

          {detail.diffTab === 'diff' && (
            <div className="border border-[#e8e8e8] rounded-[2px] overflow-hidden">
              <div className="px-3.5 py-2 bg-[#fafafa] border-b border-[#e8e8e8] flex items-center justify-between text-[12.5px]">
                <span className="font-semibold text-[#262626]">主数据字段变更前后差异比对 (Field Diff)</span>
                <span className="text-[#8c8c8c]">生效后将自动覆盖供应商主数据对应台账</span>
              </div>
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th className="w-14 text-center">序号</th>
                    <th className="w-48">变更属性名称</th>
                    <th className="w-[38%]">变更前原值 (Before)</th>
                    <th className="w-[38%]">变更后新值 (After · 高亮差异)</th>
                  </tr>
                </thead>
                <tbody>
                  {diffItems.map((it, idx) => (
                    <tr key={idx}>
                      <td className="text-center">{idx + 1}</td>
                      <td className="font-semibold text-[#262626]">
                        <span className="px-1.5 py-0.5 mr-1.5 text-[11px] rounded bg-[#fff7e6] text-[#d46b08] border border-[#ffd591]">修改</span>
                        {it.fieldLabel}
                      </td>
                      <td>
                        <div className="px-2.5 py-1.5 rounded bg-[#f5f5f5] border border-[#d9d9d9] text-[#8c8c8c] line-through font-mono text-[12px]">
                          {it.oldValue || '—'}
                        </div>
                      </td>
                      <td>
                        {editable && !Array.isArray(d.changes) ? (
                          <input
                            type="text"
                            value={d.newValue}
                            onChange={e => setDetail(old => ({ ...old, data: { ...old.data, newValue: e.target.value }, dirty: true }))}
                            placeholder={`请输入新的${d.fieldLabel}`}
                            className="qqt-input w-full !border-[#fa8c16] !bg-[#fffbe6] font-semibold"
                          />
                        ) : (
                          <div className="px-2.5 py-1.5 rounded bg-[#f6ffed] border border-[#95de64] text-[#237804] font-semibold font-mono text-[12.5px]">
                            {it.newValue}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {detail.diffTab === 'base' && targetSup && (
            <div className="space-y-2">
              <div className="text-[12px] text-[#595959]">
                当前供应商主数据基线档案（{targetSup.elsAccount} · {targetSup.name}），便于采购审批人对照核验：
              </div>
              <QqtFormGrid
                editable={false}
                values={targetSup}
                fields={[
                  { key: 'name', label: '现行企业名称' },
                  { key: 'creditCode', label: '统一社会信用代码' },
                  { key: 'legalPerson', label: '法定代表人' },
                  { key: 'regCapital', label: '注册资本' },
                  { key: 'bankName', label: '现行开户银行' },
                  { key: 'bankAccount', label: '现行银行账号' },
                  { key: 'paymentTerms', label: '现行付款条件' },
                  { key: 'contactName', label: '现行主联系人' },
                  { key: 'contactEmail', label: '联系邮箱' },
                  { key: 'regAddress', label: '现行注册地址', span: 3 },
                  { key: 'factoryAddress', label: '现行发货工厂地址', span: 3 },
                ]}
              />
            </div>
          )}

          {detail.diffTab === 'evidence' && (
            <QqtAttachmentPanel
              files={d.attachments || []}
              editable={editable}
              docNo={d.changeNo}
              bizType="供应商信息变更佐证"
              defaultFileType="公章变更确认函PDF"
              uploader={actor}
              ctx={ctx}
              onUpload={entry => setDetail(old => ({ ...old, data: { ...old.data, attachments: [...(old.data.attachments || []), entry] }, dirty: true }))}
              onDelete={item => setDetail(old => ({ ...old, data: { ...old.data, attachments: (old.data.attachments || []).filter(a => (a.id || a.name) !== (item.id || item.name)) }, dirty: true }))}
            />
          )}
        </div>

        <QqtConfirmDialog
          open={Boolean(rejectTarget)}
          title="驳回信息变更单确认"
          message={rejectTarget ? `确定驳回变更单【${rejectTarget.changeNo}】吗？` : ''}
          tone="danger"
          requireReason
          reasonLabel="驳回意见"
          onClose={() => setRejectTarget(null)}
          onConfirm={reason => rejectTarget && handleConfirm(rejectTarget, false, reason)}
        />
      </QqtDetailShell>
    );
  }

  const columns = [
    { key: 'changeNo', title: '变更单号', width: 156, fixed: 'left', onClick: row => openChangeDetail('view', row) },
    { key: 'supplierEls', title: '供应商ELS账号', width: 124, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 205 },
    { key: 'status', title: '单据状态', width: 102, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'needApproval', title: '是否需要审批', width: 108, align: 'center' },
    { key: 'approvalStatus', title: '审批状态', width: 104, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    {
      key: 'initiatorEls',
      title: '发起方',
      width: 145,
      render: (v, r) => <span>{v} <small className="text-[#8c8c8c]">({v === r.supplierEls ? '供方' : '采购'})</small></span>,
    },
    { key: 'fieldLabel', title: '变更项摘要', width: 165 },
    { key: 'flowName', title: '提交变更审批流程', width: 185 },
    { key: 'createdBy', title: '创建人', width: 132 },
    { key: 'createdDate', title: '创建时间', width: 158 },
    { key: 'updatedBy', title: '修改人', width: 132 },
    { key: 'updatedDate', title: '修改时间', width: 158 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="SupplierInfoChangeHeadList"
        caption="供应商信息变更列表"
        rows={visibleRows}
        onElsClick={ctx?.onElsClick}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '生效', label: '生效' },
          { key: '作废', label: '作废' },
          { key: '待确认', label: '待确认' },
          { key: '已确认', label: '已确认' },
          { key: '已驳回', label: '已驳回' },
        ]}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '变更单号/供应商账号/供应商名称/变更项', keys: ['changeNo', 'supplierEls', 'supplierName', 'fieldLabel'] },
        ]}
        toolbarActions={[
          { label: '+ 新增', tone: 'primary', onClick: openCreate },
        ]}
        columns={columns}
        actionWidth={210}
        rowActions={row => {
          const isNew = row.status === '新建';
          const canBuyerAudit = !isSup && row.status === '待确认';
          return [
            { label: '查看', onClick: () => openChangeDetail('view', row) },
            {
              label: '编辑',
              disabled: !isNew,
              reason: !isNew ? '仅新建状态允许编辑' : undefined,
              onClick: () => openChangeDetail('edit', row),
            },
            {
              label: '删除',
              danger: true,
              disabled: !isNew,
              reason: !isNew ? '仅新建状态允许删除' : undefined,
              onClick: () => setConfirmDel(row),
            },
            {
              label: '更多',
              items: [
                canBuyerAudit && { label: row.needApproval === '是' ? '确认并送审' : '确认生效', onClick: () => handleConfirm(row, true) },
                canBuyerAudit && { label: '驳回变更', danger: true, onClick: () => setRejectTarget(row) },
                isNew && {
                  label: isSup ? '发送采购确认' : '直接生效',
                  onClick: () => {
                    if (!isSup) {
                      dispatch({ type: 'CONFIRM_SUPPLIER_CHANGE', id: row.id, pass: true, finalApprove: true, actor });
                      ctx?.notify?.(`${row.changeNo} 已生效并回写主数据`);
                    } else {
                      commit(prev => {
                        const c = prev.infoChanges.find(x => x.id === row.id);
                        if (c) {
                          c.status = '待确认';
                          c.updatedBy = actor;
                          c.updatedDate = NOW_STR();
                        }
                        return prev;
                      });
                      ctx?.notify?.(`${row.changeNo} 已发送采购端待确认`);
                    }
                  },
                },
                { label: '查看流程', onClick: () => openBpmForChange(row) },
              ].filter(Boolean),
            },
          ];
        }}
      />

      <QqtConfirmDialog
        open={Boolean(rejectTarget)}
        title="驳回变更单确认"
        message={rejectTarget ? `确定驳回变更单【${rejectTarget.changeNo}】吗？` : ''}
        tone="danger"
        requireReason
        reasonLabel="驳回意见"
        onClose={() => setRejectTarget(null)}
        onConfirm={reason => rejectTarget && handleConfirm(rejectTarget, false, reason)}
      />

      <QqtConfirmDialog
        open={Boolean(confirmDel)}
        title="删除变更草稿确认"
        message={confirmDel ? `确定删除变更单草稿【${confirmDel.changeNo}】吗？` : ''}
        tone="danger"
        onClose={() => setConfirmDel(null)}
        onConfirm={() => {
          if (!confirmDel) return;
          commit(prev => {
            prev.infoChanges = prev.infoChanges.filter(x => x.id !== confirmDel.id);
            return prev;
          });
          ctx?.notify?.(`已删除变更草稿 ${confirmDel.changeNo}`);
        }}
      />
    </>
  );
}

/* ============================================================================
 * 5. 认证资料管理 (certifications，双端隔离未发草稿 + 三级守卫 + 100年长期有效 + 真实附件)
 * ========================================================================== */
export function CertificationsPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const isSup = ctx?.role === 'supplier';
  const mySup = isSup ? resolveSupplier(ctx, state.suppliers) : null;
  const myEls = isSup ? mySup.elsAccount : (state.tenant?.elsAccount || '31088801');
  const actor = getActor(ctx, isSup ? `1001_${mySup?.contactName || '赵怡'}` : 'zhangwei_张伟');

  const [modal, setModal] = useState(null); // { mode, data, longTerm, tab }
  const [confirmInvalid, setConfirmInvalid] = useState(null);

  // 严格按双端数据隔离规则过滤：对方尚未点击【发送】的草稿对本端不可见！
  const visibleRows = useMemo(() => {
    if (!isSup) {
      return state.certifications.filter(c => c.creatorEls === myEls || c.isSent === '是');
    }
    return state.certifications.filter(c => c.supplierEls === myEls && (c.creatorEls === myEls || c.isSent === '是'));
  }, [state.certifications, isSup, myEls]);

  const openCertModal = (mode, row) => {
    const defaultSup = isSup ? mySup : state.suppliers[0];
    const base = row
      ? structuredClone(row)
      : {
          creatorEls: myEls,
          supplierEls: defaultSup.elsAccount,
          supplierName: defaultSup.name,
          certType: 'ISO14001环境管理体系认证',
          isSent: '否',
          sourceType: '手工新建',
          agency: 'SGS通标标准技术服务',
          standard: 'ISO14001:2015',
          certNo: `CN26/${Math.floor(100000 + Math.random() * 899999)}`,
          certDate: TODAY,
          content: '3C智能充电功率器件与模组绿色制造体系认证',
          validFrom: TODAY,
          validTo: '2029-12-02',
          isExpired: '否',
          templateCode: 'TC2026031302',
          templateVersion: '1',
          templateName: '标准类型',
          remark: '',
        };
    if (!base.files?.length) {
      base.files = [
        { id: `CERTF-${Date.now()}`, name: `${base.certType}_${base.certNo}_正本扫描件.pdf`, fileType: '认证证书原件PDF', size: 1174405, uploader: actor, uploadTime: `${base.certDate || TODAY} 10:00:00`, remark: '体系证书扫描件' },
      ];
    }
    setModal({
      mode,
      tab: 'base',
      longTerm: row ? Number(row.validTo?.slice(0, 4)) >= 2100 : false,
      data: base,
    });
  };

  const saveCert = sendNow => {
    const d = modal.data;
    if (!d.certType || !d.validFrom || !d.validTo) {
      ctx?.notify?.('请填写认证类型、生效日期与失效日期', 'error');
      return;
    }
    const expired = d.validTo < TODAY ? '是' : '否';
    commit(prev => {
      const payload = {
        ...d,
        id: d.id || `CERT-${Date.now()}`,
        isSent: sendNow ? '是' : d.isSent,
        isExpired: expired,
      };
      if (modal.mode === 'create') {
        prev.certifications.unshift(payload);
      } else {
        const idx = prev.certifications.findIndex(x => x.id === d.id);
        if (idx >= 0) prev.certifications[idx] = payload;
      }
      (d.files || []).forEach(att =>
        syncAttachmentToGlobal(prev, att, { docNo: d.certNo, bizType: '认证资料证书', supplierEls: d.supplierEls })
      );
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/certification/save',
        content: `${sendNow ? '保存并发送' : '保存草稿'}认证资料 ${d.certType} (${d.certNo})`,
        docNo: d.certNo,
        actionType: sendNow ? '发送证书' : '保存草稿',
      });
      return prev;
    });
    ctx?.notify?.(sendNow ? `认证资料《${d.certType}》已保存并正式发送对方（已锁定不可编辑）` : `认证资料《${d.certType}》已保存草稿`);
    setModal(null);
  };

  const columns = [
    { key: 'creatorEls', title: '创建方账号', width: 112 },
    { key: 'supplierEls', title: '对方ELS账号', width: 118, isEls: true },
    { key: 'supplierName', title: '供应商名称', width: 205 },
    { key: 'certType', title: '认证类型', width: 205 },
    { key: 'isSent', title: '是否发送', width: 90, align: 'center', render: v => <QqtStatusBadge value={v} /> },
    { key: 'sourceType', title: '来源类型', width: 100, align: 'center' },
    { key: 'agency', title: '认证机构', width: 175 },
    { key: 'standard', title: '认证标准', width: 132 },
    { key: 'certNo', title: '证书编号', width: 145, onClick: row => openCertModal('view', row) },
    { key: 'certDate', title: '认证日期', width: 112 },
    { key: 'content', title: '认证内容', width: 235 },
    { key: 'validFrom', title: '生效日期', width: 112 },
    { key: 'validTo', title: '失效日期', width: 112 },
    {
      key: 'isExpired',
      title: '是否失效',
      width: 92,
      align: 'center',
      render: v => <QqtStatusBadge value={v === '是' ? '失效' : '正常'} />,
    },
    { key: 'templateCode', title: '模板编码', width: 126 },
    { key: 'templateVersion', title: '模板版本', width: 88, align: 'center' },
    { key: 'templateName', title: '模板名称', width: 102 },
    { key: 'remark', title: '备注', width: 215 },
  ];

  return (
    <>
      <StandardListPage
        tableCode="PurchaseCertificatedInfoList"
        caption="认证资料管理列表"
        rows={visibleRows}
        onElsClick={ctx?.onElsClick}
        queryFields={[
          { key: 'kw', label: '关键字', placeholder: '供应商ELS号/名称/认证类型/证书编号', keys: ['supplierEls', 'supplierName', 'certType', 'certNo', 'agency'] },
          { key: 'isSent', label: '发送状态', type: 'select', options: ['是', '否'] },
          { key: 'isExpired', label: '是否失效', type: 'select', options: ['否', '是'] },
        ]}
        toolbarActions={[
          { label: '+ 新增', tone: 'primary', onClick: () => openCertModal('create') },
          {
            label: '获取资质信息(效期巡检)',
            icon: RefreshCw,
            onClick: () => {
              let expiredCnt = 0;
              commit(prev => {
                prev.certifications.forEach(c => {
                  if (c.validTo && c.validTo < TODAY) {
                    c.isExpired = '是';
                    expiredCnt++;
                  }
                });
                appendAuditLog(prev, {
                  user: actor,
                  method: 'POST /srm/certification/scan',
                  content: `执行国家认监委与供应商证书效期巡检，扫描 ${prev.certifications.length} 份证书（失效 ${expiredCnt} 份）`,
                  actionType: '资质效期巡检',
                });
                return prev;
              });
              ctx?.notify?.(`已完成全量资质证书效期同步巡检：共检出 ${expiredCnt} 份已过期证书，状态已实时更新`);
            },
          },
        ]}
        columns={columns}
        actionWidth={206}
        rowActions={row => {
          const isCreator = row.creatorEls === myEls;
          const canEdit = isCreator && row.isSent === '否' && row.isExpired === '否';
          const canInvalidate = isCreator && row.isSent === '是' && row.isExpired === '否';

          return [
            { label: '查看', onClick: () => openCertModal('view', row) },
            {
              label: '编辑',
              disabled: !canEdit,
              reason: !isCreator ? '非创建方账号禁止编辑' : row.isSent === '是' ? '已发送证书锁定禁止编辑' : row.isExpired === '是' ? '已失效证书禁止编辑' : undefined,
              onClick: () => openCertModal('edit', row),
            },
            {
              label: '无效',
              danger: true,
              disabled: !canInvalidate,
              reason: !canInvalidate ? '仅创建方对【已发送且未失效】证书可执行置为无效' : undefined,
              onClick: () => setConfirmInvalid(row),
            },
            {
              label: '更多',
              items: [
                canEdit && {
                  label: '发送',
                  onClick: () => {
                    commit(prev => {
                      const target = prev.certifications.find(x => x.id === row.id);
                      if (target) target.isSent = '是';
                      appendAuditLog(prev, { user: actor, method: 'POST /srm/certification/send', content: `发送认证证书 ${row.certNo}`, docNo: row.certNo, actionType: '发送证书' });
                      return prev;
                    });
                    ctx?.notify?.(`证书 ${row.certNo} 已正式发送同步！`);
                  },
                },
                canEdit && {
                  label: '删除',
                  danger: true,
                  onClick: () => {
                    commit(prev => {
                      prev.certifications = prev.certifications.filter(x => x.id !== row.id);
                      return prev;
                    });
                    ctx?.notify?.(`已删除未发送草稿证书 ${row.certNo}`);
                  },
                },
                {
                  label: '预览证书扫描件',
                  onClick: () => ctx?.openPreview?.({ file: { name: `${row.certType}_${row.certNo}.pdf`, fileType: row.certType, docNo: row.certNo } }),
                },
              ].filter(Boolean),
            },
          ];
        }}
      />

      {modal && (
        <QqtDialog
          open
          title={modal.mode === 'create' ? '新增认证资料' : modal.mode === 'edit' ? '编辑认证资料' : `认证资料详情 · ${modal.data.certNo}`}
          width={800}
          onClose={() => setModal(null)}
          footer={
            modal.mode === 'view' ? (
              <QqtButton tone="primary" onClick={() => setModal(null)}>关 闭</QqtButton>
            ) : (
              <>
                <QqtButton onClick={() => setModal(null)}>取 消</QqtButton>
                <QqtButton onClick={() => saveCert(false)}>保 存</QqtButton>
                <QqtButton tone="primary" icon={Send} onClick={() => saveCert(true)}>保存并发送</QqtButton>
              </>
            )
          }
        >
          <QqtTabs
            active={modal.tab}
            onChange={t => setModal(old => ({ ...old, tab: t }))}
            tabs={[
              { key: 'base', label: '基础信息' },
              { key: 'files', label: '证书扫描件附件', badge: modal.data.files?.length || 0 },
            ]}
          />
          <div className="pt-3">
            {modal.tab === 'base' ? (
              <QqtFormGrid
                editable={modal.mode !== 'view'}
                values={modal.data}
                onChange={(k, v) => {
                  setModal(old => {
                    const nx = { ...old.data, [k]: v };
                    if (k === 'supplierEls') {
                      const sup = state.suppliers.find(s => s.elsAccount === v);
                      if (sup) nx.supplierName = sup.name;
                    }
                    if (k === 'validFrom' && old.longTerm) {
                      nx.validTo = addHundredYears(v);
                    }
                    return { ...old, data: nx };
                  });
                }}
                fields={[
                  {
                    key: 'supplierEls',
                    label: '对方ELS账号',
                    required: true,
                    readOnly: isSup,
                    type: 'select',
                    options: state.suppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount}_${s.name}` })),
                  },
                  { key: 'supplierName', label: '供应商名称', readOnly: true },
                  {
                    key: 'certType',
                    label: '认证类型',
                    required: true,
                    type: 'select',
                    options: ['ISO9001质量体系认证', 'IATF16949汽车电子体系认证', 'ISO14001环境管理体系认证', 'RoHS 2.0 & HF无卤检测报告', 'UL1642 & PSE电芯安规认证', 'USB-IF / WPC Qi2官方授权认证', 'FSC森林环保产销监管链证书'],
                  },
                  { key: 'certNo', label: '证书编号', required: true },
                  { key: 'agency', label: '认证机构' },
                  { key: 'standard', label: '认证标准' },
                  { key: 'certDate', label: '认证日期', type: 'date' },
                  { key: 'validFrom', label: '生效日期', required: true, type: 'date' },
                  {
                    key: 'validTo',
                    label: '失效日期',
                    required: true,
                    render: val =>
                      modal.mode === 'view' ? (
                        <span>{val} {Number(val?.slice(0, 4)) >= 2100 && <small className="text-[#389e0d]">(长期有效)</small>}</span>
                      ) : (
                        <div className="w-full space-y-1">
                          <input
                            type="date"
                            value={val ?? ''}
                            onChange={e => setModal(old => ({ ...old, longTerm: false, data: { ...old.data, validTo: e.target.value } }))}
                            className="qqt-input w-full"
                          />
                          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#0958d9] cursor-pointer">
                            <QqtCheckbox
                              label="长期有效(+100年)"
                              checked={modal.longTerm}
                              onChange={checked =>
                                setModal(old => ({
                                  ...old,
                                  longTerm: checked,
                                  data: {
                                    ...old.data,
                                    validTo: checked ? addHundredYears(old.data.validFrom) : '2029-12-31',
                                  },
                                }))
                              }
                            />
                            <span>长期有效（自动设+100年）</span>
                          </label>
                        </div>
                      ),
                  },
                  { key: 'content', label: '认证范围内容', span: 3 },
                  { key: 'remark', label: '备注', type: 'textarea', span: 3 },
                ]}
              />
            ) : (
              <QqtAttachmentPanel
                files={modal.data.files || []}
                editable={modal.mode !== 'view'}
                docNo={modal.data.certNo}
                bizType="认证资料证书"
                defaultFileType="认证证书扫描件PDF"
                uploader={actor}
                ctx={ctx}
                onUpload={entry => setModal(old => ({ ...old, data: { ...old.data, files: [...(old.data.files || []), entry] } }))}
                onDelete={item => setModal(old => ({ ...old, data: { ...old.data, files: (old.data.files || []).filter(f => (f.id || f.name) !== (item.id || item.name)) } }))}
              />
            )}
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(confirmInvalid)}
        title="置为失效证书确认"
        message={confirmInvalid ? `确定将证书【${confirmInvalid.certType} · ${confirmInvalid.certNo}】置为失效状态吗？` : ''}
        tone="danger"
        requireReason
        reasonLabel="失效说明"
        onClose={() => setConfirmInvalid(null)}
        onConfirm={reason => {
          if (!confirmInvalid) return;
          commit(prev => {
            const target = prev.certifications.find(x => x.id === confirmInvalid.id);
            if (target) {
              target.isExpired = '是';
              target.remark = `${target.remark ? `${target.remark}；` : ''}由创建方(${myEls})置为失效：${reason}`;
            }
            appendAuditLog(prev, { user: actor, method: 'POST /srm/certification/invalidate', content: `置证书 ${confirmInvalid.certNo} 为失效：${reason}`, docNo: confirmInvalid.certNo, actionType: '证书失效' });
            return prev;
          });
          ctx?.notify?.(`证书 ${confirmInvalid.certNo} 已置为【失效】状态`, 'warn');
        }}
      />
    </>
  );
}
