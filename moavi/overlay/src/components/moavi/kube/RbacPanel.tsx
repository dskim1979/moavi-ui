'use client'

// MOAVI 쿠버네티스 — 권한 정책 점검 (보안 → 누가 무엇을). CIS 5.1 항목마다 어느 계정이 어느 연결로 그 권한을 받았는지
//  CIS 노드 점검(kube-bench)은 "실패" 만 알려 주고 누구인지는 알려 주지 않음 → 여기서 짚고, 기본 서비스 계정 토큰(5.1.5)은 바로 끌 수 있게
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, Typography } from '@mui/material'

import { safeToTurnOff, type RbacId, type RbacItem, type RbacView } from '@/lib/moavi/kube/rbac-cis'

import { Confirm, Loading, Problem, Rows, runAction, State, useT, useView } from './shared'

type T = ReturnType<typeof useT>
/** 항목마다: 이름, 무엇이 문제인지, 어떻게 고치는지 */
export const RBAC_TEXT: Record<RbacId, { level: 'high' | 'medium' | 'low'; icon: string; name: [string, string]; why: [string, string] }> = {
  '5.1.1': { level: 'high', icon: 'ri-vip-crown-line', name: ['클러스터 관리자 권한(cluster-admin)', 'cluster-admin'], why: ['클러스터의 모든 것을 바꿀 수 있습니다. 꼭 필요한 계정에만 두고, 나머지는 네임스페이스 안의 admin·edit 역할로 바꾸세요.', 'Can change anything in the cluster. Keep it for the accounts that need it; give the others admin or edit inside a namespace.'] },
  '5.1.2': { level: 'high', icon: 'ri-key-2-line', name: ['Secret 을 읽을 수 있음', 'Can read Secrets'], why: ['비밀번호·토큰이 든 Secret 을 읽을 수 있습니다. get·list·watch 를 꼭 필요한 이름(resourceNames)으로 좁히세요.', 'Can read Secrets that hold passwords and tokens. Narrow get, list and watch to the names needed (resourceNames).'] },
  '5.1.3': { level: 'medium', icon: 'ri-asterisk', name: ['와일드카드(*) 권한', 'Wildcard (*) rights'], why: ['* 는 앞으로 새로 생기는 자원·동작까지 모두 허락합니다. 쓰는 자원과 동작을 하나씩 적으세요.', '* also allows every resource and verb added later. List the resources and verbs in use instead.'] },
  '5.1.4': { level: 'medium', icon: 'ri-instance-line', name: ['파드를 만들 수 있음', 'Can create pods'], why: ['파드를 만들 수 있으면 그 네임스페이스의 서비스 계정·Secret 을 파드에 붙여 권한을 넓힐 수 있습니다. 배포 도구 계정 등 꼭 필요한 곳에만 두세요.', 'Whoever creates pods can mount the accounts and Secrets of that namespace and widen their rights. Keep it for deployment tools and the like.'] },
  '5.1.5': { level: 'low', icon: 'ri-user-settings-line', name: ['기본 서비스 계정이 쓰임', 'Default service account in use'], why: ['기본(default) 계정은 따로 정하지 않은 모든 파드가 씁니다. 토큰이 저절로 붙지 않게 하고(automountServiceAccountToken: false) 권한을 주지 마세요. 권한이 필요한 앱은 전용 계정을 만드세요.', 'Every pod that names no account uses default. Do not mount its token automatically (automountServiceAccountToken: false) and do not give it rights. Apps that need rights get their own account.'] },
  '5.1.6': { level: 'low', icon: 'ri-coupon-3-line', name: ['쓰지 않는 토큰이 붙음', 'Unused token mounted'], why: ['계정에 아무 권한이 없어 API 를 쓰지 않는데도 토큰이 파드에 붙습니다. 파드나 계정에 automountServiceAccountToken: false 를 넣으세요.', 'The account has no rights, so the pod does not use the API, yet the token is mounted. Set automountServiceAccountToken: false on the pod or the account.'] },
  '5.1.7': { level: 'high', icon: 'ri-shield-user-line', name: ['system:masters 그룹', 'system:masters group'], why: ['이 그룹은 권한 검사를 모두 건너뛰고 지울 수도 없습니다. 사용자·그룹에 쓰지 마세요.', 'This group skips every authorization check and cannot be revoked. Do not use it for people or groups.'] },
  '5.1.8': { level: 'high', icon: 'ri-user-shared-line', name: ['권한을 넓힐 수 있는 동작', 'Rights that escalate'], why: ['bind·escalate·impersonate 는 자신에게 없는 권한을 남에게 주거나 다른 계정인 척할 수 있습니다.', 'bind, escalate and impersonate can grant rights one does not have, or act as another account.'] },
}
const IDS = Object.keys(RBAC_TEXT) as RbacId[]

