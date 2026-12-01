// MOAVI UPS 상태 조회 (SNMP v2c, 조회 전용)
//  · 표준 UPS-MIB (RFC 1628, mib-2 33) — 값과 의미는 RFC 1628 원문 기준
//      출력 전원(upsOutputSource): other(1) none(2) normal(3) bypass(4) battery(5) booster(6) reducer(7)
//      배터리(upsBatteryStatus): unknown(1) batteryNormal(2) batteryLow(3) batteryDepleted(4)
//      경보 표(upsAlarmTable)의 upsAlarmDescr → upsWellKnownAlarms 1~24
//  · APC PowerNet MIB (enterprise 318) — apc.ts. APC 장비(sysObjectID 가 318 아래)면 먼저 쓰고, 못 읽으면 UPS-MIB
//  이상 항목(alarms)은 BMC 와 같은 모양 — 하드웨어 감시(lib/moavi/bmc/monitor.ts)가 알림·메일·보고서로 처리
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ups/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { Health, HwAlarm } from "@/lib/moavi/bmc/redfish"
import type { Bi } from "@/lib/moavi/i18n"

import { numOf, snmpGet, snmpWalk, strOf, type SnmpTarget } from "./snmp"

export type UpsSource = "online" | "battery" | "bypass" | "boost" | "trim" | "off" | "other" | "unknown"
export type UpsBattery = "normal" | "low" | "depleted" | "fault" | "absent" | "unknown" // fault·absent 는 APC 만

export type UpsStatus = {
  mib: "apc" | "ups-mib"
  vendor: string
  model: string
  firmware: string
  serial: string
  name: string
  source: UpsSource
  battery: UpsBattery
  chargePct: number | null
  runtimeMin: number | null
  onBatterySec: number | null
  replaceBattery: boolean | null // 배터리 교체 필요 (UPS-MIB 는 경보 BatteryBad 로만 알 수 있음)
  tempC: number | null
  loadPct: number | null
  inputVolts: number | null
  health: Health
  alarms: HwAlarm[]
  issues: Bi[]
}

export const SYS = { descr: "1.3.6.1.2.1.1.1.0", objectId: "1.3.6.1.2.1.1.2.0", name: "1.3.6.1.2.1.1.5.0" }
export const APC_ENTERPRISE = "1.3.6.1.4.1.318"
const U = "1.3.6.1.2.1.33.1"
export const UPS_MIB = {
  manufacturer: `${U}.1.1.0`, model: `${U}.1.2.0`, softwareVersion: `${U}.1.3.0`, name: `${U}.1.5.0`,
  batteryStatus: `${U}.2.1.0`, secondsOnBattery: `${U}.2.2.0`, minutesRemaining: `${U}.2.3.0`, chargeRemaining: `${U}.2.4.0`, batteryTemp: `${U}.2.7.0`,
  inputVoltage1: `${U}.3.3.1.3.1`,
  outputSource: `${U}.4.1.0`, outputLoad: (line: number) => `${U}.4.4.1.5.${line}`,
  alarmsPresent: `${U}.6.1.0`, alarmDescr: `${U}.6.2.1.2`, wellKnown: `${U}.6.3`,
}

const SOURCE: Record<number, UpsSource> = { 1: "other", 2: "off", 3: "online", 4: "bypass", 5: "battery", 6: "boost", 7: "trim" }
const BATTERY: Record<number, UpsBattery> = { 1: "unknown", 2: "normal", 3: "low", 4: "depleted" }

