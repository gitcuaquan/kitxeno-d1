<script setup lang="ts">
// === Types =======================================
export interface ApiKeySummary {
  id: string
  name: string
  keyPrefix: string
  scopes: string[]
  lastUsedAt: number | null
  expiresAt: number | null
  createdAt: number
}

interface CreatedApiKey extends ApiKeySummary {
  rawKey: string
}

// === Props & emits =================================
defineProps<{
  keys: ApiKeySummary[]
}>()

const emit = defineEmits<{
  refresh: []
  notify: [message: string]
  error: [message: string]
}>()

// === Composables =================================
const config = useRuntimeConfig()

// === State =======================================
const keyName = ref('')
const expiresInDays = ref<string>('never')
const selectedScopes = ref<string[]>(['accounts:read', 'pins:read', 'pins:write'])
const creating = ref(false)
const revokingId = ref<string | null>(null)
const createdKey = ref<CreatedApiKey | null>(null)
const copied = ref(false)

// === Computed ====================================
const baseApiUrl = computed(() => (config.public.appUrl || 'https://kitxeno.com').replace(/\/+$/, ''))

const curlExample = computed(() => {
  const token = createdKey.value?.rawKey || 'kx_live_YOUR_API_KEY'
  return `curl -X POST "${baseApiUrl.value}/api/v1/pins" \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "My Pin Title",
    "imageUrl": "https://example.com/image.jpg",
    "link": "https://example.com",
    "targets": [
      { "accountId": "ACCOUNT_ID", "boardId": "BOARD_ID" }
    ]
  }'`
})

// === Functions ===================================
function formatDate(ts: number | null, fallback = 'Never'): string {
  if (!ts) {
    return fallback
  }
  return new Date(ts).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    emit('error', 'Could not copy to clipboard.')
  }
}

async function handleCreateKey() {
  if (selectedScopes.value.length === 0) {
    emit('error', 'Select at least one API scope.')
    return
  }

  creating.value = true
  try {
    const res = await $fetch<{ ok: boolean; key: CreatedApiKey }>('/api/keys', {
      method: 'POST',
      body: {
        name: keyName.value,
        scopes: selectedScopes.value,
        expiresInDays: expiresInDays.value === 'never' ? null : Number(expiresInDays.value),
      },
    })
    createdKey.value = res.key
    keyName.value = ''
    copied.value = false
    emit('refresh')
    emit('notify', `Created API key "${res.key.name}". Copy it now—it will not be shown again.`)
  } catch (err: unknown) {
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    emit('error', msg || 'Could not create API key.')
  } finally {
    creating.value = false
  }
}

async function handleRevokeKey(keyItem: ApiKeySummary) {
  revokingId.value = keyItem.id
  try {
    await $fetch(`/api/keys/${keyItem.id}`, { method: 'DELETE' })
    if (createdKey.value?.id === keyItem.id) {
      createdKey.value = null
    }
    emit('refresh')
    emit('notify', `Revoked API key "${keyItem.name}".`)
  } catch {
    emit('error', `Could not revoke "${keyItem.name}".`)
  } finally {
    revokingId.value = null
  }
}
</script>

