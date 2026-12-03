// 审批中心（BPM源单双向回写）、个人设置持久化与平台通用动作处理器
import { appendAuditLog, NOW_STR, pushMessage } from '../auditHelpers.js';
import { applySupplierChangeToMaster } from './masterSourcingActions.js';

/**
 * 根据审批单据号自动回写源业务单据的审批状态与业务状态
 */
function syncSourceDocOnBpmDecision(next, task, decision, opinion, actor) {
  const bizNo = task?.bizNo;
  if (!bizNo) return null;
  const approved = decision === 'approve';
  const rejected = decision === 'reject';
  const reverted = decision === 'withdraw';
  const approvalText = approved ? '审批通过' : rejected ? '审批拒绝' : '审批中';

  // 1. 付款申请 (PA)
  const pa = (next.paymentApplies || []).find(p => p.paNo === bizNo || p.id === bizNo);
  if (pa) {
    pa.approvalStatus = approvalText;
    if (approved) {
      pa.status = pa.status === '新建' || pa.status === '审批中' ? '未付清' : pa.status;
    } else if (rejected) {
      pa.status = '已驳回';
    }
    return { entity: '付款申请', docNo: pa.paNo, approvalStatus: pa.approvalStatus };
  }

  // 2. 供应商准入单 (AMSM)
  const access = (next.supplierAccesses || next.supplierAccessList || []).find(a => a.accessNo === bizNo || a.id === bizNo);
  if (access) {
    access.approvalStatus = approvalText;
    if (approved) {
      access.status = '已发布';
      if (opinion) access.remark = `${access.remark ? `${access.remark}；` : ''}审批意见：${opinion}`;
      const sup = (next.suppliers || []).find(s => s.elsAccount === access.supplierEls);
      if (sup) {
        const newCatLabel = `${access.categoryCodes}_${access.categoryNames}`;
        const existing = sup.accessCategories ? sup.accessCategories.split(/[;,]/).filter(Boolean) : [];
        if (access.categoryCodes && !existing.includes(newCatLabel)) existing.push(newCatLabel);
        sup.accessCategories = existing.join(';');
        if (sup.stage !== '合格供应商') {
          sup.stage = '合格供应商';
          sup.extApprovalStatus = '审批通过';
          sup.accountGroup = '普通供应商';
          sup.erpCode = sup.erpCode || `V20260${(next.suppliers || []).length + 18}`;
        }
        sup.updatedBy = actor;
        sup.updatedDate = NOW_STR();
      }
    } else if (rejected) {
      access.status = '已发布';
      if (opinion) access.remark = `${access.remark ? `${access.remark}；` : ''}审批拒绝：${opinion}`;
    }
    access.updatedBy = actor;
    access.updatedDate = NOW_STR();
    return { entity: '供应商准入', docNo: access.accessNo, approvalStatus: access.approvalStatus };
  }

  // 3. 价格主数据 (PC)
  const pc = (next.priceRecords || []).find(p => p.recordNo === bizNo || p.id === bizNo);
  if (pc) {
    pc.approvalStatus = approvalText;
    if (approved) pc.status = '生效';
    else if (rejected) pc.status = '已驳回';
    return { entity: '价格主数据', docNo: pc.recordNo, approvalStatus: pc.approvalStatus };
  }

  // 4. 采购简式合同 (CN)
  const con = (next.contracts || []).find(c => c.contractNo === bizNo || c.id === bizNo);
  if (con) {
    con.approvalStatus = approvalText;
    if (approved && con.status === '审批中') con.status = '待供应商确认';
    else if (rejected) con.status = '已驳回';
    if (opinion) con.approvalNote = opinion;
    return { entity: '采购简式合同', docNo: con.contractNo, approvalStatus: con.approvalStatus };
  }

  // 5. 采购申请 (PR)
  const pr = (next.purchaseRequests || []).find(r => r.prNo === bizNo || r.id === bizNo);
  if (pr) {
    pr.approvalStatus = approvalText;
    if (approved && pr.status !== '已转需求') {
      pr.status = '已转需求';
      pr.items = (pr.items || []).map(line => {
        const hasPrice = (next.priceRecords || []).some(p => p.materialCode === line.materialCode && p.status === '生效');
        return { ...line, lineStatus: hasPrice ? '待订单' : '待寻源' };
      });
    } else if (rejected) {
      pr.status = '已驳回';
    }
    return { entity: '采购申请', docNo: pr.prNo, approvalStatus: pr.approvalStatus };
  }

  // 6. 采购订单 (PO)
  const po = (next.purchaseOrders || []).find(p => p.poNo === bizNo || p.id === bizNo);
  if (po) {
    po.approvalStatus = approvalText;
    if (approved && po.autoSend === '是' && po.publishStatus === '未发布') {
      po.publishStatus = '已发布';
      po.orderStatus = '待供应商确认';
    }
    return { entity: '采购订单', docNo: po.poNo, approvalStatus: po.approvalStatus };
  }

  // 7. 询价单 (PE)
  const rfq = (next.enquiries || []).find(e => e.rfqNo === bizNo || e.id === bizNo);
  if (rfq) {
    rfq.approvalStatus = approvalText;
    if (approved) rfq.resultApproval = '审批通过';
    else if (rejected) rfq.resultApproval = '审批拒绝';
    return { entity: '询价单', docNo: rfq.rfqNo, approvalStatus: rfq.approvalStatus };
  }

  // 8. 招标单 (ZB)
  const zb = (next.tenders || []).find(t => t.tenderNo === bizNo || t.id === bizNo);
  if (zb) {
    zb.approvalStatus = approvalText;
    return { entity: '招标单', docNo: zb.tenderNo, approvalStatus: approvalText };
  }

  // 9. 供应商信息变更 (SCN)
  const chg = (next.infoChanges || []).find(c => c.changeNo === bizNo || c.id === bizNo);
  if (chg) {
    chg.approvalStatus = approvalText;
    chg.status = approved ? '生效' : rejected ? '已驳回' : '待确认';
    if (approved) {
      applySupplierChangeToMaster(next, chg, actor);
    } else if (rejected && opinion) {
      chg.rejectReason = opinion;
    }
    chg.updatedBy = actor;
    chg.updatedDate = NOW_STR();
    return { entity: '供应商信息变更', docNo: chg.changeNo, approvalStatus: approvalText };
  }

  // 10. 库存对账单 (PR/SR)
  const rec = (next.reconciliations || []).find(r => r.reconNo === bizNo || r.id === bizNo);
  if (rec && !reverted) {
    rec.approvalStatus = approvalText;
    return { entity: '库存对账单', docNo: rec.reconNo, approvalStatus: approvalText };
  }

  // 11. 来料检测单 (CK)
  const ck = (next.incomingChecks || []).find(c => c.checkNo === bizNo || c.id === bizNo);
  if (ck) {
    ck.approvalStatus = approvalText;
    return { entity: '来料检测单', docNo: ck.checkNo, approvalStatus: approvalText };
  }

  // 12. 扣款单 (DC)
  const dc = (next.deductCosts || []).find(d => d.dcNo === bizNo || d.id === bizNo);
  if (dc) {
    dc.approvalStatus = approvalText;
    if (approved && (dc.status === '新建' || dc.status === '审批中')) {
      dc.status = dc.needSupplierConfirm === '是' ? '待确认' : '已确认';
    } else if (rejected) {
      dc.status = '已驳回';
    }
    return { entity: '扣款单', docNo: dc.dcNo, approvalStatus: approvalText };
  }

  return null;
}

