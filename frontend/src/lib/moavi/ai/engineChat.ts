// MOAVI 엔진 (moavi/docs/engine-separation.md 5b-2) — AI 운영 도우미 대화를 엔진과 나눠 진행
//  엔진: AI 서버 호출·지시문·대화 진행·외부 MCP 도구 (engine modules/ai/agent.ts)
//  여기(frontend): MOAVI 내부 도구 실행 (tools.ts — 사용자 권한(RBAC)·테넌트 범위로 거르는 조회와 확인받는 운영 도구)
//  흐름: 엔진에 대화 시작 → 엔진이 내부 도구를 부르면 { pending, state, calls } → 여기서 실행해 결과를 보냄 → … → 최종 답
//  답 모양·단계 표시·감사 기록(엔진이 남김)은 엔진이 없을 때(agent.ts runAgent)와 같음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ai/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { engineRelay } from "@/lib/moavi/engineProxy"
import { errText } from "@/lib/moavi/i18n"

import { TOOLS, toolResultText, type ToolCtx } from "./tools"

// 엔진의 조회 단계 한도(6) + 도구 미지원 모델의 요약 조회 한 번보다 넉넉히
const MAX_EXCHANGES = 10

type Call = { id: string; name: string; args: any }

/** 엔진에 대화 한 단계 — 새 본문을 실은 요청으로 engineRelay (X-MOAVI-Context·사용자 헤더 포함) */
function engineStep(req: Request, body: unknown, context: Record<string, unknown>): Promise<Response> {
  const r = new Request(req.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  return engineRelay(r, "/moavi/ai/chat", context)
}

/** 내부 도구 하나 실행 — 원래 agent.ts runTool 과 같은 결과 문자열·단계 표시 */
async function runClientTool(ctx: ToolCtx, c: Call) {
  const def = TOOLS.find(t => t.name === c.name)
  const args = c.args
  const t0 = Date.now()
  if (!def) {
    return { id: c.id, content: JSON.stringify({ error: `unknown tool ${c.name}` }), step: { tool: c.name, label: c.name, args, ok: false, ms: 0, error: ctx.en ? "Unknown tool" : "알 수 없는 도구" } }
  }
  try {
    const result = await def.run(ctx, args || {})
    const count = Array.isArray(result) ? result.length : Array.isArray(result?.items) ? result.total_matched : undefined
    const action = (c.name === "open_report" || c.name === "deploy_request") && result?.url ? { url: result.url, title: result.title } : null
    return { id: c.id, content: toolResultText(result), step: { tool: c.name, label: def.label(args || {}, ctx.en), args, ok: !result?.error, ms: Date.now() - t0, count }, action }
  } catch (e: any) {
    const msg = errText(e, !!ctx.en).slice(0, 200)
    return { id: c.id, content: JSON.stringify({ error: msg }), step: { tool: c.name, label: def.label(args || {}, ctx.en), args, ok: false, ms: Date.now() - t0, error: msg } }
  }
}

/**
 * 엔진과 대화 진행 → 최종 응답 (엔진의 오류 응답은 상태·본문 그대로)
 *  toolCtx: 내부 도구를 실행할 사용자, context: 엔진에 넘길 판단 결과 { en, tenantId, isAdmin }
 */
export async function runAgentViaEngine(req: Request, toolCtx: ToolCtx, body: any, context: Record<string, unknown>): Promise<Response> {
  const tools = TOOLS.map(t => ({ name: t.name, description: t.description, parameters: t.parameters }))
  let res = await engineStep(req, { messages: body?.messages, locale: body?.locale, page: body?.page, tools }, context)
  for (let i = 0; ; i++) {
    if (!res.ok) return res
    const data = await res.json()
    if (!data?.pending) return NextResponse.json(data)
    if (i >= MAX_EXCHANGES) return NextResponse.json({ error: context.en ? "Too many lookup steps — please narrow the question" : "조회 단계가 너무 많습니다. 질문을 좁혀 주세요" }, { status: 500 })
    const ctx: ToolCtx = { ...toolCtx, en: data.state?.locale === "en" }
    const results = []
    for (const c of Array.isArray(data.calls) ? data.calls : []) results.push(await runClientTool(ctx, c))
    res = await engineStep(req, { state: data.state, results }, context)
  }
}
