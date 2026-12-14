<script setup lang="ts">
// === Component options / page meta ===============
definePageMeta({ layout: 'dashboard' })

// === Composables =================================
const { data: session } = await useWorkspaceSession()
const authed = Boolean(session.value?.authenticated)

const [{ data: feedsData, refresh: refreshFeeds }, { data: batchesData, refresh: refreshBatches }, { refresh: refreshPins }] = await Promise.all([
  useWorkspaceFeeds(authed),
  useWorkspaceCatalogBatches(authed),
  useWorkspacePins(false),
])

useSeoMeta({
  title: 'Feeds & Catalog Sync — Kitxeno',
})

// === State =======================================
const notice = ref('')
const errorMessage = ref('')

// === Computed ====================================
const accounts = computed(() => session.value?.accounts ?? [])
const feeds = computed(() => feedsData.value?.feeds ?? [])
const batches = computed(() => batchesData.value?.batches ?? [])

// === Functions ===================================
async function refreshAll() {
  await Promise.all([refreshFeeds(), refreshBatches(), refreshPins()])
}

async function handleScanned(msg: string) {
  errorMessage.value = ''
  notice.value = msg
  await refreshAll()
}

function handleError(msg: string) {
  notice.value = ''
  errorMessage.value = msg
}
</script>

<template>
  <div class="feeds-page">
    <div class="page-head">
      <h1>Feeds &amp; Pinterest Catalog Sync</h1>
      <p class="muted">
        Push products from a feed link to Pinterest Catalogs (<code>items/batch</code>) or specified Pin boards.
      </p>
    </div>

    <div v-if="notice" class="alert alert-success">{{ notice }}</div>
    <div v-if="errorMessage" class="alert alert-error">{{ errorMessage }}</div>

    <FeedManager
      :feeds="feeds"
      :batches="batches"
      :accounts="accounts"
      @refresh="refreshAll"
      @scanned="handleScanned"
      @error="handleError"
    />
  </div>
</template>

<style scoped>
.feeds-page {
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
</style>
