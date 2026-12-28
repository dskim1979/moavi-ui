// src/lib/audit/index.ts
import { headers } from "next/headers"
import { auditOrderBy, combineConditions } from "@/lib/moavi/audit/query" // MOAVI: 국가용 7.2.2

import { nanoid } from "nanoid"
import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/db/prisma"
import { getCurrentTenantId } from "@/lib/tenant"
import { getPrincipal, getTokenPrincipalContext } from "@/lib/auth/principal"
import { forwardAuditEvent } from "@/lib/syslog/forwarder"
import { clientIpFromHeaders } from "@/lib/net/clientIp"

import { withAuditOrigin } from "./origin"
import { markAuditExplicit } from "./scope"
import { isServiceAccountEmail } from "@/lib/service-accounts"

export type AuditCategory =
  | "auth"           // Connexion, déconnexion, changement de mot de passe
  | "users"          // Gestion des utilisateurs
  | "connections"    // Gestion des connexions Proxmox
  | "vms"            // Actions sur les VMs
  | "containers"     // Actions sur les containers
  | "nodes"          // Actions sur les nodes
  | "storage"        // Actions sur le stockage
  | "backups"        // Actions sur les backups
  | "settings"       // Modifications de configuration
  | "system"         // Actions système
  | "security"       // Actions de sécurité (RBAC, permissions)
  | "templates"      // Actions cloud-init templates / blueprints
  | "migration"      // Migration ESXi → Proxmox
  | "admin"          // Admin actions (tenants, etc.)
  | "sdn"            // SDN (zones, vnets, apply)
  | "kubernetes"     // MOAVI: 쿠버네티스
  | "api_tokens"    // Tokens API (creation, revocation, refus)
  // Route-wrapper categories (issue #1105): every mutating route lands in one
  // of these when it has no explicit audit call of its own.
  | "firewall"       // Datacenter, node and guest firewall
  | "ha"             // HA resources and groups
  | "cluster"        // Cluster-level operations (join, options, ceph)
  | "automation"     // DRS, rolling updates, host drains
  | "replication"    // Replication jobs and site recovery
  | "alerts"         // Alerts, notifications, reports

