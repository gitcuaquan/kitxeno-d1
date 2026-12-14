<script setup lang="ts">
// === Component options / page meta ===============
definePageMeta({ layout: 'dashboard' })

// === Composables =================================
const { data: session } = await useWorkspaceSession()
const { data: pinsData, refresh: refreshPins } = await useWorkspacePins(
  Boolean(session.value?.authenticated),
)

useSeoMeta({
  title: 'Pins & Lock Table — Kitxeno',
})

// === State =======================================
const notice = ref('')
const errorMessage = ref('')

// === Computed ====================================
const accounts = computed(() => session.value?.accounts ?? [])
const trackedPins = computed(() => pinsData.value?.pins ?? [])

// === Functions ===================================
async function handlePublished(msg: string) {
  errorMessage.value = ''
  notice.value = msg
  await refreshPins()
}

function handleNotify(msg: string) {
  errorMessage.value = ''
  notice.value = msg
}

async function handleError(msg: string) {
  notice.value = ''
  errorMessage.value = msg
  await refreshPins()
}
</script>

<template>
  <div class="pins-page">
    <div class="page-head">
      <h1>Pins &amp; Published Product Lock Table</h1>
      <p class="muted">Publish a single pin to multiple accounts and prevent duplicate product posting.</p>
    </div>

    <div v-if="notice" class="alert alert-success">{{ notice }}</div>
    <div v-if="errorMessage" class="alert alert-error">{{ errorMessage }}</div>

    <PinPublisher
      :accounts="accounts"
      :existing-pins="trackedPins"
      @published="handlePublished"
      @error="handleError"
    />

    <PinTrackerList
      :pins="trackedPins"
      :accounts="accounts"
      @refresh="refreshPins"
      @notify="handleNotify"
      @error="handleError"
    />
  </div>
</template>

<style scoped>
.pins-page {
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
