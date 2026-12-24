import { useEffect } from 'react'

import useSWR from 'swr'
import { dequal } from 'dequal'

import { onChangesSaved, watchSaves } from '@/lib/changes/refreshAfterSave'

import { fetcher, useSWRFetch } from './useSWRFetch'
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

/** The engine returns at most this many records per request. */
export const CHANGES_PAGE_SIZE = 500

/** Most records the journal screen loads; older ones are left out (and said so). */
export const CHANGES_MAX_RECORDS = 5000

export interface AllChangesResponse {
  data: any[]
  /** Records the engine holds (every tenant, before the per-tenant filter). */
  total: number
  /** More records exist than {@link CHANGES_MAX_RECORDS}: the oldest are not loaded. */
  truncated: boolean
}

/**
 * Every page of the change journal, newest first, up to `max` records. A
 * single request is capped by the engine, so the list, the period filter,
 * the activity bars and the CSV would otherwise silently miss older records.
 */
export async function fetchAllChanges(max = CHANGES_MAX_RECORDS, get: (url: string) => Promise<any> = fetcher): Promise<AllChangesResponse> {
  const data: any[] = []
  let total = 0
  let offset = 0

  // Offsets advance by the page size, not by the rows returned: the API route
  // drops other tenants' records from each page after the engine counted them.
  do {
    const limit = Math.min(CHANGES_PAGE_SIZE, max - offset)
    const page = await get(`/api/v1/changes?limit=${limit}&offset=${offset}`)
    const rows: any[] = Array.isArray(page?.data) ? page.data : []

    data.push(...rows)
    total = Number(page?.total) || 0
    offset += limit

    // An engine without `total`: nothing tells how far to page.
    if (!total) break
  } while (offset < total && offset < max)

  return { data, total: Math.max(total, data.length), truncated: total > offset && offset >= max }
}

export function useAllChanges(max = CHANGES_MAX_RECORDS) {
  const refreshInterval = useRefreshInterval(30000)
  const res = useSWR<AllChangesResponse>(['changes-all', max], () => fetchAllChanges(max), { compare: dequal, refreshInterval })

  useRefreshOnSave(res.mutate)

  return res
}
