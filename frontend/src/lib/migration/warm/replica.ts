// MOAVI: Proxmox 로 복제 — VMware VM 은 그대로 운영하고, Proxmox 에 꺼진 예비본을 주기적으로 맞춰 둠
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
import { getConnectionById } from "@/lib/connections/getConnection"
import { pveFetch } from "@/lib/proxmox/client"
import { executeSSH, shellEscape } from "@/lib/ssh/exec"
import type { SshTarget } from "@/lib/ssh/node-endpoint-core"
import { describeHardwareChanges, isWindowsVm, mapEsxiToPveConfig, withoutVirtioChoices, type PveVmCreateParams } from "../configMapper"
import { diskDriveOptions } from "../target-overrides"
import type { AllocatedVolume } from "../pvesm-alloc"
import { getNodeSshEndpointForMigration } from "../pve-tasks"
import { registerJob, unregisterJob, updateJob, appendLog, appendStep } from "./job-control"
import { attachDisksAndBoot, unmapTargetVolumes } from "./finish"
import { conversionNotAppliedMessage, convertGuestAtCutover } from "./guest-conversion"
import { guestNicsFromNets } from "./guest-network"
import type { WarmMigrationConfig } from "./types"
import { hasReplicaCopy, type ReplicaState } from "./replica-state"

export { hasReplicaCopy, isResumableReplica, type ReplicaDisk, type ReplicaState } from "./replica-state"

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
  if (!job || !NON_TERMINAL.includes(job.status) || !hasReplicaCopy(c) || c.replicaFailover) return false
  // start-job 은 무거운 모듈 묶음 — 쓸 때만
  const { startMigrationJob } = await import("../start-job")
  void startMigrationJob(job as any, tenantId).catch(err => console.error(`[replica] ${jobId}:`, err))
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
    if (!hasReplicaCopy(r.config)) continue
    await prisma.migrationJob.update({ where: { id: r.id }, data: { ownerInstanceId: instanceId } }).catch(() => {})
    // 부팅 직후 몰리지 않게 조금씩 띄워서
    scheduleReplicaResume(r.id, r.tenantId || tenantOf(r), 30_000 + n * 20_000)
    n++
  }
  return n
}

export type FailoverOptions = { networkDown: boolean }

/**
 * 장애 시 Proxmox 에서 켜기 — 원본(VMware)에 한 번도 닿지 않음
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
    await appendLog(jobId, `Failover: starting the Proxmox replica of the last sync (${st.lastSyncAt ?? st.firstCopyAt ?? "?"}) without touching the VMware source${a.options.networkDown ? ", network links down" : ""}`, "warn")

    const pveConn = await getConnectionById(c.targetConnectionId)
    nodeIp = await getNodeSshEndpointForMigration(prisma as any, c.targetConnectionId, c.targetNode, (pveConn as any).baseUrl)
    const vmConfig = st.vmConfig
    const targetVmid = st.targetVmid
    const overrides = { hardware: c.hardware, nics: c.nics, networkMap: c.networkMap, macPolicy: c.macPolicy }
    const buses = st.disks.map(d => d.bus) as any[]
    const pveParams = mapEsxiToPveConfig(vmConfig, targetVmid, c.targetStorage, c.networkBridge, c.vlanTag, c.cpuType, overrides, { buses })

    // 볼륨 → 장치
    for (const d of st.disks) volumes.push(await mapExistingBlockVolume(c.targetConnectionId, nodeIp, d.volumeId))
    const storageTypes = new Map<string, string>()
    for (const s of new Set(st.disks.map(d => d.storage))) {
      const info = await pveFetch<any>(pveConn as any, `/storage/${encodeURIComponent(s)}`).catch(() => null)
      storageTypes.set(s, info?.type || "")
    }

    // 게스트 변환 (원본이 없으니 고정 IP 는 읽지 못함)
    const isWindows = isWindowsVm(vmConfig)
    let bootParams: PveVmCreateParams = pveParams
    let converted = false
    if (c.convertGuest !== false) {
      await updateJob(jobId, "cutover", { currentStep: "guest_conversion", progress: 96 })
      const result = await convertGuestAtCutover({
        jobId, connectionId: c.targetConnectionId, nodeIp,
        name: vmConfig.name, firmware: (vmConfig.firmware === "efi" ? "efi" : "bios"), isWindows, guestOs: vmConfig.guestOS, memoryMB: vmConfig.memoryMB, staticIps: [],
        nics: guestNicsFromNets(pveParams.nets, i => { const slot = vmConfig.nics[i]?.pciSlot; return slot ? [`ens${slot}`] : [] }),
        devices: volumes.map(v => v.devicePath),
        log: (msg, level) => appendLog(jobId, msg, level), isCancelled: () => false,
      } as any)
      if (result.converted) {
        converted = true
        bootParams = mapEsxiToPveConfig(vmConfig, targetVmid, c.targetStorage, c.networkBridge, c.vlanTag, c.cpuType, overrides, { buses, guestConverted: true })
        await appendLog(jobId, `Guest converted${result.os ? ` (${result.os})` : ""}: VirtIO drivers installed`, "success")
      } else {
        const notApplied = conversionNotAppliedMessage(result)
        await appendLog(jobId, notApplied.msg, notApplied.level)
        if (isWindows) {
          const inbox = withoutVirtioChoices(overrides, buses)
          const fallback = mapEsxiToPveConfig(vmConfig, targetVmid, c.targetStorage, c.networkBridge, c.vlanTag, c.cpuType, inbox.overrides, { buses: inbox.buses })
          if (describeHardwareChanges(pveParams, fallback).length > 0) bootParams = fallback
        }
      }
    }
    if (isWindows && !converted) await appendLog(jobId, "Windows guest not converted: set its static IP again from the console after the start", "warn")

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
    await appendLog(jobId, `Failover complete: VM ${targetVmid} runs on ${c.targetNode} from the replica of ${st.lastSyncAt ?? st.firstCopyAt}. The VMware source was not touched.`, "success").catch(() => {})
  } catch (e: any) {
    await unmapTargetVolumes(c.targetConnectionId, nodeIp, volumes).catch(() => {})
    await updateJob(jobId, "failed", { error: `Failover failed: ${e?.message || e}` }).catch(() => {})
    await appendLog(jobId, `Failover failed: ${e?.message || e}. The replica volumes are kept; retry or attach them by hand.`, "error").catch(() => {})
    throw e
  } finally {
    if (!a.inPipeline) unregisterJob(jobId)
  }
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
