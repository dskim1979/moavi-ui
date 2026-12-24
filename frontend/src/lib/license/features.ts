// Neutral license-feature module: importable from BOTH client components and
// server code (no 'use client', no React). Single source of truth for feature
// ids, edition mappings and the effective-feature computation (edition
// features + option capabilities union).

export const Features = {
  DRS: 'drs',
  FIREWALL: 'firewall',
  MICROSEGMENTATION: 'microsegmentation',
  ROLLING_UPDATES: 'rolling_updates',
  AI_INSIGHTS: 'ai_insights',
  // Approved actions of the assistant (roadmap#188): it proposes, the user
  // clicks. Always paired with AI_INSIGHTS on its routes.
  AI_ACTIONS: 'ai_actions',
  PREDICTIVE_ALERTS: 'predictive_alerts',
  ALERTS: 'alerts',
  GREEN_METRICS: 'green_metrics',
  CROSS_CLUSTER_MIGRATION: 'cross_cluster_migration',
  VMWARE_MIGRATION: 'vmware_migration',
  // MOAVI: Proxmox 로 복제 — 원본(VMware·XCP-ng)을 그대로 두고 Proxmox 에 예비본·장애 시 켜기. Enterprise 이상 (이관은 Standard 부터)
  MOAVI_REPLICA: 'moavi_replica',
  CEPH_REPLICATION: 'ceph_replication',
  LDAP: 'ldap',
  REPORTS: 'reports',
  RBAC: 'rbac',
  TASK_CENTER: 'task_center',
  NOTIFICATIONS: 'notifications',
  // Audit log pushed to syslog / SIEM collectors (issue #184). Settings tab
  // + routes gate on it; the forwarder itself checks it before sending.
  SYSLOG_FORWARDING: 'syslog_forwarding',
  CVE_SCANNER: 'cve_scanner',
  COMPLIANCE: 'compliance',
  OIDC: 'oidc',
  CHANGE_TRACKING: 'change_tracking',
  WHITE_LABEL: 'white_label',
  MULTI_TENANCY: 'multi_tenancy',
  SFLOW_MONITORING: 'sflow_monitoring',
  // Restore drills (roadmap#35): restore a PBS backup into a temporary,
  // network-isolated VM, boot it, record the evidence and clean up. Routes
  // under /api/v1/backups/restore-drills and the Backups page gate on it.
  BACKUP_RESTORE_DRILLS: 'backup_restore_drills',
  // Availability and SLA: availability registry history beyond 24 h, SLA
  // policies, maintenance windows and reports. Community keeps the live
  // health and 24 h node and cluster availability.
  SLA_MONITORING: 'sla_monitoring',
  // Platform status: the state of the ProxCenter installation itself
  // (services, host load, database, scheduled tasks, cluster nodes). Own
  // tab in /settings, routes under /api/v1/system/status.
  PLATFORM_STATUS: 'platform_status',
  // Incident register: alerts grouped into incidents with a journal, corrective
  // actions and a post-mortem. Default tenant only. Routes under /api/v1/incidents.
  INCIDENTS: 'incidents',
  // GPU page (#672): fleet view of the GPUs of every cluster, their load, the
  // VMs that hold them and the actions on them. The GPU tab of the inventory
  // and the dashboard widget stay in Community.
  GPU_MANAGEMENT: 'gpu_management',
  // Option capabilities (granted by stackable add-on licenses, never by an
  // edition). NEVER add these to EDITION_FEATURES.
  // ProxCenter control-plane HA (this paid add-on): multi-node conversion of
  // the ProxCenter application/database stack itself, VIP failover and
  // cluster health of ProxCenter's own control plane. Distinct from the free
  // Proxmox guest HA (VM/CT high availability on the managed Proxmox
  // cluster), which lives under the `connections/[id]/ha/**` routes and is
  // not gated by this capability.
  HA: 'control_plane_ha',
  // Public API access, read and write, via pxc_ service-account tokens (paid add-on,
  // spec 2026-07-28). Enforcement lives in getPrincipal(), UI gate in the
  // Settings API tab FeatureGuard.
  API_ACCESS: 'api_access',
  // MOAVI: 쿠버네티스 — 별도 라이선스
  KUBERNETES: 'kubernetes',
} as const

export type FeatureId = (typeof Features)[keyof typeof Features]

