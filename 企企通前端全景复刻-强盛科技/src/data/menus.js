import {
  Award, BarChart3, Bell, Building2, CalendarDays, CheckSquare, ClipboardList, Coins,
  FileCheck2, FileSpreadsheet, FolderOpen, Globe, Home, Layers, LayoutDashboard, PackageCheck,
  ScrollText, Search, Settings, ShieldAlert, ShoppingCart, Sparkles, Truck, Users, Wallet,
} from 'lucide-react';

export const BUYER_MENUS = [
  { key: 'home', label: '首页', icon: Home, url: '/dashboard-srm' },
  { key: 'mySchedule', label: '我的日程', icon: CalendarDays, url: '/srm/schedule/MySchedule' },
  {
    key: 'grp_board',
    label: '业务看板',
    icon: LayoutDashboard,
    children: [
      { key: 'workplaceBoard', label: '我的看板', url: '/dashboard/WorkplaceNew' },
    ],
  },
  {
    key: 'grp_srm',
    label: '采购协同',
    icon: Layers,
    children: [
      {
        key: 'sub_base',
        label: '基础数据',
        children: [
          { key: 'matCategories', label: '物料分类', url: '/srm/material/PurchaseMaterialCodeList' },
          { key: 'materials', label: '物料主数据', url: '/srm/material/PurchaseMaterialHeadList' },
          { key: 'priceRecords', label: '价格主数据', url: '/srm/price/PurchaseInformationRecordsList' },
          { key: 'exchangeRates', label: '汇率维护', url: '/srm/bpExchangeRate/purchase/BpExchangeRateList' },
        ],
      },
      {
        key: 'sub_supplier',
        label: '供应商管理',
        children: [
          { key: 'inviteRegister', label: '邀请注册', url: '/srm/supplier/SupplierInviteRegisterList' },
          { key: 'replaceRegister', label: '代注册', url: '/srm/supplier/modules/ReplaceRegisterModal' },
          {
            key: 'sub_access',
            label: '准入管理',
            children: [
              { key: 'quaReview', label: '资质审查', url: '/srm/supplier/SupplierAccessMgmtQuaReviewList' },
              { key: 'supplierAccess', label: '供应商准入', url: '/srm/supplier/SupplierAccessMgmtList' },
              { key: 'accessStrategy', label: '准入策略管理', url: '/srm/supplier/SupplierAccessMgmtStrategyList' },
            ],
          },
          { key: 'supplierMaster', label: '供应商主数据', url: '/srm/supplier/SupplierMasterList' },
          { key: 'supplierChange', label: '供应商信息变更', url: '/srm/supplier/SupplierInfoChangeHeadList' },
          { key: 'certifications', label: '认证资料管理', url: '/srm/supplier/PurchaseCertificatedInfoList' },
        ],
      },
      {
        key: 'sub_demand',
        label: '需求管理',
        children: [
          { key: 'purchaseRequests', label: '采购申请', url: '/srm/demand/PurchaseRequestHeadList' },
          { key: 'demandPool', label: '需求池管理', url: '/srm/demand/PurchaseDemandPoolList' },
        ],
      },
      {
        key: 'sub_sourcing',
        label: '寻源协同',
        children: [
          { key: 'enquiries', label: '询价管理', url: '/srm/enquiry/purchase/PurchaseEnquiryList' },
          { key: 'enquirySubstitute', label: '询价代报价', url: '/srm/enquiry/purchase/EnquirySubstituteList' },
          { key: 'ebiddings', label: '竞价管理', url: '/srm/bidding/eb' },
          {
            key: 'sub_tender',
            label: '招标管理',
            children: [
              { key: 'tenders', label: '单标包招标管理', url: '/srm/bidding/purchase/PurchaseBiddingHeadList' },
              { key: 'bidEval', label: '评标管理', url: '/srm/bidding/purchase/PurchaseEvaluationOfBid' },
              { key: 'evalTemplates', label: '评标模板', url: '/srm/bidding/BiddingEvaluationTemplate' },
              { key: 'evalRegulations', label: '评标条例', url: '/srm/bidding/BiddingEvaluationRegulation' },
              { key: 'specialists', label: '专家管理', url: '/srm/specialist/SpecialistInfoList' },
            ],
          },
          { key: 'sourcingQuaReview', label: '资质审查', url: '/srm/enquiry/purchase/SourcingQuaReviewList' },
          { key: 'clarifications', label: '澄清', url: '/srm/clarification/PurchaseClarificationInfoList' },
          { key: 'mentorings', label: '答疑', url: '/srm/mentoring/PurchaseMentoringHeadList' },
        ],
      },
      {
        key: 'sub_contract',
        label: '合同管理',
        children: [
          { key: 'contracts', label: '采购简式合同管理', url: '/srm/contract/purchase/PurchaseContractHeadListSimple' },
        ],
      },
      {
        key: 'sub_order',
        label: '订单协同',
        children: [
          { key: 'purchaseOrders', label: '采购订单', url: '/srm/order/purchase/PurchaseOrderHeadList' },
          { key: 'orderItems', label: '订单明细', url: '/srm/order/purchase/PurchaseOrderItemList' },
          { key: 'deliveryPlans', label: '交货计划', url: '/srm/order/purchase/PurchaseOrderDeliveryPlanList' },
        ],
      },
      {
        key: 'sub_logistics',
        label: '物流协同',
        children: [
          { key: 'deliveryNotices', label: '订单送货通知', url: '/srm/delivery/PurchaseDeliveryNoticeByOrderList' },
          { key: 'arrivalManage', label: '到货管理', url: '/srm/delivery/purchase/PurchaseArrivalHeadList' },
          { key: 'receivingManage', label: '收货管理', url: '/srm/delivery/purchase/PurchaseDeliveryHeadList' },
          { key: 'orderLineReceiving', label: '订单行收货', url: '/srm/delivery/order/PurchaseOrderDeliveryHeadList' },
          { key: 'returnManage', label: '退货管理', url: '/srm/delivery/purchase/PurchaseRefundsDeliveryHeadList' },
          { key: 'vouchers', label: '凭证管理', url: '/srm/delivery/voucher/VoucherHeadList' },
          { key: 'deliveryAddresses', label: '收货地址管理', url: '/srm/delivery/purchase/DeliveryOrderAddressList' },
        ],
      },
      {
        key: 'sub_finance',
        label: '财务协同',
        children: [
          { key: 'reconciliations', label: '库存对账管理', url: '/srm/reconciliation/purchase/PurchaseReconciliationList' },
          { key: 'addCosts', label: '附加费用管理', url: '/srm/finance/purchase/PurchaseAddCostList' },
          { key: 'deductCosts', label: '扣款管理', url: '/srm/finance/purchase/PurchaseDeductCostList' },
          { key: 'paymentApplies', label: '付款申请', url: '/srm/finance/purchase/PurchasePaymentApplyList' },
          { key: 'buyerInvoiceProfiles', label: '采购方开票信息', url: '/srm/finance/purchase/PurchaseInvoiceProfileList' },
          { key: 'sellerInvoiceProfiles', label: '销售方开票信息', url: '/srm/finance/purchase/SaleFinanceEnterpriseOutInvoice' },
        ],
      },
      {
        key: 'sub_quality',
        label: '质量协同',
        children: [
          { key: 'incomingChecks', label: '来料检测', url: '/srm/delivery/purchase/PurchaseQualityCheckList' },
          { key: 'rectifications', label: '供应商整改', url: '/srm/quality/PurchaseSupplierRectificationHeadList' },
        ],
      },
      {
        key: 'sub_perf',
        label: '绩效管理',
        children: [
          { key: 'perfNorms', label: '考核指标管理', url: '/srm/performance/purchase/PurchasePerformanceNormList' },
          { key: 'perfTemplates', label: '绩效模板管理', url: '/srm/performance/purchase/PurchasePerformanceTemplateList' },
          {
            key: 'sub_perf_detail',
            label: '绩效明细',
            children: [
              { key: 'qtyTolerances', label: '数量容差配置', url: '/srm/report/purchase/ElsQuantityToleranceSettingList' },
              { key: 'timeTolerances', label: '时间容差设置', url: '/srm/report/purchase/ElsTimeToleranceSettingList' },
              { key: 'otdReport', label: '绩效报表-准时交货率', url: '/srm/report/purchase/ElsPerformanceDetailReport' },
              { key: 'timeWindows', label: '时间窗口设置', url: '/srm/report/purchase/ElsTimeWindowSettingList' },
              { key: 'batchQualityReport', label: '批次质检明细', url: '/srm/report/purchase/ElsQualityDetailReport' },
            ],
          },
          { key: 'perfAssessments', label: '绩效管理', url: '/srm/performance/purchase/PurchasePerformanceReportList' },
          { key: 'perfReports', label: '绩效报告', url: '/srm/performance/purchase/PurchaseNewPerformanceReportList' },
        ],
      },
      {
        key: 'sub_files',
        label: '文件管理',
        children: [
          { key: 'attachments', label: '附件管理', url: '/sys/accessory/PurchaseAttachmentList' },
          { key: 'materialDocs', label: '物料文档管理', url: '/sys/accessory/PurchaseAttachment' },
        ],
      },
      {
        key: 'sub_knowledge',
        label: '知识共享',
        children: [
          { key: 'surveys', label: '问卷管理', url: '/srm/survey/purchase/PurchaseSurveyHeadList' },
        ],
      },
    ],
  },
  {
    key: 'grp_value',
    label: '增值服务',
    icon: Coins,
    children: [
      { key: 'appMarket', label: '应用集市', url: '/srm/supplier/SupplierValue' },
      { key: 'coopInvites', label: '合作邀约', url: '/srm/value/CooperationInviteList' },
      { key: 'platformOpps', label: '强盛生态商机池', url: '/srm/value/PlatformOpportunityList' },
      { key: 'creditChina', label: '信用中国企业报告', url: '/srm/credit/CreditChinaReportList' },
      { key: 'tianyancha', label: '天眼查企业信用报告', url: '/srm/credit/TianyanchaReportList' },
      { key: 'monitorList', label: '企业监测名单', url: '/srm/credit/MonitorEnterpriseList' },
      { key: 'creditChanges', label: '信用变更记录', url: '/srm/credit/CreditChangeRecordList' },
    ],
  },
  {
    key: 'grp_bpm',
    label: '审批中心',
    icon: CheckSquare,
    children: [
      { key: 'bpmTodo', label: '待办审批', url: '/srm/bpm/todoList' },
      { key: 'bpmUnread', label: '待阅审批', url: '/srm/bpm/commuReceiverList' },
      { key: 'bpmTransferred', label: '转办给我', url: '/srm/bpm/transferReceiverList' },
      { key: 'bpmDone', label: '已办审批', url: '/srm/bpm/doneList' },
      { key: 'bpmRead', label: '已阅审批', url: '/srm/bpm/readList' },
      { key: 'bpmStarted', label: '已发审批', url: '/srm/bpm/startUpList' },
    ],
  },
  {
    key: 'grp_report',
    label: '报表中心',
    icon: BarChart3,
    children: [
      {
        key: 'sub_rpt_res',
        label: '采购资源分析',
        children: [
          { key: 'rptSupplierInfo', label: '供应商信息报表', url: '/els/report/jmreport/view/624122125911191552' },
        ],
      },
      {
        key: 'sub_rpt_spend',
        label: '采购支出分析',
        children: [
          { key: 'rptPoAmount', label: '供应商采购订单金额报表', url: '/els/report/jmreport/view/poAmount' },
          { key: 'rptPoDetail', label: '采购订单报表', url: '/els/report/jmreport/view/poDetail' },
          { key: 'rptPaidAmount', label: '供应商已付款金额报表', url: '/els/report/jmreport/view/paidAmount' },
          { key: 'rptUnpaidAmount', label: '供应商待付款金额报表', url: '/els/report/jmreport/view/unpaidAmount' },
        ],
      },
      {
        key: 'sub_rpt_sup_perf',
        label: '供应商绩效分析',
        children: [
          { key: 'rptSupplierPerf', label: '供应商绩效报表', url: '/els/report/jmreport/view/625118840097206272' },
          { key: 'rptPerfRadar', label: '供应商绩效雷达图', url: '/els/report/jmreport/view/perfRadar' },
        ],
      },
      {
        key: 'sub_rpt_cost',
        label: '采购绩效分析',
        children: [
          { key: 'rptCostDown', label: '采购降成本报表', url: '/els/report/jmreport/view/costDown' },
        ],
      },
    ],
  },
  {
    key: 'grp_pub',
    label: '公共服务',
    icon: Globe,
    children: [
      {
        key: 'sub_org',
        label: '组织管理',
        children: [
          { key: 'orgConfig', label: '组织配置', url: '/srm/org/PurchaseOrganizationInfoList' },
        ],
      },
      { key: 'workOrders', label: '工单管理', url: '/srm/workorder/WorkOrderList' },
      { key: 'joinSurveys', label: '参与问卷', url: '/srm/survey/PurchaseSurveyItemList' },
      { key: 'advices', label: '投诉与建议', url: '/srm/advice/AdviceList' },
    ],
  },
  {
    key: 'grp_sys',
    label: '系统管理',
    icon: Settings,
    children: [
      {
        key: 'sub_msg',
        label: '消息中心',
        children: [
          { key: 'messages', label: '消息管理', url: '/srm/notice/MessageNoticeList' },
          { key: 'imRecords', label: 'IM消息记录', url: '/srm/notice/ImChatGroupList' },
        ],
      },
      { key: 'accountManage', label: '账户管理', url: '/sys/user/SubAccountList' },
      { key: 'roleManage', label: '角色管理', url: '/sys/role/RoleManageList' },
      { key: 'auditLogs', label: '系统日志审计', url: '/sys/log/AuditLogList' },
    ],
  },
];

