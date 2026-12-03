// 合同管理与订单协同（薄 Barrel 路由转发器 — 导出组件名与契约 100% 不变）
import { ContractListPage } from './contract-order/ContractListPage';
import { PurchaseOrderListPage } from './contract-order/PurchaseOrderListPage';
import { OrderItemsPage } from './contract-order/OrderItemsPage';
import { DeliveryPlansPage } from './contract-order/DeliveryPlansPage';

export function ContractAndOrderPages({ ctx }) {
  switch (ctx?.pageKey) {
    case 'contracts':
      return <ContractListPage ctx={ctx} />;
    case 'purchaseOrders':
      return <PurchaseOrderListPage ctx={ctx} />;
    case 'orderItems':
      return <OrderItemsPage ctx={ctx} />;
    case 'deliveryPlans':
      return <DeliveryPlansPage ctx={ctx} />;
    default:
      return <PurchaseOrderListPage ctx={ctx} />;
  }
}
