"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  X,
} from "lucide-react";
import { QuizExportBar } from "@/components/QuizExportBar";
import type { OptionId, PipelineResult } from "@/schemas/quiz";

interface QuizRunnerProps {
  result: PipelineResult;
  answers: Record<string, OptionId>;
  onSelectAnswer: (questionId: string, optionId: OptionId) => void;
  onFinishQuiz: () => void;
}

export function QuizRunner({
  result,
  answers,
  onSelectAnswer,
  onFinishQuiz,
}: QuizRunnerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const questions = result.quiz.questions;
  const current = questions[activeIndex];

  if (!current) return null;

  const selectedOption = answers[current.id];
  const isAnswered = selectedOption !== undefined;
  const isCorrect = selectedOption === current.correctOptionId;

  const auditMap = new Map(
    result.finalCritic.audits.map((a) => [a.questionId, a])
  );
  const sourceMap = new Map(result.grounding.sources.map((s) => [s.id, s]));
  const currentAudit = auditMap.get(current.id);
  const answeredCount = Object.keys(answers).length;
  const allAnswered = answeredCount === questions.length;
  const progressPct = Math.round(((activeIndex + 1) / questions.length) * 100);

  return (
    <section className="mx-auto max-w-3xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_1px_3px_rgba(28,36,32,0.05)] sm:p-9">
      {/* Editorial Quiz Header */}
      <div className="mb-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-forest)]">
            Interactive Assessment
          </p>
          <span className="font-mono-tabular text-xs text-[var(--ink-muted)]">
            {answeredCount}/{questions.length} answered
          </span>
        </div>

        <h2 className="font-display mt-1 text-2xl leading-tight text-[var(--ink-primary)] sm:text-3xl">
          {result.quiz.quizTitle}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {result.quiz.summary}
        </p>

        {/* Immediate Quiz Download Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 px-3.5 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--ink-muted)]">
            Download quiz
          </span>
          <QuizExportBar result={result} compact />
        </div>

        {/* Quiet Progress Line */}
        <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-inset)]">
          <div
            className="h-full rounded-full bg-[var(--accent-forest)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Minimal Question Navigator */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {questions.map((q, idx) => {
            const ans = answers[q.id];
            const isCurrent = idx === activeIndex;
            let stateClass =
              "border-[var(--border-hairline)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]";
            if (ans !== undefined) {
              stateClass =
                ans === q.correctOptionId
                  ? "border-[var(--accent-forest)]/40 bg-[var(--accent-sage)] text-[var(--accent-forest)]"
                  : "border-[var(--status-rose)]/40 bg-[var(--status-rose-soft)] text-[var(--status-rose)]";
            }
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`font-mono-tabular rounded-md border px-2.5 py-1 text-xs font-semibold transition ${stateClass} ${
                  isCurrent
                    ? "ring-2 ring-[var(--ink-primary)] ring-offset-1 ring-offset-[var(--bg-surface)]"
                    : ""
                }`}
              >
                {q.id}
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle Metadata Row */}
      <div className="mb-4 flex flex-wrap items-center gap-3 border-t border-[var(--border-hairline)] pt-5 text-xs">
        <span className="font-mono-tabular font-semibold text-[var(--ink-muted)]">
          Question {activeIndex + 1} of {questions.length}
        </span>
        <span className="text-[var(--border-strong)]">·</span>
        <span className="font-semibold uppercase tracking-wider text-[var(--accent-forest)]">
          Bloom: {current.bloomLevel}
        </span>
        {currentAudit && (
          <>
            <span className="text-[var(--border-strong)]">·</span>
            <span className="font-mono-tabular text-[var(--ink-secondary)]">
              Critic score {currentAudit.totalScore}/100
            </span>
          </>
        )}
      </div>

      {/* Blockquote-Style 99 Group Scenario */}
      {current.scenarioContext && (
        <blockquote className="mb-5 rounded-r-xl border-l-2 border-[var(--accent-forest)] bg-[var(--bg-inset)]/70 px-4 py-3.5 text-sm leading-relaxed text-[var(--ink-secondary)]">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--accent-forest)]">
            99 Group Workplace Scenario
          </span>
          {current.scenarioContext}
        </blockquote>
      )}

      {/* Question Stem */}
      <h3 className="font-display mb-5 text-2xl leading-[1.28] text-[var(--ink-primary)] sm:text-[26px]">
        {current.questionText}
      </h3>

      {/* Tactile Option Rows */}
      <div className="space-y-2.5">
        {current.options.map((option) => {
          const isChosen = selectedOption === option.id;
          const isRightOption = current.correctOptionId === option.id;

          let rowStyle =
            "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--accent-forest)] hover:bg-[var(--bg-paper)]";
          let badgeStyle =
            "border-[var(--border-hairline)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]";

          if (isAnswered) {
            if (isRightOption) {
              rowStyle =
                "border-[var(--accent-forest)] bg-[var(--accent-sage)]/60 text-[var(--ink-primary)]";
              badgeStyle =
                "border-[var(--accent-forest)] bg-[var(--accent-forest)] text-[#FFFDF9]";
            } else if (isChosen && !isRightOption) {
              rowStyle =
                "border-[var(--status-rose)]/50 bg-[var(--status-rose-soft)] text-[var(--ink-primary)]";
              badgeStyle =
                "border-[var(--status-rose)] bg-[var(--status-rose)] text-[#FFFDF9]";
            } else {
              rowStyle =
                "border-[var(--border-hairline)] bg-[var(--bg-paper)]/60 text-[var(--ink-muted)]";
            }
          }

          return (
            <button
              key={option.id}
              type="button"
              disabled={isAnswered}
              onClick={() => onSelectAnswer(current.id, option.id)}
              className={`flex w-full items-start gap-3.5 rounded-xl border px-4 py-3.5 text-left text-sm transition ${rowStyle}`}
            >
              <span
                className={`font-mono-tabular mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold ${badgeStyle}`}
              >
                {option.id}
              </span>
              <span className="flex-1 leading-relaxed">{option.text}</span>
              {isAnswered && isRightOption && (
                <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--accent-forest)]" />
              )}
              {isAnswered && isChosen && !isRightOption && (
                <X className="mt-1 h-4 w-4 shrink-0 text-[var(--status-rose)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Instant Source-Cited Explanation */}
      {isAnswered && (
        <div className="mt-6 space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] p-5">
          <div className="flex items-center gap-2 text-xs font-bold">
            {isCorrect ? (
              <span className="text-[var(--accent-forest)]">
                Correct — Option {current.correctOptionId}
              </span>
            ) : (
              <span className="text-[var(--status-rose)]">
                Not quite — Best answer is Option {current.correctOptionId}
              </span>
            )}
          </div>

          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
            {current.explanation}
          </p>

          <div className="border-t border-[var(--border-hairline)] pt-3 text-xs leading-relaxed text-[var(--ink-secondary)]">
            <strong className="font-semibold text-[var(--ink-primary)]">
              Why this matters at 99 Group:
            </strong>{" "}
            {current.workplaceRelevance}
          </div>

          {current.citedSourceIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="font-semibold text-[var(--ink-muted)]">
                Sources:
              </span>
              {current.citedSourceIds.map((id) => {
                const src = sourceMap.get(id);
                if (!src) return null;
                return (
                  <a
                    key={id}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[var(--accent-forest)] underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--accent-forest)]"
                  >
                    <span className="font-mono-tabular">[{id}]</span>
                    <span>{src.domain}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Footer Navigation */}
      <div className="mt-7 flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-5">
        <button
          type="button"
          disabled={activeIndex === 0}
          onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-35"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Previous
        </button>

        {activeIndex < questions.length - 1 ? (
          <button
            type="button"
            onClick={() =>
              setActiveIndex((i) => Math.min(questions.length - 1, i + 1))
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-[#FFFDF9] transition hover:opacity-90"
          >
            Next question
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!allAnswered}
            onClick={onFinishQuiz}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-forest)] px-5 py-2 text-xs font-semibold text-[#FFFDF9] transition hover:bg-[var(--accent-forest-hover)] disabled:cursor-not-allowed disabled:bg-[var(--border-strong)]"
          >
            {allAnswered
              ? "View mastery breakdown"
              : `Answer ${questions.length - answeredCount} remaining`}
          </button>
        )}
      </div>
    </section>
  );
}
