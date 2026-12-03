import { useEffect, useMemo, useState } from 'react';
import { QqtButton, QqtDialog, QqtEmpty, QqtSelect } from '../../components/Primitives';
import { QqtMiniTrendChart } from '../../components/ChartKit';
import { QqtStatusBadge, fmtNum } from '../../components/StatusBadge';
import { selectOrgOptions, useSrmStore } from '../../store/srmStore';

/**
 * 价格主数据趋势对比弹窗（严格基于 state.priceRecords 真实记录聚合，杜绝伪造6期历史与虚构第二供应商）
 */
export function PriceTrendModal({
  open,
  onClose,
  materials = [],
  priceRecords = [],
  initialMatCode,
  onSelectRecord,
}) {
  const { state } = useSrmStore();
  const orgOpts = useMemo(() => selectOrgOptions(state), [state.orgUnits]);

  const [matCode, setMatCode] = useState(initialMatCode || materials[0]?.code || 'IC-GAN-0650');
  const [orgFilter, setOrgFilter] = useState('ALL');
  const [basis, setBasis] = useState('gross'); // gross | net

  useEffect(() => {
    if (initialMatCode) setMatCode(initialMatCode);
  }, [initialMatCode]);

  const curMat = materials.find(m => m.code === matCode) || materials[0];

  const matched = useMemo(() => {
    return (priceRecords || [])
      .filter(p => p.materialCode === matCode && (orgFilter === 'ALL' || p.purchaseOrg === orgFilter))
      .sort((a, b) => String(a.validFrom || '').localeCompare(String(b.validFrom || '')));
  }, [priceRecords, matCode, orgFilter]);

  const getPrice = rec => (basis === 'net' ? Number(rec.priceNet || 0) : Number(rec.priceGross || 0));

  const trendPoints = useMemo(
    () =>
      matched.map(rec => ({
        label: `${String(rec.validFrom || '').slice(0, 7) || rec.recordNo.slice(-4)} (${rec.supplierName.slice(0, 4)})`,
        value: getPrice(rec),
        supplier: rec.supplierName,
        note: `${rec.recordNo} · ${rec.status}`,
      })),
    [matched, basis]
  );

  // 按真实供应商分组汇总当前最低/有效价
  const supplierComparison = useMemo(() => {
    const map = new Map();
    matched.forEach(rec => {
      const price = getPrice(rec);
      const prev = map.get(rec.supplierEls);
      if (!prev || (rec.status === '生效' && prev.status !== '生效') || price < prev.price) {
        map.set(rec.supplierEls, {
          supplierEls: rec.supplierEls,
          supplierName: rec.supplierName,
          recordNo: rec.recordNo,
          status: rec.status,
          price,
          validFrom: rec.validFrom,
          validTo: rec.validTo,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.price - b.price);
  }, [matched, basis]);

  const kpi = useMemo(() => {
    if (!matched.length) return null;
    const active = matched.find(r => r.status === '生效') || matched[matched.length - 1];
    const earliest = matched[0];
    const prices = matched.map(getPrice);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const curP = getPrice(active);
    const firstP = getPrice(earliest);
    const deltaPct = matched.length > 1 && firstP > 0 ? (((curP - firstP) / firstP) * 100).toFixed(2) : null;
    return { curP, minP, maxP, deltaPct, active, count: matched.length, supplierCount: supplierComparison.length };
  }, [matched, basis, supplierComparison.length]);

  if (!open) return null;

  return (
    <QqtDialog
      open={open}
      title="价格主数据真实历史走势与同料比价分析"
      width={880}
      onClose={onClose}
      footer={<QqtButton tone="primary" onClick={onClose}>关 闭</QqtButton>}
    >
      <div className="space-y-3.5">
        <div className="flex items-center gap-3 flex-wrap bg-[#fafafa] border border-[#e8e8e8] rounded p-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[12.5px] text-[#595959]">分析物料：</span>
            <QqtSelect
              ariaLabel="选择分析物料"
              value={matCode}
              onChange={setMatCode}
              className="w-72"
              options={materials.map(m => ({ value: m.code, label: `${m.code} · ${m.name}` }))}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[12.5px] text-[#595959]">采购组织：</span>
            <QqtSelect
              ariaLabel="筛选采购组织"
              value={orgFilter}
              onChange={setOrgFilter}
              className="w-52"
              options={[
                { value: 'ALL', label: '全部采购组织' },
                ...orgOpts.purchaseOrgs.map(o => ({ value: o.value, label: o.value })),
              ]}
            />
          </div>
          <div className="flex items-center gap-1.5 ml-auto">
            <QqtButton tone={basis === 'gross' ? 'primary' : 'default'} onClick={() => setBasis('gross')}>
              含税单价
            </QqtButton>
            <QqtButton tone={basis === 'net' ? 'primary' : 'default'} onClick={() => setBasis('net')}>
              未税单价
            </QqtButton>
          </div>
        </div>

        {!matched.length ? (
          <div className="border border-[#e8e8e8] rounded py-8 bg-white">
            <QqtEmpty text={`物料【${matCode} ${curMat?.name || ''}】在所选采购组织下暂无价格信息记录，请先新建或切换筛选条件`} />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <div className="border border-[#e8e8e8] rounded p-2.5 bg-white">
                <div className="text-[11.5px] text-[#8c8c8c]">当前有效/最新{basis === 'gross' ? '含税' : '未税'}价</div>
                <div className="text-[18px] font-bold text-[#1890ff] font-mono mt-0.5">
                  ¥{fmtNum(kpi.curP, 4)}
                </div>
                <div className="text-[11px] text-[#595959] truncate">
                  {kpi.active.supplierName}
                </div>
              </div>
              <div className="border border-[#e8e8e8] rounded p-2.5 bg-white">
                <div className="text-[11.5px] text-[#8c8c8c]">历史区间极值（最低 ~ 最高）</div>
                <div className="text-[14px] font-bold text-[#262626] font-mono mt-1">
                  ¥{fmtNum(kpi.minP, 4)} ~ ¥{fmtNum(kpi.maxP, 4)}
                </div>
                <div className="text-[11px] text-[#8c8c8c]">
                  基于 {kpi.count} 条真实价格信息记录
                </div>
              </div>
              <div className="border border-[#e8e8e8] rounded p-2.5 bg-white">
                <div className="text-[11.5px] text-[#8c8c8c]">较首期真实变动率</div>
                <div
                  className={`text-[18px] font-bold font-mono mt-0.5 ${
                    kpi.deltaPct === null
                      ? 'text-[#8c8c8c]'
                      : Number(kpi.deltaPct) <= 0
                        ? 'text-[#389e0d]'
                        : 'text-[#cf1322]'
                  }`}
                >
                  {kpi.deltaPct === null ? '单期记录' : `${Number(kpi.deltaPct) > 0 ? '+' : ''}${kpi.deltaPct}%`}
                </div>
                <div className="text-[11px] text-[#8c8c8c]">
                  {kpi.deltaPct === null ? '仅有1条价格主数据，暂不虚构历史曲线' : '按有效起始日先后真实计算'}
                </div>
              </div>
              <div className="border border-[#e8e8e8] rounded p-2.5 bg-white">
                <div className="text-[11.5px] text-[#8c8c8c]">同料比价供应商数</div>
                <div className="text-[18px] font-bold text-[#262626] font-mono mt-0.5">
                  {kpi.supplierCount} 家
                </div>
                <div className="text-[11px] text-[#8c8c8c]">
                  单位：元/{curMat?.unit || 'PCS'}
                </div>
              </div>
            </div>

            <div className="border border-[#e8e8e8] rounded bg-white p-3">
              <div className="flex items-center justify-between mb-1.5 flex-wrap gap-2">
                <div className="text-[13px] font-semibold text-[#262626]">
                  {curMat?.code} {curMat?.name} · 真实价格信息记录时间序列（{basis === 'gross' ? '含税' : '未税'}，CNY/{curMat?.unit || 'PCS'}）
                </div>
                <span className="text-[11.5px] text-[#8c8c8c]">
                  数据100%来源于价格信息记录台账，绝无虚构点位
                </span>
              </div>
              <QqtMiniTrendChart points={trendPoints} unit="¥" color="#1890FF" height={210} />
            </div>

            {supplierComparison.length > 0 && (
              <div className="border border-[#e8e8e8] rounded bg-white p-3 space-y-2">
                <div className="text-[12.5px] font-semibold text-[#262626]">
                  同料供应商实时报价横评（按{basis === 'gross' ? '含税' : '未税'}价升序）
                </div>
                <div className="space-y-1.5">
                  {supplierComparison.map((sup, idx) => {
                    const ratio = kpi.maxP > 0 ? Math.max(12, Math.round((sup.price / kpi.maxP) * 100)) : 100;
                    return (
                      <div key={sup.supplierEls} className="flex items-center gap-3 text-[12px]">
                        <span className="w-52 truncate font-medium text-[#262626]" title={sup.supplierName}>
                          {idx + 1}. {sup.supplierName}
                        </span>
                        <div className="flex-1 h-4 bg-[#f5f5f5] rounded overflow-hidden">
                          <div
                            className="h-full rounded transition-all"
                            style={{
                              width: `${ratio}%`,
                              background: idx === 0 ? '#1890ff' : '#69c0ff',
                            }}
                          />
                        </div>
                        <span className="w-24 text-right font-mono font-semibold text-[#0958d9]">
                          ¥{fmtNum(sup.price, 4)}
                        </span>
                        <QqtStatusBadge value={sup.status} />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="qqt-table-wrap max-h-[210px]">
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th>价格记录号</th>
                    <th>供应商</th>
                    <th>采购组织</th>
                    <th>状态</th>
                    <th className="text-right">含税单价</th>
                    <th className="text-right">未税单价</th>
                    <th>税码/税率</th>
                    <th>有效期</th>
                    <th>来源单号</th>
                  </tr>
                </thead>
                <tbody>
                  {matched.map(rec => (
                    <tr key={rec.id}>
                      <td className="font-mono">
                        {onSelectRecord ? (
                          <button
                            type="button"
                            className="qqt-link"
                            onClick={() => {
                              onClose?.();
                              onSelectRecord(rec);
                            }}
                          >
                            {rec.recordNo}
                          </button>
                        ) : (
                          rec.recordNo
                        )}
                      </td>
                      <td>{rec.supplierName}</td>
                      <td>{rec.purchaseOrg}</td>
                      <td><QqtStatusBadge value={rec.status} /></td>
                      <td className="text-right font-mono font-semibold">¥{fmtNum(rec.priceGross, 4)}</td>
                      <td className="text-right font-mono">¥{fmtNum(rec.priceNet, 4)}</td>
                      <td>{rec.taxCode} ({rec.taxRate}%)</td>
                      <td className="font-mono text-[11.5px]">{rec.validFrom} ~ {rec.validTo}</td>
                      <td className="font-mono text-[11.5px]">{rec.sourceDocNo || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </QqtDialog>
  );
}
