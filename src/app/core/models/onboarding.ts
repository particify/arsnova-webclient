import { UiConfig } from '@app/core/models/api-config';
import { getQuestionnaireTypeIcons } from '@app/core/utils/questionnaire-format';
import { OnboardingFeature, QuestionnaireType } from '@gql/generated/graphql';

/**
 * The position in a feature's tip chain.
 * `WAIT` shows no tip: it is the time between sharing and the first response.
 */
export enum OnboardingStep {
  OPEN = 'OPEN',
  START = 'START',
  PLAY = 'PLAY',
  SHARE = 'SHARE',
  WAIT = 'WAIT',
  BACK = 'BACK',
}

export interface OnboardingRoomState {
  feature: OnboardingFeature;
  step: OnboardingStep;
}

/** Keyed by {@link onboardingRoomKey}. */
export type OnboardingState = Record<string, OnboardingRoomState>;

/**
 * Room IDs reach onboarding with and without dashes, as v3 code strips them,
 * so state is kept under the ID without them.
 */
export function onboardingRoomKey(roomId: string): string {
  return roomId.replaceAll('-', '').toLowerCase();
}

/**
 * What a page knows about the feature being onboarded.
 * A fact left out is unknown and never moves the chain.
 */
export interface OnboardingFacts {
  opened?: boolean;
  started?: boolean;
  /** Whether contents are started one by one, which only a live series does. */
  liveMode?: boolean;
  played?: boolean;
  responded?: boolean;
}

/** Anchor keys of the elements tips point at. */
export enum OnboardingAnchor {
  LIVE_FEEDBACK_OPEN = 'live-feedback-open',
  LIVE_FEEDBACK_TOGGLE = 'live-feedback-toggle',
  OVERVIEW_NAV = 'overview-nav',
  QNA_OPEN = 'qna-open',
  QNA_START = 'qna-start',
  SERIES_PLAY = 'series-play',
  SERIES_PUBLISH = 'series-publish',
  SERIES_ROW = 'series-row',
  SHARE = 'share',
}

/** Series rows are listed side by side, so their keys carry the series ID. */
export function seriesRowAnchor(questionnaireId: string): string {
  return `${OnboardingAnchor.SERIES_ROW}:${questionnaireId}`;
}

/** Matches the key itself and keys qualified with an ID, as series rows are. */
export function anchorMatches(anchor: OnboardingAnchor, key: string): boolean {
  return key === anchor || key.startsWith(anchor + ':');
}

interface OnboardingTipSpec {
  anchor: OnboardingAnchor;
  /** One-based, as shown in the counter; a sub-step shares its number. */
  number: number;
  /** Defaults to the feature's icon. */
  icon?: string;
  /**
   * The target is on the feature's own page, so away from it the tip of the
   * first step, leading there, stands in.
   */
  onFeaturePage?: boolean;
}

interface OnboardingStepSpec {
  step: OnboardingStep;
  /** A step without one shows nothing and is passed by facts only. */
  tip?: OnboardingTipSpec;
  /** The facts showing the step is reached; without, facts never reach it. */
  reachedWhen?: (facts: OnboardingFacts) => boolean;
}

function openStep(anchor: OnboardingAnchor): OnboardingStepSpec {
  return { step: OnboardingStep.OPEN, tip: { anchor, number: 1 } };
}

function startStep(anchor: OnboardingAnchor): OnboardingStepSpec {
  return {
    step: OnboardingStep.START,
    tip: { anchor, number: 2, onFeaturePage: true },
    reachedWhen: (f) => !!f.opened,
  };
}

function shareStep(
  reachedWhen: (facts: OnboardingFacts) => boolean = (f) => !!f.started
): OnboardingStepSpec {
  return {
    step: OnboardingStep.SHARE,
    tip: { anchor: OnboardingAnchor.SHARE, number: 3, icon: 'share' },
    reachedWhen,
  };
}

const WAIT_STEP: OnboardingStepSpec = { step: OnboardingStep.WAIT };

const BACK_STEP: OnboardingStepSpec = {
  step: OnboardingStep.BACK,
  tip: { anchor: OnboardingAnchor.OVERVIEW_NAV, number: 4, icon: 'check' },
  reachedWhen: (f) => !!f.responded,
};

/**
 * Each feature's steps, in the order they are passed.
 * The facts reported move the chain to the last step they reach; a tip's own
 * action or a click on its target moves it to the next step.
 */
const ONBOARDING_CHAINS: Record<OnboardingFeature, OnboardingStepSpec[]> = {
  [OnboardingFeature.LiveFeedback]: [
    openStep(OnboardingAnchor.LIVE_FEEDBACK_OPEN),
    startStep(OnboardingAnchor.LIVE_FEEDBACK_TOGGLE),
    shareStep(),
    WAIT_STEP,
    BACK_STEP,
  ],
  [OnboardingFeature.Qna]: [
    openStep(OnboardingAnchor.QNA_OPEN),
    startStep(OnboardingAnchor.QNA_START),
    shareStep(),
    WAIT_STEP,
    BACK_STEP,
  ],
  [OnboardingFeature.Quiz]: [
    openStep(OnboardingAnchor.SERIES_ROW),
    startStep(OnboardingAnchor.SERIES_PUBLISH),
    {
      step: OnboardingStep.PLAY,
      tip: {
        anchor: OnboardingAnchor.SERIES_PLAY,
        number: 2,
        icon: 'play_arrow',
        onFeaturePage: true,
      },
      reachedWhen: (f) => !!f.started,
    },
    // Outside live mode, publishing opens all contents, so nothing is played.
    shareStep((f) => !!f.started && (f.liveMode === false || !!f.played)),
    WAIT_STEP,
    BACK_STEP,
  ],
  [OnboardingFeature.Survey]: [
    openStep(OnboardingAnchor.SERIES_ROW),
    startStep(OnboardingAnchor.SERIES_PUBLISH),
    shareStep(),
    WAIT_STEP,
    BACK_STEP,
  ],
};

