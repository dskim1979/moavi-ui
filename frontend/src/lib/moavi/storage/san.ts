// MOAVI 공유 스토리지(SAN) — 노드에서 실행할 명령, 결과 해석, 입력 검사, multipath.conf 만들기
//
//  - 노드 명령은 모두 고정 문자열 + 검사한 값만 넣음 (WWID·장치 이름·VG 이름·노드 이름)
//  - 상태 조회(STATUS)는 읽기만 — executeSSH(..., { readOnly: true })
//  - 지우는 명령은 공유 LVM 해제(lvmRemoveCmd·lunReleaseCmd) 뿐: 논리 볼륨(VM 디스크)이 하나라도 있으면 멈춤,
//    LV·VM 디스크를 지우는 명령은 만들지 않음. 화면(사람)에서만 — AI 도구·MCP 에는 넣지 않음
//  - 멀티패스 방식은 Proxmox VE 위키 'Multipath' (2026-09-15 판, https://pve.proxmox.com/wiki/Multipath) 를 따름:
//      제조사 권장이 없으면 빈 /etc/multipath.conf, find_multipaths 는 기본값(strict) 유지 → 쓸 LUN 의 WWID 를 multipath -a 로 등록,
//      이름은 WWID, FC 는 multipath-tools-boot + update-initramfs, iSCSI replacement_timeout 15초 권장, 설정은 노드마다 같게
//  - 제조사 권장값은 미리 넣지 않음 (2026-11-24 사용자 결정) — 사용자가 제조사 문서의 device 항목을 직접 넣고(customMultipath 로 검사),
//    비우면 multipath-tools 내장 기본값. 장비별 실장비 검증이 필요 없음
//  → 계획: moavi/docs/shared-storage-wizard.md
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/storage/ 로 복사합니다. 수정은 moavi/overlay 에서.

// ---------- 입력 검사 ----------

export const isNodeName = (v: string) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(v)
/** Proxmox 스토리지 ID 규칙 */
export const isStorageId = (v: string) => /^[a-z][a-z0-9_.-]{0,62}[a-z0-9]$/.test(v)
/** LVM VG 이름 (영문·숫자·_ . + -, '-' 로 시작 금지) */
export const isVgName = (v: string) => /^[A-Za-z0-9_+][A-Za-z0-9_.+-]{0,62}$/.test(v) && v !== "." && v !== ".."
/** 멀티패스 장치 이름 (/dev/mapper/ 아래) — user_friendly_names no 라 보통 WWID */
export const isMapName = (v: string) => /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/.test(v)
/** NFS 서버·iSCSI 포털 (호스트 이름, IPv4, [IPv6], 포트 선택) */
export const isHost = (v: string) => /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9][A-Za-z0-9.-]{0,252})(:\d{1,5})?$/.test(v)
export const isIqn = (v: string) => /^(iqn\.\d{4}-\d{2}\.[A-Za-z0-9.-]+(:[A-Za-z0-9._:-]+)?|eui\.[0-9A-Fa-f]{16}|naa\.[0-9A-Fa-f]{16,32})$/.test(v)
export const isExportPath = (v: string) => /^\/[A-Za-z0-9._+\/-]{0,1023}$/.test(v) && !v.includes("..")

// ---------- 제조사 ----------

export type VendorId = "default" | "dell" | "netapp" | "ibm" | "hpe" | "hitachi" | "pure"

/** SCSI vendor 문자열로 제조사 판별 (스캔 결과의 vend) */
export const VENDOR_MATCH: { id: VendorId; label: string; match: RegExp; models: string }[] = [
  { id: "dell", label: "Dell", match: /^(DellEMC|EMC|DGC|COMPELNT|DELL)\b/i, models: "PowerStore, PowerMax·VMAX, Unity, SC(Compellent), PowerVault ME" },
  { id: "netapp", label: "NetApp", match: /^(NETAPP|LSI)\b/i, models: "ONTAP (AFF·FAS), E-Series" },
  { id: "ibm", label: "IBM", match: /^IBM\b/i, models: "FlashSystem, SAN Volume Controller, DS8000" },
  { id: "hpe", label: "HPE", match: /^(3PARdata|HPE|HP|Nimble)\b/i, models: "3PAR·Primera·Alletra, MSA, Nimble" },
  { id: "hitachi", label: "Hitachi", match: /^HITACHI\b/i, models: "VSP" },
  { id: "pure", label: "Pure Storage", match: /^PURE\b/i, models: "FlashArray" },
]

export const vendorOf = (vend: string | undefined): VendorId => VENDOR_MATCH.find(v => v.match.test((vend || "").trim()))?.id || "default"

