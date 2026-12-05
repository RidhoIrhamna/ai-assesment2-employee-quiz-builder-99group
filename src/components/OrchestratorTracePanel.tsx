"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Loader2,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type {
  CriticReport,
  GroundingBundle,
  PatchRecord,
  PipelineErrorCode,
  PlannerOutput,
  StepId,
  StepTrace,
  TokenUsage,
} from "@/schemas/quiz";

export interface ActiveStepState {
  step: StepId;
  label: string;
  model: string;
  tier: "fast" | "reasoning" | "critic" | "demo";
}

export interface GuardrailRejectionState {
  reason: string;
  suggestedTopics: string[];
}

export interface PipelineErrorState {
  code: PipelineErrorCode;
  message: string;
  suggestDemoMode: boolean;
}

interface OrchestratorTracePanelProps {
  isRunning: boolean;
  activeStep: ActiveStepState | null;
  completedSteps: StepTrace[];
  plannerOutput: PlannerOutput | null;
  grounding: GroundingBundle | null;
  initialCritic: CriticReport | null;
  finalCritic: CriticReport | null;
  patches: PatchRecord[];
  totalUsage: TokenUsage | null;
  totalDurationMs: number | null;
  guardrailRejection: GuardrailRejectionState | null;
  criticSkippedReason: string | null;
  errorState: PipelineErrorState | null;
  onSelectSuggestedTopic: (topic: string) => void;
  onSwitchToDemoMode: () => void;
}

const IDLE_STAGES: Array<{
  num: string;
  title: string;
  note: React.ReactNode;
}> = [
  {
    num: "01",
    title: "Domain Guardrail & Planner",
    note: "Fast tier validates PropTech scope, extracts 3–4 learning objectives, and plans search queries.",
  },
  {
    num: "02",
    title: "Live Web Grounding",
    note: "Tavily, Google News Live RSS, or Gemini Google Search retrieves current ID/SG property sources.",
  },
  {
    num: "03",
    title: "Bloom-Mapped Synthesis",
    note: "Reasoning tier writes role-tailored scenario MCQs anchored to retrieved sources [S1..Sn].",
  },
  {
    num: "04",
    title: "Quality Gate Critic",
    note: "Cross-family critique in OpenRouter mode; dual-model separation in Gemini mode—patches failing items (< 80) once.",
  },
];

