// The label a guest power action carries in the tree's context menu, so the
// confirmation and the result message use the same (translated) words as the
// menu item the user clicked, never the raw API action ("stop", "suspend").

const LABEL_KEYS: Record<string, string> = {
  start: 'audit.actions.start',
  resume: 'vmActions.resume',
  suspend: 'inventory.pause',
  pause: 'inventory.pause',
  hibernate: 'inventory.hibernate',
  shutdown: 'inventoryPage.shutdownClean',
  stop: 'audit.actions.stop',
  reboot: 'inventory.reboot',
  reset: 'inventory.reset',
}

/** Message key of the menu label for `action`; a paused guest's start is a resume. */
export function vmPowerActionLabelKey(action: string, status?: string): string | null {
  const effective = action === 'start' && status === 'paused' ? 'resume' : action

  return LABEL_KEYS[effective] ?? null
}

export function vmPowerActionLabel(t: (key: string) => string, action: string, status?: string): string {
  const key = vmPowerActionLabelKey(action, status)

  return key ? t(key) : action
}
