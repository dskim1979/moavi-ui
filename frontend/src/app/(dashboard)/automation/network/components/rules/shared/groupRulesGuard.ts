// A security group rule is written by its position: a write made on a list that changed since it was shown (another
// tab, another user, a double click on Delete) would hit the rule that now sits there. The group routes take no
// digest, so the list is read again just before each positional write and compared with the one on screen: any
// difference refuses the write, and the panel shows the list as it is now.

import * as firewallAPI from '@/lib/api/firewall'

import { isRuleEnabled } from './isRuleEnabled'

/** What identifies a rule list, field by field (the digest PVE adds to every row is left out). */
export function rulesFingerprint(rules: readonly firewallAPI.FirewallRule[]): string {
  return JSON.stringify(rules.map(r => [
    r.pos, r.type, r.action, isRuleEnabled(r) ? 1 : 0, r.source ?? '', r.dest ?? '', r.proto ?? '', r.dport ?? '',
    r.sport ?? '', r.macro ?? '', r.iface ?? '', r.log ?? '', r.comment ?? '',
  ]))
}

/** True when the group's rules on Proxmox are still the ones shown; false when they moved or the group is gone. */
export async function groupRulesUnchanged(connectionId: string, group: string, shown: readonly firewallAPI.FirewallRule[]): Promise<boolean> {
  const groups = await firewallAPI.getSecurityGroups(connectionId)
  const now = groups.find(g => g.group === group)
  return !!now && rulesFingerprint(now.rules ?? []) === rulesFingerprint(shown)
}

/** One line naming a rule in a confirmation: "#2 IN ACCEPT tcp 443 10.0.0.0/8 → any (https in)". */
export function ruleSummary(rule: firewallAPI.FirewallRule, any: string): string {
  const service = rule.macro || [rule.proto, rule.dport].filter(Boolean).join(' ')
  const parts = [`#${rule.pos}`, rule.type.toUpperCase(), rule.action, service, `${rule.source || any} → ${rule.dest || any}`].filter(Boolean)
  return `${parts.join(' ')}${rule.comment ? ` (${rule.comment})` : ''}`
}
