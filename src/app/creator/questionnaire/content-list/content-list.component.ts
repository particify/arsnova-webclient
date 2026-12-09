import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  input,
  viewChild,
  output,
  computed,
  effect,
  linkedSignal,
  signal,
} from '@angular/core';
import {
  AdvancedSnackBarTypes,
  NotificationService,
} from '@app/core/services/util/notification.service';
import { TranslocoService, TranslocoPipe } from '@jsverse/transloco';
import { DialogService } from '@app/core/services/util/dialog.service';
import { MarkdownFeatureset } from '@app/core/services/http/formatting.service';
import { DragDropBaseComponent } from '@app/standalone/drag-drop-base/drag-drop-base.component';
import {
  CdkDragDrop,
  CdkDragSortEvent,
  CdkDropList,
  CdkDrag,
} from '@angular/cdk/drag-drop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FlexModule } from '@angular/flex-layout';
import { MatActionList, MatListItem } from '@angular/material/list';
import { NgClass, NgStyle, NgTemplateOutlet } from '@angular/common';
import { ExtendedModule } from '@angular/flex-layout/extended';
import { RenderedTextComponent } from '@app/standalone/rendered-text/rendered-text.component';
import { MatIconButton } from '@angular/material/button';
import { TrackInteractionDirective } from '@app/core/directives/track-interaction.directive';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import {
  MatMenuTrigger,
  MatMenu,
  MatMenuItem,
  MatMenuContent,
} from '@angular/material/menu';
import { MatDivider } from '@angular/material/divider';
import { HotkeyDirective } from '@app/core/directives/hotkey.directive';
import { PulsatingCircleComponent } from '@app/standalone/pulsating-circle/pulsating-circle.component';
import { A11yRenderedBodyPipe } from '@app/core/pipes/a11y-rendered-body.pipe';
import {
  CreatorContentDetailsFragment,
  ContentFormatData,
  ContentType,
  CopyQuestionnaireContentToQuestionnaireGql,
  DeleteQuestionnaireAnswersByContentIdGql,
  DeleteQuestionnaireContentGql,
  DuplicateQuestionnaireContentGql,
  MoveQuestionnaireContentToQuestionnaireGql,
  PublishQuestionnaireUpToContentGql,
  QuestionnaireDetailsFragment,
  QuestionnaireContentsByQuestionnaireIdDocument,
  QuestionnairePublishingMode,
  QuestionnairesByRoomIdDocument,
  QuestionnaireRoundsByContentIdDocument,
  QuestionnairesByRoomIdGql,
  QuestionnaireSummaryFragment,
  QuestionnaireType,
  ResetBannedQuestionnaireShortAnswerContentKeywordsGql,
  ResetBannedQuestionnaireWordcloudContentKeywordsGql,
  StartQuestionnaireContentGql,
  StartQuestionnaireContentRoundGql,
  StopQuestionnaireContentGql,
  TextContentFormatData,
  ToggleQuestionnaireTextContentAnswersPublishedGql,
  UpdateQuestionnaireContentOrderGql,
} from '@gql/generated/graphql';
import { ContentPublishService } from '@app/core/services/util/content-publish.service';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ContentResultsService } from '@app/standalone/content-results/content-results.service';
import { mutationHelper } from '@gql/helper/mutation-helper';
import { setActiveRound } from '@gql/helper/set-active-round';
import { filter, map, Observable, of, switchMap } from 'rxjs';
import { RESULT_REGISTRY } from '@app/standalone/content-results/result-registry';
import { CountdownTimerComponent } from '@app/standalone/countdown-timer/countdown-timer.component';
import { ServerTimeService } from '@app/core/services/util/server-time.service';
import { OnboardingAnchor } from '@app/core/models/onboarding';
import { OnboardingAnchorDirective } from '@app/standalone/onboarding/onboarding-anchor.directive';
import {
  AnsweringRound,
  answeringEndDate,
  isRoundOver as isRoundOverAt,
  roundKey,
} from '@app/standalone/countdown-timer/answering';
import {
  getContentTypeIcons,
  isContentCompatibleWithQuestionnaireType,
} from '@app/core/utils/questionnaire-format';

