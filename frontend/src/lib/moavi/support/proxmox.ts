// MOAVI 지원 번들 — 연결된 Proxmox VE·PBS 의 상태·구성·로그 (API 로 읽기만. SSH 를 켠 연결은 노드에서 읽기 전용 명령 몇 개 — 아래 NODE_SSH)
//  번들 형식 2 — 분석 도구(tools/support-analyzer.html)의 원인 추정·노드 점검표·모범 사례 점검·타임라인에 쓰임
//
//  Proxmox VE (연결마다 proxmox/<연결>/):
//   cluster.json   버전·클러스터 상태(쿼럼·노드)·리소스 요약·HA 상태·Ceph 상태·클러스터 로그 200줄
//   config.json    corosync 노드·totem(링), HA 리소스·그룹·규칙, 복제 작업, 백업 작업, 백업이 없는 VM, 스토리지 구성
//   guests.json    VM·컨테이너 전체 (이름·노드·상태·CPU·메모리·디스크·HA·잠금·템플릿)
//   ceph.json      OSD 목록·풀(복제 수·사용률) — Ceph 가 있을 때
//   tasks.json     최근 작업 중 실패 200건 + 최근 작업 100건
//   nodes/<노드>-tasks.json   지정 기간의 작업 (실패 1000건 + 전체 2000건)
//   nodes/<노드>.json   상태·버전·패키지·스토리지·네트워크·구독·시간, 디스크(SMART·마모도)·ZFS·LVM thin,
//                       하루 성능 추이(RRD), 서비스 상태, 패키지 저장소·업데이트 대기, 복제 상태
//   nodes/<노드>-syslog.log   시스템 로그 — 지정 기간(최대 7일, 노드마다 최대 15만 줄)의 저널 (선택)
//   nodes/<노드>-pvereport.txt   Proxmox 공식 진단 보고서 (선택, 노드마다 수십 초)
//   nodes/<노드>-ssh.txt   SSH 를 켠 연결만 — VM 이전 도구(sshpass·virt-v2v 등) 설치 여부, 실패한 서비스, 지정 기간 오류 저널, vGPU 준비 로그
//  PBS (연결마다 pbs/<연결>/):
//   pbs.json       버전·노드 상태·데이터스토어 사용량·동기화·검증·정리 작업·테이프(드라이브·체인저·풀·작업·미디어)·구독
//   datastores.json  데이터스토어별 상태·GC 상태·백업 그룹(마지막 백업 시각·개수)
//   tasks.json     최근 작업 중 실패 200건 + 최근 작업 100건
//   syslog.log, report.txt   시스템 로그(지정 기간), 공식 진단 보고서 (선택)
//  기간: opts.range (route 가 최대 7일로 제한). 클러스터 로그·작업도 그 기간으로 거름
//  항목마다 따로 읽어 하나가 실패해도 나머지는 담음 (실패한 항목은 { error }). 비밀값은 가림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/support/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { pveFetch } from "@/lib/proxmox/client"
import { pbsFetch } from "@/lib/proxmox/pbs-client"
import { getConnectionById, getPbsConnectionById } from "@/lib/connections/getConnection"
import { executeSSH } from "@/lib/ssh/exec"
import { getNodeIp } from "@/lib/ssh/node-ip"

import { redact, redactText } from "./redact"

type File = { name: string; data: Buffer }
export type CollectOpts = { syslogLines: number; report: boolean; range: { from: number; to: number } } // range: ms (UTC)

const JOURNAL_TIMEOUT = 180_000
const MAX_LOG_LINES = 150_000 // 노드마다 — 넘으면 마지막 부분만 (앞에 줄인 사실을 적음)
const sec = (ms: number) => Math.floor(ms / 1000)
const inRange = (tSec: any, r: CollectOpts["range"]) => typeof tSec === "number" && tSec * 1000 >= r.from && tSec * 1000 <= r.to

