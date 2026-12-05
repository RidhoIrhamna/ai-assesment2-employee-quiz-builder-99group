import { getRegionMeta, getRoleMeta } from "@/lib/domain";
import type { PipelineResult } from "@/schemas/quiz";

export function exportQuizToMarkdown(result: PipelineResult): string {
  const roleMeta = getRoleMeta(result.request.role);
  const regionMeta = getRegionMeta(result.plan.detectedRegion);
  const scoreMap = new Map(
    result.finalCritic.audits.map((a) => [a.questionId, a.totalScore])
  );
  const sourceMap = new Map(result.grounding.sources.map((s) => [s.id, s]));

  const lines: string[] = [
    `# ${result.quiz.quizTitle}`,
    ``,
    `> ${result.quiz.summary}`,
    ``,
    `- **Role:** ${roleMeta.label}`,
    `- **Market Region:** ${regionMeta.label}`,
    `- **Difficulty:** ${result.request.difficulty}`,
    `- **Quality Gate Score:** ${result.finalCritic.overallScore}/100`,
    `- **Generated:** ${result.generatedAt} (${result.mode.toUpperCase()} mode)`,
    ``,
    `## Learning Objectives`,
    ...result.plan.learningObjectives.map((obj, idx) => `${idx + 1}. ${obj}`),
    ``,
    `---`,
    ``,
  ];

  for (const q of result.quiz.questions) {
    const score = scoreMap.get(q.id);
    lines.push(
      `### ${q.id}. [${q.bloomLevel}]${score !== undefined ? ` *(Critic: ${score}/100)*` : ""}`
    );
    if (q.scenarioContext) {
      lines.push(``, `**Scenario:** ${q.scenarioContext}`);
    }
    lines.push(``, `**${q.questionText}**`, ``);
    for (const opt of q.options) {
      lines.push(`- **${opt.id}.** ${opt.text}`);
    }
    lines.push(
      ``,
      `<details>`,
      `<summary>Answer & Explanation (${q.correctOptionId})</summary>`,
      ``,
      `- **Correct Answer:** ${q.correctOptionId}`,
      `- **Explanation:** ${q.explanation}`,
      `- **99 Group Workplace Relevance:** ${q.workplaceRelevance}`,
      `- **Sources:** ${
        q.citedSourceIds.length > 0
          ? q.citedSourceIds
              .map((id) => {
                const src = sourceMap.get(id);
                return src ? `[${id}: ${src.title}](${src.url})` : id;
              })
              .join(", ")
          : "Domain Fundamentals (No external URL cited)"
      }`,
      ``,
      `</details>`,
      ``
    );
  }

  if (result.grounding.sources.length > 0) {
    lines.push(`---`, ``, `## Grounded Sources`);
    for (const src of result.grounding.sources) {
      lines.push(`- **[${src.id}]** [${src.title}](${src.url}) (${src.domain})`);
    }
  }

  return lines.join("\n");
}

export function exportQuizToJson(result: PipelineResult): string {
  return JSON.stringify(result, null, 2);
}

function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r?\n/g, " ").trim();
  if (
    normalized.includes(",") ||
    normalized.includes('"') ||
    normalized.includes("\n")
  ) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function exportQuizToCsv(result: PipelineResult): string {
  const scoreMap = new Map(
    result.finalCritic.audits.map((a) => [a.questionId, a.totalScore])
  );

  const header = [
    "id",
    "bloom_level",
    "scenario",
    "question",
    "option_a",
    "option_b",
    "option_c",
    "option_d",
    "correct_option",
    "explanation",
    "workplace_relevance",
    "cited_sources",
    "critic_score",
  ].join(",");

  const rows = result.quiz.questions.map((q) => {
    const optMap = new Map(q.options.map((o) => [o.id, o.text]));
    const cells = [
      q.id,
      q.bloomLevel,
      q.scenarioContext ?? "",
      q.questionText,
      optMap.get("A") ?? "",
      optMap.get("B") ?? "",
      optMap.get("C") ?? "",
      optMap.get("D") ?? "",
      q.correctOptionId,
      q.explanation,
      q.workplaceRelevance,
      q.citedSourceIds.join("; "),
      String(scoreMap.get(q.id) ?? ""),
    ];
    return cells.map(escapeCsvCell).join(",");
  });

  return [header, ...rows].join("\n");
}

export function buildExportSlug(result: PipelineResult): string {
  return (
    result.plan.normalizedTopic
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "99group-quiz"
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Reject invalid URLs
  }
  return null;
}

