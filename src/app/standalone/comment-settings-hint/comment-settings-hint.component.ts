import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { FlexModule } from '@angular/flex-layout';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { FormService } from '@app/core/services/util/form.service';
import { LoadingButtonComponent } from '@app/standalone/loading-button/loading-button.component';
import { OnboardingAnchorDirective } from '@app/standalone/onboarding/onboarding-anchor.directive';
import { QnaState } from '@gql/generated/graphql';
import { TranslocoModule, provideTranslocoScope } from '@jsverse/transloco';

@Component({
  imports: [
    CommonModule,
    TranslocoModule,
    FlexModule,
    MatButtonModule,
    MatIconModule,
    LoadingButtonComponent,
    OnboardingAnchorDirective,
  ],
  providers: [provideTranslocoScope('creator')],
  selector: 'app-comment-settings-hint',
  templateUrl: './comment-settings-hint.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./comment-settings-hint.component.scss'],
})
export class CommentSettingsHintComponent {
  private formService = inject(FormService);

  @Input() state = QnaState.Stopped;
  @Input() showToggleButton = false;
  @Input() tipAnchor?: string;

  @Output() toggleButtonClicked = new EventEmitter<void>();

  QnaState = QnaState;

  toggleSettings() {
    this.formService.disableForm();
    this.toggleButtonClicked.emit();
  }
}
