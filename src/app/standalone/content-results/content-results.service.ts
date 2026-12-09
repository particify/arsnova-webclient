import {
  computed,
  inject,
  Injectable,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CurrentUserWithSettingsGql } from '@gql/generated/graphql';
import { map } from 'rxjs';
import { VisualizationType } from './visualization/visualization-type';

@Injectable({ providedIn: 'root' })
export class ContentResultsService {
  private readonly settings = toSignal(
    inject(CurrentUserWithSettingsGql)
      .fetch()
      .pipe(
        map(
          (r) =>
            r.data?.currentUser?.uiSettings ?? {
              contentVisualizationUnitPercent: true,
              contentAnswersDirectlyBelowChart: false,
              showContentResultsDirectly: false,
              rotateWordcloudItems: true,
            }
        )
      )
  );
  /** Only a changed value resets the visibility, not a reloaded object. */
  private readonly showDirectly = computed(
    () => this.settings()?.showContentResultsDirectly ?? false
  );
  private readonly _resultsVisible = linkedSignal(() => this.showDirectly());
  private readonly _correctResultsVisible = linkedSignal(() =>
    this.showDirectly()
  );
  private readonly _activeWordcloudVisualization = signal<string>(
    VisualizationType.WORDCLOUD
  );
  private readonly _presentationSelectedRoundIdsByContentId = signal<
    Record<string, string[]>
  >({});

  /** A view's own default must wait for this, or the settings replace it. */
  readonly settingsLoaded = computed(() => !!this.settings());
  readonly resultsVisible = computed(() => this._resultsVisible());
  readonly correctResultsVisible = computed(() =>
    this._correctResultsVisible()
  );
  readonly activeWordcloudVisualization =
    this._activeWordcloudVisualization.asReadonly();

  setResultsVisible(visible: boolean) {
    this._resultsVisible.set(visible);
  }

  setCorrectResultsVisible(visible: boolean) {
    this._correctResultsVisible.set(visible);
  }

  setActiveWordcloudVizualization(visualization: string) {
    this._activeWordcloudVisualization.set(visualization);
  }

  presentationSelectedRoundIds(contentId: string): string[] | undefined {
    return this._presentationSelectedRoundIdsByContentId()[contentId];
  }

  /** Forgets the selection of a content, or of every content without one. */
  clearPresentationSelectedRoundIds(contentId?: string) {
    this._presentationSelectedRoundIdsByContentId.update((byContentId) => {
      if (!contentId) {
        return {};
      }
      const others = { ...byContentId };
      delete others[contentId];
      return others;
    });
  }

  setPresentationSelectedRoundIds(contentId: string, roundIds: string[]) {
    this._presentationSelectedRoundIdsByContentId.update((byContentId) => ({
      ...byContentId,
      [contentId]: roundIds,
    }));
  }
}
