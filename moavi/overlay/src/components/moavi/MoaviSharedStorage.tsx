'use client'

// MOAVI 공유 스토리지 — 스토리지 화면(/storage/overview)의 관리 대화 상자 (한국어·영문)
//  components/moavi/MoaviStorageTabs.tsx 에서 열기: SAN 상태 | 공유 스토리지 추가 | 멀티패스 설정
//  ① SAN 상태: 노드별 FC HBA(WWPN 복사)·iSCSI 세션·멀티패스 경로·LUN, 끊긴 경로 강조, 재스캔 (GET/POST /api/v1/moavi/storage/san)
//  ② 공유 스토리지 추가: NFS · iSCSI · 공유 LVM(FC·iSCSI 멀티패스 장치) 마법사 (…/storage/shared, …/storage/san)
//  ③ 멀티패스 설정: 관리자가 제조사 문서의 권장값(device 항목)을 직접 넣음(비우면 기본값) → 미리보기 → 노드 한 대씩 적용
//  변경(등록·재스캔·설정)은 연결 관리 권한 — 권한이 없으면 서버가 거절하고 화면에 이유를 보여 줌
//  지우는 기능은 SAN 상태의 '공유 LVM 해제' 뿐 — 남은 VM 디스크(LV)가 있으면 서버가 거절. 계획: moavi/docs/shared-storage-wizard.md
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createContext, useContext, Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormControlLabel, InputLabel, LinearProgress,
  MenuItem, Radio, RadioGroup, Select, Step, StepLabel, Stepper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TextField, Tooltip, Typography,
} from '@mui/material'

const OpenMultipath = createContext<() => void>(() => {})

