<script setup lang="ts">
// === Imports =====================================
import type { WorkspaceAccount } from '~/composables/useWorkspace'

// === Types =======================================
interface PinterestBoard {
  id: string
  name: string
  pin_count?: number
  privacy?: string
}

interface PinterestCatalog {
  id: string
  name?: string
  catalog_type?: string
}

// === Component options / page meta ===============
definePageMeta({ layout: 'dashboard' })

// === Composables =================================
const route = useRoute()
const { data: session, refresh } = await useWorkspaceSession()

useSeoMeta({
  title: 'Pinterest Accounts — Kitxeno',
})

// === State =======================================
const busyKey = ref<string | null>(null)
const notice = ref('')
const errorMessage = ref('')
const activeAccount = ref<WorkspaceAccount | null>(null)
const boards = ref<PinterestBoard[]>([])
const catalogs = ref<PinterestCatalog[]>([])
const loadedKind = ref<'boards' | 'catalogs' | null>(null)

// === Computed ====================================
const accounts = computed(() => session.value?.accounts ?? [])

function hasScope(scopeStr: string | null | undefined, required: string): boolean {
  if (!scopeStr) {
    return false
  }
  return scopeStr.split(/[,\s]+/).includes(required)
}

const accountsMissingBoardsWrite = computed(() =>
  accounts.value.filter(acc => acc.scope && !hasScope(acc.scope, 'boards:write')),
)

const oauthError = computed(() => {
  const code = typeof route.query.error === 'string' ? route.query.error : ''
  const messages: Record<string, string> = {
    access_denied: 'Pinterest authorization was canceled.',
    invalid_state: 'OAuth security verification (state) failed. Please try again.',
    missing_app_id: 'Pinterest App ID (NUXT_PINTEREST_APP_ID) is not configured on this server.',
    missing_credentials: 'Pinterest App credentials are not configured on this server.',
    token_exchange_failed: 'Could not exchange the authorization code with Pinterest.',
    profile_fetch_failed: 'Could not fetch your Pinterest profile after authorization.',
    profile_incomplete: 'Pinterest did not return complete profile details.',
  }
  return code ? (messages[code] || `Pinterest OAuth error: ${code}`) : ''
})

