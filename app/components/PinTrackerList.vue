<script setup lang="ts">
// === Types =======================================
interface PinterestAccount {
  id: string
  pinterestUserId: string
  username: string
  scope?: string | null
}

interface PinterestBoard {
  id: string
  name: string
}

export interface PinPublication {
  id: string
  accountId: string | null
  accountUsername: string
  boardId: string
  boardName: string | null
  pinterestPinId: string | null
  status: 'published' | 'failed'
  errorMessage: string | null
  publishedAt: number | null
  createdAt: number
}

export interface LockedAccount {
  pinterestUserId: string
  accountId: string | null
  accountUsername: string
  boardName: string | null
  pinterestPinId: string | null
  publishedAt: number
}

export interface TrackedPin {
  id: string
  title: string
  description: string | null
  link: string | null
  imageUrl: string
  altText: string | null
  productKey: string | null
  createdAt: number
  publications: PinPublication[]
  lockedAccounts?: LockedAccount[]
}

// === Props & emits =================================
const props = defineProps<{
  pins: TrackedPin[]
  accounts: PinterestAccount[]
}>()

const emit = defineEmits<{
  refresh: []
  notify: [message: string]
  error: [message: string]
}>()

// === State =======================================
const filterAccount = ref('all')
const filterStatus = ref<'all' | 'locked' | 'draft' | 'failed'>('all')
const activePublishPinId = ref<string | null>(null)
const extraAccountId = ref('')
const extraBoardId = ref('')
const extraBoards = ref<PinterestBoard[]>([])
const loadingBoards = ref(false)
const busyPinId = ref<string | null>(null)
const retryingAll = ref(false)

// === Computed ====================================
const failedPins = computed(() =>
  props.pins.filter(p => p.publications.some(pub => pub.status === 'failed')),
)

const hasPermissionError = computed(() =>
  props.pins.some(p =>
    p.publications.some(
      pub =>
        pub.status === 'failed'
        && /boards:write|sufficient permissions|correct set of scopes/i.test(pub.errorMessage || ''),
    ),
  ),
)

const accountsMissingBoardsWrite = computed(() =>
  props.accounts.filter(acc => acc.scope && !acc.scope.split(/[,\s]+/).includes('boards:write')),
)

const filteredPins = computed(() =>
  props.pins.filter((pin) => {
    const locked = pin.lockedAccounts ?? []
    if (filterAccount.value !== 'all') {
      const matchPub = pin.publications.some(
        p => p.accountId === filterAccount.value || p.accountUsername === filterAccount.value,
      )
      const matchLock = locked.some(
        l => l.accountId === filterAccount.value || l.accountUsername === filterAccount.value,
      )
      if (!matchPub && !matchLock) {
        return false
      }
    }

    if (filterStatus.value === 'locked') {
      return locked.length > 0 || pin.publications.some(p => p.status === 'published')
    }
    if (filterStatus.value === 'draft') {
      return locked.length === 0 && pin.publications.length === 0
    }
    if (filterStatus.value === 'failed') {
      return pin.publications.some(p => p.status === 'failed')
    }
    return true
  }),
)

// === Watchers ====================================
watch(extraAccountId, async (accountId) => {
  extraBoardId.value = ''
  extraBoards.value = []
  if (!accountId) {
    return
  }

  loadingBoards.value = true
  try {
    const res = await $fetch<{ items?: PinterestBoard[] }>('/api/pinterest/boards', {
      query: { account_id: accountId, page_size: '50' },
    })
    extraBoards.value = res.items ?? []
    if (extraBoards.value[0]) {
      extraBoardId.value = extraBoards.value[0].id
    }
  } catch {
    emit('error', 'Could not load boards for the selected account.')
  } finally {
    loadingBoards.value = false
  }
})

