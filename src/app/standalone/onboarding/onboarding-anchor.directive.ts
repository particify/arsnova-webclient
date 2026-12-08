import { Directive, ElementRef, effect, inject, input } from '@angular/core';
import {
  controlOf,
  OnboardingAnchorsService,
} from '@app/core/services/util/onboarding-anchors.service';

/**
 * Marks an element an onboarding tip can point at.
 * An empty key registers nothing, so components can pass a key through.
 */
@Directive({
  selector: '[appOnboardingAnchor]',
  host: {
    '(click)': 'onClick()',
  },
})
export class OnboardingAnchorDirective {
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly anchors = inject(OnboardingAnchorsService);

  readonly appOnboardingAnchor = input<string | undefined>();
  /**
   * Replaces clicking the anchored control when a tip's action is used, for
   * controls that only lead to what the tip offers, such as a menu.
   * Using such a control does not count as using the anchor: what it leads to
   * reports that through {@link OnboardingAnchorsService.notifyClick}.
   */
  readonly appOnboardingAnchorActivate = input<() => void>();

  constructor() {
    effect((onCleanup) => {
      const key = this.appOnboardingAnchor();
      if (key) {
        onCleanup(
          this.anchors.register(key, this.elementRef.nativeElement, () =>
            this.activate()
          )
        );
      }
    });
  }

  /**
   * Does what using the control does.
   * On a component host, that is its first control rather than the host,
   * which has no behaviour of its own.
   */
  activate() {
    const handler = this.appOnboardingAnchorActivate();
    if (handler) {
      handler();
      return;
    }
    const host = this.elementRef.nativeElement;
    (controlOf(host) ?? host).click();
  }

  onClick() {
    const key = this.appOnboardingAnchor();
    if (key && !this.appOnboardingAnchorActivate()) {
      this.anchors.notifyClick(key);
    }
  }
}
