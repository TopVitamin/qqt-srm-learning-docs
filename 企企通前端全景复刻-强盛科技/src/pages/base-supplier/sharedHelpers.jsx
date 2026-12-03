import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { QqtButton, QqtDialog } from '../../components/Primitives';
import { triggerFileBlobDownload } from '../../components/AttachmentPanel';
import { NOW_STR, TODAY } from '../../store/srmStore';

export const TAX_CODE_RATE_MAP = {
  J1: 13,
  J13: 13,
  J9: 9,
  J6: 6,
  J3: 3,
  J0: 0,
};

export function getTaxRateByCode(code, fallback = 13) {
  if (code in TAX_CODE_RATE_MAP) return TAX_CODE_RATE_MAP[code];
  const m = String(code || '').match(/(\d+)/);
  if (m) {
    const n = Number(m[1]);
    if (n === 1) return 13;
    if ([0, 3, 6, 9, 13, 17].includes(n)) return n;
  }
  return fallback;
}

export function genInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 10; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function addHundredYears(dateStr) {
  const base = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : TODAY;
  const yr = Number(base.slice(0, 4)) + 100;
  return `${yr}${base.slice(4)}`;
}

export function syncAttachmentToGlobal(draft, entry, { docNo = '', bizType = '主数据附件', supplierEls = '' } = {}) {
  if (!draft) return;
  if (!Array.isArray(draft.attachments)) draft.attachments = [];
  const fileName = entry.fileName || entry.name || '上传附件.pdf';
  if (draft.attachments.some(a => a.fileName === fileName && a.docNo === docNo)) return;
  draft.attachments.unshift({
    id: `GATT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    docNo: docNo || 'MDM',
    bizType,
    fileName,
    fileType: entry.fileType || '电子文档',
    fileSize: entry.size || entry.fileSize || '256KB',
    uploader: entry.uploader || entry.createdBy || 'chenyaping_陈雅萍',
    supplierEls: supplierEls || '31088801',
    uploadTime: entry.uploadTime || NOW_STR(),
  });
}

function parseSimpleCsv(rawText, columns) {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const firstCells = lines[0].split(/[,\t]/).map(s => s.replace(/^"|"$/g, '').trim());
  const isHeader = columns.some(c => firstCells.includes(c.label) || firstCells.includes(c.key));
  const dataLines = isHeader ? lines.slice(1) : lines;
  return dataLines.map((line, idx) => {
    const cells = line.split(/[,\t]/).map(s => s.replace(/^"|"$/g, '').trim());
    const obj = { _rowIdx: idx + 1 };
    columns.forEach((col, cIdx) => {
      obj[col.key] = cells[cIdx] ?? col.defaultValue ?? '';
    });
    return obj;
  });
}

/**
 * 通用批量导入弹窗（支持下载 CSV 模板、选择本地 .csv/.txt 文件或直接粘贴多行文本并实时预览导入）
 */
export function CsvBatchImportModal({
  open,
  onClose,
  title = 'Excel / CSV 批量导入',
  templateFileName = '导入模板.csv',
  columns = [], // [{ key, label, sample, defaultValue }]
  sampleRows = [],
  onImport, // (parsedRows) => void
  hint = '支持上传 CSV 文件或直接粘贴逗号/Tab分隔数据行，点击「确认导入」立即落库并写入操作审计。',
}) {
  const fileRef = useRef(null);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');

  if (!open) return null;

  const sampleCsv = [
    columns.map(c => c.label).join(','),
    ...(sampleRows.length
      ? sampleRows.map(r => columns.map(c => r[c.key] ?? '').join(','))
      : [columns.map(c => c.sample ?? '').join(',')]),
  ].join('\n');

  const parsed = parseSimpleCsv(text, columns);

  const handleFile = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = ev => {
      setText(String(ev.target?.result || ''));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <QqtDialog
      open={open}
      title={title}
      width={780}
      onClose={onClose}
      footer={
        <>
          <QqtButton onClick={onClose}>取 消</QqtButton>
          <QqtButton
            tone="primary"
            disabled={parsed.length === 0}
            onClick={() => {
              onImport?.(parsed);
              setText('');
              setFileName('');
              onClose?.();
            }}
          >
            确认导入 ({parsed.length} 条)
          </QqtButton>
        </>
      }
    >
      <div className="space-y-3 text-[12.5px]">
        <div className="px-3 py-2 bg-[#f0f7ff] border border-[#bae0ff] rounded text-[#0958d9] flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5">
            <FileSpreadsheet size={15} />
            {hint}
          </span>
          <div className="flex items-center gap-2">
            <QqtButton
              icon={Download}
              onClick={() => triggerFileBlobDownload(templateFileName, `${sampleCsv}\n`)}
            >
              下载标准CSV模板
            </QqtButton>
            <QqtButton onClick={() => setText(sampleCsv)}>
              填入示例数据
            </QqtButton>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input ref={fileRef} type="file" accept=".csv,.txt" onChange={handleFile} className="hidden" />
          <QqtButton tone="primary" icon={Upload} onClick={() => fileRef.current?.click()}>
            选择本地CSV文件
          </QqtButton>
          {fileName && <span className="text-[12px] text-[#389e0d]">已读取：{fileName}</span>}
          <span className="text-[11.5px] text-[#8c8c8c] ml-auto">
            列顺序：{columns.map(c => c.label).join(' / ')}
          </span>
        </div>

        <textarea
          rows={5}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={`可直接粘贴 CSV/Excel 行数据，例如：\n${sampleCsv}`}
          className="qqt-input w-full h-auto py-2 font-mono text-[12px]"
        />

        {parsed.length > 0 && (
          <div className="space-y-1">
            <div className="text-[12px] font-semibold text-[#262626]">待导入数据预览（共 {parsed.length} 条）：</div>
            <div className="qqt-table-wrap max-h-[200px]">
              <table className="qqt-table">
                <thead>
                  <tr>
                    <th className="w-12 text-center">行号</th>
                    {columns.map(c => (
                      <th key={c.key}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsed.slice(0, 20).map((row, i) => (
                    <tr key={i}>
                      <td className="text-center">{i + 1}</td>
                      {columns.map(c => (
                        <td key={c.key}>{row[c.key] || '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </QqtDialog>
  );
}
