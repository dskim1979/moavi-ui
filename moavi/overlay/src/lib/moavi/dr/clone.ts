// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — 복제본 볼륨에서 테스트 VM 용 사본 뜨기
//  복제본(raw 블록 볼륨)은 건드리지 않음. 저장소마다:
//   - ZFS        : zfs snapshot + zfs clone              (즉시 · 운영 전환은 zfs promote)
//   - LVM-thin   : thin 스냅샷 (lvcreate -s -kn)          (즉시 · 원래 독립 LV)
//   - Ceph RBD   : rbd snap create/protect + rbd clone    (즉시 · 운영 전환은 rbd flatten)
//   - 그 밖(thick·공유 LVM, 볼륨 체인 LVM, 디렉터리 등) : 새 볼륨에 전체 복사 (qemu-img convert)
//     PVE 9.3 의 'snapshot-as-volume-chain' 은 qcow2 볼륨에만 되고, 복제본은 raw LV 라 쓸 수 없음
//     (복제가 계속 바닥 볼륨을 바꾸므로 raw 위 qcow2 오버레이도 안 됨) — 그래서 thick 은 전체 복사
//  사본 이름은 테스트 VM 의 것 (vm-<vmid>-disk-N) — PVE 가 그 VM 의 디스크로 알고 VM 삭제 때 같이 지움
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { executeSSH, shellEscape } from '@/lib/ssh/exec'
import type { SshTarget } from '@/lib/ssh/node-endpoint-core'
import { allocateAndMapBlockVolume } from '@/lib/migration/pvesm-alloc'
import { mapExistingBlockVolume } from '@/lib/migration/warm/replica'
import { unmapTargetVolumes } from '@/lib/migration/warm/finish'
import { cloneFromPointCommand, type PointDisk, type PointMethod } from '@/lib/migration/warm/recovery-points'

export type CloneMethod = 'zfs' | 'lvmthin' | 'rbd' | 'copy'

/** 그 저장소 종류에서 사본을 뜨는 방법 (같은 저장소에 둘 때) */
export function cloneMethodFor(storageType: string): CloneMethod {
  if (storageType === 'zfspool') return 'zfs'
  if (storageType === 'lvmthin') return 'lvmthin'
  if (storageType === 'rbd') return 'rbd'
  return 'copy'
}

/** 사본을 지운 뒤 원본(복제본) 쪽에 남는 것 — 테스트 VM 을 지우면 같이 정리 */
export type CloneLeftover =
  | { kind: 'zfs-snap'; snapshot: string }               // pool/ds@moavi-dr-x
  | { kind: 'rbd-snap'; snapshot: string }               // pool/image@moavi-dr-x
  | null

export type ClonedDisk = { volumeId: string; method: CloneMethod; leftover: CloneLeftover }

const SAFE = /^[A-Za-z0-9._/@:+-]+$/
const must = (v: string, what: string) => {
  if (!SAFE.test(v)) throw new Error(`Unexpected ${what}: "${v}"`)
  return v
}

/** pvesm path 의 결과 (장치 경로 또는 rbd:… 스펙) */
async function pvesmPath(connectionId: string, nodeIp: SshTarget, volumeId: string): Promise<string> {
  const p = await executeSSH(connectionId, nodeIp, `pvesm path ${shellEscape(volumeId)} 2>&1`)
  const out = (p.output || '').trim().split('\n').pop()?.trim() || ''
  if (!p.success || !out) throw new Error(`pvesm path ${volumeId} failed: ${(p.output || p.error || '').trim()}`)
  return out
}

/** ZFS: /dev/zvol/<dataset> → dataset */
export function zfsDatasetOf(path: string): string {
  const m = path.match(/^\/dev\/zvol\/(.+)$/)
  if (!m) throw new Error(`Not a ZFS volume path: ${path}`)
  return must(m[1], 'ZFS dataset')
}

/** LVM: /dev/<vg>/<lv> → { vg, lv } */
export function lvmOf(path: string): { vg: string; lv: string } {
  const m = path.match(/^\/dev\/([^/]+)\/([^/]+)$/)
  if (!m || m[1] === 'mapper') throw new Error(`Not an LVM volume path: ${path}`)
  return { vg: must(m[1], 'volume group'), lv: must(m[2], 'logical volume') }
}

/** RBD: rbd:<pool>/<image>:… 또는 /dev/rbd-pve/<fsid>/<pool>/<image> → pool/image */
export function rbdSpecOf(path: string): { pool: string; image: string } {
  const lib = path.match(/^rbd:([^/:]+)\/([^:]+)/)
  const k = path.match(/^\/dev\/rbd-pve\/[^/]+\/([^/]+)\/([^/]+)$/)
  const m = lib ?? k
  if (!m) throw new Error(`Not an RBD volume path: ${path}`)
  return { pool: must(m[1], 'RBD pool'), image: must(m[2], 'RBD image') }
}

