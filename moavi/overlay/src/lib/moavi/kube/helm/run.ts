// MOAVI 쿠버네티스 앱 설치 — 이미지에 든 공식 helm 을 실행
//  접속 정보와 설정값은 명령줄이 아니라 이 실행만 쓰는 폴더(0700)의 파일로 넘기고 끝나면 지움
//  서버의 환경 변수(암호·키가 들어 있음)는 helm 에 물려주지 않음. 플러그인·저장소 설정도 없음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { spawn } from "node:child_process"
import dns from "node:dns/promises"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"

import { assertServerAllowed, blockedAddress, type Kube } from "../client"
import type { KubeTarget } from "../kubeconfig"
import { HelmError } from "./source"

const BIN = () => process.env.MOAVI_HELM_BIN || "/usr/local/bin/helm"
const MAX_OUT = 64 * 1024 * 1024
const MAX_RUNS = 4
let running = 0

export function kubeconfigOf(t: KubeTarget): string {
  const b64 = (s?: string) => (s ? Buffer.from(s).toString("base64") : undefined)

  return JSON.stringify({
    apiVersion: "v1", kind: "Config", "current-context": "c", contexts: [{ name: "c", context: { cluster: "c", user: "c" } }],
    clusters: [{ name: "c", cluster: { server: t.server, "certificate-authority-data": b64(t.ca), "tls-server-name": t.tlsServerName } }],
    users: [{ name: "c", user: { token: t.auth.token, "client-certificate-data": b64(t.auth.cert), "client-key-data": b64(t.auth.key), username: t.auth.username, password: t.auth.password } }],
  })
}

/** 'Error: ' 뒤의 말만. 파일 경로는 화면에 쓸모가 없으므로 뺌 */
export function helmSays(stderr: string, dir = ""): string {
  const t = stderr.split("\n").filter(l => !/^(level=|WARNING|\d{4}\/\d\d\/\d\d |I\d{4} |W\d{4} )/.test(l)).join("\n")
  const at = t.indexOf("Error: ")

  return (at < 0 ? t : t.slice(at + 7)).replaceAll(dir ? `${dir}/` : "\0", "").trim().slice(0, 2000)
}

const KNOWN: [RegExp, string][] = [
  [/another operation .* is in progress/, "busy"], [/cannot reuse a name|cannot re-use a name/, "exists"], [/release: not found|has no deployed releases/, "noRelease"],
  [/exists and cannot be imported|invalid ownership metadata/, "owned"], [/values don't meet the specifications/, "schema"], [/(parse|unmarshal).*values|error converting YAML/, "values"],
  [/requires kubeVersion/, "kubeVersion"], [/missing in charts\/ directory|missing dependencies/, "dependencies"], [/forbidden/i, "forbidden"], [/no matches for kind/, "noKind"],
]

export interface HelmFiles { values?: string; chart?: Buffer }
/** args 안의 '{chart}' '{values}' 는 파일 경로로 바뀜 */
export async function helm(k: Kube | null, args: string[], files: HelmFiles = {}, timeoutMs = 120_000): Promise<string> {
  if (running >= MAX_RUNS) throw new HelmError("crowded")
  running++
  let dir = ""
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), "moavi-helm-"))
    const at = (f: string) => path.join(dir, f)
    if (k) {
      assertServerAllowed(k.target.server)
      const host = new URL(k.target.server).hostname.replace(/^\[|\]$/g, "")
      if (!net.isIP(host) && (await dns.lookup(host, { all: true }).catch(() => [])).some(a => blockedAddress(a.address))) throw new HelmError("blocked")
      await writeFile(at("kubeconfig"), kubeconfigOf(k.target), { mode: 0o600 })
    }
    if (files.chart) await writeFile(at("chart.tgz"), files.chart, { mode: 0o600 })
    if (files.values !== undefined) await writeFile(at("values.yaml"), files.values, { mode: 0o600 })
    const argv = args.map(a => (a === "{chart}" ? at("chart.tgz") : a === "{values}" ? at("values.yaml") : a))

    return await new Promise<string>((resolve, reject) => {
      const p = spawn(BIN(), argv, {
        cwd: dir, stdio: ["ignore", "pipe", "pipe"],
        env: { PATH: "/usr/bin:/bin", HOME: dir, HELM_CACHE_HOME: at("cache"), HELM_CONFIG_HOME: at("config"), HELM_DATA_HOME: at("data"), HELM_PLUGINS: at("plugins"), KUBECONFIG: k ? at("kubeconfig") : "/dev/null", NO_COLOR: "1", NODE_ENV: "production" },
      })
      const out: Buffer[] = []
      let [size, err, late] = [0, "", false]
      const timer = setTimeout(() => { late = true; p.kill("SIGTERM"); setTimeout(() => p.kill("SIGKILL"), 10_000).unref() }, timeoutMs)
      p.stdout.on("data", (c: Buffer) => { size += c.length; if (size > MAX_OUT) p.kill("SIGKILL"); else out.push(c) })
      p.stderr.on("data", (c: Buffer) => { err = (err + c).slice(-64 * 1024) })
      p.on("error", (e: NodeJS.ErrnoException) => { clearTimeout(timer); reject(new HelmError(e.code === "ENOENT" ? "notInstalled" : "failed", e.code ?? e.message)) })
      p.on("close", code => {
        clearTimeout(timer)
        if (code === 0) return resolve(Buffer.concat(out).toString("utf8"))
        if (size > MAX_OUT) return reject(new HelmError("tooLarge"))
        const text = helmSays(err, dir)
        reject(new HelmError(late ? "timeout" : KNOWN.find(([re]) => re.test(text))?.[1] ?? "failed", text))
      })
    })
  } finally {
    running--
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
