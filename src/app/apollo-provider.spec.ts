import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  gql,
} from '@apollo/client/core';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { AuthenticationService } from '@app/core/services/http/authentication.service';
import { GlobalStorageService } from '@app/core/services/util/global-storage.service';
import { GraphQlConnectionService } from '@app/core/services/util/graphql-connection.service';
import { NotificationService } from '@app/core/services/util/notification.service';
import { TranslocoService } from '@jsverse/transloco';
import { Apollo } from 'apollo-angular';
import { createClient } from 'graphql-ws';
import {
  Observable,
  Subject,
  Subscription,
  firstValueFrom,
  of,
  throwError,
  toArray,
} from 'rxjs';
import { errorLink, wsAuthRetryLink, wsClientOptions } from './apollo-provider';

const SUBSCRIPTION = gql`
  subscription Updated {
    updated
  }
`;

describe('wsAuthRetryLink', () => {
  let connectionService: jasmine.SpyObj<GraphQlConnectionService>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let attempts: number;

  beforeEach(() => {
    connectionService = jasmine.createSpyObj('GraphQlConnectionService', [
      'isAuthenticationFailure',
      'isRenewedAuthenticationRejected',
      'reauthenticate',
      'showLiveUpdatesUnavailable',
    ]);
    connectionService.isAuthenticationFailure.and.returnValue(true);
    connectionService.isRenewedAuthenticationRejected.and.returnValue(false);
    connectionService.reauthenticate.and.callFake(async () => {
      connectionService.isRenewedAuthenticationRejected.and.returnValue(true);
      return true;
    });
    notificationService = jasmine.createSpyObj('NotificationService', [
      'showAdvanced',
    ]);
    attempts = 0;
  });

  function socketClosedUnauthorized() {
    return throwError(
      () => new Error('Socket closed with event 4401 Unauthorized')
    );
  }

  function subscribe(failingAttempts: number) {
    const socket = new ApolloLink(() => {
      attempts++;
      return attempts <= failingAttempts
        ? socketClosedUnauthorized()
        : (of({ data: { updated: true } }) as Observable<ApolloLink.Result>);
    });
    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: ApolloLink.from([
        errorLink(
          notificationService,
          { translate: (key: string) => key } as TranslocoService,
          connectionService
        ),
        wsAuthRetryLink(connectionService),
        socket,
      ]),
    });
    return firstValueFrom(
      client.subscribe({ query: SUBSCRIPTION }).pipe(toArray())
    );
  }

  it('resubscribes once the authentication has been renewed', async () => {
    const results = await subscribe(1);

    expect(results).toEqual([{ data: { updated: true } }]);
    expect(attempts).toBe(2);
    expect(connectionService.reauthenticate).toHaveBeenCalledTimes(1);
  });

  it('ends the subscription quietly if the session has ended', async () => {
    connectionService.reauthenticate.and.resolveTo(false);

    const results = await subscribe(1);

    expect(results).toEqual([]);
    expect(attempts).toBe(1);
    expect(notificationService.showAdvanced).not.toHaveBeenCalled();
  });

  it('tells the user once resubscribing has failed as well', async () => {
    const results = await subscribe(2);

    expect(results.length).toBe(1);
    expect(results[0].error).toBeDefined();
    expect(attempts).toBe(2);
    expect(connectionService.showLiveUpdatesUnavailable).toHaveBeenCalled();
    expect(notificationService.showAdvanced).not.toHaveBeenCalled();
  });

  it('leaves other errors alone', async () => {
    connectionService.isAuthenticationFailure.and.returnValue(false);

    const results = await subscribe(1);

    expect(results[0].error).toBeDefined();
    expect(attempts).toBe(1);
    expect(connectionService.reauthenticate).not.toHaveBeenCalled();
    expect(notificationService.showAdvanced).toHaveBeenCalled();
  });
});

interface SentMessage {
  id?: string;
  type: string;
  payload?: unknown;
}

/**
 * Stands in for the browser's WebSocket and is driven by the test as the
 * server. Like in a browser, a closure by the client is reported later.
 */
