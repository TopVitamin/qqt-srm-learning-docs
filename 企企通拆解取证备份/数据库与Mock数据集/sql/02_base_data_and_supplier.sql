-- ============================================================================
-- 企企通SRM (Q3) 数据库DDL - 02 基础数据与供应商全生命周期管理
-- 方言: MySQL 8.0+ | 字符集: utf8mb4 | 引擎: InnoDB
-- 涵盖: 物料分类、物料主数据、价格主数据、汇率、邀请注册、准入策略、
--       资质审查、供应商准入、供应商主数据(及多Tab子表)、信息变更、认证资料
-- ============================================================================

USE `qqt_srm_q3`;

-- ----------------------------------------------------------------------------
-- 1. 物料分类 (/srm/material/PurchaseMaterialCodeList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `md_material_category` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `category_code`      VARCHAR(64)  NOT NULL COMMENT '物料分类编码(如CY104/X/0703/Test120302)',
  `category_name`      VARCHAR(200) NOT NULL COMMENT '物料分类名称',
  `level_code`         VARCHAR(32)  DEFAULT NULL COMMENT '物料分类级别编码(如1/2/3)',
  `parent_code`        VARCHAR(64)  DEFAULT NULL COMMENT '上级物料分类编码',
  `quota_strategy_flag` TINYINT(1)  NOT NULL DEFAULT 0 COMMENT '是否启用配额协议策略: 0否 1是',
  `status`             VARCHAR(16)  NOT NULL DEFAULT 'NORMAL' COMMENT '状态: NORMAL正常/VOID作废',
  `erp_code`           VARCHAR(64)  DEFAULT NULL COMMENT 'ERP分类编码',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mat_cat_code` (`els_account`, `category_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='基础数据-物料分类表';

-- ----------------------------------------------------------------------------
-- 2. 物料主数据 (/srm/material/PurchaseMaterialHeadList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `md_material` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `material_code`      VARCHAR(64)  NOT NULL COMMENT '物料编码(如GB0001/WL0530/WL20230310023)',
  `material_name`      VARCHAR(200) NOT NULL COMMENT '物料名称',
  `material_desc`      VARCHAR(500) DEFAULT NULL COMMENT '物料描述/规格(如500g/10包/件)',
  `material_group`     VARCHAR(64)  DEFAULT NULL COMMENT '物料组(如通用型)',
  `category_code`      VARCHAR(64)  DEFAULT NULL COMMENT '关联物料分类编码',
  `category_level`     VARCHAR(32)  DEFAULT NULL COMMENT '物料分类级别',
  `base_unit`          VARCHAR(32)  DEFAULT '个' COMMENT '基本计量单位',
  `group_deleted_flag` TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '集团级删除标识(1时锁定编辑/删除)',
  `erp_code`           VARCHAR(64)  DEFAULT NULL COMMENT 'ERP物料编码',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mat_code` (`els_account`, `material_code`),
  KEY `idx_mat_cat` (`els_account`, `category_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='基础数据-物料主数据表';

-- ----------------------------------------------------------------------------
-- 3. 价格主数据 (/srm/price/PurchaseInformationRecordsList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `md_price_record` (
  `id`                 BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `price_record_no`    VARCHAR(32)    NOT NULL COMMENT '价格记录号(PC+YYYYMMDD+4位流水)',
  `record_type`        VARCHAR(32)    NOT NULL DEFAULT '标准' COMMENT '类型(标准/寄售/委外)',
  `status`             VARCHAR(32)    NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/INEFFECTIVE未生效/EFFECTIVE生效/FROZEN冻结/VOID作废/EXPIRED失效',
  `approval_status`    VARCHAR(32)    NOT NULL DEFAULT 'UNAPPROVED' COMMENT '审批状态: UNAPPROVED未审批/APPROVING审批中/APPROVED审批通过/REJECTED审批拒绝',
  `supplier_els`       VARCHAR(32)    NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`      VARCHAR(200)   DEFAULT NULL COMMENT '供应商名称',
  `purchase_org_code`  VARCHAR(64)    DEFAULT NULL COMMENT '采购组织(如C01)',
  `factory_code`       VARCHAR(64)    DEFAULT NULL COMMENT '工厂代码(如D01)',
  `material_code`      VARCHAR(64)    DEFAULT NULL COMMENT '物料编码',
  `material_name`      VARCHAR(200)   DEFAULT NULL COMMENT '物料名称',
  `currency`           VARCHAR(32)    NOT NULL DEFAULT '人民币' COMMENT '币别',
  `tax_code`           VARCHAR(32)    DEFAULT NULL COMMENT '税码',
  `tax_rate`           DECIMAL(6,4)   DEFAULT 0.1300 COMMENT '税率',
  `price_net`          DECIMAL(18,4)  DEFAULT NULL COMMENT '未税单价',
  `price_gross`        DECIMAL(18,4)  DEFAULT NULL COMMENT '含税单价',
  `price_unit`         INT            DEFAULT 1 COMMENT '价格单位',
  `effective_date`     DATE           DEFAULT NULL COMMENT '生效日期(供夜间定时任务自动驱动生效)',
  `expiry_date`        DATE           DEFAULT NULL COMMENT '失效日期(供夜间定时任务自动驱动失效)',
  `source_doc_type`    VARCHAR(32)    DEFAULT NULL COMMENT '来源类型(手工/询价PE/竞价EB/招标ZB)',
  `source_doc_no`      VARCHAR(64)    DEFAULT NULL COMMENT '来源单号',
  `created_by`         VARCHAR(64)    DEFAULT NULL,
  `created_date`       DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)    DEFAULT NULL COMMENT '修改人(定时任务更新时为system)',
  `last_modified_date` DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_price_no` (`els_account`, `price_record_no`),
  KEY `idx_price_sup_mat` (`els_account`, `supplier_els`, `material_code`, `status`),
  KEY `idx_price_schedule` (`status`, `effective_date`, `expiry_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='基础数据-价格主数据表';

-- ----------------------------------------------------------------------------
-- 4. 汇率维护 (/srm/bpExchangeRate/purchase/BpExchangeRateList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `md_exchange_rate` (
  `id`                 BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `rate_year`          INT            NOT NULL COMMENT '汇率年份(如2023)',
  `base_currency`      VARCHAR(32)    NOT NULL COMMENT '基准货币(如人民币)',
  `target_currency`    VARCHAR(32)    NOT NULL COMMENT '目标货币(如港币/欧元/美元)',
  `exchange_rate`      DECIMAL(18,6)  NOT NULL COMMENT '汇率值(如1.1402/0.1355/6.8)',
  `created_by`         VARCHAR(64)    DEFAULT NULL,
  `created_date`       DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)    DEFAULT NULL,
  `last_modified_date` DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rate_pair` (`els_account`, `rate_year`, `base_currency`, `target_currency`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='基础数据-汇率维护表';

-- ----------------------------------------------------------------------------
-- 5. 供应商主数据主表 (36列超宽表 + 详情页企业基本信息30工商字段)
-- 路由: /srm/supplier/SupplierMasterList
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sup_master` (
  `id`                      BIGINT        NOT NULL COMMENT '主键(雪花ID)',
  `els_account`             VARCHAR(32)   NOT NULL COMMENT '采购方租户ELS账号',
  `supplier_els`            VARCHAR(32)   NOT NULL COMMENT '供应商ELS账号(全局穿透键)',
  `supplier_erp_code`       VARCHAR(64)   DEFAULT NULL COMMENT '供应商ERP编码(如20230410)',
  `supplier_name`           VARCHAR(200)  NOT NULL COMMENT '供应商全称',
  `supplier_short_name`     VARCHAR(100)  DEFAULT NULL COMMENT '供应商简称',
  `supplier_stage`          VARCHAR(32)   NOT NULL DEFAULT 'STRANGER' COMMENT '生命周期阶段: STRANGER陌生供应商/POTENTIAL潜在供应商/QUALIFIED合格供应商/BLACKLIST黑名单/ELIMINATED淘汰供应商',
  `account_group`           VARCHAR(64)   DEFAULT '普通供应商' COMMENT '供应商账户组: 普通供应商/临时供应商/一次性供应商/内部供应商',
  `supplier_type`           VARCHAR(64)   DEFAULT NULL COMMENT '供方类型/等级(如A/B/1)',
  `enterprise_nature`       VARCHAR(64)   DEFAULT NULL COMMENT '企业性质(如制造商/代理商)',
  `supplier_category`       VARCHAR(64)   DEFAULT NULL COMMENT '供应商分类(如客户电子)',
  `collab_mode`             VARCHAR(32)   NOT NULL DEFAULT 'SRM协同' COMMENT '协同方式: SRM协同/不协同',
  `source_way`              VARCHAR(32)   DEFAULT '邀请注册' COMMENT '来源方式: 邀请注册/采购代注册/批量导入/自主注册',
  `register_mobile`         VARCHAR(32)   DEFAULT NULL COMMENT 'SRM注册手机号',
  `is_non_industrial`       TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '是否非工商主体: 0否 1是',
  `is_customer_designated`  TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '是否客户指定: 0否 1是',
  `ext_approval_status`     VARCHAR(32)   DEFAULT '无需审批' COMMENT '拓展审批状态: 无需审批/未审批/审批中/审批通过',
  `template_code`           VARCHAR(32)   DEFAULT 'TC2023052302' COMMENT '表单模板编号',
  `admitted_categories`     VARCHAR(500)  DEFAULT NULL COMMENT '已准入物料分类集合(逗号分隔)',
  `freeze_detail_json`      JSON          DEFAULT NULL COMMENT '精细化冻结明细JSON(按询价/订单/收货/付款分模块冻结)',
  `synced_to_mall`          TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '是否已推送/开通商城账号',
  -- 详情页 Tab1: 企业基本信息(30项工商征信字段)
  `unified_social_credit`   VARCHAR(64)   DEFAULT NULL COMMENT '统一社会信用代码',
  `legal_representative`    VARCHAR(64)   DEFAULT NULL COMMENT '企业法人',
  `registered_capital`      VARCHAR(64)   DEFAULT NULL COMMENT '注册资本',
  `establish_date`          DATE          DEFAULT NULL COMMENT '成立时间',
  `business_status`         VARCHAR(32)   DEFAULT NULL COMMENT '企业状态(存续/在业等)',
  `industry`                VARCHAR(100)  DEFAULT NULL COMMENT '所属行业',
  `insured_count`           INT           DEFAULT NULL COMMENT '参保人数',
  `registered_address`      VARCHAR(500)  DEFAULT NULL COMMENT '注册地址',
  `business_scope`          TEXT          COMMENT '经营范围',
  `ext_info_json`           JSON          DEFAULT NULL COMMENT '拓展信息/自定义表一/自定义表二扩展JSON',
  `created_by`              VARCHAR(64)   DEFAULT NULL,
  `created_date`            DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`        VARCHAR(64)   DEFAULT NULL,
  `last_modified_date`      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`              TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sup_master` (`els_account`, `supplier_els`),
  KEY `idx_sup_stage` (`els_account`, `supplier_stage`),
  KEY `idx_sup_name` (`els_account`, `supplier_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商管理-供应商主数据主表';

-- 供应商详情子表: 联系人/地址/银行/组织 (支持详情多Tab与工具栏分表导入)
CREATE TABLE IF NOT EXISTS `sup_contact` (
  `id`            BIGINT       NOT NULL,
  `supplier_id`   BIGINT       NOT NULL COMMENT '关联sup_master.id',
  `contact_sub`   VARCHAR(64)  DEFAULT NULL COMMENT '联系人子账号(如1001)',
  `contact_name`  VARCHAR(100) NOT NULL COMMENT '联系人姓名',
  `mobile`        VARCHAR(32)  DEFAULT NULL COMMENT '联系电话',
  `email`         VARCHAR(128) DEFAULT NULL COMMENT '电子邮箱',
  `position`      VARCHAR(64)  DEFAULT NULL COMMENT '职务',
  `is_default`    TINYINT(1)   DEFAULT 0 COMMENT '是否默认联系人',
  PRIMARY KEY (`id`),
  KEY `idx_sup_contact_sid` (`supplier_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商联系人子表';

CREATE TABLE IF NOT EXISTS `sup_bank_account` (
  `id`            BIGINT       NOT NULL,
  `supplier_id`   BIGINT       NOT NULL COMMENT '关联sup_master.id',
  `bank_name`     VARCHAR(200) NOT NULL COMMENT '开户行名称',
  `bank_account`  VARCHAR(64)  NOT NULL COMMENT '银行账号',
  `account_holder` VARCHAR(200) DEFAULT NULL COMMENT '户名',
  `currency`      VARCHAR(32)  DEFAULT '人民币' COMMENT '币别',
  `is_default`    TINYINT(1)   DEFAULT 0 COMMENT '是否默认账户',
  PRIMARY KEY (`id`),
  KEY `idx_sup_bank_sid` (`supplier_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商银行信息子表';

-- ----------------------------------------------------------------------------
-- 6. 邀请注册表 (/srm/supplier/SupplierInviteRegisterList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sup_invite_register` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '采购方ELS账号',
  `invite_code`        VARCHAR(32)  NOT NULL COMMENT '邀请码(如9b9gmg64o7)',
  `sent_email`         VARCHAR(128) NOT NULL COMMENT '发送邮箱',
  `valid_until_date`   DATE         NOT NULL COMMENT '有效截止时间',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'PENDING' COMMENT '状态: PENDING待注册/REGISTERED已注册/EXPIRED已过期',
  `claimed_els`        VARCHAR(32)  DEFAULT NULL COMMENT '领取ELS号(如31053102)',
  `claimed_sub`        VARCHAR(64)  DEFAULT NULL COMMENT '领取子账号(如1001)',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_invite_code` (`els_account`, `invite_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商管理-邀请注册记录表';

-- ----------------------------------------------------------------------------
-- 7. 准入策略管理 (/srm/supplier/SupplierAccessMgmtStrategyList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sup_access_strategy` (
  `id`                    BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`           VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `strategy_no`           VARCHAR(32)  NOT NULL COMMENT '准入策略编号(AMS+YYYYMMDD+4位流水)',
  `strategy_title`        VARCHAR(200) NOT NULL COMMENT '准入策略标题',
  `status`                VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/PUBLISHED已发布/VOID作废',
  `strategy_type`         VARCHAR(32)  NOT NULL COMMENT '策略类型: 新增供应商/新增物料分类',
  `purchase_org_code`     VARCHAR(64)  DEFAULT NULL COMMENT '采购组织',
  `material_categories`   VARCHAR(500) DEFAULT NULL COMMENT '适用物料分类编码(逗号分隔)',
  `material_cat_names`    VARCHAR(500) DEFAULT NULL COMMENT '适用物料分类名称',
  `account_groups`        VARCHAR(255) DEFAULT NULL COMMENT '适用账户组(如普通供应商,内部供应商)',
  `required_steps`        VARCHAR(255) NOT NULL COMMENT '必须的准入环节(如资质审查,样品检测,现场考察)',
  `created_by`            VARCHAR(64)  DEFAULT NULL,
  `created_date`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`      VARCHAR(64)  DEFAULT NULL,
  `last_modified_date`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`            TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_strategy_no` (`els_account`, `strategy_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='准入管理-准入策略表';

-- ----------------------------------------------------------------------------
-- 8. 准入资质审查 (/srm/supplier/SupplierAccessMgmtQuareviewList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sup_access_qua_review` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `review_no`          VARCHAR(32)  NOT NULL COMMENT '资质审查编号(AMQ+YYYYMMDD+4位流水)',
  `review_title`       VARCHAR(200) NOT NULL COMMENT '资质审查标题',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/PENDING_REPLY待回复/UNREVIEWED未审查/APPROVED审查通过/REJECTED审查拒绝/VOID作废',
  `supplier_els`       VARCHAR(32)  NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`      VARCHAR(200) DEFAULT NULL COMMENT '供应商名称',
  `purchase_org_code`  VARCHAR(64)  DEFAULT NULL COMMENT '采购组织',
  `access_no`          VARCHAR(32)  DEFAULT NULL COMMENT '关联供应商准入编号(AMSM...)',
  `strategy_no`        VARCHAR(32)  DEFAULT NULL COMMENT '关联准入策略编号(AMS...)',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_amq_no` (`els_account`, `review_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='准入管理-资质审查单表';

-- ----------------------------------------------------------------------------
-- 9. 供应商准入单 (/srm/supplier/SupplierAccessMgmtList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sup_access_application` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `access_no`          VARCHAR(32)  NOT NULL COMMENT '准入编号(AMSM+YYYYMMDD+4位流水)',
  `access_title`       VARCHAR(200) NOT NULL COMMENT '准入标题',
  `access_status`      VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '准入状态: NEW新建/PUBLISHED已发布',
  `access_type`        VARCHAR(32)  NOT NULL COMMENT '准入类型: 新增供应商/新增物料分类',
  `supplier_els`       VARCHAR(32)  NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`      VARCHAR(200) DEFAULT NULL COMMENT '供应商名称',
  `purchase_org_code`  VARCHAR(64)  DEFAULT NULL COMMENT '采购组织',
  `material_categories` VARCHAR(500) DEFAULT NULL COMMENT '准入物料分类',
  `need_approval`      TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否需要审批',
  `approval_status`    VARCHAR(32)  DEFAULT '无需审批' COMMENT '审批状态',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_amsm_no` (`els_account`, `access_no`),
  KEY `idx_amsm_sup` (`els_account`, `supplier_els`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='准入管理-供应商准入单表';

-- ----------------------------------------------------------------------------
-- 10. 供应商信息变更单 (/srm/supplier/SupplierInfoChangeHeadList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sup_info_change` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '采购方ELS账号',
  `change_no`          VARCHAR(32)  NOT NULL COMMENT '变更单号(SCN+YYYYMMDD+4位流水)',
  `supplier_els`       VARCHAR(32)  NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`      VARCHAR(200) DEFAULT NULL COMMENT '供应商名称',
  `initiator_els`      VARCHAR(32)  NOT NULL COMMENT '发起方ELS账号(采购发起直接生效/供方发起走待确认)',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '单据状态: NEW新建/EFFECTIVE生效/VOID作废/PENDING_CONFIRM待确认/CONFIRMED已确认/REJECTED已驳回',
  `need_approval`      TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否需要审批',
  `approval_status`    VARCHAR(32)  DEFAULT '无需审批' COMMENT '审批状态',
  `change_diff_json`   JSON         DEFAULT NULL COMMENT '变更前后字段明细JSON',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_scn_no` (`els_account`, `change_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商管理-供应商信息变更表';

-- ----------------------------------------------------------------------------
-- 11. 认证资料管理 (/srm/supplier/PurchaseCertificatedInfoList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sup_certification` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '创建方ELS账号',
  `supplier_els`       VARCHAR(32)  NOT NULL COMMENT '对方供应商ELS账号',
  `supplier_name`      VARCHAR(200) DEFAULT NULL COMMENT '供应商名称',
  `cert_type`          VARCHAR(64)  NOT NULL COMMENT '认证类型(如质量体系认证/ISO9001)',
  `cert_agency`        VARCHAR(200) DEFAULT NULL COMMENT '认证机构',
  `cert_standard`      VARCHAR(100) DEFAULT NULL COMMENT '认证标准',
  `cert_date`          DATE         DEFAULT NULL COMMENT '认证日期',
  `effective_date`     DATE         DEFAULT NULL COMMENT '生效日期',
  `expiry_date`        DATE         DEFAULT NULL COMMENT '失效日期(+100年表示长期有效)',
  `is_sent`            TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否发送(1后锁定编辑并开放无效操作)',
  `is_expired`         TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否失效(1后全锁定)',
  `template_code`      VARCHAR(32)  DEFAULT 'TC2023031002' COMMENT '模板编号',
  `template_version`   INT          DEFAULT 1 COMMENT '模板版本',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_cert_sup` (`els_account`, `supplier_els`, `is_expired`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='供应商管理-认证资料管理表';
