import { Injectable, Injector, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSnackBarRef, TextOnlySnackBar } from '@angular/material/snack-bar';
import { AuthenticationService } from '@app/core/services/http/authentication.service';
import {
  GlobalStorageService,
  STORAGE_KEYS,
} from '@app/core/services/util/global-storage.service';
import { NotificationService } from '@app/core/services/util/notification.service';
import { TranslocoService } from '@jsverse/transloco';
import { Apollo } from 'apollo-angular';
import { jwtDecode } from 'jwt-decode';
import {
  Subject,
  asyncScheduler,
  catchError,
  concatMap,
  firstValueFrom,
  map,
  of,
  throttleTime,
  timer,
} from 'rxjs';

const NORMAL_CLOSURE = 1000;
const UNAUTHORIZED = 4401;
const TOKEN_TIMEOUT_MS = 1000;
const TOKEN_INTERVAL_MS = 200;
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
const MIN_REFETCH_INTERVAL_MS = 60_000;
const MAX_REFETCH_DELAY_MS = 10_000;
const MAX_RETRY_BACKOFF_SECONDS = 60;
const MIN_RETRY_JITTER_MS = 300;
const MAX_RETRY_JITTER_MS = 3000;

function closeCode(event: unknown): number | undefined {
  return typeof event === 'object' && event !== null && 'code' in event
    ? (event.code as number)
    : undefined;
}

function expiresSoon(token: string): boolean {
  try {
    const { exp } = jwtDecode(token);
    return (
      exp !== undefined && exp * 1000 - Date.now() < TOKEN_EXPIRY_MARGIN_MS
    );
  } catch {
    return false;
  }
}

/**
 * Waits before reconnecting like graphql-ws does by default, but with the
 * exponential backoff capped, so that retrying indefinitely stays responsive.
 */
export function waitBeforeRetry(retries: number): Promise<void> {
  const backoff = Math.min(2 ** retries, MAX_RETRY_BACKOFF_SECONDS) * 1000;
  const jitter =
    MIN_RETRY_JITTER_MS +
    Math.floor(Math.random() * (MAX_RETRY_JITTER_MS - MIN_RETRY_JITTER_MS));
  return new Promise((resolve) => setTimeout(resolve, backoff + jitter));
}

/**
 * Keeps the data of the app current across interruptions of the GraphQL
 * WebSocket connection.
 */
@Injectable({
  providedIn: 'root',
})
export class GraphQlConnectionService {
  // Apollo is created with this service, so it and the services depending on
  // it can only be looked up lazily.
  private readonly injector = inject(Injector);
  private readonly globalStorageService = inject(GlobalStorageService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslocoService);
  private readonly reconnected$ = new Subject<void>();
  private connected = false;
  private interrupted = false;
  private lastCloseCode?: number;
  private authenticationRenewed = false;
  private reauthentication?: Promise<boolean>;
  private liveUpdatesNotice?: MatSnackBarRef<TextOnlySnackBar>;

  constructor() {
    this.reconnected$
      .pipe(
        throttleTime(MIN_REFETCH_INTERVAL_MS, asyncScheduler, {
          leading: true,
          trailing: true,
        }),
        // Spreads the load when many clients reconnect at once, e.g. after a
        // server restart.
        concatMap(() => timer(Math.random() * MAX_REFETCH_DELAY_MS)),
        takeUntilDestroyed()
      )
      .subscribe(() => this.refetchActiveQueries());
  }

  /**
   * Refetches the active queries if the connection has been interrupted or
   * has only been established after retrying, since events pushed in the
   * meantime are not delivered again.
   */
  handleConnected(wasRetry = false) {
    this.connected = true;
    this.lastCloseCode = undefined;
    this.authenticationRenewed = false;
    if (this.interrupted || wasRetry) {
      this.interrupted = false;
      this.reconnected$.next();
    }
  }

  /**
   * A normal closure is the client releasing a connection no longer needed,
   * so only other closures of an established connection leave a gap.
   */
  handleClosed(event: unknown) {
    if (this.connected && closeCode(event) !== NORMAL_CLOSURE) {
      this.interrupted = true;
    }
    this.connected = false;
    this.lastCloseCode = closeCode(event);
  }

  /**
   * Fails without an access token instead of authenticating without one, so
   * that connecting is retried until there is one. An access token about to
   * expire is renewed first, since the server would reject it or close the
   * connection again right away.
   */
  async connectionParams(): Promise<Record<string, string>> {
    const token = await this.waitForAccessToken();
    if (!token) {
      throw new Error('No access token');
    }
    return { Authorization: `Bearer ${await this.renewIfExpiring(token)}` };
  }

  /**
   * Whether the connection has last been closed because the server rejected
   * the authentication, which graphql-ws does not retry.
   */
  isAuthenticationFailure(): boolean {
    return this.lastCloseCode === UNAUTHORIZED;
  }

  /**
   * Whether the server has rejected the authentication again before a
   * connection has been established with the renewed one, so that renewing it
   * once more would not help.
   */
  isRenewedAuthenticationRejected(): boolean {
    return this.authenticationRenewed && this.isAuthenticationFailure();
  }

  /**
   * Renews the authentication once for all subscriptions failing together.
   * Resolves whether it has been renewed. If the session has ended, the user
   * is sent to the login instead; if renewing failed otherwise, the session is
   * kept and the user is told that the view no longer updates by itself.
   */
  reauthenticate(): Promise<boolean> {
    const authenticationService = this.injector.get(AuthenticationService);
    this.reauthentication ??= firstValueFrom(
      authenticationService.handleUnauthorizedError().pipe(
        map((auth) => !!auth),
        catchError(() => {
          if (authenticationService.accessToken()) {
            this.showLiveUpdatesUnavailable();
          }
          return of(false);
        })
      ),
      { defaultValue: false }
    )
      .then((renewed) => (this.authenticationRenewed = renewed))
      .finally(() => (this.reauthentication = undefined));
    return this.reauthentication;
  }

  /**
   * Tells the user once, however many subscriptions have failed, that the
   * view no longer updates by itself.
   */
  showLiveUpdatesUnavailable() {
    if (this.liveUpdatesNotice) {
      return;
    }
    this.liveUpdatesNotice = this.notificationService.show(
      this.translateService.translate('errors.live-updates-unavailable'),
      this.translateService.translate('errors.reload'),
      { duration: 0 }
    );
    this.liveUpdatesNotice
      .onAction()
      .subscribe(() => this.injector.get(Window).location.reload());
    this.liveUpdatesNotice
      .afterDismissed()
      .subscribe(() => (this.liveUpdatesNotice = undefined));
  }

  private async renewIfExpiring(token: string): Promise<string> {
    if (!expiresSoon(token)) {
      return token;
    }
    try {
      const auth = await firstValueFrom(
        this.injector.get(AuthenticationService).refreshLogin()
      );
      return auth.accessToken;
    } catch {
      return token;
    }
  }

  private waitForAccessToken(): Promise<string | null> {
    return new Promise((resolve) => {
      const start = Date.now();
      const check = () => {
        const token = this.globalStorageService.getItem(
          STORAGE_KEYS.ACCESS_TOKEN
        );
        if (token) {
          resolve(token);
          return;
        }
        if (Date.now() - start >= TOKEN_TIMEOUT_MS) {
          resolve(null);
          return;
        }
        setTimeout(check, TOKEN_INTERVAL_MS);
      };
      check();
    });
  }

  private refetchActiveQueries() {
    // A failing query reports its error itself.
    this.injector
      .get(Apollo)
      .client.refetchObservableQueries()
      .catch(() => undefined);
  }
}
