import agentSkillsSample from "../../samples/agent-skills-2025.json";
import jakartaMarketSample from "../../samples/jakarta-market-updates.json";
import kprRefinancingSample from "../../samples/kpr-refinancing-id.json";
import { PipelineResultSchema, type PipelineResult } from "@/schemas/quiz";

export interface SampleMetadata {
  id: string;
  title: string;
  subtitle: string;
  highlightBadge: string;
  result: PipelineResult;
}

const RAW_SAMPLES: Array<{
  id: string;
  title: string;
  subtitle: string;
  highlightBadge: string;
  raw: unknown;
}> = [
  {
    id: "kpr-refinancing-id",
    title: "KPR & Refinancing Rules in Indonesia",
    subtitle: "Indonesia (Rumah123) • Agent / Sales • Includes Critic Patch Loop Demo",
    highlightBadge: "Shows Critic Patch Loop (71 -> 94)",
    raw: kprRefinancingSample,
  },
  {
    id: "agent-skills-2025",
    title: "Top skills of a property agent in 2025",
    subtitle: "Regional (ID & SG) • Agent / Sales • 6 Questions",
    highlightBadge: "Cross-Market ID & SG",
    raw: agentSkillsSample,
  },
  {
    id: "jakarta-market-updates",
    title: "Property Market updates in Jakarta",
    subtitle: "Indonesia (Rumah123) • Marketing & Growth • 6 Questions",
    highlightBadge: "TOD & PPN DTP Insights",
    raw: jakartaMarketSample,
  },
];

export const DEMO_SAMPLES: SampleMetadata[] = RAW_SAMPLES.map((entry) => {
  const parsed = PipelineResultSchema.parse(entry.raw);
  return {
    id: entry.id,
    title: entry.title,
    subtitle: entry.subtitle,
    highlightBadge: entry.highlightBadge,
    result: {
      ...parsed,
      grounding: {
        ...parsed.grounding,
        groundingMode:
          parsed.grounding.sources.length > 0 ? "rss_snippets" : "ungrounded",
      },
    },
  };
});

export function getSampleById(id?: string): SampleMetadata {
  return DEMO_SAMPLES.find((s) => s.id === id) ?? DEMO_SAMPLES[0];
}

export function listSampleSummaries() {
  return DEMO_SAMPLES.map((s) => ({
    id: s.id,
    title: s.title,
    subtitle: s.subtitle,
    highlightBadge: s.highlightBadge,
    overallScore: s.result.finalCritic.overallScore,
    questionCount: s.result.quiz.questions.length,
    patchCount: s.result.patches.length,
    region: s.result.request.region,
    role: s.result.request.role,
  }));
}
