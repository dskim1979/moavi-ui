// MOAVI: UPS 읽기 — APC PowerNet MIB 와 표준 UPS-MIB 를 가짜 SNMP 장비(UDP)로 확인
import dgram from "dgram"
import { afterEach, describe, expect, it } from "vitest"

import { APC, abnormalAlarms } from "./apc"
import { readUps, UPS_MIB } from "./read"
import { decodeMessage, encodeResponse, TAG, type Varbind } from "./snmp"

const cmpOid = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1)
  return 0
}

let server: dgram.Socket | null = null
afterEach(() => { server?.close(); server = null })

const I = (v: number) => ({ type: TAG.INTEGER, value: v })
const G = (v: number) => ({ type: TAG.GAUGE32, value: v })
const T = (v: number) => ({ type: TAG.TIMETICKS, value: v })
const S = (v: string) => ({ type: TAG.OCTET, value: v })
const O = (v: string) => ({ type: TAG.OID, value: v })

async function agent(values: Record<string, { type: number; value: any }>): Promise<number> {
  const data: Record<string, Varbind> = {}
  for (const [oid, v] of Object.entries(values)) data[oid] = { oid, ...v }
  const order = Object.keys(data).sort(cmpOid)
  server = dgram.createSocket("udp4")
  server.on("message", (buf, r) => {
    const m = decodeMessage(buf)
    const vbs = m.varbinds.map(vb => {
      if (m.pdu === TAG.GETNEXT) {
        const next = order.find(o => cmpOid(o, vb.oid) > 0)
        return next ? data[next] : { oid: vb.oid, type: TAG.END_OF_MIB, value: null }
      }
      return data[vb.oid] || { oid: vb.oid, type: TAG.NO_SUCH_OBJECT, value: null }
    })
    server!.send(encodeResponse(m.community, m.requestId, vbs), r.port, r.address)
  })
  await new Promise<void>(res => server!.bind(0, "127.0.0.1", () => res()))
  return (server.address() as any).port
}

const SYS_APC = { "1.3.6.1.2.1.1.2.0": O("1.3.6.1.4.1.318.1.3.27"), "1.3.6.1.2.1.1.5.0": S("ups-a") }
const target = (port: number) => ({ host: "127.0.0.1", port, community: "public", timeoutMs: 500, retries: 0 })

const APC_ONLINE = {
  ...SYS_APC,
  [APC.model]: S("Smart-UPS SRT 6000"), [APC.firmware]: S("UPS 16.5"), [APC.serial]: S("AS1234567890"),
  [APC.batteryStatus]: I(2), [APC.capacity]: G(100), [APC.capacityHigh]: G(1000), [APC.temperature]: G(27),
  [APC.runtime]: T(3_600_000), [APC.replace]: I(1), [APC.inputVoltage]: G(220), [APC.failCause]: I(1),
  [APC.outputStatus]: I(2), [APC.load]: G(42), [APC.loadHigh]: G(423), [APC.abnormal]: S("0".repeat(32)),
}

