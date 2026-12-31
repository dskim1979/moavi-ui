// MOAVI 로그인 틀의 화면 언어 전환 — 로그인 전에도 한국어·영어를 고름
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const changeLocale = vi.fn()
let current = 'ko'

vi.mock('next-intl', () => ({ useLocale: () => current }))
vi.mock('@/contexts/LocaleContext', () => ({ useLocale: () => ({ changeLocale, isPending: false }) }))

import MoaviAuthShell from './MoaviAuthShell'

describe('MoaviAuthShell 언어 전환', () => {
  afterEach(cleanup)

  it('지금 언어는 눌린 상태로, 다른 언어를 누르면 그 언어로 바꿈', () => {
    current = 'ko'
    changeLocale.mockClear()
    render(<MoaviAuthShell><p>폼</p></MoaviAuthShell>)

    const ko = screen.getByRole('button', { name: '한국어' })
    const en = screen.getByRole('button', { name: 'English' })

    expect(screen.getByRole('group', { name: '화면 언어' })).toBeTruthy()
    expect(ko.getAttribute('aria-pressed')).toBe('true')
    expect(en.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(en)
    expect(changeLocale).toHaveBeenCalledWith('en')
  })

  it('영어 화면에서는 이름표도 영어이고 한국어로 돌아갈 수 있음', () => {
    current = 'en'
    changeLocale.mockClear()
    render(<MoaviAuthShell><p>form</p></MoaviAuthShell>)

    expect(screen.getByRole('group', { name: 'Language' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '한국어' }))
    expect(changeLocale).toHaveBeenCalledWith('ko')
  })
})
