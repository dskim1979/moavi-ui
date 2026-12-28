'use client'

import { useTranslations } from 'next-intl'

import { Box, Chip, IconButton, Switch, TableCell, Tooltip, useTheme, alpha } from '@mui/material'

import * as firewallAPI from '@/lib/api/firewall'
import { formatLogLevel } from '@/components/firewall/logLevels'
import RuleLogsButton from '@/components/firewall/RuleLogsButton'

import { WriteTip, useMicrosegWrite } from '../../microseg/microsegAccess'
import { moaviText } from '@/lib/moavi/theme/readableColor'

/**
 * The cells a firewall rule row is made of, shared by the four rules tables
 * (cluster policy, hosts, VMs/CTs, security groups).
 *
 * Each export is a fragment of `<TableCell>`s, not a whole `<TableRow>`: the
 * row itself carries per-panel drag & drop wiring and the security groups
 * table slips its own "Applied to" cell between Service and Action, so the
 * panels keep the row and compose these groups inside it.
 *
 * Column widths are duplicated from RulesTableHead on purpose (MUI needs
 * them on the cells too); the two files must stay in step.
 */

// Colour of the ACCEPT/DROP/REJECT chip. Deliberately NOT the ActionChip of
// `@/components/firewall/shared`: that one is drawn lighter (alpha 0.15/0.3)
// and belongs to the VM/node firewall tabs. These four tables use 0.22/0.35.
/**
 * Font size of the rules tables, shared with RulesTableHead. Was 11px, which
 * read noticeably smaller than the rest of the page.
 */
export const RULE_CELL_FONT_SIZE = 13

const ActionChip = ({ action }: { action: string }) => {
  const colors: Record<string, string> = { ACCEPT: '#22c55e', DROP: '#ef4444', REJECT: '#f59e0b' }
  const color = colors[action] || '#94a3b8'

  return <Chip size="small" label={action} sx={{ height: 22, fontSize: 11, fontWeight: 700, bgcolor: alpha(color, 0.22), color, border: `1px solid ${alpha(color, 0.35)}`, minWidth: 70 }} />
}

interface RuleCellsProps {
  rule: firewallAPI.FirewallRule
  /**
   * A `type: 'group'` rule references a security group instead of describing
   * traffic: source, destination and service collapse to a dash and the
   * direction/action chips turn purple. Only cluster, host and VM/CT rules
   * can be group rules — PVE security groups cannot nest, so the security
   * groups table leaves this off and keeps its plain rendering.
   */
  isGroupRule?: boolean
}

interface RuleLeadingCellsProps extends RuleCellsProps {
  /**
   * Whether the rule's Active switch reads as on. Every table passes
   * `isRuleEnabled(rule)`: a disabled rule reaches the UI without `enable`,
   * so "anything but 0" would read it as on (#1015).
   */
  enabled: boolean
  onToggleEnable: () => void
  /** Why the rule cannot be changed here (a rule of a group micro-segmentation manages); the switch is then off. */
  locked?: string
  /** A write of the panel is running: the switch waits for it. */
  busy?: boolean
}

/** Drag handle, position, Active switch and direction chip. */
export function RuleRowLeadingCells({ rule, isGroupRule = false, enabled, onToggleEnable, locked, busy = false }: RuleLeadingCellsProps) {
  const theme = useTheme()
  const write = useMicrosegWrite()
  const canWrite = write.canWrite && !locked

  return (
    <>
      <TableCell sx={{ p: 0.5, cursor: canWrite ? 'grab' : 'default', width: 30 }}>
        <i className="ri-draggable" style={{ fontSize: 14, color: theme.palette.text.disabled }} />
      </TableCell>
      <TableCell sx={{ fontSize: RULE_CELL_FONT_SIZE, color: 'text.secondary', p: 0.5, width: 35 }}>{rule.pos}</TableCell>
      <TableCell sx={{ p: 0.5, width: 55 }}>
        <WriteTip allowed={locked ? false : undefined} hint={locked}>
          <Switch checked={enabled} onChange={onToggleEnable} size="small" color="success" disabled={!canWrite || busy} />
        </WriteTip>
      </TableCell>
      <TableCell sx={{ p: 0.5, width: 65 }}>
        <Chip
          label={isGroupRule ? 'GROUP' : rule.type?.toUpperCase() || 'IN'}
          size="small"
          sx={{
            height: 20, fontSize: 10, fontWeight: 600,
            bgcolor: isGroupRule ? alpha('#8b5cf6', 0.22) : rule.type === 'in' ? alpha('#3b82f6', 0.22) : alpha('#ec4899', 0.22),
            color: isGroupRule ? 'color-mix(in srgb, #8b5cf6 80%, var(--mui-palette-text-primary))' : rule.type === 'in' ? 'var(--mui-palette-primary-main)' : 'color-mix(in srgb, #ec4899 75%, var(--mui-palette-text-primary))'
          }}
        />
      </TableCell>
    </>
  )
}

