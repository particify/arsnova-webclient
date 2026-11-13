import { ApolloCache } from '@apollo/client';
import { RoundFragment } from '@gql/generated/graphql';

export function setActiveRound(cache: ApolloCache, round: RoundFragment) {
  if (!round.contentId) {
    return;
  }
  cache.modify({
    id: cache.identify({ __typename: 'Content', id: round.contentId }),
    fields: {
      activeRound: (_, { toReference }) => toReference(round, true),
    },
  });
}
