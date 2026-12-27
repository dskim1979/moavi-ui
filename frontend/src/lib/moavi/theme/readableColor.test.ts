import { describe, expect, it } from 'vitest'

import primaryColorConfig from '@configs/primaryColorConfig'

import { MOAVI_DARK_BACKGROUNDS, MOAVI_STATUS_BASE, contrastRatio, readableOn, readablePaletteColor, textOnFill } from './readableColor'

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
        expect(contrastRatio(contrastText, main), `${main} 위 ${contrastText}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('채운 바탕 위 글자: 진한 색엔 흰색, 밝은 색엔 짙은 색', () => {
    expect(textOnFill('#0F4FB0')).toBe('#FFFFFF')
    expect(textOnFill('#FBBF24')).toBe('#0B1530')
  })

  it('잘못된 색은 그대로', () => {
    expect(readableOn('not-a-colour', LIGHT)).toBe('not-a-colour')
  })
})
