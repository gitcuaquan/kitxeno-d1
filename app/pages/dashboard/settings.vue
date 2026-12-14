<script setup lang="ts">
// === Component options / page meta ===============
definePageMeta({ layout: 'dashboard' })

// === Composables =================================
const { data: session, refresh: refreshSession } = await useWorkspaceSession()
const authed = Boolean(session.value?.authenticated)

const [{ data: keysData, refresh: refreshKeys }, { data: quickLinksData, refresh: refreshQuickLinks }] = await Promise.all([
  useWorkspaceKeys(authed),
  useWorkspaceQuickLinks(authed),
])

useSeoMeta({
  title: 'API Keys & Access — Kitxeno',
})

// === State =======================================
const notice = ref('')
const errorMessage = ref('')
const confirmDelete = ref(false)
const deleting = ref(false)

// === Computed ====================================
const apiKeys = computed(() => keysData.value?.keys ?? [])
const quickLinks = computed(() => quickLinksData.value?.links ?? [])

// === Functions ===================================
function handleNotify(msg: string) {
  errorMessage.value = ''
  notice.value = msg
}

function handleError(msg: string) {
  notice.value = ''
  errorMessage.value = msg
}

async function handleDeleteAccount() {
  deleting.value = true
  errorMessage.value = ''
  try {
    await $fetch('/api/auth/delete-account', { method: 'POST' })
    await refreshSession()
    await navigateTo('/login')
  } catch {
    errorMessage.value = 'Failed to delete your account.'
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="settings-page">
    <div class="page-head">
      <h1>API Keys &amp; Quick Access</h1>
      <p class="muted">Create bearer keys for third-party integrations and one-click browser login URLs.</p>
    </div>

    <div v-if="notice" class="alert alert-success">{{ notice }}</div>
    <div v-if="errorMessage" class="alert alert-error">{{ errorMessage }}</div>

    <ApiKeyManager
      :keys="apiKeys"
      @refresh="refreshKeys"
      @notify="handleNotify"
      @error="handleError"
    />

    <QuickLoginManager
      :links="quickLinks"
      @refresh="refreshQuickLinks"
      @notify="handleNotify"
      @error="handleError"
    />

    <section class="card danger-card">
      <div>
        <h2>Data &amp; Privacy Control</h2>
        <p class="muted">
          Permanently remove your Kitxeno account, connected Pinterest tokens, feeds, API keys, and sessions from D1.
        </p>
      </div>

      <div v-if="!confirmDelete">
        <button type="button" class="btn btn-danger" @click="confirmDelete = true">
          Delete Account &amp; Data
        </button>
      </div>
      <div v-else class="confirm-row">
        <button type="button" class="btn btn-danger" :disabled="deleting" @click="handleDeleteAccount">
          {{ deleting ? 'Deleting...' : 'Confirm Permanent Deletion' }}
        </button>
        <button type="button" class="btn btn-secondary" :disabled="deleting" @click="confirmDelete = false">
          Cancel
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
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

.danger-card {
  padding: 22px 26px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.danger-card h2 {
  margin: 0 0 4px;
  font-size: 1.08rem;
}

.confirm-row {
  display: flex;
  gap: 8px;
}
</style>
