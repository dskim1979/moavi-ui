// MOAVI: Proxmox 로 복제 — VMware · XCP-ng VM 은 그대로 운영하고, Proxmox 에 꺼진 예비본을 주기적으로 맞춰 둠
//
//  웜 이관 엔진(warm-pipeline.ts)을 그대로 쓰되 전환하지 않음 (cutoverMode "manual" + replica: true).
//  이관과 다른 점 — 여기 있는 것:
//   - 상태 기록: 패스가 끝날 때마다 Proxmox 쪽 볼륨·디스크별 CBT changeId·VM 구성을 job.config.replicaState 에 남김
//   - 이어서 하기: MOAVI 가 재시작돼도 전체 복사 없이 마지막 changeId 부터 (resumeReplicaJobs, 부팅 때)
//   - 실패해도 버티기: 원본에 닿지 않거나 패스가 실패하면 작업을 끝내지 않고 다음 주기에 다시 (scheduleReplicaResume)
//   - 장애 시 켜기: 원본에 손대지 않고 마지막 복제본을 변환·연결·부팅 (runReplicaFailover) — 원본이 죽어 있어도 됨
//
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

import type { PrismaClient } from "@prisma/client"

import { getTenantPrisma } from "@/lib/tenant"
import { runWithBackgroundTenant } from "@/lib/tenant/background"
import { getConnectionById } from "@/lib/connections/getConnection"
import { pveFetch } from "@/lib/proxmox/client"
import { executeSSH, shellEscape } from "@/lib/ssh/exec"
import type { SshTarget } from "@/lib/ssh/node-endpoint-core"
import { describeHardwareChanges, isWindowsVm, mapEsxiToPveConfig, withoutVirtioChoices, type PveVmCreateParams } from "../configMapper"
import { isWindowsXoVm, mapXoToPveConfig } from "../xcpngConfigMapper"
import { neutralizeXenPvDrivers, unlockLogLine, unlockWindowsVolume, xenPvLogLine } from "../xen-pv-drivers"
import { diskDriveOptions } from "../target-overrides"
import type { AllocatedVolume } from "../pvesm-alloc"
import { getNodeSshEndpointForMigration, waitForPveTask } from "../pve-tasks"
import { registerJob, unregisterJob, updateJob, appendLog, appendStep } from "./job-control"
import { attachDisksAndBoot, unmapTargetVolumes } from "./finish"
import { conversionNotAppliedMessage, convertGuestAtCutover } from "./guest-conversion"
import { guestNicsFromNets } from "./guest-network"
import type { WarmMigrationConfig } from "./types"
import { hasReplicaCopy, isWaitingReplica, replicaHoldsSource, REPLICA_HISTORY_KEEP, type ReplicaRun, type ReplicaState } from "./replica-state"
import { deleteRecoveryPoint, rollbackToPoint } from "./recovery-points"
import { identityCommand, linuxIdentityScript, macOf, parseGuestIdentity, windowsIdentityPs1, type GuestIdentity } from "@/lib/moavi/dr/guest-identity"

export { hasReplicaCopy, isResumableReplica, replicaHoldsSource, type ReplicaDisk, type ReplicaRun, type ReplicaState } from "./replica-state"

/** job.config.replicaState 를 고침 (다른 키는 그대로 — 주기·변환 선택은 라우트가 같은 config 에 씀) */
export async function saveReplicaState(prisma: { migrationJob: any }, jobId: string, patch: Partial<ReplicaState>): Promise<void> {
  const row = await prisma.migrationJob.findUnique({ where: { id: jobId }, select: { config: true } })
  const config = (row?.config && typeof row.config === "object" ? row.config : {}) as Record<string, any>
  const next = { ...config, replicaState: { ...(config.replicaState ?? {}), ...patch } }
  await prisma.migrationJob.update({ where: { id: jobId }, data: { config: next } })
}

const DEVICE_PATH_RE = /^\/dev\/[A-Za-z0-9._/+:-]+$/

/**
 * 이미 있는 Proxmox 볼륨을 다시 블록 장치로 (이어서 하기 · 장애 시 켜기)
 *  pvesm path → Ceph 면 rbd map, LVM 이면 활성화. allocateAndMapBlockVolume 의 '이미 있음' 판
 */
export async function mapExistingBlockVolume(connectionId: string, nodeIp: SshTarget, volumeId: string): Promise<AllocatedVolume> {
  const p = await executeSSH(connectionId, nodeIp, `pvesm path ${shellEscape(volumeId)} 2>&1`)
  let devicePath = (p.output || "").trim().split("\n").pop()?.trim() || ""
  if (!p.success || !devicePath) throw new Error(`Replica volume ${volumeId} not found on the node: ${(p.output || p.error || "").trim()}`)
  let rbdMapped = false
  const krbd = devicePath.match(/^\/dev\/rbd-pve\/[^/]+\/([^/]+)\/([^/]+)$/)
  if (devicePath.startsWith("rbd:")) {
    const spec = devicePath.split(":")[1]
    const m = await executeSSH(connectionId, nodeIp, `rbd map ${shellEscape(spec)} 2>&1`)
    if (!m.success || !m.output?.trim()) throw new Error(`Failed to rbd map ${spec}: ${(m.output || m.error || "").trim()}`)
    devicePath = m.output.trim()
    rbdMapped = true
  } else if (krbd) {
    const spec = `${krbd[1]}/${krbd[2]}`
    const m = await executeSSH(connectionId, nodeIp, `test -b ${shellEscape(devicePath)} || rbd device map ${shellEscape(spec)} 2>&1`)
    if (!m.success) throw new Error(`Failed to rbd device map ${spec}: ${(m.output || m.error || "").trim()}`)
    rbdMapped = true
  } else {
    // LVM(-thin): 노드 재부팅 뒤에는 LV 가 꺼져 있을 수 있음 — 켜 둠 (ZFS zvol 은 항상 있음)
    await executeSSH(connectionId, nodeIp, `test -b ${shellEscape(devicePath)} || lvchange -ay ${shellEscape(devicePath)} 2>&1`).catch(() => null)
  }
  if (!DEVICE_PATH_RE.test(devicePath)) throw new Error(`Invalid device path for ${volumeId}: "${devicePath}"`)
  const ok = await executeSSH(connectionId, nodeIp, `test -b ${shellEscape(devicePath)} && echo ok`)
  if (!ok.success || !ok.output?.includes("ok")) throw new Error(`Replica volume ${volumeId} is not a block device at ${devicePath}`)
  return { volumeId, devicePath, rbdMapped, copied: true }
}

