import { getActor, selectOrgOptions } from '../../store/srmStore';

export const TAX_RATE_MAP = {
  J13: 13,
  J09: 9,
  J06: 6,
  J01: 13,
  J00: 0,
};

export const TAX_CODE_OPTIONS = [
  { value: 'J13', label: 'J13 (13% 增值税专用发票)' },
  { value: 'J09', label: 'J09 (9% 运输/物流专票)' },
  { value: 'J06', label: 'J06 (6% 现代服务专票)' },
  { value: 'J01', label: 'J01 (13% 进项普通专票)' },
];

export function getTaxRate(taxCode) {
  return TAX_RATE_MAP[taxCode] ?? 13;
}

export function addDaysStr(baseDateStr, days) {
  const base = baseDateStr ? new Date(`${String(baseDateStr).slice(0, 10)}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return String(baseDateStr || '');
  base.setDate(base.getDate() + (Number(days) || 0));
  return base.toISOString().slice(0, 10);
}

export function getDocLogs(state, docNo) {
  if (!docNo) return [];
  const direct = state.docAuditLogs?.[docNo] || [];
  if (direct.length) return direct;
  return (state.auditLogs || []).filter(l => String(l.content || '').includes(docNo));
}

export function findBpmTask(state, docNo) {
  if (!docNo) return null;
  return (state.bpmTasks || []).find(t => t.bizNo === docNo) || null;
}

export function buildFinanceHelpers(ctx = {}, state = {}, fallbacks = {}) {
  const isSupplier = ctx.role === 'supplier';
  const supEls = ctx.supplierEls || '31015852';
  const supObj = (state.suppliers || []).find(s => s.elsAccount === supEls) || state.suppliers?.[0];
  const actor = getActor(ctx);

  const companyOptions = selectOrgOptions(state, '公司').length
    ? selectOrgOptions(state, '公司')
    : ['G01_深圳强盛科技股份有限公司', 'G02_东莞强盛智能制造有限公司'];

  const purchaseOrgOptions = selectOrgOptions(state, '采购组织').length
    ? selectOrgOptions(state, '采购组织')
    : ['C01_强盛集团战略采购中心', 'C02_智能充电事业部采购部'];

  const purchaseGroupOptions = selectOrgOptions(state, '采购组').length
    ? selectOrgOptions(state, '采购组')
    : ['Z01_IC与功率半导体组', 'Z02_锂电芯与包材组', 'Z03_精密结构与连接器线材组'];

  return {
    isSupplier,
    supEls,
    supObj,
    actor,
    companyOptions,
    purchaseOrgOptions,
    purchaseGroupOptions,
    toast: (msg, tone = 'success') => ctx.notify?.(msg, tone),
    openTrace: docNo => {
      if (ctx.openDocTrace) ctx.openDocTrace(docNo);
      else fallbacks.setFallbackTraceNo?.(docNo);
    },
    openBpm: info => {
      const task = findBpmTask(state, info?.docNo);
      const payload = {
        docNo: info?.docNo,
        bizType: info?.bizType || task?.bizType || '业务审批流程',
        status: info?.status || task?.result || task?.status || '审批中',
        logs: info?.logs || task?.logs || [],
      };
      if (ctx.openBpmFlow) ctx.openBpmFlow(payload);
      else fallbacks.setFallbackBpm?.(payload);
    },
    openPreview: fileOrPayload => {
      const file = fileOrPayload?.file ? fileOrPayload.file : fileOrPayload;
      if (ctx.openPreview) ctx.openPreview({ file });
      else fallbacks.setFallbackPreview?.(file);
    },
    openImChat: ({ bizNo, company, name } = {}) => {
      ctx.openImChat?.({
        bizNo: bizNo || '',
        company: company || supObj?.name || '深圳强盛科技股份有限公司',
        name: name || actor,
      });
    },
  };
}
