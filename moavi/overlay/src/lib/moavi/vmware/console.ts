// MOAVI VMware VM 콘솔 — vSphere AcquireTicket("webmks") 로 티켓을 받아 MOAVI 서버(ws-proxy /ws/vmconsole)가 브라우저와 ESXi 사이를 중계
//  · ESXi 콘솔(WebMKS)은 443 웹소켓 wss://<ESXi>/ticket/<티켓> 위의 표준 VNC(RFB 3.8, 인증 단계 없음) → 브라우저는 Proxmox 콘솔과 같은 noVNC
//  · 티켓만 있으면 누구나 접속할 수 있으므로 브라우저에는 MOAVI 1회용 세션 번호만 넘기고 티켓은 서버 안에만 둠
//  · vCenter 로 등록해도 실제 연결은 VM 이 도는 ESXi 호스트의 443 으로 감 (티켓에 호스트가 담겨 옴) → MOAVI 서버에서 각 ESXi 443 이 열려 있어야 함
//  · ESXi 인증서는 대개 자체 서명 — 티켓에 담긴 sslThumbprint 로 인증서를 고정해 확인 (없으면 연결의 '인증서 확인 안 함' 설정을 따름)
//  · 지원 버전: ESXi 6.5 이상 (7.0 U3 실장비 검증, 6.7·8.0 같은 방식, 6.5·9.x 는 확인 전), 6.0 이하는 webmks 티켓이 없어 콘솔 미지원
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret } from '@/lib/crypto/secret'
import { decodeXmlText, extractTextProp, soapLogin, soapLogout, soapRequest, type SoapSession } from '@/lib/vmware/soap'

import { faultMessage, VmwareActionError } from './actions'
import type { VmwConnRow } from './service'

const ENV = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:vim25"><soapenv:Body>${inner}</soapenv:Body></soapenv:Envelope>`
const MOR = /^[A-Za-z0-9_.:-]{1,80}$/
const HOSTNAME = /^[A-Za-z0-9.-]{1,253}$|^\[?[0-9A-Fa-f:.]{2,45}\]?$/

/** 티켓을 받은 세션은 바로 끊지 않고 잠시 둠 — 끊으면 아직 쓰지 않은 티켓이 무효가 되는 버전이 있어서 */
export const TICKET_SESSION_GRACE_MS = 60_000

export type ConsoleSupport = 'verified' | 'supported' | 'unverified' | 'unsupported' | 'unknown'

/** "7.0.3" → [7,0,3] */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(v.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null
}

/** ESXi 버전별 콘솔 지원 — 6.0 이하는 webmks 티켓·443 웹소켓 콘솔이 없음 */
export function consoleSupport(version: string): ConsoleSupport {
  const v = parseVersion(version)
  if (!v) return 'unknown'
  const [maj, min, patch] = v
  if (maj < 6 || (maj === 6 && min < 5)) return 'unsupported'
  if (maj === 7 && min === 0 && patch >= 3) return 'verified'
  if ((maj === 6 && min === 7) || maj === 7 || maj === 8) return 'supported'
  return 'unverified' // 6.5, 9.x 이후
}

export type WebmksTicket = { ticket: string; host: string; port: number; sslThumbprint: string; url: string }

/** AcquireTicket 응답 → 티켓 */
export function parseWebmksTicket(xml: string): WebmksTicket | null {
  const ret = /<returnval[^>]*>([\s\S]*?)<\/returnval>/.exec(xml)?.[1]
  if (!ret) return null
  const tag = (n: string) => decodeXmlText(new RegExp(`<${n}>([^<]*)</${n}>`).exec(ret)?.[1]?.trim() ?? '')
  const ticket = tag('ticket')
  if (!ticket) return null
  const port = Number.parseInt(tag('port'), 10)
  return { ticket, host: tag('host'), port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 443, sslThumbprint: tag('sslThumbprint'), url: tag('url') }
}

/** 중계할 ESXi 웹소켓 주소 — 티켓의 url 이 있으면 그대로, 없으면 host(없으면 대신할 호스트):port/ticket/<티켓> */
export function webmksUrl(t: WebmksTicket, fallbackHost: string): string {
  if (/^wss:\/\/[^/\s]+\/ticket\/[^\s]+$/.test(t.url)) return t.url
  const host = t.host || fallbackHost
  if (!host || !HOSTNAME.test(host)) throw new VmwareActionError('ESXi host address of the console ticket is missing or invalid', 'fault')
  const h = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  return `wss://${h}:${t.port}/ticket/${encodeURIComponent(t.ticket)}`
}

/** 인증서 지문 비교용 — 대문자 16진수만 */
export function normalizeThumbprint(s: string): string {
  return s.replace(/[^0-9a-fA-F]/g, '').toUpperCase()
}

