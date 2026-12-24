// MOAVI: 사용자 만들기·고치기 거절 사유를 한국어로 (서버가 code 를 붙인 경우와 알려진 문구)
const USER_EMAIL_RE = /^[^\s@]+@[^\s@][^\s@.]*\.[^\s@]+$/

export const isValidUserEmail = email => {
  const v = String(email || '')

  return v.length <= 254 && USER_EMAIL_RE.test(v)
}

export const userWriteErrorText = (data, t) => {
  const msg = String(data?.error || '')

  if (!t) return msg || 'Error'
  if (data?.code === 'EMAIL_IN_USE' || /already in use/i.test(msg)) return t('usersPage.errors.emailInUse')
  if (data?.code === 'EMAIL_INVALID' || /invalid email/i.test(msg)) return t('usersPage.errors.emailInvalid')
  if (/reserved for service accounts/i.test(msg)) return t('usersPage.errors.emailReserved')

  // 비밀번호 규칙 문구는 서버가 화면 언어로 보냄
  return msg || t('common.error')
}
