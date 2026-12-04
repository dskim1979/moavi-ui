// MOAVI: Proxmox 로 복제 — 복제본 볼륨 잠금 (작업마다 하나)
//  복제 패스가 볼륨에 쓰는 동안과, 사이트 복구가 그 볼륨으로 테스트 VM 사본을 뜨는 동안이 겹치지 않게
//   - 저장소 스냅샷(ZFS·LVM-thin·Ceph)은 몇 초 — 패스가 거의 기다리지 않음
//   - 전체 복사(thick·공유 LVM 등)는 복사가 끝날 때까지 다음 패스가 기다림 (CBT 가 변경분을 쥐고 있어 잃는 것 없음)
//  프로세스 공용 (라우트와 파이프라인이 다른 모듈 사본을 쓸 수 있어서 globalThis 에)
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

type Holder = { tail: Promise<void>; holders: number; what: string | null }

const G = globalThis as unknown as { __moaviReplicaLocks?: Map<string, Holder> }
G.__moaviReplicaLocks ??= new Map()
const LOCKS = G.__moaviReplicaLocks

/** 그 복제의 볼륨을 혼자 쓰며 fn 을 돌림 — 앞선 사용이 끝날 때까지 기다림 */
export async function withReplicaVolumes<T>(jobId: string, fn: () => Promise<T>, what = "replica pass"): Promise<T> {
  const h = LOCKS.get(jobId) ?? { tail: Promise.resolve(), holders: 0, what: null }
  LOCKS.set(jobId, h)
  const prev = h.tail
  let release!: () => void
  h.tail = new Promise<void>(r => { release = r })
  h.holders++
  try {
    await prev
    h.what = what
    return await fn()
  } finally {
    h.what = null
    release()
    if (--h.holders === 0) LOCKS.delete(jobId)
  }
}

/** 지금 볼륨을 쓰는 일 (없으면 null) — 화면이 '복제가 끝나길 기다림' 을 보여 줌 */
export function replicaVolumesBusy(jobId: string): string | null {
  return LOCKS.get(jobId)?.what ?? null
}
