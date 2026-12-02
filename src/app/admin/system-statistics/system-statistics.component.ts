import { Component, computed, inject } from '@angular/core';
import { FlexModule } from '@angular/flex-layout';
import { AdminPageHeaderComponent } from '@app/admin/admin-page-header/admin-page-header.component';
import { ExtensionPointComponent } from '@projects/extension-point/src/lib/extension-point.component';
import { MatTabGroup, MatTab } from '@angular/material/tabs';
import { MatCard } from '@angular/material/card';
import { EntityPropertiesComponent } from '@app/admin/entity-properties/entity-properties.component';
import { TranslocoPipe } from '@jsverse/transloco';
import { AdminStatsGql } from '@gql/generated/graphql';
import { catchError, map, of } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { CoreModule } from '@app/core/core.module';
import { StatisticsSummaryComponent } from '@app/admin/statistics-summary/statistics-summary.component';

export interface AdminStatsTab {
  key: string;
  stats: object;
}

/** The only null row key is a missing template license. */
const NO_LICENSE_KEY = 'no-license';

function toRowKey(value: unknown): string {
  if (value === null) {
    return NO_LICENSE_KEY;
  }
  return typeof value === 'object'
    ? (value as { name: string }).name
    : `${value}`;
}

/** Turns a `{<key>, count}` row into a `[key, count]` entry. */
function toCountEntry(row: Record<string, unknown>): [string, unknown] {
  const [, key] =
    Object.entries(row).find(([k]) => k !== 'count' && k !== '__typename') ??
    [];
  return [toRowKey(key), row['count']];
}

/** Replaces every list of `{<key>, count}` rows with a `{key: count}` map. */
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return Object.fromEntries(value.map(toCountEntry));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, normalize(v)])
    );
  }
  return value;
}

@Component({
  selector: 'app-system-statistics',
  templateUrl: './system-statistics.component.html',
  styleUrls: ['../admin-styles.scss'],
  imports: [
    FlexModule,
    AdminPageHeaderComponent,
    ExtensionPointComponent,
    MatTabGroup,
    MatTab,
    MatCard,
    EntityPropertiesComponent,
    TranslocoPipe,
    CoreModule,
    StatisticsSummaryComponent,
  ],
})
export class SystemStatisticsComponent {
  private readonly adminStatsGql = inject(AdminStatsGql);

  private readonly adminStats = toSignal(
    this.adminStatsGql.fetch().pipe(
      map((result) => result.data),
      /* A failed request must not break the rest of the page. */
      catchError(() => of(undefined))
    )
  );

  /** One tab per statistics field, in the order of the query document. */
  protected readonly tabs = computed<AdminStatsTab[] | undefined>(() => {
    const data = this.adminStats();
    if (!data) {
      return;
    }
    return Object.entries<unknown>(data)
      .filter(
        (entry): entry is [string, object] =>
          !!entry[1] && typeof entry[1] === 'object'
      )
      .map(([key, stats]) => ({ key, stats: normalize(stats) as object }));
  });
}