// ---------- multipath.conf (사용자가 넣은 제조사 권장값) ----------

/** 사용자가 넣을 수 있는 최상위 구역 · 그 안의 하위 구역 */
const MP_SECTIONS: Record<string, string[]> = { defaults: [], devices: ["device"], blacklist: ["device"], blacklist_exceptions: ["device"], overrides: [] }
/** 넣지 않는 항목 — 프로그램 실행(*_callout)·다른 설정 폴더 읽기(config_dir) */
const MP_DENY = /callout$|^config_dir$/

/** 사용자가 넣은 설정 검사·정리. 구역 밖의 device { … } (제조사 문서에서 그대로 붙여 넣은 것·장비를 여러 개 넣은 것)는
 *  devices { } 안으로 모음 — 넣은 글에 devices 구역이 있으면 그 안 끝에, 없으면 맨 끝에 devices { } 를 새로 만듦.
 *  한 줄에 하나씩: '구역 {', '}', '항목 값', 주석(#). 틀리면 { error, line(넣은 글의 줄 번호) } */
export function customMultipath(text: string): { conf: string } | { error: string; line?: number } {
  const src = String(text || "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(/\s+$/, "")
  if (!src.trim()) return { conf: "" }
  if (src.length > 16_000) return { error: "too-long" }
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(src)) return { error: "control" }
  const lines = src.split("\n")
  const out: string[] = []        // 구역 안에 있던 줄 (그대로)
  const loose: string[] = []      // 구역 밖 device 블록 (devices 안으로 옮길 줄)
  let devicesEnd = -1             // out 에서 첫 devices 구역을 닫는 '}' 의 위치
  const stack: string[] = []      // 열린 구역. 구역 밖 device 는 ["devices*", "device"]
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], l = raw.trim(), no = i + 1
    const inLoose = stack[0] === "devices*"
    const put = (s: string) => (inLoose ? loose.push("    " + s) : out.push(s))
    if (!l || l.startsWith("#")) { put(raw); continue }
    let m: RegExpExecArray | null
    if ((m = /^([a-z_]+)\s*\{$/.exec(l))) {
      const name = m[1]
      if (stack.length === 0 && name === "device") { stack.push("devices*", "device"); loose.push("    " + raw); continue }
      const parent = stack[0] === "devices*" ? "devices" : stack[0]
      const ok = stack.length === 0 ? name in MP_SECTIONS : stack.length === 1 ? MP_SECTIONS[parent].includes(name) : false
      if (!ok) return { error: "section", line: no }
      stack.push(name); put(raw); continue
    }
    if (l === "}") {
      if (!stack.length) return { error: "brace", line: no }
      const closed = stack.pop()
      put(raw)
      if (stack.length === 1 && stack[0] === "devices*") stack.pop()          // 구역 밖 device 블록 끝
      else if (!stack.length && closed === "devices" && devicesEnd < 0) devicesEnd = out.length - 1
      continue
    }
    if ((m = /^([a-z_]+)\s+(\S.*)$/.exec(l))) {
      if (!stack.length) return { error: "outside", line: no }
      if (MP_DENY.test(m[1])) return { error: "denied", line: no }
      put(raw); continue
    }
    return { error: "syntax", line: no }
  }
  if (stack.length) return { error: "brace" }
  if (loose.length) {
    if (devicesEnd >= 0) out.splice(devicesEnd, 0, ...loose)
    else out.push("devices {", ...loose, "}")
  }
  return { conf: out.join("\n").replace(/^\n+|\n+$/g, "") }
}

/** /etc/multipath.conf 내용 — 기본값은 건드리지 않음(find_multipaths strict), 관리자가 넣은 제조사 권장값만 (customMultipath 로 검사한 것) */
export function multipathConf(custom: string): string {
  const lines = [
    "# MOAVI 공유 스토리지 설정 — Proxmox VE 위키 'Multipath' 방식",
    "#  find_multipaths 는 기본값(strict): /etc/multipath/wwids 에 등록한 LUN 만 멀티패스로 묶음 (등록: multipath -a <WWID>)",
    "#  장치 이름은 WWID (모든 노드에서 같음). 설정은 클러스터 노드마다 같게 둠",
    custom ? "#  아래는 관리자가 넣은 제조사 권장값" : "#  제조사 권장값 없음 — multipath-tools 내장 기본값(hwtable) 사용",
    "#  실제 적용 값 확인: multipathd show config",
  ]
  if (custom) lines.push(custom)
  return lines.join("\n") + "\n"
}

