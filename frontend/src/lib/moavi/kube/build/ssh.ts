// MOAVI 쿠버네티스 만들기 — 방금 만든 노드 VM 에 접속해 스크립트를 실행
//  · 이 클러스터만 쓰는 키로 로그인 (암호 없음). 비밀값은 명령줄이 아니라 표준 입력으로 보냄
//  · VM 의 호스트 키는 처음 접속할 때 기억하고, 그 뒤로 다르면 접속하지 않음.
//    처음 한 번은 비교할 값이 없음: 만들기 전에 그 주소가 비어 있는지 확인하는 것으로 대신함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import net from "node:net"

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
