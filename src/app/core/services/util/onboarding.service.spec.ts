import { TestBed } from '@angular/core/testing';
import {
  availableOnboardingFeatures,
  OnboardingAnchor,
  OnboardingStep,
} from '@app/core/models/onboarding';
import {
  GlobalStorageService,
  STORAGE_KEYS,
} from '@app/core/services/util/global-storage.service';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import { OnboardingFeature } from '@gql/generated/graphql';
import { configureTestModule } from '@testing/test.setup';

describe('OnboardingService', () => {
  const roomId = 'room1';
  let storage: GlobalStorageService;

  function createService(): OnboardingService {
    return TestBed.inject(OnboardingService);
  }

  function step(service: OnboardingService) {
    return service.roomState(roomId)?.step;
  }

  beforeEach(() => {
    localStorage.clear();
    configureTestModule([], []);
    storage = TestBed.inject(GlobalStorageService);
  });

  afterEach(() => localStorage.clear());

  describe('room IDs', () => {
    const dashed = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const legacy = '0f8fad5bd9cb469fa16570867728950e';

    it('takes reports with the legacy ID for a chain started with dashes', () => {
      const service = createService();
      service.start(dashed, OnboardingFeature.LiveFeedback);
      service.report(legacy, OnboardingFeature.LiveFeedback, {
        opened: true,
      });
      expect(service.roomState(dashed)?.step).toBe(OnboardingStep.START);
      service.advance(legacy, OnboardingStep.START);
      expect(service.roomState(dashed)?.step).toBe(OnboardingStep.SHARE);
    });

    it('treats both forms as the same room', () => {
      const service = createService();
      service.start(legacy, OnboardingFeature.Qna);
      service.report(dashed, OnboardingFeature.Qna, { responded: true });
      expect(service.tipCandidates(legacy)[0].step).toBe(OnboardingStep.BACK);
      service.overviewOpened(dashed);
      expect(service.roomState(legacy)).toBeUndefined();
    });
  });

  describe('storage', () => {
    it('keeps the state across instances', () => {
      createService().start(roomId, OnboardingFeature.Survey);
      expect(storage.getItem(STORAGE_KEYS.ONBOARDING)).toEqual({
        [roomId]: {
          feature: OnboardingFeature.Survey,
          step: OnboardingStep.OPEN,
        },
      });
    });

    it('loads a stored state', () => {
      storage.setItem(STORAGE_KEYS.ONBOARDING, {
        [roomId]: {
          feature: OnboardingFeature.Qna,
          step: OnboardingStep.SHARE,
        },
      });
      expect(step(createService())).toBe(OnboardingStep.SHARE);
    });

    it('removes the item once no room is onboarded', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.finish(roomId);
      expect(storage.getItem(STORAGE_KEYS.ONBOARDING)).toBeNull();
    });
  });

  describe('steps', () => {
    it('moves to the start once the page is opened', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.report(roomId, OnboardingFeature.Qna, { opened: true });
      expect(step(service)).toBe(OnboardingStep.START);
    });

    it('skips ahead when the feature is started elsewhere', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.report(roomId, OnboardingFeature.Qna, { started: true });
      expect(step(service)).toBe(OnboardingStep.SHARE);
    });

    it('asks a live quiz to start its first content', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Quiz);
      service.report(roomId, OnboardingFeature.Quiz, {
        opened: true,
        started: true,
        liveMode: true,
      });
      expect(step(service)).toBe(OnboardingStep.PLAY);
      service.report(roomId, OnboardingFeature.Quiz, {
        started: true,
        liveMode: true,
        played: true,
      });
      expect(step(service)).toBe(OnboardingStep.SHARE);
    });

    it('moves on with a click on Play in a live quiz', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Quiz);
      service.report(roomId, OnboardingFeature.Quiz, {
        opened: true,
        started: true,
        liveMode: true,
      });
      service.advance(roomId, OnboardingStep.PLAY);
      expect(step(service)).toBe(OnboardingStep.SHARE);
    });

    it('moves a quiz from starting on to Play with a click', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Quiz);
      service.report(roomId, OnboardingFeature.Quiz, { opened: true });
      service.advance(roomId, OnboardingStep.START);
      expect(step(service)).toBe(OnboardingStep.PLAY);
    });

    for (const feature of [
      OnboardingFeature.Survey,
      OnboardingFeature.Qna,
      OnboardingFeature.LiveFeedback,
    ]) {
      it(`moves on with a click to start ${feature} before its state is in`, () => {
        const service = createService();
        service.start(roomId, feature);
        service.report(roomId, feature, { opened: true });
        service.advance(roomId, OnboardingStep.START);
        expect(step(service)).toBe(OnboardingStep.SHARE);
        service.report(roomId, feature, { opened: true, started: true });
        expect(step(service)).toBe(OnboardingStep.SHARE);
      });
    }

    it('moves on with a click on the target of the first step', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Quiz);
      service.advance(roomId, OnboardingStep.OPEN);
      expect(step(service)).toBe(OnboardingStep.START);
    });

    it('skips starting a content that publishing has started', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Quiz);
      service.report(roomId, OnboardingFeature.Quiz, {
        opened: true,
        started: true,
        liveMode: true,
        played: true,
      });
      expect(step(service)).toBe(OnboardingStep.SHARE);
      expect(service.tipCandidates(roomId).map((t) => t.anchor)).toEqual([
        OnboardingAnchor.SHARE,
      ]);
    });

    it('skips starting a content outside live mode', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Quiz);
      service.report(roomId, OnboardingFeature.Quiz, {
        started: true,
        liveMode: false,
      });
      expect(step(service)).toBe(OnboardingStep.SHARE);
    });

    it('moves to the last tip on the first response', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Survey);
      service.report(roomId, OnboardingFeature.Survey, { responded: true });
      expect(step(service)).toBe(OnboardingStep.BACK);
    });

    it('never moves back', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.report(roomId, OnboardingFeature.Qna, { started: true });
      service.report(roomId, OnboardingFeature.Qna, { opened: true });
      expect(step(service)).toBe(OnboardingStep.SHARE);
    });

    it('ignores reports about another feature', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.report(roomId, OnboardingFeature.LiveFeedback, {
        responded: true,
      });
      expect(step(service)).toBe(OnboardingStep.OPEN);
    });

    it('waits for a response after sharing', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.report(roomId, OnboardingFeature.Qna, { started: true });
      service.advance(roomId, OnboardingStep.SHARE);
      expect(step(service)).toBe(OnboardingStep.WAIT);
      expect(service.tipCandidates(roomId)).toEqual([]);
    });

    it('leaves the step alone when a fallback tip is advanced', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Survey);
      service.report(roomId, OnboardingFeature.Survey, { opened: true });
      service.advance(roomId, OnboardingStep.OPEN);
      expect(step(service)).toBe(OnboardingStep.START);
    });
  });

  describe('end', () => {
    for (const feature of Object.values(OnboardingFeature)) {
      it(`ends after going back from the ${feature} chain`, () => {
        const service = createService();
        service.start(roomId, feature);
        service.report(roomId, feature, { responded: true });
        expect(step(service)).toBe(OnboardingStep.BACK);
        service.advance(roomId, OnboardingStep.BACK);
        expect(service.roomState(roomId)).toBeUndefined();
        expect(service.tipCandidates(roomId)).toEqual([]);
        expect(storage.getItem(STORAGE_KEYS.ONBOARDING)).toBeNull();
      });
    }

    it('ends once the overview is opened after the first response', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.report(roomId, OnboardingFeature.Qna, { responded: true });
      service.overviewOpened(roomId);
      expect(service.roomState(roomId)).toBeUndefined();
    });

    it('keeps going when the overview is opened before a response', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Qna);
      service.report(roomId, OnboardingFeature.Qna, {
        opened: true,
        started: true,
      });
      service.overviewOpened(roomId);
      expect(step(service)).toBe(OnboardingStep.SHARE);
    });
  });

  describe('tips', () => {
    it('falls back to opening the page while it is not open', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Survey);
      service.report(roomId, OnboardingFeature.Survey, { opened: true });
      const tips = service.tipCandidates(roomId);
      expect(tips.map((t) => t.anchor)).toEqual([
        OnboardingAnchor.SERIES_PUBLISH,
        OnboardingAnchor.SERIES_ROW,
      ]);
      expect(tips.map((t) => t.number)).toEqual([2, 1]);
    });

    it('counts the quiz content start as the second tip', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.Quiz);
      service.report(roomId, OnboardingFeature.Quiz, { started: true });
      const [tip] = service.tipCandidates(roomId);
      expect(tip.number).toBe(2);
      expect(tip.total).toBe(4);
      expect(tip.textKey).toBe('onboarding.tips.quiz.play');
    });

    it('marks only the last tip as last', () => {
      const service = createService();
      service.start(roomId, OnboardingFeature.LiveFeedback);
      expect(service.tipCandidates(roomId)[0].last).toBeFalse();
      service.report(roomId, OnboardingFeature.LiveFeedback, {
        responded: true,
      });
      const [tip] = service.tipCandidates(roomId);
      expect(tip.last).toBeTrue();
      expect(tip.anchor).toBe(OnboardingAnchor.OVERVIEW_NAV);
      expect(tip.textKey).toBe('onboarding.tips.live-feedback.back');
    });
  });

  describe('available features', () => {
    const ui = {
      onboarding: {
        templateLanguages: {
          QUIZ: ['de', 'en'],
          SURVEY: ['de'],
        },
      },
    };

    it('offers template features in the active language or English', () => {
      expect(availableOnboardingFeatures(ui, 'de')).toEqual([
        OnboardingFeature.Survey,
        OnboardingFeature.Quiz,
        OnboardingFeature.Qna,
        OnboardingFeature.LiveFeedback,
      ]);
      expect(availableOnboardingFeatures(ui, 'fr')).toEqual([
        OnboardingFeature.Quiz,
        OnboardingFeature.Qna,
        OnboardingFeature.LiveFeedback,
      ]);
    });

    it('offers only features without templates when none are configured', () => {
      expect(availableOnboardingFeatures({}, 'en')).toEqual([
        OnboardingFeature.Qna,
        OnboardingFeature.LiveFeedback,
      ]);
    });
  });
});