export const SUPPLIER_MENUS = [
  { key: 'home', label: '首页', icon: Home, url: '/supplier/dashboard' },
  {
    key: 's_company',
    label: '企业基本信息',
    icon: Building2,
    children: [
      { key: 'supProfile', label: '基本信息', url: '/supplier/company/baseInfo' },
      { key: 'supQuaAccess', label: '资质准入', url: '/supplier/access/qualification' },
      { key: 'supSampleAccess', label: '样品准入', url: '/supplier/access/sample' },
      { key: 'certifications', label: '认证资料管理', url: '/supplier/company/certifications' },
      { key: 'supplierChange', label: '信息变更', url: '/supplier/company/infoChange' },
    ],
  },
  {
    key: 's_sourcing',
    label: '寻源协同',
    icon: Search,
    children: [
      { key: 'enquiries', label: '报价管理', url: '/supplier/enquiry/quoteList' },
      { key: 'ebiddings', label: '竞价管理', url: '/supplier/bidding/ebList' },
      { key: 'tenders', label: '招投标管理', url: '/supplier/bidding/tenderList' },
      { key: 'clarifications', label: '澄清查看', url: '/supplier/clarification/list' },
      { key: 'mentorings', label: '寻源答疑', url: '/supplier/mentoring/list' },
    ],
  },
  {
    key: 's_contract',
    label: '销售合同管理',
    icon: ScrollText,
    children: [
      { key: 'contracts', label: '销售合同', url: '/supplier/contract/saleContractList' },
    ],
  },
  {
    key: 's_order',
    label: '订单管理',
    icon: ShoppingCart,
    children: [
      { key: 'purchaseOrders', label: '销售订单', url: '/supplier/order/saleOrderList' },
      { key: 'deliveryPlans', label: '供应商交货计划', url: '/supplier/order/deliveryPlanList' },
    ],
  },
  {
    key: 's_logistics',
    label: '物流管理',
    icon: Truck,
    children: [
      { key: 'deliveryNotices', label: '送货通知单', url: '/supplier/delivery/noticeList' },
      { key: 'shipments', label: '发货管理', url: '/supplier/delivery/saleDeliveryManage' },
      { key: 'returnManage', label: '退货通知', url: '/supplier/delivery/returnNoticeList' },
      { key: 'vouchers', label: '收货凭证查询', url: '/supplier/delivery/voucherList' },
    ],
  },
  {
    key: 's_quality',
    label: '质量协同',
    icon: ShieldAlert,
    children: [
      { key: 'incomingChecks', label: '供应商来料检测', url: '/supplier/quality/incomingCheckList' },
      { key: 'rectifications', label: '供应商整改', url: '/supplier/quality/rectificationList' },
    ],
  },
  {
    key: 's_finance',
    label: '财务协同',
    icon: Wallet,
    children: [
      { key: 'addCosts', label: '销售附加费用管理', url: '/supplier/finance/saleAddCostList' },
      { key: 'reconciliations', label: '销售对账管理', url: '/supplier/finance/saleReconciliationList' },
      { key: 'supInvoices', label: '发票管理', url: '/supplier/finance/invoiceManageList' },
      { key: 'deductCosts', label: '销售扣款单', url: '/supplier/finance/saleDeductList' },
      { key: 'paymentApplies', label: '销售付款查询', url: '/supplier/finance/salePaymentList' },
    ],
  },
  {
    key: 's_perf',
    label: '供应商绩效考核',
    icon: Award,
    children: [
      { key: 'perfReports', label: '绩效报表', url: '/supplier/performance/reportList' },
      { key: 'otdReport', label: '准时交货率申诉', url: '/supplier/performance/otdAppealList' },
    ],
  },
  {
    key: 's_sys',
    label: '系统管理',
    icon: Settings,
    children: [
      { key: 'joinSurveys', label: '参与问卷', url: '/supplier/survey/joinList' },
      { key: 'messages', label: '消息管理', url: '/supplier/notice/messages' },
      { key: 'accountManage', label: '账户管理', url: '/supplier/sys/accountManage' },
      { key: 'roleManage', label: '角色管理', url: '/supplier/sys/roleManage' },
    ],
  },
];

export function flattenMenus(tree) {
  const map = {};
  const walk = (nodes, trail = []) => {
    for (const node of nodes) {
      const nextTrail = [...trail, node.label];
      if (node.children?.length) {
        walk(node.children, nextTrail);
      } else {
        map[node.key] = { ...node, trail: nextTrail };
      }
    }
  };
  walk(tree);
  map.personalSettings = { key: 'personalSettings', label: '个人设置', url: '/personalSettingsIndex', trail: ['个人中心', '个人设置'] };
  return map;
}

export const BUYER_ROUTE_MAP = flattenMenus(BUYER_MENUS);
export const SUPPLIER_ROUTE_MAP = flattenMenus(SUPPLIER_MENUS);

export function getPageMeta(role, pageKey) {
  const map = role === 'supplier' ? SUPPLIER_ROUTE_MAP : BUYER_ROUTE_MAP;
  return map[pageKey] || map.home;
}

