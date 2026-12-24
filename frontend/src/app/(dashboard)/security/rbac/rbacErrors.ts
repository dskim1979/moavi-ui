// MOAVI: 역할 삭제·할당 회수가 거절됐을 때 서버(영어) 문구 대신 보여 줄 한국어 사유.
// 알려진 경우는 번역 키로, 모르는 경우만 서버 문구를 앞말 뒤에 붙임.

type T = (key: string, values?: Record<string, unknown>) => string

/** POST·PATCH 역할 저장 거절 사유: 이름 중복은 한국어로, 나머지는 서버 문구 */
export function roleSaveErrorText(data: any, t: T): string {
  const msg = String(data?.error || '')

  if (data?.code === 'ROLE_NAME_TAKEN' || /role with this name already exists/i.test(msg)) return t('rbacPage.errors.roleNameTaken')

  return msg || t('common.error')
}

/** DELETE /api/v1/rbac/roles/[id] 거절 사유 */
export function roleDeleteErrorText(status: number, data: any, t: T): string {
  const msg = String(data?.error || '')
  const inUse = /assigned to (\d+) user/i.exec(msg)

  if (inUse) return t('rbacPage.errors.roleInUse', { count: Number(inUse[1]) })
  if (/system role/i.test(msg)) return t('rbacPage.errors.systemRole')
  if (status === 404) return t('rbacPage.errors.roleNotFound')
  if (status === 401 || status === 403) return t('rbacPage.errors.forbidden')

  return msg ? t('rbacPage.errors.other', { detail: msg }) : t('common.error')
}

/** DELETE /api/v1/rbac/assignments/[id] (또는 서비스 데스크 할당) 거절 사유 */
export function revokeErrorText(status: number, data: any, t: T): string {
  const msg = String(data?.error || '')

  if (data?.code === 'SERVICE_DESK_MANAGED' || status === 409) return t('rbacPage.errors.serviceDeskManaged')
  if (/your own roles|roles of its creator/i.test(msg)) return t('rbacPage.errors.ownRoles')
  if (status === 404) return t('rbacPage.errors.assignmentNotFound')
  if (status === 401 || status === 403) return t('rbacPage.errors.forbidden')

  return msg ? t('rbacPage.errors.other', { detail: msg }) : t('common.error')
}

/** fetch 응답에서 거절 사유를 읽음 (성공이면 null) */
export async function readFailure(res: Response, map: (status: number, data: any, t: T) => string, t: T): Promise<string | null> {
  if (res.ok) return null
  const data = await res.json().catch(() => ({}))

  return map(res.status, data, t)
}
