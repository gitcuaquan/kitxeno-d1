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

const statusCounts = computed(() => {
  let locked = 0
  let draft = 0
  let failed = 0
  for (const pin of props.pins) {
    const isLocked = (pin.lockedAccounts?.length ?? 0) > 0 || pin.publications.some(p => p.status === 'published')
    if (isLocked) {
      locked++
    } else if (pin.publications.length === 0) {
      draft++
    }
    if (pin.publications.some(p => p.status === 'failed')) {
      failed++
    }
  }
  return { all: props.pins.length, locked, draft, failed }
})

const accountsWithBoardsWriteIds = computed(() =>
  new Set(
    props.accounts
      .filter(acc => acc.scope && acc.scope.split(/[,\s]+/).includes('boards:write'))
      .map(acc => acc.id),
  ),
)

const hasPermissionError = computed(() =>
  props.pins.some(p =>
    p.publications.some(
      pub =>
        pub.status === 'failed'
        && /boards:write|sufficient permissions|correct set of scopes/i.test(pub.errorMessage || '')
        && (!pub.accountId || !accountsWithBoardsWriteIds.value.has(pub.accountId)),
    ),
  ),
)

const hasBlockedLinkError = computed(() =>
  props.pins.some(p =>
    p.publications.some(
      pub =>
        pub.status === 'failed'
        && /blocked this link|lead to spam/i.test(pub.errorMessage || ''),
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

function isPinLinkBlocked(pin: TrackedPin): boolean {
  return pin.publications.some(
    pub => pub.status === 'failed' && /blocked this link|lead to spam/i.test(pub.errorMessage || ''),
  )
}

async function retryPin(pin: TrackedPin, stripLink = false) {
  busyPinId.value = pin.id
  try {
    const res = await $fetch<{
      publishedCount: number
      failedCount: number
      permissionWarning: string | null
      linkBlockedWarning: string | null
    }>('/api/pins/retry-failed', {
      method: 'POST',
      body: { pinId: pin.id, limit: 5, stripLink },
    })
    emit('refresh')
    if (res.permissionWarning) {
      emit('error', res.permissionWarning)
    } else if (res.linkBlockedWarning) {
      emit('error', res.linkBlockedWarning)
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

async function retryAllFailed(stripLink = false) {
  retryingAll.value = true
  try {
    const res = await $fetch<{
      retriedPins: number
      publishedCount: number
      failedCount: number
      permissionWarning: string | null
      linkBlockedWarning: string | null
    }>('/api/pins/retry-failed', {
      method: 'POST',
      body: { limit: 10, stripLink },
    })
    emit('refresh')
    if (res.permissionWarning) {
      emit('error', res.permissionWarning)
    } else if (res.linkBlockedWarning) {
      emit('error', res.linkBlockedWarning)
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
        <h2>Product &amp; Pin Lock Table</h2>
        <p class="muted">
          Track multi-account Pin publications and prevent duplicate product posting.
        </p>
      </div>

      <div class="head-actions">
        <button
          v-if="failedPins.length > 0"
          type="button"
          class="btn btn-dark btn-sm"
          :disabled="retryingAll || busyPinId !== null"
          @click="retryAllFailed(false)"
        >
          {{ retryingAll ? 'Retrying...' : `↻ Retry Failed (${failedPins.length})` }}
        </button>

        <button
          v-if="hasBlockedLinkError"
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="retryingAll || busyPinId !== null"
          @click="retryAllFailed(true)"
        >
          ↻ Retry Without Link
        </button>
      </div>
    </div>

    <div class="toolbar-row">
      <div class="seg-tabs" role="tablist" aria-label="Filter by status">
        <button
          type="button"
          class="seg-tab"
          :class="{ active: filterStatus === 'all' }"
          @click="filterStatus = 'all'"
        >
          All <span class="tab-count">{{ statusCounts.all }}</span>
        </button>
        <button
          type="button"
          class="seg-tab"
          :class="{ active: filterStatus === 'locked' }"
          @click="filterStatus = 'locked'"
        >
          Published <span class="tab-count">{{ statusCounts.locked }}</span>
        </button>
        <button
          type="button"
          class="seg-tab"
          :class="{ active: filterStatus === 'failed' }"
          @click="filterStatus = 'failed'"
        >
          Failed <span class="tab-count">{{ statusCounts.failed }}</span>
        </button>
        <button
          type="button"
          class="seg-tab"
          :class="{ active: filterStatus === 'draft' }"
          @click="filterStatus = 'draft'"
        >
          Draft <span class="tab-count">{{ statusCounts.draft }}</span>
        </button>
      </div>

      <select v-model="filterAccount" class="filter-select" aria-label="Filter by account">
        <option value="all">
          All Pinterest accounts
        </option>
        <option v-for="acc in accounts" :key="acc.id" :value="acc.id">
          @{{ acc.username }}
        </option>
      </select>
    </div>

    <div v-if="hasPermissionError || accountsMissingBoardsWrite.length > 0" class="callout callout-danger">
      <div>
        <strong>Missing Pinterest scope: <code>boards:write</code></strong>
        <p class="callout-desc">
          Reconnect your Pinterest account to grant <code>boards:write</code>, then click <strong>Retry Failed</strong>.
        </p>
      </div>
      <a href="/api/pinterest/login" class="btn btn-dark btn-sm">Reconnect Pinterest</a>
    </div>

    <div v-if="hasBlockedLinkError" class="callout callout-warning">
      <div>
        <strong>Destination link blocked by Pinterest spam filter</strong>
        <p class="callout-desc">
          Click <strong>↻ Retry Without Link</strong> to publish these as clean image Pins, or verify/claim your domain in Pinterest Business Settings.
        </p>
      </div>
      <button
        type="button"
        class="btn btn-dark btn-sm"
        :disabled="retryingAll || busyPinId !== null"
        @click="retryAllFailed(true)"
      >
        ↻ Retry Without Link
      </button>
    </div>

    <div v-if="filteredPins.length === 0" class="empty-box">
      No products or pins match your current filter.
    </div>

    <div v-else class="table-wrap">
      <table class="pin-table">
        <thead>
          <tr>
            <th class="col-pin">Product / Pin</th>
            <th class="col-status">Status</th>
            <th class="col-accounts">Published Accounts (Locked)</th>
            <th class="col-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="pin in filteredPins" :key="pin.id">
            <tr>
              <td class="col-pin">
                <div class="product-cell">
                  <img :src="pin.imageUrl" :alt="pin.title" class="pin-thumb">
                  <div class="product-meta">
                    <strong class="product-title">{{ pin.title }}</strong>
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
                      :title="pin.link"
                    >
                      {{ pin.link }}
                    </a>
                  </div>
                </div>
              </td>

              <td class="col-status">
                <span v-if="isProductLocked(pin)" class="badge badge-success">
                  <span class="s-dot s-dot-green" /> Published
                </span>
                <span v-else-if="pin.publications.some(p => p.status === 'failed')" class="badge badge-danger">
                  <span class="s-dot s-dot-red" /> Failed
                </span>
                <span v-else class="badge">
                  <span class="s-dot s-dot-gray" /> Draft
                </span>
              </td>

              <td class="col-accounts">
                <div class="pub-badges">
                  <span v-if="pin.publications.length === 0 && (pin.lockedAccounts?.length ?? 0) === 0" class="muted">
                    —
                  </span>

                  <div
                    v-for="pub in pin.publications"
                    :key="pub.id"
                    class="pub-chip"
                    :class="pub.status === 'published' ? 'pub-chip-success' : 'pub-chip-failed'"
                    :title="pub.errorMessage || pub.pinterestPinId || ''"
                  >
                    <template v-if="pub.status === 'published'">
                      <span class="pub-header">
                        <strong>@{{ pub.accountUsername }}</strong>
                        <span>· {{ pub.boardName || pub.boardId }}</span>
                        <span v-if="pub.pinterestPinId" class="pub-pin-id">#{{ pub.pinterestPinId }}</span>
                      </span>
                    </template>
                    <template v-else>
                      <span class="pub-header">
                        <strong>@{{ pub.accountUsername }}</strong>
                        <span>· {{ pub.boardName || pub.boardId }}</span>
                      </span>
                      <span class="pub-err-msg">{{ pub.errorMessage || 'Failed' }}</span>
                    </template>
                  </div>
                </div>
              </td>

              <td class="col-actions">
                <div class="pin-actions">
                  <button
                    v-if="pin.publications.some(p => p.status === 'failed')"
                    type="button"
                    class="btn btn-dark btn-sm"
                    :disabled="busyPinId === pin.id || retryingAll"
                    @click="retryPin(pin, isPinLinkBlocked(pin))"
                  >
                    {{ busyPinId === pin.id ? 'Retrying...' : (isPinLinkBlocked(pin) ? '↻ Retry (No Link)' : '↻ Retry') }}
                  </button>

                  <button
                    v-if="getAvailableAccounts(pin).length > 0"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busyPinId === pin.id"
                    @click="togglePublishMore(pin)"
                  >
                    + Add Account
                  </button>
                  <span v-else-if="accounts.length > 0 && isProductLocked(pin)" class="badge">
                    All Locked
                  </span>

                  <button
                    type="button"
                    class="btn btn-ghost btn-sm btn-del"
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
  padding: 24px;
}

.tracker-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.tracker-head h2 {
  margin: 0 0 4px;
  font-size: 1.12rem;
  letter-spacing: -0.01em;
}

.head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.toolbar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.seg-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}

.seg-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ink-muted);
  font-family: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.seg-tab:hover {
  color: var(--ink);
}

.seg-tab.active {
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow-xs);
}

.tab-count {
  font-size: 0.74rem;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-muted);
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.seg-tab.active .tab-count {
  background: var(--surface-subtle);
  color: var(--ink);
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.84rem;
}

.filter-select {
  padding: 7px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-size: 0.84rem;
  font-weight: 500;
}

.callout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  margin-bottom: 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  border-left-width: 3px;
  font-size: 0.86rem;
}

.callout-danger {
  background: var(--danger-soft);
  border-color: var(--danger-border);
  border-left-color: var(--danger);
  color: var(--danger);
}

.callout-warning {
  background: var(--warning-soft);
  border-color: var(--warning-border);
  border-left-color: var(--warning);
  color: var(--warning);
}

.callout-desc {
  margin: 2px 0 0;
  font-size: 0.82rem;
  opacity: 0.92;
}

.empty-box {
  padding: 28px;
  border-radius: 10px;
  border: 1px dashed var(--border-strong);
  background: var(--surface-subtle);
  color: var(--ink-muted);
  text-align: center;
  font-size: 0.9rem;
}

.table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 10px;
}

.pin-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.88rem;
}

.pin-table th,
.pin-table td {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: middle;
}

.pin-table tbody tr:last-child td {
  border-bottom: 0;
}

.pin-table tbody tr:hover td {
  background: var(--surface-subtle);
}

.pin-table th {
  background: var(--surface-subtle);
  font-size: 0.74rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--ink-muted);
  font-weight: 700;
  white-space: nowrap;
}

.col-pin {
  min-width: 280px;
  max-width: 380px;
}

.col-status {
  width: 112px;
  white-space: nowrap;
}

.col-accounts {
  min-width: 260px;
}

.col-actions {
  width: 170px;
  white-space: nowrap;
}

.s-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  display: inline-block;
}

