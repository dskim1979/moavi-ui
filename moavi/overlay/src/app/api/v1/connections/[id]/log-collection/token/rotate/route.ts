export const dynamic = 'force-dynamic'
// MOAVI: POST  방화벽 로그 전달기 토큰 재발급 (국가용 1.3.3) — 엔진이 새 토큰을 만들고(암호화 저장)
//        설치된 노드에 새 설정을 다시 깔아 줌. 옛 토큰으로 붙어 있던 연결은 끊김
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/... 로 복사합니다. 수정은 moavi/overlay 에서.
import { NextRequest } from 'next/server'

import { withAudit } from '@/lib/audit/withAudit'
import { relayLogCollection } from '@/lib/logCollection/relay'
import { denyIaasTenant } from '@/lib/tenant/iaasGuard'

async function handlePost(request: NextRequest, ctx: { params: Promise<{ id: string }> | { id: string } }) {
  const iaasDenied = await denyIaasTenant()

  if (iaasDenied) return iaasDenied
  const { id } = await Promise.resolve(ctx.params)

  return relayLogCollection(request, id, { method: 'POST', path: () => '/token/rotate', write: true })
}

// 감사 로그: 연결 변경 (전달기 토큰 재발급)
export const POST = withAudit({ category: 'connections', action: 'update', resourceType: 'connection', resourceParam: 'id' }, handlePost)