// === Functions ===================================
function formatDate(ts: number): string {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function isProductLocked(pin: TrackedPin): boolean {
  return (pin.lockedAccounts?.length ?? 0) > 0 || pin.publications.some(p => p.status === 'published')
}

function getAvailableAccounts(pin: TrackedPin): PinterestAccount[] {
  const lockedUserIds = new Set((pin.lockedAccounts ?? []).map(l => l.pinterestUserId))
  const lockedAccountIds = new Set(
    pin.publications.filter(p => p.status === 'published' && p.accountId).map(p => p.accountId as string),
  )
  return props.accounts.filter(
    acc => !lockedUserIds.has(acc.pinterestUserId) && !lockedAccountIds.has(acc.id),
  )
}

function togglePublishMore(pin: TrackedPin) {
  if (activePublishPinId.value === pin.id) {
    activePublishPinId.value = null
    return
  }
  const available = getAvailableAccounts(pin)
  if (available.length === 0) {
    return
  }
  activePublishPinId.value = pin.id
  extraAccountId.value = available[0]!.id
}

async function publishToAnotherAccount(pin: TrackedPin) {
  if (!extraAccountId.value || !extraBoardId.value) {
    emit('error', 'Please pick an available Pinterest account and board.')
    return
  }

  busyPinId.value = pin.id
  const board = extraBoards.value.find(b => b.id === extraBoardId.value)
  try {
    const res = await $fetch<{
      results: Array<{ accountUsername: string; status: string; errorMessage: string | null }>
    }>(`/api/pins/${pin.id}/publish`, {
      method: 'POST',
      body: {
        targets: [
          {
            accountId: extraAccountId.value,
            boardId: extraBoardId.value,
            boardName: board?.name,
          },
        ],
      },
    })

    const item = res.results[0]
    activePublishPinId.value = null
    emit('refresh')

    if (item?.status === 'published') {
      emit('notify', `Published "${pin.title}" to @${item.accountUsername} (locked against re-publishing).`)
    } else if (item?.status === 'skipped') {
      emit('error', item.errorMessage || 'Product already published to this account.')
    } else {
      emit('error', item?.errorMessage || 'Failed to publish pin.')
    }
  } catch {
    emit('error', 'Failed to publish pin to selected account.')
  } finally {
    busyPinId.value = null
  }
}

async function retryPin(pin: TrackedPin) {
  busyPinId.value = pin.id
  try {
    const res = await $fetch<{
      publishedCount: number
      failedCount: number
      permissionWarning: string | null
    }>('/api/pins/retry-failed', {
      method: 'POST',
      body: { pinId: pin.id, limit: 5 },
    })
    emit('refresh')
    if (res.permissionWarning) {
      emit('error', res.permissionWarning)
    } else if (res.publishedCount > 0 && res.failedCount === 0) {
      emit('notify', `Retried "${pin.title}": published successfully.`)
    } else if (res.publishedCount > 0) {
      emit('notify', `Retried "${pin.title}": ${res.publishedCount} published, ${res.failedCount} still failed.`)
    } else {
      emit('error', `Retry failed for "${pin.title}". Check error details below.`)
    }
  } catch {
    emit('error', `Could not retry "${pin.title}".`)
  } finally {
    busyPinId.value = null
  }
}

async function retryAllFailed() {
  retryingAll.value = true
  try {
    const res = await $fetch<{
      retriedPins: number
      publishedCount: number
      failedCount: number
      permissionWarning: string | null
    }>('/api/pins/retry-failed', {
      method: 'POST',
      body: { limit: 10 },
    })
    emit('refresh')
    if (res.permissionWarning) {
      emit('error', res.permissionWarning)
    } else if (res.retriedPins === 0) {
      emit('notify', 'No failed pins to retry.')
    } else if (res.failedCount === 0) {
      emit('notify', `Retried ${res.retriedPins} pin(s): ${res.publishedCount} published.`)
    } else {
      emit('error', `Retried ${res.retriedPins} pin(s): ${res.publishedCount} published, ${res.failedCount} failed.`)
    }
  } catch {
    emit('error', 'Failed to retry failed pins.')
  } finally {
    retryingAll.value = false
  }
}

async function deletePin(pin: TrackedPin) {
  busyPinId.value = pin.id
  try {
    await $fetch(`/api/pins/${pin.id}`, { method: 'DELETE' })
    emit('refresh')
    emit('notify', `Removed "${pin.title}" from drafts (published account locks remain enforced).`)
  } catch {
    emit('error', 'Could not delete pin.')
  } finally {
    busyPinId.value = null
  }
}
</script>

<template>
  <section class="card tracker-card">
    <div class="tracker-head">
      <div>
        <h2>Product &amp; Pin Publishing Lock Table ({{ filteredPins.length }})</h2>
        <p class="muted">
          Products published to an account are locked 🔒 and cannot be published again to that account.
        </p>
      </div>

      <div class="filters">
        <button
          v-if="failedPins.length > 0"
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="retryingAll || busyPinId !== null"
          @click="retryAllFailed"
        >
          {{ retryingAll ? 'Retrying...' : `↻ Retry Failed (${failedPins.length})` }}
        </button>

        <select v-model="filterAccount" class="filter-select" aria-label="Filter by account">
          <option value="all">
            All accounts
          </option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">
            @{{ acc.username }}
          </option>
        </select>

        <select v-model="filterStatus" class="filter-select" aria-label="Filter by status">
          <option value="all">
            All statuses
          </option>
          <option value="locked">
            Published (Locked)
          </option>
          <option value="draft">
            Draft only
          </option>
          <option value="failed">
            Has failures
          </option>
        </select>
      </div>
    </div>

    <div v-if="hasPermissionError || accountsMissingBoardsWrite.length > 0" class="scope-warn">
      <div>
        <strong>Cảnh báo lỗi quyền Pinterest (<code>Missing: ['boards:write']</code>):</strong>
        Token hiện tại chưa có quyền <code>boards:write</code> để tạo Pin vào Board. Hãy bấm
        <strong>Reconnect Pinterest</strong> để cấp lại quyền, sau đó bấm <strong>Retry Failed</strong> để đẩy lại các Pin bị lỗi.
      </div>
      <a href="/api/pinterest/login" class="btn btn-primary btn-sm">Reconnect Pinterest</a>
    </div>

    <div v-if="filteredPins.length === 0" class="empty-box">
      No products or pins match your filter yet.
    </div>

    <div v-else class="table-wrap">
      <table class="pin-table">
        <thead>
          <tr>
            <th>Product / Pin</th>
            <th>Status</th>
            <th>Published Accounts (Locked)</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="pin in filteredPins" :key="pin.id">
            <tr>
              <td>
                <div class="product-cell">
                  <img :src="pin.imageUrl" :alt="pin.title" class="pin-thumb">
                  <div class="product-meta">
                    <strong>{{ pin.title }}</strong>
                    <div class="muted">
                      {{ formatDate(pin.createdAt) }}
                      <template v-if="pin.productKey">
                        · Key: <code>{{ pin.productKey.slice(0, 8) }}</code>
                      </template>
                    </div>
                    <a
                      v-if="pin.link"
                      :href="pin.link"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="product-link"
                    >
                      {{ pin.link }}
                    </a>
                  </div>
                </div>
              </td>

              <td>
                <span v-if="isProductLocked(pin)" class="badge badge-success">
                  🔒 Published · Locked
                </span>
                <span v-else-if="pin.publications.some(p => p.status === 'failed')" class="badge badge-failed">
                  Failed
                </span>
                <span v-else class="badge">
                  Draft
                </span>
              </td>

              <td>
                <div class="pub-badges">
                  <span v-if="pin.publications.length === 0 && (pin.lockedAccounts?.length ?? 0) === 0" class="muted">
                    —
                  </span>

                  <span
                    v-for="pub in pin.publications"
                    :key="pub.id"
                    class="badge"
                    :class="pub.status === 'published' ? 'badge-success' : 'badge-failed'"
                    :title="pub.errorMessage || pub.pinterestPinId || ''"
                  >
                    <template v-if="pub.status === 'published'">
                      🔒 @{{ pub.accountUsername }} · {{ pub.boardName || pub.boardId }}
                      <template v-if="pub.pinterestPinId">
                        (#{{ pub.pinterestPinId }})
                      </template>
                    </template>
                    <template v-else>
                      ✕ @{{ pub.accountUsername }} · {{ pub.errorMessage || 'Failed' }}
                    </template>
                  </span>
                </div>
              </td>

              <td>
                <div class="pin-actions">
                  <button
                    v-if="pin.publications.some(p => p.status === 'failed')"
                    type="button"
                    class="btn btn-primary btn-sm"
                    :disabled="busyPinId === pin.id || retryingAll"
                    @click="retryPin(pin)"
                  >
                    {{ busyPinId === pin.id ? 'Retrying...' : '↻ Retry' }}
                  </button>

                  <button
                    v-if="getAvailableAccounts(pin).length > 0"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busyPinId === pin.id"
                    @click="togglePublishMore(pin)"
                  >
                    + Publish to Account
                  </button>
                  <span v-else-if="accounts.length > 0 && isProductLocked(pin)" class="badge">
                    All Accounts Locked
                  </span>

                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    :disabled="busyPinId === pin.id"
                    @click="deletePin(pin)"
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>

            <tr v-if="activePublishPinId === pin.id" class="expand-row">
              <td colspan="4">
                <div class="publish-more-box">
                  <span class="muted">Only accounts that have not published this product are shown:</span>
                  <select v-model="extraAccountId" class="filter-select">
                    <option v-for="acc in getAvailableAccounts(pin)" :key="acc.id" :value="acc.id">
                      @{{ acc.username }}
                    </option>
                  </select>

                  <select v-model="extraBoardId" class="filter-select" :disabled="loadingBoards">
                    <option value="" disabled>
                      {{ loadingBoards ? 'Loading boards...' : 'Select board...' }}
                    </option>
                    <option v-for="b in extraBoards" :key="b.id" :value="b.id">
                      {{ b.name }}
                    </option>
                  </select>

                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    :disabled="busyPinId === pin.id || !extraBoardId"
                    @click="publishToAnotherAccount(pin)"
                  >
                    {{ busyPinId === pin.id ? 'Publishing...' : 'Publish Now' }}
                  </button>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.tracker-card {
  padding: 24px 28px;
}

.tracker-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.tracker-head h2 {
  margin: 0 0 4px;
  font-size: 1.18rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.85rem;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.filter-select {
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-size: 0.88rem;
}

.empty-box {
  padding: 20px;
  border-radius: 12px;
  border: 1px dashed var(--border);
  background: var(--surface-muted);
  color: var(--ink-muted);
}

.table-wrap {
  width: 100%;
  overflow-x: auto;
}

.pin-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}

.pin-table th,
.pin-table td {
  padding: 12px 10px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
}

.pin-table th {
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--ink-muted);
  font-weight: 700;
}

.product-cell {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  min-width: 220px;
}

.pin-thumb {
  width: 56px;
  height: 56px;
  border-radius: 8px;
  object-fit: cover;
  flex-shrink: 0;
  background: var(--surface-muted);
}

.product-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.product-link {
  font-size: 0.82rem;
  color: var(--accent);
  word-break: break-all;
}

.pin-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 0.82rem;
}

.pub-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.badge-failed {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: #fecaca;
}

.scope-warn {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  margin-bottom: 16px;
  border-radius: 10px;
  background: var(--danger-soft);
  color: var(--danger);
  border: 1px solid #fecaca;
  font-size: 0.88rem;
}

.expand-row td {
  background: var(--surface-muted);
}

.publish-more-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
