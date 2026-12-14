<script setup lang="ts">
// === Types =======================================
interface PinterestAccount {
  id: string
  username: string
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

export interface TrackedPin {
  id: string
  title: string
  description: string | null
  link: string | null
  imageUrl: string
  altText: string | null
  createdAt: number
  publications: PinPublication[]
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
const filterStatus = ref<'all' | 'published' | 'draft' | 'failed'>('all')
const activePublishPinId = ref<string | null>(null)
const extraAccountId = ref('')
const extraBoardId = ref('')
const extraBoards = ref<PinterestBoard[]>([])
const loadingBoards = ref(false)
const busyPinId = ref<string | null>(null)

// === Computed ====================================
const filteredPins = computed(() =>
  props.pins.filter((pin) => {
    if (filterAccount.value !== 'all') {
      const hasAccount = pin.publications.some(
        p => p.accountId === filterAccount.value || p.accountUsername === filterAccount.value,
      )
      if (!hasAccount) {
        return false
      }
    }

    if (filterStatus.value === 'published') {
      return pin.publications.some(p => p.status === 'published')
    }
    if (filterStatus.value === 'draft') {
      return pin.publications.length === 0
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

function togglePublishMore(pinId: string) {
  if (activePublishPinId.value === pinId) {
    activePublishPinId.value = null
    return
  }
  activePublishPinId.value = pinId
  if (!extraAccountId.value && props.accounts[0]) {
    extraAccountId.value = props.accounts[0].id
  }
}

async function publishToAnotherAccount(pin: TrackedPin) {
  if (!extraAccountId.value || !extraBoardId.value) {
    emit('error', 'Please pick a Pinterest account and board.')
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
      emit('notify', `Published "${pin.title}" to @${item.accountUsername}.`)
    } else if (item?.status === 'skipped') {
      emit('notify', `"${pin.title}" was already published to @${item.accountUsername} on that board.`)
    } else {
      emit('error', item?.errorMessage || 'Failed to publish pin.')
    }
  } catch {
    emit('error', 'Failed to publish pin to selected account.')
  } finally {
    busyPinId.value = null
  }
}

async function deletePin(pin: TrackedPin) {
  busyPinId.value = pin.id
  try {
    await $fetch(`/api/pins/${pin.id}`, { method: 'DELETE' })
    emit('refresh')
    emit('notify', `Removed "${pin.title}" from tracking log.`)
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
        <h2>Pin Publishing Log ({{ filteredPins.length }})</h2>
        <p class="muted">Track every pin and which Pinterest accounts/boards it has been published to.</p>
      </div>

      <div class="filters">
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
          <option value="published">
            Published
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

    <div v-if="filteredPins.length === 0" class="empty-box">
      No pins match your filter yet.
    </div>

    <div v-else class="pins-list">
      <article v-for="pin in filteredPins" :key="pin.id" class="pin-row">
        <img :src="pin.imageUrl" :alt="pin.title" class="pin-thumb">

        <div class="pin-main">
          <div class="pin-top">
            <div>
              <strong>{{ pin.title }}</strong>
              <div class="muted">
                Created {{ formatDate(pin.createdAt) }}
                <template v-if="pin.link">
                  · <a :href="pin.link" target="_blank" rel="noopener noreferrer">{{ pin.link }}</a>
                </template>
              </div>
            </div>

            <div class="pin-actions">
              <button
                v-if="accounts.length > 0"
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busyPinId === pin.id"
                @click="togglePublishMore(pin.id)"
              >
                + Publish to Account
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                :disabled="busyPinId === pin.id"
                @click="deletePin(pin)"
              >
                Delete
              </button>
            </div>
          </div>

          <div class="pub-badges">
            <span v-if="pin.publications.length === 0" class="badge">
              Draft · Not published yet
            </span>

            <span
              v-for="pub in pin.publications"
              :key="pub.id"
              class="badge"
              :class="pub.status === 'published' ? 'badge-success' : 'badge-failed'"
              :title="pub.errorMessage || pub.pinterestPinId || ''"
            >
              <template v-if="pub.status === 'published'">
                ✓ @{{ pub.accountUsername }} · {{ pub.boardName || pub.boardId }}
                <template v-if="pub.pinterestPinId">
                  (#{{ pub.pinterestPinId }})
                </template>
              </template>
              <template v-else>
                ✕ @{{ pub.accountUsername }} · {{ pub.errorMessage || 'Failed' }}
              </template>
            </span>
          </div>

          <div v-if="activePublishPinId === pin.id" class="publish-more-box">
            <select v-model="extraAccountId" class="filter-select">
              <option v-for="acc in accounts" :key="acc.id" :value="acc.id">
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
        </div>
      </article>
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
  font-size: 0.86rem;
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

.pins-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pin-row {
  display: flex;
  gap: 14px;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
}

.pin-thumb {
  width: 76px;
  height: 76px;
  border-radius: 10px;
  object-fit: cover;
  flex-shrink: 0;
  background: var(--surface);
}

.pin-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pin-top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 10px;
}

.pin-actions {
  display: flex;
  gap: 8px;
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

.publish-more-box {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

@media (max-width: 640px) {
  .pin-row {
    flex-direction: column;
  }

  .pin-thumb {
    width: 100%;
    height: 160px;
  }
}
</style>
