// MOAVI 복구 지점 정리: 한 VM 의 복구 지점(PBS 스냅샷·vzdump 파일)을 골라 지울 때의 판단 규칙
//  - 보호된 지점은 고를 수 없음
//  - 이 VM 의 복구 지점이 하나도 남지 않게 되는 삭제는 VM 번호를 직접 입력해야 함
//  - PBS 는 VM 번호로만 묶이므로, 이름이 다른 지점(다른 클러스터의 같은 번호)은 따로 표시하고 빠른 선택에서 뺌
// 화면: components/moavi/backup/MoaviBackupCleanup.tsx
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export interface RestorePoint {
  id: string
  source: 'pbs' | 'vzdump'
  backupTime: number
  size?: number
  protected?: boolean
  vmName?: string
  verified?: boolean
  // PBS
  pbsId?: string
  pbsName?: string
  datastore?: string
  namespace?: string
  // vzdump
  volid?: string
  node?: string
  storage?: string
}

export interface CleanupRights {
  pbs: boolean
  storage: (storage: string) => boolean
}

export type BlockedReason = 'protected' | 'permission' | null

/** 같은 저장 위치끼리 묶는 값 (PBS: 서버·데이터스토어·네임스페이스, vzdump: 저장소) */
export const placeKey = (p: RestorePoint): string =>
  JSON.stringify(p.source === 'pbs' ? ['pbs', p.pbsId, p.datastore, p.namespace || ''] : ['vzdump', p.node, p.storage])

export const placeLabel = (p: RestorePoint): string =>
  p.source === 'pbs'
    ? [p.pbsName || 'PBS', p.datastore, p.namespace].filter(Boolean).join(' / ')
    : `${p.storage} (${p.node})`

export function blockedReason(p: RestorePoint, rights: CleanupRights): BlockedReason {
  if (p.protected) return 'protected'
  const allowed = p.source === 'pbs' ? rights.pbs : rights.storage(p.storage || '')

  return allowed ? null : 'permission'
}

/** 지점에 적힌 이름이 이 VM 의 이름과 다른가. 어느 한쪽 이름을 모르면 다르다고 하지 않음 */
export function nameDiffers(p: RestorePoint, guestName?: string): boolean {
  const a = (p.vmName || '').trim().toLowerCase()
  const b = (guestName || '').trim().toLowerCase()

  return !!a && !!b && a !== b
}

export const newestFirst = (points: RestorePoint[]): RestorePoint[] =>
  [...points].sort((a, b) => b.backupTime - a.backupTime)

/** 저장 위치마다 최신 keep 개를 남기고 나머지 중 지울 수 있는 것의 id */
export function pickAllButNewest(points: RestorePoint[], keep: number, rights: CleanupRights, guestName?: string): string[] {
  const seen = new Map<string, number>()
  const ids: string[] = []
  for (const p of newestFirst(points)) {
    if (nameDiffers(p, guestName)) continue
    const place = placeKey(p)
    const n = (seen.get(place) ?? 0) + 1
    seen.set(place, n)
    if (n > Math.max(1, keep) && !blockedReason(p, rights)) ids.push(p.id)
  }

  return ids
}

/** 고른 지점을 지운 뒤 이 VM 에 남는 복구 지점 수 (이름이 다른 지점은 이 VM 것으로 세지 않음) */
export function remainingAfter(points: RestorePoint[], selected: ReadonlySet<string>, guestName?: string): number {
  return points.filter(p => !nameDiffers(p, guestName) && !selected.has(p.id)).length
}

/** 삭제 요청 주소 (둘 다 감사 로그·권한 확인이 있는 기존 API). 좌표가 모자라면 null */
export function deleteUrl(p: RestorePoint, connId: string): string | null {
  const e = encodeURIComponent
  if (p.source === 'pbs') {
    if (!p.pbsId || !p.id) return null

    return `/api/v1/pbs/${e(p.pbsId)}/backups/${e(p.id)}${p.namespace ? `?ns=${e(p.namespace)}` : ''}`
  }
  if (!connId || !p.node || !p.storage || !p.volid) return null

  return `/api/v1/connections/${e(connId)}/nodes/${e(p.node)}/storage/${e(p.storage)}/content/${e(p.volid)}`
}
