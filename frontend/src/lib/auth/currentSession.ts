import { getToken } from "next-auth/jwt"

import { moaviSecretOptional } from "@/lib/moavi/keys/keyring" // MOAVI: 키 관리 (국가용 8.3.1) — 봉인된 NEXTAUTH_SECRET 을 풀어 씀

import { sessionCookieName } from "./cookies"

/**
 * The id of the caller's own session row. The session object the routes read
 * deliberately does not carry `sid` (lib/auth/config.ts): the raw JWT is the
 * only place to learn it. For a caller already known to be a signed-in user:
 * an API token has no session.
 */
export async function currentSid(req: Request): Promise<string | null> {
  const token = await getToken({
    req: req as any,
    secret: moaviSecretOptional("NEXTAUTH_SECRET"),
    cookieName: sessionCookieName(),
  })
  return token?.sid ?? null
}
