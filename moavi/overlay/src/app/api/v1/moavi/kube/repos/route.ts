// MOAVI 쿠버네티스 — 로그인이 필요한 차트 저장소                                          [k8s.manage]
//  GET                                          : 저장한 것 (비밀번호는 돌려주지 않음)
//  POST { name, url, username, password, ca? }  : 열리는지 확인하고 저장. oci:// 는 차트 하나를 적었을 때만 확인할 수 있음
//  DELETE ?id=                                  : 지우기 (설치한 앱은 그대로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { addRepo, dropRepo, listRepos, repoInput } from "@/lib/moavi/kube/helm/repos"
import { chartSource, HelmError, listing } from "@/lib/moavi/kube/helm/source"
import { fail, failWith, guard, ok } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const helmFail = (e: unknown) => (e instanceof HelmError ? fail(e.message, 400, { code: `helm.${e.code}`, detail: e.message === e.code ? "" : e.message }) : failWith(e))

export async function GET() {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied

  return ok(await listRepos(g.tenantId))
}

export async function POST(req: Request) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const parsed = repoInput.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400, { code: parsed.error.issues.some(i => i.path[0] === "url") ? "helm.address" : parsed.error.issues.some(i => i.path[0] === "ca") ? "helm.ca" : undefined, fields: [...new Set(parsed.error.issues.map(i => i.path.join(".")))] })
  const v = parsed.data
  const row = (status: "success" | "failure", error?: string) => audit({ action: "create", category: "kubernetes", resourceType: "kube_repo", resourceId: v.url, resourceName: v.name, details: { url: v.url, username: v.username }, status, ...(error ? { errorMessage: error.slice(0, 300) } : {}) })
  try {
    let checked = true
    const src = chartSource.safeParse({ url: v.url.replace(/\/+$/, "") })
    try {
      if (!src.success) checked = false
      else await listing(src.data, { id: "check", username: v.username, password: v.password, ca: v.ca ?? undefined })
    } catch (e) {
      // oci:// 는 차트 위의 폴더(프로젝트)일 수 있음: 목록이 없는 것은 틀린 것이 아님
      if (!(v.url.startsWith("oci://") && e instanceof HelmError && e.code === "notRepo")) throw e
      checked = false
    }
    const repo = await addRepo(g.tenantId, v)
    await row("success")

    return ok({ ...repo, checked }, 201)
  } catch (e) {
    await row("failure", (e as Error).message)

    return helmFail(e)
  }
}

export async function DELETE(req: Request) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  try {
    const gone = await dropRepo(g.tenantId, new URL(req.url).searchParams.get("id") ?? "")
    if (!gone) return fail("Not found", 404)
    await audit({ action: "delete", category: "kubernetes", resourceType: "kube_repo", resourceId: gone.url, resourceName: gone.name, status: "success" })

    return ok({ ok: true })
  } catch (e) {
    return helmFail(e)
  }
}
