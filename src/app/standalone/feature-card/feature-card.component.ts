import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { RouterModule } from '@angular/router';
import { CoreModule } from '@app/core/core.module';
import { OnboardingAnchorDirective } from '@app/standalone/onboarding/onboarding-anchor.directive';

@Component({
  imports: [CoreModule, OnboardingAnchorDirective, RouterModule],
  selector: 'app-feature-card',
  templateUrl: './feature-card.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./feature-card.component.scss'],
})
export class FeatureCardComponent {
  @Input({ required: true }) feature!: string;
  @Input({ required: true }) description!: string;
  @Input({ required: true }) icon!: string;
  @Input() url?: string;
  @Input() hotkey?: string;
  @Input() clickable = false;
  @Input() fillFeatureAction = false;
  @Input() countHint?: string;
  @Input() color?: string;
  @Input() stateText?: string;
  /** Lets an onboarding tip point at the button opening the feature. */
  @Input() tipAnchor?: string;
}
