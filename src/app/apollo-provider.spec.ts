import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  gql,
} from '@apollo/client/core';
import { GraphQlConnectionService } from '@app/core/services/util/graphql-connection.service';
import { NotificationService } from '@app/core/services/util/notification.service';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, firstValueFrom, of, throwError, toArray } from 'rxjs';
import { errorLink, wsAuthRetryLink } from './apollo-provider';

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
