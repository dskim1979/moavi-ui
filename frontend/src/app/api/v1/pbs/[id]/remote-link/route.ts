import { createHash } from "node:crypto"

import { NextResponse } from "next/server"

import { withAudit } from "@/lib/audit/withAudit"
import { getPbsConnectionById, isConnectionNotFoundError } from "@/lib/connections/getConnection"
import { prisma } from "@/lib/db/prisma"
import { demoResponse } from "@/lib/demo/demo-api"
import { findRemoteFor, isValidAuthId, isValidRemoteName, pbsEndpoint, splitPbsToken } from "@/lib/moavi/pbsAdmin"
import { pbsFetch } from "@/lib/proxmox/pbs-client"
import { captureFingerprint } from "@/lib/proxmox/pbsFingerprint"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { assertVdcPbsAccess } from "@/lib/vdc/scope"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }
type RemoteRow = { name: string; host?: string; port?: number }

/**
 * /api/v1/pbs/[id]/remote-link   (MOAVI)
 * 복제 작업을 만들 때, 설정에 등록된 다른 PBS 를 이 PBS(복제 대상)의 원격으로 연결
 *   POST { sourceId, authId?, secret? } — authId·secret 을 주면 그 복제 전용 토큰을, 없으면 설정에 저장된 토큰을 씀
 *   GET  ?remote=이름 — 원격의 데이터스토어 목록 (PBS 가 직접 접속해 읽음)
 *
 * 토큰 비밀값이 다른 서버에 저장되므로 서버 연결 관리 권한이 있어야 하고, vDC 테넌트는 쓸 수 없음.
 * 비밀값은 응답·로그에 내지 않음. 감사 기록은 withAudit 가 secret 키를 가려서 남김.
 */

const moaviRemoteName = (sourceId: string) => `moavi-${createHash("sha256").update(sourceId).digest("hex").slice(0, 12)}`

const scan = async (conn: Parameters<typeof pbsFetch>[0], remote: string): Promise<string[]> => {
  const rows = await pbsFetch<any[]>(conn, `/config/remote/${encodeURIComponent(remote)}/scan`, {}, { slowRead: true })

  return (Array.isArray(rows) ? rows : []).map(r => r?.store).filter(Boolean)
}

function failure(e: any, secret?: string): Response {
  if (isConnectionNotFoundError(e)) {
    return NextResponse.json({ error: "PBS connection not found" }, { status: 404 })
  }
  const raw = String(e?.message || e)
  const message = secret ? raw.split(secret).join("***") : raw

  console.error("[moavi-pbs-remote]", message.replace(/[\r\n]/g, ""))

  return NextResponse.json({ error: message, code: /^PBS 403\b/.test(message) ? "pbs-permission" : "pbs-error" }, { status: 502 })
}

async function requireAdminAccess(id: string): Promise<Response | null> {
  const access = await assertVdcPbsAccess(id)

  if (access instanceof Response) return access
  if (access.kind !== "admin") return NextResponse.json({ error: "Not available to vDC tenants" }, { status: 403 })

  return null
}

export async function GET(req: Request, ctx: RouteContext) {
  const demo = demoResponse(req)

  if (demo) return demo

  try {
    const { id } = await ctx.params
    const remote = new URL(req.url).searchParams.get("remote")

    if (!id || !isValidRemoteName(remote)) return NextResponse.json({ error: "Invalid remote" }, { status: 400 })

    const denied = await checkPermission(PERMISSIONS.BACKUP_JOB_VIEW, "pbs", id)

    if (denied) return denied
    const blocked = await requireAdminAccess(id)

    if (blocked) return blocked

    return NextResponse.json({ data: { datastores: await scan(await getPbsConnectionById(id), remote) } })
  } catch (e: any) {
    return failure(e)
  }
}

