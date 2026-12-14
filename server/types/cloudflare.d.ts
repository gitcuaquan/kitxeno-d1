import type {
  D1Database,
  ExecutionContext,
  Fetcher,
  IncomingRequestCfProperties,
} from '@cloudflare/workers-types'

export interface CloudflareEnv {
  ASSETS?: Fetcher
  kitxeno_db: D1Database
  NUXT_APP_VERSION?: string
  NUXT_PINTEREST_APP_ID?: string
  NUXT_PINTEREST_APP_SECRET?: string
}

declare module 'h3' {
  interface H3EventContext {
    cf?: IncomingRequestCfProperties
    cloudflare?: {
      request: Request
      env: CloudflareEnv
      context: ExecutionContext
    }
  }
}