export function handlePlatformBpmAction(next, action, actor) {
  switch (action.type) {
    case 'HANDLE_BPM_TASK': {
      const { taskId, docNo, mode = 'approve', opinion = '', transferTo = 'chenyaping_陈雅萍' } = action;
      const target = (next.bpmTasks || []).find(
        t => (taskId && t.id === taskId) || (docNo && t.bizNo === docNo && (t.box === 'todo' || t.box === 'transferred'))
      );
      if (!target) return { state: next, result: null };

      if (!Array.isArray(target.logs)) {
        target.logs = [
          {
            node: '发起提交',
            actor: target.starter || 'chenyaping_陈雅萍',
            action: '提交审批',
            opinion: target.theme || '发起审批申请',
            time: target.arriveTime || NOW_STR(),
          },
        ];
      }

      const now = NOW_STR();
      let syncInfo = null;

      if (mode === 'transfer') {
        target.box = 'transferred';
        target.transferBy = actor;
        target.transferNote = opinion || `转交 ${transferTo} 协审`;
        target.currentNode = `${transferTo} 协审`;
        target.logs.push({
          node: target.currentNode,
          actor,
          action: '转交协审',
          opinion: target.transferNote,
          time: now,
        });
      } else if (mode === 'read') {
        target.box = 'read';
        target.handleTime = now;
        target.logs.push({
          node: target.currentNode || '抄送知会',
          actor,
          action: '已阅确认',
          opinion: opinion || '已知悉',
          time: now,
        });
      } else if (mode === 'withdraw') {
        if (target.status === '已结束') {
          throw new Error('流程已结束，不支持撤销审批');
        }
        target.box = 'todo';
        target.result = '';
        target.handleTime = '';
        target.logs.push({
          node: target.currentNode || '审批节点',
          actor,
          action: '撤回审批',
          opinion: opinion || '撤回重新审核',
          time: now,
        });
        syncInfo = syncSourceDocOnBpmDecision(next, target, 'withdraw', opinion, actor);
      } else {
        const isApprove = mode === 'approve';
        target.box = 'done';
        target.result = isApprove ? '审批通过' : '审批拒绝';
        target.handleTime = now;
        target.status = '已结束';
        target.currentNode = '已结束';
        target.logs.push({
          node: '终审复核',
          actor,
          action: target.result,
          opinion: opinion || (isApprove ? '同意按流程执行' : '退回补充资料'),
          time: now,
        });
        syncInfo = syncSourceDocOnBpmDecision(next, target, isApprove ? 'approve' : 'reject', opinion, actor);
      }

      const summary = `${target.bizType} (${target.bizNo}) 执行【${target.result || mode}】${syncInfo ? `，已同步回写${syncInfo.entity}状态为「${syncInfo.approvalStatus}」` : ''}`;
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/bpm/handle',
        content: summary,
        docNo: target.bizNo,
        actionType: target.result || '审批处理',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'buyer',
        title: `【审批动态】${target.bizNo} ${target.result || '已处理'}`,
        content: summary,
        bizType: target.bizType,
        actionType: target.result || mode,
        route: target.route || 'bpmDone',
        docNo: target.bizNo,
      });

      return { state: next, result: { task: target, syncInfo } };
    }

    case 'CREATE_BPM_TASK': {
      const { bizType, bizNo, route = 'home', theme, currentNode = '供应链采购总监复核', starter } = action;
      const newTask = {
        id: `BPM-${Date.now()}`,
        box: 'todo',
        bizType: bizType || '采购业务审批',
        bizNo,
        route,
        theme: theme || `${bizType || '单据'} ${bizNo} 审批申请`,
        starter: starter || actor,
        currentNode,
        arriveTime: NOW_STR(),
        status: '流转中',
        logs: [
          {
            node: '发起提交',
            actor: starter || actor,
            action: '提交审批',
            opinion: theme || '提交审批流',
            time: NOW_STR(),
          },
        ],
      };
      if (!Array.isArray(next.bpmTasks)) next.bpmTasks = [];
      next.bpmTasks.unshift(newTask);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/bpm/start',
        content: `发起审批流程：${newTask.bizType} (${bizNo})`,
        docNo: bizNo,
        actionType: '提交审批',
      });
      return { state: next, result: newTask };
    }

    case 'UPDATE_USER_PROFILE': {
      const { accountKey, patch } = action;
      if (!next.userProfiles || typeof next.userProfiles !== 'object') next.userProfiles = {};
      const key = accountKey || actor || 'default';
      next.userProfiles[key] = {
        ...(next.userProfiles[key] || {}),
        ...patch,
        updatedAt: NOW_STR(),
      };
      appendAuditLog(next, {
        user: actor,
        method: 'POST /sys/profile/save',
        content: `更新个人设置资料（账号：${key}）`,
        actionType: '个人设置',
      });
      return { state: next, result: next.userProfiles[key] };
    }

    default:
      return null;
  }
}
