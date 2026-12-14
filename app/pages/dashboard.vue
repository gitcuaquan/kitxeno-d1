<script setup lang="ts">
// === Imports =====================================
import type { ApiKeySummary } from '~/components/ApiKeyManager.vue'
import type { TrackedPin } from '~/components/PinTrackerList.vue'

// === Types =======================================

interface PinterestAccount {
  id: string
  pinterestUserId: string
  username: string
  businessName: string | null
  profileImage: string | null
  accountType: string | null
  scope: string | null
  expiresAt: number | null
}

interface PinterestBoard {
  id: string
  name: string
  description?: string
  pin_count?: number
  privacy?: string
}

interface PinterestPin {
  id: string
  title?: string
  description?: string
  link?: string
  media?: {
    images?: {
      '400x300'?: { url: string }
      '600x'?: { url: string }
      originals?: { url: string }
    }
  }
}

interface SessionResponse {
  authenticated: boolean
  user: {
    id: string
    email: string | null
    name: string | null
  } | null
  accounts: PinterestAccount[]
}

// === Composables =================================
const route = useRoute()
const { data: session, refresh } = await useFetch<SessionResponse>('/api/auth/session', {
  key: 'auth-session',
})
const { data: pinsData, refresh: refreshPins } = await useFetch<{ pins: TrackedPin[] }>('/api/pins', {
  key: 'tracked-pins',
  immediate: Boolean(session.value?.authenticated),
})
const { data: keysData, refresh: refreshKeys } = await useFetch<{ keys: ApiKeySummary[] }>('/api/keys', {
  key: 'api-keys',
  immediate: Boolean(session.value?.authenticated),
})

useSeoMeta({
  title: 'Workspace — Kitxeno',
  description: 'Manage your connected Pinterest accounts, boards, and pins.',
})

// === State =======================================
const busyKey = ref<string | null>(null)
const notice = ref('')
const errorMessage = ref('')
const confirmDelete = ref(false)
const activeAccountId = ref<string | null>(null)
const boards = ref<PinterestBoard[]>([])
const activeBoardId = ref<string | null>(null)
const pins = ref<PinterestPin[]>([])

// === Computed ====================================
const accounts = computed(() => session.value?.accounts ?? [])
const trackedPins = computed(() => pinsData.value?.pins ?? [])
const apiKeys = computed(() => keysData.value?.keys ?? [])

const activeAccount = computed(() =>
  accounts.value.find(acc => acc.id === activeAccountId.value) ?? accounts.value[0] ?? null,
)

const connectedBanner = computed(() =>
  typeof route.query.connected === 'string' ? route.query.connected : '',
)

// === Watchers ====================================
watchEffect(() => {
  if (session.value && !session.value.authenticated) {
    navigateTo('/login', { replace: true })
  }
})

watch(
  () => session.value?.authenticated,
  (authed) => {
    if (authed) {
      refreshPins()
      refreshKeys()
    }
  },
)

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

function getPinImage(pin: PinterestPin): string {
  return (
    pin.media?.images?.['600x']?.url
    || pin.media?.images?.['400x300']?.url
    || pin.media?.images?.originals?.url
    || ''
  )
}

async function handleLoadBoards(account: PinterestAccount) {
  busyKey.value = `boards:${account.id}`
  activeAccountId.value = account.id
  activeBoardId.value = null
  pins.value = []
  errorMessage.value = ''
  try {
    const res = await $fetch<{ items?: PinterestBoard[] }>('/api/pinterest/boards', {
      query: { account_id: account.id },
    })
    boards.value = res.items ?? []
  } catch {
    errorMessage.value = `Could not load boards for @${account.username}.`
  } finally {
    busyKey.value = null
  }
}

async function handleLoadPins(board: PinterestBoard) {
  if (!activeAccount.value) {
    return
  }
  busyKey.value = `pins:${board.id}`
  activeBoardId.value = board.id
  errorMessage.value = ''
  try {
    const res = await $fetch<{ items?: PinterestPin[] }>('/api/pinterest/pins', {
      query: {
        account_id: activeAccount.value.id,
        board_id: board.id,
      },
    })
    pins.value = res.items ?? []
  } catch {
    errorMessage.value = `Could not load pins for board "${board.name}".`
  } finally {
    busyKey.value = null
  }
}

