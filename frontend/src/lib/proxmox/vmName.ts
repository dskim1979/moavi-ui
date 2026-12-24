// Proxmox validates a guest's `name` against its `dns-name` format
// (PVE::JSONSchema::pve_verify_dns_name): dot-separated labels of letters,
// digits and hyphens, each starting and ending on a letter or digit. Anything
// else comes back from PVE as the English "invalid format - value does not
// look like a valid DNS name", so forms check it before submitting.

const LABEL_RE = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/

export const MAX_VM_NAME_LABEL = 63

export type VmNameError = 'shape' | 'tooLong'

/** null when the name is acceptable to PVE; an empty name counts as acceptable. */
export function vmNameError(name: string): VmNameError | null {
  if (!name) return null
  const labels = name.split('.')

  if (labels.some(label => !LABEL_RE.test(label))) return 'shape'
  if (labels.some(label => label.length > MAX_VM_NAME_LABEL)) return 'tooLong'

  return null
}

export function isValidVmName(name: string): boolean {
  return vmNameError(name) === null
}
