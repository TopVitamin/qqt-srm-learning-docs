# 企企通SRM（Q3）数据库DDL、JSON Schema与全链路Mock数据集

> 原有的 Demo 数据、字段定义与 SQL，基于录屏拆解并补齐了示例值、技术字段与关联。若需核对产品实际字段或流程，回到各篇正文所引的手册、方案或录屏。

---

## 一、目录结构清单

### 1. MySQL 8.0 建表DDL（`sql/`，共5个文件，67张表）

| 文件 | 涵盖业务域 | 核心数据表 |
| --- | --- | --- |
| [01_platform_and_org.sql](sql/01_platform_and_org.sql) | 租户/用户/SAP组织/公告/工单/消息IM/附件/问卷 | `sys_company`、`sys_user_account`、`srm_org_unit`、`sys_platform_notice`、`pub_work_order`、`pub_work_order_log`、`pub_advice`、`sys_message_notice`、`sys_im_chat_group`、`sys_attachment`、`srm_material_document`、`srm_survey_head`、`srm_survey_respondent` |
| [02_base_data_and_supplier.sql](sql/02_base_data_and_supplier.sql) | 基础数据 + 供应商全生命周期 | `md_material_category`、`md_material`、`md_price_record`、`md_exchange_rate`、`sup_master`、`sup_contact`、`sup_bank_account`、`sup_invite_register`、`sup_access_strategy`、`sup_access_qua_review`、`sup_access_application`、`sup_info_change`、`sup_certification` |
| [03_demand_and_sourcing.sql](sql/03_demand_and_sourcing.sql) | 需求管理 + 询价/竞价/招标/评标/澄清/答疑 | `pr_head`、`pr_item`、`pr_demand_pool`、`src_enquiry_head`、`src_enquiry_item`、`src_enquiry_supplier_quote`、`src_ebidding_head`、`src_eval_regulation`、`src_eval_template`、`src_specialist`、`src_tender_head`、`src_clarification`、`src_mentoring_head`、`src_mentoring_reply` |
| [04_contract_order_logistics.sql](sql/04_contract_order_logistics.sql) | 简式合同 + 订单三轨履约 + 物流收退货凭证 | `ct_simple_contract_head`、`ct_simple_contract_item`、`po_head`、`po_item`、`po_change_log`、`po_delivery_plan`、`log_delivery_notice`、`log_delivery_note`、`log_return_order`、`log_material_voucher`、`log_delivery_address` |
| [05_finance_quality_performance.sql](sql/05_finance_quality_performance.sql) | 库存对账/扣款/付款/开票 + 质检整改 + 绩效QCDTS | `fin_reconciliation_head`、`fin_reconciliation_item`、`fin_add_cost`、`fin_deduct_cost`、`fin_payment_apply`、`fin_invoice_profile`、`qm_incoming_check`、`qm_supplier_rectification`、`perf_norm`、`perf_template`、`perf_qty_tolerance`、`perf_time_tolerance`、`perf_time_window`、`perf_otd_detail`、`perf_assessment_head`、`perf_report_publish` |

### 2. 机读规范与Schema（`schema/`）
- [enums_and_code_rules.json](schema/enums_and_code_rules.json)：官方12色主题HEX、33类单据编码前缀规则、全系统状态机枚举字典、财务三方勾稽公式、QCDTS默认权重、行级按钮权限守卫与双端对称发起规则。
- [srm_entities.schema.json](schema/srm_entities.schema.json)：JSON Schema（Draft 2020-12），定义核心实体字段类型、正则约束与必填项，可直接校验Mock数据或通过`json-schema-to-typescript`生成TS类型。

### 3. 分业务域的 JSON Mock 数据集（`mock_data/`）
- [01_org_and_base_data.json](mock_data/01_org_and_base_data.json)：租户`31015758`、5位操作子账号、11个SAP式组织节点（`G01/C01/D01/D02/K01/CK_CYP/Z01/801`）、7个物料分类、9个核心物料、4条价格主数据（含`system`定时任务证据）及3条汇率。
- [02_supplier_lifecycle.json](mock_data/02_supplier_lifecycle.json)：10家核心协同/非协同供应商（`31015852`、`31053102`、`31053101`、`31016453`、`31047507`等）+ 邀请注册→准入策略→资质审查→供应商准入→信息变更→认证资料完整闭环。
- [03_demand_and_sourcing.json](mock_data/03_demand_and_sourcing.json)：采购申请（`PR202306050002`等）→ 需求池展开 → 询价（含非协同代报价）→ 多轮次竞价（`EB202305120003`）→ 评标条例/模板/专家 → 招标（`ZB202304250001`）→ 澄清（`CN`）与答疑（`MN`）。
- [04_contract_order_logistics.json](mock_data/04_contract_order_logistics.json)：简式合同 → 4张覆盖三轨`送货安排`（`送货通知`/`交货计划`/`订单行`）的采购订单 → 交货计划 → 送货通知（`TZ`）→ 到货/收货（`DN`）→ 退货（`TH`）→ 含`正常/质检中/冲销`三态的物料凭证（`VN`）。
- [05_finance_quality_performance.json](mock_data/05_finance_quality_performance.json)：库存对账（含`PR202305310001`精确990元勾稽与供方`SR`对账）、附加费用（`AC`）、票扣（`DC`）、付款申请（`PA`）、采销开票、来料检测（`CK`）、整改（`ZG`）、绩效容差/准时交货率申诉/考核单（`PT`）与1对N绩效报告（`BG`）。
- [06_platform_workbench_docs.json](mock_data/06_platform_workbench_docs.json)：首页5张待办KPI卡片、平台公告、全局附件、物料文档、问卷（`SV`）与工单（`WO`）。

---

## 二、快速导入与使用建议

### MySQL 8.0 一键建库建表
```bash
mysql -u root -p < sql/01_platform_and_org.sql
mysql -u root -p < sql/02_base_data_and_supplier.sql
mysql -u root -p < sql/03_demand_and_sourcing.sql
mysql -u root -p < sql/04_contract_order_logistics.sql
mysql -u root -p < sql/05_finance_quality_performance.sql
```

### Demo 数据模型的设计约定
1. **主键规范**：所有表主键`id`统一使用64位雪花ID（`BIGINT`），在JSON中以字符串形式传输，避免JavaScript `Number.MAX_SAFE_INTEGER`精度丢失。
2. **多租户隔离**：所有业务表均含`els_account`字段（采购方租户号`31015758`），供方关联字段统一使用`supplier_els`。
3. **审计与软删除**：统一保留`created_by`、`created_date`、`last_modified_by`、`last_modified_date`、`is_deleted`（Demo 设计）。
4. **金额与数量精度**：金额与数量统一采用`DECIMAL(18,4)`，汇率采用`DECIMAL(18,6)`，避免浮点精度误差。
