// MOAVI 쿠버네티스 — 별도 라이선스: 없으면 모든 길이 막히고 클러스터 정보를 읽지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ license: {} as any, getCluster: vi.fn(), listClusters: vi.fn(async () => []) }))
vi.mock("@/lib/orchestrator/headers", () => ({ orchestratorServiceHeaders: () => ({}) }))
vi.mock("@/lib/connections/getConnection", () => ({ getConnectionById: vi.fn() }))
vi.mock("@/lib/rbac", () => ({ checkPermission: async () => null, PERMISSIONS: { NODE_VIEW: "node.view" } }))
vi.mock("@/lib/proxmox/client", () => ({ pveFetch: vi.fn() }))
vi.mock("@/lib/tenant", () => ({ getCurrentTenantId: async () => "default", getTenantConnectionIds: async () => new Set() }))
vi.mock("@/lib/tenant/iaasGuard", () => ({ denyIaasTenant: async () => null }))
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }))
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }))
vi.mock("@/lib/auth/config", () => ({ authOptions: {} }))
vi.mock("next-auth", () => ({ getServerSession: async () => null }))
vi.mock("./store", () => ({ getCluster: h.getCluster, listClusters: h.listClusters, targetOf: vi.fn(), publicCluster: vi.fn(), addCluster: vi.fn(), updateCluster: vi.fn(), removeCluster: vi.fn(), KubeStoreError: class extends Error {}, DEFAULT_RATES: {} }))

import * as one from "@/app/api/v1/moavi/kube/clusters/[id]/route"
import * as placement from "@/app/api/v1/moavi/kube/clusters/[id]/placement/route"
import * as helm from "@/app/api/v1/moavi/kube/clusters/[id]/helm/route"
import * as pod from "@/app/api/v1/moavi/kube/clusters/[id]/pod/route"
import * as build from "@/app/api/v1/moavi/kube/builds/[id]/route"
import * as builds from "@/app/api/v1/moavi/kube/builds/route"
import * as all from "@/app/api/v1/moavi/kube/clusters/route"

const ctx = { params: Promise.resolve({ id: "k1" }) }
const req = (method: string) => new Request("http://x/api", { method, ...(method === "GET" || method === "DELETE" ? {} : { body: "{}" }) })
beforeEach(() => {
  h.getCluster.mockReset().mockResolvedValue(null)
  h.listClusters.mockClear()
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(h.license))))
})

describe("Kubernetes license", () => {
  it.each([
    ["Enterprise without the option", { licensed: true, edition: "enterprise", options: ["api_access"] }],
    ["Standard", { licensed: true, edition: "standard", options: ["kubernetes"] }],
    ["expired", { licensed: true, expired: true, edition: "enterprise", options: ["kubernetes"] }],
    ["Community", { licensed: false, edition: "community" }],
  ])("is closed on every route: %s", async (_n, license) => {
    h.license = license
    const calls = [all.GET(), all.POST(req("POST")), one.GET(req("GET"), ctx), one.POST(req("POST"), ctx), one.PATCH(req("PATCH"), ctx), one.DELETE(req("DELETE"), ctx), placement.GET(req("GET"), ctx), pod.GET(req("GET"), ctx), pod.POST(req("POST"), ctx), helm.POST(req("POST"), ctx), builds.GET(req("GET")), builds.POST(req("POST")), build.POST(req("POST"), ctx), build.DELETE(req("DELETE"), ctx)]
    for (const r of await Promise.all(calls)) {
      expect(r.status).toBe(403)
      expect(await r.json()).toMatchObject({ feature: "kubernetes" })
    }
    expect(h.getCluster).not.toHaveBeenCalled()
    expect(h.listClusters).not.toHaveBeenCalled()
  })
  it("opens with the option on Enterprise", async () => {
    h.license = { licensed: true, edition: "enterprise", options: ["kubernetes"] }
    expect((await all.GET()).status).toBe(200)
    expect((await one.GET(req("GET"), ctx)).status).toBe(404)
  })
})
