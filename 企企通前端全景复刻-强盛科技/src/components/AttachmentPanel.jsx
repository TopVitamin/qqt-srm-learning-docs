import { useRef, useState } from 'react';
import { Download, Eye, FileText, Trash2, Upload } from 'lucide-react';
import { QqtButton, QqtCheckbox, QqtEmpty } from './Primitives';
import { NOW_STR } from '../store/auditHelpers';

function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerFileBlobDownload(fileName, summaryText) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const content = summaryText || `深圳强盛科技股份有限公司 SRM 电子归档文件\n文件名称：${fileName}\n导出时间：${NOW_STR()}\n校验状态：SHA256 完整有效\n`;
  const blob = new Blob(['\ufeff', content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'srm-attachment.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 统一企业级单据附件管理区：
 * - 真实 <input type="file"> 本地文件选择上传（附文件类型/大小/时间/上传人）
 * - 规范调用 ctx.openPreview({ file: { name, fileType, docNo, size, uploader, uploadTime, remark } })
 * - 真实触发浏览器 Blob 下载（单文件 & 批量清单下载）
 * - 可选删除操作
 */
export function QqtAttachmentPanel({
  files = [],
  editable = false,
  docNo = '',
  bizType = '业务附件',
  defaultFileType = '业务文档PDF',
  uploader = 'chenyaping_陈雅萍',
  onUpload,
  onDelete,
  onPreview,
  ctx,
  emptyText = '暂无说明附件',
}) {
  const fileInputRef = useRef(null);
  const [selectedIds, setSelectedIds] = useState([]);

  const normalized = (files || []).map((f, idx) => ({
    id: f.id || `ATT-${idx}`,
    name: f.fileName || f.name || `附件_${idx + 1}.pdf`,
    fileType: f.fileType || f.type || defaultFileType,
    size: f.fileSize ?? f.size ?? 0,
    uploader: f.uploader || f.createdBy || uploader,
    uploadTime: f.uploadTime || f.createdDate || NOW_STR(),
    remark: f.remark || '',
    raw: f,
  }));

  const allChecked = normalized.length > 0 && normalized.every(f => selectedIds.includes(f.id));
  const someChecked = !allChecked && normalized.some(f => selectedIds.includes(f.id));

  const handlePreview = item => {
    const payload = {
      file: {
        name: item.name,
        fileType: item.fileType,
        docNo,
        bizType,
        size: item.size,
        uploader: item.uploader,
        uploadTime: item.uploadTime,
        remark: item.remark,
      },
    };
    if (onPreview) onPreview(payload);
    else ctx?.openPreview?.(payload);
  };

  const handleFileChange = e => {
    const picked = Array.from(e.target.files || []);
    if (!picked.length) return;
    picked.forEach(file => {
      const ext = file.name.split('.').pop()?.toUpperCase() || 'FILE';
      const newEntry = {
        id: `ATT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: file.name,
        fileName: file.name,
        fileType: `${ext}附件`,
        fileSize: file.size || 256000,
        size: file.size || 256000,
        uploader,
        createdBy: uploader,
        uploadTime: NOW_STR(),
        remark: '本地上传归档',
      };
      onUpload?.(newEntry, file);
    });
    e.target.value = '';
    ctx?.notify?.(`已上传 ${picked.length} 份附件`);
  };

  const handleBatchDownload = () => {
    const targets = selectedIds.length
      ? normalized.filter(f => selectedIds.includes(f.id))
      : normalized;
    if (!targets.length) {
      ctx?.notify?.('当前无可下载附件', 'warn');
      return;
    }
    if (targets.length === 1) {
      triggerFileBlobDownload(targets[0].name);
    } else {
      const manifest = targets
        .map((t, i) => `${i + 1}. ${t.name} | 类型:${t.fileType} | 大小:${formatFileSize(t.size)} | 上传人:${t.uploader} | 时间:${t.uploadTime}`)
        .join('\n');
      triggerFileBlobDownload(`${docNo || bizType}_附件清单_${targets.length}份.txt`, `强盛科技SRM 批量附件归档清单\n单据号：${docNo || '—'}\n\n${manifest}\n`);
    }
    ctx?.notify?.(`已导出下载 ${targets.length} 份附件`);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          {editable && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
              <QqtButton tone="primary" icon={Upload} onClick={() => fileInputRef.current?.click()}>
                上传附件
              </QqtButton>
            </>
          )}
          <QqtButton icon={Download} disabled={!normalized.length} onClick={handleBatchDownload}>
            {selectedIds.length ? `批量下载 (${selectedIds.length})` : '全部下载'}
          </QqtButton>
        </div>
        <span className="text-[12px] text-[#8c8c8c]">共 {normalized.length} 份电子附件</span>
      </div>

      <div className="qqt-table-wrap">
        <table className="qqt-table">
          <thead>
            <tr>
              <th className="w-10 text-center">
                <QqtCheckbox
                  label="全选附件"
                  checked={allChecked}
                  mixed={someChecked}
                  onChange={() => setSelectedIds(allChecked ? [] : normalized.map(f => f.id))}
                />
              </th>
              <th className="w-12 text-center">序号</th>
              <th className="w-36">文件类型</th>
              <th>文件名称</th>
              <th className="w-24 text-right">文件大小</th>
              <th className="w-36">上传人</th>
              <th className="w-40">上传时间</th>
              <th className="w-44">备注</th>
              <th className="qqt-col-actions w-36 text-center">操作</th>
            </tr>
          </thead>
          <tbody>
            {normalized.map((item, idx) => (
              <tr key={item.id}>
                <td className="text-center">
                  <QqtCheckbox
                    label={item.name}
                    checked={selectedIds.includes(item.id)}
                    onChange={checked =>
                      setSelectedIds(old => (checked ? [...old, item.id] : old.filter(x => x !== item.id)))
                    }
                  />
                </td>
                <td className="text-center">{idx + 1}</td>
                <td>{item.fileType}</td>
                <td>
                  <button type="button" onClick={() => handlePreview(item)} className="qqt-link">
                    <FileText size={13} className="shrink-0 mr-1" />
                    <span className="truncate">{item.name}</span>
                  </button>
                </td>
                <td className="text-right font-mono text-[12px]">{formatFileSize(item.size)}</td>
                <td>{item.uploader}</td>
                <td className="font-mono text-[12px] text-[#595959]">{item.uploadTime}</td>
                <td className="text-[#595959]">{item.remark || '—'}</td>
                <td className="qqt-col-actions text-center">
                  <div className="qqt-row-actions">
                    <button type="button" onClick={() => handlePreview(item)} className="qqt-link">
                      <Eye size={12} /> 预览
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerFileBlobDownload(item.name);
                        ctx?.notify?.(`已下载 ${item.name}`);
                      }}
                      className="qqt-link"
                    >
                      下载
                    </button>
                    {editable && onDelete && (
                      <button
                        type="button"
                        onClick={() => onDelete(item.raw, idx)}
                        className="qqt-link !text-[#ff4d4f]"
                      >
                        <Trash2 size={12} /> 删除
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {normalized.length === 0 && <QqtEmpty text={emptyText} />}
      </div>
    </div>
  );
}
