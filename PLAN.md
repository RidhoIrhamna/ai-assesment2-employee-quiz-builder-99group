# Execution Blueprint — 99 Group Employee Quiz Builder (Section 2, Option C)

## Overview
An automated, multi-step agentic quiz generation system tailored for **99 Group employees** across **Indonesia (Rumah123, 99.co ID)** and **Singapore (99.co SG, SRX)**. Hosted on **Netlify** with Next.js App Router, Zod strict contracts, official `@google/genai` SDK, real-time SSE trace streaming, and pre-generated **Demo Mode** samples.

## 1. Architecture & Sequence Diagrams

```mermaid
flowchart TD
    UI["Next.js Web UI (Config Form + Demo Toggle)"] --> API["POST /api/quiz/generate (SSE Stream)"]
    API --> MODE{"Demo Mode?"}
    MODE -- "Yes" --> SAMPLE["Replay Pre-Generated Run (samples/*.json)"]
    SAMPLE --> TRACE["Live Orchestrator Trace Panel + Quiz Runner"]

    MODE -- "No (Live Gemini Pipeline)" --> S1["Step 1: Guardrail & Query Planner (GEMINI_FAST_MODEL)"]
    S1 --> G1{"Domain Valid?"}
    G1 -- "No (e.g., Baking a Cake)" --> REJECT["Emit guardrail:rejected + Suggested Topics"]
    REJECT --> UI

    G1 -- "Yes (Objectives + Queries)" --> S2["Step 2: Live Web Grounding (Google Search Tool / GEMINI_FAST_MODEL)"]
    S2 --> G2{"Sources Found?"}
    G2 -- "Yes (URLs + Fact Sheet)" --> BUNDLE["Build Numbered GroundingBundle (S1..Sn)"]
    G2 -- "Empty / Search Fallback" --> FALLBACK["Flag isFallbackUngrounded=true + Domain Brief"]
    FALLBACK --> BUNDLE

    BUNDLE --> S3["Step 3: Structured Quiz Generator (GEMINI_REASONING_MODEL)"]
    S3 --> ZOD3["Zod Validation + JSON Repair Guard"]
    ZOD3 --> S4["Step 4: LLM-as-a-Judge Critic (GEMINI_CRITIC_MODEL)"]

    S4 --> GATE{"Any Question Score < 80?"}
    GATE -- "No (All >= 80)" --> READY["Emit quiz:ready + Quality Report"]
    GATE -- "Yes (Retry Count == 0)" --> PATCH["Targeted Patch Generator (Failing IDs Only, Max 1x)"]
    PATCH --> REEVAL["Critic Re-Score Patched Questions"]
    REEVAL --> READY
    READY --> TRACE
```

```mermaid
sequenceDiagram
    autonumber
    actor User as 99 Group Employee
    participant Client as Next.js Client
    participant Route as /api/quiz/generate (SSE)
    participant Planner as Step 1: Planner (Fast)
    participant Grounder as Step 2: Google Search (Fast)
    participant Gen as Step 3: Generator (Reasoning)
    participant Critic as Step 4: Critic Judge (Fast)

    User->>Client: Submit Topic, Role, Region (ID/SG), Difficulty, Count
    Client->>Route: POST /api/quiz/generate (text/event-stream)
    Route->>Planner: Validate scope + objectives + search queries
    Planner-->>Route: Strict JSON (PlannerOutput)
    Route-->>Client: SSE step:complete (planner)

    alt Off-topic or unsafe input
        Route-->>Client: SSE guardrail:rejected (reason + 3 property suggestions)
    else Valid Real Estate / 99 Group topic
        Route->>Grounder: Execute queries with tools=[{ googleSearch: {} }]
        Grounder-->>Route: Fact Brief + groundingMetadata.groundingChunks
        Route-->>Client: SSE grounding:sources (S1..Sn URLs)

        Route->>Gen: Generate N Bloom-mapped MCQs citing [S1..Sn]
        Gen-->>Route: Strict JSON (QuizDraft)
        Route-->>Client: SSE step:complete (generator)

        Route->>Critic: Score every question (0-100) vs GroundingBundle
        Critic-->>Route: Strict JSON (CriticReport)
        Route-->>Client: SSE critic:review

        opt Any question score < 80 OR hasFactualConflict (max 1 loop)
            Route->>Gen: Targeted Patch Request (ONLY failing question IDs)
            Gen-->>Route: PatchedQuestions
            Route->>Critic: Re-score patched questions
            Critic-->>Route: Updated audits
            Route-->>Client: SSE patch:applied (before/after diff)
        end

        Route-->>Client: SSE quiz:ready (Final Quiz + Audit Trail)
    end
```

## 2. Cost-Efficient Tiered Model Routing
- **Fast (`GEMINI_FAST_MODEL=gemini-4-hydrogen`)**: Step 1 Guardrail & Planner (`maxOutputTokens: 700`) and Step 2 Web Grounding (`maxOutputTokens: 1200`).
- **Reasoning (`GEMINI_REASONING_MODEL=gemini-4-neon`)**: Reserved strictly for Step 3 Quiz Generation (`maxOutputTokens: 3500`) and Targeted Patching (`maxOutputTokens: 1600`).
- **Critic (`GEMINI_CRITIC_MODEL=gemini-4-hydrogen`)**: Step 4 rubric evaluation against an already-grounded fact sheet (`maxOutputTokens: 1800`).
- **Automatic Fallback (`GEMINI_FALLBACK_MODEL=gemini-4-hydrogen`)**: Graceful downgrade if `GEMINI_REASONING_MODEL` encounters quota/tier limits.
