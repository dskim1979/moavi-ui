// Dates always intersect the search. Adding a condition to an OR query
// would broaden the result, so only aggregate it locally when complete.
export async function auditSummary(query, rows, total, signal, now = new Date()) {
  const params = new URLSearchParams(query)
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() + i - 6)
    const end = new Date(start)
    end.setDate(start.getDate() + 1)
    return { start, end: new Date(end.getTime() - 1) }
  })
  const any =
    params.get('match') === 'any' &&
    ['actionText', 'resource', 'ip', 'user', 'action', 'status', 'category'].filter(k => params.has(k)).length > 1
  async function count(extra = {}, day) {
    if (signal.aborted) return null
    if (rows.length === total)
      return rows.filter(
        r =>
          (!day || (new Date(r.timestamp) >= day.start && new Date(r.timestamp) <= day.end)) &&
          Object.entries(extra).every(([k, v]) => r[k] === v)
      ).length
    const q = new URLSearchParams(params)
    if (Object.keys(extra).length) {
      if (any) return null
      q.delete('match')
      for (const [key, value] of Object.entries(extra)) {
        if (q.has(key) && q.get(key) !== value) return 0
        q.set(key, value)
      }
    }
    q.set('limit', '1')
    q.set('offset', '0')
    if (day) {
      const start = q.has('startDate') ? Math.max(Date.parse(q.get('startDate')), day.start) : day.start
      const end = q.has('endDate') ? Math.min(Date.parse(q.get('endDate')), day.end) : day.end
      if (start > end) return 0
      q.set('startDate', new Date(start).toISOString())
      q.set('endDate', new Date(end).toISOString())
    }
    try {
      const res = await fetch('/api/v1/audit?' + q, { signal })
      const n = res.ok ? (await res.json()).meta?.total : null
      return Number.isFinite(n) ? n : null
    } catch {
      return null
    }
  }
  const [failure, warning] = await Promise.all([count({ status: 'failure' }), count({ status: 'warning' })])
  const [auth, login] = await Promise.all([
    count({ category: 'auth' }),
    failure === 0 ? 0 : count({ action: 'login_failed', status: 'failure' })
  ])
  for (const day of days) {
    if (signal.aborted) return null
    const [all, failed] = await Promise.all([count({}, day), failure === 0 ? 0 : count({ status: 'failure' }, day)])
    day.total = all
    day.failure = failed
  }
  return { days, failure, warning, login, auth, today: days[6].total }
}
