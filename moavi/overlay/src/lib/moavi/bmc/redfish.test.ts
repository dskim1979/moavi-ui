// MOAVI: Redfish 수집 — 저장 장치(매번)·NIC 링크·이벤트 로그
import { beforeEach, describe, expect, it, vi } from "vitest"

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))
vi.mock("@/lib/http/insecure-fetch", () => ({ fetchWithInsecureTLS: fetchMock }))

import { readHardware } from "./redfish"

const OK = { State: "Enabled", Health: "OK" }

function tree(over: Record<string, any> = {}): Record<string, any> {
  return {
    "/redfish/v1/": { Systems: { "@odata.id": "/redfish/v1/Systems" }, Managers: { "@odata.id": "/redfish/v1/Managers" }, Chassis: { "@odata.id": "/redfish/v1/Chassis" } },
    "/redfish/v1/Systems": { Members: [{ "@odata.id": "/redfish/v1/Systems/1" }] },
    "/redfish/v1/Systems/1": {
      Manufacturer: "Dell", Model: "R760", Status: { State: "Enabled", Health: "OK", HealthRollup: "OK" },
      ProcessorSummary: { Count: 2, Status: OK }, MemorySummary: { TotalSystemMemoryGiB: 512, Status: OK },
      Storage: { "@odata.id": "/redfish/v1/Systems/1/Storage" },
      EthernetInterfaces: { "@odata.id": "/redfish/v1/Systems/1/EthernetInterfaces" },
    },
    "/redfish/v1/Managers": { Members: [{ "@odata.id": "/redfish/v1/Managers/1" }] },
    "/redfish/v1/Managers/1": { Model: "iDRAC 9", FirmwareVersion: "7.0", LogServices: { "@odata.id": "/redfish/v1/Managers/1/LogServices" } },
    "/redfish/v1/Managers/1/LogServices": { Members: [{ "@odata.id": "/redfish/v1/Managers/1/LogServices/Sel" }] },
    "/redfish/v1/Managers/1/LogServices/Sel": { Id: "Sel", Entries: { "@odata.id": "/redfish/v1/Managers/1/LogServices/Sel/Entries" } },
    "/redfish/v1/Managers/1/LogServices/Sel/Entries": { Members: [
      { Id: "1", Created: "2026-11-16T00:00:00Z", Severity: "OK", Message: "Log cleared" },
      { Id: "2", Created: "2026-11-16T01:00:00Z", Severity: "Critical", Message: "Drive 3 is removed" },
    ] },
    "/redfish/v1/Chassis": { Members: [] },
    "/redfish/v1/Systems/1/Storage": { Members: [{ "@odata.id": "/redfish/v1/Systems/1/Storage/RAID.1" }] },
    "/redfish/v1/Systems/1/Storage/RAID.1": {
      Name: "PERC H755", Status: { State: "Enabled", Health: "OK", HealthRollup: "OK" },
      Drives: [{ "@odata.id": "/redfish/v1/Systems/1/Storage/Drives/D0" }, { "@odata.id": "/redfish/v1/Systems/1/Storage/Drives/D1" }],
      Volumes: { "@odata.id": "/redfish/v1/Systems/1/Storage/RAID.1/Volumes" },
    },
    "/redfish/v1/Systems/1/Storage/Drives/D0": { Name: "Disk 0", Status: OK },
    "/redfish/v1/Systems/1/Storage/Drives/D1": { Name: "Disk 1", Status: { State: "Enabled", Health: "Warning" }, FailurePredicted: true },
    "/redfish/v1/Systems/1/Storage/RAID.1/Volumes": { Members: [{ "@odata.id": "/redfish/v1/Systems/1/Storage/RAID.1/Volumes/V0" }] },
    "/redfish/v1/Systems/1/Storage/RAID.1/Volumes/V0": { Name: "VD0", RAIDType: "RAID1", Status: { State: "Enabled", Health: "Warning" } },
    "/redfish/v1/Systems/1/EthernetInterfaces": { Members: [{ "@odata.id": "/redfish/v1/Systems/1/EthernetInterfaces/N1" }, { "@odata.id": "/redfish/v1/Systems/1/EthernetInterfaces/N2" }] },
    "/redfish/v1/Systems/1/EthernetInterfaces/N1": { Id: "NIC.1", Name: "NIC 1", LinkStatus: "LinkUp", SpeedMbps: 25000, MACAddress: "aa", Status: OK },
    "/redfish/v1/Systems/1/EthernetInterfaces/N2": { Id: "NIC.2", Name: "NIC 2", LinkStatus: "NoLink", Status: OK },
    ...over,
  }
}