/** RFC 1628 upsWellKnownAlarms 번호 → 등급·문구 (TestInProgress(24) 는 알리지 않음) */
const WELL_KNOWN: Record<number, { sev: HwAlarm["severity"]; ko: string; en: string }> = {
  1: { sev: "critical", ko: "배터리 불량 (교체 필요)", en: "Battery bad (replace)" },
  2: { sev: "critical", ko: "정전 — 배터리로 운전 중", en: "On battery (input power lost)" },
  3: { sev: "critical", ko: "배터리 부족", en: "Battery low" },
  4: { sev: "critical", ko: "배터리 방전", en: "Battery depleted" },
  5: { sev: "warning", ko: "온도 이상", en: "Temperature out of range" },
  6: { sev: "warning", ko: "입력 전원 이상", en: "Input power out of tolerance" },
  7: { sev: "critical", ko: "출력 전원 이상", en: "Output out of tolerance" },
  8: { sev: "critical", ko: "출력 과부하", en: "Output overload" },
  9: { sev: "warning", ko: "바이패스 운전 중", en: "On bypass" },
  10: { sev: "warning", ko: "바이패스 전원 이상", en: "Bypass out of tolerance" },
  11: { sev: "warning", ko: "요청에 따라 출력 꺼짐", en: "Output off as requested" },
  12: { sev: "warning", ko: "요청에 따라 UPS 꺼짐", en: "UPS off as requested" },
  13: { sev: "warning", ko: "충전기 고장", en: "Charger failed" },
  14: { sev: "critical", ko: "UPS 출력 꺼짐", en: "UPS output off" },
  15: { sev: "critical", ko: "UPS 시스템 꺼짐", en: "UPS system off" },
  16: { sev: "warning", ko: "팬 고장", en: "Fan failure" },
  17: { sev: "critical", ko: "퓨즈 고장", en: "Fuse failure" },
  18: { sev: "warning", ko: "일반 고장", en: "General fault" },
  19: { sev: "warning", ko: "자가 진단 실패", en: "Diagnostic test failed" },
  20: { sev: "warning", ko: "UPS 내부 통신 끊김", en: "Communications with the UPS lost" },
  21: { sev: "warning", ko: "전원 복구 대기 중", en: "Awaiting power" },
  22: { sev: "critical", ko: "종료 예정", en: "Shutdown pending" },
  23: { sev: "critical", ko: "곧 종료됨", en: "Shutdown imminent" },
}

export const LOAD_WARN = 80
export const LOAD_CRIT = 95

const rank = { warning: 1, critical: 2 } as const
export function healthOf(alarms: HwAlarm[]): Health {
  if (alarms.some(a => a.severity === "critical")) return "Critical"
  if (alarms.length) return "Warning"
  return "OK"
}

/** 공통 판단 — 출력 전원·배터리·부하·교체 필요 (경보 표에 같은 내용이 있으면 키가 같아 한 번만) */
export function baseAlarms(s: Pick<UpsStatus, "source" | "battery" | "loadPct" | "replaceBattery" | "runtimeMin">): HwAlarm[] {
  const out: HwAlarm[] = []
  const add = (key: string, severity: HwAlarm["severity"], ko: string, en: string) => out.push({ key, severity, text: { ko, en } })
  if (s.source === "battery") add("ups:onbattery", "critical", `정전 — 배터리로 운전 중${s.runtimeMin != null ? ` (남은 시간 약 ${s.runtimeMin}분)` : ""}`, `On battery (input power lost)${s.runtimeMin != null ? ` — about ${s.runtimeMin} min left` : ""}`)
  if (s.source === "bypass") add("ups:bypass", "warning", "바이패스 운전 중 (UPS 보호 없음)", "On bypass (no UPS protection)")
  if (s.source === "off") add("ups:outputoff", "critical", "UPS 출력 없음", "No UPS output")
  if (s.battery === "low") add("ups:batterylow", "critical", "배터리 부족", "Battery low")
  if (s.battery === "depleted") add("ups:batterydepleted", "critical", "배터리 방전", "Battery depleted")
  if (s.battery === "fault") add("ups:batteryfault", "critical", "배터리 고장", "Battery failure")
  if (s.battery === "absent") add("ups:batteryabsent", "critical", "배터리 미장착", "No batteries installed")
  if (s.replaceBattery) add("ups:replacebattery", "warning", "배터리 교체 필요", "Battery needs replacing")
  if (s.loadPct != null && s.loadPct >= LOAD_WARN) {
    const crit = s.loadPct >= LOAD_CRIT
    add("ups:load", crit ? "critical" : "warning", `출력 부하 ${s.loadPct}% (${crit ? "위험" : "주의"} 기준 ${crit ? LOAD_CRIT : LOAD_WARN}%)`, `Output load ${s.loadPct}% (${crit ? "critical" : "warning"} at ${crit ? LOAD_CRIT : LOAD_WARN}%)`)
  }
  return out
}

/** 경보 표의 well-known 번호 → 이상 항목 (공통 판단과 같은 내용은 그쪽 키를 씀) */
const SAME_AS: Record<number, string> = { 1: "ups:replacebattery", 2: "ups:onbattery", 3: "ups:batterylow", 4: "ups:batterydepleted", 9: "ups:bypass", 14: "ups:outputoff" }
export function wellKnownAlarms(ids: number[]): HwAlarm[] {
  const out: HwAlarm[] = []
  for (const n of ids) {
    const w = WELL_KNOWN[n]
    if (!w) continue
    out.push({ key: SAME_AS[n] || `ups:alarm${n}`, severity: w.sev, text: { ko: w.ko, en: w.en } })
  }
  return out
}

