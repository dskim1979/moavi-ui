import { describe, expect, it } from 'vitest'

import { viewOf } from './MoaviTopologyTabs'

describe('viewOf', () => {
  it('주소 값 → 탭, 예전 지도(geo)·모르는 값은 구성도', () => {
    expect(viewOf('network')).toBe('network')
    expect(viewOf('ipam')).toBe('ipam')
    expect(viewOf('geo')).toBe('infra')
    expect(viewOf(null)).toBe('infra')
    expect(viewOf('x')).toBe('infra')
  })
})
