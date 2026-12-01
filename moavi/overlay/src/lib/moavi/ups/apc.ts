// MOAVI UPS — APC PowerNet MIB (enterprise 318) 읽기
//  OID·값 의미는 Schneider Electric 공식 PowerNet MIB 4.6.0 (powernet460.mib, 2026-07-09) 기준
//   upsBasicIdentModel 1.1.1.1 · upsBasicIdentName 1.1.1.2 · upsAdvIdentFirmwareRevision 1.2.1 · upsAdvIdentSerialNumber 1.2.3
//   upsBasicBatteryStatus 2.1.1 { unknown(1) batteryNormal(2) batteryLow(3) batteryInFaultCondition(4) noBatteryPresent(5) }
//   upsBasicBatteryTimeOnBattery 2.1.2 (TimeTicks) · upsAdvBatteryCapacity 2.2.1 (%, 미지원 0) · upsAdvBatteryTemperature 2.2.2 (°C, 없으면 255)
//   upsAdvBatteryRunTimeRemaining 2.2.3 (TimeTicks, 없으면 4294967295) · upsAdvBatteryReplaceIndicator 2.2.4 { no(1) needs(2) }
//   upsHighPrecBatteryCapacity 2.3.1 (0.1%) · upsAdvInputLineVoltage 3.2.1 (VAC) · upsAdvInputLineFailCause 3.2.5
//   upsBasicOutputStatus 4.1.1 (아래 OUTPUT) · upsAdvOutputLoad 4.2.3 (%) · upsHighPrecOutputLoad 4.3.3 (0.1%)
//   upsAdvStateAbnormalConditions 11.2.1 — 고장 플래그 32개 문자열 (왼쪽부터 1번, 'UNKNOWN'·'NOT SUPPORTED' 가능)
//  (모두 1.3.6.1.4.1.318.1.1.1 아래, 값 하나짜리라 끝에 .0)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ups/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { HwAlarm } from "@/lib/moavi/bmc/redfish"

import { baseAlarms, healthOf, mergeAlarms, type UpsBattery, type UpsSource, type UpsStatus } from "./read"
import { numOf, snmpGet, strOf, type SnmpTarget } from "./snmp"

const A = "1.3.6.1.4.1.318.1.1.1"
export const APC = {
  model: `${A}.1.1.1.0`, name: `${A}.1.1.2.0`, firmware: `${A}.1.2.1.0`, serial: `${A}.1.2.3.0`,
  batteryStatus: `${A}.2.1.1.0`, timeOnBattery: `${A}.2.1.2.0`, capacity: `${A}.2.2.1.0`, temperature: `${A}.2.2.2.0`,
  runtime: `${A}.2.2.3.0`, replace: `${A}.2.2.4.0`, capacityHigh: `${A}.2.3.1.0`,
  inputVoltage: `${A}.3.2.1.0`, failCause: `${A}.3.2.5.0`,
  outputStatus: `${A}.4.1.1.0`, load: `${A}.4.2.3.0`, loadHigh: `${A}.4.3.3.0`,
  abnormal: `${A}.11.2.1.0`,
}

/** upsBasicOutputStatus → 공통 상태. 시험·절전·대기 계열은 'other' (알리지 않음) */
const OUTPUT: Record<number, UpsSource> = {
  1: "unknown", 2: "online", 3: "battery", 4: "boost", 5: "off", 6: "bypass", 7: "off", 8: "other", 9: "bypass",
  10: "bypass", 11: "off", 12: "trim", 13: "online", 14: "online", 15: "other", 16: "bypass", 17: "online", 18: "online",
  19: "other", 20: "online", 21: "other", 22: "other", 23: "online", 24: "other", 25: "other", 26: "other", 27: "other", 28: "other",
}
const BATTERY: Record<number, UpsBattery> = { 1: "unknown", 2: "normal", 3: "low", 4: "fault", 5: "absent" }

