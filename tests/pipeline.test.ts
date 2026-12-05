import { describe, expect, it, vi } from "vitest";
import {
  GeminiPipelineError,
  type GroundedResearchResult,
  type LlmClient,
  type ModelTier,
  type StructuredJsonParams,
  type StructuredJsonResult,
} from "@/lib/gemini";
import { runQuizPipeline } from "@/lib/pipeline";
import type {
  CriticReport,
  PipelineEvent,
  PlannerOutput,
  QuizDraft,
  QuizQuestion,
  QuizRequest,
  TargetedPatchOutput,
} from "@/schemas/quiz";

function makeQuestion(id: string, citedSourceIds: string[] = ["S1"]): QuizQuestion {
  return {
    id,
    bloomLevel: "Application",
    scenarioContext: `99 Group workplace scenario for ${id}.`,
    questionText: `Realistic property question ${id} for Rumah123 & 99.co employees?`,
    options: [
      { id: "A", text: "Accurate domain-grounded recommendation for the scenario" },
      { id: "B", text: "Plausible regulatory misconception about LTV caps" },
      { id: "C", text: "Common fee-calculation mistake made by junior agents" },
      { id: "D", text: "Incorrect compliance workflow violating CEA/AREBI rules" },
    ],
    correctOptionId: "A",
    explanation: `Option A is correct based on verified market rules [${citedSourceIds[0] ?? "Domain"}].`,
    workplaceRelevance: "Directly improves 99 Group advisory accuracy.",
    citedSourceIds,
  };
}

function makeDraft(count = 5, citedSourceIds: string[] = ["S1", "S99"]): QuizDraft {
  return {
    quizTitle: "Indonesia KPR & Market Mastery",
    summary: "Role-tailored quiz covering KPR rules and market dynamics.",
    questions: Array.from({ length: count }, (_, idx) =>
      makeQuestion(`Q${idx + 1}`, citedSourceIds)
    ),
  };
}

const BASE_REQUEST: QuizRequest = {
  topic: "KPR & Refinancing Rules in Indonesia",
  role: "agent_sales",
  region: "ID",
  difficulty: "Intermediate",
  questionCount: 5,
};

const VALID_PLAN: PlannerOutput = {
  isValidTopic: true,
  rejectionReason: null,
  suggestedTopics: [],
  normalizedTopic: "Indonesia KPR & Refinancing Rules",
  detectedRegion: "ID",
  learningObjectives: ["Obj 1", "Obj 2", "Obj 3"],
  searchQueries: ["aturan KPR takeover 2025", "BI rate LTV 2025"],
  bloomDistribution: { Recall: 2, Application: 2, Analysis: 1 },
};