async function postHandler(req: Request, ctx: RouteContext) {
  const demo = demoResponse(req)

  if (demo) return demo

  let secret: string | undefined

  try {
    const { id } = await ctx.params
    const body = await req.json().catch(() => ({}))
    const sourceId = typeof body?.sourceId === "string" ? body.sourceId : ""
    const dedicated = body?.authId !== undefined || body?.secret !== undefined

    if (!id || !sourceId) return NextResponse.json({ error: "sourceId is required" }, { status: 400 })
    if (id === sourceId) return NextResponse.json({ error: "A server cannot replicate from itself", code: "same-server" }, { status: 400 })
    if (dedicated && (!isValidAuthId(body.authId) || typeof body.secret !== "string" || !body.secret || /[\r\n]/.test(body.secret))) {
      return NextResponse.json({ error: "Invalid replication token", code: "bad-token" }, { status: 400 })
    }

    const denied = await checkPermission(PERMISSIONS.CONNECTION_MANAGE)

    if (denied) return denied
    for (const pbs of [id, sourceId]) {
      const blocked = await requireAdminAccess(pbs)

      if (blocked) return blocked
    }

    const target = await getPbsConnectionById(id)
    const source = await getPbsConnectionById(sourceId)
    const endpoint = pbsEndpoint(source.baseUrl)

    if (!endpoint) return NextResponse.json({ error: "The source address cannot be used as a PBS remote", code: "bad-address" }, { status: 400 })

    const creds = dedicated ? { authId: body.authId as string, secret: body.secret as string } : splitPbsToken(source.apiToken)

    if (!creds) return NextResponse.json({ error: "The stored credential is not an API token", code: "bad-token" }, { status: 400 })
    secret = creds.secret

    const remotes = (await pbsFetch<RemoteRow[]>(target, "/config/remote")) || []
    const ours = moaviRemoteName(sourceId)
    const existing = remotes.find(r => r.name === ours) ?? findRemoteFor(remotes, endpoint)

    // 다른 사람이 만든 원격은 고치지 않음
    if (existing && existing.name !== ours && dedicated) {
      return NextResponse.json({ error: `Remote ${existing.name} already points to this server`, code: "remote-exists", remote: existing.name }, { status: 409 })
    }

    // 사설 인증서면 설정에 저장된 지문으로 고정. 공인 인증서는 갱신 때 깨지므로 고정하지 않음
    let fingerprint: string | undefined

    if (source.insecureDev) {
      const row = await prisma.connection.findUnique({ where: { id: sourceId }, select: { fingerprint: true } })

      fingerprint = row?.fingerprint || await captureFingerprint(source.baseUrl)
    }

    const address = { host: endpoint.host, port: endpoint.port, ...(fingerprint ? { fingerprint } : {}) }
    const json = { "Content-Type": "application/json" }
    const name = existing?.name ?? ours
    const created = !existing

    if (created) {
      await pbsFetch<any>(target, "/config/remote", {
        method: "POST",
        headers: json,
        body: JSON.stringify({
          name, ...address, "auth-id": creds.authId, password: creds.secret,
          comment: `MOAVI ${source.name}`.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 128),
        }),
      })
    } else if (existing.name === ours) {
      // 주소·지문은 설정을 따라가고, 토큰은 새로 받았을 때만 바꿈
      await pbsFetch<any>(target, `/config/remote/${encodeURIComponent(name)}`, {
        method: "PUT",
        headers: json,
        body: JSON.stringify({ ...address, ...(dedicated ? { "auth-id": creds.authId, password: creds.secret } : {}) }),
      })
    }

    // PBS 가 실제로 접속·인증되는지 확인. 방금 만든 원격이 동작하지 않으면 남기지 않음
    try {
      return NextResponse.json({ data: { remote: name, reused: !created, datastores: await scan(target, name) } })
    } catch (e: any) {
      if (created) {
        await pbsFetch<any>(target, `/config/remote/${encodeURIComponent(name)}`, { method: "DELETE" })
          .catch(err => console.error("[moavi-pbs-remote] rollback failed:", String(err?.message || err).replace(/[\r\n]/g, "")))
      }
      const message = String(e?.message || e).split(creds.secret).join("***")

      console.error("[moavi-pbs-remote] scan failed:", message.replace(/[\r\n]/g, ""))

      return NextResponse.json({ error: message, code: "scan-failed", remote: name, rolledBack: created }, { status: 502 })
    }
  } catch (e: any) {
    return failure(e, secret)
  }
}

export const POST = withAudit({ category: "backups", resourceType: "pbs", resourceParam: "id", action: "update" }, postHandler)
