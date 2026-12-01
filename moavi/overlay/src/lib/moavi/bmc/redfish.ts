// MOAVI 하드웨어 상태 — Redfish(DMTF 표준 BMC API) 수집
//
//  지원: Dell iDRAC 8/9 (fw 2.40+), HPE iLO 4 (2.30+)/5/6, Lenovo XCC, Supermicro (X10+), Fujitsu iRMC 등
//  읽는 것: 시스템(제조사·모델·일련번호·전원·종합 상태), 온도·팬(Thermal), 전원공급장치·소비 전력(Power),
//          CPU·메모리 요약 상태, BMC 펌웨어,
//          저장 장치(컨트롤러 상태는 매번, 이상인 컨트롤러만 디스크·볼륨까지), 호스트 NIC 링크 상태,
//          BMC 이벤트 로그(SEL) 최근 경고·위험 (5분 캐시 — 로그 목록이 커서 매번 읽지 않음)
//  NIC 끊김·새 이벤트 로그 알림은 이전 상태와 비교해야 해서 하드웨어 감시(monitor.ts → tracked.ts)가 판단
//  인증: HTTP Basic (요청마다) — BMC 세션을 남기지 않음
//  BMC 는 대부분 자체 서명 인증서라 서버별로 인증서 검증 여부를 선택 (insecureTLS)
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/bmc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { fetchWithInsecureTLS } from "@/lib/http/insecure-fetch"
import { bi, type Bi } from "@/lib/moavi/i18n"

export type Health = "OK" | "Warning" | "Critical" | "Unknown"

export type BmcTarget = {
  host: string // "10.0.0.10" 또는 "idrac.example:443"
  username: string
  password: string
  insecureTLS: boolean
}

export type HwSensor = { name: string; value: number | null; unit: string; health: Health; warn?: number | null; crit?: number | null }
export type HwPsu = { name: string; health: Health; watts: number | null; present: boolean }
/** 저장 장치 컨트롤러 — bad: 이상인 디스크·볼륨 (컨트롤러가 이상일 때만 내려가 읽음) */
export type HwStorage = { name: string; health: Health; drives: number; bad: { kind: "drive" | "volume"; name: string; health: Health; predicted?: boolean }[] }
export type HwNic = { id: string; name: string; link: "up" | "down" | "unknown"; speedMbps: number | null; mac: string }
/** BMC 이벤트 로그의 경고·위험 기록 — key 는 같은 기록을 다시 알리지 않으려고 씀 (Id + 기록 시각) */
export type HwSelEntry = { key: string; severity: "warning" | "critical"; at: string; text: string }
/** 이상 항목 — key 는 서버 안에서 항목을 구분하는 고정 값 (하드웨어 감시가 발생·복구를 판단) */
export type HwAlarm = { key: string; severity: "warning" | "critical"; text: Bi }

export type HwStatus = {
  vendor: string
  bmcModel: string
  bmcFirmware: string
  manufacturer: string
  model: string
  serial: string
  uuid: string // SMBIOS UUID (노드 자동 연결용)
  hostName: string
  biosVersion: string
  powerState: string
  health: Health // 종합 (시스템 롤업 + 센서 + PSU 중 가장 나쁜 값)
  systemHealth: Health
  cpu: { count: number | null; model: string; health: Health }
  memory: { totalGiB: number | null; health: Health }
  temps: HwSensor[]
  fans: HwSensor[]
  psus: HwPsu[]
  powerWatts: number | null
  issues: Bi[] // 사람이 읽을 이상 항목 (한국어·영문 — API 가 요청 언어로 고름)
  alarms: HwAlarm[] // 같은 항목의 키·등급 (하드웨어 감시·알림용)
  log: string[] // BMC 이벤트 로그(SEL) 최근 경고·위험 3건 (한국 시각) — 없으면 빈 배열
  storage: HwStorage[]
  nics: HwNic[]
  sel: HwSelEntry[] // 최근 경고·위험 20건 (새 기록 알림용)
}

const TIMEOUT_MS = 10_000
const RANK: Record<Health, number> = { OK: 0, Unknown: 1, Warning: 2, Critical: 3 }

export function worst(...hs: Health[]): Health {
  return hs.reduce<Health>((a, b) => (RANK[b] > RANK[a] ? b : a), "OK")
}

function health(status: any): Health {
  const h = String(status?.HealthRollup || status?.Health || "")
  if (/^ok$/i.test(h)) return "OK"
  if (/^warning$/i.test(h)) return "Warning"
  if (/^critical$/i.test(h)) return "Critical"
  return "Unknown"
}

const present = (status: any) => !/^(absent|disabled|unavailable)/i.test(String(status?.State || "Enabled"))
const num = (v: any): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)

