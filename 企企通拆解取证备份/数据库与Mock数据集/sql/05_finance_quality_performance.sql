-- ============================================================================
-- 企企通SRM (Q3) 数据库DDL - 05 财务协同、质量协同与绩效管理
-- 方言: MySQL 8.0+ | 字符集: utf8mb4 | 引擎: InnoDB
-- 涵盖: 库存对账(PR/SR)、附加费用(AC)、扣款(DC)、付款申请(PA)、采销开票信息、
--       来料检测(CK)、供应商整改(ZG)、考核指标(PN)、绩效模板(T)、数量/时间容差
--       (含历史版本)、时间窗口、准时交货率明细与申诉、批次质检、绩效管理(PT)、绩效报告(BG)
-- ============================================================================

USE `qqt_srm_q3`;

-- ----------------------------------------------------------------------------
-- 1. 财务协同-库存对账管理 (/srm/reconciliation/purchase/PurchaseReconciliationList)
-- 精确勾稽:
--   settlement_amount = receipt_gross_amount + add_cost_amount - invoice_deduct_amount
--   should_invoice_amount = settlement_amount
--   payable_amount = settlement_amount - account_deduct_amount - prepay_offset_amount
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `fin_reconciliation_head` (
  `id`                     BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`            VARCHAR(32)    NOT NULL COMMENT '采购方ELS账号',
  `reconciliation_no`      VARCHAR(32)    NOT NULL COMMENT '对账单号(PR采购发起 / SR供应商发起)',
  `creator_els`            VARCHAR(32)    NOT NULL COMMENT '数据创建方ELS账号(31015758或供应商ELS)',
  `supplier_els`           VARCHAR(32)    NOT NULL COMMENT '对方供应商ELS账号',
  `supplier_name`          VARCHAR(200)   DEFAULT NULL COMMENT '供应商名称',
  `status`                 VARCHAR(32)    NOT NULL DEFAULT 'NEW' COMMENT '单据状态: NEW新建/PUBLISHING发布中/PENDING_BUYER待采购确认/PENDING_SUPPLIER待供应商确认/CONFIRMED已确认/INVOICE_CONFIRMED发票已确认/VOID已作废',
  `publish_status`         VARCHAR(32)    DEFAULT '已发布' COMMENT '发布状态',
  `supplier_confirm_status` VARCHAR(32)   DEFAULT NULL COMMENT '供应商确认状态(如供应商已确认)',
  `invoice_confirm_status` VARCHAR(32)    DEFAULT NULL COMMENT '发票确认状态(如已确认)',
  `invoice_status`         VARCHAR(32)    DEFAULT NULL COMMENT '开票状态(如已开票)',
  `start_date`             DATE           NOT NULL COMMENT '对账开始日期',
  `end_date`               DATE           NOT NULL COMMENT '对账结束日期',
  `company_code`           VARCHAR(64)    DEFAULT NULL COMMENT '公司代码(如G01)',
  `currency`               VARCHAR(32)    DEFAULT '人民币' COMMENT '币别',
  `base_currency`          VARCHAR(32)    DEFAULT '人民币' COMMENT '本位币',
  `exchange_rate`          DECIMAL(18,6)  DEFAULT 1.000000 COMMENT '汇率',
  `payment_terms`          VARCHAR(100)   DEFAULT NULL COMMENT '付款条件(如30%预付，余款收货时付清)',
  `tax_code`               VARCHAR(32)    DEFAULT NULL COMMENT '税码',
  -- 核心勾稽金额字段
  `receipt_gross_amount`   DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '收货含税总金额',
  `receipt_net_amount`     DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '收货未税总金额',
  `add_cost_amount`        DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '附加费用金额',
  `account_deduct_amount`  DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '账扣金额',
  `invoice_deduct_amount`  DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '票扣金额',
  `prepay_offset_amount`   DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '预付核销金额',
  `settlement_amount`      DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '结算金额(=收货含税+附加费用-票扣)',
  `should_invoice_amount`  DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '应开票金额(=结算金额)',
  `payable_amount`         DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '应付金额(=结算-账扣-预付核销)',
  `unpaid_amount`          DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '剩余未付金额',
  `created_by`             VARCHAR(64)    DEFAULT NULL,
  `created_date`           DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`       VARCHAR(64)    DEFAULT NULL,
  `last_modified_date`     DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`             TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rec_no` (`els_account`, `reconciliation_no`),
  KEY `idx_rec_sup` (`els_account`, `supplier_els`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='财务协同-库存对账管理主表';

CREATE TABLE IF NOT EXISTS `fin_reconciliation_item` (
  `id`                 BIGINT         NOT NULL,
  `reconciliation_id`  BIGINT         NOT NULL COMMENT '关联fin_reconciliation_head.id',
  `item_category`      VARCHAR(32)    NOT NULL COMMENT 'Tab来源: RECEIPT_RETURN收退货/ADD_COST附加费用/DEDUCT_COST扣款/PREPAY预付款/INVOICE发票',
  `ref_doc_no`         VARCHAR(64)    NOT NULL COMMENT '关联凭证/费用/扣款/发票单号',
  `ref_line_no`        INT            DEFAULT NULL COMMENT '关联行号',
  `po_no`              VARCHAR(32)    DEFAULT NULL COMMENT '关联订单号',
  `move_type`          VARCHAR(32)    DEFAULT NULL COMMENT '移动类型(收货/退货)',
  `qty`                DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '本次对账数量',
  `amount_gross`       DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '含税金额',
  `invoice_code`       VARCHAR(64)    DEFAULT NULL COMMENT '发票代码(INVOICE类)',
  `invoice_no`         VARCHAR(64)    DEFAULT NULL COMMENT '发票号码(INVOICE类)',
  `invoice_date`       DATE           DEFAULT NULL COMMENT '发票日期',
  PRIMARY KEY (`id`),
  KEY `idx_rec_item_hid` (`reconciliation_id`, `item_category`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='财务协同-库存对账明细表(多Tab统一存储)';

-- ----------------------------------------------------------------------------
-- 2. 附加费用管理(AC, 供方发起) 与 扣款管理(DC, 采方发起)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `fin_add_cost` (
  `id`                 BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)    NOT NULL COMMENT '采购方ELS账号',
  `cost_no`            VARCHAR(32)    NOT NULL COMMENT '费用单号(AC+YYYYMMDD+4位流水)',
  `template_code`      VARCHAR(32)    DEFAULT 'TC2021050601' COMMENT '模板编号',
  `template_version`   INT            DEFAULT 1,
  `supplier_els`       VARCHAR(32)    NOT NULL COMMENT '发起供应商ELS账号',
  `supplier_name`      VARCHAR(200)   DEFAULT NULL,
  `reconcile_flag`     VARCHAR(16)    NOT NULL DEFAULT '未对账' COMMENT '对账标识: 未对账/已对账',
  `status`             VARCHAR(32)    NOT NULL DEFAULT 'PENDING_CONFIRM' COMMENT '状态: UNSENT未发送/PENDING_CONFIRM待确认/CONFIRMED已确认/REJECTED已拒绝/VOID已作废',
  `purchase_org_code`  VARCHAR(64)    DEFAULT NULL COMMENT '采购组织',
  `company_code`       VARCHAR(64)    DEFAULT NULL COMMENT '公司代码',
  `amount_gross`       DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '附加费用含税金额',
  `cost_reason`        VARCHAR(500)   DEFAULT NULL COMMENT '费用说明',
  `created_by`         VARCHAR(64)    DEFAULT NULL,
  `created_date`       DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ac_no` (`els_account`, `cost_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='财务协同-附加费用管理表(供方发起,采方确认)';

CREATE TABLE IF NOT EXISTS `fin_deduct_cost` (
  `id`                 BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)    NOT NULL COMMENT '采购方ELS账号',
  `deduct_no`          VARCHAR(32)    NOT NULL COMMENT '扣款单号(DC+YYYYMMDD+4位流水)',
  `template_code`      VARCHAR(32)    DEFAULT 'TC2021041405' COMMENT '模板编号',
  `template_version`   INT            DEFAULT 1,
  `supplier_els`       VARCHAR(32)    NOT NULL COMMENT '被扣款供应商ELS账号',
  `supplier_name`      VARCHAR(200)   DEFAULT NULL,
  `deduct_mode`        VARCHAR(16)    NOT NULL DEFAULT '票扣' COMMENT '扣款方式: 票扣/账扣',
  `reconcile_flag`     VARCHAR(16)    NOT NULL DEFAULT '未对账' COMMENT '对账标识: 未对账/已对账',
  `status`             VARCHAR(32)    NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/PENDING_CONFIRM待确认/CONFIRMED已确认/REJECTED已拒绝/VOID作废',
  `purchase_org_code`  VARCHAR(64)    DEFAULT NULL COMMENT '采购组织',
  `company_code`       VARCHAR(64)    DEFAULT NULL COMMENT '公司代码',
  `amount_gross`       DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '扣款含税金额',
  `deduct_reason`      VARCHAR(500)   DEFAULT NULL COMMENT '扣款原因',
  `created_by`         VARCHAR(64)    DEFAULT NULL,
  `created_date`       DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_dc_no` (`els_account`, `deduct_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='财务协同-扣款管理表(采方发起,供方确认)';

-- ----------------------------------------------------------------------------
-- 3. 财务协同-付款申请 (/srm/finance/purchase/PurchasePaymentApplyList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `fin_payment_apply` (
  `id`                   BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `payment_apply_no`     VARCHAR(32)    NOT NULL COMMENT '付款申请单号(PA+YYYYMMDD+4位流水)',
  `supplier_apply_no`    VARCHAR(32)    DEFAULT NULL COMMENT '供应商付款申请单号',
  `payment_type`         VARCHAR(32)    DEFAULT NULL COMMENT '付款申请类型: 预付款/月结款/尾款',
  `apply_date`           DATE           NOT NULL COMMENT '申请日期',
  `status`               VARCHAR(32)    NOT NULL DEFAULT 'UNPAID' COMMENT '状态: UNPAID未付清/PAID已付清/VOID作废',
  `approval_status`      VARCHAR(32)    DEFAULT '未审批' COMMENT '审批状态',
  `supplier_els`         VARCHAR(32)    NOT NULL COMMENT '对方ELS账号',
  `supplier_name`        VARCHAR(200)   DEFAULT NULL COMMENT '供应商名称',
  `company_code`         VARCHAR(64)    NOT NULL COMMENT '公司代码(必填)',
  `purchase_org_code`    VARCHAR(64)    DEFAULT NULL COMMENT '采购组织',
  `bank_name`            VARCHAR(200)   DEFAULT NULL COMMENT '收款方开户行',
  `bank_account`         VARCHAR(64)    DEFAULT NULL COMMENT '收款方银行账号',
  `currency`             VARCHAR(32)    NOT NULL DEFAULT '人民币' COMMENT '币别(必填)',
  `exchange_rate`        DECIMAL(18,6)  DEFAULT 1.000000 COMMENT '汇率',
  `apply_amount_gross`   DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '申请含税金额合计',
  `paid_amount_gross`    DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '已付含税金额合计',
  `payment_method`       VARCHAR(32)    NOT NULL DEFAULT '银行' COMMENT '付款方式(必填)',
  `payment_terms`        VARCHAR(100)   NOT NULL COMMENT '付款条件(必填)',
  `buyer_owner`          VARCHAR(64)    DEFAULT NULL COMMENT '采购负责人',
  `source_reconcile_no`  VARCHAR(32)    DEFAULT NULL COMMENT '来源对账单号(PR/SR)',
  `source_po_no`         VARCHAR(32)    DEFAULT NULL COMMENT '来源订单号(预付款场景)',
  `created_by`           VARCHAR(64)    DEFAULT NULL,
  `created_date`         DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`     VARCHAR(64)    DEFAULT NULL,
  `last_modified_date`   DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pa_no` (`els_account`, `payment_apply_no`),
  KEY `idx_pa_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='财务协同-付款申请主表';

-- ----------------------------------------------------------------------------
-- 4. 采购方与销售方开票信息表
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `fin_invoice_profile` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '采购方租户ELS账号',
  `party_role`         VARCHAR(16)  NOT NULL COMMENT '角色: BUYER采购方开票信息 / SELLER销售方开票信息(采购端只读)',
  `target_els`         VARCHAR(32)  NOT NULL COMMENT '主体ELS账号',
  `company_code`       VARCHAR(64)  DEFAULT NULL COMMENT '公司代码',
  `company_name`       VARCHAR(200) NOT NULL COMMENT '开票企业名称',
  `taxpayer_id`        VARCHAR(64)  NOT NULL COMMENT '纳税人识别号',
  `register_address`   VARCHAR(300) DEFAULT NULL COMMENT '注册地址',
  `register_phone`     VARCHAR(32)  DEFAULT NULL COMMENT '注册电话',
  `bank_name`          VARCHAR(200) DEFAULT NULL COMMENT '开户银行',
  `bank_account`       VARCHAR(64)  DEFAULT NULL COMMENT '银行账号',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_inv_prof_role` (`els_account`, `party_role`, `target_els`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='财务协同-采购方与销售方开票信息表';

-- ----------------------------------------------------------------------------
-- 5. 质量协同-来料检测 (/srm/delivery/purchase/PurchaseQualityCheckList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `qm_incoming_check` (
  `id`                 BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `check_no`           VARCHAR(32)    NOT NULL COMMENT '检验单号(CK+YYYYMMDD+4位流水)',
  `status`             VARCHAR(32)    NOT NULL DEFAULT 'NEW' COMMENT '检验单状态: NEW新建/CHECKING检测中(仅此态可结果录入)/COMPLETED检测完成',
  `source_type`        VARCHAR(32)    NOT NULL COMMENT '来源类型: 收货凭证/手动创建',
  `voucher_no`         VARCHAR(32)    DEFAULT NULL COMMENT '关联收货凭证号(VN...)',
  `template_code`      VARCHAR(32)    DEFAULT 'TC2021092301' COMMENT '模板编号(TC2021092301收货凭证/TC2023031303手动)',
  `template_name`      VARCHAR(100)   DEFAULT '来料检验标准模板' COMMENT '模板名称',
  `owner_name`         VARCHAR(64)    DEFAULT NULL COMMENT '责任人',
  `company_code`       VARCHAR(64)    DEFAULT NULL COMMENT '公司代码',
  `factory_code`       VARCHAR(64)    DEFAULT NULL COMMENT '工厂代码',
  `storage_location`   VARCHAR(64)    DEFAULT NULL COMMENT '库存地点',
  `supplier_els`       VARCHAR(32)    DEFAULT NULL COMMENT '供应商ELS账号',
  `material_code`      VARCHAR(64)    DEFAULT NULL COMMENT '物料编码',
  `check_qty`          DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '送检数量',
  `qualified_qty`      DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '合格数量',
  `unqualified_qty`    DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '不合格数量',
  `check_result`       VARCHAR(32)    DEFAULT NULL COMMENT '判定结果: 合格/不合格/让步接收',
  `created_by`         VARCHAR(64)    DEFAULT NULL,
  `created_date`       DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)    DEFAULT NULL,
  `last_modified_date` DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ck_no` (`els_account`, `check_no`),
  KEY `idx_ck_vn` (`els_account`, `voucher_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='质量协同-来料检测单表';

-- ----------------------------------------------------------------------------
-- 6. 质量协同-供应商整改 (/srm/quality/.../PurchaseSupplierRectificationHeadList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `qm_supplier_rectification` (
  `id`                       BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`              VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `rectification_no`         VARCHAR(32)  NOT NULL COMMENT '整改单号(ZG+YYYYMMDD+4位流水)',
  `rectification_type`       VARCHAR(32)  NOT NULL COMMENT '整改类型: 现场考察整改/质量整改/绩效整改',
  `status`                   VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '单据状态: NEW新建/RECTIFYING整改中/REVIEWING评审中(仅此态解锁评审按钮)/REVIEW_DONE评审完成/VOID已作废',
  `supplier_els`             VARCHAR(32)  NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`            VARCHAR(200) DEFAULT NULL,
  `supplier_erp_code`        VARCHAR(64)  DEFAULT NULL,
  `company_code`             VARCHAR(64)  DEFAULT NULL,
  `purchase_org_code`        VARCHAR(64)  DEFAULT NULL,
  `pre_publish_approval`     TINYINT(1)   DEFAULT 0 COMMENT '发布前审批开关',
  `result_approval`          TINYINT(1)   DEFAULT 0 COMMENT '结果审批开关',
  `review_team_json`         JSON         DEFAULT NULL COMMENT 'Tab3评审小组成员JSON(含组长标识)',
  `source_doc_no`            VARCHAR(64)  DEFAULT NULL COMMENT '来源单号(检验单CK/绩效报告BG等)',
  `created_by`               VARCHAR(64)  DEFAULT NULL,
  `created_date`             DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`         VARCHAR(64)  DEFAULT NULL,
  `last_modified_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`               TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_zg_no` (`els_account`, `rectification_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='质量协同-供应商整改主表';

-- ----------------------------------------------------------------------------
-- 7. 绩效管理-考核指标(PN) & 绩效模板(T)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `perf_norm` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `norm_code`          VARCHAR(32)  NOT NULL COMMENT '指标编码(PN+YYYYMMDD+流水)',
  `norm_name`          VARCHAR(100) NOT NULL COMMENT '指标名称(成本/交付/质量/技术/服务/服务态度)',
  `norm_type`          VARCHAR(32)  NOT NULL COMMENT 'QCDTS指标类型: 成本/交付/质量/技术/服务',
  `is_additional`      TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否附加指标: 0否 1是',
  `scoring_mode`       VARCHAR(32)  NOT NULL COMMENT '评分方式: 系统计算/手工填写',
  `status`             VARCHAR(16)  NOT NULL DEFAULT 'VALID' COMMENT '指标状态: VALID有效/VOID作废',
  `template_code`      VARCHAR(32)  DEFAULT 'TC2021060102',
  `template_version`   INT          DEFAULT 1,
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pn_code` (`els_account`, `norm_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效管理-考核指标管理表';

CREATE TABLE IF NOT EXISTS `perf_template` (
  `id`                   BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `perf_template_no`     VARCHAR(32)  NOT NULL COMMENT '绩效模板编号(T+YYYYMMDD+2位流水)',
  `perf_template_name`   VARCHAR(200) NOT NULL COMMENT '绩效模板名称(如通用绩效考核)',
  `perf_template_ver`    INT          NOT NULL DEFAULT 1 COMMENT '绩效模板版本',
  `status`               VARCHAR(32)  NOT NULL DEFAULT 'UNUSED' COMMENT '状态: UNUSED未使用/USED已使用',
  `effective_date`       DATE         DEFAULT NULL COMMENT '生效日期',
  `expiry_date`          DATE         DEFAULT NULL COMMENT '失效日期',
  `weights_json`         JSON         DEFAULT NULL COMMENT 'QCDTS权重与A-D等级细则JSON(如成本30/交付30/质量20/技术10/服务10)',
  `created_by`           VARCHAR(64)  DEFAULT NULL,
  `created_date`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_perf_tpl_no` (`els_account`, `perf_template_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效管理-绩效模板管理表';

-- ----------------------------------------------------------------------------
-- 8. 绩效规则配置三件套: 数量容差 / 时间容差(含历史版本) / 时间窗口
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `perf_qty_tolerance` (
  `id`                 BIGINT         NOT NULL,
  `els_account`        VARCHAR(32)    NOT NULL,
  `supplier_els`       VARCHAR(32)    NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`      VARCHAR(200)   DEFAULT NULL,
  `supplier_erp_code`  VARCHAR(64)    DEFAULT NULL,
  `account_group`      VARCHAR(64)    DEFAULT '普通供应商' COMMENT '供应商账户组',
  `qty_tolerance`      DECIMAL(10,4)  NOT NULL COMMENT '数量容差(支持小数如0.5)',
  `created_by`         VARCHAR(64)    DEFAULT NULL,
  `created_date`       DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_qty_tol` (`els_account`, `supplier_els`, `account_group`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效明细-数量容差配置表';

CREATE TABLE IF NOT EXISTS `perf_time_tolerance` (
  `id`                 BIGINT       NOT NULL,
  `els_account`        VARCHAR(32)  NOT NULL,
  `supplier_els`       VARCHAR(32)  NOT NULL,
  `supplier_name`      VARCHAR(200) DEFAULT NULL,
  `supplier_erp_code`  VARCHAR(64)  DEFAULT NULL,
  `account_group`      VARCHAR(64)  DEFAULT '普通供应商',
  `early_tolerance`    INT          NOT NULL DEFAULT 0 COMMENT '提前差',
  `delay_tolerance`    INT          NOT NULL DEFAULT 0 COMMENT '延迟差',
  `time_unit`          VARCHAR(16)  NOT NULL DEFAULT '天' COMMENT '时间判定单位: 天/小时',
  `version_no`         INT          NOT NULL DEFAULT 1 COMMENT '版本号(支持历史版本弹窗追溯)',
  `effective_time`     DATETIME     DEFAULT NULL COMMENT '生效时间',
  `expiry_time`        DATETIME     DEFAULT NULL COMMENT '失效时间',
  `is_current`         TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '是否当前生效版本',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_time_tol_sup` (`els_account`, `supplier_els`, `is_current`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效明细-时间容差设置及历史版本表';

CREATE TABLE IF NOT EXISTS `perf_time_window` (
  `id`                 BIGINT       NOT NULL,
  `els_account`        VARCHAR(32)  NOT NULL,
  `supplier_els`       VARCHAR(32)  NOT NULL,
  `supplier_name`      VARCHAR(200) DEFAULT NULL,
  `supplier_erp_code`  VARCHAR(64)  DEFAULT NULL,
  `account_group`      VARCHAR(64)  DEFAULT '普通供应商',
  `window_type`        VARCHAR(32)  NOT NULL COMMENT '窗口类型: 绩效申诉/绩效批复',
  `window_days`        INT          NOT NULL COMMENT '时间窗口(天)',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_time_win` (`els_account`, `supplier_els`, `account_group`, `window_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效明细-时间窗口设置表';

-- ----------------------------------------------------------------------------
-- 9. 绩效报表-准时交货率明细与申诉 (/srm/report/purchase/ElsPerformanceDetailReport)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `perf_otd_detail` (
  `id`                    BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`           VARCHAR(32)    NOT NULL,
  `notice_no`             VARCHAR(64)    NOT NULL COMMENT '送货通知单号(TZ...或雪花ID)',
  `supplier_els`          VARCHAR(32)    NOT NULL,
  `supplier_name`         VARCHAR(200)   DEFAULT NULL,
  `voucher_no`            VARCHAR(32)    DEFAULT NULL COMMENT '关联物料凭证号(VN...)',
  `sap_move_code`         VARCHAR(16)    DEFAULT '101' COMMENT '移动类型(101)',
  `debit_credit_flag`     CHAR(1)        DEFAULT '+' COMMENT '借贷标识(+)',
  `baseline_date`         DATETIME       DEFAULT NULL COMMENT '绩效基准日期',
  `arrival_confirm_time`  DATETIME       DEFAULT NULL COMMENT '到场确认时间',
  `time_judgement`        VARCHAR(16)    NOT NULL COMMENT '时间判定: 准时/提前/延迟',
  `required_qty`          DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '需求数量',
  `received_qty`          DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '收货数量',
  `qty_judgement`         VARCHAR(16)    NOT NULL COMMENT '数量判定: 合格/不合格',
  `perf_judgement`        VARCHAR(16)    NOT NULL COMMENT '绩效判定(时间+数量双合格驱动): 合格/不合格',
  `appeal_status`         VARCHAR(32)    NOT NULL DEFAULT 'NONE' COMMENT '申诉状态: NONE未申诉/APPEALING申诉中/APPROVED申诉成功/REJECTED申诉驳回',
  `appeal_user`           VARCHAR(64)    DEFAULT NULL COMMENT '申诉人(如1001_陈晓)',
  `appeal_reason`         VARCHAR(500)   DEFAULT NULL COMMENT '申诉理由(如因周末延期)',
  `appeal_date`           DATE           DEFAULT NULL COMMENT '申诉日期',
  PRIMARY KEY (`id`),
  KEY `idx_otd_appeal` (`els_account`, `appeal_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效明细-准时交货率明细与供应商申诉表';

-- ----------------------------------------------------------------------------
-- 10. 绩效管理(PT) 与 1对N拆单绩效报告(BG)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `perf_assessment_head` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL,
  `report_no`          VARCHAR(32)  NOT NULL COMMENT '考核报表编号(PT+YYYYMMDD+2位流水)',
  `report_name`        VARCHAR(200) NOT NULL COMMENT '报表名称(如20236月绩效考评)',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/SCORING评分中/SCORED评分完成',
  `assess_cycle`       VARCHAR(32)  DEFAULT '月度' COMMENT '考核周期: 月度/季度/年度',
  `org_type`           VARCHAR(32)  DEFAULT '公司' COMMENT '组织类型',
  `org_code`           VARCHAR(64)  DEFAULT NULL COMMENT '组织编码(如G01)',
  `org_name`           VARCHAR(200) DEFAULT NULL COMMENT '组织名称',
  `perf_template_no`   VARCHAR(32)  NOT NULL COMMENT '引用绩效模板编号(T...)',
  `perf_template_name` VARCHAR(200) DEFAULT NULL,
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pt_no` (`els_account`, `report_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效管理-绩效考核任务主表(PT)';

CREATE TABLE IF NOT EXISTS `perf_report_publish` (
  `id`                 BIGINT        NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)   NOT NULL,
  `bg_report_no`       VARCHAR(32)   NOT NULL COMMENT '绩效报告单编号(BG+YYYYMMDD+4位流水)',
  `assessment_no`      VARCHAR(32)   NOT NULL COMMENT '来源考核报表编号(PT...)',
  `report_name`        VARCHAR(200)  NOT NULL COMMENT '报表名称',
  `assess_cycle`       VARCHAR(32)   DEFAULT '月度' COMMENT '考核周期',
  `publish_status`     VARCHAR(32)   NOT NULL DEFAULT 'UNPUBLISHED' COMMENT '发布状态: UNPUBLISHED未发布/PUBLISHED已发布',
  `supplier_els`       VARCHAR(32)   NOT NULL COMMENT '供应商ELS号',
  `supplier_name`      VARCHAR(200)  DEFAULT NULL,
  `supplier_category`  VARCHAR(64)   DEFAULT NULL COMMENT '供应商分类(如客户电子)',
  `supplier_stage`     VARCHAR(32)   DEFAULT NULL COMMENT '供应商状态(合格供应商/潜在供应商)',
  `exact_score`        DECIMAL(8,2)  DEFAULT NULL COMMENT '精确评分(PT内如17.3/16.7)',
  `display_score`      INT           DEFAULT NULL COMMENT '报告展示取整得分(如17/62)',
  `grade`              CHAR(1)       DEFAULT NULL COMMENT '考核等级: A/B/C/D',
  `dim_scores_json`    JSON          DEFAULT NULL COMMENT 'QCDTS各维度得分明细JSON(供雷达图渲染)',
  `publish_time`       DATETIME      DEFAULT NULL COMMENT '发布时间',
  `created_date`       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_bg_no` (`els_account`, `bg_report_no`),
  KEY `idx_bg_pt_sup` (`els_account`, `assessment_no`, `supplier_els`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='绩效管理-按供应商1对N拆单绩效报告表(BG)';
