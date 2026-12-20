import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { isAlarmTitle } from './alarmTitle'

const src = (p: string) => readFileSync(join(process.cwd(), 'src', p), 'utf8')

describe('탭 제목', () => {
  it('경보가 쓴 제목만 가려냄 (작업 알림·일반 제목은 기본 제목으로 씀)', () => {
    expect(isAlarmTitle('🔴 위험 경보 27건')).toBe(true)
    expect(isAlarmTitle('🟠 3 alert(s)')).toBe(true)
    for (const t of ['MOAVI', '', '⏳ 백업 (web-01) · MOAVI', '🔔 새 작업 · MOAVI']) expect(isAlarmTitle(t)).toBe(false)
  })

  it('MoaviAlarm 의 경보 제목은 모두 가려낼 수 있음', () => {
    const titles = [...src('components/moavi/MoaviAlarm.jsx').matchAll(/title(?:Crit|Warn): n => `([^`]+)`/g)].map(m => m[1])
    expect(titles.length).toBeGreaterThanOrEqual(4)
    for (const t of titles) expect(isAlarmTitle(t)).toBe(true)
  })

  it("로그인 화면 제목이 'Login' 이 아님 — 로그인 뒤 탭에 남던 것", () => {
    for (const p of ['login/page.tsx', 'login/[slug]/page.tsx', 'access/page.tsx']) {
      expect(src(`app/(blank-layout-pages)/${p}`)).toContain("title: 'MOAVI'")
    }
  })
})
