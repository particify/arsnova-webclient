import { Injectable, Signal, inject, signal } from '@angular/core';
import { HttpHeaders } from '@angular/common/http';
import { Router } from '@angular/router';
import { BehaviorSubject, Observable, of, timer } from 'rxjs';
import {
  catchError,
  concatMap,
  distinctUntilChanged,
  filter,
  first,
  map,
  switchAll,
  switchMap,
  shareReplay,
  take,
  tap,
} from 'rxjs/operators';
import { AbstractHttpService } from './abstract-http.service';
import {
  GlobalStorageService,
  STORAGE_KEYS,
} from '@app/core/services/util/global-storage.service';
import { AuthenticatedUser } from '@app/core/models/authenticated-user';
import {
  AuthenticationStatus,
  ClientAuthenticationResult,
} from '@app/core/models/client-authentication-result';
import { jwtDecode } from 'jwt-decode';
import { AdvancedSnackBarTypes } from '@app/core/services/util/notification.service';
import { ApiConfigService } from './api-config.service';
import { RoutingService } from '@app/core/services/util/routing.service';
import { environment } from '@environments/environment';
import { Apollo, onlyCompleteData } from 'apollo-angular';
import { ChallengeService } from '@app/core/services/challenge.service';
import { Authentication } from '@app/core/models/authentication';
import { CurrentUserGql } from '@gql/generated/graphql';
import { GuestTokenMigrated } from '@app/core/models/events/guest-token-migrated';

export const AUTH_HEADER_KEY = 'Authorization';
export const AUTH_SCHEME = 'Bearer';
const REFRESH_INTERVAL_MINUTES = 30;
const REFRESH_INTERVAL_MAX_OFFSET_MINUTES = 2;
const REFRESH_INTERVAL_STARTDUE_MINUTES = 5;

interface Jwt {
  roles: string[];
}

/**
 * Handles app-wide user authentication.
 */
@Injectable()
export class AuthenticationService extends AbstractHttpService<AuthenticatedUser> {
  private globalStorageService = inject(GlobalStorageService);
  private apiConfigService = inject(ApiConfigService);
  private routingService = inject(RoutingService);
  private challengeService = inject(ChallengeService);
  private router = inject(Router);
  private apollo = inject(Apollo, { optional: true });
  private currentUserGql = inject(CurrentUserGql);
  private currentUserQueryRef = this.currentUserGql.watch();

  private readonly ADMIN_ROLE: string = 'ADMIN';
  private popupDimensions = [500, 500];
  private singleLogoutEnabled = false;

  /**
   * Higher-order Observable which provides a stream of changes to
   * authentication including those which have pending requests.
   */
  private auth$$: BehaviorSubject<Observable<AuthenticatedUser>>;

  private readonly _accessToken = signal<string | undefined>(undefined);
  get accessToken(): Signal<string | undefined> {
    return this._accessToken;
  }
  private inflightRefreshRequest?: Observable<Authentication>;

  private readonly authenticatedUser$ =
    this.currentUserQueryRef.valueChanges.pipe(
      onlyCompleteData(),
      map((r) => r.data?.currentUser),
      map((u) => {
        return u
          ? new AuthenticatedUser(
              u.id,
              u.verified,
              u.displayId ?? undefined,
              u.displayName ?? undefined,
              u.unverifiedMailAddress ?? undefined,
              u.language ?? undefined
            )
          : undefined;
      })
    );

  private httpOptions = {
    headers: new HttpHeaders({}),
  };

  serviceApiUrl = {
    login: '/login',
    logout: '/logout',
    refresh: '/refresh',
    guest: '/guest-account',
    sso: '/sso',
  };

  constructor() {
    super('/auth');
    const savedAuth: string = this.globalStorageService.getItem(
      STORAGE_KEYS.ACCESS_TOKEN
    );
    let savedUser;
    if (savedAuth) {
      this._accessToken.set(savedAuth);
      savedUser = this.globalStorageService.getItem(STORAGE_KEYS.USER);
    }
    this.auth$$ = new BehaviorSubject(
      of(savedUser?.authProvider ? null : savedUser)
    );
  }

