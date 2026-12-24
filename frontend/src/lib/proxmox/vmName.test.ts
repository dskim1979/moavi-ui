import { describe, expect, it } from 'vitest'

import { isValidVmName, vmNameError } from './vmName'

describe('vmNameError', () => {
  it.each(['web01', '2604-kdcs-002', 'a', 'web-01.example.lan', 'A1-b2'])('accepts %s', name => {
    expect(vmNameError(name)).toBeNull()
  })

  it('accepts an empty name (optional fields)', () => {
    expect(isValidVmName('')).toBe(true)
  })

  it.each(['web 01', 'web_01', '-web', 'web-', 'web.', '.web', 'a..b', '웹서버', 'vm#1'])('refuses %s', name => {
    expect(vmNameError(name)).toBe('shape')
  })

  it('refuses a label longer than 63 characters', () => {
    expect(vmNameError('a'.repeat(63))).toBeNull()
    expect(vmNameError('a'.repeat(64))).toBe('tooLong')
    expect(vmNameError(`${'a'.repeat(64)}.lan`)).toBe('tooLong')
  })
})
