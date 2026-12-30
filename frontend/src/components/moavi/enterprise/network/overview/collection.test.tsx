import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'
import { elapsedTime, telemetryDetail } from '../telemetryText'
import { useCollectionSettings } from './useCollectionSettings'

const access = vi.hoisted(() => ({ push: vi.fn(), tenantId: 'default', isAdmin: true, feature: true, loading: false }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: access.push }) }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { tenantId: access.tenantId } } }) }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ isAdmin: access.isAdmin, loading: access.loading }) }))
vi.mock('@/contexts/LicenseContext', () => ({
  Features: { SFLOW_MONITORING: 'sflow_monitoring' },
  useLicense: () => ({ hasFeature: (key: string) => key === 'sflow_monitoring' && access.feature }),
}))

afterEach(() => {
  cleanup()
  Object.assign(access, { tenantId: 'default', isAdmin: true, feature: true, loading: false })
  vi.clearAllMocks()
})

describe('수집 설정', () => {
  it('설정 페이지의 sflow 탭을 연다', () => {
    renderHook(useCollectionSettings).result.current()
    expect(access.push).toHaveBeenCalledWith('/settings?tab=sflow')
  })
  it.each([{ isAdmin: false }, { tenantId: 'other' }, { feature: false }, { loading: true }])('열 수 없으면 연결을 제공하지 않는다 (%o)', (input) => {
    Object.assign(access, input)
    expect(renderHook(useCollectionSettings).result.current).toBeUndefined()
  })
  it('수신 중단 문구에 지역별 시간과 분을 쓰며 진단 세부 사항을 보존한다', () => {
    const detail = (locale: string) => telemetryDetail('node: nothing received for 20449s', locale, (value) => value + ' 동안 받지 못함')
    expect(detail('ko')).toBe('node: 5시간 40분 동안 받지 못함')
    for (const locale of ['en', 'fr', 'es', 'de', 'zh-CN']) expect(detail(locale)).toMatch(/5.+40/)
    expect(elapsedTime(59, 'ko')).toBe('59초')
    expect(elapsedTime(60, 'ko')).toBe('1분')
    expect(elapsedTime(3600, 'ko')).toBe('1시간')
    expect(elapsedTime(90100, 'ko')).toBe('1일 1시간')
    expect(elapsedTime(-1, 'ko')).toBeNull()
    expect(telemetryDetail('offline', 'ko', String)).toBe('offline')
  })
})
