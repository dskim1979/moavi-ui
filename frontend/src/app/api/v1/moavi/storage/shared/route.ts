// MOAVI 공유 스토리지 — /api/v1/moavi/storage/shared  (Proxmox API 만 사용)
//
//   GET  ?connId                          노드 목록·기존 스토리지 ID·Proxmox 버전 (마법사 준비)
//   POST { action: "scan", connId, node, type: "nfs"|"iscsi", host }
//        NFS 서버의 내보내기 목록 / iSCSI 포털의 타깃 목록
//   POST { action: "create", connId, type: "nfs", storage, server, export, content[], nodes[]?, version? }
//   POST { action: "create", connId, type: "iscsi", storage, portal, target, nodes[]? }
//        스토리지 등록 → 노드마다 상태 확인 결과를 함께 돌려줌. iSCSI 는 Proxmox 가 모든 노드에서 타깃에 로그인
//
//  - 공유 LVM(iSCSI·FC 위)은 노드에서 PV·VG 를 만들어야 해서 /api/v1/moavi/storage/san 에 있음
//  - 스토리지 삭제는 만들지 않음 (인벤토리 > 클러스터 > 스토리지의 '연결 해제'를 씀)
//  - 권한: 조회는 노드 조회, 등록은 연결 관리. 기본(provider) 테넌트만. 등록은 감사 로그. 라이선스 조건 없음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/storage/shared/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { audit } from "@/lib/audit"
import { pveFetch } from "@/lib/proxmox/client"
import { clusterNodes, PVE_T, storageContext } from "@/lib/moavi/storage/context"
import { isExportPath, isHost, isIqn, isNodeName, isStorageId } from "@/lib/moavi/storage/san"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NFS_CONTENT = ["images", "rootdir", "iso", "vztmpl", "backup", "snippets", "import"]
const NFS_VERSIONS = ["3", "4", "4.1", "4.2"]
const enc = encodeURIComponent

const pveErr = (e: any) => String(e?.message || e).replace(/^.*?:\s*/, "").slice(0, 400)

