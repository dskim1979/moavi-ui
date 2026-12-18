// MOAVI 쿠버네티스 자동 복구 — 언제 다시 시작하고 언제 바꾸는지, 언제 기다리는지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }))
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }))
vi.mock("@/lib/connections/getConnection", () => ({ getConnectionById: vi.fn() }))
vi.mock("@/lib/proxmox/client", () => ({ pveFetch: vi.fn() }))
vi.mock("@/lib/tenant/background", () => ({ runWithBackgroundTenant: vi.fn() }))
vi.mock("../store", () => ({ getCluster: vi.fn(), targetOf: vi.fn() }))
vi.mock("./care", () => ({ liveNodes: vi.fn() }))
vi.mock("./pve", () => ({ ownMark: (id: string) => `moavi-kubernetes:${id}` }))
vi.mock("./run", () => ({ startBuild: vi.fn() }))
vi.mock("./store", () => ({ editHeal: vi.fn(), listBuilds: vi.fn() }))

import { nextHeal } from "./heal"

const MIN = 60_000
const b = { input: { nodes: [{ name: "s1", role: "server" }, ...["w1", "w2", "w3", "w4", "w5"].map(name => ({ name, role: "worker" }))] } } as any
const live = (down: string[]) => ["s1", "w1", "w2", "w3", "w4", "w5"].map(name => ({ name, ready: !down.includes(name), version: "" }))
const heal = { on: true, minutes: 10 }

describe("auto repair", () => {
  it("waits, restarts, then replaces", () => {
    const sick = new Map([["w2", 0]])
    expect(nextHeal(b, heal, live(["w2"]), sick, 9 * MIN)).toBeNull()
    expect(nextHeal(b, heal, live(["w2"]), sick, 10 * MIN)).toEqual({ did: "restart", node: "w2" })
    const after = { ...heal, restarted: { w2: 10 * MIN } }
    expect(nextHeal(b, after, live(["w2"]), sick, 19 * MIN)).toBeNull()
    expect(nextHeal(b, after, live(["w2"]), sick, 20 * MIN)).toEqual({ did: "replace", node: "w2" })
  })
  it("restarts again for a new outage after an old restart", () => {
    expect(nextHeal(b, { ...heal, restarted: { w2: 0 } }, live(["w2"]), new Map([["w2", 60 * MIN]]), 70 * MIN)).toEqual({ did: "restart", node: "w2" })
  })
  it("never touches management nodes, and waits when many workers stop at once", () => {
    expect(nextHeal(b, heal, live(["s1"]), new Map([["s1", 0]]), 60 * MIN)).toBeNull()
    expect(nextHeal(b, heal, live(["w1", "w2", "w3"]), new Map([["w1", 0], ["w2", 0], ["w3", 0]]), 60 * MIN)).toEqual({ did: "hold", why: "3/5" })
    expect(nextHeal(b, heal, live(["w1", "w2"]), new Map([["w1", 0], ["w2", 0]]), 60 * MIN)).toEqual({ did: "restart", node: "w1" })
    expect(nextHeal(b, heal, live([]), new Map(), 60 * MIN)).toBeNull()
  })
})
