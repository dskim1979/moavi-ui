// MOAVI AI 운영 도우미 — /api/v1/moavi/ai/chat
//   GET   사용 가능 여부·모델 이름 (키·주소는 내보내지 않음) — 상단 ✨ 버튼·대화 창 표시용 (설정만 읽으므로 여기서)
//   POST  { messages, locale, page: { path, title } } → { answer, steps, actions, model }
//  설정은 설정 > 인공지능 탭(settings 'ai')을 그대로 사용. 조회 전용 도구만 호출하며, 대화마다 감사 로그를 남김
//  POST 는 MOAVI 엔진과 나눠 진행 (engine-separation.md 5b-2) — AI 서버 호출·지시문·대화 진행·외부 MCP 도구·감사는 엔진,
//  MOAVI 내부 도구(사용자 권한으로 거르는 조회·운영 도구)는 여기서 실행 (lib/moavi/ai/engineChat.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ai/chat/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { getSetting } from "@/lib/db/settings"
import { openAiSecrets } from "@/lib/ai/settingsSecrets" // 기반 v1.4.13~: 저장된 AI 키는 암호화돼 있음 → 풀어서 씀
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { errText, requestIsEnglish } from "@/lib/moavi/i18n"
import { runAgentViaEngine } from "@/lib/moavi/ai/engineChat"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 180

/** 설정의 공급자별 모델 이름 (표시용) */
function modelName(s: any) {
  return s?.provider === "openai" ? s.openaiModel : s?.provider === "anthropic" ? s.anthropicModel : s?.ollamaModel
}

export async function GET() {
  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
  if (denied) return denied
  const tenantId = await getCurrentTenantId()
  const settings = openAiSecrets((await getSetting<any>("ai", tenantId)) || { enabled: false })
  // floatingButton: 설정 > 인공지능 '떠 있는 도우미 버튼 표시' (저장값이 없으면 켜짐)
  return NextResponse.json({ data: { enabled: !!settings.enabled, provider: settings.provider || null, model: settings.enabled ? modelName(settings) : null, floatingButton: (settings as any).floatingButton !== false } })
}

async function handlePost(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
    if (denied) return denied
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })

    // 외부 MCP 의 adminOnly 서버 판단(설정 관리 권한)도 여기서 해 넘김
    const tenantId = await getCurrentTenantId()
    const body = await req.json().catch(() => ({}))
    const isAdmin = !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))
    return await runAgentViaEngine(req, { userId: session.user.id, tenantId, email: session.user.email || undefined, via: "ai" }, body, { en, tenantId, isAdmin })
  } catch (e: any) {
    // 엔진이 없으면 503 (ENGINE_UNAVAILABLE)
    return NextResponse.json({ error: errText(e, en), ...(e?.code ? { code: e.code } : {}) }, { status: e?.status === 503 ? 503 : 500 })
  }
}

export const POST = withAudit({ category: "system", action: "ai.action", resourceType: "moavi_ai_chat" }, handlePost)
