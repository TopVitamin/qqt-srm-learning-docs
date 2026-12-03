import { useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Bell, CloudUpload, Download, Edit3, Eye, FileText, Plus, Send, Trash2, Upload,
} from 'lucide-react';
import { QqtDataTable } from '../../components/DataGrid';
import { QqtAccordion, QqtDetailShell, QqtFormGrid } from '../../components/DetailLayout';
import { StandardListPage } from '../../components/PageScaffold';
import { QqtButton, QqtCheckbox, QqtDialog, QqtEmpty, QqtSelect, QqtSwitch } from '../../components/Primitives';
import { QqtStatusBadge } from '../../components/StatusBadge';
import { QqtConfirmDialog } from '../../components/ConfirmDialog';
import { triggerFileBlobDownload } from '../../components/AttachmentPanel';
import { appendAuditLog, getActor, nextDocNo, NOW_STR, pushMessage, selectOrgOptions, TODAY, useSrmStore } from '../../store/srmStore';

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function calcNextDocVersion(docs, materialCode) {
  const existing = (docs || []).filter(d => d.materialCode === materialCode);
  if (!existing.length) return { nextVer: 'V1.0', prevVer: null };
  let maxMajor = 0;
  let maxLabel = existing[0].version || 'V1.0';
  existing.forEach(d => {
    const m = String(d.version || '').match(/(\d+)(?:\.(\d+))?/);
    if (m) {
      const major = Number(m[1]) || 0;
      const minor = Number(m[2]) || 0;
      const score = major * 100 + minor;
      const bestMatch = String(maxLabel).match(/(\d+)(?:\.(\d+))?/);
      const bestScore = bestMatch ? (Number(bestMatch[1]) || 0) * 100 + (Number(bestMatch[2]) || 0) : 0;
      if (score >= bestScore) maxLabel = d.version;
      if (major > maxMajor) maxMajor = major;
    }
  });
  return { nextVer: `V${maxMajor + 1}.0`, prevVer: maxLabel };
}

function hydrateSurveyAnswerMap(survey, record) {
  const map = {};
  const qs = survey?.questions || [];
  if (record?.answerMap && typeof record.answerMap === 'object' && Object.keys(record.answerMap).length > 0) {
    qs.forEach(q => {
      const raw = record.answerMap[q.qNo] ?? record.answerMap[String(q.qNo)];
      if (q.type === '多选') {
        map[q.qNo] = Array.isArray(raw) ? raw : raw ? String(raw).split(',').map(s => s.trim()).filter(Boolean) : [];
      } else {
        map[q.qNo] = raw ?? '';
      }
    });
    return map;
  }
  if (Array.isArray(record?.answers) && record.answers.length > 0) {
    qs.forEach((q, idx) => {
      const raw = record.answers[idx];
      if (q.type === '多选') {
        map[q.qNo] = Array.isArray(raw) ? raw : raw ? String(raw).split(',').map(s => s.trim()).filter(Boolean) : [];
      } else {
        map[q.qNo] = raw ?? '';
      }
    });
  }
  return map;
}

/* ========================= 1. 附件中心 ========================= */
export function AttachmentCenterPage({ ctx }) {
  const { state } = useSrmStore();
  const [confirmAllDownload, setConfirmAllDownload] = useState(null);

  const executeBatchDownload = targets => {
    if (!targets.length) {
      ctx.notify('当前无可下载附件', 'warn');
      return;
    }
    if (targets.length === 1) {
      const f = targets[0];
      triggerFileBlobDownload(
        f.fileName,
        `深圳强盛科技 SRM 归档附件\n业务类型：${f.bizType}\n来源单号：${f.sourceNo}\n文件名称：${f.fileName}\n上传人：${f.createdBy}\n上传时间：${f.uploadTime}\n备注：${f.remark || '—'}\n`
      );
      ctx.notify(`已触发下载：${f.fileName}`);
      return;
    }
    const manifest = targets
      .map(
        (f, i) =>
          `${i + 1}. ${f.fileName} | 业务:${f.bizType} | 来源单号:${f.sourceNo} | 大小:${formatBytes(f.fileSize)} | 上传人:${f.createdBy} | 时间:${f.uploadTime}`
      )
      .join('\n');
    triggerFileBlobDownload(
      `强盛SRM附件批量包_${targets.length}份_${TODAY}.txt`,
      `深圳强盛科技股份有限公司 SRM 全局多态附件批量打包清单\n导出时间：${NOW_STR()}\n共 ${targets.length} 份文件：\n\n${manifest}\n`
    );
    ctx.notify(`已打包触发下载 ${targets.length} 份业务附件`);
  };

  return (
    <>
      <StandardListPage
        tableCode="PurchaseAttachmentList"
        caption="全局多态附件管理中心"
        rows={state.attachments || []}
        queryFields={[
          { key: 'kw', label: '文件/来源单号', placeholder: '输入文件名、来源单号或子账号', keys: ['fileName', 'sourceNo', 'uploaderSub', 'bizType'] },
          { key: 'read', label: '查收状态', type: 'select', options: ['是', '否'] },
        ]}
        toolbarActions={({ selectedRows, filteredRows, exportCsv }) => [
          {
            label: selectedRows.length ? `批量下载 (${selectedRows.length})` : '批量下载',
            tone: 'primary',
            icon: Download,
            disabled: !filteredRows.length,
            onClick: () => {
              if (selectedRows.length > 0) {
                executeBatchDownload(selectedRows);
              } else {
                setConfirmAllDownload(filteredRows);
              }
            },
          },
          { label: '导出清单', onClick: () => exportCsv('全局附件清单') },
        ]}
        columns={[
          { key: 'bizType', title: '业务类型', width: 130 },
          { key: 'sourceNo', title: '来源单号', width: 160, onClick: r => ctx.navigate(r.route, r.sourceNo) },
          { key: 'fileType', title: '文件类型', width: 130 },
          { key: 'uploaderEls', title: '文件上传方ELS账号', width: 145, isEls: true },
          { key: 'uploaderSub', title: '上传方子账号', width: 115 },
          { key: 'uploadTime', title: '上传时间', width: 160 },
          { key: 'fileName', title: '文件名称', width: 280 },
          { key: 'filePath', title: '文件路径', width: 230 },
          {
            key: 'fileSize',
            title: '文件大小',
            width: 110,
            align: 'right',
            render: v => <span className="font-mono text-[12px]">{formatBytes(v)}</span>,
          },
          { key: 'sent', title: '发送状态', width: 90, align: 'center', render: v => <QqtStatusBadge value={v} /> },
          { key: 'read', title: '查收状态', width: 90, align: 'center', render: v => <QqtStatusBadge value={v} /> },
          { key: 'remark', title: '备注', width: 180 },
          { key: 'createdBy', title: '创建人', width: 135 },
          { key: 'createdDate', title: '创建时间', width: 160 },
          { key: 'updatedBy', title: '修改人', width: 135 },
          { key: 'updatedDate', title: '修改时间', width: 160 },
        ]}
        onElsClick={ctx.onElsClick}
        actionWidth={165}
        rowActions={row => [
          {
            label: '在线预览',
            onClick: () =>
              ctx.openPreview({
                file: {
                  name: row.fileName,
                  fileType: row.fileType,
                  docNo: row.sourceNo,
                  bizType: row.bizType,
                  size: row.fileSize,
                  uploader: row.createdBy,
                  uploadTime: row.uploadTime,
                  remark: row.remark,
                },
              }),
          },
          {
            label: '点击下载',
            onClick: () => executeBatchDownload([row]),
          },
        ]}
      />

      <QqtConfirmDialog
        open={Boolean(confirmAllDownload)}
        title="全部附件打包下载确认"
        message={`当前未勾选特定附件，是否打包下载列表中的全部 ${confirmAllDownload?.length || 0} 份附件？`}
        description="您也可以先在列表左侧复选框中勾选需要下载的指定业务附件。"
        tone="primary"
        confirmText="下载全部"
        onClose={() => setConfirmAllDownload(null)}
        onConfirm={() => {
          if (confirmAllDownload) executeBatchDownload(confirmAllDownload);
        }}
      />
    </>
  );
}