/** 원본에 손대지 않는 실패인지 — 이런 실패는 작업을 끝내지 않고 다음 주기에 다시 */
export function replicaRetryDelayMs(config: WarmMigrationConfig): number {
  const interval = (config.syncIntervalSec ?? 3600) * 1000
  return Math.min(Math.max(interval, 5 * 60_000), 60 * 60_000)
}

// 다시 시도 예약 · 돌고 있는 복제 — 프로세스 공용 (라우트와 파이프라인이 다른 모듈 사본을 쓸 수 있어서 globalThis 에)
//  재시작되면 사라지지만 부팅 때 resumeReplicaJobs 가 이어 받음
const G = globalThis as unknown as { __moaviReplica?: { timers: Map<string, ReturnType<typeof setTimeout>>; running: Set<string> } }
G.__moaviReplica ??= { timers: new Map(), running: new Set() }
const timers = G.__moaviReplica.timers

export function scheduleReplicaResume(jobId: string, tenantId: string, delayMs: number): void {
  const old = timers.get(jobId)
  if (old) clearTimeout(old)
  const t = setTimeout(() => {
    timers.delete(jobId)
    void resumeReplicaJob(jobId, tenantId).catch(err => console.error(`[replica] resume of ${jobId} failed:`, err))
  }, delayMs)
  t.unref?.()
  timers.set(jobId, t)
}

export function cancelScheduledReplicaResume(jobId: string): void {
  const t = timers.get(jobId)
  if (t) clearTimeout(t)
  timers.delete(jobId)
}

export const isReplicaResumeScheduled = (jobId: string) => timers.has(jobId)

const RUNNING = G.__moaviReplica.running
export const isReplicaRunning = (jobId: string) => RUNNING.has(jobId)
export function markReplicaRunning(jobId: string, on: boolean) {
  if (on) RUNNING.add(jobId)
  else RUNNING.delete(jobId)
}

const NON_TERMINAL = ["pending", "planning", "enabling_cbt", "preparing_disks", "full_copy", "delta_sync", "awaiting_cutover"]

/** 복제 작업 하나를 이어서 (아직 끝나지 않았고 돌고 있지 않을 때만) */
export async function resumeReplicaJob(jobId: string, tenantId: string): Promise<boolean> {
  if (RUNNING.has(jobId)) return false
  const prisma = getTenantPrisma(tenantId)
  const job = await prisma.migrationJob.findUnique({ where: { id: jobId } })
  const c = (job?.config ?? {}) as Record<string, any>
  if (!job || !NON_TERMINAL.includes(job.status) || !(hasReplicaCopy(c) || isWaitingReplica(c)) || c.replicaFailover) return false
  // start-job 은 무거운 모듈 묶음 — 쓸 때만
  const { startMigrationJob } = await import("../start-job")
  // 요청 밖(부팅 뒤 이어 받기·다시 시도 예약)에서 시작하므로 테넌트를 백그라운드로 — 없으면 연결을 읽다가
  //  getCurrentTenantId → headers() 가 "called outside a request scope" 로 실패해 패스가 '다시 시도 대기'가 됨 (묶음 이관 스케줄러와 같은 방식)
  void runWithBackgroundTenant(tenantId, () => startMigrationJob(job as any, tenantId)).catch(err => console.error(`[replica] ${jobId}:`, err))
  return true
}

/**
 * 부팅 때 — 이 인스턴스(또는 주인 없음)의 끝나지 않은 복제 작업을 이어서 (orphan-sweep 은 복제를 실패로 만들지 않음)
 *  원본에 바로 닿지 않아도 됨: 실패하면 파이프라인이 다음 주기 다시 시도를 예약
 */
export async function resumeReplicaJobs(prisma: Pick<PrismaClient, "migrationJob">, instanceId: string, tenantOf: (job: any) => string = () => "default"): Promise<number> {
  // MOAVI 는 인스턴스 하나 — 컨테이너를 다시 만들면 인스턴스 id 가 바뀌므로 주인과 상관없이 이어 받고 주인을 지금 것으로
  const rows = await prisma.migrationJob.findMany({
    where: { status: { in: NON_TERMINAL } },
    select: { id: true, config: true, tenantId: true } as any,
  })
  let n = 0
  for (const r of rows as any[]) {
    if (!hasReplicaCopy(r.config) && !isWaitingReplica(r.config)) continue
    await prisma.migrationJob.update({ where: { id: r.id }, data: { ownerInstanceId: instanceId } }).catch(() => {})
    // 부팅 직후 몰리지 않게 조금씩 띄워서
    scheduleReplicaResume(r.id, r.tenantId || tenantOf(r), 30_000 + n * 20_000)
    n++
  }
  return n
}

/**
 * 복제본으로 켤 Proxmox VM 의 구성 — 장애 시 켜기와 사이트 복구의 테스트 VM 이 같이 씀
 *  vmid 만 바꿔 부르면 같은 원본 구성으로 다른 VM (테스트 VM) 을 꾸밀 수 있음
 */
