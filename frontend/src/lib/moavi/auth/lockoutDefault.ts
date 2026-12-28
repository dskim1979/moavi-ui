/**
 * 로그인 잠금 기본 켜짐 — ProxCenter 1.6.1 과 같게 비밀번호 5번 틀리면 15분 잠금 (사용자 결정 2026-12-28 "기본으로").
 *
 * - 새 설치: 보안 정책 행이 아직 없으면 5회·15분으로 봄
 * - 이미 설치된 곳: 한 번만, 잠금이 꺼진 값(0)을 5 로 바꿈. 그 뒤 관리자가 0 으로 끄면 그대로 둠 (한 번 했다는 표시를 남김)
 */
import { prisma } from "@/lib/db/prisma"

export const DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS = 5
export const DEFAULT_LOGIN_LOCKOUT_MINUTES = 15
const MARK = "pc161-login-lockout-default"

let once: Promise<void> | null = null

/** 프로세스마다 한 번. 실패해도 로그인은 막지 않음 (다음 프로세스에서 다시) */
export function ensureLockoutDefault(db: any = prisma): Promise<void> {
  once ??= (async () => {
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_once (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())`).catch(() => {})
    const done = await db.$queryRawUnsafe(`SELECT 1 FROM moavi_once WHERE name = $1`, MARK) as unknown[]
    if (done.length > 0) return
    const rows = await db.$queryRawUnsafe(`SELECT 1 FROM security_policies LIMIT 1`) as unknown[]
    if (rows.length === 0) { once = null; return } // 행이 생긴 뒤 다음 호출에서 다시 (그 전에는 5회·15분으로 봄)
    await db.$executeRawUnsafe(`UPDATE security_policies SET login_max_failed_attempts = $1 WHERE login_max_failed_attempts = 0`, DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS)
    await db.$executeRawUnsafe(`UPDATE security_policies SET login_lockout_duration_minutes = $1 WHERE login_lockout_duration_minutes <= 0`, DEFAULT_LOGIN_LOCKOUT_MINUTES)
    await db.$executeRawUnsafe(`INSERT INTO moavi_once (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, MARK)
  })().catch(e => { once = null; console.error("[moavi] 로그인 잠금 기본값을 적용하지 못함:", e?.message ?? e) })
  return once
}
