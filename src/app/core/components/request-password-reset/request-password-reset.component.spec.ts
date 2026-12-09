import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RequestPasswordResetComponent } from './request-password-reset.component';
import { Router } from '@angular/router';
import { ChallengeService } from '@app/core/services/challenge.service';
import {
  AdvancedSnackBarTypes,
  NotificationService,
} from '@app/core/services/util/notification.service';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { configureTestModule } from '@testing/test.setup';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { RequestUserPasswordResetGql } from '@gql/generated/graphql';

describe('RequestPasswordResetComponent', () => {
  let fixture: ComponentFixture<RequestPasswordResetComponent>;
  let component: RequestPasswordResetComponent;
  let requestPasswordReset: jasmine.Spy;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let router: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    requestPasswordReset = jasmine.createSpy('mutate');
    const challengeService = jasmine.createSpyObj('ChallengeService', [
      'authenticateByChallenge',
    ]);
    challengeService.authenticateByChallenge.and.returnValue(of('token'));
    notificationService = jasmine.createSpyObj('NotificationService', [
      'showAdvanced',
    ]);
    router = jasmine.createSpyObj('Router', ['navigate']);

    await configureTestModule(
      [
        BrowserAnimationsModule,
        getTranslocoModule(),
        RequestPasswordResetComponent,
      ],
      [
        { provide: ChallengeService, useValue: challengeService },
        {
          provide: RequestUserPasswordResetGql,
          useValue: { mutate: requestPasswordReset },
        },
        { provide: NotificationService, useValue: notificationService },
        { provide: Router, useValue: router },
      ]
    ).compileComponents();

    // The component reads the state the router sets on navigation.
    history.replaceState({}, '');
    fixture = TestBed.createComponent(RequestPasswordResetComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.usernameFormControl.setValue('mail@example.com');
  });

  it('should navigate to the code entry after a successful request', () => {
    requestPasswordReset.and.returnValue(
      of({ data: { requestUserPasswordReset: true } })
    );

    component.resetPassword();

    expect(router.navigate).toHaveBeenCalledWith([
      'password-reset',
      'mail@example.com',
    ]);
    expect(component.formDisabled).toBeFalse();
  });

  it('should re-enable the form and show a message if the request fails', () => {
    requestPasswordReset.and.returnValue(
      throwError(() => new Error('Request failed'))
    );

    component.resetPassword();

    expect(component.formDisabled).toBeFalse();
    expect(notificationService.showAdvanced).toHaveBeenCalledOnceWith(
      'password-reset.request-failed',
      AdvancedSnackBarTypes.FAILED
    );
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
