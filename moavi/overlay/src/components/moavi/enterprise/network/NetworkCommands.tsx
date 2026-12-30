'use client'

import { useContext, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { NetDialog } from './NetPanels'
import PendingChangesBar from '@/app/(dashboard)/automation/network/components/microseg/PendingChangesBar'
import { Alert, Box, Button } from '@mui/material'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { MicrosegSubTabProps } from '@/app/(dashboard)/automation/network/components/microseg/microsegTabTypes'
import { useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import { useZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import { useFlowEditor } from '@/app/(dashboard)/automation/network/components/microseg/ZonePanelActions'
import { useResolveSuggestions } from '@/app/(dashboard)/automation/network/components/microseg/observationParts'
import MoaviPathSearch from './MoaviPathSearch'
import { AdminContext } from './NetworkShell'

export default function NetworkCommands(props: MicrosegSubTabProps) {
  const t = useTranslations('networkAdmin')
  const n = useTranslations('networkLayout')
  const { command, request } = useContext(AdminContext)!
  const { connectionId, policy, reloadPolicy, onOpenPlan, goToSubTab } = props
  const { canWrite } = useMicrosegWrite()
  const edits = useZoneEdits(props)
  const { create, dialogs } = useFlowEditor(edits)
  const observed = useMicrosegSuggestions(command === 'path' ? connectionId : null, { status: 'pending', limit: 200 })
  const actions = useResolveSuggestions(connectionId, policy.version, reloadPolicy, observed.reload)
  useEffect(() => {
    if (command === 'create') {
      if (canWrite) create({})
      request(null)
    }
  }, [command, canWrite, create, request])
  return (
    <>
      {canWrite && dialogs}
      {command === 'plan' && (
        <NetDialog open title={t('pending')} close={() => request(null)}>
          <Box sx={{ '& .MuiAlert-root': { flexWrap: 'wrap' }, '& .MuiAlert-action': { p: 1 } }}>
            {policy.pending_changes ? (
              <PendingChangesBar
                connectionId={connectionId}
                policy={policy}
                clusterName={props.clusterName}
                onOpenPlan={() => {
                  request(null)
                  onOpenPlan()
                }}
              />
            ) : (
              t('emptyDraft')
            )}
          </Box>
          <Button
            onClick={() => {
              request(null)
              goToSubTab('history')
            }}
          >
            {n('history')} ›
          </Button>
        </NetDialog>
      )}
      {actions.failure && (
        <Alert severity='error' onClose={actions.clearFailure}>
          {actions.failure}
        </Alert>
      )}
      {command === 'path' && (
        <MoaviPathSearch
          zones={policy.zones}
          flows={policy.flows}
          suggestions={observed.data}
          canWrite={canWrite}
          onResolve={async (ids) => !!(await actions.resolve(ids, 'accept'))?.resolved}
          onOpenPolicy={() => {
            request(null)
            goToSubTab('policy')
          }}
          onClose={() => request(null)}
        />
      )}
    </>
  )
}
