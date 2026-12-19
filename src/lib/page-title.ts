/** Native labels have UTF-16 limits. Never send a split surrogate to a native JSON decoder. */
export function truncateTitle(value: string, limit: number): string {
  return value.slice(0, limit).replace(/[\uD800-\uDFFF]/gu, '');
}
