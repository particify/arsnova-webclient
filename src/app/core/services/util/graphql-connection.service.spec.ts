import {
  TestBed,
  fakeAsync,
  flushMicrotasks,
  tick,
} from '@angular/core/testing';
import { Apollo } from 'apollo-angular';
import {
  GraphQlConnectionService,
  waitBeforeRetry,
} from './graphql-connection.service';

describe('GraphQlConnectionService', () => {
  let service: GraphQlConnectionService;
  let refetchObservableQueries: jasmine.Spy;

  beforeEach(() => {
    refetchObservableQueries = jasmine
      .createSpy('refetchObservableQueries')
      .and.resolveTo([]);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Apollo,
          useValue: { client: { refetchObservableQueries } },
        },
      ],
    });
    spyOn(Math, 'random').and.returnValue(0.5);
    service = TestBed.inject(GraphQlConnectionService);
  });

  function interrupt(code: number) {
    service.handleConnected();
    service.handleClosed({ code, reason: '' });
  }

  describe('refetching after a reconnect', () => {
    it('does not refetch on the first connect', fakeAsync(() => {
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).not.toHaveBeenCalled();
    }));

    it('refetches after a random delay once an interrupted connection is back', fakeAsync(() => {
      interrupt(4403);
      service.handleConnected();

      tick(4_999);
      expect(refetchObservableQueries).not.toHaveBeenCalled();
      tick(1);
      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(60_000);
    }));

    it('does not refetch after a normal closure', fakeAsync(() => {
      interrupt(1000);
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).not.toHaveBeenCalled();
    }));

    it('refetches once connected after failed attempts', fakeAsync(() => {
      service.handleClosed({ code: 1006, reason: '' });
      service.handleConnected(true);
      tick(10_000);

      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(60_000);
    }));

    it('does not refetch when connecting anew after a rejected attempt', fakeAsync(() => {
      service.handleClosed({ code: 4401, reason: '' });
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).not.toHaveBeenCalled();
    }));

    it('leaves a failing refetch to the queries', fakeAsync(() => {
      refetchObservableQueries.and.rejectWith(new Error());
      interrupt(1006);
      service.handleConnected();

      expect(() => tick(10_000)).not.toThrow();
      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(60_000);
    }));

    it('refetches a flapping connection at most once per interval', fakeAsync(() => {
      interrupt(1006);
      service.handleConnected();
      tick(10_000);
      interrupt(1006);
      service.handleConnected();
      tick(10_000);
      interrupt(1006);
      service.handleConnected();
      tick(10_000);

      expect(refetchObservableQueries).toHaveBeenCalledTimes(1);
      tick(40_000);
      expect(refetchObservableQueries).toHaveBeenCalledTimes(2);
      tick(60_000);
      expect(refetchObservableQueries).toHaveBeenCalledTimes(2);
    }));
  });

  describe('waiting before a retry', () => {
    function waitsFor(retries: number, ms: number) {
      let done = false;
      waitBeforeRetry(retries).then(() => (done = true));
      tick(ms - 1);
      flushMicrotasks();
      expect(done).toBeFalse();
      tick(1);
      flushMicrotasks();
      expect(done).toBeTrue();
    }

    it('doubles the backoff with each retry', fakeAsync(() => {
      waitsFor(0, 1000 + 1650);
      waitsFor(3, 8000 + 1650);
    }));

    it('caps the backoff at a minute', fakeAsync(() => {
      waitsFor(6, 60_000 + 1650);
      waitsFor(2000, 60_000 + 1650);
    }));
  });
});