/** 기간 저널(journal API) → 줄 목록. 오래된 서버라 journal 이 없으면 syslog 최근 N줄로 */
async function rangeLog(get: (path: string, ms?: number) => Promise<any>, base: string, r: CollectOpts["range"], fallbackLines: number): Promise<string> {
  const j = await get(`${base}/journal?since=${sec(r.from)}&until=${sec(r.to)}`, JOURNAL_TIMEOUT)
  let lines: string[]
  let head = `# range ${new Date(r.from).toISOString()} ~ ${new Date(r.to).toISOString()}`
  if (Array.isArray(j)) {
    lines = j.map((x: any) => String(x?.t ?? x)).filter(l => !/^s=[0-9a-f]{32};/.test(l)) // 앞뒤 커서 줄 제외
  } else {
    const sys = await get(`${base}/syslog?limit=${fallbackLines}`)
    head += ` — journal 실패(${(j as any)?.error || "?"}), syslog 최근 ${fallbackLines}줄로 대신`
    lines = Array.isArray(sys) ? sys.map((x: any) => String(x?.t ?? x)) : [JSON.stringify(sys)]
  }
  if (lines.length > MAX_LOG_LINES) {
    head += ` — ${lines.length}줄 중 마지막 ${MAX_LOG_LINES}줄`
    lines = lines.slice(-MAX_LOG_LINES)
  }
  return `${head}\n${lines.join("\n")}\n`
}

const TIMEOUT = 20_000
const REPORT_TIMEOUT = 90_000
const NODE_CONCURRENCY = 4

const json = (v: unknown) => Buffer.from(JSON.stringify(redact(v), null, 2), "utf-8")
const text = (s: string) => Buffer.from(redactText(s), "utf-8")

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<T>((_, rej) => { timer = setTimeout(() => rej(new Error(`timeout ${ms / 1000}s`)), ms) })
  return Promise.race([p, limit]).finally(() => clearTimeout(timer)) // 끝나면 타이머 정리 (번들 하나에 수백 번 호출)
}

async function tryGet<T>(f: () => Promise<T>, ms = TIMEOUT): Promise<T | { error: string }> {
  try {
    return await withTimeout(f(), ms)
  } catch (e: any) {
    return { error: String(e?.message || e).slice(0, 400) }
  }
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx])
    }
  }))
  return out
}

const slug = (s: string) => String(s || "").replace(/[^A-Za-z0-9가-힣._-]+/g, "_").slice(0, 60)
const isErr = (v: any) => v && typeof v === "object" && !Array.isArray(v) && "error" in v

/** 실패한 작업 + 최근 작업 (시각·노드·유형·사용자·상태) */
function taskSummary(rows: any, maxFailed = 200, maxRecent = 100) {
  if (!Array.isArray(rows)) return rows
  const pickRow = (t: any) => ({
    upid: t.upid, node: t.node, type: t.type, id: t.id, user: t.user, status: t.status,
    start: t.starttime ? new Date(t.starttime * 1000).toISOString() : null,
    end: t.endtime ? new Date(t.endtime * 1000).toISOString() : null,
  })
  const failed = rows.filter((t: any) => t.status && t.status !== "OK" && !/^WARNINGS/i.test(t.status))
  return { total: rows.length, failed: failed.slice(0, maxFailed).map(pickRow), recent: rows.slice(0, maxRecent).map(pickRow) }
}

const subOf = (s: any) => (s && !isErr(s) ? { status: s.status, level: s.level, nextduedate: s.nextduedate, productname: s.productname } : s)

/** RRD 하루치에서 분석에 쓰는 값만 */
const RRD_KEYS = ["time", "cpu", "iowait", "loadavg", "memused", "memtotal", "swapused", "swaptotal", "rootused", "roottotal", "netin", "netout"]
const slimRrd = (rows: any) => (Array.isArray(rows) ? rows.map((r: any) => Object.fromEntries(RRD_KEYS.filter(k => r[k] != null).map(k => [k, r[k]]))) : rows)

