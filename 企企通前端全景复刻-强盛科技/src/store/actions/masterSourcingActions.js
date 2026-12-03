// 基础数据、供应商管理、需求池与寻源协同领域动作处理器
import {
  appendAuditLog,
  assertSupplierNotFrozen,
  nextDocNo,
  NOW_STR,
  pushMessage,
  TODAY,
} from '../auditHelpers.js';

function createBpmTaskInternal(draft, { bizType, bizNo, route, theme, currentNode = '供应链采购总监复核', starter }) {
  if (!Array.isArray(draft.bpmTasks)) draft.bpmTasks = [];
  if (draft.bpmTasks.some(t => t.bizNo === bizNo && (t.box === 'todo' || t.box === 'transferred'))) return;
  draft.bpmTasks.unshift({
    id: `BPM-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    box: 'todo',
    bizType: bizType || '业务审批',
    bizNo,
    route: route || 'home',
    theme: theme || `${bizType} ${bizNo} 审批申请`,
    starter,
    currentNode,
    arriveTime: NOW_STR(),
    status: '流转中',
    logs: [
      {
        node: '发起提交',
        actor: starter,
        action: '提交审批',
        opinion: theme || '提交审批流',
        time: NOW_STR(),
      },
    ],
  });
}

function buildNewSupplierEntity(next, form, actor, sourceWay = '采购代注册', forcedEls = null) {
  const newEls = forcedEls || String(31083000 + next.suppliers.length + 1);
  const companyName = String(form.companyName || '').trim();
  const shortName = companyName.slice(0, 4) || '新供方';
  const contactName = String(form.contactName || '管理员').trim();
  const email = String(form.email || `contact@${newEls}.com`).trim();
  const mobile = String(form.mobile || '13800138000').trim();
  const regAddr = form.regAddress || '深圳市宝安区智能制造园区';
  const facAddr = form.factoryAddress || regAddr;

  const newSup = {
    id: `SUP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    elsAccount: newEls,
    name: companyName,
    shortName,
    erpCode: form.stage === '合格供应商' ? `V20260${next.suppliers.length + 10}` : '',
    staffScale: form.staffScale || '100-499人',
    enterpriseNature: form.typeName || '原厂制造商',
    supType: 'B类常规供方',
    stage: form.stage || '潜在供应商',
    extApprovalStatus: '未审批',
    collabMode: form.collabMode || 'SRM协同',
    sourceWay,
    regMobile: mobile,
    nonAIC: form.nonAIC || '否',
    supplierCategory: form.supplierCategory || '3C电子组件',
    level: '待评级',
    perfGrade: '—',
    accountGroup: form.stage === '合格供应商' ? '普通供应商' : '临时供应商',
    frozenModules: [],
    orgFrozenModules: {},
    freezeLogs: [],
    interfaceStatus: '待同步',
    customerSpecified: '否',
    templateName: '标准模板',
    authBrand: '自有品牌',
    templateCode: form.typeCode || 'TC2026011001',
    accessCategories: '',
    templateVersion: form.typeVersion || '1',
    supplierGroup: '新引入组',
    currency: '人民币',
    taxCode: 'J1',
    paymentTerms: '月结30天(30 DAYS AMS)',
    companyCode: 'G01_深圳强盛科技股份有限公司',
    interfaceMsg: `${sourceWay}建档`,
    mallSync: '未推送',
    mallMsg: '—',
    createdBy: actor,
    createdDate: NOW_STR(),
    updatedBy: actor,
    updatedDate: NOW_STR(),
    creditScore: 86,
    legalPerson: contactName,
    legalType: '企业法人(大陆)',
    isMicro: '否',
    oldStockName: '—',
    regNo: `4403002088${newEls.slice(-5)}`,
    regCapital: form.regCapital || '1,000万人民币',
    paidCapital: form.paidCapital || '1,000万人民币',
    regAuthority: '市场监督管理局商事登记处',
    approveDate: TODAY,
    entTags: '新引入备选供方',
    taxId: `91440300MA5NEW${newEls.slice(-4)}`,
    creditCode: `91440300MA5NEW${newEls.slice(-4)}`,
    englishName: `${shortName.toUpperCase()} TECH CO., LTD.`,
    orgNo: `MA5NEW${newEls.slice(-3)}`,
    entRunStatus: '存续（在营、开业、在册）',
    stockType: '非上市民营企业',
    bizEndDate: '2099-12-31 (无固定期限)',
    regionCity: '中国 / 广东省 / 深圳市',
    website: `https://www.${email.split('@')[1] || 'supplier-3c.com'}`,
    landArea: '8,500',
    buildArea: '14,000',
    reconAccount: '2202010100_应付账款-生产性材料',
    regAddress: regAddr,
    factoryAddress: facAddr,
    industry: form.industry || '3C电子配套制造',
    foundDate: TODAY,
    insuredCount: 120,
    stockCode: '—',
    businessScope: form.businessScope || '智能充电及数码配件组件研发制造。',
    contactName,
    contactEmail: email,
    bankName: '招商银行深圳分行',
    bankAccount: `755900${newEls}`,
    extSmtLines: '4条自动化装配线',
    extRohsLab: '第三方SGS/CTI定期送检',
    extMslCap: '标准防潮包装',
    extEsdLevel: '基础ESD防静电管控',
    extMesTrace: '批次条码管理',
    extCmrt: '已签署RoHS 2.0合规声明',
    customProtocols: [],
    radarScores: { cert: 80, cost: 82, event: 90, delivery: 80, tech: 80, service: 82, batch: 80, quality: 80 },
    profileExt: {
      countryCode: 'CN_中国',
      province: '广东省',
      city: '深圳市',
      massProdDate: TODAY,
      siteNature: '长期租赁标准厂房',
      annualOutput: '5,000 万元',
      rdRatio: '10%（工程团队18人）',
      exportRatio: '20%',
      erpSystem: '金蝶云星空 ERP',
      dppmTarget: '≤ 300 DPPM',
      eightDLead: '24小时围堵，72小时对策',
      patents: '实用新型专利 6 项',
      stdLeadDays: '10~14个自然日',
      carrier: '顺丰工业大件 / 跨越速运',
      vmiCap: '可协商安全库存备料',
      products: [{ id: 1, cat: '3C配套组件', model: '标准配套系列', cap: '100万件/月', tech: '常规精密制造', app: '消费电子配件' }],
      topCustomers: [{ id: 1, custName: '华南消费电子客户', years: '2年', mainProd: '配套组件', annualSales: '1,200万元', share: '24%' }],
      financials: [{ year: '2025年度', rev: '4,800 万元', profit: '420 万元', debtRatio: '41.0%', creditLine: '1,500 万元', firm: '中审众环会计师事务所' }],
      equipments: [{ id: 1, eqName: '全自动检测设备', model: 'STD-200', qty: 4, origin: '中国', year: '2024', spec: '标准出厂检测' }],
      introFiles: [{ id: 1, name: `${companyName}_企业简介与资质画册.pdf`, size: '2.10MB', uploader: `1001_${contactName}`, uploadTime: NOW_STR() }],
    },
  };

  if (!Array.isArray(next.supplierAccounts)) next.supplierAccounts = [];
  if (!next.supplierAccounts.some(a => a.supplierEls === newEls && a.subAccount === '1001')) {
    next.supplierAccounts.push({
      id: `SA-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      supplierEls: newEls,
      subAccount: '1001',
      accountCode: `1001_${contactName}`,
      name: contactName,
      isAdmin: '是',
      roleCode: 'SR01',
      roleName: '供应商系统管理员',
      mobile,
      email,
      empNo: `SUP-${newEls.slice(-4)}`,
      validUntil: '2099-12-31',
    });
  }
  return newSup;
}

export function applySupplierChangeToMaster(next, chg, actor) {
  const sup = (next.suppliers || []).find(s => s.elsAccount === chg.supplierEls);
  if (!sup) return;
  const items = Array.isArray(chg.changes) && chg.changes.length
    ? chg.changes
    : [{ fieldKey: chg.fieldKey, fieldLabel: chg.fieldLabel || '', newValue: chg.newValue || '' }];

  for (const item of items) {
    const lbl = String(item.fieldLabel || '');
    const val = String(item.newValue ?? '').trim();
    if (!val && !item.patchObj) continue;
    if (item.patchObj && typeof item.patchObj === 'object') {
      Object.assign(sup, item.patchObj);
      if (item.profileExtPatch && typeof item.profileExtPatch === 'object') {
        sup.profileExt = { ...(sup.profileExt || {}), ...item.profileExtPatch };
      }
      continue;
    }
    if (item.fieldKey && item.fieldKey in sup) {
      sup[item.fieldKey] = val;
    } else if (lbl.includes('银行')) {
      const parts = val.split(/\s+/);
      if (parts.length >= 2) {
        sup.bankName = parts[0];
        sup.bankAccount = parts.slice(1).join('');
      } else {
        sup.bankAccount = val;
      }
      if (Array.isArray(sup.banks) && sup.banks[0]) {
        sup.banks[0].bankName = sup.bankName;
        sup.banks[0].bankAccount = sup.bankAccount;
      }
    } else if (lbl.includes('联系人')) {
      sup.contactName = val.split(/[(\s]/)[0] || val;
    } else if (lbl.includes('地址')) {
      sup.factoryAddress = val;
    } else if (lbl.includes('付款条件')) {
      sup.paymentTerms = val;
    }
  }
  sup.updatedBy = actor;
  sup.updatedDate = NOW_STR();
}

export function handleMasterSourcingAction(next, action, actor) {
  switch (action.type) {
    case 'REPLACE_REGISTER_SUPPLIER': {
      const { form, sourceWay = '采购代注册', forcedEls } = action;
      const dup = next.suppliers.find(
        s => s.name === String(form.companyName || '').trim()
          || (form.mobile && s.regMobile === String(form.mobile).trim() && sourceWay === '采购代注册' && action.checkDuplicate)
      );
      if (dup && action.checkDuplicate) {
        throw new Error(`供应商【${dup.name}】或手机号已在主数据中存在（ELS: ${dup.elsAccount}），请勿重复注册`);
      }
      const newSup = buildNewSupplierEntity(next, form, actor, sourceWay, forcedEls);
      next.suppliers.unshift(newSup);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/supplier/replaceRegister',
        content: `${sourceWay}供应商 ${newSup.name} (ELS: ${newSup.elsAccount})，阶段：${newSup.stage}，已创建1001管理员子账号`,
        docNo: newSup.elsAccount,
        actionType: `${sourceWay}建档`,
      });
      return { state: next, result: newSup };
    }

    case 'COMPLETE_INVITE_REGISTER': {
      const { inviteId, companyName, contactName, mobile, email } = action;
      const inv = (next.inviteRegisters || []).find(i => i.id === inviteId);
      if (!inv) throw new Error('邀请码记录不存在');
      if (inv.status === '已注册') throw new Error('该邀请码已被领取注册');
      const newSup = buildNewSupplierEntity(
        next,
        {
          companyName: companyName || '受邀新注册精密电子有限公司',
          contactName: contactName || '企业管理员',
          mobile: mobile || '13826889901',
          email: email || inv.email,
          stage: '潜在供应商',
          collabMode: 'SRM协同',
          nonAIC: '否',
          typeCode: 'TC2026011001',
          typeName: '原厂制造商',
          typeVersion: '1',
        },
        `1001_${contactName || '管理员'}`,
        '邀请注册'
      );
      next.suppliers.unshift(newSup);
      inv.claimedEls = newSup.elsAccount;
      inv.claimedSub = '1001';
      inv.status = '已注册';
      inv.sent = true;
      inv.updatedBy = 'system';
      inv.updatedDate = NOW_STR();
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/supplier/inviteComplete',
        content: `邀请码 ${inv.inviteCode} 完成供方注册，自动分配 ELS=${newSup.elsAccount} / 子账号 1001 并建档`,
        docNo: newSup.elsAccount,
        actionType: '邀请注册完成',
      });
      return { state: next, result: { invite: inv, supplier: newSup } };
    }

    case 'SAVE_SUPPLIER_FREEZE': {
      const { supplierId, frozenModules = [], orgScope = 'ALL', reason = '' } = action;
      const sup = (next.suppliers || []).find(s => s.id === supplierId || s.elsAccount === supplierId);
      if (!sup) throw new Error('未找到目标供应商');
      sup.frozenModules = [...frozenModules];
      sup.orgFrozenModules = { ...(sup.orgFrozenModules || {}), [orgScope]: [...frozenModules] };
      if (!Array.isArray(sup.freezeLogs)) sup.freezeLogs = [];
      const logEntry = {
        action: frozenModules.length ? `冻结(${frozenModules.length}项)` : '全部解冻',
        detail: `管控范围：${orgScope === 'ALL' ? '全局采购组织' : orgScope}；模块：${frozenModules.length ? frozenModules.join('、') : '全部正常'}；原因：${reason || '常规管控'}`,
        actor,
        time: NOW_STR(),
      };
      sup.freezeLogs.unshift(logEntry);
      if (Array.isArray(sup.orgAllocs)) {
        sup.orgAllocs = sup.orgAllocs.map(org => {
          if (orgScope === 'ALL' || org.purOrgCode === orgScope) {
            return {
              ...org,
              orgFreeze: frozenModules.length === 0 ? '正常' : frozenModules.length >= 6 ? '全部冻结' : '部分冻结',
            };
          }
          return org;
        });
      }
      sup.updatedBy = actor;
      sup.updatedDate = NOW_STR();
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/supplier/freeze',
        content: `供应商 ${sup.name}(${sup.elsAccount}) ${logEntry.detail}`,
        docNo: sup.elsAccount,
        actionType: logEntry.action,
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: sup.elsAccount,
        title: `【业务权限变更】${sup.name} ${logEntry.action}`,
        content: logEntry.detail,
        bizType: '供应商管控',
        actionType: logEntry.action,
        route: 'supProfile',
        docNo: sup.elsAccount,
      });
      return { state: next, result: sup };
    }

    case 'GENERATE_SOURCE_LISTS': {
      const { records = [], quotaRatios = {} } = action;
      if (!Array.isArray(next.sourceLists)) next.sourceLists = [];
      if (!Array.isArray(next.quotas)) next.quotas = [];
      const created = [];
      for (const rec of records) {
        if (rec.status !== '生效') continue;
        const existIdx = next.sourceLists.findIndex(
          s => s.materialCode === rec.materialCode && s.supplierEls === rec.supplierEls && s.purchaseOrg === rec.purchaseOrg
        );
        const ratio = Number(quotaRatios[rec.id] ?? 100);
        const entry = {
          id: existIdx >= 0 ? next.sourceLists[existIdx].id : `SL-${Date.now()}-${created.length + 1}`,
          slNo: existIdx >= 0 ? next.sourceLists[existIdx].slNo : nextDocNo('SL', [...next.sourceLists.map(x => x.slNo), ...created.map(x => x.slNo)]),
          materialCode: rec.materialCode,
          materialName: rec.materialName,
          factory: rec.factory,
          purchaseOrg: rec.purchaseOrg,
          supplierEls: rec.supplierEls,
          supplierName: rec.supplierName,
          priceRecordNo: rec.recordNo,
          priceGross: rec.priceGross,
          taxRate: rec.taxRate || 13,
          quotaRatio: ratio,
          minOrderQty: rec.minOrderQty || 100,
          maxOrderQty: (rec.minOrderQty || 100) * 50,
          validFrom: rec.validFrom,
          validTo: rec.validTo,
          status: '生效',
          erpSync: '同步成功',
          updatedBy: actor,
          updatedDate: NOW_STR(),
        };
        if (existIdx >= 0) next.sourceLists[existIdx] = entry;
        else next.sourceLists.unshift(entry);
        created.push(entry);

        const qIdx = next.quotas.findIndex(
          q => q.materialCode === rec.materialCode && q.supplierEls === rec.supplierEls && q.factory === rec.factory
        );
        const qEntry = {
          id: qIdx >= 0 ? next.quotas[qIdx].id : `QT-${Date.now()}-${created.length}`,
          materialCode: rec.materialCode,
          materialName: rec.materialName,
          factory: rec.factory,
          purchaseOrg: rec.purchaseOrg,
          supplierEls: rec.supplierEls,
          supplierName: rec.supplierName,
          quotaRatio: ratio,
          minQty: rec.minOrderQty || 100,
          maxQty: (rec.minOrderQty || 100) * 50,
          validFrom: rec.validFrom,
          validTo: rec.validTo,
          status: '生效',
          updatedBy: actor,
          updatedDate: NOW_STR(),
        };
        if (qIdx >= 0) next.quotas[qIdx] = qEntry;
        else next.quotas.unshift(qEntry);
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/price/generateSourceList',
        content: `由生效价格记录生成/更新 ${created.length} 条标准货源清单及配额台账（SAP EORD同步）`,
        docNo: created[0]?.slNo || 'SL',
        actionType: '生成货源清单',
      });
      return { state: next, result: created };
    }

    case 'REVIEW_QUA_ACCESS': {
      const { id, pass, opinion } = action;
      const item = next.quaReviews.find(r => r.id === id);
      if (item) {
        item.status = pass ? '审查通过' : '审查拒绝';
        item.opinion = opinion || (pass ? '资质原件核验合格' : '资质不全退回补充');
        item.updatedBy = actor;
        item.updatedDate = NOW_STR();
        // 仅当存在独立无关联准入单(AMSM)的快捷审查且明确允许时才同步；否则交由供应商准入单(AMSM)校验全环节统一转正
        const linkedAmsm = item.accessNo
          ? (next.supplierAccesses || []).find(a => a.accessNo === item.accessNo)
          : null;
        if (!linkedAmsm && pass && action.autoPromote) {
          const sup = next.suppliers.find(s => s.elsAccount === item.supplierEls);
          if (sup && sup.stage === '潜在供应商') {
            sup.stage = '合格供应商';
            sup.erpCode = sup.erpCode || `V20260${next.suppliers.length + 20}`;
          }
        }
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/supplier/quaReview',
          content: `资质审查 ${item.reviewNo || item.id} 判定为【${item.status}】：${item.opinion}`,
          docNo: item.reviewNo || item.id,
          actionType: item.status,
        });
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: item.supplierEls,
          title: `【资质审查结果】${item.reviewNo || item.id} 已${item.status}`,
          content: item.opinion,
          bizType: '资质准入',
          actionType: item.status,
          route: 'supQuaAccess',
          docNo: item.reviewNo || item.id,
        });
      }
      return { state: next, result: item || null };
    }

    case 'REVIEW_SAMPLE_ACCESS': {
      const { id, pass, opinion, labScore } = action;
      const yp = (next.sampleAccesses || []).find(y => y.id === id);
      if (!yp) throw new Error('未找到样品准入单');
      yp.status = pass ? '已通过' : '已驳回';
      yp.reviewOpinion = opinion || (pass ? '可靠性实验室温升与电性能测试全部合格' : '样品测试指标未达标，请整改后重新送样');
      if (labScore !== undefined) yp.labScore = Number(labScore);
      yp.reviewedBy = actor;
      yp.reviewedDate = NOW_STR();
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/supplier/sampleReview',
        content: `样品准入单 ${yp.sampleNo} 评审为【${yp.status}】：${yp.reviewOpinion}`,
        docNo: yp.sampleNo,
        actionType: `样品${yp.status}`,
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: yp.supplierEls,
        title: `【样品准入评审】${yp.sampleNo} ${yp.status}`,
        content: yp.reviewOpinion,
        bizType: '样品准入',
        actionType: yp.status,
        route: 'supSampleAccess',
        docNo: yp.sampleNo,
      });
      return { state: next, result: yp };
    }

    case 'SAVE_FIELD_INSPECTION': {
      const { accessNo, supplierEls, supplierName, score, result, inspector, checkDate, checklist = [], remark = '' } = action;
      if (!Array.isArray(next.fieldInspections)) next.fieldInspections = [];
      const exist = next.fieldInspections.find(f => f.accessNo === accessNo);
      const fiNo = exist?.fiNo || nextDocNo('FI', next.fieldInspections.map(f => f.fiNo));
      const payload = {
        id: exist?.id || `FI-${Date.now()}`,
        fiNo,
        accessNo,
        supplierEls,
        supplierName,
        score: Number(score) || 0,
        status: result || (Number(score) >= 80 ? '审查通过' : '审查拒绝'),
        inspector: inspector || actor,
        checkDate: checkDate || TODAY,
        checklist,
        remark,
        updatedBy: actor,
        updatedDate: NOW_STR(),
      };
      if (exist) Object.assign(exist, payload);
      else next.fieldInspections.unshift(payload);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/supplier/fieldInspection',
        content: `现场考察单 ${fiNo}（关联 ${accessNo}）得分 ${payload.score} 分，结论：【${payload.status}】`,
        docNo: fiNo,
        actionType: '现场考察评审',
      });
      return { state: next, result: payload };
    }

    case 'APPROVE_SUPPLIER_ACCESS': {
      const { id, opinion } = action;
      const acc = (next.supplierAccesses || []).find(a => a.id === id);
      if (!acc) throw new Error('未找到供应商准入单');
      const steps = String(acc.requiredSteps || '');
      const missing = [];
      if (steps.includes('资质审查')) {
        const amqOk = (next.quaReviews || []).some(
          q => (q.accessNo === acc.accessNo || q.supplierEls === acc.supplierEls) && q.status === '审查通过'
        );
        if (!amqOk) missing.push('资质审查(AMQ)尚未审查通过');
      }
      if (steps.includes('样品检测')) {
        const ypOk = (next.sampleAccesses || []).some(
          y => y.supplierEls === acc.supplierEls && (y.status === '已通过' || y.status === '合格')
        );
        if (!ypOk) missing.push('样品准入(YP)尚未评审通过');
      }
      if (steps.includes('现场考察')) {
        const fiOk = (next.fieldInspections || []).some(
          f => (f.accessNo === acc.accessNo || f.supplierEls === acc.supplierEls) && f.status === '审查通过'
        );
        if (!fiOk) missing.push('现场考察(FI)尚未审查通过');
      }
      if (missing.length > 0 && !action.bypassStepCheck) {
        throw new Error(`综合准入拦截：以下必经准入环节未闭环——${missing.join('；')}`);
      }

      acc.approvalStatus = '审批通过';
      acc.remark = opinion ? `${acc.remark ? `${acc.remark}；` : ''}终审意见：${opinion}` : acc.remark;
      acc.updatedBy = actor;
      acc.updatedDate = NOW_STR();

      const sup = (next.suppliers || []).find(s => s.elsAccount === acc.supplierEls);
      if (sup) {
        const newCatLabel = `${acc.categoryCodes}_${acc.categoryNames}`;
        const existing = sup.accessCategories ? sup.accessCategories.split(/[;,]/).filter(Boolean) : [];
        if (acc.categoryCodes && !existing.includes(newCatLabel)) existing.push(newCatLabel);
        sup.accessCategories = existing.join(';');
        if (sup.stage !== '合格供应商') {
          sup.stage = '合格供应商';
          sup.extApprovalStatus = '审批通过';
          sup.accountGroup = '普通供应商';
          sup.erpCode = sup.erpCode || `V20260${next.suppliers.length + 18}`;
        }
        sup.updatedBy = actor;
        sup.updatedDate = NOW_STR();
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/supplier/accessApprove',
        content: `供应商准入单 ${acc.accessNo} 综合评审通过，回写主数据准入品类【${acc.categoryCodes}_${acc.categoryNames}】并转合格供应商`,
        docNo: acc.accessNo,
        actionType: '准入终审通过',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: acc.supplierEls,
        title: `【准入通过通知】${acc.accessNo} 已成为强盛科技合格供应商`,
        content: `准入品类：${acc.categoryCodes}_${acc.categoryNames}，您现可参与对应品类寻源与订单协同。`,
        bizType: '供应商准入',
        actionType: '准入通过',
        route: 'supProfile',
        docNo: acc.accessNo,
      });
      return { state: next, result: acc };
    }

    case 'CONFIRM_SUPPLIER_CHANGE': {
      const { id, pass, opinion, finalApprove = false } = action;
      const chg = next.infoChanges.find(c => c.id === id);
      if (chg) {
        if (!pass) {
          chg.status = '已驳回';
          chg.approvalStatus = '已驳回';
          if (opinion) chg.rejectReason = opinion;
        } else if (chg.needApproval === '是' && !finalApprove && chg.status === '待确认') {
          // 供方发起且需要审批：采购确认后先进入「已确认 + 审批中」，写入审批中心待办
          chg.status = '已确认';
          chg.approvalStatus = '审批中';
          createBpmTaskInternal(next, {
            bizType: '供应商信息变更审批',
            bizNo: chg.changeNo,
            route: 'supplierChange',
            theme: `${chg.supplierName}（${chg.fieldLabel}）变更申请审批`,
            starter: actor,
          });
        } else {
          chg.status = '生效';
          chg.approvalStatus = chg.needApproval === '是' ? '审批通过' : '无需审批';
          applySupplierChangeToMaster(next, chg, actor);
        }
        chg.updatedBy = actor;
        chg.updatedDate = NOW_STR();
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/supplier/infoChange/audit',
          content: `供应商信息变更 ${chg.changeNo || chg.id} 处理为【${chg.status}】${opinion ? `：${opinion}` : ''}`,
          docNo: chg.changeNo || chg.id,
          actionType: chg.status,
        });
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: chg.supplierEls,
          title: `【信息变更结果】${chg.changeNo} 已${chg.status}`,
          content: opinion || `变更项：${chg.fieldLabel}`,
          bizType: '信息变更',
          actionType: chg.status,
          route: 'supplierChange',
          docNo: chg.changeNo,
        });
      }
      return { state: next, result: chg || null };
    }

    case 'SUBMIT_PR_APPROVAL': {
      const pr = next.purchaseRequests.find(r => r.id === action.id);
      if (pr) {
        if (pr.needApproval === '是') {
          pr.status = '审批中';
          pr.approvalStatus = '审批中';
          pr.updatedBy = actor;
          pr.updatedDate = NOW_STR();
          createBpmTaskInternal(next, {
            bizType: '采购申请审批',
            bizNo: pr.prNo,
            route: 'purchaseRequests',
            theme: `${pr.title}（${pr.items?.length || 0}行请购）`,
            starter: actor,
          });
          appendAuditLog(next, {
            user: actor,
            method: 'POST /srm/demand/submitApproval',
            content: `采购申请 ${pr.prNo} 已提交内部审批流，待审批中心核准后入需求池`,
            docNo: pr.prNo,
            actionType: '提交审批',
          });
        } else {
          return handleMasterSourcingAction(next, { type: 'SUBMIT_PR_TO_POOL', id: pr.id }, actor);
        }
      }
      return { state: next, result: pr || null };
    }

    case 'SUBMIT_PR_TO_POOL': {
      const pr = next.purchaseRequests.find(r => r.id === action.id);
      if (pr) {
        pr.status = '已转需求';
        pr.approvalStatus = pr.needApproval === '是' ? '审批通过' : '无需审批';
        pr.updatedBy = actor;
        pr.updatedDate = NOW_STR();
        pr.items = pr.items.map(line => {
          const mat = (next.materials || []).find(m => m.code === line.materialCode);
          const needSL = mat?.sourceListEnabled === '是';
          const hasSL = (next.sourceLists || []).some(
            sl => sl.materialCode === line.materialCode && sl.status === '生效' && (!sl.validTo || sl.validTo >= TODAY)
          );
          const hasValidPrice = (next.priceRecords || []).some(
            p => p.materialCode === line.materialCode && p.status === '生效'
              && (!p.validTo || p.validTo >= TODAY)
              && (!needSL || !next.sourceLists?.length || hasSL)
          );
          const nextStatus = line.lineStatus === '全部转订单' || line.lineStatus === '部分转订单'
            ? line.lineStatus
            : (hasValidPrice ? '待订单' : '待寻源');
          return { ...line, lineStatus: nextStatus };
        });
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/demand/submitPr',
          content: `采购申请 ${pr.prNo} 提交转入需求池（共 ${pr.items.length} 行）`,
          docNo: pr.prNo,
          actionType: '转需求池',
        });
      }
      return { state: next, result: pr || null };
    }

    case 'CONVERT_DEMAND_TO_PO': {
      // 支持单行模式 { prId, lineNo, qty, supplierEls }（兼容单测）及多行多供方拆分合单模式 { allocations: [...] }
      const rawAllocations = Array.isArray(action.allocations) && action.allocations.length
        ? action.allocations
        : [{
            prId: action.prId,
            lineNo: action.lineNo,
            qty: action.qty,
            supplierEls: action.supplierEls,
            deliveryArrangement: action.deliveryArrangement || '送货通知',
          }];

      // 按供应商分组合单生成PO，消除ID碰撞并支持单行多供方拆分（同时累加校验同一PR行总转单量 <= 剩余量）
      const grouped = new Map();
      const lineAllocatedSum = new Map();
      for (const alloc of rawAllocations) {
        const pr = next.purchaseRequests.find(r => r.id === alloc.prId || r.prNo === alloc.prNo);
        const line = pr?.items.find(i => i.lineNo === alloc.lineNo);
        if (!pr || !line) throw new Error('未找到对应需求池明细行');
        const remain = Math.max(0, Number(line.qty || 0) - Number(line.orderedQty || 0));
        const orderQty = Number(alloc.qty) || remain;
        const lineKey = `${pr.id}::${line.lineNo}`;
        const usedSoFar = lineAllocatedSum.get(lineKey) || 0;
        if (orderQty <= 0 || usedSoFar + orderQty > remain + 0.0001) {
          throw new Error(`物料 ${line.materialCode} 累计转单数量(${usedSoFar + orderQty})不能超过剩余可转数量(${remain})`);
        }
        lineAllocatedSum.set(lineKey, usedSoFar + orderQty);
        const priceRec = next.priceRecords.find(
          p => p.materialCode === line.materialCode && p.supplierEls === alloc.supplierEls && p.status === '生效'
        ) || next.priceRecords.find(p => p.materialCode === line.materialCode && p.status === '生效');
        const targetEls = alloc.supplierEls || priceRec?.supplierEls;
        const sup = next.suppliers.find(s => s.elsAccount === targetEls);
        if (!sup) throw new Error(`未找到目标供应商(${targetEls || '未指定'})`);
        assertSupplierNotFrozen(next, sup.elsAccount, '采购订单');

        const key = sup.elsAccount;
        if (!grouped.has(key)) grouped.set(key, { sup, entries: [] });
        grouped.get(key).entries.push({ pr, line, alloc, orderQty, priceRec });
      }

      const createdOrders = [];
      let idxCounter = 0;
      for (const { sup, entries } of grouped.values()) {
        idxCounter += 1;
        const existingNos = [...next.purchaseOrders.map(p => p.poNo), ...createdOrders.map(p => p.poNo)];
        const poNo = nextDocNo('PO', existingNos);
        const firstPr = entries[0].pr;
        const ts = Date.now() + idxCounter;
        const poItems = entries.map((e, idx) => {
          const taxRate = Number(e.alloc.taxRate ?? e.priceRec?.taxRate ?? 13);
          const taxCode = e.alloc.taxCode || e.priceRec?.taxCode || (taxRate === 13 ? 'J13' : `J${taxRate}`);
          const pg = Number(e.alloc.priceGross || e.priceRec?.priceGross || e.line.estPrice || 10);
          const pn = Number((pg / (1 + taxRate / 100)).toFixed(4));
          return {
            lineNo: idx + 1,
            taxCode,
            taxRate,
            factory: e.line.factory,
            storageLocation: e.line.storageLocation || 'K01_塘厦电子元器件恒温中心仓',
            materialCode: e.line.materialCode,
            materialName: e.line.materialName,
            materialSpec: e.line.materialSpec,
            purchaseType: e.line.purchaseType,
            orderQty: e.orderQty,
            shippedQty: 0,
            receivedQty: 0,
            unit: e.line.unit,
            priceNet: pn,
            priceGross: pg,
            reqDate: e.line.reqDate,
            deliveryArrangement: e.alloc.deliveryArrangement || '送货通知',
            jitFlag: '否',
            lineStatus: '新建',
            publishStatus: '未发布',
            rejectReason: '',
            respParty: '',
            respReason: '',
            closeFlag: '否',
            freezeFlag: '未冻结',
            returnFlag: '否',
            progressCheck: true,
          };
        });
        const deliveryPlans = poItems.map((it, idx) => ({
          planNo: `DP-${ts}-${idx + 1}`,
          lineNo: it.lineNo,
          reqDate: it.reqDate,
          planDate: it.reqDate,
          planQty: it.orderQty,
          undeliveredQty: it.orderQty,
          firstCommitDate: it.reqDate,
          firstCommitQty: it.orderQty,
          receivedQty: 0,
          inTransitQty: 0,
          confirmStatus: '新建',
          supplierRemark: '',
          buyerRemark: '',
        }));
        const newPo = {
          id: `PO-${ts}-${idxCounter}`,
          poNo,
          poDate: TODAY,
          version: 1,
          poType: '标准订单',
          title: `${firstPr.title.slice(0, 16)}转采购订单`,
          supplierEls: sup.elsAccount,
          supplierCompanyCode: sup.erpCode || 'S01',
          supplierName: sup.name,
          orderStatus: '新建',
          publishStatus: '未发布',
          deliveryStatus: '未交货',
          approvalStatus: '无需审批',
          needApproval: '否',
          autoSend: '是',
          isUrgent: '否',
          enableBom: '否',
          frozenFlag: '未冻结',
          companyCode: firstPr.companyCode,
          purchaseOrg: firstPr.purchaseOrg,
          purchaseGroup: entries[0].priceRec?.purchaseGroup || 'Z01_IC与功率半导体采购组',
          paymentTerms: sup.paymentTerms || '月结60天(60 DAYS AMS)',
          paymentMethod: '银行电汇',
          currency: entries[0].priceRec?.currency || '人民币',
          baseCurrency: '人民币',
          exchangeRate: 1,
          contractNo: '',
          contractName: '',
          deliveryAddress: '东莞市塘厦镇强盛智能制造产业园A1栋中心仓',
          receiver: '李峰',
          receiverPhone: '13823508803',
          buyerOwner: actor,
          sellerOwner: sup.contactName || '销售经理',
          buyerRemark: `由需求池 ${[...new Set(entries.map(e => `${e.pr.prNo}#${e.line.lineNo}`))].join('、')} 合单转入`,
          sellerRemark: '',
          sourceType: '采购申请',
          sourcePrNo: firstPr.prNo,
          items: poItems,
          deliveryPlans,
          bomItems: [],
          feeItems: [],
          changeLogs: [],
        };

        for (const e of entries) {
          e.line.orderedQty = Number((Number(e.line.orderedQty || 0) + e.orderQty).toFixed(4));
          const linked = e.line.linkedPo ? e.line.linkedPo.split(',').filter(Boolean) : [];
          if (!linked.includes(poNo)) linked.push(poNo);
          e.line.linkedPo = linked.join(',');
          e.line.lineStatus = e.line.orderedQty >= e.line.qty ? '全部转订单' : '部分转订单';
        }
        next.purchaseOrders.unshift(newPo);
        createdOrders.push(newPo);
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/demand/convertPo',
          content: `需求池合单生成采购订单 ${poNo}（${poItems.length}行，供应商 ${sup.shortName}）`,
          docNo: poNo,
          actionType: '需求转订单',
        });
      }
      return {
        state: next,
        result: Array.isArray(action.allocations) ? createdOrders : createdOrders[0],
      };
    }

    case 'CONVERT_DEMAND_TO_RFQ': {
      const { items = [], supplierElsList, title, scope = '邀请询价', deadline = '2026-12-12 18:00:00' } = action;
      const invitedEls = Array.isArray(supplierElsList) && supplierElsList.length ? supplierElsList : ['31015852'];
      for (const els of invitedEls) {
        assertSupplierNotFrozen(next, els, '寻源');
      }
      const rfqNo = nextDocNo('PE', next.enquiries.map(e => e.rfqNo));
      const newRfq = {
        id: `PE-${Date.now()}`,
        rfqNo,
        title: title || `${items[0]?.materialName || '3C物料'}需求池转询比价单`,
        rfqType: '生产性物料询价',
        rfqDate: TODAY,
        deadline,
        status: '报价中',
        currency: '人民币',
        baseCurrency: '人民币',
        resultApproval: '未审批',
        approvalStatus: '无需审批',
        purchaseGroup: 'Z01_IC与功率半导体采购组',
        purchaseOrg: items[0]?.purchaseOrg || 'C01_强盛集团战略采购中心',
        companyCode: items[0]?.companyCode || 'G01_深圳强盛科技股份有限公司',
        factory: items[0]?.factory || 'D01_东莞塘厦智能制造一厂',
        scope,
        publicScope: scope === '公开询价' ? 'SRM门户、企企通采购网' : 'SRM协同门户',
        allowVendorTax: '是',
        allowDelay: '是',
        allocMode: '百分比配额拆分',
        priceValidFrom: TODAY,
        priceValidTo: '2027-06-30',
        priceGenMode: '自动生成',
        quoteBasis: '含税价',
        supplierScope: '合格供应商',
        openPassword: 'QST-OPEN-2026',
        taxCode: 'J13',
        taxRate: 13,
        publisher: actor,
        publishTime: NOW_STR(),
        budgetAmount: items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.estPrice) || 10), 0) || 100000,
        sourcePrNo: items[0]?.prNo,
        items: items.map((it, idx) => ({
          lineNo: idx + 1,
          materialCode: it.materialCode,
          materialName: it.materialName,
          spec: it.materialSpec,
          qty: it.qty,
          unit: it.unit,
          reqDate: it.reqDate,
          quoteMode: '常规报价',
          ladderTiers: [],
          targetPrice: it.estPrice || 0,
          factory: it.factory,
          sourcePrNo: it.prNo,
          sourcePrLineNo: it.lineNo,
        })),
        quotes: items.flatMap(it =>
          invitedEls.map(els => {
            const sup = next.suppliers.find(s => s.elsAccount === els) || { elsAccount: els, name: '深圳纳芯微源半导体有限公司', collabMode: 'SRM协同' };
            return {
              supplierEls: sup.elsAccount,
              supplierName: sup.name,
              collabMode: sup.collabMode || 'SRM协同',
              materialCode: it.materialCode,
              quoteStatus: sup.collabMode === '不协同' ? '待代报价' : '待报价',
              taxCode: 'J13',
              taxRate: 13,
              priceNet: 0,
              priceGross: 0,
              ladderPrices: [],
              splitRatio: 0,
              deliveryDate: it.reqDate,
              minPack: 1,
              minOrder: 1,
              quoteIp: '—',
              deviceFp: sup.collabMode === '不协同' ? '代录入' : '—',
              awardState: '待定',
              isSubstitute: sup.collabMode === '不协同',
              attachments: [],
            };
          })
        ),
        reqFiles: [],
        files: [],
        collusionLogs: [],
        awardOpinions: [],
      };
      for (const picked of items) {
        const pr = next.purchaseRequests.find(r => r.prNo === picked.prNo);
        const ln = pr?.items.find(l => l.lineNo === picked.lineNo);
        if (ln) {
          ln.lineStatus = '已建询价';
          ln.linkedEnquiry = rfqNo;
        }
      }
      next.enquiries.unshift(newRfq);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/demand/convertRfq',
        content: `需求池 ${items.length} 行转生成询价单 ${rfqNo}（邀约 ${invitedEls.length} 家供应商）`,
        docNo: rfqNo,
        actionType: '需求转询价',
      });
      for (const els of invitedEls) {
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: els,
          title: `【新询价邀约】${rfqNo} · ${newRfq.title}`,
          content: `请于 ${newRfq.deadline} 前在报价管理录入含税单价与交期。`,
          bizType: '询价管理',
          actionType: '发布询价',
          route: 'enquiries',
          docNo: rfqNo,
        });
      }
      return { state: next, result: newRfq };
    }

    case 'SUBMIT_SUPPLIER_QUOTE': {
      const { rfqId, supplierEls, updates = [], isDraft = false, attachments, isSubstitute = false } = action;
      assertSupplierNotFrozen(next, supplierEls, '寻源');
      const rfq = next.enquiries.find(e => e.id === rfqId);
      if (rfq) {
        if (!isSubstitute && rfq.scope === '公开询价') {
          const alreadyQuoted = rfq.quotes.some(q => q.supplierEls === supplierEls);
          const sqrPassed = (next.sourcingQuaReviews || []).some(
            r => r.sourceNo === rfq.rfqNo && r.supplierEls === supplierEls && r.status === '审查通过'
          );
          if (!alreadyQuoted && !sqrPassed && action.enforceSqr) {
            throw new Error('公开询价须先在线报名并通过采购方【寻源资质审查】后方可报价');
          }
        }
        const sup = next.suppliers.find(s => s.elsAccount === supplierEls);
        for (const u of updates) {
          let q = rfq.quotes.find(item => item.supplierEls === supplierEls && item.materialCode === u.materialCode);
          if (!q && sup) {
            q = {
              supplierEls: sup.elsAccount,
              supplierName: sup.name,
              collabMode: sup.collabMode || 'SRM协同',
              materialCode: u.materialCode,
              quoteStatus: '待报价',
              taxCode: rfq.taxCode || 'J13',
              taxRate: rfq.taxRate ?? 13,
              priceNet: 0,
              priceGross: 0,
              ladderPrices: [],
              splitRatio: 0,
              deliveryDate: u.deliveryDate || TODAY,
              minPack: 100,
              minOrder: 100,
              quoteIp: isSubstitute ? '采购代录入' : '113.108.42.19',
              deviceFp: isSubstitute ? '代录入' : 'WEB-SRM',
              awardState: '待定',
              isSubstitute: Boolean(isSubstitute),
              attachments: [],
            };
            rfq.quotes.push(q);
          }
          if (q) {
            const tr = Number(u.taxRate ?? q.taxRate ?? rfq.taxRate ?? 13);
            const pg = Number(u.priceGross || 0);
            const pn = u.priceNet !== undefined && Number(u.priceNet) > 0
              ? Number(u.priceNet)
              : Number((pg / (1 + tr / 100)).toFixed(4));
            q.taxRate = tr;
            if (u.taxCode) q.taxCode = u.taxCode;
            q.priceGross = pg;
            q.priceNet = pn;
            if (u.ladderPrices !== undefined) q.ladderPrices = u.ladderPrices;
            if (u.deliveryDate) q.deliveryDate = u.deliveryDate;
            if (u.minPack !== undefined) q.minPack = Number(u.minPack) || 1;
            if (u.minOrder !== undefined) q.minOrder = Number(u.minOrder) || 1;
            if (u.remark !== undefined) q.remark = u.remark;
            if (Array.isArray(attachments)) q.attachments = attachments;
            q.quoteStatus = isDraft ? '草稿' : (u.declined ? '不报价' : '已报价');
            if (!isDraft && !isSubstitute) {
              q.quoteIp = q.quoteIp && q.quoteIp !== '—' ? q.quoteIp : '113.108.42.19';
              q.deviceFp = q.deviceFp && q.deviceFp !== '—' ? q.deviceFp : `FP-${supplierEls.slice(-4)}`;
            }
          }
        }
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/enquiry/quote',
          content: `${isSubstitute ? '采购代报价' : `供应商 ${supplierEls}`} ${isDraft ? '保存报价草稿' : '提交询价单报价'} ${rfq.rfqNo}（${updates.length} 行）`,
          docNo: rfq.rfqNo,
          actionType: isDraft ? '保存报价草稿' : '供方报价',
        });
        if (!isDraft) {
          pushMessage(next, {
            senderEls: supplierEls,
            sender: actor,
            receiverRole: 'buyer',
            title: `【供方已报价】询价单 ${rfq.rfqNo} 收到新报价`,
            content: `供应商 ${sup?.name || supplierEls} 已完成 ${updates.length} 行物料报价，可进入询价大厅比价。`,
            bizType: '询价管理',
            actionType: '供应商报价',
            route: 'enquiries',
            docNo: rfq.rfqNo,
          });
        }
      }
      return { state: next, result: rfq || null };
    }

    case 'AWARD_RFQ': {
      const { rfqId, mode = 'lowest', selectedLineCodes = [], generatePrice } = action;
      const rfq = next.enquiries.find(e => e.id === rfqId);
      if (rfq) {
        const targetItems = selectedLineCodes.length
          ? rfq.items.filter(it => selectedLineCodes.includes(it.materialCode))
          : rfq.items;
        const shouldGenPc = generatePrice !== undefined ? Boolean(generatePrice) : rfq.priceGenMode === '自动生成';
        const createdPcs = [];

        for (const item of targetItems) {
          const candidates = rfq.quotes.filter(q => q.materialCode === item.materialCode && Number(q.priceGross) > 0 && q.quoteStatus === '已报价');
          if (candidates.length > 0) {
            if (mode === 'lowestNet') {
              candidates.sort((a, b) => Number(a.priceNet || a.priceGross) - Number(b.priceNet || b.priceGross));
            } else {
              candidates.sort((a, b) => Number(a.priceGross) - Number(b.priceGross));
            }
            candidates.forEach((c, idx) => {
              if (mode === 'lowest' || mode === 'lowestGross' || mode === 'lowestNet') {
                c.awardState = idx === 0 ? '接受' : '拒绝';
                c.splitRatio = idx === 0 ? 100 : 0;
              } else if (Number(c.splitRatio) > 0) {
                c.awardState = '接受';
              } else {
                c.awardState = '拒绝';
              }
            });
            const winners = candidates.filter(c => c.awardState === '接受');
            const effectiveWinners = winners.length ? winners : [candidates[0]];
            if (shouldGenPc) {
              for (const winner of effectiveWinners) {
                const pcNo = nextDocNo('PC', [...next.priceRecords.map(p => p.recordNo), ...createdPcs.map(p => p.recordNo)]);
                const tr = Number(winner.taxRate ?? rfq.taxRate ?? 13);
                const tc = winner.taxCode || rfq.taxCode || (tr === 13 ? 'J13' : `J${tr}`);
                const pc = {
                  id: `PC-${Date.now()}-${item.lineNo}-${winner.supplierEls}`,
                  recordNo: pcNo,
                  recordType: '标准',
                  status: '生效',
                  approvalStatus: '审批通过',
                  supplierEls: winner.supplierEls,
                  supplierName: winner.supplierName,
                  purchaseOrg: rfq.purchaseOrg,
                  purchaseGroup: rfq.purchaseGroup,
                  companyCode: rfq.companyCode,
                  factory: item.factory || rfq.factory,
                  materialCode: item.materialCode,
                  materialName: item.materialName,
                  currency: rfq.currency || '人民币',
                  taxCode: tc,
                  taxRate: tr,
                  priceNet: winner.priceNet,
                  priceGross: winner.priceGross,
                  priceUnit: 1,
                  minOrderQty: winner.minOrder || 100,
                  minPackQty: winner.minPack || 50,
                  leadDays: 7,
                  validFrom: rfq.priceValidFrom || TODAY,
                  validTo: rfq.priceValidTo || '2027-06-30',
                  ladderText: winner.ladderPrices?.length ? winner.ladderPrices.map(v => `¥${Number(v).toFixed(2)}`).join(' / ') : '询价定价生效',
                  sourceDocNo: rfq.rfqNo,
                  remark: `询价大厅定价回写（配额${winner.splitRatio || 100}%）`,
                  createdBy: actor,
                  createdDate: NOW_STR(),
                  updatedBy: actor,
                  updatedDate: NOW_STR(),
                  erpSync: '同步成功',
                  erpMsg: 'AUTO_PC',
                };
                next.priceRecords.unshift(pc);
                createdPcs.push(pc);
              }
            }
          }
        }
        const allLinesAwarded = rfq.items.every(it =>
          rfq.quotes.some(q => q.materialCode === it.materialCode && q.awardState === '接受')
        );
        rfq.status = allLinesAwarded || !selectedLineCodes.length ? '已定价' : '定价中';
        if (rfq.status === '已定价') rfq.resultApproval = '审批通过';

        // 同步回写上游需求池对应行为「询价完成」
        for (const pr of next.purchaseRequests || []) {
          for (const ln of pr.items || []) {
            if (ln.linkedEnquiry === rfq.rfqNo && targetItems.some(ti => ti.materialCode === ln.materialCode)) {
              ln.lineStatus = '询价完成';
            }
          }
        }

        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/enquiry/award',
          content: `询价单 ${rfq.rfqNo} 定标完成（策略：${mode}，回写 ${createdPcs.length} 条价格记录）`,
          docNo: rfq.rfqNo,
          actionType: '询价定标',
        });
      }
      return { state: next, result: rfq || null };
    }

    case 'CONVERT_RFQ_TO_PO': {
      const { rfqId } = action;
      const rfq = next.enquiries.find(e => e.id === rfqId);
      if (!rfq) throw new Error('未找到询价单');
      const accepted = rfq.quotes.filter(q => q.awardState === '接受' && Number(q.priceGross) > 0);
      if (!accepted.length) throw new Error('当前询价单暂无【接受】中标行，无法生成采购订单');

      const bySup = new Map();
      for (const q of accepted) {
        assertSupplierNotFrozen(next, q.supplierEls, '采购订单');
        if (!bySup.has(q.supplierEls)) bySup.set(q.supplierEls, []);
        bySup.get(q.supplierEls).push(q);
      }

      const createdOrders = [];
      let cIdx = 0;
      for (const [supEls, quotes] of bySup.entries()) {
        cIdx += 1;
        const sup = next.suppliers.find(s => s.elsAccount === supEls) || { elsAccount: supEls, name: quotes[0].supplierName, erpCode: 'S01' };
        const poNo = nextDocNo('PO', [...next.purchaseOrders.map(p => p.poNo), ...createdOrders.map(p => p.poNo)]);
        const ts = Date.now() + cIdx;
        const poItems = quotes.map((q, idx) => {
          const it = rfq.items.find(x => x.materialCode === q.materialCode) || {};
          const ratio = Number(q.splitRatio) > 0 ? Number(q.splitRatio) / 100 : 1;
          const orderQty = Math.max(1, Math.round((Number(it.qty) || 100) * ratio));
          const tr = Number(q.taxRate ?? rfq.taxRate ?? 13);
          return {
            lineNo: idx + 1,
            taxCode: q.taxCode || rfq.taxCode || `J${tr}`,
            taxRate: tr,
            factory: it.factory || rfq.factory,
            storageLocation: 'K01_塘厦电子元器件恒温中心仓',
            materialCode: q.materialCode,
            materialName: it.materialName || q.materialCode,
            materialSpec: it.spec || '',
            purchaseType: '标准采购',
            orderQty,
            shippedQty: 0,
            receivedQty: 0,
            unit: it.unit || 'PCS',
            priceNet: Number(q.priceNet || (q.priceGross / (1 + tr / 100)).toFixed(4)),
            priceGross: Number(q.priceGross),
            reqDate: q.deliveryDate || it.reqDate || TODAY,
            deliveryArrangement: '送货通知',
            jitFlag: '否',
            lineStatus: '新建',
            publishStatus: '未发布',
            rejectReason: '',
            respParty: '',
            respReason: '',
            closeFlag: '否',
            freezeFlag: '未冻结',
            returnFlag: '否',
            progressCheck: true,
          };
        });
        const newPo = {
          id: `PO-${ts}-${cIdx}`,
          poNo,
          poDate: TODAY,
          version: 1,
          poType: '标准订单',
          title: `${rfq.title.slice(0, 16)}定标订单`,
          supplierEls: sup.elsAccount,
          supplierCompanyCode: sup.erpCode || 'S01',
          supplierName: sup.name,
          orderStatus: '新建',
          publishStatus: '未发布',
          deliveryStatus: '未交货',
          approvalStatus: '无需审批',
          needApproval: '否',
          autoSend: '是',
          isUrgent: '否',
          enableBom: '否',
          frozenFlag: '未冻结',
          companyCode: rfq.companyCode,
          purchaseOrg: rfq.purchaseOrg,
          purchaseGroup: rfq.purchaseGroup,
          paymentTerms: sup.paymentTerms || '月结60天(60 DAYS AMS)',
          paymentMethod: '银行电汇',
          currency: rfq.currency || '人民币',
          baseCurrency: '人民币',
          exchangeRate: 1,
          contractNo: '',
          contractName: '',
          deliveryAddress: '东莞市塘厦镇强盛智能制造产业园A1栋中心仓',
          receiver: '李峰',
          receiverPhone: '13823508803',
          buyerOwner: actor,
          sellerOwner: sup.contactName || '销售经理',
          buyerRemark: `由询价单 ${rfq.rfqNo} 定标自动转单`,
          sellerRemark: '',
          sourceType: '询价单',
          sourcePrNo: rfq.sourcePrNo || '',
          sourceRfqNo: rfq.rfqNo,
          items: poItems,
          deliveryPlans: poItems.map((it, idx) => ({
            planNo: `DP-${ts}-${idx + 1}`,
            lineNo: it.lineNo,
            reqDate: it.reqDate,
            planDate: it.reqDate,
            planQty: it.orderQty,
            undeliveredQty: it.orderQty,
            firstCommitDate: it.reqDate,
            firstCommitQty: it.orderQty,
            receivedQty: 0,
            inTransitQty: 0,
            confirmStatus: '新建',
            supplierRemark: '',
            buyerRemark: '',
          })),
          bomItems: [],
          feeItems: [],
          changeLogs: [],
        };
        next.purchaseOrders.unshift(newPo);
        createdOrders.push(newPo);
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/enquiry/toPo',
          content: `询价单 ${rfq.rfqNo} 授标转生成采购订单 ${poNo}（供应商 ${sup.shortName}，${poItems.length}行）`,
          docNo: poNo,
          actionType: '询价转订单',
        });
      }
      return { state: next, result: createdOrders };
    }

    case 'AUDIT_SOURCING_QUA': {
      const { id, pass, remark = '' } = action;
      const sqr = (next.sourcingQuaReviews || []).find(r => r.id === id);
      if (!sqr) throw new Error('未找到寻源资质审查记录');
      sqr.status = pass ? '审查通过' : '审查拒绝';
      if (remark) sqr.remark = remark;
      sqr.updatedBy = actor;
      sqr.updatedDate = NOW_STR();

      const sup = next.suppliers.find(s => s.elsAccount === sqr.supplierEls);
      // 同步回写三类寻源单据（PE / EB / ZB）
      const rfq = (next.enquiries || []).find(e => e.rfqNo === sqr.sourceNo);
      if (rfq) {
        if (pass) {
          for (const it of rfq.items || []) {
            if (!rfq.quotes.some(q => q.supplierEls === sqr.supplierEls && q.materialCode === it.materialCode)) {
              rfq.quotes.push({
                supplierEls: sqr.supplierEls,
                supplierName: sqr.supplierName,
                collabMode: sup?.collabMode || 'SRM协同',
                materialCode: it.materialCode,
                quoteStatus: '待报价',
                taxCode: rfq.taxCode || 'J13',
                taxRate: rfq.taxRate ?? 13,
                priceNet: 0,
                priceGross: 0,
                ladderPrices: [],
                splitRatio: 0,
                deliveryDate: it.reqDate || TODAY,
                minPack: 100,
                minOrder: 100,
                quoteIp: '—',
                deviceFp: '—',
                awardState: '待定',
                isSubstitute: false,
                attachments: [],
              });
            }
          }
        }
      }
      const eb = (next.ebiddings || []).find(e => e.ebNo === sqr.sourceNo);
      if (eb) {
        const sRow = (eb.suppliers || []).find(s => s.supplierEls === sqr.supplierEls);
        if (pass && !sRow) {
          eb.suppliers.push({
            supplierEls: sqr.supplierEls,
            erpCode: sup?.erpCode || '',
            supplierName: sqr.supplierName,
            collabMode: sup?.collabMode || 'SRM协同',
            acceptStatus: '已应标',
            latestTotal: 0,
            linePrices: {},
            rank: eb.suppliers.length + 1,
          });
        } else if (!pass && sRow) {
          sRow.acceptStatus = '资质未通过';
        }
      }
      const zb = (next.tenders || []).find(t => t.tenderNo === sqr.sourceNo);
      if (zb) {
        const bRow = (zb.bidders || []).find(b => b.supplierEls === sqr.supplierEls);
        if (pass && !bRow) {
          zb.bidders.push({
            supplierEls: sqr.supplierEls,
            erpCode: sup?.erpCode || '',
            supplierName: sqr.supplierName,
            responseStatus: '已报名应标',
            responseTime: NOW_STR(),
            contact: sqr.bidder || sup?.contactName || '业务员',
            mobile: sup?.regMobile || '',
            email: sup?.contactEmail || '',
            totalBid: 0,
            itemPrices: {},
            techScore: 0,
            bizScore: 0,
            totalScore: 0,
            rank: zb.bidders.length + 1,
            quaStatus: '审查通过',
          });
        } else if (bRow) {
          bRow.quaStatus = sqr.status;
          if (!pass) bRow.responseStatus = '资质未通过';
        }
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/sourcing/quaAudit',
        content: `寻源资质审查 ${sqr.reviewNo}（来源 ${sqr.sourceNo}）判定【${sqr.status}】并同步回写源寻源单`,
        docNo: sqr.reviewNo,
        actionType: sqr.status,
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: sqr.supplierEls,
        title: `【寻源资格审查】${sqr.sourceNo} ${sqr.status}`,
        content: sqr.remark || `您的寻源报名资质已${sqr.status}`,
        bizType: '寻源资质审查',
        actionType: sqr.status,
        route: sqr.sourceType?.includes('招标') ? 'tenders' : sqr.sourceType?.includes('竞价') ? 'ebiddings' : 'enquiries',
        docNo: sqr.sourceNo,
      });
      return { state: next, result: sqr };
    }

    case 'AWARD_TENDER_AND_GENERATE': {
      const { tenderId, winnerEls, generateContract = true, generatePrice = true } = action;
      const tender = (next.tenders || []).find(t => t.id === tenderId);
      if (!tender) throw new Error('未找到招标单');
      const winner = (tender.bidders || []).find(b => b.supplierEls === winnerEls)
        || [...(tender.bidders || [])].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0))[0];
      if (!winner) throw new Error('未找到有效投标供应商');
      assertSupplierNotFrozen(next, winner.supplierEls, '寻源');

      tender.status = '已定标';
      tender.winnerEls = winner.supplierEls;
      tender.winnerName = winner.supplierName;
      tender.awardNoticeSent = true;
      tender.awardTime = NOW_STR();
      tender.bidders.forEach(b => {
        b.awardState = b.supplierEls === winner.supplierEls ? '中标' : '未中标';
      });

      let createdContract = null;
      if (generateContract) {
        if (!Array.isArray(next.contracts)) next.contracts = [];
        const cnNo = nextDocNo('CN', next.contracts.map(c => c.contractNo));
        createdContract = {
          id: `CN-${Date.now()}`,
          contractNo: cnNo,
          contractName: `${tender.shortTitle}采购框架合同`,
          version: 1,
          status: '新建',
          approvalStatus: '未审批',
          supplierEls: winner.supplierEls,
          supplierName: winner.supplierName,
          companyCode: tender.companyCode,
          purchaseOrg: tender.purchaseOrg,
          currency: '人民币',
          amountGross: Number(winner.totalBid) || Number(tender.budgetAmount) || 0,
          effectiveDate: TODAY,
          expiryDate: '2027-12-02',
          signMode: '电子签章(e签宝)',
          sourceDocNo: tender.tenderNo,
          buyerOwner: actor,
          createdBy: actor,
          createdDate: NOW_STR(),
          items: (tender.items || []).map((it, i) => ({
            lineNo: i + 1,
            materialCode: it.materialCode,
            materialName: it.materialName,
            qty: it.qty,
            unit: it.unit,
            priceGross: Number(winner.itemPrices?.[it.materialCode] || ((winner.totalBid || 0) / Math.max(1, it.qty * tender.items.length))).toFixed(4) * 1,
          })),
        };
        next.contracts.unshift(createdContract);
        tender.linkedContractNo = cnNo;
      }

      if (generatePrice) {
        for (const it of tender.items || []) {
          const pg = Number(winner.itemPrices?.[it.materialCode] || ((winner.totalBid || 0) / Math.max(1, it.qty * tender.items.length)));
          if (pg > 0) {
            const pcNo = nextDocNo('PC', next.priceRecords.map(p => p.recordNo));
            next.priceRecords.unshift({
              id: `PC-${Date.now()}-${it.lineNo}`,
              recordNo: pcNo,
              recordType: '标准',
              status: '生效',
              approvalStatus: '审批通过',
              supplierEls: winner.supplierEls,
              supplierName: winner.supplierName,
              purchaseOrg: tender.purchaseOrg,
              purchaseGroup: tender.purchaseGroup,
              companyCode: tender.companyCode,
              factory: it.factory || 'D01_东莞塘厦智能制造一厂',
              materialCode: it.materialCode,
              materialName: it.materialName,
              currency: '人民币',
              taxCode: 'J13',
              taxRate: 13,
              priceNet: Number((pg / 1.13).toFixed(4)),
              priceGross: Number(pg.toFixed(4)),
              priceUnit: 1,
              minOrderQty: 100,
              minPackQty: 50,
              leadDays: 10,
              validFrom: TODAY,
              validTo: '2027-12-02',
              ladderText: '招投标定标价',
              sourceDocNo: tender.tenderNo,
              remark: `由招标单 ${tender.tenderNo} 中标回写`,
              createdBy: actor,
              createdDate: NOW_STR(),
              updatedBy: actor,
              updatedDate: NOW_STR(),
              erpSync: '同步成功',
              erpMsg: 'TENDER_PC',
            });
          }
        }
      }

      // 回写关联需求池行为「招标完成」
      for (const pr of next.purchaseRequests || []) {
        for (const ln of pr.items || []) {
          if (ln.linkedTender === tender.tenderNo) ln.lineStatus = '招标完成';
        }
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/tender/award',
        content: `招标单 ${tender.tenderNo} 定标给【${winner.supplierName}】并发送中标通知书${createdContract ? `，自动生成合同 ${createdContract.contractNo}` : ''}`,
        docNo: tender.tenderNo,
        actionType: '招标定标',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: winner.supplierEls,
        title: `【中标通知书】恭喜贵司中标 ${tender.tenderNo} · ${tender.shortTitle}`,
        content: `中标金额：¥${Number(winner.totalBid || 0).toLocaleString()}，${createdContract ? `框架合同 ${createdContract.contractNo} 已同步起草。` : '请及时跟进签约。'}`,
        bizType: '招投标管理',
        actionType: '中标通知',
        route: 'tenders',
        docNo: tender.tenderNo,
      });
      return { state: next, result: { tender, contract: createdContract } };
    }

    default:
      return null;
  }
}