export function replicaVmPlan(c: Record<string, any>, st: ReplicaState, vmid: number) {
  const vmConfig = st.vmConfig
  const xcp = st.engine === "xcpng"
  const overrides = { hardware: c.hardware, nics: c.nics, networkMap: c.networkMap, macPolicy: c.macPolicy }
  const buses = st.disks.map(d => d.bus) as any[]
  // 엔진마다 원본 구성 → Proxmox VM 구성
  const paramsFor = (converted: boolean): PveVmCreateParams => xcp
    ? mapXoToPveConfig(vmConfig, vmid, c.targetStorage, c.networkBridge, c.vlanTag, c.cpuType, { ...(converted && { guestConverted: true }), macPolicy: c.macPolicy })
    : mapEsxiToPveConfig(vmConfig, vmid, c.targetStorage, c.networkBridge, c.vlanTag, c.cpuType, overrides, { buses, ...(converted && { guestConverted: true }) })
  const isWindows = xcp ? isWindowsXoVm(vmConfig) : isWindowsVm(vmConfig)
  /** 게스트 변환에 넘길 NIC (Linux 는 원본 이름을 고정) */
  const guestNics = (nets: Record<string, string>) => guestNicsFromNets(nets, i => {
    if (xcp) {
      const device = [...(vmConfig.networks ?? [])].sort((a: any, b: any) => Number(a.device) - Number(b.device))[i]?.device
      return /^\d+$/.test(device ?? "") ? [`eth${device}`, `enX${device}`] : []
    }
    const slot = vmConfig.nics?.[i]?.pciSlot
    return slot ? [`ens${slot}`] : []
  })
  /** 변환이 안 된 Windows: VirtIO 를 뺀 하드웨어 (VMware 만) */
  const inboxFallback = (): PveVmCreateParams | null => {
    if (!isWindows || xcp) return null
    const inbox = withoutVirtioChoices(overrides, buses)
    const fallback = mapEsxiToPveConfig(vmConfig, vmid, c.targetStorage, c.networkBridge, c.vlanTag, c.cpuType, inbox.overrides, { buses: inbox.buses })
    return describeHardwareChanges(paramsFor(false), fallback).length > 0 ? fallback : null
  }
  return { vmConfig, xcp, overrides, buses, paramsFor, isWindows, guestNics, inboxFallback }
}

export type FailoverOptions = {
  networkDown: boolean
  /** 복구 지점 (없으면 마지막 복제본) — recovery-points.ts */
  pointId?: string | null
  /** 켜기 전에 넣을 IP·호스트 이름 (사이트 복구 그룹의 VM 별 값) */
  identity?: GuestIdentity | null
}

/** job.config.replicaFailover → 옵션 (파이프라인이 읽음) */
export function failoverOptionsOf(v: any): FailoverOptions {
  return {
    networkDown: v?.networkDown !== false,
    ...(typeof v?.pointId === "string" && v.pointId && { pointId: v.pointId }),
    ...(v?.identity && { identity: parseGuestIdentity(v.identity) }),
  }
}

/**
 * 장애 시 Proxmox 에서 켜기 — 원본(VMware · XCP-ng)에 한 번도 닿지 않음
 *  마지막 복제본 볼륨을 다시 장치로 → (선택) 게스트 변환 → 디스크 연결 → (선택) 네트워크 끊은 채로 → 부팅
 *  돌고 있는 복제 파이프라인 안에서 부를 때는 inPipeline (작업 등록·볼륨 매핑을 파이프라인 것으로)
 */