/** 저장소 스냅샷으로 뜨는 명령 (몇 초) — 테스트 가능하게 순수 함수로 */
export function snapshotCloneCommand(method: Exclude<CloneMethod, 'copy'>, path: string, newName: string, snapName: string): { cmd: string; leftover: CloneLeftover } {
  must(newName, 'volume name'); must(snapName, 'snapshot name')
  if (method === 'zfs') {
    const ds = zfsDatasetOf(path)
    const parent = ds.slice(0, ds.lastIndexOf('/'))
    if (!parent) throw new Error(`ZFS dataset without a parent: ${ds}`)
    const snap = `${ds}@${snapName}`
    return { cmd: `zfs snapshot ${shellEscape(snap)} && zfs clone ${shellEscape(snap)} ${shellEscape(`${parent}/${newName}`)} && udevadm settle`, leftover: { kind: 'zfs-snap', snapshot: snap } }
  }
  if (method === 'lvmthin') {
    const { vg, lv } = lvmOf(path)
    // -kn: thin 스냅샷은 기본으로 '활성화 건너뜀' 표시가 붙음 — 떼어야 PVE 가 켤 수 있음
    return { cmd: `lvcreate -s -kn -n ${shellEscape(newName)} ${shellEscape(`${vg}/${lv}`)} 2>&1`, leftover: null }
  }
  const { pool, image } = rbdSpecOf(path)
  const snap = `${pool}/${image}@${snapName}`
  return { cmd: `rbd snap create ${shellEscape(snap)} && rbd snap protect ${shellEscape(snap)} && rbd clone ${shellEscape(snap)} ${shellEscape(`${pool}/${newName}`)} 2>&1`, leftover: { kind: 'rbd-snap', snapshot: snap } }
}

/** 사본을 지운 뒤 원본 쪽 스냅샷 정리 명령 */
export function leftoverCleanupCommand(l: Exclude<CloneLeftover, null>): string {
  must(l.snapshot, 'snapshot')
  if (l.kind === 'zfs-snap') return `zfs destroy ${shellEscape(l.snapshot)} 2>&1`
  return `rbd snap unprotect ${shellEscape(l.snapshot)} 2>&1; rbd snap rm ${shellEscape(l.snapshot)} 2>&1`
}

/** 운영 전환: 사본을 원본 스냅샷에서 떼어 독립시키는 명령 (없으면 null) */
export function detachCommand(method: CloneMethod, clonePath: string): string | null {
  if (method === 'zfs') return `zfs promote ${shellEscape(zfsDatasetOf(clonePath))} 2>&1`
  if (method === 'rbd') {
    const { pool, image } = rbdSpecOf(clonePath)
    return `rbd flatten ${shellEscape(`${pool}/${image}`)} 2>&1`
  }
  return null
}

/**
 * 복제본 디스크 하나의 사본 — 같은 저장소면 저장소 스냅샷, 아니거나 지원하지 않으면 전체 복사
 *  부르는 쪽이 withReplicaVolumes 로 복제 패스와 겹치지 않게 감쌈
 */
