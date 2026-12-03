-- ============================================================================
-- 企企通SRM (Q3) 数据库DDL - 04 合同管理、订单协同与物流协同
-- 方言: MySQL 8.0+ | 字符集: utf8mb4 | 引擎: InnoDB
-- 涵盖: 采购简式合同(头/行)、采购订单(头/行/BOM/费用/变更记录)、交货计划、
--       订单送货通知(TZ)、发货/到货/收货(DN)、退货(TH)、物料凭证(VN)、收货地址
-- ============================================================================

USE `qqt_srm_q3`;

-- ----------------------------------------------------------------------------
-- 1. 采购简式合同管理 (/srm/contract/purchase/PurchaseContractHeadListSimple)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `ct_simple_contract_head` (
  `id`                    BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`           VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `contract_no`           VARCHAR(32)    NOT NULL COMMENT '合同单号(CN+YYYYMMDD+4位流水)',
  `contract_name`         VARCHAR(200)   NOT NULL COMMENT '合同名称',
  `contract_desc`         VARCHAR(500)   DEFAULT NULL COMMENT '合同描述',
  `contract_type`         VARCHAR(32)    NOT NULL DEFAULT '简式合同' COMMENT '合同类型',
  `is_supplement`         TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '是否补充协议: 0否 1是',
  `contract_version`      INT            NOT NULL DEFAULT 1 COMMENT '合同版本',
  `status`                VARCHAR(32)    NOT NULL DEFAULT 'NEW' COMMENT '合同状态: NEW新建/PENDING_SUPPLIER待供应商确认/SUPPLIER_CONFIRMED供应商已确认/SUPPLIER_RETURNED供应商退回/CHANGE_UNPUBLISHED变更未发布/ARCHIVED已归档/VOID已作废',
  `approval_status`       VARCHAR(32)    DEFAULT '未审批' COMMENT '审批状态',
  `supplier_els`          VARCHAR(32)    DEFAULT NULL COMMENT '供应商ELS账号',
  `supplier_name`         VARCHAR(200)   DEFAULT NULL COMMENT '供应商名称',
  `company_code`          VARCHAR(64)    DEFAULT NULL COMMENT '公司代码',
  `purchase_org_code`     VARCHAR(64)    DEFAULT NULL COMMENT '采购组织',
  `purchase_group_code`   VARCHAR(64)    DEFAULT NULL COMMENT '采购组',
  `is_e_sign`             TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '是否电子签章(详情页标红必填)',
  `sign_place`            VARCHAR(200)   DEFAULT NULL COMMENT '签订地点',
  `sign_date`             DATE           DEFAULT NULL COMMENT '签订日期',
  `effective_date`        DATE           DEFAULT NULL COMMENT '生效日期',
  `expiry_date`           DATE           DEFAULT NULL COMMENT '失效日期',
  `currency`              VARCHAR(32)    DEFAULT '人民币' COMMENT '币别',
  `contract_total_amount` DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '合同总金额',
  `buyer_remark`          VARCHAR(500)   DEFAULT NULL COMMENT '需方备注',
  `supplier_remark`       VARCHAR(500)   DEFAULT NULL COMMENT '供方备注',
  `created_by`            VARCHAR(64)    DEFAULT NULL,
  `created_date`          DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`      VARCHAR(64)    DEFAULT NULL,
  `last_modified_date`    DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`            TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ct_no` (`els_account`, `contract_no`),
  KEY `idx_ct_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同管理-采购简式合同主表';

CREATE TABLE IF NOT EXISTS `ct_simple_contract_item` (
  `id`                 BIGINT         NOT NULL,
  `contract_id`        BIGINT         NOT NULL COMMENT '关联ct_simple_contract_head.id',
  `item_no`            VARCHAR(64)    DEFAULT NULL COMMENT '项目编号',
  `item_name`          VARCHAR(200)   DEFAULT NULL COMMENT '项目名称',
  `item_type`          VARCHAR(64)    DEFAULT NULL COMMENT '项目类型',
  `item_version`       INT            DEFAULT 1 COMMENT '项目版本',
  `is_void`            TINYINT(1)     DEFAULT 0 COMMENT '作废标识',
  `source_type`        VARCHAR(32)    DEFAULT '手动创建' COMMENT '来源类型',
  PRIMARY KEY (`id`),
  KEY `idx_ct_item_cid` (`contract_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同管理-采购合同明细表';

-- ----------------------------------------------------------------------------
-- 2. 采购订单主表、订单行(含三轨送货安排)、BOM、附加费用、变更记录
-- 路由: /srm/order/purchase/PurchaseOrderItemList
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `po_head` (
  `id`                       BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`              VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `po_no`                    VARCHAR(32)    NOT NULL COMMENT '订单号(PO+YYYYMMDD+4位流水)',
  `po_version`               INT            NOT NULL DEFAULT 1 COMMENT '订单版本(如1/3)',
  `po_type`                  VARCHAR(32)    NOT NULL DEFAULT '标准订单' COMMENT '订单类型(必填)',
  `po_desc`                  VARCHAR(255)   DEFAULT NULL COMMENT '订单描述',
  `po_date`                  DATE           DEFAULT NULL COMMENT '订单日期',
  `supplier_els`             VARCHAR(32)    NOT NULL COMMENT '对方ELS账号(必填)',
  `supplier_name`            VARCHAR(200)   DEFAULT NULL COMMENT '供应商名称',
  `supplier_company_code`    VARCHAR(64)    DEFAULT NULL COMMENT '供应商公司代码',
  `order_status`             VARCHAR(32)    NOT NULL DEFAULT 'NEW' COMMENT '订单状态: NEW新建/PENDING_SUPPLIER待供应商确认/PENDING_BUYER待采购确认/SUPPLIER_REJECTED供应商已拒绝/CONFIRMED已确认/CHANGING变更中/CANCELLED已取消',
  `publish_status`           VARCHAR(32)    NOT NULL DEFAULT 'UNPUBLISHED' COMMENT '发送/发布状态: UNPUBLISHED未发布/PUBLISHED已发布/CHANGE_UNPUBLISHED变更未发布/CHANGE_PUBLISHED变更已发布',
  `delivery_status`          VARCHAR(32)    NOT NULL DEFAULT 'UNDELIVERED' COMMENT '交货状态: UNDELIVERED未交货/PARTIAL_RECEIVED部分收货/FULL_RECEIVED全部收货',
  `approval_status`          VARCHAR(32)    DEFAULT '无需审批' COMMENT '审批状态',
  `need_approval`            TINYINT(1)     DEFAULT 0 COMMENT '是否需要审批',
  `auto_send_after_approval` TINYINT(1)     DEFAULT 1 COMMENT '审批后是否自动发送',
  `is_urgent`                TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '紧急订单(必填)',
  `is_frozen`                TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '冻结标识',
  `company_code`             VARCHAR(64)    NOT NULL COMMENT '公司代码(必填,如G01)',
  `purchase_org_code`        VARCHAR(64)    NOT NULL COMMENT '采购组织(必填,如C01)',
  `purchase_group_code`      VARCHAR(64)    DEFAULT NULL COMMENT '采购组',
  `payment_terms`            VARCHAR(100)   NOT NULL COMMENT '付款条件(必填,如30 DAYS AMS)',
  `payment_method`           VARCHAR(64)    NOT NULL COMMENT '付款方式(必填,如现金/银行)',
  `currency`                 VARCHAR(32)    NOT NULL DEFAULT '人民币' COMMENT '币别(必填)',
  `base_currency`            VARCHAR(32)    DEFAULT '人民币' COMMENT '本位币',
  `exchange_rate`            DECIMAL(18,6)  DEFAULT 1.000000 COMMENT '汇率',
  `total_amount_gross`       DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '含税总金额(如17600.0000)',
  `total_amount_net`         DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '未税总金额(如16331.2999)',
  `contract_no`              VARCHAR(32)    DEFAULT NULL COMMENT '关联合同单号(CN...)',
  `contract_name`            VARCHAR(200)   DEFAULT NULL COMMENT '关联合同名称',
  `delivery_address`         VARCHAR(500)   DEFAULT NULL COMMENT '交货地址',
  `receiver_contact`         VARCHAR(64)    DEFAULT NULL COMMENT '收货联系人',
  `receiver_phone`           VARCHAR(32)    DEFAULT NULL COMMENT '收货联系电话',
  `buyer_owner`              VARCHAR(64)    NOT NULL COMMENT '采购负责人(必填,如chenyaping_陈雅萍)',
  `supplier_owner`           VARCHAR(64)    DEFAULT NULL COMMENT '供方负责人',
  `buyer_remark`             VARCHAR(500)   DEFAULT NULL COMMENT '需方备注',
  `supplier_remark`          VARCHAR(500)   DEFAULT NULL COMMENT '供方备注',
  `source_type`              VARCHAR(32)    DEFAULT 'SRM手工新建' COMMENT '来源类型: SRM手工新建/采购申请/寻源/ERP同步',
  `erp_po_no`                VARCHAR(64)    DEFAULT NULL COMMENT 'ERP采购订单号',
  `created_by`               VARCHAR(64)    DEFAULT NULL,
  `created_date`             DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`         VARCHAR(64)    DEFAULT NULL,
  `last_modified_date`       DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`               TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_po_no` (`els_account`, `po_no`),
  KEY `idx_po_sup_status` (`els_account`, `supplier_els`, `order_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单协同-采购订单主表';

CREATE TABLE IF NOT EXISTS `po_item` (
  `id`                    BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `po_head_id`            BIGINT         NOT NULL COMMENT '关联po_head.id',
  `po_no`                 VARCHAR(32)    NOT NULL COMMENT '冗余订单号',
  `line_no`               INT            NOT NULL COMMENT '订单行号',
  `line_status`           VARCHAR(32)    NOT NULL DEFAULT 'CONFIRMED' COMMENT '订单行状态',
  `source_type`           VARCHAR(32)    DEFAULT 'SRM手工新建' COMMENT '来源类型',
  `source_doc_no`         VARCHAR(64)    DEFAULT NULL COMMENT '来源单号(如PR20230529...)',
  `delivery_arrangement`  VARCHAR(32)    NOT NULL DEFAULT '送货通知' COMMENT '【关键三轨路由】送货安排: 送货通知/交货计划/订单行',
  `progress_check_enabled` TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '进度检查可用: 0否 1是',
  `factory_code`          VARCHAR(64)    DEFAULT NULL COMMENT '工厂(浅粉高亮列,如D01)',
  `storage_location`      VARCHAR(64)    DEFAULT NULL COMMENT '库存地点(浅粉高亮列,如CK_CYP/K01)',
  `material_code`         VARCHAR(64)    NOT NULL COMMENT '物料编码',
  `material_desc`         VARCHAR(255)   DEFAULT NULL COMMENT '物料描述',
  `order_qty`             DECIMAL(18,4)  NOT NULL COMMENT '订单数量',
  `received_qty`          DECIMAL(18,4)  NOT NULL DEFAULT 0.0000 COMMENT '已收货数量',
  `unit`                  VARCHAR(32)    DEFAULT '个' COMMENT '单位',
  `tax_code`              VARCHAR(32)    DEFAULT NULL COMMENT '税码(浅粉高亮列)',
  `tax_rate`              DECIMAL(6,4)   DEFAULT 0.1300 COMMENT '税率',
  `unit_price_net`        DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '未税单价',
  `unit_price_gross`      DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '含税单价',
  `line_amount_net`       DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '行未税金额',
  `line_amount_gross`     DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '行含税金额',
  `delivery_date`         DATE           DEFAULT NULL COMMENT '要求交货日期',
  `is_closed`             TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '关闭标识',
  `is_frozen`             TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '冻结标识',
  `is_deleted`            TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_po_line` (`po_head_id`, `line_no`),
  KEY `idx_po_item_route` (`delivery_arrangement`, `line_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单协同-采购订单明细行表(含三轨履约路由)';

CREATE TABLE IF NOT EXISTS `po_change_log` (
  `id`              BIGINT       NOT NULL,
  `po_head_id`      BIGINT       NOT NULL COMMENT '关联po_head.id',
  `po_no`           VARCHAR(32)  NOT NULL,
  `line_no`         INT          DEFAULT NULL COMMENT '订单行号',
  `change_field`    VARCHAR(64)  NOT NULL COMMENT '变更项',
  `change_type`     VARCHAR(32)  DEFAULT NULL COMMENT '变更类型',
  `before_value`    VARCHAR(500) DEFAULT NULL COMMENT '修改前',
  `after_value`     VARCHAR(500) DEFAULT NULL COMMENT '修改后',
  `material_code`   VARCHAR(64)  DEFAULT NULL COMMENT '物料编码',
  `material_desc`   VARCHAR(255) DEFAULT NULL COMMENT '物料描述',
  `change_time`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '变更时间',
  PRIMARY KEY (`id`),
  KEY `idx_po_chg_hid` (`po_head_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单协同-采购订单变更记录表';

-- ----------------------------------------------------------------------------
-- 3. 交货计划 (/srm/order/purchase/PurchaseOrderDeliveryPlan...)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `po_delivery_plan` (
  `id`                 BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `po_head_id`         BIGINT         NOT NULL COMMENT '关联po_head.id',
  `po_item_id`         BIGINT         NOT NULL COMMENT '关联po_item.id',
  `po_no`              VARCHAR(32)    NOT NULL COMMENT '订单号',
  `po_line_no`         INT            NOT NULL COMMENT '订单行号',
  `plan_line_no`       INT            NOT NULL COMMENT '计划行号',
  `factory_code`       VARCHAR(64)    DEFAULT NULL COMMENT '工厂',
  `storage_location`   VARCHAR(64)    DEFAULT NULL COMMENT '库存地点',
  `material_code`      VARCHAR(64)    NOT NULL COMMENT '物料编码',
  `material_desc`      VARCHAR(255)   DEFAULT NULL COMMENT '物料描述',
  `order_qty`          DECIMAL(18,4)  NOT NULL COMMENT '订单/计划数量',
  `plan_delivery_date` DATE           DEFAULT NULL COMMENT '计划交货日期',
  `confirm_status`     VARCHAR(32)    DEFAULT 'CONFIRMED' COMMENT '确认状态',
  `is_closed`          TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '关闭标识',
  `is_frozen`          TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '冻结标识(未冻结/已冻结)',
  `is_deleted`         TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '删除标识',
  PRIMARY KEY (`id`),
  KEY `idx_dp_po` (`els_account`, `po_no`, `po_line_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单协同-交货计划表';

-- ----------------------------------------------------------------------------
-- 4. 物流协同-订单送货通知 (/srm/delivery/PurchaseDeliveryNoticeByOrderList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `log_delivery_notice` (
  `id`                   BIGINT        NOT NULL COMMENT '主键(雪花ID)',
  `els_account`          VARCHAR(32)   NOT NULL COMMENT '租户ELS账号',
  `notice_no`            VARCHAR(32)   NOT NULL COMMENT '通知单号(TZ+YYYYMMDD+4位流水)',
  `supplier_els`         VARCHAR(32)   NOT NULL COMMENT '供应商ELS账号(点击蓝链穿透供应商详情)',
  `supplier_name`        VARCHAR(200)  DEFAULT NULL COMMENT '供应商名称',
  `buyer_short_name`     VARCHAR(100)  DEFAULT 'Q3演示' COMMENT '采购方名称',
  `status`               VARCHAR(32)   NOT NULL DEFAULT 'NEW' COMMENT '单据状态: NEW新建/PENDING_SUPPLIER待供应商确认/CONFIRMED已确认/SHIPPED已发货/COMPLETED已完成/CLOSED已关闭/VOID已作废',
  `publish_status`       VARCHAR(32)   DEFAULT '已发布' COMMENT '发布状态: 未发布/已发布/变更已发布',
  `delivery_arrangement` VARCHAR(32)   DEFAULT '送货通知' COMMENT '送货安排',
  `factory_code`         VARCHAR(64)   DEFAULT NULL COMMENT '工厂',
  `created_by`           VARCHAR(64)   DEFAULT NULL,
  `created_date`         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`     VARCHAR(64)   DEFAULT NULL,
  `last_modified_date`   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`           TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tz_no` (`els_account`, `notice_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='物流协同-订单送货通知主表';

-- ----------------------------------------------------------------------------
-- 5. 物流协同-发货/到货/收货单 (DN) (到货管理与收货管理共享主表按状态分视图)
-- 路由: PurchaseArrivalHeadList (status=IN_TRANSIT) & PurchaseDeliveryHeadList
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `log_delivery_note` (
  `id`                    BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`           VARCHAR(32)  NOT NULL COMMENT '采购方ELS账号',
  `dn_no`                 VARCHAR(32)  NOT NULL COMMENT '发货单号(DN+YYYYMMDD+4位流水)',
  `source_notice_no`      VARCHAR(32)  DEFAULT NULL COMMENT '关联送货通知单号(TZ...)',
  `supplier_els`          VARCHAR(32)  NOT NULL COMMENT '供应商ELS账号',
  `supplier_erp_code`     VARCHAR(64)  DEFAULT NULL COMMENT '供应商ERP编码',
  `supplier_name`         VARCHAR(200) DEFAULT NULL COMMENT '供应商名称',
  `delivery_mode`         VARCHAR(32)  DEFAULT '物流' COMMENT '配送方式: 自送/物流',
  `ship_date`             DATE         DEFAULT NULL COMMENT '发货时间/日期',
  `plan_arrival_date`     DATE         DEFAULT NULL COMMENT '计划到货日期',
  `actual_arrival_time`   DATETIME     DEFAULT NULL COMMENT '到场确认时间(用于准时交货率计算)',
  `status`                VARCHAR(32)  NOT NULL DEFAULT 'IN_TRANSIT' COMMENT '单据状态: IN_TRANSIT发货在途/ARRIVED已到货/PARTIAL_RECEIVED部分收货/FULL_RECEIVED全部收货/CLOSED已关闭/VOID已作废',
  `created_by`            VARCHAR(64)  DEFAULT NULL,
  `created_date`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`      VARCHAR(64)  DEFAULT NULL,
  `last_modified_date`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`            TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_dn_no` (`els_account`, `dn_no`),
  KEY `idx_dn_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='物流协同-发货/到货/收货单主表(ASN)';

-- ----------------------------------------------------------------------------
-- 6. 物流协同-退货管理 (/srm/delivery/purchase/PurchaseRefundsDeliveryHeadList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `log_return_order` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `return_no`          VARCHAR(32)  NOT NULL COMMENT '退货单号(TH+YYYYMMDD+4位流水)',
  `supplier_els`       VARCHAR(32)  NOT NULL COMMENT '供应商ELS账号',
  `supplier_name`      VARCHAR(200) DEFAULT NULL COMMENT '供应商名称',
  `doc_type`           VARCHAR(32)  DEFAULT '正常退货' COMMENT '单据类型',
  `doc_desc`           VARCHAR(255) DEFAULT NULL COMMENT '单据描述(如季节榴莲退货/iPad退货)',
  `return_mode`        VARCHAR(32)  DEFAULT '自提' COMMENT '退货方式: 自提/物流',
  `return_date`        DATE         DEFAULT NULL COMMENT '退货时间',
  `plan_arrival_date`  DATE         DEFAULT NULL COMMENT '计划到货日期',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '单据状态(10态): NEW新建/PENDING_CONFIRM待确认/CONFIRMED已确认/NO_CONFIRM_NEEDED无需确认/RETURNED已退回/PARTIAL_RETURNED部分退货/FULL_RETURNED全部退货/SHIPPED_OUT已出库/CLOSED已关闭/VOID已作废',
  `source_voucher_no`  VARCHAR(32)  DEFAULT NULL COMMENT '来源收货凭证号(VN...)',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_th_no` (`els_account`, `return_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='物流协同-退货单主表';

-- ----------------------------------------------------------------------------
-- 7. 物流协同-物料凭证管理 (/srm/delivery/voucher/VoucherHeadList)
-- 核心约束: 仅 voucher_status='NORMAL' AND move_type='收货' 允许冲销
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `log_material_voucher` (
  `id`                  BIGINT         NOT NULL COMMENT '主键(雪花ID)',
  `els_account`         VARCHAR(32)    NOT NULL COMMENT '租户ELS账号',
  `voucher_no`          VARCHAR(32)    NOT NULL COMMENT '凭证单号(VN+YYYYMMDD+4位流水)',
  `voucher_line_no`     INT            NOT NULL COMMENT '凭证行号',
  `related_doc_no`      VARCHAR(32)    DEFAULT NULL COMMENT '关联收/退货单号(DN.../TH...)',
  `related_line_no`     INT            DEFAULT NULL COMMENT '关联行号',
  `po_no`               VARCHAR(32)    DEFAULT NULL COMMENT '关联采购订单号(PO...)',
  `po_line_no`          INT            DEFAULT NULL COMMENT '关联订单行号',
  `supplier_els`        VARCHAR(32)    NOT NULL COMMENT '供应商ELS账号',
  `supplier_erp_code`   VARCHAR(64)    DEFAULT NULL COMMENT '供应商ERP编码',
  `supplier_name`       VARCHAR(200)   DEFAULT NULL COMMENT '供应商名称',
  `company_code`        VARCHAR(64)    DEFAULT NULL COMMENT '公司代码',
  `factory_code`        VARCHAR(64)    DEFAULT NULL COMMENT '工厂代码',
  `storage_location`    VARCHAR(64)    DEFAULT NULL COMMENT '库存地点',
  `material_code`       VARCHAR(64)    DEFAULT NULL COMMENT '物料编码',
  `material_desc`       VARCHAR(255)   DEFAULT NULL COMMENT '物料描述',
  `voucher_date`        DATE           NOT NULL COMMENT '凭证日期',
  `voucher_status`      VARCHAR(32)    NOT NULL DEFAULT 'NORMAL' COMMENT '凭证状态: NORMAL正常/FROZEN冻结/INSPECTING质检中',
  `move_type`           VARCHAR(32)    NOT NULL COMMENT '移动类型名称: 收货/冲销收货/退货等',
  `sap_move_code`       VARCHAR(16)    DEFAULT '101' COMMENT 'SAP移动类型码(如101/102/122)',
  `debit_credit_flag`   CHAR(1)        DEFAULT '+' COMMENT '借贷标识: + / -',
  `qty`                 DECIMAL(18,4)  NOT NULL COMMENT '凭证数量',
  `amount_gross`        DECIMAL(18,4)  DEFAULT 0.0000 COMMENT '含税金额(参与库存对账)',
  `reconciled_flag`     TINYINT(1)     NOT NULL DEFAULT 0 COMMENT '对账标识: 0未对账 1已对账',
  `created_by`          VARCHAR(64)    DEFAULT NULL,
  `created_date`        DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `is_deleted`          TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_vn_line` (`els_account`, `voucher_no`, `voucher_line_no`),
  KEY `idx_vn_sup_rec` (`els_account`, `supplier_els`, `reconciled_flag`),
  KEY `idx_vn_status_type` (`els_account`, `voucher_status`, `move_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='物流协同-收退货凭证管理表';

-- ----------------------------------------------------------------------------
-- 8. 物流协同-收货地址管理 (/srm/delivery/purchase/DeliveryOrderAddressList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `log_delivery_address` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `org_type`           VARCHAR(32)  NOT NULL COMMENT '组织类型: 公司/工厂/库存地点/部门',
  `org_name`           VARCHAR(200) NOT NULL COMMENT '组织名称(如3003_广州...)',
  `receive_address`    VARCHAR(500) DEFAULT NULL COMMENT '收货地址',
  `receive_company`    VARCHAR(200) DEFAULT NULL COMMENT '收货公司',
  `receiver_name`      VARCHAR(64)  DEFAULT NULL COMMENT '收货人',
  `receiver_phone`     VARCHAR(32)  DEFAULT NULL COMMENT '收货人联系电话',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_addr_org` (`els_account`, `org_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='物流协同-收货地址管理表';
