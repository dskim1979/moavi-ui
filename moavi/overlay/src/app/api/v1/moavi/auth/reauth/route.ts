// MOAVI: 관리 작업 본인 확인 (TTA-26-03298 3차 결함 6)
//  POST { password, totpCode? } → { ticket, expiresIn } — 사용자 · 역할 · 세션 관리 API 가 본문 reauth.ticket 으로 받음
//  본문은 감사 기록(withAudit)에 넣지 않음: 틀린 확인은 lib/moavi/auth/adminReauth.ts 가 따로 남김
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/auth/reauth/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { issueReauthTicket } from "@/lib/moavi/auth/adminReauth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const operation = body && typeof body.operation === "string" ? body.operation.slice(0, 64) : "admin_action"
  return issueReauthTicket(body, operation)
}
