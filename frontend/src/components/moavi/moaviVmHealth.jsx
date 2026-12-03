'use client'

// MOAVI: VM 상태 감시 화면 도우미 (한국어·영문) — 대시보드 'VM 상태 현황' 위젯·VM 창
//  꺼진 VM: 관리자 종료(회색) / 예기치 않은 종료(빨강 — 원인: OS 안에서 종료 추정·메모리 부족 강제 종료·프로세스 비정상 종료) / 꺼짐(이유 모름, 연회색)
//  켜진 VM: 정상 운영(초록) / 응답 없음(자주 — 게스트 에이전트 연속 무응답, OS 멈춤) / 응답 없음 의심(주황 — 에이전트로 확인 못 하는 VM 이 몇 분째 활동 없음)
//           예기치 않은 재시작(호박색, 30분 — 꺼졌다 다시 켜짐: 노드 장애로 HA 가 다른 노드에서 켬 등)
//  점검 중(청회색, 경보 없음) · 감시 끔(경보 없음)
//  원래 제품의 위젯·인벤토리는 고치지 않음 (MOAVI 위젯에서만 표시)
//  데이터: GET /api/v1/moavi/vm-health?all=1 (서버 감시 결과 — 1분마다, 화면 새로 고침은 PVE 를 부르지 않음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const VM_HEALTH_URL = '/api/v1/moavi/vm-health'

export const MOAVI_VM_COLORS = {
  running: '#16A34A', 'admin-stop': '#94A3B8', stopped: '#CBD5E1', 'unexpected-stop': '#DC2626',
  'hang-suspect': '#D97706', unresponsive: '#8e24aa', 'unexpected-restart': '#ffb300', maintenance: '#5b7fa6', unwatched: '#b0bec5',
}

/** 켜져 있는 VM 인지 (정상 운영·응답 없음 의심·응답 없음은 켜진 상태) */
export const moaviIsOn = v => v?.state === 'running' || v?.state === 'hang-suspect' || v?.state === 'unresponsive'

/** 문제 상태: 감시 상태 + 켜져 있지만 30분 안에 예기치 않게 재시작된 것 */
export const moaviProblemState = v => (v?.state === 'running' && v?.restart ? 'unexpected-restart' : v?.state)

/** 표시용 상태: 점검 중 > 예기치 않은 재시작 > 감시 상태 */
export function moaviViewState(v) {
  if (v?.maintenance) return 'maintenance'
  return moaviProblemState(v) || 'stopped'
}

/** 경보 대상인지 (점검 중·감시 끔이 아니고 위험·주의) */
export const MOAVI_PROBLEM_RANK = { unresponsive: 0, 'unexpected-stop': 1, 'hang-suspect': 2, 'unexpected-restart': 3 }
export const moaviIsProblem = v => MOAVI_PROBLEM_RANK[moaviProblemState(v)] !== undefined && !v?.maintenance && v?.watch !== false
/** 문제가 생긴 시각 (재시작은 꺼졌다 켜진 시각) */
export const moaviProblemSince = v => (moaviProblemState(v) === 'unexpected-restart' ? v.restart.at : v?.since)

