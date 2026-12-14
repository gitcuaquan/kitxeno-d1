// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  runtimeConfig: {
    appVersion: '',
    pinterestAppId: '',
    pinterestAppSecret: '',
  },
  app: {
    head: {
      title: 'Kitxeno',
    },
  },
  nitro: {
    preset: 'cloudflare-module',
    cloudflare: {
      deployConfig: false,
      nodeCompat: true,
    },
    output: {
      dir: '.output',
    },
  },
})
