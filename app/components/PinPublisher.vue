<script setup lang="ts">
// === Imports =====================================
import type { TrackedPin } from '~/components/PinTrackerList.vue'

// === Types =======================================
interface PinterestAccount {
  id: string
  pinterestUserId: string
  username: string
  businessName: string | null
  accountType: string | null
  scope?: string | null
}

interface PinterestBoard {
  id: string
  name: string
  privacy?: string
}

interface TargetState {
  selected: boolean
  boardId: string
  loadingBoards: boolean
  boardError: string
  boards: PinterestBoard[]
}

interface PublishResultItem {
  accountUsername: string
  status: 'published' | 'failed' | 'skipped'
  errorMessage: string | null
  permissionError?: boolean
}

// === Props & emits =================================
const props = defineProps<{
  accounts: PinterestAccount[]
  existingPins: TrackedPin[]
}>()

const emit = defineEmits<{
  published: [message: string]
  error: [message: string]
}>()

// === State =======================================
const title = ref('')
const imageUrl = ref('')
const link = ref('')
const description = ref('')
const altText = ref('')
const submitting = ref(false)
const targets = reactive<Record<string, TargetState>>({})

// === Computed ====================================
const accountsMissingBoardsWrite = computed(() =>
  props.accounts.filter(acc => acc.scope && !acc.scope.split(/[,\s]+/).includes('boards:write')),
)

const selectedTargets = computed(() =>
  props.accounts
    .map((acc) => {
      const state = targets[acc.id]
      if (!state?.selected || !state.boardId || isAccountLockedForCurrentProduct(acc)) {
        return null
      }
      const board = state.boards.find(b => b.id === state.boardId)
      return {
        accountId: acc.id,
        boardId: state.boardId,
        boardName: board?.name,
      }
    })
    .filter((t): t is { accountId: string; boardId: string; boardName: string | undefined } => Boolean(t)),
)

const hasPreviewImage = computed(() => /^https?:\/\/.+/.test(imageUrl.value.trim()))

function normalizeClientUrl(raw: string): string {
  try {
    const u = new URL(raw.trim())
    u.hostname = u.hostname.toLowerCase()
    u.hash = ''
    for (const k of Array.from(u.searchParams.keys())) {
      if (k.toLowerCase().startsWith('utm_') || k === 'fbclid' || k === 'gclid') {
        u.searchParams.delete(k)
      }
    }
    u.searchParams.sort()
    const path = u.pathname.replace(/\/+$/, '') || '/'
    const q = u.searchParams.toString()
    return `${u.protocol}//${u.host}${path}${q ? `?${q}` : ''}`
  } catch {
    return raw.trim()
  }
}

const matchingPin = computed(() => {
  const normLink = link.value.trim() ? normalizeClientUrl(link.value) : ''
  const normImg = imageUrl.value.trim() ? normalizeClientUrl(imageUrl.value) : ''
  if (!normLink && !normImg) {
    return null
  }
  return props.existingPins.find((pin) => {
    if (normLink && pin.link) {
      return normalizeClientUrl(pin.link) === normLink
    }
    if (!normLink && !pin.link && normImg) {
      return normalizeClientUrl(pin.imageUrl) === normImg
    }
    return false
  }) ?? null
})

function isAccountLockedForCurrentProduct(account: PinterestAccount): boolean {
  const match = matchingPin.value
  if (!match) {
    return false
  }
  const lockedByUserId = (match.lockedAccounts ?? []).some(
    l => l.pinterestUserId === account.pinterestUserId,
  )
  const lockedByPub = match.publications.some(
    p => p.status === 'published' && p.accountId === account.id,
  )
  return lockedByUserId || lockedByPub
}

// === Watchers ====================================
watch(
  () => props.accounts,
  (list) => {
    for (const acc of list) {
      if (!targets[acc.id]) {
        targets[acc.id] = {
          selected: false,
          boardId: '',
          loadingBoards: false,
          boardError: '',
          boards: [],
        }
      }
    }
  },
  { immediate: true },
)

// === Functions ===================================
async function ensureBoardsLoaded(accountId: string) {
  const state = targets[accountId]
  if (!state || state.boards.length > 0 || state.loadingBoards) {
    return
  }

  state.loadingBoards = true
  state.boardError = ''
  try {
    const res = await $fetch<{ items?: PinterestBoard[] }>('/api/pinterest/boards', {
      query: { account_id: accountId, page_size: '50' },
    })
    state.boards = res.items ?? []
    if (!state.boardId && state.boards[0]) {
      state.boardId = state.boards[0].id
    }
  } catch {
    state.boardError = 'Could not load boards. Reconnect account with boards:read/pins:write.'
  } finally {
    state.loadingBoards = false
  }
}