export async function runReplicaFailover(a: {
  jobId: string
  tenantId: string
  options: FailoverOptions
  inPipeline?: boolean
}): Promise<void> {
  const { jobId, tenantId } = a
  const prisma = getTenantPrisma(tenantId)
  if (!a.inPipeline) await registerJob(jobId, prisma)
  const job = await prisma.migrationJob.findUnique({ where: { id: jobId } })
  const c = (job?.config ?? {}) as Record<string, any>
  if (!job || !hasReplicaCopy(c)) throw new Error("This job has no replica copy to start")
  const st = c.replicaState as ReplicaState
  const volumes: AllocatedVolume[] = []
  let nodeIp: SshTarget = ""
  try {
    await updateJob(jobId, "cutover", { currentStep: "failover", progress: 95, error: null })
    await appendStep(jobId, "cutover", "Failover (Proxmox replica)")
    await appendLog(jobId, `Failover: starting the Proxmox replica of the last sync (${st.lastSyncAt ?? st.firstCopyAt ?? "?"}) without touching the source hypervisor${a.options.networkDown ? ", network links down" : ""}`, "warn")

    const pveConn = await getConnectionById(c.targetConnectionId)
    nodeIp = await getNodeSshEndpointForMigration(prisma as any, c.targetConnectionId, c.targetNode, (pveConn as any).baseUrl)
    const targetVmid = st.targetVmid
    const { vmConfig, xcp, overrides, buses, paramsFor } = replicaVmPlan(c, st, targetVmid)
    const pveParams = paramsFor(false)

    // 고른 복구 지점으로 되돌림 (볼륨이 매핑되기 전에) — 그보다 새 지점은 없어짐
    if (a.options.pointId) {
      const point = (st.points ?? []).find(p => p.id === a.options.pointId)
      if (!point) throw new Error(`Recovery point ${a.options.pointId} not found`)
      await appendLog(jobId, `Rolling the replica back to the recovery point of ${point.at}${point.method === "rbd" ? " (Ceph rewrites the whole image, this can take a while)" : ""}`, "info")
      const left = await rollbackToPoint({ connectionId: c.targetConnectionId, nodeIp, points: st.points ?? [], pointId: point.id, disks: st.disks })
      await saveReplicaState(prisma, jobId, { points: left })
      await appendLog(jobId, `Replica rolled back to ${point.at}`, "success")
    }

    // 볼륨 → 장치
    for (const d of st.disks) volumes.push(await mapExistingBlockVolume(c.targetConnectionId, nodeIp, d.volumeId))
    const storageTypes = new Map<string, string>()
    for (const s of new Set(st.disks.map(d => d.storage))) {
      const info = await pveFetch<any>(pveConn as any, `/storage/${encodeURIComponent(s)}`).catch(() => null)
      storageTypes.set(s, info?.type || "")
    }

    // 게스트 변환 (원본이 없으니 고정 IP 는 읽지 못함)
    const isWindows = xcp ? isWindowsXoVm(vmConfig) : isWindowsVm(vmConfig)
    void overrides; void buses
    let bootParams: PveVmCreateParams = pveParams
    let converted = false
    // MOAVI: 켜진 Windows 에서 복제한 디스크는 NTFS 가 '정상 종료 안 됨' — 전환하는 이 디스크가 이제 운영 디스크이므로 풀고 변환
    if (c.convertGuest !== false && isWindows && volumes[0]) {
      const line = unlockLogLine(await unlockWindowsVolume({ connectionId: c.targetConnectionId, nodeIp, disk: volumes[0].devicePath, format: "raw" }))
      if (line) await appendLog(jobId, line.msg, line.level)
    }
    if (c.convertGuest !== false) {
      await updateJob(jobId, "cutover", { currentStep: "guest_conversion", progress: 96 })
      const result = await convertGuestAtCutover({
        jobId, connectionId: c.targetConnectionId, nodeIp,
        name: vmConfig.name, firmware: (vmConfig.firmware === "efi" || vmConfig.firmware === "uefi" ? "efi" : "bios"), isWindows, guestOs: vmConfig.guestOS, memoryMB: vmConfig.memoryMB, staticIps: [],
        nics: guestNicsFromNets(pveParams.nets, i => {
          if (xcp) {
            const device = [...(vmConfig.networks ?? [])].sort((a: any, b: any) => Number(a.device) - Number(b.device))[i]?.device
            return /^\d+$/.test(device ?? "") ? [`eth${device}`, `enX${device}`] : []
          }
          const slot = vmConfig.nics?.[i]?.pciSlot
          return slot ? [`ens${slot}`] : []
        }),
        devices: volumes.map(v => v.devicePath),
        log: (msg, level) => appendLog(jobId, msg, level), isCancelled: () => false,
      } as any)
      if (result.converted) {
        converted = true
        bootParams = paramsFor(true)
        await appendLog(jobId, `Guest converted${result.os ? ` (${result.os})` : ""}: VirtIO drivers installed`, "success")
      } else {
        const notApplied = conversionNotAppliedMessage(result)
        await appendLog(jobId, notApplied.msg, notApplied.level)
        if (isWindows && !xcp) {
          const inbox = withoutVirtioChoices(overrides, buses)
          const fallback = mapEsxiToPveConfig(vmConfig, targetVmid, c.targetStorage, c.networkBridge, c.vlanTag, c.cpuType, inbox.overrides, { buses: inbox.buses })
          if (describeHardwareChanges(pveParams, fallback).length > 0) bootParams = fallback
        }
      }
    }
    if (isWindows && !converted) await appendLog(jobId, "Windows guest not converted: set its static IP again from the console after the start", "warn")
    // XCP-ng 의 Windows 는 Xen PV 드라이버가 Xen 밖에서 멈추게 함 — 첫 부팅 전에 끔 (xen-pv-drivers.ts)
    if (xcp && isWindows && volumes[0]) {
      const pv = await neutralizeXenPvDrivers({ connectionId: c.targetConnectionId, nodeIp, disk: volumes[0].devicePath, format: "raw" })
      const line = xenPvLogLine(pv)
      await appendLog(jobId, line.msg, line.level)
    }

    // 사이트 복구 그룹의 IP·호스트 이름 — 켜기 전에 디스크에 넣음 (변환한 Linux·Windows)
    const idn = a.options.identity
    if (idn && (idn.hostname || idn.nics?.length) && volumes.length) {
      const keys = Object.keys(bootParams.nets).sort((x, y) => Number(x.slice(3)) - Number(y.slice(3)))
      const macs: string[] = []
      for (const k of keys) macs[Number(k.slice(3))] = macOf(bootParams.nets[k]) ?? ""
      const script = isWindows ? windowsIdentityPs1(idn, macs) : linuxIdentityScript(idn, macs)
      const r = await executeSSH(c.targetConnectionId, nodeIp, identityCommand({ devices: volumes.map(v => v.devicePath), windows: isWindows, script, workDir: `/tmp/moavi-fo-${jobId.slice(0, 8)}` }), 15 * 60_000)
      const what = [idn.hostname && `host name ${idn.hostname}`, ...(idn.nics ?? []).map(n => `NIC ${n.index}: ${n.address}/${n.prefix}`)].filter(Boolean).join(", ")
      await appendLog(jobId, r.success ? `Recovery site address set: ${what}` : `Recovery site address not set (${(r.output || r.error || "").trim().slice(-300)}); set it from the console after the start`, r.success ? "success" : "warn")
    }

    // 네트워크 끊은 채로 (원본이 아직 살아 있으면 같은 IP 두 대 — 확인 뒤 Proxmox 화면에서 연결)
    const nets: Record<string, string> = {}
    for (const [k, v] of Object.entries(bootParams.nets)) nets[k] = a.options.networkDown && !/link_down=/.test(v) ? `${v},link_down=1` : v

    await unmapTargetVolumes(c.targetConnectionId, nodeIp, volumes)
    await attachDisksAndBoot({
      jobId, pveConn, node: c.targetNode, vmid: targetVmid, diskCount: st.disks.length,
      diskSlots: bootParams.diskSlots, bootDiskSlot: bootParams.bootDiskSlot, allocatedVolumes: volumes,
      startAfterMigration: true, convertDisksToQcow2: false, targetStorage: c.targetStorage, nets,
      driveOpts: (i, slot) => diskDriveOptions({ slot, storageType: storageTypes.get(st.disks[i].storage), scsihw: bootParams.scsihw, profile: c.diskOptions, disk: st.disks[i].options }),
    })
    await updateJob(jobId, "completed", { currentStep: "failover", progress: 100 })
    await recordReplicaRun(prisma, jobId, { at: new Date().toISOString(), kind: "failover", ok: true }).catch(() => {})
    await appendLog(jobId, `Failover complete: VM ${targetVmid} runs on ${c.targetNode} from the replica of ${st.lastSyncAt ?? st.firstCopyAt}. The source hypervisor was not touched.`, "success").catch(() => {})
  } catch (e: any) {
    await unmapTargetVolumes(c.targetConnectionId, nodeIp, volumes).catch(() => {})
    await updateJob(jobId, "failed", { error: `Failover failed: ${e?.message || e}` }).catch(() => {})
    await recordReplicaRun(prisma, jobId, { at: new Date().toISOString(), kind: "failover", ok: false, error: String(e?.message || e) }).catch(() => {})
    await appendLog(jobId, `Failover failed: ${e?.message || e}. The replica volumes are kept; retry or attach them by hand.`, "error").catch(() => {})
    throw e
  } finally {
    if (!a.inPipeline) unregisterJob(jobId)
  }
}