  /**
   * Initialize authentication at startup.
   */
  init() {
    this.migrateLegacyGuestToken();
    this.getAuthenticatedUserChanges()
      .pipe(
        // Refetches of the current user must not clear the store because it
        // cancels queries which are still in flight.
        distinctUntilChanged((prev, curr) => prev?.userId === curr?.userId)
      )
      .subscribe((auth) => {
        if (!environment.production) {
          console.log('Authenticated user changed', auth);
        }
        this.apollo?.client.clearStore();
      });
    this.authenticatedUser$.subscribe((au) => {
      if (au) {
        this.globalStorageService.setItem(STORAGE_KEYS.USER, au);
      }
    });

    this.apiConfigService.getApiConfig$().subscribe((config) => {
      const popupDimensions = /^([0-9]+)x([0-9]+)$/.exec(
        config.ui.sso?.popup?.dimensions || ''
      );
      if (popupDimensions) {
        this.popupDimensions = [+popupDimensions[1], +popupDimensions[2]];
      }
      this.singleLogoutEnabled = !!config.ui.sso?.singleLogoutEnabled;
    });
    const offset =
      REFRESH_INTERVAL_MAX_OFFSET_MINUTES * Math.random() * 60 * 1000;
    const interval = REFRESH_INTERVAL_MINUTES * 60 * 1000 + offset;
    const startDue = Math.min(
      interval,
      REFRESH_INTERVAL_STARTDUE_MINUTES * 60 * 1000 + offset
    );
    timer(startDue, interval).subscribe(() => {
      if (this.accessToken()) {
        this.refreshLogin().subscribe();
      }
    });
  }

  /**
   * Returns the changes to authentication as a stream.
   */
  getAuthenticatedUserChanges(): Observable<AuthenticatedUser> {
    return this.auth$$.pipe(switchAll());
  }

  /**
   * Returns the current authentication.
   */
  getCurrentAuthentication(): Observable<AuthenticatedUser> {
    return this.auth$$.pipe(switchAll(), first());
  }

  /**
   * Returns the current authentication. If no authentication is available, a
   * login as guest is performed.
   */
  requireAuthentication(): Observable<AuthenticatedUser | undefined> {
    return this.auth$$.pipe(
      switchAll(),
      first(),
      switchMap((auth) => {
        if (auth) {
          return of(auth);
        }

        return this.createGuestAccount().pipe(
          map((result) => result.authentication)
        );
      })
    );
  }

  /**
   * Authenticates a user using username (email) and password.
   */
  login(
    username: string,
    password: string,
    providerId?: string,
    rememberMe = false
  ): Observable<ClientAuthenticationResult> {
    // The API expects a UUID and treats an absent value as the local provider, so the legacy
    // 'user-db' id must not be passed on.
    const requestProviderId = providerId === 'user-db' ? undefined : providerId;
    const connectionUrl: string = this.buildUri(this.serviceApiUrl.login);
    const token$ = this.challengeService.authenticateByChallenge();
    return token$.pipe(
      switchMap((token) => {
        const httpHeaders = this.httpOptions.headers.set(
          AUTH_HEADER_KEY,
          `${AUTH_SCHEME} ${token}`
        );
        return this.handleLoginResponse(
          this.http.post<Authentication>(
            connectionUrl,
            {
              username,
              password,
              providerId: requestProviderId,
              rememberMe,
            },
            {
              headers: httpHeaders,
            }
          ),
          this.isLoggedIn()
        ).pipe(first());
      })
    );
  }

  /**
   * Sends a refresh request using current authentication to extend the
   * validity. When a request is already in flight, its Observable is returned
   * instead of sending a new request.
   */
  refreshLogin(): Observable<Authentication> {
    if (this.inflightRefreshRequest) {
      return this.inflightRefreshRequest;
    }
    console.log('Refreshing access token...');
    this.inflightRefreshRequest = this.http
      .post<Authentication>(this.buildUri(this.serviceApiUrl.refresh), {})
      .pipe(
        tap({
          next: (a) => {
            this.handleAuthenticationResponse(a);
            this.inflightRefreshRequest = undefined;
          },
          error: (e) => {
            this.inflightRefreshRequest = undefined;
            if (e.status === 401) {
              // The refresh token is gone or expired, so the persisted access
              // token cannot be renewed and the session has ended. Other
              // errors might be transient, so the session is kept for those.
              this.handleSessionEnd();
            }
          },
        }),
        shareReplay(1)
      );
    return this.inflightRefreshRequest;
  }

  /**
   * Sends a refresh request using a legacy token.
   */
  refreshLegacyLogin(legacyToken: string): Observable<Authentication> {
    return this.http
      .post<Authentication>(
        this.buildUri(this.serviceApiUrl.refresh),
        {},
        { headers: new HttpHeaders({ Authorization: `Bearer ${legacyToken}` }) }
      )
      .pipe(tap((a) => this.handleAuthenticationResponse(a)));
  }

