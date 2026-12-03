import { useEffect, useRef } from 'react';

/**
 * 统一单据详情路由同步 Hook：
 * - 用 lastDocIdRef 单次消费新到达的 ctx.docId，彻底避免业务 state 变更触发 useEffect 把用户踢出大厅/编辑态 (#12 P0-DS01)
 * - 返回 clearRouteDoc() 供详情页「返回」按钮调用，自动清理 URL Hash 中的 docId
 *
 * @param {object} ctx - 页面上下文 { pageKey, role, docId, navigate }
 * @param {Array} items - 当前模块单据列表
 * @param {function} matchItem - (item, docId) => boolean
 * @param {function} onOpenDoc - (matchedItem, docId) => void
 * @param {function} [onClearDoc] - () => void（当外部导航把 docId 置空时回调，如重点击左侧菜单回列表）
 */
export function useDocRouteSync(ctx, items = [], matchItem, onOpenDoc, onClearDoc) {
  const lastConsumedRef = useRef(null);
  const itemsRef = useRef(items);
  const matchRef = useRef(matchItem);
  const openRef = useRef(onOpenDoc);
  const clearRef = useRef(onClearDoc);

  itemsRef.current = items;
  matchRef.current = matchItem;
  openRef.current = onOpenDoc;
  clearRef.current = onClearDoc;

  const docId = ctx?.docId || null;
  const routeScope = `${ctx?.role || 'buyer'}:${ctx?.pageKey || ''}`;
  const scopeRef = useRef(routeScope);

  useEffect(() => {
    if (scopeRef.current !== routeScope) {
      scopeRef.current = routeScope;
      lastConsumedRef.current = null;
    }

    if (!docId) {
      if (lastConsumedRef.current !== null) {
        lastConsumedRef.current = null;
        clearRef.current?.();
      }
      return;
    }

    const token = `${routeScope}::${docId}`;
    if (lastConsumedRef.current === token) return;

    const list = itemsRef.current || [];
    const found = matchRef.current
      ? list.find(it => matchRef.current(it, docId))
      : list.find(it => it.id === docId || it.poNo === docId || it.prNo === docId || it.rfqNo === docId || it.reconNo === docId || it.dn_no === docId);

    if (found) {
      lastConsumedRef.current = token;
      openRef.current?.(found, docId);
    }
  }, [docId, routeScope, items?.length]);

  const clearRouteDoc = () => {
    lastConsumedRef.current = null;
    if (ctx?.docId && ctx?.navigate && ctx?.pageKey) {
      ctx.navigate(ctx.pageKey, null, ctx.role);
    }
    clearRef.current?.();
  };

  return { clearRouteDoc };
}
