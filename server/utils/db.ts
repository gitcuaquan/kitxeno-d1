import type { H3Event } from 'h3'
import type { D1Database } from '@cloudflare/workers-types'

/**
 * Returns the Cloudflare D1 database binding from the current request event.
 */
export function useDB(event: H3Event): D1Database {
  const db = event.context.cloudflare?.env?.kitxeno_db
  if (!db) {
    throw createError({
      statusCode: 500,
      statusMessage: 'D1 database binding "kitxeno_db" is not configured.',
    })
  }
  return db
}
