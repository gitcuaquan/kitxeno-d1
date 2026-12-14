<script setup lang="ts">
// === Composables =================================
const config = useRuntimeConfig()

useSeoMeta({
  title: 'Privacy Policy — Kitxeno',
  description:
    'Privacy Policy for Kitxeno (https://kitxeno.com), explaining Pinterest API v5 data collection, OAuth 2.0 token security, retention, and deletion.',
})
</script>

<template>
  <div class="container policy-wrap">
    <article class="card policy-card">
      <header class="policy-header">
        <span class="badge badge-accent">Pinterest API v5 Compliance</span>
        <h1>Privacy Policy</h1>
        <p class="policy-meta">
          <strong>Application:</strong> {{ config.public.appName }} (<a :href="config.public.appUrl">{{ config.public.appUrl }}</a>)<br>
          <strong>Effective Date:</strong> December 14, 2026 · <strong>Contact:</strong>
          <a :href="`mailto:${config.public.contactEmail}`">{{ config.public.contactEmail }}</a>
        </p>
      </header>

      <section>
        <h2>1. Overview</h2>
        <p>
          Kitxeno ("we", "our", or "us") operates the web application available at
          <a :href="config.public.appUrl">{{ config.public.appUrl }}</a>. This Privacy Policy explains how we
          collect, process, store, and protect information when you connect your Pinterest account to
          Kitxeno through the official <strong>Pinterest API v5</strong> and <strong>OAuth 2.0</strong>.
        </p>
      </section>

      <section>
        <h2>2. Pinterest Data &amp; Permissions We Collect</h2>
        <p>
          When you sign in via Pinterest OAuth 2.0, you are asked to grant only the minimum permissions
          required for Kitxeno to operate:
        </p>
        <ul>
          <li>
            <strong>Account Profile (<code>user_accounts:read</code>):</strong> Your Pinterest user ID,
            username, account type, business name (if applicable), and profile avatar URL.
          </li>
          <li>
            <strong>Boards, Pins &amp; Catalogs (<code>boards:read</code>, <code>boards:write</code>, <code>pins:read</code>, <code>pins:write</code>, <code>catalogs:read</code>, <code>catalogs:write</code>):</strong> Board
            titles, pin metadata, and publishing pins or product catalog batches to the specific boards,
            catalogs, and connected accounts you explicitly choose inside your Kitxeno workspace
            (including items from RSS/Atom/JSON feeds you authorize).
          </li>
          <li>
            <strong>Feed Automation Metadata:</strong> Public feed URLs, conditional HTTP caching headers
            (<code>ETag</code>/<code>Last-Modified</code>), and item hashes used solely to avoid duplicate
            publishing and honor feed polling limits.
          </li>
          <li>
            <strong>Technical Session Metadata:</strong> Server-side session identifiers and token
            expiration timestamps needed to keep you signed in securely.
          </li>
        </ul>
        <p class="callout">
          <strong>No Passwords or Cookies Collected:</strong> Kitxeno uses official Pinterest OAuth 2.0
          authentication on <code>pinterest.com</code>. We never see, collect, or store your Pinterest
          password or Pinterest session cookies.
        </p>
      </section>

      <section>
        <h2>3. How We Use Your Information</h2>
        <p>We use Pinterest API data exclusively to:</p>
        <ul>
          <li>Authenticate your identity and maintain your Kitxeno session.</li>
          <li>Display your connected Pinterest profile, boards, and pins inside your workspace.</li>
          <li>Refresh expired OAuth tokens when necessary to keep your connection working.</li>
        </ul>
        <p>
          We do <strong>not</strong> use Pinterest data for unauthorized advertising, cross-site tracking,
          automated scraping, or training machine learning / AI models.
        </p>
      </section>

      <section>
        <h2>4. OAuth Token Storage &amp; Security</h2>
        <p>
          Access tokens and refresh tokens issued by Pinterest are stored exclusively server-side in our
          Cloudflare D1 database and are never exposed to client-side JavaScript, browser
          <code>localStorage</code>, or third-party scripts.
        </p>
        <ul>
          <li>All traffic is encrypted in transit via HTTPS (TLS).</li>
          <li>
            OAuth redirects validate a cryptographic <code>state</code> parameter stored in an
            <code>HttpOnly</code>, <code>SameSite=Lax</code> cookie to prevent CSRF attacks.
          </li>
          <li>
            Browser sessions use opaque, <code>HttpOnly</code> cookies referencing server-side records in
            Cloudflare D1.
          </li>
        </ul>
      </section>

      <section>
        <h2>5. Data Sharing &amp; Third-Party Services</h2>
        <p>
          We do <strong>not</strong> sell, rent, lease, license, or transfer your Pinterest data or OAuth
          tokens to data brokers, advertisers, or any unrelated third parties.
        </p>
        <p>
          Kitxeno runs on <strong>Cloudflare Workers</strong> and <strong>Cloudflare D1</strong> solely as
          cloud hosting and database infrastructure to serve the application.
        </p>
      </section>

      <section>
        <h2>6. Data Retention</h2>
        <p>
          We retain your Pinterest profile snapshot and OAuth credentials only while your Kitxeno
          connection remains active:
        </p>
        <ul>
          <li>Pinterest API v5 access tokens expire per Pinterest's policy (typically 30 days) and refresh tokens after 60 days.</li>
          <li>Browser sessions expire automatically after 30 days of inactivity or immediately upon sign-out.</li>
          <li>When you disconnect or delete your account, your user record, OAuth tokens, and active sessions are deleted from Cloudflare D1 immediately.</li>
        </ul>
      </section>

      <section>
        <h2>7. Your Rights, Revocation &amp; Data Deletion</h2>
        <p>You can revoke Kitxeno's access and delete your data at any time using any of these methods:</p>
        <ol>
          <li>
            <strong>In-App Instant Deletion:</strong> Visit
            <NuxtLink to="/login">{{ config.public.appUrl }}/login</NuxtLink> while signed in to
            disconnect an individual Pinterest account or click
            <strong>"Revoke &amp; Delete Entire Account"</strong> to permanently erase your user
            record, all linked OAuth tokens, and sessions from our database immediately.
          </li>
          <li>
            <strong>Via Pinterest Security Settings:</strong> Open
            <a href="https://www.pinterest.com/settings/security" target="_blank" rel="noopener noreferrer">
              pinterest.com/settings/security
            </a>
            and revoke access for <strong>Kitxeno</strong> under connected apps.
          </li>
          <li>
            <strong>By Email Request:</strong> Email
            <a :href="`mailto:${config.public.contactEmail}`">{{ config.public.contactEmail }}</a>
            with your Pinterest username and subject <em>"Kitxeno Data Deletion Request"</em>. We process
            manual deletion requests within 48 hours.
          </li>
        </ol>
      </section>

      <section>
        <h2>8. Children's Privacy &amp; Policy Changes</h2>
        <p>
          Kitxeno is not intended for individuals under 13 years of age (or the minimum age required to
          hold a Pinterest account in your jurisdiction). If we update this Privacy Policy, we will post
          the revised version on this page with an updated Effective Date.
        </p>
        <p class="trademark">
          Kitxeno is an independent application and is not affiliated with, endorsed by, or sponsored by
          Pinterest, Inc.
        </p>
      </section>
    </article>
  </div>
</template>

<style scoped>
.policy-wrap {
  display: flex;
  justify-content: center;
}

.policy-card {
  width: 100%;
  max-width: 820px;
  padding: 40px;
  box-shadow: var(--shadow-md);
}

.policy-header {
  padding-bottom: 22px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--border);
}

.policy-header h1 {
  margin: 14px 0 10px;
  font-size: 2rem;
  letter-spacing: -0.03em;
}

.policy-meta {
  margin: 0;
  color: var(--ink-muted);
  font-size: 0.92rem;
}

section + section {
  margin-top: 26px;
}

h2 {
  margin: 0 0 10px;
  font-size: 1.18rem;
  letter-spacing: -0.01em;
}

p,
li {
  color: var(--ink-muted);
  font-size: 0.96rem;
}

ul,
ol {
  margin: 8px 0 12px;
  padding-left: 22px;
}

li + li {
  margin-top: 6px;
}

strong,
code {
  color: var(--ink);
}

.callout {
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}

.trademark {
  margin-top: 16px;
  font-size: 0.88rem;
  font-style: italic;
}

@media (max-width: 640px) {
  .policy-card {
    padding: 24px 18px;
  }
}
</style>
