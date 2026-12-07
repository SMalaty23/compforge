/**
 * The smart engine's first half (SMART.md §1 and §2, Samer's paper): what every stage and
 * group is for, who can meet whom, and what could be taken out with nothing changing.
 */
export {
  analyzeCompetition, analyzeStructure, hasRuleKey, JOB_ABOUT, JOB_LABEL, listNumbers, PAPER_JOBS,
  type CompetitionAnalysis, type GroupAnalysis, type Job, type StageAnalysis,
} from './jobs.ts';
export {
  describeOrigin, flowOf, matrixKey, meetMatrix, originKey,
  type Flow, type MeetMatrix, type MeetStage, type Origin,
} from './flow.ts';
export {
  applySimplify, checkEquivalence, EQUIVALENCE_LABEL, simplified, simplifiedCopy, SIMPLIFY_REPLAYS, SIMPLIFY_RULE_LABEL, simplifyPlan,
  type Equivalence, type EquivalenceCheck, type EquivalenceOptions, type EquivalenceWhat, type Retarget,
  type SimplifyCandidate, type SimplifyEffect, type SimplifyPlan, type SimplifyRule,
} from './simplify.ts';
