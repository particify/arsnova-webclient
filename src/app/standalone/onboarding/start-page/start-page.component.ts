import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { MatRipple } from '@angular/material/core';
import { MatIcon } from '@angular/material/icon';
import { Router } from '@angular/router';
import { OnboardingRoomCreated } from '@app/core/models/events/onboarding-room-created';
import {
  availableOnboardingFeatures,
  ONBOARDING_FEATURE_ICONS,
  onboardingFeatureKey,
} from '@app/core/models/onboarding';
import { ApiConfigService } from '@app/core/services/http/api-config.service';
import { AuthenticationService } from '@app/core/services/http/authentication.service';
import { EventService } from '@app/core/services/util/event.service';
import { OnboardingService } from '@app/core/services/util/onboarding.service';
import { RoutingService } from '@app/core/services/util/routing.service';
import { canCreateRoom } from '@app/core/utils/room-creation';
import { LoadingIndicatorComponent } from '@app/standalone/loading-indicator/loading-indicator.component';
import {
  CreateOnboardingRoomGql,
  CreateRoomGql,
  OnboardingFeature,
} from '@gql/generated/graphql';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { combineLatest, filter, first, map, Observable, switchMap } from 'rxjs';

interface CreatedRoom {
  id: string;
  shortId: string;
}

/** `null` stands for an empty room. */
type StartChoice = OnboardingFeature | null;

/**
 * Lets a first-time visitor pick the feature to try first and sets up a room
 * with it. The guest account is only created once a choice is made.
 */
@Component({
  selector: 'app-start-page',
  templateUrl: './start-page.component.html',
  styleUrls: ['./start-page.component.scss'],
  imports: [
    LoadingIndicatorComponent,
    MatButton,
    MatCard,
    MatIcon,
    MatRipple,
    TranslocoPipe,
  ],
})
export class StartPageComponent {
  private readonly apiConfigService = inject(ApiConfigService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly createOnboardingRoom = inject(CreateOnboardingRoomGql);
  private readonly createRoom = inject(CreateRoomGql);
  private readonly eventService = inject(EventService);
  private readonly onboardingService = inject(OnboardingService);
  private readonly router = inject(Router);
  private readonly routingService = inject(RoutingService);
  private readonly translateService = inject(TranslocoService);

  private readonly uiConfig = toSignal(
    this.apiConfigService.getApiConfig$().pipe(map((config) => config.ui))
  );
  private readonly language = toSignal(this.translateService.langChanges$, {
    initialValue: this.translateService.getActiveLang(),
  });

  readonly features = computed(() =>
    availableOnboardingFeatures(this.uiConfig(), this.language())
  );
  readonly icons = ONBOARDING_FEATURE_ICONS;
  /** The choice being set up or, after an error, the one to retry. */
  readonly choice = signal<StartChoice | undefined>(undefined);
  readonly creating = signal(false);
  readonly failed = signal(false);

  constructor() {
    combineLatest([
      this.apiConfigService.getApiConfig$().pipe(first()),
      this.authenticationService.getCurrentAuthentication(),
    ])
      .pipe(takeUntilDestroyed())
      .subscribe(([config, auth]) => {
        if (!canCreateRoom(config.authenticationProviders, auth)) {
          this.routingService.setRedirect('/start');
          this.router.navigateByUrl('login');
        }
      });
  }

  featureKey(feature: OnboardingFeature): string {
    return onboardingFeatureKey(feature);
  }

  start(choice: StartChoice) {
    if (this.creating()) {
      return;
    }
    this.choice.set(choice);
    this.creating.set(true);
    this.failed.set(false);
    this.authenticationService
      .requireAuthentication()
      .pipe(
        filter((auth) => !!auth),
        switchMap(() => this.create(choice))
      )
      .subscribe({
        next: (room) => this.openRoom(room, choice),
        error: () => this.fail(),
        complete: () => this.creating() && this.fail(),
      });
  }

  retry() {
    const choice = this.choice();
    if (choice !== undefined) {
      this.start(choice);
    }
  }

  private create(choice: StartChoice): Observable<CreatedRoom> {
    const name = this.translateService.translate('onboarding.start.room-name');
    if (choice === null) {
      return this.createRoom.mutate({ variables: { name } }).pipe(
        map((r) => r.data?.createRoom),
        filter(isRoom)
      );
    }
    const input = {
      feature: choice,
      language: this.translateService.getActiveLang(),
      name,
    };
    return this.createOnboardingRoom.mutate({ variables: { input } }).pipe(
      map((r) => r.data?.createOnboardingRoom),
      filter(isRoom)
    );
  }

  private openRoom(room: CreatedRoom, choice: StartChoice) {
    this.creating.set(false);
    const event = new OnboardingRoomCreated(room.id, room.shortId, choice);
    this.eventService.broadcast(event.type, event.payload);
    if (choice !== null) {
      this.onboardingService.start(room.id, choice);
    }
    this.router.navigate(['edit', room.shortId]);
  }

  private fail() {
    this.creating.set(false);
    this.failed.set(true);
  }
}

function isRoom(room?: CreatedRoom | null): room is CreatedRoom {
  return !!room;
}
