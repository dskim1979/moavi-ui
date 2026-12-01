// MOAVI SAN (FC·iSCSI) — /api/v1/moavi/storage/san  (노드 SSH)
//
//   GET  ?connId        노드마다 FC HBA(WWPN·상태·속도)·iSCSI 이니시에이터·세션·멀티패스 상태·장치(경로)·VG — 읽기만
//                       + 클러스터 기준 LUN 목록(WWID 로 묶어 어느 노드에서 보이는지, 끊긴 경로)
//   POST { action: "multipath-preview", custom }    만들 multipath.conf 미리보기 (실행 안 함) — custom: 관리자가 넣은 제조사 권장값(비우면 기본값)
//   POST { action: "multipath-current", connId, vendors[] }   노드에 이미 있는 설정 보기 (읽기만): /etc/multipath.conf 내용·체크섬(노드 간 같은지),
//        conf.d 파일, 실제 적용 값(multipathd show config) 중 이 SAN 장비의 device 항목
//   POST { action: "multipath-apply", connId, nodes[], custom, keepExisting, iscsiTimeout }
//        노드 한 대씩 적용 — multipath-tools(+FC 면 multipath-tools-boot) 설치, 기존 설정 백업, 문법 검사, multipathd 켜기,
//        iSCSI replacement_timeout 15초(선택), FC 면 initramfs. 실패하면 거기서 멈춤 — Proxmox VE 위키 'Multipath' 방식
//   POST { action: "register", connId, nodes[], wwids[] }   LUN 을 멀티패스로 쓰도록 WWID 등록 (multipath -a, find_multipaths strict)
//   POST { action: "rescan", connId, nodes[] }   SCSI·iSCSI 재스캔 + 멀티패스 다시 읽기·크기 갱신 (새 LUN, 키운 LUN)
//   POST { action: "lvm-create", connId, node, map, vg, storage, confirm, content[], nodes[]?, volumeChain? }
//        멀티패스 장치에 PV·VG 를 만들고(노드 한 대) 다른 노드에서 다시 읽은 뒤 공유 LVM(shared=1)으로 등록
//        모든 노드에서 같은 WWID 로 보이고, 사용 중이 아니고, confirm 이 장치 이름과 같아야 함
//   POST { action: "pv-resize", connId, node, map, confirm }   LUN 을 키운 뒤 PV 확장 (노드 한 대) + 다른 노드 다시 읽기
//   POST { action: "lvm-remove-check", connId, map }   공유 LVM 해제 점검 (읽기만): VG, 이 VG 를 쓰는 Proxmox 스토리지, 남은 VM 디스크·LV
//   POST { action: "lvm-remove", connId, map, removeStorage, removeVg, releaseLun, confirm }
//        공유 LVM 안전 해제 — 남은 VM 디스크·논리 볼륨이 하나라도 있으면 아무것도 하지 않음. confirm 은 VG 이름(VG 가 없으면 장치 이름)
//        ① Proxmox 스토리지 등록 해제 ② VG·PV 지우기(노드 한 대) ③ 모든 노드에서 멀티패스 장치 빼기 → 관리자가 어레이에서 LUN 매핑 해제 후 재스캔
//
//  - 지우는 기능은 공유 LVM 해제(빈 VG·PV·멀티패스 장치) 뿐. VM 디스크(LV)·LUN 데이터는 지우지 않음. 화면 전용 — AI 도구·MCP 에 넣지 않음
//  - 권한: 조회는 노드 조회, 변경은 연결 관리. 기본(provider) 테넌트만. 변경은 감사 로그. 라이선스 조건 없음
//  - 노드 SSH 가 꺼진 연결은 ssh: false 로 알려 줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/storage/san/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { audit } from "@/lib/audit"
import { pveFetch } from "@/lib/proxmox/client"
import { clusterNodes, PVE_T, runOnNode, storageContext, type Ctx } from "@/lib/moavi/storage/context"
import {
  customMultipath, isMapName, isNodeName, isStorageId, isVgName, isWwid, lunReleaseCmd, lvListCmd, lvmCreateCmd, lvmRemoveCmd,
  mpCurrentCmd, multipathApplyCmd, multipathConf, parseMpCurrent, parseStatus, PVSCAN_CMD, pvResizeCmd, registerWwidsCmd, RESCAN_CMD, STATUS_CMD, vendorOf,
  type MpMap, type NodeSan, type VendorId,
} from "@/lib/moavi/storage/san"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const LVM_CONTENT = ["images", "rootdir"]

