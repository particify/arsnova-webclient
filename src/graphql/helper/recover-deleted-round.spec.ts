import {
  ApolloClient,
  ApolloLink,
  CombinedGraphQLErrors,
  InMemoryCache,
  gql,
} from '@apollo/client';
import {
  QuestionnaireChoiceRoundStatsByRoundIdDocument,
  QuestionnaireContentByIdDocument,
} from '@gql/generated/graphql';
import { Subject, delay, from, of } from 'rxjs';
import {
  recoverFromDeletedRound,
  recoverOnRoundNotFound,
} from './recover-deleted-round';

const ROUNDS = gql`
  query Rounds($contentId: UUID!) {
    questionnaireRoundsByContentId(contentId: $contentId) {
      id
    }
  }
`;

function notFound() {
  return new CombinedGraphQLErrors({
    errors: [
      {
        message: 'Round not found',
        extensions: { classification: 'NOT_FOUND' },
      },
    ],
  });
}

describe('recoverOnRoundNotFound', () => {
  let client: ApolloClient;
  let operations: string[];

  beforeEach(() => {
    operations = [];
    client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink((operation) => {
        operations.push(operation.operationName!);
        return of({
          data:
            operation.operationName === 'Rounds'
              ? { questionnaireRoundsByContentId: [] }
              : {
                  questionnaireContentById: {
                    __typename: 'Content',
                    id: 'c-1',
                  },
                },
        }) as never;
      }),
    });
    client.cache.writeQuery({
      query: ROUNDS,
      variables: { contentId: 'c-1' },
      data: {
        questionnaireRoundsByContentId: [{ __typename: 'Round', id: 'r-1' }],
      },
    });
  });

  function push(result: unknown) {
    const results$ = new Subject<unknown>();
    const passed: unknown[] = [];
    results$
      .pipe(recoverOnRoundNotFound(client))
      .subscribe((r) => passed.push(r));
    results$.next(result);
    return passed;
  }

  function cachedRounds() {
    return client.cache.readQuery({
      query: ROUNDS,
      variables: { contentId: 'c-1' },
    });
  }

  it('forgets the rounds once a round is not found', () => {
    push({ data: undefined, error: notFound() });

    expect(cachedRounds()).toBeNull();
  });

  it('passes the result on', () => {
    const result = { data: undefined, error: notFound() };

    expect(push(result)).toEqual([result]);
  });

  it('keeps the rounds on other errors', () => {
    push({
      data: undefined,
      error: new CombinedGraphQLErrors({
        errors: [
          { message: 'Forbidden', extensions: { classification: 'FORBIDDEN' } },
        ],
      }),
    });

    expect(cachedRounds()).not.toBeNull();
  });

  it('keeps the rounds on results', () => {
    push({ data: { stats: {} } });

    expect(cachedRounds()).not.toBeNull();
  });

  it('reloads the watched contents, which reference the new rounds', async () => {
    const watched = client
      .watchQuery({
        query: QuestionnaireContentByIdDocument,
        variables: { id: 'c-1' },
      })
      .subscribe(() => {});
    await new Promise((resolve) => setTimeout(resolve));
    operations = [];

    await recoverFromDeletedRound(client);

    expect(operations).toEqual(['QuestionnaireContentById']);
    watched.unsubscribe();
  });

  it('recovers once for errors arriving together', async () => {
    const watched = client
      .watchQuery({
        query: QuestionnaireContentByIdDocument,
        variables: { id: 'c-1' },
      })
      .subscribe(() => {});
    await new Promise((resolve) => setTimeout(resolve));
    operations = [];

    await Promise.all([
      recoverFromDeletedRound(client),
      recoverFromDeletedRound(client),
    ]);

    expect(operations).toEqual(['QuestionnaireContentById']);
    watched.unsubscribe();
  });
});

describe('recoverOnRoundNotFound on a deleted round still on screen', () => {
  let client: ApolloClient;
  let operations: string[];
  let deleted: boolean;

  beforeEach(() => {
    operations = [];
    deleted = false;
    client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink((operation) => {
        operations.push(operation.operationName!);
        const result = deleted
          ? { errors: notFound().errors }
          : {
              data: {
                questionnaireChoiceRoundStatsByRoundId: {
                  __typename: 'ChoiceContentRoundStats',
                  selectionCounts: [3, 1],
                },
              },
            };
        // Answered after a recovery has settled, so that a request caused by
        // it could not share it.
        return of(result).pipe(delay(10)) as never;
      }),
    });
  });

  it('recovers once without requesting the round again', async () => {
    const refetchQueries = spyOn(client, 'refetchQueries').and.callThrough();
    const updates$ = new Subject<unknown>();
    const watched = [
      from(
        client.watchQuery({
          query: QuestionnaireChoiceRoundStatsByRoundIdDocument,
          variables: { roundId: 'r-1' },
          fetchPolicy: 'cache-and-network',
        })
      )
        .pipe(recoverOnRoundNotFound(client))
        .subscribe(() => {}),
      updates$.pipe(recoverOnRoundNotFound(client)).subscribe(() => {}),
    ];
    await new Promise((resolve) => setTimeout(resolve, 20));
    operations = [];

    deleted = true;
    updates$.next({ data: undefined, error: notFound() });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(operations).toEqual([]);
    expect(refetchQueries).toHaveBeenCalledTimes(1);
    watched.forEach((subscription) => subscription.unsubscribe());
  });
});
