import { Injectable, inject, signal, untracked } from '@angular/core';
import {
  isStepBefore,
  nextStep,
  onboardingRoomKey,
  onboardingTipCandidates,
  OnboardingFacts,
  OnboardingRoomState,
  OnboardingState,
  OnboardingStep,
  OnboardingTip,
  stepForFacts,
} from '@app/core/models/onboarding';
import {
  GlobalStorageService,
  STORAGE_KEYS,
} from '@app/core/services/util/global-storage.service';
import { OnboardingFeature } from '@gql/generated/graphql';

/**
 * Keeps track of the tip chain a room created from the start page shows its
 * owner.
 * Steps only move forward: pages report what they know about the feature,
 * and a tip shows while its condition is unmet.
 */
@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly globalStorageService = inject(GlobalStorageService);

  private readonly state = signal<OnboardingState>(this.load());

  roomState(roomId: string): OnboardingRoomState | undefined {
    return this.state()[onboardingRoomKey(roomId)];
  }

  /** The tips that may show now, in order of preference. */
  tipCandidates(roomId: string): OnboardingTip[] {
    const roomState = this.roomState(roomId);
    return roomState ? onboardingTipCandidates(roomState) : [];
  }

  /** Called by the start page before it opens the room it set up. */
  start(roomId: string, feature: OnboardingFeature) {
    this.save({
      ...this.state(),
      [onboardingRoomKey(roomId)]: { feature, step: OnboardingStep.OPEN },
    });
  }

  /**
   * Facts about another feature than the one onboarded are ignored.
   * Pages report from effects, which must not track the state they move.
   */
  report(roomId: string, feature: OnboardingFeature, facts: OnboardingFacts) {
    untracked(() => {
      if (this.roomState(roomId)?.feature !== feature) {
        return;
      }
      const step = stepForFacts(feature, facts);
      if (step) {
        this.moveTo(roomId, step);
      }
    });
  }

  /**
   * Moves past a step, on a click on its target or the tip's action, which
   * clicks the target too.
   * Past the last step, onboarding ends.
   */
  advance(roomId: string, step: OnboardingStep) {
    const roomState = this.roomState(roomId);
    if (!roomState) {
      return;
    }
    const next = nextStep(roomState.feature, step);
    if (next) {
      this.moveTo(roomId, next);
    } else {
      this.finish(roomId);
    }
  }

  /**
   * Ends onboarding once the overview is back in view after the first
   * response, however the visitor got there.
   */
  overviewOpened(roomId: string) {
    untracked(() => {
      if (this.roomState(roomId)?.step === OnboardingStep.BACK) {
        this.finish(roomId);
      }
    });
  }

  finish(roomId: string) {
    const remaining = { ...this.state() };
    delete remaining[onboardingRoomKey(roomId)];
    this.save(remaining);
  }

  private moveTo(roomId: string, step: OnboardingStep) {
    const roomState = this.roomState(roomId);
    if (roomState && isStepBefore(roomState.feature, roomState.step, step)) {
      this.save({
        ...this.state(),
        [onboardingRoomKey(roomId)]: { ...roomState, step },
      });
    }
  }

  private load(): OnboardingState {
    const stored = this.globalStorageService.getItem(STORAGE_KEYS.ONBOARDING);
    return stored && typeof stored === 'object' ? stored : {};
  }

  private save(state: OnboardingState) {
    this.state.set(state);
    if (Object.keys(state).length > 0) {
      this.globalStorageService.setItem(STORAGE_KEYS.ONBOARDING, state);
    } else {
      this.globalStorageService.removeItem(STORAGE_KEYS.ONBOARDING);
    }
  }
}
