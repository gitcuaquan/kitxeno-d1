<script setup lang="ts">
// === Imports =====================================
import type { CatalogBatchSummary } from '~/composables/useWorkspace'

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

interface PinterestCatalog {
  id: string
  name?: string
  catalog_type?: string
}

interface TargetState {
  selected: boolean
  boardId: string
  catalogId: string
  loadingOptions: boolean
  optionError: string
  boards: PinterestBoard[]
  catalogs: PinterestCatalog[]
}

interface PreviewFeedItem {
  guid: string
  itemId: string
  itemGroupId?: string | null
  title: string
  link: string | null
  description: string | null
  imageUrl: string | null
  price: string | null
  availability: 'in stock' | 'out of stock' | 'preorder'
  brand?: string | null
  color?: string | null
  size?: string | null
  productKey: string
  lockedAccounts: Array<{
    pinterestUserId: string
    accountId: string | null
    accountUsername: string
    boardName: string | null
    pinterestPinId: string | null
  }>
}

export interface FeedSourceSummary {
  id: string
  name: string
  feedUrl: string
  pollIntervalMinutes: number
  maxItemsPerRun: number
  syncMode?: string
  includePinLink?: boolean
  targets: Array<{ accountId: string; boardId: string; boardName?: string }>
  enabled: boolean
  hasConditionalCache: boolean
  lastCheckedAt: number | null
  nextRunAt: number
  lastStatus: string | null
  lastError: string | null
  publishedCount: number
  createdAt: number
}

// === Props & emits =================================
const props = defineProps<{
  feeds: FeedSourceSummary[]
  batches: CatalogBatchSummary[]
  accounts: PinterestAccount[]
}>()

const emit = defineEmits<{
  refresh: []
  scanned: [message: string]
  error: [message: string]
}>()

// === State =======================================
const feedMode = ref<'pins' | 'catalog'>('pins')
const name = ref('')
const feedUrl = ref('')
const pollIntervalMinutes = ref('60')
const maxItemsPerRun = ref('2')
const country = ref('US')
const language = ref('EN')
const defaultPrice = ref('29.99 USD')
const alsoPublishPin = ref(true)
const includePinLink = ref(false)
const creating = ref(false)
const previewing = ref(false)
const publishingDirect = ref(false)
const busyId = ref<string | null>(null)
const targets = reactive<Record<string, TargetState>>({})
const previewTitle = ref<string | null>(null)
const previewItems = ref<PreviewFeedItem[]>([])
const selectedProductKeys = ref<string[]>([])

// === Computed ====================================
const needsBoardSelection = computed(() =>
  feedMode.value === 'pins' || (feedMode.value === 'catalog' && alsoPublishPin.value),
)

const accountsMissingBoardsWrite = computed(() =>
  props.accounts.filter(acc => acc.scope && !acc.scope.split(/[,\s]+/).includes('boards:write')),
)

const selectedTargets = computed(() =>
  props.accounts
    .map((acc) => {
      const state = targets[acc.id]
      if (!state?.selected) {
        return null
      }
      if (needsBoardSelection.value && !state.boardId) {
        return null
      }
      const board = state.boards.find(b => b.id === state.boardId)
      return {
        accountId: acc.id,
        pinterestUserId: acc.pinterestUserId,
        boardId: state.boardId || undefined,
        boardName: board?.name,
        catalogId: state.catalogId || undefined,
      }
    })
    .filter((t): t is {
      accountId: string
      pinterestUserId: string
      boardId: string | undefined
      boardName: string | undefined
      catalogId: string | undefined
    } => Boolean(t)),
)

const publishablePreviewCount = computed(() =>
  selectedProductKeys.value.filter((key) => {
    const item = previewItems.value.find(i => i.productKey === key)
    return item && Boolean(item.imageUrl)
  }).length,
)

// === Watchers ====================================
watch(
  () => props.accounts,
  (list) => {
    for (const acc of list) {
      if (!targets[acc.id]) {
        targets[acc.id] = {
          selected: false,
          boardId: '',
          catalogId: '',
          loadingOptions: false,
          optionError: '',
          boards: [],
          catalogs: [],
        }
      }
    }
  },
  { immediate: true },
)

