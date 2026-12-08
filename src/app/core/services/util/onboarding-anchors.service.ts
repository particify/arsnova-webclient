import { Injectable, signal } from '@angular/core';
import { anchorMatches, OnboardingAnchor } from '@app/core/models/onboarding';
import { Subject } from 'rxjs';

export interface OnboardingAnchorTarget {
  /** What a tip points at. */
  element: HTMLElement;
  /** Does what using the anchored control does. */
  activate: () => void;
}

interface Registration {
  key: string;
  activate: () => void;
}

/**
 * Knows the elements onboarding tips can point at.
 * They live in separate trees (header, navigation, routed pages), so they
 * register here rather than being queried.
 */
@Injectable({ providedIn: 'root' })
export class OnboardingAnchorsService {
  private readonly anchors = signal<ReadonlyMap<HTMLElement, Registration>>(
    new Map()
  );
  private readonly clicks = new Subject<string>();

  /** Changes whenever an anchor comes or goes. */
  readonly registrations = this.anchors.asReadonly();
  readonly clicked$ = this.clicks.asObservable();

  /** Returns the function that unregisters the element again. */
  register(
    key: string,
    element: HTMLElement,
    activate: () => void
  ): () => void {
    this.anchors.update((anchors) =>
      new Map(anchors).set(element, { key, activate })
    );
    return () =>
      this.anchors.update((anchors) => {
        const remaining = new Map(anchors);
        remaining.delete(element);
        return remaining;
      });
  }

  notifyClick(key: string) {
    this.clicks.next(key);
  }

  /**
   * The first rendered element registered for the anchor.
   * Some anchors exist twice, such as the share button for wide and narrow
   * screens, and only one of them is displayed.
   */
  find(anchor: OnboardingAnchor): OnboardingAnchorTarget | undefined {
    for (const [element, { key, activate }] of this.anchors()) {
      const target = targetOf(element);
      if (anchorMatches(anchor, key) && isRendered(target)) {
        return { element: target, activate };
      }
    }
    return undefined;
  }
}

const CONTROL_SELECTOR =
  'a[href], button, input, select, textarea, [role="button"], [role="link"]';

/**
 * The control a tip's action uses: the anchored element if it is one, else
 * its first displayed control, such as the button of a component host.
 */
export function controlOf(element: HTMLElement): HTMLElement | undefined {
  if (element.matches(CONTROL_SELECTOR)) {
    return element;
  }
  return Array.from(
    element.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)
  ).find(isRendered);
}

/**
 * A tip points at the control its action uses.
 * Without one, on a host displayed inline, its first child element is the
 * target, since an inline box does not take the size of its content.
 */
function targetOf(element: HTMLElement): HTMLElement {
  const control = controlOf(element);
  if (control) {
    return control;
  }
  const child = element.firstElementChild;
  const display = getComputedStyle(element).display;
  if (
    child instanceof HTMLElement &&
    ['inline', 'contents'].includes(display)
  ) {
    return child;
  }
  return element;
}

function isRendered(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