/** Protocol and port merged into one "Service" column, PVE macro first. */
function formatService(rule: firewallAPI.FirewallRule): string {
  if (rule.type === 'group') return '-'
  if (rule.macro) return rule.macro
  const proto = rule.proto?.toUpperCase() || ''
  const port = rule.dport || ''
  if (!proto && !port) return 'any'
  if (proto && port) return `${proto}/${port}`

  return proto || port
}

/** Source, Destination and Service. */
export function RuleTrafficCells({ rule, isGroupRule = false }: RuleCellsProps) {
  return (
    <>
      <TableCell sx={{ fontSize: RULE_CELL_FONT_SIZE, p: 0.5, color: moaviText((isGroupRule || !rule.source) ? 'text.disabled' : 'text.primary') }}>
        {isGroupRule ? '-' : (rule.source || 'any')}
      </TableCell>
      <TableCell sx={{ fontSize: RULE_CELL_FONT_SIZE, p: 0.5, color: moaviText((isGroupRule || !rule.dest) ? 'text.disabled' : 'text.primary') }}>
        {isGroupRule ? '-' : (rule.dest || 'any')}
      </TableCell>
      <TableCell sx={{ fontSize: RULE_CELL_FONT_SIZE, p: 0.5, width: 100 }}>
        {formatService(rule)}
      </TableCell>
    </>
  )
}

/** ACCEPT/DROP/REJECT, or the referenced security group for a group rule. */
export function RuleActionCell({ rule, isGroupRule = false }: RuleCellsProps) {
  return (
    <TableCell sx={{ p: 0.5, width: 90 }}>
      {isGroupRule ? (
        <Chip icon={<i className="ri-shield-line" style={{ fontSize: 10 }} />} label={rule.action} size="small" sx={{ height: 22, fontSize: 10, fontWeight: 600, bgcolor: alpha('#8b5cf6', 0.22), color: 'color-mix(in srgb, #8b5cf6 80%, var(--mui-palette-text-primary))', '& .MuiChip-icon': { color: 'color-mix(in srgb, #8b5cf6 80%, var(--mui-palette-text-primary))' } }} />
      ) : (
        <ActionChip action={rule.action || 'ACCEPT'} />
      )}
    </TableCell>
  )
}

/** Log level (a dimmed dash when the rule logs nothing) and comment. */
export function RuleLogCommentCells({ rule }: { rule: firewallAPI.FirewallRule }) {
  // Resolved once: the dash is both the text and the cue to dim the cell.
  const logLevel = formatLogLevel(rule.log)
  const logsNothing = logLevel === '-'

  return (
    <>
      <TableCell sx={{ fontSize: RULE_CELL_FONT_SIZE, p: 0.5, width: 80, color: moaviText(logsNothing ? 'text.disabled' : 'text.primary') }}>
        {logLevel}
      </TableCell>
      <TableCell sx={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', p: 0.5 }}>
        <Tooltip title={rule.comment || ''}><span style={{ fontSize: RULE_CELL_FONT_SIZE }}>{rule.comment || '-'}</span></Tooltip>
      </TableCell>
    </>
  )
}

/** Trailing edit / delete buttons. */
export function RuleRowActionsCell({ onEdit, onDelete, logs, locked, busy = false }: {
  onEdit: () => void
  onDelete: () => void
  /** The rule's terminal icon, opening its firewall log (ui#1114). */
  logs?: { rule: Pick<firewallAPI.FirewallRule, 'type' | 'log'>; onOpen: () => void }
  /** Why the rule cannot be changed here (a rule of a group micro-segmentation manages): edit and delete are off. */
  locked?: string
  /** A write of the panel is running: edit and delete wait for it. */
  busy?: boolean
}) {
  const t = useTranslations()
  const canWrite = useMicrosegWrite().canWrite && !locked
  const lockTip = locked ? { allowed: false, hint: locked } : {}

  return (
    <TableCell sx={{ p: 0.5, width: logs ? 100 : 70 }}>
      <Box sx={{ display: 'flex', gap: 0 }}>
        {logs && <RuleLogsButton rule={logs.rule} onClick={logs.onOpen} />}
        <WriteTip title={t('networkPage.edit')} {...lockTip}>
          <IconButton size="small" aria-label={t('networkPage.edit')} onClick={onEdit} disabled={!canWrite || busy}>
            <i className="ri-pencil-line" style={{ fontSize: 14 }} />
          </IconButton>
        </WriteTip>
        <WriteTip title={t('networkPage.delete')} {...lockTip}>
          <IconButton size="small" aria-label={t('networkPage.delete')} color="error" onClick={onDelete} disabled={!canWrite || busy}>
            <i className="ri-delete-bin-line" style={{ fontSize: 14 }} />
          </IconButton>
        </WriteTip>
      </Box>
    </TableCell>
  )
}