/** 노드에 이미 있는 멀티패스 설정 (읽기만) — /etc/multipath.conf 내용(32KB 까지)·체크섬·수정 시각, conf.d 파일,
 *  실제 적용 값(multipathd show config) 중 이 SAN 장비(vendor) 의 device 항목 */
export function mpCurrentCmd(vendors: string[]): string {
  const pat = [...new Set(vendors.map(v => String(v).trim().toUpperCase()).filter(v => /^[A-Z0-9_-]{1,16}$/.test(v)))].join("|")
  return `
F=/etc/multipath.conf
echo "@@file"
if [ -f $F ]; then echo "exists=1"; echo "size=$(stat -c %s $F)"; echo "mtime=$(stat -c %Y $F)"; echo "sum=$(sha256sum $F | cut -c1-16)"; else echo "exists=0"; fi
echo "active=$(systemctl is-active multipathd 2>/dev/null)"
echo "@@confd"
ls -1 /etc/multipath/conf.d/*.conf 2>/dev/null
echo "@@content"
[ -f $F ] && head -c 32768 $F
echo
echo "@@effective"
${pat ? `{ multipathd show config 2>/dev/null || multipath -t 2>/dev/null; } | awk -v pat='${pat}' '
/^[ \\t]*device[ \\t]*\\{/ { inb = 1; buf = $0; hit = 0; next }
inb { buf = buf "\\n" $0; if ($1 == "vendor" && toupper($0) ~ pat) hit = 1; if ($0 ~ /^[ \\t]*\\}/) { if (hit) print buf; inb = 0 } }'` : ":"}
echo "@@end"
`
}

export type MpCurrent = { exists: boolean; size: number; mtime: number; sum: string; active: boolean; confd: string[]; content: string; truncated: boolean; moavi: boolean; effective: string }

export function parseMpCurrent(out: string): MpCurrent {
  const sec = (name: string) => { const m = new RegExp(`^@@${name}\\n([\\s\\S]*?)^@@\\w+$`, "m").exec(out.replace(/\r/g, "")); return m ? m[1].replace(/\n$/, "") : "" }
  const file = sec("file")
  const kv = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(file)?.[1]?.trim() || ""
  const exists = kv("exists") === "1"
  const size = Number(kv("size") || 0)
  const content = exists ? sec("content").replace(/\s+$/, "") : ""
  return {
    exists, size, mtime: Number(kv("mtime") || 0), sum: kv("sum"), active: kv("active") === "active",
    confd: sec("confd").split("\n").map(s => s.trim()).filter(Boolean),
    content, truncated: size > 32768, moavi: /MOAVI/.test(content),
    effective: sec("effective").trim(),
  }
}

// ---------- 상태 조회 (읽기만) ----------

/** 노드 하나의 SAN 상태 — 구역 표시(@@이름) + 내용 */
export const STATUS_CMD = [
  `echo "@@fc"`,
  `for h in /sys/class/fc_host/host*; do [ -d "$h" ] || continue; n=$(basename $h); echo "$n|$(cat $h/port_name 2>/dev/null)|$(cat $h/node_name 2>/dev/null)|$(cat $h/port_state 2>/dev/null)|$(cat $h/speed 2>/dev/null)|$(cat /sys/class/scsi_host/$n/proc_name 2>/dev/null)"; done`,
  `echo "@@iqn"`,
  `grep -h '^InitiatorName=' /etc/iscsi/initiatorname.iscsi 2>/dev/null | head -1`,
  `echo "@@iscsi"`,
  `command -v iscsiadm >/dev/null 2>&1 && iscsiadm -m session 2>/dev/null`,
  `echo "@@mp"`,
  `echo "installed=$(command -v multipath >/dev/null 2>&1 && echo 1 || echo 0)"`,
  `echo "active=$(systemctl is-active multipathd 2>/dev/null)"`,
  `echo "conf=$([ -f /etc/multipath.conf ] && echo 1 || echo 0)"`,
  `echo "moavi=$(grep -c 'MOAVI' /etc/multipath.conf 2>/dev/null)"`,
  `echo "boot=$(dpkg-query -W -f='\${Status}' multipath-tools-boot 2>/dev/null | grep -c 'install ok installed')"`,
  `echo "@@wwids"`,
  `grep -v '^#' /etc/multipath/wwids 2>/dev/null | tr -d '/'`,
  `echo "@@root"`,
  `for src in $(findmnt -nro SOURCE / /boot /boot/efi 2>/dev/null); do lsblk -s -nro NAME,TYPE "$src" 2>/dev/null | awk '$2=="disk"{print $1}'; done | sort -u`,
  `echo "@@disks"`,
  `for p in /sys/block/sd*; do [ -e "$p" ] || continue; d=$(basename $p); t=$(lsblk -dno TRAN /dev/$d 2>/dev/null); case "$t" in fc|iscsi|sas) w=$(/lib/udev/scsi_id -g -u -d /dev/$d 2>/dev/null || /usr/lib/udev/scsi_id -g -u -d /dev/$d 2>/dev/null); echo "$d|$t|$w|$(cat $p/size 2>/dev/null)|$(cat $p/device/vendor 2>/dev/null | tr -s ' ')|$(cat $p/device/model 2>/dev/null | tr -s ' ')";; esac; done`,
  `echo "@@maps"`,
  `command -v multipathd >/dev/null 2>&1 && multipathd show maps json 2>/dev/null`,
  `echo "@@lsblk"`,
  `lsblk -J -b -o NAME,TYPE,SIZE,WWN,VENDOR,MODEL,TRAN,FSTYPE,MOUNTPOINT 2>/dev/null`,
  `echo "@@pvs"`,
  `pvs --noheadings --separator '|' --units b --nosuffix -o pv_name,vg_name,pv_size,pv_free 2>/dev/null`,
  `echo "@@vgs"`,
  `vgs --noheadings --separator '|' --units b --nosuffix -o vg_name,vg_size,vg_free 2>/dev/null`,
  `echo "@@end"`,
].join("\n")

export type FcHba = { host: string; wwpn: string; wwnn: string; state: string; speed: string; driver: string }
export type IscsiSession = { portal: string; target: string }
export type MpPath = { dev: string; state: string; checker: string; hcil: string }
/** 멀티패스로 아직 묶이지 않은 SAN 디스크(경로 하나 = sd 장치 하나) */
export type SanDisk = { dev: string; tran: string; wwid: string; sizeBytes: number; vendor: string; model: string }
export type MpMap = { name: string; wwid: string; sizeBytes: number; vendor: string; product: string; vendorId: VendorId; paths: MpPath[]; active: number; failed: number }
export type NodeSan = {
  node: string
  ssh: boolean
  error?: string
  fc: FcHba[]
  iqn: string
  iscsi: IscsiSession[]
  multipath: { installed: boolean; active: boolean; conf: boolean; moavi: boolean; boot: boolean }
  maps: MpMap[]
  /** 멀티패스 장치가 아닌 SAN 디스크 (OS 디스크 제외) — 등록 후보 */
  disks: SanDisk[]
  /** /etc/multipath/wwids 에 등록된 WWID */
  wwids: string[]
  /** 멀티패스 장치별 사용 여부 — 공유 LVM 만들기에서 막는 이유 */
  inUse: Record<string, string>
  vgs: { name: string; sizeBytes: number; freeBytes: number }[]
}

function sections(out: string): Record<string, string> {
  const r: Record<string, string> = {}
  let cur = ""
  for (const line of (out || "").split("\n")) {
    const m = /^@@(\w+)$/.exec(line.trim())
    if (m) { cur = m[1]; r[cur] = ""; continue }
    if (cur) r[cur] += line + "\n"
  }
  return r
}

const wwpnFmt = (v: string) => {
  const h = (v || "").replace(/^0x/i, "").toLowerCase()
  return /^[0-9a-f]{16}$/.test(h) ? h.match(/../g)!.join(":") : v
}

/** "2.0G" / "1.5T" 같은 multipathd 크기 → 바이트 (대략) */
function sizeToBytes(v: any): number {
  if (typeof v === "number") return v
  const m = /^([\d.]+)\s*([KMGTP]?)/i.exec(String(v || ""))
  if (!m) return 0
  const mul: Record<string, number> = { "": 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4, P: 1024 ** 5 }
  return Math.round(parseFloat(m[1]) * (mul[m[2].toUpperCase()] || 1))
}

type Blk = { name: string; type: string; size: number; wwn?: string; vendor?: string; model?: string; tran?: string; fstype?: string; mountpoint?: string; children?: Blk[] }

export function parseStatus(node: string, out: string): NodeSan {
  const s = sections(out)
  const fc: FcHba[] = (s.fc || "").split("\n").filter(Boolean).map(l => {
    const [host, wwpn, wwnn, state, speed, driver] = l.split("|")
    return { host, wwpn: wwpnFmt(wwpn), wwnn: wwpnFmt(wwnn), state: state || "", speed: speed || "", driver: driver || "" }
  })
  const iqn = ((s.iqn || "").trim().split("=")[1] || "").trim()
  // tcp: [1] 10.0.0.1:3260,1 iqn.2010-06.com.purestorage:flasharray.xxx (non-flash)
  const iscsi: IscsiSession[] = (s.iscsi || "").split("\n").map(l => /\]\s+(\S+?),\d+\s+(\S+)/.exec(l)).filter(Boolean).map(m => ({ portal: m![1], target: m![2] }))
  const kv: Record<string, string> = {}
  for (const l of (s.mp || "").split("\n")) { const i = l.indexOf("="); if (i > 0) kv[l.slice(0, i)] = l.slice(i + 1).trim() }

  const maps: MpMap[] = []
  try {
    const j = JSON.parse((s.maps || "").trim() || "{}")
    for (const m of j.maps || []) {
      const paths: MpPath[] = []
      for (const g of m.path_groups || []) for (const p of g.paths || []) {
        paths.push({ dev: p.dev, state: p.dm_st || p.dev_st || "", checker: p.chk_st || "", hcil: p.hcil || "" })
      }
      const active = paths.filter(p => /active/i.test(p.state) && !/faulty|failed/i.test(p.checker)).length
      maps.push({
        name: m.name, wwid: m.uuid || m.name, sizeBytes: sizeToBytes(m.size), vendor: (m.vend || "").trim(), product: (m.prod || "").trim(),
        vendorId: vendorOf(m.vend), paths, active, failed: paths.length - active,
      })
    }
  } catch { /* multipathd 가 없거나 오래된 버전 */ }

  // 사용 중 검사: 장치 아래 파티션·파일 시스템·마운트·PV
  const inUse: Record<string, string> = {}
  let blk: Blk[] = []
  try { blk = JSON.parse((s.lsblk || "").trim() || "{}").blockdevices || [] } catch {}
  const pvs = (s.pvs || "").split("\n").map(l => l.trim()).filter(Boolean).map(l => { const [pv, vg] = l.split("|"); return { pv: pv.trim(), vg: (vg || "").trim() } })
  const walk = (b: Blk) => {
    if (b.type === "mpath") {
      const why = b.fstype ? `${b.fstype}` : b.mountpoint ? `mount ${b.mountpoint}` : (b.children || []).length ? "partition" : ""
      if (why) inUse[b.name] = why
    }
    for (const c of b.children || []) walk(c)
  }
  blk.forEach(walk)
  // multipathd JSON 의 size 를 못 읽은 장치(0)는 lsblk 의 mpath 장치 크기(바이트)로 채움
  const mpSize: Record<string, number> = {}
  const sizeWalk = (b: Blk) => { if (b.type === "mpath" && Number(b.size) > 0) mpSize[b.name] = Number(b.size); (b.children || []).forEach(sizeWalk) }
  blk.forEach(sizeWalk)
  for (const m of maps) if (!m.sizeBytes && mpSize[m.name]) m.sizeBytes = mpSize[m.name]
  for (const p of pvs) {
    const name = p.pv.replace(/^\/dev\/mapper\//, "")
    if (maps.some(m => m.name === name)) inUse[name] = p.vg ? `LVM VG ${p.vg}` : "LVM PV"
  }
  const vgs = (s.vgs || "").split("\n").map(l => l.trim()).filter(Boolean).map(l => { const [n, sz, fr] = l.split("|"); return { name: n.trim(), sizeBytes: Number(sz) || 0, freeBytes: Number(fr) || 0 } })

  const lines = (k: string) => (s[k] || "").split("\n").map(l => l.trim()).filter(Boolean)
  const rootDisks = new Set(lines("root"))
  const inMaps = new Set(maps.flatMap(m => m.paths.map(p => p.dev)))
  // 로컬 디스크는 SAN 후보에서 뺌: 이미 쓰는 디스크(파티션·파일 시스템·마운트·LVM — Ceph OSD 포함)와
  //  SATA 디스크(제조사 'ATA' — SAS 컨트롤러에 꽂힌 로컬 디스크, SAN 어레이 LUN 은 ATA 로 나오지 않음)
  //  한 노드에서만 보이는 SAS 디스크는 route.ts 에서 뺌 (공유 SAS 는 두 노드 이상에서 보임)
  const usedDev = new Set(blk.filter(b => b.type === "disk" && (b.fstype || b.mountpoint || (b.children || []).length)).map(b => b.name))
  const localDisk = (d: { dev: string; vendor: string }) => usedDev.has(d.dev) || /^ATA$/i.test(d.vendor.trim())
  const disks: SanDisk[] = lines("disks").map(l => {
    const [dev, tran, wwid, sectors, vendor, model] = l.split("|")
    return { dev, tran, wwid: (wwid || "").trim(), sizeBytes: (Number(sectors) || 0) * 512, vendor: (vendor || "").trim(), model: (model || "").trim() }
  }).filter(d => d.wwid && !rootDisks.has(d.dev) && !inMaps.has(d.dev) && !localDisk(d))

  return {
    node, ssh: true, fc, iqn, iscsi,
    multipath: { installed: kv.installed === "1", active: kv.active === "active", conf: kv.conf === "1", moavi: Number(kv.moavi || 0) > 0, boot: kv.boot === "1" },
    maps, inUse, vgs, disks, wwids: lines("wwids"),
  }
}

// ---------- 변경 명령 ----------

/** 재스캔 — SCSI host 스캔(새 LUN), 장치 크기 다시 읽기, iSCSI 세션 재스캔, 멀티패스 다시 읽기·크기 갱신 (LIP 같은 링크 리셋은 하지 않음) */
export const RESCAN_CMD = [
  `for h in /sys/class/scsi_host/host*/scan; do echo "- - -" > "$h" 2>/dev/null; done`,
  `for d in /sys/block/sd*/device/rescan; do [ -f "$d" ] && echo 1 > "$d" 2>/dev/null; done`,
  `command -v iscsiadm >/dev/null 2>&1 && iscsiadm -m session --rescan >/dev/null 2>&1`,
  `sleep 2`,
  `if command -v multipathd >/dev/null 2>&1 && systemctl is-active -q multipathd; then multipathd reconfigure >/dev/null 2>&1; sleep 2; for m in $(multipathd show maps raw format "%n" 2>/dev/null); do multipathd resize map "$m" >/dev/null 2>&1; done; fi`,
  `echo RESCAN_OK`,
].join("\n")

/** WWID 형식 (scsi_id 결과: 3 + NAA 16·32 자리 16진수 등) */
export const isWwid = (v: string) => /^[A-Za-z0-9][A-Za-z0-9_.:-]{5,127}$/.test(v)

// FC HBA 가 있으면 initramfs 다시 만들기 (Proxmox 위키: FC·SAS LUN 은 multipath-tools-boot + update-initramfs)
const INITRAMFS = `if ls /sys/class/fc_host/host* >/dev/null 2>&1 && dpkg-query -W -f='\${Status}' multipath-tools-boot 2>/dev/null | grep -q 'install ok installed'; then update-initramfs -u -k all >/tmp/moavi-initramfs.log 2>&1 && echo INITRAMFS=1 || echo INITRAMFS=fail; fi`

/** 멀티패스 설정 적용 — 노드 한 대. 성공하면 MP_OK, 실패하면 MP_FAIL:이유 (기존 설정 백업, 문법 오류면 되돌림)
 *  iscsiTimeout: iSCSI 경로 전환 대기 replacement_timeout 15초 (Proxmox 위키 권장, 기본 120초) — 새 세션부터 적용 */
export function multipathApplyCmd(conf: string, keepExisting: boolean, iscsiTimeout: boolean): string {
  const b64 = Buffer.from(conf, "utf8").toString("base64")
  const keep = keepExisting ? 1 : 0
  return `
