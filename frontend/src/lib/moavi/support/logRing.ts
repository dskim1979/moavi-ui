// MOAVI 웹(frontend) 로그 버퍼 — 서버 콘솔에 찍히는 최근 로그를 메모리에 보관해 지원 번들에 넣음
//  서버 시작 때 startMoaviLogRing()(instrumentation) → console.log·info·warn·error 를 그대로 출력하면서 사본을 보관
//  최근 3,000줄(경고·오류는 따로 1,000줄 — 많은 일반 로그에 밀려 사라지지 않게). 비밀값은 가림, 한 줄 최대 2,000자
//  컨테이너 전체 로그는 서버 명령 'sudo moavi-support' (docker logs)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/support/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { inspect } from "util"

import { redactText } from "./redact"

const MAX_ALL = 20000 // 지원 번들 기간(최대 7일) 대비 — 줄당 최대 2KB
const MAX_PROBLEMS = 5000

type Ring = { all: string[]; problems: string[]; startedAt: number }
const g = globalThis as any

function ring(): Ring {
  return g.__moaviLogRing || (g.__moaviLogRing = { all: [], problems: [], startedAt: Date.now() })
}

function fmt(args: any[]): string {
  return args.map(a => (typeof a === "string" ? a : inspect(a, { depth: 4, breakLength: 200 }))).join(" ")
}

export function startMoaviLogRing() {
  if (g.__moaviLogRingOn) return
  g.__moaviLogRingOn = true
  const r = ring()
  for (const level of ["log", "info", "warn", "error"] as const) {
    const orig = (console as any)[level].bind(console)
    ;(console as any)[level] = (...args: any[]) => {
      orig(...args)
      try {
        const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${redactText(fmt(args)).slice(0, 2000)}`
        r.all.push(line)
        if (r.all.length > MAX_ALL) r.all.splice(0, r.all.length - MAX_ALL)
        if (level === "warn" || level === "error") {
          r.problems.push(line)
          if (r.problems.length > MAX_PROBLEMS) r.problems.splice(0, r.problems.length - MAX_PROBLEMS)
        }
      } catch {
        // 로그 보관 실패는 무시 (원래 출력은 이미 됨)
      }
    }
  }
}

export function logRingSnapshot() {
  const r = ring()
  return { startedAt: r.startedAt, all: [...r.all], problems: [...r.problems] }
}
