'use client'

import { RouteStrip, sheet, split } from '@/components/automation/site-recovery/RecoveryLayout'
import { useRecoveryList } from '@/components/automation/site-recovery/RecoveryList'
import { NetSelect, NetMetrics, netBorder, netRow, netHead, NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'

// MOAVI 사이트 복구 > 'VMware → Proxmox DR' 묶음 — VMware 에서 Proxmox 로 복제한 VM 의 DR
//  ① 보호 그룹: VM 을 묶어 같은 예약 · 켜는 순서 · 훈련 설정 / 그룹 없는 복제도 보임
//  ② 테스트 VM: 복제본에서 사본을 떠 켬 (새 MAC · 격리망 · 자동 삭제 · IP·호스트 이름 바꾸기) — 복제는 계속
//     운영으로 전환: 테스트 VM 을 복제본에서 떼어 운영 VM 으로
//  ③ 복구 계획 · 예약 DR 훈련: 순서대로 켜기 / 매주·매월 자동 훈련 → 부팅·에이전트 확인 → 보고서 → 삭제
//  자료: GET/POST /api/v1/moavi/dr
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'

import useSWR from 'swr'
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControlLabel, IconButton, LinearProgress, Menu, MenuItem, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField,
  ToggleButton, ToggleButtonGroup, Tooltip, Typography, useTheme
} from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'
import { AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip as RTooltip } from 'recharts'
import ChartContainer from '@/components/ChartContainer'
import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { FlowLine, type LinkState } from '@/components/moavi/enterprise/MoaviDrTopology'

import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/components/common/useConfirm'
import MoaviDrTopology from '@/components/moavi/enterprise/MoaviDrTopology'
import { ProductLogo } from '@/components/moavi/enterprise/MoaviDrMap'
import RecoveryFlow, { type DailyCount } from '@/components/moavi/enterprise/RecoveryFlow'
import { RecentSnapshots, ClusterDiagram, ClusterDetails, DrRowActions, cardSummary, latestSync, cardEntries, type DrCardBw, type DrCardEntry, type DrCardSnap, type DrCardsView, type MoaviDrCardsProps } from '@/components/moavi/enterprise/MoaviDrCards'
import { chartStack, RecoveryOverview, ViewButtons } from '@/components/moavi/enterprise/RecoveryOverview'
import { headingStyle, cardStyle, useDashboardStyle } from '@/components/moavi/enterprise/DashboardParts'
import { srBytes, srRate, srDuration } from '@/components/moavi/enterprise/srDashboard'
import { vmwareMapModels } from '@/lib/moavi/dr/map-model'
import { MoaviSrActivity, MoaviSrBandwidth, MoaviSrProtection } from '@/components/moavi/enterprise/MoaviSrPanels'
import { ReplicaDialog } from '@/components/moavi/vmware/MoaviVmwareReplica'
import { describeDrillSchedule, parseDrillSchedule } from '@/lib/moavi/dr/schedule'

const API = '/api/v1/moavi/dr'
/** 복제 하나의 대역폭 기록 (Proxmox 사이트 복구의 작업 throughput 과 같은 모양) */
const replicaThroughputUrl = (id: string, win: string) => `/api/v1/moavi/replicas/${encodeURIComponent(id)}/throughput?window=${win}`

const fetcher = async (u: string) => {
  const r = await fetch(u)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
  return j
}
async function post(body: Record<string, unknown>) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
  return j.data
}

type Net = { mode: 'down' | 'bridge' | 'map'; bridge?: string | null; vlan?: number | null; map?: Array<{ source: string; mode: 'down' | 'bridge'; bridge?: string; vlan?: number }> }
type IpRule = { from: string; to: string; gateway?: string | null; dns?: string[] | string }
const dnsList = (d: IpRule['dns']) => (Array.isArray(d) ? d : String(d ?? '').split(/[\s,]+/)).filter(Boolean)
/** 마법사 사전 점검 — GET ?preflight= */
type Preflight = {
  jobId: string; found: boolean; name?: string; engine?: 'vmware' | 'xcpng'; status?: string; hasCopy?: boolean; failedOver?: boolean; lastError?: string | null; cbt?: boolean | null
  networks: string[]; storages: { id: string; type: string; availBytes: number; points: boolean }[]; diskBytes: number; pointsSupported: boolean
  guestIps?: { index: number; mac: string; address: string; prefix: number; gateway: string | null; dns: string[] }[]
  targetConnectionId?: string | null; targetNode?: string | null; isWindows?: boolean
}
type NicId = { index: number; address: string; prefix: number | string; gateway?: string | null; dns?: string[] | string }
type Identity = { hostname?: string | null; nics?: NicId[] } | null
type Replica = {
  id: string; name: string; engine: 'vmware' | 'xcpng'; targetNode: string; targetStorage: string; targetVmid: number | null; hasCopy: boolean; active: boolean
  targetConnectionId?: string
  /** 지금 복사 중이면 진행 — 몇 % · 복사한 양 · 남은 양 · 속도 · 남은 시간 */
  transfer?: { phase: 'full' | 'delta'; pct: number | null; doneBytes: number | null; totalBytes: number | null; remainingBytes: number | null; bps: number | null; etaSec: number | null } | null
  recent?: Array<{ at: string; kind: string; ok: boolean; bytes: number; durationSec: number; bps: number | null }>
  diskBytes: number; storages: string[]; lastSyncAt: string | null; lastError: string | null; scheduleText: string | null; nextRunAt: string | null
  rpo: { ok: boolean; ageSec: number | null; reason: string }; failover: any; status: string; currentStep: string | null
  /** VMware 기준으로 다시 보호한 때 */
  reprotect?: { at: string } | null
  sourceConnectionId: string; sourceVmId: string
  /** 일시 중지됨 · RPO 목표 · 예약 간격(초) */
  paused?: boolean; rpoTargetSec?: number | null; intervalSec?: number | null
  /** 복구 지점 (새 것이 앞) */
  points?: { id: string; at: string; quiesced: boolean }[]
}
/** MOAVI: 화면에 보일 VM 이름 — 원본 이름을 못 받아 내부 ID 가 이름 자리에 온 경우에는 Proxmox VM 번호로 */
const vmLabel = (r: Replica | null | undefined, fallback: string) =>
  r?.name && r.name !== r.sourceVmId && r.name !== r.id ? r.name : r?.targetVmid ? `VM ${r.targetVmid}` : fallback
type Member = { jobId: string; delaySec: number; identity?: Identity; replica: Replica | null }
/** 보호 그룹 정책 — 복제 주기 · 복구 시점 목표 · 훈련 결과 메일 */
type Policy = {
  replicaSchedule: any; rpoTargetMin: number | null; mail: 'fail' | 'always' | 'off'
  /** 복구 지점 · 앱 일관성 · 복사 대역폭 · RPO 초과 메일 · 포트그룹 대응 · IP 규칙 (마법사) */
  points?: { keep: number; dailyDays?: number } | null; quiesce?: boolean; copyRateLimit?: { mbps: number; schedule?: any } | null; rpoMail?: boolean
  networkMap?: Array<{ source: string; bridge: string; vlanTag?: number }>; ipRules?: IpRule[]
}
const DEFAULT_POLICY: Policy = { replicaSchedule: null, rpoTargetMin: null, mail: 'fail' }
type Drill = { enabled: boolean; schedule: any; network: Net; keepMinutes: number; bootTimeoutMin: number; useIdentity: boolean }
type Group = {
  id: string; name: string; members: Member[]; testNetwork: Net; testKeepHours: number | null; copyStorage: string | null; drill: Drill
  policy?: Policy; scheduleDiffers?: number; policyText?: { replicaSchedule: string | null }
  nextDrillAt: string | null; rpoOk: number; lastSyncAt: string | null; lastDrill: { id: string; state: string; at: string } | null; drillRunning: boolean
}
type Test = {
  id: string; jobId: string; groupId: string | null; drillId: string | null; kind: string; vmName: string; node: string; vmid: number | null
  state: string; phase: string | null; progress: number | null; network: Net; method: string | null; expiresAt: string | null; createdAt: string
  createdBy: string | null; error: string | null; lastLog: { at: string; level: string; msg: string } | null
}
type DrillRec = { id: string; groupId: string; groupName: string; trigger: string; state: string; startedAt: string; finishedAt: string | null; results: any[]; error: string | null }
type Dashboard = { sites: any[]; jobs: any[]; connectivity: 'connected' | 'degraded' | 'disconnected'; kpis: any; summary: any; activity: any[]; map?: any }
type Source = { id: string; name: string; type: string; ok: boolean; error?: string; vms: { mor: string; name: string; power: string | null }[] }
type Data = {
  licensed: boolean; groups: Group[]; replicas: Replica[]; tests: Test[]; drills: DrillRec[]; dashboard: Dashboard | null
  kpis: { protected: number; vmware: number; xcpng: number; rpoOk: number; lastDrill: any; nextDrillAt: string | null; testsRunning: number; nextExpiry: string | null }
}
type Options = {
  name: string; isWindows: boolean; guestOs: string | null; diskBytes: number
  replicaStorages: { id: string; type: string; method: string }[]
  storages: { id: string; type: string; shared: boolean; availBytes: number; volumeChain: boolean }[]
  bridges: string[]; nics: { index: number; mac: string | null; bridge: string | null; vlan: number | null }[]
}