.s-dot-green {
  background: #16a34a;
}

.s-dot-red {
  background: #dc2626;
}

.s-dot-gray {
  background: #9ca3af;
}

.product-cell {
  display: flex;
  gap: 12px;
  align-items: center;
  min-width: 0;
}

.pin-thumb {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  border: 1px solid var(--border);
  object-fit: cover;
  flex-shrink: 0;
  background: var(--surface-muted);
}

.product-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.product-title {
  font-size: 0.9rem;
  font-weight: 600;
  line-height: 1.35;
  color: var(--ink);
}

.product-link {
  display: block;
  max-width: 290px;
  font-size: 0.78rem;
  color: var(--ink-muted);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.product-link:hover {
  color: var(--accent);
  text-decoration: underline;
}

.pin-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.btn-del:hover:not(:disabled) {
  background: var(--danger-soft);
  color: var(--danger);
}

.pub-badges {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.pub-chip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  font-size: 0.79rem;
  line-height: 1.35;
  max-width: 100%;
}

.pub-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.pub-chip-success {
  background: var(--success-soft);
  color: var(--success);
  border-color: var(--success-border);
}

.pub-chip-failed {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: var(--danger-border);
}

.pub-pin-id {
  opacity: 0.8;
  font-size: 0.74rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.pub-err-msg {
  font-size: 0.77rem;
  opacity: 0.92;
}

.expand-row td {
  background: var(--surface-subtle);
}

.publish-more-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
