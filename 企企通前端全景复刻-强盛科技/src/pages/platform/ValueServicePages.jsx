import { useMemo, useState } from 'react';
import {
  AlertTriangle, BellRing, CheckCircle2, ExternalLink, Plus, RefreshCw, Settings, ShieldCheck,
} from 'lucide-react';
import { QqtFormGrid } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog, QqtDrawer, QqtEmpty, QqtSelect, QqtSwitch } from '../../components/Primitives';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { appendAuditLog, getActor, nextDocNo, NOW_STR, TODAY, useSrmStore } from '../../store/srmStore';

/* ========================= 1. 应用市场 ========================= */
function AppMarketView({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const apps = state.valueServices?.apps || [];

  const [configDrawer, setConfigDrawer] = useState(null); // { id, name, tag, status, config: {...} }
  const [configErrors, setConfigErrors] = useState({});

  const handleActivate = app => {
    const newKey = app.config?.appKey || `QST-${app.id}-${String(Date.now()).slice(-4)}`;
    commit(prev => {
      if (!prev.valueServices) prev.valueServices = {};
      if (!Array.isArray(prev.valueServices.apps)) prev.valueServices.apps = [];
      const target = prev.valueServices.apps.find(a => a.id === app.id);
      if (target) {
        target.status = '已开通';
        target.price = target.price?.includes('已激活') ? target.price : `${target.price}（已激活）`;
        target.config = {
          endpoint: target.config?.endpoint || 'https://open.qstech.internal/v1',
          appKey: newKey,
          autoSync: true,
          quota: target.config?.quota || '企业年包已生效',
        };
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/value/app/activate',
        content: `开通增值应用【${app.name}】并激活接口密钥`,
        docNo: app.id,
        actionType: '开通应用',
      });
      return prev;
    });
    ctx.notify(`已成功开通【${app.name}】，可点击「接口配置」调整端点与额度参数`);
  };

  const handleSaveConfig = () => {
    if (!configDrawer) return;
    if (!configDrawer.config.endpoint?.trim()) {
      setConfigErrors({ endpoint: '请输入 API 接口地址 (Endpoint)' });
      ctx.notify('请填写 API 接口地址 (Endpoint) 后再保存', 'error');
      return;
    }
    setConfigErrors({});
    commit(prev => {
      if (!prev.valueServices) prev.valueServices = {};
      const target = (prev.valueServices.apps || []).find(a => a.id === configDrawer.id);
      if (target) {
        target.config = { ...configDrawer.config };
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'PUT /srm/value/app/config',
        content: `更新应用【${configDrawer.name}】接口配置（Endpoint: ${configDrawer.config.endpoint}，自动同步: ${configDrawer.config.autoSync ? '开启' : '关闭'}）`,
        docNo: configDrawer.id,
        actionType: '应用接口配置',
      });
      return prev;
    });
    ctx.notify(`【${configDrawer.name}】接口参数配置已保存`);
    setConfigDrawer(null);
  };

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {apps.map(app => {
          const isOpen = app.status === '已开通';
          return (
            <div key={app.id} className="qqt-card p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2 gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#e6f7ff] text-[#0958d9] text-[11.5px] font-medium">{app.tag}</span>
                  <QqtStatusBadge value={app.status} />
                </div>
                <h3 className="text-[15px] font-semibold m-0 mb-2 text-[#262626]">{app.name}</h3>
                <p className="text-[12.5px] text-[#595959] leading-relaxed m-0">{app.desc}</p>
                {isOpen && app.config && (
                  <div className="mt-3 p-2 rounded bg-[#fafafa] border border-[#f0f0f0] text-[11.5px] text-[#595959] space-y-0.5 font-mono">
                    <div className="truncate">Endpoint: {app.config.endpoint || '—'}</div>
                    <div className="flex items-center justify-between">
                      <span>AppKey: {app.config.appKey || '—'}</span>
                      <span className={app.config.autoSync ? 'text-[#389e0d]' : 'text-[#8c8c8c]'}>
                        {app.config.autoSync ? '自动同步: 开' : '自动同步: 关'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
              <div className="mt-4 pt-3 border-t border-[#f0f0f0] flex items-center justify-between gap-2">
                <span className="text-[12px] text-[#8c8c8c] font-mono truncate">{app.price}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isOpen ? (
                    <QqtButton
                      icon={Settings}
                      onClick={() => {
                        setConfigErrors({});
                        setConfigDrawer({
                          id: app.id,
                          name: app.name,
                          tag: app.tag,
                          config: {
                            endpoint: app.config?.endpoint || '',
                            appKey: app.config?.appKey || '',
                            autoSync: Boolean(app.config?.autoSync),
                            quota: app.config?.quota || '',
                          },
                        });
                      }}
                    >
                      接口配置
                    </QqtButton>
                  ) : (
                    <QqtButton tone="primary" onClick={() => handleActivate(app)}>
                      {app.status === '可试用' ? '立即开通试用' : '立即开通'}
                    </QqtButton>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {configDrawer && (
        <QqtDrawer
          open
          title={`接口配置 · ${configDrawer.name}`}
          width={460}
          onClose={() => { setConfigErrors({}); setConfigDrawer(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setConfigErrors({}); setConfigDrawer(null); }}>取消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={handleSaveConfig}
              >
                保存配置
              </QqtButton>
            </>
          }
        >
          <div className="space-y-4 text-[13px]">
            <div className="p-3 bg-[#f0f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
              应用分类：{configDrawer.tag} · 配置保存后立即生效并写入系统审计日志。
            </div>
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>API 接口地址 (Endpoint)：</span>
              <input
                value={configDrawer.config.endpoint}
                onChange={e => {
                  if (configErrors.endpoint) setConfigErrors({});
                  setConfigDrawer(old => ({ ...old, config: { ...old.config, endpoint: e.target.value } }));
                }}
                placeholder="https://openapi.example.com/v1"
                className={`qqt-input w-full font-mono ${configErrors.endpoint ? '!border-[#ff4d4f]' : ''}`}
              />
              {configErrors.endpoint && <div className="qqt-form-error">{configErrors.endpoint}</div>}
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">应用密钥 (AppKey)：</span>
              <input
                value={configDrawer.config.appKey}
                onChange={e => setConfigDrawer(old => ({ ...old, config: { ...old.config, appKey: e.target.value } }))}
                placeholder="输入企业授权 AppKey"
                className="qqt-input w-full font-mono"
              />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">调用额度 / 套餐配额 (Quota)：</span>
              <input
                value={configDrawer.config.quota}
                onChange={e => setConfigDrawer(old => ({ ...old, config: { ...old.config, quota: e.target.value } }))}
                placeholder="如：4,820次 / 企业年包不限次"
                className="qqt-input w-full"
              />
            </label>
            <div className="flex items-center justify-between p-3 border border-[#e8e8e8] rounded bg-[#fafafa]">
              <div>
                <div className="font-medium text-[#262626]">定时自动同步数据 (AutoSync)</div>
                <div className="text-[11.5px] text-[#8c8c8c]">开启后系统将按调度策略自动拉取与回写业务单据</div>
              </div>
              <QqtSwitch
                label="定时自动同步"
                checked={Boolean(configDrawer.config.autoSync)}
                onChange={v => setConfigDrawer(old => ({ ...old, config: { ...old.config, autoSync: v } }))}
              />
            </div>
          </div>
        </QqtDrawer>
      )}
    </>
  );
}

/* ========================= 2. 合作邀约 ========================= */
function CoopInvitesView({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const invites = state.valueServices?.coopInvites || [];

  const [createOpen, setCreateOpen] = useState(false);
  const [inviteErrors, setInviteErrors] = useState({});
  const [draft, setDraft] = useState({ targetCompany: '', contact: '', phone: '', category: '', remark: '' });
  const [detailId, setDetailId] = useState(null);

  const activeDetail = invites.find(i => i.id === detailId);

  const handleCreate = () => {
    const errs = {};
    if (!draft.targetCompany.trim()) errs.targetCompany = '请输入目标企业名称';
    if (!draft.contact.trim()) errs.contact = '请输入对方联系人';
    if (!draft.category.trim()) errs.category = '请输入拟合作3C品类';
    if (Object.keys(errs).length > 0) {
      setInviteErrors(errs);
      const labels = { targetCompany: '目标企业名称', contact: '对方联系人', category: '拟合作3C品类' };
      ctx.notify(`请完善必填项：${Object.keys(errs).map(k => labels[k]).join('、')}`, 'error');
      return;
    }
    setInviteErrors({});
    const inviteNo = nextDocNo('HZ', invites.map(i => i.inviteNo), 3);
    const now = NOW_STR();
    commit(prev => {
      if (!prev.valueServices) prev.valueServices = {};
      if (!Array.isArray(prev.valueServices.coopInvites)) prev.valueServices.coopInvites = [];
      prev.valueServices.coopInvites.unshift({
        id: `CI-${Date.now()}`,
        inviteNo,
        fromEls: '31088801',
        targetCompany: draft.targetCompany.trim(),
        contact: draft.contact.trim() || '商务负责人',
        phone: draft.phone.trim() || '—',
        category: draft.category.trim() || '3C核心供应链品类',
        sendTime: now,
        status: '待确认',
        remark: draft.remark.trim() || '邀请加入强盛科技SRM数字化供应链协同平台',
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/value/coopInvite/create',
        content: `发起合作邀约 ${inviteNo} -> ${draft.targetCompany.trim()}`,
        docNo: inviteNo,
        actionType: '发起合作邀约',
      });
      return prev;
    });
    setDraft({ targetCompany: '', contact: '', phone: '', category: '', remark: '' });
    setCreateOpen(false);
    ctx.notify(`合作邀约 ${inviteNo} 已发送至【${draft.targetCompany.trim()}】`);
  };

  const updateStatus = (item, nextStatus) => {
    commit(prev => {
      const target = (prev.valueServices?.coopInvites || []).find(i => i.id === item.id);
      if (target) target.status = nextStatus;
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/value/coopInvite/status',
        content: `合作邀约 ${item.inviteNo} (${item.targetCompany}) 状态变更为「${nextStatus}」`,
        docNo: item.inviteNo,
        actionType: `邀约${nextStatus}`,
      });
      return prev;
    });
    ctx.notify(`合作邀约 ${item.inviteNo} 已更新为「${nextStatus}」`);
  };

  return (
    <>
      <StandardListPage
        tableCode="CooperationInviteList"
        caption="合作邀约列表"
        rows={invites}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '待确认', label: '待确认' },
          { key: '已接受', label: '已接受' },
          { key: '已撤回', label: '已撤回' },
        ]}
        queryFields={[{ key: 'kw', label: '目标企业/单号', placeholder: '输入企业名、单号或品类', keys: ['targetCompany', 'inviteNo', 'category', 'contact'] }]}
        toolbarActions={[{ label: '+ 发起合作邀约', tone: 'primary', onClick: () => setCreateOpen(true) }]}
        columns={[
          { key: 'inviteNo', title: '邀约单号', width: 155, onClick: r => setDetailId(r.id) },
          { key: 'fromEls', title: '发起方ELS', width: 110 },
          { key: 'targetCompany', title: '目标企业名称', width: 245 },
          { key: 'contact', title: '对方联系人', width: 105 },
          { key: 'phone', title: '联系电话', width: 125 },
          { key: 'category', title: '拟合作3C品类', width: 195 },
          { key: 'sendTime', title: '发送时间', width: 160 },
          { key: 'status', title: '状态', width: 95, render: v => <QqtStatusBadge value={v} tone={v === '已撤回' ? 'neutral' : undefined} /> },
        ]}
        actionWidth={210}
        rowActions={row => [
          { label: '查看详情', onClick: () => setDetailId(row.id) },
          ...(row.status === '待确认'
            ? [
                { label: '确认接受', onClick: () => updateStatus(row, '已接受') },
                { label: '撤回邀约', danger: true, onClick: () => updateStatus(row, '已撤回') },
              ]
            : []),
        ]}
      />

      {createOpen && (
        <QqtDialog
          open
          title="发起平台合作邀约"
          width={700}
          onClose={() => { setInviteErrors({}); setCreateOpen(false); }}
          footer={
            <>
              <QqtButton onClick={() => { setInviteErrors({}); setCreateOpen(false); }}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleCreate}>
                发送邀约
              </QqtButton>
            </>
          }
        >
          <QqtFormGrid
            editable
            values={draft}
            errors={inviteErrors}
            onChange={(k, v) => {
              if (inviteErrors[k]) setInviteErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
              setDraft(old => ({ ...old, [k]: v }));
            }}
            fields={[
              { key: 'targetCompany', label: '目标企业名称', required: true, span: 3 },
              { key: 'contact', label: '对方联系人', required: true },
              { key: 'phone', label: '联系电话' },
              { key: 'category', label: '拟合作3C品类', required: true, span: 2 },
              { key: 'remark', label: '合作邀约说明', type: 'textarea', span: 3 },
            ]}
          />
        </QqtDialog>
      )}

      {activeDetail && (
        <QqtDialog
          open
          title={`合作邀约详情 · ${activeDetail.inviteNo}`}
          width={700}
          onClose={() => setDetailId(null)}
          footer={
            <>
              <QqtButton onClick={() => setDetailId(null)}>关闭</QqtButton>
              {activeDetail.status === '待确认' && (
                <>
                  <QqtButton danger onClick={() => updateStatus(activeDetail, '已撤回')}>撤回邀约</QqtButton>
                  <QqtButton tone="primary" onClick={() => updateStatus(activeDetail, '已接受')}>标记为已接受</QqtButton>
                </>
              )}
            </>
          }
        >
          <QqtFormGrid
            values={activeDetail}
            fields={[
              { key: 'inviteNo', label: '邀约单号' },
              { key: 'fromEls', label: '发起方ELS' },
              { key: 'status', label: '邀约状态', render: v => <QqtStatusBadge value={v} tone={v === '已撤回' ? 'neutral' : undefined} /> },
              { key: 'targetCompany', label: '目标企业名称', span: 2 },
              { key: 'category', label: '拟合作3C品类' },
              { key: 'contact', label: '对方联系人' },
              { key: 'phone', label: '联系电话' },
              { key: 'sendTime', label: '发送时间' },
              { key: 'remark', label: '邀约备注说明', span: 3 },
            ]}
          />
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 3. 平台商机大厅 ========================= */
function PlatformOppsView({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const opps = state.valueServices?.opportunities || [];

  const [detailId, setDetailId] = useState(null);
  const activeOpp = opps.find(o => o.id === detailId);

  const handleEnroll = opp => {
    if (opp.enrolled) return;
    commit(prev => {
      const target = (prev.valueServices?.opportunities || []).find(o => o.id === opp.id);
      if (target && !target.enrolled) {
        target.enrolled = true;
        target.enrolledCount = (Number(target.enrolledCount) || 0) + 1;
        target.enrollTime = NOW_STR();
        target.enrollActor = actor;
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/value/opportunity/enroll',
        content: `报名公开寻源商机：${opp.title}`,
        docNo: opp.id,
        actionType: '商机报名',
      });
      return prev;
    });
    ctx.notify(`已成功报名商机【${opp.title}】，报名状态已持久化`);
  };

  return (
    <>
      <StandardListPage
        tableCode="PlatformOpportunityList"
        caption="公开寻源商机大厅"
        rows={opps}
        queryFields={[{ key: 'kw', label: '商机标题/品类', placeholder: '输入关键字或品类', keys: ['title', 'category', 'buyer'] }]}
        columns={[
          { key: 'title', title: '公开寻源商机标题', width: 340, onClick: r => setDetailId(r.id) },
          { key: 'buyer', title: '采购企业', width: 210 },
          { key: 'category', title: '需求品类', width: 155 },
          { key: 'budget', title: '年采预算规模', width: 120 },
          { key: 'enrolledCount', title: '已报名家数', width: 100, type: 'number' },
          { key: 'publishDate', title: '发布日期', width: 115 },
          { key: 'deadline', title: '报名截止日期', width: 120 },
          {
            key: 'enrolled',
            title: '报名状态',
            width: 95,
            render: v => <QqtStatusBadge value={v ? '已报名' : '招募中'} tone={v ? 'success' : 'info'} />,
          },
        ]}
        actionWidth={165}
        rowActions={row => [
          { label: '商机详情', onClick: () => setDetailId(row.id) },
          {
            label: row.enrolled ? '已报名' : '立即报名',
            disabled: Boolean(row.enrolled),
            onClick: () => handleEnroll(row),
          },
        ]}
      />

      {activeOpp && (
        <QqtDialog
          open
          title={`商机招募详情 · ${activeOpp.id}`}
          width={680}
          onClose={() => setDetailId(null)}
          footer={
            <>
              <QqtButton onClick={() => setDetailId(null)}>关闭</QqtButton>
              <QqtButton tone="primary" disabled={Boolean(activeOpp.enrolled)} onClick={() => handleEnroll(activeOpp)}>
                {activeOpp.enrolled ? '已完成报名' : '立即提交报名'}
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3">
            <QqtFormGrid
              values={activeOpp}
              fields={[
                { key: 'title', label: '商机标题', span: 3 },
                { key: 'buyer', label: '招募采购企业', span: 2 },
                { key: 'category', label: '需求品类' },
                { key: 'budget', label: '年采预算规模' },
                { key: 'publishDate', label: '发布日期' },
                { key: 'deadline', label: '报名截止日期' },
                { key: 'enrolledCount', label: '已报名企业数' },
                {
                  key: 'enrolled',
                  label: '我方报名状态',
                  span: 2,
                  render: v => <QqtStatusBadge value={v ? `已报名 (${activeOpp.enrollTime || TODAY})` : '未报名'} tone={v ? 'success' : 'info'} />,
                },
              ]}
            />
            <div className="p-3 bg-[#fafafa] border border-[#e8e8e8] rounded text-[12.5px] text-[#595959] leading-relaxed">
              <strong>准入与应标资格要求：</strong>需具备独立研发或规模化制造能力、ISO9001质量管理体系及对应品类安规/环保认证（RoHS 2.0/REACH/FSC/Qi2），报名后将由强盛集团寻源团队联系开展资质预审与打样评测。
            </div>
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 4. 信用中国企业报告 ========================= */
function CreditChinaView({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const reports = state.valueServices?.creditChinaReports || [];
  const [activeReport, setActiveReport] = useState(null);

  const handleSync = () => {
    commit(prev => {
      if (Array.isArray(prev.valueServices?.creditChinaReports)) {
        prev.valueServices.creditChinaReports.forEach(r => {
          r.syncDate = TODAY;
        });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/credit/creditChina/sync',
        content: `实时同步信用中国企业报告 ${reports.length} 份（纳税信用/红黑名单/行政许可与处罚）`,
        actionType: '刷新信用中国报告',
      });
      return prev;
    });
    ctx.notify(`已从「信用中国」接口实时刷新 ${reports.length} 家企业专项信用报告`);
  };

  return (
    <>
      <StandardListPage
        tableCode="Credit_creditChina"
        caption="信用中国企业信用专项报告"
        rows={reports}
        onElsClick={ctx.onElsClick}
        queryFields={[{ key: 'kw', label: '企业/信用代码', placeholder: '输入企业名称、ELS或统一社会信用代码', keys: ['supplierName', 'supplierEls', 'creditCode', 'taxGrade', 'blackList'] }]}
        toolbarActions={({ exportCsv }) => [
          { label: '实时刷新同步', tone: 'primary', icon: RefreshCw, onClick: handleSync },
          { label: '导出信用中国台账', onClick: () => exportCsv('信用中国企业报告') },
        ]}
        columns={[
          { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
          { key: 'supplierName', title: '企业名称', width: 230 },
          { key: 'creditCode', title: '统一社会信用代码', width: 185 },
          {
            key: 'taxGrade',
            title: '纳税信用等级',
            width: 115,
            render: v => <QqtStatusBadge value={v} tone={String(v).startsWith('A') ? 'success' : String(v).startsWith('B') ? 'info' : 'danger'} />,
          },
          { key: 'redList', title: '红名单资质', width: 175 },
          {
            key: 'blackList',
            title: '黑名单警示',
            width: 165,
            render: v => <QqtStatusBadge value={v || '无'} tone={v && v !== '无' ? 'danger' : 'success'} />,
          },
          { key: 'licenseCount', title: '行政许可数', width: 100, type: 'number' },
          {
            key: 'penaltyCount',
            title: '行政处罚数',
            width: 100,
            type: 'number',
            render: v => <span className={Number(v) > 0 ? 'font-mono font-bold text-[#cf1322]' : 'font-mono text-[#389e0d]'}>{v}</span>,
          },
          {
            key: 'abnormalCount',
            title: '经营异常数',
            width: 100,
            type: 'number',
            render: v => <span className={Number(v) > 0 ? 'font-mono font-bold text-[#d46b08]' : 'font-mono text-[#595959]'}>{v}</span>,
          },
          { key: 'syncDate', title: '同步日期', width: 115 },
        ]}
        actionWidth={165}
        rowActions={row => [
          { label: '专项报告', onClick: () => setActiveReport(row) },
          { label: '供方档案', onClick: () => ctx.onElsClick?.(row.supplierEls) },
        ]}
      />

      {activeReport && (
        <QqtDialog
          open
          title={`信用中国专项报告 · ${activeReport.supplierName}`}
          width={760}
          onClose={() => setActiveReport(null)}
          footer={
            <>
              <QqtButton icon={ExternalLink} onClick={() => { setActiveReport(null); ctx.onElsClick?.(activeReport.supplierEls); }}>
                查看供应商主数据
              </QqtButton>
              <QqtButton tone="primary" onClick={() => setActiveReport(null)}>关闭</QqtButton>
            </>
          }
        >
          <div className="space-y-4">
            <QqtFormGrid
              values={activeReport}
              fields={[
                { key: 'supplierName', label: '企业名称', span: 2 },
                { key: 'supplierEls', label: '供应商ELS' },
                { key: 'creditCode', label: '统一社会信用代码', span: 2 },
                { key: 'syncDate', label: '最新同步日期' },
                { key: 'taxGrade', label: '纳税信用等级', render: v => <QqtStatusBadge value={v} tone={String(v).startsWith('A') ? 'success' : 'danger'} /> },
                { key: 'redList', label: '守信激励红名单' },
                { key: 'blackList', label: '失信黑名单警示', render: v => <QqtStatusBadge value={v || '无'} tone={v && v !== '无' ? 'danger' : 'success'} /> },
              ]}
            />

            <div className="border border-[#e8e8e8] rounded p-3.5 bg-white">
              <div className="font-semibold text-[13px] text-[#0958d9] mb-2 flex items-center gap-1.5">
                <ShieldCheck size={15} /> 行政许可与资质备案清单（共 {activeReport.licenseCount || activeReport.licenses?.length || 0} 项）
              </div>
              {activeReport.licenses?.length > 0 ? (
                <ul className="m-0 pl-5 space-y-1.5 text-[12.5px] text-[#262626]">
                  {activeReport.licenses.map((lic, i) => <li key={i}>{lic}</li>)}
                </ul>
              ) : (
                <QqtEmpty text="暂无行政许可记录" />
              )}
            </div>

            <div className={`border rounded p-3.5 ${(activeReport.penalties?.length || 0) > 0 ? 'border-[#ffa39e] bg-[#fff1f0]/50' : 'border-[#b7eb8f] bg-[#f6ffed]/50'}`}>
              <div className={`font-semibold text-[13px] mb-2 flex items-center gap-1.5 ${(activeReport.penalties?.length || 0) > 0 ? 'text-[#cf1322]' : 'text-[#389e0d]'}`}>
                {(activeReport.penalties?.length || 0) > 0 ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
                行政处罚详情（共 {activeReport.penaltyCount || activeReport.penalties?.length || 0} 条）
              </div>
              {activeReport.penalties?.length > 0 ? (
                <ul className="m-0 pl-5 space-y-1.5 text-[12.5px] text-[#cf1322]">
                  {activeReport.penalties.map((pen, i) => <li key={i}>{pen}</li>)}
                </ul>
              ) : (
                <div className="text-[12.5px] text-[#389e0d]">经信用中国官网直连核查，该企业无行政处罚及严重失信违法记录。</div>
              )}
            </div>
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 5. 天眼查企业信用报告 ========================= */
function TianyanchaView({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const reports = state.valueServices?.tianyanchaReports || [];
  const [activeReport, setActiveReport] = useState(null);

  const handleSync = () => {
    commit(prev => {
      if (Array.isArray(prev.valueServices?.tianyanchaReports)) {
        prev.valueServices.tianyanchaReports.forEach(r => {
          r.syncDate = TODAY;
        });
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/credit/tianyancha/sync',
        content: `调用天眼查OpenAPI同步 ${reports.length} 家企业工商股权与司法诉讼数据`,
        actionType: '刷新天眼查报告',
      });
      return prev;
    });
    ctx.notify(`已从「天眼查」实时刷新 ${reports.length} 家企业全景风控报告`);
  };

  return (
    <>
      <StandardListPage
        tableCode="Credit_tianyancha"
        caption="天眼查企业全景信用报告"
        rows={reports}
        onElsClick={ctx.onElsClick}
        queryFields={[{ key: 'kw', label: '企业名称/ELS', placeholder: '输入企业名、ELS或经营状态', keys: ['supplierName', 'supplierEls', 'bizStatus'] }]}
        toolbarActions={({ exportCsv }) => [
          { label: '同步天眼查接口', tone: 'primary', icon: RefreshCw, onClick: handleSync },
          { label: '导出天眼查台账', onClick: () => exportCsv('天眼查企业信用报告') },
        ]}
        columns={[
          { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
          { key: 'supplierName', title: '企业名称', width: 230 },
          {
            key: 'tycScore',
            title: '天眼评分',
            width: 100,
            type: 'number',
            render: v => (
              <span className={`font-mono font-bold ${Number(v) >= 85 ? 'text-[#389e0d]' : Number(v) >= 60 ? 'text-[#d48806]' : 'text-[#cf1322]'}`}>
                {v} 分
              </span>
            ),
          },
          { key: 'bizStatus', title: '经营状态', width: 130, render: v => <QqtStatusBadge value={v} /> },
          { key: 'regCapital', title: '注册资本', width: 130 },
          {
            key: 'lawsuitCount',
            title: '司法诉讼数',
            width: 105,
            type: 'number',
            render: v => <span className={Number(v) > 0 ? 'font-mono font-semibold text-[#d46b08]' : 'font-mono text-[#595959]'}>{v}</span>,
          },
          {
            key: 'executedCount',
            title: '被执行人',
            width: 95,
            type: 'number',
            render: v => <span className={Number(v) > 0 ? 'font-mono font-bold text-[#cf1322]' : 'font-mono text-[#389e0d]'}>{v}</span>,
          },
          { key: 'pledgeCount', title: '动产抵押', width: 95, type: 'number' },
          { key: 'syncDate', title: '同步日期', width: 115 },
        ]}
        actionWidth={185}
        rowActions={row => [
          { label: '全景报告', onClick: () => setActiveReport(row) },
          { label: '供方档案', onClick: () => ctx.onElsClick?.(row.supplierEls) },
        ]}
      />

      {activeReport && (
        <QqtDialog
          open
          title={`天眼查企业全景报告 · ${activeReport.supplierName}`}
          width={760}
          onClose={() => setActiveReport(null)}
          footer={
            <>
              <QqtButton icon={ExternalLink} onClick={() => { setActiveReport(null); ctx.onElsClick?.(activeReport.supplierEls); }}>
                查看供应商主数据
              </QqtButton>
              <QqtButton tone="primary" onClick={() => setActiveReport(null)}>关闭</QqtButton>
            </>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 border border-[#e8e8e8] rounded bg-[#fafafa] text-center">
                <div className="text-[11.5px] text-[#8c8c8c]">天眼综合评分</div>
                <div className={`text-[22px] font-bold font-mono mt-1 ${activeReport.tycScore >= 85 ? 'text-[#389e0d]' : activeReport.tycScore >= 60 ? 'text-[#d48806]' : 'text-[#cf1322]'}`}>
                  {activeReport.tycScore}
                </div>
              </div>
              <div className="p-3 border border-[#e8e8e8] rounded bg-[#fafafa] text-center">
                <div className="text-[11.5px] text-[#8c8c8c]">司法涉诉案件</div>
                <div className="text-[22px] font-bold font-mono mt-1 text-[#262626]">{activeReport.lawsuitCount}</div>
              </div>
              <div className="p-3 border border-[#e8e8e8] rounded bg-[#fafafa] text-center">
                <div className="text-[11.5px] text-[#8c8c8c]">被执行人记录</div>
                <div className={`text-[22px] font-bold font-mono mt-1 ${activeReport.executedCount > 0 ? 'text-[#cf1322]' : 'text-[#389e0d]'}`}>
                  {activeReport.executedCount}
                </div>
              </div>
              <div className="p-3 border border-[#e8e8e8] rounded bg-[#fafafa] text-center">
                <div className="text-[11.5px] text-[#8c8c8c]">动产抵押</div>
                <div className="text-[22px] font-bold font-mono mt-1 text-[#262626]">{activeReport.pledgeCount}</div>
              </div>
            </div>

            <QqtFormGrid
              values={activeReport}
              fields={[
                { key: 'supplierName', label: '企业全称', span: 2 },
                { key: 'supplierEls', label: '供应商ELS' },
                { key: 'bizStatus', label: '工商经营状态', render: v => <QqtStatusBadge value={v} /> },
                { key: 'regCapital', label: '注册资本' },
                { key: 'syncDate', label: '数据同步日期' },
              ]}
            />

            <div className="border border-[#e8e8e8] rounded p-3.5 bg-white">
              <div className="font-semibold text-[13px] text-[#262626] mb-2">股权穿透与主要股东清单</div>
              {activeReport.shareholders?.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeReport.shareholders.map((sh, idx) => (
                    <div key={idx} className="px-3 py-2 bg-[#fafcff] border border-[#e6f7ff] rounded text-[12.5px]">
                      {idx + 1}. {sh}
                    </div>
                  ))}
                </div>
              ) : (
                <QqtEmpty text="暂无股权结构信息" />
              )}
            </div>

            <div className={`border rounded p-3.5 ${(activeReport.lawsuits?.length || 0) > 0 ? 'border-[#ffe58f] bg-[#fffbe6]/60' : 'border-[#b7eb8f] bg-[#f6ffed]/50'}`}>
              <div className="font-semibold text-[13px] mb-2">司法涉诉与执行记录</div>
              {activeReport.lawsuits?.length > 0 ? (
                <ul className="m-0 pl-5 space-y-1.5 text-[12.5px] text-[#262626]">
                  {activeReport.lawsuits.map((lw, i) => <li key={i}>{lw}</li>)}
                </ul>
              ) : (
                <div className="text-[12.5px] text-[#389e0d]">近三年无司法诉讼及失信被执行记录。</div>
              )}
            </div>
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 6. 监测企业清单 ========================= */
function MonitorListView({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const monitorList = state.valueServices?.monitorList || [];
  const suppliers = state.suppliers || [];

  const unmonitoredSuppliers = useMemo(() => {
    const existing = new Set(monitorList.map(m => m.supplierEls));
    return suppliers.filter(s => !existing.has(s.elsAccount));
  }, [suppliers, monitorList]);

  const [addModal, setAddModal] = useState(null);
  const [editModal, setEditModal] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);

  const openAddModal = () => {
    if (!unmonitoredSuppliers.length) {
      ctx.notify('全部供应商均已纳入监测清单，无需重复添加', 'warn');
      return;
    }
    setAddModal({
      supplierEls: unmonitoredSuppliers[0].elsAccount,
      monitorLevel: '重点履约监控',
      riskThreshold: '中风险及以上',
      alertChannel: '站内信+企微',
    });
  };

  const handleAddMonitor = () => {
    if (!addModal?.supplierEls) return;
    const sup = suppliers.find(s => s.elsAccount === addModal.supplierEls);
    if (!sup) return;
    commit(prev => {
      if (!prev.valueServices) prev.valueServices = {};
      if (!Array.isArray(prev.valueServices.monitorList)) prev.valueServices.monitorList = [];
      prev.valueServices.monitorList.unshift({
        id: `MON-${Date.now()}`,
        supplierEls: sup.elsAccount,
        supplierName: sup.name,
        monitorLevel: addModal.monitorLevel,
        riskThreshold: addModal.riskThreshold,
        alertChannel: addModal.alertChannel,
        monitorStatus: '监测中',
        alertCount: 0,
        lastCheckTime: NOW_STR(),
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/credit/monitor/add',
        content: `新增监测企业 ${sup.elsAccount}_${sup.name}（${addModal.monitorLevel} / ${addModal.riskThreshold}）`,
        docNo: sup.elsAccount,
        actionType: '添加监测企业',
      });
      return prev;
    });
    setAddModal(null);
    ctx.notify(`已将【${sup.name}】加入 7×24h 征信动态监测清单`);
  };

  const handleSaveEdit = () => {
    if (!editModal) return;
    commit(prev => {
      const target = (prev.valueServices?.monitorList || []).find(m => m.id === editModal.id);
      if (target) {
        target.monitorLevel = editModal.monitorLevel;
        target.riskThreshold = editModal.riskThreshold;
        target.alertChannel = editModal.alertChannel;
        target.lastCheckTime = NOW_STR();
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'PUT /srm/credit/monitor/config',
        content: `调整监测企业 ${editModal.supplierName} 预警规则（${editModal.monitorLevel} / ${editModal.riskThreshold} / ${editModal.alertChannel}）`,
        docNo: editModal.supplierEls,
        actionType: '修改监测配置',
      });
      return prev;
    });
    setEditModal(null);
    ctx.notify('企业监测规则配置已更新');
  };

  const handleTogglePause = row => {
    const nextStatus = row.monitorStatus === '已暂停' ? '监测中' : '已暂停';
    commit(prev => {
      const target = (prev.valueServices?.monitorList || []).find(m => m.id === row.id);
      if (target) {
        target.monitorStatus = nextStatus;
        target.lastCheckTime = NOW_STR();
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/credit/monitor/toggle',
        content: `${nextStatus === '已暂停' ? '暂停' : '恢复'}监测企业 ${row.supplierName}`,
        docNo: row.supplierEls,
        actionType: nextStatus === '已暂停' ? '暂停监测' : '恢复监测',
      });
      return prev;
    });
    ctx.notify(`已${nextStatus === '已暂停' ? '暂停' : '恢复'}对【${row.supplierName}】的风险监测`);
  };

  return (
    <>
      <StandardListPage
        tableCode="Credit_monitorList"
        caption="企业征信动态监测清单"
        rows={monitorList}
        onElsClick={ctx.onElsClick}
        statusField="monitorStatus"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '监测中', label: '监测中' },
          { key: '已触发高危告警', label: '已触发高危告警' },
          { key: '已暂停', label: '已暂停' },
        ]}
        queryFields={[{ key: 'kw', label: '企业名称/ELS', placeholder: '输入企业名、ELS或监控等级', keys: ['supplierName', 'supplierEls', 'monitorLevel', 'alertChannel'] }]}
        toolbarActions={[
          { label: '添加监测企业', tone: 'primary', icon: Plus, onClick: openAddModal },
          { label: '查看征信变更告警', icon: BellRing, onClick: () => ctx.navigate('creditChanges') },
        ]}
        columns={[
          { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
          { key: 'supplierName', title: '监测企业名称', width: 235 },
          { key: 'monitorLevel', title: '监控等级', width: 130 },
          { key: 'riskThreshold', title: '预警阈值', width: 125 },
          { key: 'alertChannel', title: '通知渠道', width: 145 },
          {
            key: 'monitorStatus',
            title: '监测状态',
            width: 130,
            render: v => (
              <QqtStatusBadge
                value={v}
                tone={v === '已触发高危告警' ? 'danger' : v === '已暂停' ? 'warning' : 'success'}
              />
            ),
          },
          {
            key: 'alertCount',
            title: '累计告警数',
            width: 105,
            type: 'number',
            render: v => (
              <button
                type="button"
                onClick={() => ctx.navigate('creditChanges')}
                className={`qqt-link font-mono ${Number(v) > 0 ? '!text-[#cf1322] font-semibold' : ''}`}
              >
                {v} 条
              </button>
            ),
          },
          { key: 'lastCheckTime', title: '最近巡检时间', width: 160 },
        ]}
        actionWidth={255}
        rowActions={row => [
          { label: '配置规则', onClick: () => setEditModal({ ...row }) },
          { label: row.monitorStatus === '已暂停' ? '恢复监测' : '暂停', onClick: () => handleTogglePause(row) },
          { label: '变更提醒', onClick: () => ctx.navigate('creditChanges') },
          { label: '移除', danger: true, onClick: () => setRemoveTarget(row) },
        ]}
      />

      {addModal && (
        <QqtDialog
          open
          title="添加征信动态监测企业"
          width={560}
          onClose={() => setAddModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setAddModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleAddMonitor}>确认加入监测</QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>选择待监测供应商（仅展示未监控供应商）：</span>
              <QqtSelect
                value={addModal.supplierEls}
                onChange={v => setAddModal(old => ({ ...old, supplierEls: v }))}
                options={unmonitoredSuppliers.map(s => ({ value: s.elsAccount, label: `${s.elsAccount} · ${s.name} (${s.stage})` }))}
                className="w-full"
              />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">监控等级：</span>
              <QqtSelect
                value={addModal.monitorLevel}
                onChange={v => setAddModal(old => ({ ...old, monitorLevel: v }))}
                options={['核心战略监控', '重点履约监控', '常规工商监控', '黑名单高危追踪']}
                className="w-full"
              />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">风险预警阈值：</span>
              <QqtSelect
                value={addModal.riskThreshold}
                onChange={v => setAddModal(old => ({ ...old, riskThreshold: v }))}
                options={['全部变更', '中风险及以上', '仅高风险告警']}
                className="w-full"
              />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">预警通知渠道：</span>
              <QqtSelect
                value={addModal.alertChannel}
                onChange={v => setAddModal(old => ({ ...old, alertChannel: v }))}
                options={['站内信', '站内信+企微', '站内信+邮件+企微']}
                className="w-full"
              />
            </label>
          </div>
        </QqtDialog>
      )}

      {editModal && (
        <QqtDialog
          open
          title={`修改监测规则 · ${editModal.supplierName}`}
          width={520}
          onClose={() => setEditModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setEditModal(null)}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSaveEdit}>保存规则</QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <label className="block">
              <span className="block mb-1 text-[#595959]">监控等级：</span>
              <QqtSelect
                value={editModal.monitorLevel}
                onChange={v => setEditModal(old => ({ ...old, monitorLevel: v }))}
                options={['核心战略监控', '重点履约监控', '常规工商监控', '黑名单高危追踪']}
                className="w-full"
              />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">风险预警阈值：</span>
              <QqtSelect
                value={editModal.riskThreshold}
                onChange={v => setEditModal(old => ({ ...old, riskThreshold: v }))}
                options={['全部变更', '中风险及以上', '仅高风险告警']}
                className="w-full"
              />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]">预警通知渠道：</span>
              <QqtSelect
                value={editModal.alertChannel}
                onChange={v => setEditModal(old => ({ ...old, alertChannel: v }))}
                options={['站内信', '站内信+企微', '站内信+邮件+企微']}
                className="w-full"
              />
            </label>
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(removeTarget)}
        title="移除企业监测确认"
        message={removeTarget ? `确认将【${removeTarget.supplierName}】移出动态风险监测清单？` : ''}
        description="移出后将停止推送该企业的工商/司法变更预警。"
        tone="danger"
        confirmText="确认移除"
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (!removeTarget) return;
          commit(prev => {
            if (Array.isArray(prev.valueServices?.monitorList)) {
              prev.valueServices.monitorList = prev.valueServices.monitorList.filter(m => m.id !== removeTarget.id);
            }
            appendAuditLog(prev, {
              user: actor,
              method: 'DELETE /srm/credit/monitor/remove',
              content: `移除监测企业 ${removeTarget.supplierEls}_${removeTarget.supplierName}`,
              docNo: removeTarget.supplierEls,
              actionType: '移除监测企业',
            });
            return prev;
          });
          ctx.notify(`已将【${removeTarget.supplierName}】从监测清单移除`);
        }}
      />
    </>
  );
}

/* ========================= 7. 征信变更提醒 ========================= */
function CreditChangesView({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const rawChanges = state.valueServices?.creditChanges || [];

  const rows = useMemo(
    () =>
      rawChanges.map(c => ({
        ...c,
        handleStatus: c.handled ? '已处置' : '待处置',
      })),
    [rawChanges]
  );

  const handleMarkDone = row => {
    commit(prev => {
      const target = (prev.valueServices?.creditChanges || []).find(c => c.id === row.id);
      if (target) {
        target.handled = true;
        target.handledBy = actor;
        target.handledTime = NOW_STR();
      }
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/credit/change/handle',
        content: `处置征信变更告警：${row.supplierName} (${row.dim} · ${row.risk})`,
        docNo: row.supplierEls,
        actionType: '征信告警已处置',
      });
      return prev;
    });
    ctx.notify(`已将【${row.supplierName}】的「${row.dim}」告警标为已处置`);
  };

  return (
    <StandardListPage
      tableCode="CreditChangeRecordList"
      caption="供应商征信风险变更提醒"
      rows={rows}
      statusField="handleStatus"
      statusTabs={[
        { key: 'ALL', label: '全部' },
        { key: '待处置', label: '待处置' },
        { key: '已处置', label: '已处置' },
      ]}
      queryFields={[
        { key: 'kw', label: '供应商/变更维度', placeholder: '输入ELS、供应商名称或风险维度', keys: ['supplierEls', 'supplierName', 'dim', 'afterVal'] },
        { key: 'risk', label: '风险等级', type: 'select', options: ['高风险', '中风险', '低风险'] },
      ]}
      onElsClick={ctx.onElsClick}
      columns={[
        { key: 'supplierEls', title: '供应商ELS账号', width: 125, isEls: true },
        { key: 'supplierName', title: '供应商名称', width: 225 },
        { key: 'dim', title: '变更维度', width: 155 },
        {
          key: 'risk',
          title: '风险级别',
          width: 95,
          render: v => <QqtStatusBadge value={v} tone={v === '低风险' ? 'success' : undefined} />,
        },
        {
          key: 'handleStatus',
          title: '处置状态',
          width: 95,
          render: v => <QqtStatusBadge value={v} tone={v === '已处置' ? 'success' : 'warning'} />,
        },
        { key: 'beforeVal', title: '变更前内容', width: 190 },
        { key: 'afterVal', title: '变更后详情', width: 340 },
        { key: 'alertDate', title: '告警日期', width: 115 },
      ]}
      actionWidth={195}
      rowActions={row => [
        {
          label: row.handled ? '已处置' : '标为已处置',
          disabled: Boolean(row.handled),
          onClick: () => handleMarkDone(row),
        },
        { label: '查看档案', onClick: () => ctx.onElsClick?.(row.supplierEls) },
      ]}
    />
  );
}

/* ========================= 统一出口 ========================= */
export function ValueServicePage({ ctx }) {
  const { pageKey } = ctx;
  if (pageKey === 'appMarket') return <AppMarketView ctx={ctx} />;
  if (pageKey === 'coopInvites') return <CoopInvitesView ctx={ctx} />;
  if (pageKey === 'platformOpps') return <PlatformOppsView ctx={ctx} />;
  if (pageKey === 'creditChina') return <CreditChinaView ctx={ctx} />;
  if (pageKey === 'tianyancha') return <TianyanchaView ctx={ctx} />;
  if (pageKey === 'monitorList') return <MonitorListView ctx={ctx} />;
  if (pageKey === 'creditChanges') return <CreditChangesView ctx={ctx} />;
  return null;
}