/** 장애 전환한(또는 다시 보호가 실패한) VMware 복제를 다시 보호할 수 있는 상태인지 — 안 되면 까닭 (영문, 화면이 그대로 보여 줌) */
export function reprotectBlocker(job: { status: string; config: unknown } | null | undefined): string | null {
  const c = (job?.config ?? {}) as Record<string, any>
  if (!job || c.replica !== true) return "Replica not found"
  // 장애 전환했거나, 다시 보호의 첫 복사가 실패해 예비본이 없는 것만 — 다시 보호 뒤 '이관으로 전환'한 VM 은 아님
  const retry = !!c.replicaReprotect && job.status === "failed" && !hasReplicaCopy(c)
  if (!c.replicaFailover && !retry) return "Only a replica that was failed over can be protected again"
  if (c.replicaState?.engine === "xcpng") return "Protecting again is for VMware sources only"
  if (!["completed", "failed"].includes(job.status)) return `The replica is ${job.status}; wait until it ends`
  return null
}

/** Proxmox VM 구성에 붙은 디스크 볼륨 (scsi0 · virtio1 … 의 첫 값, cdrom 제외) */
function attachedVolumes(config: Record<string, any>): string[] {
  return Object.entries(config ?? {})
    .filter(([k, v]) => /^(scsi|virtio|sata|ide|efidisk|tpmstate)\d+$/.test(k) && typeof v === "string" && !/media=cdrom/.test(v))
    .map(([, v]) => String(v).split(",")[0])
}

/**
 * VMware 기준으로 다시 보호 — 장애 전환 뒤 VMware 원본이 살아났을 때
 *  DR 에서 켠 Proxmox VM 을 끄고 디스크째 지운 뒤(DR 에서 바뀐 내용은 버림), 같은 VM 번호로 VMware 에서 처음부터 다시 복제
 *  원본 쪽은 건드리지 않음 (다시 복제가 CBT 를 다시 켬). 원본이 있는지는 부르는 쪽(라우트)이 먼저 확인
 *  지우기 전에 그 VMID 가 아직 이 복제의 VM 인지(우리 볼륨이 붙어 있거나 디스크가 없는 껍데기) 확인 — 아니면 아무것도 지우지 않음
 */
const REPROTECTING = ((globalThis as any).__moaviReprotecting ??= new Set<string>()) as Set<string>
/** 다시 보호가 DR VM 을 지우는 중 (두 번 눌러 둘이 돌지 않게) */
export const isReprotecting = (jobId: string) => REPROTECTING.has(jobId)

export async function reprotectReplicaFromSource(jobId: string, tenantId: string, by: string | null = null): Promise<void> {
  if (REPROTECTING.has(jobId)) throw new Error("Protecting again is already running for this replica")
  REPROTECTING.add(jobId)
  try {
    await reprotectOnce(jobId, tenantId, by)
  } finally {
    REPROTECTING.delete(jobId)
  }
}

async function reprotectOnce(jobId: string, tenantId: string, by: string | null): Promise<void> {
  const prisma = getTenantPrisma(tenantId)
  const job = await prisma.migrationJob.findUnique({ where: { id: jobId } })
  const blocked = reprotectBlocker(job as any)
  if (blocked) throw new Error(blocked)
  const c = (job!.config ?? {}) as Record<string, any>
  const st = (c.replicaState ?? {}) as Partial<ReplicaState>
  const vmid = Number(job!.targetVmid ?? st.targetVmid) || null
  const ours = new Set((st.disks ?? []).map(d => d.volumeId).filter(Boolean))
  await registerJob(jobId, prisma)
  try {
    await appendLog(jobId, `Protect again from VMware: stopping and removing the DR VM ${vmid ?? "?"} (changes made at DR are discarded), then copying the VMware VM again from the start`, "warn")
    if (vmid && !c.replicaTargetDeleted) {
      const pveConn = await getConnectionById(c.targetConnectionId)
      const vm = `/nodes/${encodeURIComponent(c.targetNode)}/qemu/${vmid}`
      let config: any = null
      try {
        config = await pveFetch<any>(pveConn as any, `${vm}/config`)
      } catch (e: any) {
        const msg = String(e?.message || e)
        if (!/does not exist|not found|\b404\b|\b500\b/i.test(msg)) throw new Error(`The DR VM ${vmid} was not reached: ${msg}`)
      }
      if (config) {
        const vols = attachedVolumes(config)
        if (vols.length && !vols.some(v => ours.has(v))) throw new Error(`VM ${vmid} on ${c.targetNode} has no disk of this replica any more; nothing was removed. Check the VM in Proxmox.`)
        const cur = await pveFetch<any>(pveConn as any, `${vm}/status/current`).catch(() => null)
        if (cur?.status && cur.status !== "stopped") {
          const t = await pveFetch<string>(pveConn as any, `${vm}/status/stop`, { method: "POST" } as any)
          if (t) await waitForPveTask(pveConn as any, c.targetNode, String(t))
          await appendLog(jobId, `DR VM ${vmid} stopped`, "info")
        }
        const nodeIp = await getNodeSshEndpointForMigration(prisma as any, c.targetConnectionId, c.targetNode, (pveConn as any).baseUrl)
        // 복구 지점 먼저 (LVM-thin 스냅샷은 원본 LV 를 지워도 남을 수 있음)
        for (const p of st.points ?? []) await deleteRecoveryPoint({ connectionId: c.targetConnectionId, nodeIp, point: p }).catch(() => false)
        const t = await pveFetch<string>(pveConn as any, `${vm}?purge=1&destroy-unreferenced-disks=1`, { method: "DELETE" } as any)
        if (t) await waitForPveTask(pveConn as any, c.targetNode, String(t))
        await appendLog(jobId, `DR VM ${vmid} removed from ${c.targetNode} with its disks`, "info")
        // 붙지 않은 채 남은 복제 볼륨 (장애 전환이 디스크를 붙이기 전에 멈춘 경우)
        for (const v of ours) {
          if (vols.includes(v)) continue
          const r = await executeSSH(c.targetConnectionId, nodeIp, `pvesm free ${shellEscape(v)} 2>&1`).catch(() => null)
          if (r && !r.success && !/does not exist|no such|not found/i.test(r.output || r.error || "")) await appendLog(jobId, `Replica volume ${v} not removed: ${(r.output || r.error || "").trim()}`, "warn")
        }
      }
    }
    // 새 복제로 되돌림 — 기록(history)은 남기고 디스크·복구 지점·장애 전환 표시는 지움, VM 번호는 그대로
    const { replicaFailover: _f, replicaTargetDeleted: _d, replicaSyncNowAt: _s, ...rest } = c
    const history = [{ at: new Date().toISOString(), kind: "reprotect", ok: true } as ReplicaRun, ...(st.history ?? [])].slice(0, REPLICA_HISTORY_KEEP)
    const config = {
      ...rest, ...(vmid && { targetVmid: vmid }),
      replicaState: { history },
      replicaReprotect: { at: new Date().toISOString(), by, ...(c.replicaFailover?.at && { failoverAt: c.replicaFailover.at }) },
    }
    await prisma.migrationJob.update({
      where: { id: jobId },
      data: { status: "pending", currentStep: "pending", progress: 0, error: null, completedAt: null, bytesTransferred: BigInt(0), transferSpeed: null, config } as any,
    })
    await appendLog(jobId, "Protect again from VMware: the full copy starts now; the replica is protected again when it ends", "success")
  } catch (e: any) {
    await appendLog(jobId, `Protect again failed: ${e?.message || e}`, "error").catch(() => {})
    await recordReplicaRun(prisma, jobId, { at: new Date().toISOString(), kind: "reprotect", ok: false, error: String(e?.message || e) }).catch(() => {})
    throw e
  } finally {
    unregisterJob(jobId)
  }
  const fresh = await prisma.migrationJob.findUnique({ where: { id: jobId } })
  const { startMigrationJob } = await import("../start-job")
  void runWithBackgroundTenant(tenantId, () => startMigrationJob(fresh as any, tenantId)).catch(err => console.error(`[replica] reprotect ${jobId}:`, err))
}