async function props(session: SoapSession, type: string, mor: string, paths: string[], en: boolean) {
  const res = await soapRequest(session.baseUrl, ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${session.propertyCollector}</urn:_this><urn:specSet><urn:propSet><urn:type>${type}</urn:type>${paths.map(p => `<urn:pathSet>${p}</urn:pathSet>`).join('')}</urn:propSet><urn:objectSet><urn:obj type="${type}">${mor}</urn:obj><urn:skip>false</urn:skip></urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`), session.cookie, session.insecureTLS)
  const f = faultMessage(res.text, en)
  if (f) throw f
  return res.text
}

async function login(conn: VmwConnRow): Promise<SoapSession> {
  const creds = decryptSecret(conn.apiTokenEnc)
  const i = creds.indexOf(':')
  return soapLogin(conn.baseUrl.replace(/\/$/, ''), i > 0 ? creds.slice(0, i) : 'root', i > 0 ? creds.slice(i + 1) : creds, conn.insecureTLS)
}

export type ConsoleTarget = { wsUrl: string; thumbprint: string; insecure: boolean; hostName: string; version: string; support: ConsoleSupport; vmName: string }

/** VM 콘솔 티켓을 받아 중계 대상을 만듦 (티켓은 wsUrl 안에만 — 호출한 쪽이 서버 밖으로 내보내지 않아야 함) */
export async function acquireConsoleTarget(conn: VmwConnRow, vmMor: string, en: boolean): Promise<ConsoleTarget> {
  if (!MOR.test(vmMor)) throw new VmwareActionError('invalid VM id', 'input')
  const session = await login(conn)
  let keep = false
  try {
    const vmXml = await props(session, 'VirtualMachine', vmMor, ['name', 'runtime.powerState', 'runtime.host'], en)
    const vmName = extractTextProp(vmXml, 'name') || vmMor
    if (extractTextProp(vmXml, 'runtime.powerState') !== 'poweredOn') {
      throw new VmwareActionError(en ? 'The VM is not powered on — the console is available while it runs.' : 'VM 이 켜져 있지 않습니다 — 콘솔은 VM 이 켜져 있을 때 열 수 있습니다.', 'state')
    }
    const hostMor = extractTextProp(vmXml, 'runtime.host')
    let hostName = ''
    let version = ''
    if (MOR.test(hostMor)) {
      const hXml = await props(session, 'HostSystem', hostMor, ['name', 'config.product.version'], en)
      hostName = extractTextProp(hXml, 'name')
      version = extractTextProp(hXml, 'config.product.version')
    }
    const support = consoleSupport(version)
    if (support === 'unsupported') {
      throw new VmwareActionError(en ? `ESXi ${version} has no web console (WebMKS). The MOAVI console needs ESXi 6.5 or later.` : `ESXi ${version} 에는 웹 콘솔(WebMKS)이 없습니다. MOAVI 콘솔은 ESXi 6.5 이상에서 씁니다.`, 'state')
    }
    const res = await soapRequest(session.baseUrl, ENV(`<urn:AcquireTicket><urn:_this type="VirtualMachine">${vmMor}</urn:_this><urn:ticketType>webmks</urn:ticketType></urn:AcquireTicket>`), session.cookie, session.insecureTLS)
    const f = faultMessage(res.text, en)
    if (f) throw f
    const t = parseWebmksTicket(res.text)
    if (!t) throw new VmwareActionError(en ? 'vSphere returned no console ticket.' : 'vSphere 가 콘솔 티켓을 주지 않았습니다.', 'fault')
    // ESXi 단독 등록: 티켓의 host·url 은 ESXi 가 스스로 부르는 이름(localhost.localdomain 등)이라 MOAVI 에서 찾지 못할 수 있음 → 등록한 주소로
    const direct = !session.isVcenter
    const wsUrl = direct
      ? webmksUrl({ ...t, host: new URL(session.baseUrl).hostname, url: '' }, '')
      : webmksUrl(t, hostName)
    keep = true
    // 티켓을 쓰기 전에 세션을 끊지 않도록 잠시 뒤 로그아웃
    setTimeout(() => { soapLogout(session).catch(() => {}) }, TICKET_SESSION_GRACE_MS).unref?.()
    return { wsUrl, thumbprint: t.sslThumbprint, insecure: conn.insecureTLS, hostName: direct ? new URL(session.baseUrl).hostname : (t.host || hostName), version, support, vmName }
  } finally {
    if (!keep) await soapLogout(session).catch(() => {})
  }
}

/** 요약 탭 미리보기 — vSphere 의 /screen?id=<VM> (PNG). 켜진 VM 만 */
export async function vmScreenshot(conn: VmwConnRow, vmMor: string): Promise<{ body: Buffer; type: string }> {
  if (!MOR.test(vmMor)) throw new VmwareActionError('invalid VM id', 'input')
  const session = await login(conn)
  try {
    const { request, Agent } = await import('undici')
    const res = await request(`${session.baseUrl}/screen?id=${encodeURIComponent(vmMor)}`, {
      method: 'GET',
      headers: { Cookie: session.cookie, 'Accept-Encoding': 'identity' },
      signal: AbortSignal.timeout(15_000),
      dispatcher: session.insecureTLS ? new Agent({ connect: { rejectUnauthorized: false }, allowH2: false }) : undefined,
    })
    const type = String(res.headers['content-type'] || '')
    const body = Buffer.from(await res.body.arrayBuffer())
    if (res.statusCode !== 200 || !type.startsWith('image/')) throw new VmwareActionError(`screenshot unavailable (${res.statusCode})`, 'fault')
    return { body, type }
  } finally {
    await soapLogout(session).catch(() => {})
  }
}
