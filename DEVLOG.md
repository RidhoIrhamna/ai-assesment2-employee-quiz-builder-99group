# Engineering Devlog — `ai-assesment2-employee-quiz-builder-99group`

Chronological log of real failures, architectural trade-offs, and hardening fixes implemented while building and verifying the **99 Group Employee Quiz Studio** (Section 2, Option C).

---

## 1. Initial Architecture & Dual-Provider Pivot
- **Problem:** Google AI Studio's Free-Tier `googleSearch` tool returned `429 RESOURCE_EXHAUSTED` (`0` search quota without billing), while running all 4 steps on `gemini-3.8-flash` + `gemini-4-hydrogen` took `192.9s` end-to-end—creating timeout risk on Netlify serverless functions.
- **Decision:** Introduced an abstract `LlmClient` interface (`src/lib/llm-factory.ts`) supporting both **OpenRouter `:free`** (`src/lib/openrouter.ts`) and **Google Gemini Developer API** (`src/lib/gemini.ts`).
- **Measured Trade-Off:** OpenRouter `:free` reduced 4-step live latency to **`28.6s–41.6s`** (4.6x–6.4x faster than Gemini Free Tier) at `$0`, while preserving `@google/genai` behind `LLM_PROVIDER=gemini`.

---

## 2. OpenRouter Reasoning-Token Starvation & Empty `audits: []`
- **Problem 1 (`PARSE_ERROR`):** During initial live OpenRouter tests, reasoning models (`nvidia/nemotron-3.5-super-vl:free`) spent all `max_tokens` inside hidden `message.reasoning` (`finish_reason: "length"`) and emitted `content: ""`.
  - **Fix:** Added `reasoning: { enabled: false }` in `callChatCompletion()` and injected the exact JSON schema contract directly into `strictSystemPrompt`.
- **Problem 2 (`criticScore: 0`):** `baidu/ernie-5.5-flash-preview:free` occasionally returned `audits: []`, which passed an unconstrained array schema and silently set `overallScore: 0`.
  - **Fix:** Split `CriticLlmReportSchema` (`audits.min(1)`) from `CriticReportSchema` and added an explicit per-ID array count directive in `buildCriticUserPrompt()`.

---

## 3. Free Live Web Grounding & Relevance Filtering
- **Problem:** Step 1 Planner queries often contained quoted phrases (`"top skills"`) or 8–9 tokens (`... 2025 2026 Rumah123 99.co CEA`), causing Google News RSS to return `0` items—and occasionally broad queries returned off-topic lifestyle/religious headlines.
- **Fix (`src/lib/web-search.ts`, `src/prompts/grounder.ts`):**
  - Built a zero-key 2-pass cascade (optional `TAVILY_API_KEY` -> localized `ID`/`SG` Google News RSS -> automatic 4-word `simplifySearchQuery()` broadening if Pass 1 yields `< 3` items).
  - Added `isRelevantPropertyArticle()` pre-filtering off-topic headlines before assigning `[S1..Sn]`, plus explicit negative constraints in `GROUNDER_SYSTEM_PROMPT` forbidding numeric extrapolation beyond retrieved snippets.

---

## 4. Stage 1 Hardening — Ungrounded Rubric, Best-of-Two Rollback & SSE Resilience
- **Ungrounded vs Critic Rubric Contradiction (`src/prompts/critic.ts`, `src/lib/pipeline.ts`):**
  - **Issue:** When `sources.length === 0`, the Critic prompt still expected `[Sn]` citations, unfairly penalizing ungrounded domain runs.
  - **Fix:** Parameterized `buildCriticSystemPrompt(isUngrounded)` so axis #1 (`0–35 pts`) switches cleanly to **Domain Accuracy & Conceptual Soundness** without requiring `[Sn]` citations, and exposed `groundingMode: "tavily" | "rss_snippets" | "ungrounded"` on `GroundingBundle` and the UI badge.
- **Post-Patch Guardrails & Best-of-Two Rollback (`src/lib/pipeline.ts`, `src/prompts/generator.ts`):**
  - **Issue:** A 1x surgical patch could mutate a question's `bloomLevel`, break schema validity, or regress in quality compared to the initial draft.
  - **Fix:** Locked `lockedBloomLevel` in `buildTargetedPatchUserPrompt()`, enforced `original.bloomLevel` + `QuizQuestionSchema.safeParse()` + `sanitizeQuizCitations()` in TypeScript, re-scored **only** valid patched IDs, and implemented **best-of-two rollback** (`decision: "accepted" | "reverted"` with `rollbackReason`).
