/**
 * 从灵感池里随机挑一个方向。
 *
 * 抽签本身有随机性，但只在用户点击时调用；把它放在组件外部，
 * 既让 React 组件保持「渲染纯函数」，也方便以后换成可复现的种子随机。
 */
export function pickInspirationDirection(
  ids: readonly string[],
  excludeId?: string | null,
): string | null {
  if (ids.length === 0) return null;
  const candidates =
    excludeId && ids.length > 1 ? ids.filter((id) => id !== excludeId) : ids;
  const pool = candidates.length > 0 ? candidates : ids;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}