/* ========================= 2. 物料文档管理 ========================= */
export function MaterialDocPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const fileInputRef = useRef(null);

  const materials = state.materials || [];
  const suppliers = state.suppliers || [];
  const docs = state.materialDocs || [];

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadErrors, setUploadErrors] = useState({});
  const [uploadDraft, setUploadDraft] = useState({
    matCode: materials[0]?.code || 'IC-GAN-0650',
    validFrom: TODAY,
    validTo: '2099-12-31',
    fileName: '',
    fileSize: 0,
    remark: '',
  });

  const [notifyModal, setNotifyModal] = useState(null); // { docIds: string[], selectedEls: string[], remark: string }
  const [notifyErrors, setNotifyErrors] = useState({});
  const [logModalDocId, setLogModalDocId] = useState(null);

  const verPreview = useMemo(
    () => calcNextDocVersion(docs, uploadDraft.matCode),
    [docs, uploadDraft.matCode]
  );

  const openUploadDialog = () => {
    setUploadErrors({});
    setUploadDraft({
      matCode: materials[0]?.code || 'IC-GAN-0650',
      validFrom: TODAY,
      validTo: '2099-12-31',
      fileName: '',
      fileSize: 0,
      remark: '',
    });
    setUploadOpen(true);
  };

  const openNotifyDialog = targetDocs => {
    const list = targetDocs?.length ? targetDocs : docs.slice(0, 1);
    if (!list.length) {
      ctx.notify('当前暂无可通知的物料文档', 'warn');
      return;
    }
    const qualifiedEls = suppliers.filter(s => s.stage === '合格供应商').slice(0, 3).map(s => s.elsAccount);
    setNotifyErrors({});
    setNotifyModal({
      docIds: list.map(d => d.id),
      selectedEls: qualifiedEls,
      remark: `ECN技术图纸(${list.map(d => `${d.materialCode} ${d.version}`).join('、')})已更新，请按最新版本生产并签收确认`,
    });
  };

  const handleSaveUpload = () => {
    const mat = materials.find(m => m.code === uploadDraft.matCode) || materials[0];
    const errs = {};
    if (!mat) errs.matCode = '请选择关联物料';
    if (!uploadDraft.fileName.trim()) errs.fileName = '请选择本地文件或填写文档文件名';
    if (Object.keys(errs).length > 0) {
      setUploadErrors(errs);
      ctx.notify(Object.values(errs).join('；'), 'error');
      return;
    }
    setUploadErrors({});
    const { nextVer } = calcNextDocVersion(docs, mat.code);
    const now = NOW_STR();
    const newDoc = {
      id: `MDOC-${Date.now()}`,
      version: nextVer,
      sourceType: '系统上传',
      validFrom: uploadDraft.validFrom || TODAY,
      validTo: uploadDraft.validTo || '2099-12-31',
      materialCode: mat.code,
      materialName: mat.name,
      subAccount: ctx.currentUser?.subAccount || '1001',
      uploadTime: now,
      fileName: uploadDraft.fileName.trim(),
      fileSize: uploadDraft.fileSize || 1280400,
      notifyCount: 0,
      notifyLogs: [],
      remark: uploadDraft.remark.trim(),
      createdBy: actor,
      createdDate: now,
      updatedBy: actor,
      updatedDate: now,
    };

    commit(prev => {
      if (!Array.isArray(prev.materialDocs)) prev.materialDocs = [];
      prev.materialDocs.unshift(newDoc);
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/materialDoc/upload',
        content: `上传物料文档 ${mat.code} (${nextVer})：${newDoc.fileName}`,
        docNo: mat.code,
        actionType: '上传物料文档',
      });
      return prev;
    });
    setUploadOpen(false);
    ctx.notify(`物料文档 ${mat.code} (${nextVer}) 已上传归档`);
  };

  const handleSendNotify = () => {
    const errs = {};
    if (!notifyModal?.docIds?.length) errs.docIds = '请选择需要发送通知的物料文档';
    if (!notifyModal?.selectedEls?.length) errs.selectedEls = '请至少勾选 1 家接收通知的供应商';
    if (Object.keys(errs).length > 0) {
      setNotifyErrors(errs);
      ctx.notify(Object.values(errs).join('；'), 'error');
      return;
    }
    setNotifyErrors({});
    const now = NOW_STR();
    const targetSups = suppliers.filter(s => notifyModal.selectedEls.includes(s.elsAccount));
    commit(prev => {
      (prev.materialDocs || []).forEach(doc => {
        if (!notifyModal.docIds.includes(doc.id)) return;
        if (!Array.isArray(doc.notifyLogs)) doc.notifyLogs = [];
        targetSups.forEach(sup => {
          doc.notifyLogs.unshift({
            id: `NL-${Date.now()}-${sup.elsAccount}`,
            supplierEls: sup.elsAccount,
            supplierName: sup.name,
            sendTime: now,
            sender: actor,
            readStatus: '待签收',
            remark: notifyModal.remark.trim() || '请按新版物料图纸执行',
          });
          pushMessage(prev, {
            sender: actor,
            receiverRole: 'supplier',
            supplierEls: sup.elsAccount,
            title: `【物料图纸升版通知】${doc.materialCode} ${doc.materialName} (${doc.version})`,
            content: `${notifyModal.remark.trim() || '请下载最新版图纸并签收'} · 文件：${doc.fileName}`,
            bizType: '物料文档管理',
            actionType: '图纸签收通知',
            route: 'home',
            docNo: doc.materialCode,
          });
        });
        doc.notifyCount = doc.notifyLogs.length;
        doc.updatedBy = actor;
        doc.updatedDate = now;
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/materialDoc/notify',
        content: `向 ${targetSups.length} 家供应商推送 ${notifyModal.docIds.length} 份物料图纸签收通知`,
        actionType: '发送图纸通知',
      });
      return prev;
    });
    setNotifyModal(null);
    ctx.notify(`已向 ${targetSups.length} 家供应商推送物料文档签收通知并记录站内信`);
  };

  const handleDownloadDocs = targetDocs => {
    if (!targetDocs?.length) {
      ctx.notify('请先选择需要下载的物料文档', 'warn');
      return;
    }
    if (targetDocs.length === 1) {
      const d = targetDocs[0];
      triggerFileBlobDownload(
        d.fileName,
        `强盛科技物料技术文档归档\n物料编码：${d.materialCode}\n物料名称：${d.materialName}\n版本号：${d.version}\n有效期：${d.validFrom} ~ ${d.validTo}\n上传人：${d.createdBy}\n`
      );
      ctx.notify(`已下载物料文档：${d.fileName}`);
    } else {
      const manifest = targetDocs
        .map((d, i) => `${i + 1}. [${d.version}] ${d.materialCode} ${d.materialName} - ${d.fileName} (${formatBytes(d.fileSize)})`)
        .join('\n');
      triggerFileBlobDownload(`强盛物料图纸包_${targetDocs.length}份_${TODAY}.txt`, `强盛科技物料技术文档批量下载清单\n导出时间：${NOW_STR()}\n\n${manifest}\n`);
      ctx.notify(`已批量触发下载 ${targetDocs.length} 份物料技术文档`);
    }
  };

  const activeLogDoc = docs.find(d => d.id === logModalDocId);

  return (
    <>
      <StandardListPage
        tableCode="MaterialDocumentList"
        caption="物料技术图纸与Gerber文档管理"
        rows={docs}
        queryFields={[
          { key: 'fn', label: '文件名称', placeholder: '输入文件名关键字', keys: ['fileName'] },
          { key: 'mn', label: '物料编码/名称', placeholder: '输入物料编码或名称', keys: ['materialName', 'materialCode'] },
        ]}
        toolbarActions={({ selectedRows, filteredRows }) => [
          { label: '上传物料文档', tone: 'primary', icon: CloudUpload, onClick: openUploadDialog },
          {
            label: selectedRows.length ? `新建通知 (${selectedRows.length})` : '新建通知',
            tone: 'primary',
            icon: Bell,
            onClick: () => openNotifyDialog(selectedRows.length ? selectedRows : filteredRows.slice(0, 1)),
          },
          {
            label: selectedRows.length ? `批量下载 (${selectedRows.length})` : '批量下载',
            icon: Download,
            disabled: !filteredRows.length,
            onClick: () => handleDownloadDocs(selectedRows.length ? selectedRows : filteredRows),
          },
        ]}
        columns={[
          { key: 'version', title: '版本号', width: 85, render: v => <QqtStatusBadge value={v} tone="info" /> },
          { key: 'sourceType', title: '来源类型', width: 115 },
          { key: 'validFrom', title: '生效日期', width: 110 },
          { key: 'validTo', title: '失效日期', width: 110 },
          { key: 'materialCode', title: '物料编码', width: 140 },
          { key: 'materialName', title: '物料名称', width: 215 },
          { key: 'subAccount', title: '子账号', width: 85 },
          { key: 'uploadTime', title: '上传时间', width: 160 },
          { key: 'fileName', title: '文件名称', width: 280 },
          {
            key: 'fileSize',
            title: '文件大小',
            width: 105,
            align: 'right',
            render: v => <span className="font-mono text-[12px]">{formatBytes(v)}</span>,
          },
          {
            key: 'notifyCount',
            title: '通知次数',
            width: 90,
            align: 'center',
            render: (v, r) => (
              <button type="button" onClick={() => setLogModalDocId(r.id)} className="qqt-link font-mono">
                {r.notifyLogs?.length ?? v ?? 0} 次
              </button>
            ),
          },
          { key: 'createdBy', title: '创建人', width: 130 },
          { key: 'updatedBy', title: '修改人', width: 130 },
        ]}
        actionWidth={210}
        rowActions={row => [
          { label: '通知记录', onClick: () => setLogModalDocId(row.id) },
          {
            label: '预览',
            onClick: () =>
              ctx.openPreview({
                file: {
                  name: row.fileName,
                  fileType: '物料技术图纸',
                  docNo: row.materialCode,
                  bizType: '物料文档管理',
                  size: row.fileSize,
                  uploader: row.createdBy,
                  uploadTime: row.uploadTime,
                  remark: `版本 ${row.version} · ${row.materialName}（有效期 ${row.validFrom} ~ ${row.validTo}）`,
                },
              }),
          },
          { label: '下载', onClick: () => handleDownloadDocs([row]) },
        ]}
      />

      {/* 上传物料文档弹窗（含自动升版与本地文件选择） */}
      {uploadOpen && (
        <QqtDialog
          open
          title="上传物料技术图纸 / 规格书"
          width={620}
          onClose={() => setUploadOpen(false)}
          footer={
            <>
              <QqtButton onClick={() => setUploadOpen(false)}>取消</QqtButton>
              <QqtButton
                tone="primary"
                onClick={handleSaveUpload}
              >
                确认上传 ({verPreview.nextVer})
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3.5 text-[13px]">
            <div className="p-2.5 bg-[#e6f7ff] border border-[#91d5ff] rounded text-[12px] text-[#0958d9]">
              {verPreview.prevVer
                ? `检测到物料 ${uploadDraft.matCode} 已有历史版本 ${verPreview.prevVer}，本次上传将自动升版为 ${verPreview.nextVer}。`
                : `物料 ${uploadDraft.matCode} 首次上传技术文档，版本号将初始化为 ${verPreview.nextVer}。`}
            </div>

            <label className="block">
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>关联物料：</span>
              <QqtSelect
                value={uploadDraft.matCode}
                onChange={v => setUploadDraft(old => ({ ...old, matCode: v }))}
                options={materials.map(m => ({ value: m.code, label: `${m.code} · ${m.name}` }))}
                className="w-full"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>生效日期：</span>
                <input
                  type="date"
                  value={uploadDraft.validFrom}
                  onChange={e => setUploadDraft(old => ({ ...old, validFrom: e.target.value }))}
                  className="qqt-input w-full"
                />
              </label>
              <label className="block">
                <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>失效日期：</span>
                <input
                  type="date"
                  value={uploadDraft.validTo}
                  onChange={e => setUploadDraft(old => ({ ...old, validTo: e.target.value }))}
                  className="qqt-input w-full"
                />
              </label>
            </div>

            <div>
              <span className="block mb-1 text-[#595959]"><em className="qqt-req-star">*</em>选择本地文件或填写文件名：</span>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    if (uploadErrors.fileName) setUploadErrors(prev => { const next = { ...prev }; delete next.fileName; return next; });
                    setUploadDraft(old => ({ ...old, fileName: f.name, fileSize: f.size || 512000 }));
                    e.target.value = '';
                  }}
                />
                <QqtButton icon={Upload} onClick={() => fileInputRef.current?.click()}>选择文件</QqtButton>
                <input
                  value={uploadDraft.fileName}
                  onChange={e => {
                    if (uploadErrors.fileName) setUploadErrors(prev => { const next = { ...prev }; delete next.fileName; return next; });
                    setUploadDraft(old => ({ ...old, fileName: e.target.value }));
                  }}
                  placeholder={`例如：${uploadDraft.matCode}_规格书与3D图纸_${verPreview.nextVer}.pdf`}
                  className={`qqt-input flex-1 ${uploadErrors.fileName ? '!border-[#ff4d4f]' : ''}`}
                />
              </div>
              {uploadErrors.fileName && <div className="qqt-form-error">{uploadErrors.fileName}</div>}
              {uploadDraft.fileSize > 0 && (
                <div className="text-[11.5px] text-[#8c8c8c] mt-1 font-mono">
                  已读取本地文件大小：{formatBytes(uploadDraft.fileSize)}
                </div>
              )}
            </div>

            <label className="block">
              <span className="block mb-1 text-[#595959]">变更/归档说明：</span>
              <textarea
                rows={2}
                value={uploadDraft.remark}
                onChange={e => setUploadDraft(old => ({ ...old, remark: e.target.value }))}
                placeholder="填写ECN升版要点、公差调整说明..."
                className="qqt-input w-full h-auto py-1.5"
              />
            </label>
          </div>
        </QqtDialog>
      )}

      {/* 新建通知弹窗（勾选供应商并写入 notifyLogs + messages） */}
      {notifyModal && (
        <QqtDialog
          open
          title="发送物料文档签收通知"
          width={680}
          onClose={() => setNotifyModal(null)}
          footer={
            <>
              <QqtButton onClick={() => setNotifyModal(null)}>取消</QqtButton>
              <QqtButton
                tone="primary"
                icon={Send}
                onClick={handleSendNotify}
              >
                发送通知 ({notifyModal.selectedEls.length} 家供应商)
              </QqtButton>
            </>
          }
        >
          <div className="space-y-3.5 text-[13px]">
            <label className="block">
              <span className="block mb-1 text-[#595959]">通知涉及文档（共 {notifyModal.docIds.length} 份）：</span>
              <QqtSelect
                value={notifyModal.docIds[0] || ''}
                onChange={v => setNotifyModal(old => ({ ...old, docIds: [v] }))}
                options={docs.map(d => ({ value: d.id, label: `[${d.version}] ${d.materialCode} · ${d.fileName}` }))}
                className="w-full"
              />
            </label>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[#595959]"><em className="qqt-req-star">*</em>选择接收通知的供应商：</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNotifyModal(old => ({ ...old, selectedEls: suppliers.filter(s => s.stage === '合格供应商').map(s => s.elsAccount) }))}
                    className="qqt-link text-[12px]"
                  >
                    全选合格供应商
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifyModal(old => ({ ...old, selectedEls: [] }))}
                    className="qqt-link text-[12px]"
                  >
                    清空
                  </button>
                </div>
              </div>
              <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[210px] overflow-y-auto p-2 border rounded bg-[#fafafa] ${notifyErrors.selectedEls ? 'border-[#ff4d4f]' : 'border-[#e8e8e8]'}`}>
                {suppliers.map(sup => {
                  const checked = notifyModal.selectedEls.includes(sup.elsAccount);
                  return (
                    <label key={sup.elsAccount} className="flex items-center gap-2 p-1.5 bg-white border border-[#e8e8e8] rounded cursor-pointer text-[12px]">
                      <QqtCheckbox
                        label={sup.name}
                        checked={checked}
                        onChange={v => {
                          if (v && notifyErrors.selectedEls) setNotifyErrors(prev => { const next = { ...prev }; delete next.selectedEls; return next; });
                          setNotifyModal(old => ({
                            ...old,
                            selectedEls: v
                              ? [...new Set([...old.selectedEls, sup.elsAccount])]
                              : old.selectedEls.filter(x => x !== sup.elsAccount),
                          }));
                        }}
                      />
                      <span className="font-mono text-[#8c8c8c]">{sup.elsAccount}</span>
                      <span className="truncate flex-1">{sup.shortName || sup.name}</span>
                      <QqtStatusBadge value={sup.stage} />
                    </label>
                  );
                })}
              </div>
              {notifyErrors.selectedEls && <div className="qqt-form-error">{notifyErrors.selectedEls}</div>}
            </div>

            <label className="block">
              <span className="block mb-1 text-[#595959]">通知说明：</span>
              <textarea
                rows={2}
                value={notifyModal.remark}
                onChange={e => setNotifyModal(old => ({ ...old, remark: e.target.value }))}
                className="qqt-input w-full h-auto py-1.5"
              />
            </label>
          </div>
        </QqtDialog>
      )}

      {/* 通知记录明细弹窗 */}
      {activeLogDoc && (
        <QqtDialog
          open
          title={`物料文档通知记录 · ${activeLogDoc.materialCode} (${activeLogDoc.version})`}
          width={800}
          onClose={() => setLogModalDocId(null)}
          footer={
            <>
              <QqtButton onClick={() => openNotifyDialog([activeLogDoc])}>+ 补发通知</QqtButton>
              <QqtButton tone="primary" onClick={() => setLogModalDocId(null)}>关闭</QqtButton>
            </>
          }
        >
          <div className="mb-3 p-2.5 bg-[#fafafa] border border-[#e8e8e8] rounded text-[12.5px] flex items-center justify-between flex-wrap gap-2">
            <span><strong>文件：</strong>{activeLogDoc.fileName}</span>
            <span className="text-[#8c8c8c]">累计通知 {activeLogDoc.notifyLogs?.length || 0} 条</span>
          </div>
          <QqtDataTable
            selectable={false}
            hidePagination
            rows={activeLogDoc.notifyLogs || []}
            onElsClick={ctx.onElsClick}
            columns={[
              { key: 'supplierEls', title: '供应商ELS', width: 115, isEls: true },
              { key: 'supplierName', title: '供应商名称', width: 220 },
              { key: 'sendTime', title: '通知时间', width: 160 },
              { key: 'sender', title: '发送人', width: 135 },
              { key: 'readStatus', title: '签收状态', width: 100, render: v => <QqtStatusBadge value={v} /> },
              { key: 'remark', title: '通知说明', width: 220 },
            ]}
          />
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 3. 问卷管理（采购端） ========================= */
export function SurveyManagePage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);
  const suppliers = state.suppliers || [];
  const surveys = state.surveys || [];
  const orgOpts = useMemo(() => selectOrgOptions(state), [state]);

  const [detailId, setDetailId] = useState(null);
  const [inspectResponse, setInspectResponse] = useState(null); // { survey, result }
  const [infoModal, setInfoModal] = useState(null); // create / edit basic info
  const [infoErrors, setInfoErrors] = useState({});
  const [designerId, setDesignerId] = useState(null);
  const [editingQNo, setEditingQNo] = useState(null);
  const [qForm, setQForm] = useState({ type: '单选', required: true, title: '', optionsText: '满足,部分满足,不满足' });
  const [qFormErrors, setQFormErrors] = useState({});

  const detailSv = surveys.find(s => s.id === detailId);
  const designerSv = surveys.find(s => s.id === designerId);

  const openCreateInfo = () => {
    setInfoModal({
      name: '',
      desc: '',
      surveyType: '调查',
      scope: '企业(供应商)',
      startDate: TODAY,
      endDate: '2026-12-30',
      company: orgOpts.companies[0]?.value || 'G01_深圳强盛科技股份有限公司',
      purchaseOrg: orgOpts.purchaseOrgs[0]?.value || 'C01_强盛集团战略采购中心',
      purchaseGroup: orgOpts.purchaseGroups[0]?.value || 'Z01_IC与功率半导体组',
      targetElsList: suppliers.filter(s => s.stage === '合格供应商').map(s => s.elsAccount),
    });
  };

  const handleSaveInfo = () => {
    if (!infoModal) return;
    if (!infoModal.name?.trim()) {
      setInfoErrors({ name: '请输入问卷名称' });
      ctx.notify('请填写问卷名称后再保存', 'error');
      return;
    }
    setInfoErrors({});
    commit(prev => {
      if (!Array.isArray(prev.surveys)) prev.surveys = [];
      if (infoModal.id) {
        prev.surveys = prev.surveys.map(s =>
          s.id === infoModal.id
            ? {
                ...s,
                name: infoModal.name.trim(),
                desc: infoModal.desc || '',
                surveyType: infoModal.surveyType,
                scope: infoModal.scope,
                startDate: infoModal.startDate,
                endDate: infoModal.endDate,
                company: infoModal.company,
                purchaseOrg: infoModal.purchaseOrg,
                purchaseGroup: infoModal.purchaseGroup,
                targetElsList: infoModal.targetElsList || [],
              }
            : s
        );
        appendAuditLog(prev, {
          user: actor,
          method: 'PUT /srm/survey/update',
          content: `更新问卷基本信息：${infoModal.surveyNo} ${infoModal.name.trim()}`,
          docNo: infoModal.surveyNo,
          actionType: '编辑问卷',
        });
      } else {
        const no = nextDocNo('SV', prev.surveys.map(s => s.surveyNo));
        prev.surveys.unshift({
          id: `SV-${Date.now()}`,
          surveyNo: no,
          name: infoModal.name.trim(),
          desc: infoModal.desc || '',
          surveyType: infoModal.surveyType || '调查',
          scope: infoModal.scope || '企业(供应商)',
          version: 1,
          startDate: infoModal.startDate || TODAY,
          endDate: infoModal.endDate || '2026-12-30',
          status: '新建',
          company: infoModal.company,
          purchaseOrg: infoModal.purchaseOrg,
          purchaseGroup: infoModal.purchaseGroup,
          owner: actor,
          targetElsList: infoModal.targetElsList || [],
          questions: [
            { qNo: 1, type: '单选', required: true, title: '贵司是否具备对应品类的独立检验与出货报告能力？', options: ['完全具备', '委外第三方检测', '待建立'] },
          ],
          results: [],
        });
        appendAuditLog(prev, {
          user: actor,
          method: 'POST /srm/survey/create',
          content: `新建问卷草稿：${no} ${infoModal.name.trim()}`,
          docNo: no,
          actionType: '新建问卷',
        });
      }
      return prev;
    });
    const isEdit = Boolean(infoModal.id);
    setInfoModal(null);
    ctx.notify(isEdit ? '问卷基本信息已更新' : '问卷草稿已创建，请点击【设计】配置题目后发布');
  };

  const publishSurvey = sv => {
    if (!sv?.questions?.length) {
      ctx.notify('请至少配置 1 道问卷题目后再发布', 'warn');
      return;
    }
    commit(prev => {
      const target = (prev.surveys || []).find(s => s.id === sv.id);
      if (!target) return prev;
      target.status = '已发布';
      const targetEls = target.targetElsList?.length
        ? target.targetElsList
        : (prev.suppliers || []).filter(s => s.stage === '合格供应商').slice(0, 5).map(s => s.elsAccount);
      target.targetElsList = targetEls;
      if (!Array.isArray(target.results)) target.results = [];
      targetEls.forEach(els => {
        if (!target.results.some(r => r.elsAccount === els)) {
          const sup = (prev.suppliers || []).find(s => s.elsAccount === els);
          target.results.push({
            seq: target.results.length + 1,
            status: '未提交',
            elsAccount: els,
            subAccount: '1001',
            respondent: sup ? `${sup.contactName || '管理员'}(${sup.shortName || sup.name})` : els,
            ip: '—',
            submitDate: '—',
            answers: [],
            answerMap: {},
          });
        }
        pushMessage(prev, {
          sender: actor,
          receiverRole: 'supplier',
          supplierEls: els,
          title: `【新调查问卷邀请】${target.name}`,
          content: `请于 ${target.endDate} 前登录【参与问卷】完成填写提交（单号：${target.surveyNo}）。`,
          bizType: '问卷调查',
          actionType: '问卷发布',
          route: 'joinSurveys',
          docNo: target.surveyNo,
        });
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/survey/publish',
        content: `发布问卷 ${target.surveyNo}（面向 ${targetEls.length} 家目标供应商）`,
        docNo: target.surveyNo,
        actionType: '发布问卷',
      });
      return prev;
    });
    ctx.notify(`问卷 ${sv.surveyNo} 已发布并推送至目标供应商【参与问卷】大厅`);
  };

  const mutateDesignerQuestions = updater => {
    if (!designerId) return;
    commit(prev => {
      const target = (prev.surveys || []).find(s => s.id === designerId);
      if (!target) return prev;
      const nextQs = updater(target.questions || []).map((q, idx) => ({ ...q, qNo: idx + 1 }));
      target.questions = nextQs;
      return prev;
    });
  };

  const handleSaveQuestion = () => {
    const needsOptions = ['单选', '多选', '选择器'].includes(qForm.type);
    const parsedOptions = needsOptions
      ? qForm.optionsText.split(/[,，]/).map(s => s.trim()).filter(Boolean)
      : qForm.type === '评分'
      ? ['1', '2', '3', '4', '5']
      : [];

    const errs = {};
    if (!qForm.title.trim()) errs.title = '请输入题目题干';
    if (needsOptions && parsedOptions.length < 2) errs.optionsText = '请至少配置 2 个选项（用逗号分隔）';
    if (Object.keys(errs).length > 0) {
      setQFormErrors(errs);
      ctx.notify(Object.values(errs).join('；'), 'error');
      return;
    }
    setQFormErrors({});

    if (editingQNo !== null) {
      mutateDesignerQuestions(qs =>
        qs.map(q =>
          q.qNo === editingQNo
            ? { ...q, type: qForm.type, required: qForm.required, title: qForm.title.trim(), options: parsedOptions }
            : q
        )
      );
      setEditingQNo(null);
      ctx.notify('题目修改已保存');
    } else {
      mutateDesignerQuestions(qs => [
        ...qs,
        { qNo: qs.length + 1, type: qForm.type, required: qForm.required, title: qForm.title.trim(), options: parsedOptions },
      ]);
      ctx.notify('已加入题目列表');
    }
    setQForm({ type: '单选', required: true, title: '', optionsText: '满足,部分满足,不满足' });
  };

  const moveQuestion = (idx, dir) => {
    mutateDesignerQuestions(qs => {
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= qs.length) return qs;
      const arr = [...qs];
      const [moved] = arr.splice(idx, 1);
      arr.splice(targetIdx, 0, moved);
      return arr;
    });
  };

  if (detailSv) {
    const targetSuppliers = (detailSv.targetElsList?.length
      ? suppliers.filter(s => detailSv.targetElsList.includes(s.elsAccount))
      : suppliers.filter(s => s.stage === '合格供应商').slice(0, 5)
    );

    return (
      <>
        <QqtDetailShell
          title="问卷管理详情"
          subtitle={detailSv.surveyNo}
          status={detailSv.status}
          copyValue={detailSv.surveyNo}
          onBack={() => setDetailId(null)}
          actions={
            detailSv.status === '新建'
              ? [
                  { label: '编辑信息', onClick: () => setInfoModal({ ...detailSv }) },
                  { label: '题目设计器', onClick: () => setDesignerId(detailSv.id) },
                  { label: '发布问卷', tone: 'primary', onClick: () => publishSurvey(detailSv) },
                ]
              : []
          }
        >
          <div className="p-4">
            <QqtAccordion title="基本信息" defaultOpen>
              <QqtFormGrid
                values={detailSv}
                fields={[
                  { key: 'surveyNo', label: '问卷单号' },
                  { key: 'name', label: '问卷名称', span: 2 },
                  { key: 'desc', label: '问卷描述', span: 3 },
                  { key: 'surveyType', label: '问卷类型' },
                  { key: 'scope', label: '问卷范围' },
                  { key: 'version', label: '问卷版本' },
                  { key: 'startDate', label: '开始日期' },
                  { key: 'endDate', label: '结束日期' },
                  { key: 'status', label: '问卷状态', render: v => <QqtStatusBadge value={v} /> },
                  { key: 'company', label: '公司' },
                  { key: 'purchaseOrg', label: '采购组织' },
                  { key: 'purchaseGroup', label: '采购组' },
                  { key: 'owner', label: '负责人' },
                ]}
              />
            </QqtAccordion>

            <QqtAccordion title={`问卷调查结果 (${detailSv.results?.length || 0})`} defaultOpen>
              <QqtDataTable
                hidePagination
                selectable={false}
                rows={detailSv.results || []}
                rowKey={r => `${r.elsAccount}-${r.seq}`}
                onElsClick={ctx.onElsClick}
                columns={[
                  { key: 'status', title: '答卷状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
                  { key: 'elsAccount', title: '答卷ELS账号', width: 125, isEls: true },
                  { key: 'subAccount', title: '答卷子账号', width: 105 },
                  { key: 'respondent', title: '答卷人', width: 165 },
                  { key: 'ip', title: '答卷人IP', width: 130 },
                  { key: 'submitDate', title: '答题日期', width: 120 },
                  {
                    key: 'ansText',
                    title: '答卷摘要',
                    width: 300,
                    render: (_, r) => {
                      if (r.status !== '已提交') return <span className="text-[#8c8c8c]">待供应商填写</span>;
                      const ansMap = hydrateSurveyAnswerMap(detailSv, r);
                      const summary = Object.values(ansMap)
                        .map(v => (Array.isArray(v) ? v.join('、') : v))
                        .filter(Boolean)
                        .join(' | ');
                      return summary || (r.answers || []).join(' | ') || '已提交';
                    },
                  },
                ]}
                actionWidth={130}
                rowActions={r => [
                  {
                    label: '查看答卷明细',
                    disabled: r.status !== '已提交',
                    reason: r.status !== '已提交' ? '该供应商尚未提交答卷' : '查看每道题的作答详情',
                    onClick: () => setInspectResponse({ survey: detailSv, result: r }),
                  },
                ]}
              />
            </QqtAccordion>

            <QqtAccordion title={`问卷调查对象 (${targetSuppliers.length} 家)`} defaultOpen>
              <QqtDataTable
                hidePagination
                selectable={false}
                rows={targetSuppliers}
                onElsClick={ctx.onElsClick}
                columns={[
                  { key: 'elsAccount', title: '目标ELS账号', width: 130, isEls: true },
                  { key: 'name', title: '目标企业名称', width: 260 },
                  { key: 'stage', title: '供应商状态', width: 115, render: v => <QqtStatusBadge value={v} /> },
                  {
                    key: 'notified',
                    title: '通知状态',
                    width: 120,
                    render: () => <QqtStatusBadge value={detailSv.status === '已发布' ? '已推送站内信' : '待发布'} tone={detailSv.status === '已发布' ? 'success' : 'warning'} />,
                  },
                ]}
              />
            </QqtAccordion>
          </div>
        </QqtDetailShell>

        {inspectResponse && (
          <QqtDialog
            open
            title={`答卷作答明细 · ${inspectResponse.result.respondent} (${inspectResponse.result.elsAccount})`}
            width={720}
            onClose={() => setInspectResponse(null)}
            footer={<QqtButton tone="primary" onClick={() => setInspectResponse(null)}>关闭</QqtButton>}
          >
            <div className="mb-3 p-2.5 bg-[#fafafa] border border-[#e8e8e8] rounded text-[12.5px] flex items-center justify-between flex-wrap gap-2">
              <span><strong>问卷：</strong>{inspectResponse.survey.name}</span>
              <span className="font-mono text-[#8c8c8c]">提交日期：{inspectResponse.result.submitDate} · IP：{inspectResponse.result.ip}</span>
            </div>
            <div className="space-y-3">
              {(inspectResponse.survey.questions || []).map(q => {
                const ansMap = hydrateSurveyAnswerMap(inspectResponse.survey, inspectResponse.result);
                const val = ansMap[q.qNo];
                return (
                  <div key={q.qNo} className="p-3 border border-[#e8e8e8] rounded bg-white">
                    <div className="text-[13px] font-medium mb-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-[#e6f7ff] text-[#0958d9] text-[11px] mr-1.5">{q.type}</span>
                      {q.qNo}. {q.title}
                      {q.required && <span className="text-[#ff4d4f] ml-1 text-[11px]">[必答]</span>}
                    </div>
                    <div className="pl-2 text-[12.5px] text-[#262626] bg-[#f6ffed] border border-[#b7eb8f] rounded px-2.5 py-1.5">
                      {Array.isArray(val) ? (
                        val.length ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {val.map(v => <QqtStatusBadge key={v} value={v} tone="success" />)}
                          </div>
                        ) : (
                          <span className="text-[#8c8c8c]">未选择</span>
                        )
                      ) : (
                        <span>{val || '未填写'}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </QqtDialog>
        )}
      </>
    );
  }

  return (
    <>
      <StandardListPage
        tableCode="PurchaseSurveyHeadList"
        caption="问卷管理"
        rows={surveys}
        statusField="status"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '新建', label: '新建' },
          { key: '已发布', label: '已发布' },
        ]}
        queryFields={[{ key: 'kw', label: '关键字', placeholder: '请输入问卷单号或名称', keys: ['surveyNo', 'name', 'desc'] }]}
        toolbarActions={[
          { label: '+ 新增问卷', tone: 'primary', onClick: openCreateInfo },
        ]}
        columns={[
          { key: 'surveyNo', title: '问卷单号', width: 155, onClick: r => setDetailId(r.id) },
          { key: 'name', title: '问卷名称', width: 290 },
          { key: 'desc', title: '问卷描述', width: 230 },
          { key: 'surveyType', title: '问卷类型', width: 90 },
          { key: 'scope', title: '问卷范围', width: 115 },
          { key: 'version', title: '版本', width: 70, align: 'center' },
          { key: 'startDate', title: '开始日期', width: 110 },
          { key: 'endDate', title: '结束日期', width: 110 },
          { key: 'status', title: '问卷状态', width: 95, render: v => <QqtStatusBadge value={v} /> },
          {
            key: 'qCount',
            title: '题目/回收数',
            width: 115,
            render: (_, r) => {
              const submitted = (r.results || []).filter(x => x.status === '已提交').length;
              return <span className="font-mono text-[12px]">{r.questions?.length || 0}题 / {submitted}份</span>;
            },
          },
          { key: 'purchaseGroup', title: '采购组', width: 180 },
        ]}
        actionWidth={240}
        rowActions={row => {
          const isNew = row.status === '新建';
          return [
            { label: '查看结果', onClick: () => setDetailId(row.id) },
            { label: '编辑', disabled: !isNew, reason: !isNew ? '已发布问卷不可编辑基本信息' : undefined, onClick: () => setInfoModal({ ...row }) },
            {
              label: '设计',
              disabled: !isNew,
              reason: !isNew ? '已发布问卷锁定题目设计器' : undefined,
              onClick: () => {
                setEditingQNo(null);
                setDesignerId(row.id);
              },
            },
            {
              label: '更多',
              items: [
                { label: '发布问卷', disabled: !isNew, onClick: () => publishSurvey(row) },
                {
                  label: '删除',
                  danger: true,
                  disabled: !isNew,
                  onClick: () => {
                    commit(prev => {
                      prev.surveys = (prev.surveys || []).filter(s => s.id !== row.id);
                      appendAuditLog(prev, {
                        user: actor,
                        method: 'DELETE /srm/survey/delete',
                        content: `删除新建问卷草稿 ${row.surveyNo}`,
                        docNo: row.surveyNo,
                        actionType: '删除问卷',
                      });
                      return prev;
                    });
                    ctx.notify('问卷草稿已删除');
                  },
                },
              ],
            },
          ];
        }}
      />

      {/* 新建 / 编辑问卷基本信息弹窗 */}
      {infoModal && (
        <QqtDialog
          open
          title={infoModal.id ? `编辑问卷基本信息 · ${infoModal.surveyNo}` : '新建调查问卷'}
          width={760}
          onClose={() => { setInfoErrors({}); setInfoModal(null); }}
          footer={
            <>
              <QqtButton onClick={() => { setInfoErrors({}); setInfoModal(null); }}>取消</QqtButton>
              <QqtButton tone="primary" onClick={handleSaveInfo}>
                保存基本信息
              </QqtButton>
            </>
          }
        >
          <div className="space-y-4">
            <QqtFormGrid
              editable
              values={infoModal}
              errors={infoErrors}
              onChange={(k, v) => {
                if (infoErrors[k]) setInfoErrors(prev => { const next = { ...prev }; delete next[k]; return next; });
                setInfoModal(old => ({ ...old, [k]: v }));
              }}
              fields={[
                { key: 'name', label: '问卷名称', required: true, span: 3 },
                { key: 'surveyType', label: '问卷类型', type: 'select', options: ['调查', '统计', '满意度评价', 'ESG合规核查'] },
                { key: 'scope', label: '问卷范围', type: 'select', options: ['企业(供应商)', '内部采购组织'] },
                { key: 'startDate', label: '开始日期', type: 'date' },
                { key: 'endDate', label: '结束日期', type: 'date' },
                { key: 'purchaseOrg', label: '采购组织', type: 'select', options: orgOpts.purchaseOrgs.map(o => o.value) },
                { key: 'purchaseGroup', label: '采购组', type: 'select', options: orgOpts.purchaseGroups.map(o => o.value) },
                { key: 'desc', label: '问卷描述', type: 'textarea', span: 3 },
              ]}
            />
            <div>
              <div className="flex items-center justify-between mb-1.5 text-[12.5px]">
                <span className="font-semibold text-[#262626]">选择目标发送供应商（已选 {infoModal.targetElsList?.length || 0} 家）</span>
                <button
                  type="button"
                  onClick={() =>
                    setInfoModal(old => ({
                      ...old,
                      targetElsList: suppliers.filter(s => s.stage === '合格供应商').map(s => s.elsAccount),
                    }))
                  }
                  className="qqt-link text-[12px]"
                >
                  全选合格供应商
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 max-h-[160px] overflow-y-auto p-2 border border-[#e8e8e8] rounded bg-[#fafafa]">
                {suppliers.map(s => {
                  const checked = (infoModal.targetElsList || []).includes(s.elsAccount);
                  return (
                    <label key={s.elsAccount} className="flex items-center gap-2 p-1.5 bg-white border border-[#e8e8e8] rounded cursor-pointer text-[12px]">
                      <QqtCheckbox
                        label={s.name}
                        checked={checked}
                        onChange={v =>
                          setInfoModal(old => ({
                            ...old,
                            targetElsList: v
                              ? [...new Set([...(old.targetElsList || []), s.elsAccount])]
                              : (old.targetElsList || []).filter(x => x !== s.elsAccount),
                          }))
                        }
                      />
                      <span className="font-mono text-[#8c8c8c]">{s.elsAccount}</span>
                      <span className="truncate">{s.shortName || s.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </QqtDialog>
      )}

      {/* 问卷题目设计器弹窗（增删改题目 + 上移/下移排序 + 必答开关 + 目标供应商选择） */}
      {designerSv && (
        <QqtDialog
          open
          title={`问卷题目设计器 · ${designerSv.surveyNo} (${designerSv.name})`}
          width={860}
          onClose={() => {
            setDesignerId(null);
            setEditingQNo(null);
          }}
          footer={
            <>
              <QqtButton onClick={() => setDesignerId(null)}>关闭（草稿已实时保存）</QqtButton>
              <QqtButton
                tone="primary"
                onClick={() => {
                  publishSurvey(designerSv);
                  setDesignerId(null);
                }}
              >
                保存并正式发布
              </QqtButton>
            </>
          }
        >
          <div className="space-y-4">
            {/* 新增/编辑题目区 */}
            <div className="p-3 bg-[#f0f7ff] border border-[#91d5ff] rounded space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[13px] text-[#0958d9]">
                  {editingQNo !== null ? `编辑第 ${editingQNo} 题` : '添加新题目（支持5种标准题型）'}
                </span>
                {editingQNo !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQNo(null);
                      setQForm({ type: '单选', required: true, title: '', optionsText: '满足,部分满足,不满足' });
                    }}
                    className="qqt-link text-[12px]"
                  >
                    取消编辑
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 items-start">
                <QqtSelect
                  value={qForm.type}
                  onChange={v => {
                    if (qFormErrors.optionsText) setQFormErrors(prev => { const next = { ...prev }; delete next.optionsText; return next; });
                    setQForm(q => ({ ...q, type: v }));
                  }}
                  options={['输入框', '单选', '多选', '选择器', '评分']}
                />
                <div className="col-span-3">
                  <input
                    value={qForm.title}
                    onChange={e => {
                      if (qFormErrors.title) setQFormErrors(prev => { const next = { ...prev }; delete next.title; return next; });
                      setQForm(q => ({ ...q, title: e.target.value }));
                    }}
                    placeholder="* 输入题目题干..."
                    className={`qqt-input w-full ${qFormErrors.title ? '!border-[#ff4d4f]' : ''}`}
                  />
                  {qFormErrors.title && <div className="qqt-form-error">{qFormErrors.title}</div>}
                </div>
              </div>
              {['单选', '多选', '选择器'].includes(qForm.type) && (
                <div>
                  <input
                    value={qForm.optionsText}
                    onChange={e => {
                      if (qFormErrors.optionsText) setQFormErrors(prev => { const next = { ...prev }; delete next.optionsText; return next; });
                      setQForm(q => ({ ...q, optionsText: e.target.value }));
                    }}
                    placeholder="选项用逗号分隔，例如：A级达标,B级整改,不具备"
                    className={`qqt-input w-full ${qFormErrors.optionsText ? '!border-[#ff4d4f]' : ''}`}
                  />
                  {qFormErrors.optionsText && <div className="qqt-form-error">{qFormErrors.optionsText}</div>}
                </div>
              )}
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-[12.5px]">
                  <QqtSwitch label="必答开关" checked={qForm.required} onChange={v => setQForm(q => ({ ...q, required: v }))} />
                  <span>设为必答题</span>
                </label>
                <QqtButton tone="primary" icon={editingQNo !== null ? Edit3 : Plus} onClick={handleSaveQuestion}>
                  {editingQNo !== null ? '更新题目' : '加入题目列表'}
                </QqtButton>
              </div>
            </div>

            {/* 题目列表（支持上移/下移、必答切换、编辑、删除） */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-semibold text-[#262626]">
                已配置题目清单（共 {designerSv.questions?.length || 0} 题）
              </div>
              {(designerSv.questions || []).map((q, idx, arr) => (
                <div
                  key={`${q.qNo}-${q.title}`}
                  className={`p-3 border rounded flex items-start justify-between gap-3 ${
                    editingQNo === q.qNo ? 'border-[var(--qqt-primary)] bg-[#f0f7ff]/40' : 'border-[#e8e8e8] bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <QqtStatusBadge value={q.type} tone="info" />
                      <strong className="text-[13px]">{q.qNo}. {q.title}</strong>
                    </div>
                    {q.options?.length > 0 && (
                      <div className="text-[12px] text-[#8c8c8c] mt-1">选项：{q.options.join(' / ')}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="inline-flex items-center gap-1 text-[11.5px] text-[#595959]">
                      <QqtSwitch
                        label={`第${q.qNo}题必答`}
                        checked={Boolean(q.required)}
                        onChange={v =>
                          mutateDesignerQuestions(qs => qs.map(item => (item.qNo === q.qNo ? { ...item, required: v } : item)))
                        }
                      />
                      <span>必答</span>
                    </label>
                    <button
                      type="button"
                      title="上移"
                      disabled={idx === 0}
                      onClick={() => moveQuestion(idx, -1)}
                      className="qqt-btn h-6 px-1.5"
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      title="下移"
                      disabled={idx === arr.length - 1}
                      onClick={() => moveQuestion(idx, 1)}
                      className="qqt-btn h-6 px-1.5"
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingQNo(q.qNo);
                        setQForm({
                          type: q.type === '输入' ? '输入框' : q.type,
                          required: Boolean(q.required),
                          title: q.title,
                          optionsText: (q.options || []).join(','),
                        });
                      }}
                      className="qqt-link text-[12px]"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingQNo === q.qNo) setEditingQNo(null);
                        mutateDesignerQuestions(qs => qs.filter(item => item.qNo !== q.qNo));
                      }}
                      className="qqt-link !text-[#ff4d4f] text-[12px]"
                    >
                      <Trash2 size={12} /> 删除
                    </button>
                  </div>
                </div>
              ))}
              {(!designerSv.questions || designerSv.questions.length === 0) && <QqtEmpty text="暂无题目，请在上方添加" />}
            </div>

            {/* 目标发送供应商配置 */}
            <div className="border-t border-[#e8e8e8] pt-3">
              <div className="flex items-center justify-between mb-1.5 text-[12.5px]">
                <span className="font-semibold text-[#262626]">
                  目标发送供应商名单（已选 {designerSv.targetElsList?.length || 0} 家）
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commit(prev => {
                      const target = (prev.surveys || []).find(s => s.id === designerSv.id);
                      if (target) target.targetElsList = suppliers.filter(s => s.stage === '合格供应商').map(s => s.elsAccount);
                      return prev;
                    })
                  }
                  className="qqt-link text-[12px]"
                >
                  勾选全部合格供应商
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {suppliers.map(sup => {
                  const checked = (designerSv.targetElsList || []).includes(sup.elsAccount);
                  return (
                    <label key={sup.elsAccount} className="flex items-center gap-2 p-1.5 border border-[#e8e8e8] rounded text-[12px] cursor-pointer">
                      <QqtCheckbox
                        label={sup.name}
                        checked={checked}
                        onChange={v =>
                          commit(prev => {
                            const target = (prev.surveys || []).find(s => s.id === designerSv.id);
                            if (!target) return prev;
                            const old = target.targetElsList || [];
                            target.targetElsList = v ? [...new Set([...old, sup.elsAccount])] : old.filter(x => x !== sup.elsAccount);
                            return prev;
                          })
                        }
                      />
                      <span className="truncate">{sup.elsAccount} · {sup.shortName || sup.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </QqtDialog>
      )}
    </>
  );
}

/* ========================= 4. 参与问卷（供方/采方答题） ========================= */
export function JoinSurveyPage({ ctx }) {
  const { state, commit } = useSrmStore();
  const actor = getActor(ctx);

  const [filling, setFilling] = useState(null);
  const [answers, setAnswers] = useState({});
  const [missingQNos, setMissingQNos] = useState([]);

  const myEls = ctx.role === 'supplier' ? (ctx.currentSupplier?.elsAccount || '31015852') : '31088801';

  const rows = useMemo(() => {
    return (state.surveys || [])
      .filter(s => s.status === '已发布')
      .filter(s => ctx.role !== 'supplier' || !s.targetElsList?.length || s.targetElsList.includes(myEls))
      .map(s => {
        const myRecord = (s.results || []).find(r => r.elsAccount === myEls);
        return {
          id: s.id,
          surveyNo: s.surveyNo,
          answerStatus: myRecord?.status || '未提交',
          elsAccount: myEls,
          subAccount: ctx.currentUser?.subAccount || '1001',
          respondent: ctx.currentUser?.name || actor,
          ip: myRecord?.ip && myRecord.ip !== '—' ? myRecord.ip : '113.108.42.19',
          submitDate: myRecord?.submitDate || '—',
          name: s.name,
          desc: s.desc,
          endDate: s.endDate,
          surveyRef: s,
          myRecord,
        };
      });
  }, [state.surveys, ctx.role, myEls, ctx.currentUser, actor]);

  const openSurveyDialog = row => {
    const hydrated = hydrateSurveyAnswerMap(row.surveyRef, row.myRecord);
    setAnswers(hydrated);
    setMissingQNos([]);
    setFilling(row);
  };

  const handleSubmitAnswers = () => {
    if (!filling) return;
    const qs = filling.surveyRef.questions || [];
    const missing = [];
    qs.forEach(q => {
      if (!q.required) return;
      const val = answers[q.qNo];
      if (q.type === '多选') {
        if (!Array.isArray(val) || val.length === 0) missing.push(q.qNo);
      } else if (val === undefined || val === null || String(val).trim() === '') {
        missing.push(q.qNo);
      }
    });

    if (missing.length > 0) {
      setMissingQNos(missing);
      ctx.notify(`第 ${missing.join('、')} 题为必答题，请完成后再提交`, 'error');
      return;
    }

    const answerMap = {};
    const flatAnswers = qs.map(q => {
      const val = answers[q.qNo];
      if (q.type === '多选') {
        const arr = Array.isArray(val) ? val : [];
        answerMap[q.qNo] = arr;
        return arr.join(',');
      }
      answerMap[q.qNo] = val ?? '';
      return String(val ?? '');
    });

    commit(prev => {
      const sv = (prev.surveys || []).find(s => s.id === filling.id);
      if (!sv) return prev;
      sv.results = (sv.results || []).filter(r => r.elsAccount !== filling.elsAccount);
      sv.results.push({
        seq: sv.results.length + 1,
        status: '已提交',
        elsAccount: filling.elsAccount,
        subAccount: filling.subAccount,
        respondent: filling.respondent,
        ip: filling.ip,
        submitDate: TODAY,
        answers: flatAnswers,
        answerMap,
      });
      pushMessage(prev, {
        senderEls: filling.elsAccount,
        sender: filling.respondent,
        receiverRole: 'buyer',
        title: `【问卷已提交】${filling.respondent} 已完成《${sv.name}》答卷`,
        content: `问卷单号 ${sv.surveyNo} 收到新答卷，可前往问卷管理详情查看逐题作答明细。`,
        bizType: '问卷调查',
        actionType: '提交答卷',
        route: 'surveys',
        docNo: sv.surveyNo,
      });
      appendAuditLog(prev, {
        user: actor,
        method: 'POST /srm/survey/submit',
        content: `提交问卷答卷：${sv.surveyNo} (${sv.name})`,
        docNo: sv.surveyNo,
        actionType: '提交答卷',
      });
      return prev;
    });
    setFilling(null);
    setMissingQNos([]);
    ctx.notify('问卷答卷已提交并同步至采购端问卷调查结果');
  };

  const isReadOnly = filling?.answerStatus === '已提交';

  return (
    <>
      <StandardListPage
        tableCode="PurchaseSurveyItemList"
        caption="参与问卷"
        rows={rows}
        statusField="answerStatus"
        statusTabs={[
          { key: 'ALL', label: '全部' },
          { key: '未提交', label: '未提交' },
          { key: '已提交', label: '已提交' },
        ]}
        queryFields={[{ key: 'kw', label: '关键字', placeholder: '请输入问卷单号或名称', keys: ['surveyNo', 'name', 'desc'] }]}
        toolbarActions={[]}
        columns={[
          { key: 'answerStatus', title: '答卷状态', width: 105, render: v => <QqtStatusBadge value={v} /> },
          { key: 'surveyNo', title: '问卷单号', width: 150, onClick: r => openSurveyDialog(r) },
          { key: 'elsAccount', title: '答卷企业账号', width: 125 },
          { key: 'subAccount', title: '答卷子账号', width: 105 },
          { key: 'respondent', title: '答卷人', width: 120 },
          { key: 'submitDate', title: '提交日期', width: 115 },
          { key: 'endDate', title: '截止日期', width: 115 },
          { key: 'name', title: '问卷名称', width: 280 },
          { key: 'desc', title: '问卷描述', width: 250 },
        ]}
        rowActions={row => [
          {
            label: row.answerStatus === '已提交' ? '查看答卷' : '参与答题',
            onClick: () => openSurveyDialog(row),
          },
        ]}
      />

      {filling && (
        <QqtDialog
          open
          title={`${isReadOnly ? '查看已提交答卷' : '在线填写问卷'} · ${filling.name} (${filling.surveyNo})`}
          width={740}
          onClose={() => setFilling(null)}
          footer={
            <>
              <QqtButton onClick={() => setFilling(null)}>关闭</QqtButton>
              {!isReadOnly && (
                <QqtButton tone="primary" icon={Send} onClick={handleSubmitAnswers}>
                  提交答卷
                </QqtButton>
              )}
            </>
          }
        >
          <div className="space-y-4">
            {isReadOnly && (
              <div className="p-2.5 bg-[#f6ffed] border border-[#b7eb8f] rounded text-[12.5px] text-[#389e0d] flex items-center justify-between">
                <span>该答卷已于 {filling.submitDate} 正式提交（只读回显）</span>
                <QqtStatusBadge value="已提交" />
              </div>
            )}

            {(filling.surveyRef.questions || []).map(q => {
              const isMissing = missingQNos.includes(q.qNo);
              const curVal = answers[q.qNo];
              return (
                <div
                  key={q.qNo}
                  className={`p-3.5 border rounded ${
                    isMissing ? 'border-[#ff4d4f] bg-[#fff2f0]/50' : 'border-[#e8e8e8] bg-[#fafafa]'
                  }`}
                >
                  <div className="font-medium mb-2 text-[13px] flex items-center justify-between gap-2">
                    <span>
                      {q.required && <span className="text-[#ff4d4f] mr-1">*</span>}
                      {q.qNo}. [{q.type}] {q.title}
                    </span>
                    {isMissing && <span className="text-[11.5px] text-[#cf1322] shrink-0">请完成该必答题</span>}
                  </div>

                  {q.type === '多选' ? (
                    <div className="space-y-1.5 pl-2">
                      {(q.options || []).map(opt => {
                        const checked = Array.isArray(curVal) && curVal.includes(opt);
                        return (
                          <label key={opt} className={`flex items-center gap-2 text-[12.5px] ${isReadOnly ? 'cursor-default' : 'cursor-pointer'}`}>
                            <QqtCheckbox
                              label={opt}
                              checked={checked}
                              disabled={isReadOnly}
                              onChange={v => {
                                setMissingQNos(old => old.filter(n => n !== q.qNo));
                                setAnswers(old => {
                                  const prevArr = Array.isArray(old[q.qNo]) ? old[q.qNo] : [];
                                  const nextArr = v ? [...new Set([...prevArr, opt])] : prevArr.filter(x => x !== opt);
                                  return { ...old, [q.qNo]: nextArr };
                                });
                              }}
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : q.type === '选择器' ? (
                    <select
                      aria-label={q.title}
                      disabled={isReadOnly}
                      value={curVal ?? ''}
                      onChange={e => {
                        setMissingQNos(old => old.filter(n => n !== q.qNo));
                        setAnswers(old => ({ ...old, [q.qNo]: e.target.value }));
                      }}
                      className="qqt-select w-full"
                    >
                      <option value="">请选择...</option>
                      {(q.options || []).map(opt => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : q.type === '单选' || q.type === '评分' ? (
                    <div className={q.type === '评分' ? 'flex items-center gap-3 pl-2 flex-wrap' : 'space-y-1.5 pl-2'}>
                      {(q.options || []).map(opt => (
                        <label
                          key={opt}
                          className={`inline-flex items-center gap-1.5 text-[12.5px] ${
                            q.type === '评分'
                              ? `px-3 py-1 border rounded ${curVal === opt ? 'border-[var(--qqt-primary)] bg-[#e6f7ff] text-[#0958d9] font-medium' : 'border-[#d9d9d9] bg-white'}`
                              : 'flex'
                          } ${isReadOnly ? 'cursor-default' : 'cursor-pointer'}`}
                        >
                          <input
                            type="radio"
                            name={`q_${q.qNo}`}
                            value={opt}
                            checked={String(curVal ?? '') === String(opt)}
                            disabled={isReadOnly}
                            onChange={() => {
                              setMissingQNos(old => old.filter(n => n !== q.qNo));
                              setAnswers(old => ({ ...old, [q.qNo]: opt }));
                            }}
                          />
                          <span>{q.type === '评分' ? `${opt} 分` : opt}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <textarea
                      rows={2}
                      disabled={isReadOnly}
                      value={curVal ?? ''}
                      placeholder="请填写您的回复..."
                      onChange={e => {
                        setMissingQNos(old => old.filter(n => n !== q.qNo));
                        setAnswers(old => ({ ...old, [q.qNo]: e.target.value }));
                      }}
                      className="qqt-input w-full h-auto py-1.5"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </QqtDialog>
      )}
    </>
  );
}