export async function GET(req: NextRequest) {
  const c = await storageContext(req, new URL(req.url).searchParams.get("connId") || "", false)
  if ("error" in c) return c.error
  try {
    const [nodes, storages, version] = await Promise.all([
      clusterNodes(c.conn),
      pveFetch<any[]>(c.conn, "/storage", {}, PVE_T).catch(() => []),
      pveFetch<any>(c.conn, "/version", {}, PVE_T).catch(() => null),
    ])
    return NextResponse.json({
      nodes,
      storages: (storages || []).map((s: any) => ({ storage: s.storage, type: s.type, shared: !!s.shared })),
      pve: version?.version || "",
    })
  } catch (e: any) {
    return NextResponse.json({ error: c.t(`Proxmox 에서 정보를 읽지 못했습니다: ${pveErr(e)}`, `Could not read from Proxmox: ${pveErr(e)}`) }, { status: 502 })
  }
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const action = String(body.action || "")
  const c = await storageContext(req, String(body.connId || ""), action === "create")
  if ("error" in c) return c.error
  const { t, conn } = c
  const bad = (ko: string, en: string) => NextResponse.json({ error: t(ko, en) }, { status: 400 })

  if (action === "scan") {
    const node = String(body.node || ""), type = String(body.type || ""), host = String(body.host || "").trim()
    if (!isNodeName(node)) return bad("노드를 고르세요", "Choose a node")
    if (!isHost(host)) return bad("주소 형식이 올바르지 않습니다", "Invalid address")
    try {
      if (type === "nfs") {
        const list = await pveFetch<any[]>(conn, `/nodes/${enc(node)}/scan/nfs?server=${enc(host)}`, {}, PVE_T)
        return NextResponse.json({ exports: (list || []).map((x: any) => ({ path: x.path, options: x.options || "" })) })
      }
      if (type === "iscsi") {
        const list = await pveFetch<any[]>(conn, `/nodes/${enc(node)}/scan/iscsi?portal=${enc(host)}`, {}, PVE_T)
        return NextResponse.json({ targets: (list || []).map((x: any) => ({ target: x.target, portal: x.portal })) })
      }
      return bad("찾기 유형이 올바르지 않습니다", "Invalid scan type")
    } catch (e: any) {
      return NextResponse.json({ error: t(`찾지 못했습니다 (${host}): ${pveErr(e)}`, `Scan failed (${host}): ${pveErr(e)}`) }, { status: 502 })
    }
  }

  if (action !== "create") return bad("알 수 없는 요청입니다", "Unknown action")

  const type = String(body.type || ""), storage = String(body.storage || "")
  if (!isStorageId(storage)) return bad("스토리지 ID 는 영문 소문자로 시작하는 소문자·숫자·- _ . 조합입니다", "The storage ID must start with a lowercase letter and use lowercase letters, digits, - _ .")
  const nodes: string[] = Array.isArray(body.nodes) ? body.nodes.map(String).filter(isNodeName) : []

  const form = new URLSearchParams()
  form.append("storage", storage)
  if (nodes.length) form.append("nodes", nodes.join(","))

  if (type === "nfs") {
    const server = String(body.server || "").trim(), exp = String(body.export || "")
    if (!isHost(server)) return bad("NFS 서버 주소가 올바르지 않습니다", "Invalid NFS server address")
    if (!isExportPath(exp)) return bad("내보내기 경로가 올바르지 않습니다", "Invalid export path")
    const content = (Array.isArray(body.content) ? body.content : []).map(String).filter((x: string) => NFS_CONTENT.includes(x))
    if (!content.length) return bad("콘텐츠 유형을 하나 이상 고르세요", "Choose at least one content type")
    form.append("type", "nfs"); form.append("server", server); form.append("export", exp); form.append("content", content.join(","))
    const ver = String(body.version || "")
    if (ver && NFS_VERSIONS.includes(ver)) form.append("options", `vers=${ver}`)
  } else if (type === "iscsi") {
    const portal = String(body.portal || "").trim(), target = String(body.target || "").trim()
    if (!isHost(portal)) return bad("포털 주소가 올바르지 않습니다", "Invalid portal address")
    if (!isIqn(target)) return bad("타깃(IQN) 형식이 올바르지 않습니다", "Invalid target (IQN)")
    // 디스크를 바로 쓰지 않고 공유 LVM 의 바탕으로만 씀 (content none)
    form.append("type", "iscsi"); form.append("portal", portal); form.append("target", target); form.append("content", "none")
  } else {
    return bad("NFS 또는 iSCSI 만 여기서 등록합니다", "Only NFS or iSCSI is registered here")
  }

  try {
    await pveFetch(conn, "/storage", { method: "POST", body: form }, PVE_T)
  } catch (e: any) {
    return NextResponse.json({ error: t(`등록하지 못했습니다: ${pveErr(e)}`, `Could not add the storage: ${pveErr(e)}`) }, { status: 502 })
  }
  await audit({ action: "create", category: "storage", resourceType: "storage", resourceId: `${c.connId}/${storage}`, resourceName: storage, details: { type, wizard: "moavi-shared-storage" } })

  // 노드마다 마운트·로그인 확인 (등록 직후라 잠시 기다림)
  await new Promise(r => setTimeout(r, 3000))
  const all = await clusterNodes(conn).catch(() => [])
  const targets = all.filter(n => n.online && (!nodes.length || nodes.includes(n.node)))
  const results = await Promise.all(targets.map(async n => {
    try {
      const st = await pveFetch<any>(conn, `/nodes/${enc(n.node)}/storage/${enc(storage)}/status`, {}, PVE_T)
      return { node: n.node, ok: !!st?.active, total: st?.total ?? null, used: st?.used ?? null, error: st?.active ? "" : t("활성화되지 않음", "Not active") }
    } catch (e: any) {
      return { node: n.node, ok: false, error: pveErr(e) }
    }
  }))
  return NextResponse.json({ created: storage, results })
}

export const POST = withAudit({ category: "storage", resourceType: "moavi_shared_storage" }, handlePost)
