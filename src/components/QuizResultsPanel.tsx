"use client";

import { RotateCcw } from "lucide-react";
import { QuizExportBar } from "@/components/QuizExportBar";
import type { BloomLevel, OptionId, PipelineResult } from "@/schemas/quiz";

interface QuizResultsPanelProps {
  result: PipelineResult;
  answers: Record<string, OptionId>;
  onRetake: () => void;
}

export function QuizResultsPanel({
  result,
  answers,
  onRetake,
}: QuizResultsPanelProps) {
  const questions = result.quiz.questions;
  const total = questions.length;
  const correctCount = questions.filter(
    (q) => answers[q.id] === q.correctOptionId
  ).length;
  const accuracy = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  const bloomLevels: BloomLevel[] = ["Recall", "Application", "Analysis"];
  const bloomStats = bloomLevels.map((level) => {
    const matching = questions.filter((q) => q.bloomLevel === level);
    const right = matching.filter(
      (q) => answers[q.id] === q.correctOptionId
    ).length;
    const pct =
      matching.length > 0 ? Math.round((right / matching.length) * 100) : 0;
    return { level, right, total: matching.length, pct };
  });

  return (
    <section className="mx-auto max-w-3xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_1px_3px_rgba(28,36,32,0.05)] sm:p-9">
      <div className="flex flex-col gap-4 border-b border-[var(--border-hairline)] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-forest)]">
            Assessment Summary
          </p>
          <h2 className="font-display mt-1 text-3xl text-[var(--ink-primary)] sm:text-4xl">
            <span className="font-mono-tabular">{correctCount}</span> of{" "}
            <span className="font-mono-tabular">{total}</span> correct ·{" "}
            <span className="text-[var(--accent-forest)]">{accuracy}%</span>
          </h2>
          <p className="mt-2 text-sm text-[var(--ink-secondary)]">
            {accuracy >= 80
              ? "Strong fluency across grounded 99 Group market and advisory standards."
              : "Review the source-cited explanations to reinforce key workflow details."}
          </p>
        </div>

        <button
          type="button"
          onClick={onRetake}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] px-4 py-2 text-xs font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Retake quiz
        </button>
      </div>

      {/* Bloom Breakdown */}
      <div className="mt-6 space-y-3.5">
        <h3 className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--ink-muted)]">
          Mastery by Bloom&apos;s Taxonomy
        </h3>
        {bloomStats.map((stat) => (
          <div key={stat.level} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--ink-primary)]">
                {stat.level}
              </span>
              <span className="font-mono-tabular text-[var(--ink-secondary)]">
                {stat.right}/{stat.total} ({stat.pct}%)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-inset)]">
              <div
                className="h-full rounded-full bg-[var(--accent-forest)] transition-all duration-500"
                style={{ width: `${stat.pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Export Controls */}
      <div className="mt-7 border-t border-[var(--border-hairline)] pt-5">
        <p className="mb-3 text-xs font-semibold text-[var(--ink-secondary)]">
          Download quiz &amp; verified answer key
        </p>
        <QuizExportBar result={result} />
      </div>
    </section>
  );
}
