// src/lib/moavi/pve/sharedGuestStatus.ts
// VM·CT 상세가 5초마다 읽는 /status/current 를 여러 화면이 같이 쓰고, pvedaemon 슬롯 안에서만 보냄.
//
// status/current 는 PVE 가 pvedaemon(노드마다 작업자 3개)으로 넘기는 '보호된' 호출. ProxCenter 는 에이전트 호출 등에는
// 노드당 2개 제한(daemonSlots)을 두지만 이 라우트는 제한 없이 보냈고, 브라우저마다 따로 불렀음 (TTA GS 2026-12-14).
import { pveFetch } from '@/lib/proxmox/client'
import { daemonNodeKey, withDaemonSlot } from '@/lib/proxmox/daemonSlots'

import { SHARE_TTL, sharedPveRead } from './sharedRead'

/** 슬롯을 이보다 오래 기다리면 보내지 않음 (화면은 다음 폴링에 다시 읽음) */
export const GUEST_STATUS_SLOT_WAIT_MS = 8_000

export function readGuestStatusShared(conn: any, connId: string, node: string, type: string, vmid: string): Promise<any> {
  const path = `/nodes/${encodeURIComponent(node)}/${encodeURIComponent(type)}/${encodeURIComponent(vmid)}/status/current`

  return sharedPveRead(`${connId}${path}`, SHARE_TTL.liveStatus, () =>
    withDaemonSlot(daemonNodeKey(conn, node), () => pveFetch<any>(conn, path), { deadline: Date.now() + GUEST_STATUS_SLOT_WAIT_MS }),
  )
}