export DEBIAN_FRONTEND=noninteractive
if ! command -v multipath >/dev/null 2>&1; then
  apt-get install -y multipath-tools >/tmp/moavi-mp-install.log 2>&1 || { echo "MP_FAIL:install"; tail -n 5 /tmp/moavi-mp-install.log; exit 0; }
fi
if ls /sys/class/fc_host/host* >/dev/null 2>&1 && ! dpkg-query -W -f='\${Status}' multipath-tools-boot 2>/dev/null | grep -q 'install ok installed'; then
  apt-get install -y multipath-tools-boot >>/tmp/moavi-mp-install.log 2>&1 && echo "BOOT=installed" || echo "BOOT=fail"
fi
TS=$(date +%Y%m%d-%H%M%S)
WRITE=1
if [ -f /etc/multipath.conf ]; then
  if [ "${keep}" = 1 ]; then echo "MP_KEEP"; WRITE=0; else cp -p /etc/multipath.conf /etc/multipath.conf.moavi-$TS; echo "BACKUP=/etc/multipath.conf.moavi-$TS"; fi
fi
if [ "$WRITE" = 1 ]; then
  echo ${b64} | base64 -d > /etc/multipath.conf
  # 문법 검사 — 설정을 읽을 때 오류가 나면 이전 설정으로 되돌림 (없던 파일이면 지움)
  if multipath -t 2>&1 >/dev/null | grep -qiE 'error|invalid|unknown|missing'; then
    if [ -f /etc/multipath.conf.moavi-$TS ]; then cp -p /etc/multipath.conf.moavi-$TS /etc/multipath.conf; else rm -f /etc/multipath.conf; fi
    echo "MP_FAIL:config"; exit 0
  fi
