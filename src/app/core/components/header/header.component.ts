import {
  Component,
  OnInit,
  inject,
  ChangeDetectionStrategy,
  viewChild,
} from '@angular/core';
import { AuthenticationService } from '@app/core/services/http/authentication.service';
import { Router } from '@angular/router';
import { AuthenticatedUser } from '@app/core/models/authenticated-user';
import { EventService } from '@app/core/services/util/event.service';
import { RoutingService } from '@app/core/services/util/routing.service';
import { UserRole } from '@app/core/models/user-roles.enum';
import { ExtensionFactory } from '@projects/extension-point/src/public-api';
import { RoomService } from '@app/core/services/http/room.service';
import { DrawerService } from '@app/core/services/util/drawer.service';
import { CustomPageTitleStrategy } from '@app/core/custom-title-strategy';
import { PageTitleService } from '@app/core/services/util/page-title.service';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { FlexModule } from '@angular/flex-layout';
import { ExtensionPointComponent } from '@projects/extension-point/src/lib/extension-point.component';
import { ExtendedModule } from '@angular/flex-layout/extended';
import { TextOverflowClipComponent } from '@app/standalone/text-overflow-clip/text-overflow-clip.component';
import { MatIcon } from '@angular/material/icon';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { SplitButtonComponent } from '@app/standalone/split-button/split-button.component';
import { MenuItemDetailsComponent } from '@app/standalone/menu-item-details/menu-item-details.component';
import { MatDivider } from '@angular/material/divider';
import { HotkeyDirective } from '@app/core/directives/hotkey.directive';
import { NgClass } from '@angular/common';
import { TranslocoPipe } from '@jsverse/transloco';
import { ShareRoomComponent } from '@app/standalone/share-room/share-room.component';
import { DevErrorIndicatorComponent } from '@app/standalone/dev-error-indicator/dev-error-indicator.component';
import { ENVIRONMENT } from '@environments/environment-token';
import { environment } from '@environments/environment';
import { AnnouncementsButtonComponent } from '@app/standalone/announcements-button/announcements-button.component';
import { Room, RoomByIdGql } from '@gql/generated/graphql';
import { filter, map, take } from 'rxjs';

import { OnboardingAnchor } from '@app/core/models/onboarding';
import { OnboardingAnchorDirective } from '@app/standalone/onboarding/onboarding-anchor.directive';
import { OnboardingAnchorsService } from '@app/core/services/util/onboarding-anchors.service';

@Component({
  selector: 'app-header',
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.scss'],
  providers: [CustomPageTitleStrategy],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatToolbar,
    FlexModule,
    MatToolbarRow,
    ExtensionPointComponent,
    ExtendedModule,
    TextOverflowClipComponent,
    MatIcon,
    MatIconButton,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    MatButton,
    SplitButtonComponent,
    MenuItemDetailsComponent,
    MatDivider,
    HotkeyDirective,
    NgClass,
    TranslocoPipe,
    ShareRoomComponent,
    DevErrorIndicatorComponent,
    AnnouncementsButtonComponent,
    OnboardingAnchorDirective,
  ],
})
export class HeaderComponent implements OnInit {
  private authenticationService = inject(AuthenticationService);
  router = inject(Router);
  eventService = inject(EventService);
  private routingService = inject(RoutingService);
  private extensionFactory = inject(ExtensionFactory);
  private roomService = inject(RoomService);
  private drawerService = inject(DrawerService);
  private pageTitleService = inject(PageTitleService);
  private env = inject<typeof environment>(ENVIRONMENT);
  private readonly roomById = inject(RoomByIdGql);
  private readonly onboardingAnchors = inject(OnboardingAnchorsService);

  auth?: AuthenticatedUser;

  role?: UserRole;
  UserRole: typeof UserRole = UserRole;
  OnboardingAnchor = OnboardingAnchor;

  private readonly roomMenuTrigger =
    viewChild<MatMenuTrigger>('roomMenuTrigger');
  private readonly roomMenuShare =
    viewChild<ShareRoomComponent>('roomMenuShare');

  /** On narrow screens, sharing is in the room menu, so a tip opens both. */
  readonly openShareFromRoomMenu = () => {
    const trigger = this.roomMenuTrigger();
    if (!trigger) {
      return;
    }
    trigger.menuOpened
      .pipe(take(1))
      .subscribe(() => this.roomMenuShare()?.open());
    trigger.openMenu();
  };

  /** Opening the room menu is not sharing yet, choosing Share in it is. */
  shareOpenedFromRoomMenu() {
    this.onboardingAnchors.notifyClick(OnboardingAnchor.SHARE);
  }

  isRoom = false;
  isPreview = false;
  userCharacter?: string;
  openPresentationDirectly = false;
  showOverlayLink = false;
  room?: Room;
  title = this.pageTitleService.getTitle();
  isHome = this.routingService.isHome();
  isDev = !this.env.production;

  ngOnInit() {
    this.authenticationService
      .getAuthenticatedUserChanges()
      .subscribe((auth) => {
        this.auth = auth;
        this.userCharacter = this.auth?.displayId
          ?.slice(0, 1)
          .toLocaleUpperCase();
      });

    this.roomService.getCurrentRoomIdStream().subscribe((roomId) => {
      if (!roomId) {
        this.room = undefined;
        return;
      }
      this.roomById
        .watch({ variables: { id: roomId } })
        .valueChanges.pipe(
          filter((r) => r.dataState === 'complete'),
          map((r) => r.data?.roomById),
          filter((roomData) => !!roomData)
        )
        .subscribe((r) => (this.room = r));
    });
    this.isPreview = this.routingService.isPreview;
    this.routingService.getIsPreview().subscribe((isPreview) => {
      this.isPreview = isPreview;
    });
    this.role = this.routingService.role;
    this.routingService.getRole().subscribe((role) => {
      this.role = role;
    });
    this.openPresentationDirectly =
      !this.extensionFactory.getExtension('present-in-new-tab');
    this.showOverlayLink =
      !!this.extensionFactory.getExtension('overlay-menu-link');
  }

  toggleDrawer(): void {
    this.drawerService.toggleDrawer();
  }

  hasRole(role: UserRole): boolean {
    return this.role === role;
  }

  isGuest(): boolean {
    return !this.auth?.verified;
  }

  presentCurrentView(shouldOpen = this.openPresentationDirectly) {
    if (shouldOpen) {
      this.routingService.navToPresentation();
    }
  }

  checkIfOpenPresentationDirectly(isVisble: boolean) {
    this.openPresentationDirectly = !isVisble;
  }

  switchRole() {
    this.routingService.switchRole();
  }

  goToSettings() {
    this.routingService.navToSettings();
  }

  isRoomSubRoute() {
    return this.router.url.split('/').pop() !== this.room?.shortId;
  }
}
