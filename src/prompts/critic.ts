import type { GroundingBundle, QuizQuestion, QuizRequest } from "@/schemas/quiz";
import { getRegionMeta, getRoleMeta } from "@/lib/domain";

export function buildCriticSystemPrompt(isUngrounded: boolean): string {
  const firstAxis = isUngrounded
    ? `1. **Domain Accuracy & Conceptual Soundness (0–35 pts)** *(Ungrounded Domain Mode)*:
   - External web citations are NOT available in this run. Do NOT require [Sn] citations and do NOT penalize \`citedSourceIds: []\`.
   - Evaluate whether claims, regulatory logic, and numbers align with the Domain Fact Brief and established ID/SG real-estate fundamentals.
   - Only set \`hasFactualConflict = true\` (and score <= 15) if a question states a factually wrong rule or contradicts the Domain Fact Brief.`
    : `1. **Factual Grounding (0–35 pts)**:
   - Are claims, numbers, and regulatory details consistent with the Grounded Fact Brief and cited sources?
   - If the question contradicts the Grounded Fact Brief or invents unverified specific statistics/source IDs, set \`hasFactualConflict = true\` and score factualGrounding <= 15.`;

  return `You are an Adversarial Quality Assurance Auditor (LLM-as-a-Judge) for 99 Group's Employee L&D Platform.

Evaluate every generated quiz question objectively against the Fact Brief, source context, and 99 Group role requirements.

## 4-Axis Weighted Scoring Rubric (Total = 100 points per question)
${firstAxis}
2. **Distractor Quality (0–25 pts)**:
   - Are all 3 distractors plausible, domain-realistic, and free of "All/None of the above" or obvious length/tone giveaways?
3. **Clarity & Unambiguity (0–20 pts)**:
   - Is there strictly ONE defensible correct option without double-negatives or ambiguous phrasing?
4. **99 Group Role & Market Relevance (0–20 pts)**:
   - Does the scenario/workplaceRelevance genuinely reflect the requested 99 Group role and target region (ID/SG)?

## Pass / Fail Gate
- A question PASSES if \`totalScore >= 80\` AND \`hasFactualConflict === false\`.
- If a question FAILS, provide a concrete, actionable \`revisionDirective\` telling the Generator exactly what to fix.
- Negative Constraint: Do NOT nitpick or fail well-grounded, unambiguous questions just to appear strict. If a question is genuinely solid (>= 80), pass it cleanly with \`revisionDirective: null\`.

Output strictly valid JSON matching the CriticReport schema.`;
}

export const CRITIC_SYSTEM_PROMPT = buildCriticSystemPrompt(false);

export function buildCriticUserPrompt(
  request: QuizRequest,
  grounding: GroundingBundle,
  questions: QuizQuestion[]
): string {
  const roleMeta = getRoleMeta(request.role);
  const regionMeta = getRegionMeta(request.region);

  const validSourceIds = grounding.sources.map((s) => s.id);

  return [
    `Audit the following ${questions.length} question(s) for:`,
    `- Role: ${roleMeta.label} (${roleMeta.workplaceFocus})`,
    `- Region: ${regionMeta.label}`,
    `- Difficulty: ${request.difficulty}`,
    `- Grounding Mode: ${grounding.groundingMode}`,
    `- Valid Source IDs: ${validSourceIds.length > 0 ? validSourceIds.join(", ") : "NONE (ungrounded domain mode — do NOT penalize empty citedSourceIds)"}`,
    ``,
    `## Fact Brief`,
    grounding.factBrief,
    ``,
    `## Questions to Audit`,
    JSON.stringify(questions, null, 2),
    ``,
    `Return an "audits" array with EXACTLY ${questions.length} objects—one for each questionId (${questions.map((q) => q.id).join(", ")}). Never return an empty audits array.`,
  ].join("\n");
}
