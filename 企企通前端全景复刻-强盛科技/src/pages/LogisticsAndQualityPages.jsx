// 薄 barrel 出口：物流协同（8页）与质量协同（2页）已按业务子域拆分至 src/pages/logistics-quality/
import { DeliveryNoticesPage } from './logistics-quality/DeliveryNoticesPage';
import { ShipmentsPage } from './logistics-quality/ShipmentsPage';
import { ArrivalManagePage } from './logistics-quality/ArrivalManagePage';
import { ReceivingManagePage } from './logistics-quality/ReceivingManagePage';
import { OrderLineReceivingPage } from './logistics-quality/OrderLineReceivingPage';
import { ReturnManagePage } from './logistics-quality/ReturnManagePage';
import { VouchersPage } from './logistics-quality/VouchersPage';
import { DeliveryAddressesPage } from './logistics-quality/DeliveryAddressesPage';
import { IncomingChecksPage } from './logistics-quality/IncomingChecksPage';
import { RectificationsPage } from './logistics-quality/RectificationsPage';

export {
  DeliveryNoticesPage,
  ShipmentsPage,
  ArrivalManagePage,
  ReceivingManagePage,
  OrderLineReceivingPage,
  ReturnManagePage,
  VouchersPage,
  DeliveryAddressesPage,
  IncomingChecksPage,
  RectificationsPage,
};

export function LogisticsAndQualityPages({ ctx }) {
  const pageKey = ctx?.pageKey || 'deliveryNotices';
  const scopeKey = `${pageKey}-${ctx?.role || 'buyer'}-${ctx?.currentSupplier?.elsAccount || ''}`;

  switch (pageKey) {
    case 'deliveryNotices':
      return <DeliveryNoticesPage key={scopeKey} ctx={ctx} />;
    case 'shipments':
      return <ShipmentsPage key={scopeKey} ctx={ctx} />;
    case 'arrivalManage':
      return <ArrivalManagePage key={scopeKey} ctx={ctx} />;
    case 'receivingManage':
      return <ReceivingManagePage key={scopeKey} ctx={ctx} />;
    case 'orderLineReceiving':
      return <OrderLineReceivingPage key={scopeKey} ctx={ctx} />;
    case 'returnManage':
      return <ReturnManagePage key={scopeKey} ctx={ctx} />;
    case 'vouchers':
      return <VouchersPage key={scopeKey} ctx={ctx} />;
    case 'deliveryAddresses':
      return <DeliveryAddressesPage key={scopeKey} ctx={ctx} />;
    case 'incomingChecks':
      return <IncomingChecksPage key={scopeKey} ctx={ctx} />;
    case 'rectifications':
      return <RectificationsPage key={scopeKey} ctx={ctx} />;
    default:
      return <DeliveryNoticesPage key={scopeKey} ctx={ctx} />;
  }
}
