// MOAVI: 초대 · 비밀번호 재설정 링크 메일을 보낼 수 있는지 (TTA-26-03298 3차 결함 2 · 11)
//  GET → { ready, reason?, message? } — 화면이 초대 · 재설정 링크 단추를 막고 까닭을 보여 줌 (막는 것은 보내는 API 도 함)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/users/mail-ready/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { NextResponse } from "next/server"

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { requestIsEnglish } from "@/lib/moavi/i18n"
import { mailNotReadyMessage, mailReadiness } from "@/lib/moavi/auth/emailLinks"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_USERS_VIEW)
  if (denied) return denied
  const r = await mailReadiness()
  if (r.ready) return NextResponse.json({ ready: true })
  return NextResponse.json({ ready: false, reason: (r as { reason: string }).reason, message: mailNotReadyMessage((r as { reason: string }).reason, requestIsEnglish(req)) })
}
