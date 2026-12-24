'use client'

import { MT } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시
import { useEffect, useState } from 'react'
import { Box, Card, CardContent, Typography, Stack, Chip, Collapse, alpha, useTheme } from '@mui/material'
import { PieChart, Pie, Cell } from 'recharts'
import ChartContainer from '@/components/ChartContainer'
import PagedRows from '@/components/ui/PagedRows'
import MoaviMigrationStatus from '@/components/moavi/vmware/MoaviMigrationStatus' // MOAVI: 이관·복제 현황 (복제 보호 · 진행 중 이관 · 기록)
import { useKo } from '@/components/moavi/vmware/MoaviVmwareParts'

type ExternalHypervisor = {
  id: string
  name: string
  type: string // 'vmware' | 'hyperv' | 'xcpng' | 'nutanix'
  vms?: Array<{ vmid: string; name: string; status: string }>
}

type MigrationJob = {
  id: string
  sourceVmName?: string
  sourceHost?: string
  sourceConnectionId?: string
  targetNode: string
  targetVmid?: number
  status: string
  progress: number
  startedAt?: string
  completedAt?: string
  error?: string
}

type Props = {
  externalHypervisors: ExternalHypervisor[]
  onHostClick?: (sel: { type: 'ext'; id: string }) => void
}

const TYPE_COLORS: Record<string, string> = {
  vmware: '#78B83B',
  hyperv: '#00A4EF',
  xcpng: '#017EC1',
  nutanix: '#24B47E',
}

const TYPE_LABELS: Record<string, string> = {
  vmware: 'VMware ESXi',
  hyperv: 'Hyper-V',
  xcpng: 'Citrix XenServer',
  nutanix: 'Nutanix AHV',
}

const TYPE_LOGOS: Record<string, string> = {
  vmware: '/images/esxi-logo.svg',
  hyperv: '/images/hyperv-logo.svg',
  xcpng: '/images/xcpng-logo.svg',
  nutanix: '/images/nutanix-logo.svg',
}

function isRunning(status: string): boolean {
  const s = status.toLowerCase()
  return s.includes('running') || s.includes('power')
}

