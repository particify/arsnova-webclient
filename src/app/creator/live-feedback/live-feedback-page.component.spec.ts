import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LiveFeedbackType } from '@app/core/models/live-feedback-type.enum';
import { FeedbackMessageType } from '@app/core/models/messages/feedback-message-type';
import { OnboardingStep } from '@app/core/models/onboarding';
import { Room } from '@app/core/models/room';
import { RoomSettings } from '@app/core/models/room-settings';
import { UserRole } from '@app/core/models/user-roles.enum';
import { FeedbackService } from '@app/core/services/http/feedback.service';
import { RoomSettingsService } from '@app/core/services/http/room-settings.service';
import { RoomService } from '@app/core/services/http/room.service';
import { AnnounceService } from '@app/core/services/util/announce.service';
import { FormService } from '@app/core/services/util/form.service';
import {
  GlobalStorageService,
  STORAGE_KEYS,
} from '@app/core/services/util/global-storage.service';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import { WsFeedbackService } from '@app/core/services/websockets/ws-feedback.service';
import { LiveFeedbackPageComponent } from '@app/creator/live-feedback/live-feedback-page.component';
import { OnboardingFeature } from '@gql/generated/graphql';
import { Message } from '@stomp/stompjs';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { NEVER, Observable, of, Subject } from 'rxjs';

describe('LiveFeedbackPageComponent', () => {
  const roomId = '0f8fad5b-d9cb-469f-a165-70867728950e';
  let fixture: ComponentFixture<LiveFeedbackPageComponent>;
  let roomSettingsService: jasmine.SpyObj<RoomSettingsService>;
  let messages: Subject<Message>;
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
    messages = new Subject<Message>();
    const feedbackService = jasmine.createSpyObj('FeedbackService', [
      'startSub',
      'getMessages',
      'get',
      'getAnswerSum',
      'getBarData',
    ]);
    feedbackService.getMessages.and.returnValue(messages);
    feedbackService.get.and.returnValue(of([0, 0, 0, 0]));
    feedbackService.getAnswerSum.and.callFake((data: number[]) =>
      data.reduce((a, b) => a + b, 0)
    );
    feedbackService.getBarData.and.returnValue([]);
    roomSettingsService = jasmine.createSpyObj('RoomSettingsService', [
      'getByRoomId',
      'getRoomSettingsStream',
      'updateSurveyEnabled',
    ]);
    roomSettingsService.getByRoomId.and.returnValue(settings(false));
    roomSettingsService.getRoomSettingsStream.and.returnValue(NEVER);
    configureTestModule(
      [getTranslocoModule(), LiveFeedbackPageComponent],
      [
        { provide: FeedbackService, useValue: feedbackService },
        { provide: RoomSettingsService, useValue: roomSettingsService },
        {
          provide: WsFeedbackService,
          useValue: jasmine.createSpyObj('WsFeedbackService', ['reset']),
        },
        { provide: RoomService, useValue: {} },
        {
          provide: AnnounceService,
          useValue: jasmine.createSpyObj('AnnounceService', ['announce']),
        },
        {
          provide: FormService,
          useValue: jasmine.createSpyObj('FormService', [
            'disableForm',
            'enableForm',
          ]),
        },
      ]
    );
    TestBed.overrideTemplate(LiveFeedbackPageComponent, '');
    TestBed.inject(GlobalStorageService).setItem(STORAGE_KEYS.LANGUAGE, 'en');
    onboardingService = TestBed.inject(OnboardingService);
    onboardingService.start(roomId, OnboardingFeature.LiveFeedback);
    fixture = TestBed.createComponent(LiveFeedbackPageComponent);
    // The page gets the room with the legacy ID, which lacks the dashes.
    fixture.componentRef.setInput(
      'room',
      Room.fromGql(
        { id: roomId, shortId: '12345678', name: 'Room' } as never,
        true
      )
    );
    fixture.componentRef.setInput('userRole', UserRole.OWNER);
    fixture.detectChanges();
  });

  afterEach(() => localStorage.clear());

  function step() {
    return onboardingService.roomState(roomId)?.step;
  }

  it('reports the opened page for the room onboarding started in', () => {
    expect(step()).toBe(OnboardingStep.START);
  });

  it('reports starting live feedback', () => {
    roomSettingsService.updateSurveyEnabled.and.returnValue(settings(true));
    fixture.componentInstance.toggle();
    expect(step()).toBe(OnboardingStep.SHARE);
  });

  it('reports the first vote', () => {
    messages.next({
      body: JSON.stringify({
        type: FeedbackMessageType.CHANGED,
        payload: { values: [1, 0, 0, 0] },
      }),
    } as Message);
    expect(step()).toBe(OnboardingStep.BACK);
  });
});
