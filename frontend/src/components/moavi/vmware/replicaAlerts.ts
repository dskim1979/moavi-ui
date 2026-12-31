// MOAVI Proxmox 로 복제 — 알림 화면의 행: 복제 실패 · 예약보다 늦음
//  다음 복제가 성공하면 저절로 사라짐 (확인·해결 버튼은 안내만)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useTimeZone } from 'next-intl'
import useSWR from 'swr'

export const REPLICA_ALERT_PREFIX = 'rep-'
export const isReplicaAlertId = (id: unknown) => typeof id === 'string' && id.startsWith(REPLICA_ALERT_PREFIX)

type ReplicaRow = { id: string; status: string; sourceVmName?: string; sourceConnectionId?: string; sourceVmId: string; targetNode: string; targetVmid: number | null; targetConnectionId: string; lastError: string | null; lastErrorAt: string | null; lastSyncAt: string | null; nextRunAt: string | null; hasCopy: boolean; startedAt: string }

const ACTIVE = new Set(['pending', 'planning', 'enabling_cbt', 'preparing_disks', 'full_copy', 'delta_sync', 'awaiting_cutover'])
const LATE_MS = 2 * 3_600_000

/** 복제 목록 → 알림 행 (원래 경보 화면과 같은 모양) */
export function replicaAlertRows(list: ReplicaRow[], now = Date.now(), ko = true, timeZone = 'Asia/Seoul') {
  const rows: any[] = []
  // 같은 VM 의 복제를 새로 시작했으면 예전 실패는 지난 일 — 그 VM 의 가장 최근 복제만 경보로
  const vmKey = (r: ReplicaRow) => `${r.sourceConnectionId ?? ''}|${r.sourceVmId}`
  const latest = new Map<string, ReplicaRow>()
  for (const r of list) {
    const cur = latest.get(vmKey(r))
    if (!cur || Date.parse(r.startedAt) > Date.parse(cur.startedAt)) latest.set(vmKey(r), r)
  }
  for (const r of list) {
    if (!ACTIVE.has(r.status)) {
      if (r.status === 'failed' && latest.get(vmKey(r)) === r) rows.push(row(r, 'critical', ko ? `Proxmox 복제가 멈췄습니다: ${r.lastError || ''}` : `Proxmox replica stopped: ${r.lastError || ''}`, r.lastErrorAt || r.startedAt))
      continue
    }
    if (r.lastError) {
      rows.push(row(r, 'critical', ko ? `Proxmox 복제 실패 — 예비본은 마지막 성공(${r.lastSyncAt ? new Date(r.lastSyncAt).toLocaleString('ko-KR', { timeZone }) : '-'}) 상태: ${r.lastError}` : `Proxmox replica failed — the copy is as of the last success: ${r.lastError}`, r.lastErrorAt || r.lastSyncAt || r.startedAt))
      continue
    }
    // 예약 시각을 2시간 넘게 지났는데 새 복제가 없음 (MOAVI 가 꺼져 있었거나 자리를 못 잡음)
    if (r.hasCopy && r.nextRunAt && r.lastSyncAt && Date.parse(r.lastSyncAt) < now - LATE_MS && Date.parse(r.nextRunAt) < now - LATE_MS) {
      rows.push(row(r, 'warning', ko ? 'Proxmox 복제가 예약보다 늦어지고 있습니다' : 'Proxmox replica is behind its schedule', r.nextRunAt))
    }
  }
  return rows
}

function row(r: ReplicaRow, severity: 'critical' | 'warning', message: string, at: string) {
  return {
    id: `${REPLICA_ALERT_PREFIX}${r.id}`,
    connection_id: r.targetConnectionId,
    type: 'replica',
    severity,
    status: 'active',
    resource: r.sourceVmName || r.sourceVmId,
    resource_type: 'vm',
    resource_name: `→ ${r.targetNode} VM ${r.targetVmid ?? ''}`,
    message,
    current_value: 0, threshold: 0, unit: '', occurrences: 1,
    first_seen_at: at, last_seen_at: at,
    _moaviReplica: true,
  }
}

const fetchJson = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

/** 알림 화면이 쓰는 훅 (권한이 없으면 빈 목록) */
export function useReplicaAlertRows(ko = true, enabled = true) {
  const timeZone = useTimeZone()
  const { data } = useSWR<{ data: ReplicaRow[] }>(enabled ? '/api/v1/moavi/replicas' : null, fetchJson, { refreshInterval: 60_000, revalidateOnFocus: false })
  return replicaAlertRows(Array.isArray(data?.data) ? data!.data : [], Date.now(), ko, timeZone)
}