export default function MigrationDashboard({ externalHypervisors, onHostClick }: Props) {
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const [recentJobs, setRecentJobs] = useState<MigrationJob[]>([])

  useEffect(() => {
    // MOAVI: 진행 중 이관·복제를 보여 주므로 15초마다 다시 읽음
    const load = () => fetch('/api/v1/migrations')
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        // Every job, paged below: an older migration stays reachable.
        if (d?.data) setRecentJobs(d.data)
      })
      .catch(() => {})
    load()
    const t = setInterval(load, 15_000)
    return () => clearInterval(t)
  }, [])
  // MOAVI: 원본 하이퍼바이저 집계(원래 맨 위)는 접어 둠 — 위에는 이관·복제 현황
  const moaviKo = useKo()
  const [showSources, setShowSources] = useState(false)

  const totalHypervisors = externalHypervisors.length
  const allVms = externalHypervisors.flatMap(h => h.vms ?? [])
  const totalVms = allVms.length
  const runningVms = allVms.filter(vm => isRunning(vm.status)).length

  // Group by type for donut chart
  const typeGroups: Record<string, number> = {}
  for (const h of externalHypervisors) {
    typeGroups[h.type] = (typeGroups[h.type] ?? 0) + 1
  }
  const donutData = Object.entries(typeGroups).map(([type, count]) => ({
    name: TYPE_LABELS[type] ?? type,
    value: count,
    color: TYPE_COLORS[type] ?? '#888',
  }))

  if (totalHypervisors === 0) {
    return (
      <Box sx={{ p: 3 }}>
        {/* Header */}
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 3 }}>
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: alpha(theme.palette.primary.main, 0.12),
            }}
          >
            <i className="ri-exchange-line" style={{ fontSize: 20, color: theme.palette.primary.main }} />
          </Box>
          <Typography variant="h6" fontWeight={600}>
            <MT>Migration Overview</MT>
          </Typography>
        </Stack>

        {/* Empty state */}
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            py: 6,
            px: 3,
            borderRadius: 3,
            border: `1.5px dashed ${alpha(theme.palette.text.primary, 0.15)}`,
            bgcolor: alpha(theme.palette.action.hover, 0.3),
            textAlign: 'center',
          }}
        >
          <Box
            sx={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: alpha(theme.palette.info.main, 0.1),
              mb: 2,
            }}
          >
            <i className="ri-exchange-line" style={{ fontSize: 28, color: theme.palette.info.main }} />
          </Box>
          <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 0.5 }}>
            <MT>No external hypervisors configured</MT>
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 360 }}>
            <MT>Connect your VMware, Hyper-V, Nutanix, or Citrix XenServer hosts to start planning migrations to Proxmox VE.</MT>
          </Typography>
        </Box>
      </Box>
    )
  }

  return (
    <Box sx={{ p: 3 }}>
      <MoaviMigrationStatus jobs={recentJobs as any} hypervisors={externalHypervisors} />
      <Stack direction="row" alignItems="center" spacing={1} onClick={() => setShowSources(v => !v)} data-testid="moavi-sources-toggle"
        sx={{ mt: 3, mb: 1.5, cursor: 'pointer', userSelect: 'none', color: 'text.secondary', '&:hover': { color: 'text.primary' } }}>
        <i className={showSources ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} style={{ fontSize: 18 }} />
        <Typography variant="subtitle2" fontWeight={600}>{moaviKo ? '원본 하이퍼바이저' : 'Source hypervisors'}</Typography>
        <Typography variant="caption">{moaviKo ? `${totalHypervisors}곳 · VM ${totalVms}개` : `${totalHypervisors} · ${totalVms} VMs`}</Typography>
      </Stack>
      <Collapse in={showSources}>
      {/* KPI row */}
      <Stack direction="row" spacing={2} sx={{ mb: 3 }}>
        <Card variant="outlined" sx={{ flex: 1, borderRadius: 2, bgcolor: alpha(theme.palette.primary.main, 0.04) }}>
          <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
            <Stack direction="row" alignItems="center" spacing={1}>
              <i className="ri-server-line" style={{ fontSize: 18, color: theme.palette.primary.main }} />
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                <MT>Hypervisors</MT>
              </Typography>
            </Stack>
            <Typography variant="h5" fontWeight={700}>
              {totalHypervisors}
            </Typography>
          </CardContent>
        </Card>

        <Card variant="outlined" sx={{ flex: 1, borderRadius: 2, bgcolor: alpha(theme.palette.info.main, 0.04) }}>
          <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
            <Stack direction="row" alignItems="center" spacing={1}>
              <i className="ri-computer-line" style={{ fontSize: 18, color: theme.palette.info.main }} />
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                <MT>VMs to Migrate</MT>
              </Typography>
            </Stack>
            <Typography variant="h5" fontWeight={700}>
              {totalVms}
            </Typography>
          </CardContent>
        </Card>

        <Card variant="outlined" sx={{ flex: 1, borderRadius: 2, bgcolor: alpha(theme.palette.success.main, 0.04) }}>
          <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
            <Stack direction="row" alignItems="center" spacing={1}>
              <i className="ri-play-circle-line" style={{ fontSize: 18, color: theme.palette.success.main }} />
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                <MT>Running</MT>
              </Typography>
            </Stack>
            <Typography variant="h5" fontWeight={700} color="success.main">
              {runningVms}
            </Typography>
          </CardContent>
        </Card>

        <Card variant="outlined" sx={{ flex: 1, borderRadius: 2, bgcolor: alpha(theme.palette.warning.main, 0.04) }}>
          <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
            <Stack direction="row" alignItems="center" spacing={1}>
              <i className="ri-stop-circle-line" style={{ fontSize: 18, color: theme.palette.warning.main }} />
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                <MT>Stopped</MT>
              </Typography>
            </Stack>
            <Typography variant="h5" fontWeight={700} color="warning.main">
              {totalVms - runningVms}
            </Typography>
          </CardContent>
        </Card>
      </Stack>

      {/* Breakdown by type donut chart */}
      {donutData.length > 0 && (
        <Card
          variant="outlined"
          sx={{
            borderRadius: 2,
            mb: 3,
            bgcolor: isDark ? alpha('#fff', 0.02) : alpha('#000', 0.01),
          }}
        >
          <CardContent sx={{ py: 2, px: 2.5 }}>
            <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 2 }}>
              <MT>Breakdown by Type</MT>
            </Typography>
            <Stack direction="row" alignItems="center" spacing={3}>
              {/* Donut */}
              <Box sx={{ width: 120, height: 120, flexShrink: 0 }}>
                <ChartContainer>
                  <PieChart>
                    <Pie
                      data={donutData}
                      cx="50%"
                      cy="50%"
                      innerRadius={32}
                      outerRadius={52}
                      paddingAngle={3}
                      dataKey="value"
                      strokeWidth={0}
                    >
                      {donutData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ChartContainer>
              </Box>

              {/* Legend */}
              <Stack spacing={1}>
                {donutData.map((entry, index) => {
                  const typeKey = Object.entries(TYPE_LABELS).find(([, v]) => v === entry.name)?.[0] || ''
                  return (
                    <Stack key={index} direction="row" alignItems="center" spacing={1}>
                      {TYPE_LOGOS[typeKey] ? (
                        <img src={TYPE_LOGOS[typeKey]} alt="" width={16} height={16} />
                      ) : (
                        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: entry.color, flexShrink: 0 }} />
                      )}
                      <Typography variant="caption" sx={{ fontWeight: 500 }}>
                        {entry.name}
                      </Typography>
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        ({entry.value})
                      </Typography>
                    </Stack>
                  )
                })}
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* Hypervisor list */}
      <Typography variant="subtitle2" fontWeight={600} sx={{ mb: 1.5 }}>
        <MT>Hypervisors</MT>
      </Typography>
      <Stack spacing={1.5}>
        <PagedRows items={externalHypervisors} testId="migration-hypervisors-pagination">{h => {
          const vms = h.vms ?? []
          const running = vms.filter(vm => isRunning(vm.status)).length
          const stopped = vms.length - running
          const typeColor = TYPE_COLORS[h.type] ?? '#888'
          const typeLabel = TYPE_LABELS[h.type] ?? h.type

          return (
            <Card
              key={h.id}
              variant="outlined"
              onClick={() => onHostClick?.({ type: 'ext', id: h.id })}
              sx={{
                borderRadius: 2,
                cursor: onHostClick ? 'pointer' : 'default',
                transition: 'border-color 0.15s, background 0.15s',
                '&:hover': onHostClick
                  ? {
                      borderColor: typeColor,
                      bgcolor: alpha(typeColor, 0.04),
                    }
                  : {},
              }}
            >
              <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
                <Stack direction="row" alignItems="center" spacing={1.5}>
                  {/* Type icon */}
                  <Box
                    sx={{
                      width: 32,
                      height: 32,
                      borderRadius: 1.5,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      bgcolor: alpha(typeColor, 0.12),
                      flexShrink: 0,
                    }}
                  >
                    {TYPE_LOGOS[h.type] ? (
                      <img src={TYPE_LOGOS[h.type]} alt="" width={18} height={18} />
                    ) : (
                      <i className="ri-server-line" style={{ fontSize: 16, color: typeColor }} />
                    )}
                  </Box>

                  {/* Name + type chip */}
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.25 }}>
                      <Typography
                        variant="body2"
                        fontWeight={600}
                        noWrap
                        sx={{ maxWidth: 200 }}
                      >
                        {h.name}
                      </Typography>
                      <Chip
                        label={typeLabel}
                        size="small"
                        sx={{
                          height: 18,
                          fontSize: 10,
                          fontWeight: 600,
                          bgcolor: alpha(typeColor, 0.12),
                          color: typeColor,
                          border: 'none',
                        }}
                      />
                    </Stack>

                    {/* VM stats */}
                    <Stack direction="row" spacing={1.5}>
                      <Stack direction="row" alignItems="center" spacing={0.5}>
                        <i
                          className="ri-stack-line"
                          style={{ fontSize: 12, opacity: 0.5 }}
                        />
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                          {moaviKo ? `VM ${vms.length}개` : `${vms.length} VM${vms.length !== 1 ? 's' : ''}`}
                        </Typography>
                      </Stack>

                      {vms.length > 0 && (
                        <>
                          {running > 0 && (
                            <Stack direction="row" alignItems="center" spacing={0.5}>
                              <Box
                                sx={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  bgcolor: theme.palette.success.main,
                                }}
                              />
                              <Typography variant="caption" sx={{ color: theme.palette.success.main }}>
                                {moaviKo ? `실행 중 ${running}` : `${running} running`}
                              </Typography>
                            </Stack>
                          )}
                          {stopped > 0 && (
                            <Stack direction="row" alignItems="center" spacing={0.5}>
                              <Box
                                sx={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  bgcolor: theme.palette.text.disabled,
                                }}
                              />
                              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                {moaviKo ? `중지됨 ${stopped}` : `${stopped} stopped`}
                              </Typography>
                            </Stack>
                          )}
                        </>
                      )}
                    </Stack>
                  </Box>

                  {/* Migration direction arrow + Proxmox logo */}
                  <Stack direction="row" alignItems="center" spacing={0.75} sx={{ flexShrink: 0 }}>
                    <i className="ri-arrow-right-line" style={{ fontSize: 14, opacity: 0.3 }} />
                    <img src="/images/proxmox-logo.svg" alt="Proxmox" width={16} height={16} style={{ opacity: 0.5 }} />
                  </Stack>

                  {/* Chevron */}
                  {onHostClick && (
                    <i
                      className="ri-arrow-right-s-line"
                      style={{ fontSize: 18, opacity: 0.4, flexShrink: 0 }}
                    />
                  )}
                </Stack>

                {/* VM list preview (max 5) */}
                {vms.length > 0 && (
                  <Box sx={{ mt: 1, pl: 6.5 }}>
                    {vms.slice(0, 5).map(vm => (
                      <Stack key={vm.vmid} direction="row" alignItems="center" spacing={0.75} sx={{ py: 0.25 }}>
                        <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: isRunning(vm.status) ? theme.palette.success.main : theme.palette.text.disabled, flexShrink: 0 }} />
                        <Typography variant="caption" noWrap sx={{ color: 'text.secondary', maxWidth: 200 }}>{vm.name}</Typography>
                      </Stack>
                    ))}
                    {vms.length > 5 && (
                      <Typography variant="caption" sx={{ color: 'text.disabled', pl: 1.75 }}>+{vms.length - 5} more</Typography>
                    )}
                  </Box>
                )}
              </CardContent>
            </Card>
          )
        }}</PagedRows>
      </Stack>

      </Collapse>
      {/* MOAVI: 원래 'Recent Migrations' 목록은 위 이관·복제 현황의 '최근 기록' 으로 */}
    </Box>
  )
}
