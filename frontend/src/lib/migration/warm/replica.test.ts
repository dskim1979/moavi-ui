// MOAVI: Proxmox 로 복제 — 재시작 때 실패로 만들지 않기 · 상태 기록 · 볼륨을 다시 장치로 · 이어서 하기 예약
// 이 파일은 MOAVI 가 더한 것.

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { prismaTest, truncate } from "@/__tests__/setup/prisma-test"

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }))
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }))
const ssh = vi.hoisted(() => ({ executeSSH: vi.fn() }))
vi.mock("@/lib/ssh/exec", () => ({ executeSSH: ssh.executeSSH, shellEscape: (s: string) => `'${s}'` }))
// 이어 받은 복제가 어느 테넌트로 시작됐나 (요청 밖이라 백그라운드 테넌트가 있어야 headers() 를 부르지 않음)
const started = vi.hoisted(() => ({ tenants: [] as Array<string | undefined> }))
vi.mock("../start-job", async () => {
  const { backgroundTenantId } = await import("@/lib/tenant/background")
  return { startMigrationJob: vi.fn(async () => { started.tenants.push(backgroundTenantId()) }) }
})

const pve = vi.hoisted(() => ({ resources: [] as any[] | Error }))
vi.mock("@/lib/connections/getConnection", () => ({ getConnectionById: vi.fn(async (id: string) => ({ id, baseUrl: "https://pve:8006" })) }))
vi.mock("@/lib/proxmox/client", () => ({ pveFetch: vi.fn(async () => { if (pve.resources instanceof Error) throw pve.resources; return pve.resources }) }))

import { sweepOrphanedMigrationJobs } from "../orphan-sweep"
import { endReplicasOfDeletedTarget, sweepDeletedReplicaTargets } from "./replica"
import { cancelScheduledReplicaResume, hasReplicaCopy, isReplicaResumeScheduled, mapExistingBlockVolume, resumeReplicaJob, resumeReplicaJobs, saveReplicaState } from "./replica"

const state = { version: 1, targetVmid: 9103, disks: [{ deviceKey: 2000, volumeId: "ceph:vm-9103-disk-0", storage: "ceph", changeId: "52 aa/7", capacityBytes: 1 << 30 }], vmConfig: { name: "erp" }, cbtEnabledByUs: true }

async function seed(over: Record<string, unknown> = {}) {
  return prismaTest.migrationJob.create({
    data: { sourceConnectionId: "vc", sourceVmId: "vm-1", targetConnectionId: "pve", targetNode: "pve1", targetStorage: "ceph", status: "delta_sync", currentStep: "delta_3", ownerInstanceId: "old-container", ...over },
  })
}

beforeEach(async () => {
  await truncate(["migration_jobs"])
  ssh.executeSSH.mockReset()
})
afterAll(async () => { await prismaTest.$disconnect() })

