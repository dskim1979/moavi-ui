'use client'

// MOAVI 인벤토리 트리의 하이퍼바이저 묶음 (VMware vSphere · XCP-ng · Hyper-V · Nutanix AHV) — Proxmox VE 묶음 바로 아래, 같은 모양
//  연결(vCenter·ESXi) → 클러스터 → 호스트(상태 점 · CPU%) → VM(켜짐 점). 원래 'MIGRATIONS' 묶음에 있던 VMware 를 이리로 옮김
//  항목 id 는 원래 트리와 같은 규칙 (ext:<연결> · exthost:<연결>:<호스트 mor> · extvm:<연결>:<VM mor>) → 같은 선택·상세 화면
//  현황을 아직 못 읽었으면 원래 VM 목록(이관용)으로 평평하게 보임
//  VM 을 오른쪽 클릭하면 작업 메뉴 (전원·스냅샷·복제·Proxmox 로 이관·vSphere 에서 열기)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { Box, CircularProgress, Collapse, Typography, useTheme } from '@mui/material'
import { SimpleTreeView } from '@mui/x-tree-view/SimpleTreeView'
import { TreeItem } from '@mui/x-tree-view/TreeItem'

import { useVmwareVmActions } from './MoaviVmwareActions'
import { useKo } from './MoaviVmwareParts'
import { VMW_TAB_KEY, HOST_STATE_COLOR, HV_META, hostState, hostsByCluster, pct, useVmwareAll, type HvKind, type VmwConn } from './vmwareModel'

type ExtConn = { id: string; name: string; type: string; vms?: Array<{ vmid: string; name: string; status: string }>; vmsLoading?: boolean; vmsLoadError?: string }


const readLs = (k: string) => {
  try { return localStorage.getItem(k) } catch { return null }
}
const writeLs = (k: string, v: string) => {
  try { localStorage.setItem(k, v) } catch { /* 저장 못 해도 화면은 됨 */ }
}

const dot = (color: string, glow = false) => (
  <Box sx={{ position: 'absolute', bottom: -2, right: -3, width: 7, height: 7, borderRadius: '50%', bgcolor: color, border: '1.5px solid', borderColor: 'background.paper', boxShadow: glow ? `0 0 4px ${color}` : 'none' }} />
)
const vmDot = (power: string) => (power === 'poweredOn' || power === 'running' ? '#4caf50' : power === 'suspended' || power === 'paused' ? '#ed6c02' : '#f44336')

function VmLabel({ name, power, icon }: { name: string; power: string; icon?: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box component='span' sx={{ position: 'relative', display: 'inline-flex', width: 14, height: 14, flexShrink: 0 }}>
        {icon ? <img src={icon} alt='' width={14} height={14} style={{ opacity: 0.7 }} /> : <i className='ri-computer-line' style={{ fontSize: 14, opacity: 0.7 }} />}
        {dot(vmDot(power), power === 'poweredOn' || power === 'running')}
      </Box>
      <span style={{ fontSize: 13 }}>{name}</span>
    </Box>
  )
}