/** 관리자가 입력한 주소 → https 기준 URL (경로·자격 증명 포함 금지) */
export function normalizeHost(input: string): string {
  const raw = String(input || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
  if (!raw || /[@\s]/.test(raw) || !/^[A-Za-z0-9.\-:[\]]+$/.test(raw)) throw bi("BMC 주소가 올바르지 않습니다", "Invalid BMC address")
  return raw
}

/** Redfish 오류 본문에서 MessageId·메시지 꺼내기 ({ error: { code, message, @Message.ExtendedInfo: [...] } }) */
function redfishMessage(body: any): { ids: string; text: string } {
  const err = body?.error || body || {}
  const ext: any[] = Array.isArray(err["@Message.ExtendedInfo"]) ? err["@Message.ExtendedInfo"] : []
  const ids = [err.code, ...ext.map(x => x?.MessageId)].filter(Boolean).join(" ")
  const text = [...ext.map(x => x?.Message), err.message].filter(Boolean).map(String)
    .filter(v => !/general error has occurred/i.test(v)) // 뜻 없는 기본 문구는 뺌
    .filter((v, i, a) => a.indexOf(v) === i).join(" / ").replace(/\s+/g, " ").slice(0, 300)
  return { ids, text }
}

/**
 * 401·403 의 원인을 나눠 안내 — 예전에는 모두 '인증 실패'로 보여 라이선스·권한 문제를 비밀번호 문제로 오해함
 *  · 라이선스 미적용 (예: Supermicro 'OemLicenseNotPassed' — Redfish 조회에 SFT-DCMS-SINGLE 등 BMC 라이선스 필요)
 *  · 계정 권한 부족 (InsufficientPrivilege) · 계정 잠김 · 비밀번호 만료 · 그 밖의 403 (BMC 메시지 그대로)
 */
async function deniedError(res: Response) {
  const raw = await res.text().catch(() => "")
  let body: any = null
  try { body = JSON.parse(raw) } catch {}
  const { ids, text } = body ? redfishMessage(body) : { ids: "", text: raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) }
  const all = `${ids} ${text}`
  const detail = text ? ` — BMC: ${text}` : ""
  if (/licen[cs]e|OemLicenseNotPassed|DCMS|SFT-/i.test(all)) {
    const supermicro = /OemLicenseNotPassed|DCMS|SUM\b|supermicro/i.test(all)
    return bi(
      supermicro
        ? `BMC 라이선스 미적용 (${res.status}) — Supermicro BMC 는 Redfish 로 센서·전원 정보를 읽으려면 BMC 라이선스(SFT-DCMS-SINGLE 등)가 필요합니다. 공급사에서 정품 라이선스를 받아 BMC 웹 화면(Maintenance > Activate License)에서 활성화한 뒤 다시 시험하세요${detail}`
        : `BMC 라이선스 미적용 (${res.status}) — 이 BMC 는 Redfish 조회에 별도 라이선스가 필요합니다. 제조사·공급사에서 라이선스를 받아 BMC 에서 활성화한 뒤 다시 시험하세요${detail}`,
      supermicro
        ? `BMC license not activated (${res.status}) — Supermicro BMCs need a BMC license (e.g. SFT-DCMS-SINGLE) to read sensors and power over Redfish. Get a genuine license from your supplier, activate it in the BMC web UI (Maintenance > Activate License) and test again${detail}`
        : `BMC license not activated (${res.status}) — this BMC needs a separate license for Redfish. Get a license from the vendor or supplier, activate it on the BMC and test again${detail}`,
    )
  }
  if (/InsufficientPrivilege|privilege/i.test(all)) {
    return bi(`BMC 계정 권한 부족 (${res.status}) — 조회 권한이 있는 계정(iDRAC Read Only·iLO Login·Supermicro Operator 이상)을 쓰세요${detail}`,
      `Insufficient BMC privilege (${res.status}) — use an account that can read (iDRAC Read Only, iLO Login, Supermicro Operator or higher)${detail}`)
  }
  if (/lock/i.test(all)) {
    return bi(`BMC 계정이 잠겼습니다 (${res.status}) — 잠금이 풀린 뒤 다시 시도하세요${detail}`, `The BMC account is locked (${res.status}) — try again after it unlocks${detail}`)
  }
  if (/PasswordChangeRequired|expired/i.test(all)) {
    return bi(`BMC 비밀번호 변경 필요 (${res.status}) — BMC 웹 화면에서 비밀번호를 바꾼 뒤 새 비밀번호로 등록하세요${detail}`,
      `BMC password change required (${res.status}) — change it in the BMC web UI and register the new password${detail}`)
  }
  if (res.status === 401) return bi(`BMC 인증 실패 (계정·비밀번호 확인)${detail}`, `BMC authentication failed (check the account and password)${detail}`)
  return bi(`BMC 가 접근을 거부했습니다 (403)${detail || " — 계정 권한·라이선스·Redfish 사용 설정을 확인하세요"}`,
    `The BMC denied access (403)${detail || " — check the account privilege, license and whether Redfish is enabled"}`)
}

class RedfishClient {
  private base: string
  private auth: string

  constructor(private t: BmcTarget) {
    this.base = `https://${normalizeHost(t.host)}`
    this.auth = "Basic " + Buffer.from(`${t.username}:${t.password}`).toString("base64")
  }

