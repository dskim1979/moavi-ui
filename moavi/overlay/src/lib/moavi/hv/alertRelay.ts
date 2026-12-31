// MOAVI 다른 하이퍼바이저 경보 넘기기 — VMware·Hyper-V·Nutanix·Citrix XenServer 현황을 1분마다 엔진 경보로 (POST /alerts/external)
//  엔진이 Proxmox 와 같은 임계값으로 호스트 응답 없음·CPU·메모리·데이터스토어 사용률·접근 불가 경보를 열고 닫음
//  (engine modules/alerts/ext.ts) → 알림 화면·종·메일·syslog 통지·인시던트가 Proxmox 경보와 같은 길로
//  현황은 화면·대시보드와 같은 기억(lib/moavi/hv, 30초)에서 읽음 — 관리 서버에 따로 더 묻지 않음. 못 읽은 연결은 넘기지 않음(연결 끊김은 엔진이 따로)
//  읽기 전용: 관리 서버에는 아무것도 쓰지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from '@/lib/db/prisma'
import { mapLimited } from '@/lib/moavi/bmc/status'
import { orchestratorFetch } from '@/lib/orchestrator/client'

import { HV_CONN_SELECT, HV_KINDS, hvMonitorOf } from './index'
import type { VmwMonitor } from '../vmware/monitor'

const TICK_MS = 60_000

const pct = (used: number, total: number) => (total > 0 && used >= 0 ? Math.round((used / total) * 1000) / 10 : null)

/** 현황 하나 → 엔진에 넘길 모양 */
export function externalStatusOf(id: string, m: VmwMonitor) {
  return {
    id,
    hosts: m.hosts.map(h => ({
      name: h.name,
      state: h.connection === 'notResponding' || h.connection === 'disconnected' ? 'down'
        : h.maintenance ? 'maintenance'
        : h.power === 'poweredOff' || h.power === 'standBy' ? 'off'
        : 'ok',
      cpuPct: pct(h.cpuUsedMhz, h.cpuTotalMhz),
      memPct: pct(h.memUsedBytes, h.memTotalBytes),
    })),
    datastores: m.datastores.map(d => ({ name: d.name, accessible: d.accessible, usedPct: pct(d.capacity - d.free, d.capacity) })),
  }
}

export async function relayHvAlerts() {
  const conns = await prisma.connection.findMany({ where: { type: { in: HV_KINDS } }, select: HV_CONN_SELECT })
  if (!conns.length) return
  const read = await mapLimited(conns, 4, async (c: any) => {
    try {
      return externalStatusOf(c.id, await hvMonitorOf(c))
    } catch {
      return null
    }
  })
  const connections = read.filter(Boolean)
  if (connections.length) await orchestratorFetch('/alerts/external', { method: 'POST', body: { connections }, timeout: 30_000 })
}

/** 서버 시작 때 한 번 — 1분마다 */
export function startMoaviHvAlertRelay() {
  const g = globalThis as any
  if (g.__moaviHvAlertRelay) return
  let busy = false
  g.__moaviHvAlertRelay = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      await relayHvAlerts()
    } catch (e) {
      console.warn('[moavi] hypervisor alert relay failed:', String((e as any)?.message ?? e).replace(/[\r\n]/g, ' '))
    } finally {
      busy = false
    }
  }, TICK_MS)
  g.__moaviHvAlertRelay.unref?.()
}
