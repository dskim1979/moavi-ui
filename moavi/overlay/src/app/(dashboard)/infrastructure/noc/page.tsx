'use client'

// MOAVI 관제 화면 — 대시보드 위쪽 '관제 화면' 단추(NocButton)로 엶. 메뉴와 상단 바를 덮는 전체 화면
//  자료: /api/v1/inventory (토폴로지와 같음) · 하이퍼바이저 연결 · 알림 화면과 같은 경보 · DR 복제 작업. 모두 기존 API
//  서버 이름이 보이므로 토폴로지와 같은 조건(provider 테넌트, 인프라 범위 역할)에서만 열림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { useRouter } from 'next/navigation'

import { MenuItem, Portal, Select } from '@mui/material'
import { useLocale } from 'next-intl'

import MoaviNoc from '@/components/moavi/noc/MoaviNoc'
import { useNocAlerts } from '@/components/moavi/noc/useNocAlerts'
import { useLicense } from '@/contexts/LicenseContext'
import { useRBAC } from '@/contexts/RBACContext'
import { useTenant } from '@/contexts/TenantContext'
import { useToast } from '@/contexts/ToastContext'
import { useBasemapSettings } from '@/hooks/useBasemapSettings'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'
import { useReplicationJobs } from '@/hooks/useSiteRecovery'
import { useSWRFetch } from '@/hooks/useSWRFetch'
import { replicationLinks } from '@/lib/moavi/map/links'
import { externalSite, pveSite, type NocAlert } from '@/lib/moavi/noc/model'
import { nocSamples } from '@/lib/moavi/noc/samples'
import { hasInfraScope } from '@/lib/rbac/scopeKinds'

export default function NocPage() {
  const { currentTenant, loading: tenantLoading } = useTenant()
  const { scopeTypes, isAdmin, loading: rbacLoading } = useRBAC()
  const router = useRouter()
  const allowed = (!currentTenant || currentTenant.id === 'default') && hasInfraScope(scopeTypes, isAdmin)
  const ready = !tenantLoading && !rbacLoading
  useEffect(() => { if (ready && !allowed) router.replace('/') }, [ready, allowed, router])

  return ready && allowed ? <NocScreen /> : null
}

function NocScreen() {
  const ko = useLocale() !== 'en'
  const router = useRouter()
  const { showToast } = useToast()
  const { isEnterprise } = useLicense()
  const { settings } = useBasemapSettings()
  const refreshInterval = useRefreshInterval(30000)
  const inventory = useSWRFetch<any>('/api/v1/inventory', { refreshInterval })
  const { data: jobs } = useReplicationJobs(isEnterprise)
  const live = useNocAlerts(ko)

  const sites = useMemo(() => [...(inventory.data?.data?.clusters ?? []).map((c: any) => pveSite(c, settings.hubId || null)), ...live.conns.map(externalSite)], [inventory.data, live.conns, settings.hubId])
  const links = useMemo(() => replicationLinks(jobs), [jobs])

  // 예시 장면은 데모에만 있음
  const [samples] = useState(() => nocSamples(ko))
  const [scene, setScene] = useState(samples[0]?.key ?? 'live')
  const [acked, setAcked] = useState<string[]>([])
  const sample = samples.find(s => s.key === scene)
  const sampleAlerts = useMemo(() => sample?.alerts.map(a => (acked.includes(a.id) ? { ...a, state: 'acked' as const, canAck: false } : a)) ?? [], [sample, acked])

  const onAck = async (a: NocAlert) => {
    if (sample) { setAcked(l => [...l, a.id]); return }
    try { await live.ack(a) } catch (e) { showToast(e instanceof Error ? e.message : String(e), 'error') }
  }
  const failed = [...(inventory.error ? [ko ? '서버' : 'Server'] : []), ...(live.failed ? [ko ? '경보' : 'Alert'] : [])]

  return (
    <Portal>
      <MoaviNoc
        key={scene}
        sites={sample?.sites ?? sites} alerts={sample ? sampleAlerts : live.alerts} links={sample?.links ?? links}
        hubId={sample ? sample.sites.find(s => s.main)?.id : settings.hubId || null}
        loading={!sample && ((inventory.isLoading && !inventory.data) || live.loading)} failed={sample ? [] : failed} reading={!sample && live.reading}
        onAck={onAck}
        onOpenSite={sample ? undefined : id => {
          if ((inventory.data?.data?.clusters ?? []).some((c: any) => c.id === id)) router.push(`/infrastructure/inventory?selectType=cluster&selectId=${encodeURIComponent(id)}`)
          else router.push('/infrastructure/inventory')
        }}
        onExit={() => {
          if (document.fullscreenElement) void document.exitFullscreen()
          // 연 곳으로 돌아감: 토폴로지에서 열었으면 토폴로지, 아니면 대시보드
          router.push(new URLSearchParams(window.location.search).get('from') === 'topology' ? '/infrastructure/topology' : '/home')
        }}
        toolbar={samples.length > 0 && (
          <Select size='small' value={scene} onChange={e => setScene(e.target.value)} inputProps={{ 'aria-label': ko ? '예시 환경' : 'Sample environment' }}
            sx={{ height: 'calc(var(--u) * 30)', fontSize: 'calc(var(--u) * 13)', color: '#eaf1ff', bgcolor: '#101f45', '& .MuiSelect-icon': { color: '#eaf1ff' }, '& fieldset': { borderColor: '#24386e' } }}>
            {samples.map(s => <MenuItem key={s.key} value={s.key}>{ko ? s.label.ko : s.label.en}</MenuItem>)}
            <MenuItem value='live'>{ko ? '이 데모의 환경' : 'This demo'}</MenuItem>
          </Select>
        )}
      />
    </Portal>
  )
}