/**
 * 돌고 있지 않은 복제를 끝낼 때 Proxmox 쪽 예비본을 지움 (돌고 있으면 파이프라인의 취소 정리가 함)
 *  VM 구성에 디스크가 붙어 있지 않으므로 볼륨을 하나씩 pvesm free → 빈 VM 껍데기 삭제
 */
export async function removeReplicaTarget(jobId: string, tenantId: string): Promise<void> {
  const prisma = getTenantPrisma(tenantId)
  await registerJob(jobId, prisma)
  try {
    const job = await prisma.migrationJob.findUnique({ where: { id: jobId } })
    const c = (job?.config ?? {}) as Record<string, any>
    if (!hasReplicaCopy(c)) return
    const st = c.replicaState as ReplicaState
    const pveConn = await getConnectionById(c.targetConnectionId)
    const nodeIp = await getNodeSshEndpointForMigration(prisma as any, c.targetConnectionId, c.targetNode, (pveConn as any).baseUrl)
    // 복구 지점 먼저 (LVM-thin 스냅샷은 원본 LV 를 지워도 남을 수 있음)
    for (const p of st.points ?? []) await deleteRecoveryPoint({ connectionId: c.targetConnectionId, nodeIp, point: p }).catch(() => false)
    for (const d of st.disks) {
      const r = await executeSSH(c.targetConnectionId, nodeIp, `pvesm free ${shellEscape(d.volumeId)} 2>&1`).catch(() => null)
      await appendLog(jobId, r?.success ? `Replica volume ${d.volumeId} removed` : `Replica volume ${d.volumeId} not removed: ${(r?.output || r?.error || "").trim()}`, r?.success ? "info" : "warn").catch(() => {})
    }
    try {
      await pveFetch<any>(pveConn as any, `/nodes/${encodeURIComponent(c.targetNode)}/qemu/${st.targetVmid}?purge=1&destroy-unreferenced-disks=1`, { method: "DELETE" } as any)
      await appendLog(jobId, `Replica VM ${st.targetVmid} removed from ${c.targetNode}`, "info").catch(() => {})
    } catch (e: any) {
      await appendLog(jobId, `Replica VM ${st.targetVmid} not removed: ${e?.message || e}`, "warn").catch(() => {})
    }
  } finally {
    unregisterJob(jobId)
  }
}

/**
 * 복제 한 번의 결과를 남김 — 복제 기록(history) · 감사 기록 · (실패·회복 때) 메일
 *  이벤트 화면과 알림 화면은 history·lastError 를 읽어 보여 줌 (api/v1/events, 알림의 복제 행)
 *  어느 것도 복제를 멈추게 하지 않음
 */
export async function recordReplicaRun(prisma: { migrationJob: any }, jobId: string, run: ReplicaRun): Promise<void> {
  let job: any = null
  let wasFailing = false
  try {
    job = await prisma.migrationJob.findUnique({ where: { id: jobId } })
    const config = (job?.config && typeof job.config === "object" ? job.config : {}) as Record<string, any>
    const st = (config.replicaState ?? {}) as ReplicaState
    const history = [run, ...(Array.isArray(st.history) ? st.history : [])].slice(0, REPLICA_HISTORY_KEEP)
    wasFailing = !!(st.history?.[0] && st.history[0].ok === false)
    await prisma.migrationJob.update({ where: { id: jobId }, data: { config: { ...config, replicaState: { ...st, history } } } })
  } catch (e) {
    console.error("[replica] history not saved:", e)
  }
  // MOAVI: 회차 기록 — 사이트 복구 현황의 복제 대역폭 그래프 (Proxmox 사이트 복구의 작업 기록과 같은 구조)
  try {
    const { addReplicaRun } = await import("@/lib/moavi/dr/runs")
    await addReplicaRun(job?.tenantId || "default", jobId, run)
  } catch (e) {
    console.error("[replica] run not recorded:", e)
  }
  const name = job?.sourceVmName || job?.sourceVmId || jobId
  try {
    const { auditResource } = await import("@/lib/audit")
    await auditResource(run.kind === "failover" || run.kind === "reprotect" ? "start" : "backup", "replication", "replica", jobId, name,
      { kind: run.kind, bytes: run.bytes, durationSec: run.durationSec, target: job ? `${(job.config as any)?.targetNode} · VM ${job.targetVmid ?? ""}` : undefined },
      run.ok ? "success" : "failure", run.error)
  } catch (e) {
    console.error("[replica] audit not written:", e)
  }
  // 메일: 실패하면 (연속 실패는 처음 한 번만), 다시 정상이 되면 한 번
  if (!run.ok && !wasFailing) await replicaMail(job, name, run, "failed")
  else if (run.ok && wasFailing && run.kind !== "failover") await replicaMail(job, name, run, "recovered")
  else if (run.kind === "failover") await replicaMail(job, name, run, run.ok ? "failover" : "failed")
}

