// GET/PUT /api/v1/compliance/policies
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'

import { checkPermission, PERMISSIONS } from '@/lib/rbac'
import { authOptions } from '@/lib/auth/config'
import { demoResponse } from '@/lib/demo/demo-api'
import {
  AUDIT_RETENTION_MIN_DAYS,
  E_AUDIT_RETENTION_TOO_SHORT,
  getSecurityPolicies,
  updateSecurityPolicies,
} from '@/lib/compliance/policies'
import { audit } from '@/lib/audit'
import { getCurrentTenantId } from '@/lib/tenant'
import { DEFAULT_TENANT_ID } from '@/lib/tenant/constants'
import { withAudit } from '@/lib/audit/withAudit'
import {
  collectionSettingsToPolicyFields,
  E_COLLECTION_SETTINGS_INVALID,
  parseCollectionSettingsPatch,
} from '@/lib/compliance/collectionSettings'
import { getCollectionSettings, saveCollectionSettings } from '@/lib/compliance/collectionSettingsStore'

export const runtime = 'nodejs'

const E_POLICY_PROVIDER_ONLY = 'E_POLICY_PROVIDER_ONLY'

export async function GET(req: Request) {
  const demo = demoResponse(req)
  if (demo) return demo

  try {
    const denied = await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)
    if (denied) return denied

    const tenantId = await getCurrentTenantId()
    const policies = await getSecurityPolicies(tenantId)
    // The compliance collection settings ride along: one Policies form, one save.
    const collection = collectionSettingsToPolicyFields(await getCollectionSettings(tenantId))
    return NextResponse.json({ data: { ...policies, ...collection } })
  } catch (e: any) {
    console.error('Error fetching security policies:', e)
    return NextResponse.json({ error: e?.message || 'Internal server error' }, { status: 500 })
  }
}

async function handlePut(req: Request) {
  const demo = demoResponse(req)
  if (demo) return demo

  try {
    const denied = await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE)
    if (denied) return denied

    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    const tenantId = await getCurrentTenantId()
    // MOAVI: 보안 정책은 설치 전체에 한 행(기본 테넌트) — 다른 테넌트로 바꿔 들어와 저장하면 아무것도 바뀌지 않는데 성공으로 보였음
    if (tenantId !== DEFAULT_TENANT_ID) {
      const en = (await import('@/lib/moavi/i18n')).requestIsEnglish(req)
      return NextResponse.json(
        {
          error: en
            ? 'Security policies apply to the whole installation and can only be changed in the default (provider) tenant.'
            : '보안 정책은 설치 전체에 적용되므로 기본(provider) 테넌트에서만 바꿀 수 있습니다.',
          code: E_POLICY_PROVIDER_ONLY,
        },
        { status: 409 },
      )
    }
    const body = await req.json()
    // MOAVI: 국가용 보안요구사항 범위(2.1.1) — 범위 밖이면 저장하지 않음, 감사에는 바뀐 항목의 전·후 값(7.1.1)
    const moaviNational = await import('@/lib/moavi/auth/national')
    const moaviRangeError = moaviNational.nationalPolicyError(body, (await import('@/lib/moavi/i18n')).requestIsEnglish(req))
    if (moaviRangeError) return NextResponse.json({ error: moaviRangeError, code: 'E_POLICY_RANGE' }, { status: 400 })
    const moaviBefore = await getSecurityPolicies(tenantId).catch(() => null)
    // Checked before anything is written: a refused value saves nothing.
    const collectionPatch = parseCollectionSettingsPatch(body)
    const updated = await updateSecurityPolicies(body, session.user.id, tenantId)
    const collection = collectionPatch
      ? await saveCollectionSettings(tenantId, collectionPatch)
      : await getCollectionSettings(tenantId)

    await audit({
      action: 'update',
      category: 'security',
      resourceType: 'security_policies',
      resourceId: 'default',
      resourceName: 'Security Policies',
      details: { changes: moaviNational.policyChanges((moaviBefore || {}) as any, updated as any) }, // MOAVI: 바뀐 항목의 전·후 값
    })

    return NextResponse.json({ data: { ...updated, ...collectionSettingsToPolicyFields(collection) } })
  } catch (e: any) {
    if (e?.message === E_COLLECTION_SETTINGS_INVALID) {
      return NextResponse.json(
        {
          error: 'Invalid compliance collection settings: cache duration must be 0, 1, 5, 15 or 30 minutes, guests in parallel between 1 and 10.',
          code: E_COLLECTION_SETTINGS_INVALID,
        },
        { status: 400 },
      )
    }
    if (e?.message === E_AUDIT_RETENTION_TOO_SHORT) {
      return NextResponse.json(
        {
          error: `Audit retention must be a whole number of days, at least ${AUDIT_RETENTION_MIN_DAYS}.`,
          code: E_AUDIT_RETENTION_TOO_SHORT,
        },
        { status: 400 },
      )
    }
    if (e?.message === 'E_NEED_OWN_2FA') {
      return NextResponse.json(
        {
          error: 'Enable 2FA on your own account before enforcing this policy.',
          code: 'E_NEED_OWN_2FA',
        },
        { status: 409 },
      )
    }
    console.error('Error updating security policies:', e)
    return NextResponse.json({ error: e?.message || 'Internal server error' }, { status: 500 })
  }
}

export const PUT = withAudit({ category: 'security', resourceType: 'policy' }, handlePut)
