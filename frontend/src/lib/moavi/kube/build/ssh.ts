// MOAVI 쿠버네티스 만들기 — 방금 만든 노드 VM 에 접속해 스크립트를 실행
//  · 이 클러스터만 쓰는 키로 로그인 (암호 없음). 비밀값은 명령줄이 아니라 표준 입력으로 보냄
//  · VM 의 호스트 키는 처음 접속할 때 기억하고, 그 뒤로 다르면 접속하지 않음.
//    처음 한 번은 비교할 값이 없음: 만들기 전에 그 주소가 비어 있는지 확인하는 것으로 대신함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createReadStream } from "node:fs"
import net from "node:net"
import { PassThrough, type Readable } from "node:stream"

import { Client } from "ssh2"

import { hostKeyFingerprint } from "@/lib/ssh/host-key-store"

export const NODE_USER = "moavi"
export interface SshResult { code: number; out: string; err: string; hostKey: string }
export class SshError extends Error {
  constructor(public code: "connect" | "hostKey" | "timeout", message: string) { super(message) }
}
const MAX = 256 * 1024

export function runScript(o: { host: string; key: string; hostKey?: string; timeoutMs: number; port?: number; command?: string }, script: string): Promise<SshResult> {
  return new Promise((resolve, reject) => {
    const c = new Client()
    let hostKey = ""
    let refused = false
    let done = false
    const end = (fn: () => void) => { if (done) return; done = true; clearTimeout(timer); c.end(); fn() }
    const timer = setTimeout(() => { end(() => reject(new SshError("timeout", "No answer in time"))); c.destroy() }, o.timeoutMs)
    c.on("error", e => end(() => reject(refused ? new SshError("hostKey", "The SSH host key of this node changed") : new SshError("connect", e.message))))
    c.on("close", () => end(() => reject(new SshError("connect", "The connection was closed"))))
    c.on("ready", () => {
      c.exec(o.command ?? "sudo -n bash -s", (e, s) => {
        if (e) return end(() => reject(new SshError("connect", e.message)))
        let [out, err] = ["", ""]
        let code = -1
        s.on("data", (d: Buffer) => { out = (out + d).slice(-MAX) })
        s.stderr.on("data", (d: Buffer) => { err = (err + d).slice(-MAX) })
        s.on("exit", (n: number | null) => { code = n ?? -1 })
        s.on("close", () => end(() => resolve({ code, out, err, hostKey })))
        // 스크립트가 다 읽기 전에 끝나면 쓰기 오류가 남: 결과는 exit 코드로 앎
        s.on("error", () => undefined)
        // 함수로 감쌈: 다 받은 뒤에 시작하고(중간에 끊기면 아무것도 안 함), 안에서 도는 프로그램이 남은 스크립트를 입력으로 읽어 버리지 않게
        s.end(`main() {\n${script}\n}\nmain </dev/null\n`)
      })
    })
    c.connect({
      host: o.host, port: o.port ?? 22, username: NODE_USER, privateKey: o.key, readyTimeout: 15_000, keepaliveInterval: 15_000, keepaliveCountMax: 8,
      hostVerifier: (k: Buffer) => {
        hostKey = hostKeyFingerprint(k)
        refused = !!o.hostKey && o.hostKey !== hostKey

        return !refused
      },
    })
  })
}

export interface NodeLogin { host: string; key: string; hostKey?: string; port?: number }
/** 이미 한 번 접속해 호스트 키를 아는 노드에만 */
function open(o: NodeLogin): Promise<Client> {
  if (!o.hostKey) return Promise.reject(new SshError("hostKey", "The host key of this node is not known yet"))

  return new Promise((resolve, reject) => {
    const c = new Client()
    let refused = false
    c.on("error", e => reject(refused ? new SshError("hostKey", "The SSH host key of this node changed") : new SshError("connect", e.message)))
    c.on("close", () => reject(new SshError("connect", "The connection was closed")))
    c.on("ready", () => resolve(c))
    c.connect({ host: o.host, port: o.port ?? 22, username: NODE_USER, privateKey: o.key, readyTimeout: 15_000, keepaliveInterval: 15_000, keepaliveCountMax: 8, hostVerifier: (k: Buffer) => !(refused = hostKeyFingerprint(k) !== o.hostKey) })
  })
}
/** 셸에 그대로 들어가므로 정해 둔 글자만 */
const safePath = (p: string) => { if (!/^\/[A-Za-z0-9._/-]+$/.test(p) || p.includes("..")) throw new SshError("connect", "path"); return p }

