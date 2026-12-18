// MOAVI: Proxmox 로 복제 — 복구 지점 (여러 시점)
//
//  복제 패스가 끝날 때마다 Proxmox 쪽 복제본 볼륨에 저장소 스냅샷을 남김 → 장애 전환·테스트 VM·DR 훈련 때 시점을 고름
//   - ZFS      : zfs snapshot <zvol>@moavirp-…           (롤백: zfs rollback -r)
//   - LVM-thin : thin 스냅샷 snap_<lv>_moavirp-…          (PVE 와 같은 이름 규칙 — PVE 가 볼륨을 지울 때 같이 지움, 롤백: lvconvert --merge)
//   - Ceph RBD : rbd snap create <pool>/<image>@moavirp-…  (롤백: rbd snap rollback — 이미지 크기만큼 시간이 걸림)
//   - 그 밖(thick·공유 LVM 등)은 즉시 스냅샷이 없어 복구 지점 없음 (최신 1개 = 복제본 자체)
//  복구 지점을 남기거나 지우지 못해도 복제는 멈추지 않음 (기록만)
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

import { executeSSH, shellEscape } from "@/lib/ssh/exec"
import type { SshTarget } from "@/lib/ssh/node-endpoint-core"

export type PointMethod = "zfs" | "lvmthin" | "rbd"
/** 디스크 하나의 스냅샷 — ref: zfs 'ds@snap', lvmthin 'vg/snap_lv_snap', rbd 'pool/image@snap' */
export type PointDisk = { volumeId: string; ref: string }
export type RecoveryPoint = { id: string; at: string; method: PointMethod; disks: PointDisk[]; quiesced?: boolean }
/** 남길 복구 지점 — 최근 keep 개 + 최근 dailyDays 일은 하루에 하나씩 더 */
export type PointPolicy = { keep: number; dailyDays?: number }

export const POINT_PREFIX = "moavirp-"
export const MAX_POINTS = 168
export const MAX_DAILY_DAYS = 90

const SAFE = /^[A-Za-z0-9._/@:+-]+$/
const must = (v: string, what: string) => {
  if (!SAFE.test(v)) throw new Error(`Unexpected ${what}: "${v}"`)
  return v
}

/** 설정 값 → 정책 (없거나 0 이면 복구 지점 안 남김) */
export function parsePointPolicy(v: unknown): PointPolicy | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const keep = Number(o.keep)
  if (!Number.isInteger(keep) || keep < 1) return null
  const dailyDays = Number(o.dailyDays ?? 0)
  return { keep: Math.min(keep, MAX_POINTS), ...(Number.isInteger(dailyDays) && dailyDays > 0 && { dailyDays: Math.min(dailyDays, MAX_DAILY_DAYS) }) }
}

/** 복구 지점 이름 — 시각 (UTC, 초까지) */
export function pointId(at: Date): string {
  return POINT_PREFIX + at.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "z").toLowerCase()
}

