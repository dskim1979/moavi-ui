// MOAVI 메일 보내기 — 설정 > 알림(백엔드 orchestrator)에 저장된 SMTP 설정으로 MOAVI 가 직접 보냄
//  쓰는 곳: 하드웨어(BMC) 감시 알림 메일 (lib/moavi/bmc/monitor.ts)
//  · 백엔드의 알림 메일은 백엔드 자체 알림만 보내므로, MOAVI 기능의 알림은 같은 SMTP·받는 사람으로 여기서 보냄
//  · 백엔드가 SMTP 비밀번호를 가려서 주면(****) passwordOverride(화면에서 따로 입력, 암호화 저장)를 씀
//  · 의존 패키지 없이 Node net/tls 로 SMTP(EHLO·STARTTLS·AUTH PLAIN/LOGIN·DATA)만 구현 — HTML+텍스트 본문(UTF-8, base64)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/mail/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from "crypto"
import net from "net"
import tls from "tls"

import { bi } from "@/lib/moavi/i18n"

const TIMEOUT_MS = 30_000

export type SmtpConfig = {
  host: string
  port: number
  user: string
  password: string
  from: string
  fromName: string
  useTLS: boolean // 465 같은 처음부터 TLS
  useSTARTTLS: boolean
  skipVerify: boolean
}

export type MailSettings = {
  available: boolean // 백엔드(orchestrator)에서 설정을 읽었는지
  enabled: boolean // 설정 > 알림 의 메일 알림 켜짐
  alertsEnabled: boolean // 설정 > 알림 의 '알림' 분류 켜짐
  recipients: string[]
  smtp: SmtpConfig | null
  passwordHidden: boolean // 백엔드가 비밀번호를 가려서 줌
  error?: string
}

const MASKED = /^(\*{3,}|•{3,}|x{6,})$/i

function splitRecipients(list: any): string[] {
  return (Array.isArray(list) ? list : [list]).flatMap(x => String(x ?? "").split(/[,;\r\n]+/)).map(x => x.trim()).filter(Boolean)
}

/** 설정 > 알림 의 SMTP·받는 사람 (백엔드에서 읽음) */
export async function readMailSettings(passwordOverride?: string | null): Promise<MailSettings> {
  if (!process.env.ORCHESTRATOR_URL) {
    return { available: false, enabled: false, alertsEnabled: false, recipients: [], smtp: null, passwordHidden: false, error: "orchestrator" }
  }
  try {
    const { orchestratorFetch } = await import("@/lib/orchestrator")
    const d: any = await orchestratorFetch("/notifications/settings")
    const e = d?.email || {}
    const pw = String(e.smtp_password ?? "")
    const passwordHidden = !!pw && MASKED.test(pw)
    const smtp: SmtpConfig | null = e.smtp_host
      ? {
          host: String(e.smtp_host),
          port: Number(e.smtp_port) || (e.use_tls ? 465 : 587),
          user: String(e.smtp_user || ""),
          password: passwordOverride || (passwordHidden ? "" : pw),
          from: String(e.smtp_from || e.smtp_user || ""),
          fromName: String(e.smtp_from_name || "") === "Prox" + "Center" || !e.smtp_from_name ? "MOAVI" : String(e.smtp_from_name),
          useTLS: !!e.use_tls,
          useSTARTTLS: e.use_starttls !== false,
          skipVerify: !!e.skip_verify,
        }
      : null
    return {
      available: true,
      enabled: !!e.enabled,
      alertsEnabled: d?.enable_alerts !== false,
      recipients: splitRecipients(e.default_recipients),
      smtp,
      passwordHidden,
    }
  } catch (err: any) {
    return { available: false, enabled: false, alertsEnabled: false, recipients: [], smtp: null, passwordHidden: false, error: String(err?.message || err).slice(0, 200) }
  }
}

// ---------- SMTP ----------

class SmtpConn {
  private buf = ""
  private waiters: Array<(r: { code: number; text: string }) => void> = []
  private lines: string[] = []
  private failed: Error | null = null

  constructor(public sock: net.Socket | tls.TLSSocket) {
    this.attach(sock)
  }

  attach(sock: net.Socket | tls.TLSSocket) {
    this.sock = sock
    sock.setTimeout(TIMEOUT_MS)
    sock.on("data", d => this.onData(String(d)))
    sock.on("timeout", () => this.fail(bi("메일 서버 응답 시간 초과", "Mail server timed out")))
    sock.on("error", e => this.fail(e))
  }

