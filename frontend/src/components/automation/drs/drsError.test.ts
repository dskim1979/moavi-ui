import { describe, expect, it } from 'vitest'

import { drsFailMessage } from './drsError'

const err = (message: string, status?: number) => Object.assign(new Error(message), { status })

describe('drsFailMessage', () => {
  it('keeps only the lead for the generic fallback and network errors', () => {
    expect(drsFailMessage('저장하지 못했습니다.', err('Action failed', 500))).toBe('저장하지 못했습니다.')
    expect(drsFailMessage('저장하지 못했습니다.', new TypeError('Failed to fetch'))).toBe('저장하지 못했습니다.')
  })

  it('adds the server reason after the lead', () => {
    expect(drsFailMessage('저장하지 못했습니다.', err('rule name already exists', 409))).toBe('저장하지 못했습니다. (rule name already exists)')
  })

  it('says the permission is missing on 403', () => {
    expect(drsFailMessage('저장하지 못했습니다.', err('Forbidden', 403), '권한이 없습니다.')).toBe('저장하지 못했습니다. 권한이 없습니다.')
  })
})
