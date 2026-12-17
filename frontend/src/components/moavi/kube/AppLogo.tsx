'use client'

// MOAVI 쿠버네티스 — 앱 로고 칸: 아는 앱은 로고, 나머지는 이름 첫 글자. 그림은 제품 안에 있어 폐쇄망에서도 보임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Box } from '@mui/material'

/** public/images/moavi-apps 의 파일 이름들 */
export const LOGOS = ['argo', 'cert-manager', 'cilium', 'cloudnativepg', 'elasticsearch', 'external-secrets', 'falco', 'fluent-bit', 'flux', 'gitea', 'gitlab', 'grafana', 'harbor', 'helm', 'istio', 'jaeger', 'jenkins', 'kafka', 'keda', 'keycloak', 'kubernetes', 'kyverno', 'longhorn', 'mariadb', 'metallb', 'minio', 'mongodb', 'mysql', 'nats', 'nextcloud', 'nginx', 'opencost', 'postgresql', 'prometheus', 'rabbitmq', 'redis', 'rook', 'strimzi', 'traefik', 'trivy', 'valkey', 'velero', 'wordpress']
const RULES: [RegExp, string][] = [
  [/prometheus/, 'prometheus'], [/grafana|^loki|^tempo$|^alloy$/, 'grafana'], [/^argo/, 'argo'], [/cloudnative-pg/, 'cloudnativepg'], [/postgres/, 'postgresql'], [/metrics-server|^gateway-api|^csi-|^external-dns$/, 'kubernetes'], [/^keycloak/, 'keycloak'], [/^(base|istiod|ztunnel)$/, 'istio'], [/elastic/, 'elasticsearch'], [/strimzi/, 'strimzi'],
  ...LOGOS.map((k): [RegExp, string] => [new RegExp(`(^|-)${k}(-|$)`), k]),
]
export const logoOf = (chart: string) => RULES.find(([re]) => re.test(chart))?.[1] ?? null

const hue = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7)

export default function AppLogo({ chart, size = 44 }: { chart: string; size?: number }) {
  const logo = logoOf(chart)
  const h = hue(chart)

  return (
    <Box aria-hidden sx={{
      width: size, height: size, borderRadius: `${Math.round(size / 4)}px`, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', fontWeight: 800, fontSize: size * 0.46, color: '#fff',
      ...(logo ? { background: '#fff', border: '1px solid rgba(128,128,128,.25)', boxShadow: size > 40 ? '0 2px 8px rgba(0,0,0,.18)' : undefined } : { background: `linear-gradient(135deg, hsl(${h} 60% 45%), hsl(${(h + 40) % 360} 60% 35%))` }),
    }}>
      {logo ? <img src={`/images/moavi-apps/${logo}.svg`} alt='' style={{ width: '70%', height: '70%', objectFit: 'contain' }} /> : (chart[0] ?? '?').toUpperCase()}
    </Box>
  )
}
