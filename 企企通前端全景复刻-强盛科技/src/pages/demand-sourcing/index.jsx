import React from 'react';
import { PurchaseRequestsPage, DemandPoolPage } from './DemandPages.jsx';
import { BuyerEnquiriesPage, EnquirySubstitutePage, SupplierEnquiriesPage } from './EnquiryPages.jsx';
import {
  BuyerEbiddingsPage,
  SupplierEbiddingsPage,
  BuyerTendersPage,
  SupplierTendersPage,
  BidEvalPage,
  EvalTemplatesPage,
  EvalRegulationsPage,
  SpecialistsPage,
} from './BiddingAndTenderPages.jsx';
import {
  SourcingQuaReviewPage,
  ClarificationsPage,
  MentoringsPage,
} from './SourcingCollabPages.jsx';

/* ============================================================================
 * 需求管理与寻源协同模块统一路由分发入口
 * ============================================================================ */

export function DemandAndSourcingPages({ ctx = {} }) {
  const { pageKey, role } = ctx;
  const isSupplier = role === 'supplier';

  switch (pageKey) {
    // 1. 采购端需求管理
    case 'purchaseRequests':
      return <PurchaseRequestsPage ctx={ctx} />;
    case 'demandPool':
      return <DemandPoolPage ctx={ctx} />;

    // 2. 双端寻源：询报价与代报价
    case 'enquiries':
    case 'supEnquiries':
      return isSupplier ? <SupplierEnquiriesPage ctx={ctx} /> : <BuyerEnquiriesPage ctx={ctx} />;
    case 'enquirySubstitute':
      return <EnquirySubstitutePage ctx={ctx} />;

    // 3. 双端寻源：电子竞价
    case 'ebiddings':
    case 'supEbiddings':
      return isSupplier ? <SupplierEbiddingsPage ctx={ctx} /> : <BuyerEbiddingsPage ctx={ctx} />;

    // 4. 双端寻源：单标包招标与评标治理
    case 'tenders':
    case 'supTenders':
      return isSupplier ? <SupplierTendersPage ctx={ctx} /> : <BuyerTendersPage ctx={ctx} />;
    case 'bidEval':
      return <BidEvalPage ctx={ctx} />;
    case 'evalTemplates':
      return <EvalTemplatesPage ctx={ctx} />;
    case 'evalRegulations':
      return <EvalRegulationsPage ctx={ctx} />;
    case 'specialists':
      return <SpecialistsPage ctx={ctx} />;
    case 'sourcingQuaReview':
      return <SourcingQuaReviewPage ctx={ctx} />;

    // 5. 双端寻源：澄清与答疑
    case 'clarifications':
    case 'supClarifications':
      return <ClarificationsPage ctx={ctx} />;
    case 'mentorings':
    case 'supMentorings':
      return <MentoringsPage ctx={ctx} />;

    default:
      return <PurchaseRequestsPage ctx={ctx} />;
  }
}

export {
  PurchaseRequestsPage,
  DemandPoolPage,
  BuyerEnquiriesPage,
  EnquirySubstitutePage,
  SupplierEnquiriesPage,
  BuyerEbiddingsPage,
  SupplierEbiddingsPage,
  BuyerTendersPage,
  SupplierTendersPage,
  BidEvalPage,
  EvalTemplatesPage,
  EvalRegulationsPage,
  SpecialistsPage,
  SourcingQuaReviewPage,
  ClarificationsPage,
  MentoringsPage,
};
