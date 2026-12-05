import { z } from "zod";

export const EmployeeRoleSchema = z.enum([
  "agent_sales",
  "product_tech",
  "operations_trust",
  "marketing_growth",
]);

export const TargetRegionSchema = z.enum(["ID", "SG", "ID_SG"]);

export const DifficultyLevelSchema = z.enum([
  "Foundational",
  "Intermediate",
  "Advanced",
]);

export const BloomLevelSchema = z.enum(["Recall", "Application", "Analysis"]);
export type BloomLevel = z.infer<typeof BloomLevelSchema>;

export const QuizRequestSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(5, "Please enter a topic (at least 5 characters).")
    .max(200, "Topic must be 200 characters or fewer.")
    .refine(
      (val) => !/[\u0000-\u001F\u007F]/.test(val),
      "Topic cannot contain control characters."
    )
    .refine(
      (val) => /[a-zA-Z0-9\u00C0-\u024F]{3,}/.test(val.replace(/\s+/g, "")),
      "Topic must contain meaningful words (at least 3 alphanumeric characters)."
    ),
  role: EmployeeRoleSchema.default("agent_sales"),
  region: TargetRegionSchema.default("ID"),
  difficulty: DifficultyLevelSchema.default("Intermediate"),
  questionCount: z.number().int().min(5).max(10).default(6),
});

export type QuizRequest = z.infer<typeof QuizRequestSchema>;

export const BloomDistributionSchema = z.object({
  Recall: z.number().int().min(0),
  Application: z.number().int().min(0),
  Analysis: z.number().int().min(0),
});

export const PlannerOutputSchema = z.object({
  isValidTopic: z.boolean(),
  rejectionReason: z.string().nullable(),
  suggestedTopics: z.array(z.string()).max(3),
  normalizedTopic: z.string(),
  detectedRegion: TargetRegionSchema,
  learningObjectives: z.array(z.string()).min(0).max(4),
  searchQueries: z.array(z.string()).min(0).max(4),
  bloomDistribution: BloomDistributionSchema,
});

export type PlannerOutput = z.infer<typeof PlannerOutputSchema>;

export const GroundedSourceSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string().url(),
  domain: z.string(),
});

export type GroundedSource = z.infer<typeof GroundedSourceSchema>;

export const GroundingModeSchema = z.enum(["tavily", "rss_snippets", "ungrounded"]);
export type GroundingMode = z.infer<typeof GroundingModeSchema>;

export const GroundingBundleSchema = z.object({
  factBrief: z.string(),
  sources: z.array(GroundedSourceSchema),
  searchQueriesExecuted: z.array(z.string()),
  isFallbackUngrounded: z.boolean(),
  groundingMode: GroundingModeSchema.default("ungrounded"),
  fallbackNotice: z.string().nullable().default(null),
});

export type GroundingBundle = z.infer<typeof GroundingBundleSchema>;

export const OptionIdSchema = z.enum(["A", "B", "C", "D"]);
export type OptionId = z.infer<typeof OptionIdSchema>;

export const QuizOptionSchema = z.object({
  id: OptionIdSchema,
  text: z.string().min(1),
});

export const QuizQuestionSchema = z
  .object({
    id: z.string(),
    bloomLevel: BloomLevelSchema,
    scenarioContext: z.string().nullable(),
    questionText: z.string().min(15),
    options: z.array(QuizOptionSchema).length(4),
    correctOptionId: OptionIdSchema,
    explanation: z.string().min(20),
    workplaceRelevance: z.string().min(10),
    citedSourceIds: z.array(z.string()),
  })
  .refine(
    (q) => {
      const ids = new Set(q.options.map((o) => o.id));
      return ids.size === 4 && ids.has(q.correctOptionId);
    },
    { message: "Question must have unique A/B/C/D options and valid correctOptionId." }
  );

export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;

export const QuizDraftSchema = z.object({
  quizTitle: z.string().min(5),
  summary: z.string().min(10),
  questions: z.array(QuizQuestionSchema).min(5).max(10),
});

export type QuizDraft = z.infer<typeof QuizDraftSchema>;

export const TargetedPatchOutputSchema = z.object({
  patchedQuestions: z.array(QuizQuestionSchema).min(1),
});

export type TargetedPatchOutput = z.infer<typeof TargetedPatchOutputSchema>;

