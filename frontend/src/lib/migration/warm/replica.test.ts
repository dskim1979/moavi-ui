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

import { sweepOrphanedMigrationJobs } from "../orphan-sweep"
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
})