// 노드에서 읽기만 하는 명령 (설치·변경 없음). 결과는 redactText 로 가림
const NODE_SSH = [
  'echo "== tools (VM 이전)"; for b in sshpass virt-v2v nbdkit qemu-img ovftool; do printf "%s: " "$b"; command -v "$b" || echo MISSING; done',
  'echo "== failed units"; systemctl --failed --no-legend --no-pager 2>/dev/null',
  'echo "== journal errors (range)"; journalctl -p err --since "@__FROM__" --until "@__TO__" --no-pager -q 2>/dev/null | tail -n 3000',
  'echo "== moavi-vgpu-setup.log"; tail -n 200 /var/log/moavi-vgpu-setup.log 2>/dev/null || echo "(none)"',
  // 공유 스토리지(SAN) — FC HBA·iSCSI 세션·멀티패스 경로·설정 (CHAP 비밀번호가 들어 있는 iscsid.conf 는 읽지 않음)
  'echo "== fc_host"; for h in /sys/class/fc_host/host*; do [ -d "$h" ] && echo "$(basename $h) $(cat $h/port_name 2>/dev/null) $(cat $h/port_state 2>/dev/null) $(cat $h/speed 2>/dev/null)"; done',
  'echo "== iscsi sessions"; iscsiadm -m session 2>/dev/null || echo "(none)"',
  'echo "== multipath -ll"; multipath -ll 2>/dev/null || echo "(none)"',
  'echo "== multipath.conf"; cat /etc/multipath.conf 2>/dev/null || echo "(none)"',
  'echo "== pvs/vgs"; pvs 2>/dev/null; vgs 2>/dev/null',
].join("; ")

