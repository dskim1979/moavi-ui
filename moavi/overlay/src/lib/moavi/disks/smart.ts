// MOAVI 디스크 수명·SMART 판단 (순수 함수 — 테스트: smart.test.ts)
//  입력: Proxmox 노드 API 의 디스크 목록(disks/list) 한 줄 + 그 디스크의 SMART(disks/smart)
//  수명(남은 %) 출처 우선순위
//   1) 관리자 규칙(rule) — 모델 이름이 맞고 SSD 이며 ATA SMART 항목이 있을 때: 항목 현재값(VALUE) × 배율
//      기본 규칙: 도시바 SATA SSD = 173번 현재값 × 0.5 (스토리지 업체 점검 방식 참고, 제조사 공식 문서 아님 → 화면에 '추정')
//   2) Proxmox 가 계산한 값(disks/list wearout = 남은 %) — NVMe(Percentage Used)·Proxmox 가 아는 SSD
//   3) SMART 원문의 표준 값 — NVMe 'Percentage Used', SAS 'Percentage used endurance indicator' (100 − 값)
//  이상 판단 (제조사와 상관없는 SMART 표준)
//   · SMART 전체 판정 실패 → 위험
//   · ATA 항목 현재값이 임계값(THRESH, 디스크가 알려 줌) 이하 → 사전 고장(Pre-fail) 항목은 위험, 나머지는 주의
//   · 재할당·정정 불가·대기 섹터(5·187·197, 이름으로 확인) 원시값 > 0 → 주의
//   · NVMe: Critical Warning ≠ 0, 예비 공간 ≤ 임계 → 위험 / 매체 무결성 오류 > 0 → 주의
//   · 남은 수명 ≤ 위험 기준 → 위험, ≤ 주의 기준 → 주의
//   · 규칙의 '증가 감시 항목'(도시바 169번 = 불량 블록 수, smartmontools 기준): 처음 본 값보다 늘면 주의 — 기준값은 감시 상태에 보관
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/disks/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { Bi } from "@/lib/moavi/i18n"

export type Severity = "warning" | "critical"
export type DiskAlarm = { key: string; severity: Severity; text: Bi }

export type LifeRule = {
  pattern: string // 모델 이름 (대소문자 무시, * = 아무 글자, 밑줄은 공백으로 봄) 예: "TOSHIBA*"
  attr: number // 수명으로 볼 ATA 항목 번호
  scale: number // 현재값(VALUE) × 배율 = 남은 % (예: 0.5 → 200 에서 시작하는 값)
  grow?: number[] // 처음 본 원시값보다 늘면 주의로 볼 항목 번호
  note?: string
}

export type DiskConfig = {
  enabled: boolean
  warnPct: number // 남은 수명 이 값 이하 → 주의
  critPct: number // 남은 수명 이 값 이하 → 위험
  rules: LifeRule[]
}

export const DEFAULT_RULES: LifeRule[] = [
  { pattern: "TOSHIBA*", attr: 173, scale: 0.5, grow: [169], note: "Toshiba SATA SSD — 173 VALUE ÷ 2, 169 = bad blocks" },
]
export const DEFAULT_DISK_CONFIG: DiskConfig = { enabled: true, warnPct: 20, critPct: 10, rules: DEFAULT_RULES }

export type SmartAttr = { id: number; name: string; flags: string; value: number; worst: number; threshold: number; fail: string; raw: string }
export type RawDisk = {
  devpath: string
  model?: string
  serial?: string
  vendor?: string
  type?: string // ssd | hdd | nvme | usb | unknown
  health?: string
  wearout?: number | string
  size?: number
  used?: string
}
export type RawSmart = { health?: string; type?: string; attributes?: any[]; text?: string } | null

