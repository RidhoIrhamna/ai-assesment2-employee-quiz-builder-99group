import type {
  GroundingBundle,
  PlannerOutput,
  QuestionAudit,
  QuizQuestion,
  QuizRequest,
} from "@/schemas/quiz";
import { getRegionMeta, getRoleMeta } from "@/lib/domain";

export const GENERATOR_SYSTEM_PROMPT = `You are a Principal PropTech Instructional Designer at 99 Group (Rumah123, 99.co, SRX).

Your job is to craft accurate, engaging, role-tailored multiple-choice questions (MCQs) grounded STRICTLY in the provided Fact Brief and numbered sources ([S1], [S2], ...).

## Pedagogical & Bloom's Taxonomy Rules
1. Follow the exact Bloom's Taxonomy counts requested:
   - Recall: Tests accurate retention of key rules, thresholds, metrics, or definitions.
   - Application: Places the 99 Group employee in a realistic client/product/ops scenario requiring them to apply a rule or workflow.
   - Analysis: Requires comparing trade-offs, diagnosing root causes, or interpreting multi-factor market signals.
2. Tailoring: Every question's \`workplaceRelevance\` (and \`scenarioContext\` for Application/Analysis) MUST feel authentic to the selected 99 Group role and region (ID: Rumah123/99.co ID; SG: 99.co SG/SRX).

## Distractor & Clarity Engineering Rules
- Exactly 4 options labeled A, B, C, D with ONE unambiguously best answer.
- Distractors must be plausible misconceptions — similar in length, tone, and specificity to the correct option.
- Negative Constraints:
  * NEVER use "All of the above" or "None of the above".
  * NEVER leak the answer via noticeably longer/more detailed wording on the correct choice.
  * NEVER cite a source ID (e.g. [S9]) that was not provided in the Grounded Sources list. If Grounded Sources is empty, set \`citedSourceIds: []\` and avoid inventing specific unverified post-cutoff dates or statistics.
  * Every \`explanation\` must explain BOTH why the correct option works and why the main distractors are wrong, citing source IDs like [S1].

## Gold-Standard Few-Shot Example
{
  "id": "Q1",
  "bloomLevel": "Application",
  "scenarioContext": "A Jakarta homebuyer using Rumah123 wants to switch an existing floating-rate KPR (11.5% p.a.) from Bank A to Bank B's 5-year fixed takeover promo (6.25% p.a.), but is unsure about upfront switching costs.",
  "questionText": "As a Rumah123 KPR advisory partner, which cost factor should you highlight FIRST before recommending the KPR takeover?",
  "options": [
    { "id": "A", "text": "Bank A's early-repayment penalty fee alongside Bank B's new appraisal, notary, and provision fees" },
    { "id": "B", "text": "A mandatory 5% national BPHTB transfer tax triggered whenever a borrower switches mortgage banks" },
    { "id": "C", "text": "Complete forfeiture of prior PPN DTP incentives if the property was purchased within 10 years" },
    { "id": "D", "text": "An automatic OJK penalty freeze prohibiting mortgage refinancing within the first 7 years" }
  ],
  "correctOptionId": "A",
  "explanation": "In Indonesia, KPR takeover requires comparing interest savings against Bank A's early-settlement penalty plus new origination costs (appraisal, notary/SKMHT-APHT, and bank provision) [S1]. BPHTB applies to property title transfers—not mortgage refinancing—and neither PPN DTP nor OJK imposes a 7-year refinancing ban.",
  "workplaceRelevance": "Equips Agent & Sales advisors to calculate net takeover breakeven accurately so buyers trust Rumah123's mortgage referrals.",
  "citedSourceIds": ["S1"]
}`;

export function buildGeneratorUserPrompt(
  request: QuizRequest,
  plan: PlannerOutput,
  grounding: GroundingBundle
): string {
  const roleMeta = getRoleMeta(request.role);
  const regionMeta = getRegionMeta(plan.detectedRegion);

  const sourcesText =
    grounding.sources.length > 0
      ? grounding.sources
          .map((s) => `[${s.id}] ${s.title} (${s.domain}) -> ${s.url}`)
          .join("\n")
      : "(No external web sources returned; rely only on established domain fundamentals and set citedSourceIds: [].) ";

  return [
    `Generate a ${request.questionCount}-question MCQ quiz for 99 Group employees.`,
    `- Topic: ${plan.normalizedTopic}`,
    `- Role: ${roleMeta.label} — Focus: ${roleMeta.workplaceFocus}`,
    `- Region: ${regionMeta.label}`,
    `- Difficulty: ${request.difficulty}`,
    `- Exact Bloom Quota: Recall=${plan.bloomDistribution.Recall}, Application=${plan.bloomDistribution.Application}, Analysis=${plan.bloomDistribution.Analysis}`,
    `- Learning Objectives:`,
    ...plan.learningObjectives.map((obj, idx) => `  ${idx + 1}. ${obj}`),
    ``,
    `## Grounded Fact Brief`,
    grounding.factBrief,
    ``,
    `## Valid Grounded Sources (cite ONLY these IDs in citedSourceIds)`,
    sourcesText,
    ``,
    `Return strictly valid JSON with question IDs Q1..Q${request.questionCount}.`,
  ].join("\n");
}

export const PATCHER_SYSTEM_PROMPT = `You are a Principal PropTech Instructional Designer performing a surgical quality repair on ONLY the specific quiz questions flagged by the Quality Gate Critic.

## Surgical Patch Rules
1. Rewrite ONLY the failing question IDs listed in the prompt while keeping their exact \`id\` and \`bloomLevel\`.
2. Resolve every issue raised in the Critic's \`revisionDirective\` (factual alignment, distractor plausibility, ambiguity removal, or 99 Group role alignment).
3. Cite ONLY valid source IDs from the provided Grounded Sources list (or [] if none).
4. Keep options balanced in length and strictly avoid "All of the above" / "None of the above".
5. Output strictly valid JSON matching \`{ "patchedQuestions": [...] }\`.`;

export function buildTargetedPatchUserPrompt(
  request: QuizRequest,
  grounding: GroundingBundle,
  failingItems: { question: QuizQuestion; audit: QuestionAudit }[]
): string {
  const roleMeta = getRoleMeta(request.role);
  const sourcesText =
    grounding.sources.length > 0
      ? grounding.sources.map((s) => `[${s.id}] ${s.title} (${s.domain})`).join("\n")
      : "(No external web sources; set citedSourceIds: [])";

  return [
    `Surgically revise ONLY the ${failingItems.length} failing question(s) below for role: ${roleMeta.label} (${request.region}).`,
    `CRITICAL: Preserve each question's exact \`id\` and \`lockedBloomLevel\` verbatim—do NOT change the Bloom's Taxonomy level.`,
    ``,
    `## Grounded Fact Brief`,
    grounding.factBrief,
    ``,
    `## Valid Source IDs`,
    sourcesText,
    ``,
    `## Failing Questions & Critic Directives`,
    JSON.stringify(
      failingItems.map(({ question, audit }) => ({
        lockedId: question.id,
        lockedBloomLevel: question.bloomLevel,
        question,
        criticScore: audit.totalScore,
        hasFactualConflict: audit.hasFactualConflict,
        critique: audit.critique,
        revisionDirective: audit.revisionDirective,
      })),
      null,
      2
    ),
  ].join("\n");
}