export async function cloneReplicaDisk(a: {
  connectionId: string; nodeIp: SshTarget
  srcVolumeId: string; srcStorage: string; srcStorageType: string
  /** 사본을 둘 저장소 (없으면 복제본과 같은 곳) */
  copyStorage?: string | null
  vmid: number; newName: string; snapName: string; sizeBytes: number
  log: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => Promise<unknown>
  onProgress?: (pct: number) => void
  /** 복구 지점에서 뜸 (그 지점의 이 디스크 스냅샷) — 같은 저장소에만 */
  fromPoint?: { method: PointMethod; disk: PointDisk; at: string } | null
}): Promise<ClonedDisk> {
  if (a.fromPoint) {
    const path = await pvesmPath(a.connectionId, a.nodeIp, a.srcVolumeId)
    const r = await executeSSH(a.connectionId, a.nodeIp, cloneFromPointCommand(a.fromPoint.method, a.fromPoint.disk.ref, path, a.newName), 120_000)
    if (!r.success) throw new Error(`Copy of ${a.srcVolumeId} from the recovery point of ${a.fromPoint.at} failed: ${(r.output || r.error || '').trim()}`)
    await a.log(`${a.srcVolumeId} @ ${a.fromPoint.at} → ${a.srcStorage}:${a.newName} (recovery point)`, 'success')
    const method: CloneMethod = a.fromPoint.method === 'zfs' ? 'zfs' : a.fromPoint.method === 'rbd' ? 'rbd' : 'lvmthin'
    // 지점 스냅샷은 복구 지점이 가진 것 — 테스트 VM 을 지워도 남김 (leftover 없음)
    return { volumeId: `${a.srcStorage}:${a.newName}`, method, leftover: null }
  }
  const sameStorage = !a.copyStorage || a.copyStorage === a.srcStorage
  const method: CloneMethod = sameStorage ? cloneMethodFor(a.srcStorageType) : 'copy'
  if (method !== 'copy') {
    const path = await pvesmPath(a.connectionId, a.nodeIp, a.srcVolumeId)
    const { cmd, leftover } = snapshotCloneCommand(method, path, a.newName, a.snapName)
    const r = await executeSSH(a.connectionId, a.nodeIp, cmd, 120_000)
    if (!r.success) throw new Error(`Snapshot clone of ${a.srcVolumeId} failed: ${(r.output || r.error || '').trim()}`)
    await a.log(`${a.srcVolumeId} → ${a.srcStorage}:${a.newName} (${method === 'zfs' ? 'ZFS clone' : method === 'rbd' ? 'RBD clone' : 'LVM-thin snapshot'})`, 'success')
    return { volumeId: `${a.srcStorage}:${a.newName}`, method, leftover }
  }

  // 전체 복사 — 새 raw 볼륨을 잡고 qemu-img 로 (빈 블록은 건너뜀, 진행률은 노드의 파일로)
  const storage = a.copyStorage || a.srcStorage
  const vols: any[] = []
  // KRBD 복제본이 이미 매핑돼 있으면(복제 파이프라인이 쥐고 있음) 끝나고 풀지 않음 — 풀면 다음 복제 패스가 장치를 잃음
  const srcPath = await pvesmPath(a.connectionId, a.nodeIp, a.srcVolumeId)
  const preMapped = srcPath.startsWith('/dev/rbd-pve/')
    && !!(await executeSSH(a.connectionId, a.nodeIp, `test -b ${shellEscape(srcPath)} && echo mapped`).catch(() => null))?.output?.includes('mapped')
  const src = await mapExistingBlockVolume(a.connectionId, a.nodeIp, a.srcVolumeId)
  if (preMapped) src.rbdMapped = false
  try {
    const dst = await allocateAndMapBlockVolume({
      connectionId: a.connectionId, nodeIp: a.nodeIp, targetStorage: storage, targetVmid: a.vmid,
      volName: a.newName, sizeKB: Math.ceil(a.sizeBytes / 1024), allocatedVolumes: vols,
    })
    await a.log(`${a.srcVolumeId} → ${dst.volumeId}: full copy of ${(a.sizeBytes / 1024 ** 3).toFixed(1)} GiB (this storage has no instant snapshot clone)`, 'info')
    const dir = `/tmp/moavi-dr-copy-${a.newName.replace(/[^A-Za-z0-9_-]/g, '')}`
    const start = `mkdir -p ${dir} && rm -f ${dir}/rc ${dir}/log && (nohup sh -c 'qemu-img convert -p -n -t none -T none -f raw -O raw ${shellEscape(src.devicePath)} ${shellEscape(dst.devicePath)} > ${dir}/log 2>&1; echo $? > ${dir}/rc' > /dev/null 2>&1 &)`
    const s = await executeSSH(a.connectionId, a.nodeIp, start)
    if (!s.success) throw new Error(`Copy did not start: ${(s.output || s.error || '').trim()}`)
    // 끝날 때까지 (디스크 크기에 따라 몇 분~몇 시간)
    for (;;) {
      await new Promise(r => setTimeout(r, 10_000))
      const st = await executeSSH(a.connectionId, a.nodeIp, `cat ${dir}/rc 2>/dev/null; echo '|'; tr '\\r' '\\n' < ${dir}/log 2>/dev/null | grep -o '[0-9.]*/100%' | tail -1`).catch(() => null)
      const [rc, prog] = String(st?.output || '').split('|').map(x => x.trim())
      const pct = Number.parseFloat(prog || '')
      if (Number.isFinite(pct)) a.onProgress?.(pct)
      if (rc !== '' && rc !== undefined) {
        if (rc !== '0') {
          const tail = await executeSSH(a.connectionId, a.nodeIp, `tail -c 400 ${dir}/log`).catch(() => null)
          throw new Error(`Copy failed (exit ${rc}): ${(tail?.output || '').trim()}`)
        }
        break
      }
    }
    await executeSSH(a.connectionId, a.nodeIp, `rm -rf ${dir}`).catch(() => null)
    await unmapTargetVolumes(a.connectionId, a.nodeIp, [dst])
    await a.log(`${dst.volumeId}: copy complete`, 'success')
    return { volumeId: dst.volumeId, method, leftover: null }
  } catch (e) {
    // 반쯤 만든 사본은 지움
    for (const v of vols) if (v.volumeId) await executeSSH(a.connectionId, a.nodeIp, `pvesm free ${shellEscape(v.volumeId)} 2>&1`).catch(() => null)
    throw e
  } finally {
    await unmapTargetVolumes(a.connectionId, a.nodeIp, [src]).catch(() => {})
  }
}

/** 남은 원본 스냅샷 정리 — 실패는 메시지로 (복제본은 그대로 쓸 수 있음) */
export async function cleanupLeftovers(connectionId: string, nodeIp: SshTarget, leftovers: CloneLeftover[]): Promise<string[]> {
  const problems: string[] = []
  for (const l of leftovers) {
    if (!l) continue
    const r = await executeSSH(connectionId, nodeIp, leftoverCleanupCommand(l)).catch((e: any) => ({ success: false, output: String(e?.message || e) }) as any)
    if (!r.success) problems.push(`${l.snapshot}: ${(r.output || r.error || '').trim()}`)
  }
  return problems
}
