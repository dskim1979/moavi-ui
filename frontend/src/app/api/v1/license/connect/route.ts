import { forwardLicenseAction } from "@/lib/orchestrator/forwardLicenseAction"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n" // MOAVI
import { withAudit } from "@/lib/audit/withAudit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// The orchestrator owns pairing and disconnection state.
async function handlePost(req: Request) {
  // MOAVI: 원제작자 포털 연결 안 함 — 라이선스는 (주)매커스시스템즈가 발급한 파일·키로 등록
  if (process.env.MOAVI_LICENSE_PORTAL !== "1") {
    const msg = pick(requestIsEnglish(req))("라이선스는 (주)매커스시스템즈가 발급한 라이선스 파일 또는 키로 등록합니다", "Register the license file or key issued by MAKUS SYSTEMS")
    return Response.json({ error: msg }, { status: 403 })
  }
  return forwardLicenseAction("/api/v1/license/connect", "POST", "connect", { providerOnly: true })
}

async function handleDelete() {
  return forwardLicenseAction("/api/v1/license/connect", "DELETE", "disconnect", { providerOnly: true })
}

export const POST = withAudit({ category: "system", resourceType: "connect" }, handlePost)
export const DELETE = withAudit({ category: "system", resourceType: "connect" }, handleDelete)