export type LifeSource = "rule" | "pve" | "smart"
export type DiskView = {
  key: string // 디스크 식별 (시리얼, 없으면 장치 경로)
  devpath: string
  model: string
  serial: string
  type: string
  size: number | null
  health: string // PASSED·OK·FAILED·UNKNOWN …
  lifePct: number | null // 남은 수명 %
  lifeSource: LifeSource | null
  lifeBasis: string | null // 예: "173 × 0.5"
  hours: number | null
  tempC: number | null
  grow: Record<string, number> // 증가 감시 항목의 지금 원시값 (항목 번호 → 값)
  alarms: DiskAlarm[] // 기준값이 필요 없는 이상 (증가 감시는 growAlarms 로 따로)
  smartRead: boolean // SMART 를 읽었는지
}

const num = (v: any): number | null => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/,/g, ""))
  return Number.isFinite(n) ? n : null
}
/** 원시값 문자열의 첫 정수 ("27 (Min/Max 9/41)" → 27) */
export const rawInt = (raw: any): number | null => {
  const m = String(raw ?? "").match(/^\s*(\d+)/)
  return m ? Number(m[1]) : null
}
const clampPct = (n: number) => Math.max(0, Math.min(100, Math.round(n)))
const normModel = (s: string) => s.replace(/_/g, " ").replace(/\s+/g, " ").trim()

export function ruleMatches(pattern: string, model: string): boolean {
  const p = normModel(String(pattern || "")).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
  if (!p) return false
  return new RegExp(`^${p}$`, "i").test(normModel(model))
}

/** Proxmox disks/smart 의 ATA 항목 → 숫자로 */
export function parseAttrs(list: any[] | undefined): SmartAttr[] {
  if (!Array.isArray(list)) return []
  return list.map(a => ({
    id: Number(String(a?.id ?? "").trim()),
    name: String(a?.name ?? ""),
    flags: String(a?.flags ?? ""),
    value: num(a?.normalized ?? a?.value) ?? NaN,
    worst: num(a?.worst) ?? NaN,
    threshold: num(a?.threshold) ?? 0,
    fail: String(a?.fail ?? "-"),
    raw: String(a?.raw ?? ""),
  })).filter(a => Number.isFinite(a.id) && a.id > 0)
}

/** 사전 고장(Pre-fail) 항목인지 — 'brief' 형식(PO--CK, 첫 글자 P) 또는 16진 플래그(0x0013, 1번 비트) */
export const isPrefail = (flags: string) => (/^0x[0-9a-f]+$/i.test(flags) ? (parseInt(flags, 16) & 1) === 1 : flags.trim().startsWith("P"))

const m1 = (text: string, re: RegExp) => { const m = text.match(re); return m ? m[1] : null }

