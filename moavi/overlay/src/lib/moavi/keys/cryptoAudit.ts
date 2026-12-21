// MOAVI: 암호 연산·키 생성 실패 → 감사 기록 (국가용 7.1.1). 시작 훅(instrumentation-node)에서 한 번
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/keys/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { audit } from "@/lib/audit"

import { setCryptoFailureSink } from "./cryptoFailure"

export function startCryptoFailureAudit(): void {
  setCryptoFailureSink(f => {
    void audit({
      action: f.action,
      category: "security",
      userEmail: "system:crypto",
      tenantId: "default",
      resourceType: "crypto",
      resourceId: f.operation,
      status: "failure",
      errorMessage: f.error,
      details: { operation: f.operation, component: "web", at: f.at.toISOString(), ...(f.repeated ? { repeated: f.repeated } : {}) },
    }).catch(() => {})
  })
}
