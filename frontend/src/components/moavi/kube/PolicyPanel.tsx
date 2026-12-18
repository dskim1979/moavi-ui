'use client'

// MOAVI 쿠버네티스 — 클러스터 정책: 규칙마다 끔·알리기·막기, 지금 어긴 앱
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Chip, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'

import type { PolicyView, RuleId } from '@/lib/moavi/kube/policy'

import type { PanelProps } from './MoaviKube'
import { api, ApiError, BASE, Confirm, explain, Loading, Rows, Section, State, useT } from './shared'

type Mode = 'off' | 'warn' | 'deny'
type Draft = { id: RuleId; mode: Mode; registries: string; label: string }
const RULE_TEXT: Record<RuleId, { icon: string; title: [string, string]; what: [string, string] }> = {
  registries: { icon: 'ri-archive-stack-line', title: ['허용한 저장소의 이미지만', 'Images from allowed registries only'], what: ['회사가 검사한 컨테이너 저장소(Harbor 등)의 이미지만 쓰게 합니다.', 'Only images from the registries your company checks, such as Harbor.'] },
  noLatest: { icon: 'ri-price-tag-3-line', title: ['정해진 버전의 이미지만', 'Fixed image versions only'], what: ['latest 나 태그가 없는 이미지는 언제 바뀔지 몰라 막습니다.', 'latest or untagged images can change at any time.'] },
  limits: { icon: 'ri-dashboard-3-line', title: ['자원 요청과 한도 필수', 'Requests and limits required'], what: ['컨테이너마다 CPU·메모리 요청과 메모리 한도를 적게 해 한 앱이 노드를 다 쓰지 못하게 합니다.', 'Every container states CPU and memory requests and a memory limit, so one app cannot take a whole node.'] },
  privileged: { icon: 'ri-shield-keyhole-line', title: ['특권 컨테이너 금지', 'No privileged containers'], what: ['특권 모드, 노드의 네트워크·프로세스·폴더를 쓰는 앱을 막습니다.', 'No privileged mode, and no access to the network, processes or folders of the node.'] },
  label: { icon: 'ri-bookmark-3-line', title: ['담당자 이름표 필수', 'Owner label required'], what: ['앱마다 담당 팀이나 사람을 적은 이름표를 붙이게 합니다.', 'Every app carries a label that names its owner.'] },
}
const ORDER: RuleId[] = ['registries', 'noLatest', 'limits', 'privileged', 'label']
const list = (s: string) => s.split(/[\s,]+/).map(x => x.trim()).filter(Boolean)

