// MOAVI VMware 콘솔 — ws-proxy 가 1회용 세션 번호를 중계 대상(ESXi 웹소켓 주소·인증서 지문)으로 바꾸는 내부 경로 (APP_SECRET 확인)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/internal/vmconsole/consume/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { consumeVmwareConsoleSession } from '@/app/api/v1/moavi/hv/[id]/vms/[vmid]/console/route'
import { requireInternalCaller } from '@/lib/internal-auth'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const denied = requireInternalCaller(req)
  if (denied) return denied
  const { sessionId } = await req.json().catch(() => ({}))
  if (!sessionId) return NextResponse.json({ error: 'Missing sessionId' }, { status: 400 })
  const s = consumeVmwareConsoleSession(String(sessionId))
  if (!s) return NextResponse.json({ error: 'Session not found/expired' }, { status: 404 })
  return NextResponse.json(s)
}