export type AuditAction =
  | "national_mode_changed" // MOAVI: 국가용 모드
  | "reauth_failed" // MOAVI: 관리 작업 재인증 실패 (TTA-26-03298 3차 결함 6)
  | "user_invited" | "invite_accepted" // MOAVI: 사용자 초대 메일 · 초대 수락 (TTA-26-03298 3차 결함 2)
  | "password_reset_link_sent" | "password_reset_by_link" // MOAVI: 비밀번호 재설정 링크 메일 · 링크로 재설정 (3차 결함 11)
  | "crypto_failure" | "key_generation_failure" // MOAVI: 국가용 7.1.1

  // Auth
  | "login"
  | "logout"
  | "login_failed"
  | "login_locked"
  | "login_unlocked"
  | "password_changed"
  | "sessions_revoked"
  | "session_revoked_single"
  | "sessions_revoked_all"

  // CRUD
  | "create"
  | "read"
  | "update"
  | "delete"

  // VM/Container actions
  | "start"
  | "stop"
  | "restart"
  | "suspend"
  | "resume"
  | "migrate"
  | "clone"
  | "snapshot"
  | "backup"
  | "restore"

  // Interactive console opened (noVNC on a QEMU VM or an LXC container)
  | "console.open"

  // Other
  | "export"
  | "import"
  | "test"
  | "enable"
  | "disable"

  // RBAC
  | "rbac_role_created"
  | "rbac_role_updated"
  | "rbac_role_publication_changed"
  | "rbac_role_ceiling_refused"
  | "rbac_service_desk_assigned"
  | "rbac_service_desk_updated"
  | "rbac_service_desk_revoked"
  | "rbac_role_deleted"
  | "rbac_role_assigned"
  | "rbac_role_revoked"
  | "rbac_assignment_updated"

  // Tenants
  | "tenant.create"
  | "tenant.update"
  | "tenant.delete"
  | "tenant.switch"
  | "tenant.add_user"
  | "tenant.remove_user"

  // SDN
  | "sdn.apply"

  // An action the assistant proposed and the user approved on its card
  // (roadmap#188), written by /api/v1/ai/actions/execute for every outcome
  | "ai.action"

  // Site Recovery, one guest of a plan (ui#943)
  | "dr.guest_failover"
  | "dr.guest_failback"
  | "dr.guest_failback_cutover"
  | "dr.guest_failback_cancel"

  // Proxmox resource pools
  | "pool.create"
  | "pool.update"
  | "pool.delete"

  // API tokens
  | "apitoken.create"
  // Deleting a token removes the row outright; "apitoken.revoke" is KEPT
  // because journal entries written before that change still carry it, and an
  // audit vocabulary may never lose a term it has already published.
  | "apitoken.delete"
  | "apitoken.rotate"
  | "apitoken.revoke"
  | "apitoken.denied"
  | "apitoken.write"

  // TLS
  | "tls.issue"
  | "tls.import"
  | "tls.selfsign"
  | "tls.activate"
  | "tls.settings"

  // 2FA
  | "2fa_enrolled"
  | "2fa_disabled"
  | "2fa_login_failed"
  | "2fa_recovery_used"
  | "2fa_recovery_low"
  | "2fa_recovery_regenerated"
  | "2fa_required_for_user"
  | "2fa_requirement_cleared"

  // Route-wrapper verbs (issue #1105), chosen by the route path
  | "upgrade"
  | "reboot"
  | "shutdown"
  | "maintenance"
  // Per-host Ceph noout set or removed around a maintenance (ui#1164)
  | "ceph_noout"
  // Ceph daemon started, stopped or restarted, and OSD / monitor / manager created from the node Ceph tab (ui#1164)
  | "ceph_service"
  // OSD in, out, scrub or deep-scrub from the Ceph cockpit; the details name which one
  | "ceph_osd"
  | "ceph_create"
  // Ceph provisioning from the cockpit (ui#1450): pools, OSD creation and destruction, package install, initialization
  | "ceph_pool_create"
  | "ceph_pool_update"
  | "ceph_pool_delete"
  | "ceph_osd_create"
  | "ceph_osd_destroy"
  | "ceph_install"
  | "ceph_init"
  | "execute"
  | "apply"
  | "sync"
  | "run"
  | "acknowledge"
  | "resolve"
  | "failover"
  | "failback"
  | "cancel"

  // Rows past the retention policy deleted by lib/audit/retentionSweeper.ts
  | "audit_purge"

  // Orchestrator rows (issue #1105), written by the Go backend and relayed to syslog
  | "drs.migrate"
  | "rolling.start"
  | "rolling.step"
  | "rolling.finish"
  | "drain.start"
  | "drain.step"
  | "drain.finish"
  | "replication.sync"
  | "replication.fix"
  | "drill.run"
  // Micro-segmentation lifecycle, written by the orchestrator (internal/microseg/audit.go)
  | "microseg.apply"
  | "microseg.state"
  | "microseg.egress_state"
  | "microseg.emergency_stop"
  | "microseg.restore"
  | "microseg.remove"
  // Micro-segmentation draft writes, written by the Next relay (lib/microseg/proxyRoutes.ts)
  | "microseg.policy.update"
  | "microseg.policy.discard"
  | "microseg.zone.create"
  | "microseg.zone.update"
  | "microseg.zone.delete"
  | "microseg.flow.create"
  | "microseg.flow.update"
  | "microseg.flow.delete"
  | "microseg.exception.create"
  | "microseg.exception.update"
  | "microseg.exception.delete"
  | "microseg.members.set"
  | "microseg.suggestions.resolve"
  | "microseg.confirm_writes"
  | "microseg.check"
  | "microseg.cluster.associate"
  | "microseg.cluster.dissociate"
  | "microseg.cluster_firewall.enable"
  // Firewalling draft published in one call (app/api/v1/firewall/publish)
  | "firewall.publish"

export type AuditStatus = "success" | "failure" | "warning"

export interface AuditLogEntry {
  action: AuditAction
  category: AuditCategory
  resourceType?: string
  resourceId?: string
  resourceName?: string
  details?: Record<string, any>
  status?: AuditStatus
  errorMessage?: string

  // Ces champs sont auto-remplis si non fournis
  userId?: string
  userEmail?: string
  ipAddress?: string
  userAgent?: string
  apiTokenId?: string
  /** Tenant of the row when the caller knows it better than the ambient
   * request (a token refused before its principal resolves). */
  tenantId?: string
}

/**
 * Enregistre une entrée dans les logs d'audit. La table `audit_logs.details`
 * est désormais JSONB (Postgres), donc on stocke l'objet JS tel quel — plus
 * besoin de JSON.stringify côté caller. Si les infos de session / headers ne
 * sont pas fournies par l'appelant, on tente de les récupérer depuis la
 * requête en cours (best-effort, l'absence n'est jamais bloquante).
 *
 * `tx` (optional, LAST parameter): pass a Prisma interactive-transaction
 * client to make this audit row atomic with a state change the caller is
 * making in the same `prisma.$transaction(...)` — e.g. api-tokens creation
 * and revocation (Task 11 fix round 1), where a lost audit row would either
 * strand an active, unlogged credential (create) or silently fail to record
 * a revocation (revoke). Every existing call site omits it and keeps using
 * the default `prisma` client — behavior is unchanged when omitted.
 */