const TEXT = {
  ko: {
    conn: '클러스터 연결', refresh: '새로 고침', err: '오류',
    sshOff: '노드 SSH 꺼짐 — SAN 상태 조회 불가. 설정 > 연결에서 SSH 켜기 (NFS·iSCSI 등록은 SSH 불필요)',
    nodes: '노드', fc: 'FC HBA', iscsi: 'iSCSI', mp: '멀티패스', luns: 'LUN (멀티패스 장치)', noLun: '멀티패스 장치 없음. LUN 매핑·조닝 후 재스캔, 멀티패스 설정 창에서 설정 적용·LUN 등록.',
    wwpn: 'WWPN', state: '상태', speed: '속도', driver: '드라이버', copy: '복사', copied: '복사했습니다', iqn: '이니시에이터 IQN', sessions: '세션',
    mpInstalled: '설치', mpActive: '실행', mpConf: '설정 파일', none: '없음', yes: '예', no: '아니오',
    colDev: '장치 (WWID)', colSize: '크기', colVendor: '제조사·모델', colPaths: '경로 (노드별 정상/전체)', colUse: '사용', allNodes: '모든 노드', notAll: '일부 노드만', free: '비어 있음',
    rescan: '재스캔', rescanHelp: '새 LUN·확장 LUN 다시 읽기 (SCSI·iSCSI 재스캔, 멀티패스 크기 갱신). 링크 리셋 없음.',
    rescanDone: '재스캔을 마쳤습니다', failedPaths: (n: number) => `끊긴 경로 ${n}개`, nodeErr: '읽기 실패',
    pickType: '유형', nfs: 'NFS', nfsDesc: '리눅스 NFS 서버·NAS 의 공유 폴더', iscsiT: 'iSCSI 타깃', iscsiDesc: '포털의 타깃에 모든 노드 로그인 (위에 공유 LVM)', lvm: '공유 LVM', lvmDesc: 'FC·iSCSI 멀티패스 장치에 VG 생성, 모든 노드 공유 (HA·라이브 마이그레이션)',
    stepType: '유형', stepConn: '연결 정보', stepPick: '대상 선택', stepOpt: '옵션', stepRun: '확인·실행',
    server: 'NFS 서버 주소', portal: '포털 주소 (IP 또는 IP:포트)', scanNode: '찾을 노드', scan: '찾기', exports: '내보내기', targets: '타깃', noResult: '찾은 항목이 없습니다',
    storageId: '스토리지 ID', storageIdHelp: '영문 소문자로 시작 (예: san-lvm1, nfs-backup)', content: '콘텐츠', useNodes: '사용할 노드 (비우면 모든 노드)', nfsVer: 'NFS 버전', auto: '자동',
    device: '멀티패스 장치', vg: 'VG 이름', createNode: 'PV·VG 를 만들 노드', confirmType: (n: string) => `확인을 위해 장치 이름을 입력하세요: ${n}`,
    volumeChain: '볼륨 체인 스냅샷 (Proxmox VE 9 이상 · 기술 미리보기 · 운영 비권장)',
    lvmWarn: '선택 장치에 PV·VG 새로 생성. 데이터(파티션·파일 시스템·LVM 흔적)가 있으면 중단.',
    notAllNodes: '모든 노드에 보이는 장치만 선택 가능', inUse: '사용 중',
    back: '이전', next: '다음', run: '실행', running: '실행 중…', done: '완료', again: '다른 스토리지 추가',
    preview: '실행할 작업', resultNodes: '노드별 결과', active: '활성', inactive: '비활성',
    iscsiNote: '모든 노드가 이 타깃에 로그인. 포털이 여러 개(경로 이중화)여도 모든 포털에 로그인하므로 하나만 등록. 등록 후 SAN 상태에서 멀티패스 장치 확인 → 공유 LVM 생성.',
    chapNote: 'CHAP 인증 타깃은 현재 노드에서 직접 설정 필요.',
    keep: '기존 /etc/multipath.conf 가 있으면 그대로 둠', applyNodes: '적용할 노드',
    mpStep1: '1. 멀티패스 설정 적용', mpStep2: '2. 멀티패스로 쓸 LUN 등록',
    iscsiTimeout: 'iSCSI 경로 전환 대기 15초 (Proxmox 권장, 기본 120초 — 새 세션부터)', iscsiNone: '지금 iSCSI 세션 없음', iscsiTimeoutDone: 'iSCSI 15초',
    initramfsFail: 'initramfs 다시 만들기 실패',
    registerHelp: '등록한 LUN 만 멀티패스로 묶음 (find_multipaths strict, Proxmox 권장). 숫자는 노드별 경로 수 — 모든 노드 2개 이상이면 이중화. 등록은 모든 노드에 함께.',
    noCandidates: '등록할 LUN 없음 (모두 멀티패스 장치이거나 SAN 디스크 없음 — LUN 매핑·조닝 후 재스캔).', registered: '등록됨',
    register: (n: number) => `선택한 LUN ${n}개 모든 노드에 등록`,
    previewBtn: '설정 미리보기', apply: '노드 한 대씩 적용', mpHelp: 'Proxmox VE 위키 방식: 기본값 유지(find_multipaths strict). 제조사 권장값은 스토리지 제조사 문서(호스트 연결 가이드)의 device 항목을 아래에 그대로 붙여 넣기 — 비우면 multipath-tools 내장 기본값. FC 가 있으면 multipath-tools-boot 설치·initramfs 재생성. 기존 설정은 날짜 붙여 백업, 문법 오류면 되돌림, 노드 실패 시 중단.',
    mpStopped: '실패 노드에서 중단. 원인 해결 후 남은 노드에 다시 적용.', backup: '백업',
    custom: '제조사 권장 설정 (선택)', customHelp: "예: device { … } 블록. 구역은 defaults · devices · blacklist · blacklist_exceptions · overrides, 한 줄에 '항목 값' 하나씩.",
    template: (v: string) => `${v} 빈 틀 넣기`, templateNote: '# 제조사 문서의 권장값을 여기에 (예: path_grouping_policy, path_checker, no_path_retry …)',
    cur: '노드의 현재 설정', curCheck: '다시 확인', curChecking: '노드 설정 읽는 중…',
    curNone: '어느 노드에도 /etc/multipath.conf 가 없습니다 — 적용하면 새로 만듭니다.',
    curSame: (moavi: boolean) => `모든 노드에 같은 /etc/multipath.conf 가 있습니다 (${moavi ? 'MOAVI 가 만든 설정' : '직접 만든 설정'}). 내용을 확인하고 그대로 둘지 정하세요.`,
    curDiff: '노드마다 /etc/multipath.conf 가 다릅니다 (없거나 내용이 다름). 클러스터 노드는 같은 설정이어야 합니다 — 내용을 비교한 뒤 하나로 맞추세요.',
    curFile: '설정 파일', curNoFile: '없음', curModified: '수정', curMoavi: 'MOAVI', curManual: '직접 작성', curConfd: '추가 설정 파일 (conf.d)',
    curEffective: '실제 적용 값 — 이 SAN 장비 항목 (multipathd show config)', curEffectiveNone: '이 장비 항목 없음 (내장 기본값에도 없음)',
    curTruncated: '32KB 까지만 표시', curLoad: '현재 설정 불러오기', curWriter: '작성',
    howItWorks: '동작 방식', mpLead: '노드의 기존 설정을 확인하고, 유지하거나 제조사 권장값으로 바꾼 뒤 노드 한 대씩 적용합니다.',
    modeTitle: '적용 방식', modeKeep: '기존 설정 유지 (권장)', modeReplace: '새 설정으로 교체',
    templates: '장비별 빈 틀:', customPlaceholder: ['비워 두면 multipath-tools 내장 기본값을 씁니다.', '', '제조사 호스트 연결 가이드의 device 항목을 붙여 넣으세요. 예)', 'device {', '    vendor "VENDOR"', '    product "PRODUCT"', '    ...', '}'].join('\n'),
    optsTitle: '옵션 · 적용할 노드', reviewApply: '확인 후 적용', reviewNote: '적용 전에 만들 설정과 대상 노드를 한 번 더 보여 줍니다.',
    confirmTitle: '멀티패스 설정 적용', oneByOne: '한 대씩 적용, 실패하면 그 노드에서 멈춤', confirmKeep: '기존 /etc/multipath.conf 는 그대로 둡니다. 패키지 설치·서비스 켜기·(선택) iSCSI 설정만 합니다.', cancel: '취소', curView: '내용 보기', curHide: '접기', curNotRunning: 'multipathd 꺼짐',
    keepOn: '/etc/multipath.conf 는 건드리지 않음. 패키지·서비스·iSCSI 설정만 점검.',
    keepOff: '기존 파일을 날짜 붙여 백업한 뒤 새 설정으로 교체. 문법 오류면 자동으로 되돌림.',
    remove: '해제', removeTitle: (n: string) => `공유 LVM 해제 — ${n}`, removeChecking: '점검 중…',
    removeOrder: '순서: ① Proxmox 스토리지 등록 해제 → ② VG·PV 지우기 → ③ 모든 노드에서 멀티패스 장치 빼기 → ④ 스토리지 어레이에서 LUN 매핑 해제(관리자) → ⑤ 재스캔',
    removeLvs: (n: number, l: string) => `VM 디스크 등 논리 볼륨 ${n}개가 남아 있어 해제할 수 없습니다: ${l}. VM 을 다른 스토리지로 옮기거나 디스크를 정리한 뒤 다시 하세요.`,
    removeOther: 'LVM 이 아닌 용도(파티션·파일 시스템)로 쓰는 장치라 여기서 해제하지 않습니다.',
    removeStorage: (l: string) => `① Proxmox 스토리지 등록 해제: ${l}`, removeVg: (v: string) => `② VG ${v} 와 PV 지우기 (LUN 의 LVM 정보 삭제)`,
    releaseLun: '③ 모든 노드에서 멀티패스 장치 빼기 (그 뒤 어레이에서 LUN 매핑 해제)', removeUnreachable: (n: string) => `응답하지 않는 노드: ${n} — ③ 은 모든 노드가 응답할 때만`,
    removeConfirm: (n: string) => `확인을 위해 입력: ${n}`, removeRun: '해제 실행', removeDone: '해제했습니다.',
    removeNext: '다음: 스토리지 어레이에서 이 LUN 의 호스트 매핑을 해제한 뒤 SAN 상태에서 재스캔. (매핑을 그대로 두면 재스캔 때 미등록 LUN 으로 다시 보임 — 멀티패스로는 묶이지 않음)',
    stepStorage: '스토리지 등록 해제', stepVg: 'VG·PV 삭제', stepLun: '멀티패스 해제', deletedPaths: '경로 장치 삭제', close: '닫기',
    noConn: 'Proxmox VE 연결이 없습니다.',
    newLuns: '멀티패스 미등록 LUN', newLunsHelp: '재스캔으로 보이는 SAN 디스크 중 아직 멀티패스로 묶지 않은 것. 등록하면 위 LUN 목록에 들어가고 공유 LVM 을 만들 수 있음.',
    mpNotReady: (n: string) => `멀티패스 설정이 적용되지 않은 노드: ${n} — 멀티패스 설정 창에서 먼저 적용`, goMp: '멀티패스 설정으로',
  },
  en: {
    conn: 'Cluster connection', refresh: 'Refresh', err: 'Error',
    sshOff: 'Node SSH is off — SAN status unavailable. Enable SSH in Settings > Connections (NFS and iSCSI work without SSH).',
    nodes: 'Nodes', fc: 'FC HBA', iscsi: 'iSCSI', mp: 'Multipath', luns: 'LUNs (multipath devices)', noLun: 'No multipath devices. Rescan after LUN mapping and zoning, then apply the setup and register the LUNs in the Multipath setup dialog.',
    wwpn: 'WWPN', state: 'State', speed: 'Speed', driver: 'Driver', copy: 'Copy', copied: 'Copied', iqn: 'Initiator IQN', sessions: 'Sessions',
    mpInstalled: 'Installed', mpActive: 'Running', mpConf: 'Config file', none: 'None', yes: 'Yes', no: 'No',
    colDev: 'Device (WWID)', colSize: 'Size', colVendor: 'Vendor / model', colPaths: 'Paths (healthy/total per node)', colUse: 'Use', allNodes: 'All nodes', notAll: 'Some nodes only', free: 'Free',
    rescan: 'Rescan', rescanHelp: 'Re-reads new and grown LUNs (SCSI and iSCSI rescan, multipath size update). No link reset is done.',
    rescanDone: 'Rescan finished', failedPaths: (n: number) => `${n} failed path${n === 1 ? '' : 's'}`, nodeErr: 'Read failed',
    pickType: 'Type', nfs: 'NFS', nfsDesc: 'Shared folder on a Linux NFS server or NAS', iscsiT: 'iSCSI target', iscsiDesc: 'Discover targets on a portal; every node logs in (shared LVM goes on top)', lvm: 'Shared LVM', lvmDesc: 'Create a VG on an FC/iSCSI multipath device shared by all nodes (HA, live migration)',
    stepType: 'Type', stepConn: 'Connection', stepPick: 'Select', stepOpt: 'Options', stepRun: 'Review & run',
    server: 'NFS server address', portal: 'Portal address (IP or IP:port)', scanNode: 'Scan from node', scan: 'Scan', exports: 'Exports', targets: 'Targets', noResult: 'Nothing found',
    storageId: 'Storage ID', storageIdHelp: 'Starts with a lowercase letter (e.g. san-lvm1, nfs-backup)', content: 'Content', useNodes: 'Nodes (empty = all nodes)', nfsVer: 'NFS version', auto: 'Auto',
    device: 'Multipath device', vg: 'VG name', createNode: 'Node that creates the PV/VG', confirmType: (n: string) => `Type the device name to confirm: ${n}`,
    volumeChain: 'Enable volume-chain snapshots (Proxmox VE 9+ · technology preview · not for production)',
    lvmWarn: 'A new PV and VG will be created on the selected device. It stops if the device holds data (partition, file system or LVM signature).',
    notAllNodes: 'Only devices visible on every node can be selected', inUse: 'In use',
    back: 'Back', next: 'Next', run: 'Run', running: 'Running…', done: 'Done', again: 'Add another storage',
    preview: 'Actions', resultNodes: 'Result per node', active: 'Active', inactive: 'Inactive',
    iscsiNote: 'Every node logs in to this target, on all its portals, so register just one. Then check SAN status for the multipath device and create a shared LVM.',
    chapNote: 'Targets that need CHAP must currently be configured on the nodes directly.',
    keep: 'Keep an existing /etc/multipath.conf', applyNodes: 'Nodes',
    mpStep1: '1. Apply the multipath setup', mpStep2: '2. Register LUNs for multipath',
    iscsiTimeout: 'iSCSI path failover wait 15 s (Proxmox recommendation, default 120 s — applies to new iSCSI sessions)', iscsiNone: 'no iSCSI sessions now', iscsiTimeoutDone: 'iSCSI 15 s',
    initramfsFail: 'initramfs rebuild failed',
    registerHelp: 'Only registered LUNs are grouped (find_multipaths strict, Proxmox recommended). Numbers are paths per node — 2+ on every node means redundancy. Registers on every node.',
    noCandidates: 'No LUNs to register (all are multipath devices already, or no SAN disks are visible — rescan after LUN mapping and zoning).', registered: 'Registered',
    register: (n: number) => `Register ${n} selected LUN${n === 1 ? '' : 's'} on every node`,
    previewBtn: 'Preview config', apply: 'Apply node by node', mpHelp: "Proxmox VE wiki approach: defaults kept (find_multipaths strict). For vendor-recommended values, paste the device section from your storage vendor's host connectivity guide below — leave it empty for the multipath-tools built-in defaults. With FC, installs multipath-tools-boot and rebuilds initramfs. Backs up the existing config with a date, restores it on a syntax error, stops at the first failed node.",
    mpStopped: 'Stopped at the failed node. Fix the cause and apply to the remaining nodes again.', backup: 'Backup',
    custom: 'Vendor-recommended settings (optional)', customHelp: "e.g. a device { … } block. Sections: defaults, devices, blacklist, blacklist_exceptions, overrides; one 'key value' per line.",
    template: (v: string) => `Insert ${v} template`, templateNote: '# Vendor-recommended values here (e.g. path_grouping_policy, path_checker, no_path_retry …)',
    cur: 'Current settings on the nodes', curCheck: 'Check again', curChecking: 'Reading node settings…',
    curNone: 'No node has /etc/multipath.conf — applying creates it.',
    curSame: (moavi: boolean) => `Every node has the same /etc/multipath.conf (${moavi ? 'created by MOAVI' : 'written manually'}). Review it and decide whether to keep it.`,
    curDiff: 'The nodes have different /etc/multipath.conf files (missing or different content). Cluster nodes need the same settings — compare and align them.',
    curFile: 'Config file', curNoFile: 'None', curModified: 'Modified', curMoavi: 'MOAVI', curManual: 'Manual', curConfd: 'Extra config files (conf.d)',
    curEffective: 'Effective values — entries for this SAN array (multipathd show config)', curEffectiveNone: 'No entry for this array (not in the built-in defaults either)',
    curTruncated: 'Showing the first 32 KB', curLoad: 'Load current settings', curWriter: 'Written by',
    howItWorks: 'How it works', mpLead: 'Check the existing settings on the nodes, keep them or replace them with vendor-recommended values, then apply node by node.',
    modeTitle: 'How to apply', modeKeep: 'Keep the existing settings (recommended)', modeReplace: 'Replace with new settings',
    templates: 'Templates per array:', customPlaceholder: ['Leave empty to use the multipath-tools built-in defaults.', '', 'Paste the device section from your vendor host connectivity guide, e.g.', 'device {', '    vendor "VENDOR"', '    product "PRODUCT"', '    ...', '}'].join('\n'),
    optsTitle: 'Options · nodes', reviewApply: 'Review and apply', reviewNote: 'Shows the configuration and target nodes once more before applying.',
    confirmTitle: 'Apply multipath setup', oneByOne: 'one node at a time, stops at the first failure', confirmKeep: 'The existing /etc/multipath.conf is kept. Only installs packages, enables the service and (optionally) sets the iSCSI timeout.', cancel: 'Cancel', curView: 'View', curHide: 'Hide', curNotRunning: 'multipathd stopped',
    keepOn: 'Leaves /etc/multipath.conf untouched. Only checks packages, the service and iSCSI settings.',
    keepOff: 'Backs up the existing file with a date, then replaces it. Restored automatically on a syntax error.',
    remove: 'Release', removeTitle: (n: string) => `Release shared LVM — ${n}`, removeChecking: 'Checking…',
    removeOrder: 'Order: ① remove the Proxmox storage → ② remove the VG and PV → ③ remove the multipath device on every node → ④ unmap the LUN on the storage array (admin) → ⑤ rescan',
    removeLvs: (n: number, l: string) => `${n} logical volume(s) such as VM disks remain, so it cannot be released: ${l}. Move the VMs to other storage or clean up the disks first.`,
    removeOther: 'This device is used for something other than LVM (partition or file system) and is not released here.',
    removeStorage: (l: string) => `① Remove the Proxmox storage: ${l}`, removeVg: (v: string) => `② Remove VG ${v} and the PV (deletes the LVM metadata on the LUN)`,
    releaseLun: '③ Remove the multipath device on every node (then unmap the LUN on the array)', removeUnreachable: (n: string) => `Unreachable nodes: ${n} — ③ needs every node`,
    removeConfirm: (n: string) => `Type to confirm: ${n}`, removeRun: 'Release', removeDone: 'Released.',
    removeNext: 'Next: unmap this LUN from the hosts on the storage array, then rescan in SAN status. (If it stays mapped it shows up again as an unregistered LUN after a rescan — it is not grouped by multipath.)',
    stepStorage: 'Storage removed', stepVg: 'VG/PV removed', stepLun: 'Multipath released', deletedPaths: 'path devices deleted', close: 'Close',
    noConn: 'No Proxmox VE connections.',
    newLuns: 'LUNs not yet in multipath', newLunsHelp: 'SAN disks seen after a rescan that are not grouped by multipath yet. Register them to move them into the LUN list above and create a shared LVM.',
    mpNotReady: (n: string) => `Multipath setup not applied on: ${n} — apply it in the Multipath setup dialog first`, goMp: 'Open Multipath setup',
  },
}
type Txt = typeof TEXT.ko

