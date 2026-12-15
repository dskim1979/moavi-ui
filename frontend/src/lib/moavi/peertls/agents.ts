// MOAVI 국가용 ③ — 외부 서버 HTTPS 연결이 공용 확인(trust.ts)을 거치게 하는 연결 객체
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/peertls/ 로 복사합니다. 수정은 moavi/overlay 에서.
//
//  예전 코드의 "rejectUnauthorized: false" 연결 객체 자리에 그대로 넣음 — 인증서 확인을 끄는 연결 객체는 더 이상 없음
//   · undici Agent: trustAgent()            (fetch/request 의 dispatcher)
//   · node:https Agent: trustHttpsAgent()    (https.request)
//  확인을 마치기 전에는 요청 바이트를 한 바이트도 보내지 않음 (연결 콜백이 확인 뒤에 불림)

import https from "node:https"
import tls from "node:tls"

import { Agent } from "undici"

import { tlsOptionsFor, trustedConnector, verifyPeer, type TrustTarget } from "./trust"

type AgentOpts = { connectionId?: string | null; label?: string | null; timeout?: number; bodyTimeout?: number; headersTimeout?: number }

const undiciAgents = new Map<string, Agent>()

/** 공용 확인 Agent 표시 — 시험과 점검에서 "검증 끄기 Agent 가 아님"을 확인할 때 */
const TRUST_MARK = Symbol.for("moavi.peertls.agent")
export function trustInfo(agent: unknown): { connectionId: string | null; timeout?: number } | null {
  return (agent as any)?.[TRUST_MARK] ?? null
}

/**
 * 공용 확인을 거치는 undici Agent — 연결(connectionId)별로 하나씩 재사용
 *  host·port 는 실제로 붙는 주소에서 읽으므로(장애 조치로 다른 노드에 붙어도) 한 Agent 로 여러 주소에 쓸 수 있음
 */
export function trustAgent(opts: AgentOpts = {}): Agent {
  const key = `${opts.connectionId ?? ""}|${opts.timeout ?? ""}|${opts.bodyTimeout ?? ""}|${opts.headersTimeout ?? ""}`
  let a = undiciAgents.get(key)
  if (!a) {
    const target: TrustTarget = { host: "", port: 443, connectionId: opts.connectionId ?? null, label: opts.label ?? null }
    a = new Agent({
      connect: trustedConnector(target, { timeout: opts.timeout }) as any,
      allowH2: false,
      ...(opts.bodyTimeout !== undefined ? { bodyTimeout: opts.bodyTimeout } : {}),
      ...(opts.headersTimeout !== undefined ? { headersTimeout: opts.headersTimeout } : {}),
    })
    ;(a as any)[TRUST_MARK] = { connectionId: opts.connectionId ?? null, timeout: opts.timeout }
    undiciAgents.set(key, a)
  }
  return a
}

/** node:https 용 — createConnection 이 확인을 마친 뒤 소켓을 넘김 */
class TrustHttpsAgent extends https.Agent {
  constructor(private readonly base: AgentOpts) {
    super({ keepAlive: true })
  }
  createConnection(options: any, oncreate?: (err: Error | null, s?: tls.TLSSocket) => void): any {
    const host = String(options.host || options.hostname).replace(/^\[|\]$/g, "")
    const port = Number(options.port) || 443
    const target: TrustTarget = { host, port, connectionId: this.base.connectionId ?? null, label: this.base.label ?? null }
    const cb = oncreate ?? (() => {})
    tlsOptionsFor(target).then((o) => {
      const s = tls.connect({ ...o, ...(options.servername ? { servername: options.servername } : {}) })
      let done = false
      const finish = (e: Error | null) => { if (done) return; done = true; if (e) { s.destroy(); cb(e) } else cb(null, s) }
      s.once("secureConnect", () => verifyPeer(s, target).then(() => finish(null), finish))
      s.once("error", finish)
    }, (e) => cb(e))
    return undefined // 콜백으로 넘김 (확인 전에 요청을 쓰지 않게)
  }
}

const httpsAgents = new Map<string, TrustHttpsAgent>()

export function trustHttpsAgent(opts: AgentOpts = {}): https.Agent {
  const key = opts.connectionId ?? ""
  let a = httpsAgents.get(key)
  if (!a) {
    a = new TrustHttpsAgent(opts)
    httpsAgents.set(key, a)
  }
  return a
}
