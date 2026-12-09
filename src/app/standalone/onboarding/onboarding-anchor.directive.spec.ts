import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { OnboardingAnchor } from '@app/core/models/onboarding';
import { OnboardingAnchorsService } from '@app/core/services/util/onboarding-anchors.service';
import { DialogService } from '@app/core/services/util/dialog.service';
import { LocalFileService } from '@app/core/services/util/local-file.service';
import { RoutingService } from '@app/core/services/util/routing.service';
import { OnboardingAnchorDirective } from '@app/standalone/onboarding/onboarding-anchor.directive';
import { RoomMembersService } from '@app/standalone/room-members/room-members.service';
import { ShareRoomComponent } from '@app/standalone/share-room/share-room.component';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { of } from 'rxjs';

@Component({
  selector: 'app-test-control',
  template: `<span>Label</span><button (click)="used = used + 1">Use</button>`,
})
class TestControlComponent {
  used = 0;
}

/** Flex items are block boxes, so the component host is the tip's target. */
@Component({
  template: `
    <div style="display: flex">
      <app-test-control
        [appOnboardingAnchor]="OnboardingAnchor.QNA_START"
      ></app-test-control>
      <button
        [appOnboardingAnchor]="OnboardingAnchor.OVERVIEW_NAV"
        (click)="navigated = navigated + 1"
      >
        Overview
      </button>
      <button
        [appOnboardingAnchor]="OnboardingAnchor.QNA_OPEN"
        [appOnboardingAnchorActivate]="handler()"
      >
        Menu
      </button>
      <button
        [appOnboardingAnchor]="OnboardingAnchor.SERIES_PLAY"
        (click)="$event.stopPropagation(); played = played + 1"
      >
        Play
      </button>
      <app-share-room
        roomName="Room"
        roomId="room-1"
        [appOnboardingAnchor]="OnboardingAnchor.SHARE"
      ></app-share-room>
    </div>
  `,
  imports: [
    OnboardingAnchorDirective,
    TestControlComponent,
    ShareRoomComponent,
  ],
})
class TestHostComponent {
  readonly OnboardingAnchor = OnboardingAnchor;
  readonly handler = signal<(() => void) | undefined>(undefined);
  navigated = 0;
  played = 0;
}

describe('OnboardingAnchorDirective', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let anchors: OnboardingAnchorsService;
  let loader: HarnessLoader;
  let clicked: string[];

  beforeEach(() => {
    const roomMembersService = jasmine.createSpyObj('RoomMembersService', [
      'watchMembers',
    ]);
    roomMembersService.watchMembers.and.returnValue(of([]));
    configureTestModule(
      [getTranslocoModule(), TestHostComponent],
      [
        provideNoopAnimations(),
        { provide: DialogService, useValue: {} },
        { provide: RoomMembersService, useValue: roomMembersService },
        {
          provide: RoutingService,
          useValue: { getRoomJoinUrl: () => 'https://example.com/p/1234' },
        },
        { provide: LocalFileService, useValue: {} },
      ]
    ).compileComponents();
    fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    anchors = TestBed.inject(OnboardingAnchorsService);
    loader = TestbedHarnessEnvironment.documentRootLoader(fixture);
    clicked = [];
    anchors.clicked$.subscribe((key) => clicked.push(key));
  });

  function activate(anchor: OnboardingAnchor) {
    const target = anchors.find(anchor);
    expect(target).withContext(anchor).toBeDefined();
    target?.activate();
    fixture.detectChanges();
  }

  it('uses an anchored control itself', () => {
    activate(OnboardingAnchor.OVERVIEW_NAV);
    expect(fixture.componentInstance.navigated).toBe(1);
    expect(clicked).toEqual([OnboardingAnchor.OVERVIEW_NAV]);
  });

  it('uses the first control of an anchored component', () => {
    activate(OnboardingAnchor.QNA_START);
    const control = fixture.debugElement.children[0].children[0]
      .componentInstance as TestControlComponent;
    expect(control.used).toBe(1);
    expect(clicked).toEqual([OnboardingAnchor.QNA_START]);
  });

  it('points at the control of an anchored component', () => {
    const control =
      fixture.debugElement.children[0].children[0].nativeElement.querySelector(
        'button'
      ) as HTMLElement;
    expect(anchors.find(OnboardingAnchor.QNA_START)?.element).toBe(control);
  });

  it('reports a direct click on the control of an anchored component', () => {
    const control =
      fixture.debugElement.children[0].children[0].nativeElement.querySelector(
        'button'
      ) as HTMLElement;
    control.click();
    expect(clicked).toEqual([OnboardingAnchor.QNA_START]);
  });

  it('reports a click on a control that stops its propagation', () => {
    const control = anchors.find(OnboardingAnchor.SERIES_PLAY)?.element;
    control?.click();
    expect(fixture.componentInstance.played).toBe(1);
    expect(clicked).toEqual([OnboardingAnchor.SERIES_PLAY]);
  });

  it('runs a given handler instead of the control', () => {
    const handler = jasmine.createSpy('handler');
    fixture.componentInstance.handler.set(handler);
    fixture.detectChanges();
    activate(OnboardingAnchor.QNA_OPEN);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual([]);
  });

  it('does not count a click on a control that only leads to the target', () => {
    fixture.componentInstance.handler.set(() => undefined);
    fixture.detectChanges();
    anchors.find(OnboardingAnchor.QNA_OPEN)?.element.click();
    expect(clicked).toEqual([]);
  });

  it('opens the share menu', async () => {
    activate(OnboardingAnchor.SHARE);
    const menu = await loader.getHarness(MatMenuHarness);
    expect(await menu.isOpen()).toBeTrue();
    expect(clicked).toEqual([OnboardingAnchor.SHARE]);
  });
});