export function OrchestratorTracePanel({
  isRunning,
  activeStep,
  completedSteps,
  plannerOutput,
  grounding,
  initialCritic,
  finalCritic,
  patches,
  totalUsage,
  totalDurationMs,
  guardrailRejection,
  criticSkippedReason,
  errorState,
  onSelectSuggestedTopic,
  onSwitchToDemoMode,
}: OrchestratorTracePanelProps) {
  const [expandedPatchId, setExpandedPatchId] = useState<string | null>(
    patches[0]?.questionId ?? null
  );

  const displayedCritic = finalCritic ?? initialCritic;
  const hasAnyTrace =
    isRunning ||
    activeStep !== null ||
    completedSteps.length > 0 ||
    guardrailRejection !== null ||
    criticSkippedReason !== null ||
    errorState !== null;

  const GROUNDING_MODE_LABELS: Record<string, string> = {
    tavily: "Tavily Web",
    rss_snippets: "RSS Snippets",
    ungrounded: "Ungrounded Domain",
  };

  return (
    <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_1px_2px_rgba(28,36,32,0.04)] sm:p-7">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-hairline)] pb-4">
        <div>
          <h2 className="font-display text-2xl text-[var(--ink-primary)]">
            Pipeline ledger
          </h2>
          <p className="text-xs text-[var(--ink-secondary)]">
            Cost-tiered routing: Fast for Guardrail, Search &amp; Critic ·
            Reasoning for Synthesis.
          </p>
        </div>

        {totalUsage && (
          <div className="font-mono-tabular flex items-center gap-2 text-xs text-[var(--ink-secondary)]">
            <span>{totalUsage.totalTokens.toLocaleString()} tokens</span>
            {totalDurationMs !== null && (
              <>
                <span className="text-[var(--border-strong)]">·</span>
                <span>{(totalDurationMs / 1000).toFixed(1)}s</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Calm Idle Ledger */}
      {!hasAnyTrace && (
        <div className="divide-y divide-[var(--border-hairline)]">
          {IDLE_STAGES.map((stage) => (
            <div key={stage.num} className="flex items-start gap-4 py-3 first:pt-0 last:pb-0">
              <span className="font-mono-tabular pt-0.5 text-xs font-semibold text-[var(--ink-muted)]">
                {stage.num}
              </span>
              <div>
                <p className="text-sm font-semibold text-[var(--ink-primary)]">
                  {stage.title}
                </p>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  {stage.note}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Guardrail Rejection */}
      {guardrailRejection && (
        <div className="mb-5 rounded-xl border border-[var(--accent-clay)]/30 bg-[var(--accent-clay-soft)] p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-clay)]" />
            <div className="space-y-2.5">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Off-topic guardrail triggered at Step 1
              </h3>
              <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                {guardrailRejection.reason}
              </p>
              {guardrailRejection.suggestedTopics.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--accent-clay)]">
                    Switch to a 99 Group property topic
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {guardrailRejection.suggestedTopics.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => onSelectSuggestedTopic(suggestion)}
                        className="rounded-lg border border-[var(--accent-clay)]/30 bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--ink-primary)] transition hover:border-[var(--accent-clay)]"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Error Recovery */}
      {errorState && (
        <div className="mb-5 rounded-xl border border-[var(--status-rose)]/30 bg-[var(--status-rose-soft)] p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-rose)]" />
            <div className="space-y-2.5">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                Pipeline paused ({errorState.code})
              </h3>
              <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                {errorState.message}
              </p>
              {errorState.suggestDemoMode && (
                <button
                  type="button"
                  onClick={onSwitchToDemoMode}
                  className="rounded-lg bg-[var(--accent-forest)] px-3.5 py-1.5 text-xs font-semibold text-[#FFFDF9] transition hover:bg-[var(--accent-forest-hover)]"
                >
                  Replay Demo Mode Instead
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Continuous Vertical Timeline Rail */}
      {(completedSteps.length > 0 || activeStep) && (
        <ol className="relative ml-2.5 space-y-5 border-l border-[var(--border-hairline)] pl-6">
          {completedSteps.map((trace, idx) => (
            <li key={`${trace.step}-${idx}`} className="relative">
              <span
                className={`absolute -left-[31px] top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full ${
                  trace.step === "patcher"
                    ? "bg-[var(--accent-clay)] text-[#FFFDF9]"
                    : "bg-[var(--accent-forest)] text-[#FFFDF9]"
                }`}
              >
                <Check className="h-2.5 w-2.5 stroke-[3]" />
              </span>

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--ink-primary)]">
                  {trace.label}
                </span>
                <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                  <span className="rounded bg-[var(--bg-inset)] px-1.5 py-0.5 font-medium text-[var(--ink-secondary)]">
                    {trace.model}
                    {trace.fallbackUsed ? " (fallback)" : ""}
                  </span>
                  <span>{trace.durationMs}ms</span>
                  {trace.usage.totalTokens > 0 && (
                    <span>· {trace.usage.totalTokens} tok</span>
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {trace.summary}
              </p>
            </li>
          ))}

          {activeStep && (
            <li className="relative">
              <span className="absolute -left-[31px] top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[var(--accent-forest)] bg-[var(--bg-surface)]">
                <Loader2 className="h-2.5 w-2.5 animate-spin text-[var(--accent-forest)]" />
              </span>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--accent-forest)]">
                  {activeStep.label}
                </span>
                <span className="font-mono-tabular rounded bg-[var(--accent-sage)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-forest)]">
                  {activeStep.model}
                </span>
              </div>
            </li>
          )}
        </ol>
      )}

      {/* Curriculum Objectives */}
      {plannerOutput?.isValidTopic &&
        plannerOutput.learningObjectives.length > 0 && (
          <div className="mt-6 border-t border-[var(--border-hairline)] pt-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--ink-primary)]">
                Learning objectives ({plannerOutput.detectedRegion})
              </span>
              <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                Bloom: {plannerOutput.bloomDistribution.Recall}R ·{" "}
                {plannerOutput.bloomDistribution.Application}Ap ·{" "}
                {plannerOutput.bloomDistribution.Analysis}An
              </span>
            </div>
            <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
              {plannerOutput.learningObjectives.map((obj, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="font-mono-tabular text-[11px] font-semibold text-[var(--accent-forest)]">
                    {i + 1}.
                  </span>
                  <span>{obj}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

      {/* Grounded Sources as Editorial Citations */}
      {grounding && (
        <div className="mt-5 border-t border-[var(--border-hairline)] pt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--ink-primary)]">
            <div className="flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
              <span>Verified web sources ({grounding.sources.length})</span>
            </div>
            <span className="font-mono-tabular rounded bg-[var(--bg-inset)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
              {GROUNDING_MODE_LABELS[grounding.groundingMode] ??
                grounding.groundingMode}
            </span>
          </div>

          {grounding.isFallbackUngrounded ? (
            <p className="rounded-lg border border-[var(--accent-clay)]/25 bg-[var(--accent-clay-soft)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
              {grounding.fallbackNotice ||
                "No external search chunks returned; quiz generated from verified domain fundamentals without fabricated URLs."}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {grounding.sources.map((src) => (
                <li key={src.id} className="text-xs">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-baseline gap-1.5 text-[var(--ink-secondary)] transition hover:text-[var(--accent-forest)]"
                  >
                    <span className="font-mono-tabular font-semibold text-[var(--accent-forest)]">
                      [{src.id}]
                    </span>
                    <span className="underline decoration-[var(--border-strong)] underline-offset-2 group-hover:decoration-[var(--accent-forest)]">
                      {src.title}
                    </span>
                    <ExternalLink className="inline h-3 w-3 shrink-0 opacity-50 group-hover:opacity-100" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Critic Skipped Graceful Degradation Banner */}
      {criticSkippedReason && (
        <div className="mt-5 rounded-xl border border-[var(--accent-clay)]/30 bg-[var(--accent-clay-soft)] p-3.5 text-xs text-[var(--ink-secondary)]">
          <strong className="font-semibold text-[var(--ink-primary)]">
            Quality Gate notice:
          </strong>{" "}
          {criticSkippedReason}
        </div>
      )}

      {/* Critic Audit & Targeted Patch Diff */}
      {displayedCritic && displayedCritic.audits.length > 0 && (
        <div className="mt-5 border-t border-[var(--border-hairline)] pt-4">
          <div className="mb-2.5 flex items-baseline justify-between">
            <span className="text-xs font-semibold text-[var(--ink-primary)]">
              Quality gate scores
            </span>
            <span
              className={`font-mono-tabular text-xs font-semibold ${
                displayedCritic.overallScore >= 80
                  ? "text-[var(--accent-forest)]"
                  : "text-[var(--accent-clay)]"
              }`}
            >
              Overall {displayedCritic.overallScore}/100
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {displayedCritic.audits.map((audit) => (
              <div
                key={audit.questionId}
                className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs"
              >
                <span className="font-mono-tabular shrink-0 font-semibold text-[var(--ink-secondary)]">
                  {audit.questionId}
                </span>
                <span
                  className={`font-mono-tabular shrink-0 font-semibold ${
                    audit.passed
                      ? "text-[var(--accent-forest)]"
                      : "text-[var(--accent-clay)]"
                  }`}
                >
                  {audit.totalScore}/100
                </span>
              </div>
            ))}
          </div>

          <p className="mt-2 text-xs text-[var(--ink-secondary)]">
            {displayedCritic.summaryNotes}
          </p>

          {patches.length > 0 && (
            <div className="mt-3.5 space-y-2">
              {patches.map((patch) => {
                const isOpen = expandedPatchId === patch.questionId;
                return (
                  <div
                    key={patch.questionId}
                    className="rounded-xl border border-[var(--accent-clay)]/30 bg-[var(--accent-clay-soft)] p-3 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPatchId(isOpen ? null : patch.questionId)
                      }
                      className="flex w-full items-center justify-between font-semibold text-[var(--ink-primary)]"
                    >
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <Wrench className="h-3.5 w-3.5 text-[var(--accent-clay)]" />
                        <span>
                          Targeted 1x patch on{" "}
                          <span className="font-mono-tabular">
                            {patch.questionId}
                          </span>
                          :{" "}
                          <span className="font-mono-tabular text-[var(--accent-clay)]">
                            {patch.scoreBefore}
                          </span>{" "}
                          →{" "}
                          <span className="font-mono-tabular text-[var(--accent-forest)]">
                            {patch.scoreAfter}/100
                          </span>
                        </span>
                        <span
                          className={`font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            patch.decision === "reverted"
                              ? "bg-[var(--bg-surface)] text-[var(--accent-clay)]"
                              : "bg-[var(--accent-sage)] text-[var(--accent-forest)]"
                          }`}
                        >
                          {patch.decision === "reverted"
                            ? "Reverted"
                            : "Accepted"}
                        </span>
                      </span>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 text-[var(--ink-muted)]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-[var(--ink-muted)]" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="mt-3 space-y-2.5 border-t border-[var(--accent-clay)]/20 pt-2.5 text-xs">
                        {patch.rollbackReason && (
                          <p className="rounded-lg border border-[var(--accent-clay)]/25 bg-[var(--bg-surface)] px-2.5 py-1.5 text-[var(--accent-clay)]">
                            <strong>Rollback:</strong> {patch.rollbackReason}
                          </p>
                        )}
                        <p className="text-[var(--ink-secondary)]">
                          <strong className="text-[var(--ink-primary)]">
                            Critic directive:
                          </strong>{" "}
                          {patch.directive}
                        </p>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5">
                            <div className="font-mono-tabular mb-1 text-[11px] font-semibold text-[var(--accent-clay)]">
                              Before ({patch.scoreBefore}/100)
                            </div>
                            <p className="leading-relaxed text-[var(--ink-secondary)]">
                              {
                                patch.beforeQuestion.options.find(
                                  (o) =>
                                    o.id === patch.beforeQuestion.correctOptionId
                                )?.text
                              }
                            </p>
                          </div>
                          <div className="rounded-lg border border-[var(--accent-forest)]/30 bg-[var(--bg-surface)] p-2.5">
                            <div className="font-mono-tabular mb-1 text-[11px] font-semibold text-[var(--accent-forest)]">
                              After ({patch.scoreAfter}/100)
                            </div>
                            <p className="leading-relaxed text-[var(--ink-primary)]">
                              {
                                patch.afterQuestion.options.find(
                                  (o) =>
                                    o.id === patch.afterQuestion.correctOptionId
                                )?.text
                              }
                            </p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
