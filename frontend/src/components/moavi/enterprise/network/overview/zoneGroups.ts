import { routeId, type Route } from './model'

export const zonePair = (r: Route) => [r.from.zone, r.to.zone].sort().join('|')
export type ZoneGroup = {
  id: string
  main: Route
  routes: Route[]
  reverse?: Route
  label: string
}

export function zoneGroups(routes: Route[]) {
  const pairs = new Map<string, Route[]>()
  const internal = new Map<string, Route[]>()
  const flows = new Set<string>()
  for (const r of routes) {
    if (r.pulseId) flows.add(r.pulseId)
    const inside = r.from.zone === r.to.zone
    const groups = inside ? internal : pairs
    const key = inside ? r.from.zone : zonePair(r)
    const list = groups.get(key)
    if (list) list.push(r)
    else groups.set(key, [r])
  }

  // 범례 필터를 통과한 모든 방향·판정을 보존한다. 대표 서비스만 꼬리표로 줄인다.
  const links = [...pairs].map(([id, routes]): ZoneGroup => {
    const main = routes[0]
    const reverse = routes.find((r) => r.from.zone === main.to.zone)
    const more = new Set(routes.map((r) => r.proto + '/' + r.port)).size - 1
    const port = main.port || main.proto
    const label = (port.length > 6 ? port.slice(0, 5) + '…' : port) + (more ? ' +' + more : '')
    return { id, main, routes, reverse, label }
  })
  return { links, internal, flows: flows.size }
}

// 검색 결과에는 주소별로 수집한 양을 쓰고 정책 흐름의 소속만 다시 연결한다.
export function matchZoneFlows(rows: Route[], zones: Route[]) {
  const keys = new Map(zones.map((r) => [routeId(r), r.pulseId]))
  return rows.map((r) => ({ ...r, pulseId: keys.get(routeId(r)) }))
}