describe("4-Step Agentic Pipeline Edge Cases", () => {
  it("1. Off-topic guardrail stops at Step 1 and NEVER calls Steps 2-4", async () => {
    const groundedSpy = vi.fn();
    let structuredCalls = 0;

    const mockClient: LlmClient = {
      getModelForTier: (tier: ModelTier) =>
        tier === "reasoning" ? "gemini-4-neon" : "gemini-4-hydrogen",
      async generateStructuredJson<T>(): Promise<StructuredJsonResult<T>> {
        structuredCalls += 1;
        const rejected: PlannerOutput = {
          isValidTopic: false,
          rejectionReason: "Baking a cake is outside 99 Group's real-estate scope.",
          suggestedTopics: [
            "Top skills of a property agent in 2025",
            "Property Market updates in Jakarta",
            "KPR & Refinancing Rules in Indonesia",
          ],
          normalizedTopic: "Baking a chocolate cake",
          detectedRegion: "ID",
          learningObjectives: [],
          searchQueries: [],
          bloomDistribution: { Recall: 2, Application: 2, Analysis: 1 },
        };
        return {
          data: rejected as T,
          model: "gemini-4-hydrogen",
          fallbackUsed: false,
          usage: { promptTokens: 100, candidatesTokens: 50, totalTokens: 150 },
        };
      },
      generateGroundedResearch: groundedSpy,
    };

    const events: PipelineEvent[] = [];
    const result = await runQuizPipeline(
      { ...BASE_REQUEST, topic: "How to bake a chocolate cake" },
      mockClient,
      (ev) => events.push(ev)
    );

    expect(result).toBeNull();
    expect(structuredCalls).toBe(1);
    expect(groundedSpy).not.toHaveBeenCalled();
    expect(events.some((e) => e.type === "guardrail:rejected")).toBe(true);
    expect(events.some((e) => e.type === "quiz:ready")).toBe(false);
  });

  it("2. Empty Google Search grounding activates ungrounded fallback and strips hallucinated citations", async () => {
    let callIdx = 0;

    const mockClient: LlmClient = {
      getModelForTier: (tier) =>
        tier === "reasoning" ? "gemini-4-neon" : "gemini-4-hydrogen",
      async generateStructuredJson<T>(): Promise<StructuredJsonResult<T>> {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            data: VALID_PLAN as T,
            model: "gemini-4-hydrogen",
            fallbackUsed: false,
            usage: { promptTokens: 100, candidatesTokens: 50, totalTokens: 150 },
          };
        }
        if (callIdx === 2) {
          // Generator tries to cite S1 & S99 despite empty sources
          return {
            data: makeDraft(5, ["S1", "S99"]) as T,
            model: "gemini-4-neon",
            fallbackUsed: false,
            usage: { promptTokens: 300, candidatesTokens: 400, totalTokens: 700 },
          };
        }
        const criticAllPass: CriticReport = {
          overallScore: 90,
          audits: Array.from({ length: 5 }, (_, i) => ({
            questionId: `Q${i + 1}`,
            scores: {
              factualGrounding: 31,
              distractorQuality: 23,
              clarityUnambiguity: 18,
              roleRelevance: 18,
            },
            totalScore: 90,
            hasFactualConflict: false,
            passed: true,
            critique: "Solid domain-grounded question.",
            revisionDirective: null,
          })),
          summaryNotes: "Passed cleanly.",
        };
        return {
          data: criticAllPass as T,
          model: "gemini-4-hydrogen",
          fallbackUsed: false,
          usage: { promptTokens: 200, candidatesTokens: 100, totalTokens: 300 },
        };
      },
      async generateGroundedResearch(): Promise<GroundedResearchResult> {
        return {
          factBrief: "Core KPR policy rules without external web chunks.",
          sources: [],
          model: "gemini-4-hydrogen",
          fallbackUsed: false,
          usage: { promptTokens: 80, candidatesTokens: 90, totalTokens: 170 },
        };
      },
    };

    const events: PipelineEvent[] = [];
    const result = await runQuizPipeline(BASE_REQUEST, mockClient, (ev) =>
      events.push(ev)
    );

    expect(result).not.toBeNull();
    expect(result?.grounding.isFallbackUngrounded).toBe(true);
    expect(result?.grounding.sources).toHaveLength(0);
    // Hallucinated citations stripped deterministically
    for (const q of result!.quiz.questions) {
      expect(q.citedSourceIds).toEqual([]);
    }
  });

  it("3. Critic < 80 triggers targeted patch ONLY for failing IDs and strictly caps at 1 retry", async () => {
    let callIdx = 0;
    let patchPromptSeen = "";

    const mockClient: LlmClient = {
      getModelForTier: (tier) =>
        tier === "reasoning" ? "gemini-4-neon" : "gemini-4-hydrogen",
      async generateStructuredJson<T>(
        params: StructuredJsonParams<T>
      ): Promise<StructuredJsonResult<T>> {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            data: VALID_PLAN as T,
            model: "gemini-4-hydrogen",
            fallbackUsed: false,
            usage: { promptTokens: 100, candidatesTokens: 50, totalTokens: 150 },
          };
        }
        if (callIdx === 2) {
          return {
            data: makeDraft(5, ["S1"]) as T,
            model: "gemini-4-neon",
            fallbackUsed: false,
            usage: { promptTokens: 300, candidatesTokens: 400, totalTokens: 700 },
          };
        }
        if (callIdx === 3) {
          // Initial Critic: Q2 fails (64/100), others pass (90/100)
          const report: CriticReport = {
            overallScore: 85,
            audits: [1, 2, 3, 4, 5].map((num) => ({
              questionId: `Q${num}`,
              scores:
                num === 2
                  ? {
                      factualGrounding: 20,
                      distractorQuality: 16,
                      clarityUnambiguity: 14,
                      roleRelevance: 14,
                    }
                  : {
                      factualGrounding: 32,
                      distractorQuality: 22,
                      clarityUnambiguity: 18,
                      roleRelevance: 18,
                    },
              // Deliberately give wrong totalScore 99 on Q2 to test deterministic recompute!
              totalScore: num === 2 ? 99 : 90,
              hasFactualConflict: false,
              passed: true,
              critique: num === 2 ? "Weak distractors." : "Good.",
              revisionDirective:
                num === 2 ? "Tighten Q2 distractors." : null,
            })),
            summaryNotes: "Q2 needs repair.",
          };
          return {
            data: report as T,
            model: "gemini-4-hydrogen",
            fallbackUsed: false,
            usage: { promptTokens: 200, candidatesTokens: 100, totalTokens: 300 },
          };
        }
        if (callIdx === 4) {
          // Targeted Patcher: should ONLY receive Q2
          patchPromptSeen = params.userPrompt;
          const patched: TargetedPatchOutput = {
            patchedQuestions: [
              {
                ...makeQuestion("Q2", ["S1"]),
                questionText: "Patched Q2: How should Rumah123 agents calculate KPR takeover breakeven?",
              },
            ],
          };
          return {
            data: patched as T,
            model: "gemini-4-neon",
            fallbackUsed: false,
            usage: { promptTokens: 150, candidatesTokens: 120, totalTokens: 270 },
          };
        }
        // Call 5: Re-audit of patched Q2 — even if Q2 still scores 75 (< 80), loop MUST stop at max 1x!
        const reAudit: CriticReport = {
          overallScore: 75,
          audits: [
            {
              questionId: "Q2",
              scores: {
                factualGrounding: 25,
                distractorQuality: 18,
                clarityUnambiguity: 16,
                roleRelevance: 16,
              },
              totalScore: 75,
              hasFactualConflict: false,
              passed: false,
              critique: "Improved, though still slightly dense.",
              revisionDirective: "Minor polish.",
            },
          ],
          summaryNotes: "Re-audited Q2.",
        };
        return {
          data: reAudit as T,
          model: "gemini-4-hydrogen",
          fallbackUsed: false,
          usage: { promptTokens: 120, candidatesTokens: 80, totalTokens: 200 },
        };
      },
      async generateGroundedResearch(): Promise<GroundedResearchResult> {
        return {
          factBrief: "Verified KPR rules [S1].",
          sources: [
            {
              id: "S1",
              title: "OJK KPR Guide",
              url: "https://ojk.go.id",
              domain: "ojk.go.id",
            },
          ],
          model: "gemini-4-hydrogen",
          fallbackUsed: false,
          usage: { promptTokens: 80, candidatesTokens: 80, totalTokens: 160 },
        };
      },
    };

    const events: PipelineEvent[] = [];
    const result = await runQuizPipeline(BASE_REQUEST, mockClient, (ev) =>
      events.push(ev)
    );

    expect(callIdx).toBe(5); // Exactly 5 structured calls: Plan, Gen, Critic1, Patcher, Critic2 (NO second loop!)
    expect(patchPromptSeen).toContain("Q2");
    expect(patchPromptSeen).not.toContain('"id": "Q1"');
    expect(result?.patches).toHaveLength(1);
    expect(result?.patches[0].questionId).toBe("Q2");
    expect(result?.patches[0].scoreBefore).toBe(64);
    expect(result?.patches[0].scoreAfter).toBe(75);
    expect(result?.quiz.questions.find((q) => q.id === "Q2")?.questionText).toContain(
      "Patched Q2"
    );
    expect(events.some((e) => e.type === "patch:applied")).toBe(true);
  });

  it("4. Propagates structured RATE_LIMIT (429) error cleanly without crashing", async () => {
    const mockClient: LlmClient = {
      getModelForTier: () => "gemini-4-hydrogen",
      async generateStructuredJson(): Promise<never> {
        throw new GeminiPipelineError(
          "RATE_LIMIT",
          "Gemini API rate limit reached (429).",
          true
        );
      },
      async generateGroundedResearch(): Promise<never> {
        throw new Error("Should not reach step 2");
      },
    };

    await expect(
      runQuizPipeline(BASE_REQUEST, mockClient, () => {})
    ).rejects.toMatchObject({
      code: "RATE_LIMIT",
      suggestDemoMode: true,
    });
  });

  it("5. Degrades gracefully to ungrounded fallback if Step 2 search grounding hits Free-Tier RATE_LIMIT", async () => {
    let callIdx = 0;

    const mockClient: LlmClient = {
      getModelForTier: (tier) =>
        tier === "reasoning" ? "gemini-4-hydrogen" : "gemini-3.8-flash",
      async generateStructuredJson<T>(): Promise<StructuredJsonResult<T>> {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            data: VALID_PLAN as T,
            model: "gemini-3.8-flash",
            fallbackUsed: false,
            usage: { promptTokens: 100, candidatesTokens: 50, totalTokens: 150 },
          };
        }
        if (callIdx === 2) {
          return {
            data: makeDraft(5, ["S1"]) as T,
            model: "gemini-4-hydrogen",
            fallbackUsed: false,
            usage: { promptTokens: 300, candidatesTokens: 400, totalTokens: 700 },
          };
        }
        const criticAllPass: CriticReport = {
          overallScore: 91,
          audits: Array.from({ length: 5 }, (_, i) => ({
            questionId: `Q${i + 1}`,
            scores: {
              factualGrounding: 32,
              distractorQuality: 23,
              clarityUnambiguity: 18,
              roleRelevance: 18,
            },
            totalScore: 91,
            hasFactualConflict: false,
            passed: true,
            critique: "Clean ungrounded domain question.",
            revisionDirective: null,
          })),
          summaryNotes: "All passed.",
        };
        return {
          data: criticAllPass as T,
          model: "gemini-3.8-flash",
          fallbackUsed: false,
          usage: { promptTokens: 200, candidatesTokens: 100, totalTokens: 300 },
        };
      },
      async generateGroundedResearch(): Promise<never> {
        throw new GeminiPipelineError(
          "RATE_LIMIT",
          "Google Search grounding quota exceeded on Free Tier.",
          true
        );
      },
    };

    const result = await runQuizPipeline(BASE_REQUEST, mockClient, () => {});
    expect(result).not.toBeNull();
    expect(result?.grounding.isFallbackUngrounded).toBe(true);
    expect(result?.grounding.groundingMode).toBe("ungrounded");
    expect(result?.grounding.fallbackNotice).toContain("Free Tier");
    for (const q of result!.quiz.questions) {
      expect(q.citedSourceIds).toEqual([]);
    }
  });

  it("6. Switches Critic rubric to Domain Accuracy & Conceptual Soundness when ungrounded", async () => {
    let callIdx = 0;
    let criticSystemSeen = "";

    const mockClient: LlmClient = {
      getModelForTier: () => "ernie-free",
      async generateStructuredJson<T>(
        params: StructuredJsonParams<T>
      ): Promise<StructuredJsonResult<T>> {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            data: VALID_PLAN as T,
            model: "ernie-free",
            fallbackUsed: false,
            usage: { promptTokens: 100, candidatesTokens: 50, totalTokens: 150 },
          };
        }
        if (callIdx === 2) {
          return {
            data: makeDraft(5, []) as T,
            model: "ernie-free",
            fallbackUsed: false,
            usage: { promptTokens: 200, candidatesTokens: 300, totalTokens: 500 },
          };
        }
        criticSystemSeen = params.systemPrompt;
        const report: CriticReport = {
          overallScore: 90,
          audits: Array.from({ length: 5 }, (_, i) => ({
            questionId: `Q${i + 1}`,
            scores: {
              factualGrounding: 32,
              distractorQuality: 22,
              clarityUnambiguity: 18,
              roleRelevance: 18,
            },
            totalScore: 90,
            hasFactualConflict: false,
            passed: true,
            critique: "Conceptually sound.",
            revisionDirective: null,
          })),
          summaryNotes: "Passed in ungrounded domain mode.",
        };
        return {
          data: report as T,
          model: "nemotron-free",
          fallbackUsed: false,
          usage: { promptTokens: 150, candidatesTokens: 90, totalTokens: 240 },
        };
      },
      async generateGroundedResearch(): Promise<GroundedResearchResult> {
        return {
          factBrief: "Core KPR principles.",
          sources: [],
          groundingMode: "ungrounded",
          model: "ernie-free",
          fallbackUsed: true,
          usage: { promptTokens: 80, candidatesTokens: 80, totalTokens: 160 },
        };
      },
    };

    const result = await runQuizPipeline(BASE_REQUEST, mockClient, () => {});
    expect(result?.grounding.groundingMode).toBe("ungrounded");
    expect(criticSystemSeen).toContain("Domain Accuracy & Conceptual Soundness");
    expect(criticSystemSeen).toContain("Do NOT require [Sn] citations");
  });

  it("7. Locks original bloomLevel and executes best-of-two rollback when patched score does not improve", async () => {
    let callIdx = 0;

    const mockClient: LlmClient = {
      getModelForTier: () => "test-model",
      async generateStructuredJson<T>(): Promise<StructuredJsonResult<T>> {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            data: VALID_PLAN as T,
            model: "test-model",
            fallbackUsed: false,
            usage: { promptTokens: 50, candidatesTokens: 50, totalTokens: 100 },
          };
        }
        if (callIdx === 2) {
          const draft = makeDraft(5, ["S1"]);
          draft.questions[1].bloomLevel = "Analysis";
          draft.questions[1].questionText = "Original Analysis Q2 that scored 72";
          return {
            data: draft as T,
            model: "test-model",
            fallbackUsed: false,
            usage: { promptTokens: 100, candidatesTokens: 100, totalTokens: 200 },
          };
        }
        if (callIdx === 3) {
          const initial: CriticReport = {
            overallScore: 86,
            audits: [1, 2, 3, 4, 5].map((n) => ({
              questionId: `Q${n}`,
              scores:
                n === 2
                  ? {
                      factualGrounding: 24,
                      distractorQuality: 16,
                      clarityUnambiguity: 16,
                      roleRelevance: 16,
                    }
                  : {
                      factualGrounding: 32,
                      distractorQuality: 22,
                      clarityUnambiguity: 18,
                      roleRelevance: 18,
                    },
              totalScore: n === 2 ? 72 : 90,
              hasFactualConflict: false,
              passed: n !== 2,
              critique: n === 2 ? "Needs sharper distractors." : "Good.",
              revisionDirective: n === 2 ? "Sharpen Q2." : null,
            })),
            summaryNotes: "Q2 flagged.",
          };
          return {
            data: initial as T,
            model: "test-model",
            fallbackUsed: false,
            usage: { promptTokens: 80, candidatesTokens: 80, totalTokens: 160 },
          };
        }
        if (callIdx === 4) {
          // Patcher tries to change bloomLevel to Recall and produces a weaker score (65)
          const patched: TargetedPatchOutput = {
            patchedQuestions: [
              {
                ...makeQuestion("Q2", ["S1"]),
                bloomLevel: "Recall",
                questionText: "Worse patched Q2 that should be rolled back",
              },
            ],
          };
          return {
            data: patched as T,
            model: "test-model",
            fallbackUsed: false,
            usage: { promptTokens: 60, candidatesTokens: 60, totalTokens: 120 },
          };
        }
        // Re-Critic scores patched Q2 at 65 (< 72)
        const reAudit: CriticReport = {
          overallScore: 65,
          audits: [
            {
              questionId: "Q2",
              scores: {
                factualGrounding: 20,
                distractorQuality: 15,
                clarityUnambiguity: 15,
                roleRelevance: 15,
              },
              totalScore: 65,
              hasFactualConflict: false,
              passed: false,
              critique: "Regressed.",
              revisionDirective: "Revert.",
            },
          ],
          summaryNotes: "Regressed.",
        };
        return {
          data: reAudit as T,
          model: "test-model",
          fallbackUsed: false,
          usage: { promptTokens: 50, candidatesTokens: 50, totalTokens: 100 },
        };
      },
      async generateGroundedResearch(): Promise<GroundedResearchResult> {
        return {
          factBrief: "Verified KPR rules [S1].",
          sources: [
            {
              id: "S1",
              title: "OJK",
              url: "https://ojk.go.id",
              domain: "ojk.go.id",
            },
          ],
          groundingMode: "rss_snippets",
          model: "test-model",
          fallbackUsed: false,
          usage: { promptTokens: 40, candidatesTokens: 40, totalTokens: 80 },
        };
      },
    };

    const result = await runQuizPipeline(BASE_REQUEST, mockClient, () => {});
    expect(result?.patches).toHaveLength(1);
    expect(result?.patches[0].decision).toBe("reverted");
    expect(result?.patches[0].rollbackReason).toContain("Best-of-two rollback");
    // Original Q2 text and Analysis bloomLevel preserved!
    const finalQ2 = result?.quiz.questions.find((q) => q.id === "Q2");
    expect(finalQ2?.questionText).toBe("Original Analysis Q2 that scored 72");
    expect(finalQ2?.bloomLevel).toBe("Analysis");
    expect(result?.finalCritic.audits.find((a) => a.questionId === "Q2")?.totalScore).toBe(72);
  });

  it("8. Emits critic:skipped and delivers Step 3 quiz cleanly when Step 4 Critic times out", async () => {
    let callIdx = 0;

    const mockClient: LlmClient = {
      getModelForTier: () => "test-model",
      async generateStructuredJson<T>(): Promise<StructuredJsonResult<T>> {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            data: VALID_PLAN as T,
            model: "test-model",
            fallbackUsed: false,
            usage: { promptTokens: 50, candidatesTokens: 50, totalTokens: 100 },
          };
        }
        if (callIdx === 2) {
          return {
            data: makeDraft(5, ["S1"]) as T,
            model: "test-model",
            fallbackUsed: false,
            usage: { promptTokens: 100, candidatesTokens: 100, totalTokens: 200 },
          };
        }
        // Step 4 Critic hangs longer than timeout
        return new Promise(() => {});
      },
      async generateGroundedResearch(): Promise<GroundedResearchResult> {
        return {
          factBrief: "Verified brief [S1].",
          sources: [
            {
              id: "S1",
              title: "OJK",
              url: "https://ojk.go.id",
              domain: "ojk.go.id",
            },
          ],
          groundingMode: "rss_snippets",
          model: "test-model",
          fallbackUsed: false,
          usage: { promptTokens: 40, candidatesTokens: 40, totalTokens: 80 },
        };
      },
    };

    const events: PipelineEvent[] = [];
    const result = await runQuizPipeline(
      BASE_REQUEST,
      mockClient,
      (ev) => events.push(ev),
      { stepTimeoutsMs: { critic: 25 } }
    );

    expect(result).not.toBeNull();
    expect(result?.criticSkipped).toBe(true);
    expect(result?.quiz.questions).toHaveLength(5);
    expect(events.some((e) => e.type === "critic:skipped")).toBe(true);
    expect(events.some((e) => e.type === "quiz:ready")).toBe(true);
  });
});
