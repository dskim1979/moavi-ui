import { NextRequest, NextResponse } from 'next/server'

import { PERMISSIONS } from "@/lib/rbac"
import { orchestratorHeaders } from "@/lib/orchestrator/headers"
import { guardProviderInfra } from '@/lib/firewall/providerInfraGuard'
import { withAudit } from '@/lib/audit/withAudit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ORCHESTRATOR_URL = process.env.ORCHESTRATOR_URL || 'http://localhost:8080'

// GET /api/v1/cve/{connectionId}?node=xxx — proxy to orchestrator
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ connectionId: string }> }
) {
  try {
    const { connectionId } = await params

    // The CVE posture of the cluster's nodes is the owner's business: an IaaS
    // tenant renting a vDC slice of it gets 404, another tenant too.
    const denied = await guardProviderInfra(connectionId, PERMISSIONS.NODE_VIEW)
    if (denied) return denied

    const { searchParams } = new URL(request.url)
    const node = searchParams.get('node')

    let url = `${ORCHESTRATOR_URL}/api/v1/cve/${encodeURIComponent(connectionId)}`
    if (node) {
      url += `?node=${encodeURIComponent(node)}`
    }

    const response = await fetch(url, {
      headers: await orchestratorHeaders({ 'Content-Type': 'application/json' }),
    })

    const data = await response.json()

    if (!response.ok) {
      return NextResponse.json(
        { error: data.error || 'Failed to get CVE scan results' },
        { status: response.status }
      )
    }

    return NextResponse.json(data)
  } catch (error: any) {
    console.error('Error fetching CVEs:', error)
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    )
  }
}

// POST /api/v1/cve/{connectionId} — force scan (proxy to orchestrator /scan)
// MOAVI: 검사를 새로 돌리는 것은 노드의 패키지를 다시 읽게 하는 실행 작업 — 보기 권한이 아니라 노드 관리 권한(node.manage), 감사 기록(실행)
async function handlePost(
  request: NextRequest,
  { params }: { params: Promise<{ connectionId: string }> }
) {
  try {
    const { connectionId } = await params

    // The CVE posture of the cluster's nodes is the owner's business: an IaaS
    // tenant renting a vDC slice of it gets 404, another tenant too.
    const denied = await guardProviderInfra(connectionId, PERMISSIONS.NODE_MANAGE)
    if (denied) return denied

    const { searchParams } = new URL(request.url)
    const node = searchParams.get('node')

    let url = `${ORCHESTRATOR_URL}/api/v1/cve/${encodeURIComponent(connectionId)}/scan`
    if (node) {
      url += `?node=${encodeURIComponent(node)}`
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: await orchestratorHeaders({ 'Content-Type': 'application/json' }),
    })

    const data = await response.json()

    if (!response.ok) {
      return NextResponse.json(
        { error: data.error || 'Failed to scan for CVEs' },
        { status: response.status }
      )
    }

    return NextResponse.json(data)
  } catch (error: any) {
    console.error('Error scanning CVEs:', error)
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    )
  }
}

export const POST = withAudit({ category: 'security', action: 'execute', resourceType: 'cve_scan', resourceParam: 'connectionId' }, handlePost)
