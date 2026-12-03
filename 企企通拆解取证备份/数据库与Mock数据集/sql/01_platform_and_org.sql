-- ============================================================================
-- 企企通SRM (Q3) 数据库DDL - 01 平台租户、组织配置、工作台、公共服务与文件知识
-- 方言: MySQL 8.0+ | 字符集: utf8mb4 | 引擎: InnoDB
-- 依据: 实录视频《20230612_企企通.mp4》还原（含多租户els_account与64位雪花ID）
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `qqt_srm_q3` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `qqt_srm_q3`;

-- ----------------------------------------------------------------------------
-- 1. 租户与企业主体表 (与视频00:42报错堆栈 company 表字段命名对齐)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_company` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(64位雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '企企通全局ELS企业账号(如31015758)',
  `code`               VARCHAR(64)  NOT NULL COMMENT '企业编码',
  `name`               VARCHAR(200) NOT NULL COMMENT '企业名称(唯一)',
  `short_name`         VARCHAR(100) DEFAULT NULL COMMENT '企业简称(如Q3演示)',
  `tenant_role`        VARCHAR(32)  NOT NULL DEFAULT 'PURCHASER' COMMENT '角色类型: PURCHASER/SUPPLIER/BOTH',
  `homepage_configured` TINYINT(1)  NOT NULL DEFAULT 0 COMMENT '是否已配置企业主页',
  `created_by`         VARCHAR(64)  DEFAULT NULL COMMENT '创建人',
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL COMMENT '修改人',
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '修改时间',
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '逻辑删除: 0否 1是',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_company_els_account` (`els_account`),
  UNIQUE KEY `uk_company_name_unique` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='企业租户主表';