async function collect(c: Ctx) {
  const nodes = await clusterNodes(c.conn)
  const list: NodeSan[] = await Promise.all(nodes.map(async n => {
    const empty: NodeSan = { node: n.node, ssh: false, fc: [], iqn: "", iscsi: [], multipath: { installed: false, active: false, conf: false, moavi: false, boot: false }, maps: [], inUse: {}, vgs: [], disks: [], wwids: [] }
    if (!n.online) return { ...empty, error: c.t("노드가 꺼져 있거나 응답이 없습니다", "Node is offline") }
    const r = await runOnNode(c, n.node, STATUS_CMD, { write: false, timeoutMs: 30_000 })
    if (!r.ok) return { ...empty, ssh: (r as any).ssh !== false, error: r.error }
    return parseStatus(n.node, r.output)
  }))

  // 클러스터 기준 LUN — WWID 로 묶음
  const byWwid = new Map<string, { wwid: string; name: string; sizeBytes: number; vendor: string; product: string; vendorId: VendorId; nodes: Record<string, { active: number; failed: number; inUse?: string }> }>()
  for (const ns of list) for (const m of ns.maps) {
    const e = byWwid.get(m.wwid) || { wwid: m.wwid, name: m.name, sizeBytes: m.sizeBytes, vendor: m.vendor, product: m.product, vendorId: m.vendorId, nodes: {} }
    e.nodes[ns.node] = { active: m.active, failed: m.failed, inUse: ns.inUse[m.name] }
    if (m.sizeBytes > e.sizeBytes) e.sizeBytes = m.sizeBytes
    byWwid.set(m.wwid, e)
  }
  const reachable = list.filter(n => n.ssh && !n.error).map(n => n.node)
  const luns = [...byWwid.values()].map(l => ({
    ...l,
    onAllNodes: reachable.length > 0 && reachable.every(n => l.nodes[n]),
    failedPaths: Object.values(l.nodes).reduce((s, x) => s + x.failed, 0),
    inUse: Object.values(l.nodes).map(x => x.inUse).find(Boolean) || "",
  }))
  // 멀티패스로 묶이지 않은 SAN 디스크 — WWID 로 묶어 노드별 경로 수 (등록 후보)
  const cand = new Map<string, { wwid: string; sizeBytes: number; vendor: string; model: string; vendorId: VendorId; tran: string; nodes: Record<string, number>; registered: boolean }>()
  for (const ns of list) for (const d of ns.disks) {
    if (byWwid.has(d.wwid)) continue
    const e = cand.get(d.wwid) || { wwid: d.wwid, sizeBytes: d.sizeBytes, vendor: d.vendor, model: d.model, vendorId: vendorOf(d.vendor), tran: d.tran, nodes: {}, registered: false }
    e.nodes[ns.node] = (e.nodes[ns.node] || 0) + 1
    if (ns.wwids.includes(d.wwid)) e.registered = true
    cand.set(d.wwid, e)
  }
  const candidates = [...cand.values()].map(c => ({ ...c, onAllNodes: reachable.length > 0 && reachable.every(n => c.nodes[n]) }))
  return { nodes: list, luns, candidates }
}

export async function GET(req: NextRequest) {
  const c = await storageContext(req, new URL(req.url).searchParams.get("connId") || "", false)
  if ("error" in c) return c.error
  try {
    const data = await collect(c)
    return NextResponse.json(data)
  } catch (e: any) {
    return NextResponse.json({ error: c.t(`상태를 읽지 못했습니다: ${e?.message || e}`, `Could not read the status: ${e?.message || e}`) }, { status: 502 })
  }
}

