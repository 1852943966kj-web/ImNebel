import { sanitizeReturnPath } from './authReturnPath';

export interface AuthStorageChange {
  key: string | null;
  newValue: string | null;
}

export interface AuthStorageSyncDependencies {
  getCurrentToken: () => string;
  setExternalToken: (token: string) => void;
  clearSession: () => void;
  fetchUserInfo: () => Promise<unknown>;
  isInvalidSessionError: (error: unknown) => boolean;
  completeExternalSession: () => unknown | Promise<unknown>;
  markExternalSessionRetryableError?: (error: unknown) => void;
  markExternalSessionReady?: () => void;
  getCurrentPath: () => string;
  navigateToLogin: (returnPath: string) => void | Promise<unknown>;
}

export type ExternalSessionStatus = 'ready' | 'verifying' | 'retryable-error';

export interface ReconcileStoredTokenOptions {
  force?: boolean;
}

export interface ExternalSessionRouteState {
  name?: unknown;
  meta?: { requiresAuth?: boolean };
  query?: { returnTo?: unknown; redirect?: unknown };
}

export interface ProtectedContentGateInput {
  isLoggedIn: boolean;
  routeName?: unknown;
  requiresAuth?: unknown;
}

export function shouldBlockProtectedContent(input: ProtectedContentGateInput): boolean {
  return !input.isLoggedIn
    && input.routeName !== 'Login'
    && input.requiresAuth !== false;
}

export interface SessionExpiredLoginNavigationOptions {
  currentPath: unknown;
  fallbackPath: string;
  replace: (target: { path: '/login'; query: { returnTo: string } }) => unknown | Promise<unknown>;
}

export async function attemptSessionExpiredLoginNavigation(
  options: SessionExpiredLoginNavigationOptions,
): Promise<boolean> {
  const returnTo = sanitizeReturnPath(options.currentPath, options.fallbackPath);
  try {
    return !await options.replace({ path: '/login', query: { returnTo } });
  } catch {
    return false;
  }
}

export interface ExternalSessionCompletionDependencies {
  fallbackPath: string;
  getCurrentRoute: () => ExternalSessionRouteState;
  resetSessionRecovery: () => void;
  replace: (target: string) => void | Promise<unknown>;
  reload: () => void;
}

export function createExternalSessionCompletion(dependencies: ExternalSessionCompletionDependencies) {
  return async function completeExternalSession(): Promise<unknown> {
    dependencies.resetSessionRecovery();
    const route = dependencies.getCurrentRoute();
    if (route.name === 'Login') {
      return await dependencies.replace(sanitizeReturnPath(
        route.query?.returnTo ?? route.query?.redirect,
        dependencies.fallbackPath,
      ));
    }
    if (route.meta?.requiresAuth !== false) return dependencies.reload();
    return undefined;
  };
}

export function createAuthStorageSynchronizer(dependencies: AuthStorageSyncDependencies) {
  let generation = 0;

  async function synchronizeStoredToken(
    storedToken: string | null,
    options: ReconcileStoredTokenOptions = {},
  ): Promise<void> {
    const nextToken = typeof storedToken === 'string' ? storedToken.trim() : '';
    if (!options.force && nextToken === dependencies.getCurrentToken()) return;
    const currentGeneration = ++generation;
    const returnPath = dependencies.getCurrentPath();

    if (!nextToken) {
      dependencies.clearSession();
      await dependencies.navigateToLogin(returnPath);
      return;
    }

    dependencies.setExternalToken(nextToken);
    try {
      await dependencies.fetchUserInfo();
    } catch (error: unknown) {
      if (currentGeneration !== generation || dependencies.getCurrentToken() !== nextToken) return;
      if (dependencies.isInvalidSessionError(error)) {
        dependencies.clearSession();
        await dependencies.navigateToLogin(returnPath);
        return;
      }
      dependencies.markExternalSessionRetryableError?.(error);
      return;
    }
    if (currentGeneration !== generation || dependencies.getCurrentToken() !== nextToken) return;
    try {
      const navigationFailure = await dependencies.completeExternalSession();
      if (currentGeneration !== generation || dependencies.getCurrentToken() !== nextToken) return;
      if (navigationFailure instanceof Error) {
        dependencies.markExternalSessionRetryableError?.(navigationFailure);
        return;
      }
    } catch (error: unknown) {
      if (currentGeneration !== generation || dependencies.getCurrentToken() !== nextToken) return;
      dependencies.markExternalSessionRetryableError?.(error);
      return;
    }
    if (currentGeneration !== generation || dependencies.getCurrentToken() !== nextToken) return;
    dependencies.markExternalSessionReady?.();
  }

  function handleStorageChange(change: AuthStorageChange): Promise<void> {
    if (change.key !== 'accessToken') return Promise.resolve();
    return synchronizeStoredToken(change.newValue);
  }

  function reconcileStoredToken(
    storedToken: string | null,
    options: ReconcileStoredTokenOptions = {},
  ): Promise<void> {
    return synchronizeStoredToken(storedToken, options);
  }

  function start(target: Pick<Window, 'addEventListener' | 'removeEventListener'>): () => void {
    const listener = (event: Event) => {
      const storageEvent = event as StorageEvent;
      void handleStorageChange({ key: storageEvent.key, newValue: storageEvent.newValue }).catch(() => {});
    };
    target.addEventListener('storage', listener);
    return () => target.removeEventListener('storage', listener);
  }

  return { handleStorageChange, reconcileStoredToken, start };
}
