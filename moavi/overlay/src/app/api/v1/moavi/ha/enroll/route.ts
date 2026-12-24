// MOAVI 관리 서버 이중화 — 대기 서버가 일회용 등록 코드로 묶음을 받는 곳 (로그인 없음, 서버 도구 moavi-ha join 만 부름)
//  POST { token, op: 'fetch' | 'progress' | 'done' | 'fail', text? }
//   · token = sha256('moavi-ha-auth:' + 코드의 비밀값) — DB 에는 그 sha256 만 있음 (코드·비밀값은 DB 에 남지 않음)
//   · 요청 IP 가 주 서버 구성 때 적은 대기 서버 IP 와 같아야 함 (프록시가 넣는 x-moavi-peer)
//   · fetch 는 한 번만: 내주는 즉시 DB 의 묶음을 지움. 만료(30분)·5번 틀리면 못 씀
//   · 묶음은 코드의 비밀값으로만 풀리는 암호문 (+HMAC) — 이 라우트도 풀 수 없음
//   · progress·done·fail 은 묶음을 받은 뒤 2시간 동안 진행 상황만 (주 서버 화면에 보임)
//  proxy.ts 의 공개 API·접속 허용 IP 예외에 이 경로만 들어 있음 (moavi/scripts/rebrand-moavi.py)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ha/enroll/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from 'next/server'

import { audit } from '@/lib/audit'
import { prisma } from '@/lib/db/prisma'
import { isToken, tokenHash } from '@/lib/moavi/ha/jobs'
import { clientIpOfHeaders } from '@/lib/moavi/auth/national'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const db = prisma as any
const no = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store' } })

async function note(ip: string | null, name: string, ok: boolean, details: Record<string, unknown>, err?: string) {
  await audit({
    action: 'update', category: 'settings' as any, resourceType: 'ha', resourceId: 'moavi-ha-enroll', resourceName: name,
    status: ok ? 'success' : 'failure', errorMessage: err, ipAddress: ip ?? undefined,
    userId: 'system:moavi-ha', userEmail: `standby@${ip ?? 'unknown'}`, details,
  }).catch(() => {})
}

export async function POST(req: Request) {
  const ip = await clientIpOfHeaders(name => req.headers.get(name))
  const body = (await req.json().catch(() => ({}))) as { token?: unknown; op?: unknown; text?: unknown; version?: unknown; node?: unknown }
  const op = typeof body.op === 'string' ? body.op : ''
  if (!isToken(body.token) || !['fetch', 'progress', 'done', 'fail'].includes(op)) return no('bad request', 400)
  const exists: any[] = await db.$queryRawUnsafe(`SELECT to_regclass('moavi_ha_enroll') IS NOT NULL AS ok`)
  if (exists?.[0]?.ok !== true) return no('not found', 404)

  const rows: any[] = await db.$queryRawUnsafe(
    `SELECT id, job_id, peer, blob, version, expires_at < now() AS expired, used_at, used_at > now() - interval '2 hours' AS recent, fails FROM moavi_ha_enroll WHERE token_hash = $1`,
    tokenHash(body.token))
  const r = rows[0]
  if (!r) {
    // 틀린 토큰: 살아 있는 코드의 실패 횟수만 올림 (5번이면 서버 도구가 묶음을 지움)
    await db.$executeRawUnsafe(`UPDATE moavi_ha_enroll SET fails = fails + 1 WHERE id = (SELECT id FROM moavi_ha_enroll WHERE blob <> '' ORDER BY id DESC LIMIT 1)`).catch(() => {})
    await note(ip, '등록 코드 거절', false, { op, reason: 'token' }, '맞지 않는 등록 코드')
    return no('등록 코드가 맞지 않습니다', 403)
  }
  if (!ip || ip !== r.peer) {
    await note(ip, '등록 코드 거절', false, { op, reason: 'ip', expected: r.peer, got: ip }, '등록한 대기 서버 IP 가 아님')
    return no(`이 서버의 IP(${ip ?? '알 수 없음'})가 주 서버에 적은 대기 서버 IP(${r.peer})와 다릅니다`, 403)
  }

  if (op === 'fetch') {
    if (r.used_at) return no('이미 쓴 등록 코드입니다 — 주 서버 화면에서 새 코드를 만드세요', 410)
    if (r.expired || !r.blob || Number(r.fails) >= 5) return no('등록 코드가 만료되었습니다 — 주 서버 화면에서 새 코드를 만드세요', 410)
    // 버전이 다르면 대기 서버가 묶음을 받아도 쓰지 못함 → 코드를 쓰기 전에 거절 (같은 코드로 업그레이드 뒤 다시 할 수 있게)
    //  (version 을 보내지 않는 예전 도구는 예전처럼 대기 서버가 비교)
    if (typeof body.version === 'string' && r.version && body.version !== String(r.version)) {
      const v = body.version.replace(/[^0-9A-Za-z.+-]/g, '').slice(0, 32)
      await note(ip, '등록 코드 거절', false, { op, reason: 'version', expected: r.version, got: v }, 'MOAVI 버전이 다름')
      return no(`주 서버(${r.version})와 이 서버(${v || '알 수 없음'})의 MOAVI 버전이 다릅니다 — 같은 버전으로 설치(업그레이드)한 뒤 같은 코드로 다시 하세요 (코드는 아직 쓰지 않았습니다)`, 409)
    }
    // 한 번만: 같은 행을 동시에 두 번 받지 못하게 used_at 이 비어 있을 때만 바꾸고 묶음을 지움
    const got: any[] = await db.$queryRawUnsafe(
      `UPDATE moavi_ha_enroll e SET used_at = now(), blob = '', progress = '묶음을 내줌 — 대기 서버 구성 중' , progress_at = now()
         FROM (SELECT id, blob FROM moavi_ha_enroll WHERE id = $1 FOR UPDATE) o WHERE e.id = o.id AND e.used_at IS NULL RETURNING o.blob`, r.id)
    if (!got[0]?.blob) return no('이미 쓴 등록 코드입니다', 410)
    await note(ip, '대기 서버가 등록 코드로 묶음을 받음', true, { job: Number(r.job_id), node: typeof body.node === 'string' ? body.node.slice(0, 64) : undefined, version: body.version })
    return new NextResponse(`MOAVI-HA-ENROLL 1\nversion ${r.version}\nblob ${got[0].blob}\n`, {
      status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  if (!r.used_at || r.recent !== true) return no('진행 상황을 받을 수 없는 코드입니다', 410)
  const text = (typeof body.text === 'string' ? body.text : '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 400)
  await db.$executeRawUnsafe(`UPDATE moavi_ha_enroll SET progress = $2, progress_at = now(), done = (done OR $3) WHERE id = $1`, r.id, text || op, op === 'done')
  if (op !== 'progress') await note(ip, op === 'done' ? '대기 서버 연결 완료' : '대기 서버 연결 실패', op === 'done', { job: Number(r.job_id), text }, op === 'fail' ? text : undefined)
  return NextResponse.json({ ok: true }, { headers: { 'cache-control': 'no-store' } })
}