export async function audit(entry: AuditLogEntry, tx?: Prisma.TransactionClient): Promise<string> {
  // Flagged at call time, before any await: a route that fires audit() without
  // awaiting it still counts as explicitly audited when withAudit() checks the
  // scope after the handler returns (issue #1105).
  markAuditExplicit()

  // An approved assistant action tags every row it causes (roadmap#188);
  // outside one this is entry.details itself. Read before any await: the
  // origin is switched off as soon as the dispatch returns, and a row the
  // handler fired without awaiting it belongs to the action all the same.
  const details = withAuditOrigin(entry.details)

  const id = nanoid()
  const timestamp = new Date()

  // Récupérer les infos de session si non fournies
  let userId = entry.userId
  let userEmail = entry.userEmail
  let ipAddress = entry.ipAddress
  let userAgent = entry.userAgent

  let apiTokenId = entry.apiTokenId

  if (!userId || !userEmail) {
    try {
      const tokenCtx = await getTokenPrincipalContext()
      if (tokenCtx.principal) {
        // Token call: attribute to the token, keep user fields null (D13).
        apiTokenId = apiTokenId || tokenCtx.principal.tokenId
      } else if (!tokenCtx.rejected) {
        const result = await getPrincipal()
        if (result.principal?.userId) {
          userId = userId || result.principal.userId
          userEmail = userEmail || result.principal.userEmail
        }
      }
      // rejected: best-effort, leave both user and token attribution null.
    } catch {
      // Pas de session (ex: login)
    }
  }

  // A row written for a service account's token, a refusal included, also
  // names the account (issue #1404): it keeps saying who acted once the
  // token is deleted.
  if (apiTokenId && !userId) {
    try {
      const token = await prisma.apiToken.findUnique({
        where: { id: apiTokenId },
        select: { serviceAccount: { select: { id: true, email: true } } },
      })
      if (token?.serviceAccount) {
        userId = token.serviceAccount.id
        userEmail = userEmail || token.serviceAccount.email
      }
    } catch {
      // Attribution is best effort: the row is written anyway.
    }
  }

  let moaviNoRequest = false // MOAVI: 요청 밖(예약·시스템 작업)에서 쓴 기록인지
  if (!ipAddress || !userAgent) {
    try {
      const headersList = await headers()

      // Only the hop our trusted proxies appended; null when it cannot be
      // resolved rather than a client-supplied value.
      ipAddress = ipAddress || (await clientIpFromHeaders(headersList)) || undefined
      userAgent = userAgent || headersList.get("user-agent") || "unknown"
    } catch {
      // Headers non disponibles
      moaviNoRequest = true
    }
  }

  // MOAVI: 국가용 7.1.2 — 주체 없는 시스템 작업 기록에 주체 이름 (예: system:replication)
  if (!userId && !userEmail && moaviNoRequest) userEmail = `system:${entry.category || "system"}`

  // Get tenant ID for scoping
  let tenantId = entry.tenantId || "default"
  if (!entry.tenantId) {
    try {
      tenantId = await getCurrentTenantId()
    } catch {
      // Fallback to default (e.g. during login before session exists)
    }
  }

  const client = tx ?? prisma
  // MOAVI: 국가용 7.5.1 — 저장 실패는 잠시 보관했다가 다시 저장(트랜잭션 안이면 그대로 실패)
  const moaviRow = {
      id,
      tenantId,
      timestamp,
      userId: userId || null,
      userEmail: userEmail || null,
      action: entry.action,
      category: entry.category,
      resourceType: entry.resourceType || null,
      resourceId: entry.resourceId || null,
      resourceName: entry.resourceName || null,
      details: (details ?? null) as Prisma.InputJsonValue,
      ipAddress: ipAddress || null,
      userAgent: userAgent || null,
      status: entry.status || "success",
      errorMessage: entry.errorMessage || null,
      apiTokenId: apiTokenId || null,
      // Rows written by the Go orchestrator carry 'orchestrator' (#1105) and
      // reach syslog through lib/syslog/orchestratorRelay.ts; everything
      // written here is forwarded below and must never be relayed twice.
      source: "app",
  }
  try {
    await client.auditLog.create({ data: moaviRow })
  } catch (moaviErr) {
    if (tx) throw moaviErr
    ;(await import("@/lib/moavi/audit/storage")).queueFailedAudit(moaviRow, moaviErr)
    return
  }

  // MOAVI: 로그인 잠금 → 관리자에게 메일 (설정 > 알림의 받는 사람, 국가용 보안요구사항 '인증 실패 통보')
  if (entry.action === "login_locked") {
    void import("@/lib/moavi/auth/national")
      .then(m => m.notifyLoginLocked({ ...entry, ipAddress: ipAddress || null, details }))
      .catch(() => {})
  }

  // Syslog / SIEM fan-out (#184), fire-and-forget: the row is in the database
  // before a collector hears of it, and a slow or dead collector can never fail
  // or delay the action the user just performed. When `tx` is set the row is
  // not committed yet; a rolled-back transaction would leave a phantom line in
  // the SIEM, accepted for the two token routes that use it.
  void forwardAuditEvent({
    id,
    timestamp,
    tenantId,
    userId: userId || null,
    userEmail: userEmail || null,
    apiTokenId: apiTokenId || null,
    action: entry.action,
    category: entry.category,
    resourceType: entry.resourceType || null,
    resourceId: entry.resourceId || null,
    resourceName: entry.resourceName || null,
    details: details ?? null,
    ipAddress: ipAddress || null,
    userAgent: userAgent || null,
    status: entry.status || "success",
    errorMessage: entry.errorMessage || null,
  }).catch(() => {})

  return id
}

