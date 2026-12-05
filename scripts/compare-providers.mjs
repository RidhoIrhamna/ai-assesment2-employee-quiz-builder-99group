import { spawn } from "node:child_process";
import fs from "node:fs";

// Load .env.local without logging secrets
if (fs.existsSync(".env.local")) {
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].trim();
    }
  }
}

const GEMINI_BASELINE = {
  provider: "gemini (Free Tier baseline measured 2026-12-05)",
  guardrailRejected: true,
  totalDurationSec: 192.9,
  totalTokens: 12317,
  criticScore: 95,
  patches: 0,
  step1: "gemini-3.8-flash (50.3s)",
  step2: "gemini-3.8-flash fallback (76.3s)",
  step3: "gemini-4-hydrogen (24.2s)",
  step4: "gemini-3.8-flash (42.1s)",
};

function parseSse(txt) {
  return txt
    .split("\n\n")
    .map((frame) =>
      frame
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("\n")
    )
    .filter(Boolean)
    .map((s) => {
      try {
        return JSON.parse(s);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

async function runProviderBenchmark(provider) {
  const rA = await fetch("http://127.0.0.1:3199/api/quiz/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "live",
      provider,
      topic: "How to bake a chocolate cake",
      role: "agent_sales",
      region: "ID",
      difficulty: "Foundational",
      questionCount: 5,
    }),
  });
  const evA = parseSse(await rA.text());
  const guardrailRejected = evA.some((e) => e.type === "guardrail:rejected");

  const rB = await fetch("http://127.0.0.1:3199/api/quiz/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "live",
      provider,
      topic: "KPR & Refinancing Rules in Indonesia",
      role: "agent_sales",
      region: "ID",
      difficulty: "Intermediate",
      questionCount: 5,
    }),
  });
  const evB = parseSse(await rB.text());
  const ready = evB.find((e) => e.type === "quiz:ready");
  const err = evB.find((e) => e.type === "pipeline:error");

  return {
    provider,
    guardrailRejected,
    error: err || null,
    summary: ready
      ? {
          title: ready.result.quiz.quizTitle,
          questionCount: ready.result.quiz.questions.length,
          sourcesCount: ready.result.grounding.sources.length,
          sources: ready.result.grounding.sources.map((s) => `${s.id}:${s.domain}`),
          citedInQ1: ready.result.quiz.questions[0]?.citedSourceIds ?? [],
          totalDurationSec: Number(
            (ready.result.totalDurationMs / 1000).toFixed(1)
          ),
          totalTokens: ready.result.totalUsage.totalTokens,
          criticScore: ready.result.finalCritic.overallScore,
          patches: ready.result.patches.length,
          steps: ready.result.steps.map((s) => ({
            step: s.step,
            model: s.model,
            fallbackUsed: s.fallbackUsed,
            sec: Number((s.durationMs / 1000).toFixed(1)),
            tokens: s.usage.totalTokens,
          })),
        }
      : null,
  };
}

async function main() {
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  if (!hasOpenRouter) {
    console.log(
      "OPENROUTER_API_KEY is empty in .env.local. Add a free key from https://openrouter.ai/keys and re-run: node scripts/compare-providers.mjs"
    );
    process.exit(0);
  }

  const srv = spawn(
    "node",
    ["./node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3199"],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  try {
    let readyUp = false;
    for (let i = 0; i < 30; i++) {
      try {
        const h = await fetch("http://127.0.0.1:3199/");
        if (h.ok) {
          readyUp = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }

    if (!readyUp) {
      throw new Error("Local Next.js server failed to start (run next build first).");
    }

    const openrouterRes = await runProviderBenchmark("openrouter");
    console.log(
      JSON.stringify(
        {
          geminiBaseline: GEMINI_BASELINE,
          openrouterLive: openrouterRes,
        },
        null,
        2
      )
    );
  } finally {
    srv.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