async function handleDisconnect(account: PinterestAccount) {
  busyKey.value = `disconnect:${account.id}`
  errorMessage.value = ''
  notice.value = ''
  try {
    await $fetch(`/api/pinterest/accounts/${account.id}`, { method: 'DELETE' })
    if (activeAccountId.value === account.id) {
      activeAccountId.value = null
      boards.value = []
      pins.value = []
    }
    await refresh()
    notice.value = `Disconnected @${account.username}.`
  } catch {
    errorMessage.value = `Failed to disconnect @${account.username}.`
  } finally {
    busyKey.value = null
  }
}

async function handlePinPublished(message: string) {
  errorMessage.value = ''
  notice.value = message
  await refreshPins()
}

function handleNotify(message: string) {
  errorMessage.value = ''
  notice.value = message
}

function handlePinError(message: string) {
  notice.value = ''
  errorMessage.value = message
}

async function handleLogout() {
  busyKey.value = 'logout'
  try {
    await $fetch('/api/auth/logout', { method: 'POST' })
    await refresh()
    await navigateTo('/login')
  } finally {
    busyKey.value = null
  }
}

async function handleDeleteAccount() {
  busyKey.value = 'delete'
  errorMessage.value = ''
  try {
    await $fetch('/api/auth/delete-account', { method: 'POST' })
    await refresh()
    await navigateTo('/login')
  } catch {
    errorMessage.value = 'Failed to delete your account.'
  } finally {
    busyKey.value = null
  }
}
</script>

