"use client";

import { useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { PROMPT_REGISTRY } from "@/prompts";

interface PromptInspectorModalProps {
  open: boolean;
  onClose: () => void;
}

export function PromptInspectorModal({
  open,
  onClose,
}: PromptInspectorModalProps) {
  const [selectedId, setSelectedId] = useState<string>(PROMPT_REGISTRY[0].id);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const active =
    PROMPT_REGISTRY.find((p) => p.id === selectedId) ?? PROMPT_REGISTRY[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(active.systemPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C2420]/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Prompt Registry Inspector"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-6 py-4">
          <div>
            <h2 className="font-display text-2xl text-[var(--ink-primary)]">
              Prompt Registry
            </h2>
            <p className="text-xs text-[var(--ink-secondary)]">
              Production system prompts loaded directly from{" "}
              <code className="font-mono-tabular text-[var(--ink-primary)]">
                src/prompts/*
              </code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[var(--ink-secondary)] transition hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Editorial Underline Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[var(--border-hairline)] bg-[var(--bg-paper)] px-6 pt-2">
          {PROMPT_REGISTRY.map((entry) => {
            const isSelected = entry.id === active.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSelectedId(entry.id)}
                className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                  isSelected
                    ? "border-[var(--accent-forest)] text-[var(--accent-forest)]"
                    : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                Step {entry.step} · {entry.title}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono-tabular flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
              <span className="rounded bg-[var(--bg-inset)] px-2 py-0.5 font-medium text-[var(--ink-primary)]">
                {active.filePath}
              </span>
              <span className="rounded bg-[var(--accent-sage)] px-2 py-0.5 font-medium text-[var(--accent-forest)]">
                {active.modelEnvVar} = {active.defaultModel}
              </span>
              <span>· {active.outputContract}</span>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-paper)] px-3 py-1 text-xs font-semibold text-[var(--ink-primary)] transition hover:border-[var(--border-strong)]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy prompt
                </>
              )}
            </button>
          </div>

          <p className="mb-3 text-xs text-[var(--ink-secondary)]">
            <strong className="text-[var(--ink-primary)]">Techniques:</strong>{" "}
            {active.techniques.join(" · ")}
          </p>

          <pre className="font-mono-tabular whitespace-pre-wrap rounded-xl border border-[var(--border-hairline)] bg-[#181E1B] p-4 text-xs leading-relaxed text-[#EDEAE2]">
            {active.systemPrompt}
          </pre>
        </div>
      </div>
    </div>
  );
}
