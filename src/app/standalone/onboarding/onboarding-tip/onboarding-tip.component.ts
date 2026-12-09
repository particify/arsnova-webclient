import { Component, computed, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { OnboardingTip } from '@app/core/models/onboarding';
import { TranslocoPipe } from '@jsverse/transloco';

/** The side of the tip its arrow is on, facing the target. */
export type OnboardingTipArrow = 'top' | 'bottom' | 'start' | 'end';

let nextId = 0;

@Component({
  selector: 'app-onboarding-tip',
  templateUrl: './onboarding-tip.component.html',
  styleUrls: ['./onboarding-tip.component.scss'],
  imports: [MatButton, MatIcon, TranslocoPipe],
})
export class OnboardingTipComponent {
  readonly tip = input.required<OnboardingTip>();
  readonly arrow = input<OnboardingTipArrow>('top');

  readonly action = output<void>();
  readonly dismiss = output<void>();

  readonly id = `onboarding-tip-${nextId++}`;
  readonly textKey = computed(() => this.tip().textKey);
  readonly dismissKey = computed(() =>
    this.tip().last ? 'onboarding.tips.close' : 'onboarding.tips.skip'
  );
}
