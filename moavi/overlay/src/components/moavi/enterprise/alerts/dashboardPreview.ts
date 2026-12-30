// 알림 수는 서버 집계가 기준이고 목록은 최신순 미리보기다.
export function dashboardPreview(data: any) {
  const rows = data?.alerts ?? []
  const summary = data?.alertsSummary
  const total = data?.alertsTotal ?? (data?.inbox ? undefined :
    Math.max(rows.length, (summary?.crit || 0) + (summary?.warn || 0) + (summary?.info || 0)))
  const alerts = rows.slice(0, 20)
  const remaining = total == null ? 0 : Math.max(0, total - alerts.length)
  const partial = data?.partialAlerts || (total != null && total < rows.length)
  return { alerts, total, remaining, partial }
}
