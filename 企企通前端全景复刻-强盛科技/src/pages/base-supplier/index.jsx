import {
  ExchangeRatesPage,
  MatCategoriesPage,
  MaterialsPage,
  PriceRecordsPage,
} from './MasterDataPages';
import {
  AccessStrategyPage,
  InviteRegisterPage,
  QuaReviewPage,
  ReplaceRegisterPage,
  SupplierAccessPage,
  SupplierDiscoveryPage,
} from './SupplierOnboardingPages';
import {
  CertificationsPage,
  SupplierChangePage,
  SupplierMasterPage,
} from './SupplierArchivePages';
import {
  SupProfilePage,
  SupQuaAccessPage,
  SupSampleAccessPage,
} from './SupplierPortalCompanyPages';

export {
  MatCategoriesPage,
  MaterialsPage,
  PriceRecordsPage,
  ExchangeRatesPage,
  InviteRegisterPage,
  ReplaceRegisterPage,
  QuaReviewPage,
  AccessStrategyPage,
  SupplierAccessPage,
  SupplierDiscoveryPage,
  SupplierMasterPage,
  SupplierChangePage,
  CertificationsPage,
  SupProfilePage,
  SupQuaAccessPage,
  SupSampleAccessPage,
};

export function BaseAndSupplierPages({ ctx }) {
  const pageKey = ctx?.pageKey || 'supplierMaster';

  switch (pageKey) {
    // 1. 基础数据（采购端）
    case 'matCategories':
      return <MatCategoriesPage ctx={ctx} />;
    case 'materials':
      return <MaterialsPage ctx={ctx} />;
    case 'priceRecords':
      return <PriceRecordsPage ctx={ctx} />;
    case 'exchangeRates':
      return <ExchangeRatesPage ctx={ctx} />;

    // 2. 供应商管理与准入（采购端 + 双端共用）
    case 'inviteRegister':
      return <InviteRegisterPage ctx={ctx} />;
    case 'replaceRegister':
      return <ReplaceRegisterPage ctx={ctx} />;
    case 'quaReview':
      return <QuaReviewPage ctx={ctx} />;
    case 'supplierAccess':
      return <SupplierAccessPage ctx={ctx} />;
    case 'accessStrategy':
      return <AccessStrategyPage ctx={ctx} />;
    case 'supplierMaster':
      return <SupplierMasterPage ctx={ctx} />;
    case 'supplierChange':
      return <SupplierChangePage ctx={ctx} />;
    case 'certifications':
      return <CertificationsPage ctx={ctx} />;
    case 'supplierDiscovery':
      return <SupplierDiscoveryPage ctx={ctx} />;

    // 3. 供应商端专属页面（按 currentSupplier.elsAccount 过滤）
    case 'supProfile':
      return <SupProfilePage ctx={ctx} />;
    case 'supQuaAccess':
      return <SupQuaAccessPage ctx={ctx} />;
    case 'supSampleAccess':
      return <SupSampleAccessPage ctx={ctx} />;

    default:
      return <SupplierMasterPage ctx={ctx} />;
  }
}