fi
if [ "${iscsiTimeout ? 1 : 0}" = 1 ] && [ -f /etc/iscsi/iscsid.conf ]; then
  cp -n /etc/iscsi/iscsid.conf /etc/iscsi/iscsid.conf.moavi-$TS
  if grep -qE '^[#[:space:]]*node.session.timeo.replacement_timeout' /etc/iscsi/iscsid.conf; then
    sed -i -E 's/^[#[:space:]]*node.session.timeo.replacement_timeout[[:space:]]*=.*/node.session.timeo.replacement_timeout = 15/' /etc/iscsi/iscsid.conf
  else
    echo 'node.session.timeo.replacement_timeout = 15' >> /etc/iscsi/iscsid.conf
  fi
  command -v iscsiadm >/dev/null 2>&1 && iscsiadm -m node -o update -n node.session.timeo.replacement_timeout -v 15 >/dev/null 2>&1
  echo "ISCSI_TIMEOUT=15"
fi
systemctl enable multipathd >/dev/null 2>&1
systemctl restart multipathd || { echo "MP_FAIL:service"; exit 0; }
sleep 2
multipath -r >/dev/null 2>&1
${INITRAMFS}
echo "MAPS=$(multipathd show maps raw format '%n' 2>/dev/null | wc -l)"
echo MP_OK
`
}

/** LUN 을 멀티패스로 쓰도록 WWID 등록 (Proxmox 위키: multipath -a WWID → multipath -r) — 노드 한 대 */
export function registerWwidsCmd(wwids: string[]): string {
  if (!wwids.length || !wwids.every(isWwid)) throw new Error("invalid wwid")
  return `
