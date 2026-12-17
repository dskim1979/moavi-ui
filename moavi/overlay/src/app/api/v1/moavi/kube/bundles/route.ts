// MOAVI 쿠버네티스 — 인터넷이 없는 곳에서 쓰는 설치 묶음                                   [k8s.manage]
//  GET                                       : 올려 둔 묶음
//  PUT  ?upload=<uuid>&offset=<n> (조각)      : 나눠 올리기. 답은 다음에 보낼 자리
//  POST { upload }                           : 다 올림 → 풀고 해시를 확인
//  DELETE ?version=                          : 지우기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { buildFail } from "@/lib/moavi/kube/build/access"
import { addChunk, CHUNK, dropBundle, finishBundle, listBundles } from "@/lib/moavi/kube/build/bundle"
import { BuildError } from "@/lib/moavi/kube/build/store"
import { fail, guard, ok } from "@/lib/moavi/kube/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const row = (action: "create" | "delete", name: string, error?: string) => audit({ action, category: "kubernetes", resourceType: "kube_bundle", resourceId: name, resourceName: name, status: error ? "failure" : "success", ...(error ? { errorMessage: error.slice(0, 500) } : {}) })

export async function GET() {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied

  return ok(await listBundles(g.tenantId))
}

export async function PUT(req: Request) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const q = new URL(req.url).searchParams
  const offset = Number(q.get("offset"))
  if (!Number.isSafeInteger(offset) || offset < 0) return fail("Invalid value", 400)
  if (Number(req.headers.get("content-length") ?? 0) > CHUNK) return fail("Too large", 413)
  try {
    return ok({ next: await addChunk(g.tenantId, q.get("upload") ?? "", offset, new Uint8Array(await req.arrayBuffer())) })
  } catch (e) {
    return buildFail(e)
  }
}

export async function POST(req: Request) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const upload = String((await req.json().catch(() => null))?.upload ?? "")
  try {
    const b = await finishBundle(g.tenantId, upload)
    await row("create", b.version)

    return ok(b, 201)
  } catch (e) {
    await row("create", upload.slice(0, 36), (e as Error).message)

    return buildFail(e)
  }
}

export async function DELETE(req: Request) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const version = new URL(req.url).searchParams.get("version") ?? ""
  try {
    if (!(await listBundles(g.tenantId)).some(b => b.version === version)) throw new BuildError("bundleMissing", version)
    await dropBundle(g.tenantId, version)
    await row("delete", version)

    return ok({ ok: true })
  } catch (e) {
    return buildFail(e)
  }
}