async function toggleAccount(accountId: string, checked: boolean) {
  const state = targets[accountId]
  if (!state) {
    return
  }
  state.selected = checked
  if (checked) {
    await ensureBoardsLoaded(accountId)
  }
}

async function selectAllAccounts() {
  await Promise.all(
    props.accounts
      .filter(acc => !isAccountLockedForCurrentProduct(acc))
      .map(acc => toggleAccount(acc.id, true)),
  )
}

function clearSelection() {
  for (const acc of props.accounts) {
    if (targets[acc.id]) {
      targets[acc.id]!.selected = false
    }
  }
}

function resetForm() {
  title.value = ''
  imageUrl.value = ''
  link.value = ''
  description.value = ''
  altText.value = ''
  clearSelection()
}

async function submitPin(publishNow: boolean) {
  if (publishNow && selectedTargets.value.length === 0) {
    emit('error', 'Select at least one Pinterest account and board to publish.')
    return
  }

  submitting.value = true
  try {
    const res = await $fetch<{ ok: boolean; results: PublishResultItem[] }>('/api/pins', {
      method: 'POST',
      body: {
        title: title.value,
        imageUrl: imageUrl.value,
        link: link.value,
        description: description.value,
        altText: altText.value,
        targets: publishNow ? selectedTargets.value : [],
      },
    })

    if (!publishNow) {
      resetForm()
      emit('published', 'Pin saved as draft.')
      return
    }

    const okCount = res.results.filter(r => r.status === 'published').length
    const failCount = res.results.filter(r => r.status === 'failed').length
    const permFail = res.results.find(
      r => r.status === 'failed' && (r.permissionError || /boards:write|sufficient permissions/i.test(r.errorMessage || '')),
    )
    if (permFail) {
      emit('error', permFail.errorMessage || "Missing Pinterest scope 'boards:write'. Reconnect Pinterest on Accounts.")
      return
    }
    if (okCount === 0 && failCount > 0) {
      const firstErr = res.results.find(r => r.status === 'failed')?.errorMessage
      emit('error', firstErr || 'Failed to publish pin (see tracking log below).')
      return
    }
    resetForm()
    if (failCount > 0) {
      emit('published', `Published to ${okCount} account(s); ${failCount} failed (see tracking log below).`)
    } else {
      emit('published', `Published pin to ${okCount} Pinterest account(s).`)
    }
  } catch (err: unknown) {
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    emit('error', msg || 'Could not create or publish pin.')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="card publisher-card">
    <div class="pub-head">
      <div>
        <h2>Create &amp; Publish Pin</h2>
        <p class="muted">Publish one pin to one or multiple connected Pinterest accounts at once.</p>
      </div>
    </div>

    <div v-if="accountsMissingBoardsWrite.length > 0" class="scope-warn">
      <div>
        <strong>Cảnh báo thiếu quyền <code>boards:write</code>:</strong>
        Tài khoản {{ accountsMissingBoardsWrite.map(a => `@${a.username}`).join(', ') }} cần kết nối lại Pinterest để cấp quyền đăng Pin lên Board.
      </div>
      <a href="/api/pinterest/login" class="btn btn-primary btn-sm">Reconnect Pinterest</a>
    </div>

    <form class="pub-grid" @submit.prevent="submitPin(true)">
      <div class="fields-col">
        <label class="field">
          <span>Title *</span>
          <input v-model="title" type="text" required maxlength="100" placeholder="Minimalist Workspace Setup">
        </label>

        <label class="field">
          <span>Image URL * (public https URL)</span>
          <input v-model="imageUrl" type="url" required placeholder="https://example.com/pin-image.jpg">
        </label>

        <label class="field">
          <span>Destination Link (optional — leave blank for standard Pin)</span>
          <input v-model="link" type="url" placeholder="https://kitxeno.com/... (optional)">
        </label>

        <label class="field">
          <span>Description</span>
          <textarea
            v-model="description"
            rows="3"
            maxlength="800"
            placeholder="Write a helpful description for this Pin..."
          />
        </label>

        <label class="field">
          <span>Alt Text</span>
          <input v-model="altText" type="text" maxlength="500" placeholder="Accessible image description">
        </label>
      </div>

      <div class="targets-col">
        <div v-if="hasPreviewImage" class="preview-wrap">
          <img :src="imageUrl" alt="Pin preview" class="preview-img">
        </div>

        <div class="targets-head">
          <strong>Target Pinterest Accounts ({{ selectedTargets.length }}/{{ accounts.length }})</strong>
          <div v-if="accounts.length > 0" class="target-links">
            <button type="button" class="link-btn" @click="selectAllAccounts">
              Select all
            </button>
            <button type="button" class="link-btn" @click="clearSelection">
              Clear
            </button>
          </div>
        </div>

        <div v-if="accounts.length === 0" class="empty-targets">
          Connect at least one Pinterest account above to publish pins.
        </div>

        <div v-else class="targets-list">
          <div v-for="acc in accounts" :key="acc.id" class="target-row">
            <label class="target-check">
              <input
                type="checkbox"
                :checked="targets[acc.id]?.selected && !isAccountLockedForCurrentProduct(acc)"
                :disabled="isAccountLockedForCurrentProduct(acc)"
                @change="toggleAccount(acc.id, ($event.target as HTMLInputElement).checked)"
              >
              <span>@{{ acc.username }}</span>
              <span v-if="isAccountLockedForCurrentProduct(acc)" class="badge badge-success">
                🔒 Published (Locked)
              </span>
            </label>

            <div v-if="targets[acc.id]?.selected && !isAccountLockedForCurrentProduct(acc)" class="board-picker">
              <span v-if="targets[acc.id]?.loadingBoards" class="muted">Loading boards...</span>
              <span v-else-if="targets[acc.id]?.boardError" class="err-text">
                {{ targets[acc.id]?.boardError }}
              </span>
              <select
                v-else
                v-model="targets[acc.id]!.boardId"
                class="board-select"
                required
              >
                <option value="" disabled>
                  Select board...
                </option>
                <option v-for="b in targets[acc.id]?.boards" :key="b.id" :value="b.id">
                  {{ b.name }}
                </option>
              </select>
            </div>
          </div>
        </div>

        <div class="submit-row">
          <button
            type="submit"
            class="btn btn-primary"
            :disabled="submitting || selectedTargets.length === 0"
          >
            {{ submitting ? 'Publishing...' : `Publish to ${selectedTargets.length} Account(s)` }}
          </button>
          <button
            type="button"
            class="btn btn-dark"
            :disabled="submitting || !title || !imageUrl"
            @click="submitPin(false)"
          >
            Save Draft
          </button>
        </div>
      </div>
    </form>
  </section>
</template>

<style scoped>
.publisher-card {
  padding: 24px 28px;
}

.pub-head {
  margin-bottom: 18px;
}

.pub-head h2 {
  margin: 0 0 4px;
  font-size: 1.18rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.88rem;
}

.pub-grid {
  display: grid;
  grid-template-columns: 1.1fr 0.9fr;
  gap: 24px;
}

.fields-col,
.targets-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 0.85rem;
  font-weight: 600;
}

.field input,
.field textarea,
.board-select {
  width: 100%;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}

.preview-wrap {
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  max-height: 190px;
}

.preview-img {
  width: 100%;
  height: 190px;
  object-fit: cover;
  display: block;
}

.targets-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.9rem;
}

.target-links {
  display: flex;
  gap: 10px;
}

.link-btn {
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  font-size: 0.84rem;
  color: var(--accent);
  cursor: pointer;
}

.empty-targets {
  padding: 16px;
  border-radius: 10px;
  border: 1px dashed var(--border);
  background: var(--surface-muted);
  color: var(--ink-muted);
  font-size: 0.88rem;
}

.targets-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 260px;
  overflow-y: auto;
}

.target-row {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.target-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 0.9rem;
  cursor: pointer;
}

.err-text {
  color: var(--danger);
  font-size: 0.82rem;
}

.scope-warn {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  margin-bottom: 14px;
  border-radius: 10px;
  background: var(--danger-soft);
  color: var(--danger);
  border: 1px solid var(--danger-border);
  border-left: 3px solid var(--danger);
  font-size: 0.86rem;
}

.submit-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 4px;
}

@media (max-width: 820px) {
  .pub-grid {
    grid-template-columns: 1fr;
  }
}
</style>
