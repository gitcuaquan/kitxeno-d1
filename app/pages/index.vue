<script setup lang="ts">
// === Composables =================================
const config = useRuntimeConfig()
const { data: session } = await useFetch('/api/auth/session', {
  key: 'auth-session',
})

useSeoMeta({
  title: 'Kitxeno — Pinterest Workspace & OAuth Portal',
  description:
    'Connect your Pinterest account securely via official OAuth 2.0 v5 to organize boards and pins with full data transparency.',
})

// === Data ========================================
const scopes = [
  {
    name: 'user_accounts:read',
    purpose: 'Verify your identity and display your connected Pinterest username and profile.',
  },
  {
    name: 'boards:read / boards:write',
    purpose: 'List and publish pins onto the boards you choose inside your Kitxeno workspace.',
  },
  {
    name: 'pins:read',
    purpose: 'Display pin metadata and previews belonging to your authorized boards.',
  },
  {
    name: 'pins:write',
    purpose: 'Publish pins you create in Kitxeno to the boards and accounts you select.',
  },
  {
    name: 'catalogs:read / catalogs:write',
    purpose: 'Sync product catalog items from your authorized feeds to Pinterest Catalogs.',
  },
]

const safeguards = [
  {
    title: 'Official OAuth 2.0 v5',
    body: 'Authentication happens directly on pinterest.com. Kitxeno never asks for or stores your Pinterest password.',
  },
  {
    title: 'Minimal Scope Principle',
    body: 'We only request read scopes strictly required for workspace features—no Ads or unrelated permissions.',
  },
  {
    title: 'Encrypted Server Sessions',
    body: 'OAuth tokens stay server-side in Cloudflare D1; browsers only receive an HttpOnly session cookie.',
  },
  {
    title: 'Instant Revocation & Deletion',
    body: 'Delete your Kitxeno account and purge all stored OAuth tokens from D1 in one click at any time.',
  },
]
</script>

<template>
  <div class="container home">
    <section class="hero card">
      <div class="hero-meta">
        <span class="badge badge-accent">Pinterest API v5 · OAuth 2.0</span>
        <span v-if="session?.authenticated && session.user" class="badge badge-success">
          Connected · {{ session.accounts?.length ?? 0 }} Pinterest account(s)
        </span>
      </div>

      <h1>Organize multiple Pinterest accounts &amp; boards with full privacy control.</h1>
      <p class="hero-copy">
        <strong>{{ config.public.appName }}</strong> is a focused creator workspace hosted at
        <a :href="config.public.appUrl">{{ config.public.appUrl }}</a>. Connect one or multiple Pinterest
        accounts under a single Kitxeno workspace via official OAuth 2.0 to inspect profiles, boards,
        and pins—backed by transparent data handling and one-click token deletion.
      </p>

      <div class="hero-actions">
        <NuxtLink :to="session?.authenticated ? '/dashboard' : '/login'" class="btn btn-primary">
          <template v-if="session?.authenticated">
            Open Workspace
          </template>
          <template v-else>
            Sign in with Pinterest
          </template>
        </NuxtLink>
        <NuxtLink to="/privacy" class="btn btn-secondary">
          Read Privacy Policy
        </NuxtLink>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>How Kitxeno uses Pinterest permissions</h2>
        <p>
          In accordance with Pinterest Developer Guidelines, Kitxeno requests only the minimum scopes
          needed for core functionality.
        </p>
      </div>

      <div class="grid-3">
        <article v-for="scope in scopes" :key="scope.name" class="card feature-card">
          <code class="scope-tag">{{ scope.name }}</code>
          <p>{{ scope.purpose }}</p>
        </article>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>Security &amp; Data Protection</h2>
        <p>
          Built on Cloudflare Workers and D1 with strict isolation between OAuth credentials and browser code.
        </p>
      </div>

      <div class="grid-2">
        <article v-for="item in safeguards" :key="item.title" class="card feature-card">
          <h3>{{ item.title }}</h3>
          <p>{{ item.body }}</p>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  gap: 40px;
}

.hero {
  padding: 40px;
  box-shadow: var(--shadow-md);
}

.hero-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
}

.hero h1 {
  margin: 0 0 14px;
  font-size: clamp(1.75rem, 3.2vw, 2.5rem);
  line-height: 1.18;
  letter-spacing: -0.03em;
  max-width: 760px;
}

.hero-copy {
  margin: 0 0 26px;
  font-size: 1.04rem;
  color: var(--ink-muted);
  max-width: 700px;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.section-head {
  margin-bottom: 18px;
}

.section-head h2 {
  margin: 0 0 6px;
  font-size: 1.35rem;
  letter-spacing: -0.02em;
}

.section-head p {
  margin: 0;
  color: var(--ink-muted);
}

.grid-3 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px;
}

.grid-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 16px;
}

.feature-card {
  padding: 22px;
}

.feature-card h3 {
  margin: 0 0 8px;
  font-size: 1.04rem;
}

.feature-card p {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.94rem;
}

.scope-tag {
  display: inline-block;
  margin-bottom: 10px;
  padding: 4px 10px;
  border-radius: 8px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--ink);
}

@media (max-width: 640px) {
  .hero {
    padding: 26px 20px;
  }
}
</style>
