// 合同、订单协同、物流发收退货/预约/预测、凭证冲销与IQC质检/8D整改领域原子动作处理器
import {
  appendAuditLog,
  assertSupplierNotFrozen,
  nextDocNo,
  NOW_STR,
  pushMessage,
  TODAY,
} from '../auditHelpers.js';

function calcNetPrice(priceGross, taxRate = 13) {
  const rate = Number(taxRate);
  const divisor = 1 + (Number.isFinite(rate) ? rate : 13) / 100;
  return Number(((Number(priceGross) || 0) / divisor).toFixed(4));
}

function recalcPoDeliveryStatus(po) {
  if (!po?.items?.length) return;
  const active = po.items.filter(l => l.deleteFlag !== '是');
  if (!active.length) return;
  const allFull = active.every(l => (Number(l.receivedQty) || 0) >= (Number(l.orderQty) || 0));
  const anyRecv = active.some(l => (Number(l.receivedQty) || 0) > 0);
  po.deliveryStatus = allFull ? '全部收货' : anyRecv ? '部分收货' : '未交货';
}

function createBpmTaskInline(next, { bizType, bizNo, route, theme, currentNode, starter }) {
  if (!Array.isArray(next.bpmTasks)) next.bpmTasks = [];
  const exists = next.bpmTasks.find(t => t.bizNo === bizNo && (t.box === 'todo' || t.box === 'transferred'));
  if (exists) return exists;
  const task = {
    id: `BPM-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    box: 'todo',
    bizType,
    bizNo,
    route,
    theme,
    starter,
    currentNode: currentNode || '供应链采购总监复核',
    arriveTime: NOW_STR(),
    status: '流转中',
    logs: [
      {
        node: '发起提交',
        actor: starter,
        action: '提交审批',
        opinion: theme,
        time: NOW_STR(),
      },
    ],
  };
  next.bpmTasks.unshift(task);
  return task;
}

function unfreezeReturnVouchers(next, th) {
  const voucherNos = new Set();
  if (th.voucherNo) voucherNos.add(th.voucherNo);
  (th.items || []).forEach(it => { if (it.voucherNo) voucherNos.add(it.voucherNo); });
  for (const vNo of voucherNos) {
    // 仅当无其他有效退货单占用该凭证时才解冻
    const stillUsed = (next.returnOrders || []).some(other =>
      other.id !== th.id
      && !['作废', '已退回', '已完成'].includes(other.status)
      && (other.voucherNo === vNo || (other.items || []).some(it => it.voucherNo === vNo))
    );
    if (!stillUsed) {
      const vn = (next.vouchers || []).find(v => v.voucherNo === vNo);
      if (vn && vn.status === '冻结') {
        vn.status = '正常';
      }
    }
  }
}

export function handleOrderLogisticsAction(next, action, actor) {
  switch (action.type) {
    /* ==================== 1. 合同管理动作 ==================== */
    case 'SAVE_CONTRACT': {
      const { data, isNew } = action;
      if (!data) throw new Error('合同数据不能为空');
      if (data.supplierEls) assertSupplierNotFrozen(next, data.supplierEls, '合同管理');
      if (!Array.isArray(next.contracts)) next.contracts = [];
      let saved;
      if (isNew || !next.contracts.some(c => c.id === data.id)) {
        const contractNo = data.contractNo || nextDocNo('CN', next.contracts.map(c => c.contractNo));
        saved = {
          ...data,
          id: data.id || `CON-${Date.now()}`,
          contractNo,
          status: data.status || '新建',
          approvalStatus: data.approvalStatus || '未审批',
          version: Number(data.version) || 1,
          createdBy: data.createdBy || actor,
          createdDate: data.createdDate || NOW_STR(),
          clauses: data.clauses || [],
          milestones: data.milestones || [],
          attachments: data.attachments || [],
          historyLogs: [
            { version: Number(data.version) || 1, time: NOW_STR(), actor, action: '新建合同', detail: `创建合同「${data.contractName}」，总额 ${data.totalAmount || 0}` },
          ],
        };
        next.contracts.unshift(saved);
      } else {
        const idx = next.contracts.findIndex(c => c.id === data.id);
        const prev = next.contracts[idx];
        const diffs = [];
        if (prev.contractName !== data.contractName) diffs.push(`名称: ${prev.contractName} → ${data.contractName}`);
        if (Number(prev.totalAmount) !== Number(data.totalAmount)) diffs.push(`总额: ${prev.totalAmount} → ${data.totalAmount}`);
        if (prev.expiryDate !== data.expiryDate) diffs.push(`失效日期: ${prev.expiryDate} → ${data.expiryDate}`);
        saved = {
          ...prev,
          ...data,
          historyLogs: [
            ...(prev.historyLogs || []),
            { version: prev.version || 1, time: NOW_STR(), actor, action: '保存修改', detail: diffs.length ? diffs.join('；') : '更新合同条款与业务信息' },
          ],
        };
        next.contracts[idx] = saved;
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/save',
        content: `${isNew ? '新建' : '更新'}采购简式合同 ${saved.contractNo}（${saved.contractName}）`,
        docNo: saved.contractNo,
        actionType: isNew ? '新建合同' : '更新合同',
      });
      return { state: next, result: saved };
    }

    case 'SUBMIT_CONTRACT_APPROVAL': {
      const con = (next.contracts || []).find(c => c.id === action.id);
      if (!con) throw new Error('合同不存在');
      assertSupplierNotFrozen(next, con.supplierEls, '合同管理');
      con.status = '审批中';
      con.approvalStatus = '审批中';
      con.historyLogs = [
        ...(con.historyLogs || []),
        { version: con.version || 1, time: NOW_STR(), actor, action: '提交审批', detail: `提交至法务与采购总监会签审批（总额 ¥${Number(con.totalAmount || 0).toLocaleString()}）` },
      ];
      createBpmTaskInline(next, {
        bizType: '简式合同审批',
        bizNo: con.contractNo,
        route: 'contracts',
        theme: `${con.contractName} (${con.supplierName}) 合同审批`,
        currentNode: '法务合规与采购总监会签',
        starter: actor,
      });
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/submitApproval',
        content: `采购合同 ${con.contractNo} 提交审批并写入审批中心待办`,
        docNo: con.contractNo,
        actionType: '提交审批',
      });
      return { state: next, result: con };
    }

    case 'PUBLISH_CONTRACT': {
      const con = (next.contracts || []).find(c => c.id === action.id);
      if (!con) throw new Error('合同不存在');
      assertSupplierNotFrozen(next, con.supplierEls, '合同管理');
      if (con.approvalStatus === '审批中') {
        throw new Error('合同当前正在审批中，请先在审批中心完成审批通过后再发布');
      }
      con.status = '待供应商确认';
      if (con.approvalStatus === '未审批') con.approvalStatus = '无需审批';
      con.signInitiated = '是';
      con.signStatus = con.isESign === '是' ? '待乙方签章' : '待线下签署';
      con.returnReason = '';
      con.historyLogs = [
        ...(con.historyLogs || []),
        { version: con.version || 1, time: NOW_STR(), actor, action: '发布/发起签署', detail: `已发送至供应商 ${con.supplierName}（${con.supplierEls}）在线确认签章` },
      ];
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/publish',
        content: `发布采购合同 ${con.contractNo} (V${con.version}) 至供应商 ${con.supplierName}`,
        docNo: con.contractNo,
        actionType: '发布合同',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: con.supplierEls,
        title: `【合同待确认签章】${con.contractNo} ${con.contractName}`,
        content: `强盛科技已下发合同 V${con.version}，请核对条款并完成电子签章确认。`,
        bizType: '采购合同',
        actionType: '发起签署',
        route: 'contracts',
        docNo: con.contractNo,
      });
      return { state: next, result: con };
    }

    case 'UPGRADE_CONTRACT_VERSION': {
      const { id, patch = {}, reason = '条款修订升版' } = action;
      const con = (next.contracts || []).find(c => c.id === id);
      if (!con) throw new Error('合同不存在');
      const oldVer = Number(con.version) || 1;
      const diffs = [];
      if (patch.totalAmount !== undefined && Number(patch.totalAmount) !== Number(con.totalAmount)) {
        diffs.push(`含税总额: ${con.totalAmount} → ${patch.totalAmount}`);
      }
      if (patch.expiryDate && patch.expiryDate !== con.expiryDate) {
        diffs.push(`失效日期: ${con.expiryDate} → ${patch.expiryDate}`);
      }
      if (patch.contractDesc !== undefined && patch.contractDesc !== con.contractDesc) {
        diffs.push(`摘要调整`);
      }
      Object.assign(con, patch);
      con.version = oldVer + 1;
      con.status = '新建';
      con.approvalStatus = '未审批';
      con.signInitiated = '否';
      con.signStatus = '未签署';
      con.returnReason = '';
      con.historyLogs = [
        ...(con.historyLogs || []),
        { version: con.version, time: NOW_STR(), actor, action: `合同变更升版 V${oldVer}→V${con.version}`, detail: `${reason}${diffs.length ? `（${diffs.join('；')}）` : ''}` },
      ];
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/upgrade',
        content: `采购合同 ${con.contractNo} 变更升版 V${oldVer}→V${con.version}：${reason}`,
        docNo: con.contractNo,
        actionType: '合同升版',
      });
      return { state: next, result: con };
    }

    case 'ARCHIVE_CONTRACT': {
      const con = (next.contracts || []).find(c => c.id === action.id);
      if (!con) throw new Error('合同不存在');
      con.status = '已归档';
      con.signStatus = '双方已签署';
      con.historyLogs = [
        ...(con.historyLogs || []),
        { version: con.version || 1, time: NOW_STR(), actor, action: '合同归档生效', detail: '双签完毕，正式归档进入履约周期' },
      ];
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/archive',
        content: `合同 ${con.contractNo} 完成归档生效`,
        docNo: con.contractNo,
        actionType: '合同归档',
      });
      return { state: next, result: con };
    }

    case 'VOID_CONTRACT': {
      const { id, reason = '业务作废' } = action;
      const con = (next.contracts || []).find(c => c.id === id);
      if (!con) throw new Error('合同不存在');
      con.status = '作废';
      con.historyLogs = [
        ...(con.historyLogs || []),
        { version: con.version || 1, time: NOW_STR(), actor, action: '合同作废', detail: reason },
      ];
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/void',
        content: `合同 ${con.contractNo} 已作废（原因：${reason}）`,
        docNo: con.contractNo,
        actionType: '作废合同',
      });
      return { state: next, result: con };
    }

    case 'DELETE_CONTRACT': {
      const con = (next.contracts || []).find(c => c.id === action.id);
      if (!con) throw new Error('合同不存在');
      if (con.status !== '新建') throw new Error('仅「新建」状态的草稿合同允许删除');
      next.contracts = next.contracts.filter(c => c.id !== action.id);
      appendAuditLog(next, {
        user: actor,
        method: 'DELETE /srm/contract',
        content: `删除新建草稿合同 ${con.contractNo}`,
        docNo: con.contractNo,
        actionType: '删除合同',
      });
      return { state: next, result: { deletedId: action.id } };
    }

    case 'SUPPLIER_CONFIRM_CONTRACT': {
      const con = (next.contracts || []).find(c => c.id === action.id);
      if (!con) throw new Error('合同不存在');
      if (con.status !== '待供应商确认') throw new Error('仅「待供应商确认」状态合同允许签署确认');
      con.status = '已归档';
      con.signStatus = '双方已签署';
      con.returnReason = '';
      con.historyLogs = [
        ...(con.historyLogs || []),
        { version: con.version || 1, time: NOW_STR(), actor, action: '供应商签章确认', detail: '乙方在线完成e签宝数字证书签章，合同正式生效归档' },
      ];
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/supplierConfirm',
        content: `供应商 ${con.supplierName} 已确认并电子签章合同 ${con.contractNo}`,
        docNo: con.contractNo,
        actionType: '合同签章确认',
      });
      pushMessage(next, {
        senderEls: con.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【合同已双签归档】${con.supplierName} 已签署 ${con.contractNo}`,
        content: `合同《${con.contractName}》已完成双签并自动归档生效。`,
        bizType: '采购合同',
        actionType: '双签归档',
        route: 'contracts',
        docNo: con.contractNo,
      });
      return { state: next, result: con };
    }

    case 'SUPPLIER_RETURN_CONTRACT': {
      const { id, reason } = action;
      const con = (next.contracts || []).find(c => c.id === id);
      if (!con) throw new Error('合同不存在');
      if (!String(reason || '').trim()) throw new Error('退回合同必须填写具体退回原因');
      con.status = '供应商退回';
      con.signStatus = '未签署';
      con.returnReason = String(reason).trim();
      con.historyLogs = [
        ...(con.historyLogs || []),
        { version: con.version || 1, time: NOW_STR(), actor, action: '供应商退回', detail: `退回原因：${con.returnReason}` },
      ];
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/contract/supplierReturn',
        content: `供应商退回合同 ${con.contractNo}，原因：${con.returnReason}`,
        docNo: con.contractNo,
        actionType: '供方退回合同',
      });
      pushMessage(next, {
        senderEls: con.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【合同被供应商退回】${con.contractNo}`,
        content: `退回原因：${con.returnReason}，请进入合同详情协商升版后重发。`,
        bizType: '采购合同',
        actionType: '供方退回',
        route: 'contracts',
        docNo: con.contractNo,
      });
      return { state: next, result: con };
    }

    /* ==================== 2. 采购/销售订单与交货计划动作 ==================== */
    case 'SAVE_PO_DRAFT': {
      const { data, isNew, validatePlans = false } = action;
      if (!data) throw new Error('订单数据不能为空');
      if (data.supplierEls) assertSupplierNotFrozen(next, data.supplierEls, '采购订单');
      const normItems = (data.items || []).map((it, idx) => {
        const taxRate = Number(it.taxRate ?? (it.taxCode === 'J9' ? 9 : it.taxCode === 'J6' ? 6 : it.taxCode === 'J0' ? 0 : 13));
        const priceGross = Number(it.priceGross) || 0;
        return {
          ...it,
          lineNo: Number(it.lineNo) || idx + 1,
          taxRate,
          priceGross,
          priceNet: calcNetPrice(priceGross, taxRate),
          orderQty: Number(it.orderQty) || 0,
          shippedQty: Number(it.shippedQty) || 0,
          receivedQty: Number(it.receivedQty) || 0,
          deleteFlag: it.deleteFlag || '否',
          closeFlag: it.closeFlag || '否',
          freezeFlag: it.freezeFlag || '未冻结',
        };
      });
      let normPlans = Array.isArray(data.deliveryPlans) ? data.deliveryPlans.map(p => ({ ...p })) : [];
      if (!normPlans.length && normItems.length) {
        normPlans = normItems.map(it => ({
          planNo: `DP-${Date.now().toString().slice(-3)}-${it.lineNo}`,
          lineNo: it.lineNo,
          reqDate: it.reqDate || TODAY,
          planDate: it.reqDate || TODAY,
          planQty: it.orderQty,
          undeliveredQty: Math.max(0, it.orderQty - it.receivedQty),
          firstCommitDate: it.reqDate || TODAY,
          firstCommitQty: it.orderQty,
          receivedQty: it.receivedQty || 0,
          inTransitQty: 0,
          confirmStatus: data.orderStatus || '新建',
          supplierRemark: '',
          buyerRemark: '',
        }));
      }
      if (validatePlans) {
        for (const it of normItems.filter(l => l.deleteFlag !== '是')) {
          const linePlans = normPlans.filter(p => p.lineNo === it.lineNo);
          if (linePlans.length > 0) {
            const sumQty = linePlans.reduce((s, p) => s + (Number(p.planQty) || 0), 0);
            if (Math.abs(sumQty - it.orderQty) > 0.0001) {
              throw new Error(`行${it.lineNo}（${it.materialCode}）交货计划合计数量(${sumQty})与订单数量(${it.orderQty})不一致，请核对后再保存`);
            }
          }
        }
      }
      let saved;
      if (isNew || !next.purchaseOrders.some(p => p.id === data.id)) {
        const poNo = data.poNo || nextDocNo('PO', next.purchaseOrders.map(p => p.poNo));
        saved = {
          ...data,
          id: data.id || `PO-${Date.now()}`,
          poNo,
          poDate: data.poDate || TODAY,
          version: Number(data.version) || 1,
          orderStatus: data.orderStatus || '新建',
          publishStatus: data.publishStatus || '未发布',
          deliveryStatus: data.deliveryStatus || '未交货',
          approvalStatus: data.needApproval === '是' ? '未审批' : (data.approvalStatus || '无需审批'),
          frozenFlag: data.frozenFlag || '未冻结',
          erpSync: data.erpSync || '待推送ERP',
          items: normItems,
          deliveryPlans: normPlans,
          bomItems: data.bomItems || [],
          feeItems: data.feeItems || [],
          attachments: data.attachments || [],
          changeLogs: data.changeLogs || [],
        };
        next.purchaseOrders.unshift(saved);
      } else {
        const idx = next.purchaseOrders.findIndex(p => p.id === data.id);
        saved = {
          ...next.purchaseOrders[idx],
          ...data,
          items: normItems,
          deliveryPlans: normPlans,
        };
        next.purchaseOrders[idx] = saved;
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/order/save',
        content: `${isNew ? '新建' : '保存'}采购订单 ${saved.poNo}（共 ${saved.items.length} 行）`,
        docNo: saved.poNo,
        actionType: isNew ? '新建订单' : '保存订单',
      });
      return { state: next, result: saved };
    }

    case 'SUBMIT_PO_APPROVAL': {
      const po = next.purchaseOrders.find(p => p.id === action.id);
      if (!po) throw new Error('采购订单不存在');
      assertSupplierNotFrozen(next, po.supplierEls, '采购订单');
      po.needApproval = '是';
      po.approvalStatus = '审批中';
      createBpmTaskInline(next, {
        bizType: '采购订单审批',
        bizNo: po.poNo,
        route: 'purchaseOrders',
        theme: `${po.poNo} ${po.title} (${po.supplierName}) 订单审批`,
        currentNode: '供应链采购总监复核',
        starter: actor,
      });
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/order/submitApproval',
        content: `采购订单 ${po.poNo} 提交审批并写入审批中心待办`,
        docNo: po.poNo,
        actionType: '提交审批',
      });
      return { state: next, result: po };
    }

    case 'START_PO_VERSION_UPGRADE': {
      const po = next.purchaseOrders.find(p => p.id === action.id);
      if (!po) throw new Error('采购订单不存在');
      if (po.publishStatus === '未发布') throw new Error('未发布草稿订单可直接编辑，无需更新版本');
      if (!po.pendingVersionSnapshot) {
        po.pendingVersionSnapshot = structuredClone({
          version: po.version || 1,
          savedAt: NOW_STR(),
          buyerRemark: po.buyerRemark || '',
          paymentTerms: po.paymentTerms || '',
          items: po.items,
        });
      }
      po.orderStatus = '变更中';
      po.publishStatus = '变更未发布';
      po.frozenFlag = '已冻结';
      po.items.forEach(i => { i.freezeFlag = '已冻结'; });
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/order/startUpgrade',
        content: `采购订单 ${po.poNo} 启动版本变更（V${po.version} 临时冻结，待修改后变更发布）`,
        docNo: po.poNo,
        actionType: '启动升版',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: po.supplierEls,
        title: `【订单变更中/临时冻结】${po.poNo}`,
        content: `采购方正在对 ${po.poNo} 进行版本变更，变更发布前请暂缓操作。`,
        bizType: '销售订单',
        actionType: '变更中',
        route: 'purchaseOrders',
        docNo: po.poNo,
      });
      return { state: next, result: po };
    }

    case 'PUBLISH_PO': {
      const po = next.purchaseOrders.find(p => p.id === action.id);
      if (po) {
        assertSupplierNotFrozen(next, po.supplierEls, '采购订单');
        if (po.needApproval === '是' && po.approvalStatus !== '审批通过' && !action.force) {
          throw new Error('该订单已开启审批流，请先提交审批并待审批通过后再发布');
        }
        const isVersionChange = Boolean(po.pendingVersionSnapshot) || po.orderStatus === '变更中' || po.publishStatus === '变更未发布';
        if (isVersionChange) {
          const oldVer = Number(po.version) || 1;
          const snap = po.pendingVersionSnapshot || {
            version: oldVer,
            savedAt: NOW_STR(),
            buyerRemark: po.buyerRemark || '',
            paymentTerms: po.paymentTerms || '',
            items: structuredClone(po.items),
          };
          po.version = oldVer + 1;
          po.prevVersionSnapshot = snap;
          if (!Array.isArray(po.changeLogs)) po.changeLogs = [];
          for (const it of po.items) {
            const oldIt = (snap.items || []).find(o => o.lineNo === it.lineNo);
            if (!oldIt) {
              po.changeLogs.unshift({
                seq: po.changeLogs.length + 1, lineNo: it.lineNo, field: '新增订单行',
                changeType: `版本升版V${oldVer}→V${po.version}`, oldVal: '—', newVal: `${it.materialCode} × ${it.orderQty}`,
                materialCode: it.materialCode, materialDesc: it.materialName, time: NOW_STR(), actor, side: '采购方',
              });
            } else {
              if (Number(oldIt.orderQty) !== Number(it.orderQty)) {
                po.changeLogs.unshift({
                  seq: po.changeLogs.length + 1, lineNo: it.lineNo, field: '订单数量',
                  changeType: `版本升版V${oldVer}→V${po.version}`, oldVal: String(oldIt.orderQty), newVal: String(it.orderQty),
                  materialCode: it.materialCode, materialDesc: it.materialName, time: NOW_STR(), actor, side: '采购方',
                });
              }
              if (Number(oldIt.priceGross) !== Number(it.priceGross)) {
                po.changeLogs.unshift({
                  seq: po.changeLogs.length + 1, lineNo: it.lineNo, field: '含税单价',
                  changeType: `版本升版V${oldVer}→V${po.version}`, oldVal: Number(oldIt.priceGross).toFixed(4), newVal: Number(it.priceGross).toFixed(4),
                  materialCode: it.materialCode, materialDesc: it.materialName, time: NOW_STR(), actor, side: '采购方',
                });
              }
              if (oldIt.reqDate !== it.reqDate) {
                po.changeLogs.unshift({
                  seq: po.changeLogs.length + 1, lineNo: it.lineNo, field: '需求交期',
                  changeType: `版本升版V${oldVer}→V${po.version}`, oldVal: oldIt.reqDate, newVal: it.reqDate,
                  materialCode: it.materialCode, materialDesc: it.materialName, time: NOW_STR(), actor, side: '采购方',
                });
              }
            }
          }
          delete po.pendingVersionSnapshot;
          po.publishStatus = '变更已发布';
        } else {
          po.publishStatus = po.version > 1 ? '变更已发布' : '已发布';
        }
        po.orderStatus = '待供应商确认';
        po.frozenFlag = '未冻结';
        po.items.forEach(i => {
          if (i.deleteFlag === '是' || i.closeFlag === '是') return;
          i.lineStatus = '待供应商确认';
          i.publishStatus = po.publishStatus;
          i.freezeFlag = '未冻结';
          i.rejectReason = '';
        });
        po.deliveryPlans.forEach(dp => { dp.confirmStatus = '待供应商确认'; });
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/order/publish',
          content: `发布采购订单 ${po.poNo} (V${po.version}，${po.publishStatus}) 至供应商 ${po.supplierName} (${po.supplierEls})`,
          docNo: po.poNo,
          actionType: isVersionChange ? '变更发布' : '发布订单',
        });
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: po.supplierEls,
          title: `【订单${isVersionChange ? '升版变更发布' : '已发布'}】采购订单 ${po.poNo} (V${po.version}) 待贵司确认`,
          content: `${po.title}，共 ${po.items.length} 行物料，请及时核对交期与单价并确认。`,
          bizType: '销售订单',
          actionType: po.publishStatus,
          route: 'purchaseOrders',
          docNo: po.poNo,
        });
      }
      return { state: next, result: po || null };
    }

    case 'SUPPLIER_CONFIRM_PO': {
      const { id, lineNos, updatedPlans, sellerRemark } = action;
      const po = next.purchaseOrders.find(p => p.id === id);
      if (po) {
        assertSupplierNotFrozen(next, po.supplierEls, '采购订单');
        if (po.frozenFlag === '已冻结' || po.orderStatus === '变更中') {
          throw new Error('订单当前处于变更冻结状态，请等待采购方变更发布后再确认');
        }
        const targets = lineNos?.length ? lineNos : po.items.filter(i => i.deleteFlag !== '是' && i.closeFlag !== '是').map(i => i.lineNo);
        if (Array.isArray(updatedPlans) && updatedPlans.length) {
          // 校验拆批合计数不偏离订单行数量
          for (const lno of targets) {
            const line = po.items.find(i => i.lineNo === lno);
            const lPlans = updatedPlans.filter(p => p.lineNo === lno);
            if (line && lPlans.length) {
              const sum = lPlans.reduce((s, p) => s + (Number(p.planQty) || 0), 0);
              if (Math.abs(sum - Number(line.orderQty)) > 0.0001) {
                throw new Error(`行${lno}拆分交货计划合计(${sum})须等于订单数量(${line.orderQty})`);
              }
            }
          }
          po.deliveryPlans = updatedPlans.map(p => ({ ...p }));
        }
        if (sellerRemark !== undefined) po.sellerRemark = sellerRemark;

        po.items.forEach(i => {
          if (targets.includes(i.lineNo)) {
            i.lineStatus = '已确认';
            i.rejectReason = '';
            i.respParty = '';
            i.respReason = '';
          }
        });
        const activeItems = po.items.filter(i => i.deleteFlag !== '是' && i.closeFlag !== '是');
        const allOk = activeItems.length > 0 && activeItems.every(i => i.lineStatus === '已确认');
        po.orderStatus = allOk ? '已确认' : '部分确认';
        po.deliveryPlans.forEach(dp => {
          if (targets.includes(dp.lineNo)) {
            dp.confirmStatus = '已确认';
            dp.undeliveredQty = Math.max(0, (Number(dp.planQty) || 0) - (Number(dp.receivedQty) || 0));
          }
        });
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/order/supplierConfirm',
          content: `供应商 ${po.supplierName} 确认订单 ${po.poNo}（行号：${targets.join(',')}，交货计划共 ${po.deliveryPlans.length} 批），整单状态：${po.orderStatus}`,
          docNo: po.poNo,
          actionType: po.orderStatus,
        });
        pushMessage(next, {
          senderEls: po.supplierEls,
          sender: actor,
          receiverRole: 'buyer',
          title: `【订单已确认】${po.supplierName} 已确认订单 ${po.poNo}`,
          content: `当前订单状态：${po.orderStatus}，可进入交货计划/送货通知执行发运。`,
          bizType: '采购订单',
          actionType: '供方确认',
          route: 'purchaseOrders',
          docNo: po.poNo,
        });
      }
      return { state: next, result: po || null };
    }

    case 'SUPPLIER_REJECT_PO_LINES': {
      const { id, lineNos = [], rejectReason, respParty, respReason, splitPlans, lineRejections, sellerRemark } = action;
      const po = next.purchaseOrders.find(p => p.id === id);
      if (po) {
        if (po.frozenFlag === '已冻结' || po.orderStatus === '变更中') {
          throw new Error('订单当前处于变更冻结状态，无法执行按行拒绝');
        }
        const entries = Array.isArray(lineRejections) && lineRejections.length
          ? lineRejections
          : lineNos.map(lno => ({ lineNo: lno, rejectReason, respParty, respReason }));

        if (!entries.length) throw new Error('请至少勾选一行订单明细执行拒绝');
        if (sellerRemark !== undefined) po.sellerRemark = sellerRemark;
        if (!Array.isArray(po.changeLogs)) po.changeLogs = [];

        let hasDateReject = false;
        let hasHardReject = false;

        for (const ent of entries) {
          const item = po.items.find(i => i.lineNo === ent.lineNo);
          if (!item) continue;
          if (item.lineStatus === '已确认' || (Number(item.receivedQty) || 0) > 0) {
            throw new Error(`行${item.lineNo} 已确认或已产生收货，禁止再拒绝`);
          }
          const rsn = ent.rejectReason || '拒绝交期';
          const isDate = rsn === '拒绝交期';
          if (isDate) hasDateReject = true;
          else hasHardReject = true;
          item.lineStatus = isDate ? '待采购确认' : '供应商已拒绝';
          item.rejectReason = rsn;
          item.respParty = ent.respParty || '';
          item.respReason = ent.respReason || '';
          po.changeLogs.unshift({
            seq: po.changeLogs.length + 1,
            lineNo: item.lineNo,
            field: isDate ? '交期异议/拆批' : '行项目拒绝',
            changeType: rsn,
            oldVal: item.reqDate,
            newVal: `${ent.respParty || ''} ${ent.respReason || rsn}`.trim(),
            materialCode: item.materialCode,
            materialDesc: item.materialName,
            time: NOW_STR(),
            actor,
            side: '供应商',
          });
        }

        if (splitPlans?.length) {
          po.deliveryPlans = splitPlans.map(p => ({ ...p }));
        }
        const dateRejectLineNos = entries.filter(e => (e.rejectReason || '拒绝交期') === '拒绝交期').map(e => e.lineNo);
        if (dateRejectLineNos.length) {
          po.deliveryPlans.forEach(dp => {
            if (dateRejectLineNos.includes(dp.lineNo)) {
              dp.confirmStatus = '待采购确认';
            }
          });
        }

        po.orderStatus = hasDateReject && !hasHardReject ? '待采购确认' : '供应商已拒绝';
        const touchedLines = entries.map(e => e.lineNo);
        const summaryReason = entries.map(e => `行${e.lineNo}:${e.rejectReason}`).join('；');
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/order/supplierReject',
          content: `供应商按行拒绝订单 ${po.poNo}（${summaryReason}）`,
          docNo: po.poNo,
          actionType: '供方拒绝',
        });
        pushMessage(next, {
          senderEls: po.supplierEls,
          sender: actor,
          receiverRole: 'buyer',
          title: `【订单异议/拒绝】${po.poNo} 行${touchedLines.join(',')}`,
          content: `${summaryReason}，请及时沟通协商或升版发布。`,
          bizType: '采购订单',
          actionType: '按行拒绝',
          route: 'purchaseOrders',
          docNo: po.poNo,
        });
      }
      return { state: next, result: po || null };
    }

    case 'SUPPLIER_RETURN_WHOLE_PO': {
      const { id, reason } = action;
      const po = next.purchaseOrders.find(p => p.id === id);
      if (!po) throw new Error('销售订单不存在');
      if (!String(reason || '').trim()) throw new Error('整单退回须填写退回说明');
      if (po.items.some(i => (Number(i.shippedQty) || 0) > 0 || (Number(i.receivedQty) || 0) > 0)) {
        throw new Error('订单已存在发货或收货记录，禁止整单退回');
      }
      if (po.orderStatus === '已确认') {
        throw new Error('已确认订单不支持直接退回，请联系采购方发起版本变更');
      }
      po.orderStatus = '供应商已拒绝';
      po.sellerRemark = String(reason).trim();
      po.items.forEach(i => {
        i.lineStatus = '供应商已拒绝';
        i.rejectReason = '整单退回';
        i.respReason = po.sellerRemark;
      });
      po.deliveryPlans.forEach(dp => { dp.confirmStatus = '供应商已拒绝'; });
      if (!Array.isArray(po.changeLogs)) po.changeLogs = [];
      po.changeLogs.unshift({
        seq: po.changeLogs.length + 1,
        lineNo: 0,
        field: '整单退回',
        changeType: '供应商退回',
        oldVal: '待供应商确认',
        newVal: po.sellerRemark,
        materialCode: 'ALL',
        materialDesc: po.title,
        time: NOW_STR(),
        actor,
        side: '供应商',
      });
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/order/supplierReturnWhole',
        content: `供应商整单退回订单 ${po.poNo}，原因：${po.sellerRemark}`,
        docNo: po.poNo,
        actionType: '整单退回',
      });
      pushMessage(next, {
        senderEls: po.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【订单整单退回】${po.supplierName} 退回 ${po.poNo}`,
        content: `退回原因：${po.sellerRemark}，请调整后重新升版发布。`,
        bizType: '采购订单',
        actionType: '整单退回',
        route: 'purchaseOrders',
        docNo: po.poNo,
      });
      return { state: next, result: po };
    }

    case 'BUYER_UPGRADE_PO_VERSION': {
      const { id, newReqDate, newPriceGross, lineUpdates, note } = action;
      const po = next.purchaseOrders.find(p => p.id === id);
      if (po) {
        assertSupplierNotFrozen(next, po.supplierEls, '采购订单');
        const oldVer = Number(po.version) || 1;
        po.prevVersionSnapshot = structuredClone({
          version: oldVer,
          savedAt: NOW_STR(),
          buyerRemark: po.buyerRemark || '',
          paymentTerms: po.paymentTerms || '',
          items: po.items,
        });
        po.version = oldVer + 1;
        po.orderStatus = '待供应商确认';
        po.publishStatus = '变更已发布';
        po.frozenFlag = '未冻结';
        delete po.pendingVersionSnapshot;
        if (!Array.isArray(po.changeLogs)) po.changeLogs = [];

        po.items.forEach(i => {
          const upd = Array.isArray(lineUpdates) ? lineUpdates.find(u => u.lineNo === i.lineNo) : null;
          const oldDate = i.reqDate;
          const oldPrice = i.priceGross;
          const oldQty = i.orderQty;
          const nextDate = upd?.reqDate || newReqDate;
          const nextPrice = upd?.priceGross !== undefined && upd.priceGross !== '' ? Number(upd.priceGross) : (newPriceGross ? Number(newPriceGross) : null);
          const nextQty = upd?.orderQty !== undefined && upd.orderQty !== '' ? Number(upd.orderQty) : null;

          if (nextDate) i.reqDate = nextDate;
          if (nextPrice !== null && Number.isFinite(nextPrice) && nextPrice > 0) {
            i.priceGross = nextPrice;
            i.priceNet = calcNetPrice(nextPrice, i.taxRate);
          }
          if (nextQty !== null && Number.isFinite(nextQty) && nextQty > 0) {
            i.orderQty = nextQty;
            const lPlans = po.deliveryPlans.filter(dp => dp.lineNo === i.lineNo);
            if (lPlans.length === 1) {
              lPlans[0].planQty = nextQty;
              lPlans[0].undeliveredQty = Math.max(0, nextQty - (Number(lPlans[0].receivedQty) || 0));
            }
          }
          i.lineStatus = '待供应商确认';
          i.publishStatus = '变更已发布';
          i.freezeFlag = '未冻结';
          i.rejectReason = '';
          i.respParty = '';
          i.respReason = '';

          const changeDesc = [];
          if (nextDate && nextDate !== oldDate) changeDesc.push(`交期 ${oldDate}→${nextDate}`);
          if (nextPrice !== null && nextPrice !== oldPrice) changeDesc.push(`含税价 ${oldPrice}→${nextPrice}`);
          if (nextQty !== null && nextQty !== oldQty) changeDesc.push(`数量 ${oldQty}→${nextQty}`);
          po.changeLogs.unshift({
            seq: po.changeLogs.length + 1,
            lineNo: i.lineNo,
            field: changeDesc.length ? changeDesc.map(c => c.split(' ')[0]).join('/') : '交期/版本更新',
            changeType: `V${oldVer}→V${po.version}`,
            oldVal: oldDate,
            newVal: `${i.reqDate}${changeDesc.length ? ` [${changeDesc.join(', ')}]` : ''} (${note || '协商升版'})`,
            materialCode: i.materialCode,
            materialDesc: i.materialName,
            time: NOW_STR(),
            actor,
            side: '采购方',
          });
        });
        po.deliveryPlans.forEach(dp => {
          dp.confirmStatus = '待供应商确认';
          const parentLine = po.items.find(i => i.lineNo === dp.lineNo);
          if (parentLine && (newReqDate || lineUpdates?.some(u => u.lineNo === dp.lineNo && u.reqDate))) {
            dp.reqDate = parentLine.reqDate;
          }
        });
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/order/upgradeVersion',
          content: `采购订单 ${po.poNo} 升版 V${oldVer}→V${po.version} 并变更发布（${note || '协商升版'}）`,
          docNo: po.poNo,
          actionType: '订单升版',
        });
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: po.supplierEls,
          title: `【订单升版发布】${po.poNo} 已升级至 V${po.version}`,
          content: `变更说明：${note || '交期/单价调整'}，请核对版本差异并重新确认。`,
          bizType: '销售订单',
          actionType: '变更已发布',
          route: 'purchaseOrders',
          docNo: po.poNo,
        });
      }
      return { state: next, result: po || null };
    }

    case 'TOGGLE_PO_FLAG': {
      const { id, mode, reason = '' } = action; // mode: 'freeze'|'unfreeze'|'close'|'delete'
      const po = next.purchaseOrders.find(p => p.id === id);
      if (!po) throw new Error('采购订单不存在');
      if (mode === 'delete') {
        if (po.publishStatus !== '未发布' || po.orderStatus !== '新建') {
          throw new Error('仅「新建且未发布」状态的草稿订单允许删除');
        }
        next.purchaseOrders = next.purchaseOrders.filter(p => p.id !== id);
        appendAuditLog(next, { user: actor, method: 'DELETE /srm/order', content: `删除草稿订单 ${po.poNo}`, docNo: po.poNo, actionType: '删除订单' });
        return { state: next, result: { deletedId: id } };
      }
      if (mode === 'freeze') {
        po.frozenFlag = '已冻结';
        po.items.forEach(i => { i.freezeFlag = '已冻结'; });
      } else if (mode === 'unfreeze') {
        po.frozenFlag = '未冻结';
        po.items.forEach(i => { i.freezeFlag = '未冻结'; });
      } else if (mode === 'close') {
        const hasInTransit = (next.deliveryNotes || []).some(dn =>
          ['发货在途', '已到货'].includes(dn.status) && dn.items.some(it => it.po_no === po.poNo)
        );
        if (hasInTransit) throw new Error(`订单 ${po.poNo} 尚有在途/待收货ASN，无法直接关闭`);
        po.orderStatus = '已关闭';
        po.items.forEach(i => { i.closeFlag = '是'; i.lineStatus = '已关闭'; });
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/order/flag',
        content: `采购订单 ${po.poNo} 执行【${mode}】${reason ? `（${reason}）` : ''}`,
        docNo: po.poNo,
        actionType: mode === 'close' ? '关闭订单' : mode === 'freeze' ? '冻结订单' : '解冻订单',
      });
      return { state: next, result: po };
    }

    case 'BUYER_DECIDE_ORDER_ITEMS': {
      const { targets = [], accept = true, reason = '' } = action; // targets: [{ poId, lineNo }]
      if (!targets.length) throw new Error('请勾选需要批复的订单行');
      if (!accept && !String(reason || '').trim()) throw new Error('驳回订单行异议必须填写驳回说明');
      const touched = [];
      for (const { poId, lineNo } of targets) {
        const po = next.purchaseOrders.find(p => p.id === poId);
        const line = po?.items.find(i => i.lineNo === lineNo);
        if (!po || !line) continue;
        if (!accept && (line.lineStatus === '已确认' || (Number(line.receivedQty) || 0) > 0)) {
          throw new Error(`${po.poNo} 行${lineNo} 已确认或已收货，禁止执行拒绝`);
        }
        if (accept) {
          line.lineStatus = '已确认';
          line.rejectReason = '';
          const lPlans = po.deliveryPlans.filter(dp => dp.lineNo === lineNo);
          lPlans.forEach(dp => {
            dp.confirmStatus = '已确认';
            if (reason) dp.buyerRemark = reason;
          });
          if (lPlans.length) {
            const latestPlanDate = lPlans.map(p => p.planDate).filter(Boolean).sort().at(-1);
            if (latestPlanDate) line.reqDate = latestPlanDate;
          }
          const active = po.items.filter(i => i.deleteFlag !== '是' && i.closeFlag !== '是');
          po.orderStatus = active.every(i => i.lineStatus === '已确认') ? '已确认' : '部分确认';
        } else {
          line.lineStatus = '待供应商确认';
          po.deliveryPlans.filter(dp => dp.lineNo === lineNo).forEach(dp => {
            dp.confirmStatus = '待供应商确认';
            dp.buyerRemark = `采购驳回：${reason}`;
          });
          po.orderStatus = '待供应商确认';
        }
        touched.push(`${po.poNo}#${lineNo}`);
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: po.supplierEls,
          title: `【订单行批复】${po.poNo} 行${lineNo} ${accept ? '采购已同意确认' : '采购已驳回重商'}`,
          content: reason || (accept ? '采购方已同意贵司交期安排，请按计划排产发运。' : '请重新核对交期并回复。'),
          bizType: '销售订单',
          actionType: accept ? '采购确认' : '采购驳回',
          route: 'purchaseOrders',
          docNo: po.poNo,
        });
      }
      if (touched.length) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/orderItem/decide',
          content: `采购批复订单行（${accept ? '同意确认' : '驳回重商'}）：${touched.join(', ')}${reason ? `，说明：${reason}` : ''}`,
          docNo: touched[0].split('#')[0],
          actionType: accept ? '批复确认' : '批复驳回',
        });
      }
      return { state: next, result: touched };
    }

    case 'DECIDE_DELIVERY_PLANS': {
      const { targets = [], accept = true, reason = '' } = action; // targets: [{ poId, planNo }]
      if (!targets.length) throw new Error('请勾选需要处理的交货计划行');
      if (!accept && !String(reason || '').trim()) throw new Error('拒绝交货计划须填写原因');
      const touched = [];
      for (const { poId, planNo } of targets) {
        const po = next.purchaseOrders.find(p => p.id === poId);
        const dp = po?.deliveryPlans.find(p => p.planNo === planNo);
        if (!po || !dp) continue;
        if (!accept && (dp.confirmStatus === '已确认' || (Number(dp.receivedQty) || 0) > 0 || (Number(dp.inTransitQty) || 0) > 0)) {
          throw new Error(`交货计划 ${planNo} 已确认或已有在途/收货量，禁止拒绝`);
        }
        dp.confirmStatus = accept ? '已确认' : '待供应商确认';
        if (reason) dp.buyerRemark = accept ? reason : `采购驳回：${reason}`;
        const siblings = po.deliveryPlans.filter(p => p.lineNo === dp.lineNo);
        const line = po.items.find(i => i.lineNo === dp.lineNo);
        if (line && siblings.every(p => p.confirmStatus === '已确认')) {
          line.lineStatus = '已确认';
          line.rejectReason = '';
          const active = po.items.filter(i => i.deleteFlag !== '是' && i.closeFlag !== '是');
          po.orderStatus = active.every(i => i.lineStatus === '已确认') ? '已确认' : '部分确认';
        }
        touched.push(planNo);
      }
      if (touched.length) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/deliveryPlan/decide',
          content: `交货计划批复（${accept ? '确认通过' : '退回重排'}）：${touched.join(', ')}${reason ? `（${reason}）` : ''}`,
          docNo: touched[0],
          actionType: accept ? '确认计划' : '驳回计划',
        });
      }
      return { state: next, result: touched };
    }

    case 'UPDATE_DELIVERY_PLAN': {
      const { poId, planNo, patch = {} } = action;
      const po = next.purchaseOrders.find(p => p.id === poId);
      const dp = po?.deliveryPlans.find(p => p.planNo === planNo);
      if (!po || !dp) throw new Error('交货计划不存在');
      const nextQty = patch.planQty !== undefined ? Number(patch.planQty) : Number(dp.planQty);
      if (!Number.isFinite(nextQty) || nextQty <= 0) throw new Error('计划交货数量须大于 0');
      if (nextQty < (Number(dp.receivedQty) || 0) + (Number(dp.inTransitQty) || 0)) {
        throw new Error(`计划数量不可小于已收货+在途数量(${(Number(dp.receivedQty) || 0) + (Number(dp.inTransitQty) || 0)})`);
      }
      Object.assign(dp, patch, {
        planQty: nextQty,
        undeliveredQty: Math.max(0, nextQty - (Number(dp.receivedQty) || 0)),
      });
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/deliveryPlan/update',
        content: `调整订单 ${po.poNo} 交货计划 ${planNo}（交期：${dp.planDate}，数量：${dp.planQty}）`,
        docNo: po.poNo,
        actionType: '调整交货计划',
      });
      return { state: next, result: dp };
    }

    case 'SAVE_PROGRESS_CHECK': {
      const { poId, lineNo, note, stage, notifySupplier = true } = action;
      const po = next.purchaseOrders.find(p => p.id === poId);
      const line = po?.items.find(i => i.lineNo === lineNo);
      if (!po || !line) throw new Error('订单行不存在');
      line.progressCheck = true;
      line.progressNote = note || '';
      if (stage) line.progressStage = stage;
      line.progressUpdatedAt = NOW_STR();
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/orderItem/progressCheck',
        content: `PMC跟单巡检 ${po.poNo} 行${lineNo}（${line.materialCode}）：${note || '更新制程节点'}`,
        docNo: po.poNo,
        actionType: '跟单巡检',
      });
      if (notifySupplier) {
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: po.supplierEls,
          title: `【PMC跟单催办/进度点检】${po.poNo} 行${lineNo} (${line.materialName})`,
          content: `采购跟单备注：${note || '请尽快同步最新排产与出货进度'}`,
          bizType: '销售订单',
          actionType: '跟单催办',
          route: 'purchaseOrders',
          docNo: po.poNo,
        });
      }
      return { state: next, result: line };
    }

    /* ==================== 3. 物流协同（送货通知/预测/预约/ASN/到货/收货/退货/凭证） ==================== */
    case 'SAVE_DELIVERY_NOTICE': {
      const { data, isNew } = action;
      if (!data) throw new Error('送货通知数据不能为空');
      if (data.supplierEls) assertSupplierNotFrozen(next, data.supplierEls, '送货/收货');
      if (!Array.isArray(next.deliveryNotices)) next.deliveryNotices = [];
      let saved;
      if (isNew || !next.deliveryNotices.some(t => t.id === data.id)) {
        const noticeNo = data.noticeNo || nextDocNo('TZ', next.deliveryNotices.map(t => t.noticeNo));
        saved = {
          ...data,
          id: data.id || `TZ-${Date.now()}`,
          noticeNo,
          buyerName: data.buyerName || '深圳强盛科技股份有限公司',
          status: data.status || '新建',
          publishStatus: data.publishStatus || '未发布',
          arrangement: data.arrangement || '送货通知',
          lockFlag: data.lockFlag || '未锁定',
          inTransitQty: Number(data.inTransitQty) || 0,
          receivedQty: Number(data.receivedQty) || 0,
          createdDate: data.createdDate || NOW_STR(),
          attachments: data.attachments || [],
          items: (data.items || []).map((it, idx) => ({
            ...it,
            lineNo: it.lineNo || idx + 1,
            reqQty: Number(it.reqQty) || 0,
            remainShipQty: Number(it.remainShipQty ?? it.reqQty) || 0,
          })),
        };
        next.deliveryNotices.unshift(saved);
      } else {
        const idx = next.deliveryNotices.findIndex(t => t.id === data.id);
        saved = { ...next.deliveryNotices[idx], ...data };
        next.deliveryNotices[idx] = saved;
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/deliveryNotice/save',
        content: `${isNew ? '创建' : '更新'}送货通知 ${saved.noticeNo}（${saved.supplierName}）`,
        docNo: saved.noticeNo,
        actionType: isNew ? '新建送货通知' : '更新送货通知',
      });
      return { state: next, result: saved };
    }

    case 'PUBLISH_DELIVERY_NOTICE': {
      const { ids = [] } = action;
      const touched = [];
      for (const id of ids) {
        const tz = next.deliveryNotices.find(t => t.id === id);
        if (!tz) continue;
        assertSupplierNotFrozen(next, tz.supplierEls, '送货/收货');
        tz.publishStatus = '已发布';
        if (tz.status === '新建') tz.status = '待供应商确认';
        touched.push(tz.noticeNo);
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: tz.supplierEls,
          title: `【新送货通知发布】${tz.noticeNo} 待确认排车`,
          content: `包含 ${tz.items.length} 行要货明细，请核对交期并安排ASN发运。`,
          bizType: '送货通知',
          actionType: '发布送货通知',
          route: 'deliveryNotices',
          docNo: tz.noticeNo,
        });
      }
      if (touched.length) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/deliveryNotice/publish',
          content: `发布送货通知：${touched.join(', ')}`,
          docNo: touched[0],
          actionType: '发布送货通知',
        });
      }
      return { state: next, result: touched };
    }

    case 'UPDATE_DELIVERY_NOTICE': {
      const { id, lineUpdates = [], isUrgent } = action;
      const tz = next.deliveryNotices.find(t => t.id === id);
      if (!tz) throw new Error('送货通知不存在');
      if (isUrgent) tz.isUrgent = isUrgent;
      tz.items = tz.items.map(it => {
        const upd = lineUpdates.find(u => u.lineNo === it.lineNo);
        if (!upd) return it;
        const oldReq = Number(it.reqQty) || 0;
        const oldRemain = Number(it.remainShipQty) || 0;
        const alreadyShipped = Math.max(0, oldReq - oldRemain);
        const newReq = Number(upd.reqQty) || oldReq;
        if (newReq < alreadyShipped) {
          throw new Error(`行${it.lineNo} 变更后要货数量(${newReq})不可小于已发运数量(${alreadyShipped})`);
        }
        return {
          ...it,
          reqQty: newReq,
          reqDate: upd.reqDate || it.reqDate,
          remainShipQty: Math.max(0, newReq - alreadyShipped),
        };
      });
      if (tz.publishStatus === '已发布') {
        tz.status = '待供应商确认';
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/deliveryNotice/change',
        content: `变更送货通知 ${tz.noticeNo} 要货明细（共修改 ${lineUpdates.length} 行）`,
        docNo: tz.noticeNo,
        actionType: '变更送货通知',
      });
      return { state: next, result: tz };
    }

    case 'SUPPLIER_REPLY_DELIVERY_NOTICE': {
      const { id, mode = 'confirm', items, reason = '' } = action; // mode: 'confirm'|'split'|'reject'
      const tz = next.deliveryNotices.find(t => t.id === id);
      if (!tz) throw new Error('送货通知不存在');
      if (tz.lockFlag === '已锁定') {
        throw new Error(`送货通知 ${tz.noticeNo} 已被采购锁定，禁止执行确认或拆行修改`);
      }
      if (mode === 'reject') {
        if (!String(reason || '').trim()) throw new Error('拒绝送货通知须填写原因');
        tz.status = '供应商已拒绝';
        tz.rejectReason = String(reason).trim();
      } else if (mode === 'split' && Array.isArray(items) && items.length) {
        tz.items = items;
        tz.status = '待采购确认';
      } else {
        tz.status = '采购已确认';
        tz.items = tz.items.map(it => ({
          ...it,
          replyDate: it.replyDate || it.reqDate,
          replyQty: it.replyQty || it.reqQty,
        }));
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/deliveryNotice/supplierReply',
        content: `供应商响应送货通知 ${tz.noticeNo}（模式：${mode}${reason ? `，原因：${reason}` : ''}）`,
        docNo: tz.noticeNo,
        actionType: mode === 'reject' ? '供方拒绝通知' : mode === 'split' ? '拆行回复' : '确认送货通知',
      });
      pushMessage(next, {
        senderEls: tz.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【送货通知回复】${tz.noticeNo} 状态更新为「${tz.status}」`,
        content: reason || `供应商已完成送货通知回复（共 ${tz.items.length} 行）。`,
        bizType: '送货通知',
        actionType: tz.status,
        route: 'deliveryNotices',
        docNo: tz.noticeNo,
      });
      return { state: next, result: tz };
    }

    case 'BUYER_DECIDE_DELIVERY_NOTICE': {
      const { ids = [], accept = true, reason = '' } = action;
      if (!accept && !String(reason || '').trim()) throw new Error('拒绝送货通知回复须填写原因');
      const touched = [];
      for (const id of ids) {
        const tz = next.deliveryNotices.find(t => t.id === id);
        if (!tz) continue;
        if (!accept && !['待采购确认', '待供应商确认'].includes(tz.status)) {
          throw new Error(`送货通知 ${tz.noticeNo} 当前状态「${tz.status}」不支持拒绝`);
        }
        tz.status = accept ? '采购已确认' : '采购已拒绝';
        if (reason) tz.buyerNote = reason;
        touched.push(tz.noticeNo);
      }
      if (touched.length) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/deliveryNotice/buyerDecide',
          content: `采购批复送货通知（${accept ? '确认' : '拒绝'}）：${touched.join(', ')}${reason ? `（${reason}）` : ''}`,
          docNo: touched[0],
          actionType: accept ? '采购确认' : '采购拒绝',
        });
      }
      return { state: next, result: touched };
    }

    case 'LOCK_DELIVERY_NOTICE': {
      const { ids = [], lock = true } = action;
      const touched = [];
      for (const id of ids) {
        const tz = next.deliveryNotices.find(t => t.id === id);
        if (!tz) continue;
        tz.lockFlag = lock ? '已锁定' : '未锁定';
        touched.push(tz.noticeNo);
      }
      if (touched.length) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/deliveryNotice/lock',
          content: `${lock ? '锁定' : '解锁'}送货通知：${touched.join(', ')}`,
          docNo: touched[0],
          actionType: lock ? '锁定通知' : '解锁通知',
        });
      }
      return { state: next, result: touched };
    }

    case 'DELETE_DELIVERY_NOTICE': {
      const { ids = [] } = action;
      const targets = next.deliveryNotices.filter(t => ids.includes(t.id));
      const blocked = targets.find(t => t.status !== '新建' || (Number(t.inTransitQty) || 0) > 0 || (Number(t.receivedQty) || 0) > 0);
      if (blocked) throw new Error(`送货通知 ${blocked.noticeNo} 非新建态或已发运，禁止删除`);
      next.deliveryNotices = next.deliveryNotices.filter(t => !ids.includes(t.id));
      appendAuditLog(next, {
        user: actor,
        method: 'DELETE /srm/deliveryNotice',
        content: `删除送货通知：${targets.map(t => t.noticeNo).join(', ')}`,
        docNo: targets[0]?.noticeNo,
        actionType: '删除通知',
      });
      return { state: next, result: targets.map(t => t.id) };
    }

    case 'UPDATE_DELIVERY_FORECAST': {
      const { id, patch = {}, isNew } = action;
      if (!Array.isArray(next.deliveryForecasts)) next.deliveryForecasts = [];
      let saved;
      if (isNew) {
        saved = {
          id: `FC-${Date.now()}`,
          forecastNo: patch.forecastNo || 'FC202612W1',
          version: patch.version || 'V2026.12W1',
          status: '待供方确认',
          updatedDate: NOW_STR(),
          ...patch,
        };
        next.deliveryForecasts.unshift(saved);
      } else {
        const fc = next.deliveryForecasts.find(f => f.id === id);
        if (!fc) throw new Error('滚动交货预测记录不存在');
        Object.assign(fc, patch, { updatedDate: NOW_STR() });
        saved = fc;
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/forecast/save',
        content: `更新滚动交货预测 ${saved.materialCode}（${saved.supplierName}，状态：${saved.status}）`,
        docNo: saved.forecastNo,
        actionType: '预测协同',
      });
      return { state: next, result: saved };
    }

    case 'CREATE_DELIVERY_BOOKING': {
      const { dnNo, supplierEls, supplierName, factory, dockNo, bookDate, timeSlot, plateNo, driverName, driverPhone, pallets = 2, remark = '' } = action;
      if (!Array.isArray(next.deliveryBookings)) next.deliveryBookings = [];
      const bookingNo = nextDocNo('YY', next.deliveryBookings.map(b => b.bookingNo));
      const bk = {
        id: `BK-${Date.now()}`,
        bookingNo,
        dnNo: dnNo || '',
        supplierEls,
        supplierName,
        factory: factory || 'D01_东莞塘厦智能制造一厂',
        dockNo: dockNo || 'A1栋-2号防静电卸货月台',
        bookDate: bookDate || TODAY,
        timeSlot: timeSlot || '14:00-15:30',
        plateNo: plateNo || '粤B·88692D',
        driverName: driverName || '值班司机',
        driverPhone: driverPhone || '13800138000',
        pallets: Number(pallets) || 1,
        status: '待审批',
        remark,
        createdBy: actor,
        createdDate: NOW_STR(),
      };
      next.deliveryBookings.unshift(bk);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/booking/create',
        content: `供应商 ${supplierName} 发起送货月台预约 ${bookingNo}（${bk.bookDate} ${bk.timeSlot}，车牌 ${bk.plateNo}）`,
        docNo: bookingNo,
        actionType: '送货预约',
      });
      pushMessage(next, {
        senderEls: supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【新送货预约待批】${bookingNo} ${supplierName} (${bk.bookDate} ${bk.timeSlot})`,
        content: `预约月台：${bk.dockNo}，车牌：${bk.plateNo}，托数：${bk.pallets}托，请仓库门岗审批。`,
        bizType: '到货管理',
        actionType: '预约申请',
        route: 'arrivalManage',
        docNo: bookingNo,
      });
      return { state: next, result: bk };
    }

    case 'DECIDE_DELIVERY_BOOKING': {
      const { id, accept = true, dockNo, remark = '' } = action;
      const bk = (next.deliveryBookings || []).find(b => b.id === id);
      if (!bk) throw new Error('预约单不存在');
      bk.status = accept ? '已通过' : '已驳回';
      if (dockNo) bk.dockNo = dockNo;
      if (remark) bk.approveRemark = remark;
      bk.approvedBy = actor;
      bk.approvedDate = NOW_STR();
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/booking/decide',
        content: `仓库审批送货预约 ${bk.bookingNo}：${bk.status}${remark ? `（${remark}）` : ''}`,
        docNo: bk.bookingNo,
        actionType: accept ? '预约通过' : '预约驳回',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: bk.supplierEls,
        title: `【送货预约${bk.status}】${bk.bookingNo} (${bk.bookDate} ${bk.timeSlot})`,
        content: `月台：${bk.dockNo}${remark ? `，备注：${remark}` : ''}`,
        bizType: '发货管理',
        actionType: bk.status,
        route: 'shipments',
        docNo: bk.dnNo || bk.bookingNo,
      });
      return { state: next, result: bk };
    }

    case 'CREATE_ASN_SHIPMENT': {
      const { supplierEls, supplierName, deliveryMode, carrier, trackingNo, planDate, address, lines = [], noticeId, factory, storageLocation } = action;
      assertSupplierNotFrozen(next, supplierEls, '送货/收货');
      if (!lines.length) throw new Error('ASN 发货明细不能为空');

      const enrichedLines = lines.map((l, idx) => {
        const shipQty = Number(l.ship_qty) || 0;
        if (shipQty <= 0) throw new Error(`第${idx + 1}行发货数量必须大于 0`);
        const po = next.purchaseOrders.find(p => p.poNo === l.po_no);
        const pol = po?.items.find(i => i.lineNo === (l.po_line || 1) || i.materialCode === l.material_code);
        if (po) {
          if (po.frozenFlag === '已冻结' || po.orderStatus === '变更中') {
            throw new Error(`订单 ${po.poNo} 当前处于冻结/变更中，禁止创建发货单`);
          }
          if (!['已确认', '部分确认'].includes(po.orderStatus)) {
            throw new Error(`订单 ${po.poNo} 尚未完成供应商确认，禁止发运`);
          }
          if (pol) {
            // 准确扣减已发运及已直收+在途未收量，杜绝直收行或已发在途行被重复超发
            const activeInTransit = (next.deliveryNotes || [])
              .filter(d => ['发货在途', '已到货', '部分收货'].includes(d.status))
              .reduce((sum, d) => sum + (d.items || [])
                .filter(it => it.po_no === po.poNo && Number(it.po_line || 1) === Number(pol.lineNo))
                .reduce((ls, it) => ls + Math.max(0, (Number(it.ship_qty) || 0) - (Number(it.received_qty) || 0)), 0), 0);
            const committed = Math.max(
              Number(pol.shippedQty) || 0,
              (Number(pol.receivedQty) || 0) + activeInTransit
            );
            const maxAllow = Math.max(0, (Number(pol.orderQty) || 0) - committed);
            if (shipQty > maxAllow) {
              throw new Error(`${po.poNo} 行${pol.lineNo} 发货数量(${shipQty})超出可发余量(${maxAllow})`);
            }
          }
        }
        return {
          ...l,
          line_no: l.line_no || idx + 1,
          ship_qty: shipQty,
          received_qty: Number(l.received_qty) || 0,
          price_gross: Number(l.price_gross) || Number(pol?.priceGross) || 0,
          factory: l.factory || pol?.factory || factory || 'D01_东莞塘厦智能制造一厂',
          storageLocation: l.storageLocation || pol?.storageLocation || storageLocation || 'K01_塘厦电子元器件恒温中心仓',
        };
      });

      const dnNo = nextDocNo('DN', next.deliveryNotes.map(d => d.dn_no));
      const sup = next.suppliers.find(s => s.elsAccount === supplierEls);
      const firstLine = enrichedLines[0];
      const newDn = {
        id: `DN-${Date.now()}`,
        dn_no: dnNo,
        noticeNo: action.noticeNo || '',
        supplier_els: supplierEls,
        supplier_erp: sup?.erpCode || 'V20260101',
        supplier_name: supplierName || sup?.name,
        status: '发货在途',
        delivery_mode: deliveryMode || '物流',
        carrier: carrier || '顺丰速运专配',
        tracking_no: trackingNo || `SF${Date.now().toString().slice(-10)}`,
        ship_date: NOW_STR(),
        plan_arrival_date: planDate || TODAY,
        address: address || '东莞市塘厦镇强盛智能制造产业园A1栋中心仓',
        factory: factory || firstLine.factory || 'D01_东莞塘厦智能制造一厂',
        storageLocation: storageLocation || firstLine.storageLocation || 'K01_塘厦电子元器件恒温中心仓',
        createdBy: actor,
        createdDate: NOW_STR(),
        erpSync: '待推送ERP',
        attachments: action.attachments || [],
        traces: [`${NOW_STR()} 供应商已发出ASN送货单 ${dnNo}`],
        items: enrichedLines,
      };
      next.deliveryNotes.unshift(newDn);

      // 同步回写全部关联送货通知（兼容顶部 noticeId 与行级 l.noticeId 多通知合单）
      const touchedNoticeIds = new Set();
      if (noticeId) touchedNoticeIds.add(noticeId);
      enrichedLines.forEach(l => { if (l.noticeId) touchedNoticeIds.add(l.noticeId); });

      for (const nid of touchedNoticeIds) {
        const tz = next.deliveryNotices.find(t => t.id === nid || t.noticeNo === nid);
        if (!tz) continue;
        const matchedLines = enrichedLines.filter(l => !l.noticeId || l.noticeId === tz.id || l.noticeId === tz.noticeNo || nid === noticeId);
        const totalShipped = matchedLines.reduce((s, l) => s + (Number(l.ship_qty) || 0), 0);
        tz.inTransitQty = (Number(tz.inTransitQty) || 0) + totalShipped;
        tz.items.forEach(ti => {
          const sumForLine = matchedLines
            .filter(l => l.material_code === ti.materialCode && (!l.po_no || l.po_no === ti.poNo))
            .reduce((s, l) => s + (Number(l.ship_qty) || 0), 0);
          if (sumForLine > 0) {
            ti.remainShipQty = Math.max(0, (Number(ti.remainShipQty) || 0) - sumForLine);
          }
        });
      }

      // 同步回写 PO 行 shippedQty 及交货计划 inTransitQty
      for (const l of enrichedLines) {
        const po = next.purchaseOrders.find(p => p.poNo === l.po_no);
        if (!po) continue;
        const pol = po.items.find(i => i.lineNo === (l.po_line || 1) || i.materialCode === l.material_code);
        if (pol) pol.shippedQty = (Number(pol.shippedQty) || 0) + l.ship_qty;
        let remainAlloc = l.ship_qty;
        for (const dp of (po.deliveryPlans || []).filter(p => p.lineNo === (pol?.lineNo || l.po_line || 1))) {
          if (remainAlloc <= 0) break;
          const cap = Math.max(0, (Number(dp.planQty) || 0) - (Number(dp.receivedQty) || 0) - (Number(dp.inTransitQty) || 0));
          const add = Math.min(remainAlloc, cap || remainAlloc);
          dp.inTransitQty = (Number(dp.inTransitQty) || 0) + add;
          remainAlloc -= add;
        }
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/delivery/createAsn',
        content: `供应商 ${newDn.supplier_name} 创建并发送 ASN 发货单 ${dnNo}（共 ${enrichedLines.length} 行）`,
        docNo: dnNo,
        actionType: '创建ASN发货',
      });
      pushMessage(next, {
        senderEls: supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【新ASN发货在途】${newDn.supplier_name} 已发出 ${dnNo}`,
        content: `承运商：${newDn.carrier}，运单号：${newDn.tracking_no}，预计到货：${newDn.plan_arrival_date}。`,
        bizType: '到货管理',
        actionType: '发出ASN',
        route: 'arrivalManage',
        docNo: dnNo,
      });
      return { state: next, result: newDn };
    }

    case 'VOID_ASN_SHIPMENT': {
      const { id, reason = '供应商作废发货单' } = action;
      const dn = next.deliveryNotes.find(d => d.id === id);
      if (!dn) throw new Error('发货单不存在');
      if (dn.status !== '发货在途') {
        throw new Error(`发货单 ${dn.dn_no} 当前状态为「${dn.status}」，仅「发货在途」单据允许作废`);
      }
      dn.status = '已作废';
      dn.traces.push(`${NOW_STR()} 已作废发货单（原因：${reason}）`);

      // 回滚关联送货通知、PO shippedQty 及交货计划 inTransitQty
      for (const l of dn.items || []) {
        const qty = Number(l.ship_qty) || 0;
        const tz = next.deliveryNotices.find(t => (l.noticeId && (t.id === l.noticeId || t.noticeNo === l.noticeId)) || (dn.noticeNo && t.noticeNo === dn.noticeNo));
        if (tz) {
          tz.inTransitQty = Math.max(0, (Number(tz.inTransitQty) || 0) - qty);
          const ti = tz.items.find(i => i.materialCode === l.material_code && (!l.po_no || i.poNo === l.po_no));
          if (ti) ti.remainShipQty = Math.min(Number(ti.reqQty) || qty, (Number(ti.remainShipQty) || 0) + qty);
        }
        const po = next.purchaseOrders.find(p => p.poNo === l.po_no);
        if (po) {
          const pol = po.items.find(i => i.lineNo === (l.po_line || 1) || i.materialCode === l.material_code);
          // 作废仅允许未收货的「发货在途」ASN，直接扣减 shippedQty 并以 0 为下限（避免直收行 receivedQty 反向推高 shippedQty）
          if (pol) pol.shippedQty = Math.max(0, (Number(pol.shippedQty) || 0) - qty);
          let rollback = qty;
          for (const dp of (po.deliveryPlans || []).filter(p => p.lineNo === (pol?.lineNo || l.po_line || 1))) {
            if (rollback <= 0) break;
            const sub = Math.min(rollback, Number(dp.inTransitQty) || 0);
            dp.inTransitQty = Math.max(0, (Number(dp.inTransitQty) || 0) - sub);
            rollback -= sub;
          }
        }
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/delivery/voidAsn',
        content: `作废ASN发货单 ${dn.dn_no}，已自动回滚送货通知与订单在途量（${reason}）`,
        docNo: dn.dn_no,
        actionType: '作废ASN',
      });
      return { state: next, result: dn };
    }

    case 'CONFIRM_ARRIVAL': {
      const { ids = [] } = action;
      const touched = [];
      for (const d of next.deliveryNotes) {
        if (ids.includes(d.id) && d.status === '发货在途') {
          d.status = '已到货';
          d.actualArrivalTime = NOW_STR();
          d.traces.push(`${NOW_STR()} 强盛科技仓库门岗已确认到货`);
          touched.push(d.dn_no);
        }
      }
      if (touched.length) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/delivery/confirmArrival',
          content: `门岗确认到货：${touched.join(', ')}`,
          docNo: touched[0],
          actionType: '到货确认',
        });
      }
      return { state: next, result: touched };
    }

    case 'RECEIVE_ASN': {
      const { dnId, quantities, recvDate, recvNote } = action;
      const dn = next.deliveryNotes.find(d => d.id === dnId);
      if (!dn) throw new Error('发货单不存在');
      if (dn.status === '已作废' || dn.status === '全部收货') {
        throw new Error(`发货单 ${dn.dn_no} 当前状态为「${dn.status}」，不可重复收货`);
      }
      const postDate = recvDate || TODAY;
      if (!dn.actualArrivalTime) dn.actualArrivalTime = NOW_STR();
      const createdVns = [];

      dn.items.forEach(item => {
        const remain = Math.max(0, (Number(item.ship_qty) || 0) - (Number(item.received_qty) || 0));
        const rawAdd = quantities?.[item.line_no] !== undefined ? Number(quantities[item.line_no]) : remain;
        const addQty = Math.min(remain, Math.max(0, rawAdd || 0));
        if (addQty > 0) {
          item.received_qty = (Number(item.received_qty) || 0) + addQty;
          const po = next.purchaseOrders.find(p => p.poNo === item.po_no);
          const pol = po?.items.find(l => l.lineNo === (item.po_line || 1) || l.materialCode === item.material_code);
          const mat = next.materials.find(m => m.code === item.material_code);
          const needIqc = Boolean(mat && !mat.inspectMode.includes('免检'));
          const unitPrice = Number(item.price_gross) || Number(pol?.priceGross) || 0;
          const vnNo = nextDocNo('VN', [...next.vouchers.map(v => v.voucherNo), ...createdVns.map(v => v.voucherNo)]);
          const vn = {
            id: `VN-${Date.now()}-${item.line_no}`,
            voucherNo: vnNo,
            lineNo: 1,
            refDocNo: dn.dn_no,
            refLineNo: item.line_no,
            supplierEls: dn.supplier_els,
            supplierErp: dn.supplier_erp,
            supplierName: dn.supplier_name,
            voucherDate: postDate,
            status: needIqc ? '质检中' : '正常',
            moveDesc: '收货',
            moveCode: '101',
            direction: '+',
            qty: addQty,
            reversedQty: 0,
            unit: item.unit,
            materialCode: item.material_code,
            materialName: item.material_name,
            priceGross: unitPrice,
            amountGross: Number((addQty * unitPrice).toFixed(4)),
            poNo: item.po_no,
            poLineNo: item.po_line || 1,
            factory: dn.factory || pol?.factory || 'D01_东莞塘厦智能制造一厂',
            purchaseOrg: po?.purchaseOrg || 'C01_强盛集团战略采购中心',
            reconFlag: '未对账',
            erpSync: '待推送ERP',
            sourceType: needIqc ? '质检收货' : 'ASN收货',
            remark: recvNote || '',
          };
          createdVns.push(vn);

          if (needIqc) {
            const ckNo = nextDocNo('CK', next.incomingChecks.map(c => c.checkNo));
            next.incomingChecks.unshift({
              id: `CK-${Date.now()}-${item.line_no}`,
              checkNo: ckNo,
              status: '检测中',
              needApproval: '否',
              approvalStatus: '无需审批',
              templateName: '3C电子来料IQC检验标准模板',
              voucherNo: vnNo,
              templateCode: 'TC2026092301',
              sourceType: '收货凭证',
              owner: 'zhangwei_张伟',
              company: po?.companyCode || 'G01_深圳强盛科技股份有限公司',
              factory: vn.factory,
              storageLocation: dn.storageLocation || pol?.storageLocation || 'K01_塘厦电子元器件恒温中心仓',
              supplierEls: dn.supplier_els,
              supplierErp: dn.supplier_erp,
              supplierName: dn.supplier_name,
              poNo: item.po_no,
              materialCode: item.material_code,
              materialName: item.material_name,
              checkQty: addQty,
              passQty: addQty,
              failQty: 0,
              decision: '待录入',
              result: '待判定',
              syncSupplier: '是',
              checkDate: postDate,
              erpSync: '待推送ERP',
              remark: '收货自动触发IQC待检单',
              attachments: [],
              appeals: [],
              items: [
                {
                  lineNo: 1,
                  sourceType: '收货凭证',
                  sourceNo: vnNo,
                  sourceLineNo: 1,
                  inspectType: mat?.inspectMode || 'AQL抽检',
                  poNo: item.po_no,
                  poLineNo: item.po_line || 1,
                  materialCode: item.material_code,
                  materialName: item.material_name,
                  checkQty: addQty,
                  passQty: addQty,
                  failQty: 0,
                  decision: '待录入',
                  result: '待判定',
                },
              ],
            });
          }

          // 回写送货通知在途与实收量
          const tz = next.deliveryNotices.find(t => (item.noticeId && (t.id === item.noticeId || t.noticeNo === item.noticeId)) || (dn.noticeNo && t.noticeNo === dn.noticeNo));
          if (tz) {
            tz.inTransitQty = Math.max(0, (Number(tz.inTransitQty) || 0) - addQty);
            tz.receivedQty = (Number(tz.receivedQty) || 0) + addQty;
          }

          // 回写采购订单行与交货计划实收量
          if (po) {
            if (pol) pol.receivedQty = (Number(pol.receivedQty) || 0) + addQty;
            recalcPoDeliveryStatus(po);
            let alloc = addQty;
            for (const dp of (po.deliveryPlans || []).filter(p => p.lineNo === (pol?.lineNo || item.po_line || 1))) {
              if (alloc <= 0) break;
              const open = Math.max(0, (Number(dp.planQty) || 0) - (Number(dp.receivedQty) || 0));
              const add = Math.min(alloc, open || alloc);
              dp.receivedQty = (Number(dp.receivedQty) || 0) + add;
              dp.inTransitQty = Math.max(0, (Number(dp.inTransitQty) || 0) - add);
              dp.undeliveredQty = Math.max(0, (Number(dp.planQty) || 0) - dp.receivedQty);
              alloc -= add;
            }
          }
        }
      });

      if (!createdVns.length) throw new Error('请输入大于 0 的本次实收数量');
      dn.status = dn.items.every(i => (Number(i.received_qty) || 0) >= (Number(i.ship_qty) || 0)) ? '全部收货' : '部分收货';
      dn.traces.push(`${NOW_STR()} 仓库收货过账（${postDate}），生成凭证 ${createdVns.map(v => v.voucherNo).join(', ')}${recvNote ? `（${recvNote}）` : ''}`);
      next.vouchers.unshift(...createdVns);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/delivery/receiveAsn',
        content: `ASN ${dn.dn_no} 完成收货过账（过账日 ${postDate}），生成物料凭证 ${createdVns.map(v => v.voucherNo).join(', ')}`,
        docNo: dn.dn_no,
        actionType: '收货过账',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: dn.supplier_els,
        title: `【仓库收货过账】${dn.dn_no} 已${dn.status}`,
        content: `已生成物料凭证 ${createdVns.map(v => v.voucherNo).join(', ')}，可前往物料凭证与销售对账核对。`,
        bizType: '物料凭证',
        actionType: '收货过账',
        route: 'vouchers',
        docNo: createdVns[0].voucherNo,
      });
      return { state: next, result: createdVns[0] };
    }

    case 'RECEIVE_ORDER_LINE_DIRECT': {
      const { poId, lineNo, qty, recvDate, recvLoc, recvRemark } = action;
      const po = next.purchaseOrders.find(p => p.id === poId);
      const line = po?.items.find(l => l.lineNo === lineNo);
      if (!po || !line) throw new Error('未找到订单行');
      const remain = Math.max(0, (Number(line.orderQty) || 0) - (Number(line.receivedQty) || 0));
      const recvQty = Number(qty) || remain;
      if (recvQty <= 0 || recvQty > remain) {
        throw new Error(`本次收货数量(${recvQty})须在 1 ~ ${remain} 之间`);
      }
      const postDate = recvDate || TODAY;
      line.receivedQty = (Number(line.receivedQty) || 0) + recvQty;
      recalcPoDeliveryStatus(po);

      // 同步交货计划
      let alloc = recvQty;
      for (const dp of (po.deliveryPlans || []).filter(p => p.lineNo === lineNo)) {
        if (alloc <= 0) break;
        const open = Math.max(0, (Number(dp.planQty) || 0) - (Number(dp.receivedQty) || 0));
        const add = Math.min(alloc, open || alloc);
        dp.receivedQty = (Number(dp.receivedQty) || 0) + add;
        dp.undeliveredQty = Math.max(0, (Number(dp.planQty) || 0) - dp.receivedQty);
        alloc -= add;
      }

      const mat = next.materials.find(m => m.code === line.materialCode);
      const needIqc = Boolean(mat && !mat.inspectMode.includes('免检'));
      const vnNo = nextDocNo('VN', next.vouchers.map(v => v.voucherNo));
      const vn = {
        id: `VN-${Date.now()}`,
        voucherNo: vnNo,
        lineNo: 1,
        refDocNo: '',
        refLineNo: lineNo,
        supplierEls: po.supplierEls,
        supplierErp: po.supplierCompanyCode,
        supplierName: po.supplierName,
        voucherDate: postDate,
        status: needIqc ? '质检中' : '正常',
        moveDesc: '收货',
        moveCode: '101',
        direction: '+',
        qty: recvQty,
        reversedQty: 0,
        unit: line.unit,
        materialCode: line.materialCode,
        materialName: line.materialName,
        priceGross: line.priceGross,
        amountGross: Number((recvQty * line.priceGross).toFixed(4)),
        poNo: po.poNo,
        poLineNo: lineNo,
        factory: line.factory,
        storageLocation: recvLoc || line.storageLocation,
        purchaseOrg: po.purchaseOrg,
        reconFlag: '未对账',
        erpSync: '待推送ERP',
        sourceType: needIqc ? '质检收货' : '订单行直收',
        remark: recvRemark || '',
      };
      next.vouchers.unshift(vn);

      if (needIqc) {
        const ckNo = nextDocNo('CK', next.incomingChecks.map(c => c.checkNo));
        next.incomingChecks.unshift({
          id: `CK-${Date.now()}`,
          checkNo: ckNo,
          status: '检测中',
          needApproval: '否',
          approvalStatus: '无需审批',
          templateName: '3C电子来料IQC检验标准模板',
          voucherNo: vnNo,
          templateCode: 'TC2026092301',
          sourceType: '收货凭证',
          owner: 'zhangwei_张伟',
          company: po.companyCode || 'G01_深圳强盛科技股份有限公司',
          factory: line.factory,
          storageLocation: recvLoc || line.storageLocation,
          supplierEls: po.supplierEls,
          supplierErp: po.supplierCompanyCode,
          supplierName: po.supplierName,
          poNo: po.poNo,
          materialCode: line.materialCode,
          materialName: line.materialName,
          checkQty: recvQty,
          passQty: recvQty,
          failQty: 0,
          decision: '待录入',
          result: '待判定',
          syncSupplier: '是',
          checkDate: postDate,
          erpSync: '待推送ERP',
          remark: '订单行直收自动触发IQC待检单',
          attachments: [],
          appeals: [],
          items: [
            {
              lineNo: 1,
              sourceType: '收货凭证',
              sourceNo: vnNo,
              sourceLineNo: 1,
              inspectType: mat?.inspectMode || 'AQL抽检',
              poNo: po.poNo,
              poLineNo: lineNo,
              materialCode: line.materialCode,
              materialName: line.materialName,
              checkQty: recvQty,
              passQty: recvQty,
              failQty: 0,
              decision: '待录入',
              result: '待判定',
            },
          ],
        });
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/delivery/receiveOrderLine',
        content: `订单 ${po.poNo} 行${lineNo} 直收 ${recvQty} ${line.unit}（入库仓：${recvLoc || line.storageLocation}），生成凭证 ${vnNo}`,
        docNo: vnNo,
        actionType: '订单行收货',
      });
      return { state: next, result: vn };
    }

    case 'REVERSE_VOUCHER': {
      const { id, qty, reason = '' } = action;
      const src = next.vouchers.find(v => v.id === id);
      const allowedCodes = new Set(['101', '122', '161']);
      const isAllowedType = src && (allowedCodes.has(String(src.moveCode)) || ['收货', '退货', '退货单收货'].includes(src.moveDesc));
      if (!src || src.status !== '正常' || !isAllowedType) {
        throw new Error('仅正常状态的收货(101)凭证允许冲销（另支持未对账退货122/退货单收货161凭证）');
      }
      if (src.reconFlag === '已对账') {
        throw new Error('已对账凭证禁止冲销，请先作废或退回关联对账单');
      }
      const absTotal = Math.abs(Number(src.qty) || 0);
      const alreadyRev = Number(src.reversedQty) || 0;
      const maxReversible = Math.max(0, absTotal - alreadyRev);
      if (maxReversible <= 0) {
        throw new Error(`凭证 ${src.voucherNo} 累计冲销已达原数量(${absTotal})，不可重复超量冲销`);
      }
      const reqQty = qty !== undefined ? Math.abs(Number(qty) || 0) : maxReversible;
      if (reqQty <= 0 || reqQty > maxReversible) {
        throw new Error(`本次冲销数量(${reqQty})超出可冲销余量(${maxReversible})`);
      }
      const revQty = reqQty;
      src.reversedQty = alreadyRev + revQty;

      // 101 -> 102/- ; 122 -> 123/+ ; 161 -> 162/+
      const moveMap = {
        '101': { code: '102', desc: '冲销收货', dir: '-', sign: -1 },
        '122': { code: '123', desc: '冲销退货', dir: '+', sign: 1 },
        '161': { code: '162', desc: '冲销退货单收货', dir: '+', sign: 1 },
      };
      const cfg = moveMap[String(src.moveCode)] || moveMap['101'];
      const vnNo = nextDocNo('VN', next.vouchers.map(v => v.voucherNo));
      const revVn = {
        ...src,
        id: `VN-REV-${Date.now()}`,
        voucherNo: vnNo,
        voucherDate: TODAY,
        moveDesc: cfg.desc,
        moveCode: cfg.code,
        direction: cfg.dir,
        qty: cfg.sign * revQty,
        reversedQty: 0,
        amountGross: Number((cfg.sign * revQty * (Number(src.priceGross) || 0)).toFixed(4)),
        reconFlag: '未对账',
        erpSync: '待推送ERP',
        sourceType: `冲销自${src.voucherNo}`,
        remark: reason || `冲销原凭证 ${src.voucherNo}`,
      };
      next.vouchers.unshift(revVn);

      // 收货冲销(102)时回滚 PO 实收数与 DN 实收数
      if (cfg.code === '102') {
        const po = next.purchaseOrders.find(p => p.poNo === src.poNo);
        if (po) {
          const pol = po.items.find(l => l.lineNo === (src.poLineNo || 1) || l.materialCode === src.materialCode);
          if (pol) pol.receivedQty = Math.max(0, (Number(pol.receivedQty) || 0) - revQty);
          recalcPoDeliveryStatus(po);
        }
        if (src.refDocNo) {
          const dn = next.deliveryNotes.find(d => d.dn_no === src.refDocNo);
          const dni = dn?.items.find(i => i.line_no === src.refLineNo || i.material_code === src.materialCode);
          if (dni) {
            dni.received_qty = Math.max(0, (Number(dni.received_qty) || 0) - revQty);
            dn.status = dn.items.every(i => i.received_qty === 0) ? '已到货' : '部分收货';
          }
        }
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/voucher/reverse',
        content: `凭证 ${src.voucherNo}(${src.moveCode}) ${cfg.desc} ${cfg.dir}${revQty} ${src.unit}，生成 ${cfg.code}/${cfg.dir} 凭证 ${vnNo}`,
        docNo: vnNo,
        actionType: '凭证冲销',
      });
      return { state: next, result: revVn };
    }

    case 'CREATE_RETURN_FROM_VOUCHER': {
      const { voucherIds = [], templateName = '正常质量不良退货模板', returnMode = '物流', planArrivalDate = '2026-12-08', reason } = action;
      const created = [];
      for (const vid of voucherIds) {
        const vn = next.vouchers.find(v => v.id === vid);
        if (vn && vn.status === '正常') {
          if (vn.reconFlag === '已对账') {
            throw new Error(`凭证 ${vn.voucherNo} 已对账，不可下推退货`);
          }
          vn.status = '冻结';
          const qty = Math.abs(Number(vn.qty) || 0);
          const priceGross = Number(vn.priceGross) || 0;
          const amountGross = Number((qty * priceGross).toFixed(4));
          const thNo = nextDocNo('TH', [...next.returnOrders.map(t => t.returnNo), ...created.map(t => t.returnNo)]);
          const th = {
            id: `TH-${Date.now()}-${vid}`,
            returnNo: thNo,
            templateName,
            buyerName: '深圳强盛科技股份有限公司',
            supplierEls: vn.supplierEls,
            supplierName: vn.supplierName,
            docType: templateName.includes('换货') ? '退换货' : '正常退货',
            desc: `由凭证${vn.voucherNo}(${vn.materialName})转退货通知单`,
            returnMode,
            returnTime: TODAY,
            planArrivalDate,
            status: '待确认',
            erpSync: '待推送ERP',
            factory: vn.factory || 'D01_东莞塘厦智能制造一厂',
            storageLocation: vn.storageLocation || 'K01_塘厦电子元器件恒温中心仓',
            voucherNo: vn.voucherNo,
            poNo: vn.poNo,
            materialCode: vn.materialCode,
            materialName: vn.materialName,
            qty,
            unit: vn.unit,
            priceGross,
            amountGross,
            reason: reason || '批次抽检不良转退货，原凭证已自动冻结',
            attachments: [],
            items: [
              {
                lineNo: 1,
                voucherNo: vn.voucherNo,
                poNo: vn.poNo,
                poLineNo: vn.poLineNo || 1,
                materialCode: vn.materialCode,
                materialName: vn.materialName,
                qty,
                unit: vn.unit,
                priceGross,
                amountGross,
                reason: reason || '批次抽检不良转退货',
              },
            ],
          };
          created.push(th);
        }
      }
      if (!created.length) throw new Error('所选凭证无可转退货的「正常」态凭证');
      next.returnOrders.unshift(...created);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/voucher/createReturn',
        content: `由收货凭证下推退货通知 ${created.map(t => t.returnNo).join(', ')}（模板：${templateName}）并冻结原凭证`,
        docNo: created[0].returnNo,
        actionType: '凭证转退货',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: created[0].supplierEls,
        title: `【新退货通知待确认】${created.map(t => t.returnNo).join(', ')}`,
        content: `请核对不良退货明细并确认安排自提或物流退货。`,
        bizType: '退货管理',
        actionType: '下推退货',
        route: 'returnManage',
        docNo: created[0].returnNo,
      });
      return { state: next, result: created.length === 1 ? created[0] : created };
    }

    case 'SAVE_RETURN_ORDER': {
      const { data, isNew } = action;
      if (!data) throw new Error('退货单数据不能为空');
      const items = (data.items?.length ? data.items : [{
        lineNo: 1,
        voucherNo: data.voucherNo || '',
        poNo: data.poNo || '',
        materialCode: data.materialCode || '',
        materialName: data.materialName || '',
        qty: Number(data.qty) || 0,
        unit: data.unit || '件',
        priceGross: Number(data.priceGross) || 0,
        reason: data.reason || '',
      }]).map((it, idx) => {
        const q = Number(it.qty) || 0;
        const p = Number(it.priceGross) || 0;
        return { ...it, lineNo: idx + 1, qty: q, priceGross: p, amountGross: Number((q * p).toFixed(4)) };
      });
      const first = items[0];
      const totalQty = items.reduce((s, i) => s + i.qty, 0);
      const totalAmt = Number(items.reduce((s, i) => s + i.amountGross, 0).toFixed(4));
      let saved;
      if (isNew || !next.returnOrders.some(t => t.id === data.id)) {
        const returnNo = data.returnNo || nextDocNo('TH', next.returnOrders.map(t => t.returnNo));
        saved = {
          ...data,
          id: data.id || `TH-${Date.now()}`,
          returnNo,
          buyerName: '深圳强盛科技股份有限公司',
          status: data.status || '待确认',
          returnTime: data.returnTime || TODAY,
          erpSync: '待推送ERP',
          voucherNo: first.voucherNo,
          poNo: first.poNo,
          materialCode: first.materialCode,
          materialName: first.materialName,
          qty: totalQty,
          unit: first.unit,
          priceGross: first.priceGross,
          amountGross: totalAmt,
          items,
          attachments: data.attachments || [],
        };
        next.returnOrders.unshift(saved);
      } else {
        const idx = next.returnOrders.findIndex(t => t.id === data.id);
        saved = {
          ...next.returnOrders[idx],
          ...data,
          voucherNo: first.voucherNo,
          poNo: first.poNo,
          materialCode: first.materialCode,
          materialName: first.materialName,
          qty: totalQty,
          unit: first.unit,
          priceGross: first.priceGross,
          amountGross: totalAmt,
          items,
        };
        next.returnOrders[idx] = saved;
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/return/save',
        content: `${isNew ? '创建' : '更新'}退货通知单 ${saved.returnNo}（共 ${items.length} 行，总额 ¥${totalAmt}）`,
        docNo: saved.returnNo,
        actionType: isNew ? '新建退货单' : '更新退货单',
      });
      return { state: next, result: saved };
    }

    case 'SUPPLIER_CONFIRM_RETURN': {
      const th = next.returnOrders.find(t => t.id === action.id);
      if (!th) throw new Error('退货单不存在');
      if (th.status !== '待确认') throw new Error('仅「待确认」状态退货单允许确认');
      th.status = '已确认';
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/return/supplierConfirm',
        content: `供应商 ${th.supplierName} 确认退货通知单 ${th.returnNo}`,
        docNo: th.returnNo,
        actionType: '确认退货',
      });
      pushMessage(next, {
        senderEls: th.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【退货单供方已确认】${th.returnNo}`,
        content: `供应商已确认退货明细，仓库可执行退货【出库】过账生成 122/- 凭证。`,
        bizType: '退货管理',
        actionType: '供方确认退货',
        route: 'returnManage',
        docNo: th.returnNo,
      });
      return { state: next, result: th };
    }

    case 'EXECUTE_RETURN_OUTBOUND': {
      const th = next.returnOrders.find(t => t.id === action.id);
      if (!th) throw new Error('退货单不存在');
      if (th.status !== '已确认') throw new Error('仅供应商「已确认」的退货单允许执行退货出库');
      const lines = th.items?.length ? th.items : [{
        lineNo: 1,
        voucherNo: th.voucherNo,
        poNo: th.poNo,
        poLineNo: 1,
        materialCode: th.materialCode,
        materialName: th.materialName,
        qty: th.qty,
        unit: th.unit,
        priceGross: th.priceGross,
      }];
      const createdVns = [];
      for (const it of lines) {
        const po = next.purchaseOrders.find(p => p.poNo === it.poNo);
        const pol = po?.items.find(l => l.materialCode === it.materialCode);
        const srcVn = next.vouchers.find(v => v.voucherNo === it.voucherNo);
        const unitPrice = Number(it.priceGross) || Number(srcVn?.priceGross) || Number(pol?.priceGross) || 0;
        const qty = Math.abs(Number(it.qty) || 0);
        const vnNo = nextDocNo('VN', [...next.vouchers.map(v => v.voucherNo), ...createdVns.map(v => v.voucherNo)]);
        const sup = next.suppliers.find(s => s.elsAccount === th.supplierEls);
        createdVns.push({
          id: `VN-RET-${Date.now()}-${it.lineNo}`,
          voucherNo: vnNo,
          lineNo: it.lineNo,
          refDocNo: th.returnNo,
          refLineNo: it.lineNo,
          supplierEls: th.supplierEls,
          supplierErp: sup?.erpCode || srcVn?.supplierErp || 'V20260104',
          supplierName: th.supplierName,
          voucherDate: TODAY,
          status: '正常',
          moveDesc: '退货',
          moveCode: '122',
          direction: '-',
          qty: -qty,
          reversedQty: 0,
          unit: it.unit || '件',
          materialCode: it.materialCode,
          materialName: it.materialName,
          priceGross: unitPrice,
          amountGross: Number((-qty * unitPrice).toFixed(4)),
          poNo: it.poNo || th.poNo,
          poLineNo: it.poLineNo || 1,
          factory: th.factory || srcVn?.factory || pol?.factory || 'D01_东莞塘厦智能制造一厂',
          purchaseOrg: po?.purchaseOrg || srcVn?.purchaseOrg || 'C02_智能充电事业部采购部',
          reconFlag: '未对账',
          erpSync: '待推送ERP',
          sourceType: '退货出库',
        });
      }
      th.status = '已完成';
      th.outboundTime = NOW_STR();
      next.vouchers.unshift(...createdVns);
      // 退货出库完成后，原冻结凭证可解冻恢复正常（由 122/- 负数凭证在对账时抵减）
      unfreezeReturnVouchers(next, th);

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/return/outbound',
        content: `退货通知 ${th.returnNo} 完成出库，生成 122/- 凭证 ${createdVns.map(v => v.voucherNo).join(', ')}`,
        docNo: th.returnNo,
        actionType: '退货出库',
      });
      return { state: next, result: { returnOrder: th, vouchers: createdVns } };
    }

    case 'CANCEL_RETURN_ORDER': {
      const { id, nextStatus = '作废', reason = '' } = action; // nextStatus: '作废' | '已退回'
      const th = next.returnOrders.find(t => t.id === id);
      if (!th) throw new Error('退货单不存在');
      if (th.status === '已完成') throw new Error('已完成出库的退货单不可作废或退回');
      if (nextStatus === '已退回' && !String(reason || '').trim()) {
        throw new Error('供应商拒绝退货须填写具体原因');
      }
      th.status = nextStatus;
      if (reason) th.rejectReason = String(reason).trim();
      unfreezeReturnVouchers(next, th);
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/return/cancel',
        content: `退货单 ${th.returnNo} 变更为「${nextStatus}」，关联冻结凭证已自动解冻恢复正常${reason ? `（${reason}）` : ''}`,
        docNo: th.returnNo,
        actionType: nextStatus === '已退回' ? '供方拒绝退货' : '作废退货单',
      });
      return { state: next, result: th };
    }

    /* ==================== 4. 质量协同（IQC检测 / 质量申诉 / 下推8D与扣款 / 8D评审闭环） ==================== */
    case 'SAVE_IQC_CHECK': {
      const { data, isNew } = action;
      if (!data) throw new Error('检测单数据不能为空');
      const items = (data.items?.length ? data.items : [{
        lineNo: 1,
        sourceType: data.sourceType || '收货凭证',
        sourceNo: data.voucherNo || '',
        sourceLineNo: 1,
        inspectType: 'AQL 0.4 抽检',
        poNo: data.poNo || '',
        poLineNo: 1,
        materialCode: data.materialCode || '',
        materialName: data.materialName || '',
        checkQty: Number(data.checkQty) || 0,
        passQty: Number(data.passQty ?? data.checkQty) || 0,
        failQty: Number(data.failQty) || 0,
        decision: data.decision || '待录入',
        result: data.result || '待判定',
      }]).map((it, idx) => ({ ...it, lineNo: idx + 1 }));
      const totalCheck = items.reduce((s, i) => s + (Number(i.checkQty) || 0), 0);
      let saved;
      if (isNew || !next.incomingChecks.some(c => c.id === data.id)) {
        const checkNo = data.checkNo || nextDocNo('CK', next.incomingChecks.map(c => c.checkNo));
        saved = {
          ...data,
          id: data.id || `CK-${Date.now()}`,
          checkNo,
          status: data.status || '检测中',
          needApproval: data.needApproval || '否',
          approvalStatus: data.needApproval === '是' ? '审批中' : '无需审批',
          checkQty: totalCheck,
          passQty: totalCheck,
          failQty: 0,
          decision: '待录入',
          result: '待判定',
          checkDate: data.checkDate || TODAY,
          erpSync: '待推送ERP',
          items,
          attachments: data.attachments || [],
          appeals: [],
        };
        next.incomingChecks.unshift(saved);
        if (saved.needApproval === '是') {
          createBpmTaskInline(next, {
            bizType: '来料检测评审审批',
            bizNo: saved.checkNo,
            route: 'incomingChecks',
            theme: `${saved.checkNo} ${saved.materialName} 来料质检审批`,
            currentNode: 'SQE品质会签',
            starter: actor,
          });
        }
      } else {
        const idx = next.incomingChecks.findIndex(c => c.id === data.id);
        saved = { ...next.incomingChecks[idx], ...data, checkQty: totalCheck, items };
        next.incomingChecks[idx] = saved;
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/quality/saveIqc',
        content: `${isNew ? '创建' : '更新'}来料检测单 ${saved.checkNo}（共 ${items.length} 行）`,
        docNo: saved.checkNo,
        actionType: isNew ? '新建检测单' : '更新检测单',
      });
      return { state: next, result: saved };
    }

    case 'RECORD_IQC_RESULT': {
      const { id, decision, failQty, remark, lineResults, needApproval } = action;
      const ck = next.incomingChecks.find(c => c.id === id);
      if (ck) {
        if (needApproval !== undefined) ck.needApproval = needApproval;
        let totalCheck = Number(ck.checkQty) || 0;
        let totalFail = 0;
        let totalPass = 0;
        let finalDecision = decision || '接收';

        if (Array.isArray(lineResults) && lineResults.length && Array.isArray(ck.items) && ck.items.length) {
          ck.items = ck.items.map(it => {
            const lr = lineResults.find(r => r.lineNo === it.lineNo);
            if (!lr) return it;
            const d = lr.decision || '接收';
            const passLine = d === '接收';
            const bad = passLine ? 0 : Math.min(Number(it.checkQty) || 0, Math.max(1, Number(lr.failQty) || 0));
            const ok = Math.max(0, (Number(it.checkQty) || 0) - bad);
            return { ...it, decision: d, failQty: bad, passQty: ok, result: passLine ? '合格' : '不合格' };
          });
          totalCheck = ck.items.reduce((s, i) => s + (Number(i.checkQty) || 0), 0);
          totalFail = ck.items.reduce((s, i) => s + (Number(i.failQty) || 0), 0);
          totalPass = ck.items.reduce((s, i) => s + (Number(i.passQty) || 0), 0);
          const badLine = ck.items.find(i => i.result === '不合格');
          finalDecision = badLine ? badLine.decision : '接收';
        } else {
          const isPass = finalDecision === '接收';
          totalFail = isPass ? 0 : Math.min(totalCheck || 999999, Math.max(1, Number(failQty) || 0));
          totalPass = Math.max(0, totalCheck - totalFail);
          if (Array.isArray(ck.items) && ck.items.length === 1) {
            ck.items[0] = {
              ...ck.items[0],
              decision: finalDecision,
              failQty: totalFail,
              passQty: totalPass,
              result: isPass ? '合格' : '不合格',
            };
          }
        }

        const isPassAll = totalFail === 0 && finalDecision === '接收';
        ck.decision = finalDecision;
        ck.result = isPassAll ? '合格' : '不合格';
        ck.checkQty = totalCheck;
        ck.failQty = totalFail;
        ck.passQty = totalPass;
        ck.status = '检测完成';
        if (remark !== undefined) ck.remark = remark;

        if (ck.needApproval === '是' && ck.approvalStatus !== '审批通过') {
          ck.approvalStatus = '审批中';
          createBpmTaskInline(next, {
            bizType: '来料检测结果审批',
            bizNo: ck.checkNo,
            route: 'incomingChecks',
            theme: `${ck.checkNo} ${ck.materialName} IQC判定「${ck.result}/${ck.decision}」审批`,
            currentNode: 'SQE品质会签',
            starter: actor,
          });
        }

        const vn = next.vouchers.find(v => v.voucherNo === ck.voucherNo);
        if (vn) {
          vn.status = '正常';
          if (!isPassAll && totalFail > 0) {
            const revNo = nextDocNo('VN', next.vouchers.map(v => v.voucherNo));
            next.vouchers.unshift({
              ...vn,
              id: `VN-IQC-${Date.now()}`,
              voucherNo: revNo,
              voucherDate: TODAY,
              moveDesc: '冲销收货',
              moveCode: '102',
              direction: '-',
              qty: -totalFail,
              reversedQty: 0,
              amountGross: Number((-totalFail * (Number(vn.priceGross) || 0)).toFixed(4)),
              reconFlag: '未对账',
              sourceType: '质检收货',
            });
          }
        }

        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/quality/recordIqc',
          content: `来料检测 ${ck.checkNo} 判定【${ck.result}/${ck.decision}】（合格 ${ck.passQty}，不良 ${ck.failQty}）`,
          docNo: ck.checkNo,
          actionType: 'IQC判定',
        });
        if (ck.syncSupplier === '是') {
          pushMessage(next, {
            sender: actor,
            receiverRole: 'supplier',
            supplierEls: ck.supplierEls,
            title: `【IQC检验结果通知】${ck.checkNo} 判定「${ck.result}/${ck.decision}」`,
            content: `物料 ${ck.materialName} 送检 ${ck.checkQty}，合格 ${ck.passQty}，不良 ${ck.failQty}${!isPassAll ? '，如有异议可在线提交复检申诉' : ''}。`,
            bizType: '来料检测',
            actionType: ck.result,
            route: 'incomingChecks',
            docNo: ck.checkNo,
          });
        }
      }
      return { state: next, result: ck || null };
    }

    case 'PUSH_IQC_TO_RECTIFICATION': {
      const ck = next.incomingChecks.find(c => c.id === action.id);
      if (!ck) throw new Error('来料检测单不存在');
      const zgNo = nextDocNo('ZG', next.rectifications.map(z => z.zgNo));
      const sup = next.suppliers.find(s => s.elsAccount === ck.supplierEls);
      const po = next.purchaseOrders.find(p => p.poNo === ck.poNo);
      const zg = {
        id: `ZG-${Date.now()}`,
        zgNo,
        title: `${ck.materialName} IQC检验不良(${ck.failQty}) 8D质量整改单`,
        supplierEls: ck.supplierEls,
        supplierName: ck.supplierName,
        supplierErp: ck.supplierErp || sup?.erpCode || '',
        companyCode: ck.company || 'G01_深圳强盛科技股份有限公司',
        purchaseOrg: po?.purchaseOrg || 'C01_强盛集团战略采购中心',
        supplierOwner: sup?.contactName || '质量经理',
        zgType: '质量整改',
        status: '整改中',
        dueDate: '2026-12-10',
        publishFlag: '已发布',
        applicant: actor,
        dept: '803_来料品质部(IQC)',
        conclusion: '',
        rejectReason: '',
        attachments: [],
        items: [
          {
            seq: 1,
            sourceType: '来料检测',
            sourceNo: ck.checkNo,
            defectType: `IQC判定${ck.decision}`,
            severity: ck.failQty >= 50 ? '高' : '中',
            occurTime: ck.checkDate || TODAY,
            issueType: '来料批次不良',
            summary: `${ck.materialName}(${ck.materialCode}) 送检${ck.checkQty}，不良${ck.failQty}，${ck.remark || '超AQL允收标准'}`,
            rootCause: '',
            tempAction: '',
            permAction: '',
          },
        ],
        reviewTeam: [
          { seq: 1, account: 'zhangwei_张伟', name: '张伟', phone: '13823508804', email: 'zhangwei@qstech.com', decision: '待评审', opinion: '', isLeader: '是' },
          { seq: 2, account: 'lifeng_李峰', name: '李峰', phone: '13823508803', email: 'lifeng@qstech.com', decision: '待评审', opinion: '', isLeader: '否' },
        ],
      };
      next.rectifications.unshift(zg);
      ck.linkedZgNo = zgNo;
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/quality/pushRectification',
        content: `来料检测 ${ck.checkNo} 一键下推 8D 整改单 ${zgNo}`,
        docNo: zgNo,
        actionType: '下推8D整改',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: ck.supplierEls,
        title: `【新8D整改单】${zgNo} 源于 ${ck.checkNo}`,
        content: `请于 ${zg.dueDate} 前提交D4-D8根因分析及永久改善对策。`,
        bizType: '供应商整改',
        actionType: '下发整改',
        route: 'rectifications',
        docNo: zgNo,
      });
      return { state: next, result: zg };
    }

    case 'PUSH_IQC_TO_DEDUCT': {
      const { id, amountGross, deductMode = '票扣', reason } = action;
      const ck = next.incomingChecks.find(c => c.id === id);
      if (!ck) throw new Error('来料检测单不存在');
      const vn = next.vouchers.find(v => v.voucherNo === ck.voucherNo);
      const po = next.purchaseOrders.find(p => p.poNo === ck.poNo);
      const autoAmt = Number(amountGross) || Number(((ck.failQty || 1) * (Number(vn?.priceGross) || 10)).toFixed(2));
      if (!Array.isArray(next.deductCosts)) next.deductCosts = [];
      const dcNo = nextDocNo('DC', next.deductCosts.map(d => d.dcNo));
      const dc = {
        id: `DC-${Date.now()}`,
        dcNo,
        templateCode: 'TC2026041405',
        templateName: '采购质量扣款单',
        version: '1',
        reconFlag: '未对账',
        status: '待确认',
        purchaseOrg: po?.purchaseOrg || 'C01_强盛集团战略采购中心',
        company: ck.company || 'G01_深圳强盛科技股份有限公司',
        supplierEls: ck.supplierEls,
        supplierName: ck.supplierName,
        deductMode,
        taxCode: 'J13',
        taxRate: 13,
        amountGross: autoAmt,
        reason: reason || `来料检测 ${ck.checkNo} 判定「${ck.decision}」，不良数 ${ck.failQty}，触发品质异常索赔扣款`,
        refDocNo: ck.voucherNo || ck.checkNo,
        needSupplierConfirm: '是',
      };
      next.deductCosts.unshift(dc);
      ck.linkedDcNo = dcNo;
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/quality/pushDeduct',
        content: `来料检测 ${ck.checkNo} 一键发起质量扣款单 ${dcNo}（${deductMode} ¥${autoAmt}）`,
        docNo: dcNo,
        actionType: '下推质量扣款',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: ck.supplierEls,
        title: `【质量扣款单待确认】${dcNo}（¥${autoAmt}）`,
        content: dc.reason,
        bizType: '扣款管理',
        actionType: '质量索赔',
        route: 'deductCosts',
        docNo: dcNo,
      });
      return { state: next, result: dc };
    }

    case 'SUBMIT_IQC_APPEAL': {
      const { id, reason, evidenceName = '' } = action;
      const ck = next.incomingChecks.find(c => c.id === id);
      if (!ck) throw new Error('来料检测单不存在');
      if (!String(reason || '').trim()) throw new Error('质量申诉必须填写具体申诉理由');
      if (!Array.isArray(ck.appeals)) ck.appeals = [];
      const appeal = {
        id: `APL-${Date.now()}`,
        submitter: actor,
        submitTime: NOW_STR(),
        reason: String(reason).trim(),
        evidenceName,
        status: '申诉中',
        reply: '',
        reviewer: '',
        reviewTime: '',
      };
      ck.appeals.unshift(appeal);
      ck.appealStatus = '申诉中';
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/quality/appeal',
        content: `供应商就来料检测 ${ck.checkNo} 发起复检/质量申诉：${appeal.reason}`,
        docNo: ck.checkNo,
        actionType: '质量申诉',
      });
      pushMessage(next, {
        senderEls: ck.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【供方质量申诉待复核】${ck.checkNo} (${ck.supplierName})`,
        content: `申诉理由：${appeal.reason}，请SQE审核是否安排复检。`,
        bizType: '来料检测',
        actionType: '质量申诉',
        route: 'incomingChecks',
        docNo: ck.checkNo,
      });
      return { state: next, result: appeal };
    }

    case 'REVIEW_IQC_APPEAL': {
      const { id, appealId, accept = true, reply = '' } = action;
      const ck = next.incomingChecks.find(c => c.id === id);
      const appeal = ck?.appeals?.find(a => a.id === appealId) || ck?.appeals?.[0];
      if (!ck || !appeal) throw new Error('申诉记录不存在');
      appeal.status = accept ? '申诉通过(安排复检)' : '申诉驳回';
      appeal.reply = reply || (accept ? '同意安排加严复检，检测单重开为检测中' : '经复核样品外观确实超标，维持原判定');
      appeal.reviewer = actor;
      appeal.reviewTime = NOW_STR();
      ck.appealStatus = accept ? '申诉成功' : '已驳回';
      if (accept) {
        ck.status = '检测中';
        ck.decision = '待录入';
        ck.result = '待判定';
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/quality/reviewAppeal',
        content: `SQE复核质量申诉 ${ck.checkNo}：${appeal.status}（${appeal.reply}）`,
        docNo: ck.checkNo,
        actionType: '申诉复核',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: ck.supplierEls,
        title: `【质量申诉复核结果】${ck.checkNo}：${appeal.status}`,
        content: appeal.reply,
        bizType: '来料检测',
        actionType: appeal.status,
        route: 'incomingChecks',
        docNo: ck.checkNo,
      });
      return { state: next, result: ck };
    }

    case 'SAVE_RECTIFICATION': {
      const { data, isNew } = action;
      if (!data) throw new Error('整改单数据不能为空');
      let saved;
      if (isNew || !next.rectifications.some(z => z.id === data.id)) {
        const zgNo = data.zgNo || nextDocNo('ZG', next.rectifications.map(z => z.zgNo));
        saved = {
          ...data,
          id: data.id || `ZG-${Date.now()}`,
          zgNo,
          status: data.status || '新建',
          publishFlag: data.publishFlag || '未发布',
          applicant: data.applicant || actor,
          attachments: data.attachments || [],
          items: data.items || [],
          reviewTeam: data.reviewTeam?.length ? data.reviewTeam : [
            { seq: 1, account: 'zhangwei_张伟', name: '张伟', phone: '13823508804', email: 'zhangwei@qstech.com', decision: '待评审', opinion: '', isLeader: '是' },
          ],
        };
        next.rectifications.unshift(saved);
      } else {
        const idx = next.rectifications.findIndex(z => z.id === data.id);
        saved = { ...next.rectifications[idx], ...data };
        next.rectifications[idx] = saved;
      }
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/rectification/save',
        content: `${isNew ? '创建' : '更新'}8D整改单 ${saved.zgNo}（${saved.title}）`,
        docNo: saved.zgNo,
        actionType: isNew ? '新建整改单' : '更新整改单',
      });
      return { state: next, result: saved };
    }

    case 'PUBLISH_RECTIFICATION': {
      const zg = next.rectifications.find(z => z.id === action.id);
      if (!zg) throw new Error('整改单不存在');
      zg.status = '整改中';
      zg.publishFlag = '已发布';
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/rectification/publish',
        content: `发布 8D 整改单 ${zg.zgNo} 至供应商 ${zg.supplierName}`,
        docNo: zg.zgNo,
        actionType: '发布整改单',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: zg.supplierEls,
        title: `【新8D质量整改单】${zg.zgNo} ${zg.title}`,
        content: `请于 ${zg.dueDate} 前完成8D原因分析与纠正措施填报。`,
        bizType: '供应商整改',
        actionType: '发布整改',
        route: 'rectifications',
        docNo: zg.zgNo,
      });
      return { state: next, result: zg };
    }

    case 'SUPPLIER_SUBMIT_8D': {
      const { id, items, attachments } = action;
      const zg = next.rectifications.find(z => z.id === id);
      if (!zg) throw new Error('整改单不存在');
      if (items?.length) zg.items = items;
      if (attachments) zg.attachments = attachments;
      zg.status = '评审中';
      zg.rejectReason = '';
      // 重置驳回状态评审成员为待评审，方便重新会签
      zg.reviewTeam = (zg.reviewTeam || []).map(m => ({ ...m, decision: '待评审' }));
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/rectification/submit8d',
        content: `供应商提交 8D 改善报告 ${zg.zgNo}，进入SQE评审小组会签`,
        docNo: zg.zgNo,
        actionType: '提交8D报告',
      });
      pushMessage(next, {
        senderEls: zg.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【8D报告待评审】${zg.zgNo} (${zg.supplierName})`,
        content: `供应商已提交根因分析、临时围堵及永久预防措施，请评审小组审核。`,
        bizType: '供应商整改',
        actionType: '提交评审',
        route: 'rectifications',
        docNo: zg.zgNo,
      });
      return { state: next, result: zg };
    }

    case 'SUPPLIER_REJECT_RECTIFICATION': {
      const { id, reason } = action;
      const zg = next.rectifications.find(z => z.id === id);
      if (!zg) throw new Error('整改单不存在');
      if (!String(reason || '').trim()) throw new Error('拒绝/申诉整改单须填写具体原因说明');
      zg.status = '已拒绝';
      zg.rejectReason = String(reason).trim();
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/rectification/supplierReject',
        content: `供应商拒绝/申诉整改单 ${zg.zgNo}：${zg.rejectReason}`,
        docNo: zg.zgNo,
        actionType: '供方拒绝整改',
      });
      pushMessage(next, {
        senderEls: zg.supplierEls,
        sender: actor,
        receiverRole: 'buyer',
        title: `【整改单被供方拒绝/申诉】${zg.zgNo}`,
        content: `理由：${zg.rejectReason}，请SQE介入沟通或重新下发。`,
        bizType: '供应商整改',
        actionType: '供方拒绝',
        route: 'rectifications',
        docNo: zg.zgNo,
      });
      return { state: next, result: zg };
    }

    case 'SUBMIT_RECTIFICATION_REVIEW': {
      const { id, memberAccount, decision = '同意', opinion = '', forceAll = false } = action;
      const zg = next.rectifications.find(z => z.id === id);
      if (!zg) throw new Error('整改单不存在');
      if (!['评审中', '评审完成'].includes(zg.status)) {
        throw new Error(`当前状态「${zg.status}」不可执行评审`);
      }
      if (decision === '驳回' && !String(opinion || '').trim()) {
        throw new Error('驳回 8D 改善报告必须填写具体退回整改意见');
      }
      if (!Array.isArray(zg.reviewTeam) || !zg.reviewTeam.length) {
        zg.reviewTeam = [{ seq: 1, account: actor, name: actor, decision: '待评审', opinion: '', isLeader: '是' }];
      }
      if (forceAll) {
        zg.reviewTeam = zg.reviewTeam.map(m => ({ ...m, decision, opinion: opinion || m.opinion || '同意闭环' }));
      } else {
        const target = zg.reviewTeam.find(m => m.account === memberAccount)
          || zg.reviewTeam.find(m => m.decision === '待评审')
          || zg.reviewTeam[0];
        target.decision = decision;
        target.opinion = opinion || (decision === '同意' ? '根因清晰、对策有效，同意闭环' : '改善证据不足，退回补充');
      }

      if (decision === '驳回') {
        zg.status = '整改中';
        pushMessage(next, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: zg.supplierEls,
          title: `【8D评审驳回】${zg.zgNo} 退回重新整改`,
          content: `评审意见：${opinion}，请补充验证证据后重新提交。`,
          bizType: '供应商整改',
          actionType: '评审驳回',
          route: 'rectifications',
          docNo: zg.zgNo,
        });
      } else {
        const allApproved = zg.reviewTeam.every(m => m.decision === '同意');
        zg.status = allApproved ? '评审完成' : '评审中';
      }

      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/rectification/review',
        content: `8D整改单 ${zg.zgNo} 成员评审【${decision}】（当前状态：${zg.status}）${opinion ? `：${opinion}` : ''}`,
        docNo: zg.zgNo,
        actionType: decision === '同意' ? '评审同意' : '评审驳回',
      });
      return { state: next, result: zg };
    }

    case 'CLOSE_RECTIFICATION': {
      const { id, conclusion } = action;
      const zg = next.rectifications.find(z => z.id === id);
      if (!zg) throw new Error('整改单不存在');
      if (!['评审完成', '评审中'].includes(zg.status)) {
        throw new Error('仅「评审完成」状态的整改单允许执行结案归档');
      }
      zg.status = '整改完成';
      zg.conclusion = conclusion || '评审小组一致通过8D改善验证，首件CPK达标，正式结案归档。';
      zg.reviewTeam = (zg.reviewTeam || []).map(m => (m.decision === '待评审' ? { ...m, decision: '同意', opinion: m.opinion || '同意结案' } : m));
      appendAuditLog(next, {
        user: actor,
        method: 'POST /srm/rectification/close',
        content: `8D整改单 ${zg.zgNo} 结案归档（结论：${zg.conclusion}）`,
        docNo: zg.zgNo,
        actionType: '整改结案',
      });
      pushMessage(next, {
        sender: actor,
        receiverRole: 'supplier',
        supplierEls: zg.supplierEls,
        title: `【8D整改已结案】${zg.zgNo}`,
        content: zg.conclusion,
        bizType: '供应商整改',
        actionType: '整改完成',
        route: 'rectifications',
        docNo: zg.zgNo,
      });
      return { state: next, result: zg };
    }

    /* ==================== 5. 跨单据 ERP 真实同步动作 ==================== */
    case 'SYNC_ERP_DOCS': {
      const { collection, ids = [], prefix = 'SAP_DOC' } = action;
      const list = next[collection];
      if (!Array.isArray(list)) throw new Error(`未知单据集合 ${collection}`);
      const synced = [];
      for (const item of list) {
        if (ids.includes(item.id)) {
          item.erpSync = '同步成功';
          item.erpMsg = `${prefix}_${Date.now().toString().slice(-6)}`;
          item.erpSyncTime = NOW_STR();
          synced.push(item.poNo || item.dn_no || item.voucherNo || item.returnNo || item.checkNo || item.id);
        }
      }
      if (synced.length) {
        appendAuditLog(next, {
          user: actor,
          method: 'POST /srm/erp/sync',
          content: `推送 ${synced.length} 条单据至 SAP ERP 同步成功：${synced.join(', ')}`,
          docNo: synced[0],
          actionType: '推送ERP',
        });
      }
      return { state: next, result: synced };
    }

    default:
      return null;
  }
}