command -v multipath >/dev/null 2>&1 || { echo "REG_FAIL:nomultipath"; exit 0; }
${wwids.map(w => `multipath -a '${w}' >/dev/null 2>&1 || echo "REG_WARN=${w}"`).join("\n")}
multipath -r >/dev/null 2>&1
sleep 2
${INITRAMFS}
echo "MAPS=$(multipathd show maps raw format '%n' 2>/dev/null | wc -l)"
echo REG_OK
`
}

/** 공유 LVM — 노드 한 대에서 PV·VG 만들기. 실행 직전에 한 번 더 사용 중인지 확인 */
export function lvmCreateCmd(map: string, vg: string): string {
  if (!isMapName(map) || !isVgName(vg)) throw new Error("invalid name")
  const dev = `/dev/mapper/${map}`
  return `
D='${dev}'
[ -b "$D" ] || { echo "LVM_FAIL:nodev"; exit 0; }
if vgs --noheadings -o vg_name 2>/dev/null | awk '{print $1}' | grep -qx '${vg}'; then echo "LVM_FAIL:vgexists"; exit 0; fi
if pvs --noheadings -o pv_name 2>/dev/null | awk '{print $1}' | grep -qx "$D"; then echo "LVM_FAIL:inuse"; exit 0; fi
if [ -n "$(lsblk -nro FSTYPE "$D" 2>/dev/null | grep -v '^$')" ] || [ "$(lsblk -nro NAME "$D" 2>/dev/null | wc -l)" -gt 1 ]; then echo "LVM_FAIL:inuse"; exit 0; fi
if command -v wipefs >/dev/null 2>&1 && [ -n "$(wipefs -n "$D" 2>/dev/null | tail -n +2)" ]; then echo "LVM_FAIL:signature"; exit 0; fi
pvcreate "$D" >/tmp/moavi-lvm.log 2>&1 || { echo "LVM_FAIL:pvcreate"; tail -n 5 /tmp/moavi-lvm.log; exit 0; }
vgcreate '${vg}' "$D" >>/tmp/moavi-lvm.log 2>&1 || { echo "LVM_FAIL:vgcreate"; tail -n 5 /tmp/moavi-lvm.log; exit 0; }
echo LVM_OK
`
}

/** 다른 노드에서 새 VG 를 보이게 */
export const PVSCAN_CMD = `pvscan --cache >/dev/null 2>&1; vgscan >/dev/null 2>&1; vgs --noheadings -o vg_name 2>/dev/null | awk '{print $1}'`

/** LUN 을 키운 뒤 PV 확장 — 노드 한 대에서만 (다른 노드는 pvscan) */
export function pvResizeCmd(map: string): string {
  if (!isMapName(map)) throw new Error("invalid name")
  return `
