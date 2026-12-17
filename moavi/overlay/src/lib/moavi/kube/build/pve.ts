// MOAVI 쿠버네티스 만들기 — Proxmox 쪽: 고를 수 있는 것, 운영체제 이미지, 노드 VM 만들기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { refreshCachedGuests } from "@/lib/cache/guestSetRefresh"
import { pveFetch, type ProxmoxClientOptions } from "@/lib/proxmox/client"
import { downloadToStorage } from "@/lib/proxmox/download"
import { supportsVmDisks } from "@/lib/proxmox/storage"
import { waitForTask } from "@/lib/proxmox/tasks"
import { resolveBuiltInImage } from "@/lib/templates/catalogStore"
import { selectDownloadStorage } from "@/lib/templates/downloadStorage"

import type { BuildInput, Host, PlanNode } from "./plan"
import { NODE_USER } from "./ssh"
import { BuildError } from "./store"

type Conn = ProxmoxClientOptions
const nodePath = (host: string) => `/nodes/${encodeURIComponent(host)}`
const has = (content: unknown, what: string) => String(content ?? "").split(",").some(c => c.trim() === what)

export interface Choice { name: string; hosts: string[] }
export interface Options { hosts: Host[]; storages: (Choice & { shared: boolean; free: number })[]; bridges: Choice[]; nextVmid: number; usedVmids: number[]; unread: string[] }

/** 화면에서 고를 것: 켜진 서버, VM 디스크를 둘 저장소, 네트워크 */
export async function options(conn: Conn): Promise<Options> {
  const [rows, next] = await Promise.all([pveFetch<any[]>(conn, "/cluster/resources").catch(e => { throw new BuildError("pve", String((e as Error).message).slice(0, 300)) }), pveFetch<any>(conn, "/cluster/nextid").catch(() => 100)])
  const storages = new Map<string, Choice & { shared: boolean; free: number }>()
  const bridges = new Map<string, Choice>()
  const unread: string[] = []
  const hosts = await Promise.all((rows ?? []).filter(r => r.type === "node").map(async (r): Promise<Host> => {
    const host: Host = { name: String(r.node), online: r.status === "online", free: Math.max(0, Number(r.maxmem || 0) - Number(r.mem || 0)), cores: Number(r.maxcpu || 0), image: false }
    if (!host.online) return host
    try {
      const [st, br] = await Promise.all([pveFetch<any[]>(conn, `${nodePath(host.name)}/storage`), pveFetch<any[]>(conn, `${nodePath(host.name)}/network?type=any_bridge`)])
      host.image = selectDownloadStorage(st ?? [], "", null) !== null
      for (const s of st ?? []) {
        if (s.active !== 1 || s.enabled !== 1 || !has(s.content, "images") || !supportsVmDisks(s.type)) continue
        const cur = storages.get(s.storage) ?? { name: s.storage, hosts: [], shared: s.shared === 1, free: Infinity }
        cur.hosts.push(host.name)
        cur.free = Math.min(cur.free, Number(s.avail || 0))
        storages.set(s.storage, cur)
      }
      for (const b of br ?? []) bridges.set(b.iface, { name: b.iface, hosts: [...(bridges.get(b.iface)?.hosts ?? []), host.name] })
    } catch {
      unread.push(host.name)
    }

    return host
  }))
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })

  // 처음 고르는 것: 여러 서버에 있는 저장소, 그다음 공유, 그다음 빈 곳이 많은 것
  return {
    hosts: hosts.sort(byName), storages: [...storages.values()].sort((a, b) => b.hosts.length - a.hosts.length || Number(b.shared) - Number(a.shared) || b.free - a.free || byName(a, b)), bridges: [...bridges.values()].sort(byName),
    nextVmid: Number(next) || 100, usedVmids: (rows ?? []).filter(r => r.vmid).map(r => Number(r.vmid)), unread,
  }
}

/** 고른 것이 정말 있는지 (화면을 거치지 않은 요청도 있음). 문제가 없으면 null */
export function choiceProblem(v: Pick<BuildInput, "nodes" | "storage" | "bridge">, o: Options): BuildError | null {
  for (const n of v.nodes) {
    const h = o.hosts.find(x => x.name === n.host)
    if (!h?.online) return new BuildError("host", n.host, n.name)
    if (!h.image) return new BuildError("imageStorage", n.host, n.name)
    if (!o.storages.find(s => s.name === v.storage)?.hosts.includes(n.host)) return new BuildError("storage", `${v.storage} @ ${n.host}`, n.name)
    if (!o.bridges.find(b => b.name === v.bridge)?.hosts.includes(n.host)) return new BuildError("bridge", `${v.bridge} @ ${n.host}`, n.name)
    if (o.usedVmids.includes(n.vmid)) return new BuildError("vmidUsed", String(n.vmid), n.name)
  }

  return null
}

