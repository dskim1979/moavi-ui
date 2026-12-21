// MOAVI 국가용 ③ — 연결 등록·주소 변경 때 서버 인증서를 관리자에게 확인받는 관문
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/peertls/ 로 복사합니다. 수정은 moavi/overlay 에서.
//
//  등록 API 가 저장 전에 서버에 붙어 보기 전에 부름:
//   · 공인·등록 CA 로 확인되거나 이미 고정한 지문과 같으면 통과
//   · 아니면 409 { code: "TLS_UNTRUSTED", tls: 인증서 정보 } — 등록 창이 지문·주체·유효기간을 보여 주고
//     관리자가 "이 인증서를 신뢰"를 누르면 같은 요청을 tlsFingerprint 와 함께 다시 보냄 → 지문이 같으면 고정(confirmed)하고 통과
//  인증서를 읽지 못하면(주소·네트워크 문제) 통과시켜 원래 등록 검사가 오류를 알리게 함
//  http:// 주소는 그대로 저장하고 알림 종에 '암호화되지 않은 통신' 경고 (기능은 바꾸지 않음)
//  국가용 모드: http:// 와 만료된 인증서는 거절, '인증서 확인 안 함'은 없는 것으로 보고 늘 확인받음

import { NextResponse } from "next/server"

import { isPlainExternalUrl, nationalMode } from "@/lib/moavi/national/mode"

import { allowAutoPin, confirmPin, getPin, hostKey, notePlaintext, probeCertificate, targetOfUrl, certExpired, type CertInfo } from "./trust"

/** 연결 종류별 기본 포트 (주소에 포트가 없을 때) */
export function defaultTlsPort(type: string | null | undefined): number {
  if (type === "pve") return 8006
  if (type === "pbs") return 8007
  if (type === "nutanix") return 9440
  if (type === "hyperv") return 5986
  return 443
}

export type TlsPromptInfo = {
  host: string
  port: number
  fingerprint: string
  subject: string
  issuer: string
  notBefore: string
  notAfter: string
  selfSigned: boolean
  /** 지금 고정된 지문 (있는데 다르면 인증서가 바뀐 것) */
  pinned: string | null
}

function promptInfo(host: string, port: number, cert: CertInfo, pinned: string | null): TlsPromptInfo {
  return { host, port, fingerprint: cert.fingerprint, subject: cert.subject, issuer: cert.issuer, notBefore: cert.notBefore, notAfter: cert.notAfter, selfSigned: cert.selfSigned, pinned }
}

export async function sessionEmail(): Promise<string> {
  try {
    const { getServerSession } = await import("next-auth")
    const { authOptions } = await import("@/lib/auth/config")
    return String((await getServerSession(authOptions))?.user?.email || "")
  } catch {
    return ""
  }
}

export async function connectionTlsGate(args: {
  url: string | null | undefined
  type: string | null | undefined
  /** 등록 창에서 관리자가 확인한 지문 */
  fingerprint?: unknown
  connectionId?: string | null
  label?: string | null
  en?: boolean
  /** 설정의 '인증서 확인 안 함'이 켜짐 — 예전처럼 바로 저장, 안에서 처음 본 인증서를 자동 고정 + 확인 필요 알림 */
  insecure?: boolean
}): Promise<Response | null> {
  const national = await nationalMode()
  if (national && isPlainExternalUrl(args.url)) {
    return NextResponse.json({
      error: args.en ? "National mode: use an https:// address (unencrypted connections are not allowed)" : "국가용 모드에서는 https:// 주소만 쓸 수 있습니다 (암호화되지 않은 연결은 막음)",
      code: "PLAINTEXT_URL",
    }, { status: 400 })
  }
  // http:// 연결 주소: 동작은 그대로, 경고만 (XCP-ng XO 처럼 http 로만 되는 곳)
  if (args.url && /^http:\/\//i.test(args.url)) {
    try {
      const u = new URL(args.url)
      await notePlaintext("connection", u.host, args.label ?? null)
    } catch { /* 주소 오류는 원래 검사가 알림 */ }
    return null
  }
  if (!args.url || !/^https:\/\//i.test(args.url)) return null
  let host: string, port: number
  try {
    ;({ host, port } = targetOfUrl(args.url, defaultTlsPort(args.type)))
  } catch {
    return null
  }
  if (args.insecure && !national) {
    await allowAutoPin(`h:${hostKey(host, port)}`)
    if (args.connectionId) await allowAutoPin(args.connectionId)
    return null
  }
  let probe: Awaited<ReturnType<typeof probeCertificate>>
  try {
    probe = await probeCertificate({ host, port })
  } catch {
    return null // 인증서를 읽지 못함 — 원래 등록 검사가 연결 오류를 알림
  }
  if (probe.caVerified) return null
  const pin = await getPin(host, port)
  if (national && certExpired(probe.cert.notAfter)) {
    return NextResponse.json({
      error: args.en ? `The certificate of ${host}:${port} has expired — replace it on the server first` : `${host}:${port} 의 인증서 유효기간이 지났습니다 — 서버의 인증서를 먼저 새로 바꾸세요`,
      code: "TLS_EXPIRED",
    }, { status: 400 })
  }
  if (pin?.fingerprint && pin.fingerprint === probe.cert.fingerprint && (!national || (pin.source === "admin" && pin.confirmedAt))) return null

  const given = typeof args.fingerprint === "string" ? args.fingerprint : ""
  if (given) {
    try {
      await confirmPin({
        target: { host, port, connectionId: args.connectionId ?? null, label: args.label ?? null },
        fingerprint: given,
        by: (await sessionEmail()) || "unknown",
        certPem: probe.cert.pem,
      })
      return null
    } catch (e: any) {
      return NextResponse.json({
        error: String(e?.message ?? e),
        code: "TLS_UNTRUSTED",
        tls: promptInfo(host, port, probe.cert, pin?.fingerprint ?? null),
      }, { status: 409 })
    }
  }
  const changed = !!pin?.fingerprint
  return NextResponse.json({
    error: args.en
      ? (changed
        ? `The certificate of ${host}:${port} differs from the pinned one — confirm the new fingerprint to continue`
        : `The certificate of ${host}:${port} is not issued by a trusted CA — confirm its fingerprint to trust it`)
      : (changed
        ? `${host}:${port} 의 인증서가 고정된 인증서와 다릅니다 — 새 지문을 확인해야 계속할 수 있습니다`
        : `${host}:${port} 의 인증서는 신뢰하는 CA 가 발급한 것이 아닙니다 — 지문을 확인하고 신뢰해야 연결합니다`),
    code: "TLS_UNTRUSTED",
    tls: promptInfo(host, port, probe.cert, pin?.fingerprint ?? null),
  }, { status: 409 })
}

/** 등록 뒤: 그 주소의 고정 지문에 연결 ID·이름을 붙임 (화면 표시·연결 삭제 때 정리용) */
export async function attachPinToConnection(url: string | null | undefined, type: string | null | undefined, connectionId: string, label: string | null): Promise<void> {
  if (!url || !/^https:\/\//i.test(url)) return
  try {
    const { host, port } = targetOfUrl(url, defaultTlsPort(type))
    const { prisma } = await import("@/lib/db/prisma")
    const { ensureTlsTables, invalidateTlsCache } = await import("./trust")
    await ensureTlsTables()
    await prisma.$executeRawUnsafe(`UPDATE moavi_tls_pins SET connection_id = $3, label = $4 WHERE host = $1 AND port = $2`, host.toLowerCase(), port, connectionId, label)
    invalidateTlsCache()
  } catch {}
}

export { hostKey }
