"use client";

import { useRef, useState } from "react";
import { FileText } from "lucide-react";
import {
  OrchestratorTracePanel,
  type ActiveStepState,
  type GuardrailRejectionState,
  type PipelineErrorState,
} from "@/components/OrchestratorTracePanel";
import { PromptInspectorModal } from "@/components/PromptInspectorModal";
import {
  QuizConfigForm,
  type SampleSummaryItem,
} from "@/components/QuizConfigForm";
import { QuizResultsPanel } from "@/components/QuizResultsPanel";
import { QuizRunner } from "@/components/QuizRunner";
import type {
  DifficultyLevel,
  EmployeeRole,
  TargetRegion,
} from "@/lib/domain";
import type {
  CriticReport,
  GroundingBundle,
  OptionId,
  PatchRecord,
  PipelineEvent,
  PipelineResult,
  PlannerOutput,
  StepTrace,
  TokenUsage,
} from "@/schemas/quiz";

interface QuizBuilderClientProps {
  samples: SampleSummaryItem[];
}

export function QuizBuilderClient({ samples }: QuizBuilderClientProps) {
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [selectedSampleId, setSelectedSampleId] = useState<string>(
    samples[0]?.id ?? "kpr-refinancing-id"
  );
  const [topic, setTopic] = useState<string>(
    "Top skills of a property agent in 2025"
  );
  const [role, setRole] = useState<EmployeeRole>("agent_sales");
  const [region, setRegion] = useState<TargetRegion>("ID_SG");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("Intermediate");
  const [questionCount, setQuestionCount] = useState<number>(6);

  const [isGenerating, setIsGenerating] = useState(false);
  const [activeStep, setActiveStep] = useState<ActiveStepState | null>(null);
  const [completedSteps, setCompletedSteps] = useState<StepTrace[]>([]);
  const [plannerOutput, setPlannerOutput] = useState<PlannerOutput | null>(
    null
  );
  const [grounding, setGrounding] = useState<GroundingBundle | null>(null);
  const [initialCritic, setInitialCritic] = useState<CriticReport | null>(null);
  const [finalCritic, setFinalCritic] = useState<CriticReport | null>(null);
  const [patches, setPatches] = useState<PatchRecord[]>([]);
  const [totalUsage, setTotalUsage] = useState<TokenUsage | null>(null);
  const [totalDurationMs, setTotalDurationMs] = useState<number | null>(null);
  const [guardrailRejection, setGuardrailRejection] =
    useState<GuardrailRejectionState | null>(null);
  const [criticSkippedReason, setCriticSkippedReason] = useState<string | null>(
    null
  );
  const [errorState, setErrorState] = useState<PipelineErrorState | null>(null);

  const [result, setResult] = useState<PipelineResult | null>(null);
  const [answers, setAnswers] = useState<Record<string, OptionId>>({});
  const [showResults, setShowResults] = useState(false);
  const [promptModalOpen, setPromptModalOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const resetRunState = () => {
    setActiveStep(null);
    setCompletedSteps([]);
    setPlannerOutput(null);
    setGrounding(null);
    setInitialCritic(null);
    setFinalCritic(null);
    setPatches([]);
    setTotalUsage(null);
    setTotalDurationMs(null);
    setGuardrailRejection(null);
    setCriticSkippedReason(null);
    setErrorState(null);
    setResult(null);
    setAnswers({});
    setShowResults(false);
  };

  const handleEvent = (ev: PipelineEvent) => {
    switch (ev.type) {
      case "step:start":
        setActiveStep({
          step: ev.step,
          label: ev.label,
          model: ev.model,
          tier: ev.tier,
        });
        break;
      case "step:complete":
        setActiveStep(null);
        setCompletedSteps((prev) => [...prev, ev.trace]);
        if (ev.planner) {
          setPlannerOutput(ev.planner);
        }
        break;
      case "grounding:sources":
        setGrounding(ev.grounding);
        break;
      case "critic:review":
        if (ev.phase === "initial") {
          setInitialCritic(ev.report);
        } else {
          setFinalCritic(ev.report);
        }
        break;
      case "critic:skipped":
        setActiveStep(null);
        setCriticSkippedReason(ev.reason);
        break;
      case "patch:applied":
        setPatches(ev.patches);
        break;
      case "guardrail:rejected":
        setActiveStep(null);
        setGuardrailRejection({
          reason: ev.reason,
          suggestedTopics: ev.suggestedTopics,
        });
        break;
      case "quiz:ready":
        setActiveStep(null);
        setResult(ev.result);
        setTotalUsage(ev.result.totalUsage);
        setTotalDurationMs(ev.result.totalDurationMs);
        break;
      case "pipeline:error":
        setActiveStep(null);
        setErrorState({
          code: ev.code,
          message: ev.message,
          suggestDemoMode: ev.suggestDemoMode,
        });
        break;
    }
  };

  const startPipeline = async (overrideMode?: "demo" | "live") => {
    const runMode = overrideMode ?? mode;
    resetRunState();
    setIsGenerating(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/quiz/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          mode: runMode,
          sampleId: selectedSampleId,
          topic,
          role,
          region,
          difficulty,
          questionCount,
        }),
      });

      if (!response.ok || !response.body) {
        const errPayload = await response.json().catch(() => ({}));
        setErrorState({
          code: "UNKNOWN_ERROR",
          message:
            errPayload.error ||
            `Server returned HTTP ${response.status}. Try Demo Mode instead.`,
          suggestDemoMode: true,
        });
        setIsGenerating(false);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const dataLines = frame
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim());

          if (dataLines.length === 0) continue;
          const jsonText = dataLines.join("\n");
          try {
            const parsed = JSON.parse(jsonText) as PipelineEvent;
            handleEvent(parsed);
          } catch {
            // Ignore malformed SSE frame
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorState({
          code: "UNKNOWN_ERROR",
          message:
            err instanceof Error
              ? err.message
              : "Network stream interrupted. Switch to Demo Mode or retry.",
          suggestDemoMode: true,
        });
      }
    } finally {
      setIsGenerating(false);
      setActiveStep(null);
      abortRef.current = null;
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-paper)] text-[var(--ink-primary)]">
      {/* Editorial Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-paper)]/92 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-baseline gap-3">
            <span className="font-display text-2xl font-normal tracking-tight text-[var(--ink-primary)]">
              99 Group
            </span>
            <span className="hidden text-xs font-medium text-[var(--ink-muted)] sm:inline">
              Employee Quiz Studio · Rumah123 · 99.co · SRX
            </span>
          </div>

          <button
            type="button"
            onClick={() => setPromptModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
          >
            <FileText className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
            Prompt Registry
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        {/* Quiet Editorial Masthead */}
        <div className="mb-8 max-w-2xl">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent-forest)]">
            Indonesia & Singapore PropTech L&amp;D
          </p>
          <h1 className="font-display text-3xl leading-[1.12] text-[var(--ink-primary)] sm:text-[42px]">
            Turn any property topic into a grounded, role-ready team quiz.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--ink-secondary)]">
            Every quiz passes through a domain guardrail, live Google Search
            grounding, Bloom&apos;s Taxonomy synthesis, and an automated Critic
            quality gate before reaching your team.
          </p>
        </div>

        {/* Asymmetric 5 / 7 Studio Workspace */}
        <div className="grid items-start gap-7 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <QuizConfigForm
              mode={mode}
              onModeChange={(nextMode) => {
                setMode(nextMode);
                setErrorState(null);
                setGuardrailRejection(null);
              }}
              samples={samples}
              selectedSampleId={selectedSampleId}
              onSelectSampleId={setSelectedSampleId}
              topic={topic}
              onTopicChange={setTopic}
              role={role}
              onRoleChange={setRole}
              region={region}
              onRegionChange={setRegion}
              difficulty={difficulty}
              onDifficultyChange={setDifficulty}
              questionCount={questionCount}
              onQuestionCountChange={setQuestionCount}
              isGenerating={isGenerating}
              onGenerate={() => startPipeline()}
              onCancel={() => {
                abortRef.current?.abort();
                setIsGenerating(false);
                setActiveStep(null);
              }}
            />
          </div>

          <div className="lg:col-span-7">
            <OrchestratorTracePanel
              isRunning={isGenerating}
              activeStep={activeStep}
              completedSteps={completedSteps}
              plannerOutput={plannerOutput}
              grounding={grounding}
              initialCritic={initialCritic}
              finalCritic={finalCritic}
              patches={patches}
              totalUsage={totalUsage}
              totalDurationMs={totalDurationMs}
              guardrailRejection={guardrailRejection}
              criticSkippedReason={criticSkippedReason}
              errorState={errorState}
              onSelectSuggestedTopic={(suggested) => {
                setMode("live");
                setTopic(suggested);
                setGuardrailRejection(null);
              }}
              onSwitchToDemoMode={() => {
                setMode("demo");
                startPipeline("demo");
              }}
            />
          </div>
        </div>

        {/* Centered Editorial Reading Sheet for Quiz / Results */}
        {result && (
          <div className="mt-12 border-t border-[var(--border-hairline)] pt-10">
            {showResults ? (
              <QuizResultsPanel
                result={result}
                answers={answers}
                onRetake={() => {
                  setAnswers({});
                  setShowResults(false);
                }}
              />
            ) : (
              <QuizRunner
                result={result}
                answers={answers}
                onSelectAnswer={(qId, optId) =>
                  setAnswers((prev) => ({ ...prev, [qId]: optId }))
                }
                onFinishQuiz={() => setShowResults(true)}
              />
            )}
          </div>
        )}
      </main>

      <PromptInspectorModal
        open={promptModalOpen}
        onClose={() => setPromptModalOpen(false)}
      />
    </div>
  );
}
