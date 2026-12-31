// MOAVI 연결 끊김·복구 이력 → 이벤트 화면 (운영 > 이벤트, api/v1/events)
//  엔진 경보 중 연결 끊김(connection_down)·호스트 응답 없음(hv_host_down)·데이터스토어 접근 불가(hv_datastore_down) 를
//  '끊김'(처음 본 시각, 오류)·'복구'(닫힌 시각, 정보) 두 줄로. 경보를 지워도(보존 기간) 남는 것은 아니고, 경보 보존 기간만큼 보임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { orchestratorFetch } from '@/lib/orchestrator/client'

type AlertRow = { id: string; connection_id: string; type: string; resource: string; resource_type: string; message: string; first_seen_at: string; resolved_at?: string; status: string }

const KINDS: Record<string, { down: string; up: string; what: (r: AlertRow) => string }> = {
  connection_down: { down: '연결 끊김', up: '연결 복구', what: r => `연결 ${r.resource}` },
  hv_host_down: { down: '호스트 응답 없음', up: '호스트 복구', what: r => `호스트 ${r.resource}` },
  hv_datastore_down: { down: '데이터스토어 접근 불가', up: '데이터스토어 복구', what: r => `데이터스토어 ${r.resource}` },
}

const minutes = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60_000))

/** 경보 행 → 이벤트 줄 (끊김 한 줄, 닫혔으면 복구 한 줄). names: 보이는 연결 id → 이름 (없는 연결은 버림) */
export function connectionEventsOf(rows: AlertRow[], names: Map<string, string>) {
  const out: any[] = []
  for (const r of rows) {
    const k = KINDS[r.type]
    const conn = names.get(r.connection_id)
    if (!k || !conn || !Date.parse(r.first_seen_at)) continue
    const base = {
      category: 'log', type: `moavi-${r.type}`, entity: r.resource, node: r.resource_type === 'host' ? r.resource : '',
      user: 'MOAVI', status: null, connectionId: r.connection_id, connectionName: conn, source: 'moavi-alert',
    }
    out.push({
      ...base, dedupKey: `moavi-alert:${r.id}:down`, id: `moavi-alert:${r.id}:down`, ts: r.first_seen_at, level: 'error',
      typeLabel: k.down, message: `${k.down}: ${r.message}`,
    })
    if (r.resolved_at && Date.parse(r.resolved_at)) {
      out.push({
        ...base, dedupKey: `moavi-alert:${r.id}:up`, id: `moavi-alert:${r.id}:up`, ts: r.resolved_at, level: 'info',
        typeLabel: k.up, message: `${k.up}: ${k.what(r)} 이(가) 다시 정상입니다 (경보가 열려 있던 시간 ${minutes(r.first_seen_at, r.resolved_at)}분)`,
      })
    }
  }
  return out
}

/** 엔진에서 최근 days 일의 연결 끊김·복구 이력을 읽어 이벤트 줄로 */
export async function moaviConnectionEvents(names: Map<string, string>, days = 31) {
  if (!names.size) return []
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const res: any = await orchestratorFetch(`/alerts?type=${Object.keys(KINDS).join(',')}&since=${encodeURIComponent(since)}&limit=1000`, { timeout: 10_000 })
  return connectionEventsOf(Array.isArray(res?.data) ? res.data : [], names)
}
