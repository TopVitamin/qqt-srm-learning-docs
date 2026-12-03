// 聚合导出：保持向后兼容（实际种子已拆分至 seedDemandSourcing.js 与 seedContractOrder.js）
import { DEMAND_SOURCING_SEED } from './seedDemandSourcing.js';
import { CONTRACT_ORDER_SEED } from './seedContractOrder.js';

export { DEMAND_SOURCING_SEED, CONTRACT_ORDER_SEED };
export const SOURCING_ORDER_SEED = {
  ...DEMAND_SOURCING_SEED,
  ...CONTRACT_ORDER_SEED,
};
