/**
 * Moving between the rows of a list from its detail drawer (nav2, ui/detail-drawer.tsx): the next or previous row,
 * stopping at the ends (no wrap, so holding the arrow never loops past the last row unnoticed). Null: stay put.
 */
export function stepRow(at: number, count: number, by: 1 | -1): number | null {
  if (count <= 0) return null;
  if (at < 0) return by === 1 ? 0 : count - 1;
  const next = at + by;
  return next < 0 || next >= count ? null : next;
}
