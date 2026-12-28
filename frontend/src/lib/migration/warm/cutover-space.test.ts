import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ space: undefined as any, requested: false, logs: [] as string[], withdrawn: 0 }))
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }))
vi.mock("./conversion-space", async (orig) => ({ ...(await orig() as object), probeConversionSpace: async () => h.space }))
vi.mock("./job-control", () => ({
  appendLog: async (_j: string, m: string) => { h.logs.push(m) },
  isCancelled: () => false,
  isCutoverRequested: () => h.requested,
  withdrawWarmCutover: async () => { h.withdrawn++; h.requested = false },
}))
vi.mock("./sync-interval-source", () => ({ resolveSyncIntervalSec: async () => 1 }))

import { createCutoverSpaceGate } from "./cutover-space"

const GiB = 1024 ** 3
const gate = (convert = true) => createCutoverSpaceGate({ jobId: "j", connectionId: "c", nodeIp: "10.0.0.1", wantsConversion: async () => convert, sourceConnectionId: "s", sleep: async () => {} })

describe("전환 직전 공간 확인 (1.6.1)", () => {
  beforeEach(() => { h.space = undefined; h.requested = false; h.logs = []; h.withdrawn = 0 })

  it("공간이 있으면 전환", async () => {
    h.space = { ok: true, dir: "/var/tmp", freeBytes: 10 * GiB, requiredBytes: 5 * GiB }
    expect(await gate().mayCutOver("operator")).toBe(true)
  })
  it("변환하지 않으면 공간을 보지 않음", async () => {
    h.space = { ok: false, dir: "/var/tmp", freeBytes: 0, requiredBytes: 5 * GiB }
    expect(await gate(false).mayCutOver("engine")).toBe(true)
  })
  it("운영자 전환은 모자라면 요청을 거두고 원본을 켠 채 둠", async () => {
    h.space = { ok: false, dir: "/var/tmp", freeBytes: GiB, requiredBytes: 5 * GiB }
    h.requested = true
    expect(await gate().mayCutOver("operator")).toBe(false)
    expect(h.withdrawn).toBe(1)
    expect(h.logs[0]).toMatch(/^Cutover not started: .*source VM stays on/)
  })
  it("자동 전환은 모자라면 기다렸다가 복제로 돌아감 (안내는 한 번)", async () => {
    h.space = { ok: false, dir: "/var/tmp", freeBytes: GiB, requiredBytes: 5 * GiB }
    const g = gate()
    expect(await g.mayCutOver("engine")).toBe(false)
    expect(await g.mayCutOver("engine")).toBe(false)
    expect(h.logs.filter(l => l.startsWith("Cutover on hold")).length).toBe(1)
    expect(h.withdrawn).toBe(0)
  })
  it("노드가 답하지 않으면 막지 않음", async () => {
    expect(await gate().mayCutOver("operator")).toBe(true)
  })
})
