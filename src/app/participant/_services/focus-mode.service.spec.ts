import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ContentFocusState } from '@app/core/models/events/remote/content-focus-state';
import { FocusEvent } from '@app/core/models/events/remote/focus-event';
import { UserRole } from '@app/core/models/user-roles.enum';
import { RoomSettingsService } from '@app/core/services/http/room-settings.service';
import { RoomService } from '@app/core/services/http/room.service';
import { FeatureFlagService } from '@app/core/services/util/feature-flag.service';
import { NotificationService } from '@app/core/services/util/notification.service';
import { RoutingService } from '@app/core/services/util/routing.service';
import { WsConnectorService } from '@app/core/services/websockets/ws-connector.service';
import { HttpTestingController } from '@angular/common/http/testing';
import { RxStompState } from '@stomp/rx-stomp';
import { IMessage } from '@stomp/stompjs';
import { RoomFocusModeEnabledByIdGql } from '@gql/generated/graphql';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { Observable, of, Subject, throwError } from 'rxjs';
import { FocusModeService } from './focus-mode.service';

describe('FocusModeService', () => {
  let service: FocusModeService;
  let router: jasmine.SpyObj<Router>;
  let roomId$: Subject<string>;
  let roomFocusModeEnabledById: jasmine.SpyObj<RoomFocusModeEnabledByIdGql>;
  let connectionState$: Subject<RxStompState>;
  let activeWatchers: number;

  beforeEach(() => {
    router = jasmine.createSpyObj('Router', ['navigate']);
    const routingService = jasmine.createSpyObj('RoutingService', [
      'getViewRole',
      'getRoleRoute',
      'getShortId',
    ]);
    routingService.getViewRole.and.returnValue(UserRole.PARTICIPANT);
    routingService.getRoleRoute.and.returnValue('p');
    routingService.getShortId.and.returnValue('12345678');
    const wsConnector = jasmine.createSpyObj('WsConnectorService', [
      'getConnectionState',
      'getWatcher',
    ]);
    connectionState$ = new Subject<RxStompState>();
    wsConnector.getConnectionState.and.returnValue(connectionState$);
    activeWatchers = 0;
    wsConnector.getWatcher.and.callFake(
      () =>
        new Observable<IMessage>(() => {
          activeWatchers++;
          return () => activeWatchers--;
        })
    );
    const roomService = jasmine.createSpyObj('RoomService', [
      'getCurrentRoomIdStream',
    ]);
    roomId$ = new Subject<string>();
    roomService.getCurrentRoomIdStream.and.returnValue(roomId$);
    roomFocusModeEnabledById = jasmine.createSpyObj(
      'RoomFocusModeEnabledByIdGql',
      ['watch']
    );

    configureTestModule(
      [getTranslocoModule()],
      [
        FocusModeService,
        { provide: Router, useValue: router },
        { provide: RoutingService, useValue: routingService },
        { provide: WsConnectorService, useValue: wsConnector },
        { provide: RoomService, useValue: roomService },
        {
          provide: RoomSettingsService,
          useValue: jasmine.createSpyObj('RoomSettingsService', [
            'getByRoomId',
          ]),
        },
        {
          provide: FeatureFlagService,
          useValue: jasmine.createSpyObj('FeatureFlagService', ['isEnabled']),
        },
        {
          provide: RoomFocusModeEnabledByIdGql,
          useValue: roomFocusModeEnabledById,
        },
        {
          provide: NotificationService,
          useValue: jasmine.createSpyObj('NotificationService', [
            'showAdvanced',
          ]),
        },
      ]
    );
    service = TestBed.inject(FocusModeService);
  });

  it('navigates to the focused content by questionnaire and content id', () => {
    const state = new ContentFocusState('content-1', 4, 'q-1', 'Quiz');

    service['handleStateTransition']([
      undefined,
      new FocusEvent('CONTENTS', state),
    ]);

    expect(router.navigate).toHaveBeenCalledWith([
      'p',
      '12345678',
      'questionnaire',
      'q-1',
      'content-1',
    ]);
  });

  it('keeps the focus mode state readable after its query fails', () => {
    spyOn(console, 'error');
    roomFocusModeEnabledById.watch.and.returnValue({
      valueChanges: throwError(() => new Error('Query failed')),
    } as unknown as ReturnType<RoomFocusModeEnabledByIdGql['watch']>);
    const errorHandler = jasmine.createSpy('error');
    service.getFocusModeEnabled().subscribe({ error: errorHandler });

    roomId$.next('room-1');

    expect(errorHandler).not.toHaveBeenCalled();
    expect(() => service['focusModeEnabled']()).not.toThrow();
    expect(console.error).toHaveBeenCalled();
  });

  it('releases the focus mode query when the service is destroyed', () => {
    let activeQueries = 0;
    roomFocusModeEnabledById.watch.and.returnValue({
      valueChanges: new Observable(() => {
        activeQueries++;
        return () => activeQueries--;
      }),
    } as unknown as ReturnType<RoomFocusModeEnabledByIdGql['watch']>);
    service.getFocusModeEnabled().subscribe();
    roomId$.next('room-1');

    service.ngOnDestroy();

    expect(activeQueries).toBe(0);
  });

  describe('focus state', () => {
    let httpTesting: HttpTestingController;

    beforeEach(() => {
      httpTesting = TestBed.inject(HttpTestingController);
      roomFocusModeEnabledById.watch.and.returnValue({
        valueChanges: of({
          dataState: 'complete',
          data: { roomById: { focusModeEnabled: true } },
        }),
      } as unknown as ReturnType<RoomFocusModeEnabledByIdGql['watch']>);
    });

    function connect() {
      connectionState$.next(RxStompState.OPEN);
      httpTesting
        .expectOne('api/room/room1/focus-event')
        .flush(new FocusEvent('OVERVIEW'));
    }

    it('keeps one state watcher across WebSocket reconnects', () => {
      service['state$'].subscribe();
      roomId$.next('room-1');

      connect();
      for (let i = 0; i < 3; i++) {
        connectionState$.next(RxStompState.CLOSED);
        connect();
      }

      expect(activeWatchers).toBe(1);
    });

    it('releases the state watcher when the service is destroyed', () => {
      service['state$'].subscribe();
      roomId$.next('room-1');
      connect();

      service.ngOnDestroy();

      expect(activeWatchers).toBe(0);
    });
  });
});