@Component({
  selector: 'app-content-list',
  templateUrl: './content-list.component.html',
  styleUrls: ['./content-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    FlexModule,
    MatActionList,
    CdkDropList,
    NgClass,
    ExtendedModule,
    MatListItem,
    CdkDrag,
    RouterLink,
    NgStyle,
    RenderedTextComponent,
    NgTemplateOutlet,
    MatIconButton,
    TrackInteractionDirective,
    MatTooltip,
    MatIcon,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    MatDivider,
    MatMenuContent,
    HotkeyDirective,
    PulsatingCircleComponent,
    A11yRenderedBodyPipe,
    TranslocoPipe,
    CountdownTimerComponent,
    OnboardingAnchorDirective,
  ],
})
export class ContentListComponent extends DragDropBaseComponent<CreatorContentDetailsFragment> {
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslocoService);
  private readonly mutations = mutationHelper();
  private readonly dialogService = inject(DialogService);
  private readonly contentResultsService = inject(ContentResultsService);
  private readonly contentPublishService = inject(ContentPublishService);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private readonly serverTimeService = inject(ServerTimeService);
  private readonly route = inject(ActivatedRoute);
  private readonly deleteContentById = inject(DeleteQuestionnaireContentGql);
  private readonly deleteAnswersByContentId = inject(
    DeleteQuestionnaireAnswersByContentIdGql
  );
  private readonly resetBannedShortAnswerKeywords = inject(
    ResetBannedQuestionnaireShortAnswerContentKeywordsGql
  );
  private readonly resetBannedWordcloudKeywords = inject(
    ResetBannedQuestionnaireWordcloudContentKeywordsGql
  );
  private readonly duplicateQuestionnaireContent = inject(
    DuplicateQuestionnaireContentGql
  );
  private readonly copyQuestionnaireContentToQuestionnaire = inject(
    CopyQuestionnaireContentToQuestionnaireGql
  );
  private readonly moveQuestionnaireContentToQuestionnaire = inject(
    MoveQuestionnaireContentToQuestionnaireGql
  );
  private readonly questionnairesByRoomId = inject(QuestionnairesByRoomIdGql);
  private readonly updateQuestionnaireContentOrder = inject(
    UpdateQuestionnaireContentOrderGql
  );
  private readonly startQuestionnaireContent = inject(
    StartQuestionnaireContentGql
  );
  private readonly startQuestionnaireContentRound = inject(
    StartQuestionnaireContentRoundGql
  );
  private readonly stopQuestionnaireContent = inject(
    StopQuestionnaireContentGql
  );
  private readonly publishQuestionnaireContentUpTo = inject(
    PublishQuestionnaireUpToContentGql
  );
  private readonly toggleTextContentAnswersPublished = inject(
    ToggleQuestionnaireTextContentAnswersPublishedGql
  );

  publishingDivider = viewChild<ElementRef>('publishingDivider');
  roomId = input.required<string>();
  questionnaire = input.required<QuestionnaireDetailsFragment>();
  contents = input.required<CreatorContentDetailsFragment[]>();
  isModerator = input(false);
  attributionsExist = input(false);
  selectedContentId = input<string | undefined>();
  startedContentId = input<string | undefined>();
  startedContentChanged = output<string>();

  readonly questionnairesResult = toSignal(
    toObservable(this.roomId).pipe(
      switchMap((roomId) => {
        return this.questionnairesByRoomId.watch({
          variables: { roomId },
        }).valueChanges;
      })
    )
  );

  readonly questionnaires = computed(() => {
    return (
      this.questionnairesResult()?.data?.questionnairesByRoomId ?? []
    ).filter((n): n is QuestionnaireSummaryFragment => !!n);
  });

  sortableContents = linkedSignal(() => [...this.contents()]);

  publishedContentId = linkedSignal(
    () => this.questionnaire().publishedUpToContent?.id
  );

  /** Follows the divider, which moves before the server confirms it. */
  readonly publishedUpToPosition = computed(() => {
    const id = this.publishedContentId();
    return this.contents().find((c) => c.id === id)?.position ?? undefined;
  });

  /** The content an onboarding tip suggests starting first. */
  readonly firstAnswerableContentId = computed(
    () =>
      this.contents().find((c) => c.formatData.format !== ContentType.Slide)?.id
  );

  contentTypes: string[] = Object.values(ContentType);

  activeMenuIndex?: number;
  activeContentId?: string;
  markdownFeatureset = MarkdownFeatureset.MINIMUM;

  ContentType: typeof ContentType = ContentType;
  OnboardingAnchor = OnboardingAnchor;
  QuestionnaireType = QuestionnaireType;
  readonly formatsWithBannableAnswers = [
    ContentType.ShortAnswer,
    ContentType.Wordcloud,
  ];

  readonly iconList = getContentTypeIcons();

  readonly answeringEndDate = answeringEndDate;

  publishingChangeActive = false;
  publishingChangePosition?: number;

  constructor() {
    super();

    effect(() => {
      this.dragDroplist = [...this.sortableContents()];
    });
  }

  deleteContent(id: string, body: string) {
    const dialogRef = this.dialogService.openDeleteDialog(
      'content',
      'creator.dialog.really-delete-content',
      body,
      undefined,
      () =>
        this.deleteContentById
          .mutate({
            variables: { id },
            refetchQueries: [
              {
                query: QuestionnaireContentsByQuestionnaireIdDocument,
                variables: { questionnaireId: this.questionnaire().id },
              },
              QuestionnairesByRoomIdDocument,
            ],
          })
          .pipe(this.mutations.reportErrors())
    );
    dialogRef.afterClosed().subscribe((result) => {
      if (result) {
        if (this.selectedContentId() === id) {
          this.router.navigate(['.', this.getSuccessorId(id) ?? 'create'], {
            relativeTo: this.route,
            onSameUrlNavigation: 'reload',
            replaceUrl: true,
          });
        }
        const msg = this.translateService.translate(
          'creator.content.content-deleted'
        );
        this.notificationService.showAdvanced(
          msg,
          AdvancedSnackBarTypes.WARNING
        );
      }
    });
  }

  /** The content taking the place of the deleted one, else the one before it. */
  private getSuccessorId(deletedId: string): string | undefined {
    const index = this.contents().findIndex((c) => c.id === deletedId);
    const remaining = this.contents().filter((c) => c.id !== deletedId);
    return remaining[Math.min(Math.max(index, 0), remaining.length - 1)]?.id;
  }

  deleteAnswers(content: CreatorContentDetailsFragment) {
    this.dialogService.openDeleteDialog(
      'content-answers',
      'creator.dialog.really-delete-answers',
      undefined,
      undefined,
      () =>
        this.deleteAnswersByContentId
          .mutate({
            variables: { contentId: content.id },
            // The content starts over with a new round, which the results
            // views only learn about from its refetched rounds.
            update: () =>
              this.contentResultsService.clearPresentationSelectedRoundIds(
                content.id
              ),
            refetchQueries: [
              {
                query: QuestionnaireRoundsByContentIdDocument,
                variables: { contentId: content.id },
              },
            ],
          })
          .pipe(this.mutations.reportErrors())
    );
  }

  isRangePublished(): boolean {
    return (
      this.questionnaire().published &&
      this.questionnaire().publishingMode !== QuestionnairePublishingMode.All
    );
  }

  isPublished(index: number): boolean {
    return this.contentPublishService.isIndexPublished(
      this.questionnaire().published,
      this.questionnaire().publishingMode,
      index,
      this.publishedUpToPosition()
    );
  }

  isLiveMode(): boolean {
    return this.contentPublishService.isLive(this.questionnaire());
  }

  supportsRounds(content: CreatorContentDetailsFragment): boolean {
    return !!RESULT_REGISTRY[content.formatData.format].supportsRounds;
  }

  /**
   * The round whose countdown has run out. Time passing changes no data, so
   * this is what lets the round-over state follow the countdown.
   */
  private readonly expiredRoundKey = signal<string | undefined>(undefined);

  readonly activeRoundOver = computed(() =>
    this.isRoundOver(this.questionnaire().activeRound)
  );

  isLiveRow(content: CreatorContentDetailsFragment): boolean {
    return (
      this.isLiveMode() &&
      this.questionnaire().activeRound?.id === content.activeRound?.id &&
      !this.activeRoundOver()
    );
  }

  canModifyAnswersOrRounds(content: CreatorContentDetailsFragment): boolean {
    if (!this.isLiveMode()) {
      return true;
    }
    return !!content.activeRound && this.isRoundOver(content.activeRound);
  }

  isRoundOver(round: CreatorContentDetailsFragment['activeRound']): boolean {
    if (round && roundKey(round) === this.expiredRoundKey()) {
      return this.isLiveMode();
    }
    return isRoundOverAt(
      round,
      this.serverTimeService.determineServerTime().getTime(),
      this.isLiveMode()
    );
  }

  onRoundCountdownFinished(round: AnsweringRound | null | undefined): void {
    this.expiredRoundKey.set(roundKey(round));
  }

  openedMenu(index: number) {
    this.activeMenuIndex = index;
  }

  closedMenu() {
    this.activeMenuIndex = undefined;
  }

  updateActive(contentId: string) {
    this.activeContentId = contentId;
  }

  resetBannedAnswers(contentId: string, format: ContentType) {
    const reset$: Observable<unknown> =
      format === ContentType.ShortAnswer
        ? this.resetBannedShortAnswerKeywords.mutate({
            variables: { contentId },
          })
        : this.resetBannedWordcloudKeywords.mutate({
            variables: { contentId },
          });
    reset$.pipe(this.mutations.handleErrors()).subscribe({
      next: () => {
        const msg = this.translateService.translate(
          'creator.content.banned-keywords-reset'
        );
        this.notificationService.showAdvanced(
          msg,
          AdvancedSnackBarTypes.WARNING
        );
      },
    });
  }

  private getSortIndex(
    index: number,
    indexIsNotPublishingIndex = true
  ): number {
    const publishingIndex = this.publishedUpToPosition();
    return (
      index -
      (this.isRangePublished() &&
      publishingIndex != null &&
      index > publishingIndex &&
      indexIsNotPublishingIndex
        ? 1
        : 0)
    );
  }

  dropContent(prev: number, current: number) {
    if (prev === current) {
      return;
    }
    const oldPublishingIndex = this.publishedUpToPosition();
    const prevContentIndex = this.getSortIndex(
      prev,
      prev !== oldPublishingIndex
    );
    const currentContentIndex = this.getSortIndex(current);
    const previousOrder = [...this.dragDroplist];
    this.moveItem(prevContentIndex, currentContentIndex);
    this.sortableContents.set(this.dragDroplist);
    this.updateQuestionnaireContentOrder
      .mutate({
        variables: {
          questionnaireId: this.questionnaire().id,
          contentIds: this.dragDroplist.map((content) => content.id),
        },
      })
      .pipe(this.mutations.reportErrors())
      .subscribe({
        error: () => {
          this.sortableContents.set(previousOrder);
          this.dragDroplist = previousOrder;
        },
      });
  }

  dropPublishingDivider(event: CdkDragDrop<CreatorContentDetailsFragment[]>) {
    this.publishingChangeActive = false;
    this.publishingChangePosition = undefined;
    const newPublishingIndex = event.currentIndex - 1;
    if (this.publishedUpToPosition() !== newPublishingIndex) {
      this.updatePublishingRangeToIndex(newPublishingIndex);
    }
  }

  movePublishingDividerUp(index: number) {
    if (index > 0) {
      this.movePublishingDivider(index - 1);
    }
  }

  movePublishingDividerDown(index: number) {
    if (index < this.dragDroplist.length - 1) {
      this.movePublishingDivider(index + 1);
    }
  }

  private movePublishingDivider(index: number) {
    if (!this.isLiveMode()) {
      this.updatePublishingRangeToIndex(index);
      this.publishingDivider()?.nativeElement.focus();
    }
  }

  private updatePublishingRangeToIndex(index: number) {
    const publishToContentId = this.contents().find(
      (c) => c.position === index
    )?.id;
    if (!publishToContentId) {
      return;
    }
    this.publishedContentId.set(publishToContentId);
    this.publishQuestionnaireContentUpTo
      .mutate({
        variables: {
          questionnaireId: this.questionnaire().id,
          contentId: publishToContentId,
        },
      })
      .pipe(this.mutations.reportErrors())
      .subscribe({
        error: () => {
          this.publishedContentId.set(
            this.questionnaire().publishedUpToContent?.id
          );
        },
      });
  }

  onSortChanged(event: CdkDragSortEvent) {
    if (this.publishingChangeActive) {
      this.publishingChangePosition = event.currentIndex;
    }
    this.changeDetectorRef.detectChanges();
  }

  getPercentageString(value?: number): string {
    return value?.toFixed() + '\u202F%';
  }

  isCompatibleWithQuestionnaireType(
    content: CreatorContentDetailsFragment,
    groupType: QuestionnaireType
  ): boolean {
    return isContentCompatibleWithQuestionnaireType(content, groupType);
  }

  isText(formatData: ContentFormatData): formatData is TextContentFormatData {
    return formatData.__typename === 'TextContentFormatData';
  }

  toggleTextAnswersPublished(content: CreatorContentDetailsFragment) {
    if (!this.isText(content.formatData)) {
      return;
    }
    this.toggleTextContentAnswersPublished
      .mutate({
        variables: {
          contentId: content.id,
          published: !content.formatData.answersPublished,
        },
      })
      .pipe(this.mutations.handleErrors())
      .subscribe();
  }

  duplicateContent(id: string) {
    this.duplicateQuestionnaireContent
      .mutate({
        variables: { id },
        refetchQueries: [
          {
            query: QuestionnaireContentsByQuestionnaireIdDocument,
            variables: { questionnaireId: this.questionnaire().id },
          },
          QuestionnairesByRoomIdDocument,
        ],
      })
      .pipe(this.mutations.handleErrors())
      .subscribe({
        next: (r) => {
          if (r.data?.duplicateQuestionnaireContent) {
            const msg = this.translateService.translate(
              'creator.content.content-has-been-duplicated'
            );
            this.notificationService.showAdvanced(
              msg,
              AdvancedSnackBarTypes.SUCCESS
            );
          }
        },
        error: (e) => this.notificationService.showOnRequestClientError(e),
      });
  }

  private executeContentAction(
    action: 'copy' | 'move',
    contentId: string,
    target: { id: string; name: string } | undefined,
    mutation: (
      contentId: string,
      questionnaireId: string
    ) => Observable<unknown>
  ) {
    const questionnaire$ = target
      ? of(target)
      : this.dialogService
          .openQuestionnaireCreationDialog(this.roomId())
          .afterClosed();

    questionnaire$
      .pipe(
        filter((q): q is { id: string; name: string } => !!q),

        switchMap((q) =>
          mutation(contentId, q.id).pipe(
            this.mutations.handleErrors(),
            map(() => q)
          )
        )
      )
      .subscribe({
        next: (q) => {
          const msg = this.translateService.translate(
            `creator.content.${action === 'copy' ? 'copied' : 'moved'}-to-content-group`,
            { series: q.name }
          );

          this.notificationService.showAdvanced(
            msg,
            AdvancedSnackBarTypes.SUCCESS
          );
        },
      });
  }

  performContentAction(
    action: 'copy' | 'move',
    contentId: string,
    target?: { id: string; name: string }
  ) {
    this.executeContentAction(
      action,
      contentId,
      target,
      (contentId, questionnaireId) =>
        action === 'copy'
          ? this.copyQuestionnaireContentToQuestionnaire.mutate({
              variables: { contentId, questionnaireId },
              refetchQueries: [QuestionnairesByRoomIdDocument],
            })
          : this.moveQuestionnaireContentToQuestionnaire.mutate({
              variables: { contentId, questionnaireId },
              refetchQueries: [
                {
                  query: QuestionnaireContentsByQuestionnaireIdDocument,
                  variables: { questionnaireId: this.questionnaire().id },
                },
                QuestionnairesByRoomIdDocument,
              ],
            })
    );
  }

  startContent(contentId: string) {
    this.startQuestionnaireContent
      .mutate({ variables: { contentId } })
      .pipe(this.mutations.handleErrors())
      .subscribe({
        next: (r) => {
          if (r.data?.startQuestionnaireContent) {
            this.startedContentChanged.emit(contentId);
            const msg = this.translateService.translate(
              'creator.content.content-started'
            );
            this.notificationService.showAdvanced(
              msg,
              AdvancedSnackBarTypes.SUCCESS
            );
          }
        },
      });
  }

  stopContent() {
    this.stopQuestionnaireContent
      .mutate({ variables: { questionnaireId: this.questionnaire().id } })
      .pipe(this.mutations.handleErrors())
      .subscribe({
        next: (r) => {
          if (r.data?.stopQuestionnaireContent) {
            const msg = this.translateService.translate(
              'creator.content.content-stopped'
            );
            this.notificationService.showAdvanced(
              msg,
              AdvancedSnackBarTypes.WARNING
            );
          }
        },
      });
  }

  startNewRound(contentId: string) {
    const dialogRef = this.dialogService.openStartNewRoundDialog(() =>
      this.startQuestionnaireContentRound
        .mutate({
          variables: { contentId },
          // The questionnaire's active round arrives with its push.
          update: (cache, { data }) => {
            const round = data?.startQuestionnaireContentRound;
            if (round) {
              setActiveRound(cache, round);
            }
          },
          refetchQueries: [
            {
              query: QuestionnaireRoundsByContentIdDocument,
              variables: { contentId },
            },
          ],
        })
        .pipe(this.mutations.reportErrors())
    );
    dialogRef.afterClosed().subscribe((result) => {
      if (result) {
        this.startedContentChanged.emit(contentId);
        const msg = this.translateService.translate(
          'creator.content.new-round-started'
        );
        this.notificationService.showAdvanced(
          msg,
          AdvancedSnackBarTypes.SUCCESS
        );
      }
    });
  }
}
