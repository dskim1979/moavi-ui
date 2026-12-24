/*
   MOAVI (TTA GS): a failed DRS write is told to the user in the screen's
   language. `lead` is the translated sentence for what failed; the server's
   own reason is added in brackets only when the server answered with one
   (not for the generic 'Action failed' fallback or a network error, whose
   English text says nothing more than the lead).
*/
export function drsFailMessage(lead: string, e: unknown, forbidden?: string): string {
  const status = (e as { status?: number } | null)?.status
  if (status === 403 && forbidden) return `${lead} ${forbidden}`
  const msg = e instanceof Error ? e.message.trim() : ''
  const detail = status && msg && msg !== 'Action failed' ? msg : ''

  return detail ? `${lead} (${detail})` : lead
}
