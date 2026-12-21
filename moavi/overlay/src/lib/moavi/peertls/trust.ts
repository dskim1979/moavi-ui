// MOAVI 국가용 ③ — 외부 서버(하이퍼바이저·PBS·BMC 등) TLS 상대 인증 공용 모듈
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/peertls/ 로 복사합니다. 수정은 moavi/overlay 에서.
//
// 근거: 국가용 공통보안요구사항(서버) 1.1.3(외부 IT실체 인증)·3.1.3(외부 연동 암호통신) — 「14. 적합 조사 결과」 묶음 ③
//  "인증서 검증 끄기"를 없애고, 연결마다 아래 중 하나로 상대가 진짜인지 확인한다 (하나라도 맞으면 연결, 아니면 거부)
//   ① 공인·기관 CA: 시스템 루트 + 관리자가 등록한 CA 인증서(moavi_tls_cas)로 체인과 주소(호스트 이름/IP)가 맞음
//   ② 지문 고정: 이 서버 주소(host:port)에 고정한 인증서 SHA-256 지문과 같음 (moavi_tls_pins)
//  자체 서명 인증서 환경은 ②로 그대로 동작한다 (공인 인증서 필요 없음)
//
//  지문을 고정하는 방법
//   · 새 연결: 등록할 때 인증서(지문·주체·유효기간)를 보여 주고 관리자가 "신뢰"해야 저장 (confirmed)
//   · 업그레이드 전부터 쓰던 연결(검증 끄기였던 것): 처음 다시 연결할 때 그 인증서로 자동 고정하고 "확인 필요" 경고 (auto)
//     관리자가 확인하면 confirmed — 2026-12-15 사용자 결정
//   · 같은 Proxmox 클러스터의 다른 노드: 이미 확인된 노드에 인증된 채널로 받은 노드 지문(pve_fp)으로 고정 (cluster)
//  지문이 다르면(인증서 교체 또는 가짜 서버) 연결을 거부하고 새 지문을 "승인 대기"로 남김 + 감사 tls_peer_rejected + 상단 알림
//  관리자가 새 지문을 승인하면 바뀐 지문으로 다시 연결 (감사 tls_pin_confirm)

import net from "node:net"
import tls from "node:tls"
import { createHash, X509Certificate } from "node:crypto"

import { prisma } from "@/lib/db/prisma"
import { isInternalHost, nationalMode, NationalModeError, PLAINTEXT_REFUSED, trackPeerSocket } from "@/lib/moavi/national/mode"

export type PinSource = "admin" | "auto" | "cluster"

export type PinRow = {
  host: string
  port: number
  fingerprint: string | null
  spki: string | null
  certPem: string | null
  subject: string | null
  issuer: string | null
  notAfter: Date | null
  source: PinSource | null
  connectionId: string | null
  label: string | null
  confirmedAt: Date | null
  confirmedBy: string | null
  pendingFingerprint: string | null
  pendingCertPem: string | null
  pendingSeenAt: Date | null
  firstSeenAt: Date
  lastUsedAt: Date | null
}

export type CertInfo = {
  fingerprint: string // SHA-256, AA:BB:..
  spki: string // 공개키(SPKI) SHA-256 base64 — curl --pinnedpubkey 용
  sha1: string // VMware VDDK thumbprint 용 (AA:BB:..)
  pem: string
  subject: string
  issuer: string
  notBefore: string
  notAfter: string
  san: string
  selfSigned: boolean
}

/** 연결 하나의 신뢰 대상 — host:port 와, 그 연결의 설정 */
export type TrustTarget = {
  host: string
  port: number
  /** 연결(Connection.id 등) — 기록·화면 표시와 예전 연결 자동 고정 여부 판단에 씀 */
  connectionId?: string | null
  /** 화면에 보일 이름 (연결 이름 등) */
  label?: string | null
  /** 이 연결 전용으로 등록한 CA 인증서(PEM) — LDAP·syslog 처럼 기능별 CA 가 있는 경우 */
  ca?: string | string[] | null
  /** 인증서 체인 확인 때 쓸 서버 이름 (기본: host) */
  servername?: string | null
  /** 설정에서 '인증서 확인 안 함'을 켠 기능(LDAP·syslog·메일 등) — 고정 지문이 없으면 처음 본 인증서로 자동 고정 + 확인 필요 알림 */
  autoPin?: boolean
}

export class TlsTrustError extends Error {
  code = "MOAVI_TLS_UNTRUSTED"
  constructor(message: string, public readonly target: { host: string; port: number }, public readonly fingerprint?: string) {
    super(message)
    this.name = "TlsTrustError"
  }
}

// ─────────────────────────────── 지문 계산 ───────────────────────────────

export function formatHex(hex: string): string {
  return hex.toUpperCase().match(/.{1,2}/g)!.join(":")
}

/** AA:BB.. / aabb.. / 공백 섞인 값 → AA:BB.. (비교용) */
export function normalizeFingerprint(fp: string | null | undefined): string | null {
  if (!fp) return null
  const hex = String(fp).replace(/[^0-9a-fA-F]/g, "")
  if (hex.length !== 64) return null
  return formatHex(hex)
}

function pemOf(raw: Buffer): string {
  const b64 = raw.toString("base64").match(/.{1,64}/g)!.join("\n")
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
}

/** 인증서(DER) → 지문·공개키 지문·표시 정보 */
export function certInfoFromRaw(raw: Buffer): CertInfo {
  const x = new X509Certificate(raw)
  const spkiDer = x.publicKey.export({ type: "spki", format: "der" }) as Buffer
  return {
    fingerprint: formatHex(createHash("sha256").update(raw).digest("hex")),
    spki: createHash("sha256").update(spkiDer).digest("base64"),
    sha1: formatHex(createHash("sha1").update(raw).digest("hex")),
    pem: pemOf(raw),
    subject: x.subject.replace(/\n/g, ", "),
    issuer: x.issuer.replace(/\n/g, ", "),
    notBefore: new Date(x.validFrom).toISOString(),
    notAfter: new Date(x.validTo).toISOString(),
    san: x.subjectAltName ?? "",
    selfSigned: x.subject === x.issuer,
  }
}