/** pvesm path 와 LVM 종류로 방법을 정함 (없으면 null) */
export function methodOfPath(path: string, lvSegtype?: string): PointMethod | null {
  if (/^\/dev\/zvol\//.test(path)) return "zfs"
  if (path.startsWith("rbd:") || path.startsWith("/dev/rbd-pve/")) return "rbd"
  if (/^\/dev\/[^/]+\/[^/]+$/.test(path) && !path.startsWith("/dev/mapper/") && (lvSegtype || "").trim() === "thin") return "lvmthin"
  return null
}

function zfsDs(path: string) {
  const m = path.match(/^\/dev\/zvol\/(.+)$/)
  if (!m) throw new Error(`Not a ZFS volume path: ${path}`)
  return must(m[1], "ZFS dataset")
}
function lvOf(path: string) {
  const m = path.match(/^\/dev\/([^/]+)\/([^/]+)$/)
  if (!m) throw new Error(`Not an LVM volume path: ${path}`)
  return { vg: must(m[1], "volume group"), lv: must(m[2], "logical volume") }
}
function rbdOf(path: string) {
  const m = path.match(/^rbd:([^/:]+)\/([^:]+)/) ?? path.match(/^\/dev\/rbd-pve\/[^/]+\/([^/]+)\/([^/]+)$/)
  if (!m) throw new Error(`Not an RBD volume path: ${path}`)
  return { pool: must(m[1], "RBD pool"), image: must(m[2], "RBD image") }
}

/** 스냅샷 만들기 명령과 그 ref */
export function snapCommand(method: PointMethod, path: string, snap: string): { cmd: string; ref: string } {
  must(snap, "snapshot name")
  if (method === "zfs") {
    const ref = `${zfsDs(path)}@${snap}`
    return { cmd: `zfs snapshot ${shellEscape(ref)} 2>&1`, ref }
  }
  if (method === "lvmthin") {
    const { vg, lv } = lvOf(path)
    const ref = `${vg}/snap_${lv}_${snap}`
    // 기본값(활성화 건너뜀)으로 둠 — 쓰지 않는 스냅샷이 노드 부팅 때 켜지지 않게
    return { cmd: `lvcreate -s -n ${shellEscape(`snap_${lv}_${snap}`)} ${shellEscape(`${vg}/${lv}`)} 2>&1`, ref }
  }
  const { pool, image } = rbdOf(path)
  const ref = `${pool}/${image}@${snap}`
  return { cmd: `rbd snap create ${shellEscape(ref)} 2>&1`, ref }
}

/** 스냅샷 지우기 명령 */
export function deleteCommand(method: PointMethod, ref: string): string {
  must(ref, "snapshot")
  if (method === "zfs") return `zfs destroy ${shellEscape(ref)} 2>&1`
  if (method === "lvmthin") return `lvremove -f ${shellEscape(ref)} 2>&1`
  // 테스트 VM 이 이 지점에서 뜬 사본을 쓰고 있으면 unprotect·rm 이 실패 — 다음 정리 때 다시
  return `(rbd snap unprotect ${shellEscape(ref)} 2>/dev/null; true) && rbd snap rm ${shellEscape(ref)} 2>&1`
}

/** 복제본 볼륨을 그 시점으로 되돌리는 명령 (장애 전환 — 볼륨은 매핑돼 있지 않아야 함) */
export function rollbackCommand(method: PointMethod, ref: string, path: string): string {
  must(ref, "snapshot")
  if (method === "zfs") return `zfs rollback -r ${shellEscape(ref)} 2>&1`
  if (method === "lvmthin") {
    const { vg, lv } = lvOf(path)
    // 원본 LV 를 끈 상태에서 합치면 바로 끝남 (스냅샷은 원본에 합쳐져 없어짐)
    return `lvchange -an ${shellEscape(`${vg}/${lv}`)} 2>&1; lvconvert --merge -y ${shellEscape(ref)} 2>&1`
  }
  const { pool, image } = rbdOf(path)
  return `(rbd device unmap ${shellEscape(`${pool}/${image}`)} 2>/dev/null; true) && rbd snap rollback --no-progress ${shellEscape(ref)} 2>&1`
}

/** 그 시점에서 새 볼륨(테스트 VM 사본)을 뜨는 명령 — 복구 지점 스냅샷은 그대로 둠 */
export function cloneFromPointCommand(method: PointMethod, ref: string, path: string, newName: string): string {
  must(ref, "snapshot"); must(newName, "volume name")
  if (method === "zfs") {
    const ds = zfsDs(path)
    const parent = ds.slice(0, ds.lastIndexOf("/"))
    if (!parent) throw new Error(`ZFS dataset without a parent: ${ds}`)
    return `zfs clone ${shellEscape(ref)} ${shellEscape(`${parent}/${newName}`)} && udevadm settle`
  }
  if (method === "lvmthin") {
    lvOf(path)
    // 지점 스냅샷의 thin 스냅샷 — 지점은 그대로, 사본은 '활성화 건너뜀' 없이 (PVE 가 켤 수 있게)
    return `lvcreate -s -kn -n ${shellEscape(newName)} ${shellEscape(ref)} 2>&1`
  }
  const { pool } = rbdOf(path)
  return `(rbd snap protect ${shellEscape(ref)} 2>/dev/null; true) && rbd clone ${shellEscape(ref)} ${shellEscape(`${pool}/${newName}`)} 2>&1`
}

/**
 * 남길 복구 지점 고르기 (새 것이 앞) — 최근 keep 개, 그리고 최근 dailyDays 일은 날마다 가장 늦은 지점 하나
 *  날짜는 Asia/Seoul 기준 (복제 예약과 같은 감각)
 */
export function pointsToKeep(points: RecoveryPoint[], policy: PointPolicy, now: Date = new Date()): { keep: RecoveryPoint[]; drop: RecoveryPoint[] } {
  const sorted = [...points].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const keepIds = new Set(sorted.slice(0, policy.keep).map(p => p.id))
  if (policy.dailyDays) {
    const day = (t: number) => new Date(t + 9 * 3_600_000).toISOString().slice(0, 10)
    const since = now.getTime() - policy.dailyDays * 86_400_000
    const seen = new Set<string>()
    for (const p of sorted) {
      const t = Date.parse(p.at)
      if (t < since) continue
      const d = day(t)
      if (seen.has(d)) continue
      seen.add(d)
      keepIds.add(p.id)
    }
  }
  return { keep: sorted.filter(p => keepIds.has(p.id)), drop: sorted.filter(p => !keepIds.has(p.id)) }
}

type Disk = { volumeId: string }
type Run = (cmd: string, timeoutMs?: number) => Promise<{ success: boolean; output?: string; error?: string }>

const runner = (connectionId: string, nodeIp: SshTarget): Run => (cmd, timeoutMs) => executeSSH(connectionId, nodeIp, cmd, timeoutMs) as any

/** 볼륨마다 경로와 방법 (한 번의 SSH) — 하나라도 지원하지 않으면 null */
export async function pointTargets(run: Run, disks: Disk[]): Promise<Array<{ volumeId: string; path: string; method: PointMethod }> | null> {
  const out: Array<{ volumeId: string; path: string; method: PointMethod }> = []
  for (const d of disks) {
    const p = await run(`pvesm path ${shellEscape(d.volumeId)} 2>&1`)
    const path = (p.output || "").trim().split("\n").pop()?.trim() || ""
    if (!p.success || !path) return null
    let seg = ""
    if (/^\/dev\/[^/]+\/[^/]+$/.test(path) && !path.startsWith("/dev/zvol/")) {
      const s = await run(`lvs --noheadings -o segtype ${shellEscape(path)} 2>/dev/null`)
      seg = (s.output || "").trim()
    }
    const method = methodOfPath(path, seg)
    if (!method) return null
    out.push({ volumeId: d.volumeId, path, method })
  }
  // 한 VM 의 디스크가 서로 다른 방식이면(드묾) 지점의 롤백·사본이 꼬이지 않게 하나로만
  if (new Set(out.map(o => o.method)).size > 1) return null
  return out
}

/** 이 복제본에 복구 지점을 남길 수 있는지 (화면·사전 점검용) */
export async function canKeepPoints(connectionId: string, nodeIp: SshTarget, disks: Disk[]): Promise<boolean> {
  return !!(await pointTargets(runner(connectionId, nodeIp), disks).catch(() => null))
}

/**
 * 복구 지점 하나 남기기 — 디스크 모두 같은 시각에. 하나라도 실패하면 만든 것을 지우고 오류
 *  부르는 쪽이 복제 볼륨 잠금(withReplicaVolumes) 안에서 — 패스가 쓰지 않는 때
 */
export async function takeRecoveryPoint(a: { connectionId: string; nodeIp: SshTarget; disks: Disk[]; at?: Date; quiesced?: boolean; run?: Run }): Promise<RecoveryPoint | null> {
  const run = a.run ?? runner(a.connectionId, a.nodeIp)
  const targets = await pointTargets(run, a.disks)
  if (!targets) return null
  const at = a.at ?? new Date()
  const id = pointId(at)
  // 패스가 쓴 블록을 장치까지 내림
  await run("sync", 120_000).catch(() => null)
  const made: PointDisk[] = []
  try {
    for (const t of targets) {
      const { cmd, ref } = snapCommand(t.method, t.path, id)
      const r = await run(cmd, 120_000)
      if (!r.success) throw new Error(`${t.volumeId}: ${(r.output || r.error || "").trim()}`)
      made.push({ volumeId: t.volumeId, ref })
    }
  } catch (e) {
    for (const d of made) await run(deleteCommand(targets[0].method, d.ref)).catch(() => null)
    throw e
  }
  return { id, at: at.toISOString(), method: targets[0].method, disks: made, ...(a.quiesced !== undefined && { quiesced: a.quiesced }) }
}

/** 복구 지점 지우기 — 지운 것만 true (사본이 쓰고 있는 지점은 남음) */
export async function deleteRecoveryPoint(a: { connectionId: string; nodeIp: SshTarget; point: RecoveryPoint; run?: Run }): Promise<boolean> {
  const run = a.run ?? runner(a.connectionId, a.nodeIp)
  let ok = true
  for (const d of a.point.disks) {
    const r: { success: boolean; output?: string; error?: string } = await run(deleteCommand(a.point.method, d.ref)).catch((e: any) => ({ success: false, output: String(e?.message || e) }))
    // 이미 없는 것은 지운 것으로
    if (!r.success && !/does not exist|not found|No such|Failed to find/i.test(r.output || r.error || "")) ok = false
  }
  return ok
}

/** 정책대로 정리 — 남은 목록을 돌려줌 (지우지 못한 것은 남김) */
export async function prunePoints(a: { connectionId: string; nodeIp: SshTarget; points: RecoveryPoint[]; policy: PointPolicy; now?: Date; run?: Run }): Promise<RecoveryPoint[]> {
  const { keep, drop } = pointsToKeep(a.points, a.policy, a.now)
  const left = [...keep]
  for (const p of drop) {
    if (!(await deleteRecoveryPoint({ connectionId: a.connectionId, nodeIp: a.nodeIp, point: p, run: a.run }))) left.push(p)
  }
  return left.sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
}

/**
 * 장애 전환 — 복제본 볼륨을 그 시점으로 되돌림. 그보다 새 지점은 없어짐 (ZFS -r, 나머지는 지움)
 *  돌려준 값: 남은 복구 지점 (LVM-thin 은 고른 지점도 원본에 합쳐져 없어짐)
 */
export async function rollbackToPoint(a: { connectionId: string; nodeIp: SshTarget; points: RecoveryPoint[]; pointId: string; disks: Disk[]; run?: Run }): Promise<RecoveryPoint[]> {
  const run = a.run ?? runner(a.connectionId, a.nodeIp)
  const point = a.points.find(p => p.id === a.pointId)
  if (!point) throw new Error(`Recovery point ${a.pointId} not found`)
  const newer = a.points.filter(p => Date.parse(p.at) > Date.parse(point.at))
  // ZFS 는 rollback -r 이 새 스냅샷을 지움, 나머지는 먼저 지움 (LVM-thin 합치기·RBD 롤백과 상관없지만 공간과 혼동을 줄임)
  if (point.method !== "zfs") for (const p of newer) await deleteRecoveryPoint({ connectionId: a.connectionId, nodeIp: a.nodeIp, point: p, run })
  for (const d of point.disks) {
    const p = await run(`pvesm path ${shellEscape(d.volumeId)} 2>&1`)
    const path = (p.output || "").trim().split("\n").pop()?.trim() || ""
    if (!p.success || !path) throw new Error(`Replica volume ${d.volumeId} not found: ${(p.output || p.error || "").trim()}`)
    const r = await run(rollbackCommand(point.method, d.ref, path), 6 * 3_600_000)
    if (!r.success) throw new Error(`Rollback of ${d.volumeId} to ${point.id} failed: ${(r.output || r.error || "").trim()}`)
  }
  return a.points.filter(p => Date.parse(p.at) < Date.parse(point.at) || (p.id === point.id && point.method !== "lvmthin"))
}
