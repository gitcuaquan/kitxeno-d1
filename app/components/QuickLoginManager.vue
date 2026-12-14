<script setup lang="ts">
// === Types =======================================
export interface QuickLoginLinkSummary {
  id: string
  label: string
  tokenPrefix: string
  singleUse: boolean
  usedCount: number
  lastUsedAt: number | null
  expiresAt: number
  createdAt: number
}

interface CreatedQuickLink extends QuickLoginLinkSummary {
  url: string
}

// === Props & emits =================================
defineProps<{
  links: QuickLoginLinkSummary[]
}>()

const emit = defineEmits<{
  refresh: []
  notify: [message: string]
  error: [message: string]
}>()

// === State =======================================
const label = ref('')
const expiresInMinutes = ref('60')
const singleUse = ref(true)
const creating = ref(false)
const revokingId = ref<string | null>(null)
const createdLink = ref<CreatedQuickLink | null>(null)
const copied = ref(false)

// === Functions ===================================
function formatExpiry(ts: number): string {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

async function copyUrl(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    emit('error', 'Could not copy login URL.')
  }
}

async function handleCreateLink() {
  creating.value = true
  try {
    const res = await $fetch<{ ok: boolean; link: CreatedQuickLink }>('/api/auth/quick-links', {
      method: 'POST',
      body: {
        label: label.value || 'Browser Quick Login',
        expiresInMinutes: Number(expiresInMinutes.value),
        singleUse: singleUse.value,
      },
    })
    createdLink.value = res.link
    label.value = ''
    copied.value = false
    emit('refresh')
    emit('notify', 'Quick login URL created. Copy and paste it into any browser to sign in.')
  } catch (err: unknown) {
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    emit('error', msg || 'Could not create quick login link.')
  } finally {
    creating.value = false
  }
}

async function handleRevokeLink(item: QuickLoginLinkSummary) {
  revokingId.value = item.id
  try {
    await $fetch(`/api/auth/quick-links/${item.id}`, { method: 'DELETE' })
    if (createdLink.value?.id === item.id) {
      createdLink.value = null
    }
    emit('refresh')
    emit('notify', `Revoked quick login link "${item.label}".`)
  } catch {
    emit('error', `Could not revoke "${item.label}".`)
  } finally {
    revokingId.value = null
  }
}
</script>

<template>
  <section class="card quick-card">
    <div class="quick-head">
      <div>
        <h2>Quick Login Links</h2>
        <p class="muted">
          Create a direct login URL—copy and paste it into another browser to sign in immediately without a password.
        </p>
      </div>
    </div>

    <div v-if="createdLink" class="url-banner">
      <div class="url-top">
        <strong>Quick Login URL Ready ({{ createdLink.label }})</strong>
        <button type="button" class="btn btn-secondary btn-sm" @click="copyUrl(createdLink.url)">
          {{ copied ? 'Copied!' : 'Copy URL' }}
        </button>
      </div>
      <code class="raw-url">{{ createdLink.url }}</code>
      <p class="muted">
        {{ createdLink.singleUse ? 'Single-use link' : 'Reusable link' }} · Expires {{ formatExpiry(createdLink.expiresAt) }}.
        Keep this URL private—anyone with it can access your workspace.
      </p>
    </div>

    <form class="create-form" @submit.prevent="handleCreateLink">
      <label class="field">
        <span>Label (optional)</span>
        <input v-model="label" type="text" maxlength="80" placeholder="e.g. Chrome Incognito / Laptop">
      </label>

      <label class="field">
        <span>Expires in</span>
        <select v-model="expiresInMinutes">
          <option value="15">
            15 minutes
          </option>
          <option value="60">
            1 hour
          </option>
          <option value="1440">
            24 hours
          </option>
          <option value="10080">
            7 days
          </option>
        </select>
      </label>

      <label class="check-field">
        <input v-model="singleUse" type="checkbox">
        <span>Single-use (recommended)</span>
      </label>

      <button type="submit" class="btn btn-primary" :disabled="creating">
        {{ creating ? 'Generating...' : 'Generate Login URL' }}
      </button>
    </form>

    <div v-if="links.length > 0" class="links-list">
      <article v-for="item in links" :key="item.id" class="link-row">
        <div>
          <strong>{{ item.label }}</strong>
          <div class="muted">
            <code>{{ item.tokenPrefix }}••••</code> ·
            {{ item.singleUse ? 'Single-use' : `Reusable (${item.usedCount} used)` }} ·
            Expires {{ formatExpiry(item.expiresAt) }}
          </div>
        </div>

        <button
          type="button"
          class="btn btn-danger btn-sm"
          :disabled="revokingId === item.id"
          @click="handleRevokeLink(item)"
        >
          {{ revokingId === item.id ? 'Revoking...' : 'Revoke' }}
        </button>
      </article>
    </div>
  </section>
</template>

<style scoped>
.quick-card {
  padding: 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.quick-head h2 {
  margin: 0 0 4px;
  font-size: 1.18rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.86rem;
}

.url-banner {
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--success-soft);
  border: 1px solid #bbf7d0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.url-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--success);
  font-size: 0.92rem;
}

.raw-url {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid #bbf7d0;
  font-size: 0.85rem;
  word-break: break-all;
}

.create-form {
  display: grid;
  grid-template-columns: 1.3fr 0.8fr auto auto;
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

.check-field {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 10px 4px;
  font-size: 0.88rem;
  cursor: pointer;
}

.links-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.link-row {
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 0.82rem;
}

@media (max-width: 900px) {
  .create-form {
    grid-template-columns: 1fr;
  }
}
</style>
