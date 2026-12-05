import { computeBloomDistribution, getRegionMeta, getRoleMeta } from "@/lib/domain";
import {
  addTokenUsage,
  classifyGeminiError,
  GeminiPipelineError,
  type LlmClient,
} from "@/lib/gemini";
import {
  buildCriticSystemPrompt,
  buildCriticUserPrompt,
  buildGeneratorUserPrompt,
  buildGrounderUserPrompt,
  buildPlannerUserPrompt,
  buildTargetedPatchUserPrompt,
  GENERATOR_SYSTEM_PROMPT,
  GROUNDER_SYSTEM_PROMPT,
  PATCHER_SYSTEM_PROMPT,
  PLANNER_SYSTEM_PROMPT,
} from "@/prompts";
import {
  CRITIC_RESPONSE_SCHEMA,
  PLANNER_RESPONSE_SCHEMA,
  QUIZ_DRAFT_RESPONSE_SCHEMA,
  TARGETED_PATCH_RESPONSE_SCHEMA,
} from "@/schemas/gemini-schemas";
import {
  CriticLlmReportSchema,
  PlannerOutputSchema,
  QuizDraftSchema,
  QuizQuestionSchema,
  TargetedPatchOutputSchema,
  type CriticReport,
  type GroundingBundle,
  type GroundingMode,
  type PatchRecord,
  type PipelineEvent,
  type PipelineResult,
  type QuestionAudit,
  type QuizDraft,
  type QuizQuestion,
  type QuizRequest,
  type StepId,
  type StepTrace,
  type TokenUsage,
} from "@/schemas/quiz";

const PASSING_SCORE_THRESHOLD = 80;

const DEFAULT_STEP_TIMEOUTS_MS: Record<StepId, number> = {
  planner: 18000,
  grounder: 18000,
  generator: 32000,
  critic: 18000,
  patcher: 20000,
};

export interface PipelineOptions {
  stepTimeoutsMs?: Partial<Record<StepId, number>>;
}

function zeroUsage(): TokenUsage {
  return { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 };
}

async function withStepTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  stepLabel: string
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${stepLabel} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Recomputes totalScore and pass/fail deterministically from the 4 sub-scores
 * so LLM arithmetic slips never falsely pass a weak question.
 */
export function normalizeCriticReport(report: CriticReport): CriticReport {
  const audits: QuestionAudit[] = report.audits.map((audit) => {
    const factual = Math.min(35, Math.max(0, Math.round(audit.scores.factualGrounding)));
    const distractor = Math.min(25, Math.max(0, Math.round(audit.scores.distractorQuality)));
    const clarity = Math.min(20, Math.max(0, Math.round(audit.scores.clarityUnambiguity)));
    const role = Math.min(20, Math.max(0, Math.round(audit.scores.roleRelevance)));
    const totalScore = factual + distractor + clarity + role;
    const passed = totalScore >= PASSING_SCORE_THRESHOLD && !audit.hasFactualConflict;

    return {
      ...audit,
      scores: {
        factualGrounding: factual,
        distractorQuality: distractor,
        clarityUnambiguity: clarity,
        roleRelevance: role,
      },
      totalScore,
      passed,
      revisionDirective: passed
        ? null
        : audit.revisionDirective ||
          audit.critique ||
          "Strengthen factual grounding and distractor plausibility.",
    };
  });

  const overallScore =
    audits.length > 0
      ? Math.round(
          audits.reduce((sum, item) => sum + item.totalScore, 0) / audits.length
        )
      : 0;

  return {
    overallScore,
    audits,
    summaryNotes: report.summaryNotes,
  };
}

/**
 * Strips any hallucinated source IDs not present in the GroundingBundle.
 */
export function sanitizeQuizCitations(
  questions: QuizQuestion[],
  grounding: GroundingBundle
): QuizQuestion[] {
  const validIds = new Set(grounding.sources.map((s) => s.id));
  return questions.map((q) => ({
    ...q,
    citedSourceIds: grounding.isFallbackUngrounded
      ? []
      : q.citedSourceIds.filter((id) => validIds.has(id)),
  }));
}