// 관리자가 넣은 멀티패스 설정 — 틀리면 줄 번호와 이유
function customConf(t: Ctx["t"], text: any): { conf: string } | { error: string } {
  const r = customMultipath(String(text || ""))
  if ("conf" in r) return { conf: multipathConf(r.conf) }
  const at = r.line ? t(` (${r.line}번째 줄)`, ` (line ${r.line})`) : ""
  const why: Record<string, [string, string]> = {
    "too-long": ["너무 깁니다 (16,000자까지)", "Too long (up to 16,000 characters)"],
    control: ["보이지 않는 제어 문자가 들어 있습니다", "Contains control characters"],
    section: ["쓸 수 있는 구역은 defaults · devices(device) · blacklist · blacklist_exceptions · overrides 입니다", "Allowed sections: defaults, devices (device), blacklist, blacklist_exceptions, overrides"],
    brace: ["중괄호 { } 짝이 맞지 않습니다", "Unbalanced braces { }"],
    outside: ["항목은 구역 { } 안에 넣어야 합니다", "Settings must be inside a section { }"],
    denied: ["프로그램 실행(*_callout)·config_dir 항목은 넣을 수 없습니다", "*_callout and config_dir are not allowed"],
    syntax: ["한 줄에 '구역 {', '}', '항목 값' 하나씩 써 주세요", "Write one 'section {', '}' or 'key value' per line"],
  }
  const [ko, en] = why[r.error] || ["설정을 읽지 못했습니다", "Could not read the settings"]
  return { error: t(`멀티패스 설정: ${ko}${at}`, `Multipath settings: ${en}${at}`) }
}
const nodeList = (v: any): string[] => (Array.isArray(v) ? v.map(String).filter(isNodeName) : [])

// 공유 LVM 해제 점검 — 장치의 VG, 그 VG 를 쓰는 Proxmox 스토리지, 남은 논리 볼륨(VM 디스크 포함, 하나라도 있으면 해제 불가)
async function removePlan(c: Ctx, map: string) {
  const { nodes: st, luns } = await collect(c)
  const lun = luns.find(l => l.name === map)
  if (!lun) return { error: c.t(`장치 ${map} 이 보이지 않습니다 — 새로 고침 후 다시 하세요`, `Device ${map} is not visible — refresh and try again`) }
  const reachable = st.filter(n => n.ssh && !n.error)
  const holder = reachable.find(n => n.maps.some(m => m.name === map))
  if (!holder) return { error: c.t(`장치 ${map} 이 보이는 노드가 없습니다`, `No node sees device ${map}`) }
  const vg = /^LVM VG (.+)$/.exec(lun.inUse || "")?.[1]?.trim() || ""
  const other = !!lun.inUse && !vg   // 파티션·파일 시스템·VG 없는 PV — 이 기능으로 다루지 않음
  let storages: { storage: string; type: string }[] = []
  let lvs: string[] = []
  if (vg) {
    if (!isVgName(vg)) return { error: c.t("VG 이름을 읽지 못했습니다", "Could not read the VG name") }
    const all = await pveFetch<any[]>(c.conn, "/storage", {}, PVE_T)
    storages = (all || []).filter(s => (s.type === "lvm" || s.type === "lvmthin") && s.vgname === vg).map(s => ({ storage: String(s.storage), type: String(s.type) }))
    const r = await runOnNode(c, holder.node, lvListCmd(vg), { write: false, timeoutMs: 30_000 })
    if (!r.ok) return { error: r.error }
    lvs = (r.output.split("@@lvs")[1] || "").split("\n").map(s => s.trim()).filter(Boolean)
  }
  return {
    map, wwid: lun.wwid, sizeBytes: lun.sizeBytes, vg, other, storages, lvs, holder: holder.node,
    nodes: reachable.filter(n => n.maps.some(m => m.name === map)).map(n => n.node),
    unreachable: st.filter(n => !n.ssh || n.error).map(n => n.node),
  }
}

