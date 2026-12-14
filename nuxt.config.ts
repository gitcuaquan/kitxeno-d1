// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['~/assets/css/main.css'],
  runtimeConfig: {
    appVersion: '',
    pinterestAppId: '',
    pinterestAppSecret: '',
    public: {
      appName: 'Kitxeno',
      appUrl: 'https://kitxeno.com',
      contactEmail: 'support@kitxeno.com',
    },
  },
  app: {
    head: {
      title: 'Kitxeno',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      ],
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
