// MOAVI: 대시보드 만들기·이름 바꾸기·복제·삭제 — 이름 검사와 서버 답 해석 (WidgetGrid 가 씀)
//  이름 바꾸기는 서버에 '이름 변경'이 없어 새 이름으로 만들고 옛것을 지우는데,
//  새것이 만들어졌을 때만 옛것을 지움 (TTA: 같은 이름·최대 개수에서 원본이 사라지던 결함)

import { resolveImportName } from '@/lib/dashboard/layoutTransfer'

const LAYOUT_URL = '/api/v1/dashboard/layout'

/** Default 대시보드는 서버가 지우지 못하게 막으므로 이름도 바꾸지 않음 */
export const DEFAULT_DASHBOARD = 'Default'

/**
 * 이름 입력 검사 — 문제가 없으면 null, 있으면 메시지 키(dashboard.* 아래).
 * oldName: 이름을 바꾸는 대시보드 (자기 이름은 그대로 둬도 됨)
 */
export function dashboardNameError(name, { takenNames = [], oldName = null } = {}) {
  const trimmed = String(name ?? '').trim()

  if (!trimmed) return 'nameRequired'
  if (trimmed === oldName) return null
  if (trimmed === DEFAULT_DASHBOARD || [...takenNames].includes(trimmed)) return 'nameTaken'

  return null
}

/** 복제본 이름 — '<이름> (사본)', 그것도 있으면 '(사본 2)'… */
export function copyDashboardName(srcName, takenNames, copySuffix) {
  return resolveImportName(srcName, [...takenNames, srcName], copySuffix)
}

/**
 * 거절된 쓰기의 메시지 키와 그대로 보일 서버 문구(모르는 경우만).
 * 서버(app/api/v1/dashboard/layout/route.ts): 409 같은 이름, 400 최대 개수·이름 없음·Default 삭제, 404 없음
 */
export async function dashboardWriteError(res) {
  const body = await res.json().catch(() => ({}))
  const error = typeof body?.error === 'string' ? body.error : ''

  if (res.status === 409) return { key: 'nameTaken' }
  if (res.status === 404) return { key: 'notFound' }
  if (res.status === 400) {
    if (/maximum/i.test(error)) return { key: 'maxDashboards' }
    if (/name is required/i.test(error)) return { key: 'nameRequired' }
    if (/default/i.test(error)) return { key: 'defaultLocked' }
  }

  return { key: 'writeFailed', detail: error || String(res.status) }
}

async function createDashboard(fetchFn, name, widgets) {
  const res = await fetchFn(LAYOUT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, widgets }),
  })

  return res.ok ? { ok: true } : { ok: false, ...(await dashboardWriteError(res)) }
}

async function readWidgets(fetchFn, name) {
  const res = await fetchFn(`${LAYOUT_URL}?name=${encodeURIComponent(name)}`)

  if (!res.ok) return { ok: false, ...(await dashboardWriteError(res)) }
  const json = await res.json().catch(() => ({}))

  return Array.isArray(json?.data?.widgets) ? { ok: true, widgets: json.data.widgets } : { ok: false, key: 'notFound' }
}

/** 새 이름으로 만든 뒤 옛것을 지움. 만들기가 거절되면 아무것도 지우지 않음 */
export async function renameDashboard(fetchFn, oldName, newName) {
  if (oldName === DEFAULT_DASHBOARD) return { ok: false, key: 'defaultLocked' }

  const read = await readWidgets(fetchFn, oldName)

  if (!read.ok) return read

  const created = await createDashboard(fetchFn, newName, read.widgets)

  if (!created.ok) return created

  const del = await fetchFn(`${LAYOUT_URL}?name=${encodeURIComponent(oldName)}`, { method: 'DELETE' })

  // 새것은 생겼지만 옛것이 남음 — 둘 다 있다고 알림
  if (!del.ok) return { ok: false, ...(await dashboardWriteError(del)), key: 'renameOldKept', partial: true }

  return { ok: true }
}

/** 위젯 id 를 새로 매겨 복제 */
export async function duplicateDashboard(fetchFn, srcName, dupName, generateId) {
  const read = await readWidgets(fetchFn, srcName)

  if (!read.ok) return read

  return createDashboard(fetchFn, dupName, read.widgets.map(w => ({ ...w, id: generateId() })))
}

export async function deleteDashboard(fetchFn, name) {
  const res = await fetchFn(`${LAYOUT_URL}?name=${encodeURIComponent(name)}`, { method: 'DELETE' })

  return res.ok ? { ok: true } : { ok: false, ...(await dashboardWriteError(res)) }
}
