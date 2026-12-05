"use client";

import { useState } from "react";
import { Check, Download, Printer } from "lucide-react";
import {
  buildExportSlug,
  exportQuizToCsv,
  exportQuizToJson,
  exportQuizToMarkdown,
  exportQuizToPrintableHtml,
} from "@/lib/export";
import type { PipelineResult } from "@/schemas/quiz";

interface QuizExportBarProps {
  result: PipelineResult;
  compact?: boolean;
}

type ExportFormat = "md" | "csv" | "json" | "html" | "print";

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function QuizExportBar({ result, compact = false }: QuizExportBarProps) {
  const [recentFormat, setRecentFormat] = useState<ExportFormat | null>(null);
  const slug = buildExportSlug(result);

  const markExported = (fmt: ExportFormat) => {
    setRecentFormat(fmt);
    setTimeout(() => {
      setRecentFormat((current) => (current === fmt ? null : current));
    }, 1800);
  };

  const handlePrintPdf = () => {
    const html = exportQuizToPrintableHtml(result);
    const popup = window.open("", "_blank", "noopener,noreferrer");
    if (popup) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      popup.focus();
      setTimeout(() => popup.print(), 250);
      markExported("print");
      return;
    }
    // Fallback to downloading printable HTML if popup blocker is active
    downloadBlob(html, `${slug}.html`, "text/html;charset=utf-8");
    markExported("html");
  };

  const btnPadding = compact ? "px-2.5 py-1.5 text-[11px]" : "px-3.5 py-2 text-xs";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => {
          downloadBlob(
            exportQuizToMarkdown(result),
            `${slug}.md`,
            "text/markdown;charset=utf-8"
          );
          markExported("md");
        }}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--accent-forest)] hover:text-[var(--accent-forest)] ${btnPadding}`}
      >
        {recentFormat === "md" ? (
          <Check className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
        ) : (
          <Download className="h-3.5 w-3.5" />
        )}
        <span>{recentFormat === "md" ? "Saved .md" : "Markdown (.md)"}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          downloadBlob(
            exportQuizToCsv(result),
            `${slug}.csv`,
            "text/csv;charset=utf-8"
          );
          markExported("csv");
        }}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--accent-forest)] hover:text-[var(--accent-forest)] ${btnPadding}`}
      >
        {recentFormat === "csv" ? (
          <Check className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
        ) : (
          <Download className="h-3.5 w-3.5" />
        )}
        <span>{recentFormat === "csv" ? "Saved .csv" : "CSV (.csv)"}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          downloadBlob(
            exportQuizToJson(result),
            `${slug}.json`,
            "application/json;charset=utf-8"
          );
          markExported("json");
        }}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--accent-forest)] hover:text-[var(--accent-forest)] ${btnPadding}`}
      >
        {recentFormat === "json" ? (
          <Check className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
        ) : (
          <Download className="h-3.5 w-3.5" />
        )}
        <span>{recentFormat === "json" ? "Saved .json" : "JSON (.json)"}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          downloadBlob(
            exportQuizToPrintableHtml(result),
            `${slug}.html`,
            "text/html;charset=utf-8"
          );
          markExported("html");
        }}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--accent-forest)] hover:text-[var(--accent-forest)] ${btnPadding}`}
      >
        {recentFormat === "html" ? (
          <Check className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
        ) : (
          <Download className="h-3.5 w-3.5" />
        )}
        <span>{recentFormat === "html" ? "Saved .html" : "HTML Sheet"}</span>
      </button>

      <button
        type="button"
        onClick={handlePrintPdf}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)] font-semibold text-[var(--ink-primary)] transition hover:border-[var(--accent-forest)] hover:text-[var(--accent-forest)] ${btnPadding}`}
      >
        {recentFormat === "print" ? (
          <Check className="h-3.5 w-3.5 text-[var(--accent-forest)]" />
        ) : (
          <Printer className="h-3.5 w-3.5" />
        )}
        <span>Print / PDF</span>
      </button>
    </div>
  );
}