  private fail(e: Error) {
    this.failed = e
    this.sock.destroy()
    const w = this.waiters.splice(0)
    w.forEach(fn => fn({ code: 0, text: "" }))
  }

  private onData(chunk: string) {
    this.buf += chunk
    let i
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, "")
      this.buf = this.buf.slice(i + 1)
      this.lines.push(line)
      // 여러 줄 응답은 '250-…' 로 이어지고 '250 …' 로 끝남
      if (/^\d{3}(?: |$)/.test(line)) {
        const text = this.lines.join("\n")
        this.lines = []
        this.waiters.shift()?.({ code: Number(line.slice(0, 3)), text })
      }
    }
  }

  read(): Promise<{ code: number; text: string }> {
    if (this.failed) return Promise.reject(this.failed)
    return new Promise((resolve, reject) => {
      this.waiters.push(r => (this.failed ? reject(this.failed) : resolve(r)))
    })
  }

  async cmd(line: string | null, expect: number[], what = line?.split(" ")[0] || "connect") {
    if (line !== null) this.sock.write(line + "\r\n")
    const r = await this.read()
    if (!expect.includes(r.code)) {
      const msg = r.text.replace(/\s+/g, " ").slice(0, 200)
      throw bi(`메일 서버가 거부했습니다 (${what}): ${msg}`, `The mail server refused (${what}): ${msg}`)
    }
    return r
  }
}

// 국가용 ③ — 설정은 그대로, 안에서만 강화:
//  · 메일 서버 인증서는 공용 확인(공인·등록 CA 또는 고정 지문). '인증서 확인 안 함'이면 처음 본 인증서로 자동 고정 + 확인 필요 알림
//  · 서버가 STARTTLS 를 지원하면 늘 암호화로 올림. 지원하지 않으면 지금처럼 보내고 알림 종에 경고
const smtpTarget = (c: SmtpConfig) => ({ host: c.host, port: c.port, label: "SMTP", autoPin: c.skipVerify || (!c.useTLS && !c.useSTARTTLS) })

function connect(c: SmtpConfig): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const onErr = (e: any) => reject(bi(`메일 서버에 연결하지 못했습니다: ${e?.message || e}`, `Could not connect to the mail server: ${e?.message || e}`))
    if (c.useTLS) {
      let late = false
      const timer = setTimeout(() => { late = true; onErr(new Error("timeout")) }, TIMEOUT_MS)
      import("@/lib/moavi/peertls/trust").then(({ connectVerified }) => connectVerified(smtpTarget(c)))
        .then((s) => {
          clearTimeout(timer)
          if (late) { s.destroy(); return }
          s.setTimeout(TIMEOUT_MS, () => { s.destroy(); onErr(new Error("timeout")) })
          resolve(s)
        }, (e) => { clearTimeout(timer); onErr(e) })
      return
    }
    const s: net.Socket = net.connect({ host: c.host, port: c.port }, () => resolve(s))
    s.once("error", onErr)
    s.setTimeout(TIMEOUT_MS, () => { s.destroy(); onErr(new Error("timeout")) })
  })
}

async function upgrade(sock: net.Socket, c: SmtpConfig): Promise<tls.TLSSocket> {
  sock.removeAllListeners("data")
  sock.removeAllListeners("timeout")
  sock.removeAllListeners("error")
  const { tlsOptionsFor, verifyPeer } = await import("@/lib/moavi/peertls/trust")
  const opts = { ...(await tlsOptionsFor(smtpTarget(c))), socket: sock, rejectUnauthorized: false }
  delete (opts as any).host
  delete (opts as any).port
  const t = await new Promise<tls.TLSSocket>((resolve, reject) => {
    const t: tls.TLSSocket = tls.connect(opts, () => resolve(t))
    t.once("error", e => reject(bi(`메일 서버 TLS 연결 실패: ${e.message}`, `Mail server TLS failed: ${e.message}`)))
  })
  try {
    await verifyPeer(t, smtpTarget(c)) // 확인 전에는 AUTH·본문을 보내지 않음
  } catch (e: any) {
    t.destroy()
    throw bi(`메일 서버 인증서를 신뢰할 수 없습니다 — 설정 > 접속 · 인증서 > 서버 인증서에서 확인하세요 (${e?.message ?? e})`,
      `The mail server certificate is not trusted — review it in Settings > Access & certificates > Server certificates (${e?.message ?? e})`)
  }
  return t
}

