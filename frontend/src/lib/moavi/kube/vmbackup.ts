// MOAVI 쿠버네티스 — 노드 VM 백업 상태: 쿠버네티스 노드인 VM 이 Proxmox 백업 작업에 들어 있는지, 마지막 백업이 언제인지
//  앱 단위 백업(Velero)과 따로, 노드 VM 자체가 지켜지는지 한눈에. 읽기만 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { NodePlace } from "./placement"

export interface VmBackup { node: string; controlPlane: boolean; cluster: string; host: string; vmid: number; inJob: boolean | null; last: string | null; storage: string; level: "ok" | "warn" | "bad"; why: "ok" | "old" | "none" | "nojob" | "novm" }
type Fetch = <T>(connectionId: string, path: string) => Promise<T>

const DAY = 86_400_000

/** 백업 작업에 없으면 나쁨, 하루 반 안이면 좋음, 이레 안이면 주의, 그보다 오래되거나 없으면 나쁨 */
export function judge(inJob: boolean | null, last: number | null, now = Date.now()): Pick<VmBackup, "level" | "why"> {
  if (inJob === false) return { level: "bad", why: "nojob" }
  if (last === null) return { level: "bad", why: "none" }
  if (now - last <= 1.5 * DAY) return { level: "ok", why: "ok" }

  return { level: now - last <= 7 * DAY ? "warn" : "bad", why: "old" }
}

export async function vmBackups(places: NodePlace[], get: Fetch, now = Date.now()): Promise<VmBackup[]> {
  const byConn = new Map<string, NodePlace[]>()
  for (const p of places) if (p.vm) byConn.set(p.vm.connectionId, [...(byConn.get(p.vm.connectionId) ?? []), p])
  const found = new Map<string, { inJob: boolean | null; last: number | null; storage: string }>()

  await Promise.all([...byConn].map(async ([conn, list]) => {
    const [missing, storages] = await Promise.all([
      get<any[]>(conn, "/cluster/backup-info/not-backed-up").then(r => new Set((r ?? []).map(x => Number(x.vmid))), () => null),
      get<any[]>(conn, "/cluster/resources?type=storage").then(r => r ?? [], () => [] as any[]),
    ])
    // 공유 저장소는 한 번만, 아니면 그 VM 이 있는 서버에서
    const where = (host: string) => storages.filter(s => String(s.content ?? "").split(",").includes("backup") && s.status === "available" && (s.shared === 1 ? s.node === storages.find(x => x.storage === s.storage && x.status === "available")?.node : s.node === host))
    for (const p of list) {
      const vm = p.vm!
      let last: number | null = null
      let storage = ""
      for (const s of where(vm.host).slice(0, 6)) {
        const rows = await get<any[]>(conn, `/nodes/${encodeURIComponent(s.node)}/storage/${encodeURIComponent(s.storage)}/content?content=backup&vmid=${vm.vmid}`).catch(() => [] as any[])
        for (const r of rows ?? []) { const at = Number(r.ctime ?? 0) * 1000; if (at && (last === null || at > last)) { last = at; storage = String(s.storage) } }
      }
      found.set(p.node, { inJob: missing ? !missing.has(vm.vmid) : null, last, storage })
    }
  }))

  return places.map(p => {
    if (!p.vm) return { node: p.node, controlPlane: p.controlPlane, cluster: "", host: "", vmid: 0, inJob: null, last: null, storage: "", level: "warn", why: "novm" }
    const f = found.get(p.node) ?? { inJob: null, last: null, storage: "" }

    return { node: p.node, controlPlane: p.controlPlane, cluster: p.vm.cluster, host: p.vm.host, vmid: p.vm.vmid, inJob: f.inJob, last: f.last ? new Date(f.last).toISOString() : null, storage: f.storage, ...judge(f.inJob, f.last, now) }
  })
}
