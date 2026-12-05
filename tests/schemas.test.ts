import { describe, expect, it } from "vitest";
import { computeBloomDistribution } from "@/lib/domain";
import { parseJsonWithRepair, stripJsonFences } from "@/lib/gemini";
import { DEMO_SAMPLES } from "@/lib/samples";
import {
  PipelineResultSchema,
  PlannerOutputSchema,
  QuizDraftSchema,
  QuizRequestSchema,
} from "@/schemas/quiz";

describe("Schemas, Bloom Distribution & JSON Repair", () => {
  it("computes exact Bloom's Taxonomy totals for counts 5..10 across all difficulties", () => {
    const difficulties = ["Foundational", "Intermediate", "Advanced"] as const;
    for (const diff of difficulties) {
      for (let count = 5; count <= 10; count++) {
        const dist = computeBloomDistribution(count, diff);
        expect(dist.Recall + dist.Application + dist.Analysis).toBe(count);
        expect(dist.Recall).toBeGreaterThanOrEqual(1);
        expect(dist.Application).toBeGreaterThanOrEqual(1);
        expect(dist.Analysis).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("validates all pre-generated Demo Mode sample runs against PipelineResultSchema", () => {
    expect(DEMO_SAMPLES.length).toBe(3);
    for (const sample of DEMO_SAMPLES) {
      const parsed = PipelineResultSchema.safeParse(sample.result);
      expect(parsed.success).toBe(true);
    }
    const kprSample = DEMO_SAMPLES.find((s) => s.id === "kpr-refinancing-id");
    expect(kprSample?.result.patches.length).toBe(1);
  });

  it("rejects malformed quiz drafts with duplicate option IDs or wrong Bloom levels", () => {
    const invalidDraft = {
      quizTitle: "Bad Quiz",
      summary: "Invalid options test",
      questions: [
        {
          id: "Q1",
          bloomLevel: "Memorize",
          scenarioContext: null,
          questionText: "What is LTV in Indonesian KPR underwriting?",
          options: [
            { id: "A", text: "One" },
            { id: "A", text: "Duplicate" },
            { id: "C", text: "Three" },
            { id: "D", text: "Four" },
          ],
          correctOptionId: "A",
          explanation: "Explanation longer than twenty characters.",
          workplaceRelevance: "Relevance text.",
          citedSourceIds: [],
        },
      ],
    };

    const res = QuizDraftSchema.safeParse(invalidDraft);
    expect(res.success).toBe(false);
  });

  it("strips markdown fences and repairs malformed JSON once via repair callback", async () => {
    const fenced = "```json\n{\"isValidTopic\":false,\"rejectionReason\":\"Off-topic\",\"suggestedTopics\":[\"KPR\"],\"normalizedTopic\":\"Cake\",\"detectedRegion\":\"ID\",\"learningObjectives\":[],\"searchQueries\":[],\"bloomDistribution\":{\"Recall\":2,\"Application\":2,\"Analysis\":1}}\n```";
    const cleaned = stripJsonFences(fenced);
    expect(cleaned.startsWith("{")).toBe(true);

    const parsed = await parseJsonWithRepair(fenced, PlannerOutputSchema);
    expect(parsed.isValidTopic).toBe(false);

    // Now test broken JSON recovered by repair callback
    const broken = "{ isValidTopic: true, broken";
    const repaired = await parseJsonWithRepair(
      broken,
      PlannerOutputSchema,
      async () =>
        JSON.stringify({
          isValidTopic: true,
          rejectionReason: null,
          suggestedTopics: [],
          normalizedTopic: "Jakarta Property Updates",
          detectedRegion: "ID",
          learningObjectives: ["Understand PPN DTP"],
          searchQueries: ["PPN DTP 2025"],
          bloomDistribution: { Recall: 2, Application: 2, Analysis: 1 },
        })
    );
    expect(repaired.normalizedTopic).toBe("Jakarta Property Updates");
  });

  it("deterministically rejects invalid topic inputs (< 5 chars, > 200 chars, control chars, or symbol-only)", () => {
    expect(QuizRequestSchema.safeParse({ topic: "KPR" }).success).toBe(false);
    expect(
      QuizRequestSchema.safeParse({ topic: "a".repeat(201) }).success
    ).toBe(false);
    expect(QuizRequestSchema.safeParse({ topic: "!!!!!" }).success).toBe(false);
    expect(
      QuizRequestSchema.safeParse({ topic: "KPR\u0007Indonesia" }).success
    ).toBe(false);
    expect(
      QuizRequestSchema.safeParse({ topic: "Jakarta KPR rules" }).success
    ).toBe(true);
  });
});
