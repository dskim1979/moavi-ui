// MOAVI 이상 트래픽 알림 — 알림 화면의 행 (서버가 5분마다 판정: lib/moavi/netanomaly/monitor.ts)
//  확인 = 엔진에 7일 '정상으로 표시' (그동안 다시 알리지 않음) · 삭제 = 목록에서 감춤 (같은 이상은 24시간 다시 알리지 않음) · 다음 판정에서 안 보이면 저절로 해결
//  메시지 끝에 차단 권고(막기 권함 · 출처 제한 · 확인 후 판단 · 지켜보기)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import useSWR from 'swr'

export const NET_ALERT_PREFIX = 'net-'
export const isNetAnomalyAlertId = (id: unknown) => typeof id === 'string' && id.startsWith(NET_ALERT_PREFIX)
const URL_ = '/api/v1/moavi/net-anomaly'

export function netAnomalyAlertRows(list: any[], ko = true) {
  return list.filter(a => a.status !== 'resolved').map(a => {
    const adv = a.advice?.[ko ? 'ko' : 'en']
    return {
      id: `${NET_ALERT_PREFIX}${a.id}`,
      connection_id: a.connectionId,
      type: 'network',
      severity: a.level === 'danger' ? 'critical' : a.level === 'warn' ? 'warning' : 'info',
      status: a.status === 'acked' ? 'acknowledged' : 'active',
      _original_status: a.status === 'acked' ? 'acknowledged' : 'active',
      resource: a.who || (a.vmid ? `VM ${a.vmid}` : '-'),
      resource_type: a.vmid ? 'vm' : 'network',
      message: `${ko ? a.messageKo : a.messageEn}${adv ? ` — ${adv.title}` : ''}`,
      current_value: 0, threshold: 0, unit: '', occurrences: 1,
      first_seen_at: a.firstSeen, last_seen_at: a.lastSeen,
      acknowledged_by: a.ackedBy ?? undefined, acknowledged_at: a.ackedAt ?? undefined,
      _moaviNet: true,
    }
  })
}

const fetchJson = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

export function useNetAnomalyAlertRows(ko: boolean, enabled = true) {
  const { data, mutate } = useSWR<any>(enabled ? URL_ : null, fetchJson, { refreshInterval: 60_000, revalidateOnFocus: false, shouldRetryOnError: false })
  return { rows: data?.data?.licensed === false ? [] : netAnomalyAlertRows(data?.data?.alerts ?? [], ko), mutate }
}

const strip = (ids: string[]) => ids.filter(isNetAnomalyAlertId).map(i => i.slice(NET_ALERT_PREFIX.length))
async function post(action: string, ids: string[]) {
  const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids: strip(ids) }) })
  // 서버가 준 한국어 설명(예: 엔진에 쓰지 못한 확인)을 그대로 올림
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || String(r.status))
}
export const ackNetAnomalyAlerts = (ids: string[]) => post('ack', ids)
export const deleteNetAnomalyAlerts = (ids: string[]) => post('delete', ids)
