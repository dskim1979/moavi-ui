// 국가용 5.1.2 — 버전·빌드 번호 (overlay lib/moavi/version.ts)
import { afterEach, describe, expect, it, vi } from 'vitest'

async function load(env: Record<string, string>) {
  vi.resetModules()
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)

  return import('@/lib/moavi/version')
}

afterEach(() => vi.unstubAllEnvs())

describe('버전·빌드 번호', () => {
  it('정식 릴리스: 번호 그대로 + 빌드 일시·짧은 커밋', async () => {
    const v = await load({ NEXT_PUBLIC_APP_VERSION: '1.1.0', NEXT_PUBLIC_BUILD_DATE: '20261215.0905', NEXT_PUBLIC_GIT_SHA: 'bb3847015106abcdef' })

    expect(v.MOAVI_VERSION_LABEL).toBe('1.1.0')
    expect(v.MOAVI_BUILD_ID).toBe('20261215.0905-bb38470')
    expect(v.MOAVI_VERSION_FULL).toBe('1.1.0 · 20261215.0905-bb38470')
  })

  it('정식이 아닌 빌드는 정식 번호를 빌려 쓰지 않음', async () => {
    expect((await load({ NEXT_PUBLIC_APP_VERSION: 'dev', NEXT_PUBLIC_BUILD_DATE: '', NEXT_PUBLIC_GIT_SHA: '' })).MOAVI_VERSION_FULL).toBe('1.2.0-dev · local')
    expect((await load({ NEXT_PUBLIC_APP_VERSION: 'test-vmware', NEXT_PUBLIC_BUILD_DATE: '20261215.0905', NEXT_PUBLIC_GIT_SHA: '1234567890' })).MOAVI_VERSION_LABEL).toBe('1.2.0-test-vmware')
  })

  it('같은 번호라도 다른 빌드는 다른 값', async () => {
    const a = (await load({ NEXT_PUBLIC_APP_VERSION: '1.1.0', NEXT_PUBLIC_BUILD_DATE: '20261215.0905', NEXT_PUBLIC_GIT_SHA: 'aaaaaaa1' })).MOAVI_VERSION_FULL
    const b = (await load({ NEXT_PUBLIC_APP_VERSION: '1.1.0', NEXT_PUBLIC_BUILD_DATE: '20261216.0100', NEXT_PUBLIC_GIT_SHA: 'bbbbbbb2' })).MOAVI_VERSION_FULL

    expect(a).not.toBe(b)
  })
})