/** upsAdvInputLineFailCause — 마지막으로 배터리로 넘어간 이유 */
const FAIL_CAUSE: Record<number, { ko: string; en: string }> = {
  2: { ko: "입력 과전압", en: "high line voltage" }, 3: { ko: "입력 저전압", en: "brownout" }, 4: { ko: "정전", en: "blackout" },
  5: { ko: "순간 전압 강하(작음)", en: "small momentary sag" }, 6: { ko: "순간 전압 강하(큼)", en: "deep momentary sag" },
  7: { ko: "순간 전압 상승(작음)", en: "small momentary spike" }, 8: { ko: "순간 전압 상승(큼)", en: "large momentary spike" },
  9: { ko: "자가 진단", en: "self test" }, 10: { ko: "전압 급변", en: "rate of voltage change" },
}

/** upsAdvStateAbnormalConditions 플래그 1~32 → 등급·문구 (MIB 정의 문구를 옮김) */
const FLAGS: Record<number, { sev: HwAlarm["severity"]; ko: string; en: string }> = {
  1: { sev: "critical", ko: "전원 모듈 고장", en: "Power module failure" },
  2: { sev: "critical", ko: "주 제어 모듈 고장", en: "Main intelligence module failure" },
  3: { sev: "warning", ko: "예비 제어 모듈 고장", en: "Redundant intelligence module failure" },
  4: { sev: "critical", ko: "배터리 고장", en: "Battery failure" },
  5: { sev: "warning", ko: "부하(kVA) 경보 기준 초과", en: "Load (kVA) alarm threshold violation" },
  6: { sev: "warning", ko: "이중화 상실", en: "Redundancy lost" },
  7: { sev: "warning", ko: "이중화 경보 기준 미만", en: "Redundancy below alarm threshold" },
  8: { sev: "warning", ko: "바이패스 전원 범위 벗어남 (주파수·전압)", en: "Bypass not in range (frequency or voltage)" },
  9: { sev: "critical", ko: "바이패스 접촉기가 바이패스 상태로 고착", en: "Bypass contactor stuck in bypass" },
  10: { sev: "warning", ko: "바이패스 접촉기가 온라인 상태로 고착", en: "Bypass contactor stuck on-line" },
  11: { sev: "critical", ko: "내부 고장으로 바이패스 운전", en: "In bypass due to an internal fault" },
  12: { sev: "critical", ko: "과부하로 바이패스 운전", en: "In bypass due to an overload" },
  13: { sev: "warning", ko: "유지보수 바이패스 중", en: "In maintenance bypass" },
  14: { sev: "critical", ko: "입력 차단기 트립", en: "Input circuit breaker tripped open" },
  15: { sev: "warning", ko: "시스템 팬 고장", en: "System level fan failure" },
  16: { sev: "warning", ko: "예비 제어 모듈이 제어 중", en: "Redundant intelligence module in control" },
  17: { sev: "warning", ko: "모듈 간 통신(IIC) 고장", en: "IIC inter-module communication failure" },
  18: { sev: "critical", ko: "동작하는 전원 모듈 없음", en: "No working power modules" },
  19: { sev: "critical", ko: "바이패스 입력 주파수로 부하 차단", en: "Load shutdown from bypass (input frequency)" },
  20: { sev: "warning", ko: "남은 운전 시간이 경보 기준 미만", en: "Runtime below alarm threshold" },
  21: { sev: "warning", ko: "확장 배터리 프레임 고장", en: "Extended run frame fault" },
  22: { sev: "critical", ko: "출력 전압 범위 벗어남", en: "Output voltage out of range" },
  23: { sev: "warning", ko: "UPS 동기화 안 됨", en: "UPS not synchronized" },
  24: { sev: "critical", ko: "배터리 미장착", en: "No batteries installed" },
  25: { sev: "warning", ko: "배터리 전압 높음", en: "Battery voltage high" },
  26: { sev: "warning", ko: "UPS 고유 고장 감지", en: "UPS specific fault detected" },
  27: { sev: "warning", ko: "현장 배선 이상", en: "Site wiring fault" },
  28: { sev: "warning", ko: "역송전 보호 릴레이 열림", en: "Backfeed protection relay opened" },
  29: { sev: "critical", ko: "비상 정지(EPO) 스위치 작동", en: "EPO (emergency power off) switch activated" },
  30: { sev: "warning", ko: "UPS 감시 기능이 고장 감지", en: "UPS surveillance detected a fault" },
  31: { sev: "critical", ko: "출력 과부하 또는 단락", en: "Output overload or short circuit" },
  32: { sev: "warning", ko: "주변 온도 범위 벗어남", en: "Ambient temperature out of tolerance" },
}
// 같은 내용을 공통 판단이 이미 다루는 플래그 → 같은 키 (한 번만 알림)
const FLAG_SAME_AS: Record<number, string> = { 4: "ups:batteryfault", 24: "ups:batteryabsent" }

