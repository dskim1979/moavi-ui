'use client'

// MOAVI 백업 콘솔 자료: 모든 PVE 클러스터·PBS 서버의 작업·실행 기록을 한 번에 읽어 한 모양으로 정리
//  읽기만 하며 새 API 없음: /connections/:id/backup-jobs(/runs), /pbs/:id/jobs, /pbs/:id/tasks, /backups/coverage, /vms
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import useSWR from 'swr'

import { evaluateGuest } from '@/lib/backups/coverage'
import { addLatestBackups, mergeOverview, pbsJobRow, pbsTaskSession, pveJobRow, pveRunSession, toCoverageJob } from '@/lib/moavi/backupConsole'

const FAST_MS = 10000
const SLOW_MS = 60000

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' })
  const json = await res.json().catch(() => ({}))

  if (!res.ok || json?.error) throw new Error(json?.error || `HTTP ${res.status}`)

  return json
}

async function loadPve(conn, manualName) {
  const base = `/api/v1/connections/${encodeURIComponent(conn.id)}/backup-jobs`
  const [jobsJson, runsJson] = await Promise.all([getJson(base), getJson(`${base}/runs`).catch(() => null)])
  const runs = runsJson?.data
  const runsByJob = new Map((runs?.jobs || []).map(j => [j.jobId, j]))
  const rawJobs = jobsJson?.data?.jobs || []
  const jobs = rawJobs.map(job => pveJobRow(conn, job, runsByJob.get(job.id)))
  const sessions = []
  const seen = new Set()
  const push = (run, job) => {
    if (seen.has(run.id)) return // 두 작업이 같은 실행을 나눠 쓰면 한 번만
    seen.add(run.id)
    sessions.push(pveRunSession(conn, run, job, manualName))
  }

  for (const job of jobs) for (const run of runsByJob.get(job.id)?.runs || []) push(run, job)
  for (const run of runs?.manual?.runs || []) push(run, null)

  return {
    jobs,
    sessions,
    rawJobs,
    storages: jobsJson?.data?.allBackupStorages || jobsJson?.data?.storages || [],
    runsByJob,
    days: runs?.window?.days ?? 30,
    unreachable: runs?.unreachableNodes || [],
    truncated: runs?.truncatedNodes || [],
    runsLoaded: !!runs,
  }
}

export const PBS_TASK_LIMIT = 200

async function loadPbs(conn) {
  const base = `/api/v1/pbs/${encodeURIComponent(conn.id)}`
  const [jobsJson, tasksJson] = await Promise.all([getJson(`${base}/jobs`), getJson(`${base}/tasks?running=0&limit=${PBS_TASK_LIMIT}`).catch(() => null)])
  const lists = jobsJson?.data?.jobs
  const rawJobs = Array.isArray(lists?.all) ? lists.all : []
  const tasks = tasksJson?.data || []
  const stub = rawJobs.map(j => ({ key: `pbs:${conn.id}:${j.type}:${j.id}`, id: j.id, type: j.type, name: j.comment || j.id }))
  const sessions = tasks.map(task => pbsTaskSession(conn, task, stub)).filter(Boolean)
  const runningIds = new Set(
    sessions.filter(s => s.status === 'running' && s.jobKey).map(s => {
      const job = stub.find(j => j.key === s.jobKey)

      return `${job.type}:${job.id}`
    }),
  )

  return { jobs: rawJobs.map(job => pbsJobRow(conn, job, runningIds)), sessions, limited: tasks.length >= PBS_TASK_LIMIT, tasksFailed: !tasksJson }
}

async function loadAll({ pve, pbs, withJobs, manualName }) {
  const errors = []
  const out = { jobs: [], sessions: [], pve: {}, unreachable: [], truncated: [], limitedPbs: [], days: 30, coverage: null, errors }

  if (withJobs) {
    const [pveResults, pbsResults] = await Promise.all([
      Promise.allSettled(pve.map(conn => loadPve(conn, manualName))),
      Promise.allSettled(pbs.map(conn => loadPbs(conn))),
    ])

    pveResults.forEach((r, i) => {
      if (r.status === 'rejected') {
        errors.push(pve[i].name || pve[i].id)

        return
      }
      out.jobs.push(...r.value.jobs)
      out.sessions.push(...r.value.sessions)
      out.pve[pve[i].id] = r.value
      out.days = r.value.days
      out.unreachable.push(...r.value.unreachable.map(n => `${pve[i].name || pve[i].id}/${n}`))
      out.truncated.push(...r.value.truncated.map(n => `${pve[i].name || pve[i].id}/${n}`))
    })
    pbsResults.forEach((r, i) => {
      if (r.status === 'rejected') {
        errors.push(pbs[i].name || pbs[i].id)

        return
      }
      out.jobs.push(...r.value.jobs)
      out.sessions.push(...r.value.sessions)
      const name = pbs[i].name || pbs[i].id
      if (r.value.limited) out.limitedPbs.push(name)
      if (r.value.tasksFailed) errors.push(name)
    })
    out.sessions.sort((a, b) => b.start - a.start)
  }

  return out
}

