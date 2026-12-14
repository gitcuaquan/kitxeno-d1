<script setup lang="ts">
// === Composables =================================
const route = useRoute()
const config = useRuntimeConfig()
const { data: session } = await useFetch('/api/auth/session', {
  key: 'auth-session',
})
</script>

<template>
  <div class="shell">
    <header class="site-header">
      <div class="container header-inner">
        <NuxtLink to="/" class="brand">
          <span class="brand-mark" aria-hidden="true">K</span>
          <span class="brand-name">{{ config.public.appName }}</span>
        </NuxtLink>

        <nav class="nav" aria-label="Main navigation">
          <NuxtLink to="/" class="nav-link" :class="{ active: route.path === '/' }">
            Home
          </NuxtLink>
          <NuxtLink
            v-if="session?.authenticated"
            to="/dashboard"
            class="nav-link"
            :class="{ active: route.path === '/dashboard' }"
          >
            Workspace
          </NuxtLink>
          <NuxtLink to="/privacy" class="nav-link" :class="{ active: route.path === '/privacy' }">
            Privacy Policy
          </NuxtLink>
          <NuxtLink
            :to="session?.authenticated ? '/dashboard' : '/login'"
            class="nav-cta"
          >
            <template v-if="session?.authenticated && session.user">
              {{ session.user.email || session.user.name || 'Workspace' }}
              ({{ session.accounts?.length ?? 0 }})
            </template>
            <template v-else>
              Sign in
            </template>
          </NuxtLink>
        </nav>
      </div>
    </header>

    <main class="site-main">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="container footer-inner">
        <div>
          <p class="footer-brand">
            <strong>{{ config.public.appName }}</strong> · {{ config.public.appUrl }}
          </p>
          <p class="footer-note">
            Independent Pinterest integration workspace. Not affiliated with, endorsed by, or sponsored by Pinterest, Inc.
          </p>
        </div>

        <div class="footer-links">
          <NuxtLink to="/">Home</NuxtLink>
          <NuxtLink to="/login">Pinterest Login</NuxtLink>
          <NuxtLink to="/privacy">Privacy Policy</NuxtLink>
          <a :href="`mailto:${config.public.contactEmail}`">{{ config.public.contactEmail }}</a>
        </div>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.site-header {
  position: sticky;
  top: 0;
  z-index: 20;
  background: rgba(250, 248, 245, 0.92);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--border);
}

.header-inner {
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  font-weight: 700;
  font-size: 1.08rem;
  letter-spacing: -0.02em;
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

.nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nav-link {
  padding: 7px 12px;
  border-radius: 999px;
  text-decoration: none;
  font-size: 0.92rem;
  font-weight: 500;
  color: var(--ink-muted);
}

.nav-link:hover,
.nav-link.active {
  color: var(--ink);
  background: var(--surface-muted);
}

.nav-cta {
  padding: 8px 14px;
  border-radius: 999px;
  text-decoration: none;
  font-size: 0.9rem;
  font-weight: 600;
  background: var(--ink);
  color: #ffffff;
}

.nav-cta:hover {
  opacity: 0.9;
}

.site-main {
  flex: 1;
  padding: 40px 0 64px;
}

.site-footer {
  border-top: 1px solid var(--border);
  background: var(--surface);
  padding: 28px 0;
}

.footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.footer-brand {
  margin: 0 0 4px;
  font-size: 0.92rem;
}

.footer-note {
  margin: 0;
  font-size: 0.84rem;
  color: var(--ink-muted);
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 0.88rem;
  color: var(--ink-muted);
}

.footer-links a {
  text-decoration: none;
}

.footer-links a:hover {
  color: var(--ink);
  text-decoration: underline;
}
</style>
