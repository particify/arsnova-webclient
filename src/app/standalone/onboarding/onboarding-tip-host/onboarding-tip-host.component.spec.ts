import { signal, WritableSignal } from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {
  OnboardingAnchor,
  OnboardingStep,
  OnboardingTip,
  onboardingTip,
} from '@app/core/models/onboarding';
import { OnboardingAnchorsService } from '@app/core/services/util/onboarding-anchors.service';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import {
  arrowOffset,
  OnboardingTipHostComponent,
  SETTLE_DELAY,
} from '@app/standalone/onboarding/onboarding-tip-host/onboarding-tip-host.component';
import { OnboardingFeature } from '@gql/generated/graphql';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';

describe('arrowOffset', () => {
  const tip = new DOMRect(100, 200, 300, 120);

  it('points a tip below or above its target at the target centre', () => {
    const target = new DOMRect(150, 160, 40, 40);
    expect(arrowOffset(target, tip, 'top')).toBe(70);
    expect(arrowOffset(target, tip, 'bottom')).toBe(70);
  });

  it('points a tip beside its target at the target centre', () => {
    const target = new DOMRect(60, 230, 40, 20);
    expect(arrowOffset(target, tip, 'start')).toBe(40);
    expect(arrowOffset(target, tip, 'end')).toBe(40);
  });

  it('keeps the arrow clear of the corners for a target beyond the tip', () => {
    expect(arrowOffset(new DOMRect(0, 160, 20, 20), tip, 'top')).toBe(16);
    expect(arrowOffset(new DOMRect(600, 160, 20, 20), tip, 'top')).toBe(284);
  });
});

describe('OnboardingTipHostComponent', () => {
  const roomId = 'room-1';
  let fixture: ComponentFixture<OnboardingTipHostComponent>;
  let anchors: OnboardingAnchorsService;
  let onboardingService: jasmine.SpyObj<OnboardingService>;
  let candidates: WritableSignal<OnboardingTip[]>;
  let container: HTMLElement;
  let target: HTMLButtonElement;
  let unregister: () => void;

  beforeEach(() => {
    candidates = signal([]);
    unregister = () => undefined;
    onboardingService = jasmine.createSpyObj('OnboardingService', [
      'advance',
      'finish',
      'tipCandidates',
    ]);
    onboardingService.tipCandidates.and.callFake(() => candidates());
    configureTestModule(
      [getTranslocoModule(), OnboardingTipHostComponent],
      [{ provide: OnboardingService, useValue: onboardingService }]
    ).compileComponents();
    fixture = TestBed.createComponent(OnboardingTipHostComponent);
    fixture.componentRef.setInput('roomId', roomId);
    fixture.detectChanges();
    anchors = TestBed.inject(OnboardingAnchorsService);
    container = document.createElement('div');
    target = document.createElement('button');
    target.textContent = 'Target';
    container.append(target, document.createElement('span'));
    document.body.append(container);
  });

  afterEach(() => {
    unregister();
    fixture.destroy();
    container.remove();
  });

  function tipElement(): HTMLElement | null {
    return document.querySelector('[data-testid=onboarding-tip]');
  }

  /** Shows the tip the way the page does: registered target, then state. */
  function showTip(feature: OnboardingFeature, step: OnboardingStep) {
    const tip = onboardingTip(feature, step);
    if (!tip) {
      throw new Error(`No tip for ${feature} ${step}`);
    }
    unregister = anchors.register(tip.anchor, target, () =>
      anchors.notifyClick(tip.anchor)
    );
    candidates.set([tip]);
    fixture.detectChanges();
    tick(SETTLE_DELAY);
    fixture.detectChanges();
    return tip;
  }

  function hideTips() {
    candidates.set([]);
    fixture.detectChanges();
    tick(SETTLE_DELAY);
    fixture.detectChanges();
  }

  it('shows the tip at its target once the page settled', fakeAsync(() => {
    const tip = showTip(OnboardingFeature.Qna, OnboardingStep.OPEN);
    expect(tipElement()).toBeTruthy();
    expect(fixture.componentInstance.shown()?.tip).toEqual(tip);
    expect(target.classList).toContain('onboarding-target');
  }));

  it('places the tip right after its target', fakeAsync(() => {
    showTip(OnboardingFeature.Qna, OnboardingStep.OPEN);
    const host = target.nextElementSibling;
    expect(host?.contains(tipElement())).toBeTrue();
  }));

  it('hides the tip once the step is passed', fakeAsync(() => {
    showTip(OnboardingFeature.Qna, OnboardingStep.OPEN);
    hideTips();
    expect(tipElement()).toBeNull();
    expect(fixture.componentInstance.shown()).toBeUndefined();
    expect(target.classList).not.toContain('onboarding-target');
  }));

  it('hides the tip when its target goes away', fakeAsync(() => {
    showTip(OnboardingFeature.Qna, OnboardingStep.OPEN);
    unregister();
    fixture.detectChanges();
    tick(SETTLE_DELAY);
    expect(tipElement()).toBeNull();
  }));

  const startingSteps: [OnboardingFeature, OnboardingStep][] = [
    [OnboardingFeature.LiveFeedback, OnboardingStep.START],
    [OnboardingFeature.Qna, OnboardingStep.START],
    [OnboardingFeature.Quiz, OnboardingStep.START],
    [OnboardingFeature.Quiz, OnboardingStep.PLAY],
    [OnboardingFeature.Survey, OnboardingStep.START],
  ];
  for (const [feature, step] of startingSteps) {
    it(`moves past ${feature} ${step} with a click on its target`, fakeAsync(() => {
      const tip = showTip(feature, step);
      anchors.notifyClick(tip.anchor);
      expect(onboardingService.advance).toHaveBeenCalledOnceWith(roomId, step);
    }));
  }

  it('moves past a step with its action', fakeAsync(() => {
    showTip(OnboardingFeature.LiveFeedback, OnboardingStep.START);
    tipElement()
      ?.querySelector<HTMLElement>('[data-testid=onboarding-tip-action]')
      ?.click();
    expect(onboardingService.advance).toHaveBeenCalledOnceWith(
      roomId,
      OnboardingStep.START
    );
  }));

  it('ignores a click on another target', fakeAsync(() => {
    showTip(OnboardingFeature.LiveFeedback, OnboardingStep.START);
    anchors.notifyClick(OnboardingAnchor.QNA_START);
    expect(onboardingService.advance).not.toHaveBeenCalled();
  }));

  function pressEscape(element: Element) {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
  }

  it('ends onboarding on Escape within the tip', fakeAsync(() => {
    showTip(OnboardingFeature.Qna, OnboardingStep.OPEN);
    const dismiss = tipElement()?.querySelector<HTMLElement>(
      '[data-testid=onboarding-tip-dismiss]'
    );
    dismiss?.focus();
    pressEscape(dismiss as HTMLElement);
    expect(onboardingService.finish).toHaveBeenCalledOnceWith(roomId);
    expect(document.activeElement).toBe(target);
  }));

  it('leaves Escape elsewhere on the page alone', fakeAsync(() => {
    showTip(OnboardingFeature.Qna, OnboardingStep.OPEN);
    pressEscape(document.body);
    pressEscape(target);
    expect(onboardingService.finish).not.toHaveBeenCalled();
  }));
});
