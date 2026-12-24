import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { formatAlertValue } from '@/lib/alerts/formatAlertValue'

// Discussion #875: a stale-snapshot alert showed "8.789080648219757days" in the
// mail and "8.789080648219757%" in the dashboard dialogs.
describe('formatAlertValue', () => {
  // 영어 화면 (아래 MOAVI 한국어 시험은 따로)
  beforeEach(() => { vi.stubGlobal('document', { cookie: 'NEXT_LOCALE=en', documentElement: { lang: 'en' } }) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('rounds to one decimal and spaces a word unit', () => {
    expect(formatAlertValue(8.789080648219757, 'days')).toBe('8.8 days')
    expect(formatAlertValue(12.34, 'min')).toBe('12.3 min')
    expect(formatAlertValue(147, 'ms')).toBe('147 ms')
  })

  it('drops a trailing .0 so a threshold reads as an integer', () => {
    expect(formatAlertValue(7, 'days')).toBe('7 days')
    expect(formatAlertValue(90.0, '%')).toBe('90%')
  })

  it('glues a percentage to its number', () => {
    expect(formatAlertValue(85.25, '%')).toBe('85.3%')
  })

  it('prints the bare number when the alert has no unit', () => {
    expect(formatAlertValue(3)).toBe('3')
    expect(formatAlertValue(3, null)).toBe('3')
    expect(formatAlertValue(3, '')).toBe('3')
  })

  it('returns null when there is nothing to show', () => {
    expect(formatAlertValue(undefined, '%')).toBeNull()
    expect(formatAlertValue(null, '%')).toBeNull()
    expect(formatAlertValue(Number.NaN, '%')).toBeNull()
    expect(formatAlertValue('12', '%')).toBeNull()
  })
})

describe('formatAlertValue (MOAVI 한국어 화면)', () => {
  beforeEach(() => { vi.stubGlobal('document', { cookie: 'NEXT_LOCALE=ko', documentElement: { lang: 'ko' } }) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('단위를 한국어로', () => {
    expect(formatAlertValue(10, 'days')).toBe('10일')
    expect(formatAlertValue(2, 'paths')).toBe('경로 2개')
    expect(formatAlertValue(1, 'links')).toBe('링크 1개')
    expect(formatAlertValue(3, 'disks')).toBe('디스크 3개')
    expect(formatAlertValue(12, 'min')).toBe('12분')
    expect(formatAlertValue(5, 'h')).toBe('5시간')
    expect(formatAlertValue(147, 'ms')).toBe('147 ms')
    expect(formatAlertValue(90, '%')).toBe('90%')
  })

  it('초는 읽기 쉬운 길이로', () => {
    expect(formatAlertValue(45, 's')).toBe('45초')
    expect(formatAlertValue(270614, 's')).toBe('3일 3시간')
    expect(formatAlertValue(3600, 's')).toBe('1시간')
  })

  it('모르는 단위는 그대로', () => {
    expect(formatAlertValue(4, '°C')).toBe('4 °C')
  })
})
