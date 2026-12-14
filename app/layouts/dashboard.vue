<script setup lang="ts">
// === Composables =================================
const route = useRoute()
const { data: session, refresh } = await useWorkspaceSession()

// === State =======================================
const signingOut = ref(false)

// === Computed ====================================
const navItems = [
  { to: '/dashboard', label: 'Overview', icon: 'grid', exact: true },
  { to: '/dashboard/accounts', label: 'Pinterest Accounts', icon: 'users', exact: false },
  { to: '/dashboard/pins', label: 'Pins & Lock Table', icon: 'pin', exact: false },
  { to: '/dashboard/feeds', label: 'Feeds & Catalogs', icon: 'rss', exact: false },
  { to: '/dashboard/settings', label: 'API Keys & Access', icon: 'key', exact: false },
]

const currentSectionTitle = computed(() => {
  const match = navItems.find(item => isActive(item.to, item.exact))
  return match?.label || 'Workspace'
})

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
          <div class="brand-text">
            <span class="brand-name">Kitxeno</span>
            <span class="brand-sub">Pinterest Studio</span>
          </div>
        </NuxtLink>

        <nav class="sb-nav" aria-label="Dashboard navigation">
          <NuxtLink
            v-for="item in navItems"
            :key="item.to"
            :to="item.to"
            class="sb-link"
            :class="{ active: isActive(item.to, item.exact) }"
          >
            <svg v-if="item.icon === 'grid'" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            <svg v-else-if="item.icon === 'users'" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            <svg v-else-if="item.icon === 'pin'" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-5-5L5 21" />
            </svg>
            <svg v-else-if="item.icon === 'rss'" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 11a9 9 0 0 1 9 9" />
              <path d="M4 4a16 16 0 0 1 16 16" />
              <circle cx="5" cy="19" r="1" />
            </svg>
            <svg v-else viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="7.5" cy="15.5" r="5.5" />
              <path d="m21 2-9.6 9.6" />
              <path d="m15.5 7.5 3 3L22 7l-3-3" />
            </svg>
            <span>{{ item.label }}</span>
          </NuxtLink>
        </nav>
      </div>

      <div class="sb-footer">
        <div class="user-chip">
          <div class="user-avatar" aria-hidden="true">
            {{ (session.user.name || session.user.email || 'K').slice(0, 1).toUpperCase() }}
          </div>
          <div class="user-meta">
            <strong>{{ session.user.name || 'Kitxeno Workspace' }}</strong>
            <span>{{ session.user.email || `${session.accounts.length} account(s)` }}</span>
          </div>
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
          <span class="topbar-crumb">{{ currentSectionTitle }}</span>
          <span class="badge">
            <span class="status-dot" :class="session.accounts.length > 0 ? 'dot-green' : 'dot-gray'" />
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
  grid-template-columns: 256px minmax(0, 1fr);
  background: var(--bg);
}

.dash-sidebar {
  background: var(--surface);
  border-right: 1px solid var(--border);
  padding: 20px 14px;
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
  gap: 22px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  padding: 4px 8px;
}

.brand-mark {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(135deg, #e60023 0%, #b8001b 100%);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 1rem;
  box-shadow: 0 2px 6px rgba(230, 0, 35, 0.25);
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}

.brand-name {
  font-weight: 700;
  font-size: 1.05rem;
  letter-spacing: -0.01em;
}

.brand-sub {
  font-size: 0.72rem;
  color: var(--ink-muted);
  font-weight: 500;
}

.sb-nav {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sb-link {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 9px;
  text-decoration: none;
  font-size: 0.9rem;
  font-weight: 500;
  color: var(--ink-muted);
  transition: background-color 0.14s ease, color 0.14s ease;
}

.sb-link:hover {
  background: var(--surface-subtle);
  color: var(--ink);
}

.sb-link.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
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
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 10px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
}

.user-avatar {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--dark);
  color: #ffffff;
  font-size: 0.8rem;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.user-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-size: 0.82rem;
  line-height: 1.25;
}

.user-meta strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-meta span {
  color: var(--ink-muted);
  font-size: 0.75rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sb-footer-links {
  display: flex;
  gap: 14px;
  padding: 0 8px;
  font-size: 0.78rem;
  color: var(--ink-muted);
}

.sb-footer-links a {
  text-decoration: none;
}

.sb-footer-links a:hover {
  color: var(--ink);
  text-decoration: underline;
}

.dash-content-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dash-topbar {
  height: 60px;
  padding: 0 28px;
  background: rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  position: sticky;
  top: 0;
  z-index: 20;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.topbar-crumb {
  font-weight: 600;
  font-size: 0.94rem;
  color: var(--ink);
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  display: inline-block;
}

.dot-green {
  background: #16a34a;
}

.dot-gray {
  background: #9ca3af;
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dash-main {
  padding: 28px;
  max-width: 1280px;
  width: 100%;
  margin: 0 auto;
}

@media (max-width: 960px) {
  .dash-shell {
    grid-template-columns: 1fr;
  }

  .dash-sidebar {
    position: static;
    height: auto;
    border-right: 0;
    border-bottom: 1px solid var(--border);
    padding: 12px 16px;
  }

  .sb-top {
    gap: 12px;
  }

  .sb-nav {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 4px;
  }

  .sb-footer {
    display: none;
  }

  .dash-topbar,
  .dash-main {
    padding: 16px;
  }

  .topbar-crumb {
    display: none;
  }
}
</style>