// === Functions ===================================
function formatTime(ts: number | null): string {
  if (!ts) {
    return 'Not yet'
  }
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatSyncMode(mode?: string): string {
  if (mode === 'catalog') {
    return 'Catalog Only'
  }
  if (mode === 'catalog_and_pins') {
    return 'Catalog + Pins'
  }
  return 'Pins Only'
}

function isItemLockedForSelectedPins(item: PreviewFeedItem): boolean {
  if (!item.imageUrl) {
    return true
  }
  if (feedMode.value === 'catalog') {
    return false
  }
  if (selectedTargets.value.length === 0) {
    return false
  }
  const lockedIds = new Set(item.lockedAccounts.map(l => l.pinterestUserId))
  return selectedTargets.value.every(t => lockedIds.has(t.pinterestUserId))
}

async function ensureAccountOptionsLoaded(accountId: string) {
  const state = targets[accountId]
  if (!state || state.loadingOptions || (state.boards.length > 0 && state.catalogs.length > 0)) {
    return
  }

  state.loadingOptions = true
  state.optionError = ''
  try {
    const [boardsRes, catalogsRes] = await Promise.all([
      $fetch<{ items?: PinterestBoard[] }>('/api/pinterest/boards', {
        query: { account_id: accountId, page_size: '50' },
      }),
      $fetch<{ items?: PinterestCatalog[] }>('/api/pinterest/catalogs', {
        query: { account_id: accountId },
      }).catch(() => ({ items: [] as PinterestCatalog[] })),
    ])
    state.boards = boardsRes.items ?? []
    state.catalogs = catalogsRes.items ?? []
    if (!state.boardId && state.boards[0]) {
      state.boardId = state.boards[0].id
    }
    if (!state.catalogId && state.catalogs[0]) {
      state.catalogId = state.catalogs[0].id
    }
  } catch {
    state.optionError = 'Could not load boards/catalogs for this account.'
  } finally {
    state.loadingOptions = false
  }
}

async function toggleAccount(accountId: string, checked: boolean) {
  const state = targets[accountId]
  if (!state) {
    return
  }
  state.selected = checked
  if (checked) {
    await ensureAccountOptionsLoaded(accountId)
  }
}

function togglePreviewItem(productKey: string, checked: boolean) {
  if (checked) {
    const limit = feedMode.value === 'pins' ? 5 : 10
    if (selectedProductKeys.value.length >= limit) {
      emit('error', `Maximum ${limit} items per batch in this mode.`)
      return
    }
    if (!selectedProductKeys.value.includes(productKey)) {
      selectedProductKeys.value.push(productKey)
    }
  } else {
    selectedProductKeys.value = selectedProductKeys.value.filter(k => k !== productKey)
  }
}

async function handleLoadFeedPreview() {
  if (!feedUrl.value.trim()) {
    emit('error', 'Enter a feed URL before loading items.')
    return
  }

  previewing.value = true
  try {
    const res = await $fetch<{
      feedTitle: string | null
      items: PreviewFeedItem[]
    }>('/api/feeds/preview', {
      method: 'POST',
      body: { feedUrl: feedUrl.value, mode: feedMode.value },
    })
    previewTitle.value = res.feedTitle || 'Feed Preview'
    previewItems.value = res.items ?? []
    selectedProductKeys.value = []
    if (!name.value && res.feedTitle) {
      name.value = res.feedTitle.slice(0, 80)
    }
    emit('scanned', `Loaded ${previewItems.value.length} item(s) from feed.`)
  } catch (err: unknown) {
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    emit('error', msg || 'Could not fetch or parse this feed URL.')
  } finally {
    previewing.value = false
  }
}

async function handleDirectPublish() {
  if (selectedTargets.value.length === 0) {
    emit('error', 'Select at least one Pinterest account (and target board).')
    return
  }
  if (publishablePreviewCount.value === 0) {
    emit('error', 'Select at least one feed item with an image from the preview table.')
    return
  }

  publishingDirect.value = true
  try {
    if (feedMode.value === 'pins') {
      const res = await $fetch<{
        items: Array<{ results: Array<{ status: string; errorMessage: string | null; permissionError?: boolean }> }>
      }>('/api/feeds/publish', {
        method: 'POST',
        body: {
          feedUrl: feedUrl.value,
          targets: selectedTargets.value.map(t => ({
            accountId: t.accountId,
            boardId: t.boardId,
            boardName: t.boardName,
          })),
          productKeys: selectedProductKeys.value,
          maxItems: 5,
          includeLink: includePinLink.value,
        },
      })
      const pubs = res.items.flatMap(i => i.results)
      const okPins = pubs.filter(r => r.status === 'published').length
      const failPins = pubs.filter(r => r.status === 'failed').length
      const skippedPins = pubs.filter(r => r.status === 'skipped').length
      const permFail = pubs.find(
        r => r.status === 'failed' && (r.permissionError || /boards:write|sufficient permissions/i.test(r.errorMessage || '')),
      )
      await handleLoadFeedPreview()
      emit('refresh')
      if (permFail) {
        emit('error', permFail.errorMessage || "Missing Pinterest scope 'boards:write'. Reconnect Pinterest on Accounts.")
      } else if (okPins === 0 && failPins > 0) {
        emit('error', pubs.find(r => r.status === 'failed')?.errorMessage || `Failed to publish ${failPins} Pin(s).`)
      } else {
        emit('scanned', `Published ${okPins} Pin(s) to selected board(s); ${skippedPins} locked/skipped; ${failPins} failed.`)
      }
      return
    }

    const res = await $fetch<{
      catalogResults: Array<{
        accountUsername: string
        ok: boolean
        batchId: string | null
        errorMessage: string | null
      }>
      pinResults: {
        items: Array<{ results: Array<{ status: string }> }>
      } | null
    }>('/api/feeds/publish-catalog', {
      method: 'POST',
      body: {
        feedUrl: feedUrl.value,
        targets: selectedTargets.value.map(t => ({
          accountId: t.accountId,
          boardId: t.boardId,
          boardName: t.boardName,
          catalogId: t.catalogId,
        })),
        productKeys: selectedProductKeys.value,
        country: country.value,
        language: language.value,
        defaultPrice: defaultPrice.value,
        publishToCatalog: true,
        publishAsPin: alsoPublishPin.value,
        includePinLink: includePinLink.value,
        maxItems: 10,
      },
    })

    const summaryParts: string[] = []
    const okBatches = res.catalogResults.filter(b => b.ok)
    const failBatches = res.catalogResults.filter(b => !b.ok)
    if (okBatches.length > 0) {
      summaryParts.push(`Catalog batch OK (${okBatches.map(b => b.batchId || b.accountUsername).join(', ')})`)
    }
    if (failBatches.length > 0) {
      summaryParts.push(`Catalog errors: ${failBatches.map(b => `${b.accountUsername}: ${b.errorMessage}`).join('; ')}`)
    }
    if (alsoPublishPin.value && res.pinResults) {
      const pubs = res.pinResults.items.flatMap(i => i.results)
      const okPins = pubs.filter(r => r.status === 'published').length
      const skippedPins = pubs.filter(r => r.status === 'skipped').length
      summaryParts.push(`Pins: ${okPins} published, ${skippedPins} locked`)
    }

    await handleLoadFeedPreview()
    emit('refresh')
    emit('scanned', summaryParts.join(' · ') || 'Catalog sync complete.')
  } catch (err: unknown) {
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    emit('error', msg || 'Could not publish items from feed.')
  } finally {
    publishingDirect.value = false
  }
}

async function handleCreateFeed() {
  if (selectedTargets.value.length === 0) {
    emit('error', 'Select at least one Pinterest account (and target board) to save an automated feed.')
    return
  }

  const syncMode = feedMode.value === 'pins'
    ? 'pins'
    : (alsoPublishPin.value ? 'catalog_and_pins' : 'catalog')

  creating.value = true
  try {
    await $fetch('/api/feeds', {
      method: 'POST',
      body: {
        name: name.value,
        feedUrl: feedUrl.value,
        pollIntervalMinutes: Number(pollIntervalMinutes.value),
        maxItemsPerRun: Number(maxItemsPerRun.value),
        syncMode,
        includePinLink: includePinLink.value,
        catalogConfig: syncMode === 'pins'
          ? undefined
          : {
              country: country.value,
              language: language.value,
              defaultPrice: defaultPrice.value,
              targets: selectedTargets.value.map(t => ({
                accountId: t.accountId,
                catalogId: t.catalogId,
              })),
            },
        targets: selectedTargets.value
          .filter(t => t.boardId)
          .map(t => ({
            accountId: t.accountId,
            boardId: t.boardId!,
            boardName: t.boardName,
          })),
      },
    })
    name.value = ''
    feedUrl.value = ''
    previewItems.value = []
    previewTitle.value = null
    selectedProductKeys.value = []
    emit('refresh')
    emit('scanned', `Automated feed saved (${formatSyncMode(syncMode)}). It will scan every ${pollIntervalMinutes.value}m.`)
  } catch (err: unknown) {
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    emit('error', msg || 'Could not save automated feed.')
  } finally {
    creating.value = false
  }
}

async function handleCheckBatchStatus(batch: CatalogBatchSummary) {
  if (!batch.batchId) {
    return
  }
  busyId.value = `batch:${batch.id}`
  try {
    const res = await $fetch<{ status?: string }>(`/api/pinterest/catalog-batch/${batch.batchId}`, {
      query: batch.accountId ? { account_id: batch.accountId } : undefined,
    })
    emit('refresh')
    emit('scanned', `Batch ${batch.batchId}: ${res?.status || 'Updated'}`)
  } catch {
    emit('error', `Could not fetch status for batch ${batch.batchId}.`)
  } finally {
    busyId.value = null
  }
}

async function handleScanNow(feed: FeedSourceSummary) {
  busyId.value = `scan:${feed.id}`
  try {
    const res = await $fetch<{
      ok: boolean
      summary: { status: string; message: string }
    }>(`/api/feeds/${feed.id}/scan`, { method: 'POST' })
    emit('refresh')
    if (res.ok) {
      emit('scanned', `${feed.name}: ${res.summary.message}`)
    } else {
      emit('error', `${feed.name}: ${res.summary.message}`)
    }
  } catch {
    emit('error', `Failed to scan "${feed.name}".`)
  } finally {
    busyId.value = null
  }
}

async function handleToggleEnabled(feed: FeedSourceSummary) {
  busyId.value = `toggle:${feed.id}`
  try {
    await $fetch(`/api/feeds/${feed.id}`, {
      method: 'PATCH',
      body: { enabled: !feed.enabled },
    })
    emit('refresh')
  } catch {
    emit('error', `Could not update "${feed.name}".`)
  } finally {
    busyId.value = null
  }
}

async function handleDeleteFeed(feed: FeedSourceSummary) {
  busyId.value = `del:${feed.id}`
  try {
    await $fetch(`/api/feeds/${feed.id}`, { method: 'DELETE' })
    emit('refresh')
    emit('scanned', `Removed feed "${feed.name}".`)
  } catch {
    emit('error', `Could not delete "${feed.name}".`)
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <div class="feeds-stack">
    <section class="card feed-card">
      <div class="feed-head">
        <div>
          <h2>Feed Automation &amp; Publishing</h2>
          <p class="muted">
            Connect any RSS, Atom, or JSON Feed to auto-publish Pins to boards on a schedule—or sync e-commerce products to Pinterest Catalogs.
          </p>
        </div>

        <div class="mode-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            class="mode-tab"
            :class="{ active: feedMode === 'pins' }"
            :aria-selected="feedMode === 'pins'"
            @click="feedMode = 'pins'"
          >
            Pin Auto-Publisher (Blogs &amp; Any Feed)
          </button>
          <button
            type="button"
            role="tab"
            class="mode-tab"
            :class="{ active: feedMode === 'catalog' }"
            :aria-selected="feedMode === 'catalog'"
            @click="feedMode = 'catalog'"
          >
            Catalog Product Sync (Shop)
          </button>
        </div>
      </div>

      <div class="policy-banner">
        <strong>Feed &amp; Pinterest Policy Compliance:</strong>
        Minimum 15-minute poll interval · <code>ETag</code>/<code>Last-Modified</code> caching (304) ·
        <code>Retry-After</code> &amp; <code>&lt;ttl&gt;</code> backoff · Cap 1–5 Pins per scan · Locked items 🔒 cannot be re-published.
      </div>

      <div v-if="needsBoardSelection && accountsMissingBoardsWrite.length > 0" class="scope-warn">
        <div>
          <strong>Cảnh báo thiếu quyền <code>boards:write</code>:</strong>
          Tài khoản {{ accountsMissingBoardsWrite.map(a => `@${a.username}`).join(', ') }} chưa có quyền <code>boards:write</code> để đăng Pin lên Board.
        </div>
        <a href="/api/pinterest/login" class="btn btn-primary btn-sm">Reconnect Pinterest</a>
      </div>

      <form class="feed-form" @submit.prevent="handleCreateFeed">
        <div class="form-row">
          <label class="field">
            <span>Feed Name *</span>
            <input
              v-model="name"
              type="text"
              required
              maxlength="80"
              :placeholder="feedMode === 'pins' ? 'e.g. Design Blog RSS' : 'e.g. Store Products Feed'"
            >
          </label>

          <label class="field">
            <span>Feed URL * (RSS, Atom, or JSON Feed)</span>
            <input v-model="feedUrl" type="url" required placeholder="https://example.com/feed.xml">
          </label>

          <label class="field">
            <span>Auto-Scan Interval</span>
            <select v-model="pollIntervalMinutes">
              <option value="15">
                Every 15m
              </option>
              <option value="30">
                Every 30m
              </option>
              <option value="60">
                Every 1h
              </option>
              <option value="120">
                Every 2h
              </option>
              <option value="180">
                Every 3h
              </option>
              <option value="360">
                Every 6h
              </option>
              <option value="1440">
                Every 24h
              </option>
            </select>
          </label>

          <label class="field">
            <span>Max Items / Scan</span>
            <select v-model="maxItemsPerRun">
              <option value="1">
                1 item
              </option>
              <option value="2">
                2 items
              </option>
              <option value="3">
                3 items
              </option>
              <option value="5">
                5 items (max)
              </option>
            </select>
          </label>
        </div>

        <div v-if="needsBoardSelection && feedMode === 'pins'" class="catalog-opts-row">
          <label class="check-opt">
            <input v-model="includePinLink" type="checkbox">
            <span>Attach Destination Link to Pins (unchecked = image Pin only, avoids spam link blocks)</span>
          </label>
        </div>

        <div v-if="feedMode === 'catalog'" class="catalog-opts-row">
          <label class="check-opt">
            <input v-model="alsoPublishPin" type="checkbox">
            <span>Also publish Pin to Board</span>
          </label>

          <label v-if="alsoPublishPin" class="check-opt">
            <input v-model="includePinLink" type="checkbox">
            <span>Attach Destination Link to Pins</span>
          </label>

          <label class="mini-field">
            <span>Country</span>
            <input v-model="country" type="text" maxlength="2" placeholder="US">
          </label>
          <label class="mini-field">
            <span>Language</span>
            <input v-model="language" type="text" maxlength="5" placeholder="EN">
          </label>
          <label class="mini-field wide-mini">
            <span>Default Price (fallback)</span>
            <input v-model="defaultPrice" type="text" placeholder="29.99 USD">
          </label>
        </div>

        <div class="targets-wrap">
          <span class="field-label">
            {{ feedMode === 'pins' ? 'Target Pinterest Accounts & Boards' : 'Target Pinterest Accounts, Catalogs & Boards' }}
            ({{ selectedTargets.length }}):
          </span>
          <div v-if="accounts.length === 0" class="muted">
            Connect a Pinterest account in Pinterest Accounts first.
          </div>
          <div v-else class="targets-grid">
            <div v-for="acc in accounts" :key="acc.id" class="target-chip">
              <label class="target-check">
                <input
                  type="checkbox"
                  :checked="targets[acc.id]?.selected"
                  @change="toggleAccount(acc.id, ($event.target as HTMLInputElement).checked)"
                >
                <span>@{{ acc.username }}</span>
              </label>

              <div v-if="targets[acc.id]?.selected" class="target-selects">
                <span v-if="targets[acc.id]?.loadingOptions" class="muted">Loading...</span>
                <span v-else-if="targets[acc.id]?.optionError" class="err-text">
                  {{ targets[acc.id]?.optionError }}
                </span>
                <template v-else>
                  <select
                    v-if="feedMode === 'catalog'"
                    v-model="targets[acc.id]!.catalogId"
                    class="board-select"
                    aria-label="Select catalog"
                  >
                    <option value="">
                      Default Retail Catalog
                    </option>
                    <option v-for="c in targets[acc.id]?.catalogs" :key="c.id" :value="c.id">
                      Catalog: {{ c.name || c.id }}
                    </option>
                  </select>

                  <select
                    v-if="needsBoardSelection"
                    v-model="targets[acc.id]!.boardId"
                    class="board-select"
                    required
                    aria-label="Select board"
                  >
                    <option value="" disabled>
                      Select board...
                    </option>
                    <option v-for="b in targets[acc.id]?.boards" :key="b.id" :value="b.id">
                      Board: {{ b.name }}
                    </option>
                  </select>
                </template>
              </div>
            </div>
          </div>
        </div>

        <div class="form-actions">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="previewing || !feedUrl"
            @click="handleLoadFeedPreview"
          >
            {{ previewing ? 'Loading feed...' : 'Load Feed Items' }}
          </button>

          <button
            v-if="previewItems.length > 0"
            type="button"
            class="btn btn-primary"
            :disabled="publishingDirect || publishablePreviewCount === 0 || selectedTargets.length === 0"
            @click="handleDirectPublish"
          >
            <template v-if="publishingDirect">
              Publishing...
            </template>
            <template v-else-if="feedMode === 'pins'">
              Publish {{ publishablePreviewCount }} Pin(s) to Board
            </template>
            <template v-else>
              Push {{ publishablePreviewCount }} Item(s) to Catalog
            </template>
          </button>

          <button type="submit" class="btn btn-dark" :disabled="creating || selectedTargets.length === 0">
            {{ creating ? 'Saving...' : 'Save Automated Feed' }}
          </button>
        </div>
      </form>

      <div v-if="previewItems.length > 0" class="preview-table-wrap">
        <div class="preview-head">
          <strong>{{ previewTitle }} ({{ previewItems.length }} items)</strong>
          <span class="muted">
            {{ feedMode === 'pins' ? 'Select up to 5 items to publish as Pins.' : 'Select up to 10 products to push to Catalog.' }}
          </span>
        </div>
        <div class="table-scroll">
          <table class="feed-table">
            <thead>
              <tr>
                <th>Select</th>
                <th>Item</th>
                <th v-if="feedMode === 'catalog'">Price &amp; Stock</th>
                <th>Pin Lock Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in previewItems" :key="item.productKey">
                <td>
                  <input
                    type="checkbox"
                    :checked="selectedProductKeys.includes(item.productKey)"
                    :disabled="isItemLockedForSelectedPins(item)"
                    @change="togglePreviewItem(item.productKey, ($event.target as HTMLInputElement).checked)"
                  >
                </td>
                <td>
                  <div class="item-cell">
                    <img v-if="item.imageUrl" :src="item.imageUrl" :alt="item.title" class="item-thumb">
                    <div>
                      <strong>{{ item.title }}</strong>
                      <div v-if="item.brand || item.color || item.size || item.price" class="muted">
                        {{ [item.brand, item.color, item.size, item.price].filter(Boolean).join(' · ') }}
                      </div>
                      <div v-if="feedMode === 'catalog'" class="muted">
                        ID: <code>{{ item.itemId }}</code>
                        <template v-if="item.itemGroupId"> · Group: <code>{{ item.itemGroupId }}</code></template>
                      </div>
                      <div v-if="item.link" class="muted url-line">{{ item.link }}</div>
                    </div>
                  </div>
                </td>
                <td v-if="feedMode === 'catalog'">
                  <div>{{ item.price || defaultPrice }}</div>
                  <span class="badge">{{ item.availability }}</span>
                </td>
                <td>
                  <span v-if="!item.imageUrl" class="badge">Missing image</span>
                  <div v-else-if="item.lockedAccounts.length > 0" class="lock-pills">
                    <span v-for="lock in item.lockedAccounts" :key="lock.pinterestUserId" class="badge badge-success">
                      🔒 @{{ lock.accountUsername }} (Published)
                    </span>
                  </div>
                  <span v-else class="badge">Ready</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="feeds-list">
        <h3>Automated Feed Sources ({{ feeds.length }})</h3>
        <div v-if="feeds.length === 0" class="empty-box">
          No automated feeds saved yet. Enter any RSS, Atom, or JSON Feed URL above and click
          <strong>Save Automated Feed</strong> to auto-publish new items every {{ pollIntervalMinutes }} minutes.
        </div>

        <article v-for="feed in feeds" :key="feed.id" class="feed-row">
          <div class="feed-info">
            <div class="feed-title-row">
              <strong>{{ feed.name }}</strong>
              <span class="badge" :class="feed.enabled ? 'badge-success' : ''">
                {{ feed.enabled ? 'Active' : 'Paused' }}
              </span>
              <span class="badge">{{ formatSyncMode(feed.syncMode) }}</span>
              <span v-if="feed.syncMode !== 'catalog'" class="badge">
                {{ feed.includePinLink ? 'With Link' : 'Image Only' }}
              </span>
              <span v-if="feed.lastStatus" class="badge">{{ feed.lastStatus }}</span>
              <span v-if="feed.hasConditionalCache" class="badge">ETag/Cache</span>
            </div>
            <div class="muted url-line">{{ feed.feedUrl }}</div>
            <div class="muted">
              Every {{ feed.pollIntervalMinutes }}m · Max {{ feed.maxItemsPerRun }}/scan ·
              {{ feed.publishedCount }} published · Next: {{ formatTime(feed.nextRunAt) }}
            </div>
            <div v-if="feed.lastError" class="err-text">
              {{ feed.lastError }}
              <a
                v-if="/boards:write|sufficient permissions/i.test(feed.lastError) && accountsMissingBoardsWrite.length > 0"
                href="/api/pinterest/login"
                class="reconnect-inline"
              >
                Reconnect Pinterest
              </a>
            </div>
          </div>

          <div class="feed-actions">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busyId !== null"
              @click="handleScanNow(feed)"
            >
              {{ busyId === `scan:${feed.id}` ? 'Scanning...' : 'Scan Now' }}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="busyId !== null"
              @click="handleToggleEnabled(feed)"
            >
              {{ feed.enabled ? 'Pause' : 'Resume' }}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm btn-del"
              :disabled="busyId !== null"
              @click="handleDeleteFeed(feed)"
            >
              Delete
            </button>
          </div>
        </article>
      </div>
    </section>

    <section v-if="feedMode === 'catalog' || batches.length > 0" class="card feed-card">
      <div class="feed-head">
        <div>
          <h2>Catalog Batch Sync History (<code>/v5/catalogs/items/batch</code>)</h2>
          <p class="muted">Track Pinterest Catalog batch ingestion status.</p>
        </div>
      </div>

      <div v-if="batches.length === 0" class="empty-box">
        No catalog batches submitted yet.
      </div>

      <div v-else class="table-scroll">
        <table class="feed-table">
          <thead>
            <tr>
              <th>Batch ID</th>
              <th>Account</th>
              <th>Config</th>
              <th>Items</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in batches" :key="b.id">
              <td><code>{{ b.batchId || '—' }}</code></td>
              <td>@{{ b.accountUsername }}</td>
              <td>{{ b.operation }} · {{ b.country }}/{{ b.language }}</td>
              <td>{{ b.itemCount }}</td>
              <td>
                <span class="badge" :class="b.errorMessage ? 'badge-failed' : 'badge-success'">
                  {{ b.status }}
                </span>
                <div v-if="b.errorMessage" class="err-text">{{ b.errorMessage }}</div>
              </td>
              <td>
                <button
                  v-if="b.batchId"
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busyId === `batch:${b.id}`"
                  @click="handleCheckBatchStatus(b)"
                >
                  {{ busyId === `batch:${b.id}` ? 'Checking...' : 'Check Status' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.feeds-stack {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.feed-card {
  padding: 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.feed-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.feed-head h2 {
  margin: 0 0 4px;
  font-size: 1.18rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.85rem;
}

.mode-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.mode-tab {
  border: 0;
  background: transparent;
  padding: 7px 12px;
  border-radius: 7px;
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--ink-muted);
  cursor: pointer;
}

.mode-tab.active {
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}

.policy-banner {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  font-size: 0.85rem;
  color: var(--ink-muted);
}

.policy-banner strong,
.policy-banner code {
  color: var(--ink);
}

.feed-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1.5fr 0.8fr 0.7fr;
  gap: 12px;
}

.catalog-opts-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}

.check-opt {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.9rem;
  font-weight: 600;
  padding-bottom: 6px;
  cursor: pointer;
}

.mini-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.78rem;
  font-weight: 600;
  width: 82px;
}

.wide-mini {
  width: 210px;
}

.mini-field input,
.field input,
.field select,
.board-select {
  width: 100%;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 0.84rem;
  font-weight: 600;
}

.targets-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.field-label {
  font-size: 0.85rem;
  font-weight: 600;
}

.targets-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px;
}

.target-chip {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.target-selects {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.target-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 0.9rem;
  cursor: pointer;
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.preview-table-wrap {
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--surface);
}

.preview-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  background: var(--surface-subtle);
  border-bottom: 1px solid var(--border);
}

.table-scroll {
  width: 100%;
  overflow-x: auto;
}

.feed-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.87rem;
}

.feed-table th,
.feed-table td {
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: middle;
}

.feed-table th {
  background: var(--surface-subtle);
  font-size: 0.74rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ink-muted);
  font-weight: 700;
}

