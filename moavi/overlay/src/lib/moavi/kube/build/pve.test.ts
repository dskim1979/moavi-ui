// MOAVI 쿠버네티스 만들기 — Proxmox 에 보내는 요청. Proxmox 만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ calls: [] as { path: string; method: string; body?: Record<string, string> }[], answers: {} as Record<string, any>, download: vi.fn(async (..._a: any[]) => "UPID:d") }))
vi.mock("@/lib/proxmox/client", () => ({ pveFetch: async (_c: any, path: string, init: any = {}) => {
  h.calls.push({ path, method: init.method ?? "GET", body: init.body && Object.fromEntries(init.body) })
  const a = h.answers[`${init.method ?? "GET"} ${path}`]
  if (a instanceof Error) throw a

  return typeof a === "function" ? a() : a
} }))
vi.mock("@/lib/proxmox/tasks", () => ({ waitForTask: async () => undefined }))
vi.mock("@/lib/proxmox/download", () => ({ downloadToStorage: h.download }))
vi.mock("@/lib/cache/guestSetRefresh", () => ({ refreshCachedGuests: async () => undefined }))
vi.mock("@/lib/templates/catalogStore", () => ({ resolveBuiltInImage: async () => ({ slug: "ubuntu-2404", format: "qcow2", downloadUrl: "https://cloud.example/noble.img" }) }))
vi.mock("./ssh", () => ({ NODE_USER: "moavi" }))
vi.mock("./store", () => ({ BuildError: class extends Error { constructor(public code: string, m?: string, public node?: string) { super(m ?? code) } } }))

import { choiceProblem, ensureImage, ensureVm, options, ownMark } from "./pve"

const conn = { id: "c", baseUrl: "", apiToken: "" }
const store = (storage: string, content: string, more = {}) => ({ storage, type: "dir", content, active: 1, enabled: 1, avail: 100, ...more })
const size = { cores: 2, memory: 4096, disk: 40 }
const node = { name: "s1", role: "server" as const, host: "a", vmid: 201, ip: "10.0.0.21" }
const v: any = { name: "prod", connectionId: "c", image: "ubuntu-2404", storage: "ceph", bridge: "vmbr0", vlan: 7, gateway: "10.0.0.1", prefix: 24, dns: ["1.1.1.1", "8.8.8.8"], serverSize: size, workerSize: size, nodes: [node] }
beforeEach(() => {
  h.calls = []
  h.download.mockClear()
  h.answers = {
    "GET /cluster/resources": [{ type: "node", node: "a", status: "online", maxmem: 100, mem: 40, maxcpu: 8 }, { type: "node", node: "b", status: "offline" }, { type: "node", node: "c", status: "online" }, { type: "qemu", vmid: 100 }],
    "GET /cluster/nextid": "101",
    "GET /nodes/a/storage": [store("local", "iso,import"), store("ceph", "images", { type: "rbd", shared: 1 }), store("off", "images", { active: 0 })],
    "GET /nodes/a/network?type=any_bridge": [{ iface: "vmbr0" }],
    "GET /nodes/c/storage": new Error("down"),
    "GET /cluster/resources?type=vm": [],
    "GET /nodes/a/qemu/201/config": { description: `x ${ownMark("b1")}`, scsi0: "ceph:vm-201-disk-0" },
    "GET /nodes/a/qemu/201/status/current": { status: "stopped" },
  }
})

describe("choices", () => {
  it("offers what is there, and refuses what is not", async () => {
    const o = await options(conn)
    expect(o).toMatchObject({ hosts: [{ name: "a", online: true, free: 60, image: true }, { name: "b", online: false }, { name: "c", image: false }], storages: [{ name: "ceph", hosts: ["a"] }], bridges: [{ name: "vmbr0", hosts: ["a"] }], nextVmid: 101, usedVmids: [100], unread: ["c"] })
    expect(choiceProblem(v, o)).toBeNull()
    for (const [change, code] of [[{ nodes: [{ ...node, host: "b" }] }, "host"], [{ nodes: [{ ...node, host: "c" }] }, "imageStorage"], [{ storage: "off" }, "storage"], [{ bridge: "vmbr9" }, "bridge"], [{ nodes: [{ ...node, vmid: 100 }] }, "vmidUsed"]] as const) expect(choiceProblem({ ...v, ...change }, o)?.code).toBe(code)
  })
})

describe("image", () => {
  const list = "GET /nodes/a/storage/local/content?content=import"
  it("is downloaded once, with a name Proxmox can import", async () => {
    h.answers[list] = []
    expect(await ensureImage(conn, "a", "ubuntu-2404", "ceph")).toBe("local:import/noble.qcow2")
    expect(h.download).toHaveBeenCalledTimes(1)
    h.answers[list] = [{ volid: "local:import/noble.qcow2" }]
    await ensureImage(conn, "a", "ubuntu-2404", "ceph")
    expect(h.download).toHaveBeenCalledTimes(1)
  })
})

describe("VM", () => {
  const make = () => ensureVm(conn, "b1", v, node, "local:import/noble.qcow2", "ssh-ed25519 AAAA moavi")
  const sent = (method: string, path: string) => h.calls.find(c => c.method === method && c.path === path)
  it("is created, grown and started", async () => {
    expect(await make()).toBe(true)
    expect(sent("POST", "/nodes/a/qemu")!.body).toMatchObject({ vmid: "201", name: "s1", memory: "4096", scsi0: "ceph:0,import-from=local:import/noble.qcow2,iothread=1", net0: "virtio,bridge=vmbr0,tag=7", ipconfig0: "ip=10.0.0.21/24,gw=10.0.0.1", nameserver: "1.1.1.1 8.8.8.8", sshkeys: "ssh-ed25519%20AAAA%20moavi" })
    expect(sent("PUT", "/nodes/a/qemu/201/resize")!.body).toEqual({ disk: "scsi0", size: "40G" })
    expect(sent("POST", "/nodes/a/qemu/201/status/start")).toBeTruthy()
  })
  it("is taken up again where it was left", async () => {
    h.answers["GET /cluster/resources?type=vm"] = [{ vmid: 201, node: "a" }]
    h.answers["GET /nodes/a/qemu/201/status/current"] = { status: "running" }
    expect(await make()).toBe(false)
    expect(h.calls.filter(c => c.method !== "GET")).toEqual([])
  })
  it("of someone else, or half made, is never touched", async () => {
    h.answers["GET /cluster/resources?type=vm"] = [{ vmid: 201, node: "a" }]
    h.answers["GET /nodes/a/qemu/201/config"] = { description: "mine", scsi0: "x" }
    await expect(make()).rejects.toMatchObject({ code: "vmidUsed", node: "s1" })
    h.answers["GET /nodes/a/qemu/201/config"] = { description: ownMark("b1"), lock: "create" }
    await expect(make()).rejects.toMatchObject({ code: "vmBroken" })
    expect(h.calls.filter(c => c.method !== "GET")).toEqual([])
  })
})
