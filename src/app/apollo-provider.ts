import { inject } from '@angular/core';
import {
  ApolloLink,
  CombinedGraphQLErrors,
  InMemoryCache,
  ServerError,
} from '@apollo/client/core';
import { ErrorLink } from '@apollo/client/link/error';
import { relayStylePagination } from '@apollo/client/utilities';
import {
  AdvancedSnackBarTypes,
  NotificationService,
} from '@app/core/services/util/notification.service';
import { environment } from '@environments/environment';
import { TranslocoService } from '@jsverse/transloco';
import { provideApollo } from 'apollo-angular';
import { HttpLink } from 'apollo-angular/http';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { createClient } from 'graphql-ws';
import { OperationTypeNode } from 'graphql';
import {
  EMPTY,
  Observable,
  catchError,
  from,
  switchMap,
  throwError,
} from 'rxjs';
import {
  GlobalStorageService,
  STORAGE_KEYS,
} from './core/services/util/global-storage.service';
import {
  GraphQlConnectionService,
  waitBeforeRetry,
} from './core/services/util/graphql-connection.service';

const TOKEN_TIMEOUT = 1000;
const TOKEN_INTERVAL = 200;

function isFinalWsAuthFailure(
  operation: ApolloLink.Operation,
  connectionService: GraphQlConnectionService
) {
  return (
    operation.operationType === OperationTypeNode.SUBSCRIPTION &&
    connectionService.isRenewedAuthenticationRejected()
  );
}

export function errorLink(
  notificationService: NotificationService,
  translationService: TranslocoService,
  connectionService: GraphQlConnectionService
) {
  function showUnknownError() {
    notificationService.showAdvanced(
      translationService.translate('errors.something-went-wrong'),
      AdvancedSnackBarTypes.FAILED
    );
  }
  return new ErrorLink(({ error, operation, forward }) => {
    /*
     * Opt-in flag for background polls, which would otherwise raise a snackbar on every tick.
     * It only suppresses the snackbar - the error is still logged so a failing poll stays
     * diagnosable.
     */
    const silentError = operation.getContext().silentError === true;
    if (CombinedGraphQLErrors.is(error)) {
      console.group('GraphQL error(s)');
      error.errors.forEach((e) => {
        console.error(`[/${(e.path ?? []).join('/')}] ${e.message}`);
        if (!environment.production) {
          console.dir(e);
        }
      });
      console.groupEnd();
      forward(operation);
    } else if (isFinalWsAuthFailure(operation, connectionService)) {
      console.log(`Live updates failed: ${error.message}`);
      connectionService.showLiveUpdatesUnavailable();
    } else if (ServerError.is(error)) {
      console.log(`Server error: ${error.message}`);
      if (!silentError) {
        showUnknownError();
      }
    } else if (error) {
      console.log(`Other error: ${error.message}`);
      if (!silentError) {
        showUnknownError();
      }
    }
  });
}

/**
 * Renews the authentication and resubscribes whenever the server has closed
 * the connection over it, since graphql-ws gives up on that. The subscription
 * fails if the server rejects the renewed authentication as well.
 */
export function wsAuthRetryLink(connectionService: GraphQlConnectionService) {
  return new ApolloLink((operation, forward) => {
    const subscribe = (): Observable<ApolloLink.Result> =>
      forward(operation).pipe(
        catchError((error) => {
          if (
            CombinedGraphQLErrors.is(error) ||
            !connectionService.isAuthenticationFailure() ||
            connectionService.isRenewedAuthenticationRejected()
          ) {
            return throwError(() => error);
          }
          return from(connectionService.reauthenticate()).pipe(
            switchMap((reauthenticated) =>
              reauthenticated ? subscribe() : EMPTY
            )
          );
        })
      );
    return subscribe();
  });
}

function waitForAccessToken(
  globalStorageService: GlobalStorageService
): Promise<string | null> {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      const token = globalStorageService.getItem(STORAGE_KEYS.ACCESS_TOKEN);
      if (token) {
        resolve(token);
        return;
      }
      if (Date.now() - start >= TOKEN_TIMEOUT) {
        resolve(null);
        return;
      }
      setTimeout(check, TOKEN_INTERVAL);
    };
    check();
  });
}

export const apolloProvider = provideApollo(() => {
  const connectionService = inject(GraphQlConnectionService);
  const globalStorageService = inject(GlobalStorageService);
  const httpLink = inject(HttpLink);
  const ws = new GraphQLWsLink(
    createClient({
      url: '/api/graphql/ws',
      retryAttempts: Infinity,
      retryWait: waitBeforeRetry,
      // By default, graphql-ws only retries after a closure, but a failed
      // attempt to connect is reported as an error first. Closures it considers
      // fatal are not retried either way.
      shouldRetry: () => true,
      on: {
        connected: (_socket, _payload, wasRetry) => {
          console.log('GraphQLWsLink connected');
          connectionService.handleConnected(wasRetry);
        },
        closed: (event) => {
          console.log('GraphQLWsLink closed');
          connectionService.handleClosed(event);
        },
      },
      connectionParams: async () => {
        const token = await waitForAccessToken(globalStorageService);
        return {
          Authorization: `Bearer ${token}`,
        };
      },
    })
  );
  const notificationService = inject(NotificationService);
  const translationService = inject(TranslocoService);
  return {
    link: ApolloLink.from([
      errorLink(notificationService, translationService, connectionService),
      ApolloLink.split(
        ({ operationType }) => {
          return operationType === OperationTypeNode.SUBSCRIPTION;
        },
        ApolloLink.from([wsAuthRetryLink(connectionService), ws]),
        httpLink.create({ uri: '/api/graphql' })
      ),
    ]),
    cache: new InMemoryCache({
      typePolicies: {
        Query: {
          fields: {
            adminViolationReportsByDecided: relayStylePagination(['decided']),
            users: relayStylePagination(),
            rooms: relayStylePagination(),
            roomMemberships: relayStylePagination(),
            qnas: relayStylePagination(),
            qnaPostsByQnaId: relayStylePagination(),
            questionnaires: relayStylePagination(),
            questionnaireContents: relayStylePagination(),
          },
        },
        RoomMember: {
          keyFields: ['user', ['id']],
        },
      },
    }),
    devtools: {
      enabled: true,
    },
  };
});
