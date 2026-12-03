-- ============================================================================
-- 企企通SRM (Q3) 数据库DDL - 03 需求管理与寻源协同（询价/竞价/招标/评标/澄清/答疑）
-- 方言: MySQL 8.0+ | 字符集: utf8mb4 | 引擎: InnoDB
-- ============================================================================

USE `qqt_srm_q3`;

-- ----------------------------------------------------------------------------
-- 1. 采购申请单头与申请行 (/srm/demand/PurchaseRequestHeadList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `pr_head` (
  `id`                   BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `pr_no`                VARCHAR(32)  NOT NULL COMMENT '采购申请单号(PR+YYYYMMDD+4位流水)',
  `pr_type`              VARCHAR(64)  NOT NULL COMMENT '采购申请类型(如原辅材料/标准采购)',
  `title`                VARCHAR(200) DEFAULT NULL COMMENT '标题',
  `status`               VARCHAR(64)  NOT NULL DEFAULT 'NEW' COMMENT '申请单状态: NEW新建/VOID作废/PARTIAL_RETURN部分退回/TRANSFERRED已转需求/FULL_RETURN全部退回/BUDGET_PASS预算校验通过/BUDGET_FAIL预算校验失败/NO_BUDGET无需预算校验',
  `source_type`          VARCHAR(32)  DEFAULT 'SRM' COMMENT '来源类型: SRM/ERP',
  `is_material_required` TINYINT(1)   DEFAULT 1 COMMENT '物料编码必填: 0否 1是',
  `company_code`         VARCHAR(64)  NOT NULL COMMENT '公司代码(如G01)',
  `purchase_org_code`    VARCHAR(64)  DEFAULT NULL COMMENT '采购组织',
  `apply_date`           DATE         NOT NULL COMMENT '申请日期',
  `apply_dept_code`      VARCHAR(64)  DEFAULT NULL COMMENT '申请部门(如801)',
  `applicant`            VARCHAR(64)  DEFAULT NULL COMMENT '申请人',
  `budget_owner`         VARCHAR(64)  DEFAULT NULL COMMENT '预算负责人',
  `is_planned_purchase`  TINYINT(1)   DEFAULT 0 COMMENT '是否计划购',
  `approval_status`      VARCHAR(32)  DEFAULT '未审批' COMMENT '审批状态',
  `remark`               VARCHAR(500) DEFAULT NULL COMMENT '备注',
  `created_by`           VARCHAR(64)  DEFAULT NULL,
  `created_date`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`     VARCHAR(64)  DEFAULT NULL,
  `last_modified_date`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pr_no` (`els_account`, `pr_no`),
  KEY `idx_pr_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求管理-采购申请单头表';

CREATE TABLE IF NOT EXISTS `pr_item` (
  `id`                   BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `pr_head_id`           BIGINT         NOT NULL COMMENT '关联pr_head.id',
  `pr_no`                VARCHAR(32)    NOT NULL COMMENT '冗余PR单号',
  `line_no`              INT            NOT NULL COMMENT '行号',
  `line_status`          VARCHAR(32)    NOT NULL DEFAULT 'NEW' COMMENT '采购申请行状态(已转需求等)',
  `factory_code`         VARCHAR(64)    DEFAULT NULL COMMENT '工厂编码(如D01)',
  `purchase_type`        VARCHAR(32)    DEFAULT '标准' COMMENT '采购类型',
  `material_code`        VARCHAR(64)    DEFAULT NULL COMMENT '物料编码',
  `material_name`        VARCHAR(200)   DEFAULT NULL COMMENT '物料名称',
  `material_desc`        VARCHAR(500)   DEFAULT NULL COMMENT '物料描述',
  `material_spec`        VARCHAR(200)   DEFAULT NULL COMMENT '物料规格',
  `quantity`             DECIMAL(18,4)  NOT NULL COMMENT '申请数量',
  `unit`                 VARCHAR(32)    DEFAULT '个' COMMENT '单位',
  `required_date`        DATE           DEFAULT NULL COMMENT '需求日期',
  `est_unit_price`       DECIMAL(18,4)  DEFAULT NULL COMMENT '预估单价',
  `is_deleted`           TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_pr_item_head` (`pr_head_id`, `line_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求管理-采购申请明细行表';

-- ----------------------------------------------------------------------------
-- 2. 需求池管理 (/srm/demand/PurchaseDemandPoolList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `pr_demand_pool` (
  `id`                    BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`           VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `pr_head_id`            BIGINT         NOT NULL COMMENT '来源PR头ID',
  `pr_item_id`            BIGINT         NOT NULL COMMENT '来源PR行ID(1:1展开)',
  `pr_no`                 VARCHAR(32)    NOT NULL COMMENT '采购申请单号',
  `pr_line_no`            INT            NOT NULL COMMENT '申请行号',
  `pool_status`           VARCHAR(32)    NOT NULL DEFAULT 'PENDING_SOURCING' COMMENT '状态: PENDING_SOURCING待寻源/PENDING_PO待订单/ENQUIRY_CREATED已建询价/BID_CREATED已建竞价/TENDER_CREATED已建招标/ENQUIRY_DONE询价完成/BID_DONE竞价完成/TENDER_DONE招标完成/PARTIAL_PO部分转订单/FULL_PO全部转订单/RETURNED已退回',
  `material_code`         VARCHAR(64)    DEFAULT NULL COMMENT '物料编码',
  `material_name`         VARCHAR(200)   DEFAULT NULL COMMENT '物料名称',
  `purchase_type`         VARCHAR(32)    DEFAULT '标准' COMMENT '采购类型',
  `demand_qty`            DECIMAL(18,4)  NOT NULL COMMENT '需求数量',
  `transferred_po_qty`    DECIMAL(18,4)  NOT NULL DEFAULT 0 COMMENT '已转订单数量',
  `target_doc_type`       VARCHAR(32)    DEFAULT NULL COMMENT '下游单据类型(PE/EB/ZB/PO/MALL)',
  `target_doc_no`         VARCHAR(64)    DEFAULT NULL COMMENT '下游单据号',
  `buyer_account`         VARCHAR(64)    DEFAULT NULL COMMENT '当前经办采购员(支持批量转办)',
  `source_type`           VARCHAR(32)    DEFAULT 'SRM' COMMENT '来源类型',
  `created_by`            VARCHAR(64)    DEFAULT NULL,
  `created_date`          DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`      VARCHAR(64)    DEFAULT NULL,
  `last_modified_date`    DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`            TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pool_pr_item` (`pr_item_id`),
  KEY `idx_pool_status` (`els_account`, `pool_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='需求管理-需求池表';

-- ----------------------------------------------------------------------------
-- 3. 询价管理与询价代报价 (/srm/enquiry/purchase/PurchaseEnquiryList & EnquirySubstituteList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `src_enquiry_head` (
  `id`                   BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `enquiry_no`           VARCHAR(32)  NOT NULL COMMENT '询价单号(PE+YYYYMMDD+4位流水)',
  `enquiry_desc`         VARCHAR(255) DEFAULT NULL COMMENT '询价单描述',
  `status`               VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/QUOTING报价中/UNQUOTED未报价/BARGAINING议价中/PRICED已定价/ORDERED已转单/VOID已作废/REGRET已悔标',
  `enquiry_mode`         VARCHAR(32)  DEFAULT '邀请询价' COMMENT '询价方式: 公开询价/邀请询价',
  `quote_deadline`       DATETIME     DEFAULT NULL COMMENT '报价截止时间',
  `company_code`         VARCHAR(64)  DEFAULT NULL COMMENT '公司代码',
  `purchase_org_code`    VARCHAR(64)  DEFAULT NULL COMMENT '采购组织',
  `currency`             VARCHAR(32)  DEFAULT '人民币' COMMENT '币别',
  `open_bid_password`    VARCHAR(64)  DEFAULT NULL COMMENT '开标密码(受加密存储)',
  `collusion_checked`    TINYINT(1)   DEFAULT 0 COMMENT '是否执行围标探测',
  `created_by`           VARCHAR(64)  DEFAULT NULL,
  `created_date`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`     VARCHAR(64)  DEFAULT NULL,
  `last_modified_date`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pe_no` (`els_account`, `enquiry_no`),
  KEY `idx_pe_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='寻源协同-询价单头表';

CREATE TABLE IF NOT EXISTS `src_enquiry_item` (
  `id`                   BIGINT         NOT NULL,
  `enquiry_id`           BIGINT         NOT NULL COMMENT '关联src_enquiry_head.id',
  `line_no`              INT            NOT NULL COMMENT '询价行号',
  `demand_pool_id`       BIGINT         DEFAULT NULL COMMENT '来源需求池ID',
  `factory_code`         VARCHAR(64)    DEFAULT NULL COMMENT '工厂',
  `material_code`        VARCHAR(64)    DEFAULT NULL COMMENT '物料编码',
  `material_desc`        VARCHAR(255)   DEFAULT NULL COMMENT '物料描述',
  `quantity`             DECIMAL(18,4)  NOT NULL COMMENT '询价数量',
  `unit`                 VARCHAR(32)    DEFAULT '个' COMMENT '单位',
  `required_date`        DATE           DEFAULT NULL COMMENT '需求日期',
  PRIMARY KEY (`id`),
  KEY `idx_pe_item_hid` (`enquiry_id`, `line_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='寻源协同-询价行明细表';

CREATE TABLE IF NOT EXISTS `src_enquiry_supplier_quote` (
  `id`                   BIGINT         NOT NULL,
  `enquiry_id`           BIGINT         NOT NULL COMMENT '关联src_enquiry_head.id',
  `enquiry_item_id`      BIGINT         NOT NULL COMMENT '关联src_enquiry_item.id',
  `supplier_els`         VARCHAR(32)    NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`        VARCHAR(200)   DEFAULT NULL COMMENT '供应商名称',
  `is_substitute`        TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '是否采购代报价(非协同供应商)',
  `quote_status`         VARCHAR(32)    DEFAULT 'UNQUOTED' COMMENT '报价状态',
  `quote_price_gross`    DECIMAL(18,4)  DEFAULT NULL COMMENT '含税报价',
  `quote_price_net`      DECIMAL(18,4)  DEFAULT NULL COMMENT '未税报价',
  `tax_rate`             DECIMAL(6,4)   DEFAULT 0.1300 COMMENT '税率',
  `awarded_qty`          DECIMAL(18,4)  DEFAULT NULL COMMENT '授标数量',
  `quote_ip`             VARCHAR(64)    DEFAULT NULL COMMENT '报价IP(用于围标探测)',
  `quote_time`           DATETIME       DEFAULT NULL COMMENT '报价时间',
  PRIMARY KEY (`id`),
  KEY `idx_pe_quote_eid` (`enquiry_id`, `supplier_els`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='寻源协同-供应商询价报价及代报价表';

-- ----------------------------------------------------------------------------
-- 4. 竞价管理 (/srm/bidding/eb - 多轮次同单号 + 确认项 + 8Tab)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `src_ebidding_head` (
  `id`                   BIGINT        NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)   NOT NULL COMMENT '租户ELS账号',
  `bidding_no`           VARCHAR(32)   NOT NULL COMMENT '竞价单号(EB+YYYYMMDD+4位流水,多轮次复用)',
  `round_no`             INT           NOT NULL DEFAULT 1 COMMENT '竞价轮次号',
  `bidding_title`        VARCHAR(255)  DEFAULT NULL COMMENT '竞价标题/描述',
  `status`               VARCHAR(32)   NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/PENDING_ACCEPT待应标/PENDING_BID待竞价/BIDDING竞价中/ENDED竞价结束/AWARDED已授标/FAILED已流标/NEW_ROUND已建新轮次/VOID已作废/REGRET已悔标',
  `bidding_type`         VARCHAR(32)   DEFAULT '反向竞价' COMMENT '竞价类型: 反向竞价/正向竞价',
  `quote_mode`           VARCHAR(32)   DEFAULT '英式' COMMENT '报价方式: 英式/荷式',
  `rank_mode`            VARCHAR(32)   DEFAULT '总价' COMMENT '报价维度: 总价/单价',
  `start_mode`           VARCHAR(32)   DEFAULT '手动' COMMENT '启动方式: 手动/自动',
  `start_time`           DATETIME      DEFAULT NULL COMMENT '开始时间',
  `end_time`             DATETIME      DEFAULT NULL COMMENT '结束时间',
  `duration_minutes`     INT           DEFAULT NULL COMMENT '竞价时长(分钟)',
  `min_decrement`        DECIMAL(18,4) DEFAULT NULL COMMENT '降幅/调价步长',
  `decrement_unit`       VARCHAR(16)   DEFAULT '金额' COMMENT '降幅单位: 金额/百分比',
  `extend_rule`          VARCHAR(64)   DEFAULT '不自动延期' COMMENT '延期规则',
  `company_code`         VARCHAR(64)   DEFAULT NULL COMMENT '公司代码',
  `purchase_org_code`    VARCHAR(64)   DEFAULT NULL COMMENT '采购组织',
  `owner_name`           VARCHAR(64)   DEFAULT NULL COMMENT '采购负责人',
  `confirm_items_json`   JSON          DEFAULT NULL COMMENT 'Tab4确认项列表JSON(供应商应标前逐条确认)',
  `created_by`           VARCHAR(64)   DEFAULT NULL,
  `created_date`         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`     VARCHAR(64)   DEFAULT NULL,
  `last_modified_date`   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_eb_no_round` (`els_account`, `bidding_no`, `round_no`),
  KEY `idx_eb_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='寻源协同-竞价管理主表(支持多轮次)';

-- ----------------------------------------------------------------------------
-- 5. 评标条例、评标模板与专家管理 (三层评标配置体系)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `src_eval_regulation` (
  `id`                 BIGINT        NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)   NOT NULL COMMENT '租户ELS账号',
  `regulation_no`      VARCHAR(32)   NOT NULL COMMENT '条例编号(BR+YYYYMMDD+4位流水)',
  `regulation_name`    VARCHAR(200)  NOT NULL COMMENT '条例名称',
  `regulation_type`    VARCHAR(32)   NOT NULL COMMENT '条例分类: 商务条例/技术条例',
  `question_type`      VARCHAR(32)   DEFAULT '单选题' COMMENT '题型: 单选题/多选题/主观打分',
  `max_score`          DECIMAL(10,2) DEFAULT 0.00 COMMENT '满分分值(如75.00)',
  `options_json`       JSON          DEFAULT NULL COMMENT '条例选项与分值JSON(如A=35,B=25,C=15)',
  `is_referenced`      TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '是否已被评标模板引用(1时禁止编辑/删除)',
  `created_by`         VARCHAR(64)   DEFAULT NULL,
  `created_date`       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)   DEFAULT NULL,
  `last_modified_date` DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_br_no` (`els_account`, `regulation_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='招标管理-评标条例表';

CREATE TABLE IF NOT EXISTS `src_eval_template` (
  `id`                 BIGINT        NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)   NOT NULL COMMENT '租户ELS账号',
  `template_no`        VARCHAR(32)   NOT NULL COMMENT '评标模板编号(BET+YYYYMMDD+4位流水)',
  `template_name`      VARCHAR(200)  NOT NULL COMMENT '评标模板名称(如通用招标评标模板)',
  `status`             VARCHAR(32)   NOT NULL DEFAULT 'INEFFECTIVE' COMMENT '状态: INEFFECTIVE未生效/EFFECTIVE生效/INVALID无效',
  `business_weight`    DECIMAL(5,2)  DEFAULT 50.00 COMMENT '商务权重(%)',
  `tech_weight`        DECIMAL(5,2)  DEFAULT 50.00 COMMENT '技术权重(%)',
  `regulation_ids_json` JSON         DEFAULT NULL COMMENT '关联评标条例编号与权重明细JSON',
  `created_by`         VARCHAR(64)   DEFAULT NULL,
  `created_date`       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)   DEFAULT NULL,
  `last_modified_date` DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_bet_no` (`els_account`, `template_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='招标管理-评标模板表';

CREATE TABLE IF NOT EXISTS `src_specialist` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `specialist_account` VARCHAR(64)  NOT NULL COMMENT '绑定内部子账号',
  `specialist_name`    VARCHAR(100) NOT NULL COMMENT '专家姓名',
  `specialist_type`    VARCHAR(32)  DEFAULT '技术专家' COMMENT '专家类别: 商务专家/技术专家/综合专家',
  `dept_name`          VARCHAR(100) DEFAULT NULL COMMENT '所属部门',
  `mobile`             VARCHAR(32)  DEFAULT NULL COMMENT '联系电话',
  `email`              VARCHAR(128) DEFAULT NULL COMMENT '电子邮箱',
  `status`             VARCHAR(16)  NOT NULL DEFAULT 'ENABLED' COMMENT '状态: ENABLED启用/DISABLED禁用',
  `education_json`     JSON         DEFAULT NULL COMMENT '教育经历与职称明细JSON',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_specialist_acc` (`els_account`, `specialist_account`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='招标管理-评标专家库表';

-- ----------------------------------------------------------------------------
-- 6. 单标包招标管理 (/srm/bidding/purchase/PurchaseBiddingHeadList - 8大Tab)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `src_tender_head` (
  `id`                   BIGINT        NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)   NOT NULL COMMENT '租户ELS账号',
  `tender_no`            VARCHAR(32)   NOT NULL COMMENT '招标单号(ZB+YYYYMMDD+4位流水)',
  `short_title`          VARCHAR(100)  DEFAULT NULL COMMENT '单据简称(如单标分标)',
  `project_name`         VARCHAR(200)  DEFAULT NULL COMMENT '项目名称(如物流项目招标/工程项目招标)',
  `status`               VARCHAR(32)   NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/TENDERING招标中/OPENED已开标/EVALUATING评标中/AWARDING定标中/AWARDED已定标/FAILED流标/SCRAPPED废标/NEW_ROUND已创建新轮次',
  `doc_template_code`    VARCHAR(32)   DEFAULT 'TC2021050706' COMMENT '单据配置模板编号',
  `eval_template_no`     VARCHAR(32)   DEFAULT NULL COMMENT '引用评标模板编号(BET...)',
  `tender_mode`          VARCHAR(32)   DEFAULT '公开招标' COMMENT '招标方式: 公开招标/邀请招标',
  `eval_method`          VARCHAR(32)   DEFAULT '线下评标' COMMENT '评标方式: 线上评标/线下评标',
  `award_method`         VARCHAR(32)   DEFAULT '综合评标' COMMENT '定标方式',
  `budget_amount`        DECIMAL(18,4) DEFAULT NULL COMMENT '预算金额',
  `deposit_amount`       DECIMAL(18,4) DEFAULT NULL COMMENT '投标保证金',
  `filter_by_admitted`   TINYINT(1)    DEFAULT 0 COMMENT '是否按准入品类过滤供应商',
  `open_warn_minutes`    INT           DEFAULT NULL COMMENT '开标预警提前分钟',
  `saving_amount`        DECIMAL(18,4) DEFAULT NULL COMMENT '节支金额',
  `saving_rate`          DECIMAL(8,4)  DEFAULT NULL COMMENT '节支率',
  `company_code`         VARCHAR(64)   DEFAULT NULL COMMENT '公司代码',
  `purchase_org_code`    VARCHAR(64)   DEFAULT NULL COMMENT '采购组织',
  `buyer_name`           VARCHAR(64)   DEFAULT NULL COMMENT '采购负责人',
  `schedule_json`        JSON          DEFAULT NULL COMMENT '公告6阶段时间轴JSON(报名/购标/答疑/投标/开标/评标)',
  `publish_time`         DATETIME      DEFAULT NULL COMMENT '发布时间',
  `publisher`            VARCHAR(64)   DEFAULT NULL COMMENT '发布人',
  `created_by`           VARCHAR(64)   DEFAULT NULL,
  `created_date`         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`     VARCHAR(64)   DEFAULT NULL,
  `last_modified_date`   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_zb_no` (`els_account`, `tender_no`),
  KEY `idx_zb_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='招标管理-单标包招标主表';

-- ----------------------------------------------------------------------------
-- 7. 寻源横切管控三件套: 资质审查 / 澄清(CN) / 答疑(MN) (多态关联)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `src_clarification` (
  `id`                   BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `clarification_no`     VARCHAR(32)  NOT NULL COMMENT '澄清单号(CN+YYYYMMDD+4位流水)',
  `business_type`        VARCHAR(32)  NOT NULL COMMENT '业务类型: 询价/竞价/招标',
  `business_no`          VARCHAR(64)  NOT NULL COMMENT '业务单号(PE/EB/ZB)',
  `business_id`          BIGINT       NOT NULL COMMENT '业务单据64位雪花ID',
  `business_desc`        VARCHAR(200) DEFAULT NULL COMMENT '业务描述',
  `matter_title`         VARCHAR(200) NOT NULL COMMENT '事项标题(如招标变更/澄清招标文件)',
  `matter_content_html`  MEDIUMTEXT   NOT NULL COMMENT '澄清事项富文本内容',
  `publish_status`       VARCHAR(32)  NOT NULL DEFAULT 'UNPUBLISHED' COMMENT '发布状态: UNPUBLISHED未发布/PUBLISHED已发布',
  `remark`               VARCHAR(500) DEFAULT NULL COMMENT '备注',
  `created_by`           VARCHAR(64)  DEFAULT NULL,
  `created_date`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_src_cn_no` (`els_account`, `clarification_no`),
  KEY `idx_clar_biz` (`business_type`, `business_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='寻源协同-澄清主表(采购方发起)';

CREATE TABLE IF NOT EXISTS `src_mentoring_head` (
  `id`                   BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)  NOT NULL COMMENT '采购方ELS账号',
  `mentoring_no`         VARCHAR(32)  NOT NULL COMMENT '答疑单号(MN+YYYYMMDD+4位流水)',
  `business_type`        VARCHAR(32)  NOT NULL COMMENT '业务类型: 询价/竞价/招标',
  `business_no`          VARCHAR(64)  NOT NULL COMMENT '业务单号(如ZB202304250001)',
  `business_id`          BIGINT       NOT NULL COMMENT '业务单据64位雪花ID',
  `business_desc`        VARCHAR(200) DEFAULT NULL COMMENT '业务描述(如单标分标)',
  `supplier_els`         VARCHAR(32)  NOT NULL COMMENT '提问供应商ELS账号',
  `supplier_name`        VARCHAR(200) DEFAULT NULL COMMENT '供应商名称',
  `title`                VARCHAR(200) NOT NULL COMMENT '提问标题',
  `question_content`     TEXT         NOT NULL COMMENT '疑问内容',
  `reply_target`         VARCHAR(32)  DEFAULT '提问者' COMMENT '答疑对象范围: 提问者/全部供应商',
  `read_status`          VARCHAR(16)  NOT NULL DEFAULT 'UNREAD' COMMENT '查看状态: UNREAD未读/READ已读',
  `contact_account`      VARCHAR(64)  DEFAULT NULL COMMENT '供应商联系人子账号',
  `contact_name`         VARCHAR(100) DEFAULT NULL COMMENT '联系人姓名',
  `contact_phone`        VARCHAR(32)  DEFAULT NULL COMMENT '联系电话',
  `contact_email`        VARCHAR(128) DEFAULT NULL COMMENT '电子邮箱',
  `receive_time`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '接收时间',
  `is_deleted`           TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mn_no` (`els_account`, `mentoring_no`),
  KEY `idx_mn_biz` (`business_type`, `business_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='寻源协同-答疑主表(供应商发起提问)';

CREATE TABLE IF NOT EXISTS `src_mentoring_reply` (
  `id`                   BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `mentoring_id`         BIGINT       NOT NULL COMMENT '关联src_mentoring_head.id',
  `mentoring_no`         VARCHAR(32)  NOT NULL COMMENT '冗余答疑单号',
  `answer_content`       TEXT         NOT NULL COMMENT '疑问答案',
  `reply_status`         VARCHAR(32)  NOT NULL DEFAULT 'UNPUBLISHED' COMMENT '答疑状态: UNPUBLISHED未发布/PUBLISHED已发布',
  `remark`               VARCHAR(500) DEFAULT NULL,
  `created_by`           VARCHAR(64)  DEFAULT NULL,
  `created_date`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_mn_reply_mid` (`mentoring_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='寻源协同-答疑回复明细表';