export async function collectPve(c: { id: string; name: string; sshEnabled?: boolean }, opts: CollectOpts): Promise<File[]> {
  const base = `proxmox/${slug(c.name || c.id)}`
  const files: File[] = []
  let conn: any
  try {
    conn = await getConnectionById(c.id)
  } catch (e: any) {
    return [{ name: `${base}/error.json`, data: json({ error: String(e?.message || e) }) }]
  }
  const get = <T = any>(path: string, ms = TIMEOUT) => tryGet(() => pveFetch<T>(conn, path, {}, { timeoutMs: ms }), ms)

  const [version, status, resources, ha, log, tasks] = await Promise.all([
    get("/version"),
    get<any[]>("/cluster/status"),
    get<any[]>("/cluster/resources"),
    get("/cluster/ha/status/current"),
    get<any[]>("/cluster/log?max=5000"),
    get<any[]>("/cluster/tasks"),
  ])
  const nodes: any[] = Array.isArray(status) ? status.filter((x: any) => x.type === "node") : []
  const res = Array.isArray(resources)
    ? {
        counts: resources.reduce((m: Record<string, number>, r: any) => ((m[`${r.type}:${r.status || "-"}`] = (m[`${r.type}:${r.status || "-"}`] || 0) + 1), m), {}),
        nodes: resources.filter((r: any) => r.type === "node"),
        storage: resources.filter((r: any) => r.type === "storage").map((r: any) => ({ node: r.node, storage: r.storage, status: r.status, plugintype: r.plugintype, shared: r.shared, disk: r.disk, maxdisk: r.maxdisk })),
      }
    : resources
  const ceph = await get("/cluster/ceph/status") // Ceph 가 없으면 { error }
  const logInRange = Array.isArray(log) ? log.filter((l: any) => inRange(l.time, opts.range)).slice(0, 3000) : log
  files.push({ name: `${base}/cluster.json`, data: json({ version, status, resources: res, ha, ceph, log: logInRange }) })
  files.push({ name: `${base}/tasks.json`, data: json(taskSummary(tasks)) })

  // 전체 VM·컨테이너 (분석: 과할당·HA·잠금·백업 누락과 대조)
  if (Array.isArray(resources)) {
    files.push({
      name: `${base}/guests.json`,
      data: json(resources.filter((r: any) => r.type === "qemu" || r.type === "lxc").map((r: any) => ({
        id: r.id, vmid: r.vmid, name: r.name, type: r.type, node: r.node, status: r.status, template: r.template,
        maxcpu: r.maxcpu, maxmem: r.maxmem, maxdisk: r.maxdisk, mem: r.mem, cpu: r.cpu, uptime: r.uptime,
        hastate: r.hastate, lock: r.lock, tags: r.tags, pool: r.pool,
      }))),
    })
  }

  // 구성: corosync·HA·복제·백업 작업·백업 누락·스토리지
  const [coroNodes, totem, haRes, haGroups, haRules, repl, backupJobs, notBacked, storageCfg] = await Promise.all([
    get("/cluster/config/nodes"),
    get("/cluster/config/totem"),
    get("/cluster/ha/resources"),
    get("/cluster/ha/groups"),
    get("/cluster/ha/rules"),
    get("/cluster/replication"),
    get("/cluster/backup"),
    get("/cluster/backup-info/not-backed-up"),
    get("/storage"),
  ])
  files.push({ name: `${base}/config.json`, data: json({ corosync: { nodes: coroNodes, totem }, ha: { resources: haRes, groups: haGroups, rules: haRules }, replication: repl, backupJobs, notBackedUp: notBacked, storage: storageCfg }) })

  // Ceph 상세 (온라인 노드 하나에서)
  const firstOnline = nodes.find((n: any) => n.online !== 0)
  if (firstOnline && ceph && !isErr(ceph)) {
    const p = `/nodes/${encodeURIComponent(String(firstOnline.name))}/ceph`
    const [osd, pools, crush] = await Promise.all([get(`${p}/osd`), get(`${p}/pool`), get(`${p}/rules`)])
    files.push({ name: `${base}/ceph.json`, data: json({ osd, pools, rules: crush }) })
  }

  await mapLimited(nodes, NODE_CONCURRENCY, async (n: any) => {
    const node = String(n.name || n.node)
    const p = `/nodes/${encodeURIComponent(node)}`
    if (n.online === 0) {
      files.push({ name: `${base}/nodes/${slug(node)}.json`, data: json({ node, online: false }) })
      return
    }
    const [nstatus, nversion, apt, storage, network, subscription, time, disks, zfs, lvmthin, rrd, repos, updates, services, nrepl] = await Promise.all([
      get(`${p}/status`),
      get(`${p}/version`),
      get<any[]>(`${p}/apt/versions`),
      get(`${p}/storage`),
      get(`${p}/network`),
      get(`${p}/subscription`),
      get(`${p}/time`),
      get<any[]>(`${p}/disks/list?include-partitions=0`),
      get<any[]>(`${p}/disks/zfs`),
      get<any[]>(`${p}/disks/lvmthin`),
      get<any[]>(`${p}/rrddata?timeframe=day&cf=AVERAGE`),
      get(`${p}/apt/repositories`),
      get<any[]>(`${p}/apt/update`),
      get<any[]>(`${p}/services`),
      get<any[]>(`${p}/replication`),
    ])
    // ZFS 풀 상세(상태·오류)는 풀마다
    const zfsDetail = Array.isArray(zfs)
      ? await Promise.all(zfs.slice(0, 10).map(async (z: any) => ({ name: z.name, ...((await get(`${p}/disks/zfs/${encodeURIComponent(z.name)}`)) as any) })))
      : zfs
    files.push({
      name: `${base}/nodes/${slug(node)}.json`,
      data: json({
        node, status: nstatus, version: nversion, time,
        packages: Array.isArray(apt) ? apt.map((x: any) => `${x.Package} ${x.OldVersion || x.Version || ""}${x.CurrentState && x.CurrentState !== "Installed" ? ` (${x.CurrentState})` : ""}`) : apt,
        storage, network,
        subscription: subOf(subscription),
        disks: Array.isArray(disks) ? disks.map((d: any) => ({ devpath: d.devpath, model: d.model, serial: d.serial, size: d.size, type: d.type, health: d.health, wearout: d.wearout, used: d.used, rpm: d.rpm })) : disks,
        zfs: zfsDetail,
        lvmthin,
        rrd: slimRrd(rrd),
        repositories: repos && !isErr(repos) ? { errors: (repos as any).errors, infos: (repos as any).infos, standard: (repos as any)["standard-repos"], files: ((repos as any).files || []).map((f: any) => ({ path: f.path, repositories: (f.repositories || []).map((r: any) => ({ enabled: r.Enabled, uris: r.URIs, suites: r.Suites, components: r.Components })) })) } : repos,
        updates: Array.isArray(updates) ? { count: updates.length, packages: updates.slice(0, 300).map((u: any) => `${u.Package} ${u.OldVersion || ""} → ${u.Version || ""}`) } : updates,
        services,
        replication: nrepl,
      }),
    })
    const ntasks = await get<any[]>(`${p}/tasks?source=all&limit=5000&since=${sec(opts.range.from)}&until=${sec(opts.range.to)}`, 60_000)
    files.push({ name: `${base}/nodes/${slug(node)}-tasks.json`, data: json(taskSummary(ntasks, 1000, 2000)) })
    if (opts.syslogLines > 0) {
      files.push({ name: `${base}/nodes/${slug(node)}-syslog.log`, data: text(await rangeLog(get, p, opts.range, opts.syslogLines)) })
    }
    if (c.sshEnabled) {
      const r = await tryGet(async () => {
        const out = await executeSSH(c.id, await getNodeIp(conn, node), NODE_SSH.replace("__FROM__", String(sec(opts.range.from))).replace("__TO__", String(sec(opts.range.to))), 60_000)
        return out.success ? String(out.output || "") : `SSH error: ${out.error || "unknown"}
${out.output || ""}`
      }, 70_000)
      files.push({ name: `${base}/nodes/${slug(node)}-ssh.txt`, data: text(typeof r === "string" ? r : JSON.stringify(r)) })
    }
    if (opts.report) {
      const rep = await get<string>(`${p}/report`, REPORT_TIMEOUT)
      files.push({ name: `${base}/nodes/${slug(node)}-pvereport.txt`, data: text(typeof rep === "string" ? rep : JSON.stringify(rep, null, 2)) })
    }
  })
  return files
}