-- ----------------------------------------------------------------------------
-- 2. 系统子账号与个人设置表
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_user_account` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '所属企业ELS账号',
  `sub_account`        VARCHAR(64)  NOT NULL COMMENT '个人子账号(如guchengjun/chenyaping/1001)',
  `user_name`          VARCHAR(100) NOT NULL COMMENT '用户显示名(如chenyaping_陈雅萍)',
  `avatar_url`         VARCHAR(500) DEFAULT NULL COMMENT '头像URL',
  `gender`             VARCHAR(16)  DEFAULT NULL COMMENT '性别: MALE/FEMALE',
  `birth_date`         DATE         DEFAULT NULL COMMENT '出生日期',
  `address`            VARCHAR(255) DEFAULT NULL COMMENT '地址',
  `postal_code`        VARCHAR(32)  DEFAULT NULL COMMENT '邮编',
  `mobile`             VARCHAR(32)  DEFAULT NULL COMMENT '手机号',
  `email`              VARCHAR(128) DEFAULT NULL COMMENT '电子邮箱',
  `ui_theme_json`      JSON         DEFAULT NULL COMMENT '主题风格配置JSON(菜单明暗/主题色/导航模式/多页签/色弱模式)',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_els_sub_account` (`els_account`, `sub_account`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='企业子账号与个人设置表';

-- ----------------------------------------------------------------------------
-- 3. SAP式多维组织配置表 (/srm/org/PurchaseOrganizationInfoList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `srm_org_unit` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `org_code`           VARCHAR(64)  NOT NULL COMMENT '组织编码(如G01/C01/D01/K01)',
  `org_name`           VARCHAR(200) NOT NULL COMMENT '组织名称(如深圳企企通科技有限公司)',
  `org_short_name`     VARCHAR(100) DEFAULT NULL COMMENT '组织简称',
  `org_type`           VARCHAR(32)  NOT NULL COMMENT '组织类型: COMPANY公司/FACTORY工厂/STORAGE_LOCATION库存地点/PURCHASE_ORG采购组织/PURCHASE_GROUP采购组/DEPARTMENT部门',
  `parent_org_code`    VARCHAR(64)  DEFAULT NULL COMMENT '上级组织编码',
  `currency`           VARCHAR(32)  DEFAULT '人民币' COMMENT '本位币(公司级)',
  `erp_code`           VARCHAR(64)  DEFAULT NULL COMMENT 'ERP映射编码',
  `synced_to_mall`     TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否已推送到商城',
  `status`             VARCHAR(16)  NOT NULL DEFAULT 'ENABLED' COMMENT '状态: ENABLED启用/DISABLED禁用',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_org_tenant_type_code` (`els_account`, `org_type`, `org_code`),
  KEY `idx_org_parent` (`els_account`, `parent_org_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='组织配置表(公司/工厂/库存地点/采购组织/采购组/部门)';

-- ----------------------------------------------------------------------------
-- 4. 平台公告表 (/user/noticeDetail & /user/noticeDetailTemplate)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_platform_notice` (
  `id`                 BIGINT       NOT NULL COMMENT '公告ID(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '发布企业ELS账号',
  `notice_tag`         VARCHAR(16)  DEFAULT '常' COMMENT '角标标识(如 常)',
  `notice_title`       VARCHAR(255) NOT NULL COMMENT '公告标题',
  `business_type`      VARCHAR(32)  DEFAULT NULL COMMENT '关联业务类型(空=平台资讯, enquiry=公开询价, bidding=招标公告)',
  `business_id`        BIGINT       DEFAULT NULL COMMENT '关联业务单据雪花ID',
  `template_version`   INT          DEFAULT 1 COMMENT '模板版本',
  `content_html`       MEDIUMTEXT   COMMENT '公告富文本正文',
  `publish_time`       DATETIME     NOT NULL COMMENT '发布时间',
  `created_by`         VARCHAR(64)  DEFAULT NULL COMMENT '创建者',
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_notice_publish` (`publish_time`),
  KEY `idx_notice_biz` (`business_type`, `business_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='平台公告与公开寻源公告表';

-- ----------------------------------------------------------------------------
-- 5. 工单管理主表与沟通记录表 (/srm/workorder/WorkOrderList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `pub_work_order` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `work_order_no`      VARCHAR(32)  NOT NULL COMMENT '工单单号(WO+YYYYMMDD+6位流水)',
  `work_order_type`    VARCHAR(32)  DEFAULT NULL COMMENT '工单类型(如 缺陷/咨询/需求)',
  `module_name`        VARCHAR(64)  DEFAULT NULL COMMENT '所属模块(如 订单协同)',
  `title`              VARCHAR(200) NOT NULL COMMENT '工单标题',
  `content`            TEXT         COMMENT '工单内容描述',
  `submitter_els`      VARCHAR(32)  DEFAULT NULL COMMENT '提交方ELS账号',
  `submitter_name`     VARCHAR(64)  DEFAULT NULL COMMENT '提交人',
  `handler_name`       VARCHAR(64)  DEFAULT NULL COMMENT '当前处理人',
  `priority`           VARCHAR(16)  DEFAULT '一般' COMMENT '严重程度/优先级',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/CONFIRMING确认中/PROCESSING处理中/PENDING_VERIFY待验证/CLOSED已关闭',
  `solution`           TEXT         COMMENT '解决方案',
  `rating_json`        JSON         DEFAULT NULL COMMENT '满意度3维评分JSON',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_work_order_no` (`els_account`, `work_order_no`),
  KEY `idx_wo_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='公共服务-工单管理表';

CREATE TABLE IF NOT EXISTS `pub_work_order_log` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `work_order_id`      BIGINT       NOT NULL COMMENT '关联工单ID',
  `sender_account`     VARCHAR(64)  NOT NULL COMMENT '发言账号',
  `sender_name`        VARCHAR(100) NOT NULL COMMENT '发言人显示名',
  `message_text`       TEXT         NOT NULL COMMENT '气泡沟通内容',
  `sent_time`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发送时间',
  PRIMARY KEY (`id`),
  KEY `idx_wo_log_oid` (`work_order_id`, `sent_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='工单沟通记录表';

-- ----------------------------------------------------------------------------
-- 6. 投诉与建议表 (/srm/advice/AdviceList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `pub_advice` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `advice_no`          VARCHAR(32)  NOT NULL COMMENT '投诉建议单号',
  `company_name`       VARCHAR(200) DEFAULT NULL COMMENT '公司名称',
  `title`              VARCHAR(200) NOT NULL COMMENT '标题',
  `content`            TEXT         COMMENT '详细内容',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '状态: NEW新建/PROCESSING处理中/CLOSED已关闭',
  `reply_content`      TEXT         COMMENT '处理回复',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_advice_status` (`els_account`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='公共服务-投诉与建议表';

-- ----------------------------------------------------------------------------
-- 7. 站内消息与IM群聊记录表 (/srm/notice/ImChatGroupList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_message_notice` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '接收方ELS账号',
  `receiver_sub`       VARCHAR(64)  DEFAULT NULL COMMENT '接收方子账号',
  `business_type`      VARCHAR(64)  DEFAULT NULL COMMENT '业务类型',
  `business_no`        VARCHAR(64)  DEFAULT NULL COMMENT '关联业务单号',
  `title`              VARCHAR(255) NOT NULL COMMENT '消息标题',
  `content`            TEXT         COMMENT '消息正文',
  `read_status`        VARCHAR(16)  NOT NULL DEFAULT 'UNREAD' COMMENT '阅读状态: UNREAD未读/READ已读',
  `read_time`          DATETIME     DEFAULT NULL COMMENT '阅读时间',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_msg_read` (`els_account`, `receiver_sub`, `read_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='系统管理-站内消息管理表';

CREATE TABLE IF NOT EXISTS `sys_im_chat_group` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `group_name`         VARCHAR(200) NOT NULL COMMENT '群组名称',
  `doc_type`           VARCHAR(64)  DEFAULT NULL COMMENT 'IM群聊单据类型(如 询价/招标/订单/对账)',
  `business_no`        VARCHAR(64)  DEFAULT NULL COMMENT '关联业务单号',
  `group_status`       VARCHAR(32)  DEFAULT 'ACTIVE' COMMENT '群组状态',
  `last_message`       VARCHAR(500) DEFAULT NULL COMMENT '最新消息摘要',
  `last_message_time`  DATETIME     DEFAULT NULL COMMENT '最新消息时间',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_im_biz` (`els_account`, `doc_type`, `business_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='系统管理-IM消息记录群组表';

-- ----------------------------------------------------------------------------
-- 8. 全局附件中心与物料文档管理表 (/sys/accessory/PurchaseAttachment & PurchaseAttachmentList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `sys_attachment` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `business_type`      VARCHAR(64)  NOT NULL COMMENT '业务类型(供应商准入/询价管理/物料主数据/资质审查/简式合同管理等)',
  `business_id`        BIGINT       DEFAULT NULL COMMENT '关联业务单据雪花ID',
  `source_doc_no`      VARCHAR(64)  DEFAULT NULL COMMENT '来源单号(如AMSM.../PE.../WL0530/CN...)',
  `file_type`          VARCHAR(32)  DEFAULT '其他' COMMENT '文件类型',
  `file_name`          VARCHAR(255) NOT NULL COMMENT '文件名称',
  `file_path`          VARCHAR(500) NOT NULL COMMENT '对象存储路径(如/files/31015758/...)',
  `file_size_bytes`    BIGINT       NOT NULL DEFAULT 0 COMMENT '文件大小(字节)',
  `uploader_els`       VARCHAR(32)  NOT NULL COMMENT '上传方ELS账号',
  `uploader_sub`       VARCHAR(64)  DEFAULT NULL COMMENT '上传方子账号',
  `is_sent`            TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '发送状态: 0否 1是',
  `is_received`        TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '查收状态: 0否 1是',
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '上传/创建时间',
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_att_biz` (`els_account`, `business_type`, `source_doc_no`),
  KEY `idx_att_biz_id` (`business_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='文件管理-全局多态附件中心表';

CREATE TABLE IF NOT EXISTS `srm_material_document` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `attachment_id`      BIGINT       DEFAULT NULL COMMENT '关联sys_attachment.id',
  `material_code`      VARCHAR(64)  NOT NULL COMMENT '物料编码(如WL0530/D1210)',
  `material_name`      VARCHAR(200) DEFAULT NULL COMMENT '物料名称',
  `doc_version`        VARCHAR(32)  DEFAULT NULL COMMENT '版本号(如v1.0/3/v0516)',
  `source_type`        VARCHAR(32)  DEFAULT '系统上传' COMMENT '来源类型',
  `effective_date`     DATE         DEFAULT NULL COMMENT '生效日期',
  `expiry_date`        DATE         DEFAULT NULL COMMENT '失效日期',
  `file_name`          VARCHAR(255) NOT NULL COMMENT '文件名称',
  `file_size_bytes`    BIGINT       DEFAULT 0 COMMENT '文件大小(B)',
  `uploader_sub`       VARCHAR(64)  DEFAULT NULL COMMENT '上传子账号',
  `upload_time`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '上传时间',
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_mat_doc_code` (`els_account`, `material_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='文件管理-物料文档版本管理表';

-- ----------------------------------------------------------------------------
-- 9. 知识共享-问卷管理与参与答卷表 (/srm/survey/purchase/PurchaseSurveyHeadList)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `srm_survey_head` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `els_account`        VARCHAR(32)  NOT NULL COMMENT '租户ELS账号',
  `survey_no`          VARCHAR(32)  NOT NULL COMMENT '问卷单号(SV+YYYYMMDD+4位流水)',
  `survey_name`        VARCHAR(200) NOT NULL COMMENT '问卷名称',
  `survey_desc`        VARCHAR(500) DEFAULT NULL COMMENT '问卷描述',
  `survey_type`        VARCHAR(32)  DEFAULT '调查' COMMENT '问卷类型: 调查/统计',
  `survey_scope`       VARCHAR(32)  DEFAULT '内部' COMMENT '问卷范围: 内部/公开',
  `survey_version`     INT          NOT NULL DEFAULT 1 COMMENT '问卷版本',
  `start_date`         DATE         DEFAULT NULL COMMENT '开始日期',
  `end_date`           DATE         DEFAULT NULL COMMENT '结束日期',
  `status`             VARCHAR(32)  NOT NULL DEFAULT 'NEW' COMMENT '问卷状态: NEW新建/PUBLISHED已发布/ENDED已结束',
  `company_code`       VARCHAR(64)  DEFAULT NULL COMMENT '公司代码',
  `purchase_org_code`  VARCHAR(64)  DEFAULT NULL COMMENT '采购组织',
  `purchase_group_code` VARCHAR(64) DEFAULT NULL COMMENT '采购组',
  `owner_name`         VARCHAR(64)  DEFAULT NULL COMMENT '负责人',
  `schema_json`        JSON         DEFAULT NULL COMMENT '问卷设计器题目JSON',
  `created_by`         VARCHAR(64)  DEFAULT NULL,
  `created_date`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_modified_by`   VARCHAR(64)  DEFAULT NULL,
  `last_modified_date` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_deleted`         TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_survey_no` (`els_account`, `survey_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='知识共享-问卷管理主表';

CREATE TABLE IF NOT EXISTS `srm_survey_respondent` (
  `id`                 BIGINT       NOT NULL COMMENT '主键(雪花ID)',
  `survey_id`          BIGINT       NOT NULL COMMENT '关联问卷ID',
  `respondent_els`     VARCHAR(32)  NOT NULL COMMENT '答卷企业账号',
  `respondent_sub`     VARCHAR(64)  NOT NULL COMMENT '答卷子账号',
  `respondent_name`    VARCHAR(100) DEFAULT NULL COMMENT '答卷人名字',
  `is_assigned`        TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '是否分配问卷: 0否 1是',
  `submit_status`      VARCHAR(32)  NOT NULL DEFAULT 'UNSUBMITTED' COMMENT '答卷状态: UNSUBMITTED未提交/SUBMITTED已提交',
  `submit_ip`          VARCHAR(64)  DEFAULT NULL COMMENT '答卷人IP(如175.0.117.218)',
  `submit_date`        DATE         DEFAULT NULL COMMENT '答卷日期',
  `answer_json`        JSON         DEFAULT NULL COMMENT '答卷内容JSON',
  PRIMARY KEY (`id`),
  KEY `idx_survey_resp` (`survey_id`, `respondent_els`, `respondent_sub`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='问卷调查对象与答卷结果表';
