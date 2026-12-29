'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { Box, ButtonBase, IconButton, Pagination } from '@mui/material'
import { useTranslations } from 'next-intl'
import { RecoveryMetrics } from '@/components/moavi/enterprise/RecoveryOverview'
import {
  NetMetrics,
  NetPanel,
  NetSearch,
  NetSelect,
  netBorder,
  netRow,
  useNetText,
  type NetMetric
} from '@/components/moavi/enterprise/network/NetPanels'

export type Column<T> = {
  label: string
  value?: (item: T) => string | number
  view?: (item: T, expanded: boolean) => ReactNode
}

type Filter<T> = [string, string, (item: T) => boolean]

export function useRecoveryList<T>(
  rows: T[],
  config: {
    overview?: boolean
    title: string
    id: (item: T) => string
    columns: Column<T>[]
    search: (item: T) => string
    filters: Filter<T>[]
    metrics: (NetMetric & { filter?: string })[]
    icon?: string
    rowTestId?: (item: T) => string
    selected?: string | null
    controls?: ReactNode
    searchTestId?: string
    filterTestId?: string
    renderRows?: (shown: T[], active: T | undefined, select: (item: T) => void) => ReactNode
    onClose?: () => void
    onSelect?: (item: T) => void
  }
) {
  const tr = useNetText()
  const t = useTranslations('siteRecovery.workspace')
  const [searching, showSearch] = useState(false)
  const [query, search] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [sort, setSort] = useState({ index: -1, desc: false })
  const [choice, choose] = useState<string>()
  const { columns, id, filters, metrics, title, icon } = config
  const set = (v: string) => {
    setPage(1)
    setFilter(v)
  }
  const match = filters.find(([key]) => key === filter)?.[2]
  const q = query.trim().toLowerCase()
  const matches = rows.filter(item => (!match || match(item)) && (!q || config.search(item).toLowerCase().includes(q)))
  const value = columns[sort.index]?.value
  if (value)
    matches.sort((a, b) => {
      const x = value(a),
        y = value(b)
      return (
        (sort.desc ? -1 : 1) *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), tr('ko', 'en'), { numeric: true }))
      )
    })
  const pages = Math.max(1, Math.ceil(matches.length / size))
  const current = Math.min(page, pages)
  const shown = matches.slice((current - 1) * size, current * size)
  const active = shown.find(item => id(item) === (config.selected === undefined ? choice : config.selected))
  const close = () => {
    choose(undefined)
    config.onClose?.()
  }
  const select = (item: T) => {
    // 같은 계획의 다른 VM이 현재 필터나 페이지 밖에 있어도 선택한 행으로 이동한다.
    const index = matches.indexOf(item)
    if (index < 0) reset()
    setPage(1 + Math.floor((index < 0 ? rows.indexOf(item) : index) / size))
    choose(id(item))
    config.onSelect?.(item)
  }
  const reset = () => {
    search('')
    set('')
    setSort({ index: -1, desc: false })
    close()
  }
  const toggle = (item: T) => item === active ? close() : select(item)
  const Metrics = config.overview ? RecoveryMetrics : NetMetrics
  const summary = searching && metrics.length > 0 && (
    <Metrics
      items={metrics.map(({ filter: key, ...item }) =>
        key === undefined
          ? item
          : { ...item, active: (config.overview || key !== '') && key === filter,
              onClick: config.overview && item.onClick ? item.onClick : () => set(key === filter ? '' : key) }
      )}
    />
  )
  const withDetail = (detail?: ReactNode) => (
    <NetPanel
      sx={{
        borderRadius: '12px',
        '& > div:first-child': { minHeight: 48, bgcolor: 'background.paper', fontSize: 16, px: 2 },
        '& input[type=search]': { width: 210, maxWidth: '100%' },
        '& button, & input, & select': { fontFamily: 'inherit', borderRadius: '3px' },
        '& .MuiChip-root': { borderRadius: '3px' },
        '& button:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)' }
      }}
      icon={icon}
      title={title + ' · ' + matches.length}
      action={
        <>
          <IconButton size='small' color={query || filter ? 'primary' : 'default'}
            aria-label={title + ' · ' + t('search')} aria-expanded={searching} onClick={() => showSearch(v => !v)}>
            <i aria-hidden className='ri-search-line' />
          </IconButton>
          {searching && <>
          <Box data-testid={config.searchTestId} sx={{ maxWidth: '100%' }}>
          <NetSearch
            label={title + tr(' 검색', ' search')}
            value={query}
            onChange={v => {
              search(v)
              setPage(1)
            }}
          />
          </Box>
          <Box data-testid={config.filterTestId} sx={{ maxWidth: '100%' }}>
          <NetSelect
            label={tr('상태', 'Status')}
            value={filter}
            options={[
              ['', tr('전체 상태', 'All states')],
              ...filters.map(([k, label]): [string, string] => [k, label])
            ]}
            onChange={set}
          />
          </Box>
          <ButtonBase sx={{ px: 1, height: 32 }} onClick={reset}>
            {tr('초기화', 'Reset')}
          </ButtonBase>
          </>}
          {config.controls}
        </>
      }
    >
      {config.renderRows ? config.renderRows(shown, active, toggle) : <Box sx={{ overflowX: 'auto' }}>
        <Box
          component='table'
          aria-label={title}
          sx={{
            width: '100%',
            minWidth: 0,
            textAlign: 'left',
            borderCollapse: 'collapse',
            fontVariantNumeric: 'tabular-nums',
            '& > thead > tr > th, & > tbody > tr > td': { borderBottom: netBorder, whiteSpace: 'normal', height: 46, fontSize: 14, wordBreak: 'keep-all', overflowWrap: 'anywhere' },
            '& > thead > tr > th': { height: 38, fontSize: 13, color: 'text.secondary' },

            '& tr[aria-selected]': { cursor: 'pointer' },
            '& tr[aria-selected]:hover, & tr[aria-selected=true]': { bgcolor: 'action.selected' },
            '@media (max-width: 850px)': {
              '& > thead > tr': { display: 'flex', flexWrap: 'wrap', bgcolor: 'action.hover' },
              '& > thead > tr > th': { height: 'auto', px: 1, py: 0.5, bgcolor: 'transparent' },
              '& > tbody > tr': { display: 'block', borderBottom: netBorder },
              '& > tbody > tr > td': { display: 'block', height: 'auto', border: 0 },
              '& > tbody > tr > td[data-label]::before': { content: 'attr(data-label)', color: 'text.secondary', display: 'inline-block', minWidth: '35%', pr: 1 }
            },
            '& tr:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)', outlineOffset: '-2px' }
          }}
        >
          <thead>
            <tr>
              {columns.map((col, i) => (
                <th key={i} aria-sort={sort.index !== i ? 'none' : sort.desc ? 'descending' : 'ascending'}>
                  {!col.value ? (
                    col.label
                  ) : (
                    <ButtonBase
                      sx={{ font: 'inherit', gap: 0.5 }}
                      onClick={() => {
                        setPage(1)
                        setSort({ index: i, desc: sort.index === i ? !sort.desc : false })
                      }}
                    >
                      {col.label}
                      <i
                        aria-hidden
                        className={
                          sort.index !== i
                            ? 'ri-expand-up-down-line'
                            : sort.desc
                              ? 'ri-arrow-down-line'
                              : 'ri-arrow-up-line'
                        }
                      />
                    </ButtonBase>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(item => (
              <Fragment key={id(item)}>
              <tr
                aria-expanded={item === active}
                data-testid={config.rowTestId?.(item)}
                tabIndex={0}
                aria-selected={item === active}
                onClick={e => {
                  if (!(e.target as Element).closest('button,a,input,select,label')) toggle(item)
                }}
                onKeyDown={e => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    toggle(item)
                  }
                }}
              >
                {columns.map((col, i) => (
                  <td key={i} data-label={col.label}>{col.view ? col.view(item, item === active) : col.value?.(item)}</td>
                ))}
              </tr>
              {item === active && detail && <tr>
                <Box component='td' colSpan={columns.length} sx={{ '&&': { p: { xs: 1, md: 2 }, bgcolor: 'action.hover', whiteSpace: 'normal' } }}>
                  <Box sx={{ minWidth: 0, width: '100%', display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1.5 }}>{detail}</Box>
                </Box>
              </tr>}
              </Fragment>
            ))}
          </tbody>
        </Box>
      </Box>}
      {!matches.length && (
        <Box sx={{ p: 3, fontSize: 14, color: 'text.secondary' }}>
          {tr('표시할 항목이 없습니다.', 'No matching items.')}
        </Box>
      )}
      {(pages > 1 || size !== 10 && matches.length > 5) && <Box sx={{ ...netRow, p: 1, fontSize: 13 }}>
        <NetSelect
          label={tr('페이지당 행', 'Rows per page')}
          options={[5, 10, 20, 50].map(n => [String(n), n + tr('개씩', ' per page')])}
          value={String(size)}
          onChange={v => {
            setPage(1)
            setSize(Number(v))
          }}
        />
        <Pagination
          sx={{ ml: 'auto' }}
          size='small'
          shape='rounded'
          count={pages}
          page={current}
          onChange={(_, v) => setPage(v)}
        />
      </Box>}
    </NetPanel>
  )
  const showFirst = (item: T) => {
    reset()
    choose(id(item))
    setPage(1 + Math.floor(rows.indexOf(item) / size))
    config.onSelect?.(item)
  }
  return { summary, get table() { return withDetail() }, withDetail, active, shown, select, toggle, reset, showFirst, query }
}
