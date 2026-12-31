'use client'

// MOAVI 리소스 › 줄일 수 있는 VM — 판단 정책으로 판단한 결과와 근거
//  위: 회수할 메모리·vCPU·조정 대상 + 판단 정책(늘 보임, 마지막 변경) / 왼쪽: 조정 대상·판단 보류·제외됨·유지 / 오른쪽: 고른 VM 의 판단 근거 + 할당 현황
//  자료: /api/v1/moavi/rightsizing (엔진이 사용 기록의 평균·p95·최대로 판단, 기록이 없으면 지금 사용률)
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/resources/rightsizing/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useMemo, useState } from 'react'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  Alert, Box, Button, Card, Chip, CircularProgress, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs,
  ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material'
import { useLocale } from 'next-intl'

import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import ProviderTenantGuard from '@/components/guards/ProviderTenantGuard'
import { Features } from '@/contexts/LicenseContext'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { useRBAC } from '@/contexts/RBACContext'
import {
  cpuPctText, GiB, overprovisioningFromPolicy, peakOver, presetName, statName, summarize, usageColLabel,
  type RsResult, type RsStatus, type RsVm,
} from '@/lib/moavi/rightsizing/model'

import { computeRecoverable } from '../algorithms/rightsizing'
import AllocationCard from '../components/savings/AllocationCard'
import VmDetailDrawer from '../components/VmDetailDrawer'
import type { OverprovisioningData, VmIdentity } from '../types'
import BasisCard from './BasisCard'
import PolicyDialog from './PolicyDialog'

const PAGE = 10
const STATUSES: RsStatus[] = ['adjust', 'hold', 'excluded', 'keep']

function Use({ pct, color }: { pct: number | null; color: string }) {
  if (pct === null) return <Typography variant="caption" color="text.secondary">—</Typography>
  return (
    <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 76 }}>
      <Box sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: 'action.hover', overflow: 'hidden' }}>
        <Box sx={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: 1, bgcolor: color, borderRadius: 3 }} />
      </Box>
      <Typography variant="caption" sx={{ minWidth: 30, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{`${Math.round(pct)}%`}</Typography>
    </Stack>
  )
}