export default function MoaviVmwareTreeSection({ kind = 'vmware', extConns, selectedItemId, search, onPick }: {
  kind?: HvKind
  /** 원래 트리가 읽은 외부 하이퍼바이저 연결 (여기서는 VMware 만 씀) */
  extConns: ExtConn[]
  selectedItemId: string | null | undefined
  search: string
  onPick: (itemId: string) => void
}) {
  const theme = useTheme()
  const ko = useKo()
  // MOAVI: 개수 표시 — 한국어는 'VM 13개 · CPU 24%', 'VM 3개 · 호스트 2대' 처럼 이름 뒤에 수
  const C = ko
    ? { vmsCpu: (n: number, cpu: number | null) => `(VM ${n}개${cpu !== null ? ` · CPU ${cpu}%` : ''})`, hostsVms: (h: number, n: number) => `(호스트 ${h}대, VM ${n}개)` }
    : { vmsCpu: (n: number, cpu: number | null) => `(${n} VMs${cpu !== null ? ` · CPU ${cpu}%` : ''})`, hostsVms: (h: number, n: number) => `(${h} hosts, ${n} VMs)` }
  const meta = HV_META[kind]
  const EXPANDED_KEY = `moavi.hvTree.${kind}.expanded`, COLLAPSED_KEY = `moavi.hvTree.${kind}.collapsed`
  const vmwareConns = useMemo(() => extConns.filter(c => c.type === kind), [extConns, kind])
  const { conns } = useVmwareAll(vmwareConns.length > 0)
  const byId = useMemo(() => new Map<string, VmwConn>(conns.map(c => [c.id, c])), [conns])
  const actions = useVmwareVmActions({
    onMigrate: t => {
      try { sessionStorage.setItem(VMW_TAB_KEY, 'migrate') } catch { /* 저장소 없음 */ }
      onPick(`extvm:${t.connId}:${t.vm.mor}`)
    },
    onReplica: t => {
      try { sessionStorage.setItem(VMW_TAB_KEY, 'replica') } catch { /* 저장소 없음 */ }
      onPick(`extvm:${t.connId}:${t.vm.mor}`)
    },
  })
  const [collapsed, setCollapsed] = useState(false)
  const [expanded, setExpanded] = useState<string[]>([])
  useEffect(() => {
    setCollapsed(readLs(COLLAPSED_KEY) === '1')
    try { setExpanded(JSON.parse(readLs(EXPANDED_KEY) || '[]')) } catch { setExpanded([]) }
  }, [COLLAPSED_KEY, EXPANDED_KEY])

  const q = search.trim().toLowerCase()
  const match = (s: string) => !q || s.toLowerCase().includes(q)

  if (!vmwareConns.length) return null

  let hostCount = 0, vmCount = 0
  for (const c of vmwareConns) {
    const m = byId.get(c.id)?.monitor
    hostCount += m ? m.hosts.length : 0
    vmCount += m ? m.vms.length : c.vms?.length ?? 0
  }

  // 검색 중이면 맞는 것까지 펼침
  const autoOpen: string[] = []
  const items = vmwareConns.map(c => {
    const vc = byId.get(c.id)
    const m = vc?.monitor
    if (!m) {
      const vms = (c.vms ?? []).filter(v => match(v.name || v.vmid) || match(c.name))
      if (q && !vms.length) return null
      if (q) autoOpen.push(`ext:${c.id}`)
      return (
        <TreeItem key={c.id} itemId={`ext:${c.id}`} label={<ConnLabel name={c.name} loading={c.vmsLoading || (!vc && !c.vmsLoadError)} error={vc?.error || c.vmsLoadError} count={`(${c.vms?.length ?? 0})`} />}>
          {vms.map(v => (
            // 현황을 못 읽어도 오른쪽 클릭 메뉴 — 켜짐 상태는 원래 목록 값, 게스트 도구는 모름(게스트 종료는 시도해 보고 안 되면 알림)
            <TreeItem key={v.vmid} itemId={`extvm:${c.id}:${v.vmid}`} data-testid={`vmw-tree-vm-${v.vmid}`}
              onContextMenu={e => {
                e.preventDefault(); e.stopPropagation()
                const power = v.status === 'running' ? 'poweredOn' : v.status === 'suspended' || v.status === 'paused' ? 'suspended' : 'poweredOff'
                actions.openAt(e.clientX, e.clientY, { connId: c.id, vm: { mor: v.vmid, name: v.name || v.vmid, power, tools: '' }, isVcenter: false, url: vc?.url, kind, caps: vc?.capabilities })
              }}
              label={<VmLabel name={v.name || v.vmid} power={v.status} icon={meta.vmIcon} />} />
          ))}
        </TreeItem>
      )
    }
    // MOAVI: 쓸데없는 한 단계 접기 — 단독 호스트 1대(Hyper-V·ESXi 단독)면 연결 줄이 곧 그 호스트,
    //  클러스터가 하나뿐이면(Nutanix Prism, XCP-ng 풀, Hyper-V 장애 조치 클러스터 1개) 클러스터 단계 없이 호스트를 바로
    const clusterGroups = hostsByCluster(m)
    const singleHost = m.hosts.length === 1 && clusterGroups.length === 1 && (kind !== 'vmware' || !m.isVcenter) // vCenter 는 호스트 1대여도 따로 보임
    const flatCluster = clusterGroups.length === 1 && kind !== 'vmware' // vCenter 는 클러스터를 그대로 (vSphere 와 같게)
    const vmItems = (vms: typeof m.vms) => vms.map(v => (
      <TreeItem key={v.mor} itemId={`extvm:${c.id}:${v.mor}`} data-testid={`vmw-tree-vm-${v.mor}`}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); actions.openAt(e.clientX, e.clientY, { connId: c.id, vm: v, isVcenter: m.isVcenter, url: vc?.url, kind, caps: vc?.capabilities }) }}
        label={<VmLabel name={v.name} power={v.power} icon={meta.vmIcon} />} />
    ))
    if (singleHost) {
      const h = m.hosts[0]
      const vms = m.vms.filter(v => match(v.name) || match(h.name) || match(c.name))
      if (q && !vms.length) return null
      const id = `exthost:${c.id}:${h.mor}`
      if (q) autoOpen.push(id)
      const st = hostState(h)
      const cpu = h.connection === 'connected' && !h.maintenance ? pct(h.cpuUsedMhz, h.cpuTotalMhz) : null
      return (
        <TreeItem key={c.id} itemId={id} data-testid={`vmw-tree-host-${h.mor}`} label={
          <ConnLabel name={c.name} alarms={m.alarms.length} count={C.vmsCpu(m.vms.length, cpu)} stateColor={HOST_STATE_COLOR[st]} />
        }>
          {vmItems(vms)}
        </TreeItem>
      )
    }
    const groups = clusterGroups.map(([cluster, hosts]) => {
      const hostItems = hosts.map(h => {
        const vms = m.vms.filter(v => v.host === h.mor && (match(v.name) || match(h.name) || match(c.name) || match(cluster ?? '')))
        if (q && !vms.length && !match(h.name)) return null
        if (q) autoOpen.push(`exthost:${c.id}:${h.mor}`)
        const st = hostState(h)
        const cpu = h.connection === 'connected' && !h.maintenance ? pct(h.cpuUsedMhz, h.cpuTotalMhz) : null
        return (
          <TreeItem key={h.mor} itemId={`exthost:${c.id}:${h.mor}`} data-testid={`vmw-tree-host-${h.mor}`} label={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Box component='span' sx={{ position: 'relative', display: 'inline-flex', width: 16, height: 16, flexShrink: 0 }}>
                <i className={h.maintenance ? 'ri-tools-line' : 'ri-server-line'} style={{ fontSize: 16, opacity: 0.6 }} />
                {dot(HOST_STATE_COLOR[st], st === 'ok')}
              </Box>
              <span style={{ fontSize: 13 }}>{h.name}</span>
              {cpu !== null && <span style={{ fontSize: 11, color: 'var(--mui-palette-text-secondary)' }}>{cpu}%</span>}
            </Box>
          }>
            {vmItems(vms)}
          </TreeItem>
        )
      }).filter(Boolean)
      if (!hostItems.length) return null
      if (cluster === null || flatCluster) return hostItems
      const cid = `vmwcl:${c.id}:${cluster}`
      if (q) autoOpen.push(cid)
      return (
        <TreeItem key={cid} itemId={cid} label={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <i className='ri-stack-line' style={{ fontSize: 14, opacity: 0.7 }} />
            <span style={{ fontSize: 13 }}>{cluster}</span>
            <span style={{ fontSize: 11, color: 'var(--mui-palette-text-secondary)' }}>({hosts.length})</span>
          </Box>
        }>{hostItems}</TreeItem>
      )
    }).filter(Boolean)
    if (q && !groups.length) return null
    if (q) autoOpen.push(`ext:${c.id}`)
    return (
      <TreeItem key={c.id} itemId={`ext:${c.id}`} label={<ConnLabel name={c.name} vcenter={m.isVcenter} alarms={m.alarms.length} count={C.hostsVms(m.hosts.length, m.vms.length)} />}>
        {groups}
      </TreeItem>
    )
  }).filter(Boolean)

  if (q && !items.length) return null

  return (
    <>
      <Box onClick={() => { const n = !collapsed; setCollapsed(n); writeLs(COLLAPSED_KEY, n ? '1' : '0') }} data-testid={`hv-tree-header-${kind}`} sx={{
        display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.75, cursor: 'pointer',
        bgcolor: theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)', borderTop: '1px solid', borderBottom: '1px solid', borderColor: 'divider',
        '&:hover': { bgcolor: theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)' },
      }}>
        <i className={collapsed ? 'ri-add-line' : 'ri-subtract-line'} style={{ fontSize: 14, opacity: 0.7 }} />
        <img src={meta.logo} alt='' width={14} height={14} />
        <Typography variant='body2' sx={{ fontWeight: 700 }}>{meta.title}</Typography>
        <Typography variant='caption' sx={{ color: 'text.secondary' }}>{C.hostsVms(hostCount, vmCount)}</Typography>
      </Box>
      <Collapse in={!collapsed}>
        <SimpleTreeView
          expansionTrigger='iconContainer'
          slots={{ expandIcon: () => <i className='ri-add-line' style={{ fontSize: 14, opacity: 0.5 }} />, collapseIcon: () => <i className='ri-subtract-line' style={{ fontSize: 14, opacity: 0.5 }} /> }}
          selectedItems={selectedItemId || ''}
          expandedItems={q ? [...new Set([...expanded, ...autoOpen])] : expanded}
          onExpandedItemsChange={(_e, ids) => { if (!q) { setExpanded(ids); writeLs(EXPANDED_KEY, JSON.stringify(ids)) } }}
          onSelectedItemsChange={(_e, ids) => {
            const picked = Array.isArray(ids) ? ids[0] : ids
            if (picked && !String(picked).startsWith('vmwcl:')) onPick(String(picked))
          }}
        >
          {items}
        </SimpleTreeView>
      </Collapse>
      {actions.element}
    </>
  )
}