<template>
  <div v-if="session?.authenticated && session.user" class="container workspace">
    <header class="card ws-header">
      <div>
        <h1>Kitxeno Workspace</h1>
        <p class="muted">
          {{ session.user.email || session.user.name || 'Signed in' }} ·
          {{ accounts.length }} connected Pinterest account(s)
        </p>
      </div>

      <div class="ws-actions">
        <a href="/api/pinterest/login" class="btn btn-primary">
          + Connect Pinterest Account
        </a>
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="busyKey !== null"
          @click="handleLogout"
        >
          Sign out
        </button>
      </div>
    </header>

    <div v-if="connectedBanner" class="alert alert-success">
      Connected <strong>@{{ connectedBanner }}</strong> to your workspace.
    </div>
    <div v-if="notice" class="alert alert-success">
      {{ notice }}
    </div>
    <div v-if="errorMessage" class="alert alert-error" role="alert">
      {{ errorMessage }}
    </div>

    <section class="card section-card">
      <div class="section-head">
        <h2>Connected Pinterest Accounts</h2>
        <span class="muted">Select an account to view its boards and pins.</span>
      </div>

      <div v-if="accounts.length === 0" class="empty-box">
        No Pinterest accounts connected yet. Click <strong>+ Connect Pinterest Account</strong> above to add one.
      </div>

      <div v-else class="accounts-grid">
        <article
          v-for="account in accounts"
          :key="account.id"
          class="account-item"
          :class="{ active: activeAccount?.id === account.id }"
        >
          <div class="profile-row">
            <img
              v-if="account.profileImage"
              :src="account.profileImage"
              :alt="account.username"
              class="avatar"
            >
            <div v-else class="avatar avatar-fallback" aria-hidden="true">
              {{ account.username.slice(0, 1).toUpperCase() }}
            </div>

            <div>
              <strong>@{{ account.username }}</strong>
              <div class="muted">
                {{ account.businessName || account.accountType || 'Pinterest' }} · Exp: {{ formatExpiry(account.expiresAt) }}
              </div>
            </div>
          </div>

          <div class="item-actions">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busyKey !== null"
              @click="handleLoadBoards(account)"
            >
              {{ busyKey === `boards:${account.id}` ? 'Loading...' : 'View Boards' }}
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              :disabled="busyKey !== null"
              @click="handleDisconnect(account)"
            >
              Disconnect
            </button>
          </div>
        </article>
      </div>
    </section>

    <PinPublisher
      :accounts="accounts"
      @published="handlePinPublished"
      @error="handlePinError"
    />

    <PinTrackerList
      :pins="trackedPins"
      :accounts="accounts"
      @refresh="refreshPins"
      @notify="handleNotify"
      @error="handlePinError"
    />

    <ApiKeyManager
      :keys="apiKeys"
      @refresh="refreshKeys"
      @notify="handleNotify"
      @error="handlePinError"
    />

    <section v-if="boards.length > 0" class="card section-card">
      <div class="section-head">
        <h2>Boards (@{{ activeAccount?.username }})</h2>
        <span class="muted">Click a board to preview pins.</span>
      </div>

      <div class="boards-grid">
        <button
          v-for="board in boards"
          :key="board.id"
          type="button"
          class="board-tile"
          :class="{ active: activeBoardId === board.id }"
          :disabled="busyKey !== null"
          @click="handleLoadPins(board)"
        >
          <strong>{{ board.name }}</strong>
          <span class="muted">{{ board.pin_count ?? 0 }} pins · {{ board.privacy || 'PUBLIC' }}</span>
        </button>
      </div>
    </section>

    <section v-if="activeBoardId" class="card section-card">
      <div class="section-head">
        <h2>Pins ({{ pins.length }})</h2>
      </div>

      <p v-if="pins.length === 0" class="muted">
        No pins found in this board.
      </p>

      <div v-else class="pins-grid">
        <article v-for="pin in pins" :key="pin.id" class="pin-card">
          <img v-if="getPinImage(pin)" :src="getPinImage(pin)" :alt="pin.title || 'Pin'" class="pin-img">
          <div class="pin-body">
            <strong>{{ pin.title || 'Untitled Pin' }}</strong>
            <p v-if="pin.description" class="muted">{{ pin.description }}</p>
          </div>
        </article>
      </div>
    </section>

    <section class="card danger-card">
      <div>
        <h3>Data &amp; Privacy Control</h3>
        <p class="muted">
          Permanently remove your Kitxeno account, connected Pinterest tokens, and sessions from D1.
        </p>
      </div>

      <div v-if="!confirmDelete">
        <button
          type="button"
          class="btn btn-danger"
          :disabled="busyKey !== null"
          @click="confirmDelete = true"
        >
          Delete Account &amp; Data
        </button>
      </div>
      <div v-else class="confirm-row">
        <button
          type="button"
          class="btn btn-danger"
          :disabled="busyKey !== null"
          @click="handleDeleteAccount"
        >
          {{ busyKey === 'delete' ? 'Deleting...' : 'Confirm Permanent Deletion' }}
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="busyKey !== null"
          @click="confirmDelete = false"
        >
          Cancel
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.workspace {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.ws-header {
  padding: 24px 28px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.ws-header h1 {
  margin: 0 0 4px;
  font-size: 1.5rem;
}

.ws-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.section-card {
  padding: 24px 28px;
}

.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 16px;
}

.section-head h2 {
  margin: 0;
  font-size: 1.15rem;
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
  border: 1px solid transparent;
}

.alert-success {
  background: var(--success-soft);
  color: var(--success);
  border-color: #bbf7d0;
}

.alert-error {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: #fecaca;
}

.empty-box {
  padding: 20px;
  border-radius: 12px;
  border: 1px dashed var(--border);
  background: var(--surface-muted);
  color: var(--ink-muted);
}

.accounts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
}

.account-item {
  padding: 16px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.account-item.active {
  border-color: var(--accent);
}

.profile-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.avatar {
  width: 44px;
  height: 44px;
  border-radius: 999px;
  object-fit: cover;
  flex-shrink: 0;
}

.avatar-fallback {
  background: var(--accent);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
}

.item-actions {
  display: flex;
  gap: 8px;
}

.btn-sm {
  padding: 7px 12px;
  font-size: 0.84rem;
}

.boards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 10px;
}

.board-tile {
  text-align: left;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font: inherit;
}

.board-tile.active {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.pins-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 14px;
}

.pin-card {
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  background: var(--surface);
}

.pin-img {
  width: 100%;
  height: 180px;
  object-fit: cover;
  display: block;
}

.pin-body {
  padding: 10px 12px;
  font-size: 0.88rem;
}

.danger-card {
  padding: 20px 28px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.danger-card h3 {
  margin: 0 0 4px;
  font-size: 1rem;
}

.confirm-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
