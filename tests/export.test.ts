import { describe, expect, it } from "vitest";
import {
  buildExportSlug,
  exportQuizToCsv,
  exportQuizToJson,
  exportQuizToMarkdown,
  exportQuizToPrintableHtml,
} from "@/lib/export";
import { getSampleById } from "@/lib/samples";

describe("Quiz Export Utilities", () => {
  const sample = getSampleById("kpr-refinancing-id").result;

  it("exports valid Markdown with title, questions, explanations, and grounded URLs", () => {
    const md = exportQuizToMarkdown(sample);
    expect(md).toContain(sample.quiz.quizTitle);
    expect(md).toContain("### Q1.");
    expect(md).toContain("https://sikapiuangmu.ojk.go.id/");
  });

  it("exports parseable JSON matching the original runId and question count", () => {
    const json = exportQuizToJson(sample);
    const parsed = JSON.parse(json);
    expect(parsed.runId).toBe(sample.runId);
    expect(parsed.quiz.questions).toHaveLength(6);
  });

  it("exports RFC-4180 CSV with header + 6 data rows", () => {
    const csv = exportQuizToCsv(sample);
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain("id,bloom_level,scenario,question");
  });

  it("exports self-contained printable HTML quiz & answer key", () => {
    const slug = buildExportSlug(sample);
    expect(slug).toMatch(/^[a-z0-9-]+$/);

    const html = exportQuizToPrintableHtml(sample);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Indonesia KPR &amp; Takeover Refinancing Mastery");
    expect(html).toContain("Answer Key &amp; Source-Cited Explanations");
    expect(html).toContain("https://sikapiuangmu.ojk.go.id/");
  });
});