const fmt = (ms, en) => (ms ? new Date(ms).toLocaleString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')

const LABEL = {
  running: ['정상 운영', 'running'], 'unexpected-stop': ['예기치 않은 종료', 'unexpected stop'], 'admin-stop': ['관리자 종료', 'stopped by admin'],
  stopped: ['꺼짐', 'stopped'], 'hang-suspect': ['응답 없음 의심', 'possibly hung'], unresponsive: ['응답 없음', 'not responding'],
  'unexpected-restart': ['예기치 않은 재시작', 'unexpected restart'],
  maintenance: ['점검 중', 'maintenance'], unwatched: ['감시 끔', 'monitoring off'], abnormal: ['비정상', 'abnormal'],
}

const CAUSE = {
  guest: ['OS 안에서 종료(추정) — 강제 종료 흔적 없음', 'shut down inside the guest OS (likely) — no sign of a forced kill'],
  oom: ['호스트 메모리 부족으로 강제 종료', 'killed by the host for lack of memory (OOM)'],
  crash: ['VM 프로세스 비정상 종료', 'VM process crashed'],
  'node-failure': ['노드 장애 — HA 가 다른 노드에서 다시 켬', 'node failure — HA restarted it on another node'],
}

/** 상태 글자 */
export function moaviStatusText(status, en) {
  const l = LABEL[status]
  return l ? (en ? l[1] : l[0]) : status
}

/** 원인 글자 */
export function moaviCauseText(cause, en) {
  const l = CAUSE[cause]
  return l ? (en ? l[1] : l[0]) : ''
}

/** 경과 시간: '47분째' · '3시간 12분째' · '2일째' */
export function moaviElapsed(since, en, now = Date.now()) {
  if (!since) return ''
  const m = Math.max(0, Math.floor((now - since) / 60_000))
  if (m < 1) return en ? 'just now' : '방금'
  if (m < 60) return en ? `${m} min` : `${m}분째`
  const h = Math.floor(m / 60)
  if (h < 24) return en ? `${h} h ${m % 60} min` : `${h}시간 ${m % 60}분째`
  return en ? `${Math.floor(h / 24)} d` : `${Math.floor(h / 24)}일째`
}

const hhmm = (ms, en) => new Date(ms).toLocaleString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** 점검 중 한 줄: 누가·언제 · 자동 해제 · 작업 내용 */
export function moaviMaintText(m, en) {
  if (!m) return ''
  const until = m.until
    ? (en ? ` · until ${hhmm(m.until, en)}` : ` · ${hhmm(m.until, en)} 자동 해제`)
    : (en ? ' · until ended manually' : ' · 점검 끝 전까지')
  return (en ? `Maintenance by ${m.by} · ${fmt(m.at, en)}` : `점검 중 · ${m.by} · ${fmt(m.at, en)}`) + until + (m.note ? ` — ${m.note}` : '')
}

/** 예기치 않은 재시작 한 줄 */
export function moaviRestartText(v, en) {
  const r = v?.restart
  if (!r) return ''
  const head = en ? `Stopped and started again without an administrator action · ${fmt(r.at, en)}` : `관리자 작업 없이 꺼졌다가 다시 켜짐 · ${fmt(r.at, en)}`
  if (r.cause === 'node-failure') return `${head} · ${en ? `node failure — HA restarted it (${r.from} → ${v.node})` : `노드 장애 — HA 가 다시 켬 (${r.from} → ${v.node})`}`
  return [head, r.ha ? (en ? 'restarted by HA' : 'HA 가 다시 켬') : '', moaviCauseText(r.cause, en)].filter(Boolean).join(' · ')
}

/** 게스트 에이전트 상태 글자 (이상할 때만) */
export function moaviAgentText(h, en) {
  if (h?.agent === 'down') return en ? 'guest agent enabled but never answered — check that it is installed and running' : '게스트 에이전트 설정은 켜졌지만 응답 안 함 — 설치·서비스 확인'
  if (h?.agent === 'none' && h?.state === 'hang-suspect') return en ? 'no guest agent to confirm' : '게스트 에이전트가 없어 확인 불가'
  return ''
}

/** 사유 한 줄: 누가·언제 / 관리자 작업 없이(원인) / 활동 없음 / 재시작 */
export function moaviHealthText(h, en) {
  if (!h) return ''
  const parts = []
  if (h.maintenance) parts.push(moaviMaintText(h.maintenance, en))
  if (h.state === 'unexpected-stop') parts.push((en ? `Stopped without an administrator action · ${fmt(h.since, en)}` : `관리자 작업 없이 꺼짐 · ${fmt(h.since, en)}`) + (h.cause ? ` · ${moaviCauseText(h.cause, en)}` : ''))
  else if (h.state === 'admin-stop') parts.push(en ? `Stopped by ${h.by || 'administrator'} · ${fmt(h.since, en)}` : `${h.by || '관리자'} 종료 · ${fmt(h.since, en)}`)
  else if (h.state === 'hang-suspect') parts.push(en ? `No disk or network activity since ${fmt(h.since, en)}` : `${fmt(h.since, en)}부터 디스크·네트워크 활동 없음`)
  else if (h.state === 'unresponsive') parts.push(en ? `Guest agent has not answered since ${fmt(h.since, en)}${h.agentFails ? ` (${h.agentFails} checks in a row)` : ''}` : `${fmt(h.since, en)}부터 게스트 에이전트 무응답${h.agentFails ? ` (연속 ${h.agentFails}회)` : ''}`)
  else if (h.state === 'stopped') parts.push(en ? 'Stopped (reason unknown — before monitoring started)' : '꺼짐 (감시 시작 전부터 — 이유 모름)')
  else if (h.state === 'running' && h.restart) parts.push(moaviRestartText(h, en))
  if (h.state !== 'stopped' && h.state !== 'admin-stop' && h.state !== 'unexpected-stop' && moaviAgentText(h, en)) parts.push(moaviAgentText(h, en))
  if (h.watch === false) parts.push(en ? 'monitoring off' : '감시 끔')
  return parts.join(' · ')
}

/**
 * 위젯에 표시할 VM 거르기 (위젯 설정 settings.vmFilter — 사용자의 대시보드마다 따로 저장)
 *  { mode: 'all' } | { mode: 'only', keys } 선택한 VM 만 | { mode: 'exclude', keys } 선택한 VM 빼고 (새 VM 은 저절로 보임)
 *  키는 '<connId>:<vmid>'. 경보·메일은 위젯과 관계없이 전체 기준 (끄려면 VM 창의 감시 끄기)
 */
export function moaviNormalizeVmFilter(f) {
  const mode = f?.mode === 'only' || f?.mode === 'exclude' ? f.mode : 'all'
  const keys = mode === 'all' ? [] : Array.from(new Set((Array.isArray(f?.keys) ? f.keys : []).filter(k => typeof k === 'string' && k.includes(':'))))
  return { mode, keys }
}

export function moaviVmFilterPass(f) {
  const n = moaviNormalizeVmFilter(f)
  if (n.mode === 'all') return () => true
  const set = new Set(n.keys)
  return key => (n.mode === 'only' ? set.has(key) : !set.has(key))
}

export const moaviInventoryHref = v => `/infrastructure/inventory?vmid=${v.vmid}&connId=${v.connId}&node=${encodeURIComponent(v.node || '')}&type=${v.type || 'qemu'}`
