import { ApolloCache } from '@apollo/client';

/**
 * Removes the cached stats of a round from every `*RoundStatsByRoundId`
 * query, whatever the content format, so watching results refetch them.
 */
export function evictRoundStats(cache: ApolloCache, roundId: string) {
  cache.modify({
    id: 'ROOT_QUERY',
    fields: (value, { fieldName, storeFieldName, DELETE }) =>
      fieldName.endsWith('RoundStatsByRoundId') &&
      storeFieldName.includes(`"${roundId}"`)
        ? DELETE
        : value,
  });
}

/**
 * Forgets the rounds lists of every content, so watching views reload them
 * once rounds have been replaced, e.g. by a reset.
 *
 * Round stats and rounds stay: evicting the stats of a deleted round would
 * make the view still watching them request that round again, and contents
 * keep referencing their rounds until they are reloaded.
 */
export function evictRoundLists(cache: ApolloCache) {
  cache.evict({
    id: 'ROOT_QUERY',
    fieldName: 'questionnaireRoundsByContentId',
  });
}