- **Netlify Serverless SSE Resilience (`src/app/api/quiz/generate/route.ts`, `src/lib/pipeline.ts`):**
  - Added a 6-second SSE heartbeat (`: ping\n\n`) so proxies never drop idle streaming connections during LLM calls.
  - Added per-step timeouts (`withStepTimeout`) and graceful Step 4 degradation: if Critic or Patcher times out or errors, the pipeline emits `critic:skipped` and still delivers the Zod-validated Step 3 quiz (`quiz:ready`).

---

## 5. Stage 2 Hardening — Input Guardrail, HTML XSS Protection & Model Claims
- **Deterministic Input Guardrail (`src/schemas/quiz.ts`, `src/components/QuizConfigForm.tsx`):** Enforced 5–200 char topic bounds, control-character rejection, and >= 3 alphanumeric chars deterministically before Step 1.
- **HTML Export XSS & URL Sanitization (`src/lib/export.ts`):** Added `sanitizeHttpUrl()` allowing only `http:` / `https:` links (blocking `javascript:`, `data:`, `vbscript:`) alongside full HTML entity escaping in `exportQuizToPrintableHtml()`.
- **Accurate Model Claims (`src/lib/llm-factory.ts`, `README.md`, `ARCHITECTURE.md`):** Clarified architecture descriptions to **"Cross-family critique in OpenRouter mode; dual-model separation in Gemini mode"**.

---

## 6. Stage 3 — Diagram Visibility & Offline Build Stability
- **Font & Diagram Reliability:** Replaced build-time `next/font/google` fetching with `<head>` Google Fonts links for offline builds; embedded clean `subgraph`-grouped Mermaid directly in `README.md` alongside a pure native light-theme SVG (`mermaid-diagram.svg`, zero `<foreignObject>` elements so labels never render as solid black boxes).

---

## 7. Automatic Cross-Provider Failover (`LLM_PROVIDER=auto`)
- **Problem:** OpenRouter's `:free` tier enforces 20 req/min and 50 req/day without credit. Previously `LLM_PROVIDER=auto` selected OpenRouter statically when `OPENROUTER_API_KEY` was present, so hitting `429` stopped the run even when `GEMINI_API_KEY` was also configured.
- **Fix (`src/lib/llm-factory.ts`):** Added `FailoverLlmClient` wrapping `OpenRouterLlmClient` (primary) and `GeminiLlmClient` (secondary). On `RATE_LIMIT` (`429`), `MODEL_NOT_FOUND`, or upstream errors, it transparently fails over to Gemini and locks subsequent steps of that run onto Gemini automatically.

---

## 8. Failover Timeout & Gemini Latency Optimization (`Step 1 timed out after 18000ms`)
- **Root Cause:** After failing over from OpenRouter (`429`) to Gemini Free Tier, Step 1 timed out at `18000ms` because: (a) `gemini-3.8-flash` averaged ~42–50s per step, (b) `OpenRouterLlmClient` lacked a per-request `AbortSignal.timeout()`, and (c) `gemini-4-hydrogen` on Step 3 (`reasoning` tier) ran with unbounded thinking tokens and occasional upstream `503` stalls past 55s.
- **Fixes (`src/lib/gemini.ts`, `src/lib/openrouter.ts`, `src/lib/pipeline.ts`):**
  - Switched Gemini `fast`/`critic`/`fallback` defaults from `gemini-3.8-flash` to `gemini-3.5-flash-lite` (~1.5s–4.1s per step) and added `supportsThinkingBudget()` so `-lite` models omit unsupported `thinkingConfig` while Step 2 falls back cleanly to `web-search.ts`.
  - Bounded `gemini-4-hydrogen` with `thinkingConfig: { thinkingBudget: 0 }` and added a 35s primary-attempt timeout + `UNKNOWN_ERROR` (`503`/timeout) fallback to `gemini-3.5-flash-lite`.
  - Added tier-aware `AbortSignal.timeout()` in `OpenRouterLlmClient` (`12s` fast/critic/repair, `25s` reasoning) and widened `DEFAULT_STEP_TIMEOUTS_MS` (`40s/40s/55s/35s/35s`) for cross-provider failover headroom.

---

## Verification Summary
- `tsc --noEmit`: 0 errors
- `vitest run`: **5 test files, 30/30 tests passing** (`tests/schemas.test.ts`, `tests/pipeline.test.ts`, `tests/openrouter.test.ts`, `tests/web-search.test.ts`, `tests/export.test.ts`)
- `next build`: Clean production build (`exit code 0`)
