import { useState } from 'react';

export const CHART_PALETTE = [
  '#1890FF', '#2FC25B', '#FACC14', '#F04864', '#8543E0', '#13C2C2', '#FA8C16', '#2F54EB',
];

/**
 * 1. 企业级多维雷达图（严格修复 #13 P1-QA06：充足留白 + 同心25/50/75/100刻度 + 外推锚点防文字重叠 + Hover高亮与Tooltip）
 * @param {Array<{ key: string, label: string, max?: number }>} axes
 * @param {Array<{ id: string, name: string, color?: string, values: Record<string, number> | number[] }>} series
 */
export function QqtRadarChart({
  axes = [],
  series = [],
  maxValue = 100,
  height = 360,
  showLegend = true,
}) {
  const [hoveredSeries, setHoveredSeries] = useState(null);
  const [hoveredVertex, setHoveredVertex] = useState(null);

  if (!axes.length) return null;

  const vw = 560;
  const vh = 390;
  const cx = vw / 2;
  const cy = vh / 2 + 4;
  const radius = 116;
  const labelRadius = radius + 30;
  const rings = [25, 50, 75, 100];
  const n = axes.length;

  const angleOf = i => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pointAt = (i, r) => {
    const a = angleOf(i);
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };

  const getVal = (s, ax, i) => {
    const raw = Array.isArray(s.values) ? s.values[i] : s.values?.[ax.key];
    return Math.max(0, Math.min(ax.max || maxValue, Number(raw) || 0));
  };

  return (
    <div className="relative w-full select-none">
      <div className="w-full flex justify-center">
        <svg
          viewBox={`0 0 ${vw} ${vh}`}
          style={{ width: '100%', maxWidth: `${vw}px`, height: `${height}px` }}
          className="overflow-visible"
          role="img"
          aria-label="多维绩效雷达图"
        >
          {/* 同心多边形参考网 + 柔和交替填充 */}
          {[...rings].reverse().map((pct, rIdx) => {
            const r = (radius * pct) / 100;
            const pts = axes.map((_, i) => pointAt(i, r).join(',')).join(' ');
            return (
              <polygon
                key={pct}
                points={pts}
                fill={rIdx % 2 === 0 ? '#fafcff' : '#ffffff'}
                stroke={pct === 100 ? '#cbd5e1' : '#e5e7eb'}
                strokeWidth={pct === 100 ? 1.2 : 0.9}
              />
            );
          })}

          {/* 轴射线 + 外推不重叠标签 */}
          {axes.map((ax, i) => {
            const [x2, y2] = pointAt(i, radius);
            const [lx, ly] = pointAt(i, labelRadius);
            const a = angleOf(i);
            const cos = Math.cos(a);
            const sin = Math.sin(a);
            const anchor = Math.abs(cos) < 0.22 ? 'middle' : cos > 0 ? 'start' : 'end';
            const baseline = Math.abs(sin) < 0.22 ? 'central' : sin < 0 ? 'auto' : 'hanging';

            return (
              <g key={ax.key || ax.label}>
                <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="#e5e7eb" strokeWidth="1" />
                <text
                  x={lx}
                  y={ly}
                  textAnchor={anchor}
                  dominantBaseline={baseline}
                  fill="#334155"
                  fontSize="12"
                  fontWeight="500"
                >
                  {ax.label}
                </text>
              </g>
            );
          })}

          {/* 同心刻度数字 25 / 50 / 75 / 100（沿顶轴右侧微偏移，绝不遮挡顶部标签） */}
          {rings.map(pct => {
            const y = cy - (radius * pct) / 100;
            return (
              <text
                key={`tick-${pct}`}
                x={cx + 5}
                y={y + 3}
                fontSize="9.5"
                fill="#94a3b8"
                fontFamily="ui-monospace, monospace"
              >
                {pct}
              </text>
            );
          })}

          {/* 数据多边形系列 */}
          {series.map((s, sIdx) => {
            const color = s.color || CHART_PALETTE[sIdx % CHART_PALETTE.length];
            const isDimmed = hoveredSeries && hoveredSeries !== s.id;
            const isActive = hoveredSeries === s.id;
            const coords = axes.map((ax, i) => {
              const v = getVal(s, ax, i);
              const axMax = ax.max || maxValue;
              return { ax, val: v, pt: pointAt(i, (radius * v) / axMax) };
            });
            const poly = coords.map(c => c.pt.join(',')).join(' ');
            return (
              <g
                key={s.id || s.name}
                style={{ transition: 'opacity 0.18s ease', opacity: isDimmed ? 0.18 : 1 }}
                onMouseEnter={() => setHoveredSeries(s.id)}
                onMouseLeave={() => { setHoveredSeries(null); setHoveredVertex(null); }}
              >
                <polygon
                  points={poly}
                  fill={color}
                  fillOpacity={isActive ? 0.28 : 0.14}
                  stroke={color}
                  strokeWidth={isActive ? 2.4 : 1.8}
                  strokeLinejoin="round"
                />
                {coords.map((c, ci) => (
                  <circle
                    key={`${s.id}-${ci}`}
                    cx={c.pt[0]}
                    cy={c.pt[1]}
                    r={isActive ? 4.2 : 3.2}
                    fill="#ffffff"
                    stroke={color}
                    strokeWidth="2"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredVertex({ series: s, ax: c.ax, val: c.val, x: c.pt[0], y: c.pt[1], color })}
                    onMouseLeave={() => setHoveredVertex(null)}
                  />
                ))}
              </g>
            );
          })}

          {/* 悬浮数据点 Tooltip */}
          {hoveredVertex && (() => {
            const tx = Math.min(vw - 150, Math.max(10, hoveredVertex.x + 12));
            const ty = Math.max(10, hoveredVertex.y - 36);
            return (
              <g pointerEvents="none">
                <rect x={tx} y={ty} width="142" height="40" rx="4" fill="#1e293b" fillOpacity="0.93" />
                <text x={tx + 8} y={ty + 15} fill="#e2e8f0" fontSize="10.5">
                  {hoveredVertex.series.name.slice(0, 12)}
                </text>
                <text x={tx + 8} y={ty + 31} fill="#ffffff" fontSize="11.5" fontWeight="600">
                  {hoveredVertex.ax.label}：{hoveredVertex.val}
                </text>
              </g>
            );
          })()}
        </svg>
      </div>

      {showLegend && series.length > 0 && (
        <div className="flex items-center justify-center flex-wrap gap-3 mt-1">
          {series.map((s, idx) => {
            const color = s.color || CHART_PALETTE[idx % CHART_PALETTE.length];
            const active = hoveredSeries === s.id;
            return (
              <button
                key={s.id || s.name}
                type="button"
                onMouseEnter={() => setHoveredSeries(s.id)}
                onMouseLeave={() => setHoveredSeries(null)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] bg-white transition-colors ${
                  active ? 'border-[var(--qqt-primary)] text-[#262626] shadow-xs' : 'border-[#e8e8e8] text-[#595959]'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
                <span>{s.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * 2. 竖向柱状图 + 可选折线图（带刻度线、坐标轴、悬浮数值提示与点击钻取）
 */
export function QqtBarLineChart({
  data = [], // [{ label, value, lineValue?, subLabel? }]
  barLabel = '金额',
  lineLabel = '趋势',
  unit = '',
  barColor = '#1890FF',
  lineColor = '#FA8C16',
  height = 240,
  onBarClick,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);
  if (!data.length) return null;

  const vw = 600;
  const vh = height;
  const padL = 56;
  const padR = 24;
  const padT = 26;
  const padB = 42;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const maxVal = Math.max(1, ...data.map(d => Number(d.value) || 0)) * 1.15;
  const hasLine = data.some(d => d.lineValue !== undefined && d.lineValue !== null);
  const maxLine = hasLine ? Math.max(1, ...data.map(d => Number(d.lineValue) || 0)) * 1.15 : 100;

  const step = plotW / data.length;
  const barW = Math.min(40, Math.max(14, step * 0.48));
  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  const fmtAxis = v => (v >= 10000 ? `${(v / 10000).toFixed(1)}万` : Math.round(v).toLocaleString());

  return (
    <div className="w-full select-none">
      <svg viewBox={`0 0 ${vw} ${vh}`} className="w-full" style={{ height: `${height}px` }}>
        {yTicks.map(t => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={vw - padR} y2={y} stroke="#f0f0f0" strokeDasharray={t > 0 ? '3 3' : undefined} />
              <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10.5" fill="#8c8c8c" fontFamily="ui-monospace, monospace">
                {fmtAxis(maxVal * t)}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const val = Number(d.value) || 0;
          const h = (val / maxVal) * plotH;
          const x = padL + idx * step + (step - barW) / 2;
          const y = padT + plotH - h;
          const isHover = hoverIdx === idx;
          return (
            <g
              key={d.label + idx}
              className={onBarClick ? 'cursor-pointer' : ''}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => onBarClick?.(d, idx)}
            >
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(2, h)}
                rx="2"
                fill={barColor}
                fillOpacity={isHover ? 1 : 0.84}
              />
              {isHover && (
                <text x={x + barW / 2} y={Math.max(12, y - 6)} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#262626" fontFamily="ui-monospace, monospace">
                  {unit}{val.toLocaleString()}
                </text>
              )}
              <text x={x + barW / 2} y={vh - padB + 16} textAnchor="middle" fontSize="11" fill="#595959">
                {String(d.label).length > 8 ? `${String(d.label).slice(0, 7)}…` : d.label}
              </text>
              {d.subLabel && (
                <text x={x + barW / 2} y={vh - padB + 30} textAnchor="middle" fontSize="9.5" fill="#8c8c8c">
                  {d.subLabel}
                </text>
              )}
            </g>
          );
        })}

        {hasLine && (
          <g>
            <polyline
              fill="none"
              stroke={lineColor}
              strokeWidth="2.2"
              points={data.map((d, idx) => {
                const lx = padL + idx * step + step / 2;
                const ly = padT + plotH - ((Number(d.lineValue) || 0) / maxLine) * plotH;
                return `${lx},${ly}`;
              }).join(' ')}
            />
            {data.map((d, idx) => {
              const lx = padL + idx * step + step / 2;
              const ly = padT + plotH - ((Number(d.lineValue) || 0) / maxLine) * plotH;
              return <circle key={`lp-${idx}`} cx={lx} cy={ly} r="3.5" fill="#fff" stroke={lineColor} strokeWidth="2" />;
            })}
          </g>
        )}
      </svg>

      <div className="flex items-center justify-end gap-4 text-[11.5px] text-[#595959] px-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[2px]" style={{ background: barColor }} /> {barLabel}
        </span>
        {hasLine && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5" style={{ background: lineColor }} /> {lineLabel}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * 3. 横向条形排行图（支持百分比、金额标注与点击钻取）
 */
export function QqtHorizontalBarChart({
  data = [], // [{ label, value, pct?, color?, raw? }]
  unit = '¥',
  onRowClick,
}) {
  const maxVal = Math.max(1, ...data.map(d => Number(d.value) || 0));
  const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0) || 1;

  return (
    <div className="space-y-2.5">
      {data.map((item, idx) => {
        const val = Number(item.value) || 0;
        const pct = item.pct !== undefined ? item.pct : Math.round((val / total) * 100);
        const barPct = Math.max(2, Math.round((val / maxVal) * 100));
        const color = item.color || CHART_PALETTE[idx % CHART_PALETTE.length];
        return (
          <div
            key={item.label + idx}
            onClick={() => onRowClick?.(item, idx)}
            className={`group ${onRowClick ? 'cursor-pointer' : ''}`}
          >
            <div className="flex items-center justify-between text-[12.5px] mb-1 gap-2">
              <span className="truncate text-[#262626] group-hover:text-[var(--qqt-primary)]">{item.label}</span>
              <span className="font-mono text-[#595959] shrink-0">
                {unit}{val.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} <span className="text-[#8c8c8c]">({pct}%)</span>
              </span>
            </div>
            <div className="h-2.5 bg-[#f0f2f5] rounded-full overflow-hidden">
              <div
                style={{ width: `${barPct}%`, background: color }}
                className="h-full rounded-full transition-all duration-300"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * 4. 环形占比图（中心KPI指标 + 悬浮交互 + 右侧图例）
 */
export function QqtDonutChart({
  data = [], // [{ label, value, color? }]
  centerTitle = '总计',
  centerValue,
  size = 168,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const r = 58;
  const cx = 84;
  const cy = 84;
  const circumference = 2 * Math.PI * r;

  let acc = 0;
  const segments = data.map((d, idx) => {
    const val = Number(d.value) || 0;
    const ratio = total > 0 ? val / total : 0;
    const len = ratio * circumference;
    const offset = -acc;
    acc += len;
    return { ...d, val, pct: total > 0 ? Math.round(ratio * 100) : 0, len, offset, color: d.color || CHART_PALETTE[idx % CHART_PALETTE.length] };
  });

  const activeSeg = hoverIdx !== null ? segments[hoverIdx] : null;

  return (
    <div className="flex items-center gap-5 flex-wrap">
      <svg viewBox="0 0 168 168" style={{ width: size, height: size }} className="shrink-0">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f0f2f5" strokeWidth="18" />
        {segments.map((seg, idx) => (
          <circle
            key={seg.label + idx}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={seg.color}
            strokeWidth={hoverIdx === idx ? 22 : 18}
            strokeDasharray={`${Math.max(0, seg.len - 1)} ${circumference}`}
            strokeDashoffset={seg.offset}
            transform={`rotate(-90 ${cx} ${cy})`}
            className="cursor-pointer transition-all"
            onMouseEnter={() => setHoverIdx(idx)}
            onMouseLeave={() => setHoverIdx(null)}
          />
        ))}
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="11" fill="#8c8c8c">
          {activeSeg ? activeSeg.label : centerTitle}
        </text>
        <text x={cx} y={cy + 16} textAnchor="middle" fontSize="18" fontWeight="700" fill="#262626" fontFamily="ui-monospace, monospace">
          {activeSeg ? `${activeSeg.val} (${activeSeg.pct}%)` : (centerValue ?? total)}
        </text>
      </svg>

      <div className="flex-1 min-w-[140px] space-y-1.5 text-[12.5px]">
        {segments.map((seg, idx) => (
          <div
            key={seg.label + idx}
            onMouseEnter={() => setHoverIdx(idx)}
            onMouseLeave={() => setHoverIdx(null)}
            className={`flex items-center justify-between px-2 py-1 rounded transition-colors cursor-default ${
              hoverIdx === idx ? 'bg-[#f0f7ff]' : ''
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: seg.color }} />
              <span className="truncate text-[#262626]">{seg.label}</span>
            </span>
            <span className="font-mono text-[#595959] shrink-0 ml-2">
              {seg.val} <span className="text-[#8c8c8c] text-[11px]">({seg.pct}%)</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 5. 历史价格 / 指标趋势折线图（供询价大厅、价格趋势弹窗、工作台复用）
 */
export function QqtMiniTrendChart({
  points = [], // [{ label, value, supplier?, note? }]
  unit = '¥',
  color = '#1890FF',
  height = 200,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);
  if (!points.length) return null;

  const vw = 560;
  const vh = height;
  const padL = 54;
  const padR = 24;
  const padT = 24;
  const padB = 34;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const vals = points.map(p => Number(p.value) || 0);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(rawMax - rawMin, rawMax * 0.2, 1);
  const yMin = Math.max(0, rawMin - span * 0.25);
  const yMax = rawMax + span * 0.25;

  const xOf = idx => (points.length === 1 ? padL + plotW / 2 : padL + (idx * plotW) / (points.length - 1));
  const yOf = val => padT + plotH - ((val - yMin) / Math.max(0.0001, yMax - yMin)) * plotH;

  const linePts = points.map((p, i) => `${xOf(i)},${yOf(Number(p.value) || 0)}`).join(' ');
  const areaPts = `${xOf(0)},${padT + plotH} ${linePts} ${xOf(points.length - 1)},${padT + plotH}`;

  return (
    <div className="w-full select-none">
      <svg viewBox={`0 0 ${vw} ${vh}`} className="w-full" style={{ height: `${height}px` }}>
        {[0, 0.5, 1].map(t => {
          const v = yMin + (yMax - yMin) * t;
          const y = yOf(v);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={vw - padR} y2={y} stroke="#f0f0f0" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10.5" fill="#8c8c8c" fontFamily="ui-monospace, monospace">
                {unit}{v.toFixed(2)}
              </text>
            </g>
          );
        })}

        {points.length > 1 && (
          <>
            <polygon points={areaPts} fill={color} fillOpacity="0.1" />
            <polyline fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" points={linePts} />
          </>
        )}

        {points.map((p, idx) => {
          const x = xOf(idx);
          const y = yOf(Number(p.value) || 0);
          const active = hoverIdx === idx;
          return (
            <g
              key={p.label + idx}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <circle cx={x} cy={y} r={active ? 5.5 : 4} fill="#fff" stroke={color} strokeWidth="2.2" />
              <text x={x} y={y - 9} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={active ? '#1890ff' : '#262626'} fontFamily="ui-monospace, monospace">
                {unit}{Number(p.value).toFixed(2)}
              </text>
              <text x={x} y={vh - 10} textAnchor="middle" fontSize="10.5" fill="#595959">
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