export function exportQuizToPrintableHtml(result: PipelineResult): string {
  const roleMeta = getRoleMeta(result.request.role);
  const regionMeta = getRegionMeta(result.plan.detectedRegion);
  const scoreMap = new Map(
    result.finalCritic.audits.map((a) => [a.questionId, a.totalScore])
  );
  const sourceMap = new Map(result.grounding.sources.map((s) => [s.id, s]));

  const questionsHtml = result.quiz.questions
    .map((q, index) => {
      const score = scoreMap.get(q.id);
      const scenarioBlock = q.scenarioContext
        ? `<blockquote class="scenario"><span>99 Group Workplace Scenario</span>${escapeHtml(q.scenarioContext)}</blockquote>`
        : "";
      const optionsHtml = q.options
        .map(
          (opt) =>
            `<li><span class="opt-id">${escapeHtml(opt.id)}</span><span>${escapeHtml(opt.text)}</span></li>`
        )
        .join("");

      return `
        <article class="question">
          <div class="q-meta">
            <span>Question ${index + 1} (${escapeHtml(q.id)})</span>
            <span>Bloom: ${escapeHtml(q.bloomLevel)}</span>
            ${score !== undefined ? `<span>Critic: ${score}/100</span>` : ""}
          </div>
          ${scenarioBlock}
          <h3>${escapeHtml(q.questionText)}</h3>
          <ul class="options">${optionsHtml}</ul>
        </article>`;
    })
    .join("\n");

  const answerKeyHtml = result.quiz.questions
    .map((q) => {
      const refs =
        q.citedSourceIds.length > 0
          ? q.citedSourceIds
              .map((id) => {
                const src = sourceMap.get(id);
                if (!src) return escapeHtml(id);
                const safeUrl = sanitizeHttpUrl(src.url);
                return safeUrl
                  ? `<a href="${escapeHtml(safeUrl)}">[${escapeHtml(id)}] ${escapeHtml(src.domain)}</a>`
                  : `[${escapeHtml(id)}] ${escapeHtml(src.domain)}`;
              })
              .join(", ")
          : "Domain Fundamentals";

      return `
        <div class="answer-item">
          <p><strong>${escapeHtml(q.id)} — Answer: ${escapeHtml(q.correctOptionId)}</strong></p>
          <p>${escapeHtml(q.explanation)}</p>
          <p class="relevance"><strong>99 Group Relevance:</strong> ${escapeHtml(q.workplaceRelevance)}</p>
          <p class="refs"><strong>Sources:</strong> ${refs}</p>
        </div>`;
    })
    .join("\n");

  const sourcesHtml =
    result.grounding.sources.length > 0
      ? `
        <section class="sources">
          <h2>Grounded Sources</h2>
          <ul>
            ${result.grounding.sources
              .map((s) => {
                const safeUrl = sanitizeHttpUrl(s.url);
                return safeUrl
                  ? `<li><strong>[${escapeHtml(s.id)}]</strong> <a href="${escapeHtml(safeUrl)}">${escapeHtml(s.title)}</a> (${escapeHtml(s.domain)})</li>`
                  : `<li><strong>[${escapeHtml(s.id)}]</strong> ${escapeHtml(s.title)} (${escapeHtml(s.domain)})</li>`;
              })
              .join("")}
          </ul>
        </section>`
      : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(result.quiz.quizTitle)}</title>
  <style>
    body { font-family: Georgia, "Times New Roman", serif; color: #1C2420; background: #FFFDF9; max-width: 780px; margin: 40px auto; padding: 0 24px; line-height: 1.55; }
    header { border-bottom: 1px solid #E4DDD0; padding-bottom: 18px; margin-bottom: 24px; }
    .eyebrow { font-family: system-ui, sans-serif; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #1E5B45; font-weight: 700; }
    h1 { font-size: 30px; margin: 6px 0 8px; line-height: 1.15; }
    .meta { font-family: system-ui, sans-serif; font-size: 12px; color: #515B55; }
    .question { border-bottom: 1px solid #E4DDD0; padding: 18px 0; break-inside: avoid; }
    .q-meta { font-family: system-ui, sans-serif; font-size: 11px; color: #7A847E; display: flex; gap: 12px; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 8px; }
    .scenario { font-family: system-ui, sans-serif; font-size: 13px; background: #EFECE3; border-left: 3px solid #1E5B45; padding: 10px 14px; margin: 10px 0 12px; color: #1C2420; }
    .scenario span { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: #1E5B45; margin-bottom: 4px; }
    h3 { font-size: 19px; margin: 0 0 12px; }
    .options { list-style: none; padding: 0; margin: 0; font-family: system-ui, sans-serif; font-size: 14px; }
    .options li { display: flex; gap: 10px; padding: 6px 0; }
    .opt-id { font-weight: 700; color: #1E5B45; min-width: 20px; }
    .answer-key { margin-top: 32px; page-break-before: always; }
    .answer-key h2, .sources h2 { font-size: 22px; border-bottom: 1px solid #E4DDD0; padding-bottom: 8px; }
    .answer-item { font-family: system-ui, sans-serif; font-size: 13px; border-bottom: 1px solid #EFECE3; padding: 12px 0; break-inside: avoid; }
    .relevance { color: #1E5B45; }
    .refs, .sources ul { font-family: system-ui, sans-serif; font-size: 12px; color: #515B55; }
    a { color: #1E5B45; }
    @media print { body { margin: 16px auto; } }
  </style>
</head>
<body>
  <header>
    <div class="eyebrow">99 Group Employee Quiz Studio · ${escapeHtml(regionMeta.label)}</div>
    <h1>${escapeHtml(result.quiz.quizTitle)}</h1>
    <p>${escapeHtml(result.quiz.summary)}</p>
    <div class="meta">Role: ${escapeHtml(roleMeta.label)} · Difficulty: ${escapeHtml(result.request.difficulty)} · Quality Gate: ${result.finalCritic.overallScore}/100</div>
  </header>
  ${questionsHtml}
  <section class="answer-key">
    <h2>Answer Key &amp; Source-Cited Explanations</h2>
    ${answerKeyHtml}
  </section>
  ${sourcesHtml}
</body>
</html>`;
}