D='/dev/mapper/${map}'
[ -b "$D" ] || { echo "PV_FAIL:nodev"; exit 0; }
multipathd resize map '${map}' >/dev/null 2>&1
pvresize "$D" >/tmp/moavi-pv.log 2>&1 || { echo "PV_FAIL:pvresize"; tail -n 5 /tmp/moavi-pv.log; exit 0; }
echo PV_OK
`
}

// ---------- 공유 LVM 해제 (화면에서 사람이 할 때만) ----------
//  순서 (Red Hat 'Removing a storage device' 와 같은 흐름): Proxmox 스토리지 등록 해제 → VG·PV 지우기(노드 한 대)
//  → 모든 노드에서 멀티패스 장치 빼기(wwids 에서 빼고 flush, 경로 장치 삭제) → 관리자가 스토리지 어레이에서 LUN 매핑 해제 → 재스캔
//  논리 볼륨(VM 디스크)이 하나라도 있으면 멈춤 — LV 를 지우는 명령은 만들지 않음

/** VG 안의 논리 볼륨 이름 (읽기만) */
export function lvListCmd(vg: string): string {
  if (!isVgName(vg)) throw new Error("invalid name")
  return `vgs '${vg}' >/dev/null 2>&1 && echo VG=1 || echo VG=0; echo "@@lvs"; lvs --noheadings -o lv_name '${vg}' 2>/dev/null | awk '{print $1}'`
}

/** VG·PV 지우기 — 노드 한 대. LV 가 있으면 LVR_FAIL:haslv */
export function lvmRemoveCmd(vg: string, map: string): string {
  if (!isVgName(vg) || !isMapName(map)) throw new Error("invalid name")
  return `
