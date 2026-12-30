// 포트 합계와 주소 쌍은 따로 조회한다. 조회 밖의 바이트를 접은 행에 더하지 않는다.
export function portBreakdown<T extends { bytes: number }>(pairs: T[], total: number) {
  const visiblePairs = pairs.slice(0, 20)
  const other = pairs.slice(visiblePairs.length)
  const sum = (rows: T[]) => rows.reduce((n, row) => n + row.bytes, 0)
  const otherBytes = sum(other)
  return { visiblePairs, otherPairs: other.length, otherBytes, outsideBytes: Math.max(0, total - sum(visiblePairs) - otherBytes) }
}
