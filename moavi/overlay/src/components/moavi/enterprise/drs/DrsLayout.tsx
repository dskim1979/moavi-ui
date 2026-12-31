'use client'

import { createContext, Suspense, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Dialog, useMediaQuery, useTheme } from '@mui/material'

type Fold = 'details' | 'rules' | 'history' | 'settings'
export type DrsTarget = Fold | 'overview' | 'load' | 'moves' | 'placement' | 'trend' | 'map'

const aliases = new Map<string, DrsTarget>([
  ['0', 'overview'], ['now', 'overview'], ['overview', 'overview'], ['load', 'load'],
  ['1', 'moves'], ['recommendations', 'moves'], ['moves', 'moves'], ['todo', 'moves'],
  ['2', 'history'], ['history', 'history'], ['migrations', 'history'],
  ['3', 'rules'], ['rules', 'rules'], ['affinity', 'rules'], ['affinity-rules', 'rules'],
  ['4', 'settings'], ['config', 'settings'], ['configuration', 'settings'], ['settings', 'settings'],
  ['details', 'details'], ['placement', 'placement'], ['map', 'map'], ['trend', 'trend'],
])

export function DrsLocation({ jump }: { jump: (target: DrsTarget) => void }) {
  const search = useSearchParams()
  const tab = search?.get('tab') || search?.get('section')
  useEffect(() => {
    const sync = () => {
      const key = window.location.hash.slice(1) || tab
      const target = key && aliases.get(key.toLowerCase().replace(/^(drs-|fold-)/, ''))
      if (target) jump(target)
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [tab, jump])
  return null
}

export function useDrsSections(ready: boolean, openSettings?: () => void) {
  const [open, setOpen] = useState<Partial<Record<Fold, boolean>>>({})
  const [target, setTarget] = useState<DrsTarget | null>(null)
  // MOAVI: 이동 기록은 따로 탭 — 지금 상태 화면이 세로로 너무 길어지지 않게
  const [view, setView] = useState<'now' | 'history'>('now')
  const jump = useCallback((to: DrsTarget) => {
    const fold = to === 'map' || to === 'trend' || to === 'placement' ? 'details' : to
    // MOAVI: 설정은 머리줄 단추의 창 하나로 — 아래 칸(설정 열기 + 요약)은 겹쳐서 뺐다
    if (fold === 'settings') { openSettings?.(); return }
    setView(fold === 'history' ? 'history' : 'now')
    if (fold === 'history' || fold === 'rules' || fold === 'details') {
      setOpen(prev => ({ ...prev, [fold]: true }))
    }
    setTarget(to)
  }, [openSettings])

  useEffect(() => {
    if (!ready || !target) return
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById('drs-' + target)
      el?.focus({ preventScroll: true })
      // MOAVI: 이동 기록은 탭 — 맨 위(탭 스위치가 보이게)에서 시작, 칸으로 내려가지 않음
      if (target === 'history') { window.scrollTo?.({ top: 0 }); setTarget(null); return }
      const smooth = target === 'rules' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      el?.scrollIntoView?.({ block: 'start', behavior: smooth ? 'smooth' : 'auto' })
      setTarget(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, target])

  const fold = (name: Fold) => ({
    name, expanded: !!open[name],
    toggle: () => setOpen(prev => ({ ...prev, [name]: !prev[name] })),
  })
  return { jump, view, setView, fold, location: <Suspense fallback={null}><DrsLocation jump={jump} /></Suspense> }
}

export function DrsRulesButton({ count, onClick }: { count?: number; onClick: () => void }) {
  const t = useTranslations('drsOverview')
  return <button type="button" className="da-btn da-rules-jump" onClick={onClick}
    aria-label={count == null ? t('rules') : t('rules') + ' ' + count}
    aria-controls="drs-rules" title={t('rulesHint')}>
    <i className="ri-links-line" aria-hidden="true" /><span>{t('rules')}</span>
    {count != null && <b className="da-count">{count}</b>}
  </button>
}

// 도구의 상태와 이벤트는 각 패널에서 관리하고, 표시 위치만 제목 옆으로 옮긴다.
const FoldTools = createContext<HTMLDivElement | null>(null)

export function DrsFoldTools({ children }: { children: ReactNode }) {
  const target = useContext(FoldTools)
  return target ? createPortal(children, target) : <>{children}</>
}

export function DrsHistoryTools({ active, children }: { active: number; children: ReactNode }) {
  const compact = useMediaQuery('(max-width: 640px)')
  const [open, setOpen] = useState(false)
  const t = useTranslations('drsOverview')
  if (!compact) return <DrsFoldTools>{children}</DrsFoldTools>

  return <>
    <DrsFoldTools>
      <button type="button" className="da-btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <i className="ri-filter-3-line" aria-hidden="true" />{t('historyFilters')}
        {active > 0 && <b className="da-count">{active}</b>}
      </button>
    </DrsFoldTools>
    <DrsDialog open={open} onClose={() => setOpen(false)} title={t('historyFilters')} icon="ri-filter-3-line">
      <div className="da-stack da-pad">{children}</div>
    </DrsDialog>
  </>
}

export function DrsFold({ name, expanded, toggle, hint, expandedHint, children }: {
  name: Fold; expanded: boolean; toggle: () => void; hint?: ReactNode; expandedHint?: ReactNode; children: ReactNode
}) {
  const t = useTranslations('drsOverview')
  const [tools, setTools] = useState<HTMLDivElement | null>(null)
  const icon = { details: 'stack', rules: 'links', history: 'history', settings: 'settings-3' }[name]
  return <section className="da-card da-fold" aria-labelledby={'drs-' + name}>
    <div className="da-fold-head">
      <h2>
        <button type="button" id={'drs-' + name} className="da-toggle" aria-expanded={expanded}
          aria-controls={expanded ? 'drs-panel-' + name : undefined} onClick={toggle}>
          <i className={'ri-' + icon + '-line'} aria-hidden="true" />{t(name)}
          {(expanded ? expandedHint : hint) && <small>{expanded ? expandedHint : hint}</small>}
          <i className={expanded ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} aria-hidden="true" />
        </button>
      </h2>
      <div className={'da-fold-tools da-tools-' + name} ref={setTools} />
    </div>
    {expanded && <div className="da-stack da-fold-body" id={'drs-panel-' + name}>
      <FoldTools.Provider value={tools}>{children}</FoldTools.Provider>
    </div>}
  </section>
}

export function DrsScope({ options, selected, onChange }: {
  options: { id: string; label: string }[]; selected: string; onChange: (id: string) => void
}) {
  const t = useTranslations()
  return <label className="da-scope"><i className="ri-server-line" />
    <select aria-label={t('drsPage.clusterLabel')} value={selected} onChange={e => onChange(e.target.value)}>
      {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select>
  </label>
}

export function DrsDialog({ open, onClose, title, icon, children, width = 580 }: {
  open: boolean; onClose: () => void; title: string; icon: string; children: ReactNode; width?: number
}) {
  const id = useId()
  const theme = useTheme()
  const t = useTranslations()
  return <Dialog scroll="body" open={open} maxWidth={false} onClose={onClose} aria-labelledby={id}
    PaperProps={{ className: 'drs-a da-modal', ...{ 'data-theme': theme.palette.mode }, style: { width } }}>
    <div className="da-head"><i className={icon} /><h2 id={id}>{title}</h2>
      <button className="da-link" onClick={onClose} aria-label={t('common.close')}><i className="ri-close-line" /></button>
    </div>
    {children}
  </Dialog>
}