VG='${vg}'; D='/dev/mapper/${map}'
vgs "$VG" >/dev/null 2>&1 || { echo "LVR_FAIL:novg"; exit 0; }
if [ "$(lvs --noheadings -o lv_name "$VG" 2>/dev/null | grep -c .)" != 0 ]; then echo "LVR_FAIL:haslv"; lvs --noheadings -o lv_name "$VG" 2>/dev/null | head -n 20; exit 0; fi
PVS=$(pvs --noheadings -o pv_name,vg_name 2>/dev/null | awk -v v="$VG" '$2==v{print $1}')
echo "$PVS" | grep -qx "$D" || { echo "LVR_FAIL:otherpv"; exit 0; }
[ "$(echo "$PVS" | grep -c .)" = 1 ] || { echo "LVR_FAIL:multipv"; exit 0; }
vgchange -an "$VG" >/tmp/moavi-lvm.log 2>&1
vgremove "$VG" >>/tmp/moavi-lvm.log 2>&1 || { echo "LVR_FAIL:vgremove"; tail -n 5 /tmp/moavi-lvm.log; exit 0; }
pvremove "$D" >>/tmp/moavi-lvm.log 2>&1 || { echo "LVR_FAIL:pvremove"; tail -n 5 /tmp/moavi-lvm.log; exit 0; }
echo LVR_OK
`
}

/** 멀티패스에서 LUN 빼기 — 노드마다. PV 로 쓰고 있으면 멈춤. wwids 에서 빼고 → 장치 flush → 경로(sd) 장치 삭제 → FC 면 initramfs */
export function lunReleaseCmd(map: string, wwid: string): string {
  if (!isMapName(map) || !isWwid(wwid)) throw new Error("invalid name")
  return `
M='${map}'; W='${wwid}'; D="/dev/mapper/$M"
command -v multipath >/dev/null 2>&1 || { echo "LR_FAIL:nomultipath"; exit 0; }
if pvs --noheadings -o pv_name 2>/dev/null | awk '{print $1}' | grep -qx "$D"; then echo "LR_FAIL:pv"; exit 0; fi
if [ -b "$D" ] && [ "$(lsblk -nro NAME "$D" 2>/dev/null | wc -l)" -gt 1 ]; then echo "LR_FAIL:holders"; exit 0; fi
SLAVES=""
if [ -b "$D" ]; then DM=$(basename "$(readlink -f "$D")"); SLAVES=$(ls /sys/block/$DM/slaves 2>/dev/null); fi
multipath -w "$W" >/dev/null 2>&1
if [ -b "$D" ]; then
  blockdev --flushbufs "$D" >/dev/null 2>&1
  multipath -f "$M" >/tmp/moavi-mp-flush.log 2>&1 || { multipath -a "$W" >/dev/null 2>&1; echo "LR_FAIL:flush"; tail -n 5 /tmp/moavi-mp-flush.log; exit 0; }
fi
for d in $SLAVES; do
  case "$d" in sd*) if [ -e "/sys/block/$d/device/delete" ]; then blockdev --flushbufs "/dev/$d" >/dev/null 2>&1; echo 1 > "/sys/block/$d/device/delete" && echo "DEL=$d"; fi ;; esac
done
${INITRAMFS}
echo LR_OK
`
}