class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static sockets: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  sent: SentMessage[] = [];
  onopen?: () => void;
  onclose?: (event: { code: number; reason: string }) => void;
  onerror?: (event: Event) => void;
  onmessage?: (event: { data: string }) => void;

  constructor() {
    FakeWebSocket.sockets.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close(code: number, reason: string) {
    if (this.readyState < FakeWebSocket.CLOSING) {
      this.readyState = FakeWebSocket.CLOSING;
      setTimeout(() => this.closeByServer(code, reason));
    }
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  failHandshake() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onerror?.(new Event('error'));
    this.onclose?.({ code: 1006, reason: '' });
  }

  closeByServer(code: number, reason: string) {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code, reason });
  }

  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

describe('GraphQL WebSocket client', () => {
  const OTHER_SUBSCRIPTION = gql`
    subscription Other {
      other
    }
  `;
  const STEP_MS = 100;
  const UPDATE = { data: { updated: true } };
  let accessToken: string | undefined;
  let authenticationService: jasmine.SpyObj<AuthenticationService>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let refetchObservableQueries: jasmine.Spy;
  let client: ApolloClient | undefined;
  let results: { data?: unknown; error?: unknown }[];
  let subscription: Subscription;

  beforeEach(() => {
    FakeWebSocket.sockets = [];
    accessToken = 'token';
    client = undefined;
    results = [];
    authenticationService = jasmine.createSpyObj('AuthenticationService', [
      'handleUnauthorizedError',
    ]);
    authenticationService.handleUnauthorizedError.and.callFake(() => {
      accessToken = 'renewed';
      return of({ accessToken }) as never;
    });
    notificationService = jasmine.createSpyObj('NotificationService', [
      'show',
      'showAdvanced',
    ]);
    notificationService.show.and.returnValue({
      onAction: () => new Subject(),
      afterDismissed: () => new Subject(),
    } as never);
    refetchObservableQueries = jasmine
      .createSpy('refetchObservableQueries')
      .and.resolveTo([]);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Apollo,
          useValue: { client: { refetchObservableQueries } },
        },
        { provide: AuthenticationService, useValue: authenticationService },
        {
          provide: GlobalStorageService,
          useValue: { getItem: () => accessToken },
        },
        { provide: NotificationService, useValue: notificationService },
        {
          provide: TranslocoService,
          useValue: { translate: (key: string) => key },
        },
      ],
    });
  });

  function subscribe(query = SUBSCRIPTION) {
    const connectionService = TestBed.inject(GraphQlConnectionService);
    client ??= new ApolloClient({
      cache: new InMemoryCache(),
      link: ApolloLink.from([
        errorLink(
          notificationService,
          TestBed.inject(TranslocoService),
          connectionService
        ),
        wsAuthRetryLink(connectionService),
        new GraphQLWsLink(
          createClient({
            ...wsClientOptions(connectionService),
            webSocketImpl: FakeWebSocket,
          })
        ),
      ]),
    });
    subscription = client
      .subscribe({ query })
      .subscribe((result) => results.push(result));
    tick();
  }

  function establish(socket: FakeWebSocket) {
    socket.open();
    tick();
    socket.receive({ type: 'connection_ack' });
    tick();
  }

  function waitFor(condition: () => boolean, timeoutMs = 10_000) {
    for (let waited = 0; !condition() && waited < timeoutMs;) {
      tick(STEP_MS);
      waited += STEP_MS;
    }
    expect(condition()).toBeTrue();
  }

  function waitForSocket(count: number) {
    waitFor(() => FakeWebSocket.sockets.length === count);
    return FakeWebSocket.sockets[count - 1];
  }

  function acknowledgeAndPush(socket: FakeWebSocket) {
    socket.receive({ type: 'connection_ack' });
    tick();
    const { id, type } = socket.sent[socket.sent.length - 1];
    expect(type).toBe('subscribe');
    socket.receive({ id, type: 'next', payload: UPDATE });
  }

  function finish() {
    subscription.unsubscribe();
    flush();
  }

  it('retries a failed handshake without failing the subscription', fakeAsync(() => {
    subscribe();
    FakeWebSocket.sockets[0].failHandshake();
    const socket = waitForSocket(2);
    socket.open();
    tick();
    acknowledgeAndPush(socket);
    tick(10_000);

    expect(results).toEqual([UPDATE]);
    expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
    expect(notificationService.showAdvanced).not.toHaveBeenCalled();
    finish();
  }));

  it('does not refetch when connecting anew after releasing the connection', fakeAsync(() => {
    subscribe();
    establish(FakeWebSocket.sockets[0]);
    subscription.unsubscribe();
    tick();
    subscribe();
    establish(waitForSocket(2));
    tick(10_000);

    expect(refetchObservableQueries).not.toHaveBeenCalled();
    finish();
  }));

  it('connects once there is an access token', fakeAsync(() => {
    accessToken = undefined;
    subscribe();
    FakeWebSocket.sockets[0].open();
    const socket = waitForSocket(2);
    socket.open();
    tick(2 * STEP_MS);
    accessToken = 'token';
    waitFor(() => socket.sent.length > 0);
    acknowledgeAndPush(socket);

    expect(FakeWebSocket.sockets[0].sent).toEqual([]);
    expect(socket.sent[0]).toEqual({
      type: 'connection_init',
      payload: { Authorization: 'Bearer token' },
    });
    expect(results).toEqual([UPDATE]);
    expect(
      authenticationService.handleUnauthorizedError
    ).not.toHaveBeenCalled();
    expect(notificationService.showAdvanced).not.toHaveBeenCalled();
    finish();
  }));

  it('renews the authentication once and resubscribes when rejected', fakeAsync(() => {
    subscribe();
    FakeWebSocket.sockets[0].open();
    tick();
    FakeWebSocket.sockets[0].closeByServer(4401, 'Unauthorized');
    const socket = waitForSocket(2);
    socket.open();
    tick();
    acknowledgeAndPush(socket);

    expect(socket.sent[0]).toEqual({
      type: 'connection_init',
      payload: { Authorization: 'Bearer renewed' },
    });
    expect(results).toEqual([UPDATE]);
    expect(authenticationService.handleUnauthorizedError).toHaveBeenCalledTimes(
      1
    );
    expect(notificationService.show).not.toHaveBeenCalled();
    expect(notificationService.showAdvanced).not.toHaveBeenCalled();
    finish();
  }));

  it('renews the authentication once for subscriptions rejected together', fakeAsync(() => {
    subscribe();
    subscribe(OTHER_SUBSCRIPTION);
    establish(FakeWebSocket.sockets[0]);
    FakeWebSocket.sockets[0].closeByServer(4401, 'Unauthorized');
    const socket = waitForSocket(2);
    establish(socket);

    expect(socket.sent.map(({ type }) => type)).toEqual([
      'connection_init',
      'subscribe',
      'subscribe',
    ]);
    expect(results).toEqual([]);
    expect(authenticationService.handleUnauthorizedError).toHaveBeenCalledTimes(
      1
    );
    expect(notificationService.show).not.toHaveBeenCalled();
    finish();
  }));

  it('renews the authentication again when rejected after connecting with the renewed one', fakeAsync(() => {
    subscribe();
    establish(FakeWebSocket.sockets[0]);
    FakeWebSocket.sockets[0].closeByServer(4401, 'Unauthorized');
    const renewed = waitForSocket(2);
    establish(renewed);
    renewed.closeByServer(4401, 'Unauthorized');
    const socket = waitForSocket(3);
    socket.open();
    tick();
    acknowledgeAndPush(socket);

    expect(results).toEqual([UPDATE]);
    expect(authenticationService.handleUnauthorizedError).toHaveBeenCalledTimes(
      2
    );
    expect(notificationService.show).not.toHaveBeenCalled();
    finish();
  }));

  it('offers a reload when rejected again right after renewing', fakeAsync(() => {
    subscribe();
    establish(FakeWebSocket.sockets[0]);
    FakeWebSocket.sockets[0].closeByServer(4401, 'Unauthorized');
    const socket = waitForSocket(2);
    socket.open();
    tick();
    socket.closeByServer(4401, 'Unauthorized');
    tick();

    expect(results.length).toBe(1);
    expect(results[0].error).toBeDefined();
    expect(authenticationService.handleUnauthorizedError).toHaveBeenCalledTimes(
      1
    );
    expect(notificationService.show).toHaveBeenCalledOnceWith(
      'errors.live-updates-unavailable',
      'errors.reload',
      { duration: 0 }
    );
    expect(notificationService.showAdvanced).not.toHaveBeenCalled();
    finish();
  }));
});