async function replicaMail(job: any, name: string, run: ReplicaRun, what: "failed" | "recovered" | "failover") {
  try {
    const { getMonitorConfig, mailSettingsFor } = await import("@/lib/moavi/bmc/monitor")
    const { sendMail } = await import("@/lib/moavi/mail/smtp")
    const mail = await mailSettingsFor(await getMonitorConfig())
    if (!mail.available || !mail.enabled || !mail.smtp || !mail.recipients.length) return
    const c = (job?.config ?? {}) as Record<string, any>
    const when = new Date(run.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })
    const title = what === "failed" ? "복제 실패" : what === "recovered" ? "복제 정상화" : "장애 시 Proxmox 에서 켬"
    const lead = what === "failed" ? `원본 VM 의 Proxmox 복제가 실패했습니다. Proxmox 쪽 예비본은 마지막으로 성공한 복제 상태 그대로이고, 다음 예약 때 다시 시도합니다.${run.error ? `\n원인: ${run.error}` : ""}`
      : what === "recovered" ? "실패하던 Proxmox 복제가 다시 정상으로 끝났습니다."
      : "원본 VM 의 Proxmox 예비본을 켰습니다 (장애 시 켜기). 원본 하이퍼바이저에는 손대지 않았습니다."
    const rows: Array<[string, string]> = [["VM", name], ["대상", `${c.targetNode ?? ""} · VM ${job?.targetVmid ?? c.replicaState?.targetVmid ?? ""}`], ["시각", when]]
    if (run.bytes != null) rows.push(["복사량", `${(run.bytes / 1073741824).toFixed(2)} GB`])
    const subject = `[MOAVI] ${title} — ${name}`
    const text = `${lead}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nMOAVI 인벤토리 > 그 하이퍼바이저 > 그 VM > Proxmox 복제 탭에서 확인하세요.`
    const html = `<p>${lead.replace(/\n/g, "<br>")}</p><table border="1" cellpadding="4" cellspacing="0">${rows.map(([k, v]) => `<tr><th align="left">${k}</th><td>${v}</td></tr>`).join("")}</table><p>MOAVI 인벤토리 &gt; 그 하이퍼바이저 &gt; 그 VM &gt; Proxmox 복제 탭에서 확인하세요.</p>`
    await sendMail(mail.smtp, mail.recipients, subject, html, text)
  } catch (e: any) {
    console.error("[replica] mail failed:", String(e?.message || e))
  }
}

/**
 * Proxmox 쪽 예비본 VM 이 지워진 복제를 끝냄 (MOAVI 에서 지웠든 Proxmox 화면에서 지웠든)
 *  지워진 예비본으로는 장애 시 켜기도 다음 복제도 할 수 없으므로 '다시 시도 대기' 로 남겨 두지 않음
 *  볼륨은 건드리지 않음 (VM 번호가 이미 다른 VM 에 쓰였을 수 있음). XCP-ng 는 원본 풀의 기준 스냅샷·CBT 정리
 *  사이트 복구의 테스트 VM 이 지워진 것이면 그 기록도 '지워짐' 으로
 */
export async function endReplicasOfDeletedTarget(a: { tenantId: string; connectionId: string; vmid: number; how: "moavi" | "proxmox" }): Promise<string[]> {
  const prisma = getTenantPrisma(a.tenantId)
  const rows = await prisma.migrationJob.findMany({ where: { status: { in: [...NON_TERMINAL, "completed"] } } })
  const ended: string[] = []
  for (const j of rows as any[]) {
    const c = (j.config ?? {}) as Record<string, any>
    if (c.replica !== true || c.replicaTargetDeleted || c.targetConnectionId !== a.connectionId) continue
    const vmid = Number(j.targetVmid ?? c.replicaState?.targetVmid)
    if (vmid !== a.vmid) continue
    // 장애 시 켜기로 이미 Proxmox 에서 돌던 VM 을 지운 것 — 작업은 그대로(기록) 두고 '지워짐' 만 표시해 VM 의 복제 탭에서 사라지게
    if (j.status === "completed" || c.replicaFailover) {
      if (j.status !== "completed" && j.status !== "failed") continue // 켜는 중이면 건드리지 않음
      await prisma.migrationJob.update({ where: { id: j.id }, data: { config: { ...c, replicaTargetDeleted: { at: new Date().toISOString(), how: a.how } } } }).catch(() => {})
      await appendLog(j.id, `The Proxmox VM ${vmid} started from this replica was deleted${a.how === "moavi" ? " in MOAVI" : " in Proxmox"}`, "info").catch(() => {})
      ended.push(j.id)
      continue
    }
    const { cancelWarmMigrationJob } = await import("./job-control")
    cancelWarmMigrationJob(j.id)
    cancelScheduledReplicaResume(j.id)
    const msg = a.how === "moavi" ? `The Proxmox replica VM ${vmid} was deleted in MOAVI; the replica ended` : `The Proxmox replica VM ${vmid} no longer exists (deleted in Proxmox); the replica ended`
    await prisma.migrationJob.update({ where: { id: j.id }, data: { status: "cancelled", currentStep: "cancelled", completedAt: new Date(), config: { ...c, replicaTargetDeleted: { at: new Date().toISOString(), how: a.how } } } }).catch(() => {})
    await appendLog(j.id, msg, "warn").catch(() => {})
    try {
      const { auditResource } = await import("@/lib/audit")
      await auditResource("delete", "replication", "replica", j.id, j.sourceVmName || j.sourceVmId, { what: "replica VM deleted", vmid, how: a.how }, "success")
    } catch { /* 감사 기록이 없어도 끝냄 */ }
    void releaseReplicaSource(j.id, a.tenantId).catch(() => {})
    ended.push(j.id)
  }
  // 사이트 복구 테스트 VM 이 지워진 것
  try {
    const { prisma: base } = await import("@/lib/db/prisma")
    await (base as any).$executeRawUnsafe(`UPDATE moavi_dr_tests SET state = 'removed', phase = NULL, error = $3 WHERE connection_id = $1 AND vmid = $2 AND state IN ('ready', 'failed')`,
      a.connectionId, a.vmid, a.how === "moavi" ? "Deleted in MOAVI" : "Deleted in Proxmox")
  } catch { /* 표가 아직 없으면 할 일 없음 */ }
  return ended
}

