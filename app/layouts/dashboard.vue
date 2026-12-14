<script setup lang="ts">
// === Composables =================================
const route = useRoute()
const { data: session, refresh } = await useWorkspaceSession()

// === State =======================================
const signingOut = ref(false)

// === Computed ====================================
const navItems = [
  { to: '/dashboard', label: 'Overview', exact: true },
  { to: '/dashboard/accounts', label: 'Pinterest Accounts', exact: false },
  { to: '/dashboard/pins', label: 'Pins & Lock Table', exact: false },
  { to: '/dashboard/feeds', label: 'Feeds & Catalogs', exact: false },
  { to: '/dashboard/settings', label: 'API Keys & Access', exact: false },
]

// === Watchers ====================================
watchEffect(() => {
  if (session.value && !session.value.authenticated) {
    navigateTo('/login', { replace: true })
  }
})

// === Functions ===================================
function isActive(to: string, exact: boolean): boolean {
  if (exact) {
    return route.path === to
  }
  return route.path.startsWith(to)
}

async function handleLogout() {
  signingOut.value = true
  try {
    await $fetch('/api/auth/logout', { method: 'POST' })
    await refresh()
    await navigateTo('/login')
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <div v-if="session?.authenticated && session.user" class="dash-shell">
    <aside class="dash-sidebar">
      <div class="sb-top">
        <NuxtLink to="/" class="brand">
          <span class="brand-mark" aria-hidden="true">K</span>
          <span class="brand-name">Kitxeno</span>
        </NuxtLink>

        <nav class="sb-nav" aria-label="Dashboard navigation">
          <NuxtLink
            v-for="item in navItems"
            :key="item.to"
            :to="item.to"
            class="sb-link"
            :class="{ active: isActive(item.to, item.exact) }"
          >
            {{ item.label }}
          </NuxtLink>
        </nav>
      </div>

      <div class="sb-footer">
        <div class="user-chip">
          <strong>{{ session.user.name || 'Kitxeno Workspace' }}</strong>
          <span>{{ session.user.email || `${session.accounts.length} account(s)` }}</span>
        </div>
        <div class="sb-footer-links">
          <NuxtLink to="/">Home</NuxtLink>
          <NuxtLink to="/privacy">Privacy</NuxtLink>
        </div>
      </div>
    </aside>

    <div class="dash-content-wrap">
      <header class="dash-topbar">
        <div class="topbar-left">
          <span class="badge badge-accent">
            {{ session.accounts.length }} Pinterest account(s)
          </span>
        </div>

        <div class="topbar-actions">
          <a href="/api/pinterest/login" class="btn btn-primary btn-sm">
            + Connect Pinterest
          </a>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="signingOut"
            @click="handleLogout"
          >
            {{ signingOut ? 'Signing out...' : 'Sign out' }}
          </button>
        </div>
      </header>

      <main class="dash-main">
        <slot />
      </main>
    </div>
  </div>
</template>

<style scoped>
.dash-shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr);
  background: var(--bg);
}

.dash-sidebar {
  background: var(--surface);
  border-right: 1px solid var(--border);
  padding: 20px 16px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: sticky;
  top: 0;
  height: 100vh;
}

.sb-top {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  font-weight: 700;
  font-size: 1.1rem;
  padding: 0 8px;
}

.brand-mark {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: var(--accent);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
}

.sb-nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sb-link {
  display: flex;
  align-items: center;
  padding: 10px 12px;
  border-radius: 10px;
  text-decoration: none;
  font-size: 0.93rem;
  font-weight: 600;
  color: var(--ink-muted);
}

.sb-link:hover {
  background: var(--surface-muted);
  color: var(--ink);
}

.sb-link.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.sb-footer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}

.user-chip {
  display: flex;
  flex-direction: column;
  font-size: 0.84rem;
  padding: 0 6px;
}

.user-chip span {
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

.sb-footer-links {
  display: flex;
  gap: 12px;
  padding: 0 6px;
  font-size: 0.82rem;
  color: var(--ink-muted);
}

.sb-footer-links a {
  text-decoration: none;
}

.sb-footer-links a:hover {
  text-decoration: underline;
}

.dash-content-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dash-topbar {
  height: 64px;
  padding: 0 28px;
  background: rgba(250, 248, 245, 0.92);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  position: sticky;
  top: 0;
  z-index: 15;
}

.topbar-actions {
  display: flex;
  gap: 8px;
}

.btn-sm {
  padding: 8px 14px;
  font-size: 0.86rem;
}

.dash-main {
  padding: 28px;
  max-width: 1120px;
  width: 100%;
}

@media (max-width: 900px) {
  .dash-shell {
    grid-template-columns: 1fr;
  }

  .dash-sidebar {
    position: static;
    height: auto;
    border-right: 0;
    border-bottom: 1px solid var(--border);
    padding: 14px 16px;
  }

  .sb-top {
    gap: 12px;
  }

  .sb-nav {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .sb-footer {
    display: none;
  }

  .dash-topbar,
  .dash-main {
    padding: 16px;
  }
}
</style>
