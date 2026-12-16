import { useEffect } from 'react'

import { onChangesSaved, watchSaves } from '@/lib/changes/refreshAfterSave'

import { useSWRFetch } from './useSWRFetch'
import { useRefreshInterval } from './useRefreshInterval'

/** Fetch again as soon as something is saved through MOAVI — the engine has recorded it by then */
function useRefreshOnSave(mutate: () => unknown) {
  useEffect(() => {
    watchSaves()

    return onChangesSaved(() => void mutate())
  }, [mutate])
}

export function useChanges(params?: {
  limit?: number
  offset?: number
  resourceType?: string
  connectionId?: string
  action?: string
  resourceId?: string
  node?: string
  from?: string
  to?: string
}) {
  const refreshInterval = useRefreshInterval(30000)
  const searchParams = new URLSearchParams()

  if (params?.limit) searchParams.set('limit', String(params.limit))
  if (params?.offset) searchParams.set('offset', String(params.offset))
  if (params?.resourceType) searchParams.set('resourceType', params.resourceType)
  if (params?.connectionId) searchParams.set('connectionId', params.connectionId)
  if (params?.action) searchParams.set('action', params.action)
  if (params?.resourceId) searchParams.set('resourceId', params.resourceId)
  if (params?.node) searchParams.set('node', params.node)
  if (params?.from) searchParams.set('from', params.from)
  if (params?.to) searchParams.set('to', params.to)

  const query = searchParams.toString()

  const res = useSWRFetch(`/api/v1/changes${query ? `?${query}` : ''}`, { refreshInterval })

  useRefreshOnSave(res.mutate)

  return res
}

export function useRecentChanges(limit = 10) {
  const refreshInterval = useRefreshInterval(60000)

  const res = useSWRFetch(`/api/v1/changes/recent?limit=${limit}`, { refreshInterval })

  useRefreshOnSave(res.mutate)

  return res
}
