// @vitest-environment node
// MOAVI 쿠버네티스 — 서버가 멈추면 영향을 받는 앱 알림. VM 감시 결과·클러스터·메일만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ rows: {} as Record<string, any>, health: {} as any, mails: [] as any[], events: [] as any[], notify: {} as any, quiet: false, apiDown: false }))
vi.mock("@/lib/db/prisma", () => {
  const setting = { findMany: async () => [{ tenantId: "default" }], findUnique: async ({ where }: any) => h.rows[where.key_tenantId.key] && { value: structuredClone(h.rows[where.key_tenantId.key]) }, upsert: async ({ where, update }: any) => { h.rows[where.key_tenantId.key] = structuredClone(update.value) } }

  return { prisma: { setting, $transaction: (fn: any) => fn({ setting, $executeRaw: async () => 0 }) } }
})
vi.mock("@/lib/auth/requireEnterprise", () => ({ hasServerFeature: async () => true }))
vi.mock("@/lib/moavi/edition", () => ({ MOAVI_KUBERNETES_FEATURE: "kubernetes" }))
vi.mock("@/lib/moavi/vmhealth/monitor", () => ({ readVmHealth: async () => h.health, getVmHealthCfg: async () => ({}), quietVm: () => h.quiet, vmKey: (c: string, v: number) => `${c}:${v}` }))
vi.mock("@/lib/moavi/bmc/monitor", () => ({ getMonitorConfig: async () => ({}), mailSettingsFor: async () => ({ available: true, enabled: true, smtp: {}, recipients: ["a@b"] }) }))
vi.mock("@/lib/moavi/mail/smtp", () => ({ sendMail: async (_s: any, _t: any, subject: string, html: string, text: string) => { h.mails.push({ subject, html, text }) } }))
const pod = (name: string, node: string) => ({ metadata: { name: `${name}-${node}`, namespace: "shop", ownerReferences: [{ kind: "StatefulSet", name, controller: true }] }, spec: { nodeName: node, containers: [{ name: "a" }] }, status: { phase: "Running", conditions: [{ type: "Ready", status: "True" }], containerStatuses: [{ ready: true }] } })
const node = (name: string) => ({ metadata: { name, labels: { "node-role.kubernetes.io/control-plane": "" } }, status: { conditions: [{ type: "Ready", status: "True" }], nodeInfo: {} } })
vi.mock("./client", () => ({ kubeList: async (_k: any, p: string) => { if (h.apiDown) throw new Error("down"); return { items: p.includes("pods") ? [pod("db", "n1"), pod("web", "n1"), pod("web", "n2")] : ["n1", "n2", "n3"].map(node) } }, kube: async (_k: any, _p: string, o: any) => { h.events.push(o.body) } }))
vi.mock("./server", () => ({ findVms: async () => ({ vms: [1, 2, 3].map(i => ({ connectionId: "c", cluster: "dc", host: `pve${i}`, vmid: 100 + i, name: `n${i}`, status: "running" })), unreadable: [] }) }))
vi.mock("./store", () => ({ listClusters: async () => [{ id: "k1", name: "prod <1>", notify: h.notify }], targetOf: () => ({}) }))

const healthy = () => ({ lastRunAt: Date.now(), vms: Object.fromEntries([1, 2, 3].map(i => [`c:${100 + i}`, { state: "running", node: `pve${i}` }])), nodes: Object.fromEntries([1, 2, 3].map(i => [`c:pve${i}`, { status: "online" }])) })
let m: typeof import("./outage")
beforeEach(async () => {
  Object.assign(h, { rows: {}, mails: [], events: [], notify: { mail: true, event: true }, quiet: false, apiDown: false, health: healthy() })
  vi.resetModules()
  m = await import("./outage")
  await m.checkOutages()
})
const down = () => { h.health = healthy(); h.health.nodes["c:pve1"].status = "offline" }

describe("a server goes down", () => {
  it("is told once, with the apps, and once more when it is back", async () => {
    down()
    await m.checkOutages()
    expect(h.mails).toHaveLength(0)
    // 클러스터 API 도 함께 멈춤
    h.apiDown = true
    await m.checkOutages()
    await m.checkOutages()
    expect(h.mails).toHaveLength(1)
    expect(h.mails[0].text).toContain("멈춘 앱 1개: shop/db")
    expect(h.mails[0].text).toContain("shop/web (1/2개 남음)")
    expect(h.mails[0].html).not.toContain("<1>")
    expect(h.events).toMatchObject([{ type: "Warning", involvedObject: { kind: "Node", name: "n1" }, reason: "MoaviServerDown" }])
    expect(await m.kubeOutageAlerts(false)).toMatchObject([{ severity: "crit", connId: "c", entityId: "pve1" }])
    h.health = healthy()
    await m.checkOutages()
    await m.checkOutages()
    expect(h.mails).toHaveLength(2)
    expect(h.mails[1].subject).toContain("복구됨")
    expect(await m.outagesOf("default", "k1")).toMatchObject({ open: null, past: [{ hosts: ["pve1"] }] })
  })
  it("a VM that came up on another server is not down", async () => {
    down()
    h.health.vms["c:101"].node = "pve2"
    for (let i = 0; i < 3; i++) await m.checkOutages()
    expect(h.mails).toEqual([])
  })
  it("says nothing for a VM under maintenance, or when the watch itself has stopped", async () => {
    down()
    h.quiet = true
    for (let i = 0; i < 3; i++) await m.checkOutages()
    h.quiet = false
    h.health.lastRunAt = Date.now() - 600_000
    for (let i = 0; i < 3; i++) await m.checkOutages()
    expect(h.mails).toEqual([])
  })
  it("does not write to the cluster or send mail when both are off", async () => {
    h.notify = { mail: false, event: false }
    down()
    for (let i = 0; i < 3; i++) await m.checkOutages()
    expect([h.mails, h.events]).toEqual([[], []])
    expect((await m.kubeOutageAlerts(true))[0].message).toContain("server pve1 down, 1 app(s) stopped")
  })
})
