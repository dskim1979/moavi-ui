import { NextResponse } from "next/server"

import { orchestratorHeaders } from "@/lib/orchestrator/headers"
import { isOfflineMode } from "@/lib/offline"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { requireProviderTenant } from "@/lib/tenant"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const ORCHESTRATOR_URL = process.env.ORCHESTRATOR_URL || "http://localhost:8080"

// Default community license status when orchestrator is unavailable
const DEFAULT_COMMUNITY_STATUS = {
  licensed: false,
  expired: false,
  edition: 'community',
  features: ['dashboard', 'inventory', 'backups', 'storage'],
  options: [],
}

// Whoever holds the pairing code can approve the pairing on the portal and
// own the instance, so the code, its link and the identity of the pairing
// only go to the people allowed to connect (the same gates as the connect
// route). Everyone else still reads the rest of the status.
const PAIRING_SECRETS = ["user_code", "verification_url", "pairing_expires_at", "customer_name", "instance_id"]

async function canSeePairingSecrets(): Promise<boolean> {
  try {
    if (await requireProviderTenant()) return false

    return !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))
  } catch {
    return false
  }
}

async function withVisibleConnection(data: any): Promise<any> {
  const connection = data?.connection
  if (!connection || typeof connection !== "object") return data
  if (await canSeePairingSecrets()) return data
  const visible = { ...connection }
  for (const key of PAIRING_SECRETS) delete visible[key]

  return { ...data, connection: visible }
}

// MOAVI: 고객 테넌트에게는 화면이 쓰는 값만 — 고객명·사용량·설치본 ID·라이선스 ID 는 관리(provider) 쪽만 봄
//  (ProxCenter v1.6.0 의 같은 보안 수정을 MOAVI 엔진 응답에 맞춰 반영)
const TENANT_FIELDS = [
  "licensed", "edition", "features", "options", "expired", "expires_at", "days_remaining", "expiration_warn", "is_nfr", "moavi_engine",
]

async function forCaller(data: any): Promise<any> {
  if (!data || typeof data !== "object") return data
  const refused = await requireProviderTenant().catch(() => true)
  if (!refused) return data

  return Object.fromEntries(TENANT_FIELDS.filter(key => key in data).map(key => [key, data[key]]))
}

export async function GET() {
  const offline = isOfflineMode()

  try {
    const res = await fetch(`${ORCHESTRATOR_URL}/api/v1/license/status`, {
      headers: await orchestratorHeaders(),
      cache: "no-store",
    })

    const data = await res.json()

    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error || `HTTP ${res.status}`, offline },
        { status: res.status }
      )
    }

    // MOAVI: 원제작자 포털 연결 정보는 화면에 주지 않음 → 연결 버튼·상태·파트너 숨김 (MOAVI_LICENSE_PORTAL=1 이면 원래대로)
    //  엔진 응답의 moavi_engine(true = MOAVI 엔진)은 data 를 그대로 펼쳐 화면(LicenseContext)까지 감
    const moaviConnection = process.env.MOAVI_LICENSE_PORTAL === "1" ? {} : { connection: null }
    return NextResponse.json({ ...(await forCaller(await withVisibleConnection(data))), ...moaviConnection, offline })
  } catch (e: any) {
    // Return default community license when orchestrator is unavailable (silent)
    if (e?.message?.includes('ECONNREFUSED') ||
        e?.message?.includes('fetch failed') ||
        e?.message?.includes('timeout')) {
      return NextResponse.json({ ...DEFAULT_COMMUNITY_STATUS, offline })
    }

    // Log only unexpected errors
    console.error("License status fetch failed:", e?.message)

    return NextResponse.json(
      { error: e?.message || "Failed to fetch license status", offline },
      { status: 500 }
    )
  }
}
