"use client";

import { ArrowRight, Play, ShieldAlert, Square } from "lucide-react";
import {
  DIFFICULTY_OPTIONS,
  PRESET_TOPICS,
  REGION_OPTIONS,
  ROLE_OPTIONS,
  type DifficultyLevel,
  type EmployeeRole,
  type TargetRegion,
} from "@/lib/domain";

export interface SampleSummaryItem {
  id: string;
  title: string;
  subtitle: string;
  highlightBadge: string;
  overallScore: number;
  questionCount: number;
  patchCount: number;
}

interface QuizConfigFormProps {
  mode: "demo" | "live";
  onModeChange: (mode: "demo" | "live") => void;
  samples: SampleSummaryItem[];
  selectedSampleId: string;
  onSelectSampleId: (id: string) => void;
  topic: string;
  onTopicChange: (value: string) => void;
  role: EmployeeRole;
  onRoleChange: (value: EmployeeRole) => void;
  region: TargetRegion;
  onRegionChange: (value: TargetRegion) => void;
  difficulty: DifficultyLevel;
  onDifficultyChange: (value: DifficultyLevel) => void;
  questionCount: number;
  onQuestionCountChange: (value: number) => void;
  isGenerating: boolean;
  onGenerate: () => void;
  onCancel: () => void;
}