// === Functions ===================================
function formatExpiry(expiresAt: number | null): string {
  if (!expiresAt) {
    return 'Active'
  }
  return new Date(expiresAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

async function loadBoards(account: WorkspaceAccount) {
  busyKey.value = `boards:${account.id}`
  activeAccount.value = account
  errorMessage.value = ''
  try {
    const res = await $fetch<{ items?: PinterestBoard[] }>('/api/pinterest/boards', {
      query: { account_id: account.id },
    })
    boards.value = res.items ?? []
    loadedKind.value = 'boards'
  } catch {
    errorMessage.value = `Could not load boards for @${account.username}.`
  } finally {
    busyKey.value = null
  }
}

async function loadCatalogs(account: WorkspaceAccount) {
  busyKey.value = `catalogs:${account.id}`
  activeAccount.value = account
  errorMessage.value = ''
  try {
    const res = await $fetch<{ items?: PinterestCatalog[] }>('/api/pinterest/catalogs', {
      query: { account_id: account.id },
    })
    catalogs.value = res.items ?? []
    loadedKind.value = 'catalogs'
  } catch {
    errorMessage.value = `Could not load catalogs for @${account.username}. Make sure catalogs:read scope is granted.`
  } finally {
    busyKey.value = null
  }
}

async function refreshToken(account: WorkspaceAccount) {
  busyKey.value = `refresh:${account.id}`
  errorMessage.value = ''
  notice.value = ''
  try {
    await $fetch(`/api/pinterest/accounts/${account.id}/refresh`, { method: 'POST' })
    await refresh()
    notice.value = `Refreshed OAuth tokens for @${account.username}.`
  } catch (err: unknown) {
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    errorMessage.value = msg || `Could not refresh token for @${account.username}.`
  } finally {
    busyKey.value = null
  }
}

async function disconnectAccount(account: WorkspaceAccount) {
  busyKey.value = `disconnect:${account.id}`
  errorMessage.value = ''
  notice.value = ''
  try {
    await $fetch(`/api/pinterest/accounts/${account.id}`, { method: 'DELETE' })
    if (activeAccount.value?.id === account.id) {
      activeAccount.value = null
      boards.value = []
      catalogs.value = []
      loadedKind.value = null
    }
    await refresh()
    notice.value = `Disconnected @${account.username}.`
  } catch {
    errorMessage.value = `Failed to disconnect @${account.username}.`
  } finally {
    busyKey.value = null
  }
}
</script>

<template>
  <div class="accounts-page">
    <div class="page-head">
      <div>
        <h1>Connected Pinterest Accounts ({{ accounts.length }})</h1>
        <p class="muted">
          Link multiple Pinterest accounts to publish pins, sync catalogs, and manage boards.
        </p>
      </div>
      <a href="/api/pinterest/login" class="btn btn-primary">
        + Connect Pinterest Account
      </a>
    </div>

    <div v-if="notice" class="alert alert-success">{{ notice }}</div>
    <div v-if="errorMessage || oauthError" class="alert alert-error">{{ errorMessage || oauthError }}</div>
    <div v-if="accountsMissingBoardsWrite.length > 0" class="alert alert-error scope-alert">
      <div>
        <strong>Cảnh báo quyền Pinterest (Missing: <code>boards:write</code>):</strong>
        Tài khoản
        <strong>{{ accountsMissingBoardsWrite.map(a => `@${a.username}`).join(', ') }}</strong>
        chưa được cấp quyền <code>boards:write</code> nên Pinterest sẽ từ chối khi đăng Pin lên Board.
        Hãy bấm kết nối lại để cấp lại token đủ quyền.
      </div>
      <a href="/api/pinterest/login" class="btn btn-primary btn-sm">
        Reconnect Pinterest
      </a>
    </div>

    <div v-if="accounts.length === 0" class="card empty-card">
      No Pinterest accounts connected yet. Click <strong>+ Connect Pinterest Account</strong> to link one.
    </div>

    <div v-else class="accounts-grid">
      <article v-for="acc in accounts" :key="acc.id" class="card account-card">
        <div class="profile-row">
          <img v-if="acc.profileImage" :src="acc.profileImage" :alt="acc.username" class="avatar">
          <div v-else class="avatar avatar-fallback">{{ acc.username.slice(0, 1).toUpperCase() }}</div>

          <div>
            <strong>@{{ acc.username }}</strong>
            <div class="muted">
              {{ acc.businessName || acc.accountType || 'Pinterest' }} · Access exp: {{ formatExpiry(acc.expiresAt) }}
              <template v-if="acc.hasRefreshToken">
                · Auto-refresh on
              </template>
            </div>
          </div>
        </div>

        <div class="scope-row">
          <code v-for="s in (acc.scope || '').split(/[,\s]+/).filter(Boolean)" :key="s" class="scope-pill">
            {{ s }}
          </code>
          <span v-if="acc.scope && !hasScope(acc.scope, 'boards:write')" class="scope-pill scope-missing">
            Missing: boards:write
          </span>
        </div>

        <div class="card-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busyKey !== null"
            @click="loadBoards(acc)"
          >
            {{ busyKey === `boards:${acc.id}` ? 'Loading...' : 'View Boards' }}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busyKey !== null"
            @click="loadCatalogs(acc)"
          >
            {{ busyKey === `catalogs:${acc.id}` ? 'Loading...' : 'View Catalogs' }}
          </button>
          <button
            v-if="acc.hasRefreshToken"
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busyKey !== null"
            @click="refreshToken(acc)"
          >
            {{ busyKey === `refresh:${acc.id}` ? 'Refreshing...' : 'Refresh Token' }}
          </button>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            :disabled="busyKey !== null"
            @click="disconnectAccount(acc)"
          >
            Disconnect
          </button>
        </div>
      </article>
    </div>

    <section v-if="loadedKind === 'boards' && activeAccount" class="card detail-card">
      <h2>Boards for @{{ activeAccount.username }} ({{ boards.length }})</h2>
      <p v-if="boards.length === 0" class="muted">No boards found.</p>
      <div v-else class="items-grid">
        <div v-for="b in boards" :key="b.id" class="detail-item">
          <strong>{{ b.name }}</strong>
          <span class="muted">{{ b.pin_count ?? 0 }} pins · {{ b.privacy || 'PUBLIC' }}</span>
        </div>
      </div>
    </section>

    <section v-if="loadedKind === 'catalogs' && activeAccount" class="card detail-card">
      <h2>Catalogs for @{{ activeAccount.username }} ({{ catalogs.length }})</h2>
      <p v-if="catalogs.length === 0" class="muted">No catalogs found for this account.</p>
      <div v-else class="items-grid">
        <div v-for="c in catalogs" :key="c.id" class="detail-item">
          <strong>{{ c.name || c.id }}</strong>
          <span class="muted">ID: <code>{{ c.id }}</code> · {{ c.catalog_type || 'RETAIL' }}</span>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.accounts-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.page-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.page-head h1 {
  margin: 0 0 4px;
  font-size: 1.5rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.88rem;
}

.alert {
  padding: 12px 16px;
  border-radius: 12px;
  font-size: 0.92rem;
}

.alert-success {
  background: var(--success-soft);
  color: var(--success);
  border: 1px solid #bbf7d0;
}

.alert-error {
  background: var(--danger-soft);
  color: var(--danger);
  border: 1px solid #fecaca;
}

.scope-alert {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-left: 3px solid var(--danger);
}

.scope-missing {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: #fecaca;
  font-weight: 600;
}

.empty-card,
.detail-card {
  padding: 22px;
}

.detail-card h2 {
  margin: 0 0 12px;
  font-size: 1.12rem;
}

.accounts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 14px;
}

.account-card {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.profile-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.avatar {
  width: 46px;
  height: 46px;
  border-radius: 999px;
  object-fit: cover;
}

.avatar-fallback {
  background: var(--accent);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
}

.scope-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.scope-pill {
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  font-size: 0.78rem;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 0.82rem;
}

.items-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}

.detail-item {
  padding: 12px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
</style>
