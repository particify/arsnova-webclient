import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LiveFeedbackType } from '@app/core/models/live-feedback-type.enum';
import { OnboardingStep } from '@app/core/models/onboarding';
import { Room } from '@app/core/models/room';
import { RoomSettings } from '@app/core/models/room-settings';
import { FeedbackService } from '@app/core/services/http/feedback.service';
import { RoomSettingsService } from '@app/core/services/http/room-settings.service';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import { WsFeedbackService } from '@app/core/services/websockets/ws-feedback.service';
import { LiveFeedbackCardComponent } from '@app/standalone/feature-card/live-feedback-card/live-feedback-card.component';
import { OnboardingFeature } from '@gql/generated/graphql';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { Observable, of } from 'rxjs';

describe('LiveFeedbackCardComponent', () => {
  const roomId = '0f8fad5b-d9cb-469f-a165-70867728950e';
  let fixture: ComponentFixture<LiveFeedbackCardComponent>;
  let roomSettingsService: jasmine.SpyObj<RoomSettingsService>;
  let onboardingService: OnboardingService;

  function settings(surveyEnabled: boolean): Observable<RoomSettings> {
    return of({
      id: 'settings-1',
      surveyEnabled,
      surveyType: LiveFeedbackType.FEEDBACK,
    } as RoomSettings);
  }

  beforeEach(() => {
    localStorage.clear();
    const feedbackService = jasmine.createSpyObj('FeedbackService', ['get']);
    feedbackService.get.and.returnValue(of([0, 0, 0, 0]));
    roomSettingsService = jasmine.createSpyObj('RoomSettingsService', [
      'getByRoomId',
      'updateSurveyEnabled',
    ]);
    roomSettingsService.getByRoomId.and.returnValue(settings(false));
    configureTestModule(
      [getTranslocoModule(), LiveFeedbackCardComponent],
      [
        { provide: FeedbackService, useValue: feedbackService },
        { provide: RoomSettingsService, useValue: roomSettingsService },
        {
          provide: WsFeedbackService,
          useValue: jasmine.createSpyObj('WsFeedbackService', ['reset']),
        },
      ]
    );
    TestBed.overrideTemplate(LiveFeedbackCardComponent, '');
    onboardingService = TestBed.inject(OnboardingService);
    onboardingService.start(roomId, OnboardingFeature.LiveFeedback);
  });

  afterEach(() => localStorage.clear());

  function createCard(showControls: boolean) {
    fixture = TestBed.createComponent(LiveFeedbackCardComponent);
    // The card gets the room with the legacy ID, which lacks the dashes.
    fixture.componentRef.setInput(
      'room',
      Room.fromGql(
        { id: roomId, shortId: '12345678', name: 'Room' } as never,
        true
      )
    );
    fixture.componentRef.setInput('description', 'description');
    fixture.componentRef.setInput('showControls', showControls);
    fixture.detectChanges();
  }

  function step() {
    return onboardingService.roomState(roomId)?.step;
  }

  it('reports live feedback started on the card', () => {
    createCard(true);
    expect(step()).toBe(OnboardingStep.OPEN);
    roomSettingsService.updateSurveyEnabled.and.returnValue(settings(true));
    fixture.componentInstance.toggleLiveFeedbackFeature();
    expect(step()).toBe(OnboardingStep.SHARE);
  });

  it('reports live feedback that is already running', () => {
    roomSettingsService.getByRoomId.and.returnValue(settings(true));
    createCard(true);
    expect(step()).toBe(OnboardingStep.SHARE);
  });

  it('reports nothing without controls', () => {
    roomSettingsService.getByRoomId.and.returnValue(settings(true));
    createCard(false);
    expect(step()).toBe(OnboardingStep.OPEN);
  });
});
