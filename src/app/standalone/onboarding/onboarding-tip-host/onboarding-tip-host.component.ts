import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  ConnectionPositionPair,
  ConnectedPosition,
  createFlexibleConnectedPositionStrategy,
  createOverlayRef,
  createRepositionScrollStrategy,
  OverlayRef,
} from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { ViewportRuler } from '@angular/cdk/scrolling';
import {
  Component,
  DestroyRef,
  effect,
  inject,
  Injector,
  input,
  NgZone,
  signal,
  TemplateRef,
  untracked,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { anchorMatches, OnboardingTip } from '@app/core/models/onboarding';
import {
  OnboardingAnchorsService,
  OnboardingAnchorTarget,
} from '@app/core/services/util/onboarding-anchors.service';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import {
  OnboardingTipArrow,
  OnboardingTipComponent,
} from '@app/standalone/onboarding/onboarding-tip/onboarding-tip.component';
import { TranslocoService } from '@jsverse/transloco';

/** Lets the page settle before a tip points at something on it, in ms. */
export const SETTLE_DELAY = 400;
const ARROW_OFFSET = 12;
const TARGET_CLASS = 'onboarding-target';
/** Keeps the arrow clear of the tip's rounded corners. */
const ARROW_INSET = 16;
const ARROW_OFFSET_PROPERTY = '--onboarding-arrow-offset';

const POSITIONS: ConnectedPosition[] = [
  {
    originX: 'center',
    originY: 'bottom',
    overlayX: 'center',
    overlayY: 'top',
    offsetY: ARROW_OFFSET,
  },
  {
    originX: 'center',
    originY: 'top',
    overlayX: 'center',
    overlayY: 'bottom',
    offsetY: -ARROW_OFFSET,
  },
  {
    originX: 'end',
    originY: 'center',
    overlayX: 'start',
    overlayY: 'center',
    offsetX: ARROW_OFFSET,
  },
  {
    originX: 'start',
    originY: 'center',
    overlayX: 'end',
    overlayY: 'center',
    offsetX: -ARROW_OFFSET,
  },
];

interface ShownTip extends OnboardingAnchorTarget {
  tip: OnboardingTip;
}

/**
 * Where along the tip's edge its arrow points at the centre of the target,
 * whichever side of the target the tip ended up on.
 */
export function arrowOffset(
  target: DOMRect,
  tip: DOMRect,
  arrow: OnboardingTipArrow
): number {
  const alongX = arrow === 'top' || arrow === 'bottom';
  const centre = alongX
    ? target.left + target.width / 2 - tip.left
    : target.top + target.height / 2 - tip.top;
  const extent = alongX ? tip.width : tip.height;
  return Math.min(Math.max(centre, ARROW_INSET), extent - ARROW_INSET);
}

function arrowFor(pair: ConnectionPositionPair): OnboardingTipArrow {
  if (pair.overlayY === 'top') {
    return 'top';
  } else if (pair.overlayY === 'bottom') {
    return 'bottom';
  }
  return pair.overlayX === 'start' ? 'start' : 'end';
}

/**
 * Shows the room owner's current onboarding tip next to its target.
 * The tip is non-modal: it neither takes focus nor blocks the page.
 * It is rendered as a popover right after its target, so it comes next in
 * the reading and focus order.
 */
@Component({
  selector: 'app-onboarding-tip-host',
  templateUrl: './onboarding-tip-host.component.html',
  imports: [OnboardingTipComponent],
})
export class OnboardingTipHostComponent {
  private readonly injector = inject(Injector);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly onboardingService = inject(OnboardingService);
  private readonly anchorsService = inject(OnboardingAnchorsService);
  private readonly liveAnnouncer = inject(LiveAnnouncer);
  private readonly translateService = inject(TranslocoService);
  private readonly ngZone = inject(NgZone);

  readonly roomId = input.required<string>();

  private readonly tipTemplate =
    viewChild.required<TemplateRef<unknown>>('tipTemplate');
  private readonly layoutChanges = toSignal(inject(ViewportRuler).change(150));

  readonly shown = signal<ShownTip | undefined>(undefined);
  readonly arrow = signal<OnboardingTipArrow>('top');
  private overlayRef?: OverlayRef;
  private resizeObserver?: ResizeObserver;

  constructor() {
    effect((onCleanup) => {
      const candidates = this.onboardingService.tipCandidates(this.roomId());
      this.anchorsService.registrations();
      this.layoutChanges();
      untracked(() => this.hideIfOutdated(candidates));
      const timer = setTimeout(() => this.showFirst(candidates), SETTLE_DELAY);
      onCleanup(() => clearTimeout(timer));
    });
    this.anchorsService.clicked$
      .pipe(takeUntilDestroyed())
      .subscribe((key) => this.onTargetClicked(key));
    inject(DestroyRef).onDestroy(() => this.hide());
  }

  /** The main action does what the target does, which also advances. */
  act() {
    this.shown()?.activate();
  }

  /** Hands focus back to the target, which it would otherwise leave. */
  dismiss() {
    const target = this.shown()?.element;
    if (
      target &&
      this.overlayRef?.overlayElement.contains(document.activeElement)
    ) {
      target.focus();
    }
    this.onboardingService.finish(this.roomId());
  }

  private onTargetClicked(key: string) {
    const shown = this.shown();
    if (shown && anchorMatches(shown.tip.anchor, key)) {
      this.onboardingService.advance(this.roomId(), shown.tip.step);
    }
  }

  private resolve(candidates: OnboardingTip[]): ShownTip | undefined {
    for (const tip of candidates) {
      const target = this.anchorsService.find(tip.anchor);
      if (target) {
        return { tip, ...target };
      }
    }
    return undefined;
  }

  private isShown(target?: ShownTip): boolean {
    const shown = this.shown();
    return (
      !!shown &&
      shown.element === target?.element &&
      shown.tip.textKey === target.tip.textKey
    );
  }

  private hideIfOutdated(candidates: OnboardingTip[]) {
    if (this.shown() && !this.isShown(this.resolve(candidates))) {
      this.hide();
    }
  }

  private showFirst(candidates: OnboardingTip[]) {
    const target = this.resolve(candidates);
    if (this.isShown(target)) {
      this.reposition();
      return;
    }
    this.hide();
    if (target) {
      this.show(target);
    }
  }

  private show(target: ShownTip) {
    const positionStrategy = createFlexibleConnectedPositionStrategy(
      this.injector,
      target.element
    )
      .withPositions(POSITIONS)
      .withFlexibleDimensions(false)
      .withPush(false)
      .withViewportMargin(8)
      .withPopoverLocation('inline');
    positionStrategy.positionChanges.subscribe((change) => {
      const arrow = arrowFor(change.connectionPair);
      if (arrow !== this.arrow()) {
        this.ngZone.run(() => this.arrow.set(arrow));
      }
      this.alignArrow();
    });
    this.overlayRef = createOverlayRef(this.injector, {
      positionStrategy,
      scrollStrategy: createRepositionScrollStrategy(this.injector),
      panelClass: 'onboarding-tip-panel',
      usePopover: true,
    });
    this.shown.set(target);
    this.overlayRef.attach(
      new TemplatePortal(this.tipTemplate(), this.viewContainerRef)
    );
    target.element.classList.add(TARGET_CLASS);
    this.follow(target.element, this.overlayRef.overlayElement);
    this.announce(target.tip);
  }

  /**
   * Keeps the tip at its target while either changes size without a scroll
   * or a change of the viewport, as when a label loads, and its arrow on the
   * target's centre.
   */
  private follow(target: HTMLElement, tip: HTMLElement) {
    this.ngZone.runOutsideAngular(() => {
      this.resizeObserver = new ResizeObserver(() => this.reposition());
      this.resizeObserver.observe(target);
      this.resizeObserver.observe(tip);
    });
  }

  private reposition() {
    this.overlayRef?.updatePosition();
    this.alignArrow();
  }

  private alignArrow() {
    const target = this.shown()?.element;
    const tip = this.overlayRef?.overlayElement;
    if (!target || !tip) {
      return;
    }
    const offset = arrowOffset(
      target.getBoundingClientRect(),
      tip.getBoundingClientRect(),
      this.arrow()
    );
    tip.style.setProperty(ARROW_OFFSET_PROPERTY, `${offset}px`);
  }

  private hide() {
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.shown()?.element.classList.remove(TARGET_CLASS);
    this.overlayRef?.dispose();
    this.overlayRef = undefined;
    this.shown.set(undefined);
  }

  private announce(tip: OnboardingTip) {
    const text = ['title', 'body', 'emphasis']
      .map((part) => this.translateService.translate(`${tip.textKey}.${part}`))
      .join(' ');
    this.liveAnnouncer.announce(text, 'polite');
  }
}
