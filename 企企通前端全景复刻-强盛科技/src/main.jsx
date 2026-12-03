import { createRoot } from 'react-dom/client';
import './styles/qqt.css';
import { SrmStoreProvider } from './store/srmStore';
import { AppShell } from './components/AppShell';

import { WorkbenchPages } from './pages/WorkbenchPages';
import { BaseAndSupplierPages } from './pages/BaseAndSupplierPages';
import { DemandAndSourcingPages } from './pages/DemandAndSourcingPages';
import { ContractAndOrderPages } from './pages/ContractAndOrderPages';
import { LogisticsAndQualityPages } from './pages/LogisticsAndQualityPages';
import { FinanceAndPerfPages } from './pages/FinanceAndPerfPages';
import { PlatformAndReportPages } from './pages/PlatformAndReportPages';

const BASE_SUPPLIER_KEYS = new Set([
  'matCategories', 'materials', 'priceRecords', 'exchangeRates',
  'inviteRegister', 'replaceRegister', 'quaReview', 'supplierAccess',
  'accessStrategy', 'supplierMaster', 'supplierChange', 'certifications',
  'supplierDiscovery', 'supProfile', 'supQuaAccess', 'supSampleAccess',
]);

const DEMAND_SOURCING_KEYS = new Set([
  'purchaseRequests', 'demandPool', 'enquiries', 'enquirySubstitute',
  'ebiddings', 'tenders', 'bidEval', 'evalTemplates', 'evalRegulations',
  'specialists', 'sourcingQuaReview', 'clarifications', 'mentorings',
]);

const CONTRACT_ORDER_KEYS = new Set([
  'contracts', 'purchaseOrders', 'orderItems', 'deliveryPlans',
]);

const LOGISTICS_QUALITY_KEYS = new Set([
  'deliveryNotices', 'shipments', 'arrivalManage', 'receivingManage',
  'orderLineReceiving', 'returnManage', 'vouchers', 'deliveryAddresses',
  'incomingChecks', 'rectifications',
]);

const FINANCE_PERF_KEYS = new Set([
  'reconciliations', 'addCosts', 'deductCosts', 'paymentApplies',
  'buyerInvoiceProfiles', 'sellerInvoiceProfiles', 'supInvoices',
  'perfNorms', 'perfTemplates', 'qtyTolerances', 'timeTolerances',
  'otdReport', 'timeWindows', 'batchQualityReport', 'perfAssessments', 'perfReports',
]);

function renderSrmPage(ctx, instanceKey) {
  const { pageKey } = ctx;
  if (['home', 'mySchedule', 'workplaceBoard', 'personalSettings'].includes(pageKey)) {
    return <WorkbenchPages key={instanceKey} ctx={ctx} />;
  }
  if (BASE_SUPPLIER_KEYS.has(pageKey)) return <BaseAndSupplierPages key={instanceKey} ctx={ctx} />;
  if (DEMAND_SOURCING_KEYS.has(pageKey)) return <DemandAndSourcingPages key={instanceKey} ctx={ctx} />;
  if (CONTRACT_ORDER_KEYS.has(pageKey)) return <ContractAndOrderPages key={instanceKey} ctx={ctx} />;
  if (LOGISTICS_QUALITY_KEYS.has(pageKey)) return <LogisticsAndQualityPages key={instanceKey} ctx={ctx} />;
  if (FINANCE_PERF_KEYS.has(pageKey)) return <FinanceAndPerfPages key={instanceKey} ctx={ctx} />;
  return <PlatformAndReportPages key={instanceKey} ctx={ctx} />;
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <SrmStoreProvider>
      <AppShell renderPage={renderSrmPage} />
    </SrmStoreProvider>
  );
}
