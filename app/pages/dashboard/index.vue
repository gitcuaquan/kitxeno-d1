<script setup lang="ts">
// === Component options / page meta ===============
definePageMeta({ layout: 'dashboard' })

// === Composables =================================
const route = useRoute()
const { data: session } = await useWorkspaceSession()
const authed = Boolean(session.value?.authenticated)

const [{ data: pinsData }, { data: feedsData }, { data: keysData }, { data: batchesData }] = await Promise.all([
  useWorkspacePins(authed),
  useWorkspaceFeeds(authed),
  useWorkspaceKeys(authed),
  useWorkspaceCatalogBatches(authed),
])

useSeoMeta({
  title: 'Dashboard Overview — Kitxeno',
})

// === Computed ====================================
const accounts = computed(() => session.value?.accounts ?? [])
const pins = computed(() => pinsData.value?.pins ?? [])
const feeds = computed(() => feedsData.value?.feeds ?? [])
const keys = computed(() => keysData.value?.keys ?? [])
const batches = computed(() => batchesData.value?.batches ?? [])

const lockedCount = computed(() =>
  pins.value.filter(p => (p.lockedAccounts?.length ?? 0) > 0).length,
)

const connectedUser = computed(() =>
  typeof route.query.connected === 'string' ? route.query.connected : '',
)
</script>

<template>
  <div class="overview">
    <div class="page-head">
      <h1>Workspace Overview</h1>
      <p class="muted">Quick summary of your Pinterest accounts, published products, feeds, and API access.</p>
    </div>

    <div v-if="connectedUser" class="alert-success">
      Connected Pinterest account <strong>@{{ connectedUser }}</strong>.
    </div>

    <div class="stats-grid">
      <NuxtLink to="/dashboard/accounts" class="card stat-card">
        <span class="stat-label">Pinterest Accounts</span>
        <strong class="stat-value">{{ accounts.length }}</strong>
        <span class="stat-hint">Manage connections →</span>
      </NuxtLink>

      <NuxtLink to="/dashboard/pins" class="card stat-card">
        <span class="stat-label">Published &amp; Locked Products</span>
        <strong class="stat-value">{{ lockedCount }}</strong>
        <span class="stat-hint">View lock table →</span>
      </NuxtLink>

      <NuxtLink to="/dashboard/feeds" class="card stat-card">
        <span class="stat-label">Feeds &amp; Catalog Batches</span>
        <strong class="stat-value">{{ feeds.length }} / {{ batches.length }}</strong>
        <span class="stat-hint">Sync feed &amp; catalog →</span>
      </NuxtLink>

      <NuxtLink to="/dashboard/settings" class="card stat-card">
        <span class="stat-label">Third-Party API Keys</span>
        <strong class="stat-value">{{ keys.length }}</strong>
        <span class="stat-hint">Manage keys &amp; quick links →</span>
      </NuxtLink>
    </div>

    <div class="grid-2">
      <section class="card panel">
        <h2>Quick Actions</h2>
        <div class="action-list">
          <NuxtLink to="/dashboard/feeds" class="btn btn-primary">
            Push Feed to Catalog / Pin
          </NuxtLink>
          <NuxtLink to="/dashboard/pins" class="btn btn-dark">
            Create &amp; Publish Pin
          </NuxtLink>
          <a href="/api/pinterest/login" class="btn btn-secondary">
            + Connect Another Pinterest Account
          </a>
        </div>
      </section>

      <section class="card panel">
        <h2>Recent Products ({{ pins.slice(0, 4).length }})</h2>
        <p v-if="pins.length === 0" class="muted">
          No pins or products published yet.
        </p>
        <ul v-else class="recent-list">
          <li v-for="pin in pins.slice(0, 4)" :key="pin.id">
            <strong>{{ pin.title }}</strong>
            <span class="badge" :class="(pin.lockedAccounts?.length ?? 0) > 0 ? 'badge-success' : ''">
              {{ (pin.lockedAccounts?.length ?? 0) > 0 ? `🔒 ${pin.lockedAccounts?.length} account(s)` : 'Draft' }}
            </span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.overview {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.page-head h1 {
  margin: 0 0 4px;
  font-size: 1.55rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.9rem;
}

.alert-success {
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--success-soft);
  color: var(--success);
  border: 1px solid #bbf7d0;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 14px;
}

.stat-card {
  padding: 20px;
  text-decoration: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.stat-card:hover {
  border-color: var(--border-strong);
  box-shadow: var(--shadow-md);
  transform: translateY(-1px);
}

.stat-label {
  font-size: 0.82rem;
  color: var(--ink-muted);
  font-weight: 600;
}

.stat-value {
  font-size: 1.85rem;
  line-height: 1.1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.stat-hint {
  font-size: 0.82rem;
  color: var(--accent);
  font-weight: 600;
}

.grid-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 16px;
}

.panel {
  padding: 22px;
}

.panel h2 {
  margin: 0 0 14px;
  font-size: 1.1rem;
}

.action-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.recent-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.recent-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 0.9rem;
}
</style>