// 예비본 VM 이 있는지 주기적으로 (Proxmox 화면에서 지운 것) — 연결마다 한 번 /cluster/resources, 두 번 잇달아 없을 때만 끝냄
const MISSING = ((globalThis as any).__moaviReplicaMissing ??= new Map<string, number>()) as Map<string, number>
export async function sweepDeletedReplicaTargets(tenantOf: (job: any) => string = j => j.tenantId || "default"): Promise<number> {
  const { prisma } = await import("@/lib/db/prisma")
  const rows = await (prisma as any).migrationJob.findMany({
    where: { OR: [{ status: { in: NON_TERMINAL } }, { status: "completed", completedAt: { gte: new Date(Date.now() - 180 * 86_400_000) } }] },
    select: { id: true, status: true, config: true, targetVmid: true, tenantId: true },
  })
  const byConn = new Map<string, any[]>()
  for (const j of rows as any[]) {
    const c = (j.config ?? {}) as Record<string, any>
    if (c.replica !== true || c.replicaTargetDeleted || !hasReplicaCopy(c)) continue
    // 켜는 중인 장애 전환은 빼고, 끝난 장애 전환(Proxmox 에서 돌던 VM)은 봄
    if (c.replicaFailover && j.status !== "completed") continue
    const list = byConn.get(c.targetConnectionId) ?? []
    list.push(j)
    byConn.set(c.targetConnectionId, list)
  }
  let n = 0
  for (const [connId, jobs] of byConn) {
    let vmids: Set<number>
    try {
      // 요청 밖(예약 작업)에서 부르므로 테넌트를 백그라운드로
      const res = await runWithBackgroundTenant(tenantOf(jobs[0]), async () => pveFetch<any[]>(await getConnectionById(connId) as any, "/cluster/resources?type=vm"))
      if (!Array.isArray(res)) continue
      vmids = new Set(res.map(r => Number(r.vmid)))
    } catch {
      continue // 대상에 닿지 않으면 판단하지 않음
    }
    for (const j of jobs) {
      const vmid = Number(j.targetVmid ?? (j.config as any)?.replicaState?.targetVmid)
      if (!vmid || vmids.has(vmid)) { MISSING.delete(j.id); continue }
      const misses = (MISSING.get(j.id) ?? 0) + 1
      MISSING.set(j.id, misses)
      if (misses < 2) continue
      MISSING.delete(j.id)
      n += (await endReplicasOfDeletedTarget({ tenantId: tenantOf(j), connectionId: connId, vmid, how: "proxmox" })).length
    }
  }
  return n
}

/**
 * 돌고 있지 않은 XCP-ng 복제를 끝낼 때 원본 풀에 남긴 기준 스냅샷을 지우고, 우리가 켠 CBT 를 끔 (최선을 다해, 실패는 기록만)
 *  VMware 복제는 패스 사이에 스냅샷을 남기지 않으므로 할 일 없음
 */
/** 원본 풀의 기준 스냅샷·CBT 정리 — 다 풀었으면 true (상태에서도 지워 다시 묻지 않음) */
export async function releaseReplicaSource(jobId: string, tenantId: string): Promise<boolean> {
  const prisma = getTenantPrisma(tenantId)
  const job = await prisma.migrationJob.findUnique({ where: { id: jobId } })
  const c = (job?.config ?? {}) as Record<string, any>
  const st = c.replicaState as ReplicaState | undefined
  if (!job || !st || !replicaHoldsSource(c)) return true
  await registerJob(jobId, prisma)
  try {
    const conn = await prisma.connection.findUnique({ where: { id: c.sourceConnectionId }, select: { baseUrl: true, apiTokenEnc: true, insecureTLS: true } })
    if (!conn) return false
    const { xapiLogin, xapiLogout, xapiDestroySnapshot, xapiDisableCbt } = await import("@/lib/xcpng/xapi-client")
    const { splitCreds } = await import("@/lib/xcpng/source")
    const { decryptSecret } = await import("@/lib/crypto/secret")
    const { user, password } = splitCreds(decryptSecret(conn.apiTokenEnc), "root")
    const session = await xapiLogin(conn.baseUrl, user, password, conn.insecureTLS)
    let snapshotGone = !st.baselineSnapshotRef
    try {
      if (st.baselineSnapshotRef) {
        snapshotGone = await xapiDestroySnapshot(session, st.baselineSnapshotRef)
          .then(() => appendLog(jobId, "Replica ended: its baseline snapshot was removed from the source pool", "info")).then(() => true)
          .catch((e: any) => appendLog(jobId, `Replica ended, but its baseline snapshot ${st.baselineSnapshotRef} was not removed (${e?.message || e}); delete it on the pool`, "warn").then(() => false))
      }
      for (const ref of st.cbtEnabledRefs ?? []) await xapiDisableCbt(session, ref).catch(() => {})
    } finally {
      await xapiLogout(session).catch(() => {})
    }
    if (snapshotGone) {
      const fresh = await prisma.migrationJob.findUnique({ where: { id: jobId } })
      const fc = (fresh?.config ?? {}) as Record<string, any>
      if (fc.replicaState) await prisma.migrationJob.update({ where: { id: jobId }, data: { config: { ...fc, replicaState: { ...fc.replicaState, baselineSnapshotRef: undefined, cbtEnabledRefs: [] } } } })
    }
    return snapshotGone
  } catch (e: any) {
    await appendLog(jobId, `Replica ended, but the source pool was not reached to remove its baseline snapshot (${e?.message || e})`, "warn").catch(() => {})
    return false
  } finally {
    unregisterJob(jobId)
  }
}
