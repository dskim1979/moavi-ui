// MOAVI 쿠버네티스 — 파드 안에서 명령 하나 실행 (파일 보기·받기·올리기에 씀). 터미널은 ws-proxy 가 같은 규약으로
//  규약: v5/v4.channel.k8s.io — 첫 바이트가 통로 번호 (0 입력, 1 출력, 2 오류, 3 결과, 4 창 크기, 255 닫기)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import WebSocket from "ws"

import { authHeader, assertServerAllowed, guardedLookup, KubeError, type Kube } from "./client"
import { checkName } from "./kinds"

export interface ExecTarget { ns: string; pod: string; container: string }
export const PROTOCOLS = ["v5.channel.k8s.io", "v4.channel.k8s.io"]

export function execPath(t: ExecTarget, command: string[], o: { stdin: boolean; tty: boolean }): string {
  const q = new URLSearchParams({ container: checkName(t.container, "container"), stdin: String(o.stdin), stdout: "true", stderr: String(!o.tty), tty: String(o.tty) })
  for (const c of command) q.append("command", c)

  return `/api/v1/namespaces/${checkName(t.ns, "namespace")}/pods/${checkName(t.pod, "pod")}/exec?${q}`
}

export async function execOnce(k: Kube, t: ExecTarget, command: string[], o: { stdin?: Buffer; maxBytes?: number; timeoutMs?: number } = {}): Promise<{ out: Buffer; err: string }> {
  assertServerAllowed(k.target.server)
  const max = o.maxBytes ?? 1024 * 1024
  const ws = new WebSocket(`${k.target.server.replace(/^http/, "ws")}${execPath(t, command, { stdin: !!o.stdin, tty: false })}`, PROTOCOLS, {
    ca: k.target.ca, cert: k.target.auth.cert, key: k.target.auth.key, rejectUnauthorized: true, servername: k.target.tlsServerName, headers: authHeader(k.target.auth), lookup: guardedLookup, handshakeTimeout: 10_000, maxPayload: 16 * 1024 * 1024,
  } as any)

  return new Promise((resolve, reject) => {
    const out: Buffer[] = []
    let [size, err, settled] = [0, "", false]
    const end = (fn: () => void) => { if (settled) return; settled = true; clearTimeout(timer); ws.close(); fn() }
    const timer = setTimeout(() => end(() => reject(new KubeError("The command took too long", 504))), o.timeoutMs ?? 30_000)
    ws.on("open", () => {
      if (!o.stdin) return
      for (let i = 0; i < o.stdin.length; i += 65_536) ws.send(Buffer.concat([Buffer.from([0]), o.stdin.subarray(i, i + 65_536)]))
      if (ws.protocol === PROTOCOLS[0]) ws.send(Buffer.from([255, 0]))
    })
    ws.on("message", (raw: Buffer) => {
      const [channel, data] = [raw[0], raw.subarray(1)]
      if (channel === 1) {
        size += data.length
        if (size > max) return end(() => reject(new KubeError("The file is too large", 413)))
        out.push(Buffer.from(data))
      } else if (channel === 2) err = (err + data.toString("utf8")).slice(0, 4000)
      else if (channel === 3) {
        const s = JSON.parse(data.toString("utf8") || "{}")
        end(() => (s.status === "Success" ? resolve({ out: Buffer.concat(out), err }) : reject(new KubeError((err || s.message || "The command failed").trim().slice(0, 500), 422, s.reason))))
      }
    })
    ws.on("unexpected-response", (_req, res) => end(() => reject(new KubeError(`The cluster refused the command (${res.statusCode})`, res.statusCode === 401 ? 424 : res.statusCode ?? 502))))
    ws.on("error", e => end(() => reject(new KubeError(`Cannot open the command (${e.message.slice(0, 120)})`, 502))))
    ws.on("close", () => end(() => reject(new KubeError("The connection closed before the command ended", 502))))
  })
}

export function checkFilePath(v: unknown): string {
  if (typeof v !== "string" || !v.startsWith("/") || v.length > 2000 || /[\u0000-\u001f]/.test(v)) throw new KubeError("Give an absolute path", 400)

  return v
}

export interface FileRow { name: string; dir: boolean; link: boolean; size: number; mode: string; modified: string }

/** busybox 와 GNU 어디서나 되는 'ls -la' 를 읽음 (find -printf 는 busybox 에 없음) */
export function parseLs(text: string): FileRow[] {
  return text.split("\n").flatMap(line => {
    const m = /^([-dlcbps][-rwxsStT]{9})[.+@]?\s+\d+\s+\S+\s+\S+\s+(\d+(?:,\s*\d+)?)\s+(\S+\s+\S+\s+\S+)\s(.+)$/.exec(line)
    if (!m) return []
    const name = m[1][0] === "l" ? m[4].split(" -> ")[0] : m[4]

    return name === "." || name === ".." ? [] : [{ name, dir: m[1][0] === "d", link: m[1][0] === "l", size: Number(m[2]) || 0, mode: m[1], modified: m[3] }]
  }).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
}
