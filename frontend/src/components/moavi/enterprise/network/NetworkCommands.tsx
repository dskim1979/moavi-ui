'use client'

import { useContext, useEffect } from 'react'
import { Alert } from '@mui/material'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import type { MicrosegSubTabProps } from '@/app/(dashboard)/automation/network/components/microseg/microsegTabTypes'
import { useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import { useZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import { useFlowEditor } from '@/app/(dashboard)/automation/network/components/microseg/ZonePanelActions'
import { useResolveSuggestions } from '@/app/(dashboard)/automation/network/components/microseg/observationParts'
import MoaviPathSearch from './MoaviPathSearch'
import { AdminContext } from './NetworkShell'

export default function NetworkCommands(props: MicrosegSubTabProps) {
  const { command, request } = useContext(AdminContext)!
  const { connectionId, policy, reloadPolicy, onOpenPlan, goToSubTab } = props
  const { canWrite } = useMicrosegWrite()
  const edits = useZoneEdits(props)
  const { create, dialogs } = useFlowEditor(edits)
  const observed = useMicrosegSuggestions(command === 'path' ? connectionId : null, { status:'pending', limit:200 })
  const actions = useResolveSuggestions(connectionId, policy.version, reloadPolicy, observed.reload)
  useEffect(() => {
    if (command === 'create' || command === 'plan') {
      if (command === 'plan') onOpenPlan()
      else if (canWrite) create({})
      request(null)
    }
  }, [command, canWrite, create, onOpenPlan, request])
  return <>
    {canWrite && dialogs}
    {actions.failure && <Alert severity='error' onClose={actions.clearFailure}>{actions.failure}</Alert>}
    {command === 'path' && <MoaviPathSearch zones={policy.zones} flows={policy.flows} suggestions={observed.data}
      canWrite={canWrite} onResolve={async ids => !!(await actions.resolve(ids,'accept'))?.resolved}
      onOpenPolicy={() => { request(null); goToSubTab('policy') }} onClose={() => request(null)} />}
  </>
}
