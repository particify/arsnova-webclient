import { PresentationService } from '@app/core/services/util/presentation.service';
import { ThemeService } from '@app/core/theme/theme.service';
import { ChoiceResultsComponent } from '@app/standalone/content-results/choice-results/choice-results.component';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, Observable, of, Subject } from 'rxjs';
import { getTranslocoModule } from '@testing/transloco-testing.module';
import { configureTestModule } from '@testing/test.setup';
import {
  Content,
  ContentType,
  CurrentUserWithSettingsGql,
  QuestionnaireRoundsByContentIdGql,
  Round,
  UserUiSettings,
} from '@gql/generated/graphql';
import { ContentResultsComponent } from './content-results.component';
import { ContentResultsService } from './content-results.service';

function choiceContent(): Content {
  return {
    __typename: 'Content',
    id: 'content-1',
    body: 'Which one is correct?',
    hasCorrectAnswer: true,
    answerCount: 4,
    correctAnswerCount: 3,
    hasAnswers: true,
    formatData: {
      __typename: 'ChoiceContentFormatData',
      format: ContentType.Choice,
      multiple: false,
      correctOptionIndexes: [0],
      options: [
        { __typename: 'AnswerOption', label: 'Answer 1' },
        { __typename: 'AnswerOption', label: 'Answer 2' },
      ],
    },
  };
}

function shortAnswerContent(): Content {
  return {
    __typename: 'Content',
    id: 'content-2',
    body: 'Capital of France?',
    hasCorrectAnswer: true,
    answerCount: 5,
    correctAnswerCount: 4,
    hasAnswers: true,
    abstentionCount: 1,
    formatData: {
      __typename: 'ShortAnswerContentFormatData',
      format: ContentType.ShortAnswer,
      correctTerms: ['Paris'],
    },
  };
}

function sortContent(): Content {
  return {
    __typename: 'Content',
    id: 'content-3',
    body: 'Order the planets by distance to the sun',
    hasCorrectAnswer: true,
    answerCount: 6,
    correctAnswerCount: 2,
    hasAnswers: true,
    formatData: {
      __typename: 'SortContentFormatData',
      format: ContentType.Sort,
      options: [
        { __typename: 'AnswerOption', label: 'Earth' },
        { __typename: 'AnswerOption', label: 'Mercury' },
      ],
      correctOrder: [1, 0],
    },
  };
}

function prioritizationContent(): Content {
  return {
    __typename: 'Content',
    id: 'content-4',
    body: 'What should change?',
    hasCorrectAnswer: false,
    answerCount: 6,
    hasAnswers: true,
    formatData: {
      __typename: 'PrioritizationContentFormatData',
      format: ContentType.Prioritization,
      assignablePoints: 100,
      options: [
        { __typename: 'AnswerOption', label: 'More exercises' },
        { __typename: 'AnswerOption', label: 'Shorter lectures' },
      ],
    },
  };
}

function binaryContent(): Content {
  return {
    __typename: 'Content',
    id: 'content-5',
    body: 'Is the earth round?',
    hasCorrectAnswer: true,
    answerCount: 10,
    correctAnswerCount: 9,
    hasAnswers: true,
    formatData: {
      __typename: 'BinaryContentFormatData',
      format: ContentType.Binary,
      correctAnswer: true,
    },
  };
}