const TXT = {
  ko: {
    protectedVms: '보호 중인 VM', rpo: '복구 시점(RPO) 준수', lastDrill: '마지막 DR 훈련', nextDrill: '다음 훈련', none: '없음',
    late: (n: number) => `${n}대 예약보다 늦음`, allOk: '모두 예약대로', passed: '통과', failed: '실패', running: '진행 중', vmsChecked: (n: number, m: number) => `${m}/${n}대 부팅 확인`,
    groups: '복제 작업', groupsSub: '행을 누르면 복제 대상(VM)과 복제 정책을 고칩니다 — VM 을 묶어 같은 복제 주기 · 켜는 순서 · 훈련으로', newGroup: '복제 작업 만들기', ungrouped: '복제 작업에 안 든 VM',
    colGroup: '복제 작업 / VM', colRoute: '원본 → 대상', colSched: '복제 예약', colLast: '마지막 복제', colDrill: '훈련', colAct: '동작',
    testVm: '테스트 VM', drillNow: '지금 훈련', recover: '복구', edit: '편집', del: '삭제', protecting: '보호 중', lateChip: '늦음', errChip: '오류', noCopy: '복제본 없음',
    tests: '테스트 VM', testsSub: '테스트 중에도 원본 복제가 계속됩니다.', noTests: '테스트 VM이 없습니다. 복구 계획에서 작업을 선택해 테스트 VM을 만드세요.',
    colVm: 'VM', colSrc: '원본', colState: '상태', colNet: '네트워크', colExpire: '자동 삭제', keep: '유지', extend: '연장', promote: '운영으로 전환', remove: '삭제', log: '기록',
    drills: 'DR 훈련 기록', noDrills: '훈련 기록이 없습니다', colWhen: '시각', colTrig: '방식', colResult: '결과', report: '보고서', scheduled: '예약', manual: '수동',
    netDown: '끊음', isolated: (b: string, v?: number | null) => `${b}${v ? ` VLAN ${v}` : ''}`, never: '유지',
    state: { creating: '만드는 중', ready: '준비됨', promoting: '운영 전환 중', promoted: '운영 VM', removing: '지우는 중', removed: '지워짐', failed: '실패' } as Record<string, string>,
    phase: { queued: '대기', create: 'VM 만들기', wait_replica: '복제 끝나길 기다림', clone: '사본 뜨기', convert: '게스트 변환', identity: 'IP·이름 넣기', attach: '디스크 연결', start: '켜기', running: '켜짐', stopped: '꺼짐', remove: '지우기', detach: '복제본에서 떼기', configure: '구성', qcow2: 'qcow2 로 옮기기' } as Record<string, string>,
    noReplicas: '아직 Proxmox 로 복제 중인 VM 이 없습니다', noReplicasHint: '복제 작업을 만들고 VMware VM과 보낼 노드를 선택한 뒤 보호 정책을 확인하세요.',
    needLicense: 'VMware → Proxmox DR(복제 · 테스트 VM · DR 훈련)은 Enterprise 기능입니다. 지금 있는 테스트 VM 은 지울 수 있습니다.',
    cancel: '취소', save: '저장', create: '만들기', run: '실행', close: '닫기', print: '인쇄 · PDF',
    // 테스트 VM 창
    tTitle: (n: string) => `테스트 VM 만들기 — ${n}`, tGroupTitle: (n: string) => `테스트 VM 만들기 — ${n} (작업 전체)`,
    tLead: '복제본에서 새 MAC 주소로 테스트 VM을 만듭니다. 브리지를 선택할 때는 운영망과 분리된 네트워크인지 확인하세요.',
    method: '사본 방식', fast: (t: string) => `저장소 스냅샷 (${t}) — 몇 초`, full: (gb: string) => `전체 복사 ${gb} — 복사하는 동안 다음 복제는 기다림`,
    copyTo: '사본 저장소', sameStorage: '복제본과 같은 저장소', vchain: '볼륨 체인', shared: '공유',
    network: '네트워크', mNone: '끊음 (링크 내림)', mBridge: '브리지 · VLAN', bridge: '브리지', vlan: 'VLAN (없으면 비움)',
    autoDel: '자동 삭제', hours: (h: number) => `${h}시간 뒤`, days: (d: number) => `${d}일 뒤`, keepForever: '삭제 안 함 (개발용)',
    startNow: '만든 뒤 켜기', identity: 'IP · 호스트 이름 바꾸기 (선택)', hostname: '호스트 이름', nic: (i: number, mac: string | null) => `NIC ${i}${mac ? ` (원래 ${mac})` : ''}`,
    ip: 'IP', prefix: '프리픽스', gw: '게이트웨이', dns: 'DNS (쉼표)',
    idHint: '첫 부팅 때 적용 — Linux: NetworkManager · netplan · ifupdown · ifcfg, Windows: PowerShell. IPv4 만. 도메인 가입 Windows 는 로컬 이름만 바뀝니다.',
    useMemberId: '작업에 정한 VM 별 IP·이름 쓰기',
    // 그룹 창
    gTitle: (e: boolean) => (e ? '복제 작업 편집 — 복제 대상 · 복제 정책' : '복제 작업 만들기 — 복제 대상 · 복제 정책'), gName: '작업 이름', gMembers: '복제 대상 — VM 과 켜는 순서', thisJob: '이 작업', gDelay: '다음 VM 까지 (초)', gAdd: 'VM 추가',
    gTestDefaults: '테스트 VM 기본값', gDrill: '예약 DR 훈련', gDrillOn: '예약 훈련 켜기', weekly: '매주', monthly: '매월', week: { 1: '첫째', 2: '둘째', 3: '셋째', 4: '넷째', last: '마지막' } as Record<string, string>,
    day: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'], time: '시각', keepAfter: '훈련 뒤 남겨 둘 시간 (분, 0 = 바로 삭제)', bootWait: 'VM 마다 부팅 기다림 (분)',
    drillNet: '훈련 네트워크', useId: '훈련 때 VM 별 IP·이름 쓰기', memberId: 'IP·이름', applySched: '복제 예약 한꺼번에 바꾸기', applyBtn: '작업의 모든 VM 에 적용',
    daily: '매일', every: (h: number) => `${h}시간마다`,
    // 복구 · 운영 전환
    fTitle: (n: string) => `복구 — ${n}`, fLead: '선택한 VM의 복제본을 Proxmox에서 차례로 켜고 운영 VM으로 전환합니다. 해당 VM의 복제는 종료됩니다. VMware 원본은 자동으로 꺼지지 않습니다.',
    fNetDown: '네트워크 연결을 끊고 시작', fConfirm: (n: string) => `확인하려면 작업 이름 '${n}' 을 입력하세요`,
    pTitle: (n: string) => `운영으로 전환 — ${n}`, pLead: '현재 테스트 VM의 데이터를 유지한 채 복제본에서 분리하고 운영망에 연결합니다. 테스트 표시와 자동 삭제 설정이 해제됩니다. VMware 원본의 복제는 계속됩니다.',
    pWarn: '운영망에 연결하기 전에 원본 VM을 끄거나 서로 다른 IP를 사용하는지 확인하세요. 원본 MAC 주소는 원본 VM이 꺼져 있을 때만 복원하세요.',
    pName: 'VM 이름', pBridge: '운영 브리지', pRestoreMac: '원본 VM 의 MAC 으로 되돌리기 (원본이 꺼져 있을 때만)', pQcow2: '스냅샷을 위해 디스크 형식 변환', pOnboot: '노드 부팅 때 자동 시작',
    pConfirm: (v: number | null) => `확인하려면 VM 번호 ${v ?? ''} 를 입력하세요`,
    rTitle: (n: string) => `DR 훈련 보고서 — ${n}`, rVm: 'VM', rTest: '훈련 VM', rBoot: '부팅', rAgent: '게스트 에이전트', rNote: '메모', yes: '응답', no: '없음', sec: (s: number) => `${s}초`,
    rSummary: (p: number, n: number) => `${n}대 중 ${p}대 통과`, started: '시작', finished: '끝', trigger: '방식',
    done: '요청했습니다', confirmDel: (n: string, vmid: number | null) => `테스트 VM "${n}"${vmid != null ? ` (VMID ${vmid})` : ''} 을(를) 지울까요? 지우면 되돌릴 수 없습니다.`, drillTitle: 'DR 훈련 시작', ago: (s: number) => s < 3600 ? `${Math.max(1, Math.round(s / 60))}분 전` : s < 86400 ? `${Math.round(s / 3600)}시간 전` : `${Math.round(s / 86400)}일 전`,
    manageHint: '복제 예약 바꾸기·끝내기는 인벤토리의 VM 화면 \'Proxmox 복제\' 탭에서도 할 수 있습니다.',
    addVm: 'VM 보호 추가', addVmTitle: '복제할 VM 고르기', addVmLead: 'Proxmox 로 복제할 VMware 연결과 VM 을 고르면(여러 대 가능) 다음에서 보낼 노드를 정합니다. 복제 주기는 복제 작업의 복제 정책을 따릅니다. 첫 복제가 끝나면 테스트 VM · 훈련 · 복구에 쓸 수 있습니다.',
    sourceError: 'VMware 연결 목록을 불러오지 못했습니다. 창을 닫고 다시 시도하세요.', noVms: '이 연결에 표시할 VM이 없습니다.', noMatch: '검색 결과가 없습니다. VM 이름을 확인하세요.', optionsError: 'VM 설정을 불러오지 못했습니다. 창을 닫고 다시 시도하세요.', source: '원본 VMware', vm: 'VM', search: 'VM 이름으로 찾기', next: '다음', noSources: 'VMware 연결이 없습니다 — 설정 > 연결에서 먼저 등록하세요.', srcErr: '연결할 수 없음', already: '이미 복제 중',
    gAddNew: '새 VM 을 복제해서 추가', selectAll: '모두', nextN: (n: number) => `다음 (${n}대)`, gPick: '복제 중인 VM 에서 고르기', gAddN: (n: number) => `고른 ${n}대 추가`, gNoReplicas: '아직 복제 중인 VM 이 없습니다. \'새 VM 을 복제해서 추가\' 로 VMware 와 VM 을 고르세요.',
    endProtect: '보호 해제', endTitle: (n: string) => `'${n}' 보호 해제`, endText: 'Proxmox 로 복제를 끝냅니다. 원본 VM 은 그대로 운영됩니다.', endRemove: 'Proxmox 쪽 예비본(VM·디스크)도 지우기',
    alsoEnd: '그 VM 의 복제도 끝내기 (보호 해제)', powerOn: '켜기', powerOff: '끄기', stopDrill: '훈련 멈추기',
    gPolicy: '복제 정책', gPolicyLead: '작업의 모든 VM 에 같이 쓰는 값입니다. 저장하면 복제 주기는 작업의 모든 VM(새로 넣은 VM 포함)에 바로 적용됩니다. VM 을 새로 복제해서 넣을 때는 이 정책을 쓰고, 보낼 노드·저장소만 묻습니다.',
    pSched: '복제 주기', pSchedNone: 'VM 마다 따로 (작업에서 정하지 않음)', pDaily: '매일 정해진 시각', pEvery: '몇 시간마다', pKeepOther: (t: string) => `지금 값 유지 — ${t}`, pHours: '시간마다', pTime: '시각',
    pRpo: '복구 시점 목표 (RPO)', pRpoAuto: '복제 주기 + 1시간 (자동)', pRpoMin: (m: number) => m < 60 ? `${m}분` : m % 1440 === 0 ? `${m / 1440}일` : `${m / 60}시간`,
    pCopy: '테스트 VM · 훈련 사본 저장소', pCopySame: '복제본과 같은 저장소 (가장 빠름)', pMail: 'DR 훈련 결과 메일', pMailFail: '실패할 때만', pMailAlways: '항상 (통과도)', pMailOff: '보내지 않음',
    pCopyFrom: '다른 복제 작업 정책 가져오기', pCopied: (n: string) => `'${n}' 의 정책을 가져왔습니다 (저장해야 적용)`,
    inOther: (n: string) => `다른 복제 작업 '${n}' 에 있음`, oneGroup: '한 VM 은 한 복제 작업에만 넣을 수 있습니다 (작업마다 복제 주기·훈련이 달라서)',
    joinJob: '복제 작업에 넣기', joinTo: (n: string) => `'${n}' 에 넣기 (그 작업의 정책 적용)`, joinNew: '새 복제 작업 만들어 넣기',
    policyEdit: '정책 · 편집', diffChip: (n: number) => `VM ${n}대 주기 다름`, rpoChip: (t: string) => `RPO ${t}`,
    drGroupsT: '복제 작업별 DR 훈련', drGroupsSub: '작업에 설정한 순서대로 테스트 VM을 켜고 부팅과 게스트 에이전트 응답을 확인합니다.',
    colVms: 'VM', colDrillSched: '예약', colNext: '다음 훈련', colLastRes: '마지막 결과', noSched: '예약 없음 (수동만)', setSched: '예약 설정', setSchedOff: '예약 끄기',
    noGroupsDrill: 'DR 훈련은 복제 작업 단위로 합니다. 먼저 복제 작업을 만들고 VM 을 넣으세요.', makeGroup: '복제 작업 만들기', emptyGroup: 'VM 없음',
    noDrillsHow: '훈련 기록은 위 복제 작업에서 [지금 훈련] 을 누르거나, 작업에 예약한 시각이 되면 생깁니다. 직접 만든 테스트 VM은 훈련 기록에 포함되지 않습니다.',
    drillConfirm: (n: string, c: number) => `"${n}" 그룹의 VM ${c}대를 설정된 훈련 네트워크에서 켜 볼까요?\n운영망과 분리되어 있는지 확인하세요. 훈련 후 테스트 VM은 보관 설정에 따라 삭제됩니다.`,
    addMember: 'VM', goneVm: '끝낸 복제', removeMember: '빼기', removeMemberTitle: (vm: string, g: string) => `'${vm}' 을(를) '${g}' 에서 뺄까요?`,
    removeMemberText: '기본적으로 이 작업에서만 VM을 제외하며 복제는 계속됩니다. 아래에서 보호 해제를 선택하면 복제도 종료됩니다.',
    delTitle: (n: string) => `복제 작업 '${n}' 삭제`, delText: '작업 설정(켜는 순서 · 테스트 VM 기본값 · 예약 훈련)만 지웁니다. 작업에 든 VM 의 복제와 예비본, 테스트 VM 은 그대로 남습니다.',
    drillCard: 'DR 훈련 · 테스트 VM', testsLive: '켜져 있는 테스트 VM', nextExpiry: '다음 자동 삭제',
  },
  en: {
    protectedVms: 'Protected VMs', rpo: 'RPO compliance', lastDrill: 'Last DR drill', nextDrill: 'Next drill', none: 'none',
    late: (n: number) => `${n} behind schedule`, allOk: 'all on schedule', passed: 'Passed', failed: 'Failed', running: 'Running', vmsChecked: (n: number, m: number) => `${m}/${n} booted`,
    groups: 'Replication jobs', groupsSub: 'Click a row to edit its VMs and replication policy — VMs share a schedule, boot order and drills', newGroup: 'New replication job', ungrouped: 'VMs in no replication job',
    colGroup: 'Job / VM', colRoute: 'Source → target', colSched: 'Replica schedule', colLast: 'Last sync', colDrill: 'Drill', colAct: 'Actions',
    testVm: 'Test VM', drillNow: 'Drill now', recover: 'Recover', edit: 'Edit', del: 'Delete', protecting: 'protected', lateChip: 'late', errChip: 'error', noCopy: 'No replica yet',
    tests: 'Test VMs', testsSub: 'Copies of the replicas — replication keeps running', noTests: 'No test VMs. Create one from a job in Recovery plans.',
    colVm: 'VM', colSrc: 'Source', colState: 'State', colNet: 'Network', colExpire: 'Auto-delete', keep: 'Keep', extend: 'Extend', promote: 'Promote to production', remove: 'Remove', log: 'Log',
    drills: 'DR drill history', noDrills: 'No drills yet', colWhen: 'When', colTrig: 'Trigger', colResult: 'Result', report: 'Report', scheduled: 'scheduled', manual: 'manual',
    netDown: 'down', isolated: (b: string, v?: number | null) => `${b}${v ? ` VLAN ${v}` : ''}`, never: 'kept',
    state: { creating: 'creating', ready: 'ready', promoting: 'promoting', promoted: 'production VM', removing: 'removing', removed: 'removed', failed: 'failed' } as Record<string, string>,
    phase: { queued: 'queued', create: 'creating VM', wait_replica: 'waiting for the replica sync', clone: 'copying', convert: 'converting guest', identity: 'setting IP/name', attach: 'attaching disks', start: 'starting', running: 'running', stopped: 'stopped', remove: 'removing', detach: 'detaching', configure: 'configuring', qcow2: 'moving to qcow2' } as Record<string, string>,
    noReplicas: 'No VM is being replicated to Proxmox yet', noReplicasHint: "Create a replication job, choose VMware VMs and a target node, then review the protection policy.",
    needLicense: 'Site recovery for other hypervisors (replication, test VMs, DR drills) is an Enterprise feature. Existing test VMs can still be removed.',
    cancel: 'Cancel', save: 'Save', create: 'Create', run: 'Run', close: 'Close', print: 'Print / PDF',
    tTitle: (n: string) => `Create a test VM — ${n}`, tGroupTitle: (n: string) => `Create test VMs — ${n} (whole job)`,
    tLead: 'The test VM is created from the replica with a new MAC address. If you select a bridge, verify that it is isolated from production.',
    method: 'Copy method', fast: (t: string) => `storage snapshot (${t}) — seconds`, full: (gb: string) => `full copy of ${gb} — the next sync waits for it`,
    copyTo: 'Copy to storage', sameStorage: 'same storage as the replica', vchain: 'volume chain', shared: 'shared',
    network: 'Network', mNone: 'down (link off)', mBridge: 'bridge / VLAN', bridge: 'Bridge', vlan: 'VLAN (optional)',
    autoDel: 'Auto-delete', hours: (h: number) => `after ${h} h`, days: (d: number) => `after ${d} days`, keepForever: 'never (development)',
    startNow: 'Start it', identity: 'Change IP / host name (optional)', hostname: 'Host name', nic: (i: number, mac: string | null) => `NIC ${i}${mac ? ` (was ${mac})` : ''}`,
    ip: 'IP', prefix: 'Prefix', gw: 'Gateway', dns: 'DNS (comma)',
    idHint: 'Applied at first boot — Linux: NetworkManager, netplan, ifupdown, ifcfg; Windows: PowerShell. IPv4 only. A domain-joined Windows only gets its local name changed.',
    useMemberId: "Use each VM's IP/name set in the job",
    gTitle: (e: boolean) => (e ? 'Edit replication job — VMs · replication policy' : 'New replication job — VMs · replication policy'), gName: 'Job name', gMembers: 'VMs to replicate — boot order', thisJob: 'this job', gDelay: 'wait before next (s)', gAdd: 'Add VM',
    gTestDefaults: 'Test VM defaults', gDrill: 'Scheduled DR drill', gDrillOn: 'Run scheduled drills', weekly: 'Weekly', monthly: 'Monthly', week: { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', last: 'last' } as Record<string, string>,
    day: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], time: 'Time', keepAfter: 'Keep after the drill (min, 0 = remove at once)', bootWait: 'Boot wait per VM (min)',
    drillNet: 'Drill network', useId: "Use each VM's IP/name during drills", memberId: 'IP/name', applySched: 'Change the replica schedule of every VM', applyBtn: 'Apply to the job',
    daily: 'Daily', every: (h: number) => `every ${h} h`,
    fTitle: (n: string) => `Recover — ${n}`, fLead: 'Selected replicas start in order as production VMs on Proxmox. Replication ends for these VMs. The VMware originals are not shut down automatically.',
    fNetDown: 'Start with the network disconnected', fConfirm: (n: string) => `Type the job name '${n}' to confirm`,
    pTitle: (n: string) => `Promote to production — ${n}`, pLead: 'The test VM keeps its data, detaches from the replica and connects to production. The test tag and automatic deletion are removed. Replication from VMware continues.',
    pWarn: 'Before connecting to production, shut down the source VM or verify that the IP addresses differ. Restore the original MAC address only if the source VM is off.',
    pName: 'VM name', pBridge: 'Production bridge', pRestoreMac: 'Restore the source MAC addresses (only when the source is off)', pQcow2: 'Convert disk format for snapshots', pOnboot: 'Start at node boot',
    pConfirm: (v: number | null) => `Type the VM id ${v ?? ''} to confirm`,
    rTitle: (n: string) => `DR drill report — ${n}`, rVm: 'VM', rTest: 'Drill VM', rBoot: 'Boot', rAgent: 'Guest agent', rNote: 'Note', yes: 'answered', no: 'none', sec: (s: number) => `${s} s`,
    rSummary: (p: number, n: number) => `${p} of ${n} passed`, started: 'Started', finished: 'Finished', trigger: 'Trigger',
    done: 'Requested', confirmDel: (n: string, vmid: number | null) => `Remove the test VM "${n}"${vmid != null ? ` (VMID ${vmid})` : ''}? This cannot be undone.`, drillTitle: 'Start DR drill', ago: (s: number) => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`,
    manageHint: "Change the schedule or end a replica from the VM's 'Replication to Proxmox' tab in the inventory as well.",
    addVm: 'Protect a VM', addVmTitle: 'Pick VMs to replicate', addVmLead: 'Pick the VMware connection and the VMs to replicate to Proxmox; next you choose the target node. The schedule follows the replication policy of the job. Once the first copy is done, the VM can be tested, drilled and recovered.',
    sourceError: 'Could not load VMware connections. Close this dialog and try again.', noVms: 'No VMs to display for this connection.', noMatch: 'No matches. Check the VM name.', optionsError: 'Could not load VM settings. Close this dialog and try again.', source: 'VMware source', vm: 'VM', search: 'Find a VM by name', next: 'Next', noSources: 'No VMware connection — add one in Settings > Connections first.', srcErr: 'unreachable', already: 'already replicated',
    gAddNew: 'Replicate new VMs and add them', selectAll: 'All', nextN: (n: number) => `Next (${n})`, gPick: 'Pick from replicated VMs', gAddN: (n: number) => `Add ${n} selected`, gNoReplicas: "No VM is replicated yet. Use 'Replicate a new VM and add it' to pick a VMware VM.",
    endProtect: 'Unprotect', endTitle: (n: string) => `Unprotect '${n}'`, endText: 'Ends the replication to Proxmox. The source VM keeps running.', endRemove: 'Also remove the Proxmox standby copy (VM and disks)',
    alsoEnd: "Also end that VM's replica (unprotect)", powerOn: 'Start', powerOff: 'Shut down', stopDrill: 'Stop drill',
    gPolicy: 'Replication policy', gPolicyLead: 'Values shared by every VM of the job. On save the schedule is applied to all its VMs, new ones included. VMs replicated into the job use this policy; only the target node and storage are asked.',
    pSched: 'Replica schedule', pSchedNone: 'Per VM (not set by the job)', pDaily: 'Daily at set times', pEvery: 'Every few hours', pKeepOther: (t: string) => `Keep current — ${t}`, pHours: 'hours', pTime: 'Time',
    pRpo: 'Recovery point objective (RPO)', pRpoAuto: 'Schedule + 1 hour (auto)', pRpoMin: (m: number) => m < 60 ? `${m} min` : m % 1440 === 0 ? `${m / 1440} d` : `${m / 60} h`,
    pCopy: 'Storage for test and drill copies', pCopySame: 'Same storage as the replica (fastest)', pMail: 'DR drill result mail', pMailFail: 'Only on failure', pMailAlways: 'Always (passes too)', pMailOff: 'Never',
    pCopyFrom: 'Copy the policy of another job', pCopied: (n: string) => `Copied the policy of '${n}' (save to apply)`,
    inOther: (n: string) => `in job '${n}'`, oneGroup: 'A VM can be in one replication job only (jobs differ in schedule and drills)',
    joinJob: 'Add to a job', joinTo: (n: string) => `Add to '${n}' (its policy applies)`, joinNew: 'Create a new job with it',
    policyEdit: 'Policy · edit', diffChip: (n: number) => `${n} VMs on another schedule`, rpoChip: (t: string) => `RPO ${t}`,
    drGroupsT: 'Drills by replication job', drGroupsSub: "Test VMs start in the configured order. The drill checks boot status and guest agent response.",
    colVms: 'VMs', colDrillSched: 'Schedule', colNext: 'Next drill', colLastRes: 'Last result', noSched: 'not scheduled (manual only)', setSched: 'Schedule', setSchedOff: 'Turn schedule off',
    noGroupsDrill: 'Drills run per replication job. Create a replication job with VMs first.', makeGroup: 'Create a replication job', emptyGroup: 'no VMs',
    noDrillsHow: "Drill records appear when you press [Drill now] on a job above, or when a job's scheduled time comes. Manually created test VMs are excluded.",
    drillConfirm: (n: string, c: number) => `Start a DR drill now that boots the ${c} VM${c === 1 ? '' : 's'} of group "${n}" on the configured drill network?\nCheck that the network is isolated from production. Test VMs are deleted according to the retention setting.`,
    addMember: 'VM', goneVm: 'ended replica', removeMember: 'Remove', removeMemberTitle: (vm: string, g: string) => `Remove '${vm}' from '${g}'?`,
    removeMemberText: 'Removing the VM from this job leaves replication running unless you also select Unprotect below.',
    delTitle: (n: string) => `Delete replication job '${n}'`, delText: 'Only the job settings (boot order, test VM defaults, scheduled drills) are removed. The replicas of its VMs, their standby copies and test VMs stay.',
    drillCard: 'DR drills · test VMs', testsLive: 'Test VMs running', nextExpiry: 'Next auto-delete',
  },
}
type L = typeof TXT.ko

/** 복제 작업 마법사 (7단계) */
const WZ = {
  ko: {
    steps: ['VM · 순서', '대상', '네트워크', 'IP 바꾸기', '보호 정책', '사전 점검', '요약'],
    lead: [
      '복제 작업에 넣을 VM 과 켜는 순서를 정합니다. 복제 중인 VM 에서 고르거나, 새 VM 을 복제해서 넣으세요.',
      'VM별 복제 대상과 저장소의 여유 공간, 여러 복원 지점을 보관할 수 있는지 확인하세요.',
      '원본 VMware 포트그룹마다 장애 전환 때 붙을 브리지 · VLAN 과, 테스트 VM · DR 훈련 때 붙을 격리망을 정합니다.',
      '복구 사이트에서 IP 가 다르면 규칙(앞자리 바꾸기)을 정하고 적용하세요. 원본의 고정 IP(VMware Tools)에 규칙을 적용해 VM 마다 채웁니다.',
      '복제 주기 · 복구 시점 목표 · 복구 지점 개수 · 앱 일관성 · 대역폭 · 훈련 예약을 정합니다.',
      '저장 전에 복제 상태와 변경 추적, 대상 여유 공간, 복구 지점과 네트워크 설정을 확인합니다.',
      '정한 내용을 확인하고 저장하세요. 저장하면 정책은 작업의 모든 VM 에 바로 적용됩니다.',
    ],
    orderHint: '위에서부터 차례로 켜집니다', tNode: '대상 노드', tStorage: '저장소 · 여유', tPoints: '복구 지점 여러 개', yes: '예', no: '아니오', none: '없음', onlyLast: '마지막 복제본만',
    targetHint: '대상 노드 · 저장소는 복제를 시작할 때 정해집니다. 바꾸려면 그 VM 의 복제를 끝내고 새로 복제하세요.',
    noPg: '복제본에 기록된 원본 포트그룹이 없습니다 (첫 복제 전이거나 NIC 이 없음). 첫 복제가 끝난 뒤 다시 여세요.',
    nSource: '원본 포트그룹', nFail: '장애 전환 때', nTest: '테스트 · 훈련 때', nDefault: '복제 시작 때 정한 브리지', test: '테스트',
    netHint: '정하지 않은 포트그룹은 복제를 시작할 때 정한 브리지에 붙고, 테스트 · 훈련 때는 끊긴 채로 켜집니다.',
    ipRules: 'IP 규칙', ipFrom: '원본 앞자리', ipTo: '복구 사이트 앞자리', ipAdd: '규칙 추가', ipApply: '규칙을 VM 에 적용',
    ipHint: "예: 10.10.30. → 10.20.30. 이면 10.10.30.11 은 10.20.30.11 이 됩니다. 적용한 뒤 VM 마다 고칠 수 있습니다. 장애 전환 · 훈련에서 'IP 바꾸기' 를 고르면 이 값으로 켭니다.",
    ipPerVm: 'VM 마다 복구 사이트 IP', srcIp: (s: string) => `원본 ${s}`, noSrcIp: '원본 고정 IP 없음 (DHCP 이거나 VMware Tools 없음)',
    protect: '보호', pointsKeep: '복구 지점', pointsLast: '마지막 복제본만 (1개)', pointsN: (n: number) => `최근 ${n}개`, daily: '하루 1개 더 남기기', days: (d: number) => `${d}일`,
    pointsHint: '복제가 끝날 때마다 대상 저장소 스냅샷으로 시점을 남깁니다. 장애 전환 · 테스트 VM 에서 시점을 고를 수 있습니다 (랜섬웨어 · 잘못된 변경 대비). 스냅샷은 바뀐 블록만 차지합니다 — 대략 한 번 복제의 변경량 × 개수. 1개로 줄이면 다음 복제 때 남은 지점을 지웁니다.',
    quiesce: '앱 일관성', quiesceHint: '복제 스냅샷 때 게스트 파일 시스템 · DB 를 멈춰 일관된 시점을 만듭니다. 실패하면 일반 스냅샷으로 계속합니다.',
    rate: '복사 대역폭 상한', rpoMail: 'RPO 목표를 넘으면 메일',
    cMissing: '복제를 찾을 수 없습니다', cCopy: '복제본 있음', cNoCopy: '첫 복제가 아직 끝나지 않았습니다', cErr: (e: string) => `마지막 복제 오류: ${e}`, cFailed: '이미 장애 전환된 VM 입니다',
    cCbt: '변경 추적 기준점이 없어 다음 복제는 전체 복사가 됩니다', cSpace: (f: string) => `대상 저장소 여유 공간이 적습니다 (${f})`, cSpaceOk: (s: string) => `대상 저장소 ${s}`,
    cPoints: '복구 지점을 남길 수 있는 저장소', cNoPoints: '이 저장소는 스냅샷을 못 써서 마지막 복제본만 남습니다',
    cUnmapped: (s: string) => `복제 시작 때 정한 브리지를 그대로 쓰는 포트그룹: ${s}`,
    pfOk: '모두 통과', pfWarns: (n: number) => `주의 ${n}건`, pfErrors: (n: number) => `오류 ${n}건`, recheck: '다시 점검',
    idCount: (n: number, t: number) => (n ? `${t}대 중 ${n}대 바꿈` : '바꾸지 않음 (원래 IP 그대로)'), back: '이전', create: '만들기',
  },
  en: {
    steps: ['VMs · order', 'Target', 'Network', 'Re-IP', 'Protection', 'Preflight', 'Summary'],
    lead: [
      'Choose the VMs of this replication job and their boot order. Pick from running replicas or replicate a new VM.',
      'Check each target node, storage, free space and support for multiple restore points.',
      'For each source VMware port group, the bridge and VLAN used at failover, and the isolated network used by test VMs and DR drills.',
      'If IPs differ at the recovery site, set prefix rules and apply them. They are applied to the static IPs the source reports through VMware Tools.',
      'Replication schedule, recovery point objective, recovery points, application consistency, bandwidth and drill schedule.',
      'Check replica state, change tracking, free space, recovery points and network mapping before saving.',
      'Check and save. The policy applies to every VM of the job right away.',
    ],
    orderHint: 'booted top to bottom', tNode: 'Target node', tStorage: 'Storage · free', tPoints: 'Multiple recovery points', yes: 'Yes', no: 'No', none: 'None', onlyLast: 'Latest replica only',
    targetHint: 'The target node and storage are set when replication starts. To change them, end the replica of that VM and replicate it again.',
    noPg: 'No source port group recorded on the replicas yet (before the first copy, or no NIC). Open this again after the first copy.',
    nSource: 'Source port group', nFail: 'At failover', nTest: 'In tests · drills', nDefault: 'Bridge chosen at replication start', test: 'test',
    netHint: 'Port groups left unset use the bridge chosen when replication started, and stay disconnected in tests and drills.',
    ipRules: 'IP rules', ipFrom: 'Source prefix', ipTo: 'Recovery prefix', ipAdd: 'Add rule', ipApply: 'Apply rules to VMs',
    ipHint: "e.g. 10.10.30. → 10.20.30. turns 10.10.30.11 into 10.20.30.11. You can edit each VM afterwards. Failover and drills use these values when 'Re-IP' is chosen.",
    ipPerVm: 'Recovery site IP per VM', srcIp: (s: string) => `source ${s}`, noSrcIp: 'no static IP on the source (DHCP, or no VMware Tools)',
    protect: 'Protection', pointsKeep: 'Recovery points', pointsLast: 'Latest replica only (1)', pointsN: (n: number) => `Last ${n}`, daily: 'Also keep one a day for', days: (d: number) => `${d} days`,
    pointsHint: 'A target storage snapshot is kept after every sync. Failover and test VMs can pick a point in time (ransomware, bad changes). Snapshots only hold changed blocks — roughly the changes of one sync × the count. Set back to 1 and the next sync removes the points left.',
    quiesce: 'Application consistency', quiesceHint: 'Quiesces the guest file systems and databases for the replication snapshot. Falls back to a normal snapshot if it fails.',
    rate: 'Copy bandwidth cap', rpoMail: 'Mail when the RPO target is missed',
    cMissing: 'Replica not found', cCopy: 'Replica present', cNoCopy: 'The first copy has not finished', cErr: (e: string) => `Last sync error: ${e}`, cFailed: 'Already failed over',
    cCbt: 'No change tracking baseline. The next sync copies everything', cSpace: (f: string) => `Low free space on the target storage (${f})`, cSpaceOk: (s: string) => `Target storage ${s}`,
    cPoints: 'Storage can keep recovery points', cNoPoints: 'This storage has no snapshots: only the latest replica is kept',
    cUnmapped: (s: string) => `Port groups on the bridge chosen at replication start: ${s}`,
    pfOk: 'All passed', pfWarns: (n: number) => `${n} warnings`, pfErrors: (n: number) => `${n} errors`, recheck: 'Check again',
    idCount: (n: number, t: number) => (n ? `Changed for ${n} of ${t}` : 'Not changed (original IPs)'), back: 'Back', create: 'Create',
  },
}

const GiB = 1024 ** 3
const fmtSize = (b: number | null | undefined) => (b == null ? '—' : b >= GiB ? `${(b / GiB).toFixed(1)} GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} MB` : `${Math.round(b / 1024)} KB`)
const fmtRate = (bps: number | null | undefined) => bps == null ? '—' : srRate(bps)
const fmtDur = (sec: number | null | undefined, ko: boolean) => {
  if (sec == null || !Number.isFinite(sec)) return '—'
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60)
  if (h && !m) return ko ? h + '시간' : h + ' h'
  if (!h && m && !s) return ko ? m + '분' : m + ' min'
  return ko ? (h ? `${h}시간 ${m}분` : m ? `${m}분 ${s}초` : `${s}초`) : (h ? `${h} h ${m} min` : m ? `${m} min ${s} s` : `${s} s`)
}

/** VM 하나의 복제 상태 — 복사 중이면 막대·% · 복사한 양/전체 · 남은 양 · 속도 · 남은 시간, 아니면 마지막 회차 */
function ReplicaTransfer({ r, ko, compact }: { r: Replica; ko: boolean; compact?: boolean }) {
  const t = r.transfer
  if (t) {
    const head = ko ? (t.phase === 'full' ? '첫 전체 복사' : '변경분 복사') : (t.phase === 'full' ? 'Full copy' : 'Changes')
    return (
      <Box data-testid={`dr-transfer-${r.id}`} sx={{ minWidth: compact ? 200 : 260 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
          <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--mui-palette-primary-main)' }}>{head} {t.pct != null ? `${t.pct}%` : ''}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{fmtRate(t.bps)}</Typography>
        </Box>
        <LinearProgress variant={t.pct != null ? 'determinate' : 'indeterminate'} value={t.pct ?? 0} sx={{ my: 0.4, height: 6, borderRadius: '3px' }} />
        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
          {t.totalBytes != null ? (ko ? `${fmtSize(t.doneBytes)} / ${fmtSize(t.totalBytes)} · 남은 ${fmtSize(t.remainingBytes)}` : `${fmtSize(t.doneBytes)} / ${fmtSize(t.totalBytes)} · ${fmtSize(t.remainingBytes)} left`) : ''}
          {t.etaSec != null ? (ko ? ` · 약 ${fmtDur(t.etaSec, ko)} 남음` : ` · about ${fmtDur(t.etaSec, ko)} left`) : ''}
        </Typography>
      </Box>
    )
  }
  const last = r.recent?.find(x => x.ok)
  if (!last) return <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{r.hasCopy ? '—' : (ko ? '첫 복사 대기' : 'waiting for the first copy')}</Typography>
  return (
    <Box data-testid={`dr-lastrun-${r.id}`}>
      <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
        {ko ? `마지막 ${last.kind === 'full' ? '전체' : '변경분'} ${fmtSize(last.bytes)} · ${fmtDur(last.durationSec, ko)} · 평균 ${fmtRate(last.bps)}` : `last ${last.kind === 'full' ? 'full' : 'changes'} ${fmtSize(last.bytes)} · ${fmtDur(last.durationSec, ko)} · avg ${fmtRate(last.bps)}`}
      </Typography>
      {!compact && r.nextRunAt && <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{ko ? '다음 복제' : 'next'} {fmtTime(r.nextRunAt, ko)}</Typography>}
    </Box>
  )
}

const fmtTime = (iso: string | null | undefined, ko: boolean) => (iso ? new Date(iso).toLocaleString(ko ? 'ko-KR' : 'en-GB', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
// MOAVI: 1 TiB 넘으면 TiB 로 (14368 GiB → 14.0 TiB), 그 아래는 천 단위 쉼표
const gib = (b: number) => (b >= 1024 ** 4 ? `${(b / 1024 ** 4).toFixed(1)} TiB` : `${(b / 1024 ** 3).toLocaleString('en-US', { minimumFractionDigits: b > 100 * 1024 ** 3 ? 0 : 1, maximumFractionDigits: b > 100 * 1024 ** 3 ? 0 : 1 })} GiB`)
const netLabel = (n: Net | null | undefined, L: L) => (!n || n.mode === 'down' ? L.netDown
  : n.mode === 'map' ? n.map?.map(r => `${r.source} → ${r.mode === 'down' ? L.netDown : L.isolated(r.bridge || '—', r.vlan)}`).join(' · ') || '—'
  : L.isolated(n.bridge || '—', n.vlan))

function Kpi({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: 'ok' | 'warn' | 'error' }) {
  return (
    <Card variant='outlined' sx={{ flex: '1 1 160px' }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant='caption' color='text.secondary'>{label}</Typography>
        <Typography variant='h5' sx={{ fontWeight: 600, color: tone === 'ok' ? 'success.main' : tone === 'warn' ? 'warning.main' : tone === 'error' ? 'error.main' : undefined }}>{value}</Typography>
        {sub && <Typography variant='caption' color='text.secondary'>{sub}</Typography>}
      </CardContent>
    </Card>
  )
}

function RpoChip({ r, L }: { r: Replica | null; L: L }) {
  if (!r) return <span>{L.goneVm}</span>
  if (!r.hasCopy && r.rpo.reason === 'error') return <Tooltip title={r.lastError || ''}><Chip size='small' color='error' label={L.errChip} /></Tooltip>
  if (!r.hasCopy) return <Chip size='small' label={L.noCopy} />
  const age = r.rpo.ageSec != null ? L.ago(r.rpo.ageSec) : '—'
  const label = `${age} · ${r.rpo.ok ? L.protecting : r.rpo.reason === 'error' ? L.errChip : L.lateChip}`
  return <Tooltip title={r.lastError || ''}><Chip size='small' variant='outlined' color={r.rpo.ok ? 'success' : r.rpo.reason === 'error' ? 'error' : 'warning'} label={label} /></Tooltip>
}

/** 네트워크 고르기 */
function NetPicker({ value, onChange, bridges, L }: { value: Net; onChange: (n: Net) => void; bridges: string[]; L: L }) {
  return (
    <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: value.mode === 'bridge' ? 'repeat(auto-fit, minmax(140px, 1fr))' : 'minmax(0,1fr)', alignItems: 'center' }}>
      <TextField select size='small' label={L.network} value={value.mode} onChange={e => onChange({ ...value, mode: e.target.value as Net['mode'], bridge: value.bridge || bridges[0] || null })} sx={{ minWidth: 170 }}>
        <MenuItem value='down'>{L.mNone}</MenuItem>
        <MenuItem value='bridge'>{L.mBridge}</MenuItem>
      </TextField>
      {value.mode === 'bridge' && (
        <>
          {bridges.length > 0
            ? <TextField select size='small' label={L.bridge} value={value.bridge || ''} onChange={e => onChange({ ...value, bridge: e.target.value })} sx={{ minWidth: 120 }}>{bridges.map(b => <MenuItem key={b} value={b}>{b}</MenuItem>)}</TextField>
            : <TextField size='small' label={L.bridge} value={value.bridge || ''} onChange={e => onChange({ ...value, bridge: e.target.value })} sx={{ width: 120 }} />}
          <TextField size='small' label={L.vlan} type='number' value={value.vlan ?? ''} onChange={e => onChange({ ...value, vlan: e.target.value ? Number(e.target.value) : null })} sx={{ width: 140 }} />
        </>
      )}
    </Box>
  )
}

/** 복구 지점 고르기 — '' = 마지막 복제본. 값은 지점 id (VM 하나) 또는 시각 (그룹) */
function PointPicker({ points, value, onChange, byTime, ko }: { points: { id: string; at: string; quiesced: boolean }[]; value: string; onChange: (v: string) => void; byTime?: boolean; ko: boolean }) {
  if (!points.length) return null
  const fmt = (at: string) => new Date(at).toLocaleString(ko ? 'ko-KR' : 'en-US', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  return (
    <TextField select size='small' label={ko ? '복구 시점' : 'Recovery point'} value={value} onChange={e => onChange(e.target.value)} sx={{ minWidth: 'min(300px,100%)' }} SelectProps={{ displayEmpty: true, inputProps: { 'data-testid': 'dr-point' } }} InputLabelProps={{ shrink: true }}>
      <MenuItem value=''>{ko ? '마지막 복제본 (가장 최근)' : 'Latest replica'}</MenuItem>
      {points.map(p => <MenuItem key={p.id} value={byTime ? p.at : p.id}>{fmt(p.at)}{p.quiesced ? (ko ? ' · 앱 일관성' : ' · app-consistent') : ''}</MenuItem>)}
    </TextField>
  )
}

const KEEP_CHOICES = [2, 4, 8, 24, 72, 168]
function KeepPicker({ value, onChange, L, label }: { value: number | null; onChange: (h: number | null) => void; L: L; label?: string }) {
  return (
    <TextField select size='small' label={label ?? L.autoDel} value={value ?? 0} onChange={e => onChange(Number(e.target.value) || null)} sx={{ minWidth: 160 }}>
      {KEEP_CHOICES.map(h => <MenuItem key={h} value={h}>{h >= 24 ? L.days(h / 24) : L.hours(h)}</MenuItem>)}
      <MenuItem value={0}>{L.keepForever}</MenuItem>
    </TextField>
  )
}

/** IP·호스트 이름 — NIC 은 그 복제의 선택지에서 */
function IdentityEditor({ value, onChange, nics, L }: { value: Identity; onChange: (v: Identity) => void; nics: Options['nics']; L: L }) {
  const v = value ?? {}
  const nicOf = (i: number) => v.nics?.find(n => n.index === i) ?? { index: i, address: '', prefix: 24, gateway: '', dns: '' }
  const setNic = (i: number, patch: Partial<NicId>) => {
    const others = (v.nics ?? []).filter(n => n.index !== i)
    onChange({ ...v, nics: [...others, { ...nicOf(i), ...patch }].sort((a, b) => a.index - b.index) })
  }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <TextField size='small' label={L.hostname} value={v.hostname ?? ''} onChange={e => onChange({ ...v, hostname: e.target.value })} sx={{ maxWidth: 260 }} />
      {nics.map(n => {
        const cur = nicOf(n.index)
        return (
          <Box key={n.index} sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <Typography variant='caption' sx={{ width: 170 }}>{L.nic(n.index, n.mac)}</Typography>
            <TextField size='small' label={L.ip} value={cur.address} onChange={e => setNic(n.index, { address: e.target.value })} sx={{ width: 150 }} />
            <TextField size='small' label={L.prefix} type='number' value={cur.prefix} onChange={e => setNic(n.index, { prefix: e.target.value })} sx={{ width: 90 }} />
            <TextField size='small' label={L.gw} value={cur.gateway ?? ''} onChange={e => setNic(n.index, { gateway: e.target.value })} sx={{ width: 150 }} />
            <TextField size='small' label={L.dns} value={Array.isArray(cur.dns) ? cur.dns.join(', ') : cur.dns ?? ''} onChange={e => setNic(n.index, { dns: e.target.value })} sx={{ width: 180 }} />
          </Box>
        )
      })}
      <Typography variant='caption' color='text.secondary'>{L.idHint}</Typography>
    </Box>
  )
}

function useOptions(jobId: string | null) {
  return useSWR<{ data: Options }>(jobId ? `${API}?options=${encodeURIComponent(jobId)}` : null, fetcher, { revalidateOnFocus: false })
}

/** 테스트 VM 만들기 (VM 하나 또는 그룹 전체) */
function TestDialog({
  target,
  group,
  choose,
  onClose,
  onDone,
  L
}: {
  group?: Group
  choose: (target: { replica?: Replica; group?: Group }) => void
  target: { replica?: Replica; group?: Group } | null
  onClose: () => void
  onDone: () => void
  L: L
}) {
  const toast = useToast()
  const jobId = target?.replica?.id ?? target?.group?.members.find((m) => m.replica?.hasCopy)?.jobId ?? null
  const { data: opt, error: optionsError } = useOptions(jobId)
  const o = opt?.data
  const g = target?.group
  const [net, setNet] = useState<Net>({ mode: 'down' })
  const [keep, setKeep] = useState<number | null>(8)
  const [start, setStart] = useState(true)
  const [copyStorage, setCopyStorage] = useState('')
  const [idOn, setIdOn] = useState(false)
  const [identity, setIdentity] = useState<Identity>(null)
  const [useMemberId, setUseMemberId] = useState(true)
  const [busy, setBusy] = useState(false)
  const [point, setPoint] = useState('')
  const ko = useLocale() !== 'en'
  useEffect(() => {
    if (!target) return
    setNet(g?.testNetwork ?? { mode: 'down' })
    setKeep(g ? g.testKeepHours : 8)
    setStart(true)
    setCopyStorage(g?.copyStorage ?? '')
    setIdOn(false)
    setIdentity(null)
    setBusy(false)
    setPoint('')
  }, [target, g])
  if (!target) return null
  const rs = o?.replicaStorages ?? []
  const fast = !copyStorage && rs.length > 0 && rs.every((s) => s.method !== 'copy')
  const submit = async () => {
    setBusy(true)
    try {
      if (g)
        await post({ action: 'groupTest', groupId: g.id, network: net, keepHours: keep, start, useIdentity: useMemberId, at: point || null })
      else
        await post({
          action: 'createTest',
          jobId,
          network: net,
          keepHours: keep,
          start,
          copyStorage: point ? null : copyStorage || null,
          identity: idOn ? identity : null,
          pointId: point || null
        })
      toast.success(L.done)
      onDone()
      onClose()
    } catch (e: any) {
      toast.error(String(e?.message || e))
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth sx={sheet()}>
      <RecoveryTitle
        icon='flask-line'
        title={g ? L.tGroupTitle(g.name) : L.tTitle(vmLabel(target.replica, L.goneVm))}
        subtitle={'VMware → Proxmox'}
        onClose={onClose}
      />
      <DialogContent
        sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important', overflowWrap: 'anywhere', '& > *': { flexShrink: 0 } }}
      >
        <Alert severity='info'>{L.tLead}</Alert>
        <NetPanel title={ko ? '테스트 대상' : 'Test target'} icon='stack-line'>
          <Box sx={formBody}>
            {group ? (
              <TextField
                select
                size='small'
                label={ko ? '대상' : 'Target'}
                disabled={busy}
                value={g ? '' : (jobId ?? '')}
                SelectProps={{ displayEmpty: true }}
                InputLabelProps={{ shrink: true }}
                onChange={(e) => {
                  const id = e.target.value
                  const replica = group.members.find((m) => m.jobId === id)?.replica
                  if (!id) choose({ group })
                  else if (replica) choose({ replica })
                }}
              >
                <MenuItem value=''>
                  {group.name} · {ko ? '전체' : 'All'}
                </MenuItem>
                {group.members.map((m) => (
                  <MenuItem key={m.jobId} value={m.jobId} disabled={!m.replica?.hasCopy || !!m.replica.failover}>
                    {vmLabel(m.replica, L.goneVm)}
                  </MenuItem>
                ))}
              </TextField>
            ) : (
              <b>{target.replica ? vmLabel(target.replica, L.goneVm) : g?.name}</b>
            )}
            <PointPicker ko={ko} byTime={!!g} value={point} onChange={setPoint} points={g ? groupPoints(g) : (target.replica?.points ?? [])} />
            {optionsError && <Alert severity='error'>{L.optionsError}</Alert>}
            {!o && !optionsError && <CircularProgress size={22} />}
            {o && !g && !point && (
              <Box sx={{ display: 'grid', gap: 0.75 }}>
                {/* MOAVI: 다른 칸과 같은 폭, 비어 있어도 '같은 저장소'가 보이게 (전에는 이름표만 칸 안에 떠 있었음) */}
                <TextField
                  select
                  fullWidth
                  size='small'
                  label={L.copyTo}
                  value={copyStorage}
                  onChange={(e) => setCopyStorage(e.target.value)}
                  SelectProps={{ displayEmpty: true }}
                  InputLabelProps={{ shrink: true }}
                >
                  <MenuItem value=''>
                    {L.sameStorage} ({rs.map((s) => s.id).join(', ')})
                  </MenuItem>
                  {o.storages.map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.id} · {s.type}
                      {s.shared ? ` · ${L.shared}` : ''}
                      {s.volumeChain ? ` · ${L.vchain}` : ''} · {gib(s.availBytes)}
                    </MenuItem>
                  ))}
                </TextField>
                <Typography variant='caption' sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: fast ? 'success.main' : 'warning.main' }}>
                  <i className={fast ? 'ri-flashlight-line' : 'ri-time-line'} />
                  {`${L.method}: ${fast ? L.fast(rs.map((s) => s.type).join('·')) : L.full(gib(o.diskBytes))}`}
                </Typography>
              </Box>
            )}
            {o && !g && !point && !fast && (
              <Typography variant='caption'>
                {ko ? '전체 복사가 끝날 때까지 다음 복제가 대기합니다.' : 'The next replication waits for the full copy.'}
              </Typography>
            )}
          </Box>
        </NetPanel>
        {o && (
          <NetPanel title={ko ? '격리와 보관' : 'Isolation and retention'} icon='global-line'>
            <Box sx={formBody}>
              {net.mode === 'map' ? (
                <Alert severity='info' sx={{ py: 0 }}>
                  {ko
                    ? `포트그룹마다 정한 테스트망: ${(net.map ?? []).map((r) => `${r.source} → ${r.mode === 'bridge' ? r.bridge : '끊김'}`).join(', ')}`
                    : `Per port group: ${(net.map ?? []).map((r) => `${r.source} → ${r.mode === 'bridge' ? r.bridge : 'down'}`).join(', ')}`}
                </Alert>
              ) : (
                <NetPicker value={net} onChange={setNet} bridges={o.bridges} L={L} />
              )}
              <KeepPicker value={keep} onChange={setKeep} L={L} />
              {/* MOAVI: 켜고 끄는 것은 입력 칸 옆이 아니라 한 줄에 모아서 */}
              <Box sx={{ display: 'flex', columnGap: 3, rowGap: 0.5, alignItems: 'center', flexWrap: 'wrap' }}>
                <FormControlLabel control={<Switch checked={start} onChange={(e) => setStart(e.target.checked)} />} label={L.startNow} />
                {g ? (
                  <FormControlLabel
                    control={<Checkbox checked={useMemberId} onChange={(e) => setUseMemberId(e.target.checked)} />}
                    label={L.useMemberId}
                  />
                ) : (
                  <FormControlLabel control={<Switch checked={idOn} onChange={(e) => setIdOn(e.target.checked)} />} label={L.identity} />
                )}
              </Box>
            </Box>
          </NetPanel>
        )}
        {o && !g && idOn && (
          <NetPanel title={o.name + (ko ? ' · 첫 부팅 설정' : ' · First boot')} icon='computer-line'>
            <Box sx={formBody}>
              <IdentityEditor value={identity} onChange={setIdentity} nics={o.nics} L={L} />
            </Box>
          </NetPanel>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button onClick={onClose}>{L.cancel}</Button>
        <Button variant='contained' disabled={busy || !o} onClick={submit}>
          {L.create}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** 그룹 멤버 한 줄의 IP·이름 (그 복제의 NIC 을 읽어 옴) */
function MemberIdentity({ jobId, value, onChange, L }: { jobId: string; value: Identity; onChange: (v: Identity) => void; L: L }) {
  const { data, error } = useOptions(jobId)
  if (error && !data?.data) return <Alert severity='error'>{L.optionsError}</Alert>
  if (!data?.data) return <CircularProgress size={18} />
  return <IdentityEditor value={value} onChange={onChange} nics={data.data.nics} L={L} />
}

/** 원본 VMware · VM 고르기 → 기존 복제 설정 창 (인벤토리의 Proxmox 복제 탭과 같은 것) → 시작된 복제의 id */
function AddProtection({ open, onClose, onAdded, taken, L, job }: { open: boolean; onClose: () => void; onAdded: (jobIds: string[]) => void; taken: Set<string>; L: L; job?: ComponentProps<typeof ReplicaDialog>['job'] }) {
  const { data, error, isLoading } = useSWR<{ data: Source[] }>(open ? `${API}?sources=1` : null, fetcher, { revalidateOnFocus: false })
  const tr = useNetText()
  const [page, setPage] = useState(0)
  const [ascending, setAscending] = useState(true)
  const [connId, setConnId] = useState('')
  const [q, setQ] = useState('')
  // 여러 대를 한꺼번에 — 고른 VM (mor → 이름)
  const [picked, setPicked] = useState<Map<string, string>>(new Map())
  const [step, setStep] = useState<'pick' | 'replica'>('pick')
  const sources = (data?.data ?? []).filter(x => x.type === 'vmware')
  const src = sources.find(x => x.id === connId) ?? null
  const vms = (src?.vms ?? []).filter(v => !q || v.name.toLowerCase().includes(q.toLowerCase()))
  const pageCount = Math.ceil(vms.length / 10)
  const current = Math.max(0, Math.min(page, pageCount - 1))
  const rows = [...vms].sort((a,b) => a.name.localeCompare(b.name, undefined, { numeric: true }) * (ascending ? 1 : -1)).slice(current * 10, current * 10 + 10)
  const close = () => { setPage(0); setStep('pick'); setPicked(new Map()); setQ(''); onClose() }
  const toggle = (mor: string, name: string) => setPicked(m => { const n = new Map(m); if (n.has(mor)) n.delete(mor); else n.set(mor, name); return n })
  const free = vms.filter(v => !taken.has(`${src?.id}/${v.mor}`))
  const allOn = free.length > 0 && free.every(v => picked.has(v.mor))
  if (!open) return null
  const list = [...picked].map(([mor, name]) => ({ mor, name }))
  if (step === 'replica' && src && list.length) {
    return <ReplicaDialog open sourceName={src.name} onBack={() => setStep('pick')} connId={src.id} vm={list[0]} vms={list} job={job} onClose={close} onStarted={ids => onAdded(ids)} />
  }
  return (
    <Dialog open onClose={close} maxWidth='lg' fullWidth sx={netDialog}>
      <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{L.addVmTitle}</DialogTitle>
      <DialogContent>
        <Box sx={{ ...netSplit, gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'minmax(0,1.4fr) minmax(0,1fr)' } }}>
        <NetPanel title={tr('원본 VMware', 'VMware source')} icon='computer-line'>
        <Box sx={{ p: 2, display: 'grid', gap: 2 }}>
        <Typography variant='body2' color='text.secondary'>{L.addVmLead}</Typography>
        {isLoading ? <CircularProgress size={22} /> : error ? <Alert severity='error'>{L.sourceError}</Alert> : sources.length === 0 ? <Alert severity='info'>{L.noSources}</Alert> : (
          <>
            <TextField select size='small' label={L.source} value={connId} onChange={e => { setConnId(e.target.value); setPage(0); setQ(''); setPicked(new Map()) }} inputProps={{ 'data-testid': 'dr-src' }}>
              {sources.map(x => <MenuItem key={x.id} value={x.id} disabled={!x.ok}>{x.name}{x.ok ? ` · VM ${x.vms.length}` : ` · ${L.srcErr}`}</MenuItem>)}
            </TextField>
            {src && (
              <>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  <TextField size='small' label={L.search} value={q} onChange={e => { setQ(e.target.value); setPage(0) }} sx={{ flex: 1 }} />
                  <FormControlLabel control={<Checkbox size='small' checked={allOn} onChange={() => setPicked(m => { const n = new Map(m); for (const v of free) { if (allOn) n.delete(v.mor); else n.set(v.mor, v.name) } return n })} />} label={L.selectAll} data-testid='dr-vm-all' />
                </Box>
                <Box sx={{ maxHeight: 425, overflow: 'auto' }}>
                  <Table size='small' stickyHeader>
                  <TableHead><TableRow>
                    <TableCell aria-sort={ascending ? 'ascending' : 'descending'}><Button size='small' onClick={() => setAscending(a => !a)}>{tr('이름', 'Name')} {ascending ? '↑' : '↓'}</Button></TableCell>
                    <TableCell>{tr('전원', 'Power')}</TableCell><TableCell>{tr('보호 상태', 'Protection')}</TableCell>
                  </TableRow></TableHead>
                  <TableBody>
                  {!vms.length && <TableRow><TableCell colSpan={3}><Typography role='status' sx={{ p: 1.5 }} variant='body2'>{q ? L.noMatch : L.noVms}</Typography></TableCell></TableRow>}
                  {rows.map(v => {
                    const used = taken.has(`${src.id}/${v.mor}`)
                    const on = picked.has(v.mor)
                    return (
                      <TableRow hover selected={on} key={v.mor} onClick={() => !used && toggle(v.mor, v.name)} data-testid='dr-vm'
                        sx={{ cursor: used ? 'default' : 'pointer' }}>
                        <TableCell><Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                        <Checkbox size='small' checked={on} disabled={used} sx={{ p: 0.25 }} inputProps={{ 'aria-label': v.name }} />
                        <Typography variant='body2'>{v.name}</Typography>
                        </Box></TableCell>
                        <TableCell>{!v.power ? '—' : /^(poweredOn|on|running)$/i.test(v.power) ? tr('켜짐', 'On') : /^(poweredOff|off|stopped)$/i.test(v.power) ? tr('꺼짐', 'Off') : v.power}</TableCell>
                        <TableCell>{used ? L.already : on ? tr('선택됨','Selected') : '—'}</TableCell>
                      </TableRow>
                    )
                  })}
                  </TableBody>
                  </Table>
                </Box>
                {pageCount > 1 && <Box sx={{ display:'flex', gap:1, alignItems:'center', justifyContent:'flex-end' }}>
                  <Button size='small' disabled={!current} onClick={() => setPage(current - 1)}>{tr('이전','Previous')}</Button>
                  {current + 1} / {pageCount}
                  <Button size='small' disabled={current + 1 === pageCount} onClick={() => setPage(current + 1)}>{tr('다음 쪽','Next page')}</Button>
                </Box>}
              </>
            )}
          </>
        )}
        </Box>
        </NetPanel>
        <Box sx={{ display: 'grid', gap: 1.5 }}>
          <NetPanel title={tr('복제할 VM', 'VMs to replicate') + ' · ' + picked.size}>
            <Box sx={{ p: 2, display:'flex', flexWrap:'wrap', gap:1 }}>
              {!picked.size && <Typography variant='body2'>{L.addVmTitle}</Typography>}
              {list.map(v => <Chip key={v.mor} label={v.name} onDelete={() => toggle(v.mor,v.name)} size='small' />)}
            </Box>
          </NetPanel>
          <NetPanel title={tr('Proxmox 복제 대상','Proxmox target')} icon='server-line'>
            <Box sx={{ p: 2, fontSize: 13 }}>
              {job?.target && <strong>{job.target.node} · {job.target.storage}</strong>}
              <Typography variant='body2'>{tr('다음 단계에서 대상 노드와 저장소를 선택하고 게스트 변환 준비 상태를 확인합니다.', 'Select a target node and storage and check conversion readiness in the next step.')}</Typography>
            </Box>
          </NetPanel>
        </Box>
        </Box>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button onClick={close}>{L.cancel}</Button>
        <Button variant='contained' disabled={!picked.size} onClick={() => setStep('replica')} data-testid='dr-src-next'>{picked.size ? L.nextN(picked.size) : L.next}</Button>
      </DialogActions>
    </Dialog>
  )
}

function GroupDialog({
  open,
  group,
  groups = [],
  preset,
  startStep,
  replicas,
  taken,
  onClose,
  onDone,
  L
}: {
  open: boolean
  group: Group | null
  groups?: Group[]
  preset?: string[]
  startStep?: number
  replicas: Replica[]
  taken: Set<string>
  onClose: () => void
  onDone: () => void
  L: L
}) {
  const toast = useToast()
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul'
  const [name, setName] = useState('')
  const [members, setMembers] = useState<{ jobId: string; delaySec: number; identity: Identity }[]>([])
  const [testNet, setTestNet] = useState<Net>({ mode: 'down' })
  const [testKeep, setTestKeep] = useState<number | null>(8)
  const [policy, setPolicy] = useState<Policy>(DEFAULT_POLICY)
  const [copyStorage, setCopyStorage] = useState('')
  const [copiedFrom, setCopiedFrom] = useState<string | null>(null)
  const [drill, setDrill] = useState<Drill>({
    enabled: false,
    schedule: { kind: 'monthly', week: 'last', day: 0, time: '03:00', tz },
    network: { mode: 'down' },
    keepMinutes: 0,
    bootTimeoutMin: 10,
    useIdentity: true
  })
  const [openId, setOpenId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  const tr = useNetText()
  const [pickIds, setPickIds] = useState<Set<string>>(new Set())
  const locale = useLocale()
  const W = WZ[locale === 'en' ? 'en' : 'ko']
  const [step, setStep] = useState(0)
  const [failMap, setFailMap] = useState<Record<string, { bridge: string; vlan: number | null }>>({})
  const [testMap, setTestMap] = useState<Record<string, { mode: 'down' | 'bridge'; bridge: string; vlan: number | null }>>({})
  const [ipRules, setIpRules] = useState<IpRule[]>([])
  const firstJob = members[0]?.jobId ?? replicas[0]?.id ?? null
  const { data: opt, error: optionsError } = useOptions(open ? firstJob : null)
  useEffect(() => {
    if (!open) return
    setName(group?.name ?? '')
    setMembers(
      group?.members.map((m) => ({ jobId: m.jobId, delaySec: m.delaySec, identity: m.identity ?? null })) ??
        (preset ?? []).map((id) => ({ jobId: id, delaySec: 120, identity: null }))
    )
    setTestNet(group?.testNetwork ?? { mode: 'down' })
    setTestKeep(group ? group.testKeepHours : 8)
    setPolicy(group?.policy ?? { ...DEFAULT_POLICY, replicaSchedule: { kind: 'daily', times: ['02:00'], tz } })
    setCopyStorage(group?.copyStorage ?? '')
    setCopiedFrom(null)
    setDrill(
      group?.drill?.schedule
        ? group.drill
        : {
            enabled: false,
            schedule: { kind: 'monthly', week: 'last', day: 0, time: '03:00', tz },
            network: group?.drill?.network ?? { mode: 'down' },
            keepMinutes: group?.drill?.keepMinutes ?? 0,
            bootTimeoutMin: group?.drill?.bootTimeoutMin ?? 10,
            useIdentity: group?.drill?.useIdentity ?? true
          }
    )
    setOpenId(null)
    setPickIds(new Set())
    setBusy(false)
    setStep(startStep ?? (group ? 4 : 0))
    const pol: any = group?.policy ?? {}
    setFailMap(Object.fromEntries((pol.networkMap ?? []).map((r: any) => [r.source, { bridge: r.bridge, vlan: r.vlanTag ?? null }])))
    const tn: any = group?.testNetwork
    setTestMap(
      tn?.mode === 'map'
        ? Object.fromEntries((tn.map ?? []).map((r: any) => [r.source, { mode: r.mode, bridge: r.bridge ?? '', vlan: r.vlan ?? null }]))
        : {}
    )
    setIpRules(pol.ipRules ?? [])
  }, [open, group, preset, startStep, tz])
  const ids = members.map((m) => m.jobId)
  const {
    data: pfData,
    error: pfError,
    isLoading: pfLoading,
    mutate: pfReload
  } = useSWR<{ data: { members: Preflight[]; bridges: string[] } }>(
    open && ids.length && step >= 1 ? `${API}?preflight=${encodeURIComponent(ids.join(','))}` : null,
    fetcher,
    { revalidateOnFocus: false }
  )
  const pf = pfData?.data
  const pfOf = (id: string) => pf?.members?.find((x) => x.jobId === id)
  if (!open) return null
  const nameOf = (id: string) => vmLabel(replicas.find((r) => r.id === id), L.goneVm)
  // 다른 그룹에 든 VM — 한 VM 은 한 그룹에만
  const otherGroupOf = new Map<string, string>()
  for (const g of groups) if (g.id !== group?.id) for (const m of g.members) otherGroupOf.set(m.jobId, g.name)
  const free = replicas.filter((r) => !members.some((m) => m.jobId === r.id) && !otherGroupOf.has(r.id))
  const inOthers = replicas.filter((r) => !members.some((m) => m.jobId === r.id) && otherGroupOf.has(r.id))
  // 새로 복제해서 넣는 VM 의 대상 — 작업에 이미 든 VM 과 같은 클러스터·노드·저장소
  const firstRep = members.map((m) => replicas.find((r) => r.id === m.jobId)).find(Boolean)
  const targetNodes = [
    ...new Set(members.map((m) => replicas.find((r) => r.id === m.jobId)?.targetNode ?? pfOf(m.jobId)?.targetNode).filter(Boolean))
  ].join(', ')
  const firstTarget = firstRep?.targetConnectionId
    ? { cluster: firstRep.targetConnectionId, node: firstRep.targetNode, storage: firstRep.targetStorage ?? '' }
    : null
  const sched = policy.replicaSchedule
  const schedMode: 'none' | 'daily' | 'every' | 'other' = !sched
    ? 'none'
    : sched.kind === 'daily'
      ? 'daily'
      : sched.kind === 'every'
        ? 'every'
        : 'other'
  const setSchedMode = (m: string) =>
    setPolicy((p) => ({
      ...p,
      replicaSchedule:
        m === 'none'
          ? null
          : m === 'daily'
            ? { kind: 'daily', times: [p.replicaSchedule?.times?.[0] ?? '02:00'], tz }
            : m === 'every'
              ? { kind: 'every', hours: p.replicaSchedule?.hours ?? 4, tz }
              : p.replicaSchedule
    }))
  const copyFrom = (id: string) => {
    const g = groups.find((x) => x.id === id)
    if (!g) return
    setPolicy(g.policy ?? DEFAULT_POLICY)
    setCopyStorage(g.copyStorage ?? '')
    setTestNet(g.testNetwork)
    setTestKeep(g.testKeepHours)
    setDrill((d) => ({ ...(g.drill?.schedule ? g.drill : d) }))
    setCopiedFrom(g.name)
  }
  const move = (i: number, d: number) =>
    setMembers((ms) => {
      const a = [...ms]
      const [x] = a.splice(i, 1)
      a.splice(i + d, 0, x)
      return a
    })
  const s = drill.schedule ?? { kind: 'monthly', week: 'last', day: 0, time: '03:00', tz }
  const setS = (patch: any) => setDrill((d) => ({ ...d, schedule: { ...s, ...patch, tz } }))
  const submit = async () => {
    setBusy(true)
    try {
      // 네트워크 단계 → 장애 시 대응표 · 테스트·훈련 망 (포트그룹마다)
      const networkMap = Object.entries(failMap)
        .filter(([, v]) => v.bridge)
        .map(([source, v]) => ({ source, bridge: v.bridge, ...(v.vlan && { vlanTag: v.vlan }) }))
      const mapRows = Object.entries(testMap).map(([source, v]) => ({
        source,
        mode: v.mode,
        ...(v.mode === 'bridge' && { bridge: v.bridge, ...(v.vlan && { vlan: v.vlan }) })
      }))
      const testNetwork: Net = mapRows.length ? { mode: 'map', map: mapRows } : testNet
      const pol = { ...policy, networkMap, ipRules: ipRules.filter((r) => r.from && r.to).map((r) => ({ ...r, dns: dnsList(r.dns) })) }
      await post({
        action: 'saveGroup',
        id: group?.id,
        name,
        members,
        testNetwork,
        testKeepHours: testKeep,
        drill: { ...drill, network: mapRows.length ? testNetwork : drill.network },
        policy: pol,
        copyStorage: copyStorage || null
      })
      toast.success(L.done)
      onDone()
      onClose()
    } catch (e: any) {
      toast.error(String(e?.message || e))
      setBusy(false)
    }
  }
  const bridges = pf?.bridges?.length ? pf.bridges : (opt?.data?.bridges ?? [])
  const portgroups = [...new Set((pf?.members ?? []).flatMap((x) => x?.networks ?? []))].sort()
  // IP 규칙 → VM 마다 복구 사이트 IP (원본 고정 IP 에 규칙을 적용해 채움, VM 마다 고칠 수 있음)
  const applyRules = () =>
    setMembers((ms) =>
      ms.map((m) => {
        const p = pfOf(m.jobId)
        if (!p?.guestIps?.length) return m
        const nics = p.guestIps.flatMap((ip) => {
          const r = ipRules.find((x) => x.from && ip.address.startsWith(x.from))
          if (!r) return []
          return [
            {
              index: ip.index,
              address: r.to + ip.address.slice(r.from.length),
              prefix: ip.prefix,
              gateway: r.gateway || ip.gateway || '',
              dns: (dnsList(r.dns).length ? dnsList(r.dns) : ip.dns).join(', ')
            }
          ]
        })
        return nics.length ? { ...m, identity: { hostname: m.identity?.hostname ?? '', nics } } : m
      })
    )
  const checks = members.map((m) => {
    const p = pfOf(m.jobId)
    const items: Array<{ category: string; sev: 'ok' | 'info' | 'warn' | 'error'; text: string }> = []
    if (!p || !p.found) {
      items.push({ sev: 'error', category: 'copy', text: W.cMissing })
      return { m, p, items }
    }
    items.push(p.hasCopy ? { sev: 'ok', category: 'copy', text: W.cCopy } : { sev: 'warn', category: 'copy', text: W.cNoCopy })
    if (p.lastError) items.push({ sev: 'error', category: 'error', text: W.cErr(p.lastError) })
    if (p.failedOver) items.push({ sev: 'warn', category: 'over', text: W.cFailed })
    if (p.cbt === true) items.push({ category: 'tracking', sev: 'ok', text: tr('기준점 있음', 'Baseline available') })
    if (p.cbt === false) items.push({ sev: 'warn', category: 'tracking', text: W.cCbt })
    const free = Math.min(...(p.storages ?? []).map((x) => x.availBytes ?? Infinity))
    if (free === 0 || (Number.isFinite(free) && p.diskBytes && free < p.diskBytes * 0.2))
      items.push({ sev: 'warn', category: 'storage', text: W.cSpace(gib(free)) })
    else if (p.storages?.length)
      items.push({
        sev: 'ok',
        category: 'storage',
        text: W.cSpaceOk(p.storages.map((x) => `${x.id} · ${x.availBytes == null ? '—' : gib(x.availBytes)}`).join(', '))
      })
    if (policy.points?.keep && policy.points.keep > 1)
      items.push(p.pointsSupported ? { sev: 'ok', category: 'points', text: W.cPoints } : { sev: 'warn', category: 'points', text: W.cNoPoints })
    const unmapped = (p.networks ?? []).filter((n) => !failMap[n]?.bridge)
    // 정하지 않은 포트그룹은 복제 시작 때 브리지 그대로 — 주의가 아니라 알림
    if (unmapped.length) items.push({ sev: 'info', category: 'network', text: W.cUnmapped(unmapped.join(', ')) })
    else if (p.networks?.length) items.push({ category: 'network', sev: 'ok', text: tr('대응 완료', 'Mapped') })
    return { m, p, items }
  })
  const categories = {
    copy: tr('복제본', 'Replica'),
    error: tr('오류', 'Error'),
    over: tr('운영 위치', 'Active site'),
    tracking: tr('변경 추적', 'Change tracking'),
    storage: W.tStorage,
    points: W.tPoints,
    network: W.steps[2]
  }
  const targetStorage = [
    ...new Set(
      members
        .flatMap((m) => pfOf(m.jobId)?.storages?.map((x) => x.id) ?? [replicas.find((r) => r.id === m.jobId)?.targetStorage])
        .filter(Boolean)
    )
  ].join(', ')

  const errors = checks.reduce((n, c) => n + c.items.filter((i) => i.sev === 'error').length, 0)
  const warns = checks.reduce((n, c) => n + c.items.filter((i) => i.sev === 'warn').length, 0)
  const canNext = step === 0 ? !!name.trim() && members.length > 0 : true
  const pts = policy.points ?? null
  const rate = policy.copyRateLimit ?? null
  const steps = W.steps
  const mapped = (pg: string, test: boolean) => {
    const row = test ? testMap[pg] : failMap[pg]
    if (test && !Object.keys(testMap).length) return netLabel(testNet, L)
    if (!row?.bridge || (test && testMap[pg]?.mode !== 'bridge')) return test ? L.mNone : W.nDefault
    return row.bridge + (row.vlan ? ' · VLAN ' + row.vlan : '')
  }
  const checkStatus = !members.length
    ? locale === 'en'
      ? 'No VMs to check'
      : '점검할 VM 없음'
    : pfError
      ? locale === 'en'
        ? 'Check unavailable'
        : '점검 결과 없음'
      : pfLoading
        ? locale === 'en'
          ? 'Checking…'
          : '점검 중…'
        : errors
          ? W.pfErrors(errors)
          : warns
            ? W.pfWarns(warns)
            : W.pfOk
  return (
    <Dialog open onClose={onClose} maxWidth='lg' fullWidth sx={sheet(true)}>
      <RecoveryTitle
        icon='shield-line'
        title={L.gTitle(!!group)}
        subtitle={[name, 'VM ' + members.length, steps[step]].filter(Boolean).join(' · ')}
        onClose={onClose}
      />
      <Box sx={{ display: 'flex', overflowX: 'auto', flexShrink: 0, borderBottom: netBorder }}>
        {steps.map((t, i) => (
          <Button
            key={t}
            aria-current={step === i ? 'step' : undefined}
            disabled={i > step && (!name.trim() || !members.length)}
            onClick={() => setStep(i)}
            data-testid={'dr-wz-step-' + i}
            color={step === i ? 'primary' : i < step ? 'success' : 'inherit'}
            sx={{
              flex: '1 0 auto',
              py: 1.25,
              px: 1,
              gap: 1,
              fontSize: 13,
              borderRadius: 0,
              bgcolor: i === step ? 'action.selected' : undefined,
              borderBottom: i === step ? '2px solid var(--mui-palette-primary-main)' : '2px solid transparent'
            }}
          >
            <Box component='span' sx={{ minWidth: 23, p: 0.25, bgcolor: 'action.hover', borderRadius: '3px' }}>
              {i < step ? '✓' : i + 1}
            </Box>
            {t}
          </Button>
        ))}
      </Box>
      <DialogContent
        key={step}
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
          minHeight: 0,
          flexBasis: 'min(580px,62vh)',
          bgcolor: 'background.default',
          '& > *': { flexShrink: 0 },
          '& .MuiTextField-root': { maxWidth: '100%' }
        }}
      >
        {step !== 6 && (
          <Typography variant='body2' color='text.secondary'>
            {W.lead[step]}
          </Typography>
        )}
        {pfError && step > 0 && (
          <Alert severity='error'>
            {locale === 'en'
              ? 'Could not load VM checks. Run the check again in step 6.'
              : 'VM 점검 정보를 불러오지 못했습니다. 6단계에서 다시 점검하세요.'}
          </Alert>
        )}
        {optionsError && (step === 1 || step === 4) && <Alert severity='error'>{L.optionsError}</Alert>}
        {step === 0 && (
          <>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              <TextField
                size='small'
                label={L.gName}
                value={name}
                onChange={(e) => setName(e.target.value)}
                sx={{ width: 360, maxWidth: '100%' }}
              />
              <Box sx={{ flex: 1 }} />
              {groups.some((g) => g.id !== group?.id) && (
                <TextField
                  select
                  size='small'
                  label={L.pCopyFrom}
                  value=''
                  onChange={(e) => copyFrom(e.target.value)}
                  sx={{ minWidth: 240 }}
                  SelectProps={{ inputProps: { 'data-testid': 'dr-policy-copy' } }}
                >
                  {groups
                    .filter((g) => g.id !== group?.id)
                    .map((g) => (
                      <MenuItem key={g.id} value={g.id}>
                        {g.name}
                      </MenuItem>
                    ))}
                </TextField>
              )}
            </Box>
            {copiedFrom && (
              <Alert severity='info' sx={{ py: 0 }} onClose={() => setCopiedFrom(null)}>
                {L.pCopied(copiedFrom)}
              </Alert>
            )}
            <NetPanel
              title={W.orderHint + ' · ' + members.length}
              icon='list-ordered'
              action={
                <>
                  {!!(free.length + inOthers.length) && (
                    <Button size='small' data-testid='dr-group-pick' onClick={() => picker.current?.focus()}>
                      {L.gPick} ({free.length})
                    </Button>
                  )}
                  <Button
                    size='small'
                    variant='outlined'
                    startIcon={<i className='ri-add-line' />}
                    onClick={() => setAddOpen(true)}
                    data-testid='dr-group-addnew'
                  >
                    {L.gAddNew}
                  </Button>
                </>
              }
            >
              {members.length ? (
                <Table size='small'>
                  <TableHead>
                    <TableRow>
                      {[tr('순서', 'Order'), 'VM', L.gDelay, L.memberId, tr('순서 변경', 'Move'), L.remove].map((h) => (
                        <TableCell key={h}>{h}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  {members.map((m, i) => (
                    <TableBody key={m.jobId}>
                      <TableRow>
                        <TableCell>{i + 1}</TableCell>
                        <TableCell>{nameOf(m.jobId)}</TableCell>
                        <TableCell>
                          {i < members.length - 1 ? (
                            <TextField
                              size='small'
                              type='number'
                              inputProps={{ min: 0, 'aria-label': nameOf(m.jobId) + ' ' + L.gDelay }}
                              value={m.delaySec}
                              onChange={(e) =>
                                setMembers((ms) => ms.map((x) => (x.jobId === m.jobId ? { ...x, delaySec: Number(e.target.value) || 0 } : x)))
                              }
                              sx={{ width: 115 }}
                            />
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell>
                          <Button size='small' aria-expanded={openId === m.jobId} onClick={() => setOpenId(openId === m.jobId ? null : m.jobId)}>
                            {L.memberId}
                            {m.identity ? ' ✓' : ''}
                          </Button>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          {[-1, 1].map((delta) => (
                            <Button
                              key={delta}
                              size='small'
                              variant='outlined'
                              disabled={i + delta < 0 || i + delta >= members.length}
                              onClick={() => move(i, delta)}
                            >
                              {delta < 0 ? tr('위로', 'Up') : tr('아래로', 'Down')}
                            </Button>
                          ))}
                        </TableCell>
                        <TableCell>
                          <IconButton
                            size='small'
                            color='error'
                            aria-label={L.remove + ' ' + nameOf(m.jobId)}
                            onClick={() => setMembers((ms) => ms.filter((x) => x.jobId !== m.jobId))}
                          >
                            <i className='ri-close-line' />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                      {openId === m.jobId && (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <MemberIdentity
                              jobId={m.jobId}
                              value={m.identity}
                              onChange={(v) => setMembers((ms) => ms.map((x) => (x.jobId === m.jobId ? { ...x, identity: v } : x)))}
                              L={L}
                            />
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  ))}
                </Table>
              ) : (
                <Box sx={{ p: 2, fontSize: 13 }}>
                  {replicas.length ? tr('아래 목록에서 VM을 추가하세요.', 'Add VMs from the list below.') : L.gNoReplicas}
                </Box>
              )}
            </NetPanel>
            {!!(free.length + inOthers.length) && (
              <Box ref={picker} tabIndex={-1}>
                <NetPanel
                  title={L.gPick}
                  icon='computer-line'
                  action={
                    <>
                      <Button size='small' onClick={() => setPickIds(new Set(free.map((r) => r.id)))}>
                        {L.selectAll}
                      </Button>
                      <Button
                        size='small'
                        variant='contained'
                        disabled={!pickIds.size}
                        data-testid='dr-group-pick-add'
                        onClick={() => {
                          setMembers((ms) => [
                            ...ms,
                            ...[...pickIds]
                              .filter((id) => free.some((r) => r.id === id))
                              .map((id) => ({ jobId: id, delaySec: 120, identity: null }))
                          ])
                          setPickIds(new Set())
                        }}
                      >
                        {L.gAddN(pickIds.size)}
                      </Button>
                    </>
                  }
                >
                  <Box sx={{ maxHeight: 260, overflow: 'auto' }}>
                    <Table size='small' stickyHeader>
                      <TableHead>
                        <TableRow>
                          {['VM', W.tNode, tr('소속', 'Job')].map((h) => (
                            <TableCell key={h}>{h}</TableCell>
                          ))}
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {[...free, ...inOthers].map((r) => (
                          <TableRow key={r.id}>
                            <TableCell>
                              <FormControlLabel
                                disabled={otherGroupOf.has(r.id)}
                                label={vmLabel(r, L.goneVm)}
                                control={
                                  <Checkbox
                                    size='small'
                                    checked={pickIds.has(r.id)}
                                    onChange={() =>
                                      setPickIds((prev) => {
                                        const n = new Set(prev)
                                        if (n.has(r.id)) n.delete(r.id)
                                        else n.add(r.id)
                                        return n
                                      })
                                    }
                                  />
                                }
                              />
                            </TableCell>
                            <TableCell>{r.targetNode}</TableCell>
                            <TableCell>{otherGroupOf.has(r.id) ? L.inOther(otherGroupOf.get(r.id)!) : tr('미배정', 'Unassigned')}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Box>
                  {!!inOthers.length && (
                    <Typography sx={{ p: 1.5 }} variant='caption'>
                      {L.oneGroup}
                    </Typography>
                  )}
                </NetPanel>
              </Box>
            )}
            <AddProtection
              open={addOpen}
              onClose={() => setAddOpen(false)}
              taken={taken}
              L={L}
              job={{ name: name.trim() || L.thisJob, schedule: policy.replicaSchedule, target: firstTarget }}
              onAdded={(ids) => {
                onDone()
                if (ids.length)
                  setMembers((ms) => [
                    ...ms,
                    ...ids.filter((id) => !ms.some((m) => m.jobId === id)).map((id) => ({ jobId: id, delaySec: 120, identity: null }))
                  ])
              }}
            />
          </>
        )}
        {step === 1 && (
          <>
            {pfLoading && <LinearProgress />}
            <NetPanel title={tr('Proxmox 복제 대상', 'Proxmox target')} icon='server-line'>
              <RouteStrip from='VMware' to='Proxmox VE' label={'VM ' + members.length} hint={targetNodes} />
            </NetPanel>
            <NetPanel title={tr('VM별 대상 저장소', 'Target storage by VM') + ' · ' + members.length} icon='database-line'>
              <Table size='small'>
                <TableHead>
                  <TableRow>
                    {['VM', W.tNode, tr('저장소', 'Storage'), tr('유형', 'Type'), tr('여유 공간', 'Free space'), W.tPoints].map((h) => (
                      <TableCell key={h}>{h}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {members.map((m) => {
                    const r = replicas.find((x) => x.id === m.jobId)
                    const p = pfOf(m.jobId)
                    const storage = p?.storages ?? []
                    return (
                      <TableRow key={m.jobId}>
                        <TableCell>{nameOf(m.jobId)}</TableCell>
                        <TableCell>{r?.targetNode ?? p?.targetNode ?? '—'}</TableCell>
                        <TableCell>{storage.map((x) => x.id).join(', ') || r?.targetStorage || '—'}</TableCell>
                        <TableCell>{storage.map((x) => x.type).join(', ') || '—'}</TableCell>
                        <TableCell>{storage.map((x) => (x.availBytes != null ? gib(x.availBytes) : '—')).join(', ') || '—'}</TableCell>
                        <TableCell>
                          {!p?.found ? (
                            pfLoading ? (
                              '…'
                            ) : (
                              '—'
                            )
                          ) : (
                            <Chip
                              size='small'
                              variant='outlined'
                              color={p.pointsSupported ? 'success' : 'default'}
                              label={p.pointsSupported ? W.yes : W.onlyLast}
                            />
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </NetPanel>
            <Alert severity='info'>{W.targetHint}</Alert>
            <TextField
              select
              size='small'
              label={L.pCopy}
              value={copyStorage}
              onChange={(e) => setCopyStorage(e.target.value)}
              sx={{ maxWidth: 360 }}
              SelectProps={{ displayEmpty: true }}
              InputLabelProps={{ shrink: true }}
            >
              <MenuItem value=''>{L.pCopySame}</MenuItem>
              {copyStorage && !(opt?.data?.storages ?? []).some((x) => x.id === copyStorage) && (
                <MenuItem value={copyStorage}>{copyStorage}</MenuItem>
              )}
              {(opt?.data?.storages ?? []).map((x) => (
                <MenuItem key={x.id} value={x.id}>
                  {x.id} · {x.type}
                </MenuItem>
              ))}
            </TextField>
          </>
        )}
        {step === 2 && (
          <>
            {pfLoading && <LinearProgress />}
            {!pfError && !pfLoading && portgroups.length === 0 && <Alert severity='info'>{W.noPg}</Alert>}
            {portgroups.length > 0 && (
              <>
                <NetMetrics
                  items={[
                    { label: W.nSource, value: portgroups.length, icon: 'global-line' },
                    {
                      label: W.nFail,
                      value: portgroups.filter((pg) => !!failMap[pg]?.bridge).length,
                      hint: tr('브리지 지정', 'Assigned bridges'),
                      icon: 'route-line'
                    },
                    {
                      label: W.nTest,
                      value: portgroups.filter((pg) => testMap[pg]?.mode === 'bridge').length,
                      hint: tr('포트그룹별 브리지 지정', 'Per-port-group bridges'),
                      icon: 'flask-line'
                    }
                  ]}
                />
                <NetPanel title={tr('포트그룹 대응', 'Port group mapping')} icon='route-line'>
                  <Table size='small' data-testid='dr-wz-netmap'>
                    <TableHead>
                      <TableRow>
                        <TableCell>{W.nSource}</TableCell>
                        <TableCell>{W.nFail}</TableCell>
                        <TableCell>{W.nTest}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {portgroups.map((pg) => {
                        const f = failMap[pg] ?? { bridge: '', vlan: null }
                        const t = testMap[pg] ?? { mode: 'down' as const, bridge: '', vlan: null }
                        return (
                          <TableRow key={pg}>
                            <TableCell>
                              <Typography variant='body2' sx={{ fontWeight: 500 }}>
                                {pg}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Box sx={{ display: 'flex', gap: 1 }}>
                                <TextField
                                  select
                                  size='small'
                                  SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': pg + ' ' + W.nFail } }}
                                  value={f.bridge}
                                  onChange={(e) => setFailMap((x) => ({ ...x, [pg]: { ...f, bridge: e.target.value } }))}
                                  sx={{ minWidth: 130 }}
                                >
                                  <MenuItem value=''>
                                    <em>{W.nDefault}</em>
                                  </MenuItem>
                                  {bridges.map((b) => (
                                    <MenuItem key={b} value={b}>
                                      {b}
                                    </MenuItem>
                                  ))}
                                </TextField>
                                <TextField
                                  size='small'
                                  type='number'
                                  label='VLAN'
                                  inputProps={{ 'aria-label': pg + ' ' + W.nFail + ' VLAN' }}
                                  value={f.vlan ?? ''}
                                  disabled={!f.bridge}
                                  onChange={(e) =>
                                    setFailMap((x) => ({ ...x, [pg]: { ...f, vlan: e.target.value ? Number(e.target.value) : null } }))
                                  }
                                  sx={{ width: 90 }}
                                />
                              </Box>
                            </TableCell>
                            <TableCell>
                              <Box sx={{ display: 'flex', gap: 1 }}>
                                <TextField
                                  select
                                  size='small'
                                  SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': pg + ' ' + W.nTest } }}
                                  value={t.mode === 'down' ? '' : t.bridge}
                                  onChange={(e) =>
                                    setTestMap((x) => ({
                                      ...x,
                                      [pg]: e.target.value ? { ...t, mode: 'bridge', bridge: e.target.value } : { ...t, mode: 'down' }
                                    }))
                                  }
                                  sx={{ minWidth: 150 }}
                                >
                                  <MenuItem value=''>{L.mNone}</MenuItem>
                                  {bridges.map((b) => (
                                    <MenuItem key={b} value={b}>
                                      {b}
                                    </MenuItem>
                                  ))}
                                </TextField>
                                <TextField
                                  size='small'
                                  type='number'
                                  label='VLAN'
                                  inputProps={{ 'aria-label': pg + ' ' + W.nTest + ' VLAN' }}
                                  value={t.vlan ?? ''}
                                  disabled={t.mode !== 'bridge'}
                                  onChange={(e) =>
                                    setTestMap((x) => ({ ...x, [pg]: { ...t, vlan: e.target.value ? Number(e.target.value) : null } }))
                                  }
                                  sx={{ width: 90 }}
                                />
                              </Box>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </NetPanel>
                <NetPanel title={tr('연결할 VM', 'VM connections')} icon='computer-line'>
                  <Table size='small'>
                    <TableHead>
                      <TableRow>
                        {['VM', W.nSource, W.nFail, W.nTest].map((h) => (
                          <TableCell key={h}>{h}</TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {members.map((m) => {
                        const ports = pfOf(m.jobId)?.networks ?? []
                        return (
                          <TableRow key={m.jobId}>
                            <TableCell>{nameOf(m.jobId)}</TableCell>
                            <TableCell>{ports.join(', ') || '—'}</TableCell>
                            <TableCell>{ports.map((pg) => mapped(pg, false)).join(', ') || '—'}</TableCell>
                            <TableCell>{ports.map((pg) => mapped(pg, true)).join(', ') || '—'}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </NetPanel>
              </>
            )}
            <Alert severity='info'>{W.netHint}</Alert>
          </>
        )}
        {step === 3 && (
          <>
            <NetPanel title={W.ipRules + ' · ' + ipRules.length} icon='route-line'>
              <Box sx={formBody}>
                {ipRules.map((r, i) => (
                  <Box key={i} sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    <TextField
                      size='small'
                      label={W.ipFrom}
                      placeholder='10.10.30.'
                      value={r.from}
                      onChange={(e) => setIpRules((rs) => rs.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)))}
                      sx={{ width: 150 }}
                    />
                    <i className='ri-arrow-right-line' />
                    <TextField
                      size='small'
                      label={W.ipTo}
                      placeholder='10.20.30.'
                      value={r.to}
                      onChange={(e) => setIpRules((rs) => rs.map((x, k) => (k === i ? { ...x, to: e.target.value } : x)))}
                      sx={{ width: 150 }}
                    />
                    <TextField
                      size='small'
                      label={L.gw}
                      value={r.gateway ?? ''}
                      onChange={(e) => setIpRules((rs) => rs.map((x, k) => (k === i ? { ...x, gateway: e.target.value } : x)))}
                      sx={{ width: 150 }}
                    />
                    <TextField
                      size='small'
                      label={L.dns}
                      value={Array.isArray(r.dns) ? r.dns.join(', ') : (r.dns ?? '')}
                      onChange={(e) => setIpRules((rs) => rs.map((x, k) => (k === i ? { ...x, dns: e.target.value } : x)))}
                      sx={{ width: 180 }}
                    />
                    <IconButton size='small' aria-label={L.remove} onClick={() => setIpRules((rs) => rs.filter((_, k) => k !== i))}>
                      <i className='ri-close-line' />
                    </IconButton>
                  </Box>
                ))}
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  <Button
                    size='small'
                    variant='outlined'
                    startIcon={<i className='ri-add-line' />}
                    onClick={() => setIpRules((rs) => [...rs, { from: '', to: '', gateway: '', dns: [] }])}
                  >
                    {W.ipAdd}
                  </Button>
                  <Button
                    size='small'
                    variant='contained'
                    disabled={!ipRules.some((r) => r.from && r.to) || !pf}
                    onClick={applyRules}
                    data-testid='dr-wz-apply-ip'
                  >
                    {W.ipApply}
                  </Button>
                </Box>
                <Typography variant='caption' color='text.secondary'>
                  {W.ipHint}
                </Typography>
              </Box>
            </NetPanel>
            <Typography variant='subtitle2'>{W.ipPerVm}</Typography>
            {members.map((m) => {
              const p = pfOf(m.jobId)
              return (
                <NetPanel
                  key={m.jobId}
                  icon='computer-line'
                  title={nameOf(m.jobId)}
                  action={
                    <Button size='small' aria-expanded={openId === m.jobId} onClick={() => setOpenId(openId === m.jobId ? null : m.jobId)}>
                      {L.memberId}
                      {m.identity ? ' ✓' : ''}
                    </Button>
                  }
                >
                  <Box sx={formBody}>
                    <Box sx={{ ...netRow, fontSize: 13 }}>
                      <Box sx={{ color: 'text.secondary' }}>
                        {p?.guestIps?.length ? W.srcIp(p.guestIps.map((x) => x.address + '/' + x.prefix).join(', ')) : p ? W.noSrcIp : '—'}
                      </Box>
                      <i aria-hidden className='ri-arrow-right-line' />
                      <b>
                        {[m.identity?.hostname, ...(m.identity?.nics ?? []).map((n) => (n.address ? n.address + '/' + n.prefix : ''))]
                          .filter(Boolean)
                          .join(' · ') || tr('변경 없음', 'Unchanged')}
                      </b>
                    </Box>
                    {openId === m.jobId && (
                      <MemberIdentity
                        jobId={m.jobId}
                        value={m.identity}
                        onChange={(v) => setMembers((ms) => ms.map((x) => (x.jobId === m.jobId ? { ...x, identity: v } : x)))}
                        L={L}
                      />
                    )}
                  </Box>
                </NetPanel>
              )
            })}
          </>
        )}
        {step === 4 && (
          <>
            <NetPanel title={tr('복제와 보관', 'Replication and retention')} icon='shield-line'>
              <Box data-testid='dr-group-policy' sx={formBody}>
                <Typography variant='caption' color='text.secondary'>
                  {L.gPolicyLead}
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                  <TextField
                    select
                    size='small'
                    label={L.pSched}
                    value={schedMode}
                    onChange={(e) => setSchedMode(e.target.value)}
                    sx={{ minWidth: 'min(280px, 100%)', maxWidth: '100%' }}
                    SelectProps={{ inputProps: { 'data-testid': 'dr-policy-sched' } }}
                  >
                    <MenuItem value='none'>{L.pSchedNone}</MenuItem>
                    <MenuItem value='daily'>{L.pDaily}</MenuItem>
                    <MenuItem value='every'>{L.pEvery}</MenuItem>
                    {schedMode === 'other' && <MenuItem value='other'>{L.pKeepOther(group?.policyText?.replicaSchedule ?? '')}</MenuItem>}
                  </TextField>
                  {schedMode === 'daily' && (
                    <TextField
                      size='small'
                      type='time'
                      label={L.pTime}
                      value={sched.times[0]}
                      onChange={(e) => setPolicy((p) => ({ ...p, replicaSchedule: { kind: 'daily', times: [e.target.value || '02:00'], tz } }))}
                      sx={{ width: 140 }}
                      InputLabelProps={{ shrink: true }}
                      inputProps={{ 'data-testid': 'dr-policy-time' }}
                    />
                  )}
                  {schedMode === 'every' && (
                    <TextField
                      select
                      size='small'
                      label={L.pHours}
                      value={sched.hours}
                      onChange={(e) => setPolicy((p) => ({ ...p, replicaSchedule: { kind: 'every', hours: Number(e.target.value), tz } }))}
                      sx={{ width: 140 }}
                    >
                      {[1, 2, 3, 4, 6, 8, 12, 24].map((h) => (
                        <MenuItem key={h} value={h}>
                          {h}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                  <TextField
                    select
                    size='small'
                    label={L.pRpo}
                    value={policy.rpoTargetMin ?? 0}
                    onChange={(e) => setPolicy((p) => ({ ...p, rpoTargetMin: Number(e.target.value) || null }))}
                    sx={{ minWidth: 220 }}
                    SelectProps={{ inputProps: { 'data-testid': 'dr-policy-rpo' } }}
                  >
                    <MenuItem value={0}>{L.pRpoAuto}</MenuItem>
                    {[15, 30, 60, 120, 240, 480, 720, 1440, 2880].map((m) => (
                      <MenuItem key={m} value={m}>
                        {L.pRpoMin(m)}
                      </MenuItem>
                    ))}
                  </TextField>
                </Box>
              </Box>
              <Box sx={{ ...formBody, pt: 0 }} data-testid='dr-wz-protect'>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                  <TextField
                    select
                    size='small'
                    label={W.pointsKeep}
                    value={pts?.keep ?? 1}
                    onChange={(e) => {
                      const k = Number(e.target.value)
                      setPolicy((p) => ({ ...p, points: k > 1 ? { keep: k, dailyDays: p.points?.dailyDays ?? 0 } : null }))
                    }}
                    sx={{ minWidth: 220 }}
                    SelectProps={{ inputProps: { 'data-testid': 'dr-wz-points' } }}
                  >
                    <MenuItem value={1}>{W.pointsLast}</MenuItem>
                    {[4, 8, 12, 24, 48, 72, 168].map((k) => (
                      <MenuItem key={k} value={k}>
                        {W.pointsN(k)}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    select
                    size='small'
                    label={W.daily}
                    value={pts?.dailyDays ?? 0}
                    disabled={!pts}
                    onChange={(e) => setPolicy((p) => ({ ...p, points: p.points ? { ...p.points, dailyDays: Number(e.target.value) } : null }))}
                    sx={{ minWidth: 200 }}
                  >
                    {[0, 7, 14, 30, 60, 90].map((d) => (
                      <MenuItem key={d} value={d}>
                        {d ? W.days(d) : W.none}
                      </MenuItem>
                    ))}
                  </TextField>
                </Box>
                <Typography variant='caption' color='text.secondary'>
                  {W.pointsHint}
                </Typography>
                <FormControlLabel
                  control={<Switch checked={!!policy.quiesce} onChange={(e) => setPolicy((p) => ({ ...p, quiesce: e.target.checked }))} />}
                  label={
                    <Box>
                      <Typography variant='body2'>{W.quiesce}</Typography>
                      <Typography variant='caption' color='text.secondary'>
                        {W.quiesceHint}
                      </Typography>
                    </Box>
                  }
                />
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                  <TextField
                    size='small'
                    type='number'
                    label={W.rate}
                    value={rate?.mbps ?? ''}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      setPolicy((p) => ({ ...p, copyRateLimit: v > 0 ? { ...(p.copyRateLimit ?? {}), mbps: v } : null }))
                    }}
                    sx={{ width: 200 }}
                    InputProps={{ endAdornment: <Typography variant='caption' sx={{ whiteSpace: 'nowrap', ml: 0.5 }}>MB/s</Typography> }}
                  />
                  <FormControlLabel
                    control={
                      <Checkbox checked={policy.rpoMail !== false} onChange={(e) => setPolicy((p) => ({ ...p, rpoMail: e.target.checked }))} />
                    }
                    label={W.rpoMail}
                  />
                </Box>
              </Box>
            </NetPanel>
            <NetPanel title={L.gTestDefaults} icon='flask-line'>
              <Box sx={{ ...netRow, p: 1.75 }}>
                <TextField
                  select
                  size='small'
                  label={L.pCopy}
                  value={copyStorage}
                  onChange={(e) => setCopyStorage(e.target.value)}
                  sx={{ minWidth: 'min(280px, 100%)', maxWidth: '100%' }}
                  SelectProps={{ displayEmpty: true }}
                  InputLabelProps={{ shrink: true }}
                >
                  <MenuItem value=''>{L.pCopySame}</MenuItem>
                  {copyStorage && !(opt?.data?.storages ?? []).some((x) => x.id === copyStorage) && (
                    <MenuItem value={copyStorage}>{copyStorage}</MenuItem>
                  )}
                  {(opt?.data?.storages ?? []).map((x) => (
                    <MenuItem key={x.id} value={x.id}>
                      {x.id} · {x.type}
                    </MenuItem>
                  ))}
                </TextField>
                {Object.keys(testMap).length > 0 && (
                  <Typography variant='body2'>{tr('3단계 포트그룹 대응 사용', 'Using port group mapping from step 3')}</Typography>
                )}
                {Object.keys(testMap).length === 0 && <NetPicker value={testNet} onChange={setTestNet} bridges={bridges} L={L} />}
                <KeepPicker value={testKeep} onChange={setTestKeep} L={L} />
              </Box>
            </NetPanel>
            <NetPanel title={L.gDrill} icon='time-line'>
              <Box sx={formBody}>
                <Box sx={netRow}>
                  <TextField
                    select
                    size='small'
                    label={L.pMail}
                    value={policy.mail}
                    onChange={(e) => setPolicy((p) => ({ ...p, mail: e.target.value as Policy['mail'] }))}
                    sx={{ minWidth: 200 }}
                    SelectProps={{ inputProps: { 'data-testid': 'dr-policy-mail' } }}
                  >
                    <MenuItem value='fail'>{L.pMailFail}</MenuItem>
                    <MenuItem value='always'>{L.pMailAlways}</MenuItem>
                    <MenuItem value='off'>{L.pMailOff}</MenuItem>
                  </TextField>
                  <FormControlLabel
                    control={<Switch checked={drill.enabled} onChange={(e) => setDrill((d) => ({ ...d, enabled: e.target.checked }))} />}
                    label={tr('예약 훈련 켜기', 'Enable scheduled drills')}
                  />
                </Box>
                {drill.enabled && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                      <TextField
                        select
                        size='small'
                        label={tr('주기', 'Frequency')}
                        value={s.kind}
                        onChange={(e) => setS({ kind: e.target.value })}
                        sx={{ width: 110 }}
                      >
                        <MenuItem value='weekly'>{L.weekly}</MenuItem>
                        <MenuItem value='monthly'>{L.monthly}</MenuItem>
                      </TextField>
                      {s.kind === 'monthly' && (
                        <TextField
                          select
                          size='small'
                          label={tr('차수', 'Week')}
                          value={String(s.week)}
                          onChange={(e) => setS({ week: e.target.value === 'last' ? 'last' : Number(e.target.value) })}
                          sx={{ width: 110 }}
                        >
                          {['1', '2', '3', '4', 'last'].map((w) => (
                            <MenuItem key={w} value={w}>
                              {L.week[w]}
                            </MenuItem>
                          ))}
                        </TextField>
                      )}
                      <TextField
                        select
                        size='small'
                        label={tr('요일', 'Weekday')}
                        value={s.day}
                        onChange={(e) => setS({ day: Number(e.target.value) })}
                        sx={{ width: 120 }}
                      >
                        {L.day.map((d, i) => (
                          <MenuItem key={i} value={i}>
                            {d}
                          </MenuItem>
                        ))}
                      </TextField>
                      <TextField
                        size='small'
                        type='time'
                        label={L.time}
                        value={s.time}
                        onChange={(e) => setS({ time: e.target.value })}
                        sx={{ width: 130 }}
                        InputLabelProps={{ shrink: true }}
                      />
                    </Box>
                    {Object.keys(testMap).length > 0 && (
                      <Alert severity='info'>
                        {tr('포트그룹별 테스트망을 지정하면 훈련에도 해당 설정이 적용됩니다.', 'Test port group mappings also apply to drills.')}
                      </Alert>
                    )}
                    <NetPicker
                      value={drill.network}
                      onChange={(n) => setDrill((d) => ({ ...d, network: n }))}
                      bridges={bridges}
                      L={{ ...L, network: L.drillNet } as L}
                    />
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                      <TextField
                        size='small'
                        type='number'
                        label={L.bootWait}
                        value={drill.bootTimeoutMin}
                        onChange={(e) => setDrill((d) => ({ ...d, bootTimeoutMin: Number(e.target.value) || 10 }))}
                        sx={{ width: 200 }}
                      />
                      <TextField
                        size='small'
                        type='number'
                        label={L.keepAfter}
                        value={drill.keepMinutes}
                        onChange={(e) => setDrill((d) => ({ ...d, keepMinutes: Number(e.target.value) || 0 }))}
                        sx={{ width: 300 }}
                      />
                    </Box>
                    <FormControlLabel
                      control={
                        <Checkbox checked={drill.useIdentity} onChange={(e) => setDrill((d) => ({ ...d, useIdentity: e.target.checked }))} />
                      }
                      label={L.useId}
                    />
                  </Box>
                )}
              </Box>
            </NetPanel>
          </>
        )}
        {step === 5 && (
          <>
            <Alert severity={!members.length || pfLoading ? 'info' : pfError || errors ? 'error' : warns ? 'warning' : 'success'}>
              {steps[5]} · {checkStatus}
            </Alert>
            <NetPanel
              title={tr('VM별 점검 결과', 'Checks by VM')}
              icon='list-check'
              action={
                <Button size='small' onClick={() => void pfReload()} startIcon={<i className='ri-refresh-line' />}>
                  {W.recheck}
                </Button>
              }
            >
              {pfError ? null : pfLoading ? (
                <LinearProgress />
              ) : (
                <Table size='small'>
                  <TableHead>
                    <TableRow>
                      <TableCell>{tr('점검 항목', 'Check')}</TableCell>
                      {checks.map(({ m }) => (
                        <TableCell key={m.jobId} data-testid='dr-wz-check'>
                          {nameOf(m.jobId)}
                        </TableCell>
                      ))}
                      <TableCell>{L.colResult}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {Object.entries(categories).map(([key, label]) => {
                      const items = checks.map((c) => c.items.find((x) => x.category === key))
                      if (!items.some(Boolean)) return null
                      const error = items.some((it) => it?.sev === 'error'),
                        warn = items.some((it) => it?.sev === 'warn')
                      const info = items.some((it) => !it || it.sev === 'info')
                      return (
                        <TableRow key={key}>
                          <TableCell>{label}</TableCell>
                          {items.map((it, i) => (
                            <TableCell
                              key={checks[i].m.jobId}
                              sx={{ minWidth: 150, color: it?.sev === 'error' ? 'error.main' : 'text.primary' }}
                            >
                              {it?.text ?? '—'}
                            </TableCell>
                          ))}
                          <TableCell>
                            <Chip
                              size='small'
                              variant='outlined'
                              color={error ? 'error' : warn ? 'warning' : info ? 'info' : 'success'}
                              label={error ? tr('오류', 'Error') : warn ? tr('주의', 'Warning') : info ? tr('참고', 'Info') : L.passed}
                            />
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </NetPanel>
            <NetMetrics
              items={[
                { label: tr('복제 대상', 'VMs'), value: members.length, icon: 'computer-line' },
                { label: W.tNode, value: targetNodes || '—', icon: 'server-line' },
                { label: tr('대상 저장소', 'Storage'), value: targetStorage || '—', icon: 'database-line' }
              ]}
            />
          </>
        )}
        {step === 6 && (
          <>
            <NetMetrics
              items={[
                { label: L.gName, value: name, icon: 'stack-line' },
                { label: tr('대상 VM', 'Target VMs'), value: members.length, icon: 'computer-line' },
                {
                  label: steps[5],
                  value: checkStatus,
                  icon: 'list-check',
                  color: pfLoading ? 'text.secondary' : errors || pfError ? 'error.main' : warns ? 'warning.main' : 'success.main'
                }
              ]}
            />
            <NetPanel
              title={tr('시작 순서', 'Boot order')}
              icon='list-ordered'
              action={
                <Button size='small' onClick={() => setStep(0)}>
                  {L.edit}
                </Button>
              }
            >
              <Table size='small' data-testid='dr-wz-summary'>
                <TableHead>
                  <TableRow>
                    {[tr('순서', 'Order'), 'VM', L.gDelay, W.tNode, W.ipPerVm].map((h) => (
                      <TableCell key={h}>{h}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {members.map((m, i) => (
                    <TableRow key={m.jobId}>
                      <TableCell>{i + 1}</TableCell>
                      <TableCell>{nameOf(m.jobId)}</TableCell>
                      <TableCell>{i === members.length - 1 ? tr('마지막 VM', 'Last VM') : L.sec(m.delaySec)}</TableCell>
                      <TableCell>{replicas.find((r) => r.id === m.jobId)?.targetNode ?? pfOf(m.jobId)?.targetNode ?? '—'}</TableCell>
                      <TableCell>
                        {[m.identity?.hostname, ...(m.identity?.nics ?? []).map((n) => n.address)].filter(Boolean).join(', ') || '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </NetPanel>
            <Box sx={split}>
              <NetPanel
                title={tr('네트워크와 훈련', 'Network and drills')}
                icon='global-line'
                action={
                  <Button size='small' onClick={() => setStep(2)}>
                    {L.edit}
                  </Button>
                }
              >
                <Facts
                  items={[
                    [W.nSource, portgroups.join(', ') || '—'],
                    [W.nFail, portgroups.map((pg) => pg + ' → ' + mapped(pg, false)).join(', ') || '—'],
                    [
                      W.nTest,
                      Object.keys(testMap).length
                        ? Object.keys(testMap)
                            .map((pg) => pg + ' → ' + mapped(pg, true))
                            .join(', ')
                        : netLabel(testNet, L)
                    ],
                    [W.steps[3], W.idCount(members.filter((m) => m.identity).length, members.length)],
                    [
                      W.ipRules,
                      ipRules
                        .filter((r) => r.from && r.to)
                        .map((r) => r.from + '* → ' + r.to + '*')
                        .join(', ') || W.none
                    ],
                    [
                      L.gDrill,
                      drill.enabled ? ((d) => (d ? describeDrillSchedule(d, locale !== 'en') : W.no))(parseDrillSchedule(drill.schedule)) : W.no
                    ],
                    [L.pMail, policy.mail === 'fail' ? L.pMailFail : policy.mail === 'always' ? L.pMailAlways : L.pMailOff]
                  ]}
                />
              </NetPanel>
              <NetPanel
                title={W.steps[4]}
                icon='shield-line'
                action={
                  <Button size='small' onClick={() => setStep(4)}>
                    {L.edit}
                  </Button>
                }
              >
                <Facts
                  items={[
                    [
                      L.pSched,
                      !sched
                        ? L.pSchedNone
                        : sched.kind === 'daily'
                          ? L.pDaily + ' ' + sched.times?.join(', ')
                          : sched.kind === 'every'
                            ? L.every(sched.hours)
                            : (group?.policyText?.replicaSchedule ?? '—')
                    ],
                    [L.pRpo, policy.rpoTargetMin ? L.pRpoMin(policy.rpoTargetMin) : L.pRpoAuto],
                    [W.rpoMail, policy.rpoMail !== false ? W.yes : W.no],
                    [W.pointsKeep, pts ? W.pointsN(pts.keep) + (pts.dailyDays ? ' + ' + W.days(pts.dailyDays) : '') : W.pointsLast],
                    [W.quiesce, policy.quiesce ? W.yes : W.no],
                    [W.rate, rate?.mbps ? rate.mbps + ' MB/s' : W.none],
                    [L.pCopy, copyStorage || L.pCopySame],
                    [L.autoDel, testKeep == null ? L.keepForever : testKeep >= 24 ? L.days(testKeep / 24) : L.hours(testKeep)]
                  ]}
                />
              </NetPanel>
            </Box>
            <Alert severity='warning'>{W.lead[step]}</Alert>
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button onClick={onClose}>{L.cancel}</Button>
        <Box sx={{ flex: 1 }} />
        {step > 0 && <Button onClick={() => setStep((s) => s - 1)}>{W.back}</Button>}
        {group && step < 6 && (
          <Button disabled={busy || !name.trim() || members.length === 0} onClick={submit}>
            {L.save}
          </Button>
        )}
        {step < 6 ? (
          <Button variant='contained' disabled={!canNext} onClick={() => setStep((s) => s + 1)} data-testid='dr-wz-next'>
            {L.next}
          </Button>
        ) : (
          <Button variant='contained' disabled={busy || !name.trim() || members.length === 0} onClick={submit} data-testid='dr-wz-save'>
            {group ? L.save : W.create}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}

/** 그룹의 복구 지점 시각 — 첫 VM 의 지점 (모두 같은 주기로 남음) */

function groupPoints(g: Group) {
  const seen = new Map<string, { id: string; at: string; quiesced: boolean }>()
  for (const m of g.members) for (const p of m.replica?.points ?? []) if (!seen.has(p.at.slice(0, 16))) seen.set(p.at.slice(0, 16), p)
  return [...seen.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

function RecoveryTitle({
  icon,
  title,
  subtitle,
  onClose,
  risk
}: {
  icon: string
  title: string
  subtitle: string
  onClose: () => void
  risk?: boolean
}) {
  const tr = useNetText()
  return (
    <DialogTitle>
      <Box
        component='i'
        aria-hidden
        className={'ri-' + icon}
        sx={{ p: 1, color: risk ? 'error.main' : 'primary.main', bgcolor: 'action.selected', borderRadius: '3px' }}
      />
      <Box component='span' sx={{ flex: 1, minWidth: 0, fontWeight: 700 }}>
        {title}
        <Typography component='span' variant='caption' display='block' color='text.secondary'>
          {subtitle}
        </Typography>
      </Box>
      <IconButton aria-label={tr('닫기', 'Close')} onClick={onClose}>
        <i className='ri-close-line' />
      </IconButton>
    </DialogTitle>
  )
}

const formBody = { display: 'grid', gap: 1.5, p: 1.75, gridTemplateColumns: 'minmax(0,1fr)' }
// MOAVI: 배경은 입력 칸에만 — 전체에 깔면 이름표·아래 글까지 빨간 칸 안처럼 보였음
const verifyStyle = { '& .MuiOutlinedInput-root': { bgcolor: 'action.hover' }, '& .MuiOutlinedInput-notchedOutline': { borderColor: 'error.main' } }

function FailoverDialog({
  group,
  onlyJob,
  onClose,
  onDone,
  L
}: {
  group: Group | null
  onlyJob?: string | null
  onClose: () => void
  onDone: () => void
  L: L
}) {
  const toast = useToast()
  const [down, setDown] = useState(true)
  const [confirm, setConfirm] = useState('')
  const [at, setAt] = useState('')
  const [useId, setUseId] = useState(false)
  // 요청이 가는 동안 버튼을 막아 두 번 눌러도 한 번만 보냄
  const [busy, setBusy] = useState(false)
  // VM 별 복구 — 고른 VM 만 (처음엔 켤 수 있는 VM 모두, 한 VM 만 열면 그 VM 만)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const ko = useLocale() !== 'en'
  const usable = (m: Group['members'][number]) => !!m.replica?.hasCopy && !m.replica?.failover
  useEffect(() => {
    setBusy(false)
    setDown(true)
    setConfirm('')
    setAt('')
    setUseId(!!group?.members.some((m) => m.identity))
    setSel(new Set(onlyJob ? [onlyJob] : (group?.members.filter(usable).map((m) => m.jobId) ?? [])))
  }, [group, onlyJob])
  if (!group) return null
  const all = group.members.filter(usable).length
  const selected = group.members.filter((m) => sel.has(m.jobId))
  const identityCount = selected.filter((m) => m.identity).length
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth sx={sheet()}>
      <RecoveryTitle
        icon='route-line'
        title={L.fTitle(group.name)}
        subtitle={ko ? '긴급 복구 · VMware → Proxmox' : 'Emergency recovery · VMware → Proxmox'}
        onClose={onClose}
        risk
      />
      <DialogContent
        sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important', overflowWrap: 'anywhere', '& > *': { flexShrink: 0 } }}
      >
        <Alert severity='error'>
          {L.fLead} {ko ? '동일한 IP로 두 VM이 연결되지 않도록 원본 상태를 확인하세요.' : 'Check the source to prevent IP conflicts.'}
        </Alert>
        <NetPanel
          icon='list-ordered'
          title={(ko ? '복구 대상 ' : 'Recovery targets ') + sel.size + ' / ' + all}
          action={
            <Button
              size='small'
              disabled={!all}
              onClick={() => setSel(new Set(sel.size === all ? [] : group.members.filter(usable).map((m) => m.jobId)))}
            >
              {sel.size === all ? (ko ? '전체 해제' : 'Clear all') : ko ? '전체 선택' : 'Select all'}
            </Button>
          }
        >
          <Table data-testid='dr-failover-vms' size='small'>
            <TableHead>
              <TableRow>
                {(ko
                  ? ['선택', '시작 순서', '복구할 VM', '대상 노드 · 번호', '최근 복제']
                  : ['Select', 'Order', 'VM', 'Node · ID', 'Last sync']
                ).map((h) => (
                  <TableCell key={h}>{h}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {group.members.map((m, i) => (
                <TableRow key={m.jobId} selected={sel.has(m.jobId)}>
                  <TableCell>
                    <Checkbox
                      size='small'
                      disabled={!usable(m)}
                      checked={sel.has(m.jobId)}
                      onChange={() => toggle(m.jobId)}
                      inputProps={{ 'aria-label': vmLabel(m.replica, L.goneVm), 'data-testid': 'dr-failover-vm-' + m.jobId } as any}
                    />
                  </TableCell>
                  <TableCell>
                    {i + 1}
                    {i < group.members.length - 1 && !!m.delaySec && ' · ' + L.sec(m.delaySec)}
                  </TableCell>
                  <TableCell>
                    {vmLabel(m.replica, L.goneVm)}
                    {m.replica?.failover
                      ? ko
                        ? ' · 이미 장애 전환됨'
                        : ' · already failed over'
                      : !m.replica?.hasCopy
                        ? ko
                          ? ' · 복제본 없음'
                          : ' · no copy yet'
                        : ''}
                  </TableCell>
                  <TableCell>{[m.replica?.targetNode, m.replica?.targetVmid].filter(Boolean).join(' · ') || '—'}</TableCell>
                  <TableCell>{fmtTime(m.replica?.lastSyncAt, ko)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </NetPanel>
        <NetPanel title={ko ? '복구 시점과 시작 옵션' : 'Recovery point and startup'} icon='time-line'>
          <Box sx={formBody}>
            <PointPicker ko={ko} byTime value={at} onChange={setAt} points={groupPoints(group)} />
            {at && (
              <Alert severity='error'>
                {ko
                  ? 'VM별로 선택한 시각과 같거나 그보다 앞선 마지막 지점으로 복구합니다. 이후의 복구 지점은 삭제됩니다.'
                  : 'Each VM is rolled back to its latest point at or before this time, then started. Newer points are removed.'}
              </Alert>
            )}
            <FormControlLabel control={<Checkbox checked={down} onChange={(e) => setDown(e.target.checked)} />} label={L.fNetDown} />
            {!down && (
              <Alert severity='warning'>
                {ko
                  ? '네트워크에 연결된 상태로 시작합니다. VMware 원본과 IP가 충돌하지 않는지 확인하세요.'
                  : 'VMs will start connected to the network. Check for IP conflicts with the VMware originals.'}
              </Alert>
            )}
            {group.members.some((m) => m.identity) && (
              <FormControlLabel
                control={<Checkbox checked={useId} onChange={(e) => setUseId(e.target.checked)} />}
                label={
                  ko
                    ? `정해 둔 복구 사이트 IP · 호스트 이름으로 켜기 (${identityCount}대)`
                    : `Start with the recovery site IP and host name set (${identityCount} VMs)`
                }
              />
            )}
          </Box>
        </NetPanel>
        <Typography variant='body2' aria-live='polite' data-testid='dr-recovery-selection'>
          {ko ? `복구 대상 ${selected.length}대` : `VMs to recover (${selected.length})`} ·{' '}
          {selected.map((m) => vmLabel(m.replica, L.goneVm)).join(', ') || '—'}
        </Typography>
        <TextField
          sx={verifyStyle}
          autoComplete='off'
          size='small'
          label={L.fConfirm(group.name)}
          placeholder={group.name}
          InputLabelProps={{ shrink: true }}
          fullWidth
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button onClick={onClose}>{L.cancel}</Button>
        <Button
          color='error'
          variant='contained'
          disabled={busy || confirm !== group.name || !sel.size}
          data-testid='dr-failover-run'
          startIcon={busy ? <CircularProgress size={16} color='inherit' /> : undefined}
          onClick={async () => {
            setBusy(true)
            try {
              await post({
                action: 'failover',
                groupId: group.id,
                networkDown: down,
                confirm,
                at: at || null,
                useIdentity: useId,
                jobIds: group.members.filter((m) => sel.has(m.jobId)).map((m) => m.jobId)
              })
              toast.success(L.done)
              onDone()
              onClose()
            } catch (e: any) {
              toast.error(String(e?.message || e))
              setBusy(false)
            }
          }}
        >
          {sel.size && sel.size < all ? (ko ? `${sel.size}대 복구` : `Recover ${sel.size}`) : L.run}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** 다시 보호할 수 있는 VM — 장애 전환했거나 다시 보호가 실패한 VMware 복제 */
export const canReprotect = (r: Replica | null | undefined) => !!r && r.engine !== 'xcpng' && (!!r.failover || (!!r.reprotect && r.status === 'failed' && !r.hasCopy)) && ['completed', 'failed'].includes(r.status)

/** 장애 전환의 짝 — VMware 기준으로 다시 보호: DR 에서 켠 VM 을 지우고 VMware 에서 처음부터 복제 */
function ReprotectDialog({ group, onClose, onDone, L }: { group: Group | null; onClose: () => void; onDone: () => void; L: L }) {
  const toast = useToast()
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const ko = useLocale() !== 'en'
  useEffect(() => {
    setConfirm('')
    setBusy(false)
  }, [group])
  if (!group) return null
  const vms = group.members.filter((m) => canReprotect(m.replica))
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth sx={sheet()}>
      <RecoveryTitle
        icon='shield-line'
        title={ko ? '다시 보호 · ' + group.name : 'Protect again · ' + group.name}
        subtitle={ko ? 'VMware 원본에서 처음부터 다시 복제합니다.' : 'Start a full copy from VMware.'}
        onClose={onClose}
        risk
      />
      <DialogContent
        sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important', overflowWrap: 'anywhere', '& > *': { flexShrink: 0 } }}
      >
        <Alert severity='error'>
          {ko
            ? '아래 Proxmox VM을 종료하고 디스크와 함께 삭제합니다. 장애 전환 뒤 DR에서 바뀐 데이터는 모두 사라집니다. VMware 원본에서 첫 복제가 완료될 때까지 보호되지 않습니다.'
            : 'The VMs started at DR (Proxmox) are stopped and removed with their disks. All data changed at DR since the failover is lost. The VMware VMs are then copied again from the start (not protected until the first copy ends).'}
        </Alert>
        <NetPanel title={(ko ? '삭제 대상 ' : 'Deletion targets ') + vms.length} icon='server-line'>
          <Table size='small' data-testid='dr-reprotect-vms'>
            <TableHead>
              <TableRow>
                {(ko ? ['VM', '대상 노드', '삭제할 VM 번호', '다시 복제할 원본'] : ['VM', 'Target node', 'VM ID to delete', 'Source']).map(
                  (h) => (
                    <TableCell key={h}>{h}</TableCell>
                  )
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {vms.map((m) => (
                <TableRow key={m.jobId}>
                  <TableCell>{vmLabel(m.replica, L.goneVm)}</TableCell>
                  <TableCell>{m.replica?.targetNode}</TableCell>
                  <TableCell sx={{ fontWeight: 700, color: 'error.main' }}>{m.replica?.targetVmid ?? '—'}</TableCell>
                  <TableCell>VMware · {vmLabel(m.replica, L.goneVm)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </NetPanel>
        <NetPanel title={ko ? '다시 보호하는 순서' : 'Reprotection steps'} icon='list-ordered'>
          <Stage
            index={0}
            title={ko ? 'VMware 연결과 원본 VM 확인' : 'Check VMware and the original VM'}
            hint={ko ? '확인에 실패하면 삭제하지 않습니다.' : 'Nothing is deleted if this check fails.'}
          />
          <Stage
            index={1}
            title={ko ? 'Proxmox VM과 디스크 삭제' : 'Remove the Proxmox VM and disks'}
            hint={ko ? '필요한 변경 데이터는 실행 전에 따로 옮겨 두세요.' : 'Save any changes you need before proceeding.'}
          />
          <Stage
            index={2}
            title={ko ? '원본에서 전체 복제 시작' : 'Start full replication from the source'}
            hint={ko ? '첫 복제 완료 전까지 보호되지 않습니다.' : 'Protection resumes after the first copy.'}
          />
        </NetPanel>
        <TextField
          sx={verifyStyle}
          autoComplete='off'
          size='small'
          label={L.fConfirm(group.name)}
          placeholder={group.name}
          InputLabelProps={{ shrink: true }}
          fullWidth
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          inputProps={{ 'data-testid': 'dr-reprotect-confirm' }}
        />
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button onClick={onClose}>{L.cancel}</Button>
        <Button
          color='error'
          variant='contained'
          disabled={busy || confirm !== group.name || !vms.length}
          data-testid='dr-reprotect-run'
          onClick={async () => {
            setBusy(true)
            try {
              await post({ action: 'reprotect', groupId: group.id, confirm })
              toast.success(
                ko
                  ? '다시 보호를 시작했습니다 — DR VM 을 지운 뒤 처음부터 복제합니다'
                  : 'Protecting again — the DR VMs are removed, then copied from the start'
              )
              onDone()
              onClose()
            } catch (e: any) {
              toast.error(String(e?.message || e))
              setBusy(false)
            }
          }}
        >
          {ko ? `${vms.length}대 다시 보호` : `Protect ${vms.length} again`}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function PromoteDialog({ test, onClose, onDone, L }: { test: Test | null; onClose: () => void; onDone: () => void; L: L }) {
  const toast = useToast()
  const ko = useLocale() !== 'en'
  const { data: opt, error: optionsError } = useOptions(test?.jobId ?? null)
  const [name, setName] = useState('')
  const [bridge, setBridge] = useState('')
  const [vlan, setVlan] = useState<number | ''>('')
  const [restoreMac, setRestoreMac] = useState(false)
  const [qcow2, setQcow2] = useState(false)
  const [onboot, setOnboot] = useState(true)
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setBusy(false)
  }, [test])
  useEffect(() => {
    const n = opt?.data?.nics?.[0]
    setName(opt?.data?.name ?? '')
    setBridge(n?.bridge ?? '')
    setVlan(n?.vlan ?? '')
    setRestoreMac(false)
    setQcow2(false)
    setOnboot(true)
    setConfirm('')
  }, [test, opt])
  if (!test) return null
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth sx={sheet()}>
      <RecoveryTitle
        icon='route-line'
        title={L.pTitle(test.vmName)}
        subtitle={ko ? '테스트 VM · 운영망 연결' : 'Test VM · production network'}
        onClose={onClose}
        risk
      />
      <DialogContent
        sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important', overflowWrap: 'anywhere', '& > *': { flexShrink: 0 } }}
      >
        <Alert severity='error'>
          {L.pLead} {ko ? '운영 전환은 되돌릴 수 없습니다.' : 'Promotion cannot be undone.'}
        </Alert>
        <NetMetrics
          items={[
            { label: ko ? '테스트 VM' : 'Test VM', value: test.vmid ?? '—', hint: test.vmName, icon: 'computer-line' },
            { label: L.colNet, value: netLabel(test.network, L), icon: 'global-line' },
            { label: L.colExpire, value: ko ? '전환 시 해제' : 'Removed on promotion', icon: 'time-line' }
          ]}
        />
        {optionsError && <Alert severity='error'>{L.optionsError}</Alert>}
        <NetPanel title={ko ? '운영 VM 설정' : 'Production VM settings'} icon='settings-3-line'>
          <Box sx={formBody}>
            <Box sx={{ ...netRow, '& .MuiTextField-root': { flex: '1 1 160px' } }}>
              <TextField size='small' label={L.pName} value={name} onChange={(e) => setName(e.target.value)} />
              <TextField
                select={!!opt?.data?.bridges.length}
                size='small'
                label={L.pBridge}
                value={bridge}
                onChange={(e) => setBridge(e.target.value)}
                sx={{ minWidth: 140 }}
              >
                {(opt?.data?.bridges ?? []).map((b) => (
                  <MenuItem key={b} value={b}>
                    {b}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size='small'
                type='number'
                label={L.vlan}
                value={vlan}
                onChange={(e) => setVlan(e.target.value ? Number(e.target.value) : '')}
                sx={{ width: 150 }}
              />
            </Box>
            <Box sx={netRow}>
              <FormControlLabel
                control={<Checkbox checked={restoreMac} onChange={(e) => setRestoreMac(e.target.checked)} />}
                label={L.pRestoreMac}
              />
              <FormControlLabel control={<Checkbox checked={qcow2} onChange={(e) => setQcow2(e.target.checked)} />} label={L.pQcow2} />
              <FormControlLabel control={<Checkbox checked={onboot} onChange={(e) => setOnboot(e.target.checked)} />} label={L.pOnboot} />
            </Box>
          </Box>
        </NetPanel>
        <Alert severity='warning'>{L.pWarn}</Alert>
        <TextField
          sx={verifyStyle}
          autoComplete='off'
          size='small'
          label={L.pConfirm(test.vmid)}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button onClick={onClose}>{L.cancel}</Button>
        <Button
          color='error'
          variant='contained'
          disabled={busy || confirm !== String(test.vmid)}
          data-testid='dr-promote-run'
          startIcon={busy ? <CircularProgress size={16} color='inherit' /> : undefined}
          onClick={async () => {
            setBusy(true)
            try {
              await post({
                action: 'promoteTest',
                id: test.id,
                name,
                bridge: bridge || null,
                vlan: vlan || null,
                restoreMac,
                qcow2,
                onboot,
                confirm
              })
              toast.success(L.done)
              onDone()
              onClose()
            } catch (e: any) {
              toast.error(String(e?.message || e))
              setBusy(false)
            }
          }}
        >
          {L.promote}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function ReportDialog({ drillId, onClose, L, ko }: { drillId: string | null; onClose: () => void; L: L; ko: boolean }) {
  const { data, error, isLoading } = useSWR<{ data: DrillRec & { tests: any[] } }>(drillId ? `${API}?drill=${drillId}` : null, fetcher, {
    refreshInterval: 5000
  })
  if (!drillId) return null
  const d = data?.data
  const maxBoot = Math.max(1, ...(d?.results ?? []).map((r) => r.bootSec ?? 0))
  const duration = d?.finishedAt ? (Date.parse(d.finishedAt) - Date.parse(d.startedAt)) / 1000 : null
  const passed = d?.results.filter((r) => r.ok).length ?? 0
  const printIt = () => {
    const el = document.getElementById('moavi-dr-report')
    if (!el) return
    const w = window.open('', '_blank', 'width=900,height=1000')
    if (!w) return
    w.document.write(
      `<html><head><style>body{font-family:sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px;font-size:13px;text-align:left}</style></head><body>${el.innerHTML}</body></html>`
    )
    const heading = w.document.createElement('h2')
    heading.textContent = L.rTitle(d?.groupName ?? '')
    const times = w.document.createElement('p')
    times.textContent = [d?.trigger === 'schedule' ? L.scheduled : L.manual, fmtTime(d?.startedAt, ko), fmtTime(d?.finishedAt, ko)].join(' · ')
    w.document.body.prepend(heading, times)
    w.document.title = heading.textContent
    w.document.close()
    w.focus()
    w.print()
  }
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth sx={sheet()}>
      <RecoveryTitle
        icon='file-list-line'
        title={L.rTitle(d?.groupName ?? '')}
        subtitle={
          d ? (d.trigger === 'schedule' ? L.scheduled : L.manual) + ' · ' + fmtTime(d.startedAt, ko) + ' – ' + fmtTime(d.finishedAt, ko) : ''
        }
        onClose={onClose}
      />
      <DialogContent sx={{ overflowWrap: 'anywhere' }}>
        {(error || (!isLoading && !d)) && (
          <Alert severity='error'>
            {ko ? '훈련 보고서를 불러오지 못했습니다. 잠시 후 다시 확인하세요.' : 'Could not load the drill report. Check again shortly.'}
          </Alert>
        )}
        {!d ? (
          isLoading && <CircularProgress size={22} />
        ) : (
          <Box id='moavi-dr-report'>
            <NetMetrics
              items={[
                {
                  label: L.colResult,
                  value: d.state === 'running' ? L.running : d.state === 'passed' ? L.passed : L.failed,
                  icon: 'shield-line',
                  color: d.state === 'passed' ? 'success.main' : d.state === 'running' ? 'primary.main' : 'error.main'
                },
                { label: ko ? '부팅 확인' : 'Boot checks', value: L.rSummary(passed, d.results.length), icon: 'computer-line' },
                { label: ko ? '훈련 시간' : 'Drill duration', value: fmtDur(duration, ko), icon: 'time-line' }
              ]}
            />
            {d.error && <Alert severity='error'>{d.error}</Alert>}
            <NetPanel title={(ko ? 'VM별 결과' : 'VM results') + ' · ' + d.results.length} icon='computer-line'>
              <Box
                component='table'
                sx={{ borderCollapse: 'collapse', width: '100%', '& th,& td': { borderBottom: netBorder, textAlign: 'left' } }}
              >
                <thead>
                  <tr>
                    {[L.rVm, L.rTest, L.colResult, L.rBoot, L.rAgent, L.rNote].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.results.map((r: any) => (
                    <tr key={r.jobId}>
                      <td>{r.vmName}</td>
                      <td>{r.vmid ?? '—'}</td>
                      <td style={{ color: r.ok ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-error-main)' }}>
                        {r.ok ? L.passed : L.failed}
                      </td>
                      <td>{r.bootSec != null ? L.sec(r.bootSec) : '—'}</td>
                      <td>{r.agent == null ? '—' : r.agent ? L.yes : L.no}</td>
                      <td>{r.note ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </Box>
            </NetPanel>
            <NetPanel sx={{ mt: 1.5 }} title={ko ? 'VM별 부팅 시간' : 'Boot time by VM'} icon='time-line'>
              {d.results.map((r) => (
                <Box
                  key={r.jobId}
                  sx={{ display: 'grid', gridTemplateColumns: 'minmax(85px,25%) 1fr auto', gap: 2, p: 1.5, fontSize: 13, alignItems: 'center' }}
                >
                  <b>{r.vmName}</b>
                  <Box sx={{ height: 8, bgcolor: 'action.hover' }}>
                    <div
                      style={{
                        height: 8,
                        width: ((r.bootSec ?? 0) * 100) / maxBoot + '%',
                        backgroundColor: r.ok ? 'var(--mui-palette-success-main,green)' : 'var(--mui-palette-error-main,red)'
                      }}
                    />
                  </Box>
                  <b>{r.bootSec != null ? L.sec(r.bootSec) : '—'}</b>
                </Box>
              ))}
            </NetPanel>
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button variant='contained' onClick={printIt} disabled={!d} startIcon={<i className='ri-printer-line' />}>
          {L.print}
        </Button>
        <Button onClick={onClose}>{L.close}</Button>
      </DialogActions>
    </Dialog>
  )
}

function LogDialog({ testId, onClose, L, ko }: { testId: string | null; onClose: () => void; L: L; ko: boolean }) {
  const { data, error, isLoading } = useSWR<{ data: { vmName: string; log: { at: string; level: string; msg: string }[] } }>(
    testId ? `${API}?test=${testId}` : null,
    fetcher,
    { refreshInterval: 4000 }
  )
  if (!testId) return null
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth sx={sheet()}>
      <DialogTitle sx={{ overflowWrap: 'anywhere' }}>
        {L.log} — {data?.data?.vmName ?? ''}
      </DialogTitle>
      <DialogContent sx={{ overflowWrap: 'anywhere' }}>
        {error ? (
          <Alert severity='error'>
            {ko ? '테스트 VM 기록을 불러오지 못했습니다. 잠시 후 다시 확인하세요.' : 'Could not load test VM logs. Check again shortly.'}
          </Alert>
        ) : isLoading ? (
          <CircularProgress size={22} />
        ) : (
          !data?.data?.log?.length && <Typography variant='body2'>{ko ? '아직 테스트 VM 기록이 없습니다.' : 'No test VM logs yet.'}</Typography>
        )}
        {(data?.data?.log ?? []).map((l, i) => (
          <Typography
            key={i}
            variant='body2'
            sx={{
              fontFamily: 'monospace',
              fontSize: 12,
              color:
                l.level === 'error' ? 'error.main' : l.level === 'warn' ? 'warning.main' : l.level === 'success' ? 'success.main' : undefined
            }}
          >
            {fmtTime(l.at, ko)} {l.msg}
          </Typography>
        ))}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        <Button onClick={onClose}>{L.close}</Button>
      </DialogActions>
    </Dialog>
  )
}

// ── 복제 작업 탭: Proxmox 클러스터 간 DR 의 '복제 작업' 과 같은 모양 (카드 → 누르면 작업 창) ──
const JT = {
  ko: {
    search: 'VM 검색...', allStates: '모든 상태', jobs: (n: number) => `${n} job`, edit: '편집', del: '삭제',
    st: { synced: '동기화됨', syncing: '복제 중', late: '늦음', error: '오류', paused: '일시 중지됨', pending: '첫 복사 대기', failed_over: '장애 전환됨' } as Record<string, string>,
    rpoActual: '실제 RPO', rpoTarget: 'RPO 목표', last: '마지막 동기화', next: '다음 동기화', sched: '스케줄', thr: '처리량',
    syncNow: '지금 동기화', pause: '일시 중지', resume: '재개', source: '소스', target: '대상', perVm: 'VM별 상태', addVm: 'VM 넣기', removeVm: '이 작업에서 빼기',
    bw: '대역폭 기록', bwEmpty: '아직 기록이 없습니다', logs: '최근 로그', noLogs: '기록이 없습니다', replication: 'VMware 복제',
    logOk: (vm: string, kind: string, size: string, dur: string) => `VM ${vm} — ${kind === 'full' ? '전체' : '변경분'} 복제 완료 (${size}, ${dur})`,
    logFail: (vm: string) => `VM ${vm} — 복제 실패`, ago: (s: string) => `${s} 전`, in: (s: string) => `${s} 뒤`,
    copying: (p: string, r: string) => `복사 중 ${p}${r ? ` · ${r}` : ''}`, noCopy: '첫 복사 대기',
    win: { '1h': '1시간', '6h': '6시간', '24h': '24시간', '7d': '7일' } as Record<string, string>,
  },
  en: {
    search: 'Search VMs...', allStates: 'All states', jobs: (n: number) => `${n} job${n === 1 ? '' : 's'}`, edit: 'Edit', del: 'Delete',
    st: { synced: 'Synced', syncing: 'Replicating', late: 'Late', error: 'Error', paused: 'Paused', pending: 'Waiting for first copy', failed_over: 'Failed over' } as Record<string, string>,
    rpoActual: 'Actual RPO', rpoTarget: 'RPO target', last: 'Last sync', next: 'Next sync', sched: 'Schedule', thr: 'Throughput',
    syncNow: 'Sync now', pause: 'Pause', resume: 'Resume', source: 'Source', target: 'Target', perVm: 'Per VM', addVm: 'Add VM', removeVm: 'Remove from this job',
    bw: 'Bandwidth history', bwEmpty: 'No history yet', logs: 'Recent logs', noLogs: 'No logs', replication: 'VMware replication',
    logOk: (vm: string, kind: string, size: string, dur: string) => `VM ${vm} — ${kind === 'full' ? 'full' : 'changes'} replicated (${size}, ${dur})`,
    logFail: (vm: string) => `VM ${vm} — replication failed`, ago: (s: string) => `${s} ago`, in: (s: string) => `in ${s}`,
    copying: (p: string, r: string) => `Copying ${p}${r ? ` · ${r}` : ''}`, noCopy: 'Waiting for first copy',
    win: { '1h': '1h', '6h': '6h', '24h': '24h', '7d': '7d' } as Record<string, string>,
  },
}
type JL = typeof JT.ko
const JOB_CHIP: Record<string, 'success' | 'primary' | 'error' | 'warning' | 'default'> = { synced: 'success', syncing: 'primary', error: 'error', late: 'warning', pending: 'warning', failed_over: 'warning', paused: 'default' }

/** 작업(그룹)의 상태 — Proxmox 복제 작업과 같은 이름 */
function jobState(g: Group): string {
  const rs = g.members.map(m => m.replica).filter(Boolean) as Replica[]
  if (!rs.length) return 'pending'
  if (rs.some(r => r.failover)) return 'failed_over'
  if (rs.some(r => r.transfer)) return 'syncing'
  if (rs.some(r => r.rpo.reason === 'error')) return 'error'
  if (rs.every(r => r.paused)) return 'paused'
  if (rs.some(r => !r.hasCopy)) return 'pending'
  if (rs.some(r => !r.rpo.ok)) return 'late'
  return 'synced'
}
// 자동 목표는 기존 rpoOf 판정과 동일하게 복제 주기에 한 시간을 더해 표시한다.
function replicaTarget(r?: Replica | null) {
  return r?.rpoTargetSec ?? (r?.intervalSec ? r.intervalSec + 3600 : null)
}

function jobFigures(g: Group) {
  const rs = g.members.map(m => m.replica).filter(Boolean) as Replica[]
  const ages = rs.map(r => r.rpo.ageSec).filter((x): x is number => x != null)
  const actual = ages.length ? Math.max(...ages) : null
  const target = g.policy?.rpoTargetMin ? g.policy.rpoTargetMin * 60 : (Math.max(0, ...rs.map(r => replicaTarget(r) ?? 0)) || null)
  const nexts = rs.map(r => r.nextRunAt).filter(Boolean).map(x => Date.parse(String(x))).filter(Number.isFinite)
  const lasts = rs.map(r => r.lastSyncAt).filter(Boolean).map(x => Date.parse(String(x))).filter(Number.isFinite)
  const tr = rs.map(r => r.transfer).filter(Boolean) as NonNullable<Replica['transfer']>[]
  const pcts = tr.map(t => t.pct).filter((x): x is number => x != null)
  return {
    rs, actual, target, ratio: actual != null && target ? actual / target : null,
    next: nexts.length ? new Date(Math.min(...nexts)).toISOString() : null,
    last: lasts.length ? new Date(Math.max(...lasts)).toISOString() : null,
    bps: tr.reduce((s, t) => s + (t.bps || 0), 0), pct: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null,
  }
}
const rpoTone = (ratio: number | null) => (ratio == null ? undefined : ratio <= 1 ? 'success.main' : 'error.main')
const relTime = (iso: string | null | undefined, ko: boolean, J: JL, future = false) => {
  if (!iso) return '—'
  const s = Math.round(Math.abs(Date.parse(iso) - Date.now()) / 1000)
  return future ? J.in(fmtDur(s, ko).replace(/ \d+초$| \d+ s$/, '')) : J.ago(fmtDur(s, ko).replace(/ \d+초$| \d+ s$/, ''))
}
const routeOf = (g: Group) => {
  const r = g.members.find(m => m.replica)?.replica
  return r ? { src: r.sourceConnectionId, tgt: r.targetConnectionId ?? '' } : { src: '', tgt: '' }
}

const nodesOf = (rs: Replica[]) => [...new Set(rs.map((r) => r.targetNode).filter(Boolean))].join(', ')

// VM별 최근 이력은 개수가 제한돼 있어 전체 24시간 합계와 구분한다.
function recentBytes(rs: Replica[]) {
  const runs = rs.flatMap((r) => r.recent ?? []).filter((x) => Date.parse(x.at) >= Date.now() - 86400000)
  return runs.length ? runs.reduce((sum, x) => sum + x.bytes, 0) : null
}

function DashboardCharts({ dash, onDailyCount }: { dash: Dashboard; onDailyCount?: (count: DailyCount) => void }) {
  return (
    <Box id='dr-overview-charts' tabIndex={-1} sx={chartStack}>
      {!onDailyCount && <MoaviSrProtection kpis={dash.kpis} summary={dash.summary} />}
      <MoaviSrBandwidth onDailyCount={onDailyCount} jobs={dash.jobs} connections={dash.sites.map(x => ({ id: x.cluster_id, name: x.name }))} throughputUrl={replicaThroughputUrl} />
      <MoaviSrActivity activity={dash.activity} />
    </Box>
  )
}

function ProtectionBoard({
  entries,
  groups,
  replicas,
  ko,
  dash,
  view,
  onView,
  selected,
  onSelect,
  panelTab,
  onPanelTab,
  actions,
  onRunbook,
  historyFor
}: Omit<MoaviDrCardsProps, 'models' | 'snapshots' | 'bandwidth'> & {
  entries: DrCardEntry[]
  dash: Dashboard
  groups: Group[]
  replicas: (id: string) => Replica[]
  historyFor: (e: DrCardEntry) => { snapshots: DrCardSnap[]; bandwidth: DrCardBw[] }
}) {
  const [count, setCount] = useState<DailyCount>()
  const w = useTranslations('siteRecovery.workspace')
  const detail = (e: DrCardEntry, headActions = false) => <ClusterDetails headActions={headActions} entry={e} ko={ko} panelTab={panelTab}
    onPanelTab={onPanelTab} actions={actions} {...historyFor(e)} />
  const tr = useNetText()
  const summary = cardSummary(entries)
  const latest = entries.find((e) => summary.last && latestSync(e.group) === summary.last)
  const states = {
    ok: tr('정상', 'Synced'),
    sync: tr('복사 중', 'Copying'),
    idle: tr('멈춤', 'Idle'),
    warn: tr('늦음', 'Late'),
    bad: tr('오류', 'Error'),
    over: tr('장애 전환됨', 'Failed over')
  }
  const state = (e: DrCardEntry) => (e.failedOver ? 'over' : e.state)
  const healthy = (e: DrCardEntry) => !e.failedOver && ['ok', 'sync'].includes(e.state)
  const group = (e: DrCardEntry) => groups.find((g) => g.id === e.group.id)
  const target = (e: DrCardEntry) => {
    const g = group(e)
    if (g) return jobFigures(g).target
    const targets = new Set(replicas(e.group.id).map(replicaTarget))
    return targets.size === 1 ? [...targets][0] : null
  }
  const nodes = (e: DrCardEntry) => nodesOf(replicas(e.group.id))
  const diagram = (e: DrCardEntry, active: boolean, select: () => void) => (
    <Box
      key={e.key}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
          event.preventDefault()
          select()
        }
      }}
    >
      <ClusterDiagram entry={e} ko={ko} selected={active} onSelect={select} onRunbook={() => onRunbook?.(e)} />
      {active && detail(e, true)}
    </Box>
  )
  const k = dash.kpis
  const list = useRecoveryList(entries, {
    overview: true,
    title: tr('보호 그룹', 'Protection groups'),
    icon: 'shield-line',
    id: (e) => e.key,
    selected,
    onSelect: (e) => onSelect(e.key),
    onClose: () => onSelect(''),
    search: (e) => [e.group.name, nodes(e), ...e.group.vms.map((v) => v.name)].join(' '),
    rowTestId: (e) => 'drcards-row-' + e.group.id,
    controls: (
      <ViewButtons>
        {(['cards', 'list'] as const).map((v) => (
          <Button
            key={v}
            size='small'
            data-testid={'drcards-view-' + v}
            aria-pressed={view === v}
            variant={view === v ? 'contained' : 'outlined'}
            onClick={() => onView(v)}
          >
            {v === 'cards' ? tr('구성도', 'Diagram') : tr('목록', 'List')}
          </Button>
        ))}
      </ViewButtons>
    ),
    renderRows:
      view === 'cards'
        ? (shown, active, select) => (
            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1, p: 1 }}>
              {shown.map((e) => diagram(e, e === active, () => select(e)))}
            </Box>
          )
        : undefined,
    filters: [
      ['good', tr('정상 그룹', 'Healthy groups'), healthy],
      ['need', tr('확인 필요', 'Needs attention'), (e) => !healthy(e)],
      ...Object.entries(states).map(([key, label]): [string, string, (e: DrCardEntry) => boolean] => [key, label, (e) => state(e) === key])
    ],
    metrics: [
      {
        onClick: () => {
          list.reset()
          onSelect(entries[0].key)
        },
        filter: '',
        testid: 'drcards-sum-total',
        label: tr('전체 보호 그룹', 'Protection groups'),
        value: summary.total,
        icon: 'shield-line',
        hint: tr('대상 노드 ', 'Target nodes ') + new Set(entries.flatMap((e) => replicas(e.group.id).map((r) => r.targetNode))).size
      },
      {
        filter: 'good',
        testid: 'drcards-sum-ok',
        label: tr('정상 그룹', 'Healthy groups'),
        value: summary.ok,
        total: summary.total,
        icon: 'checkbox-circle-line',
        color: 'success.main',
        hint: tr('복사 중 ', 'Copying ') + entries.filter((e) => state(e) === 'sync').length
      },
      {
        filter: 'need',
        testid: 'drcards-sum-late',
        label: tr('확인 필요', 'Needs attention'),
        value: summary.late,
        total: summary.total,
        icon: 'alert-line',
        color: 'error.main',
        hint: entries.find(e => !healthy(e))?.group.name
      },
      {
        testid: 'drcards-sum-last',
        label: tr('최근 복제', 'Latest copy'),
        value: relTime(summary.last, ko, ko ? JT.ko : JT.en),
        hint: latest?.group.name,
        icon: 'time-line',
        onClick: latest
          ? () => {
              list.showFirst(latest)
              onPanelTab('detail')
            }
          : undefined
      },
      {
        label: tr('보호 VM', 'Protected VMs'),
        value: k.protected_vms,
        total: k.protected_vms + k.unprotected_vms,
        hint: tr('미보호 ', 'Unprotected ') + k.unprotected_vms,
        icon: 'computer-line'
      },
      {
        label: tr('24시간 복제량', 'Replicated in 24 h'),
        value: srBytes(k.replicated_bytes),
        hint: tr('동시 실행 ', 'Running ') + k.concurrent_jobs,
        icon: 'pulse-line'
      }
    ],
    columns: [
      { label: tr('보호 그룹', 'Group'), value: (e) => e.group.name, view: (e) => <b>{e.group.name}</b> },
      { label: 'VM', value: (e) => e.group.vms.length },
      {
        label: tr('상태', 'State'),
        value: (e) => states[state(e)],
        view: (e) => (
          <Chip
            size='small'
            variant='outlined'
            color={healthy(e) ? 'success' : state(e) === 'bad' ? 'error' : 'warning'}
            label={states[state(e)]}
          />
        )
      },
      { label: tr('대상 노드', 'Target node'), value: nodes },
      { label: tr('RPO 목표', 'RPO target'), value: (e) => target(e) ?? -1, view: (e) => fmtDur(target(e), ko) },
      { label: tr('최근 복제', 'Latest copy'), value: (e) => latestSync(e.group) ?? '', view: (e) => fmtTime(latestSync(e.group), ko) },
      {
        label: tr('최근 기록 복제량', 'Recent bytes'),
        value: (e) => recentBytes(replicas(e.group.id)) ?? -1,
        view: (e) => fmtSize(recentBytes(replicas(e.group.id)))
      },
      {
        label: tr('동작', 'Actions'),
        view: (e, open) => <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap' }}>
          {/* MOAVI: 테스트 전환 · 계획 전환 · 지금 동기화는 행에서 바로, 펼치면 상세만 */}
          <DrRowActions actions={actions(e)} failedOver={e.failedOver} ko={ko} />
          <Button size='small' aria-expanded={open} onClick={(ev) => { ev.stopPropagation(); list.toggle(e) }}>
            {w(open ? 'close' : 'details')}
          </Button>
        </Box>
      }
    ]
  })
  const active = list.active
  const focus = active ?? list.shown[0]
  const job = focus && group(focus)
  const figures = job && jobFigures(job)
  return (
    <RecoveryOverview summary={<>
      {focus && <RecoveryFlow entry={focus} status={states[state(focus)]} kpis={k} count={count}
        actual={figures?.actual} target={target(focus)} actions={actions(focus)}
        onRunbook={job ? () => onRunbook?.(focus) : undefined} />}
      {list.summary}
    </>} table={list.withDetail(active && detail(active))} charts={<DashboardCharts dash={dash} onDailyCount={setCount} />}>
      {focus && <RecentSnapshots ko={ko} snaps={historyFor(focus).snapshots} />}
    </RecoveryOverview>
  )
}

function jobSchedule(g: Group) {
  return (
    g.policyText?.replicaSchedule ??
    ([
      ...new Set(
        jobFigures(g)
          .rs.map((r) => r.scheduleText)
          .filter(Boolean)
      )
    ].join(', ') ||
      '—')
  )
}

function JobList({ d, free, ko, names, J, L, open, edit, renderVm, renderJob, test, reprotect }: BoardProps & {
  free: Replica[]
  names: Record<string, string>
  J: JL
  edit: (g: Group, startStep?: number) => void
  renderVm: (r: Replica, id: string) => React.ReactNode
  renderJob: (g: Group, close: () => void, points: React.ReactNode) => React.ReactNode
  test: (r: Replica) => void
  reprotect: (g: Group) => void
}) {
  const w = useTranslations('siteRecovery.workspace')
  const assigned = new Set(d.groups.flatMap(g => g.members.map(m => m.jobId)))
  const others = [...free, ...d.replicas.filter(r => r.failover && !r.active && !assigned.has(r.id))]
  // 같은 이름으로 남은 복제본도 각자의 복제 ID로 연다.
  const rows = [
    ...d.groups.map(g => ({ g, rs: jobFigures(g).rs, name: g.name, id: 'group/' + g.id, st: jobState(g) })),
    ...others.map(r => ({ g: null, rs: [r], name: r.name && r.name !== r.sourceVmId ? r.name : w('unknownSource'), id: 'vm/' + r.id, st: replicaState(r) }))
  ]
  const good = (x: (typeof rows)[number]) => ['syncing','synced'].includes(x.st)
  const route = (rs: Replica[]) => [...new Set(rs.map(r =>
    [names[r.sourceConnectionId], names[r.targetConnectionId || '']].filter(Boolean).join(' → ')))].join(', ')
  const list = useRecoveryList(rows, {
    title: w('jobs'), icon: 'stack-line', id: x => x.id,
    searchTestId: 'dr-job-search', filterTestId: 'dr-job-filter',
    rowTestId: x => x.g ? 'dr-job-card-' + x.g.id : 'dr-free-' + x.rs[0].id,
    search: x => [x.name, route(x.rs), nodesOf(x.rs), ...x.rs.flatMap(r => [r.name, r.targetVmid]), !x.g && w('free')].join(' '),
    filters: [
      ['free', w('free'), x => !x.g],
      ['good', w('healthy'), good],
      ['need', w('attention'), x => !good(x)],
      ...Object.entries(J.st).map(([key,label]): [string,string,(x: (typeof rows)[number]) => boolean] => [key,label,x => x.st === key])
    ],
    metrics: [
      { label: w('jobs'), value: d.groups.length, icon: 'stack-line', onClick: () => list.reset() },
      { label: w('free'), filter: 'free', value: others.length, icon: 'computer-line' },
      { label: J.st.syncing, filter: 'syncing', value: rows.filter(x => x.st === 'syncing').length, icon: 'refresh-line' }
    ],
    columns: [
      { label: w('jobName'), value: x => x.name, view: x => <>
        <Button size='small' onClick={() => list.toggle(x)}>{x.name || w('unknown')}</Button>
        <Typography display='block' variant='caption'>{x.g ? route(x.rs) : w('free')}</Typography>
      </> },
      { label: 'VM', value: x => x.g?.members.length ?? 1 },
      { label: w('node'), value: x => nodesOf(x.rs) || '—' },
      { label: w('cycle'), value: x => x.g ? jobSchedule(x.g) : x.rs[0].scheduleText || '—',
        view: x => {
          const intervals = [...new Set(x.rs.map(r => r.intervalSec))]
          const schedule = x.g ? jobSchedule(x.g) : x.rs[0].scheduleText || '—'
          if (intervals.length === 1 && intervals[0]) return srDuration(intervals[0], !ko)
          return /^(daily at|매일 )/i.test(schedule) ? w('daily') : schedule
        } },
      { label: w('rpo'), value: x => (x.g ? jobFigures(x.g).actual : x.rs[0].rpo.ageSec) ?? -1,
        view: x => {
          const age = x.g ? jobFigures(x.g).actual : x.rs[0].rpo.ageSec
          const goal = x.g ? jobFigures(x.g).target : replicaTarget(x.rs[0])
          return <Box sx={{ color: rpoTone(age != null && goal ? age / goal : null) }}>{fmtDur(age, ko)}</Box>
        } },
      { label: J.last, value: x => (x.g ? jobFigures(x.g).last : x.rs[0].lastSyncAt) || '',
        view: x => fmtTime(x.g ? jobFigures(x.g).last : x.rs[0].lastSyncAt, ko) },
      { label: L.colState, value: x => J.st[x.st], view: x => <Chip size='small' variant='outlined' color={JOB_CHIP[x.st]} label={J.st[x.st]} /> },
      { label: w('recentBytes'), value: x => recentBytes(x.rs) ?? -1, view: x => fmtSize(recentBytes(x.rs)) },
      { label: L.colAct, view: (x, expanded) => <Box sx={netRow}>
        {x.g && <Button size='small' disabled={!d.licensed} data-testid={'dr-job-edit-' + x.g.id} onClick={() => edit(x.g!)}>{w('policy')}</Button>}
        <Button size='small' onClick={() => list.toggle(x)}>{w(expanded ? 'close' : 'details')}</Button>
      </Box> }
    ]
  })
  const x = list.active
  const ids = new Set<string>(x?.g ? x.g.members.map(m => m.jobId) : x?.rs.map(r => r.id))
  const points = x && <PointsBoard d={d} ids={ids} ko={ko} L={L} open={open} test={test} reprotect={reprotect} />
  return <Box>
    {list.summary}
    {list.withDetail(x && (x.g ? renderJob(x.g, () => list.toggle(x), points) : <>
      {x.rs[0].active && <Table size='small'><TableHead><TableRow>
        {['VM', L.colRoute, L.colSched, L.colLast, L.colAct].map(h => <TableCell key={h}>{h}</TableCell>)}
      </TableRow></TableHead><TableBody>{renderVm(x.rs[0], x.rs[0].id)}</TableBody></Table>}
      {points}
      <details><summary>{w('details')}</summary>
        {x.rs[0].recent?.map((run,i) => <Box key={i} sx={{ ...netRow, p: 1 }}>
          {fmtTime(run.at, ko)} · {run.ok ? J.st.synced : J.st.error} · {fmtSize(run.bytes)} · {fmtRate(run.bps)} · {fmtDur(run.durationSec, ko)}
        </Box>)}
        {x.rs[0].lastError || (!x.rs[0].recent?.length && w('noData'))}
      </details>
    </>))}
  </Box>
}

type BoardProps = { d: Data; ko: boolean; L: L; open: (id: string) => void }
function summarize<T>(
  rows: T[],
  first: { label: string; value: number; icon: string; hint?: string },
  criteria: [string, string, (row: T) => boolean, string, string, string?][]
) {
  return {
    filters: criteria.map(([key, label, test]): [string, string, (row: T) => boolean] => [key, label, test]),
    metrics: [
      { ...first, filter: '' },
      ...criteria.map(([filter, label, test, icon, color, hint]) => ({
        filter,
        label,
        value: rows.filter(test).length,
        total: rows.length,
        icon,
        color,
        hint
      }))
    ]
  }
}

function Stage({ index, title, hint, end }: { index: number; title: string; hint?: string; end?: React.ReactNode }) {
  return (
    <Box sx={{ ...netRow, p: 1.5, borderBottom: netBorder, fontSize: 13 }}>
      <Box sx={{ bgcolor: 'action.selected', color: 'primary.main', fontWeight: 700, p: 0.75, borderRadius: '3px' }}>
        {String(index + 1).padStart(2, '0')}
      </Box>
      <Box sx={{ flex: '1 1 95px' }}>
        <b>{title}</b>
        <Typography display='block' variant='caption'>
          {hint}
        </Typography>
      </Box>
      {end}
    </Box>
  )
}
function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <Box sx={{ px: 1.5 }}>
      {items.map(([label, value]) => (
        <Box key={label} sx={{ ...netRow, justifyContent: 'space-between', borderBottom: netBorder, py: 1.15, fontSize: 13 }}>
          <Box sx={{ color: 'text.secondary' }}>{label}</Box>
          <b>{value}</b>
        </Box>
      ))}
    </Box>
  )
}

function PointsBoard({ d, ko, L, open, test, reprotect, ids }: BoardProps & { ids?: Set<string>; test: (r: Replica) => void; reprotect: (g: Group) => void }) {
  const tr = useNetText()
  const [expanded, expand] = useState('')
  const rows = d.replicas
    .filter((r) => (!ids || ids.has(r.id)) && (r.active || r.failover))
    .map((r) => {
      const pts = r.points ?? []
      const job = d.groups.find((g) => g.members.some((m) => m.jobId === r.id))
      return { r, job, pts, newest: pts[0]?.at ?? r.lastSyncAt, oldest: pts.at(-1)?.at, count: pts.length || (r.hasCopy ? 1 : 0) }
    })
  const now = Date.now()
  const action = ({ r, job }: (typeof rows)[number]) =>
    r.failover ? (
      job && canReprotect(r) ? (
        <Button size='small' color='error' disabled={!d.licensed} onClick={() => reprotect(job)}>
          {tr('작업 다시 보호', 'Reprotect job')}
        </Button>
      ) : (
        <small>{tr('다시 보호하면 새 지점부터', 'Reprotect to start new points')}</small>
      )
    ) : (
      r.hasCopy && (
        <Button size='small' variant='outlined' disabled={!d.licensed} onClick={() => test(r)}>
          {L.testVm}
        </Button>
      )
    )
  const list = useRecoveryList(rows, {
    title: tr('VM별 복원 지점', 'Restore points by VM'),
    icon: 'time-line',
    id: (x) => x.r.id,
    rowTestId: (x) => 'dr-points-' + x.r.id,
    search: ({ r, job }) => [r.name, r.targetNode, r.targetVmid, job?.name].join(' '),
    ...summarize(
      rows,
      {
        label: tr('전체 복원 지점', 'Restore points'),
        value: rows.reduce((n, x) => n + x.count, 0),
        icon: 'time-line',
        hint: 'VM ' + rows.length
      },
      [
        ['multi', tr('여러 지점 보관', 'Multiple points'), (x) => x.count > 1, 'list-check', 'success.main'],
        ['one', tr('마지막 복제본만', 'Latest copy only'), (x) => x.count === 1, 'stack-line', 'warning.main'],
        ['over', tr('장애 전환됨', 'Failed over'), (x) => !!x.r.failover, 'alert-line', 'error.main'],
        ['new', tr('1시간 이내', 'Within 1 h'), (x) => !!x.count && Date.parse(x.newest ?? '') >= now - 3600000, 'refresh-line', 'primary.main'],
        [
          'old',
          tr('12시간 이상 보관', 'Kept for 12 h or more'),
          (x) => Date.parse(x.oldest ?? '') <= now - 43200000,
          'database-line',
          'info.main'
        ]
      ]
    ),
    columns: [
      {
        label: 'VM',
        value: (x) => x.r.name,
        view: ({ r }) => (
          <>
            <b>{r.name}</b>
            {r.failover && (
              <Typography variant='caption' display='block' color='warning.main' data-testid={'dr-points-fo-' + r.id}>
                {tr('장애 전환됨', 'Failed over')} · {fmtTime(r.failover.at, ko)}
              </Typography>
            )}
          </>
        )
      },
      { label: tr('복제 작업', 'Job'), value: (x) => x.job?.name ?? '—' },
      {
        label: tr('지점', 'Points'),
        value: (x) => x.count,
        view: ({ count }) => count || L.noCopy
      },
      { label: tr('가장 최근', 'Newest'), value: (x) => x.newest ?? '', view: (x) => fmtTime(x.newest, ko) },
      { label: tr('가장 오래된 지점', 'Oldest'), value: (x) => x.oldest ?? '', view: (x) => fmtTime(x.oldest, ko) },
      {
        label: L.colAct,
        view: (x) => (
          <>
            {action(x)}
            <IconButton size='small' aria-label={tr('지점 보기', 'View points')} onClick={() => list.toggle(x)}>
              <i className='ri-arrow-right-s-line' />
            </IconButton>
          </>
        )
      }
    ]
  })
  const x = list.active
  return (
    <Box data-testid='dr-points'>
      {list.summary}
      {list.withDetail(x && (
          <Box sx={{ minWidth: 0 }}>
            <NetPanel
              title={x.r.name}
              icon='computer-line'
              action={
                !ids && x.job && (
                  <Button size='small' onClick={() => open(x.job!.id)}>
                    {tr('작업 상세', 'Job details')}
                  </Button>
                )
              }
            >
              <Facts
                items={[
                  [tr('복제 작업', 'Job'), x.job?.name ?? '—'],
                  [tr('복구 대상', 'Target'), [x.r.targetNode, x.r.targetVmid].filter(Boolean).join(' · ')],
                  [tr('보관 중인 지점', 'Points'), x.count],
                  [L.colState, <RpoChip r={x.r} L={L} />]
                ]}
              />
              <Box sx={netHead}>
                {tr('최근 복원 지점', 'Recent restore points')}
                {x.pts.length > 6 && (
                  <Button
                    size='small'
                    sx={{ ml: 'auto' }}
                    aria-expanded={expanded === x.r.id}
                    onClick={() => expand(expanded === x.r.id ? '' : x.r.id)}
                  >
                    {expanded === x.r.id ? tr('접기', 'Collapse') : tr('전체 보기', 'View all')}
                  </Button>
                )}
              </Box>
              {x.pts.length ? (
                x.pts
                  .slice(0, expanded === x.r.id ? undefined : 6)
                  .map((p, i) => (
                    <Stage
                      key={p.id}
                      index={i}
                      title={fmtTime(p.at, ko)}
                      end={
                        <Chip
                          size='small'
                          variant='outlined'
                          color={p.quiesced ? 'success' : 'default'}
                          label={p.quiesced ? tr('앱 일관성', 'App consistent') : tr('일반', 'Standard')}
                        />
                      }
                    />
                  ))
              ) : (
                <Box sx={{ p: 2 }}>{x.r.hasCopy ? tr('마지막 복제본만', 'Latest copy only') : L.noCopy}</Box>
              )}
              <Box sx={{ p: 1.5 }}>
                {x.r.failover && (
                  <Alert severity='warning'>
                    {tr(
                      '복제가 멈추고 DR에서 운영 중입니다. 다시 보호하면 새 지점부터 쌓입니다.',
                      'Replication stopped. Reprotect to start new points.'
                    )}
                  </Alert>
                )}
                {action(x)}
              </Box>
            </NetPanel>
          </Box>
      ))}
      {!rows.length && <Alert severity='info'>{L.noReplicas}</Alert>}
    </Box>
  )
}

function GroupRoute({ g }: { g: Group }) {
  const tr = useNetText()
  const rs = jobFigures(g).rs
  return <RouteStrip from='VMware' to='Proxmox VE' label={tr('VM ', 'VMs ') + g.members.length} hint={nodesOf(rs)} />
}
function PlanBoard({
  d,
  ko,
  L,
  open,
  edit,
  test,
  recover, reprotect, report
}: BoardProps & {
  recover: (g: Group) => void
  reprotect: (g: Group) => void
  edit: (g: Group, step: number) => void
  test: (g: Group) => void
  report: (id: string) => void
}) {
  const w = useTranslations('siteRecovery.workspace')
  const tr = useNetText()
  const network = (g: Group) => g.testNetwork?.mode === 'bridge' || !!g.testNetwork?.map?.some((x) => x.mode === 'bridge')
  const ip = (g: Group) => g.policy?.ipRules?.length ?? 0
  const last = (g: Group) => g.lastDrill
  const result = (g: Group) =>
    g.lastDrill ? (
      <Chip
        size='small'
        variant='outlined'
        color={g.lastDrill.state === 'passed' ? 'success' : 'error'}
        label={(g.lastDrill.state === 'passed' ? L.passed : L.failed) + ' · ' + fmtTime(g.lastDrill.at, ko)}
        onClick={() => report(g.lastDrill!.id)}
      />
    ) : (
      tr('기록 없음', 'No record')
    )
  const list = useRecoveryList(d.groups, {
    title: tr('작업별 복구 계획', 'Recovery plans by job'),
    icon: 'shield-line',
    id: (g) => g.id,
    rowTestId: (g) => 'dr-plan-' + g.id,
    search: (g) => [g.name, netLabel(g.testNetwork, L), ...g.members.map((m) => m.replica?.name)].join(' '),
    ...summarize(
      d.groups,
      {
        label: tr('복구 계획', 'Recovery plans'),
        value: d.groups.length,
        icon: 'shield-line',
        hint: 'VM ' + d.groups.reduce((n, g) => n + g.members.length, 0)
      },
      [
        ['net', tr('테스트망 지정', 'Test network'), network, 'global-line', 'primary.main'],
        ['ip', tr('IP 규칙 사용', 'IP rules'), (g) => ip(g) > 0, 'route-line', 'info.main'],
        ['pass', tr('최근 훈련 통과', 'Last drill passed'), (g) => last(g)?.state === 'passed', 'checkbox-circle-line', 'success.main'],
        ['fail', tr('훈련 실패', 'Drill failed'), (g) => last(g)?.state === 'failed', 'alert-line', 'error.main'],
        ['none', tr('훈련 기록 없음', 'No drill record'), (g) => !last(g), 'time-line', 'warning.main']
      ]
    ),
    columns: [
      { label: tr('복제 작업', 'Job'), value: (g) => g.name, view: (g) => <b>{g.name}</b> },
      {
        label: tr('켜는 순서', 'Boot order'),
        value: (g) => g.members.length,
        view: (g) =>
          g.members
            .slice(0, 2)
            .map((m, i) => i + 1 + '. ' + vmLabel(m.replica, L.goneVm))
            .join(' → ') + (g.members.length > 2 ? ' +' + (g.members.length - 2) : '')
      },
      { label: tr('테스트망', 'Test network'), value: (g) => netLabel(g.testNetwork, L) },
      { label: tr('IP 변경', 'IP changes'), value: ip, view: (g) => (ip(g) ? tr('규칙 ', 'Rules ') + ip(g) : tr('그대로', 'Unchanged')) },
      { label: tr('마지막 훈련', 'Last drill'), value: (g) => last(g)?.at ?? '', view: result },
      {
        label: L.colAct,
        view: (g) => (
          <>
            <Button size='small' disabled={!d.licensed} data-testid={'dr-plan-edit-' + g.id} onClick={() => edit(g, 0)}>
              {L.edit}
            </Button>
            <IconButton size='small' aria-label={tr('시작 순서 보기', 'View boot order')} onClick={() => list.toggle(g)}>
              <i className='ri-arrow-right-s-line' />
            </IconButton>
          </>
        )
      }
    ]
  })
  const g = list.active
  const drill = g?.lastDrill && d.drills.find((x) => x.id === g.lastDrill?.id)
  const schedule = g?.drill?.enabled ? parseDrillSchedule(g.drill.schedule) : null
  return (
    <Box data-testid='dr-plans'>
      {list.summary}
      {list.withDetail(g && (
          <Box sx={{ minWidth: 0 }}>
            <NetPanel
              title={g.name}
              icon='stack-line'
              action={
                <Button size='small' onClick={() => open(g.id)}>
                  {tr('작업 상세', 'Job details')}
                </Button>
              }
            >
              <GroupRoute g={g} />
              <Box sx={netHead}>
                {tr('시작 순서', 'Boot order')} · {g.members.length}
                <Button sx={{ ml: 'auto' }} disabled={!d.licensed} size='small' onClick={() => edit(g, 0)}>
                  {tr('계획 편집', 'Edit plan')}
                </Button>
              </Box>
              {g.members.map((m, i) => (
                <Stage
                  key={m.jobId}
                  index={i}
                  title={vmLabel(m.replica, L.goneVm)}
                  hint={
                    i === g.members.length - 1
                      ? tr('마지막 VM', 'Last VM')
                      : tr('다음 VM까지 ', 'Delay to next VM ') + m.delaySec + tr('초', ' s')
                  }
                />
              ))}
              <Box sx={netHead}>
                {tr('최근 훈련', 'Recent drill')} {result(g)}
              </Box>
              <Facts
                items={[
                  [tr('부팅 확인', 'Boot checks'), drill ? drill.results.filter((r) => r.ok).length + ' / ' + drill.results.length : '—'],
                  [L.colDrillSched, schedule ? describeDrillSchedule(schedule, ko) : L.noSched]
                ]}
              />
              <Box sx={{ ...netRow, p: 1.5 }}>
                {jobState(g) !== 'failed_over' && g.members.some(m => m.replica?.hasCopy) && (
                <Button
                  variant='contained'
                  size='small'
                  color='error'
                  disabled={!d.licensed}
                  onClick={() => recover(g)}
                  data-testid={'dr-recover-' + g.id}
                >
                  {w('jobAll')}
                </Button>
                )}
                {g.members.some(m => canReprotect(m.replica)) &&
                  <Button size='small' disabled={!d.licensed} onClick={() => reprotect(g)}>{w('again')}</Button>}
                <Button size='small' disabled={!d.licensed} onClick={() => edit(g, 4)}>
                  {tr('예약 훈련 설정', 'Schedule drill')}
                </Button>
                {g.lastDrill && (
                  <Button size='small' onClick={() => report(g.lastDrill!.id)}>
                    {tr('훈련 결과 보고서', 'Drill report')}
                  </Button>
                )}
                <Button variant='contained' size='small' disabled={!d.licensed} onClick={() => test(g)}>
                  {L.testVm}
                </Button>
              </Box>
            </NetPanel>
          </Box>
      ))}
      {!d.groups.length && (
        <Alert severity='info'>
          {tr(
            '복제 작업을 먼저 만들면 작업별로 복구 순서와 네트워크를 설정할 수 있습니다.',
            'Create a replication job first to configure boot order and networking.'
          )}
        </Alert>
      )}
    </Box>
  )
}

function EmergencyBoard({
  d,
  ko,
  L,
  open,
  J,
  recover,
  reprotect
}: BoardProps & {
  J: JL
  recover: (g: Group, jobId: string | null) => void
  reprotect: (g: Group) => void
}) {
  const tr = useNetText()
  const rows = d.groups.flatMap((g) => g.members.map((m, i) => ({ g, m, i, r: m.replica })))
  const ready = ({ r }: (typeof rows)[number]) => !!r?.hasCopy && !r.failover
  const over = rows.filter((x) => x.r?.failover)
  const goal = ({ r, g }: (typeof rows)[number]) =>
    g.policy?.rpoTargetMin ? g.policy.rpoTargetMin * 60 : (replicaTarget(r))
  const badge = (r: Replica | null) => <Chip size='small' variant='outlined' label={J.st[replicaState(r)]} color={JOB_CHIP[replicaState(r)]} />
  const list = useRecoveryList(rows, {
    title: tr('복구 대상 VM', 'Recovery VMs'),
    icon: 'alert-line',
    id: (x) => x.g.id + '/' + x.m.jobId,
    rowTestId: (x) => 'dr-emergency-' + x.g.id + (x.i ? '-' + x.m.jobId : ''),
    search: ({ g, r }) => [g.name, r?.name, r?.targetVmid, r?.targetNode].join(' '),
    ...summarize(
      rows,
      { label: tr('전체 VM', 'All VMs'), value: rows.length, icon: 'computer-line', hint: tr('복제 작업 ', 'Jobs ') + d.groups.length },
      [
        ['ready', tr('복구 가능', 'Recoverable'), ready, 'shield-line', 'success.main'],
        ['over', tr('장애 전환됨', 'Failed over'), (x) => !!x.r?.failover, 'route-line', 'warning.main'],
        [
          'late',
          tr('목표 초과', 'RPO exceeded'),
          (x) => !x.r?.failover && (x.r?.rpo.ageSec ?? -1) > (goal(x) ?? Infinity),
          'time-line',
          'error.main'
        ],
        ['copy', tr('복사 중', 'Copying'), (x) => !!x.r?.transfer, 'refresh-line', 'primary.main'],
        ['err', tr('복제 오류', 'Copy failed'), (x) => x.r?.rpo.reason === 'error', 'error-warning-line', 'error.main']
      ]
    ),
    columns: [
      { label: tr('복제 작업', 'Job'), value: (x) => x.g.name, view: (x) => <b>{x.g.name}</b> },
      { label: 'VM', value: (x) => x.r?.name ?? L.goneVm },
      { label: tr('대상 노드', 'Target node'), value: (x) => x.r?.targetNode ?? '—' },
      { label: tr('복구 시점', 'Recovery point'), value: (x) => x.r?.lastSyncAt ?? '', view: (x) => fmtTime(x.r?.lastSyncAt, ko) },
      { label: L.colState, value: (x) => J.st[replicaState(x.r)], view: (x) => badge(x.r) },
      {
        label: L.colAct,
        view: (x) => (
          <>
            {ready(x) && <Button
              size='small'
              color='error'
              data-testid={'dr-recover-vm-' + x.m.jobId}
              disabled={!d.licensed || !ready(x)}
              onClick={() => recover(x.g, x.m.jobId)}
            >
              {tr('이 VM만', 'This VM')}
            </Button>}
            {canReprotect(x.r) && (
              <Button size='small' disabled={!d.licensed} onClick={() => reprotect(x.g)}>
                {tr('작업 다시 보호', 'Reprotect job')}
              </Button>
            )}
            <IconButton size='small' aria-label={tr('작업 보기', 'View job')} onClick={() => list.toggle(x)}>
              <i className='ri-arrow-right-s-line' />
            </IconButton>
          </>
        )
      }
    ]
  })
  const x = list.active
  const g = x?.g
  return (
    <Box data-testid='dr-emergency'>
      {list.summary}
      {list.withDetail(x && g && (
          <Box sx={{ minWidth: 0 }}>
            <NetPanel
              title={g.name}
              icon='stack-line'
              action={
                <Button size='small' onClick={() => open(g.id)}>
                  {tr('작업 상세', 'Job details')}
                </Button>
              }
            >
              <GroupRoute g={g} />
              <Facts
                items={[
                  [J.rpoTarget, fmtDur(goal(x), ko)],
                  [J.rpoActual, fmtDur(x.r?.rpo.ageSec, ko)],
                  [J.last, fmtTime(x.r?.lastSyncAt, ko)]
                ]}
              />
              <Box sx={netHead}>
                {tr('복구 순서', 'Recovery order')} · {g.members.length}
              </Box>
              {g.members.map((m, i) => (
                <Stage
                  index={i}
                  key={m.jobId}
                  title={vmLabel(m.replica, L.goneVm)}
                  hint={[m.replica?.targetNode, m.replica?.targetVmid].filter(Boolean).join(' · ')}
                  end={m.jobId === x.m.jobId ? <Chip size='small' color='primary' label={tr('선택', 'Selected')} /> : badge(m.replica)}
                />
              ))}
              <Box sx={{ ...netRow, p: 1.5 }}>
                {g.members.some((m) => canReprotect(m.replica)) && (
                  <Button
                    size='small'
                    variant='outlined'
                    disabled={!d.licensed}
                    data-testid={'dr-reprotect-' + g.id}
                    onClick={() => reprotect(g)}
                  >
                    {tr('다시 보호', 'Protect again')}
                  </Button>
                )}
              </Box>
              {!!over.length && <Box sx={netHead}>
                {tr('Proxmox에서 운영 중', 'Running on Proxmox')} · {over.length}
              </Box>}
              {over.map((y) => (
                <Button key={y.g.id + '/' + y.m.jobId} size='small' fullWidth onClick={() => list.select(y)}>
                  {y.g.name} · {y.r?.name} · {y.r?.targetVmid}
                </Button>
              ))}
            </NetPanel>
          </Box>
      ))}
      {!rows.length && (
        <Alert severity='info'>
          {tr(
            '복구할 작업이 없습니다. 복제 작업에 VM을 추가하고 첫 복제를 완료하세요.',
            'No jobs to recover. Add VMs to a job and complete the first copy.'
          )}
        </Alert>
      )}
    </Box>
  )
}

function ExtendTest({ t, disabled, L, act }: { t: Test; disabled: boolean; L: L; act: (body: Record<string, unknown>) => Promise<void> }) {
  const tr = useNetText()
  const [hours, setHours] = useState('')
  return (
    <Box sx={netRow}>
      <TextField
        select
        size='small'
        value={hours}
        label={tr('연장 시간', 'Extension')}
        onChange={(e) => setHours(String(e.target.value))}
        sx={{ width: 150 }}
        disabled={disabled}
      >
        {KEEP_CHOICES.map((h) => (
          <MenuItem key={h} value={h}>
            {h >= 24 ? L.days(h / 24) : L.hours(h)}
          </MenuItem>
        ))}
        <MenuItem value={0}>{L.keepForever}</MenuItem>
      </TextField>
      <Button
        size='small'
        variant='outlined'
        disabled={disabled || !hours}
        onClick={() => {
          void act({ action: 'keepTest', id: t.id, keepHours: Number(hours) || null })
          setHours('')
        }}
      >
        {L.extend}
      </Button>
    </Box>
  )
}

function TestsBoard({
  mode, setMode, children, create,
  d,
  ko,
  L,
  act,
  askConfirm,
  setLogOf,
  setPromote
}: {
  mode: string
  setMode: (mode: string) => void
  children: React.ReactNode
  d: Data
  ko: boolean
  L: L
  act: (body: Record<string, unknown>) => Promise<void>
  askConfirm: ReturnType<typeof useConfirm>['confirm']
  setLogOf: (id: string) => void
  create: (target: { group?: Group; replica?: Replica }) => void
  setPromote: (t: Test) => void
}) {
  const tr = useNetText()
  const [full, setFull] = useState(true)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const available = d.replicas.filter((r) => r.engine === 'vmware' && r.active && r.hasCopy && !r.failover)
  const jobs = d.groups.filter((g) => g.members.some((m) => available.some((r) => r.id === m.jobId)))
  const disabled = !d.licensed
  const rows = d.tests.filter((t) => t.state !== 'removed')
  const w = useTranslations('siteRecovery.workspace')
  const source = (t: Test) => {
    const replica = d.replicas.find(r => r.id === t.jobId)
    return replica?.name && replica.name !== replica.sourceVmId ? replica.name : w('unknownSource')
  }
  const expiry = (t: Test) => (t.state === 'promoted' ? '—' : t.expiresAt ? fmtTime(t.expiresAt, ko) : L.never)
  const status = (t: Test) => (
    <Chip
      size='small'
      variant='outlined'
      color={t.state === 'ready' ? 'success' : t.state === 'failed' ? 'error' : 'info'}
      label={L.state[t.state] ?? t.state}
    />
  )
  const list = useRecoveryList(rows, {
    title: L.tests,
    icon: 'flask-line',
    id: (t) => t.id,
    rowTestId: (t) => 'dr-test-row-' + t.id,
    search: (t) => [t.vmid, t.vmName, source(t), t.node, netLabel(t.network, L)].join(' '),
    controls: (
      <Button
        size='small'
        aria-expanded={full}
        onClick={() => {
          list.reset()
          setFull((v) => !v)
        }}
      >
        {full ? tr('간단히 보기', 'Collapse') : tr('모두 보기', 'View all')}
      </Button>
    ),
    ...summarize(
      rows,
      { label: L.tests, value: rows.length, icon: 'flask-line', hint: tr('원본 VM ', 'Source VMs ') + new Set(rows.map((t) => t.jobId)).size },
      [
        ['on', L.phase.running, (t) => t.state === 'ready' && t.phase === 'running', 'play-line', 'success.main'],
        ['build', L.state.creating, (t) => t.state === 'creating', 'refresh-line', 'primary.main'],
        ['stop', L.phase.stopped, (t) => t.state === 'ready' && t.phase === 'stopped', 'pause-line', 'info.main'],
        ['failed', L.state.failed, (t) => t.state === 'failed', 'alert-line', 'error.main'],
        ['expiry', tr('자동 삭제 예정', 'Auto-delete scheduled'), (t) => !!t.expiresAt && t.state !== 'promoted', 'time-line', 'warning.main']
      ]
    ),
    columns: [
      { label: tr('번호', 'ID'), value: (t) => t.vmid ?? '—' },
      {
        label: L.colVm,
        value: (t) => t.vmName,
        view: (t) => (
          <>
            <b>{t.vmName}</b>
            {t.kind === 'drill' && tr(' · 훈련', ' · Drill')}
          </>
        )
      },
      { label: tr('노드', 'Node'), value: (t) => t.node },
      ...(full ? [{ label: L.colSrc, value: source }] : []),
      {
        label: L.colState,
        value: (t) => t.phase ?? t.state,
        view: (t) => (
          <>
            {status(t)} {t.phase && (L.phase[t.phase] ?? t.phase)}
            {t.progress != null && <LinearProgress variant='determinate' value={t.progress} />}
            {t.error && (
              <Typography variant='caption' display='block' color='error'>
                {t.error}
              </Typography>
            )}
          </>
        )
      },
      ...(full ? [{ label: L.colNet, value: (t: Test) => netLabel(t.network, L) }] : []),
      { label: L.colExpire, value: (t) => t.expiresAt ?? '', view: expiry },
      {
        label: L.colAct,
        view: (t) => (
          <Button
            size='small'
            onClick={() => {
              list.select(t)
              setLogOf(t.id)
            }}
          >
            {L.log} ›
          </Button>
        )
      }
    ]
  })
  const t = list.active
  return (
    <Box>
      <Box sx={{ ...netRow, mb: 1.5 }}>
        <Typography variant='h6' sx={{ mr: 'auto' }}>
          {w(mode === 'tests' ? 'testVMs' : mode === 'history' ? 'drillHistory' : 'drillJobs')}
        </Typography>
        {mode !== 'jobs' && <Button variant='outlined' size='small' onClick={() => setMode('jobs')}>{w('drillList')}</Button>}
        {mode !== 'history' && <Button size='small' variant='outlined' data-testid='dr-go-history' onClick={() => setMode('history')}>
          {w('drillHistory')} · {d.drills.length}
        </Button>}
        <Button
          size='small'
          variant='contained'
          disabled={disabled || !available.length}
          aria-haspopup='menu'
          aria-expanded={!!anchor}
          onClick={(e) => setAnchor(e.currentTarget)}
        >
          {tr('테스트 VM 만들기', 'Create test VM')}
        </Button>
        <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
          {jobs.map((group) => (
            <MenuItem
              key={'g-' + group.id}
              onClick={() => {
                setAnchor(null)
                create({ group })
              }}
            >
              {group.name} · {tr('작업 전체', 'Whole job')}
            </MenuItem>
          ))}
          {available.map((replica) => (
            <MenuItem
              key={'r-' + replica.id}
              onClick={() => {
                setAnchor(null)
                create({ replica })
              }}
            >
              {replica.name} · {replica.targetNode}
            </MenuItem>
          ))}
        </Menu>
      </Box>
      {children}
      {mode !== 'tests' ? <Button data-testid='dr-go-tests' fullWidth variant='outlined' sx={{ mt: 1.5, p: 2, justifyContent: 'flex-start', bgcolor: 'background.paper' }}
        endIcon={<i className='ri-arrow-right-s-line' />} onClick={() => setMode('tests')}>{w('testVMs')} · {rows.length}</Button> : <>
      {list.summary}
      <Typography sx={{ mb: 1, fontSize: 13 }} color='text.secondary'>
        {L.testsSub} {w('manualTests')}
      </Typography>
      {list.withDetail(t && (
          <Box sx={{ minWidth: 0 }}>
            <NetPanel
              title={
                <span>
                  {t.vmid} · <span>{t.vmName}</span>
                </span>
              }
              icon='computer-line'
              action={status(t)}
            >
              <Facts
                items={[
                  [L.colSrc, source(t)],
                  [tr('대상 노드', 'Target node'), t.node],
                  [L.colNet, netLabel(t.network, L)],
                  [L.colExpire, expiry(t)]
                ]}
              />
              <Box sx={{ ...netRow, p: 1.5 }}>
                {' '}
                {t.state === 'ready' && (
                  <>
                    {t.phase === 'running' ? (
                      <Button
                        size='small'
                        startIcon={<i className='ri-shut-down-line' />}
                        onClick={() => act({ action: 'powerTest', id: t.id, op: 'shutdown' })}
                        data-testid={`dr-test-off-${t.id}`}
                      >
                        {L.powerOff}
                      </Button>
                    ) : (
                      <Button
                        size='small'
                        startIcon={<i className='ri-play-line' />}
                        onClick={() => act({ action: 'powerTest', id: t.id, op: 'start' })}
                        data-testid={`dr-test-on-${t.id}`}
                      >
                        {L.powerOn}
                      </Button>
                    )}
                    <ExtendTest key={t.id} t={t} disabled={disabled} L={L} act={act} />
                  </>
                )}
                {['ready', 'failed'].includes(t.state) && (
                  <Button
                    size='small'
                    color='error'
                    onClick={async () => {
                      if (await askConfirm({ message: L.confirmDel(t.vmName, t.vmid) })) void act({ action: 'removeTest', id: t.id })
                    }}
                    data-testid={`dr-test-remove-${t.id}`}
                  >
                    {L.remove}
                  </Button>
                )}
              </Box>
              <Box sx={netHead}>
                {tr('작업 기록', 'Activity')}
                <Button sx={{ ml: 'auto' }} size='small' onClick={() => setLogOf(t.id)}>
                  {tr('기록 보기', 'View log')} ›
                </Button>
              </Box>
              {t.lastLog && (
                <Box sx={{ p: 1.5, fontSize: 13 }}>
                  {fmtTime(t.lastLog.at, ko)} · {t.lastLog.msg}
                </Box>
              )}
              {t.state === 'ready' && (
                <Box sx={{ p: 1.5 }}>
                  <Alert severity='info' sx={{ mb: 1 }}>
                    {tr('테스트 중에도 VMware 원본의 복제는 계속됩니다.', 'VMware replication continues during testing.')}
                  </Alert>
                  <Button size='small' variant='contained' disabled={disabled} onClick={() => setPromote(t)}>
                    {L.promote}
                  </Button>
                </Box>
              )}
            </NetPanel>
          </Box>
      ))}
      {!rows.length && <Alert severity='info'>{L.noTests}</Alert>}
      </>}
    </Box>
  )
}

function replicaState(r: Replica | null) {
  return !r
    ? 'error'
    : r.failover
      ? 'failed_over'
      : r.transfer
        ? 'syncing'
        : r.rpo.reason === 'error'
          ? 'error'
          : r.paused
            ? 'paused'
            : !r.hasCopy
              ? 'pending'
              : r.rpo.ok
                ? 'synced'
                : 'late'
}

function JobDialog({
  inline, points, g,
  names,
  J,
  ko,
  disabled,
  onClose,
  onEdit,
  onDelete,
  onRemoveVm,
  onAddVm,
  onChanged
}: {
  inline?: boolean
  points?: React.ReactNode
  g: Group
  names: Record<string, string>
  J: JL
  ko: boolean
  disabled: boolean
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onRemoveVm: (jobId: string, name: string) => void
  onAddVm: () => void
  onChanged: () => void
}) {
  const toast = useToast()
  const [win, setWin] = useState<'1h' | '6h' | '24h' | '7d'>('24h')
  const st = jobState(g)
  const f = jobFigures(g)
  const ids = f.rs.map((r) => r.id)
  const { data: th, isLoading: thLoading } = useSWR(ids.length ? ['dr-job-th', win, ...ids] : null, async () => {
    const all = await Promise.all(
      ids.map((id) =>
        fetcher(replicaThroughputUrl(id, win))
          .then((j) => (Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : []))
          .catch(() => [])
      )
    )
    return all
      .flat()
      .map((p: any) => ({ ts: Date.parse(p.timestamp), bps: Number(p.bytes_per_sec) || 0 }))
      .filter((p) => Number.isFinite(p.ts))
      .sort((a, b) => a.ts - b.ts)
  })
  const each = async (action: string, list: Replica[]) => {
    try {
      for (const r of list) {
        const res = await fetch(`/api/v1/moavi/replicas/${encodeURIComponent(r.id)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action })
        })
        if (!res.ok) {
          const j = await res.json().catch(() => ({}))
          throw new Error(`${r.name}: ${j?.error || res.status}`)
        }
      }
      toast.success(ko ? '요청했습니다' : 'Requested')
      onChanged()
    } catch (e: any) {
      toast.error(String(e?.message || e))
    }
  }
  const dark = useTheme().palette.mode === 'dark'
  const failedOver = st === 'failed_over'
  const paused = st === 'paused'
  const src = routeOf(g)
  const engine = f.rs[0]?.engine === 'xcpng' ? 'Citrix XenServer' : 'VMware'
  const link: LinkState =
    st === 'syncing'
      ? 'syncing'
      : st === 'error'
        ? 'error'
        : st === 'paused' || failedOver
          ? 'paused'
          : st === 'late' || st === 'pending'
            ? 'degraded'
            : 'ok'
  const caption =
    st === 'syncing'
      ? `${f.pct != null ? `${f.pct}%` : '…'}${f.bps ? ` · ${fmtRate(f.bps)}` : ''}`
      : f.last
        ? `${J.last} ${relTime(f.last, ko, J)}`
        : '—'
  const errs = f.rs.filter((r) => r.lastError && r.rpo.reason === 'error')
  const logs = f.rs
    .flatMap((r) =>
      (r.recent ?? []).map((x) => ({
        at: x.at,
        ok: x.ok,
        text: x.ok ? J.logOk(r.name, x.kind, fmtSize(x.bytes), fmtDur(x.durationSec, ko)) : J.logFail(r.name)
      }))
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 50)
  const end = (label: string, logo: string, name: string, accent: string) => (
    <Box
      sx={{
        border: 1,
        borderColor: 'divider',
        borderTop: `3px solid ${accent}`,
        borderRadius: '3px',
        px: 1.25,
        py: 1,
        minWidth: 0,
        bgcolor: 'background.paper'
      }}
    >
      <Typography variant='caption' sx={{ color: accent, fontWeight: 600, display: 'block' }}>
        {label}
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
        <ProductLogo product={logo} size={16} color={accent} dark={dark} />
        <Typography variant='body2' sx={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
          {name}
        </Typography>
      </Box>
    </Box>
  )
  const tr = useNetText()
  const transfers = f.rs.flatMap((r) => (r.transfer ? [r.transfer] : []))
  const done = transfers.length && transfers.every((t) => t.doneBytes != null) ? transfers.reduce((sum, t) => sum + t.doneBytes!, 0) : null
  const left =
    transfers.length && transfers.every((t) => t.remainingBytes != null) ? transfers.reduce((sum, t) => sum + t.remainingBytes!, 0) : null
  const stores = [...new Set(f.rs.map((r) => r.targetStorage).filter(Boolean))].join(', ')
  const w = useTranslations('siteRecovery.workspace')
  const content = <>
        {!inline && <NetMetrics
          items={[
            { label: tr('구성원 VM', 'Member VMs'), value: g.members.length, hint: nodesOf(f.rs), icon: 'computer-line' },
            {
              label: J.rpoActual,
              value: fmtDur(f.actual, ko),
              hint: J.rpoTarget + ' ' + fmtDur(f.target, ko),
              color: rpoTone(f.ratio),
              icon: 'time-line'
            },
            { label: J.sched, value: jobSchedule(g), hint: J.last + ' ' + fmtTime(f.last, ko), icon: 'calendar-line' },
            ...(done != null
              ? [
                  {
                    label: tr('복사 완료', 'Copied'),
                    value: fmtSize(done),
                    hint: left != null ? tr('남음 ', 'Left ') + fmtSize(left) : undefined,
                    icon: 'database-line'
                  }
                ]
              : []),
            { label: J.thr, value: fmtRate(f.bps), hint: f.pct != null ? f.pct + '%' : undefined, icon: 'pulse-line' },
            { label: tr('최근 기록 복제량', 'Recent bytes'), value: fmtSize(recentBytes(f.rs)), icon: 'bar-chart-line' }
          ]}
        />}
        {errs.length > 0 && (
          <Alert severity='error' sx={{ mb: 2 }} icon={<i className='ri-error-warning-line' />}>
            {errs.map(r => <details key={r.id}>
              <summary>{r.name} · {/disk path|path .*disk|\.vmdk|\/dev\//i.test(r.lastError || '') ? w('diskError') : J.st.error} · {w('details')}</summary>
              {r.lastError}
            </details>)}
          </Alert>
        )}

        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1.5 }}>
          <Box sx={split}>
            <NetPanel title={g.name} action={<Chip size='small' color={JOB_CHIP[st]} label={J.st[st]} />} icon='server-line'>
              <Box
                sx={{
                  display: 'grid',
                  alignItems: 'center',
                  gap: 1,
                  p: 2,
                  gridTemplateColumns: 'minmax(0,1fr) minmax(70px,0.8fr) minmax(0,1fr)'
                }}
              >
                {end(J.source, engine, names[src.src] || engine, 'var(--mui-palette-primary-main)')}
                <Box data-testid='dr-job-flow' data-state={link} sx={{ textAlign: 'center' }}>
                  <Typography variant='caption'>{caption}</Typography>
                  <FlowLine state={link} height={24} compact />
                </Box>
                {end(J.target, 'proxmox', names[src.tgt] || nodesOf(f.rs) || 'Proxmox', 'var(--mui-palette-warning-main)')}
              </Box>
            </NetPanel>
            <NetPanel title={tr('복제 정책', 'Replication policy')} icon='time-line'>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1, p: 1.5, fontSize: 13 }}>
                {[
                  [J.sched, jobSchedule(g)],
                  [J.rpoTarget, fmtDur(f.target, ko)],
                  [J.rpoActual, fmtDur(f.actual, ko)],
                  [J.last, fmtTime(f.last, ko)],
                  [J.next, !paused ? fmtTime(f.next, ko) : '—'],
                  [tr('저장소', 'Storage'), stores || '—']
                ].map(([label, val]) => (
                  <Box key={label} sx={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0,1fr)', gap: 2 }}>
                    <span>{label}</span>
                    <Box component='b' sx={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{val}</Box>
                  </Box>
                ))}
              </Box>
              <Box sx={{ ...netRow, p: 1, borderTop: netBorder }}>
                {failedOver ? <span>{w('pausedSync')}</span> : <Button
                  variant='contained'
                  size='small'
                  startIcon={<i className='ri-refresh-line' />}
                  disabled={disabled || failedOver || !f.rs.length}
                  data-testid='dr-job-sync'
                  onClick={() =>
                    void each(
                      'syncNow',
                      f.rs.filter((r) => r.active)
                    )
                  }
                >
                  {J.syncNow}
                </Button>}
                {paused ? (
                  <Button
                    variant='outlined'
                    size='small'
                    startIcon={<i className='ri-play-circle-line' />}
                    disabled={disabled}
                    data-testid='dr-job-resume'
                    onClick={() =>
                      void each(
                        'resume',
                        f.rs.filter((r) => r.paused)
                      )
                    }
                  >
                    {J.resume}
                  </Button>
                ) : (
                  <Button
                    variant='outlined'
                    size='small'
                    startIcon={<i className='ri-pause-line' />}
                    disabled={disabled || failedOver || !f.rs.length}
                    data-testid='dr-job-pause'
                    onClick={() =>
                      void each(
                        'pause',
                        f.rs.filter((r) => r.active && !r.paused)
                      )
                    }
                  >
                    {J.pause}
                  </Button>
                )}
                <Tooltip title={J.edit} arrow>
                  <span>
                    <IconButton size='small' aria-label={J.edit} disabled={disabled} onClick={onEdit} data-testid='dr-group-edit'>
                      <i className='ri-edit-line' />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title={J.del} arrow>
                  <IconButton size='small' color='error' aria-label={J.del} onClick={onDelete} data-testid='dr-group-del'>
                    <i className='ri-delete-bin-line' />
                  </IconButton>
                </Tooltip>
              </Box>
            </NetPanel>
          </Box>
          <NetPanel
            title={J.perVm + ' · ' + g.members.length}
            icon='computer-line'
            action={
              !disabled && (
                <Button size='small' variant='outlined' onClick={onAddVm} data-testid={'dr-member-add-' + g.id}>
                  {J.addVm}
                </Button>
              )
            }
          >
            <Table size='small' data-testid={'dr-job-vms-' + g.id}>
              <TableHead>
                <TableRow>
                  {[
                    'VM',
                    tr('대상 번호', 'VM ID'),
                    tr('상태', 'Status'),
                    tr('진행 · 복사량 · 속도 · 남은 시간', 'Progress · size · speed · ETA'),
                    tr('동작', 'Action')
                  ].map((label) => (
                    <TableCell key={label}>{label}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {g.members.map(({ jobId, replica: r }, i) => {
                  const state = replicaState(r)
                  return (
                    <TableRow key={jobId} data-testid={'dr-member-' + jobId}>
                      <TableCell>
                        {i + 1}. {r?.name || w('unknownSource')}
                      </TableCell>
                      <TableCell>{r?.targetVmid ?? '—'}</TableCell>
                      <TableCell>
                        <Chip size='small' variant='outlined' label={J.st[state]} color={JOB_CHIP[state]} title={r?.lastError ?? undefined} />
                      </TableCell>
                      <TableCell>{r && <ReplicaTransfer r={r} ko={ko} compact />}</TableCell>
                      <TableCell>
                        {!disabled && (
                          <IconButton
                            color='error'
                            size='small'
                            aria-label={J.removeVm}
                            data-testid={'dr-member-remove-' + jobId}
                            onClick={() => onRemoveVm(jobId, r?.name || w('unknownSource'))}
                          >
                            <i className='ri-close-line' />
                          </IconButton>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </NetPanel>
          {points}
          <details><summary>{w('details')} · {w('logs')}</summary>
          <Box sx={{ ...split, alignItems: 'start' }}>
            <NetPanel
              title={J.bw}
              icon='pulse-line'
              action={
                <ToggleButtonGroup
                  size='small'
                  exclusive
                  value={win}
                  onChange={(_, v) => v && setWin(v)}
                  sx={{ '& .MuiToggleButton-root': { py: 0.1, px: 1, fontSize: '0.7rem', textTransform: 'none' } }}
                >
                  {(['1h', '6h', '24h', '7d'] as const).map((w) => (
                    <ToggleButton key={w} value={w}>
                      {J.win[w]}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              }
            >
              <Box sx={{ p: 1 }}>
                {' '}
                {thLoading && !th ? (
                  <LinearProgress sx={{ mb: 1 }} />
                ) : th && th.length >= 2 ? (
                  <Box sx={{ width: '100%', height: 200 }} data-testid='dr-job-bw'>
                    <ChartContainer>
                      <AreaChart accessibilityLayer data={th} margin={{ top: 16, right: 40, left: 6, bottom: 10 }}>
                        <defs>
                          <linearGradient id='drJobBw' x1='0' y1='0' x2='0' y2='1'>
                            <stop offset='0%' stopColor='var(--mui-palette-primary-main)' stopOpacity={dark ? 0.52 : 0.36} />
                            <stop offset='100%' stopColor='var(--mui-palette-primary-main)' stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray='3 3' vertical={false} stroke='rgba(128,128,128,0.2)' />
                        <XAxis
                          dataKey='ts'
                          type='number'
                          scale='time'
                          domain={['dataMin', 'dataMax']}
                          minTickGap={36}
                          tick={{ fontSize: 13 }}
                          tickFormatter={(v) =>
                            new Date(Number(v)).toLocaleString(
                              ko ? 'ko-KR' : 'en-US',
                              win === '7d' ? { month: 'numeric', day: 'numeric' } : { hour: '2-digit', minute: '2-digit', hour12: false }
                            )
                          }
                        />
                        <YAxis domain={[0, 'dataMax']} width={86} tick={{ fontSize: 13 }} tickFormatter={(v) => fmtRate(Number(v))} />
                        <RTooltip
                          formatter={(v: any) => [fmtRate(Number(v)), J.thr]}
                          labelFormatter={(v) => new Date(Number(v)).toLocaleString(ko ? 'ko-KR' : 'en-US')}
                        />
                        <Area
                          type='monotone'
                          dataKey='bps'
                          stroke='var(--mui-palette-primary-main)'
                          strokeWidth={1.5}
                          fill='url(#drJobBw)'
                          dot={false}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ChartContainer>
                  </Box>
                ) : (
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {J.bwEmpty}
                  </Typography>
                )}
              </Box>
            </NetPanel>
            <NetPanel title={J.logs} icon='history-line'>
              <Box sx={{ p: 1 }}>
                {' '}
                {logs.length ? (
                  <Box
                    data-testid='dr-job-logs'
                    sx={{
                      overflowWrap: 'anywhere',
                      border: 1,
                      borderColor: 'divider',
                      borderRadius: '3px',
                      px: 1.25,
                      py: 0.5
                    }}
                  >
                    {logs.map((l, i) => (
                      <Box
                        key={i}
                        sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, py: 0.6, borderTop: i ? 1 : 0, borderColor: 'divider' }}
                      >
                        <i
                          className={l.ok ? 'ri-checkbox-circle-line' : 'ri-close-circle-line'}
                          style={{
                            fontSize: 15,
                            color: l.ok ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-error-main)',
                            marginTop: 1
                          }}
                          aria-hidden='true'
                        />
                        <Typography
                          variant='caption'
                          sx={{
                            flex: 1,
                            minWidth: 0,
                            fontSize: '0.75rem',
                            color: l.ok ? 'text.primary' : 'error.main',
                            wordBreak: 'break-word'
                          }}
                        >
                          {l.text}
                        </Typography>
                        <Typography variant='caption' sx={{ color: 'text.secondary', flexShrink: 0 }} title={new Date(l.at).toLocaleString()}>
                          {fmtTime(l.at, ko)}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                ) : (
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>
                    {J.noLogs}
                  </Typography>
                )}
              </Box>
            </NetPanel>
          </Box>
          </details>
        </Box>
  </>
  return inline ? <Box data-testid='dr-job-dialog'>{content}</Box> : (
    <Dialog open onClose={onClose} fullWidth maxWidth='lg' data-testid='dr-job-dialog' sx={sheet(true)}>
      <AppDialogTitle icon={<i className='ri-stack-line' />} onClose={onClose}>{g.name} · {J.replication}</AppDialogTitle>
      <DialogContent sx={{ bgcolor: 'background.default' }}>{content}</DialogContent>
    </Dialog>
  )
}

export type DrView = 'dashboard' | 'jobs' | 'points' | 'plans' | 'emergency' | 'simulation' | 'all'


function DrillJobs({ d, ko, L, setReport, edit, act, askConfirm, showHistory, history }: {
  showHistory: () => void
  d: Data; ko: boolean; L: L; setReport: (id: string) => void; edit: (group: Group | null) => void
  act: (body: Record<string,unknown>) => Promise<void>
  askConfirm: ReturnType<typeof useConfirm>['confirm']; history: DrillRec[]
}) {
  const tr = useNetText()
  const w = useTranslations('siteRecovery.workspace')
  const disabled = !d.licensed
  const rows = d.groups.map(g => {
    const sch = g.drill?.enabled ? parseDrillSchedule(g.drill.schedule) : null
    const running = d.drills.find(x => x.groupId === g.id && x.state === 'running')
    return { g, sch, running, state: running ? 'running' : g.lastDrill?.state ?? 'none' }
  })
  const scheduled = rows.filter(x => x.sch).length
  const total = rows.length
  const list = useRecoveryList(rows, {
    title: L.drGroupsT, icon: 'flask-line', id: r => r.g.id, rowTestId: r => `dr-drill-group-${r.g.id}`,
    search: ({ g }) => [g.name,...g.members.map(m => m.replica?.name)].join(' '),
    filters: [
      ['scheduled',L.scheduled,x => !!x.sch], ['manual',L.manual,x => !x.sch],
      ['running',L.running,x => !!x.running], ['passed',L.passed,x => x.state === 'passed'], ['failed',L.failed,x => x.state === 'failed']
    ],
    metrics: [
      { label: tr('복제 작업','Replication jobs'), value: total, filter: '', icon: 'shield-line',
        hint: 'VMware → Proxmox · VM ' + rows.reduce((n,x) => n+x.g.members.length,0) },
      { label: tr('예약 훈련','Scheduled drills'), value: scheduled, filter: 'scheduled', total, icon: 'calendar-line',
        hint: tr('수동 전용 ','Manual only ') + (total-scheduled) },
      { label: tr('훈련 진행 중','Drills running'), value: rows.filter(x => x.running).length, total, filter: 'running', icon: 'play-line' },
      { label: tr('최근 훈련 통과','Last drill passed'), value: rows.filter(x => x.state === 'passed').length, total, filter: 'passed', icon: 'check-line', color: 'success.main' },
      { label: tr('훈련 실패','Failed drills'), value: rows.filter(x => x.state === 'failed').length, total, filter: 'failed', icon: 'alert-line', color: 'error.main' },
      { label: L.drills, value: history.length, icon: 'file-list-line', hint: L.manual + ' ' + history.filter(r => r.trigger !== 'schedule').length,
        onClick: showHistory }
    ],
    columns: [
      { label: L.colGroup, value: x => x.g.name, view: x => <b>{x.g.name}</b> },
      { label: L.colVms, value: x => x.g.members.length, view: x => x.g.members.length || L.emptyGroup },
      { label: L.colDrillSched, value: x => x.sch ? describeDrillSchedule(x.sch,ko) : L.noSched },
      { label: L.colNext, value: x => x.g.nextDrillAt || '', view: ({ g, sch }) => sch && g.nextDrillAt ? fmtTime(g.nextDrillAt,ko) : '—' },
      { label: L.colLastRes, value: x => x.state, view: ({ g, running }) =>
                        running ? <Chip size='small' color='info' label={L.running} />
                          : g.lastDrill ? <Chip size='small' variant='outlined' color={g.lastDrill.state === 'passed' ? 'success' : 'error'} label={`${g.lastDrill.state === 'passed' ? L.passed : L.failed} · ${fmtTime(g.lastDrill.at, ko)}`} onClick={() => setReport(g.lastDrill!.id)} />
                          : '—'
      },
      { label: L.colAct, view: x => <Button size='small' onClick={() => list.toggle(x)}>{w('drillDetail')}</Button> }
    ]
  })
  return <Box data-testid='dr-drill-groups'>
    {list.summary}
    <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>{L.drGroupsSub}</Typography>
    {!total ? (
            <Alert severity='info' action={<Button size='small' disabled={disabled} onClick={() => edit(null)} data-testid='dr-drill-make-group'>{L.makeGroup}</Button>}>{L.noGroupsDrill}</Alert>
    ) : list.withDetail(list.active && (({g,running,sch}) => <Box sx={{ display: 'grid', gap: 1 }}>
      <b>{g.name} · {g.members.map(m => vmLabel(m.replica, L.goneVm)).join(', ') || L.emptyGroup}</b>
      <span>{L.drillNet} · {netLabel(g.drill.network, L)}</span>
                        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                          {running
                            ? <Button size='small' color='inherit' onClick={() => void act({ action: 'cancelDrill', id: running.id })}>{L.stopDrill}</Button>
                            : <Button size='small' variant='outlined' disabled={disabled || g.members.length === 0} onClick={async () => { if (await askConfirm({ title: L.drillTitle, message: <Box component='span' sx={{ whiteSpace: 'pre-line' }}>{L.drillConfirm(g.name, g.members.length)}{'\n'}{L.drillNet} · {netLabel(g.drill.network, L)}</Box>, confirmLabel: L.drillNow, color: 'primary' })) void act({ action: 'drill', groupId: g.id }) }} data-testid={`dr-drill-now-${g.id}`}>{L.drillNow}</Button>}
                          <Button size='small' disabled={disabled} startIcon={<i className='ri-calendar-schedule-line' />} onClick={() => edit(g)} data-testid={`dr-drill-sched-${g.id}`}>{L.setSched}</Button>
                          {sch && <Button size='small' color='inherit' disabled={disabled} onClick={() => void act({ action: 'saveGroup', id: g.id, name: g.name, members: g.members.map(m => ({ jobId: m.jobId, delaySec: m.delaySec, identity: m.identity })), testNetwork: g.testNetwork, testKeepHours: g.testKeepHours, copyStorage: g.copyStorage, drill: { ...g.drill, enabled: false } })} data-testid={`dr-drill-off-${g.id}`}>{L.setSchedOff}</Button>}
                        </Box>
    </Box>)(list.active))}
  </Box>
}

/** 사이트 복구의 'VMware → Proxmox DR' 묶음 — 기존 보호(대시보드 · 복제 · 스냅샷)처럼 탭마다 한 화면 */
export default function MoaviDrTab({ view = 'all', newJobSignal = 0, newPlanSignal = 0 }: { view?: DrView; newJobSignal?: number; newPlanSignal?: number }) {
  const w = useTranslations('siteRecovery.workspace')
  const dashboardStyle = useDashboardStyle()
  const show = (v: Exclude<DrView, 'all'>) => view === 'all' || view === v
  const J: JL = useLocale() !== 'en' ? JT.ko : JT.en
  // 지우기·훈련 시작 확인 — 브라우저 확인 창 대신 제품 확인 창 (대상 이름을 보여 줌)
  const { confirm: askConfirm, confirmDialog } = useConfirm()
  const [mode, setMode] = useState('jobs')
  const [historyDays, setHistoryDays] = useState('0')
  const [fullHistory, setFullHistory] = useState(false)

  const [jobOpen, setJobOpen] = useState<string | null>(null)
  // 보호 그룹의 구성도·목록과 펼친 행
  const [cardsView, setCardsView] = useState<DrCardsView>('list')
  const [cardSel, setCardSel] = useState<string | null>(null)
  const [cardTab, setCardTab] = useState<'run' | 'detail'>('run')
  const ko = useLocale() !== 'en'
  const L: L = ko ? TXT.ko : (TXT.en as unknown as L)
  const toast = useToast()
  // 복사 중인 VM 이 있으면 5초마다 (진행률·속도), 아니면 15초
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [updatedAt, setUpdatedAt] = useState<Date>()
  const { data, error, isLoading, mutate, isValidating } = useSWR<{ data: Data }>(`${API}?lang=${ko ? 'ko' : 'en'}`, fetcher, {
    refreshInterval: current => autoRefresh ? (current?.data?.replicas?.some(r => r.transfer) ? 5000 : 15_000) : 0,
    onSuccess: () => setUpdatedAt(new Date())
  })
  const [testTarget, setTestTarget] = useState<{ replica?: Replica; group?: Group } | null>(null)
  const [groupEdit, setGroupEdit] = useState<{ open: boolean; group: Group | null; preset?: string[]; startStep?: number }>({ open: false, group: null })
  const [failoverGroup, setFailoverGroup] = useState<Group | null>(null)
  const [failoverOnly, setFailoverOnly] = useState<string | null>(null)
  const [reprotectGroup, setReprotectGroup] = useState<Group | null>(null)
  // 위쪽 '+ 복제 작업 생성' (사이트 복구 머리의 버튼) — 누를 때마다 숫자가 늘어 새 작업 창을 엶
  //  이 화면이 다시 그려질 때(다른 묶음에 갔다 오면) 이미 지난 숫자로는 열지 않음: 그려진 뒤에 늘어난 것만
  const seenNewJob = useRef(newJobSignal)
  useEffect(() => {
    if (newJobSignal === seenNewJob.current) return
    seenNewJob.current = newJobSignal
    setGroupEdit({ open: true, group: null })
  }, [newJobSignal])
  // 위쪽 '+ 복구 계획 생성' — 복구 계획은 복제 작업 안에 있으므로 작업을 고르면 그 작업의 'VM · 순서' 단계부터 (Proxmox 쪽 버튼과 같은 자리)
  const [planPick, setPlanPick] = useState(false)
  const seenNewPlan = useRef(newPlanSignal)
  useEffect(() => {
    if (newPlanSignal === seenNewPlan.current) return
    seenNewPlan.current = newPlanSignal
    setPlanPick(true)
  }, [newPlanSignal])
  const [promote, setPromote] = useState<Test | null>(null)
  const [report, setReport] = useState<string | null>(null)
  const [logOf, setLogOf] = useState<string | null>(null)
  const [delGroup, setDelGroup] = useState<Group | null>(null)
  const [removeMember, setRemoveMember] = useState<{ group: Group; jobId: string; name: string } | null>(null)
  const [alsoEnd, setAlsoEnd] = useState(false)
  const [joinMenu, setJoinMenu] = useState<{ el: HTMLElement; jobId: string } | null>(null)
  const [endTarget, setEndTarget] = useState<{ id: string; name: string } | null>(null)
  const [endRemove, setEndRemove] = useState(false)
  const endReplica = async (id: string, removeTarget: boolean) => {
    try {
      const r = await fetch(`/api/v1/moavi/replicas/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'end', removeTarget }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || String(r.status))
      toast.success(L.done); void mutate()
    } catch (e: any) { toast.error(String(e?.message || e)) }
  }
  const d = data?.data
  const taken = useMemo(() => new Set((d?.replicas ?? []).filter(r => r.active).map(r => `${r.sourceConnectionId}/${r.sourceVmId}`)), [d])
  const grouped = useMemo(() => new Set((d?.groups ?? []).flatMap(g => g.members.map(m => m.jobId))), [d])
  const ungrouped = (d?.replicas ?? []).filter(r => !grouped.has(r.id) && r.active)


  if (isLoading) return <Box sx={{ p: 3 }}><CircularProgress size={24} /></Box>
  const refreshLabel = w('refresh')
  const refresh = <IconButton size='small' disabled={isValidating} title={refreshLabel} aria-label={refreshLabel} onClick={() => void mutate()}>
    <i className='ri-refresh-line' />
  </IconButton>
  if (error || !d) return <Alert severity='error' action={refresh}>{ko ? '사이트 복구 정보를 불러오지 못했습니다. 잠시 후 새로고침하세요.' : 'Could not load site recovery data. Refresh the page shortly.'} {error?.message}</Alert>
  const act = async (body: Record<string, unknown>) => {
    try { await post(body); toast.success(L.done); void mutate() } catch (e: any) { toast.error(String(e?.message || e)) }
  }
  const k = d.kpis
  const dash = d.dashboard && d.dashboard.sites.length > 0 ? d.dashboard : null
  const siteName: Record<string, string> = Object.fromEntries((d.dashboard?.sites ?? []).map((x: any) => [x.cluster_id, x.name]))
  const openJob = jobOpen ? d.groups.find(g => g.id === jobOpen) ?? null : null
  const disabled = !d.licensed
  const mapModels = dash ? vmwareMapModels({
    groups: d.groups, replicas: d.replicas, sites: dash.sites, map: dash.map, ko, ungroupedName: L.ungrouped,
    // 구성도의 그룹을 누르면 작업 창 (지금 동기화 · 재개 · 일시 중지 · 편집) — 멈추거나 오류 난 복제를 여기서 바로 다시 돌림
    onOpenGroup: id => { if (d.groups.some(x => x.id === id)) setJobOpen(id) },
  }) : []

  const drillHistory = mode !== 'history' ? [...d.drills].sort((a,b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)).slice(0,3) : d.drills.filter(r => historyDays === '0' || Date.parse(r.startedAt) >= Date.now() - Number(historyDays) * 86400000)
  const compact = view === 'simulation' || view === 'all'
  // 보호 그룹 카드 오른쪽 — 고른 그룹 VM 들의 최근 복제 실행 (스냅샷 · 대역폭). 묶이지 않은 VM 카드는 그 VM 들
  const entries = cardEntries(mapModels)
  const cardReplicas = (gid: string | undefined): Replica[] => {
    if (!gid) return []
    const g = d.groups.find(x => x.id === gid)
    if (g) return g.members.map(m => m.replica).filter((r): r is Replica => !!r)
    return gid === '_ungrouped' ? ungrouped : []
  }
  const historyFor = (cardEntryNow: DrCardEntry) => {
    const cardRuns = cardReplicas(cardEntryNow?.group.id).flatMap(r => (r.recent ?? []).map(x => ({ ...x, vm: r.name })))
      .filter(x => Number.isFinite(Date.parse(x.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    const cardSnaps: DrCardSnap[] = cardRuns.map(x => ({
      at: x.at, ok: x.ok,
      text: `${x.vm} · ${x.kind === 'reprotect' ? (x.ok ? (ko ? 'VMware 기준으로 다시 보호' : 'Protected again from VMware') : (ko ? '다시 보호 실패' : 'Protect again failed')) : x.kind === 'failover' ? (x.ok ? (ko ? 'DR 에서 켬' : 'Failed over to DR') : (ko ? '장애 전환 실패' : 'Failover failed')) : x.ok ? (ko ? `${x.kind === 'full' ? '전체' : '증분'} 복제 완료` : `${x.kind === 'full' ? 'Full' : 'Incremental'} copy done`) : (ko ? '복제 실패' : 'Copy failed')}${x.ok && x.bytes ? ` · ${srBytes(x.bytes)}` : ''}`,
    }))
    // 선택한 그룹의 최근 24시간 실행 기록에서 구간과 마지막 속도를 표시
    const cardBw: DrCardBw[] = cardRuns.filter(x => x.ok && x.bps != null && Date.now() - Date.parse(x.at) < 86_400_000).map(x => ({ at: x.at, bps: Number(x.bps) || 0 }))
    return { snapshots: cardSnaps, bandwidth: cardBw }
  }
  const cardActions = (e: DrCardEntry) => {
    const g = d.groups.find(x => x.id === e.group.id) ?? null
    const rs = cardReplicas(e.group.id)
    const copy = rs.some(r => r.hasCopy)
    const failed = e.failedOver
    const off = (why: string) => ({ desc: why })
    const noGroup = ko ? '보호 그룹에 넣은 VM 만 할 수 있습니다' : 'Only for VMs in a protection group'
    const test = disabled ? off(L.needLicense) : !copy ? off(ko ? '아직 DR 쪽 복사본이 없습니다' : 'No copy at DR yet')
      : { onClick: () => setTestTarget(g ? { group: g } : { replica: rs.find(r => r.hasCopy) }), desc: ko ? '복제본으로 테스트 VM 만들기' : 'Create a test VM from the replica' }
    // 장애 전환한 VM 이 있으면 계획 전환 자리에 그 짝 — VMware 기준으로 다시 보호
    const back = rs.some(canReprotect)
    const planned = disabled ? off(L.needLicense) : !g ? off(noGroup)
      : back ? { onClick: () => setReprotectGroup(g), desc: ko ? 'DR 변경을 버리고 VMware 에서 다시 복제' : 'Discard DR changes and copy from VMware again' }
      : failed ? off(ko ? '이미 DR 에서 운영 중입니다' : 'Already running at DR')
      : !copy ? off(ko ? '아직 DR 쪽 복사본이 없습니다' : 'No copy at DR yet')
      : { onClick: () => { setFailoverOnly(null); setFailoverGroup(g) }, desc: ko ? 'Proxmox에서 운영 시작 · VMware 원본은 자동으로 꺼지지 않음' : 'Start production on Proxmox. VMware stays on if running.' }
    const live = rs.filter(r => r.active)
    const sync = disabled ? off(L.needLicense) : failed ? off(ko ? '장애 전환된 동안은 복제하지 않습니다' : 'No replication while failed over')
      : !live.length ? off(ko ? '복제 중인 VM 이 없습니다' : 'No active replication')
      : {
          onClick: () => void (async () => {
            try {
              for (const r of live) {
                const res = await fetch(`/api/v1/moavi/replicas/${encodeURIComponent(r.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'syncNow' }) })
                if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(`${r.name}: ${j?.error || res.status}`) }
              }
              toast.success(ko ? '요청했습니다' : 'Requested'); void mutate()
            } catch (err: any) { toast.error(String(err?.message || err)) }
          })(),
          desc: ko ? '지금 바로 바뀐 부분 보내기' : 'Send the changes right away',
        }

    return { test, planned, sync, ...(back && !disabled && g && { plannedTitle: ko ? '다시 보호 (VMware 기준)' : 'Protect again (from VMware)' }) }
  }

  const replicaRow = (r: Replica | null, jobId: string, indent = false) => (
    <TableRow key={jobId}>
      <TableCell sx={{ pl: indent ? 4 : 2 }}>{r?.name && r.name !== r.sourceVmId ? r.name : w('unknownSource')}</TableCell>
      <TableCell>{r ? `${r.engine === 'xcpng' ? 'Citrix XenServer' : 'VMware'} → ${r.targetNode}` : '—'}</TableCell>
      <TableCell>{r?.scheduleText ?? '—'}</TableCell>
      <TableCell><RpoChip r={r} L={L} />{r && <Box sx={{ mt: 0.5 }}><ReplicaTransfer r={r} ko={ko} compact /></Box>}</TableCell>
      <TableCell>
        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
          {r?.hasCopy && <Button size='small' disabled={disabled} onClick={() => setTestTarget({ replica: r })}>{L.testVm}</Button>}
          {r?.engine === 'vmware' && !disabled && <Button size='small' startIcon={<i className='ri-folder-add-line' />} onClick={e => setJoinMenu({ el: e.currentTarget, jobId: r.id })} data-testid={`dr-join-${r.id}`}>{L.joinJob}</Button>}
          {r && <Button size='small' color='inherit' startIcon={<i className='ri-shield-cross-line' />} onClick={() => setEndTarget({ id: r.id, name: r.name })} data-testid={`dr-end-${r.id}`}>{L.endProtect}</Button>}
        </Box>
      </TableCell>
    </TableRow>
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: view === 'dashboard' ? '10px' : 1.5, minWidth: 0, overflowWrap: 'anywhere', '& .MuiButton-root, & .MuiChip-root, & .MuiAlert-root': { borderRadius: '3px' }, '& .MuiTableCell-root': { whiteSpace: 'normal' } }}>
      <Box sx={{ ...netRow, justifyContent: 'flex-end', fontSize: 12, color: 'text.secondary',
        ...(show('dashboard') && { ...dashboardStyle, fontSize: 13, color: 'var(--dash-sub)',
          '& .MuiButton-root': { height: 32, fontSize: 14, borderRadius: '5px' } }) }}>
        {updatedAt && <span>{ko?'목록 갱신':'List updated'} {updatedAt.toLocaleTimeString(ko?'ko-KR':'en-GB',{hour12:false})}</span>}
        <Button size='small' variant='outlined' aria-pressed={autoRefresh} onClick={()=>setAutoRefresh(v=>!v)}>
          {ko?'자동 새로 고침':'Auto refresh'} · {autoRefresh?L.sec(d.replicas.some(r=>r.transfer)?5:15):(ko?'멈춤':'Paused')}
        </Button>
        {refresh}
      </Box>
      {!d.licensed && <Alert severity='info'>{L.needLicense}</Alert>}
      {/* 보호 그룹과 전체 현황 아래에 DR 훈련 정보를 표시한다. */}
      {show('dashboard') && !dash && d.replicas.length > 0 && <Alert severity='info'>{ko ? '현황에 표시할 사이트 정보가 없습니다. 복제 작업에서 VM별 상태를 확인하세요.' : 'No site details available. Check individual VM status in Replication jobs.'}</Alert>}
      {show('dashboard') && dash && (
        <>
          {/* 보호 그룹 카드 — 요약 줄 · 그룹마다 원본(왼쪽)/DR(오른쪽) · DR 세부 정보(테스트 전환 · 계획 전환 · 지금 동기화). 쌍이 없으면 예전 토폴로지 */}
          {mapModels.length ? (
            <ProtectionBoard entries={entries} dash={dash} groups={d.groups} replicas={cardReplicas}
              ko={ko} view={cardsView} onView={setCardsView} selected={cardSel} onSelect={setCardSel} panelTab={cardTab} onPanelTab={setCardTab}
              actions={cardActions} historyFor={historyFor} onRunbook={e => { if (d.groups.some(x => x.id === e.group.id)) setJobOpen(e.group.id) }} />
          ) : (
            <><MoaviDrTopology sites={dash.sites} connectivity={dash.connectivity} latencyMs={0} jobs={dash.jobs}
              connections={dash.sites.map(x => ({ id: x.cluster_id, name: x.name }))} kpis={dash.kpis} /><DashboardCharts dash={dash} /></>
          )}
          <Box component='details' sx={{ ...dashboardStyle, ...cardStyle, '& > summary': { minHeight: 48 } }}><summary>{L.drillCard} · {k.lastDrill ? fmtTime(k.lastDrill.at, ko) : L.none}</summary>
          <NetPanel title={L.drillCard} icon='flask-line' sx={{ ...dashboardStyle, ...cardStyle,
            '& > div:first-of-type': { ...headingStyle, bgcolor: 'background.paper' },
            '& .MuiTypography-caption': { fontSize: 13, color: 'var(--dash-sub)' },
            '& .MuiCardContent-root': { p: '12px' },
          }}>
            <Box sx={{ ...netRow, p: 1.5, '& .MuiCard-root': { borderRadius: '3px' } }}>
              <Kpi label={L.lastDrill} value={k.lastDrill ? (k.lastDrill.state === 'passed' ? L.passed : L.failed) : L.none}
                sub={k.lastDrill ? `${fmtTime(k.lastDrill.at, ko)} · ${L.vmsChecked(k.lastDrill.vms, k.lastDrill.passed)}` : undefined}
                tone={k.lastDrill ? (k.lastDrill.state === 'passed' ? 'ok' : 'error') : undefined} />
              <Kpi label={L.nextDrill} value={k.nextDrillAt ? fmtTime(k.nextDrillAt, ko) : L.none} />
              <Kpi label={L.testsLive} value={k.testsRunning} sub={k.nextExpiry ? `${L.nextExpiry} ${fmtTime(k.nextExpiry, ko)}` : undefined} />
            </Box>
          </NetPanel>
          </Box>
        </>
      )}

      {(show('dashboard') || show('jobs')) && d.replicas.length === 0 && (
        <Alert severity='info' action={show('jobs') && !disabled && <Button size='small' onClick={() => setGroupEdit({ open: true, group: null })} data-testid='dr-empty-new-job'>{L.newGroup}</Button>}><Typography variant='subtitle2'>{L.noReplicas}</Typography>{L.noReplicasHint}</Alert>
      )}

      {show('jobs') && <JobList d={d} free={ungrouped} ko={ko} names={siteName} J={J} L={L}
        open={setJobOpen} edit={(group,startStep)=>setGroupEdit({open:true,group,startStep})} renderVm={replicaRow}
        test={replica=>setTestTarget({replica})} reprotect={setReprotectGroup}
        renderJob={(g,close,points) => <JobDialog key={g.id} g={g} inline points={points} names={siteName} J={J} ko={ko} disabled={disabled}
          onClose={close} onChanged={() => void mutate()} onEdit={() => setGroupEdit({open:true,group:g})}
          onAddVm={() => setGroupEdit({open:true,group:g,startStep:0})} onDelete={() => setDelGroup(g)}
          onRemoveVm={(jobId,name) => setRemoveMember({group:g,jobId,name})} />} />}

      {show('points') && <PointsBoard d={d} ko={ko} L={L} open={setJobOpen} test={replica=>setTestTarget({replica})} reprotect={setReprotectGroup}/>}

      {(show('plans') || show('emergency')) && (
      <Alert severity='warning' sx={{ mb: 1.5 }}>
        {w('warning')}
      </Alert>
      )}
      {show('plans') && <PlanBoard d={d} ko={ko} L={L} open={setJobOpen} edit={(group,startStep)=>setGroupEdit({open:true,group,startStep})}
        recover={g=>{setFailoverOnly(null);setFailoverGroup(g)}} reprotect={setReprotectGroup}
        test={group=>setTestTarget({group})} report={setReport}/>}

      {show('emergency') && <EmergencyBoard d={d} ko={ko} L={L} J={J} open={setJobOpen} reprotect={setReprotectGroup}
        recover={(group,jobId)=>{setFailoverOnly(jobId);setFailoverGroup(group)}}/>}

      {compact && <TestsBoard mode={mode} setMode={setMode} create={setTestTarget} d={d} ko={ko} L={L} act={act} askConfirm={askConfirm} setLogOf={setLogOf} setPromote={setPromote}>
        {mode === 'jobs' && <Box id='dr-drills' sx={{ mb: 1.5 }}><DrillJobs d={d} ko={ko} L={L} setReport={setReport} askConfirm={askConfirm} act={act}
          history={d.drills} showHistory={() => setMode('history')} edit={group => setGroupEdit({ open: true, group })} /></Box>}
        {mode !== 'tests' &&
        <Box id='drill-history' tabIndex={-1} sx={{ minWidth: 0 }}>
          <NetPanel title={mode === 'history' ? L.drills + ' · ' + drillHistory.length : w('latest')} icon='file-list-line' action={mode === 'history' && <>
            <NetSelect label={ko ? '훈련 기간' : 'Drill period'} value={historyDays}
              options={[[ '0',ko ? '전체 기간' : 'All time' ], ['1',ko ? '24시간' : '24 hours'], ['7',ko ? '7일' : '7 days'], ['30',ko ? '30일' : '30 days']]}
              onChange={v => { setHistoryDays(v); setFullHistory(false) }} />
            {drillHistory.length > 4 && <Button size='small' onClick={() => setFullHistory(v => !v)}>
              {fullHistory ? (ko ? '간단히 보기' : 'Collapse') : (ko ? '전체 보기' : 'View all')}
            </Button>}
          </>}>
          {!drillHistory.length && !!d.drills.length ? <Box sx={{ p: 2 }}>{ko ? '선택한 기간의 훈련 기록이 없습니다.' : 'No drills in this period.'}</Box> :
          d.drills.length === 0 ? (
            <Box data-testid='dr-drills-empty'>
              <Typography variant='body2' sx={{ fontWeight: 600 }}>{L.noDrills}</Typography>
              <Typography variant='body2' color='text.secondary'>{L.noDrillsHow}</Typography>
            </Box>
          ) : (
            <Box sx={{ overflowX: 'auto' }}>
            <Table size='small' sx={{
              '@media (max-width: 640px)': {
                '& thead': { display: 'none' },
                '& tbody, & tr': { display: 'block' },
                '& tr': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', borderBottom: netBorder, py: 1 },
                '& td': { display: 'block', minWidth: 0, border: 0, py: 0.5, whiteSpace: 'normal' },
                '& td:last-child': { ml: 'auto' }
              }
            }}>
              <TableHead><TableRow>{[L.colWhen, L.colGroup, L.colTrig, L.colResult, ''].map((h, i) => <TableCell key={i}>{h}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {(fullHistory ? drillHistory : drillHistory.slice(0,4)).map(x => (
                  <TableRow key={x.id}>
                    <TableCell>{fmtTime(x.startedAt, ko)}</TableCell>
                    <TableCell>{x.groupName}</TableCell>
                    <TableCell>{x.trigger === 'schedule' ? L.scheduled : L.manual}</TableCell>
                    <TableCell>
                      <Chip size='small' variant='outlined' color={x.state === 'passed' ? 'success' : x.state === 'failed' ? 'error' : 'info'}
                        label={x.state === 'running' ? L.running : `${x.state === 'passed' ? L.passed : L.failed} · ${L.rSummary(x.results.filter(r => r.ok).length, x.results.length)}`} />
                    </TableCell>
                    <TableCell>
                      <Button size='small' onClick={() => setReport(x.id)}>{L.report}</Button>
                      {x.state === 'running' && <Button size='small' color='inherit' onClick={() => act({ action: 'cancelDrill', id: x.id })}>{L.stopDrill}</Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </Box>
          )}
          </NetPanel>
        </Box>}
      </TestsBoard>}

      {/* 작업에 안 든 VM → 기존 복제 작업에 넣기 또는 새 복제 작업 */}
      <Menu anchorEl={joinMenu?.el ?? null} open={!!joinMenu} onClose={() => setJoinMenu(null)}>
        {d.groups.map(g => (
          <MenuItem key={g.id} data-testid={`dr-join-to-${g.id}`} onClick={() => {
            const id = joinMenu!.jobId; setJoinMenu(null)
            void act({ action: 'saveGroup', id: g.id, name: g.name, members: [...g.members.map(m => ({ jobId: m.jobId, delaySec: m.delaySec, identity: m.identity ?? null })), { jobId: id, delaySec: 120, identity: null }],
              testNetwork: g.testNetwork, testKeepHours: g.testKeepHours, copyStorage: g.copyStorage, drill: g.drill, policy: g.policy })
          }}>{L.joinTo(g.name)}</MenuItem>
        ))}
        {d.groups.length > 0 && <Divider />}
        <MenuItem data-testid='dr-join-new' onClick={() => { const id = joinMenu!.jobId; setJoinMenu(null); setGroupEdit({ open: true, group: null, preset: [id] }) }}>{L.joinNew}</MenuItem>
      </Menu>
      {endTarget && (
        <Dialog open onClose={() => setEndTarget(null)} maxWidth='xs' fullWidth sx={netDialog}>
          <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{L.endTitle(endTarget.name)}</DialogTitle>
          <DialogContent>
            <Typography variant='body2'>{L.endText}</Typography>
            <FormControlLabel sx={{ mt: 1 }} control={<Checkbox checked={endRemove} onChange={e => setEndRemove(e.target.checked)} />} label={L.endRemove} />
            {endRemove && <Alert severity='error'>{ko ? 'Proxmox 예비본과 디스크를 삭제하면 되돌릴 수 없습니다.' : 'Deleting the Proxmox standby VM and its disks cannot be undone.'}</Alert>}
          </DialogContent>
          <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Button onClick={() => setEndTarget(null)}>{L.cancel}</Button>
            <Button color='error' variant='contained' data-testid='dr-end-confirm' onClick={async () => { const t = endTarget; const rm = endRemove; setEndTarget(null); setEndRemove(false); await endReplica(t.id, rm) }}>{L.endProtect}</Button>
          </DialogActions>
        </Dialog>
      )}
      {removeMember && (
        <Dialog open onClose={() => setRemoveMember(null)} maxWidth='xs' fullWidth sx={netDialog}>
          <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{L.removeMemberTitle(removeMember.name, removeMember.group.name)}</DialogTitle>
          <DialogContent>
            <Typography variant='body2'>{L.removeMemberText}</Typography>
            <FormControlLabel sx={{ mt: 1 }} control={<Checkbox checked={alsoEnd} onChange={e => setAlsoEnd(e.target.checked)} />} label={L.alsoEnd} />
          </DialogContent>
          <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Button onClick={() => setRemoveMember(null)}>{L.cancel}</Button>
            <Button color='error' variant='contained' data-testid='dr-member-remove-confirm' onClick={async () => {
              const { group: g, jobId } = removeMember
              const end = alsoEnd
              setRemoveMember(null); setAlsoEnd(false)
              if (end) await endReplica(jobId, false)
              await act({
                action: 'saveGroup', id: g.id, name: g.name, members: g.members.filter(m => m.jobId !== jobId).map(m => ({ jobId: m.jobId, delaySec: m.delaySec, identity: m.identity ?? null })),
                testNetwork: g.testNetwork, testKeepHours: g.testKeepHours, copyStorage: g.copyStorage, drill: g.drill,
              })
            }}>{L.removeMember}</Button>
          </DialogActions>
        </Dialog>
      )}
      {delGroup && (
        <Dialog open onClose={() => setDelGroup(null)} maxWidth='xs' fullWidth sx={netDialog}>
          <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{L.delTitle(delGroup.name)}</DialogTitle>
          <DialogContent><Typography variant='body2'>{L.delText}</Typography></DialogContent>
          <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Button onClick={() => setDelGroup(null)}>{L.cancel}</Button>
            <Button color='error' variant='contained' data-testid='dr-group-del-confirm' onClick={async () => { const g = delGroup; setDelGroup(null); await act({ action: 'deleteGroup', id: g.id }) }}>{L.del}</Button>
          </DialogActions>
        </Dialog>
      )}
      <TestDialog target={testTarget} choose={setTestTarget}
        group={testTarget?.group??(testTarget?.replica?d.groups.find(g=>g.members.some(m=>m.jobId===testTarget.replica!.id)):undefined)} onClose={() => setTestTarget(null)} onDone={() => void mutate()} L={L} />
      {planPick && (
        <Dialog open onClose={() => setPlanPick(false)} maxWidth='xs' fullWidth sx={netDialog} data-testid='dr-plan-pick'>
          <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{ko ? '복구 계획 만들기 — 복제 작업 고르기' : 'New recovery plan — pick a replication job'}</DialogTitle>
          <DialogContent>
            <Typography variant='body2' color='text.secondary' sx={{ mb: 1.5 }}>
              {ko ? '복구 계획(켜는 순서 · 기다리는 시간 · 네트워크 · IP 바꾸기)은 복제 작업마다 하나입니다. 작업을 고르면 그 순서부터 정합니다.' : 'A recovery plan (boot order, delays, network, IP changes) belongs to a replication job. Pick the job to set its order.'}
            </Typography>
            {d.groups.length === 0 ? (
              <Alert severity='info'>{ko ? '복제 작업이 없습니다. 복제 작업을 먼저 만드세요.' : 'There is no replication job yet. Create one first.'}</Alert>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                {d.groups.map(g => (
                  <Button key={g.id} variant='outlined' sx={{ justifyContent: 'space-between', textTransform: 'none' }} data-testid={`dr-plan-pick-${g.id}`}
                    onClick={() => { setPlanPick(false); setGroupEdit({ open: true, group: g, startStep: 0 }) }}>
                    <span>{g.name}</span><Typography variant='caption' color='text.secondary'>VM {g.members.length}</Typography>
                  </Button>
                ))}
              </Box>
            )}
          </DialogContent>
          <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            {d.groups.length === 0 && !disabled && <Button onClick={() => { setPlanPick(false); setGroupEdit({ open: true, group: null }) }}>{L.newGroup}</Button>}
            <Button onClick={() => setPlanPick(false)}>{L.close}</Button>
          </DialogActions>
        </Dialog>
      )}
      <GroupDialog open={groupEdit.open} group={groupEdit.group} preset={groupEdit.preset} startStep={groupEdit.startStep} groups={d.groups} replicas={d.replicas.filter(r => r.active && r.engine === 'vmware')} taken={taken} onClose={() => setGroupEdit({ open: false, group: null })} onDone={() => void mutate()} L={L} />
      {openJob && (
        <JobDialog g={openJob} names={siteName} J={J} ko={ko} disabled={disabled} onClose={() => setJobOpen(null)} onChanged={() => void mutate()}
          onEdit={() => setGroupEdit({ open: true, group: openJob })} onAddVm={() => setGroupEdit({ open: true, group: openJob, startStep: 0 })}
          onDelete={() => setDelGroup(openJob)} onRemoveVm={(jobId, name) => setRemoveMember({ group: openJob, jobId, name })} />
      )}
      <ReprotectDialog group={reprotectGroup} onClose={() => setReprotectGroup(null)} onDone={() => void mutate()} L={L} />
      <FailoverDialog group={failoverGroup} onlyJob={failoverOnly} onClose={() => { setFailoverGroup(null); setFailoverOnly(null) }} onDone={() => void mutate()} L={L} />
      <PromoteDialog test={promote} onClose={() => setPromote(null)} onDone={() => void mutate()} L={L} />
      <ReportDialog drillId={report} onClose={() => setReport(null)} L={L} ko={ko} />
      <LogDialog testId={logOf} onClose={() => setLogOf(null)} L={L} ko={ko} />
      {confirmDialog}
    </Box>
  )
}