  async get(path: string): Promise<any> {
    const url = path.startsWith("http") ? path : `${this.base}${path}`
    // 다른 호스트로의 링크(odata.id)는 따라가지 않음
    if (!url.startsWith(this.base + "/")) throw bi("BMC 가 다른 주소를 가리킵니다", "The BMC points to a different address")
    const res = await fetchWithInsecureTLS(url, {
      insecureTLS: this.t.insecureTLS,
      headers: { Authorization: this.auth, Accept: "application/json", "OData-Version": "4.0" },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.status === 401 || res.status === 403) throw await deniedError(res)
    if (!res.ok) throw bi(`BMC 응답 오류 ${res.status} (${path})`, `BMC error ${res.status} (${path})`)
    return res.json()
  }

  /** 서비스 루트 — '/redfish/v1/' 가 404 면 끝 '/' 없이 다시 (그 형식만 받는 BMC), 그래도 없으면 원인 안내 */
  async root(): Promise<any> {
    for (const p of ["/redfish/v1/", "/redfish/v1"]) {
      try {
        return await this.get(p)
      } catch (e: any) {
        if (!/\b404\b/.test(String(e?.en || e?.message || ""))) throw e
      }
    }
    throw bi(
      "이 주소에서 Redfish 를 찾지 못했습니다 (404). ① BMC(iDRAC·iLO·XCC 등) 관리 주소가 맞는지 ② BMC 펌웨어가 Redfish 를 지원하는지(예: iDRAC 8 은 2.40 이상, iLO 4 는 2.30 이상 — 구형 IPMI 전용 장비는 지원 안 함) ③ BMC 설정에서 Redfish 가 켜져 있는지 확인하세요",
      "Redfish was not found at this address (404). Check that ① it is the BMC (iDRAC, iLO, XCC, …) management address ② the BMC firmware supports Redfish (e.g. iDRAC 8 2.40+, iLO 4 2.30+ — IPMI-only BMCs are not supported) ③ Redfish is enabled in the BMC settings",
    )
  }

  async firstMember(collectionPath: string | undefined): Promise<any | null> {
    if (!collectionPath) return null
    const col = await this.get(collectionPath)
    const link = col?.Members?.[0]?.["@odata.id"]
    return link ? this.get(link) : null
  }
}

function vendorOf(root: any, manager: any, system: any): string {
  const text = [manager?.Model, manager?.Name, system?.Manufacturer, Object.keys(root?.Oem || {}).join(" ")].join(" ")
  if (/idrac|dell/i.test(text)) return "Dell iDRAC"
  if (/ilo|hpe|hewlett/i.test(text)) return "HPE iLO"
  if (/xcc|lenovo/i.test(text)) return "Lenovo XCC"
  if (/supermicro/i.test(text)) return "Supermicro"
  if (/irmc|fujitsu/i.test(text)) return "Fujitsu iRMC"
  if (/huawei|ibmc/i.test(text)) return "Huawei iBMC"
  if (/inspur/i.test(text)) return "Inspur"
  return "Redfish"
}

/** 여러 링크를 BMC 에 무리 주지 않게 몇 개씩 나눠 조회 (실패한 것은 빼고) */
async function getMany(rf: RedfishClient, links: any[], max: number, chunk = 6): Promise<any[]> {
  const list = links.slice(0, max)
  const out: any[] = []
  for (let i = 0; i < list.length; i += chunk) {
    const part = await Promise.all(list.slice(i, i + chunk).map(m => {
      const id = m?.["@odata.id"]
      // 목록에 내용이 바로 들어 있는 BMC 도 있음 (Status 가 있으면 그대로 사용)
      return m?.Status || !id ? Promise.resolve(m) : rf.get(id).catch(() => null)
    }))
    out.push(...part.filter(Boolean))
  }
  return out
}

async function membersOf(rf: RedfishClient, path: string | undefined, max: number) {
  if (!path) return []
  const col = await rf.get(path).catch(() => null)
  return getMany(rf, Array.isArray(col?.Members) ? col.Members : [], max)
}

type AddFn = (key: string, h: Health, ko: string, en?: string) => void
const own = (x: any) => health({ Health: x?.Status?.Health })
const sevOf = (h: Health): HwAlarm["severity"] | null => (h === "Critical" ? "critical" : h === "Warning" ? "warning" : null)
const alarmAdder = (alarms: HwAlarm[]): AddFn => (key, h, ko, en = ko) => {
  const s = sevOf(h)
  if (s) alarms.push({ key, severity: s, text: { ko, en } })
}

/** 종합 상태가 나쁠 때 원인 찾기 — CPU·DIMM (저장 장치는 readStorage 가 매번 확인) */
async function explainRollup(rf: RedfishClient, system: any): Promise<{ alarms: HwAlarm[] }> {
  const alarms: HwAlarm[] = []
  const add = alarmAdder(alarms)
  const [procs, dimms] = await Promise.all([
    membersOf(rf, system?.Processors?.["@odata.id"], 8),
    membersOf(rf, system?.Memory?.["@odata.id"], 64),
  ])
  for (const p of procs) {
    if (!present(p?.Status)) continue
    const n = String(p.Socket || p.Name || p.Id || "CPU")
    add(`cpu:${n}`, own(p), `CPU ${n} ${own(p)}`)
  }
  for (const m of dimms) {
    if (!present(m?.Status)) continue
    const n = String(m.DeviceLocator || m.Name || m.Id || "DIMM")
    add(`dimm:${n}`, own(m), `메모리 ${n} ${own(m)}`, `Memory ${n} ${own(m)}`)
  }
  return { alarms }
}

/**
 * 저장 장치 — 서버 종합 상태와 상관없이 매번 (종합 상태에 디스크 경고를 올리지 않는 BMC 가 있음)
 *  컨트롤러 목록·상태만 매번 읽고(컨트롤러 수만큼), 상태가 나쁜 컨트롤러만 디스크·볼륨(RAID)까지 내려감 — BMC 부하 최소
 *  Storage 가 없는 구형 BMC 는 SimpleStorage (디스크 상태가 목록 안에 들어 있어 추가 조회 없음)
 */
async function readStorage(rf: RedfishClient, system: any, add: AddFn, chassis: any = null, cacheKey = ""): Promise<HwStorage[]> {
  const out: HwStorage[] = []
  const storages = await membersOf(rf, system?.Storage?.["@odata.id"], 8)
  for (const st of storages) {
    const name = String(st.Name || st.Id || "Storage")
    const h = health(st.Status)
    const driveLinks: any[] = Array.isArray(st.Drives) ? st.Drives : []
    const item: HwStorage = { name, health: h, drives: driveLinks.length, bad: [] }
    if (sevOf(h)) {
      const [drives, volumes] = await Promise.all([
        getMany(rf, driveLinks, 32),
        membersOf(rf, st.Volumes?.["@odata.id"], 16),
      ])
      for (const d of drives) {
        if (!present(d?.Status) || !sevOf(own(d))) continue
        const dn = String(d.Name || d.Id || "Drive")
        item.bad.push({ kind: "drive", name: dn, health: own(d), predicted: !!d.FailurePredicted })
        add(`drive:${dn}`, own(d), `디스크 ${dn} ${own(d)}${d.FailurePredicted ? " (고장 예측)" : ""} — ${name}`,
          `Drive ${dn} ${own(d)}${d.FailurePredicted ? " (failure predicted)" : ""} — ${name}`)
      }
      for (const v of volumes) {
        if (!present(v?.Status) || !sevOf(own(v))) continue
        const vn = String(v.Name || v.Id || "Volume")
        const raid = String(v.RAIDType || v.VolumeType || "")
        item.bad.push({ kind: "volume", name: vn, health: own(v) })
        add(`volume:${vn}`, own(v), `RAID 볼륨 ${vn}${raid ? ` (${raid})` : ""} ${own(v)} — ${name}`, `RAID volume ${vn}${raid ? ` (${raid})` : ""} ${own(v)} — ${name}`)
      }
      if (!item.bad.length) add(`storage:${name}`, h, `저장 장치 ${name} ${h}`, `Storage ${name} ${h}`)
    }
    out.push(item)
  }
  if (!storages.length) {
    for (const ss of await membersOf(rf, system?.SimpleStorage?.["@odata.id"], 8)) {
      const name = String(ss.Name || ss.Id || "Storage")
      const devs: any[] = (Array.isArray(ss?.Devices) ? ss.Devices : []).filter((d: any) => present(d?.Status))
      const item: HwStorage = { name, health: worst(health(ss.Status), ...devs.map(own).filter(x => x !== "Unknown")), drives: devs.length, bad: [] }
      for (const d of devs) {
        if (!sevOf(own(d))) continue
        const dn = String(d.Name || "Disk")
        item.bad.push({ kind: "drive", name: dn, health: own(d) })
        add(`disk:${dn}`, own(d), `디스크 ${dn} ${own(d)}`, `Disk ${dn} ${own(d)}`)
      }
      out.push(item)
    }
  }
  // 그래도 없으면 섀시에 달린 디스크 (Chassis.Links.Drives — 저장 장치 컨트롤러를 따로 두지 않는 BMC, 예: 일부 ASPEED·AMI)
  //  디스크마다 한 번씩 읽어야 해서 5분 캐시
  if (!out.length && chassis) {
    const links: any[] = Array.isArray(chassis?.Links?.Drives) ? chassis.Links.Drives : []
    if (links.length) {
      const hit = driveCache.get(cacheKey)
      const drives = hit && Date.now() - hit.at < SLOW_CACHE_MS ? hit.drives : await getMany(rf, links, 32)
      if (!hit || hit.drives !== drives) driveCache.set(cacheKey, { at: Date.now(), drives })
      const devs = drives.filter(d => present(d?.Status))
      const name = String(chassis.Name || chassis.Id || "Chassis")
      const item: HwStorage = { name, health: devs.length ? worst(...devs.map(own).filter(x => x !== "Unknown")) : "Unknown", drives: devs.length, bad: [] }
      for (const d of devs) {
        if (!sevOf(own(d))) continue
        const dn = String(d.Name || d.Id || "Drive")
        item.bad.push({ kind: "drive", name: dn, health: own(d), predicted: !!d.FailurePredicted })
        add(`drive:${dn}`, own(d), `디스크 ${dn} ${own(d)}${d.FailurePredicted ? " (고장 예측)" : ""}`, `Drive ${dn} ${own(d)}${d.FailurePredicted ? " (failure predicted)" : ""}`)
      }
      out.push(item)
    }
  }
  return out
}

const SLOW_CACHE_MS = 5 * 60_000
const driveCache: Map<string, { at: number; drives: any[] }> = (globalThis as any).__moaviBmcDrives || ((globalThis as any).__moaviBmcDrives = new Map())

/** Redfish 링크 상태 값 — EthernetInterface(LinkUp·LinkDown·NoLink), Port(LinkUp·LinkDown·NoLink·Starting·Training), NetworkPort(Up·Down) */
function linkOf(v: any): HwNic["link"] {
  const s = String(v || "")
  if (/^(linkup|up)$/i.test(s)) return "up"
  if (/^(linkdown|nolink|down)$/i.test(s)) return "down"
  return "unknown"
}

/**
 * 호스트 NIC 링크. 끊김 알림은 하드웨어 감시가 판단 (한 번이라도 연결됐던 포트만)
 *  1) 시스템의 EthernetInterfaces  2) 그곳에 링크 상태가 없으면 섀시의 NetworkAdapters → Ports(새 스키마) 또는 NetworkPorts(이전 스키마)
 */
async function readNics(rf: RedfishClient, system: any, chassis: any): Promise<HwNic[]> {
  const list = await membersOf(rf, system?.EthernetInterfaces?.["@odata.id"], 16)
  const fromSystem: HwNic[] = list
    .filter(n => present(n?.Status))
    .map(n => ({
      id: String(n.Id || n.Name || n.MACAddress || ""),
      name: String(n.Name || n.Id || "NIC"),
      link: linkOf(n.LinkStatus),
      speedMbps: num(n.SpeedMbps),
      mac: String(n.MACAddress || n.PermanentMACAddress || ""),
    }))
    .filter(n => n.id)
  if (fromSystem.some(n => n.link !== "unknown")) return fromSystem

  const adapters = await membersOf(rf, chassis?.NetworkAdapters?.["@odata.id"], 8)
  const ports: HwNic[] = []
  for (const a of adapters) {
    const aName = String(a.Name || a.Model || a.Id || "NIC")
    const list2 = await membersOf(rf, (a.Ports || a.NetworkPorts)?.["@odata.id"], 8)
    for (const p of list2) {
      const gbps = num(p.CurrentSpeedGbps)
      ports.push({
        id: `${String(a.Id || aName)}/${String(p.Id || p.PhysicalPortNumber || "")}`,
        name: `${aName} ${String(p.Name && p.Name !== "Port" ? p.Name : p.PhysicalPortNumber || p.Id || "")}`.trim(),
        link: linkOf(p.LinkStatus),
        speedMbps: gbps !== null ? Math.round(gbps * 1000) : num(p.CurrentLinkSpeedMbps),
        mac: String(p.AssociatedNetworkAddresses?.[0] || p.Ethernet?.AssociatedMACAddresses?.[0] || ""),
      })
    }
  }
  return ports.some(n => n.link !== "unknown") ? ports : fromSystem
}

/** BMC 시각(대개 UTC) → 한국 시각 'YYYY-MM-DD HH:MM' */
function kst(created: string) {
  const d = new Date(created)
  return Number.isNaN(d.getTime()) ? created.slice(0, 16).replace("T", " ") : d.toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16)
}

