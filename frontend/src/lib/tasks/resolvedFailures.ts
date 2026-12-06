// MOAVI: 작업 표시줄의 '오류' — 이미 해결된 실패는 세지 않음
//  Proxmox 작업 기록에는 실패한 작업이 계속 남음 (예: qmshutdown "can't lock file … got timeout").
//  같은 VM·같은 연결에서 그 뒤에 같은 일(같은 종류 또는 같은 묶음 — 끄기: qmshutdown·qmstop, 켜기: qmstart·qmreboot·qmresume …)이
//  성공했으면 그 실패는 해결된 것으로 봄. 작업 기록 줄은 그대로 두고 빨간 표시·오류 개수에서만 뺌
//  그 밖의 실패는 사용자가 '확인' 하면 이 브라우저에서 오류 개수에서 뺌 (확인한 작업 id 를 localStorage 에)
// 이 파일은 MOAVI 가 더한 것 (frontend 에 직접, overlay 아님).

export type TaskLike = { id: string; type: string; status: string; startTime: string; endTime?: string | null; entity?: string | null; connectionId?: string; node?: string }

const FAMILY: Record<string, string> = {
  qmshutdown: 'off', qmstop: 'off', vzshutdown: 'off', vzstop: 'off',
  qmstart: 'on', qmreboot: 'on', qmresume: 'on', vzstart: 'on', vzreboot: 'on', vzresume: 'on',
  qmigrate: 'migrate', vzmigrate: 'migrate',
  vzdump: 'backup',
}
const familyOf = (type: string) => FAMILY[type] ?? type

export function isFailed(status: string | null | undefined): boolean {
  return !!status && status !== 'running' && status !== 'OK' && !status.includes('WARNINGS')
}

/** 대상 VM·CT 를 가리키는 키 — entity 가 없으면 (노드 작업) 노드 */
const targetKey = (t: TaskLike) => `${t.connectionId ?? ''}|${t.entity || `node:${t.node ?? ''}`}`

/** 뒤에 같은 일이 성공해 해결된 실패 작업의 id */
export function resolvedFailureIds(tasks: TaskLike[]): Set<string> {
  // 대상·묶음마다 마지막 성공 시각
  const lastOk = new Map<string, number>()
  for (const t of tasks) {
    if (t.status !== 'OK' && !String(t.status ?? '').includes('WARNINGS')) continue
    const at = Date.parse(t.startTime)
    const k = `${targetKey(t)}|${familyOf(t.type)}`
    if (Number.isFinite(at) && at > (lastOk.get(k) ?? 0)) lastOk.set(k, at)
  }
  const out = new Set<string>()
  for (const t of tasks) {
    if (!isFailed(t.status)) continue
    const at = Date.parse(t.endTime || t.startTime)
    const ok = lastOk.get(`${targetKey(t)}|${familyOf(t.type)}`)
    if (ok !== undefined && Number.isFinite(at) && ok >= at) out.add(t.id)
  }
  return out
}

const ACK_KEY = 'moavi.tasks.ackErrors'
const ACK_MAX = 500

/** 이 브라우저에서 '확인' 한 실패 작업 id */
export function readAckedErrors(): Set<string> {
  try {
    const v = JSON.parse(window.localStorage.getItem(ACK_KEY) || '[]')
    return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export function ackErrors(ids: string[]): Set<string> {
  const cur = [...readAckedErrors()]
  const next = [...new Set([...cur, ...ids])].slice(-ACK_MAX)
  try { window.localStorage.setItem(ACK_KEY, JSON.stringify(next)) } catch { /* 저장 못 해도 이번 화면에서는 지움 */ }
  return new Set(next)
}
