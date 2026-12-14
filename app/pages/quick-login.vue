<script setup lang="ts">
// === Composables =================================
const route = useRoute()

useSeoMeta({
  title: 'Quick Sign In — Kitxeno',
  description: 'Signing into your Kitxeno workspace.',
})

// === State =======================================
const status = ref<'verifying' | 'success' | 'error'>('verifying')
const errorMessage = ref('')

// === Lifecycle ===================================
onMounted(() => {
  void verifyToken()
})

// === Functions ===================================
async function verifyToken() {
  const token = typeof route.query.token === 'string' ? route.query.token.trim() : ''
  if (!token) {
    status.value = 'error'
    errorMessage.value = 'Missing quick login token in URL.'
    return
  }

  status.value = 'verifying'
  errorMessage.value = ''
  try {
    await $fetch('/api/auth/quick-login', {
      method: 'POST',
      body: { token },
    })
    status.value = 'success'
    await refreshNuxtData('auth-session')
    await navigateTo('/dashboard', { replace: true })
  } catch (err: unknown) {
    status.value = 'error'
    const msg = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
    errorMessage.value = msg || 'This quick login link is invalid, expired, or already used.'
  }
}
</script>

<template>
  <div class="container quick-page">
    <div class="card quick-card">
      <div class="logo-badge" aria-hidden="true">K</div>

      <template v-if="status === 'verifying'">
        <h1>Signing you in...</h1>
        <p class="muted">Verifying your quick login link and preparing your workspace.</p>
      </template>

      <template v-else-if="status === 'success'">
        <h1>Signed in</h1>
        <p class="muted">Redirecting to your Kitxeno workspace...</p>
      </template>

      <template v-else>
        <h1>Link unavailable</h1>
        <p class="error-text">{{ errorMessage }}</p>
        <div class="actions">
          <NuxtLink to="/login" class="btn btn-primary">
            Go to Sign in
          </NuxtLink>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.quick-page {
  min-height: calc(100vh - 220px);
  display: flex;
  align-items: center;
  justify-content: center;
}

.quick-card {
  width: 100%;
  max-width: 420px;
  padding: 32px;
  text-align: center;
  box-shadow: var(--shadow-md);
}

.logo-badge {
  width: 42px;
  height: 42px;
  margin: 0 auto 14px;
  border-radius: 12px;
  background: var(--accent);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: 1.15rem;
}

h1 {
  margin: 0 0 8px;
  font-size: 1.45rem;
}

.muted {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.94rem;
}

.error-text {
  margin: 0 0 18px;
  color: var(--danger);
  font-size: 0.94rem;
}

.actions {
  display: flex;
  justify-content: center;
}
</style>
