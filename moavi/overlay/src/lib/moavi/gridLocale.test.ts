// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { MOAVI_GRID_KO_TEXT, moaviGridText } from './gridLocale'

describe('moaviGridText (MOAVI 표 한국어)', () => {
  afterEach(() => { document.documentElement.lang = '' })

  it('쪽 표시를 "1–20 / 전체 50" 으로', () => {
    const f = MOAVI_GRID_KO_TEXT.paginationDisplayedRows as (a: any) => string
    expect(f({ from: 1, to: 20, count: 50 })).toBe('1–20 / 전체 50')
    expect(f({ from: 1, to: 20, count: -1 })).toBe('1–20 / 전체 20 이상')
  })

  it('한국어 화면이면 한국어 설정 위에 따로 넘긴 문구를 얹음', () => {
    const r = moaviGridText({ noRowsLabel: '없음' }, 'ko')
    expect(r.noRowsLabel).toBe('없음')
    expect(r.columnMenuLabel).toBe('메뉴')
  })

  it('다른 언어이거나 언어를 모르면 넘긴 문구만', () => {
    expect(moaviGridText({ noRowsLabel: 'None' }, 'en')).toEqual({ noRowsLabel: 'None' })
    expect(moaviGridText({ noRowsLabel: 'None' })).toEqual({ noRowsLabel: 'None' })
    document.documentElement.lang = 'ko'
    expect(moaviGridText({}).columnMenuLabel).toBe('메뉴')
  })
})