describe("replica", () => {
  it("knows when a replica has a finished copy", () => {
    expect(hasReplicaCopy({ replica: true, replicaState: state })).toBe(true)
    expect(hasReplicaCopy({ replica: true })).toBe(false)
    expect(hasReplicaCopy({ replicaState: state })).toBe(false)
  })

  it("is not failed by the restart sweep, while a plain migration is", async () => {
    const rep = await seed({ ownerInstanceId: "me", config: { replica: true, replicaState: state } })
    const mig = await seed({ ownerInstanceId: "me", sourceVmId: "vm-2", config: { migrationType: "warm" } })
    const firstCopy = await seed({ ownerInstanceId: "me", sourceVmId: "vm-3", config: { replica: true } })
    const res = await sweepOrphanedMigrationJobs({ prisma: prismaTest, instanceId: "me" })
    expect(res.jobIds.sort()).toEqual([mig.id, firstCopy.id].sort())
    expect((await prismaTest.migrationJob.findUniqueOrThrow({ where: { id: rep.id } })).status).toBe("delta_sync")
  })

  it("schedules every unfinished replica after a restart and takes it over", async () => {
    const rep = await seed({ config: { replica: true, replicaState: state } })
    await seed({ sourceVmId: "vm-9", status: "completed", config: { replica: true, replicaState: state } })
    expect(await resumeReplicaJobs(prismaTest as any, "new-container")).toBe(1)
    expect(isReplicaResumeScheduled(rep.id)).toBe(true)
    expect((await prismaTest.migrationJob.findUniqueOrThrow({ where: { id: rep.id } })).ownerInstanceId).toBe("new-container")
    cancelScheduledReplicaResume(rep.id)
  })

  it("starts a resumed replica under a background tenant, outside any request", async () => {
    const job = await seed({ config: { replica: true, replicaState: state } })
    started.tenants.length = 0
    expect(await resumeReplicaJob(job.id, "default")).toBe(true)
    await new Promise(r => setTimeout(r, 0))
    expect(started.tenants).toEqual(["default"])
  })

  it("saves its state without losing the rest of the config", async () => {
    const rep = await seed({ config: { replica: true, syncIntervalSec: 3600, replicaState: state } })
    await saveReplicaState(prismaTest, rep.id, { lastSyncAt: "2026-12-04T01:00:00Z", passes: 4 })
    const c = (await prismaTest.migrationJob.findUniqueOrThrow({ where: { id: rep.id } })).config as any
    expect(c.syncIntervalSec).toBe(3600)
    expect(c.replicaState).toMatchObject({ targetVmid: 9103, passes: 4, lastSyncAt: "2026-12-04T01:00:00Z" })
    expect(c.replicaState.disks[0].changeId).toBe("52 aa/7")
  })

  it("maps an existing Ceph volume again", async () => {
    ssh.executeSSH.mockImplementation(async (_c: string, _n: string, cmd: string) => {
      if (cmd.startsWith("pvesm path")) return { success: true, output: "rbd:rbd/vm-9103-disk-0:conf=/etc/pve/ceph.conf\n" }
      if (cmd.startsWith("rbd map")) return { success: true, output: "/dev/rbd3\n" }
      if (cmd.startsWith("test -b")) return { success: true, output: "ok\n" }
      return { success: false, output: "" }
    })
    expect(await mapExistingBlockVolume("pve", "10.0.0.1", "ceph:vm-9103-disk-0")).toEqual({ volumeId: "ceph:vm-9103-disk-0", devicePath: "/dev/rbd3", rbdMapped: true, copied: true })
  })

  it("refuses a volume that is gone", async () => {
    ssh.executeSSH.mockResolvedValue({ success: false, output: "no such volume" })
    await expect(mapExistingBlockVolume("pve", "10.0.0.1", "lvm:vm-9103-disk-0")).rejects.toThrow(/not found/)
  })

  it("ends the replica whose Proxmox replica VM was deleted, and only that one", async () => {
    const cfg = (vmid: number) => ({ replica: true, targetConnectionId: "pve", replicaState: { ...state, targetVmid: vmid } })
    const a = await seed({ targetVmid: 9103, config: cfg(9103) })
    const b = await seed({ sourceVmId: "vm-2", targetVmid: 9104, config: cfg(9104) })
    expect(await endReplicasOfDeletedTarget({ tenantId: "default", connectionId: "pve", vmid: 9103, how: "moavi" })).toEqual([a.id])
    const ra = await prismaTest.migrationJob.findUnique({ where: { id: a.id } })
    expect(ra?.status).toBe("cancelled")
    expect((ra?.config as any).replicaTargetDeleted.how).toBe("moavi")
    expect((await prismaTest.migrationJob.findUnique({ where: { id: b.id } }))?.status).toBe("delta_sync")
    // 다른 클러스터의 같은 번호는 건드리지 않음
    expect(await endReplicasOfDeletedTarget({ tenantId: "default", connectionId: "other", vmid: 9104, how: "moavi" })).toEqual([])
  })

  it("ends a replica whose VM is gone from Proxmox only after two checks in a row, never when Proxmox is unreachable", async () => {
    const a = await seed({ targetVmid: 9103, config: { replica: true, targetConnectionId: "pve", replicaState: state } })
    pve.resources = new Error("unreachable")
    expect(await sweepDeletedReplicaTargets()).toBe(0)
    pve.resources = [{ vmid: 100 }]
    expect(await sweepDeletedReplicaTargets()).toBe(0)       // 첫 번째: 아직 끝내지 않음
    expect((await prismaTest.migrationJob.findUnique({ where: { id: a.id } }))?.status).toBe("delta_sync")
    expect(await sweepDeletedReplicaTargets()).toBe(1)       // 두 번째 잇달아 없음 → 끝냄
    expect((await prismaTest.migrationJob.findUnique({ where: { id: a.id } }))?.status).toBe("cancelled")
  })

  it("keeps a replica whose VM is still there", async () => {
    const a = await seed({ targetVmid: 9103, config: { replica: true, targetConnectionId: "pve", replicaState: state } })
    pve.resources = [{ vmid: 9103 }]
    await sweepDeletedReplicaTargets(); await sweepDeletedReplicaTargets()
    expect((await prismaTest.migrationJob.findUnique({ where: { id: a.id } }))?.status).toBe("delta_sync")
  })

  it("marks a failed-over replica whose Proxmox VM was deleted, without changing its record", async () => {
    const a = await seed({ status: "completed", currentStep: "failover", targetVmid: 109, completedAt: new Date(), config: { replica: true, targetConnectionId: "pve", replicaFailover: { at: "x", networkDown: true }, replicaState: { ...state, targetVmid: 109 } } })
    expect(await endReplicasOfDeletedTarget({ tenantId: "default", connectionId: "pve", vmid: 109, how: "moavi" })).toEqual([a.id])
    const r = await prismaTest.migrationJob.findUnique({ where: { id: a.id } })
    expect(r?.status).toBe("completed")
    expect((r?.config as any).replicaTargetDeleted.how).toBe("moavi")
    // 두 번 표시하지 않음
    expect(await endReplicasOfDeletedTarget({ tenantId: "default", connectionId: "pve", vmid: 109, how: "moavi" })).toEqual([])
  })

  it("the sweep also notices a deleted failed-over VM", async () => {
    const a = await seed({ status: "completed", currentStep: "failover", targetVmid: 109, completedAt: new Date(), config: { replica: true, targetConnectionId: "pve", replicaFailover: { at: "x", networkDown: true }, replicaState: { ...state, targetVmid: 109 } } })
    pve.resources = [{ vmid: 100 }]
    await sweepDeletedReplicaTargets()
    expect(await sweepDeletedReplicaTargets()).toBe(1)
    expect(((await prismaTest.migrationJob.findUnique({ where: { id: a.id } }))?.config as any).replicaTargetDeleted.how).toBe("proxmox")
  })
})
