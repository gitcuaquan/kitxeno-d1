import type { D1Database } from '@cloudflare/workers-types'

interface ScheduledEnv {
  kitxeno_db?: D1Database
  NUXT_PINTEREST_APP_ID?: string
  NUXT_PINTEREST_APP_SECRET?: string
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ env }) => {
    const cfEnv = env as ScheduledEnv | undefined
    const db = cfEnv?.kitxeno_db
    if (!db) {
      return
    }

    const config = useRuntimeConfig()
    const creds = {
      appId: cfEnv.NUXT_PINTEREST_APP_ID || config.pinterestAppId || '',
      appSecret: cfEnv.NUXT_PINTEREST_APP_SECRET || config.pinterestAppSecret || '',
    }

    await refreshExpiringPinterestTokensWithDb(db, creds)
    await processDueFeeds(db, creds)
  })
})