export default function PolicyPanel({ cluster, canManage, go }: PanelProps) {
  const t = useT()
  const url = `${BASE}/${cluster.id}/policy`
  const { data: d, error, isLoading, mutate } = useSWR<PolicyView, ApiError>(url, (u: string) => api<PolicyView>(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const [draft, setDraft] = useState<Draft[]>([])
  const [skip, setSkip] = useState('')
  const [ask, setAsk] = useState(false)
  const [rule, setRule] = useState<RuleId | ''>('')
  useEffect(() => {
    if (!d) return
    setDraft(ORDER.map(id => { const r = d.rules.find(x => x.id === id); return { id, mode: r?.mode ?? 'off', registries: (r?.registries ?? []).join(', '), label: r?.label ?? 'owner' } }))
    setSkip(d.skip.join(', '))
  }, [d])
  const set = (id: RuleId, patch: Partial<Draft>) => setDraft(x => x.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const body = { rules: draft.map(r => ({ id: r.id, mode: r.mode, ...(r.id === 'registries' && r.mode !== 'off' ? { registries: list(r.registries) } : {}), ...(r.id === 'label' && r.mode !== 'off' ? { label: r.label.trim() } : {}) })), skip: list(skip) }
  const changed = !!d && JSON.stringify(body) !== JSON.stringify({ rules: ORDER.map(id => { const r = d.rules.find(x => x.id === id)!; return { id, mode: r.mode, ...(id === 'registries' && r.mode !== 'off' ? { registries: r.registries ?? [] } : {}), ...(id === 'label' && r.mode !== 'off' ? { label: r.label ?? '' } : {}) } }), skip: d.skip })
  const blocking = draft.filter(r => r.mode === 'deny' && (d?.preview[r.id] ?? 0) > 0 && d?.rules.find(x => x.id === r.id)?.mode !== 'deny')
  const save = async () => {
    try { await api(url, { method: 'POST', body: JSON.stringify(body) }) } catch (e) { const x = e as ApiError; throw new Error(x.code === 'policy.registries' ? t('허용할 저장소를 하나 이상 적으세요.', 'Enter at least one allowed registry.') : x.code === 'policy.label' ? t('이름표 이름을 적으세요.', 'Enter the label name.') : explain(e, t)) }
    await mutate()
  }
  const shown = (d?.violations ?? []).filter(v => !rule || v.rule === rule)

  return (
    <Box>
      <Loading on={isLoading} />
      {error && <Alert severity='error' sx={{ my: 2 }}>{explain(error, t)}</Alert>}
      {d && !d.supported && <Alert severity='info'>{t('이 클러스터의 쿠버네티스는 정책 검사(ValidatingAdmissionPolicy)를 지원하지 않습니다. 1.30 이상으로 올리면 쓸 수 있습니다.', 'This Kubernetes version has no admission policies (ValidatingAdmissionPolicy). Upgrade to 1.30 or later.')}</Alert>}
      {d?.supported && <>
        <Section title={t('클러스터 정책', 'Cluster policies')} note={t('앱이 클러스터에 들어올 때 지켜야 할 규칙', 'Rules every app must follow to get in')}
          action={canManage && <Box sx={{ display: 'flex', gap: 2 }}><Button size='small' disabled={!changed} onClick={() => mutate()}>{t('되돌리기', 'Reset')}</Button><Button size='small' variant='contained' disabled={!changed} onClick={() => setAsk(true)}>{t('적용', 'Apply')}</Button></Box>}>
          <Typography variant='body2' color='text.secondary' sx={{ mb: 4, maxWidth: 860 }}>{t('쿠버네티스에 들어 있는 검사를 쓰므로 따로 설치하는 프로그램이 없습니다. 알리기는 앱을 받아들이되 경고를 돌려주고 감사 로그에 남기고, 막기는 규칙을 어긴 앱을 받지 않습니다. 이미 돌고 있는 앱은 멈추지 않습니다.', 'Uses the checks built into Kubernetes, so nothing is installed. Warn lets the app in, returns a warning and writes an audit entry. Block refuses apps that break the rule. Apps that already run are not stopped.')}</Typography>
          <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
            {draft.map(r => {
              const n = d.preview[r.id]

              return (
                <Box key={r.id} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 4, display: 'flex', gap: 3 }}>
                  <Box sx={{ width: 40, height: 40, borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: r.mode === 'deny' ? 'error.main' : r.mode === 'warn' ? 'warning.main' : 'action.selected', color: r.mode === 'off' ? 'text.secondary' : '#fff', flexShrink: 0 }}><i className={RULE_TEXT[r.id].icon} style={{ fontSize: 20 }} /></Box>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
                      <Typography variant='subtitle2'>{t(...RULE_TEXT[r.id].title)}</Typography>
                      <ToggleButtonGroup size='small' exclusive value={r.mode} disabled={!canManage} onChange={(_, m) => m && set(r.id, { mode: m })} aria-label={t(...RULE_TEXT[r.id].title)}>
                        <ToggleButton value='off'>{t('끔', 'Off')}</ToggleButton><ToggleButton value='warn'>{t('알리기', 'Warn')}</ToggleButton><ToggleButton value='deny'>{t('막기', 'Block')}</ToggleButton>
                      </ToggleButtonGroup>
                    </Box>
                    <Typography variant='body2' color='text.secondary' sx={{ mt: 1 }}>{t(...RULE_TEXT[r.id].what)}</Typography>
                    {r.id === 'registries' && <TextField fullWidth size='small' sx={{ mt: 3 }} disabled={!canManage} label={t('허용할 저장소 (쉼표로 나눔)', 'Allowed registries (comma separated)')} placeholder='harbor.example.com/, registry.k8s.io/' value={r.registries} onChange={e => set(r.id, { registries: e.target.value })} />}
                    {r.id === 'label' && <TextField size='small' sx={{ mt: 3, width: 260 }} disabled={!canManage} label={t('이름표 이름', 'Label name')} value={r.label} onChange={e => set(r.id, { label: e.target.value })} />}
                    <Box sx={{ mt: 2 }}>{r.id === 'registries' && !d.rules.find(x => x.id === 'registries')?.registries?.length ? <Typography variant='caption' color='text.secondary'>{t('저장소를 적고 적용하면 어긴 앱을 셉니다.', 'Counted once registries are applied.')}</Typography> : <State level={n ? 'warn' : 'ok'}>{n ? t(`지금 어긴 앱 ${n}개`, `${n} apps break it now`) : t('지금 어긴 앱 없음', 'No app breaks it now')}</State>}</Box>
                  </Box>
                </Box>
              )
            })}
          </Box>
          <TextField fullWidth size='small' sx={{ mt: 4 }} disabled={!canManage} label={t('규칙을 보지 않을 네임스페이스 (쉼표로 나눔)', 'Namespaces to leave out (comma separated)')} value={skip} onChange={e => setSkip(e.target.value)} helperText={t('kube-system 과 저장소·네트워크 드라이버의 네임스페이스는 늘 빠집니다.', 'kube-system and the namespaces of storage and network drivers are always left out.')} />
        </Section>
        <Section title={t('규칙을 어긴 앱', 'Apps that break a rule')} note={t('켜 둔 규칙 기준', 'For the rules that are on')}>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 3 }}><Chip label={`${t('전체', 'All')} ${d.violations.length}`} color={rule ? 'default' : 'primary'} onClick={() => setRule('')} />{ORDER.filter(id => d.violations.some(v => v.rule === id)).map(id => <Chip key={id} label={`${t(...RULE_TEXT[id].title)} ${d.violations.filter(v => v.rule === id).length}`} color={rule === id ? 'primary' : 'default'} onClick={() => setRule(id)} />)}</Box>
          <Rows rows={shown} keyOf={(v, i) => `${v.rule}-${v.target}-${i}`} max='55vh' empty={d.rules.some(r => r.mode !== 'off') ? t('어긴 앱이 없습니다.', 'No app breaks a rule.') : t('켜 둔 규칙이 없습니다.', 'No rule is on.')} onPick={v => { const [kind, name] = v.target.split('/'); go('resources', { kind, name, ns: v.namespace }) }}
            columns={[{ head: t('규칙', 'Rule'), cell: v => t(...RULE_TEXT[v.rule].title) }, { head: t('앱', 'App'), cell: v => `${v.namespace}/${v.target}` }, { head: t('내용', 'Detail'), cell: v => v.detail }]} />
        </Section>
      </>}
      {ask && <Confirm danger={!!blocking.length} title={t('정책 적용', 'Apply the policies')} button={t('적용', 'Apply')} onClose={() => setAsk(false)} onRun={save}
        text={blocking.length ? t(`${blocking.map(r => t(...RULE_TEXT[r.id].title)).join(', ')}: 지금 이 규칙을 어긴 앱이 있습니다. 막기로 바꾸면 그 앱을 다시 배포하거나 개수를 늘릴 때 거절됩니다. 먼저 알리기로 두고 고치기를 권합니다.`, `${blocking.map(r => t(...RULE_TEXT[r.id].title)).join(', ')}: some apps break these rules now. With Block, redeploying or scaling them will be refused. Consider Warn first.`) : t('바뀐 규칙을 클러스터에 적용합니다. 이미 돌고 있는 앱은 멈추지 않습니다.', 'The changed rules are applied to the cluster. Apps that already run are not stopped.')} />}
    </Box>
  )
}