/** 같은 키는 하나로 (등급은 높은 쪽, 문구는 공통 판단 쪽 — 남은 시간 등 숫자가 있음) */
export function mergeAlarms(...lists: HwAlarm[][]): HwAlarm[] {
  const m = new Map<string, HwAlarm>()
  for (const list of lists) for (const a of list) {
    const o = m.get(a.key)
    if (!o) m.set(a.key, a)
    else if (rank[a.severity] > rank[o.severity]) m.set(a.key, { ...o, severity: a.severity })
  }
  return [...m.values()]
}

/** 표준 UPS-MIB 로 읽기 */
export async function readUpsMib(t: SnmpTarget, sysName = ""): Promise<UpsStatus> {
  const m = await snmpGet(t, [
    UPS_MIB.manufacturer, UPS_MIB.model, UPS_MIB.softwareVersion, UPS_MIB.name,
    UPS_MIB.batteryStatus, UPS_MIB.secondsOnBattery, UPS_MIB.minutesRemaining, UPS_MIB.chargeRemaining, UPS_MIB.batteryTemp,
    UPS_MIB.inputVoltage1, UPS_MIB.outputSource, UPS_MIB.outputLoad(1), UPS_MIB.outputLoad(2), UPS_MIB.outputLoad(3), UPS_MIB.alarmsPresent,
  ])
  const src = numOf(m, UPS_MIB.outputSource)
  if (src === null && numOf(m, UPS_MIB.batteryStatus) === null) {
    throw { ko: "이 장비에서 UPS 정보(UPS-MIB)를 찾지 못했습니다 — UPS 네트워크 카드 주소·SNMP 설정을 확인하세요", en: "No UPS information (UPS-MIB) found on this device — check the UPS network card address and SNMP settings" }
  }
  const loads = [1, 2, 3].map(l => numOf(m, UPS_MIB.outputLoad(l))).filter((x): x is number => x !== null)
  let alarmIds: number[] = []
  if ((numOf(m, UPS_MIB.alarmsPresent) || 0) > 0) {
    const rows = await snmpWalk(t, UPS_MIB.alarmDescr, 32).catch(() => [])
    alarmIds = rows.map(r => String(r.value || "")).filter(v => v.startsWith(UPS_MIB.wellKnown + ".")).map(v => Number(v.slice(UPS_MIB.wellKnown.length + 1).split(".")[0]))
  }
  const base = {
    source: src === null ? "unknown" as const : SOURCE[src] || "other",
    battery: BATTERY[numOf(m, UPS_MIB.batteryStatus) ?? 1] || "unknown",
    loadPct: loads.length ? Math.max(...loads) : null,
    replaceBattery: alarmIds.includes(1) ? true : null,
    runtimeMin: numOf(m, UPS_MIB.minutesRemaining),
  }
  const alarms = mergeAlarms(baseAlarms(base), wellKnownAlarms(alarmIds))
  return {
    mib: "ups-mib",
    vendor: strOf(m, UPS_MIB.manufacturer),
    model: strOf(m, UPS_MIB.model),
    firmware: strOf(m, UPS_MIB.softwareVersion),
    serial: "",
    name: strOf(m, UPS_MIB.name) || sysName,
    ...base,
    chargePct: numOf(m, UPS_MIB.chargeRemaining),
    onBatterySec: numOf(m, UPS_MIB.secondsOnBattery),
    tempC: numOf(m, UPS_MIB.batteryTemp),
    inputVolts: numOf(m, UPS_MIB.inputVoltage1),
    health: healthOf(alarms),
    alarms,
    issues: alarms.map(a => a.text),
  }
}

/** UPS 하나 읽기 — APC 면 PowerNet MIB 를 먼저, 못 읽거나 APC 가 아니면 표준 UPS-MIB */
export async function readUps(t: SnmpTarget): Promise<UpsStatus> {
  const sys = await snmpGet(t, [SYS.descr, SYS.objectId, SYS.name])
  const objectId = strOf(sys, SYS.objectId)
  if (objectId.startsWith(APC_ENTERPRISE + ".")) {
    const { readApc } = await import("./apc")
    const apc = await readApc(t, strOf(sys, SYS.name)).catch(() => null)
    if (apc) return apc
  }
  return readUpsMib(t, strOf(sys, SYS.name))
}
