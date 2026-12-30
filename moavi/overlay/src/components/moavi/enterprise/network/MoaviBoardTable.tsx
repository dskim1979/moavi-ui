'use client'

import { useState, type ReactNode } from 'react'
import { useLocale } from 'next-intl'
import { Box, Button, ButtonBase, Dialog, IconButton, Pagination, Typography } from '@mui/material'

export type Field = { label: string; value: string | number; view?: ReactNode; numeric?: boolean }
export type BoardRow = {
  id: string
  fields: Field[]
  extra?: Field[]
  action?: ReactNode
  hint?: string
  link?: ReactNode
  highlight?: boolean
  testid?: string
  recent?: number
}

const border = '1px solid var(--mui-palette-divider)'
export default function MoaviBoardTable({
  rows,
  title,
  initial,
  initialSelection,
  onCloseDetail,
  footer,
  onPolicy,
  testid,
}: {
  rows: BoardRow[]
  title: string
  initial?: number
  initialSelection?: string
  onCloseDetail?: () => void
  footer?: ReactNode
  onPolicy: () => void
  testid?: string
}) {
  const en = useLocale() !== 'ko'
  const [sort, setSort] = useState({ index: initial ?? -1, desc: true })
  const [page, setPage] = useState(1)
  const [selected, select] = useState<string>(initialSelection)
  const current = rows.find((row) => row.id === selected)
  const columns = rows[0].fields
  const pages = Math.ceil(rows.length / 5)
  const active = Math.min(page, pages)
  const ordered =
    sort.index < 0 || !columns[sort.index]
      ? rows
      : [...rows].sort((a, b) => {
          const x = a.fields[sort.index].value
          const y = b.fields[sort.index].value
          const diff =
            typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), en ? 'en' : 'ko', { numeric: true })
          return (sort.desc ? -diff : diff) || (b.recent ?? 0) - (a.recent ?? 0)
        })
  const close = () => { select(undefined); onCloseDetail?.() }
  const detail = en ? 'Details' : '상세 보기'
  return (
    <>
      <Box sx={{ minWidth: 0 }}>
        <Box
          component='table'
          data-testid={testid}
          aria-label={title}
          sx={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: 14,
            textAlign: 'left',
            fontVariantNumeric: 'tabular-nums',
            '& th, & td': { px: { xs: '3px', md: '8px' }, py: '4px', borderBottom: border, overflowWrap: 'anywhere', height: 45 },
            '& th': { height: 35, fontSize: 13, color: 'var(--dash-sub)', bgcolor: 'var(--dash-alt)' },
            '& td:not(:last-of-type)': { maxWidth: 245, whiteSpace: 'normal', overflowWrap: 'anywhere' },
            '@media(max-width: 900px)': {
              '&, & tbody, & thead': { display: 'block' },
              '& tr': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', p: 1, borderBottom: border },
              '& th, & td': { height: 'auto', border: 0, maxWidth: '100%', textAlign: 'left !important' },
              '& td': { flex: '1 1 135px' },
              '& td:before': { content: 'attr(data-label)', display: 'block', color: 'var(--dash-sub)', fontSize: 12 },
            },
            '& tbody tr': { cursor: 'pointer' },
            '& tbody tr:hover, & tbody tr:focus-visible, & tr[aria-selected=true]': { bgcolor: 'action.selected' },
            '& tr[data-high=true] td:first-of-type': { boxShadow: 'inset 3px 0 var(--mui-palette-error-main)' },
            '& tr[data-high=true]:not(:hover):not([aria-selected=true])': { background: 'rgba(var(--mui-palette-error-mainChannel) / 0.045)' },
          }}
        >
          <thead>
            <tr>
              {columns.map(({ label, numeric }, i) => (
                <th
                  key={i}
                  style={{ textAlign: numeric ? 'right' : 'left' }}
                  aria-sort={sort.index !== i ? 'none' : sort.desc ? 'descending' : 'ascending'}
                >
                  <ButtonBase
                    sx={{ font: 'inherit', gap: 0.5 }}
                    onClick={() => {
                      setPage(1)
                      setSort({ index: i, desc: sort.index === i ? !sort.desc : typeof columns[i].value === 'number' })
                    }}
                  >
                    {label}
                    <i
                      aria-hidden
                      className={sort.index !== i ? 'ri-expand-up-down-line' : sort.desc ? 'ri-arrow-down-line' : 'ri-arrow-up-line'}
                    />
                  </ButtonBase>
                </th>
              ))}
              <th style={{ textAlign: 'right' }}>{rows[0].action ? (en ? 'Decision' : '결정') : detail}</th>
            </tr>
          </thead>
          <tbody>
            {ordered.slice((active - 1) * 5, active * 5).map((row) => (
              <tr
                key={row.id}
                tabIndex={0}
                data-testid={row.testid}
                data-high={row.highlight}
                aria-selected={current === row}
                onClick={() => select(row.id)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    select(row.id)
                  }
                }}
              >
                {row.fields.map((f, i) => (
                  <td key={i} data-label={f.label} style={{ textAlign: f.numeric ? 'right' : 'left', fontWeight: f.numeric ? 650 : 500 }}>
                    {f.view ?? f.value}
                  </td>
                ))}
                <td>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
                    {row.action}
                    <IconButton size='small' aria-label={detail}>
                      <i className='ri-arrow-right-s-line' />
                    </IconButton>
                  </Box>
                </td>
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '7px', px: '12px', minHeight: 40, fontSize: 13, color: 'var(--dash-sub)' }}>
        <b>
          {en ? 'Total ' : '총 '}
          {rows.length.toLocaleString()}
          {en ? '' : '건'}
        </b>
        {footer}
        <Pagination size='small' shape='rounded' sx={{ ml: 'auto' }} count={pages} page={active} onChange={(_, n) => setPage(n)} />
      </Box>
      <Dialog
        fullWidth maxWidth='sm'
        open={!!current}
        onClose={close}
        aria-label={title + ' ' + detail}
        scroll='body'
      >
        {current && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', p: 2, borderBottom: border }}>
              <Typography variant='h6'>
                {title} · {detail}
              </Typography>
              <IconButton aria-label={en ? 'Close' : '닫기'} sx={{ ml: 'auto' }} onClick={close}>
                <i className='ri-close-line' />
              </IconButton>
            </Box>
            <Box component='dl' sx={{ px: 3, flex: 1 }}>
              {[...current.fields, ...(current.extra ?? [])].map((f, i) => (
                <Box
                  key={i}
                  sx={{ display: 'grid', gridTemplateColumns: '34% minmax(0,1fr)', gap: 1, py: 1.6, borderBottom: border, fontSize: 14 }}
                >
                  <Box component='dt' sx={{ color: 'text.secondary' }}>
                    {f.label}
                  </Box>
                  <Box component='dd' sx={{ m: 0, fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {f.view ?? f.value}
                  </Box>
                </Box>
              ))}
            </Box>
            {current.hint && <Typography sx={{ bgcolor: 'action.hover', p: 2, m: 2, fontSize: 14 }}>{current.hint}</Typography>}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, p: 2, borderTop: border, alignItems: 'center' }}>
              {current.action}
              {current.link}
              <Button onClick={onPolicy}>{en ? 'Go to policy' : '정책으로 이동'}</Button>
            </Box>
          </>
        )}
      </Dialog>
    </>
  )
}
