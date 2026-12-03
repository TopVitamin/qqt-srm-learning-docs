import { useMemo, useState } from 'react';
import { BpmFlowModal, DocPreviewModal, DocTraceModal } from '../components/Modals';
import { buildDocTraceChain, useSrmStore } from '../store/srmStore';
import { buildFinanceHelpers } from './finance/financeHelpers';
import { ReconciliationsView } from './finance/ReconciliationPage';
import { AddCostsView } from './finance/AddCostPage';
import { DeductCostsView } from './finance/DeductCostPage';
import { PaymentAppliesView } from './finance/PaymentApplyPage';
import { BuyerInvoiceProfilesView, SellerInvoiceProfilesView } from './finance/InvoiceProfilesPage';
import { SupInvoicesView } from './finance/SupInvoicePage';
import { PerfNormsView } from './performance/PerfNormPage';
import { PerfTemplatesView } from './performance/PerfTemplatePage';
import { QtyTolerancesView, TimeTolerancesView, TimeWindowsView } from './performance/ToleranceAndWindowPages';
import { BatchQualityReportView, OtdReportView } from './performance/OtdAndBatchQualityPages';
import { PerfAssessmentsView } from './performance/PerfAssessmentPage';
import { PerfReportsView } from './performance/PerfReportPage';

export function FinanceAndPerfPages({ ctx = {} }) {
  const { state } = useSrmStore();
  const [fallbackTraceNo, setFallbackTraceNo] = useState(null);
  const [fallbackBpm, setFallbackBpm] = useState(null);
  const [fallbackPreview, setFallbackPreview] = useState(null);

  const helpers = useMemo(
    () => buildFinanceHelpers(ctx, state, { setFallbackTraceNo, setFallbackBpm, setFallbackPreview }),
    [ctx, state]
  );

  let view;
  switch (ctx.pageKey) {
    case 'reconciliations':
      view = <ReconciliationsView ctx={ctx} helpers={helpers} />;
      break;
    case 'addCosts':
      view = <AddCostsView ctx={ctx} helpers={helpers} />;
      break;
    case 'deductCosts':
      view = <DeductCostsView ctx={ctx} helpers={helpers} />;
      break;
    case 'paymentApplies':
      view = <PaymentAppliesView ctx={ctx} helpers={helpers} />;
      break;
    case 'buyerInvoiceProfiles':
      view = <BuyerInvoiceProfilesView helpers={helpers} />;
      break;
    case 'sellerInvoiceProfiles':
      view = <SellerInvoiceProfilesView ctx={ctx} />;
      break;
    case 'supInvoices':
      view = <SupInvoicesView ctx={ctx} helpers={helpers} />;
      break;
    case 'perfNorms':
      view = <PerfNormsView ctx={ctx} helpers={helpers} />;
      break;
    case 'perfTemplates':
      view = <PerfTemplatesView ctx={ctx} helpers={helpers} />;
      break;
    case 'qtyTolerances':
      view = <QtyTolerancesView ctx={ctx} helpers={helpers} />;
      break;
    case 'timeTolerances':
      view = <TimeTolerancesView ctx={ctx} helpers={helpers} />;
      break;
    case 'otdReport':
      view = <OtdReportView ctx={ctx} helpers={helpers} />;
      break;
    case 'timeWindows':
      view = <TimeWindowsView ctx={ctx} helpers={helpers} />;
      break;
    case 'batchQualityReport':
      view = <BatchQualityReportView ctx={ctx} />;
      break;
    case 'perfAssessments':
      view = <PerfAssessmentsView ctx={ctx} helpers={helpers} />;
      break;
    case 'perfReports':
      view = <PerfReportsView ctx={ctx} helpers={helpers} />;
      break;
    default:
      view = <ReconciliationsView ctx={ctx} helpers={helpers} />;
      break;
  }

  return (
    <>
      {view}

      {fallbackTraceNo && (
        <DocTraceModal
          open={Boolean(fallbackTraceNo)}
          currentNo={fallbackTraceNo}
          chain={buildDocTraceChain(state, fallbackTraceNo)}
          onClose={() => setFallbackTraceNo(null)}
          onNavigate={ctx.navigate}
        />
      )}

      {fallbackBpm && (
        <BpmFlowModal
          open={Boolean(fallbackBpm)}
          docNo={fallbackBpm.docNo}
          bizType={fallbackBpm.bizType}
          status={fallbackBpm.status}
          logs={fallbackBpm.logs || []}
          onClose={() => setFallbackBpm(null)}
        />
      )}

      {fallbackPreview && (
        <DocPreviewModal
          open={Boolean(fallbackPreview)}
          file={fallbackPreview}
          onClose={() => setFallbackPreview(null)}
        />
      )}
    </>
  );
}