export default function RbacPanel({ clusterId, canManage }: { clusterId: string; canManage: boolean }) {
  const t = useT()
  const { data, error, isLoading, mutate } = useView<RbacView>(clusterId, 'rbac')
  const [only, setOnly] = useState<RbacId | ''>('')
  const [fix, setFix] = useState(false)
  const items = data?.items ?? []
  const count = (id: RbacId) => items.filter(i => i.id === id).length
  const can = data ? safeToTurnOff(data) : []

  return (
    <Box sx={{ mb: 6 }}>
      <Loading on={isLoading} />
      <Problem error={error} />
      <Typography variant='body2' color='text.secondary' sx={{ mb: 3, maxWidth: 900 }}>{t('CIS 5.1 (권한·서비스 계정) 항목을 계정마다 짚습니다. 노드 점검은 실패 여부만 알려 주므로, 여기서 어느 계정이 어느 연결로 권한을 받았는지 보고 고치세요. 쿠버네티스와 배포판이 스스로 만든 것(system: 이름, kube-system 계정)은 뺐습니다.', 'Points at the account behind each CIS 5.1 item (rights and service accounts). The node check only says pass or fail; here you see which account got which right through which binding. What Kubernetes and the distribution made themselves (system: names, kube-system accounts) is left out.')}</Typography>
      {data && <>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', mb: 4 }}>
          {IDS.map(id => {
            const n = count(id)
            const on = only === id

            return (
              <Box key={id} role='button' tabIndex={0} aria-pressed={on} onClick={() => setOnly(on ? '' : id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOnly(on ? '' : id) } }}
                sx={{ display: 'flex', gap: 2, alignItems: 'center', p: 2.5, border: 1, borderRadius: 1, cursor: 'pointer', borderColor: on ? 'primary.main' : 'divider' }}>
                <Box component='i' className={RBAC_TEXT[id].icon} sx={{ fontSize: 22, color: n ? 'text.primary' : 'text.disabled' }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant='caption' color='text.secondary'>CIS {id}</Typography>
                  <Typography variant='body2' noWrap title={t(...RBAC_TEXT[id].name)}>{t(...RBAC_TEXT[id].name)}</Typography>
                </Box>
                {n ? <State level={RBAC_TEXT[id].level}>{n}</State> : <State level='ok'>{t('없음', 'None')}</State>}
              </Box>
            )
          })}
        </Box>
        {only && <Alert severity='info' sx={{ mb: 3 }}>{t(...RBAC_TEXT[only].why)}</Alert>}
        {(!only || only === '5.1.5') && can.length > 0 && (
          <Alert severity='warning' sx={{ mb: 3 }} action={canManage && <Button color='inherit' size='small' onClick={() => setFix(true)}>{t('토큰 끄기', 'Turn off')}</Button>}>
            {t(`기본 서비스 계정에 토큰이 저절로 붙는 네임스페이스 ${can.length}곳은 그 계정에 권한이 없어 끄더라도 앱이 API 를 잃지 않습니다 (5.1.5).`, `In ${can.length} namespaces the default account mounts its token but has no rights, so turning it off takes no API access from the apps (5.1.5).`)}
          </Alert>
        )}
        <Rows<RbacItem> rows={items.filter(i => !only || i.id === only)} keyOf={(_, i) => String(i)} max='55vh' empty={t('걸린 것이 없습니다.', 'Nothing was found.')}
          columns={[
            { head: 'CIS', cell: r => <State level={r.moavi ? 'idle' : RBAC_TEXT[r.id].level}>{r.id}</State> },
            { head: t('항목', 'Check'), cell: r => t(...RBAC_TEXT[r.id].name) },
            { head: t('누가', 'Who'), cell: r => <>{r.kind} {r.who}{r.moavi && <Chip size='small' sx={{ ml: 1 }} label={t('MOAVI 관리 계정', 'MOAVI account')} />}</> },
            { head: t('어디서', 'Where'), cell: r => (r.scope === '*' ? t('클러스터 전체', 'Whole cluster') : r.scope) },
            { head: t('무엇으로', 'Through'), cell: r => [r.via, r.role].filter(Boolean).join(' → ') || '—' },
            { head: t('내용', 'Detail'), cell: r => r.detail || '—' },
          ]} />
        {items.some(i => i.moavi) && <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 2 }}>{t('MOAVI 관리 계정(kube-system/moavi)은 MOAVI 가 이 클러스터를 관리하려고 쓰는 것입니다. 지우면 MOAVI 에서 클러스터를 다룰 수 없습니다.', 'The MOAVI account (kube-system/moavi) is how MOAVI manages this cluster. Removing it cuts MOAVI off.')}</Typography>}
      </>}
      {fix && <FixDialog clusterId={clusterId} namespaces={can} t={t} onClose={() => setFix(false)} onDone={() => mutate()} />}
    </Box>
  )
}

function FixDialog({ clusterId, namespaces, t, onClose, onDone }: { clusterId: string; namespaces: string[]; t: T; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<string[]>(namespaces)
  const flip = (n: string) => setPicked(p => (p.includes(n) ? p.filter(x => x !== n) : [...p, n]))

  return (
    <Confirm title={t('기본 서비스 계정 토큰 끄기', 'Turn off the default account token')} button={t('끄기', 'Turn off')} onClose={onClose}
      onRun={async () => { if (picked.length) await runAction(clusterId, 'defaultToken', { namespaces: picked }); onDone() }}
      text={t('고른 네임스페이스의 기본(default) 서비스 계정에 automountServiceAccountToken: false 를 넣습니다. 이 계정들에는 권한이 없어 앱이 쓰던 API 를 잃지 않습니다. 이미 도는 파드는 그대로이고, 새로 뜨는 파드부터 토큰이 붙지 않습니다. 파드에 automountServiceAccountToken: true 를 적은 앱은 계속 받습니다.', 'Sets automountServiceAccountToken: false on the default service account of the namespaces picked. These accounts have no rights, so apps lose no API access. Running pods stay as they are; new pods start without the token. Pods that set automountServiceAccountToken: true still get it.')}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, maxHeight: 240, overflow: 'auto' }}>
        {namespaces.map(n => <FormControlLabel key={n} control={<Checkbox size='small' checked={picked.includes(n)} onChange={() => flip(n)} />} label={n} />)}
      </Box>
    </Confirm>
  )
}
