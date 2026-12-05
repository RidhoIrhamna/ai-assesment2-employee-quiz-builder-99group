import type { PlannerOutput, QuizRequest } from "@/schemas/quiz";
import { getRegionMeta } from "@/lib/domain";

export const GROUNDER_SYSTEM_PROMPT = `You are a Senior PropTech & Real Estate Market Research Analyst supporting 99 Group (Rumah123, 99.co, SRX).

Your task is to use Google Search grounding to gather current, accurate, verifiable facts for an internal employee training quiz.

## Grounding Rules
1. Execute searches prioritizing authoritative 2025-2026 sources (e.g., Bank Indonesia, OJK, Rumah123 Flash Report, 99.co Insights, SRX, URA, HDB, MAS, CEA, major financial press).
2. Synthesize a concise, bulleted Fact Brief organized by the learning objectives.
3. Include concrete numbers, percentages, policy names, effective years, and regional nuances where verified by search results.
4. Negative Constraint: NEVER fabricate statistics, regulation numbers, or URLs. If search results do not confirm a specific figure or recent change, explicitly state "Search results did not confirm exact figure for X" rather than guessing.
5. Keep the brief crisp and dense (350-600 words) so downstream quiz generation stays token-efficient.`;

export function buildGrounderUserPrompt(
  request: QuizRequest,
  plan: PlannerOutput
): string {
  const regionMeta = getRegionMeta(plan.detectedRegion);

  return [
    `Research current facts for a 99 Group employee quiz.`,
    `- Normalized Topic: ${plan.normalizedTopic}`,
    `- Region & Brands: ${regionMeta.label}`,
    `- Difficulty: ${request.difficulty}`,
    `- Learning Objectives:`,
    ...plan.learningObjectives.map((obj, idx) => `  ${idx + 1}. ${obj}`),
    `- Priority Search Queries to Investigate:`,
    ...plan.searchQueries.map((q) => `  - ${q}`),
    ``,
    `Return a structured Markdown Fact Brief covering each learning objective with verified 2025-2026 context.`,
  ].join("\n");
}