function ConnLabel({ name, vcenter, alarms, count, loading, error, stateColor }: { name: string; vcenter?: boolean; alarms?: number; count: string; loading?: boolean; error?: string; stateColor?: string }) {
  const ko = useKo()
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box component='span' sx={{ position: 'relative', display: 'inline-flex', width: 14, height: 14, flexShrink: 0 }}>
        <i className={vcenter ? 'ri-building-2-line' : 'ri-server-line'} style={{ fontSize: 14, color: 'var(--mui-palette-primary-main)' }} />
        {stateColor && dot(stateColor, stateColor === HOST_STATE_COLOR.ok)}
      </Box>
      <span style={{ fontSize: 13 }}>{name}</span>
      {loading ? <CircularProgress size={10} thickness={5} /> : error ? (
        <Box component='span' title={error} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'var(--mui-palette-error-main)', fontSize: 11 }}><i className='ri-close-circle-fill' style={{ fontSize: 12 }} />{ko ? '연결 안 됨' : 'unreachable'}</Box>
      ) : <span style={{ fontSize: 11, color: 'var(--mui-palette-text-secondary)' }}>{count}</span>}
      {!!alarms && <Box component='span' sx={{ fontSize: 10, px: 0.6, borderRadius: 1, bgcolor: '#FCEBEB', color: 'var(--mui-palette-error-main)', fontWeight: 700 }}>{alarms}</Box>}
    </Box>
  )
}