<template>
  <section class="card keys-card">
    <div class="keys-head">
      <div>
        <h2>Third-Party API Keys</h2>
        <p class="muted">
          Generate bearer keys so external apps (n8n, Zapier, scripts) can publish pins via
          <code>/api/v1/*</code>.
        </p>
      </div>
    </div>

    <div v-if="createdKey" class="secret-banner">
      <div class="secret-top">
        <strong>New API Key Created ({{ createdKey.name }}) — Copy it now</strong>
        <button type="button" class="btn btn-secondary btn-sm" @click="copyText(createdKey.rawKey)">
          {{ copied ? 'Copied!' : 'Copy Key' }}
        </button>
      </div>
      <code class="raw-key">{{ createdKey.rawKey }}</code>
      <p class="muted">
        For security, this secret key is only displayed once. Use <code>Authorization: Bearer ...</code> or
        <code>X-API-Key</code>.
      </p>
    </div>

    <form class="create-form" @submit.prevent="handleCreateKey">
      <label class="field">
        <span>Key Name</span>
        <input v-model="keyName" type="text" required maxlength="80" placeholder="e.g. n8n Automation">
      </label>

      <label class="field">
        <span>Expiration</span>
        <select v-model="expiresInDays">
          <option value="never">
            Never expires
          </option>
          <option value="30">
            30 days
          </option>
          <option value="90">
            90 days
          </option>
          <option value="365">
            1 year
          </option>
        </select>
      </label>

      <div class="scopes-group">
        <span class="field-label">Scopes</span>
        <div class="scope-checks">
          <label><input v-model="selectedScopes" type="checkbox" value="accounts:read"> accounts:read</label>
          <label><input v-model="selectedScopes" type="checkbox" value="pins:read"> pins:read</label>
          <label><input v-model="selectedScopes" type="checkbox" value="pins:write"> pins:write</label>
        </div>
      </div>

      <button type="submit" class="btn btn-primary create-btn" :disabled="creating">
        {{ creating ? 'Creating...' : 'Create API Key' }}
      </button>
    </form>

    <div v-if="keys.length === 0" class="empty-box">
      No API keys created yet.
    </div>

    <div v-else class="keys-list">
      <article v-for="item in keys" :key="item.id" class="key-row">
        <div>
          <strong>{{ item.name }}</strong>
          <div class="key-meta">
            <code>{{ item.keyPrefix }}••••••••</code>
            <span class="muted">
              Last used: {{ formatDate(item.lastUsedAt) }} · Expires: {{ formatDate(item.expiresAt) }}
            </span>
          </div>
          <div class="scope-pills">
            <code v-for="s in item.scopes" :key="s" class="scope-pill">{{ s }}</code>
          </div>
        </div>

        <button
          type="button"
          class="btn btn-danger btn-sm"
          :disabled="revokingId === item.id"
          @click="handleRevokeKey(item)"
        >
          {{ revokingId === item.id ? 'Revoking...' : 'Revoke' }}
        </button>
      </article>
    </div>

    <details class="api-docs">
      <summary>API Reference &amp; cURL Example (<code>/api/v1</code>)</summary>
      <div class="docs-body">
        <ul class="endpoints-list">
          <li><code>GET /api/v1/accounts</code> — List linked Pinterest accounts &amp; IDs</li>
          <li><code>GET /api/v1/accounts/:id/boards</code> — List boards for a Pinterest account</li>
          <li><code>GET /api/v1/pins</code> — List pins &amp; multi-account publication status</li>
          <li><code>POST /api/v1/pins</code> — Create and publish 1 pin to multiple accounts</li>
          <li><code>POST /api/v1/pins/:id/publish</code> — Publish an existing pin to more accounts</li>
          <li><code>POST /api/v1/feeds/publish</code> — Publish products from a feed URL to specified accounts</li>
          <li><code>POST /api/v1/catalogs/items-batch</code> — Push product items batch to Pinterest Catalog</li>
        </ul>
        <pre class="code-block"><code>{{ curlExample }}</code></pre>
      </div>
    </details>
  </section>
</template>

<style scoped>
.keys-card {
  padding: 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.keys-head h2 {
  margin: 0 0 4px;
  font-size: 1.18rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.86rem;
}

.secret-banner {
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--success-soft);
  border: 1px solid #bbf7d0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.secret-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--success);
  font-size: 0.92rem;
}

.raw-key {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid #bbf7d0;
  font-size: 0.88rem;
  word-break: break-all;
}

.create-form {
  display: grid;
  grid-template-columns: 1.2fr 0.8fr 1.2fr auto;
  gap: 12px;
  align-items: end;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 0.84rem;
  font-weight: 600;
}

.field input,
.field select {
  width: 100%;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}

.scopes-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 0.84rem;
  font-weight: 600;
}

.scope-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 8px 0;
  font-size: 0.86rem;
}

.scope-checks label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.empty-box {
  padding: 18px;
  border-radius: 12px;
  border: 1px dashed var(--border);
  background: var(--surface-muted);
  color: var(--ink-muted);
  font-size: 0.9rem;
}

.keys-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.key-row {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.key-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin: 4px 0 6px;
  font-size: 0.86rem;
}

.scope-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.scope-pill {
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 0.78rem;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 0.82rem;
}

.api-docs {
  border-top: 1px solid var(--border);
  padding-top: 14px;
  font-size: 0.9rem;
}

.api-docs summary {
  cursor: pointer;
  font-weight: 600;
}

.docs-body {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.endpoints-list {
  margin: 0;
  padding-left: 18px;
  color: var(--ink-muted);
  font-size: 0.86rem;
}

.endpoints-list li + li {
  margin-top: 4px;
}

.code-block {
  margin: 0;
  padding: 14px;
  border-radius: 10px;
  background: #181615;
  color: #faf8f5;
  font-size: 0.82rem;
  overflow-x: auto;
}

@media (max-width: 900px) {
  .create-form {
    grid-template-columns: 1fr;
  }
}
</style>
