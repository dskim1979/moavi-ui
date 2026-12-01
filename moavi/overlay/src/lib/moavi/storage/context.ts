// MOAVI 공유 스토리지 API 공통 — 권한·연결·노드 확인, 노드 SSH 실행
//  - 조회: 노드 조회(node.view), 변경: 연결 관리(connection.manage). 기본(provider) 테넌트만
//  - 라이선스 조건 없음 (커뮤니티판에서도 사용)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/storage/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextRequest, NextResponse } from "next/server"

import { getConnectionById } from "@/lib/connections/getConnection"
import { pveFetch } from "@/lib/proxmox/client"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { executeSSH } from "@/lib/ssh/exec"
import { getNodeIp } from "@/lib/ssh/node-ip"
import { verifyNodeTarget } from "@/lib/ssh/verify-node-target"
import { getCurrentTenantId } from "@/lib/tenant"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"

import { isNodeName } from "./san"

const PROVIDER_TENANT = "default"
export const PVE_T = { timeoutMs: 30_000 }

export type Ctx = { t: (ko: string, en: string) => string; en: boolean; connId: string; conn: any }

export async function storageContext(req: NextRequest, connId: string, write: boolean): Promise<Ctx | { error: NextResponse }> {
  const en = requestIsEnglish(req)
  const t = pick(en)
  if (!connId) return { error: NextResponse.json({ error: t("연결을 지정하세요", "Specify the connection") }, { status: 400 }) }
  const denied = await checkPermission(write ? PERMISSIONS.CONNECTION_MANAGE : PERMISSIONS.NODE_VIEW, "connection", connId)
  if (denied) return { error: denied }
  if ((await getCurrentTenantId()) !== PROVIDER_TENANT) {
    return { error: NextResponse.json({ error: t("공유 스토리지 설정은 기본(provider) 테넌트에서만 할 수 있습니다", "Shared storage setup is only available in the default (provider) tenant") }, { status: 403 }) }
  }
  const conn = await getConnectionById(connId)
  if (!conn) return { error: NextResponse.json({ error: t("연결을 찾을 수 없습니다", "Connection not found") }, { status: 404 }) }
  return { t, en, connId, conn }
}

/** 클러스터 노드 (온라인 여부 포함) */
export async function clusterNodes(conn: any): Promise<{ node: string; online: boolean }[]> {
  const list = await pveFetch<any[]>(conn, "/nodes", {}, PVE_T)
  return (list || [])
    .filter(n => isNodeName(String(n.node || "")))
    .map(n => ({ node: String(n.node), online: n.status === "online" }))
    .sort((a, b) => a.node.localeCompare(b.node))
}

export const sshOff = (msg: string | undefined) => /not enabled/i.test(msg || "")

/** 노드에서 명령 실행. write 면 대상 노드가 맞는지(호스트 키·이름) 먼저 확인 */
export async function runOnNode(c: Ctx, node: string, cmd: string, opts: { write: boolean; timeoutMs?: number }) {
  if (!isNodeName(node)) return { ok: false as const, error: c.t("노드 이름이 올바르지 않습니다", "Invalid node name") }
  const ip = await getNodeIp(c.conn, node)
  if (opts.write) {
    const target = await verifyNodeTarget(c.connId, c.conn, node, ip)
    if (!target.ok) return { ok: false as const, error: target.error || c.t("노드를 확인하지 못했습니다", "Could not verify the node") }
  }
  const r = await executeSSH(c.connId, ip, cmd, opts.timeoutMs ?? 60_000, { readOnly: !opts.write })
  if (!r.success) {
    if (sshOff(r.error)) return { ok: false as const, ssh: false, error: c.t("이 연결은 노드 SSH 가 꺼져 있습니다 — 설정 > 연결에서 SSH 를 켜세요", "Node SSH is disabled for this connection — enable it in Settings > Connections") }
    return { ok: false as const, error: c.t(`노드 ${node} 에 SSH 로 접속하지 못했습니다: ${r.error}`, `Could not reach node ${node} over SSH: ${r.error}`) }
  }
  return { ok: true as const, output: r.output || "" }
}
