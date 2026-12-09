import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatToolbar } from '@angular/material/toolbar';
import {
  OnboardingStep,
  OnboardingTip,
  onboardingTip,
} from '@app/core/models/onboarding';
import { OnboardingTipComponent } from '@app/standalone/onboarding/onboarding-tip/onboarding-tip.component';
import { OnboardingFeature } from '@gql/generated/graphql';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';

const TOOLBAR_TEXT = 'rgb(200, 0, 0)';
const TIP_ACTION = 'rgb(1, 2, 3)';

/** A tip is inserted next to its target, which may be in the header. */
@Component({
  template: `
    <div
      style="
        --surface: rgb(255, 255, 255);
        --on-surface: rgb(0, 0, 0);
        --palette-primary-200: ${TIP_ACTION};
        --mat-toolbar-container-text-color: ${TOOLBAR_TEXT};
      "
    >
      <app-onboarding-tip id="plain" [tip]="tip"></app-onboarding-tip>
      <mat-toolbar>
        <app-onboarding-tip id="in-toolbar" [tip]="tip"></app-onboarding-tip>
      </mat-toolbar>
    </div>
  `,
  imports: [MatToolbar, OnboardingTipComponent],
})
class TestHostComponent {
  readonly tip = onboardingTip(
    OnboardingFeature.Qna,
    OnboardingStep.SHARE
  ) as OnboardingTip;
}

describe('OnboardingTipComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;

  beforeEach(() => {
    configureTestModule([getTranslocoModule(), TestHostComponent]);
    fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
  });

  function colorOf(tipId: string, button: 'action' | 'dismiss'): string {
    const element = fixture.nativeElement.querySelector(
      `#${tipId} [data-testid=onboarding-tip-${button}]`
    );
    return getComputedStyle(element).color;
  }

  it('keeps its action colour wherever it is inserted', () => {
    expect(colorOf('plain', 'action')).toBe(TIP_ACTION);
    expect(colorOf('in-toolbar', 'action')).toBe(TIP_ACTION);
  });

  it('keeps its dismiss colour wherever it is inserted', () => {
    const plain = colorOf('plain', 'dismiss');
    expect(plain).not.toBe(TOOLBAR_TEXT);
    expect(colorOf('in-toolbar', 'dismiss')).toBe(plain);
  });
});
