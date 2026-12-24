import { describe, expect, it } from 'vitest'

// @ts-ignore — JSX module without types
import { MOAVI_AUDIT_EMPTY, moaviActionCodes, moaviAuditEnd, moaviAuditParams } from './MoaviAuditFilters'

describe('audit filters (MOAVI)', () => {
  it('the end minute is included up to its last millisecond', () => {
    const end = moaviAuditEnd('2026-12-24T14:30')
    expect(end.getTime() - new Date('2026-12-24T14:30').getTime()).toBe(59_999)
    const withSeconds = moaviAuditEnd('2026-12-24T14:30:15')
    expect(withSeconds.getTime() - new Date('2026-12-24T14:30:15').getTime()).toBe(999)
    expect(moaviAuditEnd('nope')).toBeNull()
  })

  it('leaves out a period that is not a date instead of throwing', () => {
    const p = moaviAuditParams(new URLSearchParams(), { ...MOAVI_AUDIT_EMPTY, from: 'bad', to: 'worse' }, [])
    expect(p.get('startDate')).toBeNull()
    expect(p.get('endDate')).toBeNull()
  })

  it('finds the action codes whose shown name contains the typed text', () => {
    const keys = { login: 'k.login', login_failed: 'k.loginFailed', delete: 'k.delete' }
    const names: Record<string, string> = { 'k.login': '로그인', 'k.loginFailed': '로그인 실패', 'k.delete': '삭제' }
    const t = (k: string) => names[k]
    expect(moaviActionCodes('로그인', t, keys)).toEqual(['login', 'login_failed'])
    expect(moaviActionCodes('  ', t, keys)).toEqual([])
    const p = moaviAuditParams(new URLSearchParams(), { ...MOAVI_AUDIT_EMPTY, action: '삭제' }, [], (term: string) => moaviActionCodes(term, t, keys))
    expect(p.get('actionText')).toBe('삭제')
    expect(p.get('actionCodes')).toBe('delete')
  })
})
