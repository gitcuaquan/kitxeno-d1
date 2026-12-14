<script setup lang="ts">
// === Types =======================================
interface SessionResponse {
  authenticated: boolean
}

// === Composables =================================
const route = useRoute()
const { data: session, refresh } = await useFetch<SessionResponse>('/api/auth/session', {
  key: 'auth-session',
})

useSeoMeta({
  title: 'Sign in — Kitxeno',
  description: 'Sign in to Kitxeno with your email or continue with Pinterest.',
})

// === State =======================================
const authMode = ref<'login' | 'register'>('login')
const email = ref('')
const password = ref('')
const displayName = ref('')
const isSubmitting = ref(false)
const formError = ref('')

// === Computed ====================================
const oauthErrorMessage = computed(() => {
  const code = typeof route.query.error === 'string' ? route.query.error : ''
  const messages: Record<string, string> = {
    access_denied: 'Pinterest authorization was canceled.',
    invalid_state: 'Security check failed. Please try signing in again.',
    missing_app_id: 'Pinterest App ID is not configured.',
    missing_credentials: 'Pinterest App credentials are not configured.',
    token_exchange_failed: 'Could not complete Pinterest sign-in.',
    profile_fetch_failed: 'Could not load your Pinterest profile.',
    profile_incomplete: 'Pinterest did not return profile details.',
  }
  if (!code) {
    return ''
  }
  return messages[code] || `Sign-in failed (${code}).`
})

const displayError = computed(() => formError.value || oauthErrorMessage.value)

// === Watchers ====================================
watchEffect(() => {
  if (session.value?.authenticated) {
    navigateTo('/dashboard', { replace: true })
  }
})

// === Functions ===================================
function switchMode(mode: 'login' | 'register') {
  authMode.value = mode
  formError.value = ''
}

async function handleEmailAuth() {
  isSubmitting.value = true
  formError.value = ''
  try {
    const endpoint = authMode.value === 'register' ? '/api/auth/register' : '/api/auth/login'
    await $fetch(endpoint, {
      method: 'POST',
      body: {
        email: email.value,
        password: password.value,
        name: authMode.value === 'register' ? displayName.value : undefined,
      },
    })
    password.value = ''
    await refresh()
    await navigateTo('/dashboard')
  } catch (err: unknown) {
    const message = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    formError.value = message || 'Invalid email or password.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="container auth-page">
    <div class="card auth-card">
      <div class="auth-header">
        <div class="logo-badge" aria-hidden="true">K</div>
        <h1>{{ authMode === 'login' ? 'Sign in to Kitxeno' : 'Create your account' }}</h1>
        <p>Manage all your Pinterest accounts in one workspace.</p>
      </div>

      <div v-if="displayError" class="error-banner" role="alert">
        {{ displayError }}
      </div>

      <a href="/api/pinterest/login" class="btn btn-primary full-width">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
          <path d="M12 2C6.48 2 2 6.48 2 12c0 4.24 2.65 7.86 6.39 9.29-.09-.78-.17-1.98.04-2.83.18-.77 1.18-5.01 1.18-5.01s-.3-.6-.3-1.49c0-1.4.81-2.44 1.82-2.44.86 0 1.27.64 1.27 1.41 0 .86-.55 2.15-.83 3.34-.24 1 .5 1.81 1.48 1.81 1.78 0 3.15-1.88 3.15-4.59 0-2.4-1.72-4.08-4.18-4.08-2.85 0-4.52 2.14-4.52 4.35 0 .86.33 1.78.75 2.28.08.1.09.19.07.29-.08.31-.25 1-.28 1.14-.04.19-.15.23-.34.14-1.26-.59-2.05-2.43-2.05-3.91 0-3.18 2.31-6.11 6.67-6.11 3.5 0 6.22 2.5 6.22 5.83 0 3.48-2.19 6.28-5.24 6.28-1.02 0-1.98-.53-2.31-1.16l-.63 2.4c-.23.88-.84 1.98-1.25 2.65.94.29 1.94.45 2.98.45 5.52 0 10-4.48 10-10S17.52 2 12 2z" />
        </svg>
        Continue with Pinterest
      </a>

      <div class="divider"><span>or</span></div>

      <div class="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="tab"
          :class="{ active: authMode === 'login' }"
          :aria-selected="authMode === 'login'"
          @click="switchMode('login')"
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          class="tab"
          :class="{ active: authMode === 'register' }"
          :aria-selected="authMode === 'register'"
          @click="switchMode('register')"
        >
          Sign up
        </button>
      </div>

      <form class="form" @submit.prevent="handleEmailAuth">
        <label v-if="authMode === 'register'" class="field">
          <span>Name</span>
          <input v-model="displayName" type="text" placeholder="Your name or studio" autocomplete="name">
        </label>

        <label class="field">
          <span>Email</span>
          <input v-model="email" type="email" required placeholder="you@example.com" autocomplete="email">
        </label>

        <label class="field">
          <span>Password</span>
          <input
            v-model="password"
            type="password"
            required
            minlength="8"
            placeholder="••••••••"
            :autocomplete="authMode === 'register' ? 'new-password' : 'current-password'"
          >
        </label>

        <button type="submit" class="btn btn-dark full-width" :disabled="isSubmitting">
          <template v-if="isSubmitting">
            Please wait...
          </template>
          <template v-else>
            {{ authMode === 'login' ? 'Sign in' : 'Create account' }}
          </template>
        </button>
      </form>

      <p class="legal">
        By continuing, you agree to Kitxeno's <NuxtLink to="/privacy">Privacy Policy</NuxtLink>.
      </p>
    </div>
  </div>
</template>

<style scoped>
.auth-page {
  min-height: calc(100vh - 200px);
  display: flex;
  align-items: center;
  justify-content: center;
}

.auth-card {
  width: 100%;
  max-width: 420px;
  padding: 32px;
  box-shadow: var(--shadow-md);
}

.auth-header {
  text-align: center;
  margin-bottom: 22px;
}

.logo-badge {
  width: 42px;
  height: 42px;
  margin: 0 auto 12px;
  border-radius: 12px;
  background: var(--accent);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 1.15rem;
}

.auth-header h1 {
  margin: 0 0 6px;
  font-size: 1.45rem;
  letter-spacing: -0.02em;
}

.auth-header p {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.92rem;
}

.error-banner {
  padding: 10px 12px;
  margin-bottom: 16px;
  border-radius: 10px;
  background: var(--danger-soft);
  color: var(--danger);
  border: 1px solid #fecaca;
  font-size: 0.88rem;
}

.full-width {
  width: 100%;
}

.btn-dark {
  background: var(--ink);
  color: #ffffff;
}

.btn-dark:hover:not(:disabled) {
  opacity: 0.92;
}

.divider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 18px 0;
  color: var(--ink-muted);
  font-size: 0.82rem;
}

.divider::before,
.divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--border);
}

.tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  margin-bottom: 14px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.tab {
  border: 0;
  background: transparent;
  padding: 7px;
  border-radius: 7px;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--ink-muted);
  cursor: pointer;
}

.tab.active {
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}

.form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 0.84rem;
  font-weight: 600;
}

.field input {
  width: 100%;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}

.field input:focus {
  outline: 2px solid rgba(230, 0, 35, 0.22);
  border-color: var(--accent);
}

.legal {
  margin: 16px 0 0;
  text-align: center;
  font-size: 0.82rem;
  color: var(--ink-muted);
}

@media (max-width: 480px) {
  .auth-card {
    padding: 24px 20px;
  }
}
</style>
