import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import {
  AuthenticationProviderRole,
  AuthenticationProviderType,
} from '@app/core/models/api-config';
import { ApiConfigService } from '@app/core/services/http/api-config.service';
import { AuthenticationService } from '@app/core/services/http/authentication.service';
import { EventService } from '@app/core/services/util/event.service';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import { RoutingService } from '@app/core/services/util/routing.service';
import {
  CreateOnboardingRoomGql,
  CreateRoomGql,
  OnboardingFeature,
} from '@gql/generated/graphql';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { NEVER, of, throwError } from 'rxjs';
import { StartPageComponent } from './start-page.component';

describe('StartPageComponent', () => {
  let fixture: ComponentFixture<StartPageComponent>;
  let component: StartPageComponent;
  let authenticationService: jasmine.SpyObj<AuthenticationService>;
  let createOnboardingRoom: jasmine.SpyObj<CreateOnboardingRoomGql>;
  let createRoom: jasmine.SpyObj<CreateRoomGql>;
  let eventService: jasmine.SpyObj<EventService>;
  let onboardingService: jasmine.SpyObj<OnboardingService>;
  let router: jasmine.SpyObj<Router>;
  let routingService: jasmine.SpyObj<RoutingService>;
  let apiConfigService: jasmine.SpyObj<ApiConfigService>;

  const room = { id: 'room-1', shortId: '12345678' };
  const guestProvider = {
    id: 'guest',
    title: 'Guest',
    type: AuthenticationProviderType.ANONYMOUS,
    order: 0,
    allowedRoles: [
      AuthenticationProviderRole.MODERATOR,
      AuthenticationProviderRole.PARTICIPANT,
    ],
  };

  function apiConfig(providers: object[]) {
    return {
      authenticationProviders: providers,
      ui: { onboarding: { templateLanguages: { QUIZ: ['en'] } } },
    };
  }

  function createComponent() {
    fixture = TestBed.createComponent(StartPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  function cards() {
    return fixture.debugElement.queryAll(
      By.css('[data-testid^=start-feature-]')
    );
  }

  beforeEach(() => {
    authenticationService = jasmine.createSpyObj('AuthenticationService', [
      'requireAuthentication',
      'getAuthenticatedUserChanges',
      'getCurrentAuthentication',
      'hasAdminRole',
      'isLoggedIn',
    ]);
    authenticationService.isLoggedIn.and.returnValue(false);
    authenticationService.getCurrentAuthentication.and.returnValue(
      of(undefined) as never
    );
    authenticationService.requireAuthentication.and.returnValue(
      of({ userId: 'user-1' }) as never
    );
    createOnboardingRoom = jasmine.createSpyObj('CreateOnboardingRoomGql', [
      'mutate',
    ]);
    createOnboardingRoom.mutate.and.returnValue(
      of({ data: { createOnboardingRoom: room } }) as never
    );
    createRoom = jasmine.createSpyObj('CreateRoomGql', ['mutate']);
    createRoom.mutate.and.returnValue(
      of({ data: { createRoom: room } }) as never
    );
    eventService = jasmine.createSpyObj('EventService', ['broadcast']);
    onboardingService = jasmine.createSpyObj('OnboardingService', ['start']);
    router = jasmine.createSpyObj('Router', ['navigate', 'navigateByUrl']);
    routingService = jasmine.createSpyObj('RoutingService', ['setRedirect']);
    apiConfigService = jasmine.createSpyObj('ApiConfigService', [
      'getApiConfig$',
    ]);
    apiConfigService.getApiConfig$.and.returnValue(
      of(apiConfig([guestProvider])) as never
    );
    configureTestModule(
      [getTranslocoModule(), StartPageComponent],
      [
        { provide: ApiConfigService, useValue: apiConfigService },
        { provide: AuthenticationService, useValue: authenticationService },
        { provide: CreateOnboardingRoomGql, useValue: createOnboardingRoom },
        { provide: CreateRoomGql, useValue: createRoom },
        { provide: EventService, useValue: eventService },
        { provide: OnboardingService, useValue: onboardingService },
        { provide: Router, useValue: router },
        { provide: RoutingService, useValue: routingService },
      ]
    );
    createComponent();
  });

  it('offers the features available in the configuration', () => {
    expect(component.features()).toEqual([
      OnboardingFeature.Quiz,
      OnboardingFeature.Qna,
      OnboardingFeature.LiveFeedback,
    ]);
    expect(cards().length).toBe(3);
  });

  it('creates an onboarding room and opens it with the feature', () => {
    cards()[1].nativeElement.click();
    expect(authenticationService.requireAuthentication).toHaveBeenCalled();
    expect(createOnboardingRoom.mutate).toHaveBeenCalledWith({
      variables: {
        input: {
          feature: OnboardingFeature.Qna,
          language: 'en',
          name: jasmine.any(String),
        },
      },
    });
    expect(eventService.broadcast).toHaveBeenCalledOnceWith(
      'OnboardingRoomCreated',
      { id: room.id, shortId: room.shortId, feature: OnboardingFeature.Qna }
    );
    expect(onboardingService.start).toHaveBeenCalledOnceWith(
      room.id,
      OnboardingFeature.Qna
    );
    expect(router.navigate).toHaveBeenCalledWith(['edit', room.shortId]);
  });

  function press(card: HTMLElement, type: 'keydown' | 'keyup', key: string) {
    const event = new KeyboardEvent(type, { key, cancelable: true });
    card.dispatchEvent(event);
    return event;
  }

  it('opens a feature with Enter on key down', () => {
    press(cards()[0].nativeElement, 'keydown', 'Enter');
    expect(createOnboardingRoom.mutate).toHaveBeenCalledTimes(1);
    press(cards()[0].nativeElement, 'keyup', 'Enter');
    expect(createOnboardingRoom.mutate).toHaveBeenCalledTimes(1);
  });

  it('opens a feature with Space on key up without scrolling', () => {
    const card = cards()[2].nativeElement;
    const down = press(card, 'keydown', ' ');
    expect(down.defaultPrevented).toBeTrue();
    expect(createOnboardingRoom.mutate).not.toHaveBeenCalled();
    press(card, 'keyup', ' ');
    expect(createOnboardingRoom.mutate).toHaveBeenCalledOnceWith({
      variables: {
        input: jasmine.objectContaining({
          feature: OnboardingFeature.LiveFeedback,
        }),
      },
    });
  });

  it('ignores keys while a room is set up', () => {
    createOnboardingRoom.mutate.and.returnValue(NEVER);
    component.start(OnboardingFeature.Qna);
    fixture.detectChanges();
    press(cards()[0].nativeElement, 'keydown', 'Enter');
    press(cards()[0].nativeElement, 'keyup', ' ');
    expect(createOnboardingRoom.mutate).toHaveBeenCalledTimes(1);
  });

  it('creates an empty room when skipped', () => {
    fixture.debugElement
      .query(By.css('[data-testid=start-skip]'))
      .nativeElement.click();
    expect(createRoom.mutate).toHaveBeenCalled();
    expect(createOnboardingRoom.mutate).not.toHaveBeenCalled();
    expect(onboardingService.start).not.toHaveBeenCalled();
    expect(eventService.broadcast).toHaveBeenCalledOnceWith(
      'OnboardingRoomCreated',
      { id: room.id, shortId: room.shortId, feature: null }
    );
    expect(router.navigate).toHaveBeenCalledWith(['edit', room.shortId]);
  });

  it('disables all choices while a room is set up', () => {
    createOnboardingRoom.mutate.and.returnValue(NEVER);
    component.start(OnboardingFeature.Qna);
    component.start(OnboardingFeature.LiveFeedback);
    fixture.detectChanges();
    expect(createOnboardingRoom.mutate).toHaveBeenCalledTimes(1);
    expect(
      cards().every(
        (c) => c.nativeElement.getAttribute('aria-disabled') === 'true'
      )
    ).toBeTrue();
  });

  it('shows an error and retries the same choice', () => {
    createOnboardingRoom.mutate.and.returnValue(
      throwError(() => new Error('failed'))
    );
    component.start(OnboardingFeature.Quiz);
    fixture.detectChanges();
    expect(component.failed()).toBeTrue();
    expect(fixture.debugElement.query(By.css('[role=alert]'))).toBeTruthy();

    createOnboardingRoom.mutate.and.returnValue(
      of({ data: { createOnboardingRoom: room } }) as never
    );
    component.retry();
    expect(createOnboardingRoom.mutate).toHaveBeenCalledTimes(2);
    expect(onboardingService.start).toHaveBeenCalledOnceWith(
      room.id,
      OnboardingFeature.Quiz
    );
    expect(router.navigate).toHaveBeenCalledWith(['edit', room.shortId]);
  });

  it('fails when no account can be created', () => {
    authenticationService.requireAuthentication.and.returnValue(of(undefined));
    component.start(OnboardingFeature.Qna);
    expect(component.failed()).toBeTrue();
    expect(createOnboardingRoom.mutate).not.toHaveBeenCalled();
  });

  describe('room creation rights', () => {
    it('lets guests create a room where they may', () => {
      expect(router.navigateByUrl).not.toHaveBeenCalled();
    });

    it('sends to the login without guest accounts', () => {
      apiConfigService.getApiConfig$.and.returnValue(
        of(apiConfig([])) as never
      );
      createComponent();
      expect(routingService.setRedirect).toHaveBeenCalledWith('/start');
      expect(router.navigateByUrl).toHaveBeenCalledWith('login');
    });

    it('sends to the login if guests may not create rooms', () => {
      apiConfigService.getApiConfig$.and.returnValue(
        of(
          apiConfig([
            {
              ...guestProvider,
              allowedRoles: [AuthenticationProviderRole.PARTICIPANT],
            },
          ])
        ) as never
      );
      createComponent();
      expect(router.navigateByUrl).toHaveBeenCalledWith('login');
    });

    it('lets a verified user create a room without guest accounts', () => {
      apiConfigService.getApiConfig$.and.returnValue(
        of(apiConfig([])) as never
      );
      authenticationService.getCurrentAuthentication.and.returnValue(
        of({ userId: 'user-1', verified: true }) as never
      );
      createComponent();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
    });
  });
});
