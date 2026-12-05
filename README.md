# `ai-assesment2-employee-quiz-builder-99group`

> **99 Group AI Aptitude Challenge — Section 2 (Option C: Employee Quiz Builder)**  
> Multi-step agentic quiz studio tailored for **99 Group employees** across **Indonesia (`Rumah123`, `99.co ID`)** and **Singapore (`99.co SG`, `SRX`)**.

From any property-industry topic (e.g., *"Top skills of a property agent in 2025"*, *"Property Market updates in Jakarta"*, *"KPR & Refinancing Rules in Indonesia"*), the pipeline validates real-estate scope, retrieves live web sources, synthesizes Bloom's Taxonomy–mapped workplace scenarios, and audits every item through an adversarial cross-family Critic with a bounded 1x surgical repair loop.

> **Live Web App (Netlify):** https://ai-assesment2-employee-quiz-builder-99group.netlify.app/  
> *(Includes **Curated Samples / Demo Mode** so evaluators can inspect the complete 4-step pipeline ledger, Critic patch diff, interactive quiz, and exports immediately with zero API quota.)*

---

## Architecture Overview

![99 Group Employee Quiz Studio Pipeline Architecture](mermaid-diagram.svg)

```mermaid
flowchart TD
    subgraph Client["Client & SSE Layer"]
        UI["Next.js App Router Studio (pretty-ui Editorial UI)"] --> API["POST /api/quiz/generate (Input 5-200 chars + 6s SSE Heartbeat)"]
        API --> DEMO["Curated Samples Demo Mode (samples/*.json)"]
        API --> FAC["Dual-Provider Factory (OpenRouter :free | Gemini)"]
    end

    subgraph Grounding["Steps 1 & 2 — Guardrail, Planning & Free Live Grounding"]
        FAC --> S1["Step 1: Guardrail & Query Planner (Fast Tier, 18s timeout)"]
        S1 -- "Off-Topic" --> REJ["Halt at Step 1 (guardrail:rejected) + Suggest 3 Topics"]
        S1 -- "Valid PropTech" --> S2["Step 2: Tavily -> Google News RSS (2-Pass Broadening + Filter) -> GroundingBundle"]
    end

    subgraph QualityGate["Steps 3 & 4 — Synthesis, Ungrounded-Aware Critic & Rollback"]
        S2 --> S3["Step 3: Bloom Quiz Generator (Reasoning Tier + Zod + Citation Sanitizer)"]
        S3 --> S4["Step 4: Quality Gate Critic (35/25/20/20 Rubric, 18s timeout)"]
        S4 -- "Timeout / Error" --> SKIP["critic:skipped -> Deliver Validated Step 3 Quiz"]
        S4 -- "All >= 80" --> READY["quiz:ready + Immediate Exports (MD / CSV / JSON / HTML / PDF)"]
        S4 -- "Any < 80 (Max 1x)" --> PATCH["Surgical Patch (Locked bloomLevel + Zod + Re-Critic Patched Only)"]
        PATCH -- "Best-of-Two Check" --> ROLL["Accept if Improved, Else Revert to Original"]
        ROLL --> READY
        SKIP --> READY
    end
```

---

## Dual-Provider Cost-Efficient Routing & Measured Live Benchmark

Both providers implement a shared `LlmClient` contract ([`src/lib/llm-factory.ts`](src/lib/llm-factory.ts)) and run **100% Free Tier ($0, no credit card required)**:

| Pipeline Stage | OpenRouter `:free` *(Recommended for Netlify)* | Google Gemini Direct *(Free Tier)* |
| :--- | :--- | :--- |
| **1. Guardrail & Planner** | `baidu/ernie-5.5-flash-preview:free` | `gemini-3.8-flash` (`thinkingBudget: 0`) |
| **2. Live Web Grounding** | `web-search.ts` (Tavily / Google News RSS 2-Pass) + `ernie-5.5-flash-preview:free` | Native `googleSearch` -> auto-fallback to `web-search.ts` on `429` |
| **3. Bloom Quiz Generator & Patcher** | `baidu/ernie-5.5-flash-preview:free` (1M ctx, `structured_outputs: true`) | `gemini-4-hydrogen` |
| **4. Critic Quality Gate** | `nvidia/nemotron-3.5-super-vl:free` *(cross-family critique in OpenRouter mode)* | `gemini-3.8-flash` *(dual-model separation in Gemini mode)* |
| **Auto-Fallback** | `openrouter/free` | `gemini-3.8-flash` |
| **Measured Live Time (5 MCQs + Guardrail)** | **`28.6s – 41.6s`** (with 5 live sources, Critic `100/100`) | `192.9s` (Critic `95/100`) |

---

## Key Features for Evaluators & 99 Group L&D

