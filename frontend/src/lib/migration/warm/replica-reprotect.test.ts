// MOAVI: 장애 전환 뒤 VMware 기준으로 다시 보호 — DR VM 을 지우고 처음부터 다시 복제 (replica.ts reprotectReplicaFromSource)
// 이 파일은 MOAVI 가 더한 것.

import { beforeEach, describe, expect, it, vi } from "vitest"

const db = vi.hoisted(() => ({ job: null as any }))
const fakePrisma = vi.hoisted(() => ({
  migrationJob: {
    findUnique: vi.fn(async () => (db.job ? structuredClone(db.job) : null)),
    update: vi.fn(async ({ data }: any) => { db.job = { ...db.job, ...data }; return db.job }),
  },
}))
vi.mock("@/lib/tenant", () => ({ getTenantPrisma: () => fakePrisma }))
vi.mock("@/lib/tenant/background", () => ({ runWithBackgroundTenant: (_t: string, fn: () => any) => Promise.resolve().then(fn) }))
const calls = vi.hoisted(() => ({ pve: [] as Array<{ path: string; method?: string }>, ssh: [] as string[], started: 0, logs: [] as string[] }))
const pve = vi.hoisted(() => ({ config: null as any, status: "running", configError: null as Error | null }))
vi.mock("@/lib/connections/getConnection", () => ({ getConnectionById: vi.fn(async (id: string) => ({ id, baseUrl: "https://pve:8006" })) }))
vi.mock("@/lib/proxmox/client", () => ({
  pveFetch: vi.fn(async (_c: any, path: string, init?: any) => {
    calls.pve.push({ path, method: init?.method })
    if (path.endsWith("/config")) { if (pve.configError) throw pve.configError; return pve.config }
    if (path.endsWith("/status/current")) return { status: pve.status }
    if (path.endsWith("/status/stop")) return "UPID:stop"
    if (init?.method === "DELETE") return "UPID:del"
    return null
  }),
}))
vi.mock("@/lib/ssh/exec", () => ({ executeSSH: vi.fn(async (_c: string, _n: string, cmd: string) => { calls.ssh.push(cmd); return { success: true, output: "" } }), shellEscape: (s: string) => `'${s}'` }))
vi.mock("../pve-tasks", () => ({ getNodeSshEndpointForMigration: vi.fn(async () => "10.0.0.1"), waitForPveTask: vi.fn(async () => {}) }))
vi.mock("./job-control", () => ({
  registerJob: vi.fn(async () => {}), unregisterJob: vi.fn(), updateJob: vi.fn(async () => {}), appendStep: vi.fn(async () => {}),
  appendLog: vi.fn(async (_id: string, msg: string) => { calls.logs.push(msg) }),
}))
vi.mock("./recovery-points", () => ({ deleteRecoveryPoint: vi.fn(async () => true), rollbackToPoint: vi.fn() }))
vi.mock("../start-job", () => ({ startMigrationJob: vi.fn(async () => { calls.started++ }) }))
vi.mock("@/lib/audit", () => ({ auditResource: vi.fn(async () => {}) }))
vi.mock("@/lib/moavi/dr/runs", () => ({ addReplicaRun: vi.fn(async () => {}) }))
vi.mock("@/lib/moavi/bmc/monitor", () => ({ getMonitorConfig: vi.fn(async () => ({})), mailSettingsFor: vi.fn(() => null) }))
vi.mock("@/lib/moavi/mail/smtp", () => ({ sendMail: vi.fn(async () => {}) }))

import { reprotectBlocker, reprotectReplicaFromSource } from "./replica"

const st = {
  version: 1, targetVmid: 9103, engine: "vmware", vmConfig: { name: "erp" }, cbtEnabledByUs: true,
  disks: [{ deviceKey: 2000, volumeId: "ceph:vm-9103-disk-0", storage: "ceph", changeId: "52 aa/7", capacityBytes: 1 << 30 },
    { deviceKey: 2001, volumeId: "ceph:vm-9103-disk-1", storage: "ceph", changeId: "52 aa/8", capacityBytes: 1 << 30 }],
  points: [{ id: "p1", at: "2026-12-20T00:00:00Z", method: "rbd" }],
  history: [{ at: "2026-12-21T00:00:00Z", kind: "failover", ok: true }],
}
const failedOver = () => ({
  id: "j1", status: "completed", currentStep: "failover", targetVmid: 9103, sourceVmName: "erp",
  config: { replica: true, targetConnectionId: "pve", targetNode: "pve1", replicaSchedule: { kind: "every", hours: 1 }, replicaFailover: { at: "2026-12-21T00:00:00Z", networkDown: true }, replicaState: st },
})

beforeEach(() => {
  db.job = failedOver()
  pve.config = { name: "erp", scsi0: "ceph:vm-9103-disk-0,size=1G", ide2: "none,media=cdrom", net0: "virtio=AA:BB,bridge=vmbr0" }
  pve.status = "running"
  pve.configError = null
  calls.pve.length = 0; calls.ssh.length = 0; calls.logs.length = 0; calls.started = 0
})