// 작업·실행 기록과 적용 범위는 따로 읽음: 먼저 끝난 쪽부터 화면에 나오게
export function useBackupConsoleData({ pveConnections, pbsConnections, withJobs, enabled, refreshKey, manualName }) {
  const key = enabled
    ? ['moavi-backup-console', withJobs, pveConnections.map(c => c.id).join(','), pbsConnections.map(c => c.id).join(','), refreshKey]
    : null
  const { data: jobData, isLoading, mutate } = useSWR(
    key,
    () => loadAll({ pve: pveConnections, pbs: pbsConnections, withJobs, manualName }),
    {
      keepPreviousData: true,
      revalidateOnFocus: false,
      refreshInterval: latest => (latest?.sessions?.some(s => s.status === 'running') ? FAST_MS : SLOW_MS),
    },
  )
  const { data: coverage, isLoading: coverageLoading, mutate: reloadCoverage } = useSWR(
    enabled ? ['moavi-backup-coverage', refreshKey] : null,
    () => getJson('/api/v1/backups/coverage').then(j => j?.data?.summary ?? null).catch(() => null),
    { keepPreviousData: true, revalidateOnFocus: false, refreshInterval: SLOW_MS },
  )
  const data = useMemo(() => ({ ...jobData, coverage: coverage ?? null }), [jobData, coverage])

  return {
    data,
    isLoading,
    jobsReady: !!jobData,
    coverageReady: !coverageLoading,
    reload: () => Promise.all([mutate(), reloadCoverage()]),
  }
}

/** PBS 서버별로 한 가지 자료를 읽어 { 서버 id: 값 } 으로 묶음. 읽지 못한 서버는 null */
async function loadPerServer(conns, read) {
  const values = await Promise.all(conns.map(conn => read(conn, `/api/v1/pbs/${encodeURIComponent(conn.id)}`).catch(() => null)))

  return Object.fromEntries(conns.map((conn, i) => [conn.id, values[i]]))
}

const optionalData = url => getJson(url).then(j => j?.data ?? null).catch(() => null)
const OVERVIEW_SWR = { keepPreviousData: true, revalidateOnFocus: false, refreshInterval: SLOW_MS }

/** 대시보드 자료: PBS 서버마다 데이터스토어·복구 지점 수·원격·테이프 장치.
 *  복구 지점 수는 전체 스냅샷 목록을 읽어야 하고 테이프 목록도 느릴 수 있어, 저장소를 기다리게 하지 않도록 따로 읽음.
 *  데이터스토어도 용량(가벼움)을 먼저 읽고, 상세(detail=1: PBS 가 저장소를 훑는 verbose 상태·GC)는 따로 읽어 덮어씀 */
export function useBackupOverview({ enabled, pbsConnections }) {
  const ids = pbsConnections.map(c => c.id).join(',')
  const swrKey = name => (enabled ? [`moavi-backup-overview-${name}`, ids] : null)
  const stores = useSWR(swrKey('stores'), () => loadPerServer(pbsConnections, (_, base) => optionalData(`${base}/datastores`)), OVERVIEW_SWR)
  const details = useSWR(swrKey('details'), () => loadPerServer(pbsConnections, (_, base) => optionalData(`${base}/datastores?detail=1`)), OVERVIEW_SWR)
  const points = useSWR(swrKey('points'), () => loadPerServer(pbsConnections, (_, base) => getJson(`${base}/backups?page=1&pageSize=1&slim=1`).then(j => j?.data?.stats?.total ?? null)), OVERVIEW_SWR)
  const devices = useSWR(swrKey('devices'), () => loadPerServer(pbsConnections, async (_, base) => {
    const [remotes, drives, changers, media] = await Promise.all(['remotes', 'tape/drives', 'tape/changers', 'tape/media'].map(path => optionalData(`${base}/${path}`)))

    return { remotes, drives, changers, media }
  }), OVERVIEW_SWR)
  const overview = useMemo(
    () => mergeOverview(pbsConnections, { stores: stores.data, details: details.data, points: points.data, devices: devices.data }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 연결 목록은 ids 로 비교 (부모가 그릴 때마다 새 배열)
    [ids, stores.data, details.data, points.data, devices.data],
  )

  return {
    overview,
    isLoading: stores.isLoading,
    reload: () => Promise.all([stores.mutate(), details.mutate(), points.mutate(), devices.mutate()]),
  }
}

/** 보호된 VM 화면에서만 읽는 복구 지점 목록 (복원 마법사와 같은 호출) → 게스트별 최신 복구 지점 */
export function useLatestBackups({ enabled, pbsConnections }) {
  const key = enabled ? ['moavi-backup-latest', pbsConnections.map(c => c.id).join(',')] : null
  const { data } = useSWR(key, async () => {
    const index = new Map()

    await Promise.all(pbsConnections.map(conn => getJson(`/api/v1/pbs/${encodeURIComponent(conn.id)}/backups?pageSize=100000&slim=1`)
      .then(j => addLatestBackups(index, conn.id, j?.data?.backups || []))
      .catch(() => null)))

    return index
  }, { revalidateOnFocus: false })

  return data
}

/** 보호된 VM: 활성 작업에 포함된 VM. 템플릿 제외 (coverage API 와 같은 판정) */
export function useProtectedGuests({ enabled, rawJobsByConn }) {
  const { data, isLoading } = useSWR(enabled ? 'moavi-backup-console-vms' : null, () => getJson('/api/v1/vms').then(j => j?.data?.vms || []), {
    revalidateOnFocus: false,
  })
  const rows = useMemo(() => {
    if (!data) return []
    const out = []

    for (const vm of data) {
      if (vm.template) continue
      const jobs = (rawJobsByConn?.[vm.connId]?.rawJobs || []).map(toCoverageJob)
      const verdict = evaluateGuest({ ...vm, vmid: String(vm.vmid) }, jobs)

      if (verdict.covered) out.push({ ...vm, jobIds: verdict.jobIds })
    }

    return out.sort((a, b) => String(a.connName || '').localeCompare(String(b.connName || '')) || (Number(a.vmid) - Number(b.vmid)))
  }, [data, rawJobsByConn])

  return { rows, isLoading }
}