export function abnormalAlarms(flags: string): HwAlarm[] {
  const s = String(flags || "").trim()
  if (!/^[01]{8,64}$/.test(s)) return [] // 'UNKNOWN' · 'NOT SUPPORTED' · 빈 값
  const out: HwAlarm[] = []
  for (let i = 0; i < Math.min(32, s.length); i++) {
    if (s[i] !== "1") continue
    const f = FLAGS[i + 1]
    if (f) out.push({ key: FLAG_SAME_AS[i + 1] || `ups:apcflag${i + 1}`, severity: f.sev, text: { ko: f.ko, en: f.en } })
  }
  return out
}

const NOT_PRESENT_TICKS = 4294967295
const ticksToMin = (v: number | null) => (v === null || v >= NOT_PRESENT_TICKS ? null : Math.round(v / 6000))
const ticksToSec = (v: number | null) => (v === null || v >= NOT_PRESENT_TICKS ? null : Math.round(v / 100))

/** APC 장비 읽기 — 출력 상태도 배터리 상태도 없으면 null (호출한 쪽이 표준 UPS-MIB 로 다시 시도) */
export async function readApc(t: SnmpTarget, sysName = ""): Promise<UpsStatus | null> {
  const m = await snmpGet(t, Object.values(APC))
  const out = numOf(m, APC.outputStatus)
  const bat = numOf(m, APC.batteryStatus)
  if (out === null && bat === null) return null

  const capHigh = numOf(m, APC.capacityHigh)
  const cap = numOf(m, APC.capacity)
  const loadHigh = numOf(m, APC.loadHigh)
  const temp = numOf(m, APC.temperature)
  const replace = numOf(m, APC.replace)
  const source = out === null ? "unknown" : OUTPUT[out] || "other"
  const runtimeMin = ticksToMin(numOf(m, APC.runtime))
  const cause = FAIL_CAUSE[numOf(m, APC.failCause) ?? 0]

  const base = {
    source,
    battery: BATTERY[bat ?? 1] || "unknown",
    loadPct: loadHigh !== null ? Math.round(loadHigh / 10) : numOf(m, APC.load),
    replaceBattery: replace === 2 ? true : replace === 1 ? false : null,
    runtimeMin,
  }
  const common = baseAlarms(base)
  // 배터리 운전이면 원인(정전·저전압 등)을 문구에 붙임
  const onBat = common.find(a => a.key === "ups:onbattery")
  if (onBat && cause) onBat.text = { ko: `${onBat.text.ko} — 원인: ${cause.ko}`, en: `${onBat.text.en} — cause: ${cause.en}` }
  // 하드웨어 고장으로 바이패스(10)는 위험
  if (out === 10) {
    const i = common.findIndex(a => a.key === "ups:bypass")
    const hw: HwAlarm = { key: "ups:bypass", severity: "critical", text: { ko: "하드웨어 고장으로 바이패스 운전 (UPS 보호 없음)", en: "Hardware failure bypass (no UPS protection)" } }
    if (i >= 0) common[i] = hw
    else common.push(hw)
  }

  const alarms = mergeAlarms(common, abnormalAlarms(strOf(m, APC.abnormal)))
  return {
    mib: "apc",
    vendor: "APC",
    model: strOf(m, APC.model),
    firmware: strOf(m, APC.firmware),
    serial: strOf(m, APC.serial),
    name: strOf(m, APC.name) || sysName,
    ...base,
    // upsAdvBatteryCapacity 는 '미지원이면 0' — 배터리가 정상인데 0 이면 값 없음으로
    chargePct: capHigh !== null ? Math.round(capHigh / 10) : cap === 0 && base.battery === "normal" ? null : cap,
    onBatterySec: source === "battery" ? ticksToSec(numOf(m, APC.timeOnBattery)) : null,
    tempC: temp === null || temp >= 255 ? null : temp,
    inputVolts: numOf(m, APC.inputVoltage),
    health: healthOf(alarms),
    alarms,
    issues: alarms.map(a => a.text),
  }
}
