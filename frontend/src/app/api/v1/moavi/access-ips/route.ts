// MOAVI 접속 허용 IP (설정 > 보안 정책) — 국가용 공통보안요구사항 2.3.1 '관리용 단말기 IP 제한'
//  등록한 IP 에서만 모든 요청 (proxy.ts 관문 — 로그인 화면·API 포함). 등록이 없으면 모두 차단이라 빈 목록은 저장할 수 없음
//  새 설치는 설치 마법사 접속 IP, 업그레이드한 설치는 첫 관리자 로그인 IP 가 자동 등록됨 (lib/moavi/auth/national.ts)
//  단일 IP 만(범위·대역·와일드카드·0.0.0.0 안 됨). 저장하는 사람의 지금 IP 가 목록에 없으면 저장 거절(스스로 잠기지 않게)
//  잘못 막혔을 때(서버 콘솔): cd /opt/moavi && docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -c "DELETE FROM moavi_access_ip_state"'
//   → 30초 안에 제한이 풀리고, 다음 관리자 로그인의 IP 가 자동 등록되면서 다시 시행
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/access-ips/ 로 복사합니다.

import { NextResponse } from "next/server"

import { withAudit } from "@/lib/audit/withAudit"
import { audit } from "@/lib/audit"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"
import {
  ACCESS_IP_MAX, accessIpEnforced, clientIpOf, listAccessIps, normalizeIp, saveAccessIps, validateAccessIps, type AccessIp,
} from "@/lib/moavi/auth/national"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)
  if (denied) return denied
  return NextResponse.json({ data: { ips: await listAccessIps(), yourIp: await clientIpOf(req), max: ACCESS_IP_MAX, enforced: await accessIpEnforced() } })
}

async function handlePut(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)
  if (denied) return denied
  const en = requestIsEnglish(req)
  const t = pick(en)
  const body = await req.json().catch(() => ({}))
  if (!Array.isArray(body?.ips)) {
    return NextResponse.json({ error: t("IP 목록이 없습니다", "The IP list is missing") }, { status: 400 })
  }
  const list: AccessIp[] = (body.ips as any[]).map((e) => ({ ip: String(e?.ip ?? "").trim(), note: String(e?.note ?? "").trim() }))
    .filter((e) => e.ip)
  const invalid = validateAccessIps(list, en)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

  const seen = new Set<string>()
  const unique = list.filter((e) => {
    const n = normalizeIp(e.ip)!
    if (seen.has(n)) return false
    seen.add(n)
    return true
  })

  if (!unique.length) {
    return NextResponse.json({
      error: t("최소 1개는 등록해야 합니다 (등록이 없으면 모든 접속이 차단됩니다)", "Keep at least one address (with none, every access is blocked)"),
      code: "E_EMPTY",
    }, { status: 400 })
  }
  {
    const mine = normalizeIp(await clientIpOf(req))
    if (!mine) {
      return NextResponse.json({
        error: t(
          "지금 접속한 IP 를 알 수 없어 저장하지 않았습니다. HTTPS(앞단 nginx)로 접속했는지, 보안 정책의 '앞단 프록시 수'가 맞는지 확인하세요.",
          "Your IP address cannot be determined, nothing was saved. Check that you came through HTTPS (the nginx in front) and the 'trusted proxies' setting.",
        ),
      }, { status: 400 })
    }
    if (!seen.has(mine)) {
      return NextResponse.json({
        error: t(`지금 접속한 IP(${mine})가 목록에 없습니다. 저장하면 바로 접속이 끊기므로 먼저 이 IP 를 넣어 주세요.`,
          `Your current IP (${mine}) is not in the list. Saving would lock you out; add it first.`),
        code: "E_SELF_LOCKOUT",
        yourIp: mine,
      }, { status: 400 })
    }
  }

  const before = await listAccessIps()
  await saveAccessIps(unique, String((await (await import("next-auth")).getServerSession((await import("@/lib/auth/config")).authOptions))?.user?.email || ""))
  await audit({
    action: "update",
    category: "security",
    resourceType: "moavi_access_ips",
    resourceId: "access_ips",
    resourceName: "Allowed access IPs",
    details: { before: before.map((e) => e.ip), after: unique.map((e) => normalizeIp(e.ip)) },
  })
  return NextResponse.json({ data: { ips: await listAccessIps() } })
}

export const PUT = withAudit({ category: "security", resourceType: "moavi_access_ips" }, handlePut)