  /**
   * Sends a refresh request using current authentication to extend the
   * validity and reloads the user.
   */
  refreshAndReloadUser(): Observable<AuthenticatedUser | undefined> {
    this.refetchCurrentUser();
    return this.handleLoginResponse(this.refreshLogin()).pipe(
      map((r) => r.authentication)
    );
  }

  /**
   * Fetches guest authentication data withouth changing the local
   * authentication state.
   */
  fetchGuestAuthentication(): Observable<AuthenticatedUser> {
    const token = this.getGuestToken();
    const httpHeaders = this.httpOptions.headers.set(
      AUTH_HEADER_KEY,
      `${AUTH_SCHEME} ${token}`
    );
    const connectionUrl: string = this.buildUri(
      this.serviceApiUrl.login + this.serviceApiUrl.guest
    );
    return this.http.post<AuthenticatedUser>(connectionUrl, null, {
      headers: httpHeaders,
    });
  }

  getGuestToken(): string {
    return this.globalStorageService.getItem(STORAGE_KEYS.GUEST_TOKEN);
  }

  createGuestAccount(): Observable<ClientAuthenticationResult> {
    const token$ = this.challengeService.authenticateByChallenge();
    const loginResult$ = token$.pipe(
      switchMap((token) => {
        const httpHeaders = this.httpOptions.headers.set(
          AUTH_HEADER_KEY,
          `${AUTH_SCHEME} ${token}`
        );
        return this.handleLoginResponse(
          this.http.post<Authentication>(
            this.buildUri(this.serviceApiUrl.guest),
            {},
            {
              headers: httpHeaders,
            }
          )
        ).pipe(first());
      })
    );

    return loginResult$;
  }

  /**
   * Open the SSO login page in a popup and check the result.
   *
   * @param providerId ID of the SSO provider
   * @param userRole User role for the UI
   */
  loginViaSso(providerId: string): Observable<ClientAuthenticationResult> {
    const ssoUrl = this.buildUri(this.serviceApiUrl.sso + '/' + providerId);
    const refreshUrl = this.buildUri(this.serviceApiUrl.refresh);
    const popup = this.openSsoPopup(ssoUrl);
    const auth$ = timer(0, 500).pipe(
      map(() => popup?.closed),
      filter((closed) => closed || false),
      concatMap(() =>
        this.http.post<Authentication>(refreshUrl, null, {
          withCredentials: true,
        })
      ),
      take(1)
    );

    if (!popup) {
      location.href = ssoUrl;
    }

    return this.handleLoginResponse(auth$, this.isLoggedIn());
  }

  /**
   * Completes the login process using a cookie set by the backend.
   */
  completeLogin() {
    const restoreGuestLogin = this.isLoggedIn();
    const refreshUrl = this.buildUri(this.serviceApiUrl.refresh);
    const auth$ = this.http.post<Authentication>(refreshUrl, null, {
      withCredentials: true,
    });
    return this.handleLoginResponse(auth$, restoreGuestLogin);
  }

  /**
   * Resets the local authentication state. The logout runs whether or not the
   * returned observable is subscribed to; it emits once the state is reset.
   */
  logout(): Observable<void> {
    const loggedOut = this.http
      .post(this.buildUri(this.serviceApiUrl.logout), {})
      .pipe(
        catchError((e) => {
          if (e.status === 401) {
            // 401 is expected when authentication is already expired.
            return of(undefined);
          }
          throw e;
        }),
        map(() => this.logoutLocally()),
        shareReplay(1)
      );
    loggedOut.subscribe();
    return loggedOut;
  }

  private logoutLocally() {
    this._accessToken.set(undefined);
    this.globalStorageService.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    this.globalStorageService.removeItem(STORAGE_KEYS.USER);
    // FIXME: This is currently needed to assign null
    // This should be refactored at some point
    // eslint-disable-next-line
    // @ts-ignore
    this.auth$$.next(of(null));
  }

  private openSsoPopup(url: string): Window | null {
    const [popupW, popupH] = this.popupDimensions;
    const popupX = window.screenX + window.outerWidth / 2 - popupW / 2;
    const popupY = window.screenY + window.outerHeight / 2 - popupH / 2;
    return window.open(
      url,
      'auth_popup',
      `left=${popupX},top=${popupY},width=${popupW},height=${popupH},resizable`
    );
  }

  /**
   * Returns the current login state ignoring pending authentication requests.
   */
  isLoggedIn(): boolean {
    return !!this.globalStorageService.getItem(STORAGE_KEYS.USER);
  }

