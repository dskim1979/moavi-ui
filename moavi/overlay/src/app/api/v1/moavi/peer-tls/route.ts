// MOAVI 서버 인증서 (설정 > 접속 · 인증서 > 서버 인증서) — 국가용 1.1.3·3.1.3 외부 서버 상대 인증
//  GET  : 고정한 서버 인증서(확인됨·자동 고정·승인 대기·만료)와 등록한 CA 인증서
//  POST : { action: "confirm", host, port, fingerprint, pending? } 지문 확인·승인 (지금 서버 인증서와 같아야 함, pending 이면 대기 중인 인증서로)
//         { action: "remove", host, port }  고정 지우기 (다음 연결 때 다시 확인 필요)
//         { action: "add_ca", name, pem }   기관 CA 인증서 등록 — 이 CA 가 발급한 서버는 지문 없이 연결
//         { action: "remove_ca", id }
//  모든 조작은 감사 기록 (tls_pin_confirm·tls_pin_remove·tls_ca_add·tls_ca_remove)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/peer-tls/ 로 복사합니다.

import { NextResponse } from "next/server"
import { withAudit } from '@/lib/audit/withAudit'

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { addCa, certExpired, certInfoFromPem, confirmPin, expiredUnreviewed, getPin, listCas, listPins, removeCa, removePin } from "@/lib/moavi/peertls/trust"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function who(): Promise<string> {
  try {
    const { getServerSession } = await import("next-auth")
    const { authOptions } = await import("@/lib/auth/config")
    return String((await getServerSession(authOptions))?.user?.email || "unknown")
  } catch {
    return "unknown"
  }
}

export async function GET() {
  const denied = await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)
  if (denied) return denied
  const [pins, cas] = await Promise.all([listPins(), listCas()])
  return NextResponse.json({
    data: {
      pins: pins.map((p) => ({
        host: p.host, port: p.port, label: p.label, connectionId: p.connectionId,
        fingerprint: p.fingerprint, subject: p.subject, issuer: p.issuer, notAfter: p.notAfter,
        source: p.source, confirmedAt: p.confirmedAt, confirmedBy: p.confirmedBy,
        pendingFingerprint: p.pendingFingerprint, pendingSeenAt: p.pendingSeenAt,
        pending: p.pendingCertPem ? (() => { try { const c = certInfoFromPem(p.pendingCertPem!); return { subject: c.subject, issuer: c.issuer, notAfter: c.notAfter, selfSigned: c.selfSigned } } catch { return null } })() : null,
        expired: certExpired(p.notAfter),
        state: p.pendingFingerprint ? "pending" : expiredUnreviewed(p) ? "expired" : p.fingerprint && !p.confirmedAt ? "auto" : p.fingerprint ? "confirmed" : "none",
        firstSeenAt: p.firstSeenAt, lastUsedAt: p.lastUsedAt,
      })),
      cas,
    },
  })
}

async function handlePost(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)
  if (denied) return denied
  const en = requestIsEnglish(req)
  const t = pick(en)
  const body = await req.json().catch(() => ({} as any))
  const by = await who()
  try {
    switch (body?.action) {
      case "confirm": {
        const host = String(body.host || "").trim().toLowerCase()
        const port = Number(body.port)
        if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
          return NextResponse.json({ error: t("서버 주소가 올바르지 않습니다", "Invalid server address") }, { status: 400 })
        }
        const pin = await getPin(host, port)
        // 승인 대기 인증서를 승인할 때는 그때 받은 인증서로 (지금 서버가 같은 인증서를 쓰는지는 다음 연결 때 확인)
        const certPem = body.pending && pin?.pendingCertPem ? pin.pendingCertPem : null
        const cert = await confirmPin({
          target: { host, port, connectionId: pin?.connectionId ?? null, label: pin?.label ?? null },
          fingerprint: String(body.fingerprint || ""),
          by,
          certPem,
        })
        return NextResponse.json({ data: { fingerprint: cert.fingerprint } })
      }
      case "remove": {
        await removePin(String(body.host || "").toLowerCase(), Number(body.port), by)
        return NextResponse.json({ data: { ok: true } })
      }
      case "add_ca": {
        const name = String(body.name || "").trim()
        const pem = String(body.pem || "").trim()
        if (!name || !pem) return NextResponse.json({ error: t("이름과 CA 인증서(PEM)를 넣으세요", "Enter a name and the CA certificate (PEM)") }, { status: 400 })
        return NextResponse.json({ data: await addCa(name, pem, by) })
      }
      case "remove_ca": {
        await removeCa(String(body.id || ""), by)
        return NextResponse.json({ data: { ok: true } })
      }
      default:
        return NextResponse.json({ error: t("알 수 없는 요청입니다", "Unknown action") }, { status: 400 })
    }
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 400 })
  }
}

// MOAVI: 성공한 작업은 위에서 스스로 감사 기록을 남김 — 권한 거절·검사 실패·오류처럼 그 전에 끝난 요청은 withAudit 이 실패로 남김
export const POST = withAudit({ category: 'security', resourceType: 'peer_tls' }, handlePost)