/** 이 서버에서 쓸 운영체제 이미지 (없으면 받음) */
export async function ensureImage(conn: Conn, host: string, slug: string, target: string, offline = false): Promise<string> {
  const image = await resolveBuiltInImage(slug)
  if (!image) throw new BuildError("image", slug)
  const storage = selectDownloadStorage((await pveFetch<any[]>(conn, `${nodePath(host)}/storage`)) ?? [], target, null)
  if (!storage) throw new BuildError("imageStorage", host)
  const file = (image.downloadUrl.split("/").pop() || `${slug}.${image.format}`).replace(/\.img$/, ".qcow2")
  const volid = `${storage}:import/${file}`
  const list = (await pveFetch<any[]>(conn, `${nodePath(host)}/storage/${encodeURIComponent(storage)}/content?content=import`)) ?? []
  if (!list.some(i => i.volid === volid)) {
    if (offline) throw new BuildError("imageOffline", `${host}: ${storage}/import/${file} ← ${image.downloadUrl}`)
    const upid = await downloadToStorage(conn, host, storage, new URLSearchParams({ url: image.downloadUrl, content: "import", filename: file, node: host, storage, "verify-certificates": "1" }))
    if (upid) await waitForTask(conn, host, String(upid), { timeoutMs: 30 * 60_000 })
  }

  return volid
}

/** 이 기록이 만든 VM 이라는 표시 (이어서 할 때 남의 VM 을 건드리지 않으려고) */
export const ownMark = (buildId: string) => `moavi-kubernetes:${buildId}`

/** 노드 VM 을 만들고 켬. 앞선 실행이 만들다 만 것이면 이어서 함. 새로 만들었으면 true */
export async function ensureVm(conn: Conn, buildId: string, v: BuildInput, n: PlanNode, importFrom: string, publicKey: string): Promise<boolean> {
  const base = `${nodePath(n.host)}/qemu`
  const size = n.role === "server" ? v.serverSize : v.workerSize
  const guests = (await pveFetch<any[]>(conn, "/cluster/resources?type=vm")) ?? []
  const there = guests.find(g => Number(g.vmid) === n.vmid)
  if (!there) {
    const keys = [publicKey, ...(v.sshKey ? [v.sshKey] : [])].join("\n")
    const upid = await pveFetch<any>(conn, base, {
      method: "POST",
      body: new URLSearchParams({
        vmid: String(n.vmid), name: n.name, ostype: "l26", cores: String(size.cores), sockets: "1", cpu: "x86-64-v2-AES", memory: String(size.memory), scsihw: "virtio-scsi-single", onboot: "1", agent: "1",
        scsi0: `${v.storage}:0,import-from=${importFrom},iothread=1`, ide2: `${v.storage}:cloudinit`, boot: "order=scsi0", serial0: "socket", vga: "std",
        net0: `virtio,bridge=${v.bridge}${v.vlan ? `,tag=${v.vlan}` : ""}`, ipconfig0: `ip=${n.ip}/${v.prefix},gw=${v.gateway}`, nameserver: v.dns.join(" "),
        ciuser: NODE_USER, sshkeys: encodeURIComponent(keys), ciupgrade: "0", description: `Kubernetes ${v.name} (${n.role})\n\n${ownMark(buildId)}`,
      }),
    })
    if (upid) await waitForTask(conn, n.host, String(upid), { timeoutMs: 30 * 60_000, acceptWarnings: true })
    await refreshCachedGuests(conn.id ?? v.connectionId, conn, { type: "qemu", vmid: n.vmid })
  }
  const host = there ? String(there.node) : n.host
  const vm = `${nodePath(host)}/qemu/${n.vmid}`
  const cfg = await pveFetch<any>(conn, `${vm}/config`)
  if (!String(cfg?.description ?? "").includes(ownMark(buildId))) throw new BuildError("vmidUsed", String(n.vmid), n.name)
  // 디스크를 옮기다 끊긴 VM 은 고칠 수 없음: 지우고 다시 하게 안내
  if (!cfg.scsi0 || cfg.lock) throw new BuildError("vmBroken", String(n.vmid), n.name)
  if ((await pveFetch<any>(conn, `${vm}/status/current`))?.status === "running") return !there
  const resize = await pveFetch<any>(conn, `${vm}/resize`, { method: "PUT", body: new URLSearchParams({ disk: "scsi0", size: `${size.disk}G` }) })
  if (typeof resize === "string" && resize.startsWith("UPID:")) await waitForTask(conn, host, resize)
  const start = await pveFetch<any>(conn, `${vm}/status/start`, { method: "POST" })
  if (start) await waitForTask(conn, host, String(start), { acceptWarnings: true })

  return !there
}

/** 우리가 만든 노드 VM 을 끄고 지움. 이미 없으면 그대로 끝 */
export async function removeVm(conn: Conn, buildId: string, v: BuildInput, n: PlanNode): Promise<boolean> {
  const there = ((await pveFetch<any[]>(conn, "/cluster/resources?type=vm")) ?? []).find(g => Number(g.vmid) === n.vmid)
  if (!there) return false
  const host = String(there.node)
  const vm = `${nodePath(host)}/qemu/${n.vmid}`
  const cfg = await pveFetch<any>(conn, `${vm}/config`)
  if (!String(cfg?.description ?? "").includes(ownMark(buildId))) throw new BuildError("notOurs", String(n.vmid), n.name)
  if ((await pveFetch<any>(conn, `${vm}/status/current`))?.status === "running") {
    const stop = await pveFetch<any>(conn, `${vm}/status/stop`, { method: "POST" })
    if (stop) await waitForTask(conn, host, String(stop), { acceptWarnings: true })
  }
  const upid = await pveFetch<any>(conn, `${vm}?purge=1&destroy-unreferenced-disks=1`, { method: "DELETE" })
  if (upid) await waitForTask(conn, host, String(upid), { acceptWarnings: true })
  await refreshCachedGuests(conn.id ?? v.connectionId, conn)

  return true
}
