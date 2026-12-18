// MOAVI 쿠버네티스 — 이미지 저장소 로그인: 시크릿 형식, 기본 서비스 계정 붙이기·떼기, 비밀번호를 읽지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ calls: [] as { path: string; o: any }[], sa: { metadata: { resourceVersion: "3" }, imagePullSecrets: [{ name: "other" }] } as any }))
vi.mock("./client", () => {
  class KubeError extends Error { constructor(m: string, public status: number) { super(m) } }
  return {
    KubeError,
    kube: async (_k: any, path: string, o: any = {}) => { h.calls.push({ path, o }); return path.endsWith("/serviceaccounts/default") && !o.method ? h.sa : {} },
    kubeList: async (_k: any, path: string, _m: number, o: any = {}) => {
      h.calls.push({ path, o })
      if (path.includes("/secrets")) return { items: [{ metadata: { name: "moavi-registry-harbor", namespace: "web", labels: { "moavi.io/registry": "harbor" }, annotations: { "moavi.io/registry-server": "harbor.corp", "moavi.io/registry-user": "robot$ci" } } }] }
      return { items: [{ metadata: { name: "default", namespace: "web" }, imagePullSecrets: [{ name: "moavi-registry-harbor" }] }] }
    },
  }
})

import { applyRegistry, dockerConfig, registryInput, registryView, removeRegistry } from "./registry"

const k = { id: "c", target: {} } as any

describe("registry logins", () => {
  it("writes the docker login format", () => {
    const j = JSON.parse(Buffer.from(dockerConfig({ server: "harbor.corp", user: "robot$ci", password: "pw" }), "base64").toString())
    expect(j.auths["harbor.corp"]).toEqual({ username: "robot$ci", password: "pw", auth: Buffer.from("robot$ci:pw").toString("base64") })
  })
  it("refuses addresses with a scheme or spaces", () => {
    const ok = { name: "harbor", user: "u", password: "p", namespaces: ["web"], attach: true }
    expect(registryInput.safeParse({ ...ok, server: "harbor.corp:8443/lib" }).success).toBe(true)
    expect(registryInput.safeParse({ ...ok, server: "https://harbor.corp" }).success).toBe(false)
    expect(registryInput.safeParse({ ...ok, server: "harbor.corp", user: "a b" }).success).toBe(false)
  })
  it("applies the secret and attaches it once, keeping the other pull secrets", async () => {
    h.calls = []
    await applyRegistry(k, { name: "harbor", server: "harbor.corp", user: "u", password: "p", namespaces: ["web"], attach: true })
    expect(h.calls[0].path).toBe("/api/v1/namespaces/web/secrets/moavi-registry-harbor?fieldManager=moavi&force=true")
    expect(h.calls[0].o.body.type).toBe("kubernetes.io/dockerconfigjson")
    expect(h.calls[2].o.body).toEqual({ metadata: { resourceVersion: "3" }, imagePullSecrets: [{ name: "other" }, { name: "moavi-registry-harbor" }] })
  })
  it("removes from where it is and detaches", async () => {
    h.calls = []
    h.sa = { metadata: { resourceVersion: "4" }, imagePullSecrets: [{ name: "other" }, { name: "moavi-registry-harbor" }] }
    await removeRegistry(k, { name: "harbor" })
    expect(h.calls.map(c => `${c.o.method ?? "GET"} ${c.path.split("?")[0]}`)).toEqual(["GET /api/v1/secrets", "GET /api/v1/namespaces/web/serviceaccounts/default", "PATCH /api/v1/namespaces/web/serviceaccounts/default", "DELETE /api/v1/namespaces/web/secrets/moavi-registry-harbor"])
    expect(h.calls[2].o.body.imagePullSecrets).toEqual([{ name: "other" }])
  })
  it("lists only metadata, never the secret values", async () => {
    h.calls = []
    expect(await registryView(k)).toEqual({ registries: [{ name: "harbor", server: "harbor.corp", user: "robot$ci", namespaces: [{ ns: "web", attached: true, updated: "" }] }] })
    expect(h.calls.find(c => c.path.includes("/secrets"))!.o.accept).toContain("PartialObjectMetadataList")
  })
})
