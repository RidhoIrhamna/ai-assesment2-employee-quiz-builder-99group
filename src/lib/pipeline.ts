import { computeBloomDistribution, getRegionMeta, getRoleMeta } from "@/lib/domain";
import {
  addTokenUsage,
  classifyGeminiError,
  GeminiPipelineError,
  type LlmClient,
} from "@/lib/gemini";
import {
  buildCriticUserPrompt,
  buildGeneratorUserPrompt,
  buildGrounderUserPrompt,
  buildPlannerUserPrompt,
  buildTargetedPatchUserPrompt,
  CRITIC_SYSTEM_PROMPT,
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
  CriticReportSchema,
  PlannerOutputSchema,
  QuizDraftSchema,
  TargetedPatchOutputSchema,
  type CriticReport,
  type GroundingBundle,
  type PatchRecord,
  type PipelineEvent,
  type PipelineResult,
  type QuestionAudit,
  type QuizDraft,
  type QuizQuestion,
  type QuizRequest,
  type StepTrace,
  type TokenUsage,
} from "@/schemas/quiz";

const PASSING_SCORE_THRESHOLD = 80;

function zeroUsage(): TokenUsage {
  return { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 };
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
  emit: (event: PipelineEvent) => void
): Promise<PipelineResult | null> {
  const pipelineStart = Date.now();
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
  const plannerRes = await llmClient.generateStructuredJson({
    tier: "fast",
    systemPrompt: PLANNER_SYSTEM_PROMPT,
    userPrompt: buildPlannerUserPrompt(request, bloomDist),
    responseSchema: PLANNER_RESPONSE_SCHEMA,
    zodSchema: PlannerOutputSchema,
    maxOutputTokens: 1200,
    temperature: 0.1,
  });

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
    const groundedRes = await llmClient.generateGroundedResearch({
      systemPrompt: GROUNDER_SYSTEM_PROMPT,
      userPrompt: buildGrounderUserPrompt(request, plan),
      maxOutputTokens: 1800,
      searchQueries: plan.searchQueries,
      region: plan.detectedRegion,
      fallbackTopic: plan.normalizedTopic || request.topic,
    });

    grounderUsage = groundedRes.usage;
    grounderFallback = groundedRes.fallbackUsed;
    resolvedGrounderModel = groundedRes.model;
    totalUsage = addTokenUsage(totalUsage, grounderUsage);

    const hasSources = groundedRes.sources.length > 0;
    const regionMeta = getRegionMeta(plan.detectedRegion);

    grounding = {
      factBrief:
        groundedRes.factBrief ||
        `Foundational domain brief for ${plan.normalizedTopic} (${regionMeta.regulatoryContext}).`,
      sources: groundedRes.sources,
      searchQueriesExecuted: plan.searchQueries,
      isFallbackUngrounded: !hasSources,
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
      fallbackNotice:
        classified.code === "RATE_LIMIT"
          ? "Live web search grounding is unavailable on this Free Tier provider/key. Synthesized a domain brief from core ID/SG property knowledge without external URL citations."
          : "Live search grounding was unavailable for this request. Questions rely strictly on core regional regulations without external URL citations.",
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
  const genRes = await llmClient.generateStructuredJson({
    tier: "reasoning",
    systemPrompt: GENERATOR_SYSTEM_PROMPT,
    userPrompt: buildGeneratorUserPrompt(request, plan, grounding),
    responseSchema: QUIZ_DRAFT_RESPONSE_SCHEMA,
    zodSchema: QuizDraftSchema,
    maxOutputTokens: 8192,
    temperature: 0.35,
  });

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
  // STEP 4: LLM-as-a-Judge Quality Gate (Critic Model)
  // =========================================================================
  const criticModel = llmClient.getModelForTier("critic");
  emit({
    type: "step:start",
    step: "critic",
    label: "Step 4: LLM-as-a-Judge Quality Gate",
    model: criticModel,
    tier: "critic",
  });

  const s4Start = Date.now();
  const criticRes = await llmClient.generateStructuredJson({
    tier: "critic",
    systemPrompt: CRITIC_SYSTEM_PROMPT,
    userPrompt: buildCriticUserPrompt(request, grounding, workingQuiz.questions),
    responseSchema: CRITIC_RESPONSE_SCHEMA,
    zodSchema: CriticReportSchema,
    maxOutputTokens: 3000,
    temperature: 0.1,
  });

  totalUsage = addTokenUsage(totalUsage, criticRes.usage);
  const initialCritic = normalizeCriticReport(criticRes.data);
  const failingAudits = initialCritic.audits.filter((a) => !a.passed);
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

  // =========================================================================
  // TARGETED SINGLE-RETRY PATCH LOOP (Max 1x, Failing IDs Only)
  // =========================================================================
  let finalCritic: CriticReport = initialCritic;
  const patches: PatchRecord[] = [];

  if (failingIds.length > 0) {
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
      const patchRes = await llmClient.generateStructuredJson({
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
      });

      totalUsage = addTokenUsage(totalUsage, patchRes.usage);
      const patchedList = sanitizeQuizCitations(
        patchRes.data.patchedQuestions,
        grounding
      );

      // Merge patched questions back while keeping passing questions untouched
      const patchedById = new Map(patchedList.map((q) => [q.id, q]));
      const updatedQuestions = workingQuiz.questions.map(
        (q) => patchedById.get(q.id) ?? q
      );

      // Re-score ONLY the patched questions to save tokens
      const reAuditRes = await llmClient.generateStructuredJson({
        tier: "critic",
        systemPrompt: CRITIC_SYSTEM_PROMPT,
        userPrompt: buildCriticUserPrompt(request, grounding, patchedList),
        responseSchema: CRITIC_RESPONSE_SCHEMA,
        zodSchema: CriticReportSchema,
        maxOutputTokens: 1800,
        temperature: 0.1,
      });

      totalUsage = addTokenUsage(totalUsage, reAuditRes.usage);
      const normalizedReAudit = normalizeCriticReport(reAuditRes.data);
      const reAuditById = new Map(
        normalizedReAudit.audits.map((a) => [a.questionId, a])
      );

      for (const { question: beforeQuestion, audit: beforeAudit } of failingItems) {
        const afterQuestion = patchedById.get(beforeQuestion.id) ?? beforeQuestion;
        const afterAudit = reAuditById.get(beforeQuestion.id) ?? beforeAudit;
        patches.push({
          questionId: beforeQuestion.id,
          scoreBefore: beforeAudit.totalScore,
          scoreAfter: afterAudit.totalScore,
          passedAfter: afterAudit.passed,
          directive:
            beforeAudit.revisionDirective ?? beforeAudit.critique,
          beforeQuestion,
          afterQuestion,
        });
      }

      const mergedAudits = initialCritic.audits.map(
        (audit) => reAuditById.get(audit.questionId) ?? audit
      );
      finalCritic = normalizeCriticReport({
        overallScore: 0,
        audits: mergedAudits,
        summaryNotes: normalizedReAudit.summaryNotes || initialCritic.summaryNotes,
      });

      workingQuiz = {
        ...workingQuiz,
        questions: updatedQuestions,
      };

      const patchDuration = Date.now() - patchStart;
      const patchUsage = addTokenUsage(patchRes.usage, reAuditRes.usage);
      const patchTrace: StepTrace = {
        step: "patcher",
        label: "Targeted Patch & Re-Audit (1x Cap)",
        model: patchRes.model,
        tier: "reasoning",
        fallbackUsed: patchRes.fallbackUsed || reAuditRes.fallbackUsed,
        durationMs: patchDuration,
        usage: patchUsage,
        summary: `Patched ${patches.length} question(s); final Critic score ${initialCritic.overallScore} -> ${finalCritic.overallScore}/100.`,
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
    patches,
    steps,
    totalDurationMs: Date.now() - pipelineStart,
    totalUsage,
  };

  emit({ type: "quiz:ready", result });
  return result;
}
