import { Injectable, Injector, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Apollo } from 'apollo-angular';
import { Subject, asyncScheduler, concatMap, throttleTime, timer } from 'rxjs';

const NORMAL_CLOSURE = 1000;
const MIN_REFETCH_INTERVAL_MS = 60_000;
const MAX_REFETCH_DELAY_MS = 10_000;
const MAX_RETRY_BACKOFF_SECONDS = 60;
const MIN_RETRY_JITTER_MS = 300;
const MAX_RETRY_JITTER_MS = 3000;

function closeCode(event: unknown): number | undefined {
  return typeof event === 'object' && event !== null && 'code' in event
    ? (event.code as number)
    : undefined;
}

/**
 * Waits before reconnecting like graphql-ws does by default, but with the
 * exponential backoff capped, so that retrying indefinitely stays responsive.
 */
export function waitBeforeRetry(retries: number): Promise<void> {
  const backoff = Math.min(2 ** retries, MAX_RETRY_BACKOFF_SECONDS) * 1000;
  const jitter =
    MIN_RETRY_JITTER_MS +
    Math.floor(Math.random() * (MAX_RETRY_JITTER_MS - MIN_RETRY_JITTER_MS));
  return new Promise((resolve) => setTimeout(resolve, backoff + jitter));
}

/**
 * Keeps the data of the app current across interruptions of the GraphQL
 * WebSocket connection.
 */
@Injectable({
  providedIn: 'root',
})
export class GraphQlConnectionService {
  // Apollo is created with this service, so it can only be looked up lazily.
  private readonly injector = inject(Injector);
  private readonly reconnected$ = new Subject<void>();
  private connected = false;
  private interrupted = false;

  constructor() {
    this.reconnected$
      .pipe(
        throttleTime(MIN_REFETCH_INTERVAL_MS, asyncScheduler, {
          leading: true,
          trailing: true,
        }),
        // Spreads the load when many clients reconnect at once, e.g. after a
        // server restart.
        concatMap(() => timer(Math.random() * MAX_REFETCH_DELAY_MS)),
        takeUntilDestroyed()
      )
      .subscribe(() => this.refetchActiveQueries());
  }

  /**
   * Refetches the active queries if the connection has been interrupted or
   * has only been established after retrying, since events pushed in the
   * meantime are not delivered again.
   */
  handleConnected(wasRetry = false) {
    this.connected = true;
    if (this.interrupted || wasRetry) {
      this.interrupted = false;
      this.reconnected$.next();
    }
  }

  /**
   * A normal closure is the client releasing a connection no longer needed,
   * so only other closures of an established connection leave a gap.
   */
  handleClosed(event: unknown) {
    if (this.connected && closeCode(event) !== NORMAL_CLOSURE) {
      this.interrupted = true;
    }
    this.connected = false;
  }

  private refetchActiveQueries() {
    // A failing query reports its error itself.
    this.injector
      .get(Apollo)
      .client.refetchObservableQueries()
      .catch(() => undefined);
  }
}