// Moved verbatim from LicenseContext.tsx (lines 34-85). Features.HA is in neither.
export const EDITION_FEATURES: Record<string, readonly FeatureId[]> = {
  // MOAVI: 스탠다드 (최대 3노드 — 엔진(engine/)의 라이선스 판정 STANDARD_FEATURES 와 같게)
  standard: [
    'alerts', 'notifications', 'incidents', 'reports', 'ldap', 'oidc', 'rbac', 'task_center', 'change_tracking',
    'cve_scanner', 'rolling_updates', 'backup_restore_drills', 'vmware_migration', 'cross_cluster_migration',
    'green_metrics', 'platform_status',
  ],
  enterprise: [
    'drs',
    'firewall',
    'microsegmentation',
    'rolling_updates',
    'ai_insights',
    'ai_actions',
    'predictive_alerts',
    'alerts',
    'green_metrics',
    'cross_cluster_migration',
    'vmware_migration',
    'moavi_replica',
    'ceph_replication',
    'ldap',
    'reports',
    'rbac',
    'task_center',
    'notifications',
    'syslog_forwarding',
    'cve_scanner',
    'compliance',
    'oidc',
    'change_tracking',
    'white_label',
    'multi_tenancy',
    'sflow_monitoring',
    'backup_restore_drills',
    'sla_monitoring',
    'platform_status',
    'incidents',
    'gpu_management',
  ],
  enterprise_plus: [
    'drs',
    'firewall',
    'microsegmentation',
    'rolling_updates',
    'ai_insights',
    'ai_actions',
    'predictive_alerts',
    'alerts',
    'green_metrics',
    'cross_cluster_migration',
    'vmware_migration',
    'moavi_replica',
    'ceph_replication',
    'ldap',
    'reports',
    'rbac',
    'task_center',
    'notifications',
    'syslog_forwarding',
    'cve_scanner',
    'compliance',
    'oidc',
    'change_tracking',
    'white_label',
    'multi_tenancy',
    'sflow_monitoring',
    'backup_restore_drills',
    'sla_monitoring',
    'platform_status',
    'incidents',
    'gpu_management',
  ],
}

export interface LicenseStatusLike {
  licensed?: boolean
  expired?: boolean
  edition?: string
  options?: string[]
}

export function isEnterpriseEdition(edition?: string): boolean {
  return edition === 'enterprise' || edition === 'enterprise_plus'
}

/**
 * Effective feature check shared by client (LicenseContext) and server
 * (requireFeature, inventory poller). Fail-closed: null/undefined status,
 * unlicensed or expired always deny. Option capabilities are only honored on
 * an Enterprise-tier edition (defense in depth: the backend already enforces
 * the same rule when computing the union).
 */
export function effectiveHasFeature(
  status: LicenseStatusLike | null | undefined,
  id: string,
): boolean {
  if (!status || status.licensed !== true || status.expired === true) return false
  const editionFeatures = EDITION_FEATURES[status.edition || '']
  if (editionFeatures?.includes(id as FeatureId)) return true
  return isEnterpriseEdition(status.edition) && (status.options ?? []).includes(id)
}

export interface OptionInfo {
  name: string
  description: string
  docsUrl: string
}

// Static registry of known option capabilities. Shipping a future paid option
// = one entry here + gating its UI (FeatureGuard), routes (requireFeature)
// and engine. Unknown ids coming from the backend are displayed raw.
export const OPTION_REGISTRY: Record<string, OptionInfo> = {
  kubernetes: {
    name: 'MOAVI Kubernetes',
    description: 'Kubernetes clusters on your servers and VMs: resources, operations, security, cost and backup.',
    docsUrl: 'mailto:support@makussystems.co.kr?subject=MOAVI%20Kubernetes',
  },
  control_plane_ha: {
    name: 'MOAVI HA',
    description: 'High availability for the MOAVI control plane itself: multi-node conversion, virtual IP failover and cluster health.',
    docsUrl: 'mailto:support@makussystems.co.kr?subject=MOAVI%20%EB%AC%B8%EC%9D%98',
  },
  api_access: {
    name: 'MOAVI API Access',
    description: 'Public API, read and write: scoped service-account tokens for monitoring (Prometheus, Zabbix, PRTG) and automation (CI, scripts, Terraform, Ansible) across every connected cluster.',
    docsUrl: 'mailto:support@makussystems.co.kr?subject=MOAVI%20%EB%AC%B8%EC%9D%98',
  },
}

// MOAVI: 판과 따로 사는 추가 옵션 — 엔진 license/core.ts 의 OPTIONS 와 같게 (api_access 는 Enterprise 에 들어 있어 빼고)
//  라이선스 요약 카드가 이 목록마다 '있음/없음'을 보여 줌
export const PAID_OPTIONS: readonly string[] = ['control_plane_ha', 'kubernetes']

export function optionDisplayName(id: string): string {
  return OPTION_REGISTRY[id]?.name ?? id
}