async function lvmRemove(c: Ctx, body: any) {
  const { t } = c
  const bad = (ko: string, en: string) => NextResponse.json({ error: t(ko, en) }, { status: 400 })
  const map = String(body.map || "")
  if (!isMapName(map)) return bad("장치를 고르세요", "Choose the device")
  const p = await removePlan(c, map)
  if ("error" in p) return NextResponse.json({ error: p.error }, { status: 400 })
  const removeStorage = !!body.removeStorage && p.storages.length > 0, removeVg = !!body.removeVg && !!p.vg, releaseLun = !!body.releaseLun
  const want = p.vg || map
  if (String(body.confirm || "") !== want) return bad(`확인을 위해 ${p.vg ? "VG" : "장치"} 이름을 정확히 입력하세요: ${want}`, `Type the ${p.vg ? "VG" : "device"} name exactly to confirm: ${want}`)
  if (p.other) return bad("LVM 이 아닌 용도(파티션·파일 시스템)로 쓰는 장치라 여기서 해제하지 않습니다", "This device is used for something other than LVM (partition or file system) and is not released here")
  if (p.lvs.length) return bad(`VG ${p.vg} 에 논리 볼륨(VM 디스크 등) ${p.lvs.length}개가 남아 있어 해제하지 않습니다: ${p.lvs.slice(0, 10).join(", ")} — VM 을 다른 스토리지로 옮기거나 디스크를 정리한 뒤 다시 하세요`,
    `VG ${p.vg} still holds ${p.lvs.length} logical volume(s) (VM disks etc.): ${p.lvs.slice(0, 10).join(", ")} — move the VMs to other storage or clean up the disks first`)
  if (!removeStorage && !removeVg && !releaseLun) return bad("할 작업을 고르세요", "Choose what to do")
  if (removeVg && p.storages.length && !removeStorage) return bad("VG 를 지우려면 Proxmox 스토리지 등록도 함께 해제해야 합니다", "To remove the VG, also remove the Proxmox storage")
  if (releaseLun && p.vg && !removeVg) return bad("LUN 을 멀티패스에서 빼려면 VG·PV 도 함께 지워야 합니다", "To release the LUN, also remove the VG and PV")
  if (releaseLun && p.unreachable.length) return bad(`응답하지 않는 노드가 있어 LUN 을 뺄 수 없습니다: ${p.unreachable.join(", ")}`, `Some nodes are unreachable, so the LUN cannot be released: ${p.unreachable.join(", ")}`)

  const steps: { step: string; target: string; ok: boolean; error?: string; deleted?: string[]; initramfs?: string }[] = []
  const finish = async (ok: boolean) => {
    await audit({ action: "delete", category: "storage", resourceType: "moavi_shared_lvm", resourceId: `${c.connId}/${want}`, resourceName: want, status: ok ? "success" : "failure",
      details: { map, wwid: p.wwid, vg: p.vg, storages: p.storages.map(s => s.storage), removeStorage, removeVg, releaseLun, steps: steps.map(s => `${s.step}:${s.target}:${s.ok ? "ok" : "fail"}`) } })
    return NextResponse.json({ ok, steps, wwid: p.wwid })
  }

  // ① Proxmox 스토리지 등록 해제 (VG·데이터는 그대로)
  if (removeStorage) for (const s of p.storages) {
    try { await pveFetch(c.conn, `/storage/${encodeURIComponent(s.storage)}`, { method: "DELETE" }, PVE_T); steps.push({ step: "storage", target: s.storage, ok: true }) }
    catch (e: any) { steps.push({ step: "storage", target: s.storage, ok: false, error: String(e?.message || e).slice(0, 300) }); return finish(false) }
  }
  // ② VG·PV 지우기 — 노드 한 대, 다른 노드는 다시 읽기
  if (removeVg) {
    const r = await runOnNode(c, p.holder, lvmRemoveCmd(p.vg, map), { write: true, timeoutMs: 120_000 })
    const fail = r.ok ? /LVR_FAIL:(\w+)/.exec(r.output)?.[1] : ""
    const ok = r.ok && /LVR_OK/.test(r.output)
    steps.push({ step: "vg", target: `${p.vg} @ ${p.holder}`, ok, error: ok ? undefined : !r.ok ? r.error
      : fail === "haslv" ? t("논리 볼륨이 생겨 멈췄습니다", "Stopped: logical volumes appeared")
      : fail === "otherpv" || fail === "multipv" ? t("VG 가 다른 장치에도 걸쳐 있어 멈췄습니다 (이 장치 하나로 된 VG 만 지움)", "Stopped: the VG spans other devices (only single-device VGs are removed)")
      : fail === "novg" ? t("VG 가 보이지 않습니다", "VG not found") : r.output.slice(-300) })
    if (!ok) return finish(false)
    const others = p.nodes.filter(n => n !== p.holder)
    await Promise.all(others.map(n => runOnNode(c, n, PVSCAN_CMD, { write: true, timeoutMs: 60_000 })))
  }
  // ③ 모든 노드에서 멀티패스 장치 빼기 — 한 대씩, 실패하면 멈춤
  if (releaseLun) for (const node of p.nodes) {
    const r = await runOnNode(c, node, lunReleaseCmd(map, p.wwid), { write: true, timeoutMs: 300_000 })
    const out = r.ok ? r.output : ""
    const fail = /LR_FAIL:(\w+)/.exec(out)?.[1]
    const ok = r.ok && /LR_OK/.test(out)
    steps.push({ step: "lun", target: node, ok, deleted: [...out.matchAll(/DEL=(\S+)/g)].map(m => m[1]),
      initramfs: /INITRAMFS=1/.test(out) ? "ok" : /INITRAMFS=fail/.test(out) ? "fail" : "",
      error: ok ? undefined : !r.ok ? r.error : fail === "pv" || fail === "holders" ? t("이 노드에서 장치를 아직 쓰고 있어 멈췄습니다", "Stopped: the device is still in use on this node")
        : fail === "flush" ? t("멀티패스 장치를 내리지 못했습니다 (열려 있음) — 등록은 되돌렸습니다", "Could not flush the multipath device (still open) — registration restored")
        : fail === "nomultipath" ? t("multipath-tools 가 없습니다", "multipath-tools is missing") : out.slice(-300) })
    if (!ok) return finish(false)
  }
  return finish(true)
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const action = String(body.action || "")
  const bad = (t: Ctx["t"], ko: string, en: string) => NextResponse.json({ error: t(ko, en) }, { status: 400 })

  if (action === "multipath-preview") {
    // 실행하지 않는 미리보기 — 조회 권한으로 충분
    const c = await storageContext(req, String(body.connId || ""), false)
    if ("error" in c) return c.error
    const r = customConf(c.t, body.custom)
    return "error" in r ? bad(c.t, r.error, r.error) : NextResponse.json({ conf: r.conf })
  }

  if (action === "multipath-current") {
    // 노드에 이미 있는 설정 보기 (읽기) — 조회 권한
    const c = await storageContext(req, String(body.connId || ""), false)
    if ("error" in c) return c.error
    try {
      const nodes = await clusterNodes(c.conn)
      const vendors: string[] = Array.isArray(body.vendors) ? body.vendors.map(String).slice(0, 20) : []
      const cmd = mpCurrentCmd(vendors)
      const list = await Promise.all(nodes.map(async n => {
        if (!n.online) return { node: n.node, error: c.t("노드가 꺼져 있거나 응답이 없습니다", "Node is offline") }
        const r = await runOnNode(c, n.node, cmd, { write: false, timeoutMs: 30_000 })
        return r.ok ? { node: n.node, ...parseMpCurrent(r.output) } : { node: n.node, error: r.error }
      }))
      const read = list.filter((n: any) => !n.error) as any[]
      const withFile = read.filter(n => n.exists)
      const sums = new Set(read.map(n => (n.exists ? n.sum : "none")))
      return NextResponse.json({ nodes: list, same: read.length > 0 && sums.size === 1, anyFile: withFile.length > 0 })
    } catch (e: any) { return NextResponse.json({ error: c.t(`설정을 읽지 못했습니다: ${e?.message || e}`, `Could not read the settings: ${e?.message || e}`) }, { status: 502 }) }
  }

  if (action === "lvm-remove-check") {
    // 점검만 (읽기) — 조회 권한
    const c = await storageContext(req, String(body.connId || ""), false)
    if ("error" in c) return c.error
    const map = String(body.map || "")
    if (!isMapName(map)) return bad(c.t, "장치를 고르세요", "Choose the device")
    try {
      const p = await removePlan(c, map)
      return "error" in p ? NextResponse.json({ error: p.error }, { status: 400 }) : NextResponse.json(p)
    } catch (e: any) { return NextResponse.json({ error: c.t(`점검하지 못했습니다: ${e?.message || e}`, `Check failed: ${e?.message || e}`) }, { status: 502 }) }
  }

  const c = await storageContext(req, String(body.connId || ""), true)
  if ("error" in c) return c.error
  const { t } = c

  if (action === "lvm-remove") {
    try { return await lvmRemove(c, body) }
    catch (e: any) { return NextResponse.json({ error: t(`해제하지 못했습니다: ${e?.message || e}`, `Release failed: ${e?.message || e}`) }, { status: 502 }) }
  }

  if (action === "multipath-apply") {
    const cc = customConf(t, body.custom)
    if ("error" in cc) return bad(t, cc.error, cc.error)
    const nodes = nodeList(body.nodes)
    if (!nodes.length) return bad(t, "적용할 노드를 고르세요", "Choose the nodes")
    const cmd = multipathApplyCmd(cc.conf, !!body.keepExisting, !!body.iscsiTimeout)
    const results: any[] = []
    for (const node of nodes) {   // 한 대씩 — 실패하면 멈춤
      const r = await runOnNode(c, node, cmd, { write: true, timeoutMs: 300_000 })
      const out = r.ok ? r.output : ""
      const ok = r.ok && /MP_OK/.test(out)
      const fail = /MP_FAIL:(\w+)/.exec(out)?.[1]
      results.push({
        node, ok,
        kept: /MP_KEEP/.test(out),
        backup: /BACKUP=(\S+)/.exec(out)?.[1] || "",
        maps: Number(/MAPS=(\d+)/.exec(out)?.[1] || 0),
        initramfs: /INITRAMFS=1/.test(out) ? "ok" : /INITRAMFS=fail/.test(out) ? "fail" : "",
        iscsiTimeout: /ISCSI_TIMEOUT=15/.test(out),
        error: !r.ok ? r.error : fail === "install" ? t("multipath-tools 를 설치하지 못했습니다 (패키지 저장소 확인 — 격리망은 내부 저장소 필요)", "Could not install multipath-tools (check the package repository — air-gapped sites need an internal mirror)")
          : fail === "config" ? t("설정 문법 오류 — 이전 설정으로 되돌렸습니다", "Configuration error — restored the previous configuration")
          : fail === "service" ? t("multipathd 를 시작하지 못했습니다", "Could not start multipathd") : ok ? "" : out.slice(-300),
      })
      if (!ok) break
    }
    await audit({ action: "update", category: "storage", resourceType: "moavi_multipath", resourceId: c.connId, resourceName: "multipath", details: { custom: !!String(body.custom || "").trim(), iscsiTimeout: !!body.iscsiTimeout, nodes: results.map(r => `${r.node}:${r.ok ? "ok" : "fail"}`) } })
    return NextResponse.json({ results, stopped: results.some(r => !r.ok) })
  }

  if (action === "register") {
    const nodes = nodeList(body.nodes)
    const wwids: string[] = Array.isArray(body.wwids) ? body.wwids.map(String) : []
    if (!nodes.length) return bad(t, "노드를 고르세요", "Choose the nodes")
    if (!wwids.length || !wwids.every(isWwid)) return bad(t, "등록할 LUN 을 고르세요", "Choose the LUNs to register")
    const cmd = registerWwidsCmd(wwids)
    const results: any[] = []
    for (const node of nodes) {   // 한 대씩
      const r = await runOnNode(c, node, cmd, { write: true, timeoutMs: 300_000 })
      const out = r.ok ? r.output : ""
      results.push({
        node, ok: r.ok && /REG_OK/.test(out), maps: Number(/MAPS=(\d+)/.exec(out)?.[1] || 0),
        initramfs: /INITRAMFS=1/.test(out) ? "ok" : /INITRAMFS=fail/.test(out) ? "fail" : "",
        error: !r.ok ? r.error : /REG_FAIL:nomultipath/.test(out) ? t("multipath-tools 가 없습니다 — 멀티패스 설정을 먼저 적용하세요", "multipath-tools is missing — apply the multipath setup first") : /REG_OK/.test(out) ? "" : out.slice(-300),
      })
    }
    await audit({ action: "update", category: "storage", resourceType: "moavi_multipath", resourceId: c.connId, resourceName: "register-wwid", details: { wwids, nodes: results.map(r => `${r.node}:${r.ok ? "ok" : "fail"}`) } })
    return NextResponse.json({ results })
  }

  if (action === "rescan") {
    const nodes = nodeList(body.nodes)
    if (!nodes.length) return bad(t, "재스캔할 노드를 고르세요", "Choose the nodes")
    const results = await Promise.all(nodes.map(async node => {
      const r = await runOnNode(c, node, RESCAN_CMD, { write: true, timeoutMs: 120_000 })
      return { node, ok: r.ok && /RESCAN_OK/.test(r.output), error: r.ok ? "" : r.error }
    }))
    await audit({ action: "update", category: "storage", resourceType: "moavi_san", resourceId: c.connId, resourceName: "rescan", details: { nodes } })
    return NextResponse.json({ results })
  }

  if (action === "lvm-create" || action === "pv-resize") {
    const node = String(body.node || ""), map = String(body.map || "")
    if (!isNodeName(node) || !isMapName(map)) return bad(t, "노드와 장치를 고르세요", "Choose the node and device")
    if (String(body.confirm || "") !== map) return bad(t, "확인을 위해 장치 이름을 정확히 입력하세요", "Type the device name exactly to confirm")

    // 지금 상태로 다시 확인 (화면을 연 뒤 바뀌었을 수 있음)
    const { nodes: st, luns } = await collect(c)
    const lun = luns.find(l => l.name === map || l.wwid === map)
    if (!lun || !st.find(n => n.node === node)?.maps.some((m: MpMap) => m.name === map)) return bad(t, `노드 ${node} 에서 장치 ${map} 이 보이지 않습니다`, `Device ${map} is not visible on node ${node}`)
    if (!lun.onAllNodes) return bad(t, "모든 노드에서 같은 장치로 보여야 합니다 — 조닝·LUN 매핑·멀티패스를 확인하세요", "The device must be visible on every node — check zoning, LUN mapping and multipath")
    const others = st.filter(n => n.node !== node && n.ssh && !n.error).map(n => n.node)

    if (action === "pv-resize") {
      if (!lun.inUse) return bad(t, "LVM 으로 쓰고 있는 장치가 아닙니다", "This device is not used by LVM")
      const r = await runOnNode(c, node, pvResizeCmd(map), { write: true, timeoutMs: 120_000 })
      const ok = r.ok && /PV_OK/.test(r.output)
      if (ok) await Promise.all(others.map(n => runOnNode(c, n, PVSCAN_CMD, { write: true, timeoutMs: 60_000 })))
      await audit({ action: "update", category: "storage", resourceType: "moavi_san", resourceId: `${c.connId}/${map}`, resourceName: map, details: { action: "pv-resize", node, ok } })
      return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.ok ? t(`PV 확장 실패: ${r.output.slice(-300)}`, `PV resize failed: ${r.output.slice(-300)}`) : r.error }, { status: 502 })
    }

    // lvm-create
    const vg = String(body.vg || ""), storage = String(body.storage || "")
    if (!isVgName(vg)) return bad(t, "VG 이름이 올바르지 않습니다 (영문·숫자·_ . + -)", "Invalid VG name (letters, digits, _ . + -)")
    if (!isStorageId(storage)) return bad(t, "스토리지 ID 는 영문 소문자로 시작하는 소문자·숫자·- _ . 조합입니다", "The storage ID must start with a lowercase letter and use lowercase letters, digits, - _ .")
    if (lun.inUse) return bad(t, `이미 쓰고 있는 장치입니다 (${lun.inUse})`, `The device is already in use (${lun.inUse})`)
    if (st.some(n => n.vgs.some(v => v.name === vg))) return bad(t, `VG ${vg} 가 이미 있습니다`, `VG ${vg} already exists`)
    const content = (Array.isArray(body.content) ? body.content : ["images"]).map(String).filter((x: string) => LVM_CONTENT.includes(x))

    const r = await runOnNode(c, node, lvmCreateCmd(map, vg), { write: true, timeoutMs: 120_000 })
    const fail = r.ok ? /LVM_FAIL:(\w+)/.exec(r.output)?.[1] : ""
    if (!r.ok || !/LVM_OK/.test(r.output)) {
      const why = !r.ok ? r.error : fail === "inuse" || fail === "signature" ? t("장치에 이미 데이터(파티션·파일 시스템·LVM 흔적)가 있어 멈췄습니다", "Stopped: the device already holds data (partition, file system or LVM signature)")
        : fail === "vgexists" ? t(`VG ${vg} 가 이미 있습니다`, `VG ${vg} already exists`) : t(`PV·VG 를 만들지 못했습니다: ${r.output.slice(-300)}`, `Could not create the PV/VG: ${r.output.slice(-300)}`)
      await audit({ action: "create", category: "storage", resourceType: "moavi_shared_lvm", resourceId: `${c.connId}/${vg}`, resourceName: vg, status: "failure", details: { map, node, reason: fail || "ssh" } })
      return NextResponse.json({ error: why }, { status: 502 })
    }
    // 다른 노드에서 새 VG 확인
    const seen = await Promise.all(others.map(async n => {
      const x = await runOnNode(c, n, PVSCAN_CMD, { write: true, timeoutMs: 60_000 })
      return { node: n, ok: x.ok && x.output.split("\n").map(s => s.trim()).includes(vg) }
    }))

    const form = new URLSearchParams()
    form.append("type", "lvm"); form.append("storage", storage); form.append("vgname", vg); form.append("shared", "1")
    form.append("content", (content.length ? content : ["images"]).join(","))
    const nodes = nodeList(body.nodes)
    if (nodes.length) form.append("nodes", nodes.join(","))
    if (body.volumeChain) form.append("snapshot-as-volume-chain", "1")   // Proxmox VE 9 이상 (기술 미리보기)
    try {
      await pveFetch(c.conn, "/storage", { method: "POST", body: form }, PVE_T)
    } catch (e: any) {
      const msg = String(e?.message || e).slice(0, 300)
      await audit({ action: "create", category: "storage", resourceType: "moavi_shared_lvm", resourceId: `${c.connId}/${vg}`, resourceName: vg, status: "warning", details: { map, node, vg, storage: "register-failed" } })
      return NextResponse.json({ error: t(`VG ${vg} 는 만들었지만 Proxmox 등록에 실패했습니다: ${msg} — 데이터센터 > 스토리지에서 LVM 으로 직접 등록할 수 있습니다`, `VG ${vg} was created but registering it in Proxmox failed: ${msg} — you can add it as LVM under Datacenter > Storage`), vgCreated: true, seen }, { status: 502 })
    }
    await audit({ action: "create", category: "storage", resourceType: "moavi_shared_lvm", resourceId: `${c.connId}/${storage}`, resourceName: storage, details: { map, node, vg, wwid: lun.wwid, volumeChain: !!body.volumeChain } })
    return NextResponse.json({ ok: true, storage, vg, seen })
  }

  return bad(t, "알 수 없는 요청입니다", "Unknown action")
}

export const POST = withAudit({ category: "storage", resourceType: "moavi_san" }, handlePost)
