/** MOAVI: 치명 오류 화면은 한국어가 기본, 언어 쿠키가 en 일 때만 영어 (예전에는 프랑스어로 떨어짐) */
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import GlobalError from './global-error'

const page = () => renderToStaticMarkup(<GlobalError error={new Error('boom')} reset={vi.fn()} />)

afterEach(() => {
  document.cookie = 'NEXT_LOCALE=; path=/; max-age=0'
  vi.restoreAllMocks()
})

describe('치명 오류 화면', () => {
  it('언어 쿠키가 없으면 한국어로 보인다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = page()
    expect(html).toContain('lang="ko"')
    expect(html).toContain('심각한 오류')
    expect(html).toContain('다시 시도')
    expect(html).not.toMatch(/Erreur|Réessayer|Accueil/)
  })

  it('언어 쿠키가 ko 이면 한국어로 보인다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    document.cookie = 'NEXT_LOCALE=ko; path=/'
    expect(page()).toContain('홈으로')
  })

  it('언어 쿠키가 en 이면 영어로 보인다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    document.cookie = 'NEXT_LOCALE=en; path=/'
    const html = page()
    expect(html).toContain('lang="en"')
    expect(html).toContain('Critical error')
  })

  it('경고 아이콘 바탕은 MOAVI 파랑이다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(page()).toContain('rgba(22, 104, 227, 0.1)')
  })
})