const SEL_CACHE_MS = 5 * 60_000
const selCache: Map<string, { at: number; sel: HwSelEntry[] }> = (globalThis as any).__moaviBmcSel || ((globalThis as any).__moaviBmcSel = new Map())

/** 이벤트 로그 서비스 고르기 — BMC 관리자(Managers) 쪽과 시스템(Systems) 쪽 모두에서 (ASPEED·AMI 계열은 시스템 쪽에 둠)
 *  이름이 SEL·Event·Log1 인 것 우선, 없으면 관리자 쪽 첫 번째 */
export function pickLogService(managerServices: any[], systemServices: any[]): any | null {
  const isSel = (x: any) => /sel|log1|event/i.test(`${x?.Id} ${x?.Name}`) && !/audit/i.test(`${x?.Id} ${x?.Name}`)
  return managerServices.find(isSel) || systemServices.find(isSel) || managerServices[0] || null
}

/** BMC 이벤트 로그(SEL) — 경고·위험 최근 20건 (못 읽으면 빈 목록 — 감시 결과에 영향 없음) */
async function readSel(rf: RedfishClient, manager: any, cacheKey: string, system: any = null): Promise<HwSelEntry[]> {
  const hit = selCache.get(cacheKey)
  if (hit && Date.now() - hit.at < SEL_CACHE_MS) return hit.sel
  let sel: HwSelEntry[] = []
  try {
    const [mServices, sServices] = await Promise.all([
      membersOf(rf, manager?.LogServices?.["@odata.id"], 6),
      membersOf(rf, system?.LogServices?.["@odata.id"], 6),
    ])
    const svc = pickLogService(mServices, sServices)
    const entriesPath = svc?.Entries?.["@odata.id"]
    if (entriesPath) {
      const col = await rf.get(entriesPath)
      const entries: any[] = Array.isArray(col?.Members) ? col.Members : []
      sel = entries
        .filter(e => /critical|warning/i.test(String(e?.Severity || "")))
        .sort((a, b) => String(b?.Created || "").localeCompare(String(a?.Created || "")))
        .slice(0, 20)
        .map(e => ({
          key: `${String(e.Id ?? "")}|${String(e.Created || "")}`.slice(0, 120),
          severity: /critical/i.test(String(e.Severity)) ? "critical" as const : "warning" as const,
          at: kst(String(e.Created || "")),
          text: String(e.Message || e.Name || "").replace(/\s+/g, " ").slice(0, 160),
        }))
    }
  } catch {}
  selCache.set(cacheKey, { at: Date.now(), sel })
  return sel
}