const clean = (s: string) => String(s).replace(/[\r\n]+/g, " ").trim()
const b64 = (s: string) => Buffer.from(s, "utf-8").toString("base64")
const wrap = (s: string) => s.replace(/.{1,76}/g, "$&\r\n")
const encWord = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`)

function buildMessage(c: SmtpConfig, to: string[], subject: string, html: string, text: string) {
  const boundary = `moavi-${crypto.randomUUID()}`
  const domain = (c.from.split("@")[1] || "moavi.local").replace(/[^A-Za-z0-9.-]/g, "")
  return [
    `From: ${encWord(clean(c.fromName))} <${clean(c.from)}>`,
    `To: ${to.map(clean).join(", ")}`,
    `Subject: ${encWord(clean(subject))}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(b64(text)),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(b64(html)),
    `--${boundary}--`,
    "",
  ].join("\r\n")
}

/** 메일 한 통 보내기 */
export async function sendMail(c: SmtpConfig | null | undefined, to: string[], subject: string, html: string, text: string): Promise<void> {
  // 설정 > 알림 에 SMTP 서버가 비어 있으면 readMailSettings 가 smtp: null 을 줌 → 여기서 안내로 (null.host 오류 막음)
  if (!c?.host) throw bi("SMTP 서버가 설정되지 않았습니다 (설정 > 알림)", "No SMTP server is configured (Settings > Notifications)")
  if (!c.from) throw bi("보내는 사람 주소가 없습니다 (설정 > 알림)", "No sender address (Settings > Notifications)")
  if (!to.length) throw bi("받는 사람이 없습니다", "No recipients")
  if (c.user && !c.password) {
    throw bi("SMTP 비밀번호를 읽지 못했습니다 — 하드웨어(BMC) > 알림 메일에서 SMTP 비밀번호를 입력하세요",
      "Could not read the SMTP password — enter it under Hardware (BMC) > Alert mail")
  }

  const conn = new SmtpConn(await connect(c))
  const host = clean(process.env.HOSTNAME || "moavi").replace(/[^A-Za-z0-9.-]/g, "") || "moavi"
  try {
    await conn.cmd(null, [220])
    let ehlo = await conn.cmd(`EHLO ${host}`, [250])
    const { notePlaintext, clearPlaintext } = await import("@/lib/moavi/peertls/trust")
    if (!c.useTLS && /STARTTLS/i.test(ehlo.text)) {
      await conn.cmd("STARTTLS", [220])
      conn.attach(await upgrade(conn.sock as net.Socket, c))
      ehlo = await conn.cmd(`EHLO ${host}`, [250])
    }
    if (!(conn.sock instanceof tls.TLSSocket)) await (await import("@/lib/moavi/national/mode")).refusePlaintext(`SMTP ${c.host}:${c.port}`) // 국가용 모드: 비밀번호·본문을 보내기 전에
    if (!c.useTLS && !(conn.sock instanceof tls.TLSSocket)) void notePlaintext("smtp", `${c.host}:${c.port}`, null)
    else void clearPlaintext("smtp", `${c.host}:${c.port}`)
    if (c.user) {
      const auth = /AUTH[ =]([^\n]*)/i.exec(ehlo.text)?.[1] || ""
      if (/PLAIN/i.test(auth) || !/LOGIN/i.test(auth)) {
        await conn.cmd(`AUTH PLAIN ${Buffer.from(`\0${c.user}\0${c.password}`, "utf-8").toString("base64")}`, [235], "AUTH")
      } else {
        await conn.cmd("AUTH LOGIN", [334], "AUTH")
        await conn.cmd(b64(c.user), [334], "AUTH")
        await conn.cmd(b64(c.password), [235], "AUTH")
      }
    }
    await conn.cmd(`MAIL FROM:<${clean(c.from)}>`, [250], "MAIL FROM")
    for (const r of to) await conn.cmd(`RCPT TO:<${clean(r)}>`, [250, 251], "RCPT TO")
    await conn.cmd("DATA", [354])
    const body = buildMessage(c, to, subject, html, text).replace(/^\./gm, "..")
    await conn.cmd(`${body}\r\n.`, [250], "DATA")
    await conn.cmd("QUIT", [221]).catch(() => {})
  } finally {
    conn.sock.destroy()
  }
}
