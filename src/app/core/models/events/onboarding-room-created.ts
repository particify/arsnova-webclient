import { OnboardingFeature } from '@gql/generated/graphql';

/**
 * A room the start page created, with the feature chosen there, or `null`
 * for an empty room.
 * It stands in for `RoomCreated`, so the room is counted once.
 */
export class OnboardingRoomCreated {
  type: string;
  payload: {
    id: string;
    shortId: string;
    feature: OnboardingFeature | null;
  };

  constructor(id: string, shortId: string, feature: OnboardingFeature | null) {
    this.type = 'OnboardingRoomCreated';
    this.payload = {
      id: id,
      shortId: shortId,
      feature: feature,
    };
  }
}