export async function readHardware(t: BmcTarget): Promise<HwStatus> {
  const rf = new RedfishClient(t)
  const root = await rf.root()
  const [system, manager, chassisCol] = await Promise.all([
    rf.firstMember(root?.Systems?.["@odata.id"]),
    rf.firstMember(root?.Managers?.["@odata.id"]).catch(() => null),
    root?.Chassis?.["@odata.id"] ? rf.get(root.Chassis["@odata.id"]).catch(() => null) : null,
  ])
  if (!system) throw bi("Redfish 시스템 정보를 찾지 못했습니다", "Redfish system information not found")

  // 센서가 달린 섀시: 시스템의 Links.Chassis 우선, 없으면 컬렉션 첫 항목
  const chassisLink = system?.Links?.Chassis?.[0]?.["@odata.id"] || chassisCol?.Members?.[0]?.["@odata.id"]
  const chassis = chassisLink ? await rf.get(chassisLink).catch(() => null) : null
  // 센서는 없어도 되지만, 라이선스·권한 때문에 거부된 것이면 알려 줌 (그냥 넘기면 '정상'인데 센서만 비어 보임)
  const denied: any[] = []
  const soft = (p: Promise<any>) => p.catch((e: any) => {
    if (/^(BMC license|Insufficient BMC privilege|BMC authentication|The BMC denied)/.test(String(e?.en || ""))) denied.push(e)
    return null
  })
  const [thermal, power] = await Promise.all([
    chassis?.Thermal?.["@odata.id"] ? soft(rf.get(chassis.Thermal["@odata.id"])) : null,
    chassis?.Power?.["@odata.id"] ? soft(rf.get(chassis.Power["@odata.id"])) : null,
  ])
  if (denied.length) throw denied[0]

  const temps: HwSensor[] = (thermal?.Temperatures || [])
    .filter((x: any) => present(x?.Status) && num(x?.ReadingCelsius) !== null)
    .map((x: any) => ({
      name: String(x.Name || x.MemberId || "Temp"),
      value: num(x.ReadingCelsius),
      unit: "°C",
      health: health(x.Status),
      warn: num(x.UpperThresholdNonCritical),
      crit: num(x.UpperThresholdCritical),
    }))
  const fans: HwSensor[] = (thermal?.Fans || [])
    .filter((x: any) => present(x?.Status))
    .map((x: any) => ({
      name: String(x.Name || x.FanName || x.MemberId || "Fan"),
      value: num(x.Reading),
      unit: String(x.ReadingUnits || "RPM") === "Percent" ? "%" : "RPM",
      health: health(x.Status),
    }))
  const psus: HwPsu[] = (power?.PowerSupplies || []).map((x: any) => ({
    name: String(x.Name || x.MemberId || "PSU"),
    present: present(x?.Status),
    health: present(x?.Status) ? health(x.Status) : "Unknown",
    watts: num(x.PowerOutputWatts) ?? num(x.LastPowerOutputWatts) ?? null,
  }))
  const powerWatts = num(power?.PowerControl?.[0]?.PowerConsumedWatts)

  const systemHealth = health(system?.Status)
  const cpu = { count: num(system?.ProcessorSummary?.Count), model: String(system?.ProcessorSummary?.Model || ""), health: health(system?.ProcessorSummary?.Status) }
  const memory = { totalGiB: num(system?.MemorySummary?.TotalSystemMemoryGiB), health: health(system?.MemorySummary?.Status) }

  const alarms: HwAlarm[] = []
  const sev = (h: Health): HwAlarm["severity"] | null => (h === "Critical" ? "critical" : h === "Warning" ? "warning" : null)
  const add = (key: string, severity: HwAlarm["severity"] | null, ko: string, en: string = ko) => {
    if (severity) alarms.push({ key, severity, text: { ko, en } })
  }
  add("system", sev(systemHealth), `시스템 종합 상태 ${systemHealth}`, `System health ${systemHealth}`)
  add("cpu", sev(cpu.health), `CPU ${cpu.health}`)
  add("memory", sev(memory.health), `메모리 ${memory.health}`, `Memory ${memory.health}`)
  for (const t of temps) {
    // BMC 가 상태를 OK 로 두더라도 임계값을 넘으면 이상으로 봄
    const byValue = t.value !== null && t.crit != null && t.value >= t.crit ? "critical"
      : t.value !== null && t.warn != null && t.value >= t.warn ? "warning" : null
    const s = sev(t.health) === "critical" || byValue === "critical" ? "critical" : sev(t.health) || byValue
    add(`temp:${t.name}`, s, `${t.name} ${t.value}°C (${s === "critical" ? "위험" : "주의"})`, `${t.name} ${t.value}°C (${s})`)
  }
  for (const f of fans) add(`fan:${f.name}`, sev(f.health), `팬 ${f.name} ${f.health}`, `Fan ${f.name} ${f.health}`)
  for (const p of psus) if (p.present) add(`psu:${p.name}`, sev(p.health), `${p.name} ${p.health}`)
  // 이중화 PSU 중 장착되지 않은 것도 알림 (하나만 꽂힌 경우)
  if (psus.length >= 2 && psus.some(p => !p.present)) add("psu:redundancy", "warning", "전원공급장치 이중화 미구성(미장착 PSU 있음)", "Power supply redundancy lost (a PSU is not installed)")
  // 전압 (Power.Voltages) — 위젯 표에는 없지만 이상이면 알림
  for (const v of (power?.Voltages || []).filter((x: any) => present(x?.Status))) {
    const name = String(v.Name || v.MemberId || "Voltage")
    const h = health(v.Status)
    const r = num(v.ReadingVolts)
    add(`volt:${name}`, sev(h), `전압 ${name}${r !== null ? ` ${r}V` : ""} ${h}`, `Voltage ${name}${r !== null ? ` ${r} V` : ""} ${h}`)
  }
  // 값이 없어 온도 목록에서 빠진 센서라도 상태가 나쁘면
  for (const x of thermal?.Temperatures || []) {
    if (!present(x?.Status) || num(x?.ReadingCelsius) !== null) continue
    const name = String(x.Name || x.MemberId || "Temp")
    add(`temp:${name}`, sev(health(x.Status)), `온도 센서 ${name} ${health(x.Status)}`, `Temperature sensor ${name} ${health(x.Status)}`)
  }
  // 섀시 자체 상태 (케이스 열림 등)
  const chassisHealth = health({ Health: chassis?.Status?.Health })
  if (/intrusion/i.test(String(chassis?.PhysicalSecurity?.IntrusionSensor || "")) && !/normal/i.test(String(chassis?.PhysicalSecurity?.IntrusionSensor))) {
    add("chassis:intrusion", "warning", "섀시 침입 감지 (케이스 열림)", "Chassis intrusion detected (case opened)")
  } else {
    add("chassis", sev(chassisHealth), `섀시 상태 ${chassisHealth}`, `Chassis health ${chassisHealth}`)
  }

  // 저장 장치(매번)·NIC 링크·BMC 이벤트 로그 — 하나가 실패해도 나머지 결과는 그대로
  const storageAlarms: HwAlarm[] = []
  const [storage, nics, sel] = await Promise.all([
    readStorage(rf, system, alarmAdder(storageAlarms), chassis, `${t.host}|${t.username}`).catch(() => [] as HwStorage[]),
    readNics(rf, system, chassis).catch(() => [] as HwNic[]),
    readSel(rf, manager, `${t.host}|${t.username}`, system),
  ])
  for (const a of storageAlarms) if (!alarms.some(x => x.key === a.key)) alarms.push(a)
  const selLog = sel.slice(0, 3).map(e => `${e.at} ${e.text}`.trim())

  // 종합·CPU·메모리 요약이 나쁘면 하위 항목(CPU·DIMM)으로 원인을 찾음 — 저장 장치·이벤트 로그는 위에서 이미 읽음
  //  (요약 상태만 'Critical' 로 보이고 무엇 때문인지 모르던 문제 — 이상일 때만 추가 조회)
  if (sev(systemHealth) || sev(cpu.health) || sev(memory.health)) {
    const found = await explainRollup(rf, system)
    found.alarms.forEach(a => { if (!alarms.some(x => x.key === a.key)) alarms.push(a) })
    const causes = alarms.filter(a => a.key !== "system" && a.key !== "cpu" && a.key !== "memory")
    const sys = alarms.find(a => a.key === "system")
    if (sys) {
      const names = causes.slice(0, 4).map(a => a.text)
      const log = selLog.slice(0, 2)
      if (names.length) {
        sys.text = { ko: `${sys.text.ko} — 원인: ${names.map(n => n.ko).join(", ")}${causes.length > 4 ? ` 외 ${causes.length - 4}건` : ""}`,
          en: `${sys.text.en} — cause: ${names.map(n => n.en).join(", ")}${causes.length > 4 ? ` and ${causes.length - 4} more` : ""}` }
      } else if (log.length) {
        sys.text = { ko: `${sys.text.ko} — BMC 이벤트 로그: ${log.join(" / ")}`, en: `${sys.text.en} — BMC event log: ${log.join(" / ")}` }
      } else {
        sys.text = { ko: `${sys.text.ko} — Redfish 에서 원인 항목을 찾지 못했습니다. BMC 웹 화면의 Health Event Log(시스템 이벤트 로그)를 확인하세요`,
          en: `${sys.text.en} — no cause found over Redfish. Check the Health Event Log (system event log) in the BMC web UI` }
      }
    }
  }
  // 요약 항목과 원인 항목이 같은 문제를 두 번 알리지 않게 — 원인을 찾았으면 원인만 남김
  //  (종합 상태 Critical + VBAT Critical 이 알림 2건으로 오던 문제). 요약이 원인보다 등급이 높을 때만 요약도 남김
  const rankOf = (a?: HwAlarm) => (a ? (a.severity === "critical" ? 2 : 1) : 0)
  const dropSummary = (key: string, isCause: (k: string) => boolean) => {
    const sum = alarms.find(a => a.key === key)
    const causes = alarms.filter(a => isCause(a.key))
    if (!sum || !causes.length || rankOf(sum) > Math.max(...causes.map(rankOf))) return
    alarms.splice(alarms.indexOf(sum), 1)
  }
  dropSummary("memory", k => k.startsWith("dimm:"))
  dropSummary("cpu", k => k.startsWith("cpu:"))
  dropSummary("system", k => k !== "system")
  const issues: Bi[] = alarms.map(a => a.text)

  // 종합: 값을 알려 준 항목 중 가장 나쁜 상태 (모두 모르면 Unknown)
  const known = [systemHealth, cpu.health, memory.health, ...temps.map(s => s.health), ...fans.map(s => s.health),
    ...psus.filter(p => p.present).map(p => p.health), ...storage.map(s => s.health)].filter(h => h !== "Unknown")
  const overall: Health = known.length ? worst(...known) : "Unknown"

  return {
    vendor: vendorOf(root, manager, system),
    bmcModel: String(manager?.Model || manager?.Name || ""),
    bmcFirmware: String(manager?.FirmwareVersion || ""),
    manufacturer: String(system?.Manufacturer || ""),
    model: String(system?.Model || ""),
    serial: String(system?.SerialNumber || system?.SKU || ""),
    uuid: String(system?.UUID || ""),
    hostName: String(system?.HostName || ""),
    biosVersion: String(system?.BiosVersion || ""),
    powerState: String(system?.PowerState || ""),
    health: overall,
    systemHealth,
    cpu,
    memory,
    temps,
    fans,
    psus,
    powerWatts,
    issues,
    alarms,
    log: selLog,
    storage,
    nics,
    sel,
  }
}

