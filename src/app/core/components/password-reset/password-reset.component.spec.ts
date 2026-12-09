import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PasswordResetComponent } from './password-reset.component';
import { Router } from '@angular/router';
import { ChallengeService } from '@app/core/services/challenge.service';
import { AuthenticationService } from '@app/core/services/http/authentication.service';
import {
  AdvancedSnackBarTypes,
  NotificationService,
} from '@app/core/services/util/notification.service';
import { PasswordStrengthService } from '@app/core/services/util/password-strength.service';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { configureTestModule } from '@testing/test.setup';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { CombinedGraphQLErrors } from '@apollo/client';
import { NEVER, of, throwError } from 'rxjs';
import { ResetUserPasswordGql } from '@gql/generated/graphql';
import { ErrorCode } from '@gql/helper/handle-operation-error';

describe('PasswordResetComponent', () => {
  let fixture: ComponentFixture<PasswordResetComponent>;
  let component: PasswordResetComponent;
  let resetPassword: jasmine.Spy;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let router: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    resetPassword = jasmine.createSpy('mutate');
    const challengeService = jasmine.createSpyObj('ChallengeService', [
      'authenticateByChallenge',
    ]);
    challengeService.authenticateByChallenge.and.returnValue(of('token'));
    const authenticationService = jasmine.createSpyObj(
      'AuthenticationService',
      ['isLoggedIn']
    );
    authenticationService.isLoggedIn.and.returnValue(false);
    const passwordStrengthService = jasmine.createSpyObj(
      'PasswordStrengthService',
      ['watch']
    );
    passwordStrengthService.watch.and.returnValue(NEVER);
    notificationService = jasmine.createSpyObj('NotificationService', [
      'showAdvanced',
    ]);
    router = jasmine.createSpyObj('Router', ['navigateByUrl']);

    await configureTestModule(
      [BrowserAnimationsModule, getTranslocoModule(), PasswordResetComponent],
      [
        { provide: AuthenticationService, useValue: authenticationService },
        { provide: ChallengeService, useValue: challengeService },
        { provide: ResetUserPasswordGql, useValue: { mutate: resetPassword } },
        { provide: NotificationService, useValue: notificationService },
        { provide: PasswordStrengthService, useValue: passwordStrengthService },
        { provide: Router, useValue: router },
      ]
    ).compileComponents();

    fixture = TestBed.createComponent(PasswordResetComponent);
    fixture.componentRef.setInput('email', 'mail@example.com');
    component = fixture.componentInstance;
    fixture.detectChanges();
    const input = fixture.debugElement.query(By.css('[type="password"]'))
      .nativeElement as HTMLInputElement;
    input.value = 'Correct-Horse-Battery-1';
    input.dispatchEvent(new Event('input'));
  });

  it('should navigate to the login after a successful reset', () => {
    resetPassword.and.returnValue(
      of({ data: { resetUserPassword: { id: 'user-id' } } })
    );

    component.setNewPassword('123456');

    expect(router.navigateByUrl).toHaveBeenCalledWith(
      'login',
      jasmine.anything()
    );
    expect(component.formDisabled).toBeFalse();
  });

  it('should re-enable the form and show a message if the request fails', () => {
    resetPassword.and.returnValue(
      throwError(() => new Error('Request failed'))
    );

    component.setNewPassword('123456');

    expect(component.formDisabled).toBeFalse();
    expect(notificationService.showAdvanced).toHaveBeenCalledOnceWith(
      'password-reset.request-failed',
      AdvancedSnackBarTypes.FAILED
    );
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('should show the reason if the password is rejected', () => {
    resetPassword.and.returnValue(
      throwError(
        () =>
          new CombinedGraphQLErrors({
            errors: [
              {
                message: 'Weak password',
                extensions: { code: ErrorCode.WeakPassword },
              },
            ],
          })
      )
    );

    component.setNewPassword('123456');

    expect(component.formDisabled).toBeFalse();
    expect(notificationService.showAdvanced).toHaveBeenCalledOnceWith(
      'password.password-too-weak',
      AdvancedSnackBarTypes.FAILED
    );
  });
});
