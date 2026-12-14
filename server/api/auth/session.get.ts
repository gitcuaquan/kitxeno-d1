export default defineEventHandler(async (event) => {
  const session = await getSessionData(event)
  return {
    authenticated: Boolean(session),
    user: session?.user ?? null,
    accounts: session?.accounts ?? [],
  }
})