export default function RightsizingPage() {
  const en = useLocale() === 'en'
  const lbl = (ko: string, eng: string) => (en ? eng : ko)
  const { setPageInfo } = usePageTitle()
  useEffect(() => {
    setPageInfo(lbl('리소스', 'Resources'), lbl('줄일 수 있는 VM', 'VMs to resize'), 'ri-pie-chart-fill')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, en]) // eslint-disable-line react-hooks/exhaustive-deps
  const rbac = useRBAC()
  const canEdit = !rbac.loading && rbac.hasPermission('admin.settings')
  const connectionId = useSearchParams().get('connectionId') || undefined
  const q = connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : ''

  const [data, setData] = useState<RsResult | null>(null)
  const [over, setOver] = useState<OverprovisioningData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<RsStatus>('adjust')
  const [sort, setSort] = useState<'ram' | 'cpu'>('ram')
  const [page, setPage] = useState(0)
  const [pick, setPick] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [drawerVm, setDrawerVm] = useState<VmIdentity | null>(null)

  // 판단 결과(빠름)와 할당 현황(리소스 개요 — 느림)을 따로 읽음: 판단 결과가 개요를 기다리지 않게
  const [overLoading, setOverLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    setOverLoading(true)
    setError('')
    fetch(`/api/v1/resources/overview${q}`, { cache: 'no-store' })
      .then(o => (o.ok ? o.json() : null))
      .then(oj => setOver(oj?.data?.overprovisioning ?? null))
      .catch(() => setOver(null))
      .finally(() => setOverLoading(false))
    try {
      const r = await fetch(`/api/v1/moavi/rightsizing${q}`, { cache: 'no-store' })
      const j = await r.json()
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
      setData(j)
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setLoading(false)
    }
  }, [q])

  useEffect(() => { void load() }, [load])

  const rows = useMemo(() => data?.results ?? [], [data])
  const sum = useMemo(() => summarize(rows), [rows])
  const list = useMemo(() => {
    const r = rows.filter(v => v.status === tab)
    return [...r].sort((a, b) => (sort === 'ram'
      ? b.saveMemGiB - a.saveMemGiB || b.saveCpu - a.saveCpu || b.memBytes - a.memBytes
      : b.saveCpu - a.saveCpu || b.saveMemGiB - a.saveMemGiB || b.cpus - a.cpus))
  }, [rows, tab, sort])
  const pages = Math.max(1, Math.ceil(list.length / PAGE))
  const shown = list.slice(page * PAGE, page * PAGE + PAGE)
  const keyOf = (v: RsVm) => `${v.connId}:${v.vmid}`
  const selected = rows.find(v => keyOf(v) === pick) ?? list[0] ?? null
  const overAfter = useMemo(() => (over ? overprovisioningFromPolicy(over, rows) : null), [over, rows])
  const recoverable = useMemo(() => computeRecoverable(overAfter), [overAfter])

  useEffect(() => { setPage(0) }, [tab, sort])

  const p = data?.policy
  const history = data?.mode === 'history'
  const tabName: Record<RsStatus, string> = { adjust: lbl('조정 대상', 'To resize'), hold: lbl('판단 보류', 'On hold'), excluded: lbl('제외됨', 'Excluded'), keep: lbl('유지', 'Keep') }
  const reasonText = (v: RsVm) => v.reason === 'tag' ? lbl('제외 태그', 'excluded tag') : v.reason === 'vm' ? lbl('제외 VM', 'excluded VM')
    : v.reason === 'short_history' ? lbl(`기록 ${v.days}일`, `${v.days} days of history`) : v.reason === 'no_history' ? lbl('기록 없음', 'no history') : ''
  const pct = (part: number | null, whole: number) => (part === null || !(whole > 0) ? null : (part / whole) * 100)
  const memGiB = (v: RsVm) => Math.max(1, Math.round(v.memBytes / GiB))
  const at = (ms: number | null) => (ms ? new Intl.DateTimeFormat(en ? 'en' : 'ko', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms) : '')
  const statCol = usageColLabel(p, data?.mode, en)

  const reportHref = `/api/v1/resources/report${q}`
  const metric = (icon: string, color: string, title: string, value: string, unit: string) => (
    <Box sx={{ minWidth: 120 }}>
      <Stack direction="row" alignItems="center" gap={1}><i className={icon} style={{ color, fontSize: 18 }} /><Typography sx={{ fontWeight: 700, fontSize: 14 }}>{title}</Typography></Stack>
      <Typography sx={{ fontSize: 34, fontWeight: 800, color, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{value}<Box component="span" sx={{ fontSize: 15, ml: 0.5, color: 'text.secondary' }}>{unit}</Box></Typography>
    </Box>
  )

  return (
    <ProviderTenantGuard>
      <EnterpriseGuard requiredFeature={Features.GREEN_METRICS} featureName={lbl('리소스', 'Resources')}>
        <Stack gap="14px" sx={{ pb: 3 }}>
          <Stack direction="row" alignItems="center" gap={1.25} flexWrap="wrap">
            <Button component={Link} href={`/infrastructure/resources${q}`} size="small" startIcon={<i className="ri-arrow-left-line" />} sx={{ minWidth: 0 }}>{lbl('리소스', 'Resources')}</Button>
            <Typography component="h1" sx={{ fontSize: 24, fontWeight: 800 }}>{lbl('줄일 수 있는 VM', 'VMs to resize')}</Typography>
            <Typography color="text.secondary" sx={{ fontSize: 13 }}>{data ? lbl(`Proxmox · 실행 중 ${rows.length}대`, `Proxmox · ${rows.length} running`) : lbl('판단 결과를 읽는 중…', 'Loading…')}</Typography>
            <Box sx={{ flex: 1 }} />
            <Button component="a" href={reportHref} download variant="outlined" startIcon={<i className="ri-file-chart-line" />} disabled={loading}>{lbl('보고서 만들기', 'Create report')}</Button>
            <Tooltip title={canEdit ? '' : lbl('설정 관리 권한이 있어야 바꿀 수 있습니다', 'Needs the settings permission')}>
              <span><Button variant="contained" startIcon={<i className="ri-equalizer-line" />} onClick={() => setEditOpen(true)} disabled={!canEdit || !p}>{lbl('정책 편집', 'Edit policy')}</Button></span>
            </Tooltip>
          </Stack>

          {error && <Alert severity="error">{error}</Alert>}
          {data?.note && <Alert severity="info">{data.note}</Alert>}

          <Card variant="outlined" sx={{ p: '16px 20px', borderRadius: 1.5, display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center' }}>
            {metric('ri-ram-2-line', '#7c4dff', lbl('회수할 메모리', 'Memory to reclaim'), data ? String(sum.saveMemGiB) : '—', 'GB')}
            {metric('ri-cpu-line', '#2563eb', lbl('회수할 vCPU', 'vCPUs to reclaim'), data ? String(sum.saveCpu) : '—', lbl('개', ''))}
            {metric('ri-computer-line', '#0d9488', lbl('조정 대상', 'To resize'), data ? String(sum.adjust) : '—', lbl('대', ''))}
            <Box sx={{ flex: 1, minWidth: 420, pl: 3, borderLeft: 1, borderColor: 'divider' }}>
              {p ? (<>
                <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
                  <i className="ri-shield-check-line" style={{ fontSize: 18 }} />
                  <Typography sx={{ fontWeight: 800 }}>{lbl('판단 정책', 'Sizing policy')}</Typography>
                  <Chip size="small" label={presetName(p.preset, en)} color="primary" variant="outlined" sx={{ fontWeight: 700 }} />
                  <Typography sx={{ fontWeight: 700 }}>
                    {history ? lbl(`최근 ${p.days}일 · ${statName(p.stat, false)}`, `Last ${p.days} days · ${statName(p.stat, true)}`) : lbl('지금 사용률(사용 기록 없음)', 'Current usage (no history)')}
                  </Typography>
                  <Box sx={{ flex: 1 }} />
                  <Typography variant="caption" color="text.secondary">
                    <i className="ri-history-line" /> {lbl('마지막 변경', 'Last change')}: {p.updatedAt ? `${p.updatedBy || '—'} · ${at(Date.parse(p.updatedAt))}` : lbl('기본값', 'default')}
                  </Typography>
                </Stack>
                <Stack direction="row" gap={2} flexWrap="wrap" sx={{ mt: 0.75, fontSize: 13, color: 'text.secondary', '& b': { color: 'text.primary' } }}>
                  <span>{lbl('여유율', 'Headroom')} <b>CPU {p.cpuHeadroom}% · {lbl('메모리', 'memory')} {p.memHeadroom}%</b></span>
                  <span>{lbl('최소 절감', 'Min saving')} <b>{p.minCpu} vCPU {lbl('또는', 'or')} {p.minMemGiB} GB</b></span>
                  {history && <span>{lbl('최소 기록', 'Min history')} <b>{p.minDays}{lbl('일', ' days')}</b></span>}
                  <span>{lbl('제외', 'Excluded')} <b>{lbl(`태그 ${p.excludeTags.length}개 · VM ${p.excludeVms.length}대`, `${p.excludeTags.length} tags · ${p.excludeVms.length} VMs`)}</b></span>
                  <span><i className="ri-file-text-line" /> {lbl('보고서도 이 정책으로 작성', 'Reports use this policy too')}</span>
                </Stack>
              </>) : <CircularProgress size={20} />}
            </Box>
          </Card>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.45fr) minmax(360px, 1fr)' }, gap: '14px', alignItems: 'start' }}>
            <Card variant="outlined" sx={{ borderRadius: 1.5, minWidth: 0 }}>
              <Stack direction="row" alignItems="center" sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}>
                <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ minHeight: 48 }}>
                  {STATUSES.map(s => (
                    <Tab key={s} value={s} sx={{ minHeight: 48, textTransform: 'none', fontWeight: 700 }}
                      label={<Stack direction="row" gap={0.75} alignItems="center">{tabName[s]}<Chip size="small" label={data ? (sum as any)[s] : '—'} sx={{ height: 20, fontWeight: 700 }} /></Stack>} />
                  ))}
                </Tabs>
                <Box sx={{ flex: 1 }} />
                <ToggleButtonGroup size="small" exclusive value={sort} onChange={(_e, v) => v && setSort(v)} sx={{ height: 28 }}>
                  <ToggleButton value="ram" sx={{ textTransform: 'none', fontSize: 12, px: 1.25 }}>{lbl('메모리 순', 'By memory')}</ToggleButton>
                  <ToggleButton value="cpu" sx={{ textTransform: 'none', fontSize: 12, px: 1.25 }}>{lbl('vCPU 순', 'By vCPU')}</ToggleButton>
                </ToggleButtonGroup>
              </Stack>
              {loading && !data ? <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress size={24} /></Box> : (
                <Box sx={{ overflowX: 'auto' }}>
                  <Table size="small" sx={{ '& td, & th': { whiteSpace: 'nowrap' }, '& th': { fontSize: 12, color: 'text.secondary', fontWeight: 700 } }}>
                    <TableHead><TableRow>
                      <TableCell>{lbl('VM · 노드', 'VM · node')}</TableCell>
                      <TableCell>{lbl('메모리 (GB)', 'Memory (GB)')}</TableCell><TableCell>{statCol}</TableCell><TableCell align="right">{lbl('회수량', 'Saving')}</TableCell>
                      <TableCell>vCPU</TableCell><TableCell>{statCol}</TableCell><TableCell align="right">{lbl('회수량', 'Saving')}</TableCell>
                      <TableCell>{tab === 'hold' || tab === 'excluded' ? lbl('사유', 'Reason') : (
                        <Tooltip arrow title={lbl('기간 중 가장 높았던 CPU 사용률과 그 시각. Proxmox 는 순간 부하가 할당 vCPU 를 넘으면 100% 를 넘는 값을 주므로 100%+ 로 표시합니다.', 'Highest CPU use in the period and when. Proxmox can report over 100% when a burst exceeds the allocated vCPUs; shown as 100%+.')}>
                          <span>{lbl('CPU 최대', 'CPU peak')} ⓘ</span>
                        </Tooltip>
                      )}</TableCell>
                    </TableRow></TableHead>
                    <TableBody>
                      {shown.map(v => {
                        const on = selected && keyOf(v) === keyOf(selected)
                        const risk = v.status === 'adjust' ? peakOver(v) : { cpu: false, mem: false }
                        const counted = v.status === 'adjust'
                        return (
                          <TableRow key={keyOf(v)} hover selected={!!on} onClick={() => setPick(keyOf(v))} sx={{ cursor: 'pointer' }}
                            tabIndex={0} onKeyDown={e => e.key === 'Enter' && setPick(keyOf(v))}>
                            <TableCell>
                              <Stack direction="row" alignItems="center" gap={0.5}>
                                <Typography sx={{ fontWeight: 700, fontSize: 13 }}>{v.name}</Typography>
                                <Typography variant="caption" color="text.secondary">#{v.vmid}</Typography>
                                {(risk.cpu || risk.mem) && (
                                  <Tooltip arrow title={lbl(`기간 중 최대 부하가 권장량을 넘습니다(${[risk.mem && '메모리', risk.cpu && 'CPU'].filter(Boolean).join('·')}) — 줄이기 전에 확인`, `Peak exceeds the advised size (${[risk.mem && 'memory', risk.cpu && 'CPU'].filter(Boolean).join(' · ')}) — check before resizing`)}>
                                    <i className="ri-alert-line" style={{ color: 'var(--mui-palette-warning-main)', fontSize: 15 }} aria-label={lbl('최대 부하 주의', 'Peak warning')} />
                                  </Tooltip>
                                )}
                              </Stack>
                              <Typography variant="caption" color="text.secondary">{v.node}{v.connName ? ` · ${v.connName}` : ''}</Typography>
                            </TableCell>
                            <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{memGiB(v)}{v.status === 'adjust' && <> → <b>{v.recMemGiB}</b></>}</TableCell>
                            <TableCell><Use pct={pct(v.memUsed, v.memBytes)} color="#7c4dff" /></TableCell>
                            <TableCell align="right" sx={{ fontWeight: 800, color: '#7c4dff' }}>{counted && v.saveMemGiB ? `${v.saveMemGiB} GB` : '—'}</TableCell>
                            <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{v.cpus}{v.status === 'adjust' && <> → <b>{v.recCpu}</b></>}</TableCell>
                            <TableCell><Use pct={pct(v.cpuUsed, v.cpus)} color="#2563eb" /></TableCell>
                            <TableCell align="right" sx={{ fontWeight: 800, color: '#2563eb' }}>{counted && v.saveCpu ? `${v.saveCpu}${lbl('개', '')}` : '—'}</TableCell>
                            <TableCell>
                              {tab === 'hold' || tab === 'excluded' ? <Typography variant="caption">{reasonText(v)}</Typography> : (
                                <><Typography variant="caption" sx={{ display: 'block' }}>{cpuPctText(pct(v.cpuMax, v.cpus))}</Typography>
                                  <Typography variant="caption" color="text.secondary">{at(v.cpuMaxAt)}</Typography></>
                              )}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                      {!shown.length && <TableRow><TableCell colSpan={8} sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>{lbl('해당하는 VM 이 없습니다.', 'No VM here.')}</TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </Box>
              )}
              <Stack direction="row" alignItems="center" gap={2} sx={{ px: 2, py: 1, borderTop: 1, borderColor: 'divider', fontSize: 12 }}>
                <Typography variant="caption" color="text.secondary">{lbl('할당 → 권장', 'allocated → advised')}</Typography>
                {tab === 'keep' && p && <Typography variant="caption" color="text.secondary">{lbl(`줄일 양이 최소 절감량(vCPU ${p.minCpu}개 · ${p.minMemGiB} GB)보다 작아 그대로 둠`, `Saving below the minimum (${p.minCpu} vCPU · ${p.minMemGiB} GB), kept as is`)}</Typography>}
                {tab === 'adjust' && <Typography variant="caption">{lbl('전체 합계', 'Total')} <b style={{ color: '#7c4dff' }}>{sum.saveMemGiB} GB</b> · <b style={{ color: '#2563eb' }}>vCPU {sum.saveCpu}{lbl('개', '')}</b></Typography>}
                <Box sx={{ flex: 1 }} />
                <Typography variant="caption" color="text.secondary">{list.length ? `${page * PAGE + 1}–${Math.min(list.length, page * PAGE + PAGE)} / ${list.length}` : ''}</Typography>
                <Button size="small" sx={{ minWidth: 0 }} disabled={page === 0} onClick={() => setPage(page - 1)} aria-label={lbl('이전', 'Previous')}><i className="ri-arrow-left-s-line" /></Button>
                <Button size="small" sx={{ minWidth: 0 }} disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label={lbl('다음', 'Next')}><i className="ri-arrow-right-s-line" /></Button>
              </Stack>
            </Card>

            <Stack gap="14px" sx={{ minWidth: 0 }}>
              <BasisCard vm={selected} policy={p ?? null} history={history} en={en}
                onOpenVm={v => setDrawerVm({ id: `${v.connId}:${v.type || 'qemu'}:${v.node}:${v.vmid}`, name: v.name, node: v.node, connId: v.connId, type: v.type || 'qemu', vmid: v.vmid })} />
              {(overLoading || overAfter) && <AllocationCard data={overAfter} recoverable={recoverable} loading={overLoading} />}
            </Stack>
          </Box>

          {p && <PolicyDialog open={editOpen} en={en} policy={p} vms={rows} connectionId={connectionId}
            onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); void load() }} />}
          <VmDetailDrawer vm={drawerVm} onClose={() => setDrawerVm(null)} />
        </Stack>
      </EnterpriseGuard>
    </ProviderTenantGuard>
  )
}

