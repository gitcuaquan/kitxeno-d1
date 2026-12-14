interface AccountRow {
  id: string
  pinterest_user_id: string
  username: string
  business_name: string | null
  account_type: string | null
  scope: string | null
  expires_at: number | null
  updated_at: number
}

export default defineEventHandler(async (event) => {
  const { userId } = await requireWorkspaceAuth(event, 'accounts:read')
  const db = useDB(event)
  const res = await db
    .prepare(
      `SELECT id, pinterest_user_id, username, business_name, account_type, scope, expires_at, updated_at
       FROM pinterest_accounts
       WHERE user_id = ?
       ORDER BY updated_at DESC`,
    )
    .bind(userId)
    .all<AccountRow>()

  return {
    accounts: (res.results ?? []).map(acc => ({
      id: acc.id,
      pinterestUserId: acc.pinterest_user_id,
      username: acc.username,
      businessName: acc.business_name,
      accountType: acc.account_type,
      scope: acc.scope,
      expiresAt: acc.expires_at,
      updatedAt: acc.updated_at,
    })),
  }
})
