export { PLANNER_SYSTEM_PROMPT, buildPlannerUserPrompt } from "./planner";
export { GROUNDER_SYSTEM_PROMPT, buildGrounderUserPrompt } from "./grounder";
export {
  GENERATOR_SYSTEM_PROMPT,
  PATCHER_SYSTEM_PROMPT,
  buildGeneratorUserPrompt,
  buildTargetedPatchUserPrompt,
} from "./generator";
export {
  CRITIC_SYSTEM_PROMPT,
  buildCriticSystemPrompt,
  buildCriticUserPrompt,
} from "./critic";

import { PLANNER_SYSTEM_PROMPT } from "./planner";
import { GROUNDER_SYSTEM_PROMPT } from "./grounder";
import { GENERATOR_SYSTEM_PROMPT, PATCHER_SYSTEM_PROMPT } from "./generator";
import { CRITIC_SYSTEM_PROMPT } from "./critic";

export interface PromptRegistryEntry {
  step: number;
  id: "planner" | "grounder" | "generator" | "patcher" | "critic";
  title: string;
  modelEnvVar: string;
  defaultModel: string;
  outputContract: string;
  techniques: string[];
  filePath: string;
  systemPrompt: string;
}

export const PROMPT_REGISTRY: PromptRegistryEntry[] = [
  {
    step: 1,
    id: "planner",
    title: "Guardrail & Query Planner",
    modelEnvVar: "OPENROUTER_FAST_MODEL / GEMINI_FAST_MODEL",
    defaultModel: "baidu/ernie-5.5-flash-preview:free | gemini-3.8-flash",
    outputContract: "Strict JSON (PlannerOutputSchema)",
    techniques: [
      "Role Framing (99 Group L&D Architect)",
      "Few-Shot Accept/Reject Calibration",
      "Negative Constraints & Anti-Injection",
      "Region & Bloom Quota Planning",
    ],
    filePath: "src/prompts/planner.ts",
    systemPrompt: PLANNER_SYSTEM_PROMPT,
  },
  {
    step: 2,
    id: "grounder",
    title: "Live Web Grounding Researcher",
    modelEnvVar: "OPENROUTER_FAST_MODEL / GEMINI_FAST_MODEL",
    defaultModel: "baidu/ernie-5.5-flash-preview:free | gemini-3.8-flash",
    outputContract: "Markdown Fact Brief + Live Web URLs ([S1..Sn])",
    techniques: [
      "Tavily / Zero-Key Google News RSS (2-Pass Broadening) / Google Search",
      "2025-2026 Regulatory Recency Bias",
      "Zero-Extrapolation & Uncertainty Flagging",
    ],
    filePath: "src/prompts/grounder.ts",
    systemPrompt: GROUNDER_SYSTEM_PROMPT,
  },
  {
    step: 3,
    id: "generator",
    title: "Bloom-Mapped Quiz Generator",
    modelEnvVar: "OPENROUTER_REASONING_MODEL / GEMINI_REASONING_MODEL",
    defaultModel: "baidu/ernie-5.5-flash-preview:free | gemini-4-hydrogen",
    outputContract: "Strict JSON (QuizDraftSchema)",
    techniques: [
      "Bloom's Taxonomy Quota Enforcement",
      "Gold-Standard Few-Shot Scenario MCQ",
      "Distractor Length & Plausibility Symmetry",
      "Strict [S1..Sn] Source Citation Binding",
    ],
    filePath: "src/prompts/generator.ts",
    systemPrompt: GENERATOR_SYSTEM_PROMPT,
  },
  {
    step: 4,
    id: "critic",
    title: "LLM-as-a-Judge Quality Gate (Critic)",
    modelEnvVar: "OPENROUTER_CRITIC_MODEL / GEMINI_CRITIC_MODEL",
    defaultModel: "nvidia/nemotron-3.5-super-vl:free | gemini-3.8-flash",
    outputContract: "Strict JSON (CriticReportSchema)",
    techniques: [
      "Adversarial QA Auditor Persona",
      "4-Axis Weighted Rubric (35/25/20/20)",
      "Deterministic Code-Verified Score Gate (< 80)",
      "Actionable Revision Directives",
    ],
    filePath: "src/prompts/critic.ts",
    systemPrompt: CRITIC_SYSTEM_PROMPT,
  },
  {
    step: 3,
    id: "patcher",
    title: "Targeted Surgical Patcher (Max 1x Loop)",
    modelEnvVar: "OPENROUTER_REASONING_MODEL / GEMINI_REASONING_MODEL",
    defaultModel: "baidu/ernie-5.5-flash-preview:free | gemini-4-hydrogen",
    outputContract: "Strict JSON (TargetedPatchOutputSchema)",
    techniques: [
      "Surgical Failing-ID Isolation (Saves Tokens)",
      "Critic Directive Conditioning",
      "Passing-Question Preservation",
    ],
    filePath: "src/prompts/generator.ts",
    systemPrompt: PATCHER_SYSTEM_PROMPT,
  },
];