export const QuestionScoresSchema = z.object({
  factualGrounding: z.number().min(0).max(35),
  distractorQuality: z.number().min(0).max(25),
  clarityUnambiguity: z.number().min(0).max(20),
  roleRelevance: z.number().min(0).max(20),
});

export const QuestionAuditSchema = z.object({
  questionId: z.string(),
  scores: QuestionScoresSchema,
  totalScore: z.number().min(0).max(100),
  hasFactualConflict: z.boolean(),
  passed: z.boolean(),
  critique: z.string(),
  revisionDirective: z.string().nullable(),
});

export type QuestionAudit = z.infer<typeof QuestionAuditSchema>;

export const CriticReportSchema = z.object({
  overallScore: z.number().min(0).max(100),
  audits: z.array(QuestionAuditSchema),
  summaryNotes: z.string(),
});

export const CriticLlmReportSchema = CriticReportSchema.extend({
  audits: z.array(QuestionAuditSchema).min(1),
});

export type CriticReport = z.infer<typeof CriticReportSchema>;

export const TokenUsageSchema = z.object({
  promptTokens: z.number().int().min(0),
  candidatesTokens: z.number().int().min(0),
  totalTokens: z.number().int().min(0),
});

export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const StepIdSchema = z.enum([
  "planner",
  "grounder",
  "generator",
  "critic",
  "patcher",
]);

export type StepId = z.infer<typeof StepIdSchema>;

export const StepTraceSchema = z.object({
  step: StepIdSchema,
  label: z.string(),
  model: z.string(),
  tier: z.enum(["fast", "reasoning", "critic", "demo"]),
  fallbackUsed: z.boolean().default(false),
  durationMs: z.number().int().min(0),
  usage: TokenUsageSchema,
  summary: z.string(),
});

export type StepTrace = z.infer<typeof StepTraceSchema>;

export const PatchRecordSchema = z.object({
  questionId: z.string(),
  scoreBefore: z.number().min(0).max(100),
  scoreAfter: z.number().min(0).max(100),
  passedAfter: z.boolean(),
  decision: z.enum(["accepted", "reverted"]).default("accepted"),
  rollbackReason: z.string().nullable().default(null),
  directive: z.string(),
  beforeQuestion: QuizQuestionSchema,
  afterQuestion: QuizQuestionSchema,
});

export type PatchRecord = z.infer<typeof PatchRecordSchema>;

export const PipelineResultSchema = z.object({
  runId: z.string(),
  mode: z.enum(["live", "demo"]),
  generatedAt: z.string(),
  request: QuizRequestSchema,
  plan: PlannerOutputSchema,
  grounding: GroundingBundleSchema,
  quiz: QuizDraftSchema,
  initialCritic: CriticReportSchema,
  finalCritic: CriticReportSchema,
  criticSkipped: z.boolean().default(false),
  criticSkipReason: z.string().nullable().default(null),
  patches: z.array(PatchRecordSchema),
  steps: z.array(StepTraceSchema),
  totalDurationMs: z.number().int().min(0),
  totalUsage: TokenUsageSchema,
});

export type PipelineResult = z.infer<typeof PipelineResultSchema>;

export type PipelineErrorCode =
  | "INVALID_REQUEST"
  | "MISSING_API_KEY"
  | "RATE_LIMIT"
  | "AUTH_ERROR"
  | "MODEL_NOT_FOUND"
  | "PARSE_ERROR"
  | "UNKNOWN_ERROR";

export type PipelineEvent =
  | {
      type: "step:start";
      step: StepId;
      label: string;
      model: string;
      tier: "fast" | "reasoning" | "critic" | "demo";
    }
  | {
      type: "step:complete";
      trace: StepTrace;
      planner?: PlannerOutput;
    }
  | {
      type: "grounding:sources";
      grounding: GroundingBundle;
    }
  | {
      type: "critic:review";
      phase: "initial" | "final";
      report: CriticReport;
      failingIds: string[];
    }
  | {
      type: "critic:skipped";
      phase: "critic" | "patcher";
      reason: string;
    }
  | {
      type: "patch:applied";
      patches: PatchRecord[];
    }
  | {
      type: "guardrail:rejected";
      reason: string;
      suggestedTopics: string[];
      trace: StepTrace;
    }
  | {
      type: "quiz:ready";
      result: PipelineResult;
    }
  | {
      type: "pipeline:error";
      code: PipelineErrorCode;
      message: string;
      suggestDemoMode: boolean;
    };
