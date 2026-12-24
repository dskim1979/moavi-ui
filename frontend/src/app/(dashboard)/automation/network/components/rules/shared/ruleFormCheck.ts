// What the rule form refuses before anything is sent: a source or destination that is not an address, a range, an
// alias or an IP set; ports that are not ports; ports on a protocol without ports (ICMP, every protocol); a comment
// that starts with the micro-segmentation marker (the engine would take the rule for its own and rewrite or remove it).

import { ENGINE_MARKER } from '@/lib/firewall/publishOps'
import { isCidr, isIpAddress, validPorts } from '../../microseg/zoneForm'

import type { RuleFormData } from '../RuleFormDialog'

/** The message key (under networkPage.ruleForm) of each field that is wrong. */
export type RuleFormErrors = Partial<Record<'source' | 'dest' | 'dport' | 'sport' | 'comment', string>>

/** An alias or an IP set by name (PVE: a letter, then letters, digits, "-" and "_"), "+" for a set, "dc/" or "guest/" scope. */
const OBJECT_RE = /^\+?((dc|guest)\/)?[A-Za-z][A-Za-z0-9\-_]{0,63}$/

function addressPart(part: string): boolean {
  if (isIpAddress(part) || isCidr(part)) return true
  const range = part.split('-')
  if (range.length === 2 && isIpAddress(range[0]) && isIpAddress(range[1])) return true
  return OBJECT_RE.test(part)
}

/** A source or destination: empty (any), or a comma list of addresses, prefixes, ranges, aliases and IP sets. */
export function validAddress(value: string): boolean {
  const v = value.trim()
  if (!v) return true
  return v.split(',').every(part => addressPart(part.trim()))
}

/** A port list: numbers and ranges ("80,443", "5000:5010"), or a service name of /etc/services ("ssh"). */
export function validPortSpec(value: string): boolean {
  const v = value.trim()
  if (!v) return true
  return v.split(',').every(part => validPorts(part.trim()) || /^[a-z][a-z0-9-]{0,31}$/i.test(part.trim()))
}

/** The protocols that have ports (PVE refuses dport/sport on any other, and without a protocol). */
const PORT_PROTOS = new Set(['tcp', 'udp', 'udplite', 'sctp', 'dccp'])

export function checkRuleForm(rule: RuleFormData): RuleFormErrors {
  const errors: RuleFormErrors = {}
  if (rule.comment.trim().startsWith(ENGINE_MARKER)) errors.comment = 'reservedComment'
  // A group rule is the group's name and nothing else: the other fields are not sent.
  if (rule.type === 'group') return errors
  if (!validAddress(rule.source)) errors.source = 'badAddress'
  if (!validAddress(rule.dest)) errors.dest = 'badAddress'
  const portsAllowed = PORT_PROTOS.has(rule.proto) || !!rule.macro
  for (const field of ['dport', 'sport'] as const) {
    const v = rule[field].trim()
    if (!v) continue
    if (!portsAllowed) errors[field] = 'portsNeedTcpUdp'
    else if (!validPortSpec(v)) errors[field] = 'badPorts'
  }
  return errors
}

/** The action a rule of this type starts with when its type changes: a verdict for in/out, a group for a group rule. */
export function actionForType(type: string, current: { type: string; action: string }, groups: readonly string[]): string {
  const wasGroup = current.type === 'group'
  if (type === 'group') return wasGroup && groups.includes(current.action) ? current.action : (groups[0] ?? '')
  return wasGroup ? 'ACCEPT' : current.action
}