/** 이 서버의 파일을 노드로. 다 받은 뒤 해시가 맞을 때만 제 이름을 줌 */
export async function sendFile(o: NodeLogin, from: string, to: string, sha: string, timeoutMs = 30 * 60_000): Promise<void> {
  const path = safePath(to)
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new SshError("connect", "sha")
  const c = await open(o)
  try {
    await new Promise<void>((resolve, reject) => {
      const bad = (e: Error) => { clearTimeout(timer); reject(e) }
      const timer = setTimeout(() => bad(new SshError("timeout", "No answer in time")), timeoutMs)
      c.on("close", () => bad(new SshError("connect", "The connection was closed")))
      c.exec(`sudo -n sh -c 'umask 077; cat > ${path}.part && echo "${sha}  ${path}.part" | sha256sum -c - >/dev/null && mv -f ${path}.part ${path}'`, (e, s) => {
        if (e) return bad(e)
        let err = ""
        let code = -1
        const file = createReadStream(from)
        s.stderr.on("data", (d: Buffer) => { err = (err + d).slice(-2000) })
        s.on("data", () => undefined)
        s.on("error", () => undefined)
        s.on("exit", (n: number | null) => { code = n ?? -1 })
        s.on("close", () => { file.destroy(); if (code === 0) { clearTimeout(timer); resolve() } else bad(new SshError("connect", err || `exit ${code}`)) })
        file.on("error", x => { s.close(); bad(x) })
        file.pipe(s)
      })
    })
  } finally { c.end() }
}

/** 노드의 파일을 그대로 흘려 보냄 (큰 파일을 이 서버에 쌓지 않게) */
export async function openFile(o: NodeLogin, from: string): Promise<Readable> {
  const path = safePath(from)
  const c = await open(o)

  return new Promise((resolve, reject) => {
    c.exec(`sudo -n cat ${path}`, (e, s) => {
      if (e) { c.end(); return reject(e) }
      s.stderr.resume()
      // 중간에 실패하면 짧은 파일이 온전한 것처럼 저장되지 않게, 끝난 코드를 보고 나서 닫거나 끊음
      const out = new PassThrough()
      let code = -1
      s.pipe(out, { end: false })
      s.on("exit", (n: number | null) => { code = n ?? -1 })
      s.on("close", () => { c.end(); if (code === 0) out.end(); else { const bad = new SshError("connect", "The file could not be read"); reject(bad); out.destroy(bad) } })
      // 받는 쪽이 아직 붙지 않았을 때의 오류로 서버가 죽지 않게
      out.on("error", () => undefined)
      out.on("close", () => c.end())
      // 첫 자료가 온 뒤에 넘김: 파일이 없으면 위에서 바로 실패
      out.once("readable", () => resolve(out))
    })
  })
}

/** 이 주소에서 벌써 무언가 답하는지. 답이 없다고 비어 있다고 장담할 수는 없음 (방화벽) */
export async function answers(host: string, ports = [22, 80, 443, 3389, 6443], timeoutMs = 1500): Promise<boolean> {
  const one = (port: number) => new Promise<boolean>(resolve => {
    const s = net.connect({ host, port })
    const end = (v: boolean) => { s.destroy(); resolve(v) }
    s.setTimeout(timeoutMs, () => end(false))
    s.on("connect", () => end(true))
    s.on("error", (e: NodeJS.ErrnoException) => end(e.code === "ECONNREFUSED"))
  })

  return (await Promise.all(ports.map(one))).some(Boolean)
}
