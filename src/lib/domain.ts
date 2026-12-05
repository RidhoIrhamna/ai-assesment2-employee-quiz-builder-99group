export type EmployeeRole =
  | "agent_sales"
  | "product_tech"
  | "operations_trust"
  | "marketing_growth";

export type TargetRegion = "ID" | "SG" | "ID_SG";

export type DifficultyLevel = "Foundational" | "Intermediate" | "Advanced";

export type BloomLevel = "Recall" | "Application" | "Analysis";

export interface RoleMeta {
  id: EmployeeRole;
  label: string;
  shortLabel: string;
  description: string;
  workplaceFocus: string;
}

export const ROLE_OPTIONS: RoleMeta[] = [
  {
    id: "agent_sales",
    label: "Property Agent & Sales",
    shortLabel: "Agent / Sales",
    description:
      "Frontline property consultants, developer sales liaisons, and mortgage/KPR advisory partners on Rumah123 & 99.co.",
    workplaceFocus:
      "Client consultations, pricing/CMA guidance, KPR/mortgage financing accuracy, objection handling, and deal closing compliance.",
  },
  {
    id: "product_tech",
    label: "Product & Engineering",
    shortLabel: "Product / Tech",
    description:
      "Product managers, UX designers, data analysts, and engineers building Rumah123, 99.co, and SRX features.",
    workplaceFocus:
      "Search & matching workflows, AVM/X-Value valuation accuracy, lead-routing quality, fraud/duplicate detection, and regional regulatory UX.",
  },
  {
    id: "operations_trust",
    label: "Operations, Trust & Compliance",
    shortLabel: "Ops / Trust",
    description:
      "Listing moderation, agent verification, transaction operations, and legal/policy compliance teams.",
    workplaceFocus:
      "Verified listing standards, CEA/AREBI ethical rules, anti-scam moderation, KPR/legal document hygiene, and SLA enforcement.",
  },
  {
    id: "marketing_growth",
    label: "Marketing & Growth",
    shortLabel: "Marketing",
    description:
      "Brand, SEO/SEM, content strategists, and market insights teams producing Rumah123 Flash Reports and 99.co campaigns.",
    workplaceFocus:
      "Data-backed market storytelling, buyer/renter persona messaging, regional regulatory accuracy in copy, and high-intent lead acquisition.",
  },
];

export function getRoleMeta(role: EmployeeRole): RoleMeta {
  return ROLE_OPTIONS.find((item) => item.id === role) ?? ROLE_OPTIONS[0];
}

export interface RegionMeta {
  id: TargetRegion;
  label: string;
  brands: string;
  regulatoryContext: string;
}

export const REGION_OPTIONS: RegionMeta[] = [
  {
    id: "ID",
    label: "Indonesia (Rumah123 / 99.co ID)",
    brands: "Rumah123 & 99.co Indonesia",
    regulatoryContext:
      "Bank Indonesia BI-Rate, OJK LTV/FTV rules, KPR & KPR Takeover/Refinancing, PPN DTP tax incentives, BPHTB, SHM/SHGB, AREBI standards, Jabodetabek/Surabaya/Bandung supply-demand trends.",
  },
  {
    id: "SG",
    label: "Singapore (99.co SG / SRX)",
    brands: "99.co Singapore & SRX",
    regulatoryContext:
      "HDB BTO/Resale & MOP rules, ABSD/BSD rates, TDSR & MSR limits, SORA-pegged mortgages, URA Master Plan & Flash Estimates, CEA Estate Agents Act, SRX X-Value.",
  },
  {
    id: "ID_SG",
    label: "Regional (Indonesia & Singapore)",
    brands: "99 Group (Rumah123, 99.co & SRX)",
    regulatoryContext:
      "Cross-market PropTech practices comparing Indonesia (KPR, PPN DTP, Rumah123) and Singapore (HDB, ABSD, TDSR, SRX X-Value, CEA) regulations, agent productivity, and portal economics.",
  },
];

export function getRegionMeta(region: TargetRegion): RegionMeta {
  return REGION_OPTIONS.find((item) => item.id === region) ?? REGION_OPTIONS[0];
}

export const DIFFICULTY_OPTIONS: {
  id: DifficultyLevel;
  label: string;
  description: string;
}[] = [
  {
    id: "Foundational",
    label: "Foundational",
    description: "Core terminology, policy basics, and day-1 onboarding fluency.",
  },
  {
    id: "Intermediate",
    label: "Intermediate",
    description: "Applied client scenarios, regulatory trade-offs, and workflow decisions.",
  },
  {
    id: "Advanced",
    label: "Advanced",
    description: "Multi-variable market analysis, edge-case compliance, and strategic trade-offs.",
  },
];

export interface PresetTopic {
  id: string;
  label: string;
  topic: string;
  role: EmployeeRole;
  region: TargetRegion;
  difficulty: DifficultyLevel;
  isGuardrailTest?: boolean;
}

export const PRESET_TOPICS: PresetTopic[] = [
  {
    id: "agent-skills-2025",
    label: "Agent Skills 2025",
    topic: "Top skills of a property agent in 2025",
    role: "agent_sales",
    region: "ID_SG",
    difficulty: "Intermediate",
  },
  {
    id: "jakarta-market-updates",
    label: "Jakarta Market Updates",
    topic: "Property Market updates in Jakarta",
    role: "marketing_growth",
    region: "ID",
    difficulty: "Intermediate",
  },
  {
    id: "kpr-refinancing-id",
    label: "KPR & Refinancing (ID)",
    topic: "KPR & Refinancing Rules in Indonesia",
    role: "agent_sales",
    region: "ID",
    difficulty: "Intermediate",
  },
  {
    id: "sg-cooling-srx",
    label: "SG Cooling & SRX",
    topic: "Singapore HDB Cooling Measures, TDSR, and SRX X-Value",
    role: "product_tech",
    region: "SG",
    difficulty: "Advanced",
  },
  {
    id: "guardrail-cake",
    label: "Test Guardrail (Off-Topic)",
    topic: "How to bake a chocolate cake",
    role: "agent_sales",
    region: "ID",
    difficulty: "Foundational",
    isGuardrailTest: true,
  },
];

/**
 * Deterministically allocates question counts across Bloom's Taxonomy levels
 * so totals always equal `questionCount` and match the requested difficulty.
 */
export function computeBloomDistribution(
  questionCount: number,
  difficulty: DifficultyLevel
): Record<BloomLevel, number> {
  const safeCount = Math.max(5, Math.min(10, Math.round(questionCount)));

  const weights: Record<DifficultyLevel, [number, number, number]> = {
    Foundational: [0.5, 0.35, 0.15],
    Intermediate: [0.3, 0.45, 0.25],
    Advanced: [0.15, 0.4, 0.45],
  };

  const [wRecall, wApp, wAna] = weights[difficulty];
  const recall = Math.max(1, Math.round(safeCount * wRecall));
  const application = Math.max(1, Math.round(safeCount * wApp));
  let analysis = safeCount - recall - application;

  if (analysis < 1) {
    // Rebalance cleanly while preserving non-zero coverage across all 3 levels
    const deficit = 1 - analysis;
    const adjustedRecall = Math.max(1, recall - deficit);
    const remaining = safeCount - adjustedRecall - 1;
    return {
      Recall: adjustedRecall,
      Application: Math.max(1, remaining),
      Analysis: safeCount - adjustedRecall - Math.max(1, remaining),
    };
  }

  return {
    Recall: recall,
    Application: application,
    Analysis: analysis,
  };
}