export async function collectPbs(c: { id: string; name: string }, opts: CollectOpts): Promise<File[]> {
  const base = `pbs/${slug(c.name || c.id)}`
  let conn: any
  try {
    conn = await getPbsConnectionById(c.id)
  } catch (e: any) {
    return [{ name: `${base}/error.json`, data: json({ error: String(e?.message || e) }) }]
  }
  const get = <T = any>(path: string, ms = TIMEOUT) => tryGet(() => pbsFetch<T>(conn, path), ms)
  const [version, nodeStatus, usage, datastores, sync, verify, prune, drives, changers, pools, tapeJobs, media, subscription, tasks] = await Promise.all([
    get("/version"),
    get("/nodes/localhost/status"),
    get("/status/datastore-usage"),
    get<any[]>("/admin/datastore"),
    get("/admin/sync"),
    get("/admin/verify"),
    get("/admin/prune"),
    get("/tape/drive"),
    get("/tape/changer"),
    get("/config/media-pool"),
    get("/tape/backup"),
    get("/tape/media/list"),
    get("/nodes/localhost/subscription"),
    get<any[]>(`/nodes/localhost/tasks?limit=5000&since=${sec(opts.range.from)}&until=${sec(opts.range.to)}`),
  ])
  const files: File[] = [
    {
      name: `${base}/pbs.json`,
      data: json({
        version, nodeStatus, datastoreUsage: usage, datastores, jobs: { sync, verify, prune },
        tape: { drives, changers, pools, jobs: tapeJobs, media: Array.isArray(media) ? media.map((m: any) => ({ "label-text": m["label-text"], status: m.status, location: m.location, pool: m.pool, "media-set-name": m["media-set-name"], expired: m.expired, "bytes-used": m["bytes-used"] })) : media },
        subscription: subOf(subscription),
      }),
    },
    { name: `${base}/tasks.json`, data: json(taskSummary(tasks, 1000, 2000)) },
  ]
  // 데이터스토어별: 상태·GC·백업 그룹(마지막 백업)
  if (Array.isArray(datastores)) {
    const ds = await Promise.all(datastores.slice(0, 20).map(async (d: any) => {
      const store = String(d.store || d.name)
      const q = `/admin/datastore/${encodeURIComponent(store)}`
      const [st, gc, groups] = await Promise.all([get(`${q}/status`), get(`${q}/gc`), get<any[]>(`${q}/groups`)])
      return {
        store, status: st, gc,
        groups: Array.isArray(groups) ? groups.map((g: any) => ({ type: g["backup-type"], id: g["backup-id"], last: g["last-backup"], count: g["backup-count"], owner: g.owner, comment: g.comment })) : groups,
      }
    }))
    files.push({ name: `${base}/datastores.json`, data: json(ds) })
  }
  if (opts.syslogLines > 0) {
    files.push({ name: `${base}/syslog.log`, data: text(await rangeLog(get, "/nodes/localhost", opts.range, opts.syslogLines)) })
  }
  if (opts.report) {
    const rep = await get<string>("/nodes/localhost/report", REPORT_TIMEOUT)
    files.push({ name: `${base}/report.txt`, data: text(typeof rep === "string" ? rep : JSON.stringify(rep, null, 2)) })
  }
  return files
}
