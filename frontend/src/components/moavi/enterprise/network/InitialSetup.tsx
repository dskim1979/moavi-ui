'use client'

import { useContext, useState } from 'react'
import { Box, Button } from '@mui/material'
import { useTranslations } from 'next-intl'
import type { ZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import { useMicrosegClusterWrite, useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import ZoneDialog from '@/app/(dashboard)/automation/network/components/microseg/ZoneDialog'
import AssignGuestsDialog from '@/app/(dashboard)/automation/network/components/microseg/AssignGuestsDialog'
import { zoneGateOf } from '@/app/(dashboard)/automation/network/components/microseg/zoneGate'
import { ZoneStateConfirm } from '@/app/(dashboard)/automation/network/components/microseg/ZonePanelActions'
import { AdminContext } from './NetworkShell'
import { NetPanel, netRow, netCard, netBorder } from './NetPanels'
import DecisionList, { type DecisionProps } from './DecisionList'
import type { PolicyMap } from './blastPolicy'

export default function InitialSetup({
  edits,
  map,
  decisions,
  finish,
}: {
  edits: ZoneEdits
  map: PolicyMap
  decisions: DecisionProps
  finish: () => void
}) {
  const t = useTranslations('networkAdmin')
  const admin = useContext(AdminContext)!
  const { canWrite } = useMicrosegWrite()
  const { canWriteSome } = useMicrosegClusterWrite()
  const { policy, connectionId, clusterName } = edits
  const { reloadPolicy, onOpenPlan } = decisions
  const [dialog, setDialog] = useState('')
  const [ready, setReady] = useState(false)
  const close = () => setDialog('')
  const z = map.zones[0]
  const count = z ? map.members.get(z.id)?.length : 0
  const step = !z || !count ? 0 : z.state === 'disabled' ? 1 : z.state === 'enforce' ? 4 : ready ? 3 : 2
  const help = ['assignHelp', 'watchHelp', 'allowHelp', 'checkHelp']
  const inventory = z
    ? map.members
        .get(z.id)
        ?.map((m) => m.guest)
        .filter(Boolean)
    : map.unassigned
  const steps = ['newZone', 'observeStep', 'allowStep', 'enforceStep']
  return (
    <NetPanel title={t('setup') + '　' + step + ' / 4'} icon='shield-check-line' action={<Button onClick={finish}>{t('skip')} →</Button>}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: '34% minmax(0,1fr)' }, minHeight: { md: 570 } }}>
        <Box sx={{ bgcolor: 'action.hover', borderRight: netBorder, display: 'grid', gap: 2, p: { xs: 3, md: 9 }, alignContent: 'center' }}>
          <Box sx={{ fontSize: 13, color: 'text.secondary', mb: 3 }}>
            {t('newZone')} · {t('members')} {decisions.known ? decisions.guests.length : '—'} · {t('rules')} {policy.flows.length}
          </Box>
          {steps.map((key, i) => (
            <Box
              key={key}
              sx={{
                ...netRow,
                position: 'relative',
                flexWrap: 'nowrap',
                gap: 3,
                minHeight: { md: 98 },
                fontWeight: 700,
                color: step === i ? 'primary.main' : 'text.secondary',
              }}
            >
              <Box
                sx={{
                  minWidth: 32,
                  lineHeight: '32px',
                  borderRadius: '50%',
                  textAlign: 'center',
                  border: 1,
                  bgcolor: i === step ? 'primary.main' : 'background.paper',
                  color: i === step ? 'primary.contrastText' : 'text.secondary',
                }}
              >
                {step > i ? '✓' : i + 1}
              </Box>
              <Box>
                {t(key)}
                <Box sx={{ display: { xs: 'none', sm: 'block' }, mt: 1, color: 'text.secondary', fontSize: 13, fontWeight: 400 }}>
                  {t(help[i])}
                </Box>
              </Box>
              {i < 3 && (
                <Box
                  aria-hidden
                  sx={{ display: { xs: 'none', md: 'block' }, position: 'absolute', left: 16, top: 70, height: 64, borderLeft: netBorder }}
                />
              )}
            </Box>
          ))}
        </Box>
        <Box sx={{ display: 'grid', minWidth: 0, alignContent: 'center', justifyItems: 'start', p: { xs: 3, md: '10%' }, gap: 4 }}>
          <Box sx={{ fontWeight: 700, color: 'primary.main' }}>
            {t('level', { count: Math.min(4, step + 1) })} · {t(steps[Math.min(step, 3)])}
          </Box>
          <Box
            sx={{
              ...netCard,
              ...netRow,
              gap: 4,
              width: '100%',
              p: 4,
              minHeight: 156,
              bgcolor: 'action.hover',
              backgroundImage: 'radial-gradient(var(--mui-palette-divider) 1px, transparent 1px)',
              backgroundSize: '16px 16px',
              fontSize: 14,
              justifyContent: 'center',
            }}
          >
            <Box sx={{ display: 'grid', gap: 2 }}>
              {inventory?.slice(0, 2).map(
                (g) =>
                  g && (
                    <Box key={g.connectionId + g.type + g.vmid} sx={{ ...netCard, ...netRow, p: 2.5 }}>
                      <i className='ri-computer-line' /> {g.name || g.vmid}
                    </Box>
                  )
              )}
              {!inventory?.length && (
                <Box sx={{ ...netCard, p: 2 }}>
                  <i className='ri-computer-line' /> VM
                </Box>
              )}
            </Box>
            <i className='ri-arrow-right-line' />
            <Box sx={{ ...netCard, p: 4, borderColor: 'primary.main', color: 'primary.main', fontWeight: 700, textAlign: 'center' }}>
              <i className='ri-layout-grid-line' />
              <br />
              {z?.name ?? t('newZone')}
            </Box>
          </Box>
          <Box sx={{ fontSize: 21, fontWeight: 750 }}>{t('guide')}</Box>
          <Box color='text.secondary'>
            {t('setupHint')} {t('observeHint')}
          </Box>
          {!z && (
            <Button variant='contained' disabled={!canWrite} onClick={() => setDialog('create')}>
              ＋ {t('newZone')}
            </Button>
          )}
          {z && (
            <>
              <Box sx={netRow}>
                <Button disabled={!canWriteSome} onClick={() => setDialog('assign')}>
                  {t('addVm')}
                </Button>
                {policy.pending_changes && (
                  <Button variant='contained' onClick={onOpenPlan}>
                    {t('review')}
                  </Button>
                )}
                {step === 1 && !policy.pending_changes && (
                  <Button variant='contained' disabled={!canWrite} onClick={() => setDialog('observe')}>
                    {t('observeStep')}
                  </Button>
                )}
                {step === 2 && (
                  <>
                    <Button disabled={!canWrite} onClick={() => admin.request('create')}>
                      {t('create')}
                    </Button>
                    <Button variant='outlined' onClick={() => setReady(true)}>
                      {t('enforceStep')} →
                    </Button>
                  </>
                )}
                {step === 3 && !policy.pending_changes && (
                  <Button disabled={!canWrite} variant='contained' onClick={() => setDialog('enforce')}>
                    {t('enforceStep')}
                  </Button>
                )}
                {step === 4 && (
                  <Button variant='contained' onClick={finish}>
                    {t('blast')} →
                  </Button>
                )}
              </Box>
              {step === 2 && (
                <Box sx={{ width: '100%', maxHeight: 340, overflowY: 'auto' }}>
                  <DecisionList {...decisions} />
                </Box>
              )}
            </>
          )}
        </Box>
      </Box>
      {dialog === 'create' && (
        <ZoneDialog
          zone={null}
          connectionId={connectionId}
          readyAfterHours={edits.readyAfterHours}
          flows={policy.flows}
          policy={policy}
          clusterName={clusterName}
          gate={zoneGateOf(edits, close)}
          onClose={close}
          onSave={async (values, created) => {
            await edits.saveZone(null, values, created)
            setDialog('assign')
          }}
        />
      )}
      {z && dialog === 'assign' && (
        <AssignGuestsDialog
          open
          zone={z}
          policy={policy}
          connectionId={connectionId}
          clusterIds={decisions.clusterIds ?? [connectionId]}
          clusterName={clusterName}
          reloadPolicy={reloadPolicy}
          onClose={close}
        />
      )}
      {z && (dialog === 'observe' || dialog === 'enforce') && <ZoneStateConfirm zone={z} state={dialog} edits={edits} onClose={close} />}
    </NetPanel>
  )
}