let host = 0
const target = () => ({ host: `10.0.0.${++host}`, username: "u", password: "p", insecureTLS: true })
const paths = () => fetchMock.mock.calls.map(c => new URL(String(c[0])).pathname)

beforeEach(() => {
  fetchMock.mockReset()
})

function serve(t: Record<string, any>) {
  fetchMock.mockImplementation(async (url: string) => {
    const p = new URL(url).pathname
    const body = t[p]
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("{}", { status: 404 })
  })
}

describe("readHardware storage, NICs and event log", () => {
  it("reads only the controllers when they are healthy", async () => {
    serve(tree())
    const st = await readHardware(target())
    expect(st.storage).toEqual([{ name: "PERC H755", health: "OK", drives: 2, bad: [] }])
    expect(paths().some(p => p.includes("/Drives/"))).toBe(false)
    expect(st.alarms.some(a => a.key.startsWith("drive:"))).toBe(false)
  })

  it("checks drives and RAID volumes of a degraded controller even when the server rollup is OK", async () => {
    serve(tree({ "/redfish/v1/Systems/1/Storage/RAID.1": { ...tree()["/redfish/v1/Systems/1/Storage/RAID.1"], Status: { State: "Enabled", Health: "OK", HealthRollup: "Warning" } } }))
    const st = await readHardware(target())
    expect(st.storage[0].bad).toEqual([
      { kind: "drive", name: "Disk 1", health: "Warning", predicted: true },
      { kind: "volume", name: "VD0", health: "Warning" },
    ])
    expect(st.alarms.map(a => a.key)).toEqual(expect.arrayContaining(["drive:Disk 1", "volume:VD0"]))
    expect(st.health).toBe("Warning")
  })

  it("reports NIC links and recent warning/critical event log records", async () => {
    serve(tree())
    const st = await readHardware(target())
    expect(st.nics.map(n => [n.id, n.link, n.speedMbps])).toEqual([["NIC.1", "up", 25000], ["NIC.2", "down", null]])
    expect(st.sel).toHaveLength(1)
    expect(st.sel[0]).toMatchObject({ key: "2|2026-11-16T01:00:00Z", severity: "critical", at: "2026-11-16 10:00", text: "Drive 3 is removed" })
    expect(st.log).toEqual(["2026-11-16 10:00 Drive 3 is removed"])
    // NIC 끊김은 감시가 이전 상태와 비교해 판단 — 여기서는 알리지 않음
    expect(st.alarms.some(a => a.key.startsWith("nic:"))).toBe(false)
  })

  it("keeps the rest when storage, NICs or the log cannot be read", async () => {
    const t = tree()
    delete t["/redfish/v1/Systems/1/Storage"]
    delete t["/redfish/v1/Systems/1/EthernetInterfaces"]
    delete t["/redfish/v1/Managers/1/LogServices"]
    serve(t)
    const st = await readHardware(target())
    expect(st).toMatchObject({ manufacturer: "Dell", storage: [], nics: [], sel: [], log: [] })
  })
})

