import { describe, expect, it } from 'vitest'

import { ambiguousTargetText, budgetFallbackText, emptyAnswerText, proposedActionText } from './loop'

// MOAVI: 한국어 화면에서 AI 도우미의 마무리 문구가 영어로 나가지 않는지
describe('loop closing texts in Korean', () => {
  it('answers ko users in Korean', () => {
    for (const text of [ambiguousTargetText('ko'), proposedActionText('ko'), emptyAnswerText('ko'), budgetFallbackText('ko', [])]) {
      expect(text).toMatch(/[가-힣]/)
    }
  })

  it('keeps the last error in the Korean fallback', () => {
    expect(budgetFallbackText('ko', [{ ok: false, detail: 'timeout' } as any])).toContain('마지막 오류: timeout')
  })

  it('leaves en unchanged', () => {
    expect(ambiguousTargetText('en')).toBe('Several targets match: pick the one you want.')
  })
})