describe("APC PowerNet MIB", () => {
  it("reads a healthy online UPS", async () => {
    const st = await readUps(target(await agent(APC_ONLINE)))
    expect(st).toMatchObject({
      mib: "apc", vendor: "APC", model: "Smart-UPS SRT 6000", serial: "AS1234567890", source: "online", battery: "normal",
      chargePct: 100, runtimeMin: 600, loadPct: 42, tempC: 27, inputVolts: 220, replaceBattery: false, health: "OK", alarms: [],
    })
  })

  it("alerts on battery with the transfer cause and the remaining time", async () => {
    const st = await readUps(target(await agent({ ...APC_ONLINE, [APC.outputStatus]: I(3), [APC.failCause]: I(4), [APC.runtime]: T(720_000), [APC.timeOnBattery]: T(12_000) })))
    expect(st.source).toBe("battery")
    expect(st.onBatterySec).toBe(120)
    expect(st.alarms).toEqual([{ key: "ups:onbattery", severity: "critical", text: { ko: "정전 — 배터리로 운전 중 (남은 시간 약 120분) — 원인: 정전", en: "On battery (input power lost) — about 120 min left — cause: blackout" } }])
    expect(st.health).toBe("Critical")
  })

  it("alerts battery replacement, overload and fault flags once each", async () => {
    const flags = "0".repeat(3) + "1" + "0".repeat(27) + "1" // 4: 배터리 고장, 32: 주변 온도
    const st = await readUps(target(await agent({ ...APC_ONLINE, [APC.replace]: I(2), [APC.loadHigh]: G(970), [APC.batteryStatus]: I(4), [APC.abnormal]: S(flags) })))
    expect(st.alarms.map(a => [a.key, a.severity])).toEqual([
      ["ups:batteryfault", "critical"], ["ups:replacebattery", "warning"], ["ups:load", "critical"], ["ups:apcflag32", "warning"],
    ])
  })

  it("treats 'not present' values as missing", async () => {
    const st = await readUps(target(await agent({ ...APC_ONLINE, [APC.runtime]: T(4294967295), [APC.temperature]: G(255) })))
    expect(st).toMatchObject({ runtimeMin: null, tempC: null })
  })

  it("ignores UNKNOWN or unsupported fault flags", () => {
    expect(abnormalAlarms("UNKNOWN")).toEqual([])
    expect(abnormalAlarms("NOT SUPPORTED")).toEqual([])
  })
})

describe("standard UPS-MIB (RFC 1628)", () => {
  const BASE = {
    "1.3.6.1.2.1.1.2.0": O("1.3.6.1.4.1.534.1"), // APC 가 아닌 장비
    [UPS_MIB.manufacturer]: S("Eaton"), [UPS_MIB.model]: S("9PX 3000"), [UPS_MIB.batteryStatus]: I(2),
    [UPS_MIB.minutesRemaining]: I(35), [UPS_MIB.chargeRemaining]: I(98), [UPS_MIB.outputSource]: I(3),
    [UPS_MIB.outputLoad(1)]: I(30), [UPS_MIB.inputVoltage1]: I(229), [UPS_MIB.alarmsPresent]: G(0),
  }

  it("reads a healthy UPS", async () => {
    const st = await readUps(target(await agent(BASE)))
    expect(st).toMatchObject({ mib: "ups-mib", vendor: "Eaton", source: "online", battery: "normal", chargePct: 98, runtimeMin: 35, loadPct: 30, health: "OK" })
  })

  it("reads the alarm table and merges it with the output source", async () => {
    const st = await readUps(target(await agent({
      ...BASE, [UPS_MIB.outputSource]: I(5), [UPS_MIB.batteryStatus]: I(3), [UPS_MIB.alarmsPresent]: G(3),
      [`${UPS_MIB.alarmDescr}.1`]: O(`${UPS_MIB.wellKnown}.2`), [`${UPS_MIB.alarmDescr}.2`]: O(`${UPS_MIB.wellKnown}.3`), [`${UPS_MIB.alarmDescr}.3`]: O(`${UPS_MIB.wellKnown}.24`),
    })))
    expect(st.alarms.map(a => a.key)).toEqual(["ups:onbattery", "ups:batterylow"]) // 시험 중(24)은 알리지 않음
  })

  it("falls back to UPS-MIB when an APC card does not answer the PowerNet MIB", async () => {
    const st = await readUps(target(await agent({ ...BASE, ...SYS_APC })))
    expect(st.mib).toBe("ups-mib")
  })

  it("says clearly when the device is not a UPS", async () => {
    await expect(readUps(target(await agent({ "1.3.6.1.2.1.1.2.0": O("1.3.6.1.4.1.9.1") })))).rejects.toMatchObject({ en: expect.stringContaining("No UPS information") })
  })
})
