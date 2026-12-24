// What an alias, an IP set and an IP set entry may hold, for the forms (before sending) and the routes (400).
// No server import here: the forms use it too.
import { isCidr, isIpAddress } from '@/app/(dashboard)/automation/network/components/microseg/zoneForm'

/** Alias, IP set and group names (PVE: a letter, then letters, digits, "-" and "_", 64 characters at most). */
export const OBJECT_NAME_RE = /^[A-Za-z][A-Za-z0-9\-_]{0,63}$/

/** An alias holds one address or one network (PVE `cidr`): "10.0.0.5", "10.0.0.0/24", "fd00::/64". */
export const validAliasCidr = (v: unknown): boolean => typeof v === 'string' && (isIpAddress(v.trim()) || isCidr(v.trim()))

/** An IP set entry: an address, a network, or an alias by name ("net-mgmt", "dc/net-mgmt", "guest/net-mgmt"). */
export const validIpsetEntry = (v: unknown): boolean =>
  validAliasCidr(v) || (typeof v === 'string' && /^((dc|guest)\/)?[A-Za-z][A-Za-z0-9\-_]{0,63}$/.test(v.trim()))
