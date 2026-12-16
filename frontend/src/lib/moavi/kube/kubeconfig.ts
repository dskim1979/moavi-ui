// MOAVI 쿠버네티스 — 붙여 넣은 kubeconfig 에서 접속 정보만 꺼냄
//  받는 것: 파일 안에 값이 들어 있는 토큰·클라이언트 인증서·아이디/암호
//  받지 않는 것: exec·auth-provider(MOAVI 서버에서 프로그램을 돌려야 함), 파일 경로(서버에 그 파일이 없음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import yaml from "js-yaml"

export interface KubeAuth { token?: string; cert?: string; key?: string; username?: string; password?: string }
export interface KubeTarget { server: string; ca?: string; tlsServerName?: string; auth: KubeAuth }
export interface KubeContext { name: string; cluster: string; user: string; namespace?: string }
export class KubeconfigError extends Error {
  constructor(public code: "yaml" | "empty" | "context" | "server" | "https" | "exec" | "file" | "auth" | "pem" | "insecure") { super(`kubeconfig: ${code}`) }
}

const named = (list: unknown, name: unknown) => (Array.isArray(list) ? list : []).find(x => x?.name === name)
const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined)

function pem(b64: unknown): string | undefined {
  const s = text(b64)
  if (!s) return undefined
  const out = Buffer.from(s, "base64").toString("utf8")
  if (!out.includes("-----BEGIN ")) throw new KubeconfigError("pem")

  return out
}

function load(raw: string): any {
  if (raw.length > 512 * 1024) throw new KubeconfigError("yaml")
  let doc: any
  try {
    doc = yaml.load(raw, { schema: yaml.JSON_SCHEMA })
  } catch {
    // 원래 오류에는 파일 내용(비밀)이 섞여 있을 수 있어 그대로 내보내지 않음
    throw new KubeconfigError("yaml")
  }
  if (!doc || typeof doc !== "object") throw new KubeconfigError("empty")

  return doc
}

export function listContexts(raw: string): { contexts: KubeContext[]; current?: string } {
  const doc = load(raw)
  const contexts = (Array.isArray(doc.contexts) ? doc.contexts : [])
    .filter((c: any) => text(c?.name))
    .map((c: any) => ({ name: c.name, cluster: String(c.context?.cluster ?? ""), user: String(c.context?.user ?? ""), ...(text(c.context?.namespace) ? { namespace: c.context.namespace } : {}) }))
  if (!contexts.length) throw new KubeconfigError("empty")

  return { contexts, current: text(doc["current-context"]) }
}

export function parseKubeconfig(raw: string, contextName?: string): KubeTarget {
  const doc = load(raw)
  const { contexts, current } = listContexts(raw)
  const ctx = contexts.find(c => c.name === (contextName || current)) ?? (contextName || contexts.length > 1 ? undefined : contexts[0])
  if (!ctx) throw new KubeconfigError("context")
  const cluster = named(doc.clusters, ctx.cluster)?.cluster
  const user = named(doc.users, ctx.user)?.user ?? {}
  const server = text(cluster?.server)
  if (!server) throw new KubeconfigError("server")
  let url: URL
  try {
    url = new URL(server)
  } catch {
    throw new KubeconfigError("server")
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new KubeconfigError("https")
  if (user.exec || user["auth-provider"]) throw new KubeconfigError("exec")
  if (cluster["certificate-authority"] || user.tokenFile || user["client-certificate"] || user["client-key"]) throw new KubeconfigError("file")

  // 인증서 확인을 끈 채로는 등록하지 않음 (토큰이 다른 서버로 갈 수 있음)
  if (cluster["insecure-skip-tls-verify"] === true) throw new KubeconfigError("insecure")

  const auth: KubeAuth = {}
  const cert = pem(user["client-certificate-data"])
  const key = pem(user["client-key-data"])
  if (cert && key) Object.assign(auth, { cert, key })
  if (text(user.token)) auth.token = user.token
  else if (text(user.username) && text(user.password)) Object.assign(auth, { username: user.username, password: user.password })
  if (!Object.keys(auth).length) throw new KubeconfigError("auth")

  return {
    server: `${url.origin}${url.pathname.replace(/\/+$/, "")}`,
    ca: pem(cluster["certificate-authority-data"]),
    ...(text(cluster["tls-server-name"]) ? { tlsServerName: cluster["tls-server-name"] } : {}),
    auth,
  }
}
