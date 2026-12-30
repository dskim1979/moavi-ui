'use client'

import { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'

import { Alert, AlertTitle, Box, Button, Skeleton, Typography } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useTranslations } from 'next-intl'

import { CephOsdFlagsDialog, useCephOsdFlags, type CephOsdFlagsState } from '@/components/ceph/CephOsdFlags'
import type { HealthTarget } from '@/lib/ceph/cephHealthLinks'
import { liveFingerprint } from '@/lib/ceph/live'
import { withMonDisk, withoutMonDisk } from '@/lib/ceph/monDisk'
import { cephSetupStep, osdHostCount } from '@/lib/ceph/setupProgress'
import { cephRatios } from '@/lib/ceph/thresholds'
import { useRBAC } from '@/contexts/RBACContext'
import type { CephInventory, CephRange } from '@/lib/ceph/types'

import CephDeployWizard, { type CephSetupResume } from './CephDeployWizard'
import CephHeader, { type HeaderCluster } from './CephHeader'
import type { RailFacts } from './HealthRail'
import CephOverview from './CephOverview'
import './cephOverview.css'
import { PveGlyph } from './provisionUi'
import { useCephInventory } from './hooks/useCephInventory'
import { useCephLive } from './hooks/useCephLive'
import { useRefreshCephHistory } from './hooks/useCephHistory'
import { useClusterHealthList, useRefreshClusterHealthList } from './hooks/useClusterHealthList'
import { useOsdLatencySessionBuffer } from './hooks/useOsdLatencySessionBuffer'
import { useOsdIoStore, type OsdIoStore } from './hooks/useOsdIoColumns'
import type { OsdLatencySeries } from './hooks/useCephOsdLatencySeries'
import { useCockpitLicense } from './hooks/useCockpitLicense'
import { useCockpitUrlState, type CockpitUrlState } from './hooks/useCockpitUrlState'
import { formatAge, healthDot, useNow } from './ui'

export interface CockpitConnection {
  id: string
  name: string
}

/** A health link that points at the host map of the overview (flags): `nonce` tells two clicks apart. */
export interface CockpitFocus {
  kind: 'flags'
  nonce: number
}

export interface CockpitTabProps {
  conn: string
  live: ReturnType<typeof useCephLive>
  inventory: ReturnType<typeof useCephInventory>
  url: CockpitUrlState
  enterprise: boolean
  ratios: { nearfull: number; full: number }
  focus: CockpitFocus | null
  osdFlags: CephOsdFlagsState
  /** Session latency points keep accumulating while the OSD card is folded. */
  latencyBuffer: OsdLatencySeries
  /** Keep IOPS and throughput curves across OSD card toggles. */
  ioStore?: OsdIoStore
  onNavigate: (target: HealthTarget) => void
}

const ALL_RANGES: CephRange[] = ['live', '1h', '24h', '7d', '30d']
/** Grey out figures that are no longer fresh, without hiding them. */
const STALE_SX = { opacity: 0.55, filter: 'grayscale(0.6)', transition: 'opacity 200ms, filter 200ms' } as const

/** The stack with a disk and a gauge around it: the picture of the empty cockpit. */
function EmptyIllustration() {
  const ring = (icon: string, pos: Record<string, number>) => (
    <Box
      sx={{
        position: 'absolute',
        ...pos,
        width: 36,
        height: 36,
        borderRadius: '50%',
        bgcolor: 'background.paper',
        border: '2px solid',
        borderColor: 'divider',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'text.disabled'
      }}
    >
      <i className={icon} style={{ fontSize: 17 }} aria-hidden />
    </Box>
  )

  return (
    <Box sx={{ position: 'relative', width: 112, height: 112, mb: 3 }}>
      <Box
        sx={{
          position: 'absolute',
          inset: 16,
          borderRadius: '50%',
          bgcolor: 'action.hover',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'text.disabled'
        }}
      >
        <i className='ri-stack-line' style={{ fontSize: 34 }} aria-hidden />
      </Box>
      {ring('ri-hard-drive-2-line', { top: 0, right: 4 })}
      {ring('ri-speed-line', { bottom: 2, left: 2 })}
    </Box>
  )
}