const gb = (b: number) => (b >= 1024 ** 4 ? `${(b / 1024 ** 4).toFixed(2)} TiB` : `${(b / 1024 ** 3).toFixed(1)} GiB`)
const NFS_CONTENT = ['images', 'rootdir', 'iso', 'vztmpl', 'backup', 'snippets', 'import']

async function api(url: string, body?: any) {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j?.error) throw new Error(j?.error || `HTTP ${res.status}`)
  return j
}

function Yes({ v, L }: { v: boolean; L: Txt }) {
  return <Chip size='small' label={v ? L.yes : L.no} color={v ? 'success' : 'default'} variant={v ? 'filled' : 'outlined'} sx={{ height: 20 }} />
}

// 공유 LVM 해제 — 점검(남은 VM 디스크·LV) → 고른 단계만 → VG(없으면 장치) 이름 입력 후 실행. 서버가 다시 점검함
function RemoveDialog({ connId, L, lun, onClose, reload }: { connId: string; L: Txt; lun: any; onClose: () => void; reload: () => void }) {
  const [plan, setPlan] = useState<any>(null)
  const [error, setError] = useState('')
  const [rmStorage, setRmStorage] = useState(true)
  const [rmVg, setRmVg] = useState(true)
  const [release, setRelease] = useState(true)
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<any>(null)

  useEffect(() => {
    api('/api/v1/moavi/storage/san', { action: 'lvm-remove-check', connId, map: lun.name }).then(setPlan).catch((e: any) => setError(e.message))
  }, [connId, lun.name])

  const want = plan ? plan.vg || plan.map : ''
  const blocked = !!plan && (plan.other || plan.lvs.length > 0)
  const canRelease = !!plan && !plan.unreachable.length && (!plan.vg || rmVg)
  const run = async () => {
    setBusy(true); setError('')
    try {
      const j = await api('/api/v1/moavi/storage/san', { action: 'lvm-remove', connId, map: lun.name, confirm, removeStorage: rmStorage, removeVg: rmVg, releaseLun: release && canRelease })
      setRes(j); reload()
    } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  const stepName = (s: string) => (s === 'storage' ? L.stepStorage : s === 'vg' ? L.stepVg : L.stepLun)

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='md' fullWidth scroll='body'>
      <DialogTitle>{L.removeTitle(lun.name)}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 1.5 }}>
        {error && <Alert severity='error'>{error}</Alert>}
        {!plan && !error && <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><CircularProgress size={16} />{L.removeChecking}</Box>}
        {plan && !res && (
          <>
            <Typography variant='body2' color='text.secondary'>{L.removeOrder}</Typography>
            <Typography variant='body2' sx={{ fontFamily: 'monospace', fontSize: 12 }}>{plan.wwid} · {gb(plan.sizeBytes)}{plan.vg ? ` · VG ${plan.vg}` : ''}</Typography>
            {plan.other && <Alert severity='warning'>{L.removeOther}</Alert>}
            {plan.lvs.length > 0 && <Alert severity='error'>{L.removeLvs(plan.lvs.length, plan.lvs.slice(0, 10).join(', '))}</Alert>}
            {!blocked && (
              <Box sx={{ display: 'grid' }}>
                {plan.storages.length > 0 && <FormControlLabel control={<Checkbox checked={rmStorage} onChange={e => { setRmStorage(e.target.checked); if (!e.target.checked) { setRmVg(false); setRelease(false) } }} />} label={L.removeStorage(plan.storages.map((s: any) => s.storage).join(', '))} />}
                {plan.vg && <FormControlLabel control={<Checkbox checked={rmVg} disabled={plan.storages.length > 0 && !rmStorage} onChange={e => { setRmVg(e.target.checked); if (!e.target.checked) setRelease(false) }} />} label={L.removeVg(plan.vg)} />}
                <FormControlLabel control={<Checkbox checked={release && canRelease} disabled={!canRelease} onChange={e => setRelease(e.target.checked)} />} label={L.releaseLun} />
                {plan.unreachable.length > 0 && <Typography variant='caption' color='warning.main'>{L.removeUnreachable(plan.unreachable.join(', '))}</Typography>}
              </Box>
            )}
            {!blocked && <TextField size='small' label={L.removeConfirm(want)} value={confirm} onChange={e => setConfirm(e.target.value)} inputProps={{ spellCheck: false }} />}
          </>
        )}
        {res && (
          <Box sx={{ display: 'grid', gap: 0.5 }}>
            {(res.steps || []).map((s: any, i: number) => (
              <Typography key={i} variant='body2'>
                <Chip size='small' color={s.ok ? 'success' : 'error'} label={s.ok ? L.done : L.err} sx={{ height: 20, mr: 1 }} />
                {stepName(s.step)} · {s.target}{s.deleted?.length ? ` · ${L.deletedPaths} ${s.deleted.join(' ')}` : ''}{s.initramfs === 'ok' ? ' · initramfs' : s.initramfs === 'fail' ? ` · ${L.initramfsFail}` : ''}{s.error ? ` — ${s.error}` : ''}
              </Typography>
            ))}
            {res.ok && <Alert severity='success'>{L.removeDone}</Alert>}
            {res.ok && (res.steps || []).some((s: any) => s.step === 'lun') && <Alert severity='info'>{L.removeNext}</Alert>}
          </Box>
        )}
        {busy && <LinearProgress />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{L.close}</Button>
        {plan && !res && !blocked && (
          <Button variant='contained' color='error' disabled={busy || confirm !== want || !(rmStorage && plan.storages.length || rmVg && plan.vg || release && canRelease)} onClick={run}
            startIcon={busy ? <CircularProgress size={14} /> : <i className='ri-delete-bin-line' />}>{L.removeRun}</Button>
        )}
      </DialogActions>
    </Dialog>
  )
}

