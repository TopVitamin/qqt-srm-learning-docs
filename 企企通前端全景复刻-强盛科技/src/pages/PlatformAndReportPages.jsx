// 薄入口路由分发：平台服务、审批中心、积木报表、文件问卷、增值服务与系统管理
import { BpmCenterPage } from './platform/BpmCenterPage';
import { ReportCenterPage } from './platform/ReportCenterPage';
import {
  AttachmentCenterPage,
  JoinSurveyPage,
  MaterialDocPage,
  SurveyManagePage,
} from './platform/FileAndSurveyPages';
import { AdvicePage, OrgConfigPage, WorkOrderPage } from './platform/PublicServicePages';
import { ValueServicePage } from './platform/ValueServicePages';
import {
  AccountManagePage,
  AuditLogPage,
  ImRecordsPage,
  MessageManagePage,
  RoleManagePage,
} from './platform/SystemManagePages';

const BPM_KEYS = ['bpmTodo', 'bpmUnread', 'bpmTransferred', 'bpmDone', 'bpmRead', 'bpmStarted'];
const REPORT_KEYS = [
  'rptSupplierInfo', 'rptPoAmount', 'rptPoDetail', 'rptPaidAmount',
  'rptUnpaidAmount', 'rptSupplierPerf', 'rptPerfRadar', 'rptCostDown',
];
const VALUE_KEYS = [
  'appMarket', 'coopInvites', 'platformOpps',
  'creditChina', 'tianyancha', 'monitorList', 'creditChanges',
];

export function PlatformAndReportPages({ ctx }) {
  const { pageKey } = ctx;
  if (BPM_KEYS.includes(pageKey)) return <BpmCenterPage ctx={ctx} />;
  if (REPORT_KEYS.includes(pageKey)) return <ReportCenterPage ctx={ctx} />;
  if (pageKey === 'orgConfig') return <OrgConfigPage ctx={ctx} />;
  if (pageKey === 'workOrders') return <WorkOrderPage ctx={ctx} />;
  if (pageKey === 'joinSurveys') return <JoinSurveyPage ctx={ctx} />;
  if (pageKey === 'advices') return <AdvicePage ctx={ctx} />;
  if (pageKey === 'attachments') return <AttachmentCenterPage ctx={ctx} />;
  if (pageKey === 'materialDocs') return <MaterialDocPage ctx={ctx} />;
  if (pageKey === 'surveys') return <SurveyManagePage ctx={ctx} />;
  if (VALUE_KEYS.includes(pageKey)) return <ValueServicePage ctx={ctx} />;
  if (pageKey === 'messages') return <MessageManagePage ctx={ctx} />;
  if (pageKey === 'imRecords') return <ImRecordsPage ctx={ctx} />;
  if (pageKey === 'accountManage') return <AccountManagePage ctx={ctx} />;
  if (pageKey === 'roleManage') return <RoleManagePage ctx={ctx} />;
  if (pageKey === 'auditLogs') return <AuditLogPage ctx={ctx} />;
  return null;
}

export {
  BpmCenterPage,
  ReportCenterPage,
  AttachmentCenterPage,
  MaterialDocPage,
  SurveyManagePage,
  JoinSurveyPage,
  OrgConfigPage,
  WorkOrderPage,
  AdvicePage,
  ValueServicePage,
  MessageManagePage,
  ImRecordsPage,
  AccountManagePage,
  RoleManagePage,
  AuditLogPage,
};