describe("BMCs that keep things elsewhere (e.g. ASPEED, AMI)", () => {
  const base = () => {
    const t = tree()
    delete t["/redfish/v1/Systems/1/Storage"]
    t["/redfish/v1/Systems/1"] = { ...t["/redfish/v1/Systems/1"], Storage: undefined, EthernetInterfaces: { "@odata.id": "/redfish/v1/Systems/1/EthernetInterfaces" }, Links: { Chassis: [{ "@odata.id": "/redfish/v1/Chassis/Self" }] }, LogServices: { "@odata.id": "/redfish/v1/Systems/1/LogServices" } }
    // 시스템 NIC 는 링크 상태가 없음
    t["/redfish/v1/Systems/1/EthernetInterfaces/N1"] = { Id: "N1", Name: "eth0", Status: OK }
    t["/redfish/v1/Systems/1/EthernetInterfaces"] = { Members: [{ "@odata.id": "/redfish/v1/Systems/1/EthernetInterfaces/N1" }] }
    t["/redfish/v1/Chassis/Self"] = {
      Name: "Chassis", Links: { Drives: [{ "@odata.id": "/redfish/v1/Chassis/Self/Drives/0" }, { "@odata.id": "/redfish/v1/Chassis/Self/Drives/1" }] },
      NetworkAdapters: { "@odata.id": "/redfish/v1/Chassis/Self/NetworkAdapters" },
    }
    t["/redfish/v1/Chassis/Self/Drives/0"] = { Name: "NVMe 0", Status: OK }
    t["/redfish/v1/Chassis/Self/Drives/1"] = { Name: "NVMe 1", Status: { State: "Enabled", Health: "Critical" } }
    t["/redfish/v1/Chassis/Self/NetworkAdapters"] = { Members: [{ "@odata.id": "/redfish/v1/Chassis/Self/NetworkAdapters/A1" }] }
    t["/redfish/v1/Chassis/Self/NetworkAdapters/A1"] = { Id: "A1", Name: "X710", NetworkPorts: { "@odata.id": "/redfish/v1/Chassis/Self/NetworkAdapters/A1/NetworkPorts" } }
    t["/redfish/v1/Chassis/Self/NetworkAdapters/A1/NetworkPorts"] = { Members: [{ "@odata.id": "/p1" }, { "@odata.id": "/p2" }] }
    t["/p1"] = { Id: "1", PhysicalPortNumber: "1", LinkStatus: "Up", CurrentLinkSpeedMbps: 10000 }
    t["/p2"] = { Id: "2", PhysicalPortNumber: "2", LinkStatus: "Down" }
    // 관리자 쪽은 감사 로그만, 이벤트 로그는 시스템 쪽
    t["/redfish/v1/Managers/1/LogServices"] = { Members: [{ "@odata.id": "/redfish/v1/Managers/1/LogServices/AuditLog" }] }
    t["/redfish/v1/Managers/1/LogServices/AuditLog"] = { Id: "AuditLog", Entries: { "@odata.id": "/audit" } }
    t["/audit"] = { Members: [{ Id: "9", Created: "2026-11-16T02:00:00Z", Severity: "Warning", Message: "Login failed" }] }
    t["/redfish/v1/Systems/1/LogServices"] = { Members: [{ "@odata.id": "/redfish/v1/Systems/1/LogServices/EventLog" }] }
    t["/redfish/v1/Systems/1/LogServices/EventLog"] = { Id: "EventLog", Entries: { "@odata.id": "/events" } }
    t["/events"] = { Members: [{ Id: "5", Created: "2026-11-16T03:00:00Z", Severity: "Critical", Message: "VBAT lower critical going low" }] }
    return t
  }

  it("falls back to chassis drives, network adapter ports and the system event log", async () => {
    serve(base())
    const st = await readHardware(target())
    expect(st.storage).toEqual([{ name: "Chassis", health: "Critical", drives: 2, bad: [{ kind: "drive", name: "NVMe 1", health: "Critical", predicted: false }] }])
    expect(st.nics.map(n => [n.id, n.link, n.speedMbps])).toEqual([["A1/1", "up", 10000], ["A1/2", "down", null]])
    expect(st.sel.map(e => e.text)).toEqual(["VBAT lower critical going low"])
  })

  it("explains in the diagnosis where each item came from", async () => {
    serve(base())
    const { diagnoseRedfish } = await import("./redfish")
    const d = await diagnoseRedfish(target())
    const row = (k: string) => d.rows.find(r => r.label.en.startsWith(k))!
    expect(row("Storage")).toMatchObject({ path: null, used: false })
    expect(row("Chassis drives")).toMatchObject({ count: 2, used: true })
    expect(row("Network adapters")).toMatchObject({ count: 1, used: true })
    expect(row("NICs")).toMatchObject({ count: 1, used: false, detail: "LinkStatus: —" })
    expect(row("System logs")).toMatchObject({ used: true, detail: "EventLog → EventLog" })
    expect(d.result).toMatchObject({ storage: 1, nics: 2, nicLinkKnown: 2, sel: 1 })
  })
})