.feed-table tbody tr:last-child td {
  border-bottom: 0;
}

.feed-table tbody tr:hover td {
  background: var(--surface-subtle);
}

.item-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.item-thumb {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  border: 1px solid var(--border);
  object-fit: cover;
  flex-shrink: 0;
  background: var(--surface-muted);
}

.lock-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.empty-box {
  padding: 22px;
  border-radius: 10px;
  border: 1px dashed var(--border-strong);
  background: var(--surface-subtle);
  color: var(--ink-muted);
  font-size: 0.88rem;
  text-align: center;
}

.feeds-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.feeds-list h3 {
  margin: 4px 0 0;
  font-size: 0.98rem;
}

.feed-row {
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  transition: border-color 0.14s ease;
}

.feed-row:hover {
  border-color: var(--border-strong);
}

.feed-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.feed-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.feed-table .url-line {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.url-line {
  word-break: break-all;
}

.feed-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 0.82rem;
}

.badge-failed {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: #fecaca;
}

.err-text {
  color: var(--danger);
  font-size: 0.83rem;
}

.scope-warn {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-radius: 10px;
  background: var(--danger-soft);
  color: var(--danger);
  border: 1px solid var(--danger-border);
  border-left: 3px solid var(--danger);
  font-size: 0.86rem;
}

.btn-del:hover:not(:disabled) {
  background: var(--danger-soft);
  color: var(--danger);
}

.reconnect-inline {
  margin-left: 6px;
  font-weight: 700;
  text-decoration: underline;
  color: var(--danger);
}

@media (max-width: 900px) {
  .form-row {
    grid-template-columns: 1fr;
  }
}
</style>