function stepIndex(feature: OnboardingFeature, step: OnboardingStep): number {
  return ONBOARDING_CHAINS[feature].findIndex((s) => s.step === step);
}

export function isStepBefore(
  feature: OnboardingFeature,
  a: OnboardingStep,
  b: OnboardingStep
): boolean {
  return stepIndex(feature, a) < stepIndex(feature, b);
}

/** The last step the facts reach, if any. */
export function stepForFacts(
  feature: OnboardingFeature,
  facts: OnboardingFacts
): OnboardingStep | undefined {
  return ONBOARDING_CHAINS[feature].findLast((s) => s.reachedWhen?.(facts))
    ?.step;
}

/**
 * The step a tip's own action or a click on its target leads to, if the step
 * is not the last.
 */
export function nextStep(
  feature: OnboardingFeature,
  step: OnboardingStep
): OnboardingStep | undefined {
  return ONBOARDING_CHAINS[feature][stepIndex(feature, step) + 1]?.step;
}

export interface OnboardingTip {
  feature: OnboardingFeature;
  step: OnboardingStep;
  /** One-based, as shown in the counter. */
  number: number;
  total: number;
  anchor: OnboardingAnchor;
  icon: string;
  /** Translation key prefix of `title`, `body`, `emphasis` and `action`. */
  textKey: string;
  last: boolean;
}

const FEATURE_TEXT_KEYS: Record<OnboardingFeature, string> = {
  [OnboardingFeature.LiveFeedback]: 'live-feedback',
  [OnboardingFeature.Qna]: 'qna',
  [OnboardingFeature.Quiz]: 'quiz',
  [OnboardingFeature.Survey]: 'survey',
};

/** The feature's part of translation keys. */
export function onboardingFeatureKey(feature: OnboardingFeature): string {
  return FEATURE_TEXT_KEYS[feature];
}

/** The icons the features have elsewhere in the app. */
export const ONBOARDING_FEATURE_ICONS: Record<OnboardingFeature, string> = {
  [OnboardingFeature.LiveFeedback]: 'thumbs_up_down',
  [OnboardingFeature.Qna]: 'question_answer',
  [OnboardingFeature.Quiz]:
    getQuestionnaireTypeIcons().get(QuestionnaireType.Quiz) ?? '',
  [OnboardingFeature.Survey]:
    getQuestionnaireTypeIcons().get(QuestionnaireType.Survey) ?? '',
};

export function onboardingTip(
  feature: OnboardingFeature,
  step: OnboardingStep
): OnboardingTip | undefined {
  const chain = ONBOARDING_CHAINS[feature];
  const spec = chain.find((s) => s.step === step)?.tip;
  if (!spec) {
    return undefined;
  }
  return {
    feature,
    step,
    number: spec.number,
    total: Math.max(...chain.map((s) => s.tip?.number ?? 0)),
    anchor: spec.anchor,
    icon: spec.icon ?? ONBOARDING_FEATURE_ICONS[feature],
    textKey: `onboarding.tips.${FEATURE_TEXT_KEYS[feature]}.${step.toLowerCase()}`,
    last: chain.at(-1)?.step === step,
  };
}

/** The tips that may show for a step, in order of preference. */
export function onboardingTipCandidates(
  roomState: OnboardingRoomState
): OnboardingTip[] {
  const { feature, step } = roomState;
  const chain = ONBOARDING_CHAINS[feature];
  const spec = chain.find((s) => s.step === step);
  const steps = spec?.tip?.onFeaturePage ? [step, chain[0].step] : [step];
  return steps
    .map((s) => onboardingTip(feature, s))
    .filter((t): t is OnboardingTip => !!t);
}

/** The feature a series of the type is onboarded as, if any. */
export function featureOfQuestionnaireType(
  type?: QuestionnaireType
): OnboardingFeature | undefined {
  switch (type) {
    case QuestionnaireType.Quiz:
      return OnboardingFeature.Quiz;
    case QuestionnaireType.Survey:
      return OnboardingFeature.Survey;
    default:
      return undefined;
  }
}

/** Features that need a template, which only exists in some languages. */
const TEMPLATE_FEATURES: readonly OnboardingFeature[] = [
  OnboardingFeature.Survey,
  OnboardingFeature.Quiz,
];

/** In the order the start page offers them. */
const OFFERED_FEATURES: readonly OnboardingFeature[] = [
  OnboardingFeature.Survey,
  OnboardingFeature.Quiz,
  OnboardingFeature.Qna,
  OnboardingFeature.LiveFeedback,
];

const FALLBACK_TEMPLATE_LANGUAGE = 'en';

/**
 * The features the start page offers, read from the public UI configuration
 * (`ui.onboarding.templateLanguages`, a list of languages per feature).
 * A template feature is offered when it has a template in the active language
 * or in English.
 */
export function availableOnboardingFeatures(
  ui: UiConfig | undefined,
  language: string
): OnboardingFeature[] {
  const templateLanguages = ui?.['onboarding']?.['templateLanguages'] ?? {};
  return OFFERED_FEATURES.filter((feature) => {
    if (!TEMPLATE_FEATURES.includes(feature)) {
      return true;
    }
    const languages: unknown = templateLanguages[feature];
    return (
      Array.isArray(languages) &&
      (languages.includes(language) ||
        languages.includes(FALLBACK_TEMPLATE_LANGUAGE))
    );
  });
}
