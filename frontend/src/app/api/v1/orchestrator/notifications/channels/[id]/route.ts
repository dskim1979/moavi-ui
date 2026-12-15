export const dynamic = "force-dynamic"
import { NextRequest, NextResponse } from 'next/server'

import { orchestratorFetch } from '@/lib/orchestrator'
import { relayOrchestratorError } from '@/lib/orchestrator/relayError'
import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { requireProviderTenant } from '@/lib/tenant'
import { withAudit } from '@/lib/audit/withAudit'

type Params = { params: Promise<{ id: string }> | { id: string } }

async function handlePut(request: NextRequest, { params }: Params) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  // Notifications are global and the tab is provider-only: a tenant admin
  // holds admin.settings too, and must not read the recipients or add a
  // channel that receives every tenant's alerts.
  const providerGate = await requireProviderTenant()
  if (providerGate) return providerGate

  const { id } = await params

  try {
    const body = await request.json()
    { // MOAVI: 국가용 ③ — 알림 채널 주소는 https 만
      const refusal = (await import('@/lib/moavi/peertls/url')).plaintextUrlInObject(body, '알림 채널 주소')
      if (refusal) return NextResponse.json({ error: refusal, code: 'PLAINTEXT_URL' }, { status: 400 })
    }

    const data = await orchestratorFetch(`/notifications/channels/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body
    })

    return NextResponse.json(data)
  } catch (error) {
    return relayOrchestratorError(error, 'Failed to update notification channel')
  }
}

async function handleDelete(_request: NextRequest, { params }: Params) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  const providerGate = await requireProviderTenant()
  if (providerGate) return providerGate

  const { id } = await params

  try {
    const data = await orchestratorFetch(`/notifications/channels/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    })

    return NextResponse.json(data)
  } catch (error) {
    return relayOrchestratorError(error, 'Failed to delete notification channel')
  }
}

export const PUT = withAudit({ category: 'alerts', resourceType: 'channel', resourceParam: 'id' }, handlePut)
export const DELETE = withAudit({ category: 'alerts', resourceType: 'channel', resourceParam: 'id' }, handleDelete)
