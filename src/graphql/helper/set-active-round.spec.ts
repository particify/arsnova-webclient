import { InMemoryCache, gql } from '@apollo/client';
import { RoundFragment } from '@gql/generated/graphql';
import { setActiveRound } from './set-active-round';

const ACTIVE_ROUND = gql`
  fragment ActiveRound on Content {
    id
    activeRound {
      id
      roundNo
    }
  }
`;

function round(id: string, roundNo: number, contentId = 'c-1') {
  return {
    __typename: 'Round',
    id,
    contentId,
    roundNo,
    closed: false,
    started: true,
    answeringEndTime: null,
    answerable: true,
  } as RoundFragment;
}

describe('setActiveRound', () => {
  let cache: InMemoryCache;

  function activeRound(contentId: string) {
    return cache.readFragment<{ activeRound: { id: string; roundNo: number } }>(
      { fragment: ACTIVE_ROUND, id: `Content:${contentId}` }
    )?.activeRound;
  }

  beforeEach(() => {
    cache = new InMemoryCache();
    for (const contentId of ['c-1', 'c-2']) {
      cache.writeFragment({
        fragment: ACTIVE_ROUND,
        data: {
          __typename: 'Content',
          id: contentId,
          activeRound: {
            __typename: 'Round',
            id: `${contentId}-r1`,
            roundNo: 1,
          },
        },
      });
    }
  });

  it('makes the round the active round of its content', () => {
    setActiveRound(cache, round('c-1-r2', 2));

    expect(activeRound('c-1')).toEqual(
      jasmine.objectContaining({ id: 'c-1-r2', roundNo: 2 })
    );
  });

  it('leaves the other contents alone', () => {
    setActiveRound(cache, round('c-1-r2', 2));

    expect(activeRound('c-2')).toEqual(
      jasmine.objectContaining({ id: 'c-2-r1', roundNo: 1 })
    );
  });

  it('caches no content that was not cached before', () => {
    setActiveRound(cache, round('c-3-r2', 2, 'c-3'));

    expect(cache.extract()['Content:c-3']).toBeUndefined();
  });
});