// ---------- Redfish 진단 (설정 > 하드웨어(BMC) 의 'Redfish 진단') ----------
//  이 BMC 가 어떤 항목을 어디에 두는지 보여 줌 — 저장 장치·NIC·이벤트 로그가 화면에 안 나올 때 원인 확인용 (조회만)

export type DiagRow = { area: "system" | "storage" | "nic" | "log" | "sensor"; label: Bi; path: string | null; count: number | null; detail?: string; used: boolean }
export type Diagnosis = { vendor: string; model: string; rows: DiagRow[]; result: { storage: number; nics: number; nicLinkKnown: number; sel: number; temps: number; psus: number } }

export async function diagnoseRedfish(t: BmcTarget): Promise<Diagnosis> {
  const rf = new RedfishClient(t)
  const root = await rf.root()
  const sysCol = await rf.get(root?.Systems?.["@odata.id"]).catch(() => null)
  const sysPath = sysCol?.Members?.[0]?.["@odata.id"] || null
  const system = sysPath ? await rf.get(sysPath).catch(() => null) : null
  const mgrCol = root?.Managers?.["@odata.id"] ? await rf.get(root.Managers["@odata.id"]).catch(() => null) : null
  const mgrPath = mgrCol?.Members?.[0]?.["@odata.id"] || null
  const manager = mgrPath ? await rf.get(mgrPath).catch(() => null) : null
  const chCol = root?.Chassis?.["@odata.id"] ? await rf.get(root.Chassis["@odata.id"]).catch(() => null) : null
  const chPath = system?.Links?.Chassis?.[0]?.["@odata.id"] || chCol?.Members?.[0]?.["@odata.id"] || null
  const chassis = chPath ? await rf.get(chPath).catch(() => null) : null

  const count = async (path: string | undefined) => {
    if (!path) return null
    const c = await rf.get(path).catch(() => null)
    return c ? (Array.isArray(c.Members) ? c.Members.length : 0) : null
  }
  const ids = async (path: string | undefined) => {
    if (!path) return ""
    const c = await rf.get(path).catch(() => null)
    return (Array.isArray(c?.Members) ? c.Members : []).map((m: any) => String(m?.["@odata.id"] || "").split("/").pop()).filter(Boolean).join(", ")
  }
  const sample = async (path: string | undefined, field: string) => {
    const list = await membersOf(rf, path, 4)
    return [...new Set(list.map(x => String(x?.[field] ?? "—")))].join(", ")
  }

  const p = (o: any) => o?.["@odata.id"] as string | undefined
  const [hw, nStorage, nSimple, nEth, ethLinks, nAdapters, mLogs, sLogs] = await Promise.all([
    readHardware(t).catch(() => null),
    count(p(system?.Storage)), count(p(system?.SimpleStorage)), count(p(system?.EthernetInterfaces)),
    sample(p(system?.EthernetInterfaces), "LinkStatus"), count(p(chassis?.NetworkAdapters)),
    ids(p(manager?.LogServices)), ids(p(system?.LogServices)),
  ])
  const nDrives = Array.isArray(chassis?.Links?.Drives) ? chassis.Links.Drives.length : null

  const rows: DiagRow[] = [
    { area: "system", label: { ko: "시스템", en: "System" }, path: sysPath, count: sysCol?.Members?.length ?? null, used: !!system },
    { area: "storage", label: { ko: "저장 장치 (Storage)", en: "Storage" }, path: p(system?.Storage) || null, count: nStorage, used: !!nStorage },
    { area: "storage", label: { ko: "간이 저장 장치 (SimpleStorage)", en: "SimpleStorage" }, path: p(system?.SimpleStorage) || null, count: nSimple, used: !nStorage && !!nSimple },
    { area: "storage", label: { ko: "섀시 디스크 (Chassis Links.Drives)", en: "Chassis drives (Links.Drives)" }, path: chPath ? `${chPath} Links.Drives` : null, count: nDrives, used: !nStorage && !nSimple && !!nDrives },
    { area: "nic", label: { ko: "NIC (EthernetInterfaces)", en: "NICs (EthernetInterfaces)" }, path: p(system?.EthernetInterfaces) || null, count: nEth, detail: ethLinks ? `LinkStatus: ${ethLinks}` : undefined, used: !!hw?.nics.length && !hw.nics.some(n => n.id.includes("/")) },
    { area: "nic", label: { ko: "네트워크 어댑터 (Chassis NetworkAdapters)", en: "Network adapters (Chassis NetworkAdapters)" }, path: p(chassis?.NetworkAdapters) || null, count: nAdapters, used: !!hw?.nics.some(n => n.id.includes("/")) },
    { area: "log", label: { ko: "BMC 로그 (Managers LogServices)", en: "BMC logs (Managers LogServices)" }, path: p(manager?.LogServices) || null, count: null, detail: mLogs || undefined, used: false },
    { area: "log", label: { ko: "시스템 로그 (Systems LogServices)", en: "System logs (Systems LogServices)" }, path: p(system?.LogServices) || null, count: null, detail: sLogs || undefined, used: false },
    { area: "sensor", label: { ko: "온도·팬 (Thermal)", en: "Temperatures and fans (Thermal)" }, path: p(chassis?.Thermal) || null, count: hw ? hw.temps.length + hw.fans.length : null, used: !!hw?.temps.length },
    { area: "sensor", label: { ko: "전원 (Power)", en: "Power" }, path: p(chassis?.Power) || null, count: hw ? hw.psus.length : null, used: !!hw?.psus.length },
  ]
  // 실제로 쓴 로그 서비스 표시
  const [mList, sList] = await Promise.all([membersOf(rf, p(manager?.LogServices), 6), membersOf(rf, p(system?.LogServices), 6)])
  const svc = pickLogService(mList, sList)
  if (svc) {
    const inMgr = mList.includes(svc)
    rows[inMgr ? 6 : 7].used = true
    rows[inMgr ? 6 : 7].detail = `${rows[inMgr ? 6 : 7].detail || ""} → ${String(svc.Id || svc.Name)}`.trim()
  }
  return {
    vendor: vendorOf(root, manager, system),
    model: `${system?.Manufacturer || ""} ${system?.Model || ""}`.trim(),
    rows,
    result: {
      storage: hw?.storage.length ?? 0, nics: hw?.nics.length ?? 0, nicLinkKnown: hw?.nics.filter(n => n.link !== "unknown").length ?? 0,
      sel: hw?.sel.length ?? 0, temps: hw?.temps.length ?? 0, psus: hw?.psus.length ?? 0,
    },
  }
}
