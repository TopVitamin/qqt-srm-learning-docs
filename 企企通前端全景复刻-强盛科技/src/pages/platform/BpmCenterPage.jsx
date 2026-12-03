import { useMemo, useState } from 'react';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtDialog, QqtSelect } from '../../components/Primitives';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { appendAuditLog, getActor, pushMessage, useSrmStore } from '../../store/srmStore';

const BOX_MAP = {
  bpmTodo: 'todo',
  bpmUnread: 'unread',
  bpmTransferred: 'transferred',
  bpmDone: 'done',
  bpmRead: 'read',
  bpmStarted: 'started',
};

const BOX_LABELS = {
  todo: '待办审批',
  unread: '待阅审批',
  transferred: '转办给我',
  done: '已办审批',
  read: '已阅审批',
  started: '已发审批',
};

export function BpmCenterPage({ ctx }) {
  const { pageKey, navigate, notify, openBpmFlow } = ctx;
  const { state, dispatch, commit } = useSrmStore();
  const actor = getActor(ctx);

  const curBox = BOX_MAP[pageKey] || 'todo';
  const buyerAccounts = state.buyerAccounts || [];
  const defaultTransferTo = useMemo(
    () => buyerAccounts.find(a => a.accountCode !== actor)?.accountCode || buyerAccounts[0]?.accountCode || '',
    [buyerAccounts, actor]
  );

  const [modalTask, setModalTask] = useState(null);
  const [opinion, setOpinion] = useState('');
  const [transferTo, setTransferTo] = useState(defaultTransferTo);
  const [transferError, setTransferError] = useState('');
  const [withdrawTarget, setWithdrawTarget] = useState(null);

  const rows = useMemo(
    () => (state.bpmTasks || []).filter(t => t.box === curBox),
    [state.bpmTasks, curBox]
  );

  const openActionModal = (task, mode) => {
    setOpinion('');
    setTransferError('');
    if (mode === 'transfer') {
      setTransferTo(defaultTransferTo);
    }
    setModalTask({ task, mode });
  };

  const handleDecision = (task, mode) => {
    try {
      const res = dispatch({
        type: 'HANDLE_BPM_TASK',
        taskId: task.id,
        mode,
        opinion: opinion.trim(),
        transferTo: mode === 'transfer' ? (transferTo || defaultTransferTo) : undefined,
        actor,
      });

      const syncText = res?.syncInfo
        ? `，已同步回写${res.syncInfo.entity}(${res.syncInfo.docNo})为「${res.syncInfo.approvalStatus}」`
        : '';

      if (mode === 'transfer') {
        notify(`单据 ${task.bizNo} 已由 ${actor} 转交至 ${transferTo || defaultTransferTo}`);
      } else if (mode === 'approve') {
        notify(`单据 ${task.bizNo} 审批通过${syncText}`);
      } else if (mode === 'reject') {
        notify(`单据 ${task.bizNo} 已审批拒绝${syncText}`, 'warn');
      }
      setModalTask(null);
      setOpinion('');
    } catch (err) {
      notify(err?.message || '审批处理失败', 'error');
    }
  };

  const handleMarkRead = task => {
    try {
      dispatch({
        type: 'HANDLE_BPM_TASK',
        taskId: task.id,
        mode: 'read',
        opinion: '已知悉并阅毕',
        actor,
      });
      notify(`单据 ${task.bizNo} 已标为已阅`);
    } catch (err) {
      notify(err?.message || '标为已阅失败', 'error');
    }
  };

  const handleWithdraw = (task, reasonText) => {
    try {
      const res = dispatch({
        type: 'HANDLE_BPM_TASK',
        taskId: task.id,
        mode: 'withdraw',
        opinion: reasonText || '撤回重新审核',
        actor,
      });
      const syncText = res?.syncInfo
        ? `，${res.syncInfo.entity}状态已同步为「${res.syncInfo.approvalStatus}」`
        : '';
      notify(`已撤销 ${task.bizNo} 审批并退回待办${syncText}`);
    } catch (err) {
      notify(err?.message || '撤销审批失败', 'error');
    }
  };

  const handleUrge = row => {
    commit(prev => {
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/bpm/urge',
        content: `催办审批流程：${row.bizType} (${row.bizNo})，当前节点：${row.currentNode}`,
        docNo: row.bizNo,
        actionType: '流程催办',
      });
      pushMessage(prev, {
        sender: actor,
        receiverRole: 'buyer',
        title: `【审批催办】${row.bizNo} ${row.theme}`,
        content: `${actor} 发起了流程催办，请节点「${row.currentNode}」尽快处理。`,
        bizType: row.bizType,
        actionType: '催办提醒',
        route: row.route || 'bpmTodo',
        docNo: row.bizNo,
      });
      return prev;
    });
    notify(`已向「${row.currentNode}」处理人发送企微与站内信催办提醒`);
  };

  const columns = [
    { key: 'bizType', title: '审批业务类型', width: 150 },
    {
      key: 'bizNo',
      title: '业务单号',
      width: 165,
      onClick: r => navigate(r.route, r.bizNo),
    },
    { key: 'theme', title: '流程主题', width: 310 },
    { key: 'starter', title: '发起人', width: 145 },
    ...(curBox === 'transferred'
      ? [
          { key: 'transferBy', title: '转办人', width: 145 },
          { key: 'transferNote', title: '转办说明', width: 210 },
        ]
      : []),
    ...(curBox === 'done'
      ? [
          {
            key: 'result',
            title: '处理结果',
            width: 115,
            render: v => <QqtStatusBadge value={v || '已处理'} />,
          },
          { key: 'handleTime', title: '处理时间', width: 165 },
        ]
      : []),
    ...(curBox === 'read'
      ? [
          {
            key: 'readTime',
            title: '已阅时间',
            width: 165,
            render: (_, r) => <span className="font-mono text-[12px]">{r.handleTime || r.readTime || '—'}</span>,
            exportValue: r => r.handleTime || r.readTime || '',
          },
        ]
      : []),
    { key: 'currentNode', title: '当前节点名称', width: 165 },
    {
      key: 'status',
      title: '流程状态',
      width: 105,
      render: v => <QqtStatusBadge value={v} />,
    },
    { key: 'arriveTime', title: '节点到达时间', width: 170 },
  ];

  return (
    <>
      <StandardListPage
        key={pageKey}
        tableCode={`Bpm_${curBox}`}
        caption={`审批中心 · ${BOX_LABELS[curBox] || '审批列表'}`}
        rows={rows}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '流转中', label: '流转中' },
          { key: '已结束', label: '已结束' },
        ]}
        queryFields={[
          { key: 'theme', label: '流程主题/单号', placeholder: '请输入流程主题或单号', keys: ['theme', 'bizNo', 'starter'] },
          { key: 'bizType', label: '审批业务类型', placeholder: '请输入业务类型', keys: ['bizType'] },
        ]}
        toolbarActions={({ selectedRows, clearSelection, exportCsv }) => [
          ...(curBox === 'unread'
            ? [
                {
                  label: '批量已阅',
                  tone: 'primary',
                  disabled: !selectedRows.length,
                  onClick: () => {
                    let okCount = 0;
                    selectedRows.forEach(item => {
                      try {
                        dispatch({
                          type: 'HANDLE_BPM_TASK',
                          taskId: item.id,
                          mode: 'read',
                          opinion: '批量已阅确认',
                          actor,
                        });
                        okCount += 1;
                      } catch {
                        /* skip failed item */
                      }
                    });
                    clearSelection();
                    notify(`已将 ${okCount} 条待阅事项标为已阅并写入流转日志`);
                  },
                },
              ]
            : []),
          { label: '导出列表', onClick: () => exportCsv(`审批中心_${BOX_LABELS[curBox] || curBox}`) },
        ]}
        columns={columns}
        actionWidth={295}
        rowActions={row => {
          const base = [
            { label: '详情', onClick: () => navigate(row.route, row.bizNo) },
          ];
          if (curBox === 'todo' || curBox === 'transferred') {
            base.push(
              { label: '审批通过', onClick: () => openActionModal(row, 'approve') },
              { label: '审批拒绝', danger: true, onClick: () => openActionModal(row, 'reject') },
              { label: '转交', onClick: () => openActionModal(row, 'transfer') }
            );
          }
          if (curBox === 'unread') {
            base.push({
              label: '标为已阅',
              onClick: () => handleMarkRead(row),
            });
          }
          if (curBox === 'done') {
            const ended = row.status === '已结束';
            base.push({
              label: '撤销审批',
              disabled: ended,
              reason: ended ? '该审批流程已结束，不可撤销' : '撤回审批并退回待办审批',
              onClick: () => setWithdrawTarget(row),
            });
          }
          if (curBox === 'started') {
            base.push({
              label: '催办',
              disabled: row.status === '已结束',
              reason: row.status === '已结束' ? '已结束流程无需催办' : '向当前审批节点发送催办提醒',
              onClick: () => handleUrge(row),
            });
          }
          base.push({
            label: '查看流程',
            onClick: () =>
              openBpmFlow({
                docNo: row.bizNo,
                bizType: row.bizType,
                status: row.status,
                logs: row.logs,
              }),
          });
          return base;
        }}
      />

      {modalTask && (
        <QqtDialog
          open
          title={
            modalTask.mode === 'approve'
              ? '审批通过确认'
              : modalTask.mode === 'reject'
              ? '审批拒绝确认'
              : '流程转交委派'
          }
          width={500}
          onClose={() => { setTransferError(''); setModalTask(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setTransferError(''); setModalTask(null); }}>取消</QqtButton>
              <QqtButton
                tone={modalTask.mode === 'reject' ? 'danger' : 'primary'}
                onClick={() => {
                  if (modalTask.mode === 'transfer' && !transferTo) {
                    setTransferError('请选择转交接收人(子账号)');
                    notify('请选择转交接收人(子账号)', 'error');
                    return;
                  }
                  setTransferError('');
                  handleDecision(modalTask.task, modalTask.mode);
                }}
              >
                {modalTask.mode === 'approve' ? '确认通过' : modalTask.mode === 'reject' ? '确认拒绝' : '确认转交'}
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div className="p-3 bg-[#fafafa] border border-[#e8e8e8] rounded space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span><strong>业务单号：</strong><span className="font-mono">{modalTask.task.bizNo}</span></span>
                <QqtStatusBadge value={modalTask.task.bizType} tone="info" />
              </div>
              <div className="text-[#595959]">{modalTask.task.theme}</div>
              <div className="text-[12px] text-[#8c8c8c]">当前处理人：{actor} · 当前节点：{modalTask.task.currentNode}</div>
            </div>
            {modalTask.mode === 'transfer' && (
              <label className="block">
                <span className="block mb-1 text-[#595959]">
                  <em className="qqt-req-star">*</em>转交接收人(子账号)：
                </span>
                <QqtSelect
                  value={transferTo}
                  onChange={v => {
                    if (transferError) setTransferError('');
                    setTransferTo(v);
                  }}
                  options={buyerAccounts.map(a => ({
                    value: a.accountCode,
                    label: `${a.accountCode} (${a.roleName})`,
                  }))}
                  className={`w-full ${transferError ? '[&_select]:!border-[#ff4d4f]' : ''}`}
                />
                {transferError && <div className="qqt-form-error">{transferError}</div>}
              </label>
            )}
            <label className="block">
              <span className="block mb-1 text-[#595959]">
                {modalTask.mode === 'reject' ? '拒绝原因/退回说明：' : '审批/转交意见：'}
              </span>
              <textarea
                rows={3}
                value={opinion}
                onChange={e => setOpinion(e.target.value)}
                placeholder={
                  modalTask.mode === 'approve'
                    ? '同意按流程执行（通过后将自动回写源业务单据状态）...'
                    : modalTask.mode === 'reject'
                    ? '请输入驳回原因或补充资料要求...'
                    : '请输入转交协审说明...'
                }
                className="qqt-input w-full h-auto py-1.5"
              />
            </label>
          </div>
        </QqtDialog>
      )}

      <QqtConfirmDialog
        open={Boolean(withdrawTarget)}
        title="撤销审批确认"
        message={withdrawTarget ? `确认撤销单据 ${withdrawTarget.bizNo} 的已办审批？` : ''}
        description="撤销后该任务将退回【待办审批】列表，并同步重置源单审批状态为「审批中」。"
        tone="warning"
        confirmText="确认撤销"
        showReason
        reasonLabel="撤销原因"
        reasonPlaceholder="请输入撤销重审说明（可选）..."
        onClose={() => setWithdrawTarget(null)}
        onConfirm={reasonText => {
          if (withdrawTarget) handleWithdraw(withdrawTarget, reasonText);
        }}
      />
    </>
  );
}
