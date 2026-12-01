// MOAVI: 디스크 수명·SMART 판단 — mkspve01 도시바 SATA SSD 실제 값, NVMe·SAS 원문, 증가 감시
import { describe, expect, it } from "vitest"

import { DEFAULT_DISK_CONFIG, evaluateDisk, growAlarms, isPrefail, normalizeConfig, rawInt, ruleMatches } from "./smart"

// mkspve01 /dev/sda (smartctl -A, 2026-11-19) — Proxmox brief 형식으로
const toshibaAttrs = [
  [1, "Raw_Read_Error_Rate", "-O-R--", 100, 96, 0, "0"],
  [5, "Reallocated_Sector_Ct", "PO--CK", 100, 100, 50, "0"],
  [9, "Power_On_Hours", "-O--CK", 100, 100, 0, "52299"],
  [169, "Unknown_Attribute", "PO--C-", 100, 100, 10, "100"],
  [173, "Unknown_Attribute", "-O--C-", 164, 164, 0, "18846395872394"],
  [187, "Reported_Uncorrect", "-O--CK", 100, 100, 0, "0"],
  [194, "Temperature_Celsius", "-O---K", 73, 59, 0, "27 (Min/Max 9/41)"],
  [197, "Current_Pending_Sector", "-O--C-", 100, 100, 0, "0"],
].map(([id, name, flags, value, worst, threshold, raw]) => ({ id: String(id), name, flags, value, normalized: value, worst, threshold, fail: "-", raw }))

const toshiba = { devpath: "/dev/sda", model: "TOSHIBA_THNSNJ1T02CSX", serial: "X1", type: "ssd", health: "PASSED", wearout: "N/A", size: 1024209543168 }

describe("evaluateDisk", () => {
  it("도시바 SATA SSD: 173 × 0.5 규칙 → 82% (추정), 이상 없음", () => {
    const v = evaluateDisk(toshiba, { health: "PASSED", type: "ata", attributes: toshibaAttrs }, DEFAULT_DISK_CONFIG)
    expect(v.lifePct).toBe(82)
    expect(v.lifeSource).toBe("rule")
    expect(v.hours).toBe(52299)
    expect(v.tempC).toBe(27)
    expect(v.alarms).toEqual([])
    expect(v.grow).toEqual({ "169": 100 })
  })

  it("규칙이 없으면 Proxmox 값 없음 → 수명 모름", () => {
    const v = evaluateDisk(toshiba, { health: "PASSED", type: "ata", attributes: toshibaAttrs }, { ...DEFAULT_DISK_CONFIG, rules: [] })
    expect(v.lifePct).toBeNull()
  })

  it("HDD 에는 규칙을 쓰지 않음", () => {
    const v = evaluateDisk({ ...toshiba, type: "hdd" }, { health: "PASSED", type: "ata", attributes: toshibaAttrs }, DEFAULT_DISK_CONFIG)
    expect(v.lifeSource).toBeNull()
  })

  it("Proxmox wearout(남은 %) 사용, 기준 이하면 알림", () => {
    const v = evaluateDisk({ devpath: "/dev/sdb", model: "Samsung SSD", type: "ssd", health: "PASSED", wearout: 15 }, null, DEFAULT_DISK_CONFIG)
    expect(v.lifePct).toBe(15)
    expect(v.lifeSource).toBe("pve")
    expect(v.alarms.map(a => a.severity)).toEqual(["warning"])
    const c = evaluateDisk({ devpath: "/dev/sdb", type: "ssd", wearout: 8 }, null, DEFAULT_DISK_CONFIG)
    expect(c.alarms[0].severity).toBe("critical")
  })

  it("SMART 실패·사전 고장 임계값·재할당 섹터", () => {
    const attrs = toshibaAttrs.map(a => (a.id === "5" ? { ...a, value: 40, normalized: 40, raw: "12" } : a))
    const v = evaluateDisk(toshiba, { health: "FAILED", type: "ata", attributes: attrs }, DEFAULT_DISK_CONFIG)
    const keys = v.alarms.map(a => `${a.key.split(":").pop()}:${a.severity}`)
    expect(keys).toEqual(["health:critical", "attr5:critical", "cnt5:warning"])
  })

  it("NVMe 원문: 사용률·위험 경고·예비 공간·온도", () => {
    const text = [
      "Critical Warning:                   0x04",
      "Temperature:                        41 Celsius",
      "Available Spare:                    5%",
      "Available Spare Threshold:          10%",
      "Percentage Used:                    93%",
      "Power On Hours:                     12,345",
      "Media and Data Integrity Errors:    0",
    ].join("\n")
    const v = evaluateDisk({ devpath: "/dev/nvme0n1", model: "KIOXIA KCD6", type: "nvme", health: "PASSED" }, { health: "PASSED", type: "text", text }, DEFAULT_DISK_CONFIG)
    expect(v.lifePct).toBe(7)
    expect(v.lifeSource).toBe("smart")
    expect(v.hours).toBe(12345)
    expect(v.tempC).toBe(41)
    expect(v.alarms.map(a => a.key.split(":").pop())).toEqual(["nvmecw", "spare", "life"])
  })

  it("SAS 원문: Percentage used endurance indicator", () => {
    const v = evaluateDisk({ devpath: "/dev/sdc", type: "ssd" }, { type: "text", text: "Percentage used endurance indicator: 3%\nCurrent Drive Temperature:     30 C" }, DEFAULT_DISK_CONFIG)
    expect(v.lifePct).toBe(97)
    expect(v.tempC).toBe(30)
  })
})

describe("growAlarms", () => {
  it("처음 값은 기준, 늘면 주의", () => {
    const d = evaluateDisk(toshiba, { health: "PASSED", type: "ata", attributes: toshibaAttrs }, DEFAULT_DISK_CONFIG)
    const first = growAlarms([d], undefined)
    expect(first.alarms).toEqual([])
    expect(first.base).toEqual({ X1: { "169": 100 } })
    const more = { ...d, grow: { "169": 104 } }
    const second = growAlarms([more], first.base)
    expect(second.alarms).toHaveLength(1)
    expect(second.base).toEqual({ X1: { "169": 100 } })
  })
})

describe("helpers", () => {
  it("모델 패턴·플래그·원시값", () => {
    expect(ruleMatches("TOSHIBA*", "TOSHIBA_THNSNJ1T02CSX")).toBe(true)
    expect(ruleMatches("toshiba thnsnj*", "TOSHIBA THNSNJ1T02CSX")).toBe(true)
    expect(ruleMatches("TOSHIBA*", "KIOXIA EXCERIA")).toBe(false)
    expect(isPrefail("PO--CK")).toBe(true)
    expect(isPrefail("-O--CK")).toBe(false)
    expect(isPrefail("0x0013")).toBe(true)
    expect(isPrefail("0x0012")).toBe(false)
    expect(rawInt("27 (Min/Max 9/41)")).toBe(27)
  })

  it("설정 정리: 위험 기준은 주의 기준 이하, 잘못된 규칙 제외", () => {
    const c = normalizeConfig({ warnPct: 15, critPct: 30, rules: [{ pattern: "A*", attr: 173, scale: 0.5, grow: "169, 5" }, { pattern: "", attr: 1, scale: 1 }] })
    expect(c.critPct).toBe(15)
    expect(c.rules).toHaveLength(1)
    expect(c.rules[0].grow).toEqual([169, 5])
  })
})