export function certInfoFromPem(pem: string): CertInfo {
  return certInfoFromRaw(Buffer.from(new X509Certificate(pem).raw))
}

/** URL → 접속할 host·port (IPv6 대괄호 제거) */
export function targetOfUrl(url: string, defaultPort = 443): { host: string; port: number } {
  const u = new URL(url)
  return { host: u.hostname.replace(/^\[|\]$/g, ""), port: u.port ? Number(u.port) : defaultPort }
}

export function hostKey(host: string, port: number): string {
  return `${String(host).toLowerCase()}:${port}`
}

/** 만료된 인증서인지 */
export function certExpired(notAfter: Date | string | null | undefined, now = Date.now()): boolean {
  return !!notAfter && new Date(notAfter).getTime() < now
}

/**
 * 고정한 인증서가 만료됐고, 만료된 뒤에 관리자가 다시 확인하지 않았는지 (국가용 1.1.3)
 *  연결은 끊지 않음 — 알림 종과 서버 인증서 카드에서 다시 확인받음 (다시 확인하면 confirmedAt 이 만료일 뒤가 됨)
 */
export function expiredUnreviewed(p: { fingerprint: string | null; notAfter: Date | null; confirmedAt: Date | null }, now = Date.now()): boolean {
  return !!p.fingerprint && certExpired(p.notAfter, now) && (!p.confirmedAt || new Date(p.confirmedAt).getTime() < new Date(p.notAfter!).getTime())
}

// ─────────────────────────────── 판정 (DB 없이, 시험 가능) ───────────────────────────────

export type Decision =
  | { ok: true; via: "ca" | "pin" }
  | { ok: true; via: "autopin" | "clusterpin"; pin: CertInfo }
  | { ok: false; reason: "mismatch" | "unknown" | "expired"; cert: CertInfo }

/**
 * 받은 인증서를 신뢰할지 정한다.
 *  caVerified: 시스템 루트 + 등록 CA 로 체인이 맞고 주소도 맞음 (Node 의 authorized + checkServerIdentity)
 *  pin: 이 host:port 에 고정된 지문 (없으면 null)
 *  autoPin: 예전부터 쓰던 연결 — 고정된 지문이 없을 때 처음 본 인증서로 자동 고정
 *  clusterFingerprints: 인증된 경로로 미리 알게 된 지문 (Proxmox 클러스터 노드 pve_fp 등)
 */
export function decide(args: {
  raw: Buffer
  caVerified: boolean
  pin: string | null
  autoPin: boolean
  clusterFingerprints?: Iterable<string>
  /** 국가용 모드: 관리자가 직접 확인한 지문만, 만료된 인증서는 거부, 자동 고정 없음 */
  national?: { confirmed: boolean }
}): Decision {
  if (args.caVerified) return { ok: true, via: "ca" }
  const cert = certInfoFromRaw(args.raw)
  const pin = normalizeFingerprint(args.pin)
  if (args.national) {
    if (certExpired(cert.notAfter)) return { ok: false, reason: "expired", cert }
    if (!pin) return { ok: false, reason: "unknown", cert }
    if (pin !== cert.fingerprint) return { ok: false, reason: "mismatch", cert }
    return args.national.confirmed ? { ok: true, via: "pin" } : { ok: false, reason: "unknown", cert }
  }
  if (pin) return pin === cert.fingerprint ? { ok: true, via: "pin" } : { ok: false, reason: "mismatch", cert }
  for (const fp of args.clusterFingerprints ?? []) {
    if (normalizeFingerprint(fp) === cert.fingerprint) return { ok: true, via: "clusterpin", pin: cert }
  }
  if (args.autoPin) return { ok: true, via: "autopin", pin: cert }
  return { ok: false, reason: "unknown", cert }
}

// ─────────────────────────────── 표 ───────────────────────────────

async function ddl(sql: string): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(sql)
  } catch (e: any) {
    const msg = String(e?.message ?? e)
    if (!/23505|42P07|already exists|duplicate key/.test(msg)) throw e
    await prisma.$executeRawUnsafe(sql)
  }
}

let ready: Promise<void> | null = null
export function ensureTlsTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      // 엔진(moavi-engine)도 같은 표를 읽음 — 열 이름을 바꾸면 엔진 core/peerTls.ts 도 같이
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_tls_pins (
        host text NOT NULL,
        port integer NOT NULL,
        fingerprint text,
        spki text,
        cert_pem text,
        subject text,
        issuer text,
        not_after timestamptz,
        source text,
        connection_id text,
        label text,
        confirmed_at timestamptz,
        confirmed_by text,
        pending_fingerprint text,
        pending_cert_pem text,
        pending_seen_at timestamptz,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz,
        PRIMARY KEY (host, port)
      )`)
      await ddl(`CREATE INDEX IF NOT EXISTS moavi_tls_pins_conn ON moavi_tls_pins (connection_id)`)
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_tls_cas (
        id text PRIMARY KEY,
        name text NOT NULL,
        pem text NOT NULL,
        fingerprint text NOT NULL UNIQUE,
        subject text,
        not_after timestamptz,
        created_by text,
        created_at timestamptz NOT NULL DEFAULT now()
      )`)
      // 업그레이드 전부터 "인증서 검증 끄기"로 쓰던 연결 — 처음 본 인증서로 자동 고정해도 되는 연결 목록
      //  (관리자가 그 연결의 인증서를 확인하면 목록에서 빠짐)
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_tls_autopin (
        connection_id text PRIMARY KEY,
        created_at timestamptz NOT NULL DEFAULT now()
      )`)
      // 암호화하지 않고 보내는 곳 (기능은 그대로 두고 알림 종에 경고) — 엔진도 같은 표에 씀
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_tls_plain (
        kind text NOT NULL,
        target text NOT NULL,
        label text,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (kind, target)
      )`)
      await ddl(`CREATE TABLE IF NOT EXISTS moavi_tls_state (
        key text PRIMARY KEY,
        value text,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`)
      await migrateLegacyInsecure()
    })().catch((e) => { ready = null; throw e })
  }
  return ready
}

