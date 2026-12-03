// 全站统一状态徽标、绩效等级徽标、方向标识与数值格式化工具（精确词典映射，杜绝裸正则误伤）

export function fmtNum(val, digits = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return (0).toFixed(digits);
  return n.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

const GREEN_EXACT = new Set([
  '正常', '生效', '有效', '已发布', '变更已发布', '已确认', '采购已确认', '供应商已确认',
  '双方已签署', '审批通过', '审查通过', '已准入', '合格', '合格供应商', '同步成功',
  '已回复', '已注册', '已归档', '全部收货', '全部退货', '全部转订单', '已转需求',
  '已定价', '已授标', '已定标', '已报价', '已投标', '接受', '已接受', '已读', '已对账',
  '已开票', '发票已确认', '已付清', '检测完成', '接收', '整改完成', '评审完成',
  '申诉成功', '评分完成', '已使用', '准时', '已提交', '已开通', '已结束', '是',
]);

const BLUE_EXACT = new Set([
  '待确认', '待供应商确认', '待采购确认', '待乙方签章', '部分确认', '部分收货', '部分退货',
  '部分转订单', '发货在途', '已到货', '审批中', '流转中', '检测中', '整改中', '评审中',
  '报价中', '竞价中', '招标中', '评标中', '定标中', '议价中', '评分中', '申诉中', '发布中',
  '待订单', '待报价', '待代报价', '待应标', '待开票', '待回复', '待注册', '待同步', '待推送ERP',
  '已发送', '已建询价', '已建竞价', '已建招标', '已报名', '已报名应标', '潜在供应商',
  '发票待确认', '未付清', '确认中', '处理中', '提前', '可试用', '可开通',
]);

const ORANGE_EXACT = new Set([
  '新建', '草稿', '未发布', '未生效', '未审批', '无需审批', '未审查', '未确认', '未开票',
  '未对账', '未推送', '未交货', '未签署', '未申诉', '未提交', '未使用', '待寻源', '待定',
  '待验证', '待判定', '待录入', '变更中', '变更未发布', '质检中', '冻结', '已冻结',
  '部分冻结', '陌生供应商', '不协同', '让步接收', '挑选', '返工', '已锁定', '无需确认',
  '无需开票', '已建新轮次', '中风险', '高', '重要', '否',
]);

const RED_EXACT = new Set([
  '作废', '已作废', '失效', '已失效', '已停用', '已过期', '已关闭', '关闭',
  '拒绝', '已拒绝', '审批拒绝', '审查拒绝', '采购拒绝', '供应商拒绝', '供应商已拒绝',
  '驳回', '已驳回', '退回', '已退回', '部分退回', '全部退回', '供应商退回',
  '黑名单', '已拉黑', '淘汰供应商', '不合格', '判退', '报废', '流标', '废标',
  '悔标', '延迟', '超时', '失败', '同步失败', '未读', '锁定', '高风险',
]);

const TONE_MAP = {
  success: {
    pill: 'bg-[#f6ffed] text-[#389e0d] border-[#b7eb8f]',
    dot: 'bg-[#52c41a]',
    text: 'text-[#389e0d]',
  },
  info: {
    pill: 'bg-[#e6f7ff] text-[#0958d9] border-[#91d5ff]',
    dot: 'bg-[#1890ff]',
    text: 'text-[#0958d9]',
  },
  warning: {
    pill: 'bg-[#fffbe6] text-[#d48806] border-[#ffe58f]',
    dot: 'bg-[#faad14]',
    text: 'text-[#d46b08]',
  },
  danger: {
    pill: 'bg-[#fff1f0] text-[#cf1322] border-[#ffa39e]',
    dot: 'bg-[#ff4d4f]',
    text: 'text-[#cf1322]',
  },
  neutral: {
    pill: 'bg-[#fafafa] text-[#595959] border-[#d9d9d9]',
    dot: 'bg-[#bfbfbf]',
    text: 'text-[#595959]',
  },
};

export function resolveStatusTone(value) {
  const txt = String(value ?? '').trim();
  if (!txt || txt === '—' || txt === '-') return 'neutral';
  if (RED_EXACT.has(txt)) return 'danger';
  if (GREEN_EXACT.has(txt)) return 'success';
  if (BLUE_EXACT.has(txt)) return 'info';
  if (ORANGE_EXACT.has(txt)) return 'warning';
  // 安全兜底（明确语义短语，禁止单字母匹配）
  if (/(驳回|拒绝|作废|不合格|失败|异常|黑名单|淘汰|退回|流标|废标)/.test(txt)) return 'danger';
  if (/(通过|完成|生效|正常|确认|合格|付清|已归档|准时)/.test(txt) && !/(未|待|不)/.test(txt)) return 'success';
  if (/(待|中$|进行中|在途|部分)/.test(txt)) return 'info';
  if (/(冻结|草稿|新建|未|无需)/.test(txt)) return 'warning';
  return 'neutral';
}

export function QqtStatusBadge({ value, tone, variant = 'tag', className = '' }) {
  if (value === undefined || value === null || value === '') {
    return <span className="text-[#bfbfbf]">—</span>;
  }
  const txt = String(value);
  const resolved = tone || resolveStatusTone(txt);
  const style = TONE_MAP[resolved] || TONE_MAP.neutral;

  if (variant === 'dot') {
    return (
      <span className={`inline-flex w-fit self-start items-center gap-1.5 text-[12.5px] ${style.text} ${className}`}>
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
        <span>{txt}</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex w-fit self-start items-center px-2 py-0.5 text-[11.5px] leading-tight rounded-[2px] border font-medium whitespace-nowrap ${style.pill} ${className}`}>
      {txt}
    </span>
  );
}

export function QqtGradeBadge({ grade, showDesc = true }) {
  const g = String(grade || '—').trim().toUpperCase();
  const map = {
    S: { cls: 'bg-[#f9f0ff] border-[#d3adf7] text-[#531dab]', desc: 'S 战略' },
    A: { cls: 'bg-[#f6ffed] border-[#b7eb8f] text-[#389e0d]', desc: 'A 优秀' },
    B: { cls: 'bg-[#e6f7ff] border-[#91d5ff] text-[#0958d9]', desc: 'B 良好' },
    C: { cls: 'bg-[#fffbe6] border-[#ffe58f] text-[#d48806]', desc: 'C 预警' },
    D: { cls: 'bg-[#fff1f0] border-[#ffa39e] text-[#cf1322]', desc: 'D 不合格' },
  };
  const cfg = map[g];
  if (!cfg) {
    return (
      <span className="inline-flex w-fit self-start items-center px-2 py-0.5 rounded-[2px] border text-[11.5px] bg-[#fafafa] border-[#d9d9d9] text-[#595959]">
        {grade || '—'}
      </span>
    );
  }
  return (
    <span className={`inline-flex w-fit self-start items-center px-2 py-0.5 rounded-[2px] border text-[11.5px] leading-tight font-semibold whitespace-nowrap ${cfg.cls}`}>
      {showDesc ? cfg.desc : `${g}级`}
    </span>
  );
}

export function QqtDirectionBadge({ dir }) {
  const isPlus = dir === '+' || dir === '收货' || dir === '101';
  return (
    <span
      className={`inline-flex self-start items-center justify-center w-5 h-5 rounded-[2px] font-mono font-bold text-[12px] border ${
        isPlus ? 'bg-[#f6ffed] text-[#389e0d] border-[#b7eb8f]' : 'bg-[#fff1f0] text-[#cf1322] border-[#ffa39e]'
      }`}
    >
      {dir || '+'}
    </span>
  );
}
