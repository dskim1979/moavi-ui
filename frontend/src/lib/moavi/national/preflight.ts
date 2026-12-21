// MOAVI 국가용 모드 — 켜기 전에 막힐 것을 보여 줌 (설정 > 보안 정책)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/national/ 로 복사합니다. 수정은 moavi/overlay 에서.
//  level: "block" 켜는 순간 멈춤 · "check" 확인이 필요함(상대 서버에 따라 다름)

import { prisma } from "@/lib/db/prisma"
import { certExpired, ensureTlsTables, listPins } from "@/lib/moavi/peertls/trust"

import { isPlainExternalUrl } from "./mode"

export type NationalFinding = { kind: string; level: "block" | "check"; name: string; ko: string; en: string }

const setting = async (key: string): Promise<any> =>
  (await prisma.setting.findUnique({ where: { key_tenantId: { key, tenantId: "default" } } }))?.value ?? null

export async function nationalPreflight(): Promise<NationalFinding[]> {
  const out: NationalFinding[] = []
  const add = (kind: string, level: NationalFinding["level"], name: string, ko: string, en: string) => {
    if (!out.some((f) => f.kind === kind && f.name === name)) out.push({ kind, level, name, ko, en })
  }

  await ensureTlsTables()
  // 최근 7일 안에 실제로 암호화 없이 보낸 곳
  const plain = await prisma.$queryRawUnsafe<any[]>(`SELECT kind, target, label FROM moavi_tls_plain WHERE last_seen_at > now() - interval '7 days'`)
  for (const r of plain) add(r.kind, "block", r.label ? `${r.label} (${r.target})` : r.target, "암호화하지 않고 통신하고 있음", "communicates without encryption")

  const ldap = await prisma.ldapConfig.findUnique({ where: { id: "default" } })
  if (ldap?.enabled && /^ldap:/i.test(ldap.url) && !out.some((f) => f.kind === "ldap")) {
    add("ldap", "check", ldap.url, "서버가 STARTTLS 를 지원해야 로그인할 수 있음", "sign-in needs STARTTLS on the server")
  }
  for (const d of (await setting("syslog_destinations"))?.destinations ?? []) {
    if (d?.enabled === false) continue
    if (d.transport !== "tls") add("syslog", "block", `${d.name} (${d.host}:${d.port})`, "TLS 가 아니라 전달이 멈춤", "not TLS, forwarding stops")
    else if (d.tls?.verify === false) add("syslog", "check", `${d.name} (${d.host}:${d.port})`, "인증서를 확인하도록 바꿔야 함", "certificate verification must be on")
  }
  for (const c of await prisma.connection.findMany({ select: { name: true, baseUrl: true } })) {
    if (isPlainExternalUrl(c.baseUrl)) add("connection", "block", c.name, "http 주소라 연결이 끊김", "http address, the connection stops")
  }
  for (const c of await prisma.oidcConfig.findMany({ where: { enabled: true } })) {
    if ([c.issuerUrl, c.authorizationUrl, c.tokenUrl, c.userinfoUrl].some(isPlainExternalUrl)) add("oidc", "block", c.providerName, "http 주소라 SSO 로그인이 안 됨", "http address, SSO sign-in stops")
  }
  const dns = (await setting("tls_settings"))?.acme?.dns
  if (String(dns?.credentials?.keyAlgorithm || "").toLowerCase() === "hmac-sha1") add("dns", "block", "RFC 2136", "hmac-sha1 을 쓸 수 없음", "hmac-sha1 is not allowed")
  for (const [id, c] of Object.entries<any>((await setting("moavi_logfwd")) ?? {})) {
    if (c?.mode !== "forwarder") continue
    for (const [node, n] of Object.entries<any>(c.nodes ?? {})) {
      if (n?.state === "installed" && Number(n.version || 1) < 3) add("logfwd", "block", `${node} (${id})`, "방화벽 로그 전달기를 다시 설치해야 함", "reinstall the firewall log forwarder")
    }
  }
  if (((await setting("moavi_ups"))?.devices ?? (await setting("moavi_ups")) ?? []).length > 0) {
    add("ups", "block", "UPS (SNMP v2c)", "SNMP v2c 는 암호화되지 않아 조회가 멈춤", "SNMP v2c is not encrypted, polling stops")
  }
  for (const p of await listPins()) {
    if (!p.fingerprint) continue
    const name = p.label ? `${p.label} (${p.host}:${p.port})` : `${p.host}:${p.port}`
    if (certExpired(p.notAfter)) add("cert", "block", name, "서버 인증서가 만료됨 — 새로 바꿔야 함", "the server certificate has expired")
    else if (!p.confirmedAt || p.source !== "admin") add("cert", "block", name, "관리자가 확인하지 않은 인증서 — 설정 > 접속 · 인증서에서 확인", "certificate not confirmed by an administrator")
  }

  return out
}
