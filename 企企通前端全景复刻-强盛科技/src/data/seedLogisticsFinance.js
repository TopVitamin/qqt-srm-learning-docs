// 聚合导出：保持向后兼容（实际种子已拆分至 seedLogisticsQuality.js 与 seedFinancePerf.js）
import { LOGISTICS_QUALITY_SEED } from './seedLogisticsQuality.js';
import { FINANCE_PERF_SEED } from './seedFinancePerf.js';

export { LOGISTICS_QUALITY_SEED, FINANCE_PERF_SEED };
export const LOGISTICS_FINANCE_SEED = {
  ...LOGISTICS_QUALITY_SEED,
  ...FINANCE_PERF_SEED,
};