/**
 * Raccourci pour les audits d'authentification
 */
export async function auditAuth(
  action: "login" | "logout" | "login_failed" | "password_changed",
  userEmail: string,
  details?: Record<string, any>,
  status: AuditStatus = "success",
  errorMessage?: string
) {
  return audit({
    action,
    category: "auth",
    userEmail,
    details,
    status,
    errorMessage,
  })
}

/**
 * Raccourci pour les audits de ressources (CRUD)
 */
export async function auditResource(
  action: AuditAction,
  category: AuditCategory,
  resourceType: string,
  resourceId: string,
  resourceName?: string,
  details?: Record<string, any>,
  status: AuditStatus = "success",
  errorMessage?: string
) {
  return audit({
    action,
    category,
    resourceType,
    resourceId,
    resourceName,
    details,
    status,
    errorMessage,
  })
}

/**
 * Récupère les logs d'audit avec filtres et pagination.
 *
 * The legacy raw-SQL version surfaced rows in the SQLite shape (snake_case
 * columns, ISO-string timestamps, JSON-string details). We translate the
 * Prisma rows back into that wire shape so the API consumer (which the
 * `/api/v1/audit` route forwards verbatim to the frontend) keeps the same
 * field names and value types after the cutover.
 */
export async function getAuditLogs(options: {
  tenantId: string
  limit?: number
  offset?: number
  category?: AuditCategory
  action?: AuditAction
  userId?: string
  resourceType?: string
  resourceId?: string
  status?: AuditStatus
  startDate?: string
  endDate?: string
  search?: string
  // MOAVI: 국가용 7.2.2 — 글자 조건(부분 일치), 결합 방식, 정렬
  userText?: string
  ipText?: string
  actionText?: string
  resourceText?: string
  /** MOAVI: 화면에 보이는 작업 이름(한국어 등)에 맞는 작업 코드 — actionText 와 함께, 둘 중 하나라도 맞으면 */
  actionCodes?: string[]
  /** MOAVI: 검색어가 작업 이름에 맞는 작업 코드 — search 와 함께 */
  searchActions?: string[]
  match?: "all" | "any"
  sort?: string
  order?: string
}): Promise<{
  data: Array<Record<string, unknown>>
  meta: { total: number; limit: number; offset: number }
}> {
  const limit = options.limit ?? 100
  const offset = options.offset ?? 0

  const where: Prisma.AuditLogWhereInput = { tenantId: options.tenantId }
  // MOAVI: 국가용 7.2.2 — 조건을 모아 모든 조건(AND)/하나라도(OR)로 묶음. 기간·검색어는 따로 항상 AND
  const moaviConds: Prisma.AuditLogWhereInput[] = []
  if (options.category) moaviConds.push({ category: options.category })
  if (options.action) moaviConds.push({ action: options.action })
  if (options.userId) moaviConds.push({ userId: options.userId })
  if (options.resourceType) moaviConds.push({ resourceType: options.resourceType })
  if (options.resourceId) moaviConds.push({ resourceId: options.resourceId })
  if (options.status) moaviConds.push({ status: options.status })
  if (options.userText) moaviConds.push({ userEmail: { contains: options.userText, mode: "insensitive" } })
  if (options.ipText) moaviConds.push({ ipAddress: { contains: options.ipText } })
  if (options.actionText) {
    const byText: Prisma.AuditLogWhereInput = { action: { contains: options.actionText, mode: "insensitive" } }
    moaviConds.push(options.actionCodes?.length ? { OR: [byText, { action: { in: options.actionCodes } }] } : byText)
  }
  if (options.resourceText) moaviConds.push({ OR: [{ resourceName: { contains: options.resourceText, mode: "insensitive" } }, { resourceId: { contains: options.resourceText } }, { resourceType: { contains: options.resourceText } }] })
  const moaviCombined = combineConditions(moaviConds as Record<string, unknown>[], options.match) as Prisma.AuditLogWhereInput | null
  const moaviAnd: Prisma.AuditLogWhereInput[] = moaviCombined ? [moaviCombined] : []

  if (options.startDate || options.endDate) {
    const ts: Prisma.DateTimeFilter = {}
    if (options.startDate) ts.gte = new Date(options.startDate)
    if (options.endDate) ts.lte = new Date(options.endDate)
    where.timestamp = ts
  }

  if (options.search) {
    // Mirror the legacy LIKE %term% across user_email / resource_name / action.
    // Postgres supports `mode: 'insensitive'`; we keep it case-sensitive here
    // to stay byte-for-byte compatible with the SQLite behaviour. Flip the
    // mode flag once the consumer is confirmed insensitive-friendly.
    const term = options.search
    // MOAVI: everything the table shows is searchable — a node name sits in resourceId
    // (e.g. a firewall rule on "mkspve03"), and typing in lower case still finds it.
    const like = { contains: term, mode: 'insensitive' as const }
    moaviAnd.push({ OR: [
      { userEmail: like },
      { resourceName: like },
      { resourceId: like },
      { resourceType: like },
      { action: like },
      { ipAddress: like },
      { errorMessage: like },
      ...(options.searchActions?.length ? [{ action: { in: options.searchActions } }] : []),
    ] })
  }
  if (moaviAnd.length) where.AND = moaviAnd

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: auditOrderBy(options.sort, options.order) as Prisma.AuditLogOrderByWithRelationInput[], // MOAVI: 서버 정렬 (국가용 7.2.2)
      take: limit,
      skip: offset,
    }),
  ])

  // Token-attributed rows show the token's name and prefix as their actor.
  // One lookup for the whole page; no foreign key on purpose, so a deleted
  // token simply resolves to nulls.
  // Not tenant-filtered: rows are already confined to options.tenantId, and
  // the denial rows of a rejected token (expired, wrong tenant) land in the
  // default tenant, whose provider viewers see every token; a tenant filter
  // would mislabel those as deleted.
  const tokenIds = [...new Set(rows.map(row => row.apiTokenId).filter((id): id is string => !!id))]
  const tokens = tokenIds.length
    ? await prisma.apiToken.findMany({
        where: { id: { in: tokenIds } },
        select: { id: true, name: true, tokenPrefix: true },
      })
    : []
  const tokensById = new Map(tokens.map(token => [token.id, token]))

  // Rows written by a service account token name the account (issue #1404);
  // a deleted account keeps its address on the row.
  const accountIds = [...new Set(rows.filter(row => row.apiTokenId && isServiceAccountEmail(row.userEmail)).map(row => row.userId as string))]
  const accounts = accountIds.length
    ? await prisma.user.findMany({ where: { id: { in: accountIds }, serviceAccount: true }, select: { id: true, name: true } })
    : []
  const accountNames = new Map(accounts.map(account => [account.id, account.name]))

  // Re-map Prisma camelCase + JSONB → legacy SQLite snake_case + JSON-string
  // shape so the public response wire contract is unchanged.
  const data = rows.map(row => ({
    id: row.id,
    timestamp: row.timestamp.toISOString(),
    user_id: row.userId,
    user_email: row.userEmail,
    action: row.action,
    category: row.category,
    resource_type: row.resourceType,
    resource_id: row.resourceId,
    resource_name: row.resourceName,
    details: row.details === null || row.details === undefined ? null : JSON.stringify(row.details),
    ip_address: row.ipAddress,
    user_agent: row.userAgent,
    status: row.status,
    error_message: row.errorMessage,
    tenant_id: row.tenantId,
    api_token_id: row.apiTokenId,
    api_token_name: (row.apiTokenId && tokensById.get(row.apiTokenId)?.name) || null,
    api_token_prefix: (row.apiTokenId && tokensById.get(row.apiTokenId)?.tokenPrefix) || null,
    service_account_name: (row.userId && accountNames.get(row.userId)) || null,
  }))

  return { data, meta: { total, limit, offset } }
}
