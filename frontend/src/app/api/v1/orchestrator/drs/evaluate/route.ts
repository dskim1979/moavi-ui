// src/app/api/v1/orchestrator/drs/evaluate/route.ts
import { NextResponse } from "next/server"

import { getOrchestratorClient } from "@/lib/orchestrator/client"
import { relayOrchestratorError } from "@/lib/orchestrator/relayError"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { withAudit } from "@/lib/audit/withAudit"

export const runtime = "nodejs"

// POST /api/v1/orchestrator/drs/evaluate
// MOAVI: the engine evaluates AND, in automatic mode, starts the migrations it
// recommends (migrations_started), so this is an action, audited like
// enforce-rules. An engine refusal (4xx) keeps its status instead of a 500.
async function handlePost() {
  try {
    // RBAC: Vérifier la permission d'exécuter des actions DRS
    const denied = await checkPermission(PERMISSIONS.AUTOMATION_EXECUTE, "global", "*")

    if (denied) return denied

    const client = getOrchestratorClient()
    const response = await client.triggerEvaluation()

    return NextResponse.json(response.data)
  } catch (e: any) {
    return relayOrchestratorError(e, "Failed to trigger DRS evaluation")
  }
}

export const POST = withAudit({ category: "automation", resourceType: "drs", action: "execute" }, handlePost)
