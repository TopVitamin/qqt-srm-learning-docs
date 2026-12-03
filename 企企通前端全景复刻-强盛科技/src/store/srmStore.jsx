import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  BUYER_ACCOUNTS, BUYER_TENANT, EXCHANGE_RATES, MATERIAL_CATEGORIES, MATERIALS,
  ORG_UNITS, PRICE_RECORDS, ROLES_SEED, SUPPLIER_ACCOUNTS, SUPPLIER_LIFECYCLE_SEED, SUPPLIERS,
} from '../data/seedMaster.js';
import { DEMAND_SOURCING_SEED } from '../data/seedDemandSourcing.js';
import { CONTRACT_ORDER_SEED } from '../data/seedContractOrder.js';
import { LOGISTICS_QUALITY_SEED } from '../data/seedLogisticsQuality.js';
import { FINANCE_PERF_SEED } from '../data/seedFinancePerf.js';
import {
  appendAuditLog, assertSupplierNotFrozen, calcOrderTotals, calcReconFormula, checkSupplierFrozen,
  getActor, nextDocNo, NOW_STR, pushMessage, resolveSupplier, selectOrgOptions, selectUnreconciledItems, TODAY,
} from './auditHelpers.js';
import { buildDocTraceChain } from './docTrace.js';
import { handleMasterSourcingAction } from './actions/masterSourcingActions.js';
import { handleOrderLogisticsAction } from './actions/orderLogisticsActions.js';
import { handleFinancePerfAction } from './actions/financePerfActions.js';
import { handlePlatformBpmAction } from './actions/platformBpmActions.js';

export const STORAGE_KEY = 'qst-qqt-srm-panorama-v1';
export const SCHEMA_VERSION = 2;

// 向后兼容与统一导出
export {
  TODAY,
  NOW_STR,
  nextDocNo,
  calcOrderTotals,
  calcReconFormula,
  buildDocTraceChain,
  appendAuditLog,
  pushMessage,
  getActor,
  resolveSupplier,
  selectOrgOptions,
  selectUnreconciledItems,
  checkSupplierFrozen,
  assertSupplierNotFrozen,
};

export function createInitialState() {
  return structuredClone({
    schemaVersion: SCHEMA_VERSION,
    tenant: BUYER_TENANT,
    buyerAccounts: BUYER_ACCOUNTS,
    supplierAccounts: SUPPLIER_ACCOUNTS,
    roles: ROLES_SEED,
    orgUnits: ORG_UNITS,
    matCategories: MATERIAL_CATEGORIES,
    materials: MATERIALS,
    suppliers: SUPPLIERS,
    priceRecords: PRICE_RECORDS,
    exchangeRates: EXCHANGE_RATES,
    // 阶段二扩展域底座默认值（置于各域 SEED 之前，确保 seedMaster 等预置种子不被覆盖）
    sourceLists: [],
    quotas: [],
    fieldInspections: [],
    ...SUPPLIER_LIFECYCLE_SEED,
    ...DEMAND_SOURCING_SEED,
    ...CONTRACT_ORDER_SEED,
    ...LOGISTICS_QUALITY_SEED,
    ...FINANCE_PERF_SEED,
    docAuditLogs: {},
    userProfiles: {},
    savedQueries: {},
    columnConfigs: {},
    quickApps: {
      buyer: ['purchaseRequests', 'demandPool', 'enquiries', 'purchaseOrders', 'receivingManage', 'reconciliations', 'incomingChecks', 'supplierMaster'],
      supplier: ['purchaseOrders', 'enquiries', 'deliveryNotices', 'shipments', 'reconciliations', 'supInvoices', 'supQuaAccess', 'otdReport'],
    },
  });
}

function mergeWithDefaults(parsed) {
  const base = createInitialState();
  if (!parsed || typeof parsed !== 'object') return base;
  const merged = {
    ...base,
    ...parsed,
    schemaVersion: SCHEMA_VERSION,
    performance: {
      ...base.performance,
      ...(parsed.performance || {}),
    },
    valueServices: {
      ...base.valueServices,
      ...(parsed.valueServices || {}),
    },
    invoiceProfiles: {
      ...base.invoiceProfiles,
      ...(parsed.invoiceProfiles || {}),
    },
    quickApps: {
      ...base.quickApps,
      ...(parsed.quickApps || {}),
    },
    userProfiles: {
      ...base.userProfiles,
      ...(parsed.userProfiles || {}),
    },
    docAuditLogs: {
      ...base.docAuditLogs,
      ...(parsed.docAuditLogs || {}),
    },
    savedQueries: {
      ...base.savedQueries,
      ...(parsed.savedQueries || {}),
    },
    columnConfigs: {
      ...base.columnConfigs,
      ...(parsed.columnConfigs || {}),
    },
  };
  return merged;
}

function safeReadStorage() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return mergeWithDefaults(JSON.parse(raw));
  } catch {
    return null;
  }
}

function safeWriteStorage(next) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore quota errors */
  }
}

export function applyBusinessAction(state, action) {
  const next = structuredClone(state);
  const actor = action.actor || 'linxiaowei_林晓薇';

  const handlers = [
    handleMasterSourcingAction,
    handleOrderLogisticsAction,
    handleFinancePerfAction,
    handlePlatformBpmAction,
  ];

  for (const fn of handlers) {
    const res = fn(next, action, actor);
    if (res !== null) return res;
  }

  return { state: next, result: null };
}

const StoreContext = createContext(null);

export function SrmStoreProvider({ children }) {
  const [state, setState] = useState(() => safeReadStorage() || createInitialState());
  const stateRef = useRef(state);
  stateRef.current = state;

  const commit = updater => {
    const base = stateRef.current;
    const next = typeof updater === 'function' ? updater(structuredClone(base)) : updater;
    stateRef.current = next;
    safeWriteStorage(next);
    setState(next);
    return next;
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onStorage = e => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const synced = mergeWithDefaults(JSON.parse(e.newValue));
          stateRef.current = synced;
          setState(synced);
        } catch {
          /* ignore */
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const api = useMemo(() => ({
    state,
    commit,
    // 同步计算并立刻返回 result（彻底根治 React 19 自动批处理下 updater 延迟执行返回 null 的 P0 Bug）
    dispatch(action) {
      const { state: next, result } = applyBusinessAction(stateRef.current, action);
      stateRef.current = next;
      safeWriteStorage(next);
      setState(next);
      return result;
    },
    resetAll() {
      const fresh = createInitialState();
      stateRef.current = fresh;
      safeWriteStorage(fresh);
      setState(fresh);
    },
  }), [state]);

  return <StoreContext.Provider value={api}>{children}</StoreContext.Provider>;
}

export function useSrmStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useSrmStore must be used inside SrmStoreProvider');
  return ctx;
}