- **Human-Readable Prompt Registry ([`src/prompts/`](src/prompts/)):** Every System & User prompt lives cleanly in [`planner.ts`](src/prompts/planner.ts), [`grounder.ts`](src/prompts/grounder.ts), [`generator.ts`](src/prompts/generator.ts), and [`critic.ts`](src/prompts/critic.ts), and can also be inspected directly inside the app via **Prompt Registry**.
- **Zero-Key Live Web Grounding ([`src/lib/web-search.ts`](src/lib/web-search.ts)):** Automatically prioritizes Tavily Search (if `TAVILY_API_KEY` is provided) and falls back to **Google News Live RSS** with 2-pass automatic query broadening (`simplifySearchQuery`) localized for Indonesia (`ID`), Singapore (`SG`), or Regional (`ID_SG`).
- **Curated Samples / Demo Mode ([`samples/`](samples/)):** Instant replay of 3 authentic 99 Group runs—including [`samples/kpr-refinancing-id.json`](samples/kpr-refinancing-id.json) demonstrating a real Critic `< 80` targeted patch (`Q3: 71 -> 94/100`).
- **Humanist Editorial UI ([`DESIGN.md`](DESIGN.md)):** Built following `ummydev/pretty-ui` principles (warm linen/ivory palette, Instrument Serif + Manrope + JetBrains Mono `tabular-nums`, continuous vertical Pipeline Ledger, centered quiz reading sheet).
- **Immediate Multi-Format Downloads ([`src/components/QuizExportBar.tsx`](src/components/QuizExportBar.tsx)):** Export **Markdown (`.md`)**, **CSV (`.csv`)**, **JSON (`.json`)**, **HTML Sheet (`.html`)**, or **Print / Save PDF** immediately after quiz generation.

---

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env.local
# Add OPENROUTER_API_KEY (recommended) or GEMINI_API_KEY in .env.local
# Note: Curated Samples (Demo Mode) works even with no API keys.

# 3. Verify types, tests (21 tests across 5 files), and run dev server
npm run typecheck
npm test
npm run dev
```

*(Windows note: if `npm run` fails with `spawn C:\WINDOWS\system32\cmd.exe ENOENT`, run `npm config set script-shell "C:\Windows\SysWOW64\cmd.exe"` once or run `node .\node_modules\next\dist\bin\next dev` directly.)*

---

## Deploying to Netlify

[`netlify.toml`](netlify.toml) is pre-configured for Next.js App Router (`@netlify/plugin-nextjs`) and static-imported `samples/*.json`:

1. Push this repo to a **Public GitHub repository** (`ai-assesment2-employee-quiz-builder-99group`) and verify it opens in an Incognito window while signed out.
2. In Netlify, click **Add new site -> Import an existing project** and select the GitHub repo.
3. Under **Site configuration -> Environment variables**, add the fast, $0 OpenRouter preset:
   ```env
   LLM_PROVIDER=openrouter
   OPENROUTER_API_KEY=<your_openrouter_key>
   OPENROUTER_FAST_MODEL=baidu/ernie-5.5-flash-preview:free
   OPENROUTER_REASONING_MODEL=baidu/ernie-5.5-flash-preview:free
   OPENROUTER_CRITIC_MODEL=nvidia/nemotron-3.5-super-vl:free
   OPENROUTER_FALLBACK_MODEL=openrouter/free
   ```
4. Deploy and copy your `.netlify.app` URL into [`README.md`](README.md) and [`SUBMISSION_PACK.md`](SUBMISSION_PACK.md).

---

## Repository Structure

```text
├── README.md                  # Project overview, benchmark & Netlify deployment guide
├── ARCHITECTURE.md            # Deep pipeline design, rubric math & engineering retrospective
├── DEVLOG.md                  # Chronological engineering log, trade-offs & hardening fixes
├── SUBMISSION_PACK.md         # Copy-paste answers aligned to 99 Group Section 2 form boxes
├── DESIGN.md                  # pretty-ui humanist editorial design contract & tokens
├── mermaid-diagram.svg        # High-contrast light-theme SVG pipeline diagram
├── PLAN.md                    # Initial architectural blueprint
├── netlify.toml               # Netlify Next.js build & serverless bundling config
├── scripts/
│   └── compare-providers.mjs  # Live OpenRouter vs Gemini benchmark script
├── src/
│   ├── prompts/               # Standalone System & User prompts (planner, grounder, generator, critic)
│   ├── schemas/               # Zod contracts & Gemini responseSchema definitions
│   ├── lib/                   # Dual-provider clients, 4-step pipeline, web-search, exporters, domain config
│   ├── components/            # Composer, Pipeline Ledger, Quiz Runner, Export Bar, Prompt Modal
│   └── app/                   # Next.js App Router pages & SSE API routes
├── samples/                   # Pre-generated 99 Group runs (powers Curated Samples / Demo Mode)
└── tests/                     # Vitest suite (27 tests across schemas, pipeline, openrouter, web-search, export)
```
