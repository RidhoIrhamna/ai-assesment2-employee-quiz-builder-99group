# Architecture Deep Dive — 99 Group Employee Quiz Studio

## 1. Why a 4-Step Agentic Pipeline (Not a Single Prompt)

A single LLM call asking *"generate a 6-question quiz on Jakarta property updates"* fails in production L&D environments for four predictable reasons:
1. **Unchecked scope:** Users can enter irrelevant or prompt-injection topics (*"how to bake a cake"*), wasting reasoning tokens.
2. **Stale/hallucinated facts:** Time-sensitive 2025–2026 rules (BI-Rate, PPN DTP handover deadlines, Singapore ABSD/TDSR/SORA) drift without live web retrieval.
3. **Pedagogical flatness:** Naive prompts generate surface-level trivia instead of role-specific workplace scenarios across Bloom's Taxonomy.
4. **Silent quality defects:** LLMs often create asymmetric distractors or subtly contradict retrieved facts.

Our architecture separates **guardrail & planning**, **live web grounding**, **Bloom-mapped synthesis**, and **cross-family quality auditing** into explicit stages streamed in real time via Server-Sent Events (`POST /api/quiz/generate`).

---

## 2. Runtime Sequence (Including Free Live Web Grounding & 1x Critic Repair Loop)

```mermaid
sequenceDiagram
    autonumber
    actor Employee as 99 Group Employee
    participant UI as Next.js Client (pretty-ui Ledger + Runner)
    participant API as /api/quiz/generate (SSE)
    participant Factory as LlmFactory (OpenRouter | Gemini)
    participant S1 as Step 1: Planner (Fast Tier)
    participant Web as WebSearch (Tavily / Google News RSS)
    participant S2 as Step 2: Grounder (Fast Tier)
    participant S3 as Step 3: Generator (Reasoning Tier)
    participant S4 as Step 4: Cross-Family Critic

    Employee->>UI: Submit Topic, Role, Region, Difficulty, Count
    UI->>API: POST /api/quiz/generate (text/event-stream)
    API->>Factory: createLlmClient(provider)

    API->>S1: Validate domain + plan 3-4 objectives + 2-4 queries
    S1-->>API: Strict JSON (PlannerOutputSchema)
    API-->>UI: SSE step:complete (planner)

    alt Off-topic or injection attempt
        API-->>UI: SSE guardrail:rejected (reason + 3 property suggestions)
    else Valid Real Estate / 99 Group Topic
        API->>S2: Generate grounded Fact Brief
        S2->>Web: Pass 1 (specific) -> Pass 2 (4-word broadening if < 3 hits)
        Web-->>S2: Verified [S1..Sn] URLs + snippets
        S2-->>API: Fact Brief + GroundedSource[]
        API-->>UI: SSE grounding:sources (S1..Sn)

        API->>S3: Generate N Bloom-mapped MCQs citing [S1..Sn]
        S3-->>API: Strict JSON (QuizDraftSchema)
        API-->>UI: SSE step:complete (generator)

        API->>S4: Score each question (35/25/20/20 rubric)
        S4-->>API: Strict JSON (CriticReportSchema, audits.min(1))
        API-->>UI: SSE critic:review (initial)

        opt Any question totalScore < 80 OR hasFactualConflict (Max 1x)
            API->>S3: Surgical Patch Request (Failing IDs + Critic Directives ONLY)
            S3-->>API: PatchedQuestions
            API->>S4: Re-score patched questions only
            S4-->>API: Updated audits
            API-->>UI: SSE patch:applied (before/after diff)
        end

        API-->>UI: SSE quiz:ready (Final Quiz + Audit Trail)
    end
```

---

## 3. Critical Architectural Decisions

### A. Dual-Provider `LlmClient` Abstraction (`src/lib/llm-factory.ts`)
Both [`GeminiLlmClient`](src/lib/gemini.ts) (`@google/genai`) and [`OpenRouterLlmClient`](src/lib/openrouter.ts) implement the identical `LlmClient` interface (`generateStructuredJson`, `generateGroundedResearch`, `getModelForTier`). `LLM_PROVIDER=auto` selects OpenRouter when `OPENROUTER_API_KEY` is present and falls back to Gemini when `GEMINI_API_KEY` is configured.

### B. Free Live Web Grounding Cascade (`src/lib/web-search.ts`)
Paid search tools (`googleSearch` on Gemini Free Tier, `:online` on OpenRouter `:free`) return `429` without billing. We decoupled web retrieval into a zero-cost 2-pass cascade:
1. **Tavily Search API** (if `TAVILY_API_KEY` is configured — 1,000 free searches/mo without CC).
2. **Zero-Key Google News Live RSS** localized by region (`ID` → `hl=id&gl=ID`, `SG` → `hl=en-SG&gl=SG`, `ID_SG` → dual locale).
3. **2-Pass Automatic Broadening (`simplifySearchQuery`)**: If LLM-generated quoted/verbose queries return `< 3` items in Pass 1, Pass 2 automatically strips quotes/years and retries with 4-word core keywords + `fallbackTopic`.
4. **Deterministic Citation Binding (`sanitizeQuizCitations`)**: Strips any `[S#]` ID not present in the retrieved `GroundingBundle.sources`.