/** 디스크 하나 판단 */
export function evaluateDisk(d: RawDisk, smart: RawSmart, cfg: DiskConfig): DiskView {
  const model = normModel(String(d.model || ""))
  const serial = String(d.serial || "").trim()
  const devpath = String(d.devpath || "")
  const type = String(d.type || "unknown").toLowerCase()
  const isSsd = type === "ssd" || type === "nvme"
  const name = `${devpath}${model ? ` (${model})` : ""}`
  const health = String(smart?.health || d.health || "UNKNOWN").toUpperCase()
  const attrs = parseAttrs(smart?.attributes)
  const text = typeof smart?.text === "string" ? smart.text : ""
  const alarms: DiskAlarm[] = []
  const key = serial || devpath
  const ak = (s: string) => `disk:${key}:${s}`

  // ---- 수명 ----
  let lifePct: number | null = null
  let lifeSource: LifeSource | null = null
  let lifeBasis: string | null = null
  const rule = isSsd && attrs.length ? (cfg.rules || []).find(r => ruleMatches(r.pattern, model) && attrs.some(a => a.id === r.attr)) : undefined
  if (rule) {
    const a = attrs.find(x => x.id === rule.attr)!
    if (Number.isFinite(a.value)) {
      lifePct = clampPct(a.value * (Number(rule.scale) || 1))
      lifeSource = "rule"
      lifeBasis = `${rule.attr} × ${rule.scale}`
    }
  }
  if (lifePct == null) {
    const w = num(d.wearout)
    if (w != null && d.wearout !== "N/A") { lifePct = clampPct(w); lifeSource = "pve"; lifeBasis = "Proxmox" }
  }
  if (lifePct == null && text) {
    const used = num(m1(text, /Percentage Used:\s*([\d,]+)%/i)) ?? num(m1(text, /Percentage used endurance indicator:\s*([\d,]+)%/i))
    if (used != null) { lifePct = clampPct(100 - used); lifeSource = "smart"; lifeBasis = "100 − used" }
  }

  // ---- 사용 시간·온도 ----
  let hours: number | null = null
  let tempC: number | null = null
  const byId = (id: number) => attrs.find(a => a.id === id)
  if (attrs.length) {
    hours = rawInt(byId(9)?.raw)
    tempC = rawInt((byId(194) || byId(190))?.raw)
  } else if (text) {
    hours = num(m1(text, /Power On Hours:\s*([\d,]+)/i)) ?? num(m1(text, /Accumulated power on time, hours:minutes\s*([\d,]+)/i))
    tempC = num(m1(text, /^Temperature:\s*(\d+)\s*Celsius/im)) ?? num(m1(text, /Current Drive Temperature:\s*(\d+)\s*C/i))
  }

  // ---- 이상 ----
  if (health === "FAILED" || /FAILED/.test(health)) {
    alarms.push({ key: ak("health"), severity: "critical", text: { ko: `디스크 ${name} SMART 판정 실패 — 교체를 준비하세요`, en: `Disk ${name} failed its SMART health check — plan a replacement` } })
  }
  for (const a of attrs) {
    if (!(a.threshold > 0) || !Number.isFinite(a.value) || a.value > a.threshold) continue
    const pre = isPrefail(a.flags)
    alarms.push({
      key: ak(`attr${a.id}`), severity: pre ? "critical" : "warning",
      text: { ko: `디스크 ${name} SMART ${a.id}번(${a.name}) 현재값 ${a.value} — 임계값 ${a.threshold} 이하`, en: `Disk ${name} SMART ${a.id} (${a.name}) is ${a.value}, at or below its threshold ${a.threshold}` },
    })
  }
  const COUNTERS: { id: number; re: RegExp; ko: string; en: string }[] = [
    { id: 5, re: /realloc/i, ko: "재할당 섹터", en: "reallocated sectors" },
    { id: 187, re: /uncorrect/i, ko: "정정 불가 오류", en: "uncorrectable errors" },
    { id: 197, re: /pending/i, ko: "대기 섹터", en: "pending sectors" },
  ]
  for (const c of COUNTERS) {
    const a = byId(c.id)
    const raw = a && c.re.test(a.name) ? rawInt(a.raw) : null
    if (raw && raw > 0) alarms.push({ key: ak(`cnt${c.id}`), severity: "warning", text: { ko: `디스크 ${name} ${c.ko} ${raw}개`, en: `Disk ${name}: ${raw} ${c.en}` } })
  }
  if (text) {
    const cw = m1(text, /Critical Warning:\s*0x([0-9a-f]+)/i)
    if (cw && parseInt(cw, 16) !== 0) alarms.push({ key: ak("nvmecw"), severity: "critical", text: { ko: `디스크 ${name} NVMe 위험 경고(0x${cw})`, en: `Disk ${name} reports NVMe critical warning 0x${cw}` } })
    const spare = num(m1(text, /Available Spare:\s*(\d+)%/i))
    const spareThr = num(m1(text, /Available Spare Threshold:\s*(\d+)%/i))
    if (spare != null && spareThr != null && spareThr > 0 && spare <= spareThr) {
      alarms.push({ key: ak("spare"), severity: "critical", text: { ko: `디스크 ${name} 예비 공간 ${spare}% — 임계 ${spareThr}% 이하`, en: `Disk ${name} available spare ${spare}% is at or below ${spareThr}%` } })
    }
    const media = num(m1(text, /Media and Data Integrity Errors:\s*([\d,]+)/i))
    if (media && media > 0) alarms.push({ key: ak("media"), severity: "warning", text: { ko: `디스크 ${name} 매체 무결성 오류 ${media}건`, en: `Disk ${name}: ${media} media and data integrity errors` } })
  }
  if (lifePct != null) {
    const crit = Number(cfg.critPct), warn = Number(cfg.warnPct)
    const sev: Severity | null = lifePct <= crit ? "critical" : lifePct <= warn ? "warning" : null
    if (sev) {
      const est = lifeSource === "rule"
      alarms.push({
        key: ak("life"), severity: sev,
        text: { ko: `디스크 ${name} 남은 수명 ${lifePct}%${est ? " (추정)" : ""} — ${sev === "critical" ? "교체 필요" : "교체 계획 필요"}`, en: `Disk ${name} has ${lifePct}% life left${est ? " (estimated)" : ""} — ${sev === "critical" ? "replace it" : "plan a replacement"}` },
      })
    }
  }

  const grow: Record<string, number> = {}
  for (const id of rule?.grow || []) {
    const v = rawInt(byId(id)?.raw)
    if (v != null) grow[String(id)] = v
  }

  return {
    key, devpath, model, serial, type, size: num(d.size), health, lifePct, lifeSource, lifeBasis, hours, tempC, grow, alarms,
    smartRead: !!smart && (attrs.length > 0 || !!text || !!smart.health),
  }
}

