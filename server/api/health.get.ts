export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const cfEnv = event.context.cloudflare?.env
  const db = useDB(event)
  const row = await db.prepare('SELECT 1 AS ok').first<{ ok: number }>()

  const version = config.appVersion || cfEnv?.NUXT_APP_VERSION || ''
  const pinterestAppId = config.pinterestAppId || cfEnv?.NUXT_PINTEREST_APP_ID
  const pinterestAppSecret = config.pinterestAppSecret || cfEnv?.NUXT_PINTEREST_APP_SECRET

  return {
    ok: row?.ok === 1,
    version,
    pinterestConfigured: Boolean(pinterestAppId && pinterestAppSecret),
  }
})
