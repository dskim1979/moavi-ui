// MOAVI VM 배포 — /api/v1/moavi/deploy  (화면: 자원 관리 > VM 배포)
//   GET                         요청 목록 (+ canApprove)
//   GET  ?options=1[&connId=]   선택지: 클러스터별 템플릿·ISO·저장소·네트워크·노드
//   POST ?action=plan           계획 미리보기 (저장 안 함) → { spec, placement, warnings }
//   POST                        배포 요청 등록 (승인 대기)
//   POST ?action=approve&id=    승인 { password? } → 바로 실행
//   POST ?action=reject&id=     반려 { reason? }
//  권한: 요청 = VM 생성 권한, 승인·반려 = 설정 관리 + VM 생성 권한. provider 테넌트만. 삭제 API 없음
//  선택지·계획·요청·승인·실행·감사는 MOAVI 엔진 (moavi/docs/engine-separation.md 5b-2) — 여기서는 권한·범위만 판단해 넘김
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/deploy/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { getPrincipal } from "@/lib/auth/principal"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { errText, pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { DEPLOY_TENANT, deployScope } from "@/lib/moavi/scope"
import { engineRelay } from "@/lib/moavi/engineProxy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

type Who = { denied?: Response; user?: { userId: string; email?: string }; canApprove?: boolean; tenantId?: string }

async function who(req: Request): Promise<Who> {
  const denied = await checkPermission(PERMISSIONS.VM_CREATE)
  if (denied) return { denied }
  const t = pick(requestIsEnglish(req))
  if ((await getCurrentTenantId()) !== DEPLOY_TENANT) {
    return { denied: NextResponse.json({ error: t("VM 배포는 기본(provider) 테넌트에서만 쓸 수 있습니다", "VM deployment is only available in the default (provider) tenant") }, { status: 403 }) }
  }
  const p = await getPrincipal()
  const u = p.ok ? p.principal : undefined
  if (!u?.userId || u.kind !== "session") return { denied: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) }
  const canApprove = !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))
  return { user: { userId: u.userId, email: u.userEmail }, canApprove, tenantId: u.tenantId }
}

// 범위 계산 실패 (엔진이 없으면 503 ENGINE_UNAVAILABLE)
const fail = (e: any, en: boolean) => NextResponse.json({ error: errText(e, en), ...(e?.code ? { code: e.code } : {}) }, { status: e?.status === 503 ? 503 : 400 })

export async function GET(req: NextRequest) {
  const w = await who(req)
  if (w.denied) return w.denied
  const sp = req.nextUrl.searchParams
  if (!sp.get("options")) return engineRelay(req, "/moavi/deploy", { canApprove: w.canApprove })
  try {
    return await engineRelay(req, "/moavi/deploy", await deployScope({ userId: w.user!.userId, tenantId: w.tenantId! }, sp.get("connId") || undefined))
  } catch (e: any) {
    return fail(e, requestIsEnglish(req))
  }
}

async function handlePost(req: NextRequest) {
  const en = requestIsEnglish(req)
  const w = await who(req)
  if (w.denied) return w.denied
  const act = req.nextUrl.searchParams.get("action") || ""
  const base = { en, user: w.user, canApprove: w.canApprove }
  if (act === "approve" || act === "reject") return engineRelay(req, "/moavi/deploy", base)
  try {
    return await engineRelay(req, "/moavi/deploy", { ...base, ...(await deployScope({ userId: w.user!.userId, tenantId: w.tenantId! })) })
  } catch (e: any) {
    return fail(e, en)
  }
}

export const POST = withAudit({ category: "vms", resourceType: "moavi_deploy" }, handlePost)
