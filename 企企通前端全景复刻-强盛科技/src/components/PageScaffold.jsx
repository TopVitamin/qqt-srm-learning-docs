import { useEffect, useMemo, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { exportRowsToCsv, QqtDataTable, QqtQueryBar, QqtStatusTabs, QqtToolbar } from './DataGrid';
import { AdvancedQueryModal, ColumnSettingModal, evaluateAdvancedFilter } from './Modals';
import { useSrmStore } from '../store/srmStore';

/**
 * 企企通标准列表页高密度容器（三段式灰底分块卡片布局，严格对标 Q3 07-采购订单-列表.png）：
 * 1. 状态计数条（支持工作台 KPI 带状态钻取）
 * 2. 独立查询筛选白卡（支持关键字/下拉/日期/dateRange区间/AND-OR高级查询）
 * 3. 工具栏 + 固定列/可拖拽宽表 + 分页器白卡
 */
export function StandardListPage({
  tableCode = 'QqtStandardTable',
  caption,
  rows = [],
  rowKey = 'id',
  statusField,
  statusTabs, // [{ key: 'ALL', label: '全部' }, { key: '新建', label: '新建', match?: fn }]
  initialStatus,
  queryFields = [], // [{ key, label, type?: 'text'|'select'|'date'|'dateRange'|'checkbox', placeholder, options, keys, match }]
  hideAdvanced = false,
  toolbarActions = [], // array or (ctx: { selectedIds, selectedRows, filteredRows, clearSelection, exportCsv }) => array
  secondToolbarActions = [],
  includeColumnBtn = true,
  columns = [],
  rowActions,
  actionWidth = 180,
  onRowClick,
  onElsClick,
  defaultPageSize = 20,
  extraBanner,
}) {
  const { state, commit } = useSrmStore();

  // 支持工作台 KPI 卡片点击直达目标状态筛选（读取一次性 intent）
  const resolveInitStatus = () => {
    if (initialStatus && statusTabs?.some(t => t.key === initialStatus)) return initialStatus;
    if (typeof window !== 'undefined' && window.__QQT_NAV_FILTER__?.status) {
      const target = window.__QQT_NAV_FILTER__.status;
      if (statusTabs?.some(t => t.key === target)) {
        window.__QQT_NAV_FILTER__ = null;
        return target;
      }
    }
    return statusTabs?.[0]?.key ?? 'ALL';
  };

  const [activeStatus, setActiveStatus] = useState(resolveInitStatus);
  const [draftQuery, setDraftQuery] = useState({});
  const [appliedQuery, setAppliedQuery] = useState({});
  const [advOpen, setAdvOpen] = useState(false);
  const [advFilter, setAdvFilter] = useState({ logic: 'AND', rules: [] });
  const [colModalOpen, setColModalOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [fullscreen, setFullscreen] = useState(false);

  // tableCode 或 initialStatus 变化时自动清空陈旧筛选态，杜绝跨模块/跨角色状态泄漏
  useEffect(() => {
    setActiveStatus(resolveInitStatus());
    setDraftQuery({});
    setAppliedQuery({});
    setAdvFilter({ logic: 'AND', rules: [] });
    setSelectedIds([]);
  }, [tableCode, initialStatus]);

  const savedList = state.savedQueries?.[tableCode] || [];
  const colSettings = state.columnConfigs?.[tableCode] || {};

  // Step 1: Query bar + Advanced query filtering（支持 dateRange / date 区间精准比较）
  const queriedRows = useMemo(() => {
    let list = rows;
    for (const qf of queryFields) {
      const val = appliedQuery[qf.key];
      if (val === undefined || val === null || val === '' || val === false) continue;
      if (qf.match) {
        list = list.filter(r => qf.match(r, val));
      } else if (qf.type === 'dateRange' && typeof val === 'object') {
        const { from, to } = val;
        if (!from && !to) continue;
        const fieldKey = qf.field || qf.key;
        list = list.filter(r => {
          const ds = String(r[fieldKey] ?? '').slice(0, 10);
          if (!ds) return false;
          if (from && ds < from) return false;
          if (to && ds > to) return false;
          return true;
        });
      } else if (qf.type === 'date') {
        const fieldKey = qf.field || qf.key;
        list = list.filter(r => String(r[fieldKey] ?? '').slice(0, 10) === String(val));
      } else if (qf.type === 'select') {
        list = list.filter(r => String(r[qf.key] ?? '') === String(val));
      } else {
        const needle = String(val).trim().toLowerCase();
        const searchKeys = qf.keys || columns.map(c => c.key);
        list = list.filter(r => searchKeys.some(k => String(r[k] ?? '').toLowerCase().includes(needle)));
      }
    }
    return evaluateAdvancedFilter(list, advFilter);
  }, [rows, queryFields, appliedQuery, advFilter, columns]);

  // Step 2: Status tab counts & filtering
  const computedTabs = useMemo(() => {
    if (!statusTabs?.length) return [];
    return statusTabs.map(tab => {
      const matchFn = tab.match || (r => (tab.key === 'ALL' ? true : r[statusField] === tab.key));
      return {
        ...tab,
        matchFn,
        count: queriedRows.filter(matchFn).length,
      };
    });
  }, [statusTabs, statusField, queriedRows]);

  const filteredRows = useMemo(() => {
    if (!computedTabs.length) return queriedRows;
    const cur = computedTabs.find(t => t.key === activeStatus) || computedTabs[0];
    return cur ? queriedRows.filter(cur.matchFn) : queriedRows;
  }, [queriedRows, computedTabs, activeStatus]);

  const getKey = r => (typeof rowKey === 'function' ? rowKey(r) : r[rowKey]);
  const selectedRows = useMemo(
    () => filteredRows.filter(r => selectedIds.includes(getKey(r))),
    [filteredRows, selectedIds]
  );

  const clearSelection = () => setSelectedIds([]);
  const helperCtx = {
    selectedIds,
    selectedRows,
    filteredRows,
    clearSelection,
    exportCsv: (name = caption || tableCode) =>
      exportRowsToCsv(name, columns, selectedRows.length ? selectedRows : filteredRows, colSettings),
  };

  const resolvedActions = typeof toolbarActions === 'function' ? toolbarActions(helperCtx) : toolbarActions;
  const resolvedSecond = typeof secondToolbarActions === 'function' ? secondToolbarActions(helperCtx) : secondToolbarActions;

  const finalToolbar = includeColumnBtn
    ? [...resolvedActions, { label: '列自定义', icon: Settings2, onClick: () => setColModalOpen(true) }]
    : resolvedActions;

  const activeAdvCount = advFilter.rules?.filter(r => r.field && String(r.value ?? '').trim() !== '').length || 0;
  const resetPageKey = `${tableCode}|${activeStatus}|${JSON.stringify(appliedQuery)}|${activeAdvCount}`;

  return (
    <div className={fullscreen ? 'fixed inset-2 z-50 bg-[#f0f2f5] shadow-2xl overflow-auto p-2.5 border border-[#d9d9d9]' : ''}>
      <div className="qqt-list-stack">
        {extraBanner && <div className="qqt-list-block overflow-hidden">{extraBanner}</div>}

        {computedTabs.length > 0 && (
          <div className="qqt-list-block">
            <QqtStatusTabs
              tabs={computedTabs}
              active={activeStatus}
              onChange={k => { setActiveStatus(k); clearSelection(); }}
            />
          </div>
        )}

        {queryFields.length > 0 && (
          <div className="qqt-list-block">
            <QqtQueryBar
              fields={queryFields}
              values={draftQuery}
              onChange={(k, v) => setDraftQuery(old => ({ ...old, [k]: v }))}
              onSearch={() => { setAppliedQuery(draftQuery); clearSelection(); }}
              onReset={() => {
                setDraftQuery({});
                setAppliedQuery({});
                setAdvFilter({ logic: 'AND', rules: [] });
                setActiveStatus(statusTabs?.[0]?.key ?? 'ALL');
                clearSelection();
              }}
              hideAdvanced={hideAdvanced}
              advancedCount={activeAdvCount}
              onOpenAdvanced={() => setAdvOpen(true)}
            />
          </div>
        )}

        <div className="qqt-list-block">
          <QqtToolbar
            actions={finalToolbar}
            secondRowActions={resolvedSecond}
            selectedCount={selectedRows.length}
            onClearSelection={clearSelection}
            fullscreen={fullscreen}
            onToggleFullscreen={() => setFullscreen(v => !v)}
          />
          <QqtDataTable
            caption={caption || tableCode}
            columns={columns}
            rows={filteredRows}
            rowKey={rowKey}
            selectedIds={selectedIds}
            onSelectChange={setSelectedIds}
            rowActions={rowActions}
            actionWidth={actionWidth}
            columnSettings={colSettings}
            onRowClick={onRowClick}
            onElsClick={onElsClick}
            defaultPageSize={defaultPageSize}
            resetPageKey={resetPageKey}
            maxHeight={fullscreen ? 'calc(100vh - 220px)' : 'calc(100vh - 320px)'}
          />
        </div>
      </div>

      {advOpen && (
        <AdvancedQueryModal
          open={advOpen}
          onClose={() => setAdvOpen(false)}
          columns={columns}
          rows={rows}
          value={advFilter}
          onApply={setAdvFilter}
          savedQueries={savedList}
          onSaveQuery={sq => {
            commit(prev => {
              prev.savedQueries[tableCode] = [...(prev.savedQueries[tableCode] || []), sq];
              return prev;
            });
          }}
          onDeleteQuery={idx => {
            commit(prev => {
              prev.savedQueries[tableCode] = (prev.savedQueries[tableCode] || []).filter((_, i) => i !== idx);
              return prev;
            });
          }}
        />
      )}

      {colModalOpen && (
        <ColumnSettingModal
          open={colModalOpen}
          onClose={() => setColModalOpen(false)}
          tableCode={tableCode}
          columns={columns}
          settings={colSettings}
          onSave={nextCfg => {
            commit(prev => {
              prev.columnConfigs[tableCode] = nextCfg;
              return prev;
            });
          }}
        />
      )}
    </div>
  );
}