export type GrowBase = Record<string, Record<string, number>> // 디스크 key → 항목 번호 → 처음 본 원시값

/** 증가 감시 — 처음 본 값을 기준으로 저장하고, 늘었으면 주의. 기준은 지우지 않음(디스크가 빠지면 정리) */
export function growAlarms(disks: DiskView[], base: GrowBase | undefined): { alarms: DiskAlarm[]; base: GrowBase } {
  const next: GrowBase = {}
  const alarms: DiskAlarm[] = []
  for (const d of disks) {
    const old = base?.[d.key] || {}
    const cur: Record<string, number> = {}
    for (const [id, v] of Object.entries(d.grow)) {
      const b = old[id] ?? v
      cur[id] = b
      if (v > b) {
        const name = `${d.devpath}${d.model ? ` (${d.model})` : ""}`
        alarms.push({
          key: `disk:${d.key}:grow${id}`, severity: "warning",
          text: { ko: `디스크 ${name} SMART ${id}번 증가 (처음 ${b} → 지금 ${v})${id === "169" ? " — 불량 블록" : ""}`, en: `Disk ${name} SMART ${id} increased (first ${b}, now ${v})${id === "169" ? " — bad blocks" : ""}` },
        })
      }
    }
    if (Object.keys(cur).length) next[d.key] = cur
  }
  return { alarms, base: next }
}

/** 설정 정리 (저장 전) */
export function normalizeConfig(input: any, prev: DiskConfig = DEFAULT_DISK_CONFIG): DiskConfig {
  const pct = (v: any, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : d }
  const warnPct = pct(input?.warnPct, prev.warnPct)
  const critPct = Math.min(pct(input?.critPct, prev.critPct), warnPct)
  const rules = Array.isArray(input?.rules)
    ? input.rules.slice(0, 50).map((r: any) => ({
        pattern: String(r?.pattern || "").trim().slice(0, 80),
        attr: Math.round(Number(r?.attr)),
        scale: Number(r?.scale),
        grow: (Array.isArray(r?.grow) ? r.grow : String(r?.grow ?? "").split(/[\s,]+/)).map((x: any) => Math.round(Number(x))).filter((x: number) => x > 0 && x < 256).slice(0, 10),
        note: String(r?.note || "").slice(0, 200) || undefined,
      })).filter((r: LifeRule) => r.pattern && r.attr > 0 && r.attr < 256 && Number.isFinite(r.scale) && r.scale > 0 && r.scale <= 10)
    : prev.rules
  return { enabled: typeof input?.enabled === "boolean" ? input.enabled : prev.enabled, warnPct, critPct, rules }
}