### C. Critic Separation, Best-of-Two Rollback & Reasoning-Token Protection
- **Cross-Family vs Dual-Model Critic:** Uses **cross-family critique in OpenRouter mode** (Baidu ERNIE 5.5 Flash generating + NVIDIA Nemotron 3.5 Super judging) and **dual-model separation in Gemini mode** (Gemini 4 Hydrogen generating + Gemini 3.5 Flash Lite judging) to reduce self-preference bias. When `sources.length === 0`, the Critic dynamically switches axis #1 from Factual Grounding to **Domain Accuracy & Conceptual Soundness**.
- **Post-Patch Guardrails & Best-of-Two Rollback:** Surgical patches lock each question's original `bloomLevel`, re-validate via Zod + `sanitizeQuizCitations()`, and re-score ONLY the patched items—keeping the patch only if it strictly improves over the original score (otherwise reverting automatically).
- **Reasoning-Token Starvation Guard:** In OpenRouter, reasoning models spend `max_tokens` inside hidden `message.reasoning` leaving `message.content: ""`. Passing `reasoning: { enabled: false }` and embedding the exact JSON schema contract in `systemPrompt` eliminated `Unexpected end of JSON input`.
- **Non-Empty Audit Guard:** `CriticLlmReportSchema` enforces `.min(1)` on `audits` during LLM parsing, and `normalizeCriticReport()` recomputes `totalScore` and `passed = totalScore >= 80 && !hasFactualConflict` in TypeScript. If Step 4 times out or errors, `critic:skipped` degrades gracefully and delivers the Zod-validated Step 3 quiz.

---

## 4. Measured Live Benchmark (Identical Inputs, $0 Free Tier)

Tested via [`scripts/compare-providers.mjs`](scripts/compare-providers.mjs) on:
- **Guardrail:** `"How to bake a chocolate cake"`
- **Quiz:** `"KPR & Refinancing Rules in Indonesia"` (`agent_sales`, `ID`, `Intermediate`, 5 MCQs) & `"Top skills of a property agent in 2025"` (`ID_SG`, 5 MCQs)

| Metric | OpenRouter `:free` (Live) | Gemini Free Tier (Live) |
| :--- | :--- | :--- |
| **Total 4-Step Latency** | **`28.6s – 41.6s`** | `192.9s` |
| **Guardrail Rejection** | Passed (Step 1) | Passed (Step 1) |
| **Live Web Sources Retrieved** | **`5` real URLs** (after 2-pass RSS) | `0` (native `googleSearch` 429; later wired to `web-search.ts`) |
| **Critic Score** | **`100/100`** | `95/100` |
| **Netlify Timeout Safety** | **Safe** (~29–42s streamed) | At risk (>190s) |

---

## 5. Failure-Mode & Edge-Case Matrix

| Edge Case | System Behavior | Verified In |
| :--- | :--- | :--- |
| **Off-topic input** (*"How to bake a chocolate cake"*) | Step 1 returns `isValidTopic: false`; emits `guardrail:rejected` with 3 clickable 99 Group topic chips; Steps 2–4 never execute. | [`tests/pipeline.test.ts`](tests/pipeline.test.ts) |
| **Verbose/quoted search query returns 0 hits** | `simplifySearchQuery()` strips quotes/years and triggers Pass 2 4-word broadening automatically. | [`tests/web-search.test.ts`](tests/web-search.test.ts) |
| **Empty search results** (`sources = []`) | Sets `isFallbackUngrounded: true`, shows transparent UI banner, clears `citedSourceIds` so zero fake URLs are invented. | [`tests/pipeline.test.ts`](tests/pipeline.test.ts) |
| **Critic flags `< 80/100` or empty `audits: []`** | Zod `.min(1)` triggers repair/fallback; `< 80` triggers surgical 1x patch ONLY for failing IDs. | [`tests/pipeline.test.ts`](tests/pipeline.test.ts) |
| **Malformed JSON / Reasoning starvation** | `stripJsonFences()` + single repair pass + `openrouter/free` fallback; `reasoning: { enabled: false }` prevents empty content. | [`tests/openrouter.test.ts`](tests/openrouter.test.ts) |
| **API `429` / missing key / `404` model** | Auto-fallbacks to `openrouter/free` or `GEMINI_FALLBACK_MODEL`; if still blocked, emits `pipeline:error` with 1-click Demo Mode switch. | [`tests/openrouter.test.ts`](tests/openrouter.test.ts) |
