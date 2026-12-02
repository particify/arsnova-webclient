import { WritableSignal, signal } from '@angular/core';
import {
  TestBed,
  fakeAsync,
  flushMicrotasks,
  tick,
} from '@angular/core/testing';
import { AuthenticationService } from '@app/core/services/http/authentication.service';
import { GlobalStorageService } from '@app/core/services/util/global-storage.service';
import { NotificationService } from '@app/core/services/util/notification.service';
import { TranslocoService } from '@jsverse/transloco';
import { Apollo } from 'apollo-angular';
import { Subject, of, throwError } from 'rxjs';
import {
  GraphQlConnectionService,
  waitBeforeRetry,
} from './graphql-connection.service';

describe('GraphQlConnectionService', () => {
  let service: GraphQlConnectionService;
  let refetchObservableQueries: jasmine.Spy;
  let authenticationService: jasmine.SpyObj<AuthenticationService>;
  let globalStorageService: jasmine.SpyObj<GlobalStorageService>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let reload: jasmine.Spy;

  beforeEach(() => {
    refetchObservableQueries = jasmine
      .createSpy('refetchObservableQueries')
      .and.resolveTo([]);
    authenticationService = jasmine.createSpyObj('AuthenticationService', [
      'handleUnauthorizedError',
      'refreshLogin',
    ]);
    globalStorageService = jasmine.createSpyObj('GlobalStorageService', [
      'getItem',
    ]);
    notificationService = jasmine.createSpyObj('NotificationService', ['show']);
    reload = jasmine.createSpy('reload');
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Apollo,
          useValue: { client: { refetchObservableQueries } },
        },
        { provide: AuthenticationService, useValue: authenticationService },
        { provide: GlobalStorageService, useValue: globalStorageService },
        { provide: NotificationService, useValue: notificationService },
        {
          provide: TranslocoService,
          useValue: { translate: (key: string) => key },
        },
        { provide: Window, useValue: { location: { reload } } },
      ],
    });
    spyOn(Math, 'random').and.returnValue(0.5);
    service = TestBed.inject(GraphQlConnectionService);
  });

  function interrupt(code: number) {
    service.handleConnected();
    service.handleClosed({ code, reason: '' });
  }

  describe('refetching after a reconnect', () => {
    it('does not refetch on the first connect', fakeAsync(() => {
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).not.toHaveBeenCalled();
    }));

    it('refetches after a random delay once an interrupted connection is back', fakeAsync(() => {
      interrupt(4403);
      service.handleConnected();

      tick(4_999);
      expect(refetchObservableQueries).not.toHaveBeenCalled();
      tick(1);
      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(60_000);
    }));

    it('does not refetch after a normal closure', fakeAsync(() => {
      interrupt(1000);
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).not.toHaveBeenCalled();
    }));

    it('refetches once connected after failed attempts', fakeAsync(() => {
      service.handleClosed({ code: 1006, reason: '' });
      service.handleConnected(true);
      tick(10_000);

      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(60_000);
    }));

    it('does not refetch when connecting anew after a rejected attempt', fakeAsync(() => {
      service.handleClosed({ code: 4401, reason: '' });
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).not.toHaveBeenCalled();
    }));

    it('leaves a failing refetch to the queries', fakeAsync(() => {
      refetchObservableQueries.and.rejectWith(new Error());
      interrupt(1006);
      service.handleConnected();

      expect(() => tick(10_000)).not.toThrow();
      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(60_000);
    }));

    it('refetches a flapping connection at most once per interval', fakeAsync(() => {
      interrupt(1006);
      service.handleConnected();
      tick(10_000);
      interrupt(1006);
      service.handleConnected();
      tick(10_000);
      interrupt(1006);
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(40_000);
      expect(refetchObservableQueries).toHaveBeenCalledTimes(2);
      tick(60_000);
      expect(refetchObservableQueries).toHaveBeenCalledTimes(2);
    }));
  });

  describe('waiting before a retry', () => {
    function waitsFor(retries: number, ms: number) {
      let done = false;
      waitBeforeRetry(retries).then(() => (done = true));
      tick(ms - 1);
      flushMicrotasks();
      expect(done).toBeFalse();
      tick(1);
      flushMicrotasks();
      expect(done).toBeTrue();
    }

    it('doubles the backoff with each retry', fakeAsync(() => {
      waitsFor(0, 1000 + 1650);
      waitsFor(3, 8000 + 1650);
    }));

    it('caps the backoff at a minute', fakeAsync(() => {
      waitsFor(6, 60_000 + 1650);
      waitsFor(2000, 60_000 + 1650);
    }));
  });

  describe('authentication failures', () => {
    it('recognizes a connection closed as unauthorized', () => {
      interrupt(4401);

      expect(service.isAuthenticationFailure()).toBeTrue();
    });

    it('forgets the failure once connected again', () => {
      interrupt(4401);
      service.handleConnected();

      expect(service.isAuthenticationFailure()).toBeFalse();
    });

    it('does not take other closures for one', () => {
      interrupt(4403);

      expect(service.isAuthenticationFailure()).toBeFalse();
    });
  });

  describe('reauthenticating', () => {
    let accessToken: WritableSignal<string | undefined>;

    beforeEach(() => {
      accessToken = signal<string | undefined>('token');
      Object.assign(authenticationService, { accessToken });
      notificationService.show.and.returnValue({
        onAction: () => new Subject(),
        afterDismissed: () => new Subject(),
      } as never);
    });

    it('renews the authentication once for concurrent callers', async () => {
      const auth = new Subject<{ accessToken: string }>();
      authenticationService.handleUnauthorizedError.and.returnValue(auth);

      const results = Promise.all([
        service.reauthenticate(),
        service.reauthenticate(),
      ]);
      auth.next({ accessToken: 'token' });

      expect(await results).toEqual([true, true]);
      expect(
        authenticationService.handleUnauthorizedError
      ).toHaveBeenCalledTimes(1);
    });

    it('renews the authentication again on a later failure', async () => {
      authenticationService.handleUnauthorizedError.and.returnValue(
        of({ accessToken: 'token' })
      );

      await service.reauthenticate();
      await service.reauthenticate();

      expect(
        authenticationService.handleUnauthorizedError
      ).toHaveBeenCalledTimes(2);
    });

    it('takes a rejection right after renewing for final', async () => {
      authenticationService.handleUnauthorizedError.and.returnValue(
        of({ accessToken: 'token' })
      );
      interrupt(4401);
      expect(service.isRenewedAuthenticationRejected()).toBeFalse();

      await service.reauthenticate();
      service.handleClosed({ code: 4401, reason: '' });

      expect(service.isRenewedAuthenticationRejected()).toBeTrue();
    });

    it('does not take a rejection for final once connected again', async () => {
      authenticationService.handleUnauthorizedError.and.returnValue(
        of({ accessToken: 'token' })
      );
      interrupt(4401);

      await service.reauthenticate();
      interrupt(4401);

      expect(service.isRenewedAuthenticationRejected()).toBeFalse();
    });

    it('resolves false quietly if there is no session', async () => {
      accessToken.set(undefined);
      authenticationService.handleUnauthorizedError.and.returnValue(
        of(undefined)
      );

      expect(await service.reauthenticate()).toBeFalse();
      expect(notificationService.show).not.toHaveBeenCalled();
    });

    it('resolves false quietly if the session has ended', async () => {
      authenticationService.handleUnauthorizedError.and.callFake(() => {
        accessToken.set(undefined);
        return throwError(() => new Error());
      });

      expect(await service.reauthenticate()).toBeFalse();
      expect(notificationService.show).not.toHaveBeenCalled();
    });

    it('tells the user once if renewing fails but the session is kept', async () => {
      const auth = new Subject<{ accessToken: string }>();
      authenticationService.handleUnauthorizedError.and.returnValue(auth);

      const results = Promise.all([
        service.reauthenticate(),
        service.reauthenticate(),
      ]);
      auth.error(new Error());

      expect(await results).toEqual([false, false]);
      expect(notificationService.show).toHaveBeenCalledOnceWith(
        'errors.live-updates-unavailable',
        'errors.reload',
        { duration: 0 }
      );
    });
  });

  describe('telling the user that live updates are unavailable', () => {
    let action: Subject<void>;
    let dismissed: Subject<void>;

    beforeEach(() => {
      action = new Subject();
      dismissed = new Subject();
      notificationService.show.and.returnValue({
        onAction: () => action,
        afterDismissed: () => dismissed,
      } as never);
    });

    it('shows a single notice however many subscriptions fail', () => {
      service.showLiveUpdatesUnavailable();
      service.showLiveUpdatesUnavailable();

      expect(notificationService.show).toHaveBeenCalledOnceWith(
        'errors.live-updates-unavailable',
        'errors.reload',
        { duration: 0 }
      );
    });

    it('shows the notice again once dismissed', () => {
      service.showLiveUpdatesUnavailable();
      dismissed.next();
      service.showLiveUpdatesUnavailable();

      expect(notificationService.show).toHaveBeenCalledTimes(2);
    });

    it('reloads the page on its action', () => {
      service.showLiveUpdatesUnavailable();
      action.next();

      expect(reload).toHaveBeenCalled();
    });
  });

  describe('connection params', () => {
    it('authenticates with the access token', async () => {
      globalStorageService.getItem.and.returnValue('token');

      expect(await service.connectionParams()).toEqual({
        Authorization: 'Bearer token',
      });
    });

    it('waits for an access token to be stored', fakeAsync(() => {
      globalStorageService.getItem.and.returnValue(undefined);
      let params: Record<string, string> | undefined;
      service.connectionParams().then((p) => (params = p));

      tick(400);
      globalStorageService.getItem.and.returnValue('token');
      tick(200);

      expect(params).toEqual({ Authorization: 'Bearer token' });
    }));

    it('fails without an access token', fakeAsync(() => {
      globalStorageService.getItem.and.returnValue(undefined);
      let error: Error | undefined;
      service.connectionParams().catch((e) => (error = e));

      tick(1000);

      expect(error?.message).toBe('No access token');
    }));
  });

  describe('renewing an access token about to expire', () => {
    function jwtExpiringIn(seconds: number) {
      const exp = Math.floor(Date.now() / 1000) + seconds;
      return `e30.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.sig`;
    }

    it('keeps an access token valid for longer', async () => {
      const token = jwtExpiringIn(600);
      globalStorageService.getItem.and.returnValue(token);

      expect(await service.connectionParams()).toEqual({
        Authorization: `Bearer ${token}`,
      });
      expect(authenticationService.refreshLogin).not.toHaveBeenCalled();
    });

    it('renews an access token about to expire', async () => {
      globalStorageService.getItem.and.returnValue(jwtExpiringIn(30));
      authenticationService.refreshLogin.and.returnValue(
        of({ accessToken: 'renewed' })
      );

      expect(await service.connectionParams()).toEqual({
        Authorization: 'Bearer renewed',
      });
    });

    it('renews an expired access token', async () => {
      globalStorageService.getItem.and.returnValue(jwtExpiringIn(-30));
      authenticationService.refreshLogin.and.returnValue(
        of({ accessToken: 'renewed' })
      );

      expect(await service.connectionParams()).toEqual({
        Authorization: 'Bearer renewed',
      });
    });

    it('falls back to the stored access token if renewing fails', async () => {
      const token = jwtExpiringIn(30);
      globalStorageService.getItem.and.returnValue(token);
      authenticationService.refreshLogin.and.returnValue(
        throwError(() => new Error())
      );

      expect(await service.connectionParams()).toEqual({
        Authorization: `Bearer ${token}`,
      });
    });
  });
});
