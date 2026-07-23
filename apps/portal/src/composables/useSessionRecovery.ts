export interface SessionRecoveryDependencies {
  getActiveToken: () => string;
  clearSession: () => void;
  showSessionExpired: () => void;
  dismissSessionExpired?: () => void;
  getCurrentPath: () => string;
  navigateToLogin: (returnPath: string) => void | Promise<unknown>;
}

export interface SessionRecoveryCoordinator {
  recover: (failedToken: string, options?: { skip?: boolean }) => Promise<SessionRecoveryOutcome>;
  reset: () => void;
}

export type SessionRecoveryOutcome = 'handled' | 'stale' | 'skipped' | 'unconfigured' | 'failed';

export function createSessionRecoveryCoordinator(
  dependencies: SessionRecoveryDependencies,
): SessionRecoveryCoordinator {
  let handledToken = '';
  let flight: Promise<SessionRecoveryOutcome> | null = null;
  let navigationRetry: { token: string; returnPath: string } | null = null;
  let recoveryEpoch = 0;

  function startRecovery(
    token: string,
    returnPath: string,
    clearSession: boolean,
    epoch: number,
  ): Promise<SessionRecoveryOutcome> {
    const task = Promise.resolve()
      .then(async (): Promise<SessionRecoveryOutcome> => {
        if (epoch !== recoveryEpoch) return 'stale';
        if (clearSession) {
          if (dependencies.getActiveToken() !== token) {
            if (epoch !== recoveryEpoch) return 'stale';
            handledToken = '';
            return 'stale';
          }
          if (epoch !== recoveryEpoch) return 'stale';
          dependencies.clearSession();
          if (epoch !== recoveryEpoch) return 'stale';
          dependencies.showSessionExpired();
          if (epoch !== recoveryEpoch) return 'stale';
        }
        try {
          const navigationFailure = await dependencies.navigateToLogin(returnPath);
          if (epoch !== recoveryEpoch) return 'stale';
          if (navigationFailure) {
            handledToken = '';
            navigationRetry = { token, returnPath };
            return 'failed';
          }
          navigationRetry = null;
          return 'handled';
        } catch {
          if (epoch !== recoveryEpoch) return 'stale';
          handledToken = '';
          navigationRetry = { token, returnPath };
          return 'failed';
        }
      })
      .finally(() => {
        if (epoch === recoveryEpoch && flight === task) flight = null;
      });
    flight = task;
    return task;
  }

  function recover(failedToken: string, options: { skip?: boolean } = {}): Promise<SessionRecoveryOutcome> {
    if (options.skip) return Promise.resolve('skipped');
    if (handledToken && handledToken === failedToken) {
      return flight ?? Promise.resolve('handled');
    }
    const activeToken = dependencies.getActiveToken();
    if (navigationRetry?.token === failedToken) {
      if (activeToken && activeToken !== failedToken) {
        navigationRetry = null;
        return Promise.resolve('stale');
      }
      const returnPath = navigationRetry.returnPath;
      const epoch = ++recoveryEpoch;
      handledToken = failedToken;
      return startRecovery(failedToken, returnPath, false, epoch);
    }
    if (!failedToken || !activeToken || failedToken !== activeToken) return Promise.resolve('stale');

    const epoch = ++recoveryEpoch;
    handledToken = failedToken;
    const returnPath = dependencies.getCurrentPath();
    return startRecovery(failedToken, returnPath, true, epoch);
  }

  function reset(): void {
    recoveryEpoch += 1;
    handledToken = '';
    navigationRetry = null;
    flight = null;
    dependencies.dismissSessionExpired?.();
  }

  return { recover, reset };
}

let appCoordinator: SessionRecoveryCoordinator | undefined;

export function configureSessionRecovery(dependencies: SessionRecoveryDependencies): void {
  appCoordinator = createSessionRecoveryCoordinator(dependencies);
}

export function recoverSession(
  failedToken: string,
  options: { skip?: boolean } = {},
): Promise<SessionRecoveryOutcome> {
  return appCoordinator?.recover(failedToken, options) ?? Promise.resolve('unconfigured');
}

export async function handleUnauthorizedFailure(
  failedToken: string,
  error: unknown,
  options: { skip?: boolean } = {},
): Promise<never> {
  const outcome = await recoverSession(failedToken, options);
  if (outcome === 'skipped' || outcome === 'unconfigured' || outcome === 'failed') throw error;
  return new Promise<never>(() => {});
}

export function resetSessionRecovery(): void {
  appCoordinator?.reset();
}
