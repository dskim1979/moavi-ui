// MOAVI 쿠버네티스 — 노드 VM 백업 상태
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it } from "vitest"

import { judge, vmBackups } from "./vmbackup"

const NOW = Date.parse("2026-12-18T00:00:00Z")
const vm = (vmid: number, host: string) => ({ connectionId: "c", cluster: "edge", host, vmid, name: "", status: "running", sure: true })

describe("node VM backups", () => {
  it("judges", () => {
    expect(judge(false, NOW, NOW)).toEqual({ level: "bad", why: "nojob" })
    expect(judge(true, null, NOW)).toEqual({ level: "bad", why: "none" })
    expect(judge(true, NOW - 86_400_000, NOW)).toEqual({ level: "ok", why: "ok" })
    expect(judge(null, NOW - 3 * 86_400_000, NOW)).toEqual({ level: "warn", why: "old" })
  })
  it("reads jobs and the newest backup, a shared store once and a local one on the VM's host", async () => {
    const asked: string[] = []
    const get = async (_c: string, p: string): Promise<any> => {
      asked.push(p)
      if (p.includes("not-backed-up")) return [{ vmid: 102 }]
      if (p.includes("type=storage")) return [{ storage: "pbs", node: "pve1", content: "backup", shared: 1, status: "available" }, { storage: "pbs", node: "pve2", content: "backup", shared: 1, status: "available" }, { storage: "local", node: "pve2", content: "iso,backup", status: "available" }, { storage: "local", node: "pve1", content: "iso,backup", status: "available" }]
      if (p.includes("vmid=101")) return [{ ctime: NOW / 1000 - 3600 }, { ctime: NOW / 1000 - 90_000 }]

      return []
    }
    const rows = await vmBackups([{ node: "m1", controlPlane: true, ready: true, pods: 1, vm: vm(101, "pve1") }, { node: "w1", controlPlane: false, ready: true, pods: 1, vm: vm(102, "pve2") }, { node: "x", controlPlane: false, ready: true, pods: 0, vm: null }], get, NOW)
    expect(rows.map(r => [r.node, r.why, r.storage])).toEqual([["m1", "ok", "pbs"], ["w1", "nojob", ""], ["x", "novm", ""]])
    expect(asked.filter(p => p.includes("vmid=102"))).toEqual(["/nodes/pve1/storage/pbs/content?content=backup&vmid=102", "/nodes/pve2/storage/local/content?content=backup&vmid=102"])
  })
})