function EmptyState({
  cluster = false,
  candidates = [],
  onDeploy
}: {
  cluster?: boolean
  candidates?: CockpitConnection[]
  onDeploy?: (id: string) => void
}) {
  const t = useTranslations('cephCockpit')

  return (
    <Box
      data-testid='cockpit-empty'
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: cluster ? 360 : '60vh',
        textAlign: 'center',
        px: 2
      }}
    >
      <EmptyIllustration />
      <Typography variant='h6' fontWeight={700} sx={{ mb: 0.5 }}>
        {cluster ? t('empty.clusterTitle') : t('empty.title')}
      </Typography>
      <Typography variant='body2' color='text.secondary' sx={{ maxWidth: 440, mb: 3 }}>
        {cluster ? t('empty.clusterDescription') : t('empty.description')}
      </Typography>
      {!cluster && (
        <>
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              columnGap: 3,
              rowGap: 1,
              mb: 3.5,
              color: 'text.secondary'
            }}
          >
            {[
              { icon: 'ri-pie-chart-line', label: t('empty.hintOsds') },
              { icon: 'ri-line-chart-line', label: t('empty.hintLive') },
              { icon: 'ri-heart-pulse-line', label: t('empty.hintHealth') }
            ].map(f => (
              <Box key={f.icon} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <i className={f.icon} style={{ fontSize: 16 }} aria-hidden />
                <Typography variant='caption'>{f.label}</Typography>
              </Box>
            ))}
          </Box>
          {candidates.length > 0 && onDeploy && (
            <Box data-testid='deploy-candidates' sx={{ width: '100%', maxWidth: 440, mb: 3, textAlign: 'left' }}>
              <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>
                {t('provision.deploy.candidates')}
              </Typography>
              {candidates.map(c => (
                <Box
                  key={c.id}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    py: 0.75,
                    px: 1.25,
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: 1,
                    bgcolor: 'background.paper',
                    mb: 0.75
                  }}
                >
                  <PveGlyph status='unknown' />
                  <Typography variant='body2' fontWeight={600} sx={{ flex: 1, minWidth: 0 }} noWrap>
                    {c.name}
                  </Typography>
                  <Button
                    size='small'
                    variant='outlined'
                    startIcon={<img src='/images/ceph-logo.svg' alt='' width={14} height={14} />}
                    onClick={() => onDeploy(c.id)}
                  >
                    {t('provision.deploy.deploy')}
                  </Button>
                </Box>
              ))}
            </Box>
          )}
          <Button variant='outlined' size='small' component={Link} href='/storage/overview'>
            {t('empty.storages')}
          </Button>
        </>
      )}
    </Box>
  )
}

/** A PVE cluster without Ceph, picked in the cluster list (ui#1450): what deploying does, and the button to start. */
function NotDeployed({ cluster, onDeploy }: { cluster: CockpitConnection; onDeploy: () => void }) {
  const t = useTranslations('cephCockpit.provision.deploy')

  return (
    <Box
      data-testid='cockpit-not-deployed'
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '60vh',
        textAlign: 'center',
        px: 2
      }}
    >
      <EmptyIllustration />
      <Typography variant='h6' fontWeight={700} sx={{ mb: 0.5 }}>
        {t('notDeployedTitle', { cluster: cluster.name })}
      </Typography>
      <Typography variant='body2' color='text.secondary' sx={{ maxWidth: 480, mb: 3 }}>
        {t('notDeployedHelp')}
      </Typography>
      <Button
        variant='contained'
        startIcon={<img src='/images/ceph-logo.svg' alt='' width={16} height={16} />}
        onClick={onDeploy}
      >
        {t('deploy')}
      </Button>
    </Box>
  )
}

function StaleBanner({ since }: { since: number | null }) {
  const t = useTranslations('cephCockpit')
  const now = useNow()

  return (
    <Alert severity='warning' icon={<i className='ri-wifi-off-line' />} data-testid='cockpit-stale' sx={{ mb: 2 }}>
      <AlertTitle sx={{ mb: 0 }}>{t('stale.title')}</AlertTitle>
      {since !== null && t('stale.body', { age: formatAge(t, now - since) })}
    </Alert>
  )
}

/** The summary of the opened rail, from the inventory; none before its first read. */
function railFactsOf(inv: CephInventory | null | undefined): RailFacts | null {
  if (!inv?.osds || !inv.monitors || !inv.managers || !inv.pgs) return null
  return {
    monitors: { inQuorum: inv.monitors.inQuorum ?? 0, total: inv.monitors.total ?? 0 },
    managers: { active: !!inv.managers.active, standbys: inv.managers.standbys?.length ?? 0 },
    osds: { up: inv.osds.up ?? 0, in: inv.osds.in ?? 0, total: inv.osds.total ?? 0 },
    pgs: {
      clean: (inv.pgs.states ?? []).filter(st => st.state_name === 'active+clean').reduce((n, st) => n + st.count, 0),
      total: inv.pgs.total ?? 0
    }
  }
}

function BodySkeleton() {
  return (
    <Box sx={{ display: 'grid', gap: 2 }} aria-busy='true'>
      <Skeleton variant='rounded' height={128} />
      <Skeleton variant='rounded' height={336} />
      <Skeleton variant='rounded' height={316} />
    </Box>
  )
}