export function QuizConfigForm({
  mode,
  onModeChange,
  samples,
  selectedSampleId,
  onSelectSampleId,
  topic,
  onTopicChange,
  role,
  onRoleChange,
  region,
  onRegionChange,
  difficulty,
  onDifficultyChange,
  questionCount,
  onQuestionCountChange,
  isGenerating,
  onGenerate,
  onCancel,
}: QuizConfigFormProps) {
  return (
    <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_1px_2px_rgba(28,36,32,0.04)] sm:p-7">
      <div className="mb-5 flex flex-col gap-3.5 border-b border-[var(--border-hairline)] pb-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl text-[var(--ink-primary)]">
            Build a quiz
          </h2>
          <span className="font-mono-tabular text-[11px] font-medium text-[var(--ink-muted)]">
            {mode === "demo" ? "Instant replay" : "Live AI"}
          </span>
        </div>

        {/* Mode Segmented Control */}
        <div
          className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-inset)] p-1"
          role="group"
          aria-label="Execution mode"
        >
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onModeChange("demo")}
            className={`rounded-lg px-3 py-2 text-center text-xs font-semibold transition ${
              mode === "demo"
                ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            }`}
          >
            Curated Samples
          </button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onModeChange("live")}
            className={`rounded-lg px-3 py-2 text-center text-xs font-semibold transition ${
              mode === "live"
                ? "bg-[var(--accent-forest)] text-[#FFFDF9] shadow-xs"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            }`}
          >
            Live AI Model
          </button>
        </div>
      </div>

      {mode === "demo" ? (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
            Replay verified 99 Group runs with the full trace, grounded URLs,
            and Critic audit scores—no API key or quota needed.
          </p>

          <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {samples.map((sample) => {
              const active = sample.id === selectedSampleId;
              return (
                <button
                  key={sample.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onSelectSampleId(sample.id)}
                  className={`relative flex w-full flex-col items-start gap-1 px-4 py-3.5 text-left transition first:rounded-t-xl last:rounded-b-xl ${
                    active
                      ? "bg-[var(--accent-sage)]/45"
                      : "hover:bg-[var(--bg-inset)]/55"
                  }`}
                >
                  {active && (
                    <span
                      className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-[var(--accent-forest)]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="flex w-full items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--ink-primary)]">
                      {sample.title}
                    </span>
                    <span className="font-mono-tabular shrink-0 text-[11px] font-semibold text-[var(--accent-forest)]">
                      {sample.overallScore}/100
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                    {sample.subtitle}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono-tabular text-[var(--ink-muted)]">
                      {sample.questionCount} questions
                    </span>
                    {sample.patchCount > 0 && (
                      <>
                        <span className="text-[var(--border-strong)]">·</span>
                        <span className="font-medium text-[var(--accent-clay)]">
                          {sample.highlightBadge}
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Topic */}
          <div>
            <label
              htmlFor="quiz-topic"
              className="mb-1.5 block text-xs font-semibold text-[var(--ink-secondary)]"
            >
              Topic or policy focus
            </label>
            <input
              id="quiz-topic"
              type="text"
              maxLength={200}
              disabled={isGenerating}
              value={topic}
              onChange={(e) => onTopicChange(e.target.value)}
              placeholder='e.g., "KPR & Refinancing Rules in Indonesia"'
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-forest)] focus:bg-[var(--bg-surface)] focus:outline-none"
            />
            <div className="mt-2.5 flex flex-wrap gap-2">
              {PRESET_TOPICS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    onTopicChange(preset.topic);
                    onRoleChange(preset.role);
                    onRegionChange(preset.region);
                    onDifficultyChange(preset.difficulty);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    preset.isGuardrailTest
                      ? "border-[var(--accent-clay)]/35 bg-[var(--accent-clay-soft)] text-[var(--accent-clay)] hover:border-[var(--accent-clay)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {preset.isGuardrailTest && (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Full-width Role & Market Dropdowns (no cramped truncation) */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="quiz-role"
                className="mb-1.5 block text-xs font-semibold text-[var(--ink-secondary)]"
              >
                Employee role
              </label>
              <select
                id="quiz-role"
                disabled={isGenerating}
                value={role}
                onChange={(e) => onRoleChange(e.target.value as EmployeeRole)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 px-3.5 py-2.5 text-sm text-[var(--ink-primary)] focus:border-[var(--accent-forest)] focus:bg-[var(--bg-surface)] focus:outline-none"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="quiz-region"
                className="mb-1.5 block text-xs font-semibold text-[var(--ink-secondary)]"
              >
                Market context
              </label>
              <select
                id="quiz-region"
                disabled={isGenerating}
                value={region}
                onChange={(e) => onRegionChange(e.target.value as TargetRegion)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 px-3.5 py-2.5 text-sm text-[var(--ink-primary)] focus:border-[var(--accent-forest)] focus:bg-[var(--bg-surface)] focus:outline-none"
              >
                {REGION_OPTIONS.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {reg.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Full-width Difficulty Selector */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-[var(--ink-secondary)]">
              Difficulty
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-inset)] p-1">
              {DIFFICULTY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onDifficultyChange(opt.id)}
                  className={`rounded-lg px-2 py-2 text-center text-xs font-semibold whitespace-nowrap transition ${
                    difficulty === opt.id
                      ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Full-width Question Count Slider with Exact Integer Ticks */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="quiz-count"
                className="text-xs font-semibold text-[var(--ink-secondary)]"
              >
                Question length
              </label>
              <span className="font-mono-tabular rounded-md bg-[var(--bg-inset)] px-2 py-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                {questionCount} MCQs
              </span>
            </div>
            <input
              id="quiz-count"
              type="range"
              min={5}
              max={10}
              step={1}
              disabled={isGenerating}
              value={questionCount}
              onChange={(e) => onQuestionCountChange(Number(e.target.value))}
              className="w-full accent-[var(--accent-forest)]"
            />
            <div className="font-mono-tabular mt-1 flex justify-between px-0.5 text-[11px] text-[var(--ink-muted)]">
              <span>5</span>
              <span>6</span>
              <span>7</span>
              <span>8</span>
              <span>9</span>
              <span>10</span>
            </div>
          </div>
        </div>
      )}

      {/* Primary Action */}
      <div className="mt-6">
        {isGenerating ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--status-rose)] px-4 py-3 text-sm font-semibold text-[#FFFDF9] transition hover:opacity-90"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Stop generation
          </button>
        ) : (
          <button
            type="button"
            onClick={onGenerate}
            disabled={mode === "live" && topic.trim().length < 5}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-forest)] px-4 py-3 text-sm font-semibold text-[#FFFDF9] transition hover:bg-[var(--accent-forest-hover)] disabled:cursor-not-allowed disabled:bg-[var(--border-strong)]"
          >
            {mode === "demo" ? (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                Replay sample &amp; start quiz
              </>
            ) : (
              <>
                Generate grounded quiz
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