describe('ContentResultsComponent', () => {
  let fixture: ComponentFixture<ContentResultsComponent>;
  let component: ContentResultsComponent;
  let contentResultsService: ContentResultsService;
  let refetchRounds: jasmine.Spy;
  let rounds$: BehaviorSubject<{
    dataState: 'complete';
    data: { questionnaireRoundsByContentId: Partial<Round>[] };
  }>;

  function roundsResult(roundIds: string[]) {
    return {
      dataState: 'complete' as const,
      data: {
        questionnaireRoundsByContentId: roundIds.map((id, i) => ({
          __typename: 'Round' as const,
          id,
          roundNo: i + 1,
          closed: false,
        })),
      },
    };
  }

  interface SetUpOptions {
    content?: Content;
    isPresentation?: boolean;
    showCorrect?: boolean;
    rounds?: Partial<Round>[];
    settings?: UserUiSettings;
    /** The user's stored settings, which load at once unless given. */
    storedSettings$?: Observable<unknown>;
  }

  /**
   * Left inactive and non-standalone, so only the derivation of the inputs
   * handed to the format's results component is exercised.
   */
  function setUp(options: SetUpOptions = {}) {
    rounds$ = new BehaviorSubject(
      options.rounds
        ? {
            dataState: 'complete' as const,
            data: { questionnaireRoundsByContentId: options.rounds },
          }
        : roundsResult(['round-1'])
    );
    // Like the server, the reloaded rounds include the active round.
    refetchRounds = jasmine.createSpy('refetch').and.callFake(() => {
      const activeRoundId = component.content().activeRound?.id;
      if (activeRoundId) {
        rounds$.next(roundsResult(['round-1', activeRoundId]));
      }
      return Promise.resolve({});
    });
    configureTestModule(
      [getTranslocoModule(), ContentResultsComponent],
      [
        {
          provide: CurrentUserWithSettingsGql,
          useValue: {
            fetch: () => options.storedSettings$ ?? of({ data: {} }),
          },
        },
        {
          provide: QuestionnaireRoundsByContentIdGql,
          useValue: {
            watch: () => ({
              valueChanges: rounds$,
              refetch: refetchRounds,
            }),
          },
        },
      ]
    ).compileComponents();

    contentResultsService = TestBed.inject(ContentResultsService);

    fixture = TestBed.createComponent(ContentResultsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput(
      'content',
      options.content ?? choiceContent()
    );
    fixture.componentRef.setInput(
      'settings',
      options.settings ?? ({} as UserUiSettings)
    );
    fixture.componentRef.setInput('isPresentation', !!options.isPresentation);
    fixture.componentRef.setInput('showCorrect', !!options.showCorrect);
    fixture.detectChanges();
  }

  function stubFormatResults() {
    TestBed.overrideComponent(ChoiceResultsComponent, {
      set: { template: '' },
    });
    TestBed.overrideProvider(ThemeService, {
      useValue: { getBarColors: () => [], getColor: () => '' },
    });
    TestBed.overrideProvider(PresentationService, {
      useValue: { scale: () => 1 },
    });
  }

  function scoringInputs(): { showCorrect: boolean; isPresentation: boolean } {
    return component.componentInputs() as {
      showCorrect: boolean;
      isPresentation: boolean;
    };
  }

  it('reveals the correct answers in presentation only once toggled', () => {
    setUp({ isPresentation: true, showCorrect: true });
    expect(scoringInputs().showCorrect).toBe(false);

    contentResultsService.setCorrectResultsVisible(true);
    expect(scoringInputs().showCorrect).toBe(true);
  });

  it('reveals the correct answers outside presentation by entitlement', () => {
    setUp({ showCorrect: true });
    expect(scoringInputs().showCorrect).toBe(true);
  });

  it('keeps the correct answers hidden without entitlement', () => {
    setUp();
    contentResultsService.setCorrectResultsVisible(true);
    expect(scoringInputs().showCorrect).toBe(false);
  });

  it('tells a scored format that it renders in presentation', () => {
    setUp({ isPresentation: true });
    expect(scoringInputs().isPresentation).toBe(true);
  });

  it('tells a scored format that it renders outside presentation', () => {
    setUp();
    expect(scoringInputs().isPresentation).toBe(false);
  });

  it('tells a choice format how many participants have answered', () => {
    setUp();
    expect(
      (component.componentInputs() as { answerCount: number }).answerCount
    ).toBe(4);
  });

  it('counts no answers while the count is withheld from the participant', () => {
    setUp({
      content: {
        ...choiceContent(),
        answerCount: null,
        correctAnswerCount: null,
      },
    });
    expect(
      (component.componentInputs() as { answerCount: number }).answerCount
    ).toBe(0);
  });

  it('reloads the rounds once another round of the content became active', () => {
    setUp({
      content: { ...choiceContent(), activeRound: { id: 'round-1' } as Round },
    });
    expect(refetchRounds).not.toHaveBeenCalled();

    fixture.componentRef.setInput('content', {
      ...choiceContent(),
      activeRound: { id: 'round-2' } as Round,
    });
    fixture.detectChanges();

    expect(refetchRounds).toHaveBeenCalledTimes(1);
  });

  it('reloads cached rounds that predate the active round of the content', () => {
    // A reset replaced round-1, which is all the cached rounds still know.
    setUp({
      isPresentation: true,
      content: { ...choiceContent(), activeRound: { id: 'round-2' } as Round },
    });

    expect(refetchRounds).toHaveBeenCalledTimes(1);
    expect(component.componentInputs()['roundIds']).toEqual(['round-2']);
  });

  it('keeps the rounds while the same round stays active', () => {
    setUp({
      content: { ...choiceContent(), activeRound: { id: 'round-1' } as Round },
    });

    fixture.componentRef.setInput('content', {
      ...choiceContent(),
      answerCount: 5,
      activeRound: { id: 'round-1' } as Round,
    });
    fixture.detectChanges();

    expect(refetchRounds).not.toHaveBeenCalled();
  });

  it('hands the selected rounds to the format in round order', () => {
    setUp({
      rounds: [
        {
          __typename: 'Round',
          id: 'round-1',
          roundNo: 1,
          closed: true,
        },
        {
          __typename: 'Round',
          id: 'round-2',
          roundNo: 2,
          closed: false,
        },
      ],
    });

    component.selectedRoundIds.set(['round-2', 'round-1']);

    expect(
      (component.componentInputs() as { roundIds: string[] }).roundIds
    ).toEqual(['round-1', 'round-2']);
  });

  describe('results toggle', () => {
    beforeEach(() => stubFormatResults());

    function activate(active = true) {
      fixture.componentRef.setInput('active', active);
      fixture.detectChanges();
    }

    it('applies the settings as soon as the content becomes active', () => {
      setUp();
      fixture.componentRef.setInput('directShow', true);
      activate();

      expect(contentResultsService.resultsVisible()).toBeTrue();
    });

    describe('with settings loading late', () => {
      let storedSettings$: Subject<unknown>;

      function loadSettings() {
        storedSettings$.next({
          data: {
            currentUser: {
              uiSettings: { showContentResultsDirectly: false },
            },
          },
        });
        fixture.detectChanges();
      }

      beforeEach(() => {
        storedSettings$ = new Subject();
        setUp({ storedSettings$ });
        fixture.componentRef.setInput('directShow', true);
        activate();
      });

      it('shows the results the view asks for once they arrived', () => {
        loadSettings();

        expect(contentResultsService.resultsVisible()).toBeTrue();
      });

      it('leaves a later toggle alone when they arrive again', () => {
        loadSettings();
        expect(contentResultsService.resultsVisible()).toBeTrue();
        component.toggleAnswers();
        loadSettings();

        expect(contentResultsService.resultsVisible()).toBeFalse();
      });
    });

    it('starts over with the settings once the content is active again', () => {
      setUp();
      activate();
      component.toggleAnswers();
      expect(contentResultsService.resultsVisible()).toBeTrue();

      activate(false);
      activate();

      expect(contentResultsService.resultsVisible()).toBeFalse();
    });
  });

  it('lets a wordcloud ban keywords only where answers may be moderated', () => {
    setUp();
    fixture.componentRef.setInput('content', {
      ...choiceContent(),
      formatData: {
        __typename: 'WordcloudContentFormatData',
        format: ContentType.Wordcloud,
      },
    } as Content);
    const allowAnswerModeration = () =>
      (component.componentInputs() as { allowAnswerModeration: boolean })
        .allowAnswerModeration;
    expect(allowAnswerModeration()).toBeFalse();

    fixture.componentRef.setInput('allowAnswerModeration', true);
    expect(allowAnswerModeration()).toBeTrue();
  });

  it('hands a short answer its correct-answer summary without chart inputs', () => {
    setUp({ content: shortAnswerContent(), showCorrect: true });
    const inputs = component.componentInputs() as Record<string, unknown>;
    expect(inputs['showCorrect']).toBe(true);
    expect(inputs['hasCorrectAnswer']).toBe(true);
    expect(inputs['answerCount']).toBe(5);
    expect(inputs['correctAnswerCount']).toBe(4);
    expect(inputs['abstentionCount']).toBe(1);
    expect(inputs['formatData']).toEqual(shortAnswerContent().formatData);
    expect('rounds' in inputs).toBe(false);
    expect('visualizationUnitPercent' in inputs).toBe(false);
  });

  it('lets a short answer ban answers only where answers may be moderated', () => {
    setUp({ content: shortAnswerContent() });
    const inputs = () => component.componentInputs() as Record<string, unknown>;
    expect(inputs()['contentId']).toBe(shortAnswerContent().id);
    expect(inputs()['allowAnswerModeration']).toBe(false);

    fixture.componentRef.setInput('allowAnswerModeration', true);
    expect(inputs()['allowAnswerModeration']).toBe(true);
  });

  it('hands a sort its correct-answer summary, the visualization unit and the rounds', () => {
    setUp({
      content: sortContent(),
      showCorrect: true,
      settings: { contentVisualizationUnitPercent: true } as UserUiSettings,
    });
    const inputs = component.componentInputs() as Record<string, unknown>;
    expect(inputs['showCorrect']).toBe(true);
    expect(inputs['correctAnswerCount']).toBe(2);
    expect(inputs['formatData']).toEqual(sortContent().formatData);
    expect(inputs['visualizationUnitPercent']).toBe(true);
    // The rounds tell which of them are closed and need no updates.
    expect(inputs['rounds']).toEqual(component.rounds());
  });

  it('hands a prioritization its items, the visualization unit and the rounds only', () => {
    setUp({
      content: prioritizationContent(),
      showCorrect: true,
      settings: { contentVisualizationUnitPercent: true } as UserUiSettings,
    });
    const inputs = component.componentInputs() as Record<string, unknown>;
    expect(inputs['formatData']).toEqual(prioritizationContent().formatData);
    expect(inputs['visualizationUnitPercent']).toBe(true);
    expect('showCorrect' in inputs).toBe(false);
    expect(inputs['rounds']).toEqual(component.rounds());
  });

  it('hands a binary the scored chart inputs and the room language', () => {
    setUp({ content: binaryContent(), showCorrect: true });
    fixture.componentRef.setInput('language', 'de');
    const inputs = component.componentInputs() as Record<string, unknown>;
    expect(inputs['showCorrect']).toBe(true);
    expect(inputs['correctAnswerCount']).toBe(9);
    expect(inputs['language']).toBe('de');
    expect(inputs['rounds']).toEqual(component.rounds());
    expect('answersDirectlyBelowChart' in inputs).toBe(false);
  });
});
