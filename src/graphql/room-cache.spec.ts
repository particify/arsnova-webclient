import { TestBed } from '@angular/core/testing';
import {
  RoomByIdDocument,
  RoomByShortIdDocument,
  RoomFocusModeEnabledByIdDocument,
  RoomIdByShortIdDocument,
  RoomLanguageByShortIdDocument,
  RoomStatsByIdDocument,
} from '@gql/generated/graphql';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { configureTestModule } from '@testing/test.setup';
import { Apollo } from 'apollo-angular';

type Cache = Apollo['client']['cache'];
type CachedResult = Parameters<Cache['writeQuery']>[0];

const ROOM_ID = '11111111-2222-3333-4444-555555555555';
const SHORT_ID = '12345678';

const roomDetails = {
  __typename: 'Room' as const,
  id: ROOM_ID,
  shortId: SHORT_ID,
  name: 'Test room',
  description: 'A description',
  descriptionRendered: '<p>A description</p>',
  language: 'en',
  focusModeEnabled: true,
};

describe('Room queries in the Apollo cache', () => {
  let cache: Cache;

  beforeEach(() => {
    configureTestModule([getTranslocoModule()]);
    cache = TestBed.inject(Apollo).client.cache;
  });

  function expectAllReadable(results: CachedResult[]) {
    results.forEach((result) => cache.writeQuery(result));
    for (const { data, query, variables } of results) {
      expect(cache.readQuery({ query, variables })).toEqual(data);
    }
  }

  it('should keep the results of all queries for the same room by ID', () => {
    const variables = { id: ROOM_ID };
    expectAllReadable([
      {
        query: RoomByIdDocument,
        variables,
        data: { roomById: roomDetails },
      },
      {
        query: RoomFocusModeEnabledByIdDocument,
        variables,
        data: {
          roomById: {
            __typename: 'Room',
            id: ROOM_ID,
            focusModeEnabled: true,
          },
        },
      },
      {
        query: RoomStatsByIdDocument,
        variables,
        data: {
          roomById: {
            __typename: 'Room',
            id: ROOM_ID,
            stats: {
              __typename: 'RoomStats',
              id: ROOM_ID,
              activeMemberCount: 42,
            },
          },
        },
      },
    ]);
  });

  it('should keep the results of all queries for the same room by short ID', () => {
    const variables = { shortId: SHORT_ID };
    expectAllReadable([
      {
        query: RoomByShortIdDocument,
        variables,
        data: { roomByShortId: roomDetails },
      },
      {
        query: RoomIdByShortIdDocument,
        variables,
        data: { roomByShortId: { __typename: 'Room', id: ROOM_ID } },
      },
      {
        query: RoomLanguageByShortIdDocument,
        variables,
        data: {
          roomByShortId: { __typename: 'Room', id: ROOM_ID, language: 'en' },
        },
      },
    ]);
  });
});
