import type { ApiKeySummary } from '~/components/ApiKeyManager.vue'
import type { FeedSourceSummary } from '~/components/FeedManager.vue'
import type { TrackedPin } from '~/components/PinTrackerList.vue'
import type { QuickLoginLinkSummary } from '~/components/QuickLoginManager.vue'

export interface WorkspaceAccount {
  id: string
  pinterestUserId: string
  username: string
  businessName: string | null
  profileImage: string | null
  accountType: string | null
  scope: string | null
  expiresAt: number | null
  refreshExpiresAt?: number | null
  hasRefreshToken?: boolean
}

export interface WorkspaceSession {
  authenticated: boolean
  user: {
    id: string
    email: string | null
    name: string | null
  } | null
  accounts: WorkspaceAccount[]
}

export interface CatalogBatchSummary {
  id: string
  accountId: string | null
  accountUsername: string
  catalogId: string | null
  country: string
  language: string
  operation: string
  batchId: string | null
  itemCount: number
  status: string
  errorMessage: string | null
  createdAt: number
  updatedAt: number
}

export function useWorkspaceSession() {
  return useFetch<WorkspaceSession>('/api/auth/session', {
    key: 'auth-session',
  })
}

export function useWorkspacePins(immediate: boolean) {
  return useFetch<{ pins: TrackedPin[] }>('/api/pins', {
    key: 'tracked-pins',
    immediate,
  })
}

export function useWorkspaceFeeds(immediate: boolean) {
  return useFetch<{ feeds: FeedSourceSummary[] }>('/api/feeds', {
    key: 'feed-sources',
    immediate,
  })
}

export function useWorkspaceKeys(immediate: boolean) {
  return useFetch<{ keys: ApiKeySummary[] }>('/api/keys', {
    key: 'api-keys',
    immediate,
  })
}

export function useWorkspaceQuickLinks(immediate: boolean) {
  return useFetch<{ links: QuickLoginLinkSummary[] }>('/api/auth/quick-links', {
    key: 'quick-links',
    immediate,
  })
}

export function useWorkspaceCatalogBatches(immediate: boolean) {
  return useFetch<{ batches: CatalogBatchSummary[] }>('/api/pinterest/catalog-batches', {
    key: 'catalog-batches',
    immediate,
  })
}