/**
 * 처음 한 번: 업그레이드 전에 "검증 끄기"로 쓰던 연결을 자동 고정 목록에 넣음
 *  - 연결 ID (Connection.insecureTLS = true) 와 그 주소(host:port), 그 연결의 노드 IP(ManagedHost, 같은 포트)
 *  - BMC(설정 moavi_bmc 의 servers, 기본이 검증 끄기였음)
 *  연결 ID 를 모르는 호출(공용 함수)도 주소로 찾을 수 있게 주소도 넣음 ("h:<host>:<port>")
 */
async function migrateLegacyInsecure(): Promise<void> {
  const done = await prisma.$queryRawUnsafe<Array<{ value: string }>>(`SELECT value FROM moavi_tls_state WHERE key = 'legacy_migrated'`)
  if (done.length) return
  const keys: string[] = []
  try {
    const conns = await prisma.$queryRawUnsafe<Array<{ id: string; baseUrl: string; type: string }>>(
      `SELECT id, "baseUrl", type FROM "Connection" WHERE "insecureTLS" = true`)
    for (const c of conns) {
      keys.push(c.id)
      try {
        const t = targetOfUrl(c.baseUrl, c.type === "pbs" ? 8007 : c.type === "pve" ? 8006 : 443)
        keys.push(`h:${hostKey(t.host, t.port)}`)
        const nodes = await prisma.$queryRawUnsafe<Array<{ ip: string }>>(`SELECT ip FROM "ManagedHost" WHERE "connectionId" = $1 AND ip IS NOT NULL`, c.id).catch(() => [])
        for (const n of nodes) keys.push(`h:${hostKey(n.ip, t.port)}`)
      } catch {}
    }
  } catch (e) {
    console.warn("[moavi-tls] 예전 연결 목록을 읽지 못함:", String((e as any)?.message ?? e))
  }
  try {
    const { listServers } = await import("@/lib/moavi/bmc/store")
    for (const s of await listServers()) {
      if (s?.id && s.insecureTLS !== false) {
        keys.push(`bmc:${s.id}`)
        try { const t = targetOfUrl(/^https?:\/\//.test(s.host) ? s.host : `https://${s.host}`); keys.push(`h:${hostKey(t.host, t.port)}`) } catch {}
      }
    }
  } catch {}
  for (const k of keys) {
    await prisma.$executeRawUnsafe(`INSERT INTO moavi_tls_autopin (connection_id) VALUES ($1) ON CONFLICT DO NOTHING`, k)
  }
  await prisma.$executeRawUnsafe(`INSERT INTO moavi_tls_state (key, value) VALUES ('legacy_migrated', now()::text) ON CONFLICT (key) DO NOTHING`)
  if (keys.length) console.log(`[moavi-tls] 예전 검증 끄기 연결 ${keys.length}건을 자동 고정 대상으로 (처음 연결할 때 인증서를 고정하고 확인 요청)`)
}

// 짧은 캐시 — 연결마다 DB 를 읽지 않게 (keep-alive 라 새 TLS 연결은 드묾). 바꾸는 함수는 invalidate
const CACHE_MS = 15_000
let cache: { at: number; pins: Map<string, PinRow>; cas: string[]; autopin: Set<string> } | null = null

export function invalidateTlsCache(): void {
  cache = null
}

function rowToPin(r: any): PinRow {
  return {
    host: r.host, port: Number(r.port), fingerprint: r.fingerprint, spki: r.spki, certPem: r.cert_pem,
    subject: r.subject, issuer: r.issuer, notAfter: r.not_after, source: r.source, connectionId: r.connection_id,
    label: r.label, confirmedAt: r.confirmed_at, confirmedBy: r.confirmed_by,
    pendingFingerprint: r.pending_fingerprint, pendingCertPem: r.pending_cert_pem, pendingSeenAt: r.pending_seen_at,
    firstSeenAt: r.first_seen_at, lastUsedAt: r.last_used_at,
  }
}

async function load() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache
  await ensureTlsTables()
  const [pins, cas, auto] = await Promise.all([
    prisma.$queryRawUnsafe<any[]>(`SELECT * FROM moavi_tls_pins`),
    prisma.$queryRawUnsafe<any[]>(`SELECT pem FROM moavi_tls_cas`),
    prisma.$queryRawUnsafe<any[]>(`SELECT connection_id FROM moavi_tls_autopin`),
  ])
  cache = {
    at: Date.now(),
    pins: new Map(pins.map((r) => [hostKey(r.host, Number(r.port)), rowToPin(r)])),
    cas: cas.map((r) => String(r.pem)),
    autopin: new Set(auto.map((r) => String(r.connection_id))),
  }
  return cache
}

export async function getPin(host: string, port: number): Promise<PinRow | null> {
  return (await load()).pins.get(hostKey(host, port)) ?? null
}

export async function listPins(): Promise<PinRow[]> {
  invalidateTlsCache()
  return [...(await load()).pins.values()].sort((a, b) => a.host.localeCompare(b.host) || a.port - b.port)
}

/** 연결 하나에 속한 고정 지문 (curl·ws-proxy 등 다른 프로세스에 넘길 때) */
export async function pinsOfConnection(connectionId: string): Promise<PinRow[]> {
  return [...(await load()).pins.values()].filter((p) => p.connectionId === connectionId)
}

/** 시스템 루트 + 등록 CA (+ 연결 전용 CA) — tls.connect 의 ca 로 */
export async function trustedCaList(extra?: string | string[] | null): Promise<string[]> {
  const { cas } = await load()
  const more = extra ? (Array.isArray(extra) ? extra : [extra]).filter(Boolean) : []
  return [...tls.rootCertificates, ...cas, ...more]
}

/**
 * 같은 CA 목록이면 한 번 푼 것(SecureContext)을 다시 씀 — 시스템 루트 100여 개를 연결마다 새로 풀면 연결 하나에 CPU 약 20ms,
 *  화면 하나에 수십 번 접속하므로 서버 전체가 1~2초씩 멈춤. 확인 방식은 같음 (CA 를 등록·삭제하면 목록이 달라져 새로 만듦)
 */
const contexts = new Map<string, tls.SecureContext>()
const CONTEXTS_MAX = 20

async function trustedContext(extra?: string | string[] | null): Promise<tls.SecureContext> {
  const ca = await trustedCaList(extra)
  const ciphers = tls.DEFAULT_CIPHERS // 국가용 모드를 켜고 끄면 바뀜 → 다시 만듦
  const key = `${ciphers}\n${ca.slice(tls.rootCertificates.length).join("\n")}`
  let c = contexts.get(key)
  if (!c) {
    if (contexts.size >= CONTEXTS_MAX) contexts.clear()
    c = tls.createSecureContext({ ca, ciphers })
    contexts.set(key, c)
  }
  return c
}

// ─────────────────────────────── 기록·알림 ───────────────────────────────

async function auditSafe(entry: Record<string, any>): Promise<void> {
  try {
    const { audit } = await import("@/lib/audit")
    await audit(entry as any)
  } catch {}
}

// 같은 서버·같은 지문 거부 기록은 10분에 한 번
const rejectLogged = new Map<string, number>()

async function recordRejected(target: TrustTarget, cert: CertInfo, reason: "mismatch" | "unknown" | "expired", pin: PinRow | null): Promise<void> {
  const k = `${hostKey(target.host, target.port)}|${cert.fingerprint}`
  const last = rejectLogged.get(k) ?? 0
  if (Date.now() - last < 10 * 60_000) return
  rejectLogged.set(k, Date.now())
  try {
    await ensureTlsTables()
    // 만료된 인증서는 승인할 수 없으므로 '승인 대기'로 두지 않음 (서버에서 인증서를 바꿔야 함)
    if (reason !== "expired") await prisma.$executeRawUnsafe(
      `INSERT INTO moavi_tls_pins (host, port, connection_id, label, pending_fingerprint, pending_cert_pem, pending_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (host, port) DO UPDATE SET pending_fingerprint = EXCLUDED.pending_fingerprint,
         pending_cert_pem = EXCLUDED.pending_cert_pem, pending_seen_at = now(),
         connection_id = COALESCE(moavi_tls_pins.connection_id, EXCLUDED.connection_id),
         label = COALESCE(moavi_tls_pins.label, EXCLUDED.label)`,
      target.host.toLowerCase(), target.port, target.connectionId ?? null, target.label ?? null, cert.fingerprint, cert.pem,
    )
    invalidateTlsCache()
  } catch (e) {
    console.warn("[moavi-tls] 승인 대기 지문을 저장하지 못함:", String((e as any)?.message ?? e))
  }
  await auditSafe({
    action: "tls_peer_rejected",
    category: "security",
    userEmail: "system",
    resourceType: "tls_peer",
    resourceId: hostKey(target.host, target.port),
    resourceName: target.label || target.host,
    status: "failure",
    errorMessage: reason === "expired" ? "서버 인증서의 유효기간이 지났습니다" : reason === "mismatch" ? "인증서 지문이 고정된 값과 다릅니다" : "신뢰할 수 없는 인증서 (CA·고정 지문 모두 아님)",
    details: {
      host: target.host, port: target.port, connectionId: target.connectionId ?? null, reason,
      fingerprint: cert.fingerprint, pinned: pin?.fingerprint ?? null, subject: cert.subject, issuer: cert.issuer, notAfter: cert.notAfter,
    },
  })
}

async function savePin(target: TrustTarget, cert: CertInfo, source: PinSource, confirmedBy: string | null): Promise<void> {
  await ensureTlsTables()
  await prisma.$executeRawUnsafe(
    `INSERT INTO moavi_tls_pins (host, port, fingerprint, spki, cert_pem, subject, issuer, not_after, source, connection_id, label, confirmed_at, confirmed_by, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, ${confirmedBy ? "now()" : "NULL"}, $12, now())
     ON CONFLICT (host, port) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, spki = EXCLUDED.spki, cert_pem = EXCLUDED.cert_pem,
       subject = EXCLUDED.subject, issuer = EXCLUDED.issuer, not_after = EXCLUDED.not_after, source = EXCLUDED.source,
       connection_id = COALESCE(EXCLUDED.connection_id, moavi_tls_pins.connection_id), label = COALESCE(EXCLUDED.label, moavi_tls_pins.label),
       confirmed_at = EXCLUDED.confirmed_at, confirmed_by = EXCLUDED.confirmed_by,
       pending_fingerprint = NULL, pending_cert_pem = NULL, pending_seen_at = NULL, last_used_at = now()`,
    target.host.toLowerCase(), target.port, cert.fingerprint, cert.spki, cert.pem, cert.subject, cert.issuer, new Date(cert.notAfter),
    source, target.connectionId ?? null, target.label ?? null, confirmedBy,
  )
  invalidateTlsCache()
}

// ─────────────────────────────── 연결 확인 ───────────────────────────────

/** Proxmox 클러스터 노드처럼 인증된 경로로 미리 알게 된 지문: connectionId → 지문들 (메모리, 연결 객체가 채움) */
const clusterHints = new Map<string, Set<string>>()

export function addClusterFingerprints(connectionId: string, fps: Iterable<string>): void {
  const set = clusterHints.get(connectionId) ?? new Set<string>()
  for (const fp of fps) {
    const n = normalizeFingerprint(fp)
    if (n) set.add(n)
  }
  clusterHints.set(connectionId, set)
}

/**
 * TLS 연결이 맺어진 뒤(secureConnect) 상대를 확인한다. 신뢰하지 못하면 TlsTrustError.
 * sock 은 rejectUnauthorized:false, trustedCaList() 의 CA 로 연 소켓이어야 한다 (authorized 로 CA 판정)
 */
export async function verifyPeer(sock: tls.TLSSocket, target: TrustTarget): Promise<void> {
  const cert = sock.getPeerCertificate(false)
  if (!cert || !(cert as any).raw) throw new TlsTrustError("상대 서버가 인증서를 보내지 않았습니다", target)
  const name = target.servername || target.host
  const caVerified = sock.authorized === true && tls.checkServerIdentity(name, cert) === undefined
  const c = await load()
  const pin = c.pins.get(hostKey(target.host, target.port)) ?? null
  const national = await nationalMode()
  const autoPin = !!target.autoPin || (!!target.connectionId && c.autopin.has(target.connectionId)) || c.autopin.has(`h:${hostKey(target.host, target.port)}`)
  const d = decide({
    raw: (cert as any).raw,
    caVerified,
    pin: pin?.fingerprint ?? null,
    autoPin,
    clusterFingerprints: target.connectionId ? clusterHints.get(target.connectionId) : undefined,
    ...(national ? { national: { confirmed: pin?.source === "admin" && !!pin.confirmedAt } } : {}),
  })
  if (d.ok) {
    if (d.via === "autopin" || d.via === "clusterpin") {
      // 클러스터로 알게 된 지문은 그 연결이 관리자 확인을 마친 경우에만 '확인됨' (아직 자동 고정 중이면 함께 확인 필요)
      await savePin(target, d.pin, d.via === "autopin" ? "auto" : "cluster", d.via === "clusterpin" && !autoPin ? `cluster:${target.connectionId}` : null)
      await auditSafe({
        action: "tls_pin_auto",
        category: "security",
        userEmail: "system",
        resourceType: "tls_peer",
        resourceId: hostKey(target.host, target.port),
        resourceName: target.label || target.host,
        status: "success",
        details: { host: target.host, port: target.port, connectionId: target.connectionId ?? null, fingerprint: d.pin.fingerprint, subject: d.pin.subject, source: d.via === "autopin" ? "auto" : "cluster" },
      })
    }
    trackPeerSocket(sock)
    return
  }
  const bad = d as Extract<Decision, { ok: false }> // strict 꺼진 빌드에서도 좁혀지게
  await recordRejected(target, bad.cert, bad.reason, pin)
  const what = target.label ? `${target.label} (${target.host}:${target.port})` : `${target.host}:${target.port}`
  throw new TlsTrustError(
    bad.reason === "expired"
      ? `${what} 의 인증서 유효기간이 지났습니다 — 국가용 모드에서는 연결하지 않습니다. 서버의 인증서를 새로 바꾸세요 (지문 ${bad.cert.fingerprint})`
      : bad.reason === "mismatch"
      ? `${what} 의 인증서가 고정된 인증서와 다릅니다 — 인증서를 바꿨다면 설정 > 접속 · 인증서 > 서버 인증서에서 새 인증서를 승인하세요 (지문 ${bad.cert.fingerprint})`
      : `${what} 의 인증서를 신뢰할 수 없습니다 — 설정 > 접속 · 인증서 > 서버 인증서에서 인증서를 확인·승인하거나 CA 인증서를 등록하세요 (지문 ${bad.cert.fingerprint})`,
    target,
    bad.cert.fingerprint,
  )
}

/** tls.connect 옵션 (확인은 verifyPeer 로) */
export async function tlsOptionsFor(target: TrustTarget): Promise<tls.ConnectionOptions> {
  const name = target.servername || target.host
  return {
    host: target.host,
    port: target.port,
    secureContext: await trustedContext(target.ca),
    rejectUnauthorized: false, // 판정은 verifyPeer — CA·고정 지문 둘 중 하나라도 맞아야 함 (아니면 연결을 끊음)
    ...(net.isIP(name) === 0 ? { servername: name } : {}),
  }
}

/** 확인을 마친 TLS 소켓 (SMTP·syslog·LDAP 처럼 직접 tls.connect 하는 곳) */
export async function connectVerified(target: TrustTarget, extra: tls.ConnectionOptions = {}): Promise<tls.TLSSocket> {
  const opts = { ...(await tlsOptionsFor(target)), ...extra, rejectUnauthorized: false }
  return await new Promise<tls.TLSSocket>((resolve, reject) => {
    const s = tls.connect(opts, () => {
      verifyPeer(s, target).then(() => resolve(s), (e) => { s.destroy(); reject(e) })
    })
    s.once("error", reject)
  })
}

/**
 * 확인된 연결로만 서버 인증서 지문(SHA-256, AA:BB:..)을 읽음 — PBS 저장소 등록·원격 이관처럼 지문을 다른 곳에 넘길 때
 *  (검증 없이 읽은 지문을 넘기면 가운데 끼어든 서버의 인증서를 믿게 됨). 신뢰 안 되면 TlsTrustError (승인 대기로 남음)
 */
export async function verifiedFingerprint(target: TrustTarget, timeoutMs = 10_000): Promise<string> {
  return (await verifiedCert(target, timeoutMs)).fingerprint
}

/** 콘솔·셸 중계(ws-proxy, 별도 프로세스)에 넘길 지문 — 확인되면 SHA-256 지문, 신뢰 안 되면 null (ws-proxy 는 일반 CA 확인으로 거부) */
export async function consoleFingerprint(host: string, port: number | string, connectionId?: string | null): Promise<string | null> {
  try {
    return await verifiedFingerprint({ host: String(host).replace(/^\[|\]$/g, ""), port: Number(port), connectionId: connectionId ?? null })
  } catch {
    return null
  }
}

export async function consoleFingerprintOfUrl(url: string, defaultPort: number, connectionId?: string | null): Promise<string | null> {
  try {
    const { host, port } = targetOfUrl(url, defaultPort)
    return await consoleFingerprint(host, port, connectionId)
  } catch {
    return null
  }
}

/** 확인된 연결로 읽은 서버 인증서 정보 (지문·SHA-1·SPKI 등) */
export async function verifiedCert(target: TrustTarget, timeoutMs = 10_000): Promise<CertInfo> {
  let timer: NodeJS.Timeout | undefined
  const conn = connectVerified(target)
  const s = await Promise.race([
    conn,
    new Promise<never>((_, rej) => {
      timer = setTimeout(() => {
        conn.then((late) => late.destroy(), () => {}) // 늦게 붙은 연결은 닫음
        rej(new Error(`TLS 연결 시간 초과 (${timeoutMs}ms)`))
      }, timeoutMs)
    }),
  ]).finally(() => clearTimeout(timer))
  try {
    const raw = (s.getPeerCertificate(false) as any)?.raw as Buffer | undefined
    if (!raw) throw new Error("서버가 인증서를 보내지 않았습니다")
    return certInfoFromRaw(raw)
  } finally {
    s.end()
  }
}

/**
 * undici Agent 의 connect — 모든 HTTPS 요청이 같은 확인을 거침
 *  new Agent({ connect: trustedConnector(target), allowH2: false })
 */
export function trustedConnector(target: TrustTarget, base: { timeout?: number } = {}) {
  return (opts: any, callback: (err: Error | null, sock: any) => void) => {
    const host = String(opts.hostname || target.host).replace(/^\[|\]$/g, "")
    if (opts.protocol === "http:") {
      // 평문 주소(http://)는 TLS 가 아님 — 주소 형식을 그대로 따름. 국가용 모드에서는 연결하지 않음
      const internal = isInternalHost(host)
      nationalMode().then((national) => {
        if (national && !internal) return callback(new NationalModeError(`${host}: ${PLAINTEXT_REFUSED}`), null)
        const s = net.connect({ host, port: Number(opts.port) || 80, timeout: base.timeout })
        let done = false
        const finish = (err: Error | null) => { if (done) return; done = true; if (err) { s.destroy(); callback(err, null) } else { s.setTimeout(0); callback(null, s) } }
        s.once("connect", () => { if (!internal) trackPeerSocket(s); finish(null) })
        s.once("error", (e) => finish(e))
        s.once("timeout", () => finish(Object.assign(new Error(`연결 시간 초과 (${host})`), { code: "UND_ERR_CONNECT_TIMEOUT" })))
      })
      return
    }
    const port = Number(opts.port) || target.port
    // 같은 연결이 다른 노드 주소로 넘어갈 수 있음(Proxmox 장애 조치) — 실제로 붙는 주소 기준으로 확인
    const t: TrustTarget = { ...target, host, port, servername: target.servername && host === target.host ? target.servername : null }
    tlsOptionsFor(t).then((o) => {
      const s = tls.connect({ ...o, ...(opts.servername && net.isIP(opts.servername) === 0 ? { servername: opts.servername } : {}), ALPNProtocols: ["http/1.1"], timeout: base.timeout })
      let done = false
      const finish = (err: Error | null) => { if (done) return; done = true; if (err) { s.destroy(); callback(err, null) } else { s.setTimeout(0); callback(null, s) } }
      s.once("secureConnect", () => verifyPeer(s, t).then(() => finish(null), (e) => finish(e)))
      s.once("error", (e) => finish(e))
      s.once("timeout", () => finish(Object.assign(new Error(`연결 시간 초과 (${host}:${port})`), { code: "UND_ERR_CONNECT_TIMEOUT" })))
    }, (e) => callback(e, null))
  }
}

// ─────────────────────────────── 인증서 읽기 (등록 화면) ───────────────────────────────

/** 서버 인증서를 읽어 옴 — 등록 전에 관리자에게 보여 줄 값. caVerified: 공인·등록 CA 로 이미 신뢰되는지 */
export async function probeCertificate(target: { host: string; port: number; servername?: string | null; ca?: string | string[] | null }, timeoutMs = 8000): Promise<{ cert: CertInfo; caVerified: boolean; chain: CertInfo[] }> {
  const name = target.servername || target.host
  const ca = await trustedCaList(target.ca)
  return await new Promise((resolve, reject) => {
    const s = tls.connect({ host: target.host, port: target.port, ca, rejectUnauthorized: false, timeout: timeoutMs, ...(net.isIP(name) === 0 ? { servername: name } : {}) }, () => {
      try {
        const leaf = s.getPeerCertificate(true) as any
        if (!leaf?.raw) throw new Error("상대 서버가 인증서를 보내지 않았습니다")
        const chain: CertInfo[] = []
        let cur = leaf.issuerCertificate
        const seen = new Set<string>()
        while (cur?.raw && !seen.has(cur.fingerprint256)) {
          seen.add(cur.fingerprint256)
          if (cur.fingerprint256 !== leaf.fingerprint256) chain.push(certInfoFromRaw(cur.raw))
          cur = cur.issuerCertificate
        }
        const caVerified = s.authorized === true && tls.checkServerIdentity(name, leaf) === undefined
        s.end()
        resolve({ cert: certInfoFromRaw(leaf.raw), caVerified, chain })
      } catch (e) {
        s.destroy()
        reject(e)
      }
    })
    s.once("error", reject)
    s.once("timeout", () => { s.destroy(); reject(new Error(`인증서를 읽지 못했습니다: ${target.host}:${target.port} 시간 초과`)) })
  })
}

// ─────────────────────────────── 관리자 조작 ───────────────────────────────

/** 관리자가 확인한 지문으로 고정 (등록 화면의 "신뢰", 승인 대기 승인, 자동 고정 확인). 지문이 지금 서버 인증서와 같아야 함 */
export async function confirmPin(args: { target: TrustTarget; fingerprint: string; by: string; certPem?: string | null }): Promise<CertInfo> {
  const want = normalizeFingerprint(args.fingerprint)
  if (!want) throw new Error("지문 형식이 올바르지 않습니다 (SHA-256)")
  let cert: CertInfo
  if (args.certPem) {
    cert = certInfoFromPem(args.certPem)
  } else {
    cert = (await probeCertificate(args.target)).cert
  }
  if (cert.fingerprint !== want) throw new Error(`서버 인증서의 지문(${cert.fingerprint})이 확인한 지문과 다릅니다 — 다시 읽어 확인하세요`)
  if (certExpired(cert.notAfter) && await nationalMode()) throw new Error("서버 인증서의 유효기간이 지났습니다 — 국가용 모드에서는 신뢰할 수 없습니다. 서버의 인증서를 새로 바꾸세요")
  const before = await getPin(args.target.host, args.target.port)
  await savePin(args.target, cert, "admin", args.by)
  // 관리자가 확인했으니 이 주소(와 연결)는 더 이상 자동 고정하지 않음
  await prisma.$executeRawUnsafe(`DELETE FROM moavi_tls_autopin WHERE connection_id = $1 OR connection_id = $2`,
    args.target.connectionId ?? "", `h:${hostKey(args.target.host, args.target.port)}`).catch(() => {})
  invalidateTlsCache()
  await auditSafe({
    action: "tls_pin_confirm",
    category: "security",
    userEmail: args.by,
    resourceType: "tls_peer",
    resourceId: hostKey(args.target.host, args.target.port),
    resourceName: args.target.label || args.target.host,
    status: "success",
    details: { host: args.target.host, port: args.target.port, connectionId: args.target.connectionId ?? null, fingerprint: cert.fingerprint, previous: before?.fingerprint ?? null, subject: cert.subject, notAfter: cert.notAfter, ...(certExpired(cert.notAfter) ? { expired: true } : {}) },
  })
  return cert
}

/** 고정 지문 지우기 (연결을 지울 때, 관리자가 지울 때) — 지운 뒤에는 그 서버에 다시 확인해야 연결됨 */
export async function removePin(host: string, port: number, by: string): Promise<void> {
  await ensureTlsTables()
  const before = await getPin(host, port)
  await prisma.$executeRawUnsafe(`DELETE FROM moavi_tls_pins WHERE host = $1 AND port = $2`, host.toLowerCase(), port)
  invalidateTlsCache()
  if (before) {
    await auditSafe({
      action: "tls_pin_remove", category: "security", userEmail: by, resourceType: "tls_peer",
      resourceId: hostKey(host, port), resourceName: before.label || host, status: "success",
      details: { host, port, fingerprint: before.fingerprint, connectionId: before.connectionId },
    })
  }
}

/** 연결을 지울 때 그 연결의 고정 지문·자동 고정 표시도 지움 */
export async function forgetConnection(connectionId: string, by: string): Promise<void> {
  await ensureTlsTables()
  const pins = await pinsOfConnection(connectionId)
  for (const p of pins) await removePin(p.host, p.port, by)
  await prisma.$executeRawUnsafe(`DELETE FROM moavi_tls_autopin WHERE connection_id = $1`, connectionId).catch(() => {})
  clusterHints.delete(connectionId)
  invalidateTlsCache()
}

// ─────────────────────────────── 기관 CA ───────────────────────────────

export type CaRow = { id: string; name: string; fingerprint: string; subject: string | null; notAfter: Date | null; createdBy: string | null; createdAt: Date }

export async function listCas(): Promise<CaRow[]> {
  await ensureTlsTables()
  const rows = await prisma.$queryRawUnsafe<any[]>(`SELECT id, name, fingerprint, subject, not_after, created_by, created_at FROM moavi_tls_cas ORDER BY created_at`)
  return rows.map((r) => ({ id: r.id, name: r.name, fingerprint: r.fingerprint, subject: r.subject, notAfter: r.not_after, createdBy: r.created_by, createdAt: r.created_at }))
}

export async function addCa(name: string, pem: string, by: string): Promise<CaRow> {
  let x: X509Certificate
  try {
    x = new X509Certificate(pem)
  } catch {
    throw new Error("CA 인증서(PEM)를 읽지 못했습니다")
  }
  if (!x.ca) throw new Error("CA 인증서가 아닙니다 (basicConstraints CA:TRUE 필요)")
  if (new Date(x.validTo).getTime() < Date.now()) throw new Error("만료된 CA 인증서입니다")
  const info = certInfoFromRaw(Buffer.from(x.raw))
  await ensureTlsTables()
  const id = `ca_${info.fingerprint.replace(/:/g, "").slice(0, 16).toLowerCase()}`
  await prisma.$executeRawUnsafe(
    `INSERT INTO moavi_tls_cas (id, name, pem, fingerprint, subject, not_after, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (fingerprint) DO UPDATE SET name = EXCLUDED.name`,
    id, name.slice(0, 120), info.pem, info.fingerprint, info.subject, new Date(info.notAfter), by,
  )
  invalidateTlsCache()
  await auditSafe({ action: "tls_ca_add", category: "security", userEmail: by, resourceType: "tls_ca", resourceId: id, resourceName: name, status: "success", details: { fingerprint: info.fingerprint, subject: info.subject, notAfter: info.notAfter } })
  return { id, name, fingerprint: info.fingerprint, subject: info.subject, notAfter: new Date(info.notAfter), createdBy: by, createdAt: new Date() }
}

export async function removeCa(id: string, by: string): Promise<void> {
  await ensureTlsTables()
  const rows = await prisma.$queryRawUnsafe<any[]>(`DELETE FROM moavi_tls_cas WHERE id = $1 RETURNING name, fingerprint`, id)
  invalidateTlsCache()
  if (rows.length) {
    await auditSafe({ action: "tls_ca_remove", category: "security", userEmail: by, resourceType: "tls_ca", resourceId: id, resourceName: rows[0].name, status: "success", details: { fingerprint: rows[0].fingerprint } })
  }
}

/** '인증서 확인 안 함'을 켠 대상 — 처음 본 인증서로 자동 고정해도 되는 목록에 넣음 (키: 연결 id, "h:<host>:<port>") */
export async function allowAutoPin(key: string): Promise<void> {
  try {
    await ensureTlsTables()
    await prisma.$executeRawUnsafe(`INSERT INTO moavi_tls_autopin (connection_id) VALUES ($1) ON CONFLICT DO NOTHING`, key)
    invalidateTlsCache()
  } catch { /* 기록 실패로 저장을 막지 않음 */ }
}

// ─────────────────────────────── 평문 경고 ───────────────────────────────

export type PlainKind = "ldap" | "syslog" | "smtp" | "webhook" | "ai" | "connection"
const plainSeen = new Map<string, number>()

/**
 * 암호화하지 않고 보냄 — 동작은 그대로, 알림 종에 경고 (같은 대상은 10분에 한 번만 기록)
 *  target 은 화면에 보일 주소(host:port 또는 URL 의 host), label 은 이름
 */
export async function notePlaintext(kind: PlainKind, target: string, label?: string | null): Promise<void> {
  const k = `${kind}|${target}`
  if (Date.now() - (plainSeen.get(k) ?? 0) < 10 * 60_000) return
  plainSeen.set(k, Date.now())
  try {
    await ensureTlsTables()
    await prisma.$executeRawUnsafe(
      `INSERT INTO moavi_tls_plain (kind, target, label) VALUES ($1, $2, $3)
       ON CONFLICT (kind, target) DO UPDATE SET last_seen_at = now(), label = COALESCE(EXCLUDED.label, moavi_tls_plain.label)`,
      kind, target, label ?? null,
    )
  } catch { /* 경고 기록 실패로 기능을 멈추지 않음 */ }
}

/** 같은 대상이 암호화로 바뀌면 경고를 지움 */
export async function clearPlaintext(kind: PlainKind, target: string): Promise<void> {
  const k = `${kind}|${target}`
  if (plainSeen.get(k) === -1) return
  plainSeen.set(k, -1)
  try {
    await ensureTlsTables()
    await prisma.$executeRawUnsafe(`DELETE FROM moavi_tls_plain WHERE kind = $1 AND target = $2`, kind, target)
  } catch { /* 무시 */ }
}

const PLAIN_NAME: Record<string, [string, string]> = {
  ldap: ["LDAP", "LDAP"], syslog: ["syslog 전달", "syslog forwarding"], smtp: ["메일(SMTP)", "Mail (SMTP)"],
  webhook: ["알림 채널", "Notification channel"], ai: ["AI", "AI"], connection: ["연결", "Connection"],
}

// ─────────────────────────────── 상단 알림 ───────────────────────────────

/** 상단 알림(종)에 보일 것 — 승인 대기(거부된 인증서), 만료(다시 확인 필요), 확인 필요(자동 고정) */
export async function tlsTrustAlerts(en = false): Promise<any[]> {
  const pins = await listPins()
  const out: any[] = []
  // 최근 7일 안에 암호화 없이 보낸 곳
  const plain = await prisma.$queryRawUnsafe<any[]>(
    `SELECT kind, target, label, last_seen_at FROM moavi_tls_plain WHERE last_seen_at > now() - interval '7 days'`,
  ).catch(() => [] as any[])
  for (const r of plain) {
    const what = PLAIN_NAME[r.kind] ?? [r.kind, r.kind]
    const name = r.label ? `${r.label} (${r.target})` : r.target
    out.push({
      bmcId: "tls", metric: `plain:${r.kind}:${r.target}`, severity: "warn",
      message: en ? `[Security] Unencrypted communication — ${what[1]} ${name}: the server does not support encryption, data is sent in plain text`
        : `[보안] 암호화되지 않은 통신 — ${what[0]} ${name}: 상대 서버가 암호화를 지원하지 않아 그대로 보내고 있습니다`,
      source: en ? "Security" : "보안", sourceType: "security", entityType: "security", entityId: name,
      time: new Date(r.last_seen_at).toISOString(),
    })
  }
  for (const p of pins) {
    const name = p.label ? `${p.label} (${p.host}:${p.port})` : `${p.host}:${p.port}`
    if (p.pendingFingerprint) {
      out.push({
        bmcId: "tls", metric: `pending:${hostKey(p.host, p.port)}:${p.pendingFingerprint}`, severity: "crit",
        message: en ? `[Security] Untrusted server certificate — ${name}: connection refused. Review it in Settings > Access & certificates > Server certificates`
          : `[보안] 신뢰할 수 없는 서버 인증서 — ${name}: 연결을 거부했습니다. 설정 > 접속 · 인증서 > 서버 인증서에서 확인하세요`,
        source: en ? "Security" : "보안", sourceType: "security", entityType: "security", entityId: name,
        time: new Date(p.pendingSeenAt ?? Date.now()).toISOString(),
      })
    } else if (expiredUnreviewed(p)) {
      const on = new Date(p.notAfter!).toLocaleDateString(en ? "en-US" : "ko-KR", { timeZone: "Asia/Seoul" })
      out.push({
        bmcId: "tls", metric: `expired:${hostKey(p.host, p.port)}:${p.fingerprint}`, severity: "warn",
        message: en ? `[Security] Server certificate expired on ${on} — ${name}: still connected. Replace it, or confirm it again in Settings > Access & certificates > Server certificates`
          : `[보안] 서버 인증서 만료 (${on}) — ${name}: 연결은 유지하고 있습니다. 인증서를 새로 바꾸거나 설정 > 접속 · 인증서 > 서버 인증서에서 다시 확인하세요`,
        source: en ? "Security" : "보안", sourceType: "security", entityType: "security", entityId: name,
        time: new Date(p.notAfter!).toISOString(),
      })
    } else if (p.fingerprint && !p.confirmedAt) {
      out.push({
        bmcId: "tls", metric: `auto:${hostKey(p.host, p.port)}:${p.fingerprint}`, severity: "warn",
        message: en ? `[Security] Server certificate pinned automatically — ${name}: confirm the fingerprint in Settings > Access & certificates > Server certificates`
          : `[보안] 서버 인증서 자동 고정 — ${name}: 설정 > 접속 · 인증서 > 서버 인증서에서 지문을 확인하세요`,
        source: en ? "Security" : "보안", sourceType: "security", entityType: "security", entityId: name,
        time: new Date(p.firstSeenAt).toISOString(),
      })
    }
  }
  return out
}
