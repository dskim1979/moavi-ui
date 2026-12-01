// MOAVI 디스크 수명·SMART — 화면용 모양 (api/v1/moavi/disks, 인벤토리 노드 디스크 탭)
//  status.ts 의 노드 결과 + 하드웨어 감시 상태의 증가 감시 기준값(diskBase) → 디스크별 이상 목록(요청 언어)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/disks/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getMonitorState } from "@/lib/moavi/bmc/monitor"
import { biText } from "@/lib/moavi/i18n"

import { growAlarms, type DiskView } from "./smart"
import { getDiskConfig, nodeDisks, type NodeDisks } from "./status"

export type DiskRow = Omit<DiskView, "alarms" | "grow"> & { alarms: { severity: "warning" | "critical"; text: string }[]; state: "ok" | "warning" | "critical" | "unknown" }

export function diskRows(n: NodeDisks, diskBase: any, en: boolean): DiskRow[] {
  const disks = n.disks || []
  const grow = growAlarms(disks, diskBase).alarms
  return disks.map(d => {
    const all = [...d.alarms, ...grow.filter(a => a.key.startsWith(`disk:${d.key}:`))]
    const { alarms: _a, grow: _g, ...rest } = d
    return {
      ...rest,
      alarms: all.map(a => ({ severity: a.severity, text: biText(a.text, en) || "" })),
      state: all.some(a => a.severity === "critical") ? "critical" : all.length ? "warning" : d.smartRead || d.lifePct != null ? "ok" : "unknown",
    }
  })
}

export async function diskBaseOf(connId: string, node: string) {
  const st = await getMonitorState().catch(() => null)
  return st?.servers?.[`disk:${connId}:${node}`]?.diskBase
}

/**
 * 인벤토리 노드 디스크 탭 (upstream disks route 에 rebrand 패치로 붙음): Proxmox 디스크 목록 각 줄에 MOAVI 값을 더함
 *  moaviLife(남은 %), moaviLifeSource('rule' = 추정 · 'pve' · 'smart'), moaviLifeBasis, moaviAlarms, moaviHours, moaviTempC
 *  화면(NodeTabs 패치)은 moaviLife 가 있으면 Proxmox wearout 대신 씀. 최대 waitMs 기다리고, 늦으면 있는 것만
 */
export async function mergeMoaviDiskInfo(connId: string, node: string, disks: any[], en: boolean, waitMs = 8000): Promise<any[]> {
  if (!Array.isArray(disks) || !disks.length) return disks
  if (!(await getDiskConfig()).enabled) return disks
  const n = await Promise.race([
    nodeDisks(connId, node, { stale: true }),
    new Promise<null>(r => setTimeout(() => r(null), waitMs)),
  ]).catch(() => null)
  if (!n?.disks) return disks
  const rows = diskRows(n, await diskBaseOf(connId, node), en)
  return disks.map(d => {
    const r = rows.find(x => x.devpath === d.devpath)
    if (!r) return d
    return { ...d, moaviLife: r.lifePct, moaviLifeSource: r.lifeSource, moaviLifeBasis: r.lifeBasis, moaviAlarms: r.alarms, moaviHours: r.hours, moaviTempC: r.tempC }
  })
}