// ---------- ① SAN 상태 ----------
function StatusTab({ connId, L, san, loading, reload }: { connId: string; L: Txt; san: any; loading: boolean; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ sev: 'success' | 'error'; text: string } | null>(null)
  const [removing, setRemoving] = useState<any>(null)
  const nodes: any[] = san?.nodes || []
  const luns: any[] = san?.luns || []
  const reachable = nodes.filter(n => n.ssh && !n.error)

  const rescan = async () => {
    setBusy(true); setMsg(null)
    try {
      const j = await api('/api/v1/moavi/storage/san', { action: 'rescan', connId, nodes: reachable.map(n => n.node) })
      const bad = (j.results || []).filter((r: any) => !r.ok)
      setMsg(bad.length ? { sev: 'error', text: bad.map((r: any) => `${r.node}: ${r.error}`).join(' / ') } : { sev: 'success', text: L.rescanDone })
      reload()
    } catch (e: any) { setMsg({ sev: 'error', text: e.message }) } finally { setBusy(false) }
  }
  const copy = (v: string) => { navigator.clipboard?.writeText(v); setMsg({ sev: 'success', text: `${L.copied}: ${v}` }) }

  if (nodes.length && nodes.every(n => !n.ssh)) return <Alert severity='info'>{L.sshOff}</Alert>

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Tooltip title={L.rescanHelp}><span><Button variant='outlined' size='small' disabled={busy || !reachable.length} onClick={rescan} startIcon={busy ? <CircularProgress size={14} /> : <i className='ri-radar-line' />}>{L.rescan}</Button></span></Tooltip>
        <Button size='small' onClick={reload} startIcon={<i className='ri-refresh-line' />}>{L.refresh}</Button>
        {loading && <CircularProgress size={18} />}
      </Box>
      {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {removing && <RemoveDialog connId={connId} L={L} lun={removing} onClose={() => setRemoving(null)} reload={reload} />}

      <Card variant='outlined'>
        <CardContent>
          <Typography variant='subtitle1' fontWeight={700} sx={{ mb: 1 }}>{L.luns}</Typography>
          {!luns.length ? <Typography variant='body2' color='text.secondary'>{L.noLun}</Typography> : (
            <TableContainer>
              <Table size='small'>
                <TableHead><TableRow>
                  <TableCell>{L.colDev}</TableCell><TableCell>{L.colSize}</TableCell><TableCell>{L.colVendor}</TableCell><TableCell>{L.colPaths}</TableCell><TableCell>{L.colUse}</TableCell><TableCell />
                </TableRow></TableHead>
                <TableBody>
                  {luns.map(l => (
                    <TableRow key={l.wwid}>
                      <TableCell data-label={L.colDev} sx={{ fontFamily: 'monospace', fontSize: 12 }}>{l.name}{l.name !== l.wwid && <><br />{l.wwid}</>}</TableCell>
                      <TableCell data-label={L.colSize}>{gb(l.sizeBytes)}</TableCell>
                      <TableCell data-label={L.colVendor}>{l.vendor} {l.product}</TableCell>
                      <TableCell data-label={L.colPaths}>
                        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                          {nodes.filter(n => n.ssh && !n.error).map(n => {
                            const p = l.nodes[n.node]
                            const color = !p ? 'default' : p.failed ? 'error' : 'success'
                            return <Chip key={n.node} size='small' color={color as any} variant={p ? 'filled' : 'outlined'} label={`${n.node} ${p ? `${p.active}/${p.active + p.failed}` : '—'}`} sx={{ height: 20 }} />
                          })}
                        </Box>
                        {!l.onAllNodes && <Typography variant='caption' color='warning.main'>{L.notAll}</Typography>}
                        {l.failedPaths > 0 && <Typography variant='caption' color='error.main' sx={{ ml: 1 }}>{L.failedPaths(l.failedPaths)}</Typography>}
                      </TableCell>
                      <TableCell data-label={L.colUse}>{l.inUse || <Typography variant='caption' color='text.secondary'>{L.free}</Typography>}</TableCell>
                      <TableCell align='right'>
                        {(!l.inUse || /^LVM VG /.test(l.inUse)) && <Button size='small' color='error' onClick={() => setRemoving(l)} startIcon={<i className='ri-delete-bin-line' />}>{L.remove}</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {(san?.candidates || []).some((c: any) => !c.registered) && (
        <Card variant='outlined'>
          <CardContent sx={{ display: 'grid', gap: 1 }}>
            <Typography variant='subtitle1' fontWeight={700}>{L.newLuns}</Typography>
            <Typography variant='body2' color='text.secondary'>{L.newLunsHelp}</Typography>
            <MpReady L={L} san={san} />
            <RegisterLuns connId={connId} L={L} san={san} reloadSan={reload} onlyNew />
          </CardContent>
        </Card>
      )}

      <Box sx={{ display: 'grid', gap: 1 }}>
        {nodes.map(n => (
          <Card component='details' key={n.node} variant='outlined'>
            <summary className='st-node-title'>
              <b>{n.node}</b>
              {n.error ? <Chip size='small' color='error' label={L.nodeErr} /> :
                <small>{L.fc} {n.fc.length} · {L.iscsi} {n.iscsi.length} · {L.mp} {n.maps.length}</small>}
            </summary>
            <CardContent>
              {n.error ? <Typography variant='body2' color='error.main'>{n.error}</Typography> : (
                <>
                  <Typography variant='subtitle2' fontWeight={700}>{L.fc}</Typography>
                  {!n.fc.length ? <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>{L.none}</Typography> : (
                    <Table size='small' sx={{ mb: 1 }}>
                      <TableHead><TableRow><TableCell>HBA</TableCell><TableCell>{L.wwpn}</TableCell><TableCell>{L.state}</TableCell><TableCell>{L.speed}</TableCell><TableCell>{L.driver}</TableCell></TableRow></TableHead>
                      <TableBody>
                        {n.fc.map((h: any) => (
                          <TableRow key={h.host}>
                            <TableCell data-label={'HBA'}>{h.host}</TableCell>
                            <TableCell data-label={L.wwpn} sx={{ fontFamily: 'monospace', fontSize: 12, whiteSpace: 'nowrap' }}>
                              {h.wwpn}
                              <Tooltip title={L.copy}><Button size='small' aria-label={L.copy} sx={{ minWidth: 0, ml: 0.5, p: 0.25 }} onClick={() => copy(h.wwpn)}><i className='ri-file-copy-line' /></Button></Tooltip>
                            </TableCell>
                            <TableCell data-label={L.state}><Chip size='small' label={h.state || '—'} color={/online/i.test(h.state) ? 'success' : 'error'} sx={{ height: 20 }} /></TableCell>
                            <TableCell data-label={L.speed}>{h.speed}</TableCell>
                            <TableCell data-label={L.driver}>{h.driver}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                  <Typography variant='subtitle2' fontWeight={700}>{L.iscsi}</Typography>
                  <Typography variant='body2' sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                    {L.iqn}: {n.iqn || '—'}
                    {n.iqn && <Button size='small' aria-label={L.copy} sx={{ minWidth: 0, ml: 0.5, p: 0.25 }} onClick={() => copy(n.iqn)}><i className='ri-file-copy-line' /></Button>}
                  </Typography>
                  <Typography variant='body2' sx={{ mb: 1 }}>
                    {L.sessions}: {n.iscsi.length ? n.iscsi.map((s: any) => `${s.portal} → ${s.target}`).join(', ') : L.none}
                  </Typography>
                  <Typography variant='subtitle2' fontWeight={700}>{L.mp}</Typography>
                  <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span>{L.mpInstalled} <Yes v={n.multipath.installed} L={L} /></span>
                    <span>{L.mpActive} <Yes v={n.multipath.active} L={L} /></span>
                    <span>{L.mpConf} <Yes v={n.multipath.conf} L={L} /></span>
                    <span>{n.maps.length} map</span>
                  </Box>
                </>
              )}
            </CardContent>
          </Card>
        ))}
      </Box>
    </Box>
  )
}

// ---------- ② 공유 스토리지 추가 ----------
function AddTab({ connId, L, san, reloadSan }: { connId: string; L: Txt; san: any; reloadSan: () => void }) {
  const [type, setType] = useState<'nfs' | 'iscsi' | 'lvm'>('nfs')
  const [step, setStep] = useState(0)
  const [info, setInfo] = useState<any>(null)
  const [host, setHost] = useState('')
  const [scanNode, setScanNode] = useState('')
  const [found, setFound] = useState<any[] | null>(null)
  const [pickV, setPickV] = useState('')
  const [storage, setStorage] = useState('')
  const [content, setContent] = useState<string[]>(['images'])
  const [useNodes, setUseNodes] = useState<string[]>([])
  const [ver, setVer] = useState('')
  const [vg, setVg] = useState('')
  const [createNode, setCreateNode] = useState('')
  const [confirm, setConfirm] = useState('')
  const [chain, setChain] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<any>(null)

  useEffect(() => {
    if (!connId) return
    api(`/api/v1/moavi/storage/shared?connId=${encodeURIComponent(connId)}`).then(j => {
      setInfo(j)
      const first = (j.nodes || []).find((n: any) => n.online)?.node || ''
      setScanNode(first); setCreateNode(first)
    }).catch(e => setError(e.message))
  }, [connId])

  const reset = () => { setStep(0); setFound(null); setPickV(''); setStorage(''); setConfirm(''); setResult(null); setError(''); setVg(''); setChain(false); setContent(['images']) }
  useEffect(() => { reset() }, [type, connId]) // eslint-disable-line react-hooks/exhaustive-deps

  const onlineNodes: string[] = (info?.nodes || []).filter((n: any) => n.online).map((n: any) => n.node)
  const idTaken = !!storage && (info?.storages || []).some((s: any) => s.storage === storage)
  const lunChoices: any[] = (san?.luns || [])
  const lun = lunChoices.find(l => l.name === pickV)

  const scan = async () => {
    setBusy(true); setError(''); setFound(null)
    try {
      const j = await api('/api/v1/moavi/storage/shared', { action: 'scan', connId, node: scanNode, type, host })
      setFound(type === 'nfs' ? j.exports : j.targets)
    } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }

  const run = async () => {
    setBusy(true); setError('')
    try {
      let j
      if (type === 'nfs') j = await api('/api/v1/moavi/storage/shared', { action: 'create', connId, type, storage, server: host, export: pickV, content, nodes: useNodes, version: ver })
      else if (type === 'iscsi') j = await api('/api/v1/moavi/storage/shared', { action: 'create', connId, type, storage, portal: host, target: pickV, nodes: useNodes })
      else j = await api('/api/v1/moavi/storage/san', { action: 'lvm-create', connId, node: createNode, map: pickV, vg, storage, confirm, content, nodes: useNodes, volumeChain: chain })
      setResult(j); setStep(4); reloadSan()
    } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }

  const canNext = [
    true,
    type === 'lvm' ? true : !!host && !!found?.length,
    !!pickV,
    !!storage && !idTaken && (type !== 'lvm' || (!!vg && !!createNode)) && (type !== 'nfs' || content.length > 0),
  ][step]

  const steps = [L.stepType, type === 'lvm' ? L.device : L.stepConn, L.stepPick, L.stepOpt, L.stepRun]
  const pveMajor = Number(String(info?.pve || '').split('.')[0]) || 0

  return (
    <Card variant='outlined'>
      <CardContent sx={{ display: 'grid', gap: 2 }}>
        <Stepper activeStep={step} alternativeLabel>{steps.map(s => <Step key={s}><StepLabel>{s}</StepLabel></Step>)}</Stepper>
        {error && <Alert severity='error' onClose={() => setError('')}>{error}</Alert>}

        {step === 0 && (
          <RadioGroup value={type} onChange={e => setType(e.target.value as any)} sx={{ display: 'grid', gap: 1 }}>
            {([['nfs', L.nfs, L.nfsDesc, 'ri-folder-shared-line'], ['iscsi', L.iscsiT, L.iscsiDesc, 'ri-links-line'], ['lvm', L.lvm, L.lvmDesc, 'ri-hard-drive-3-line']] as const).map(([v, t, d, icon]) => (
              <Card key={v} variant='outlined' sx={{ borderColor: type === v ? 'primary.main' : 'divider' }}>
                <FormControlLabel value={v} control={<Radio />} sx={{ m: 0, p: 1.5, width: '100%' }}
                  label={<Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}><i className={icon} style={{ fontSize: 24 }} /><Box><Typography fontWeight={700}>{t}</Typography><Typography variant='body2' color='text.secondary'>{d}</Typography></Box></Box>} />
              </Card>
            ))}
          </RadioGroup>
        )}

        {step === 1 && type !== 'lvm' && (
          <Box sx={{ display: 'grid', gap: 2, maxWidth: 560 }}>
            <TextField label={type === 'nfs' ? L.server : L.portal} value={host} onChange={e => { setHost(e.target.value.trim()); setFound(null) }} size='small' />
            <FormControl size='small'>
              <InputLabel>{L.scanNode}</InputLabel>
              <Select label={L.scanNode} value={scanNode} onChange={e => setScanNode(String(e.target.value))}>
                {onlineNodes.map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}
              </Select>
            </FormControl>
            <Box><Button variant='outlined' disabled={!host || !scanNode || busy} onClick={scan} startIcon={busy ? <CircularProgress size={14} /> : <i className='ri-search-line' />}>{L.scan}</Button></Box>
            {found && (found.length
              ? <Alert severity='success'>{type === 'nfs' ? L.exports : L.targets}: {found.length}</Alert>
              : <Alert severity='warning'>{L.noResult}</Alert>)}
          </Box>
        )}

        {step === 1 && type === 'lvm' && (
          <Box sx={{ display: 'grid', gap: 1.5 }}>
            <Alert severity='info'>{L.lvmWarn}</Alert>
            {!lunChoices.length && !(san?.candidates || []).some((c: any) => !c.registered) && <Alert severity='warning'>{L.noLun}</Alert>}
            {(san?.candidates || []).some((c: any) => !c.registered) && (
              <>
                <Typography variant='subtitle2' fontWeight={700}>{L.newLuns}</Typography>
                <MpReady L={L} san={san} />
                <RegisterLuns connId={connId} L={L} san={san} reloadSan={reloadSan} onlyNew />
              </>
            )}
          </Box>
        )}

        {step === 2 && (
          <RadioGroup value={pickV} onChange={e => { setPickV(e.target.value); setConfirm('') }}>
            {type === 'nfs' && (found || []).map((x: any) => <FormControlLabel key={x.path} value={x.path} control={<Radio />} label={<><b>{x.path}</b> <Typography component='span' variant='caption' color='text.secondary'>{x.options}</Typography></>} />)}
            {type === 'iscsi' && (found || []).map((x: any) => <FormControlLabel key={x.target} value={x.target} control={<Radio />} label={<><b style={{ fontFamily: 'monospace' }}>{x.target}</b> <Typography component='span' variant='caption' color='text.secondary'>{x.portal}</Typography></>} />)}
            {type === 'lvm' && lunChoices.map((l: any) => {
              const why = l.inUse ? `${L.inUse}: ${l.inUse}` : !l.onAllNodes ? L.notAllNodes : ''
              return (
                <FormControlLabel key={l.wwid} value={l.name} control={<Radio />} disabled={!!why}
                  label={<Box><b style={{ fontFamily: 'monospace' }}>{l.name}</b> · {gb(l.sizeBytes)} · {l.vendor} {l.product}{why && <Typography variant='caption' color='warning.main' display='block'>{why}</Typography>}{l.failedPaths > 0 && <Typography variant='caption' color='error.main' display='block'>{L.failedPaths(l.failedPaths)}</Typography>}</Box>} />
              )
            })}
          </RadioGroup>
        )}

        {step === 3 && (
          <Box sx={{ display: 'grid', gap: 2, maxWidth: 640 }}>
            <TextField label={L.storageId} helperText={idTaken ? `${storage} — ${L.inUse}` : L.storageIdHelp} error={idTaken} size='small' value={storage} onChange={e => setStorage(e.target.value.toLowerCase().trim())} />
            {type === 'lvm' && <TextField label={L.vg} size='small' value={vg} onChange={e => setVg(e.target.value.trim())} />}
            {type === 'lvm' && (
              <FormControl size='small'>
                <InputLabel>{L.createNode}</InputLabel>
                <Select label={L.createNode} value={createNode} onChange={e => setCreateNode(String(e.target.value))}>
                  {onlineNodes.filter(n => !lun || lun.nodes[n]).map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}
                </Select>
              </FormControl>
            )}
            {type !== 'iscsi' && (
              <Box>
                <Typography variant='subtitle2'>{L.content}</Typography>
                {(type === 'nfs' ? NFS_CONTENT : ['images', 'rootdir']).map(c => (
                  <FormControlLabel key={c} control={<Checkbox size='small' checked={content.includes(c)} onChange={e => setContent(e.target.checked ? [...content, c] : content.filter(x => x !== c))} />} label={c} />
                ))}
              </Box>
            )}
            {type === 'nfs' && (
              <FormControl size='small'>
                <InputLabel>{L.nfsVer}</InputLabel>
                <Select label={L.nfsVer} value={ver} onChange={e => setVer(String(e.target.value))}>
                  <MenuItem value=''>{L.auto}</MenuItem>{['3', '4', '4.1', '4.2'].map(v => <MenuItem key={v} value={v}>{v}</MenuItem>)}
                </Select>
              </FormControl>
            )}
            <Box>
              <Typography variant='subtitle2'>{L.useNodes}</Typography>
              {onlineNodes.map(n => <FormControlLabel key={n} control={<Checkbox size='small' checked={useNodes.includes(n)} onChange={e => setUseNodes(e.target.checked ? [...useNodes, n] : useNodes.filter(x => x !== n))} />} label={n} />)}
            </Box>
            {type === 'lvm' && pveMajor >= 9 && <FormControlLabel control={<Checkbox checked={chain} onChange={e => setChain(e.target.checked)} />} label={L.volumeChain} />}
            {type === 'iscsi' && <Alert severity='info'>{L.iscsiNote}<br />{L.chapNote}</Alert>}
          </Box>
        )}

        {step === 4 && !result && (
          <Box sx={{ display: 'grid', gap: 1.5, maxWidth: 720 }}>
            <Typography variant='subtitle2'>{L.preview}</Typography>
            <Box component='ul' sx={{ m: 0, pl: 3 }}>
              {type === 'nfs' && <li>pvesm: nfs <b>{storage}</b> — {host}:{pickV} ({content.join(', ')}{ver ? `, vers=${ver}` : ''})</li>}
              {type === 'iscsi' && <li>pvesm: iscsi <b>{storage}</b> — {host} → {pickV}</li>}
              {type === 'lvm' && <>
                <li>{createNode}: pvcreate /dev/mapper/{pickV}; vgcreate {vg}</li>
                <li>pvscan ({onlineNodes.filter(n => n !== createNode).join(', ')})</li>
                <li>pvesm: lvm <b>{storage}</b> vgname={vg} shared=1 ({content.join(', ')}){chain ? ' snapshot-as-volume-chain=1' : ''}</li>
              </>}
              <li>{L.useNodes}: {useNodes.length ? useNodes.join(', ') : L.allNodes}</li>
            </Box>
            {type === 'lvm' && <TextField size='small' label={L.confirmType(pickV)} value={confirm} onChange={e => setConfirm(e.target.value.trim())} />}
          </Box>
        )}

        {result && (
          <Box sx={{ display: 'grid', gap: 1 }}>
            <Alert severity='success'>{L.done}: {result.created || result.storage}</Alert>
            {(result.results || result.seen || []).length > 0 && (
              <>
                <Typography variant='subtitle2'>{L.resultNodes}</Typography>
                {(result.results || result.seen).map((r: any) => (
                  <Typography key={r.node} variant='body2'>
                    <Chip size='small' color={r.ok ? 'success' : 'error'} label={r.ok ? L.active : L.inactive} sx={{ height: 20, mr: 1 }} />
                    {r.node}{r.total ? ` · ${gb(r.total)}` : ''}{r.error ? ` — ${r.error}` : ''}
                  </Typography>
                ))}
              </>
            )}
            <Box><Button onClick={reset}>{L.again}</Button></Box>
          </Box>
        )}

        {!result && (
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button disabled={step === 0 || busy} onClick={() => setStep(step - 1)}>{L.back}</Button>
            {step < 4
              ? <Button variant='contained' disabled={!canNext || (type === 'lvm' && step === 1 && !lunChoices.length)} onClick={() => setStep(step + 1)}>{L.next}</Button>
              : <Button variant='contained' color={type === 'lvm' ? 'warning' : 'primary'} disabled={busy || (type === 'lvm' && confirm !== pickV)} onClick={run} startIcon={busy ? <CircularProgress size={14} /> : undefined}>{busy ? L.running : L.run}</Button>}
          </Box>
        )}
      </CardContent>
    </Card>
  )
}

// ---------- ③ 멀티패스 설정 (Proxmox VE 위키 'Multipath' 방식) ----------
//  ① 설정 적용: multipath-tools 설치·설정 파일(기본값 그대로 + 관리자가 넣은 제조사 권장값)·multipathd 켜기, 노드 한 대씩
//  ② LUN 등록: 멀티패스로 쓸 LUN 의 WWID 를 모든 노드에 등록 (find_multipaths strict 라 등록한 LUN 만 묶임)
function NodeResults({ L, res }: { L: Txt; res: any }) {
  return (
    <Box sx={{ display: 'grid', gap: 0.5 }}>
      {res.stopped && <Alert severity='warning'>{L.mpStopped}</Alert>}
      {(res.results || []).map((r: any) => (
        <Typography key={r.node} variant='body2'>
          <Chip size='small' color={r.ok ? 'success' : 'error'} label={r.ok ? L.done : L.err} sx={{ height: 20, mr: 1 }} />
          {r.node}{r.ok ? ` · ${r.maps} map` : ''}{r.backup ? ` · ${L.backup} ${r.backup}` : ''}{r.kept ? ` · ${L.keep}` : ''}
          {r.iscsiTimeout ? ` · ${L.iscsiTimeoutDone}` : ''}{r.initramfs === 'ok' ? ` · initramfs` : r.initramfs === 'fail' ? ` · ${L.initramfsFail}` : ''}{r.error ? ` — ${r.error}` : ''}
        </Typography>
      ))}
    </Box>
  )
}

// multipath-tools 가 없는 노드가 있으면 등록 전에 멀티패스 설정 창으로 안내
function MpReady({ L, san }: { L: Txt; san: any }) {
  const open = useContext(OpenMultipath)
  const notReady = (san?.nodes || []).filter((n: any) => n.ssh && !n.error && !n.multipath?.installed).map((n: any) => n.node)
  if (!notReady.length) return null
  return <Alert severity='warning' action={<Button size='small' onClick={open}>{L.goMp}</Button>}>{L.mpNotReady(notReady.join(', '))}</Alert>
}

// 멀티패스로 쓸 LUN 등록 표 — 멀티패스 설정 창 ②와 공유 스토리지 추가(공유 LVM) 장치 단계가 같이 씀
function RegisterLuns({ connId, L, san, reloadSan, onlyNew }: { connId: string; L: Txt; san: any; reloadSan: () => void; onlyNew?: boolean }) {
  const [pick, setPick] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [regRes, setRegRes] = useState<any>(null)
  const reachable: string[] = (san?.nodes || []).filter((n: any) => n.ssh && !n.error).map((n: any) => n.node)
  const candidates: any[] = (san?.candidates || []).filter((c: any) => !onlyNew || !c.registered)

  const register = async () => {
    setBusy(true); setError(''); setRegRes(null)
    try { setRegRes(await api('/api/v1/moavi/storage/san', { action: 'register', connId, nodes: reachable, wwids: pick })); setPick([]); reloadSan() }
    catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }

  if (onlyNew && !candidates.length && !regRes) return null
  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      {error && <Alert severity='error' onClose={() => setError('')}>{error}</Alert>}
      <Typography variant='body2' color='text.secondary'>{L.registerHelp}</Typography>
      {!candidates.length ? <Typography variant='body2' color='text.secondary'>{L.noCandidates}</Typography> : (
        <TableContainer>
          <Table size='small'>
            <TableHead><TableRow>
              <TableCell padding='checkbox' /><TableCell>WWID</TableCell><TableCell>{L.colSize}</TableCell><TableCell>{L.colVendor}</TableCell><TableCell>{L.colPaths}</TableCell>
            </TableRow></TableHead>
            <TableBody>
              {candidates.map(c => (
                <TableRow key={c.wwid}>
                  <TableCell padding='checkbox'>
                    <Checkbox size='small' checked={pick.includes(c.wwid)} onChange={e => setPick(e.target.checked ? [...pick, c.wwid] : pick.filter(x => x !== c.wwid))} />
                  </TableCell>
                  <TableCell data-label={'WWID'} sx={{ fontFamily: 'monospace', fontSize: 12 }}>{c.wwid}{c.registered && <Chip size='small' label={L.registered} sx={{ ml: 1, height: 18 }} />}</TableCell>
                  <TableCell data-label={L.colSize}>{gb(c.sizeBytes)}</TableCell>
                  <TableCell data-label={L.colVendor}>{c.vendor} {c.model} · {c.tran}</TableCell>
                  <TableCell data-label={L.colPaths}>
                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                      {reachable.map(n => <Chip key={n} size='small' variant={c.nodes[n] ? 'filled' : 'outlined'} color={c.nodes[n] >= 2 ? 'success' : c.nodes[n] ? 'warning' : 'default'} label={`${n} ${c.nodes[n] || 0}`} sx={{ height: 20 }} />)}
                    </Box>
                    {!c.onAllNodes && <Typography variant='caption' color='warning.main'>{L.notAll}</Typography>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Box><Button variant='contained' disabled={!pick.length || busy} onClick={register} startIcon={busy ? <CircularProgress size={14} /> : <i className='ri-check-double-line' />}>{L.register(pick.length)}</Button></Box>
      {regRes && <NodeResults L={L} res={regRes} />}
      {busy && <LinearProgress />}
    </Box>
  )
}

// 멀티패스 설정 화면의 작은 구역 머리 (번호 · 제목 · 오른쪽 버튼)
function Section({ no, title, action, children }: { no: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gap: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 30 }}>
        <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: 'primary.main', color: 'primary.contrastText', fontSize: 12, fontWeight: 700, display: 'grid', placeItems: 'center', flex: 'none' }}>{no}</Box>
        <Typography variant='subtitle2' fontWeight={700} sx={{ flex: 1 }}>{title}</Typography>
        {action}
      </Box>
      <Box sx={{ pl: { xs: 0, sm: 4 } }}>{children}</Box>
    </Box>
  )
}

const preSx = { m: 0, p: 1.5, borderRadius: 1, bgcolor: 'action.hover', fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'monospace' }

// 노드에 이미 있는 멀티패스 설정 — 파일 유무·노드 간 같은지·내용·실제 적용 값(이 SAN 장비 항목) (읽기만)
function CurrentConf({ L, cur, loading, error, vendors }: { L: Txt; cur: any; loading: boolean; error: string; vendors: string[] }) {
  const [open, setOpen] = useState<string>('')
  const nodes: any[] = cur?.nodes || []
  const read = nodes.filter(n => !n.error)

  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      {error && <Alert severity='error'>{error}</Alert>}
      {!cur && loading && <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><CircularProgress size={14} /><Typography variant='body2' color='text.secondary'>{L.curChecking}</Typography></Box>}
      {cur && read.length > 0 && (
        !cur.anyFile ? <Alert severity='info' variant='outlined'>{L.curNone}</Alert>
          : cur.same ? <Alert severity='success' variant='outlined'>{L.curSame(read.every(n => n.moavi))}</Alert>
            : <Alert severity='warning'>{L.curDiff}</Alert>
      )}
      {nodes.length > 0 && (
        <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
          <Table size='small'>
            <TableHead><TableRow>
              <TableCell>{L.nodes}</TableCell><TableCell>{L.curFile}</TableCell><TableCell>{L.curWriter}</TableCell>
              <TableCell>{L.curModified}</TableCell><TableCell>sha256</TableCell><TableCell>multipathd</TableCell><TableCell align='right' />
            </TableRow></TableHead>
            <TableBody>
              {nodes.map(n => (
                <Fragment key={n.node}>
                  <TableRow hover>
                    <TableCell data-label={L.nodes} sx={{ fontWeight: 600 }}>{n.node}</TableCell>
                    {n.error ? <TableCell colSpan={6}><Typography variant='body2' color='error.main'>{L.nodeErr}: {n.error}</Typography></TableCell> : (
                      <>
                        <TableCell data-label={L.curFile}>{n.exists ? `${n.size.toLocaleString()} B` : <Typography component='span' variant='body2' color='text.secondary'>{L.curNoFile}</Typography>}
                          {n.confd?.length > 0 && <Tooltip title={n.confd.join('\n')}><Chip size='small' color='warning' variant='outlined' label={`conf.d ${n.confd.length}`} sx={{ ml: 1, height: 20 }} /></Tooltip>}
                        </TableCell>
                        <TableCell data-label={L.curWriter}>{n.exists ? <Chip size='small' variant='outlined' color={n.moavi ? 'primary' : 'default'} label={n.moavi ? L.curMoavi : L.curManual} sx={{ height: 20 }} /> : '—'}</TableCell>
                        <TableCell data-label={L.curModified} sx={{ whiteSpace: 'nowrap' }}>{n.exists ? new Date(n.mtime * 1000).toLocaleString() : '—'}</TableCell>
                        <TableCell data-label={'sha256'} sx={{ fontFamily: 'monospace', fontSize: 12 }}>{n.exists ? n.sum : '—'}</TableCell>
                        <TableCell data-label={'multipathd'}><Chip size='small' color={n.active ? 'success' : 'warning'} label={n.active ? L.active : L.inactive} sx={{ height: 20 }} /></TableCell>
                        <TableCell align='right'>
                          <Button size='small' onClick={() => setOpen(open === n.node ? '' : n.node)} endIcon={<i className={open === n.node ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />}>{open === n.node ? L.curHide : L.curView}</Button>
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                  {open === n.node && !n.error && (
                    <TableRow>
                      <TableCell colSpan={7} sx={{ bgcolor: 'background.default' }}>
                        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: vendors.length ? '1fr 1fr' : '1fr' } }}>
                          <Box sx={{ display: 'grid', gap: 0.5, alignContent: 'start' }}>
                            <Typography variant='caption' color='text.secondary'>/etc/multipath.conf{n.truncated ? ` · ${L.curTruncated}` : ''}</Typography>
                            {n.exists ? <Box component='pre' sx={preSx}>{n.content}</Box> : <Typography variant='body2'>{L.curNoFile}</Typography>}
                            {n.confd?.length > 0 && <Typography variant='caption' sx={{ fontFamily: 'monospace' }}>{L.curConfd}: {n.confd.join(' ')}</Typography>}
                          </Box>
                          {vendors.length > 0 && (
                            <Box sx={{ display: 'grid', gap: 0.5, alignContent: 'start' }}>
                              <Typography variant='caption' color='text.secondary'>{L.curEffective}</Typography>
                              {n.effective ? <Box component='pre' sx={preSx}>{n.effective}</Box> : <Typography variant='body2'>{L.curEffectiveNone}</Typography>}
                            </Box>
                          )}
                        </Box>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  )
}

function MultipathTab({ connId, L, san, reloadSan }: { connId: string; L: Txt; san: any; reloadSan: () => void }) {
  const [custom, setCustom] = useState('')
  const [mode, setMode] = useState<'keep' | 'replace'>('keep')
  const [iscsiTimeout, setIscsiTimeout] = useState(true)
  const [nodes, setNodes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [res, setRes] = useState<any>(null)
  const [confirm, setConfirm] = useState<string | null>(null)   // 확인 창에 보일 multipath.conf
  const [cur, setCur] = useState<any>(null)
  const [curLoading, setCurLoading] = useState(false)
  const [curError, setCurError] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)

  const reachable: string[] = (san?.nodes || []).filter((n: any) => n.ssh && !n.error).map((n: any) => n.node)
  const hasIscsi = (san?.nodes || []).some((n: any) => n.iscsi?.length)
  useEffect(() => { setNodes(reachable) }, [san]) // eslint-disable-line react-hooks/exhaustive-deps
  // SAN 에 보이는 장비(SCSI vendor·product) — 빈 틀만 넣어 줌, 값은 관리자가 제조사 문서에서
  const models: { vendor: string; product: string }[] = useMemo(() => {
    const m = new Map<string, { vendor: string; product: string }>()
    for (const l of [...(san?.luns || []), ...(san?.candidates || [])]) {
      const vendor = String(l.vendor || '').trim(), product = String(l.product || l.model || '').trim()
      if (vendor && product && /^[\w .\-]+$/.test(vendor + product)) m.set(`${vendor}|${product}`, { vendor, product })
    }
    return [...m.values()]
  }, [san])
  const vendors = useMemo(() => [...new Set(models.map(x => x.vendor))], [models])
  const vkey = vendors.join('|')

  const checkCurrent = useCallback(async () => {
    setCurLoading(true); setCurError('')
    try { setCur(await api('/api/v1/moavi/storage/san', { action: 'multipath-current', connId, vendors })) } catch (e: any) { setCurError(e.message) } finally { setCurLoading(false) }
  }, [connId, vkey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { checkCurrent() }, [checkCurrent])

  const anyFile = !!cur?.anyFile
  const keep = anyFile && mode === 'keep'
  // 불러올 기존 설정 — 노드가 모두 같을 때만 (다르면 어느 것을 쓸지 사람이 보고 정함). MOAVI 가 만든 것은 맨 위 설명 주석을 뺌
  const loadable = useMemo(() => {
    const withFile = (cur?.nodes || []).filter((n: any) => !n.error && n.exists)
    if (!cur?.same || !withFile.length) return null
    const n = withFile[0]
    return n.moavi ? String(n.content).replace(/^(#.*\n)+/, '') : String(n.content)
  }, [cur])

  const addTemplate = (x: { vendor: string; product: string }) =>
    setCustom(c => [c.trim() ? c.trimEnd() : '', 'device {', `    vendor "${x.vendor}"`, `    product "${x.product}"`, `    ${L.templateNote}`, '}', ''].filter((l, i) => i > 0 || l).join('\n'))

  // 적용 전 확인 창 — 만들 설정을 먼저 서버에서 검사·미리보기
  const review = async () => {
    setError('')
    try { setConfirm((await api('/api/v1/moavi/storage/san', { action: 'multipath-preview', connId, custom })).conf) } catch (e: any) { setError(e.message) }
  }
  const apply = async () => {
    setConfirm(null); setBusy(true); setError(''); setRes(null)
    try { setRes(await api('/api/v1/moavi/storage/san', { action: 'multipath-apply', connId, nodes, custom, keepExisting: keep, iscsiTimeout })); reloadSan(); checkCurrent() }
    catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  // SSH 가 정말 꺼졌을 때만 'SSH 꺼짐' — 켜져 있는데 못 읽으면(호스트 키 미확인·접속 실패) 노드별 원인을 그대로
  if (san && !reachable.length) {
    const ns: any[] = san?.nodes || []
    if (!ns.length || ns.every((n: any) => !n.ssh)) return <Alert severity='info'>{L.sshOff}</Alert>
    return <Alert severity='error'>{ns.filter((n: any) => n.error).map((n: any) => <div key={n.node}><b>{n.node}</b>: {n.error}</div>)}</Alert>
  }

  return (
    <Box sx={{ display: 'grid', gap: 2, maxWidth: 1200 }}>
      {error && <Alert severity='error' onClose={() => setError('')}>{error}</Alert>}
      <Card variant='outlined'>
        <CardContent sx={{ display: 'grid', gap: 3 }}>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant='h6' fontWeight={700} sx={{ flex: 1 }}>{L.mpStep1}</Typography>
              <Button size='small' onClick={() => setHelpOpen(!helpOpen)} startIcon={<i className='ri-information-line' />}>{L.howItWorks}</Button>
            </Box>
            <Typography variant='body2' color='text.secondary'>{L.mpLead}</Typography>
            {helpOpen && <Alert severity='info' sx={{ mt: 1 }}>{L.mpHelp}</Alert>}
          </Box>

          <Section no='1' title={L.cur} action={<Button size='small' onClick={checkCurrent} disabled={curLoading} startIcon={curLoading ? <CircularProgress size={14} /> : <i className='ri-refresh-line' />}>{L.curCheck}</Button>}>
            <CurrentConf L={L} cur={cur} loading={curLoading} error={curError} vendors={vendors} />
          </Section>

          {anyFile && (
            <Section no='2' title={L.modeTitle}>
              <RadioGroup value={mode} onChange={e => setMode(e.target.value as any)} sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
                {(['keep', 'replace'] as const).map(v => (
                  <Box key={v} onClick={() => setMode(v)} sx={{ border: 1, borderColor: mode === v ? (v === 'replace' ? 'warning.main' : 'primary.main') : 'divider', borderRadius: 1, p: 1.5, cursor: 'pointer', bgcolor: mode === v ? 'action.selected' : 'transparent' }}>
                    <FormControlLabel value={v} control={<Radio size='small' />} label={<b>{v === 'keep' ? L.modeKeep : L.modeReplace}</b>} sx={{ m: 0 }} />
                    <Typography variant='caption' color='text.secondary' sx={{ display: 'block', pl: 3.5 }}>{v === 'keep' ? L.keepOn : L.keepOff}</Typography>
                  </Box>
                ))}
              </RadioGroup>
            </Section>
          )}

          {!keep && (
            <Section no={anyFile ? '3' : '2'} title={L.custom}
              action={loadable !== null ? <Button size='small' variant='outlined' onClick={() => setCustom(loadable)} startIcon={<i className='ri-download-2-line' />}>{L.curLoad}</Button> : undefined}>
              <Box sx={{ display: 'grid', gap: 1 }}>
                {models.length > 0 && (
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Typography variant='caption' color='text.secondary'>{L.templates}</Typography>
                    {models.map(x => <Chip key={`${x.vendor}|${x.product}`} size='small' variant='outlined' color='primary' clickable onClick={() => addTemplate(x)} icon={<i className='ri-add-line' />} label={`${x.vendor} ${x.product}`} />)}
                  </Box>
                )}
                <TextField value={custom} onChange={e => setCustom(e.target.value)} multiline minRows={5} fullWidth
                  placeholder={L.customPlaceholder} inputProps={{ spellCheck: false, style: { fontFamily: 'monospace', fontSize: 12.5, lineHeight: 1.6 } }} />
                <Typography variant='caption' color='text.secondary'>{L.customHelp}</Typography>
              </Box>
            </Section>
          )}

          <Section no={String((anyFile ? 3 : 2) + (keep ? 0 : 1))} title={L.optsTitle}>
            <Box sx={{ display: 'grid', gap: 1.5 }}>
              <FormControlLabel control={<Checkbox checked={iscsiTimeout} onChange={e => setIscsiTimeout(e.target.checked)} />} label={<Typography variant='body2'>{L.iscsiTimeout}{hasIscsi ? '' : <Typography component='span' variant='caption' color='text.secondary'> — {L.iscsiNone}</Typography>}</Typography>} />
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography variant='body2' sx={{ mr: 0.5 }}>{L.applyNodes}</Typography>
                {reachable.map(n => {
                  const on = nodes.includes(n)
                  return <Chip key={n} label={n} clickable color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} icon={<i className={on ? 'ri-checkbox-circle-fill' : 'ri-checkbox-blank-circle-line'} />}
                    onClick={() => setNodes(on ? nodes.filter(x => x !== n) : [...nodes, n])} />
                })}
              </Box>
            </Box>
          </Section>

          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', borderTop: 1, borderColor: 'divider', pt: 2 }}>
            <Button variant='contained' size='large' disabled={!nodes.length || busy} onClick={review}
              startIcon={busy ? <CircularProgress size={16} color='inherit' /> : <i className='ri-eye-line' />}>{busy ? L.running : L.reviewApply}</Button>
            <Typography variant='caption' color='text.secondary'>{L.reviewNote}</Typography>
          </Box>
          {busy && <LinearProgress />}
          {res && <NodeResults L={L} res={res} />}
        </CardContent>
      </Card>

      <Card variant='outlined'>
        <CardContent sx={{ display: 'grid', gap: 1.5 }}>
          <Typography variant='h6' fontWeight={700}>{L.mpStep2}</Typography>
          <RegisterLuns connId={connId} L={L} san={san} reloadSan={reloadSan} />
        </CardContent>
      </Card>

      <Dialog open={confirm !== null} onClose={() => setConfirm(null)} maxWidth='md' fullWidth scroll='body'>
        <DialogTitle>{L.confirmTitle}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 1.5 }}>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <Typography variant='body2'>{L.applyNodes}:</Typography>
            {nodes.map(n => <Chip key={n} size='small' label={n} />)}
            <Typography variant='caption' color='text.secondary'>{L.oneByOne}</Typography>
          </Box>
          {keep ? <Alert severity='info'>{L.confirmKeep}</Alert> : (
            <>
              {anyFile && <Alert severity='warning'>{L.keepOff}</Alert>}
              <Typography variant='caption' color='text.secondary'>/etc/multipath.conf</Typography>
              <Box component='pre' sx={preSx}>{confirm}</Box>
            </>
          )}
          {iscsiTimeout && <Typography variant='body2'>· {L.iscsiTimeoutDone}</Typography>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>{L.cancel}</Button>
          <Button variant='contained' color='warning' onClick={apply} startIcon={<i className='ri-play-line' />}>{L.apply}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

export type AdminPanel = 'san' | 'add' | 'multipath'

export function useSanStatus(connId: string) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ id: string; san?: any; error?: string; revision: number }>()
  const reload = useCallback(() => setRevision(n => n + 1), [])
  useEffect(() => {
    if (!connId) return
    let current = true
    api('/api/v1/moavi/storage/san?connId=' + encodeURIComponent(connId))
      .then(san => { if (current) setResult({ id: connId, san, revision }) })
      .catch(e => { if (current) setResult({ id: connId, error: e.message, revision }) })
    return () => { current = false }
  }, [connId, revision])
  const active = result?.id === connId ? result : undefined
  return { san: active?.san, error: active?.error, loading: !!connId && active?.revision !== revision, reload }
}

export default function MoaviSharedStorage({ panel, connections, connId, select, status, open, refresh }: {
  panel: AdminPanel
  connections: { id: string; name: string }[] | undefined
  connId: string
  select: (id: string) => void
  status: ReturnType<typeof useSanStatus>
  open: (panel: AdminPanel) => void
  refresh: () => void
}) {
  const t = useTranslations('storageAtGlance')
  const L = TEXT[useLocale() === 'ko' ? 'ko' : 'en']
  const { san, error, loading, reload } = status
  if (!connections) return <LinearProgress />
  if (!connections.length) return <Alert severity='info'>{L.noConn}</Alert>
  const reloadAll = () => { reload(); refresh() }

  return (
    <OpenMultipath.Provider value={() => open('multipath')}>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2, pt: 1.5 }}>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <FormControl size='small' sx={{ minWidth: 'min(260px,100%)', maxWidth: '100%' }}>
            <InputLabel id='san-connection'>{L.conn}</InputLabel>
            <Select labelId='san-connection' label={L.conn} value={connId} onChange={e => select(String(e.target.value))}>
              {connections.map(c => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}
            </Select>
          </FormControl>
          {panel === 'san' && <>
            <Button onClick={() => open('multipath')}>{L.goMp}</Button>
            <Button onClick={() => open('add')}>{t('add')}</Button>
          </>}
        </Box>
        {error && <Alert severity='error'>{error}</Alert>}
        {!san && loading && <LinearProgress />}
        <Fragment key={connId}>
          {connId && panel === 'san' && <StatusTab connId={connId} L={L} san={san} loading={loading} reload={reloadAll} />}
          {connId && panel === 'add' && <AddTab connId={connId} L={L} san={san} reloadSan={reloadAll} />}
          {connId && panel === 'multipath' && <MultipathTab connId={connId} L={L} san={san} reloadSan={reloadAll} />}
        </Fragment>
      </Box>
    </OpenMultipath.Provider>
  )
}
