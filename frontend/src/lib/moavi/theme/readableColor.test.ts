import { describe, expect, it } from 'vitest'

import primaryColorConfig from '@configs/primaryColorConfig'

import { FILL_WHITE_MIN, MOAVI_DARK_BACKGROUNDS, MOAVI_STATUS_BASE, contrastRatio, readableOn, readablePaletteColor, textOnFill } from './readableColor'

const LIGHT = ['#FFFFFF', '#E9EDF3']
const worst = (c: string, bgs: string[]) => Math.min(...bgs.map(b => contrastRatio(c, b)))

describe('readableColor', () => {
  it('대비 계산: 검정·흰색은 21', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0)
    expect(contrastRatio('#FFF', '#FFFFFF')).toBeCloseTo(1, 5)
  })

  it('이미 충분하면 색을 바꾸지 않음', () => {
    expect(readableOn('#0F172A', LIGHT)).toBe('#0F172A')
  })

  it('라이트 바탕에서는 진하게, 다크 바탕에서는 밝게', () => {
    const l = readableOn('#16A34A', LIGHT)
    const d = readableOn('#1668E3', MOAVI_DARK_BACKGROUNDS)

    expect(worst(l, LIGHT)).toBeGreaterThanOrEqual(4.5)
    expect(worst(d, MOAVI_DARK_BACKGROUNDS)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(l, '#000000')).toBeLessThan(contrastRatio('#16A34A', '#000000'))
    expect(contrastRatio(d, '#FFFFFF')).toBeLessThan(contrastRatio('#1668E3', '#FFFFFF'))
  })

  it('모든 색상 프리셋·상태색이 두 모드 모두 4.5:1 이상, 채운 바탕 위 글자도 4.5:1 이상', () => {
    const bases = [...primaryColorConfig.map(p => p.main), ...Object.values(MOAVI_STATUS_BASE)]

    for (const base of bases) {
      for (const bgs of [LIGHT, MOAVI_DARK_BACKGROUNDS]) {
        const { main, contrastText } = readablePaletteColor(base, bgs)

        expect(worst(main, bgs), `${base} → ${main}`).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(contrastText, main), `${main} 위 ${contrastText}`).toBeGreaterThanOrEqual(contrastText === '#FFFFFF' ? FILL_WHITE_MIN : 4.5)
      }
    }
  })

  it('채운 바탕 위 글자: 진한 색엔 흰색, 밝은 색엔 짙은 색', () => {
    expect(textOnFill('#0F4FB0')).toBe('#FFFFFF')
    expect(textOnFill('#FBBF24')).toBe('#0B1530')
  })

  it('다크 모드 주색·상태색 위 글자는 흰색 (남색 글자 안 씀)', () => {
    for (const fill of ['#4586E9', '#E45A5A', '#16A34A', '#D97706', '#2093CE']) expect(textOnFill(fill), fill).toBe('#FFFFFF')
  })

  it('잘못된 색은 그대로', () => {
    expect(readableOn('not-a-colour', LIGHT)).toBe('not-a-colour')
  })
})

describe('moaviText', () => {
  it('hex 상태색만 본문 글자색과 섞고 다른 값은 그대로', async () => {
    const { moaviText } = await import('./readableColor')
    expect(moaviText('#16A34A')).toBe('color-mix(in srgb, #16A34A 55%, var(--mui-palette-text-primary))')
    for (const v of ['success.main', 'inherit', undefined, 'var(--mui-palette-error-main)', '#fff', '#FFFFFF', '#000000']) expect(moaviText(v)).toBe(v)
  })
  it('55% 로 섞으면 대시보드 상태색이 두 모드 모두 4.5:1 이상', async () => {
    const { contrastRatio } = await import('./readableColor')
    const mix = (a: string, b: string, p: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('')
    for (const c of ['#16A34A', '#D97706', '#DC2626', '#4CAF50', '#FF9800', '#F44336']) {
      for (const bg of ['#FFFFFF', '#F4F5F7']) expect(contrastRatio(mix(c, '#0F172A', 0.55), bg)).toBeGreaterThanOrEqual(4.5)
      for (const bg of ['#0E1E42', '#081530']) expect(contrastRatio(mix(c, '#E6EAF2', 0.55), bg)).toBeGreaterThanOrEqual(4.5)
    }
  })
})
