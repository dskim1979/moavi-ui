// MOAVI — 국가용 ③ syslog 전달: 설정은 그대로, 안에서만 강화
//  · TLS 이고 '인증서 확인'을 끈 대상: 연결 직후 공용 확인(처음 본 인증서로 자동 고정 + 확인 필요 알림, 그 뒤 바뀌면 끊음)
//  · TLS 이고 확인을 켠 대상: 원래대로 Node 가 CA 로 확인
//  · UDP·TCP: 지금처럼 보내고 알림 종에 '암호화되지 않은 통신' 경고
import type tls from "node:tls"

import { nationalModeNow, PLAINTEXT_REFUSED, trackPeerSocket } from "@/lib/moavi/national/mode"

import { clearPlaintext, notePlaintext, verifyPeer } from "./trust"

type Dest = { name?: string; host: string; port: number; transport: string; tls?: { verify?: boolean; ca?: string | null } }

const where = (d: Dest) => `${d.host}:${d.port}`

/** 국가용 모드에서 보내지 않을 대상이면 그 까닭 (TLS 가 아님) */
export function syslogRefusal(d: Dest): Error | null {
  return d.transport !== "tls" && nationalModeNow() ? new Error(`syslog ${where(d)}: ${PLAINTEXT_REFUSED}`) : null
}

/** 보낼 때마다 (평문 경고는 10분에 한 번만 기록됨) */
export function syslogNoteTransport(d: Dest): void {
  if (d.transport === "tls") void clearPlaintext("syslog", where(d))
  else void notePlaintext("syslog", where(d), d.name || null)
}

/** TLS 연결(secureConnect) 직후 — 확인을 끈 대상만 공용 확인. 실패하면 throw (호출한 쪽이 소켓을 끊음) */
export async function syslogPeerReady(d: Dest, sock: tls.TLSSocket): Promise<void> {
  trackPeerSocket(sock)
  if (d.transport !== "tls" || d.tls?.verify !== false) return
  await verifyPeer(sock, { host: d.host, port: d.port, label: d.name ? `syslog ${d.name}` : "syslog", ca: d.tls?.ca || null, autoPin: true })
}