  hasAdminRole() {
    const token = this.accessToken();
    if (!token) {
      return false;
    }
    const decodedToken = jwtDecode<Jwt>(token);
    return decodedToken.roles.some((role) => role === this.ADMIN_ROLE);
  }

  isLoginIdEmailAddress(): Observable<boolean> {
    // While other authentication providers might also use an e-mail address,
    // we only consider this to be the case for internal accounts.
    return this.apiConfigService
      .getApiConfig$()
      .pipe(
        map((config) =>
          config.authenticationProviders.every((p) =>
            ['user-db', 'guest'].includes(p.id)
          )
        )
      );
  }

  /**
   * First tries to refresh the authentication. If the session has ended, it is
   * handled by `handleSessionEnd()` via `refreshLogin()`.
   */
  handleUnauthorizedError(): Observable<Authentication | undefined> {
    if (!this.accessToken()) {
      this.router.navigateByUrl('login');
      return of(undefined);
    }
    return this.refreshLogin();
  }

  /**
   * Handles a session which has ended involuntarily: The local authentication
   * state is reset and the user is redirected to the login page where they are
   * informed about the expiration. The current route is stored so it can be
   * restored after login.
   */
  private handleSessionEnd() {
    if (!this.accessToken()) {
      // There is no session left to end, e.g. because a scheduled refresh ran
      // after the user had already been logged out.
      return;
    }
    this.logoutLocally();
    this.routingService.setRedirect(undefined, true);
    this.router.navigateByUrl('login');
    this.translateService
      .selectTranslate('login.authentication-expired')
      .pipe(take(1))
      .subscribe((msg) => {
        this.notificationService.showAdvanced(
          msg,
          AdvancedSnackBarTypes.WARNING
        );
      });
  }

  private handleAuthenticationResponse(auth: Authentication) {
    this._accessToken.set(auth.accessToken);
    this.globalStorageService.setItem(
      STORAGE_KEYS.ACCESS_TOKEN,
      auth.accessToken
    );
  }

  refetchCurrentUser() {
    return this.currentUserQueryRef.refetch();
  }

  /**
   * Updates the local authentication state based on the server response.
   */
  private handleLoginResponse(
    clientAuthentication$: Observable<Authentication>,
    restoreGuestOnFailure?: boolean
  ): Observable<ClientAuthenticationResult> {
    const auth$ = clientAuthentication$.pipe(
      switchMap((auth) => {
        if (auth) {
          // If authenticated, transform response by fetching user, building AuthenticatedUser and wrapping it in a ClientAuthenticationResult.
          this.handleAuthenticationResponse(auth);
          this.refetchCurrentUser();
          return this.authenticatedUser$.pipe(
            map((u) => {
              if (u) {
                return u;
              }
              throw new Error();
            }),
            map((au) => new ClientAuthenticationResult(au))
          );
        } else {
          return of(
            new ClientAuthenticationResult(
              undefined,
              AuthenticationStatus.UNKNOWN_ERROR
            )
          );
        }
      }),
      shareReplay(),
      catchError((e) => {
        // check if user needs activation
        if (e.error?.errorType === 'DisabledException') {
          return of(
            new ClientAuthenticationResult(
              undefined,
              AuthenticationStatus.ACTIVATION_PENDING
            )
          );
        } else if (e.status === 401 || e.status === 403) {
          return of(
            new ClientAuthenticationResult(
              undefined,
              AuthenticationStatus.INVALID_CREDENTIALS
            )
          );
        }
        return of(
          new ClientAuthenticationResult(
            undefined,
            AuthenticationStatus.UNKNOWN_ERROR
          )
        );
      })
    );
    /* Publish authentication (w/o result meta data) */
    this.auth$$.next(
      auth$.pipe(
        map((result) => result.authentication as AuthenticatedUser),
        tap(
          (auth) =>
            restoreGuestOnFailure &&
            !auth &&
            this.handleLoginResponse(this.refreshLogin())
        )
      )
    );

    return auth$;
  }

  private migrateLegacyGuestToken() {
    const guestToken = this.globalStorageService.getItem(
      STORAGE_KEYS.GUEST_TOKEN
    );
    if (guestToken) {
      this.handleLoginResponse(this.refreshLegacyLogin(guestToken)).subscribe(
        () => {
          this.globalStorageService.removeItem(STORAGE_KEYS.GUEST_TOKEN);
          const event = new GuestTokenMigrated();
          this.eventService.broadcast(event.type, event.payload);
        }
      );
    }
  }
}
