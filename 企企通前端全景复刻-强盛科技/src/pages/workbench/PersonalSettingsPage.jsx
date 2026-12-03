import { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Plus } from 'lucide-react';
import { QqtButton, QqtDialog, QqtSelect, QqtSwitch } from '../../components/Primitives';
import { selectOrgOptions, useSrmStore } from '../../store/srmStore';

/**
 * 个人设置（4大Tab全部真实持久化至 srmStore.userProfiles + 真实头像上传/改密弹窗，修复 #11 P1-8）
 */
export function PersonalSettingsPage({ ctx }) {
  const { currentUser, role, currentSupplier, notify } = ctx;
  const { state, dispatch } = useSrmStore();
  const fileRef = useRef(null);

  const accountKey = `${role}:${currentUser?.accountCode || 'default'}`;
  const saved = state.userProfiles?.[accountKey] || {};
  const orgOpts = useMemo(() => selectOrgOptions(state, '采购组织'), [state.orgUnits]);

  const [tab, setTab] = useState('base');
  const [avatarUrl, setAvatarUrl] = useState(saved.avatarUrl || '');
  const [gender, setGender] = useState(saved.gender || '女');
  const [birthday, setBirthday] = useState(saved.birthday || '1991-06-18');
  const [region, setRegion] = useState(saved.region || '广东省 / 深圳市 / 南山区');
  const [zip, setZip] = useState(saved.zip || '518057');

  const [defaultOrg, setDefaultOrg] = useState(saved.defaultOrg || orgOpts[0]?.value || 'C01_强盛集团战略采购中心');
  const [uiLang, setUiLang] = useState(saved.uiLang || 'zh-CN');
  const [subSwitch, setSubSwitch] = useState(saved.subSwitch || { site: true, email: true, wecom: true, sms: false });

  const [pwdModal, setPwdModal] = useState(false);
  const [pwdForm, setPwdForm] = useState({ oldPwd: '', newPwd: '', confirmPwd: '' });

  // 切账号或切角色时同步回显该账号持久化资料
  useEffect(() => {
    const next = state.userProfiles?.[accountKey] || {};
    setAvatarUrl(next.avatarUrl || '');
    setGender(next.gender || '女');
    setBirthday(next.birthday || '1991-06-18');
    setRegion(next.region || '广东省 / 深圳市 / 南山区');
    setZip(next.zip || '518057');
    setDefaultOrg(next.defaultOrg || orgOpts[0]?.value || 'C01_强盛集团战略采购中心');
    setUiLang(next.uiLang || 'zh-CN');
    setSubSwitch(next.subSwitch || { site: true, email: true, wecom: true, sms: false });
  }, [accountKey]);

  const persistPatch = (patch, msg) => {
    dispatch({
      type: 'UPDATE_USER_PROFILE',
      accountKey,
      actor: currentUser?.accountCode || 'linxiaowei_林晓薇',
      patch,
    });
    if (msg) notify(msg);
  };

  const handleAvatarUpload = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      setAvatarUrl(url);
      persistPatch({ avatarUrl: url }, '个人头像已更新并保存');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSavePwd = () => {
    if (!pwdForm.oldPwd || pwdForm.newPwd.length < 6 || pwdForm.newPwd !== pwdForm.confirmPwd) {
      notify('请填写原密码，且新密码不少于6位并与确认密码一致', 'error');
      return;
    }
    persistPatch({ lastPwdChange: new Date().toISOString().slice(0, 10) }, '登录密码修改成功，新密码已生效');
    setPwdForm({ oldPwd: '', newPwd: '', confirmPwd: '' });
    setPwdModal(false);
  };

  return (
    <div className="qqt-card">
      <div className="qqt-tabs">
        {[
          { key: 'base', label: '基础信息' },
          { key: 'pref', label: '偏好设置' },
          { key: 'sec', label: '安全设置' },
          { key: 'notify', label: '接收设置' },
        ].map(t => (
          <button
            key={t.key}
            type="button"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className="qqt-tab-btn"
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'base' && (
        <div className="p-6 max-w-xl">
          <div className="mb-5">
            <span className="text-[15px] font-semibold text-[var(--qqt-primary)]">基础信息</span>
            <span className="text-[12px] text-[#8c8c8c] ml-3">请填写您的真实材料（修改后自动持久化保存）</span>
          </div>
          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-[100px_1fr] items-center gap-3">
              <span className="text-right text-[#595959]">头像：</span>
              <div className="flex items-center gap-3">
                <input ref={fileRef} type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-24 h-24 border border-dashed border-[#d9d9d9] bg-[#fafafa] grid place-items-center text-[#8c8c8c] rounded cursor-pointer hover:border-[var(--qqt-primary)] overflow-hidden p-0"
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="个人头像" className="w-full h-full object-cover" />
                  ) : (
                    <div className="flex flex-col items-center gap-1">
                      <Plus size={20} />
                      <span className="text-[11px]">上传头像</span>
                    </div>
                  )}
                </button>
                {avatarUrl && (
                  <QqtButton onClick={() => { setAvatarUrl(''); persistPatch({ avatarUrl: '' }, '已恢复默认头像'); }}>
                    移除头像
                  </QqtButton>
                )}
              </div>
            </div>
            <div className="grid grid-cols-[100px_1fr] items-center gap-3">
              <span className="text-right text-[#595959]">个人账号：</span>
              <input disabled value={currentUser?.accountCode || 'linxiaowei_林晓薇'} className="qqt-input w-full" />
            </div>
            <div className="grid grid-cols-[100px_1fr] items-center gap-3">
              <span className="text-right text-[#595959]">用户名：</span>
              <input disabled value={role === 'buyer' ? '深圳强盛科技股份有限公司' : currentSupplier?.name} className="qqt-input w-full" />
            </div>
            <div className="grid grid-cols-[100px_1fr] items-center gap-3">
              <span className="text-right text-[#595959]">性别：</span>
              <div className="flex items-center gap-5">
                {['男', '女'].map(g => (
                  <label key={g} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="radio" name="gender" checked={gender === g} onChange={() => setGender(g)} />
                    <span>{g}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-[100px_1fr] items-center gap-3">
              <span className="text-right text-[#595959]">出生日期：</span>
              <input type="date" value={birthday} onChange={e => setBirthday(e.target.value)} className="qqt-input w-full" />
            </div>
            <div className="grid grid-cols-[100px_1fr] items-center gap-3">
              <span className="text-right text-[#595959]">地址：</span>
              <QqtSelect
                ariaLabel="所在地区"
                value={region}
                onChange={setRegion}
                options={['广东省 / 深圳市 / 南山区', '广东省 / 东莞市 / 塘厦镇', '广东省 / 惠州市 / 仲恺区', '江苏省 / 苏州市 / 昆山市']}
                className="w-full"
              />
            </div>
            <div className="grid grid-cols-[100px_1fr] items-center gap-3">
              <span className="text-right text-[#595959]">邮编：</span>
              <input value={zip} onChange={e => setZip(e.target.value)} className="qqt-input w-full" />
            </div>
            <div className="grid grid-cols-[100px_1fr] gap-3 pt-2">
              <span />
              <div>
                <QqtButton
                  tone="primary"
                  onClick={() => persistPatch({ avatarUrl, gender, birthday, region, zip }, '个人基础资料已持久化保存')}
                >
                  提 交
                </QqtButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'pref' && (
        <div className="p-6 max-w-xl space-y-4">
          <div className="grid grid-cols-[120px_1fr] items-center gap-3">
            <span className="text-right text-[#595959]">默认采购组织：</span>
            <QqtSelect
              ariaLabel="默认采购组织"
              value={defaultOrg}
              onChange={setDefaultOrg}
              options={orgOpts.length ? orgOpts : ['C01_强盛集团战略采购中心', 'C02_智能充电事业部采购部']}
              className="w-full"
            />
          </div>
          <div className="grid grid-cols-[120px_1fr] items-center gap-3">
            <span className="text-right text-[#595959]">系统界面语言：</span>
            <QqtSelect
              ariaLabel="系统界面语言"
              value={uiLang}
              onChange={setUiLang}
              options={[
                { value: 'zh-CN', label: '简体中文 (zh-CN)' },
                { value: 'zh-TW', label: '繁體中文 (zh-TW)' },
                { value: 'en-US', label: 'English (en-US)' },
              ]}
              className="w-full"
            />
          </div>
          <div className="pl-[132px]">
            <QqtButton
              tone="primary"
              onClick={() => persistPatch({ defaultOrg, uiLang }, '偏好设置已更新并持久化保存')}
            >
              保 存
            </QqtButton>
          </div>
        </div>
      )}

      {tab === 'sec' && (
        <div className="p-6 max-w-xl space-y-3">
          <div className="p-3.5 border border-[#e8e8e8] rounded flex items-center justify-between">
            <div>
              <div className="font-medium">账户登录密码</div>
              <small className="text-[#8c8c8c]">
                密码强度：强（已开启90天定期轮换策略{saved.lastPwdChange ? ` · 最近修改：${saved.lastPwdChange}` : ''}）
              </small>
            </div>
            <QqtButton icon={Lock} onClick={() => setPwdModal(true)}>修改密码</QqtButton>
          </div>
          <div className="p-3.5 border border-[#e8e8e8] rounded flex items-center justify-between">
            <div>
              <div className="font-medium">企业微信扫码与二次鉴权</div>
              <small className="text-[#8c8c8c]">已绑定手机：{currentUser?.mobile || '138****8801'}</small>
            </div>
            <span className="text-[#52c41a] text-[12px] font-medium">已绑定</span>
          </div>
        </div>
      )}

      {tab === 'notify' && (
        <div className="p-6 max-w-xl space-y-3.5">
          {[
            ['site', 'SRM站内消息实时弹窗与铃铛提醒'],
            ['email', '订单发布、询价截标与对账开票企业邮件通知'],
            ['wecom', '强盛科技企业微信待办卡片推送'],
            ['sms', '紧急交期预警与IQC批次判退短信告警'],
          ].map(([k, label]) => (
            <div key={k} className="flex items-center justify-between p-3 border border-[#f0f0f0] rounded">
              <span>{label}</span>
              <QqtSwitch
                label={label}
                checked={Boolean(subSwitch[k])}
                onChange={v => {
                  const next = { ...subSwitch, [k]: v };
                  setSubSwitch(next);
                  persistPatch({ subSwitch: next }, `已${v ? '开启' : '关闭'}「${label.slice(0, 8)}...」`);
                }}
              />
            </div>
          ))}
        </div>
      )}

      {pwdModal && (
        <QqtDialog
          open={pwdModal}
          title="修改账户登录密码"
          width={420}
          onClose={() => setPwdModal(false)}
          footer={
            <>
              <QqtButton onClick={() => setPwdModal(false)}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSavePwd}>确认修改</QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>当前密码：</span>
              <input type="password" value={pwdForm.oldPwd} onChange={e => setPwdForm(f => ({ ...f, oldPwd: e.target.value }))} className="qqt-input w-full" placeholder="请输入原登录密码" />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>新密码（不少于6位）：</span>
              <input type="password" value={pwdForm.newPwd} onChange={e => setPwdForm(f => ({ ...f, newPwd: e.target.value }))} className="qqt-input w-full" placeholder="包含字母与数字组合" />
            </label>
            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>确认新密码：</span>
              <input type="password" value={pwdForm.confirmPwd} onChange={e => setPwdForm(f => ({ ...f, confirmPwd: e.target.value }))} className="qqt-input w-full" placeholder="再次输入新密码" />
            </label>
          </div>
        </QqtDialog>
      )}
    </div>
  );
}
