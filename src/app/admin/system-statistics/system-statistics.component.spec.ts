import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatTabGroupHarness } from '@angular/material/tabs/testing';
import { By } from '@angular/platform-browser';
import { EntityPropertiesComponent } from '@app/admin/entity-properties/entity-properties.component';
import { StatisticsSummaryComponent } from '@app/admin/statistics-summary/statistics-summary.component';
import {
  AdminStatsGql,
  AdminStatsQuery,
  ContentType,
} from '@gql/generated/graphql';
import { ExtensionPointComponent } from '@projects/extension-point/src/lib/extension-point.component';
import { configureTestModule } from '@testing/test.setup';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { Observable, of, throwError } from 'rxjs';

import { SystemStatisticsComponent } from './system-statistics.component';

const ADMIN_STATS: AdminStatsQuery = {
  adminUserStats: null,
  adminRoomStats: null,
  adminQuestionnaireStats: null,
  adminContentStats: {
    __typename: 'AdminContentStats',
    totalCount: 5,
    countsByType: [
      { __typename: 'ContentTypeCount', type: ContentType.Choice, count: 5 },
    ],
  },
  adminAnswerStats: null,
  adminTemplateStats: {
    __typename: 'AdminTemplateStats',
    totalCount: 8,
    contentCount: 30,
    countsByLanguage: [],
    countsByLicense: [
      {
        __typename: 'TemplateLicenseCount',
        license: { __typename: 'TemplateLicense', id: 'cc-by', name: 'CC BY' },
        count: 6,
      },
      { __typename: 'TemplateLicenseCount', license: null, count: 2 },
    ],
  },
  adminViolationReportStats: null,
  adminAnnouncementStats: null,
  adminQnaStats: { __typename: 'AdminQnaStats', postCount: 9 },
};

describe('SystemStatisticsComponent', () => {
  let fixture: ComponentFixture<SystemStatisticsComponent>;
  let loader: HarnessLoader;
  let adminStatsGql: jasmine.SpyObj<{ fetch: () => Observable<unknown> }>;

  function createComponent(): void {
    fixture = TestBed.createComponent(SystemStatisticsComponent);
    loader = TestbedHarnessEnvironment.loader(fixture);
    fixture.detectChanges();
  }

  async function tabLabels(): Promise<string[]> {
    const tabs = await (await loader.getHarness(MatTabGroupHarness)).getTabs();
    return Promise.all(tabs.map((tab) => tab.getLabel()));
  }

  async function tabEntity(label: string): Promise<object> {
    await (await loader.getHarness(MatTabGroupHarness)).selectTab({ label });
    return fixture.debugElement.query(By.directive(EntityPropertiesComponent))
      .componentInstance.entity;
  }

  beforeEach(() => {
    adminStatsGql = jasmine.createSpyObj('AdminStatsGql', ['fetch']);
    adminStatsGql.fetch.and.returnValue(of({ data: ADMIN_STATS }));
    TestBed.overrideComponent(SystemStatisticsComponent, {
      remove: {
        imports: [ExtensionPointComponent, StatisticsSummaryComponent],
      },
      add: { schemas: [NO_ERRORS_SCHEMA] },
    });
    configureTestModule(
      [SystemStatisticsComponent, getTranslocoModule()],
      [{ provide: AdminStatsGql, useValue: adminStatsGql }]
    );
  });

  it('should show one tab per non-null query field in response order', async () => {
    createComponent();
    expect(await tabLabels()).toEqual([
      'admin.admin-area.adminContentStats',
      'admin.admin-area.adminTemplateStats',
      'admin.admin-area.adminQnaStats',
    ]);
  });

  it('should turn count rows into maps keyed by their value', async () => {
    createComponent();
    expect(await tabEntity('admin.admin-area.adminContentStats')).toEqual(
      jasmine.objectContaining({ countsByType: { CHOICE: 5 } })
    );
    expect(await tabEntity('admin.admin-area.adminTemplateStats')).toEqual(
      jasmine.objectContaining({
        countsByLanguage: {},
        countsByLicense: { 'CC BY': 6, 'no-license': 2 },
      })
    );
  });

  it('should render no tabs when the query fails', async () => {
    adminStatsGql.fetch.and.returnValue(
      throwError(() => new Error('query failed'))
    );
    createComponent();
    expect(await loader.getHarnessOrNull(MatTabGroupHarness)).toBeNull();
  });
});