export async function runQuizPipeline(
  request: QuizRequest,
  llmClient: LlmClient,
  emit: (event: PipelineEvent) => void,
  options?: PipelineOptions
): Promise<PipelineResult | null> {
  const pipelineStart = Date.now();
  const timeouts: Record<StepId, number> = {
    ...DEFAULT_STEP_TIMEOUTS_MS,
    ...(options?.stepTimeoutsMs ?? {}),
  };
  const steps: StepTrace[] = [];
  let totalUsage = zeroUsage();

  const bloomDist = computeBloomDistribution(
    request.questionCount,
    request.difficulty
  );

  // =========================================================================
  // STEP 1: Guardrail & Query Planner (Fast Model)
  // =========================================================================
  const plannerModel = llmClient.getModelForTier("fast");
  emit({
    type: "step:start",
    step: "planner",
    label: "Step 1: Domain Guardrail & Curriculum Planner",
    model: plannerModel,
    tier: "fast",
  });

  const s1Start = Date.now();
  const plannerRes = await withStepTimeout(
    llmClient.generateStructuredJson({
      tier: "fast",
      systemPrompt: PLANNER_SYSTEM_PROMPT,
      userPrompt: buildPlannerUserPrompt(request, bloomDist),
      responseSchema: PLANNER_RESPONSE_SCHEMA,
      zodSchema: PlannerOutputSchema,
      maxOutputTokens: 1200,
      temperature: 0.1,
    }),
    timeouts.planner,
    "Step 1 (Planner)"
  );

  const plan = {
    ...plannerRes.data,
    bloomDistribution: bloomDist,
  };

  totalUsage = addTokenUsage(totalUsage, plannerRes.usage);
  const plannerTrace: StepTrace = {
    step: "planner",
    label: "Guardrail & Query Planner",
    model: plannerRes.model,
    tier: "fast",
    fallbackUsed: plannerRes.fallbackUsed,
    durationMs: Date.now() - s1Start,
    usage: plannerRes.usage,
    summary: plan.isValidTopic
      ? `Validated ${plan.detectedRegion} scope with ${plan.learningObjectives.length} objectives and ${plan.searchQueries.length} search queries.`
      : `Rejected off-topic input: ${plan.rejectionReason ?? "Out of 99 Group real-estate scope."}`,
  };
  steps.push(plannerTrace);
  emit({ type: "step:complete", trace: plannerTrace, planner: plan });

  if (!plan.isValidTopic) {
    emit({
      type: "guardrail:rejected",
      reason:
        plan.rejectionReason ||
        "This topic falls outside 99 Group's real estate, mortgage, and PropTech training domain.",
      suggestedTopics:
        plan.suggestedTopics.length > 0
          ? plan.suggestedTopics
          : [
              "Top skills of a property agent in 2025",
              "Property Market updates in Jakarta",
              "KPR & Refinancing Rules in Indonesia",
            ],
      trace: plannerTrace,
    });
    return null;
  }

  // =========================================================================
  // STEP 2: Live Web Grounding (Google Search Tool / Fast Model)
  // =========================================================================
  const grounderModel = llmClient.getModelForTier("fast");
  emit({
    type: "step:start",
    step: "grounder",
    label: "Step 2: Live Google Search Grounding",
    model: grounderModel,
    tier: "fast",
  });

  const s2Start = Date.now();
  let grounding: GroundingBundle;
  let grounderUsage = zeroUsage();
  let grounderFallback = false;
  let resolvedGrounderModel = grounderModel;

  try {
    const groundedRes = await withStepTimeout(
      llmClient.generateGroundedResearch({
        systemPrompt: GROUNDER_SYSTEM_PROMPT,
        userPrompt: buildGrounderUserPrompt(request, plan),
        maxOutputTokens: 1800,
        searchQueries: plan.searchQueries,
        region: plan.detectedRegion,
        fallbackTopic: plan.normalizedTopic || request.topic,
      }),
      timeouts.grounder,
      "Step 2 (Grounder)"
    );

    grounderUsage = groundedRes.usage;
    grounderFallback = groundedRes.fallbackUsed;
    resolvedGrounderModel = groundedRes.model;
    totalUsage = addTokenUsage(totalUsage, grounderUsage);

    const hasSources = groundedRes.sources.length > 0;
    const regionMeta = getRegionMeta(plan.detectedRegion);
    const resolvedGroundingMode: GroundingMode = hasSources
      ? groundedRes.groundingMode ?? "rss_snippets"
      : "ungrounded";

    grounding = {
      factBrief:
        groundedRes.factBrief ||
        `Foundational domain brief for ${plan.normalizedTopic} (${regionMeta.regulatoryContext}).`,
      sources: groundedRes.sources,
      searchQueriesExecuted: plan.searchQueries,
      isFallbackUngrounded: !hasSources,
      groundingMode: resolvedGroundingMode,
      fallbackNotice: hasSources
        ? null
        : groundedRes.fallbackUsed
          ? "Live web search grounding is unavailable on this Free Tier provider/key. Synthesized a domain brief from core ID/SG property knowledge without external URL citations."
          : "Google Search returned 0 external grounding chunks for this query. Quiz was generated from verified domain fundamentals without fabricated URL citations.",
    };
  } catch (err) {
    const classified = classifyGeminiError(err);
    if (
      classified.code === "AUTH_ERROR" ||
      classified.code === "MISSING_API_KEY"
    ) {
      throw classified;
    }

    const regionMeta = getRegionMeta(plan.detectedRegion);
    const roleMeta = getRoleMeta(request.role);
    grounderFallback = true;
    grounding = {
      factBrief: `Ungrounded domain fallback for "${plan.normalizedTopic}". Focus on ${regionMeta.regulatoryContext} tailored for ${roleMeta.label}.`,
      sources: [],
      searchQueriesExecuted: plan.searchQueries,
      isFallbackUngrounded: true,
      groundingMode: "ungrounded",
      fallbackNotice:
        classified.code === "RATE_LIMIT"
          ? "Live web search grounding is unavailable on this Free Tier provider/key. Synthesized a domain brief from core ID/SG property knowledge without external URL citations."
          : "Live search grounding was unavailable or timed out for this request. Questions rely strictly on core regional regulations without external URL citations.",
    };
  }

  const grounderTrace: StepTrace = {
    step: "grounder",
    label: "Live Web Grounding",
    model: resolvedGrounderModel,
    tier: "fast",
    fallbackUsed: grounderFallback,
    durationMs: Date.now() - s2Start,
    usage: grounderUsage,
    summary: grounding.isFallbackUngrounded
      ? "0 external web chunks returned; activated ungrounded domain safety mode."
      : `Synthesized fact brief backed by ${grounding.sources.length} verified web source(s).`,
  };
  steps.push(grounderTrace);
  emit({ type: "step:complete", trace: grounderTrace });
  emit({ type: "grounding:sources", grounding });

  // =========================================================================
  // STEP 3: Bloom-Mapped Quiz Generator (Reasoning Model)
  // =========================================================================
  const generatorModel = llmClient.getModelForTier("reasoning");
  emit({
    type: "step:start",
    step: "generator",
    label: "Step 3: Bloom-Mapped Quiz Generator",
    model: generatorModel,
    tier: "reasoning",
  });

  const s3Start = Date.now();
  const genRes = await withStepTimeout(
    llmClient.generateStructuredJson({
      tier: "reasoning",
      systemPrompt: GENERATOR_SYSTEM_PROMPT,
      userPrompt: buildGeneratorUserPrompt(request, plan, grounding),
      responseSchema: QUIZ_DRAFT_RESPONSE_SCHEMA,
      zodSchema: QuizDraftSchema,
      maxOutputTokens: 8192,
      temperature: 0.35,
    }),
    timeouts.generator,
    "Step 3 (Generator)"
  );

  totalUsage = addTokenUsage(totalUsage, genRes.usage);
  let workingQuiz: QuizDraft = {
    ...genRes.data,
    questions: sanitizeQuizCitations(genRes.data.questions, grounding),
  };

  const genTrace: StepTrace = {
    step: "generator",
    label: "Bloom Quiz Generator",
    model: genRes.model,
    tier: "reasoning",
    fallbackUsed: genRes.fallbackUsed,
    durationMs: Date.now() - s3Start,
    usage: genRes.usage,
    summary: `Generated ${workingQuiz.questions.length} role-tailored MCQs (${bloomDist.Recall} Recall / ${bloomDist.Application} App / ${bloomDist.Analysis} Analysis).`,
  };
  steps.push(genTrace);
  emit({ type: "step:complete", trace: genTrace });

  // =========================================================================
  // STEP 4: LLM-as-a-Judge Quality Gate (Critic Model) + Graceful Degradation
  // =========================================================================
  const criticSystemPrompt = buildCriticSystemPrompt(
    grounding.isFallbackUngrounded
  );
  const criticModel = llmClient.getModelForTier("critic");
  emit({
    type: "step:start",
    step: "critic",
    label: "Step 4: LLM-as-a-Judge Quality Gate",
    model: criticModel,
    tier: "critic",
  });

  const s4Start = Date.now();
  let initialCritic: CriticReport = {
    overallScore: 0,
    audits: [],
    summaryNotes: "Critic audit skipped; Zod-validated quiz delivered.",
  };
  let finalCritic: CriticReport = initialCritic;
  let criticSkipped = false;
  let criticSkipReason: string | null = null;
  const patches: PatchRecord[] = [];
  let failingAudits: QuestionAudit[] = [];

  try {
    const criticRes = await withStepTimeout(
      llmClient.generateStructuredJson({
        tier: "critic",
        systemPrompt: criticSystemPrompt,
        userPrompt: buildCriticUserPrompt(
          request,
          grounding,
          workingQuiz.questions
        ),
        responseSchema: CRITIC_RESPONSE_SCHEMA,
        zodSchema: CriticLlmReportSchema,
        maxOutputTokens: 3000,
        temperature: 0.1,
      }),
      timeouts.critic,
      "Step 4 (Critic)"
    );

    totalUsage = addTokenUsage(totalUsage, criticRes.usage);
    initialCritic = normalizeCriticReport(criticRes.data);
    finalCritic = initialCritic;
    failingAudits = initialCritic.audits.filter((a) => !a.passed);
    const failingIds = failingAudits.map((a) => a.questionId);

    const criticTrace: StepTrace = {
      step: "critic",
      label: "LLM-as-a-Judge Critic",
      model: criticRes.model,
      tier: "critic",
      fallbackUsed: criticRes.fallbackUsed,
      durationMs: Date.now() - s4Start,
      usage: criticRes.usage,
      summary:
        failingIds.length === 0
          ? `All ${workingQuiz.questions.length} questions passed (>= 80/100). Overall score: ${initialCritic.overallScore}/100.`
          : `Overall ${initialCritic.overallScore}/100. Flagged ${failingIds.length} question(s) (${failingIds.join(", ")}) for targeted repair.`,
    };
    steps.push(criticTrace);
    emit({ type: "step:complete", trace: criticTrace });
    emit({
      type: "critic:review",
      phase: "initial",
      report: initialCritic,
      failingIds,
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    if (
      classified.code === "AUTH_ERROR" ||
      classified.code === "MISSING_API_KEY"
    ) {
      throw classified;
    }

    criticSkipped = true;
    criticSkipReason =
      err instanceof Error
        ? `Critic skipped (${err.message}); delivered Zod-validated Step 3 quiz.`
        : "Critic timed out or failed; delivered Zod-validated Step 3 quiz.";

    initialCritic = {
      overallScore: 0,
      audits: [],
      summaryNotes: criticSkipReason,
    };
    finalCritic = initialCritic;

    const skippedTrace: StepTrace = {
      step: "critic",
      label: "LLM-as-a-Judge Critic (Skipped)",
      model: criticModel,
      tier: "critic",
      fallbackUsed: true,
      durationMs: Date.now() - s4Start,
      usage: zeroUsage(),
      summary: criticSkipReason,
    };
    steps.push(skippedTrace);
    emit({ type: "step:complete", trace: skippedTrace });
    emit({
      type: "critic:skipped",
      phase: "critic",
      reason: criticSkipReason,
    });
  }

  // =========================================================================
  // TARGETED SINGLE-RETRY PATCH LOOP (Max 1x, Failing IDs Only, Best-of-Two)
  // =========================================================================
  if (!criticSkipped && failingAudits.length > 0) {
    const failingItems = failingAudits
      .map((audit) => {
        const question = workingQuiz.questions.find(
          (q) => q.id === audit.questionId
        );
        return question ? { question, audit } : null;
      })
      .filter(
        (item): item is { question: QuizQuestion; audit: QuestionAudit } =>
          item !== null
      );

    if (failingItems.length > 0) {
      const patchModel = llmClient.getModelForTier("reasoning");
      emit({
        type: "step:start",
        step: "patcher",
        label: `Targeted Repair Loop (${failingItems.length} question${failingItems.length > 1 ? "s" : ""}, Max 1x)`,
        model: patchModel,
        tier: "reasoning",
      });

      const patchStart = Date.now();
      try {
        const patchRes = await withStepTimeout(
          llmClient.generateStructuredJson({
            tier: "reasoning",
            systemPrompt: PATCHER_SYSTEM_PROMPT,
            userPrompt: buildTargetedPatchUserPrompt(
              request,
              grounding,
              failingItems
            ),
            responseSchema: TARGETED_PATCH_RESPONSE_SCHEMA,
            zodSchema: TargetedPatchOutputSchema,
            maxOutputTokens: 4096,
            temperature: 0.25,
          }),
          timeouts.patcher,
          "Targeted Patcher"
        );

        totalUsage = addTokenUsage(totalUsage, patchRes.usage);

        // Enforce original bloomLevel lock, Zod re-validation & citation sanitization
        const beforeById = new Map(
          failingItems.map(({ question }) => [question.id, question])
        );
        const validPatchedList: QuizQuestion[] = [];
        for (const candidate of patchRes.data.patchedQuestions) {
          const original = beforeById.get(candidate.id);
          if (!original) continue;
          const lockedCandidate: QuizQuestion = {
            ...candidate,
            id: original.id,
            bloomLevel: original.bloomLevel,
          };
          const validated = QuizQuestionSchema.safeParse(lockedCandidate);
          if (!validated.success) continue;
          const [sanitized] = sanitizeQuizCitations([validated.data], grounding);
          if (sanitized) {
            validPatchedList.push(sanitized);
          }
        }

        let reAuditUsage = zeroUsage();
        let reAuditFallback = false;
        let reAuditSummary = "";
        const reAuditById = new Map<string, QuestionAudit>();

        if (validPatchedList.length > 0) {
          // Re-score ONLY the valid patched questions
          const reAuditRes = await withStepTimeout(
            llmClient.generateStructuredJson({
              tier: "critic",
              systemPrompt: criticSystemPrompt,
              userPrompt: buildCriticUserPrompt(
                request,
                grounding,
                validPatchedList
              ),
              responseSchema: CRITIC_RESPONSE_SCHEMA,
              zodSchema: CriticLlmReportSchema,
              maxOutputTokens: 1800,
              temperature: 0.1,
            }),
            timeouts.critic,
            "Targeted Re-Critic"
          );

          reAuditUsage = reAuditRes.usage;
          reAuditFallback = reAuditRes.fallbackUsed;
          totalUsage = addTokenUsage(totalUsage, reAuditUsage);
          const normalizedReAudit = normalizeCriticReport(reAuditRes.data);
          reAuditSummary = normalizedReAudit.summaryNotes;
          for (const audit of normalizedReAudit.audits) {
            reAuditById.set(audit.questionId, audit);
          }
        }

        const patchedById = new Map(validPatchedList.map((q) => [q.id, q]));
        const winningQuestionById = new Map<string, QuizQuestion>();
        const winningAuditById = new Map<string, QuestionAudit>();

        for (const { question: beforeQuestion, audit: beforeAudit } of failingItems) {
          const candidateQuestion = patchedById.get(beforeQuestion.id);
          const candidateAudit = reAuditById.get(beforeQuestion.id);

          if (!candidateQuestion || !candidateAudit) {
            patches.push({
              questionId: beforeQuestion.id,
              scoreBefore: beforeAudit.totalScore,
              scoreAfter: beforeAudit.totalScore,
              passedAfter: beforeAudit.passed,
              decision: "reverted",
              rollbackReason:
                "Patched output failed post-patch schema validation or was omitted; kept original question.",
              directive:
                beforeAudit.revisionDirective ?? beforeAudit.critique,
              beforeQuestion,
              afterQuestion: beforeQuestion,
            });
            winningQuestionById.set(beforeQuestion.id, beforeQuestion);
            winningAuditById.set(beforeQuestion.id, beforeAudit);
            continue;
          }

          // Best-of-two rollback: keep patched ONLY if strictly better (or resolved factual conflict without regressing)
          const resolvedConflict =
            beforeAudit.hasFactualConflict &&
            !candidateAudit.hasFactualConflict &&
            candidateAudit.totalScore >= beforeAudit.totalScore;
          const strictlyImproved =
            candidateAudit.totalScore > beforeAudit.totalScore &&
            (!candidateAudit.hasFactualConflict || beforeAudit.hasFactualConflict);

          if (strictlyImproved || resolvedConflict) {
            winningQuestionById.set(beforeQuestion.id, candidateQuestion);
            winningAuditById.set(beforeQuestion.id, candidateAudit);
            patches.push({
              questionId: beforeQuestion.id,
              scoreBefore: beforeAudit.totalScore,
              scoreAfter: candidateAudit.totalScore,
              passedAfter: candidateAudit.passed,
              decision: "accepted",
              rollbackReason: null,
              directive:
                beforeAudit.revisionDirective ?? beforeAudit.critique,
              beforeQuestion,
              afterQuestion: candidateQuestion,
            });
          } else {
            winningQuestionById.set(beforeQuestion.id, beforeQuestion);
            winningAuditById.set(beforeQuestion.id, beforeAudit);
            patches.push({
              questionId: beforeQuestion.id,
              scoreBefore: beforeAudit.totalScore,
              scoreAfter: candidateAudit.totalScore,
              passedAfter: beforeAudit.passed,
              decision: "reverted",
              rollbackReason: `Best-of-two rollback: patched score (${candidateAudit.totalScore}) did not improve over original (${beforeAudit.totalScore}); kept original.`,
              directive:
                beforeAudit.revisionDirective ?? beforeAudit.critique,
              beforeQuestion,
              afterQuestion: beforeQuestion,
            });
          }
        }

        const updatedQuestions = workingQuiz.questions.map(
          (q) => winningQuestionById.get(q.id) ?? q
        );

        const mergedAudits = initialCritic.audits.map(
          (audit) => winningAuditById.get(audit.questionId) ?? audit
        );
        finalCritic = normalizeCriticReport({
          overallScore: 0,
          audits: mergedAudits,
          summaryNotes: reAuditSummary || initialCritic.summaryNotes,
        });

        workingQuiz = {
          ...workingQuiz,
          questions: updatedQuestions,
        };

        const acceptedCount = patches.filter(
          (p) => p.decision === "accepted"
        ).length;
        const revertedCount = patches.length - acceptedCount;
        const patchDuration = Date.now() - patchStart;
        const patchUsage = addTokenUsage(patchRes.usage, reAuditUsage);
        const patchTrace: StepTrace = {
          step: "patcher",
          label: "Targeted Patch & Re-Audit (1x Cap)",
          model: patchRes.model,
          tier: "reasoning",
          fallbackUsed: patchRes.fallbackUsed || reAuditFallback,
          durationMs: patchDuration,
          usage: patchUsage,
          summary: `Processed ${patches.length} question(s) (${acceptedCount} accepted, ${revertedCount} reverted); Critic score ${initialCritic.overallScore} -> ${finalCritic.overallScore}/100.`,
        };
        steps.push(patchTrace);
        emit({ type: "step:complete", trace: patchTrace });
        emit({ type: "patch:applied", patches });
        emit({
          type: "critic:review",
          phase: "final",
          report: finalCritic,
          failingIds: finalCritic.audits
            .filter((a) => !a.passed)
            .map((a) => a.questionId),
        });
      } catch (err) {
        const classified = classifyGeminiError(err);
        if (
          classified.code === "AUTH_ERROR" ||
          classified.code === "MISSING_API_KEY"
        ) {
          throw classified;
        }

        const patchSkipReason =
          err instanceof Error
            ? `Patch loop skipped (${err.message}); delivered initial Step 3 quiz.`
            : "Patch loop timed out or failed; delivered initial Step 3 quiz.";

        criticSkipped = true;
        criticSkipReason = patchSkipReason;
        const skippedPatchTrace: StepTrace = {
          step: "patcher",
          label: "Targeted Patch (Skipped)",
          model: patchModel,
          tier: "reasoning",
          fallbackUsed: true,
          durationMs: Date.now() - patchStart,
          usage: zeroUsage(),
          summary: patchSkipReason,
        };
        steps.push(skippedPatchTrace);
        emit({ type: "step:complete", trace: skippedPatchTrace });
        emit({
          type: "critic:skipped",
          phase: "patcher",
          reason: patchSkipReason,
        });
      }
    }
  }

  const result: PipelineResult = {
    runId: `run_${Date.now().toString(36)}`,
    mode: "live",
    generatedAt: new Date().toISOString(),
    request,
    plan,
    grounding,
    quiz: workingQuiz,
    initialCritic,
    finalCritic,
    criticSkipped,
    criticSkipReason,
    patches,
    steps,
    totalDurationMs: Date.now() - pipelineStart,
    totalUsage,
  };

  emit({ type: "quiz:ready", result });
  return result;
}