export default function CephCockpit({
  connections,
  candidates = [],
  onConnectionsChanged
}: {
  connections: CockpitConnection[]
  /** The PVE connections without Ceph, where the deploy wizard can install it (ui#1450). */
  candidates?: CockpitConnection[]
  /** A cluster got Ceph: the page rereads its connection lists. */
  onConnectionsChanged?: () => void
}) {
  const t = useTranslations('cephCockpit')
  const theme = useTheme()
  const url = useCockpitUrlState()
  const { enterprise, resolved: licenseResolved } = useCockpitLicense()

  const ids = useMemo(() => connections.map(c => c.id), [connections])
  const healthList = useClusterHealthList(ids)
  const refreshHealthList = useRefreshClusterHealthList()
  const refreshHistory = useRefreshCephHistory()
  const visible = useMemo(() => connections.filter(c => !healthList[c.id]?.absent), [connections, healthList])
  const conn = visible.some(c => c.id === url.conn) ? url.conn : (visible[0]?.id ?? null)
  // A cluster without Ceph picked in the list (ui#1450): nothing of Ceph is read there.
  const notDeployed = visible.length > 0 ? (candidates.find(c => c.id === url.conn) ?? null) : null
  const dataConn = notDeployed ? null : conn

  const liveRead = useCephLive(dataConn, true)
  // The inventory reloads on the structure of the Live read, without the MON_DISK_* checks: Ceph cites one monitor at a time there,
  // so they change on every poll. The cockpit shows them rebuilt from the free space of every monitor (inventory.monDisk).
  const inventory = useCephInventory(dataConn, liveRead.live ? liveFingerprint(withoutMonDisk(liveRead.live)) : null)
  const monDisk = inventory.inventory?.monDisk
  const live = useMemo(
    () => ({ ...liveRead, live: liveRead.live ? withMonDisk(liveRead.live, monDisk) : null }),
    [liveRead, monDisk]
  )
  const ioStore = useOsdIoStore()
  const latencyBuffer = useOsdLatencySessionBuffer(
    dataConn,
    inventory.inventory,
    inventory.lastOkAt,
    licenseResolved && !enterprise
  )
  const hasData = live.live !== null || inventory.inventory !== null
  const osdFlags = useCephOsdFlags(dataConn, hasData)
  const [flagsOpen, setFlagsOpen] = useState(false)
  const [focus, setFocus] = useState<CockpitFocus | null>(null)
  const [deploying, setDeploying] = useState<{ initialId?: string; resume?: CephSetupResume } | null>(null)
  const { hasPermission } = useRBAC()
  // Initialized but without OSD or pool, Ceph stores nothing guests can use: whoever manages storage is offered to finish (ui#1450).
  const setupStep = hasPermission('storage.admin') ? cephSetupStep(inventory.inventory) : null

  const { set } = url
  const navigate = useCallback(
    (target: HealthTarget) => {
      set({ tab: target.tab, filter: target.filter, item: target.item ?? null })
      if (target.focus) {
        const kind = target.focus

        setFocus(prev => ({ kind, nonce: (prev?.nonce ?? 0) + 1 }))
      }
    },
    [set]
  )

  const wizard = deploying && (
    <CephDeployWizard
      open
      candidates={candidates}
      initialId={deploying.initialId}
      resume={deploying.resume}
      onClose={() => {
        setDeploying(null)
        if (deploying.resume) inventory.reload()
      }}
      onInitialized={() => onConnectionsChanged?.()}
      onOpenCluster={id => {
        onConnectionsChanged?.()
        set({ conn: id })
      }}
    />
  )
  if (visible.length === 0) {
    return (
      <>
        <EmptyState candidates={candidates} onDeploy={id => setDeploying({ initialId: id })} />
        {wizard}
      </>
    )
  }

  const railFacts = railFactsOf(inventory.inventory)
  const clusters: HeaderCluster[] = [
    ...visible.map(c => ({
      id: c.id,
      name: c.name,
      // The selected cluster follows the Live read, the others keep their reading from the opening.
      state: healthDot(c.id === conn && live.live ? live.live.health.status : healthList[c.id]?.status)
    })),
    // After them, the PVE clusters Ceph can be deployed on.
    ...candidates.map(c => ({ id: c.id, name: c.name, state: 'muted' as const, notDeployed: true }))
  ]
  // Only a failing Live read means the cluster is unreachable: banner and greyed figures.
  // An inventory that alone fails to refresh is a quiet note in the header.
  // MOAVI: one missed read is not an outage, the banner waits for several in a row.
  const stale = live.error !== null && !live.transient && hasData
  const inventoryStaleSince = !stale && inventory.stale ? inventory.lastOkAt : null
  const lastOkAt = live.lastOkAt ?? inventory.lastOkAt
  const failed = !hasData && (live.error !== null || inventory.error !== null)
  // A 404 on either read means the cluster runs no Ceph (hasCeph:false); data already shown wins.
  const absent = (live.absent || inventory.absent) && !hasData
  const ratios = cephRatios()
  const refresh = () => {
    live.refresh()
    inventory.reload()
    refreshHealthList()
    refreshHistory()
  }

  const ready = !notDeployed && !absent && !failed && hasData && !!conn
  const header = (
    <CephHeader
      clusters={clusters}
      conn={notDeployed?.id ?? conn}
      onConn={id => set({ conn: id })}
      lastOkAt={lastOkAt}
      range={enterprise ? url.range : 'live'}
      ranges={enterprise ? ALL_RANGES : ['live']}
      onRange={range => set({ range })}
      liveState={live.live && !live.stale ? 'ok' : 'muted'}
      inventoryStaleSince={inventoryStaleSince}
      onRefresh={refresh}
      onFlags={ready && !osdFlags.forbidden ? () => setFlagsOpen(true) : undefined}
      onLogs={
        ready
          ? () => {
              if (url.tab === 'logs' && !url.item) document.getElementById('ceph-logs')?.scrollIntoView?.({ block: 'start' })
              else navigate({ tab: 'logs' })
            }
          : undefined
      }
    />
  )

  let body
  if (notDeployed) {
    body = <NotDeployed cluster={notDeployed} onDeploy={() => setDeploying({ initialId: notDeployed.id })} />
  } else if (absent) {
    body = <EmptyState cluster />
  } else if (failed) {
    body = (
      <Alert
        severity='error'
        data-testid='cockpit-error'
        action={
          <Button color='inherit' size='small' onClick={refresh}>
            {t('error.retry')}
          </Button>
        }
      >
        {t('error.title')}
      </Alert>
    )
  } else if (!hasData || !conn) {
    body = <BodySkeleton />
  } else {
    body = (
      <>
        {stale && <StaleBanner since={lastOkAt} />}
        {setupStep && (
          <Alert
            severity='info'
            data-testid='setup-banner'
            sx={{ mb: 2, flex: 'none' }}
            action={
              <Button
                color='inherit'
                size='small'
                onClick={() =>
                  setDeploying({
                    resume: {
                      connId: conn,
                      name: visible.find(c => c.id === conn)?.name ?? conn,
                      step: setupStep,
                      // An offline node has no disk to read: it is left out, like in the deploy check. Listed by name, as Proxmox lists them in no order.
                      nodes: (inventory.inventory?.pveNodes ?? [])
                        .filter(n => (inventory.inventory?.pveNodeStatus?.[n] ?? 'online') === 'online')
                        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
                      osdHosts: osdHostCount(inventory.inventory)
                    }
                  })
                }
              >
                {t('provision.deploy.finish.action')}
              </Button>
            }
          >
            {t(`provision.deploy.finish.${setupStep}`)}
          </Alert>
        )}
        <Box data-testid='cockpit-body' data-stale={stale ? 'true' : 'false'} sx={stale ? STALE_SX : undefined}>
          <CephOverview
            key={conn}
            conn={conn}
            live={live}
            inventory={inventory}
            url={url}
            enterprise={enterprise}
            ratios={ratios}
            focus={focus}
            osdFlags={osdFlags}
            latencyBuffer={latencyBuffer}
            ioStore={ioStore}
            onNavigate={navigate}
            onFlags={() => setFlagsOpen(true)}
            facts={railFacts}
          />
        </Box>
      </>
    )
  }

  // The wizard keeps the same place as on the empty page: a cluster it initialized joins the cockpit without remounting it.
  return (
    <>
      <Box data-testid='cockpit-root' className='cephA' data-ceph-dark={theme.palette.mode === 'dark'}>
        {header}
        {body}
        <CephOsdFlagsDialog
          open={flagsOpen}
          onClose={() => setFlagsOpen(false)}
          flags={osdFlags.flags}
          loading={osdFlags.loading}
          toggling={osdFlags.toggling}
          onToggle={osdFlags.toggle}
          hostFlags={osdFlags.hostFlags}
          osdFlags={osdFlags.osdFlags}
          onToggleHost={osdFlags.toggleHost}
          writeError={osdFlags.writeError}
          onClearWriteError={osdFlags.clearWriteError}
        />
      </Box>
      {wizard}
    </>
  )
}
