// MOAVI 쿠버네티스 — ws-proxy 가 한 번 쓰는 번호를 파드 터미널의 접속 정보로 바꾸는 내부 경로 (APP_SECRET 확인)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/internal/kube/consume/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { takeSingleUse } from "@/lib/console/session"
import { requireInternalCaller } from "@/lib/internal-auth"

export const runtime = "nodejs"

export async function POST(req: Request) {
  const denied = requireInternalCaller(req)
  if (denied) return denied
  const { sessionId } = await req.json().catch(() => ({}))
  const s = typeof sessionId === "string" ? takeSingleUse(sessionId) : null

  return s?.protocols ? NextResponse.json(s) : NextResponse.json({ error: "Session not found/expired" }, { status: 404 })
}