describe("reprotect from VMware", () => {
  it("only a failed-over VMware replica that has ended can be protected again", () => {
    expect(reprotectBlocker(failedOver() as any)).toBeNull()
    expect(reprotectBlocker({ ...failedOver(), status: "failed", config: { ...failedOver().config, replicaFailover: undefined, replicaReprotect: { at: "x" }, replicaState: { history: [] } } } as any)).toBeNull()
    expect(reprotectBlocker({ ...failedOver(), config: { ...failedOver().config, replicaFailover: undefined } } as any)).toMatch(/failed over/)
    // 다시 보호한 뒤 '이관으로 전환'으로 끝난 VM (예비본 있음, completed) 은 아님
    expect(reprotectBlocker({ ...failedOver(), status: "completed", config: { ...failedOver().config, replicaFailover: undefined, replicaReprotect: { at: "x" } } } as any)).toMatch(/failed over/)
    expect(reprotectBlocker({ ...failedOver(), status: "failed", config: { ...failedOver().config, replicaFailover: undefined, replicaReprotect: { at: "x" } } } as any)).toMatch(/failed over/)
    expect(reprotectBlocker({ ...failedOver(), status: "cutover" } as any)).toMatch(/cutover/)
    expect(reprotectBlocker({ ...failedOver(), config: { ...failedOver().config, replicaState: { ...st, engine: "xcpng" } } } as any)).toMatch(/VMware/)
    expect(reprotectBlocker({ status: "completed", config: { replica: false } } as any)).toMatch(/not found/)
  })

  it("stops and removes the DR VM with its disks, then starts a fresh copy into the same VMID", async () => {
    await reprotectReplicaFromSource("j1", "default", "admin")
    const stop = calls.pve.findIndex(c => c.path.endsWith("/status/stop"))
    const del = calls.pve.findIndex(c => c.method === "DELETE")
    expect(stop).toBeGreaterThanOrEqual(0)
    expect(del).toBeGreaterThan(stop)
    expect(calls.pve[del].path).toBe("/nodes/pve1/qemu/9103?purge=1&destroy-unreferenced-disks=1")
    // 붙지 않았던 둘째 볼륨만 따로 지움
    expect(calls.ssh).toEqual(["pvesm free 'ceph:vm-9103-disk-1' 2>&1"])
    const c = db.job.config
    expect(db.job.status).toBe("pending")
    expect(db.job.completedAt).toBeNull()
    expect(c.replicaFailover).toBeUndefined()
    expect(c.targetVmid).toBe(9103)
    expect(c.replicaSchedule).toEqual({ kind: "every", hours: 1 })
    expect(c.replicaState.disks).toBeUndefined()
    expect(c.replicaState.history.map((h: any) => h.kind)).toEqual(["reprotect", "failover"])
    expect(c.replicaReprotect).toMatchObject({ by: "admin", failoverAt: "2026-12-21T00:00:00Z" })
    await new Promise(r => setTimeout(r, 0))
    expect(calls.started).toBe(1)
  })

  it("does not stop a VM that is already stopped", async () => {
    pve.status = "stopped"
    await reprotectReplicaFromSource("j1", "default")
    expect(calls.pve.some(c => c.path.endsWith("/status/stop"))).toBe(false)
    expect(calls.pve.some(c => c.method === "DELETE")).toBe(true)
  })

  it("removes nothing when the VMID now holds another VM", async () => {
    pve.config = { name: "other", scsi0: "local-lvm:vm-9103-disk-7,size=8G" }
    await expect(reprotectReplicaFromSource("j1", "default")).rejects.toThrow(/no disk of this replica/)
    expect(calls.pve.some(c => c.method === "DELETE" || c.path.endsWith("/status/stop"))).toBe(false)
    expect(calls.ssh).toEqual([])
    expect(db.job.status).toBe("completed")
    expect(db.job.config.replicaState.history[0]).toMatchObject({ kind: "reprotect", ok: false })
    expect(calls.started).toBe(0)
  })

  it("removes nothing when Proxmox is not reached", async () => {
    pve.configError = new Error("connect ETIMEDOUT")
    await expect(reprotectReplicaFromSource("j1", "default")).rejects.toThrow(/not reached/)
    expect(calls.pve.some(c => c.method === "DELETE")).toBe(false)
    expect(db.job.status).toBe("completed")
  })

  it("goes on when the DR VM is already gone", async () => {
    pve.configError = new Error("500 Configuration file 'nodes/pve1/qemu-server/9103.conf' does not exist")
    await reprotectReplicaFromSource("j1", "default")
    expect(calls.pve.some(c => c.method === "DELETE")).toBe(false)
    expect(db.job.status).toBe("pending")
  })

  it("does not run twice at once for the same replica", async () => {
    const a = reprotectReplicaFromSource("j1", "default")
    await expect(reprotectReplicaFromSource("j1", "default")).rejects.toThrow(/already running/)
    await a
    expect(calls.pve.filter(c => c.method === "DELETE").length).toBe(1)
  })

  it("refuses a replica that was not failed over", async () => {
    db.job = { ...failedOver(), status: "delta_sync", config: { ...failedOver().config, replicaFailover: undefined } }
    await expect(reprotectReplicaFromSource("j1", "default")).rejects.toThrow(/failed over/)
    expect(calls.pve).toEqual([])
  })
})
