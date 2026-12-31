'use client'
import { useLocale, useTranslations } from 'next-intl'
import AuditActorCell from '@/components/security/AuditActorCell'
import { stamp } from './Glance'

function parse(details) {
  if (typeof details !== 'string') return details
  try {
    return JSON.parse(details)
  } catch {
    return details
  }
}
export function preview(row) {
  if (row.error_message) return row.error_message
  const data = parse(row.details)
  if (typeof data !== 'object' || data === null) return String(data ?? '')
  return Object.entries(data)
    .filter(([, v]) => v === null || typeof v !== 'object' || Object.keys(v).length)
    .slice(0, 2)
    .map(([k, v]) => k + ': ' + (typeof v === 'object' ? JSON.stringify(v) : String(v)))
    .join(', ')
}
export default function AuditRecord({ row }) {
  const locale = useLocale()
  const g = useTranslations('securityGlance')
  const details = parse(row.details)
  return (
    <div style={{ overflowWrap: 'anywhere' }}>
      <strong>{stamp(row.timestamp, locale)}</strong>
      <AuditActorCell row={row} />
      <p>
        {g('action')} · {row.action} · {row.status}
      </p>
      <p>
        {g('target')} · {[row.resource_name, row.resource_type, row.resource_id].filter(Boolean).join(' · ') || '—'}
      </p>
      <p>IP · {row.ip_address || '—'}</p>
      {row.error_message && <strong>{row.error_message}</strong>}
      <pre>{typeof details === 'string' ? details : JSON.stringify(details, null, 2)}</pre>
    </div>
  )
}
