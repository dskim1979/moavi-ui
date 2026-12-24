import { describe, expect, it } from 'vitest'

import { isValidUserEmail, userWriteErrorText } from './userErrors'

const t = key => key

describe('user write errors', () => {
  it('checks the email format like the server', () => {
    expect(isValidUserEmail('kim@example.com')).toBe(true)
    expect(isValidUserEmail('kim@example')).toBe(false)
    expect(isValidUserEmail('kim example.com')).toBe(false)
    expect(isValidUserEmail('')).toBe(false)
  })

  it('translates the known refusals', () => {
    expect(userWriteErrorText({ error: 'This email is already in use', code: 'EMAIL_IN_USE' }, t)).toBe('usersPage.errors.emailInUse')
    expect(userWriteErrorText({ error: 'Invalid email format', code: 'EMAIL_INVALID' }, t)).toBe('usersPage.errors.emailInvalid')
    expect(userWriteErrorText({ error: 'This address is reserved for service accounts' }, t)).toBe('usersPage.errors.emailReserved')
    expect(userWriteErrorText({ error: '비밀번호는 9자 이상이어야 합니다' }, t)).toBe('비밀번호는 9자 이상이어야 합니다')
    expect(userWriteErrorText({}, t)).toBe('common.error')
  })
})
