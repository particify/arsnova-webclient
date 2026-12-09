import {
  Component,
  Input,
  OnDestroy,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { AbstractLiveFeedbackPageComponent } from '@app/common/abstract/abstract-live-feedback-page';
import {
  HotkeyAction,
  HotkeyDirective,
} from '@app/core/directives/hotkey.directive';
import { FeedbackMessageType } from '@app/core/models/messages/feedback-message-type';
import { UserRole } from '@app/core/models/user-roles.enum';
import { FormService } from '@app/core/services/util/form.service';
import { Message } from '@stomp/stompjs';
import { takeUntil } from 'rxjs';
import { AutofocusDirective } from '@app/core/directives/autofocus.directive';
import { LoadingIndicatorComponent } from '@app/standalone/loading-indicator/loading-indicator.component';
import { BaseCardComponent } from '@app/standalone/base-card/base-card.component';
import { FlexModule } from '@angular/flex-layout';
import { LiveFeedbackComponent } from '@app/standalone/live-feedback/live-feedback.component';
import { NgClass, AsyncPipe } from '@angular/common';
import { ExtendedModule } from '@angular/flex-layout/extended';
import { MatButton } from '@angular/material/button';
import { TrackInteractionDirective } from '@app/core/directives/track-interaction.directive';
import { DisableFormDirective } from '@app/core/directives/disable-form.directive';
import { AnswerCountComponent } from '@app/standalone/answer-count/answer-count.component';
import { LoadingButtonComponent } from '@app/standalone/loading-button/loading-button.component';
import { A11yIntroPipe } from '@app/core/pipes/a11y-intro.pipe';
import { TranslocoPipe } from '@jsverse/transloco';
import { RoomSettings } from '@app/core/models/room-settings';
import { OnboardingAnchor } from '@app/core/models/onboarding';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import { OnboardingAnchorDirective } from '@app/standalone/onboarding/onboarding-anchor.directive';
import { OnboardingFeature } from '@gql/generated/graphql';

@Component({
  selector: 'app-live-feedback-page',
  templateUrl: './live-feedback-page.component.html',
  styleUrls: ['./live-feedback-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    AutofocusDirective,
    LoadingIndicatorComponent,
    BaseCardComponent,
    FlexModule,
    LiveFeedbackComponent,
    NgClass,
    ExtendedModule,
    MatButton,
    TrackInteractionDirective,
    DisableFormDirective,
    HotkeyDirective,
    AnswerCountComponent,
    LoadingButtonComponent,
    AsyncPipe,
    A11yIntroPipe,
    TranslocoPipe,
    OnboardingAnchorDirective,
  ],
})
export class LiveFeedbackPageComponent
  extends AbstractLiveFeedbackPageComponent
  implements OnInit, OnDestroy
{
  private formService = inject(FormService);
  private onboardingService = inject(OnboardingService);

  // Route data input below
  @Input({ required: true }) userRole!: UserRole;

  toggleKey = '1';
  changeKey = '2';

  HotkeyAction = HotkeyAction;
  OnboardingAnchor = OnboardingAnchor;
  /** `isEnabled` defaults to true until the settings are in. */
  private settingsLoaded = false;

  ngOnInit() {
    this.initData();
  }

  ngOnDestroy() {
    this.destroyed$.next();
    this.destroyed$.complete();
  }

  changeType() {
    this.formService.disableForm();
    this.roomSettingsService
      .updateFeedbackType(this.room.id, this.type)
      .pipe(takeUntil(this.destroyed$))
      .subscribe((settings) => {
        this.type = settings.surveyType;
        this.announceType();
        this.formService.enableForm();
      });
  }

  toggle() {
    this.formService.disableForm();
    this.roomSettingsService
      .updateSurveyEnabled(this.room.id, !this.isEnabled)
      .pipe(takeUntil(this.destroyed$))
      .subscribe(
        (settings) => {
          this.updateConfig(settings);
          if (!this.isEnabled) {
            this.updateFeedback([0, 0, 0, 0]);
            this.wsFeedbackService.reset(this.room.id);
          }
          this.formService.enableForm();
        },
        () => {
          this.formService.enableForm();
        }
      );
  }

  isModerator(): boolean {
    return this.userRole === UserRole.MODERATOR;
  }

  private announceType() {
    const type = this.translateService.translate(
      'creator.survey.a11y-type-' + this.type.toLowerCase()
    );
    this.announceService.announce('creator.survey.a11y-selected-type', {
      type: type,
    });
  }

  protected updateConfig(settings: RoomSettings) {
    super.updateConfig(settings);
    this.settingsLoaded = true;
    this.reportOnboarding();
  }

  protected updateFeedback(data: number[]) {
    super.updateFeedback(data);
    this.reportOnboarding();
  }

  /** Live feedback is still on v3, so these hooks go with its v4 port. */
  private reportOnboarding() {
    if (!this.settingsLoaded) {
      return;
    }
    this.onboardingService.report(
      this.room.id,
      OnboardingFeature.LiveFeedback,
      {
        opened: true,
        started: this.isEnabled,
        responded: this.answerCount > 0,
      }
    );
  }

  protected parseIncomingMessage(message: Message) {
    const msg = JSON.parse(message.body);
    const payload = msg.payload;
    const type = msg.type;
    if (type === FeedbackMessageType.CHANGED) {
      this.updateFeedback(payload.values);
    }
  }
}
