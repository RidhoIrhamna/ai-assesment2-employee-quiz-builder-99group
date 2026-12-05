import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GeminiPipelineError,
  resolveModelConfig,
  shouldAttemptModelFallback,
  supportsThinkingBudget,
  type LlmClient,
} from "@/lib/gemini";
import { createLlmClient, FailoverLlmClient } from "@/lib/llm-factory";
import {
  OpenRouterLlmClient,
  resolveOpenRouterModelConfig,
} from "@/lib/openrouter";
import { PLANNER_RESPONSE_SCHEMA } from "@/schemas/gemini-schemas";
import { PlannerOutputSchema } from "@/schemas/quiz";

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("OpenRouter Free Tier Adapter & Dual-Provider Factory", () => {
  it("resolves live-verified top-tier OpenRouter :free defaults", () => {
    delete process.env.OPENROUTER_FAST_MODEL;
    delete process.env.OPENROUTER_REASONING_MODEL;
    delete process.env.OPENROUTER_CRITIC_MODEL;
    delete process.env.OPENROUTER_FALLBACK_MODEL;

    const cfg = resolveOpenRouterModelConfig();
    expect(cfg.fast).toBe("baidu/ernie-5.5-flash-preview:free");
    expect(cfg.reasoning).toBe("baidu/ernie-5.5-flash-preview:free");
    expect(cfg.critic).toBe("nvidia/nemotron-3.5-super-vl:free");
    expect(cfg.fallback).toBe("openrouter/free");
  });

  it("parses fenced JSON responses and maps token usage from OpenRouter", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "google/gemma-4-26b-a4b-it:free",
          choices: [
            {
              message: {
                content:
                  '```json\n{"isValidTopic":true,"rejectionReason":null,"suggestedTopics":[],"normalizedTopic":"KPR Rules","detectedRegion":"ID","learningObjectives":["Obj 1"],"searchQueries":["KPR OJK"],"bloomDistribution":{"Recall":2,"Application":2,"Analysis":1}}\n```',
              },
            },
          ],
          usage: {
            prompt_tokens: 210,
            completion_tokens: 95,
            total_tokens: 305,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const client = new OpenRouterLlmClient("sk-or-test-key");
    const res = await client.generateStructuredJson({
      tier: "fast",
      systemPrompt: "Plan quiz.",
      userPrompt: "KPR Indonesia",
      responseSchema: PLANNER_RESPONSE_SCHEMA,
      zodSchema: PlannerOutputSchema,
      maxOutputTokens: 1000,
    });

    expect(res.data.isValidTopic).toBe(true);
    expect(res.fallbackUsed).toBe(false);
    const sentBody = JSON.parse(
      (fetchMock.mock.calls[0]?.[1]?.body as string) || "{}"
    );
    expect(sentBody.reasoning).toEqual({ enabled: false });
    expect(res.usage).toEqual({
      promptTokens: 210,
      candidatesTokens: 95,
      totalTokens: 305,
    });
  });

  it("falls back automatically to openrouter/free when primary model returns 429", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: "Upstream 429 busy" } }),
          { status: 429 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: "openrouter/free",
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    isValidTopic: false,
                    rejectionReason: "Off-topic cooking question.",
                    suggestedTopics: ["KPR Indonesia"],
                    normalizedTopic: "Bake cake",
                    detectedRegion: "ID",
                    learningObjectives: [],
                    searchQueries: [],
                    bloomDistribution: { Recall: 2, Application: 2, Analysis: 1 },
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 150, completion_tokens: 60, total_tokens: 210 },
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const client = new OpenRouterLlmClient("sk-or-test-key");
    const res = await client.generateStructuredJson({
      tier: "fast",
      systemPrompt: "Guardrail",
      userPrompt: "Bake cake",
      responseSchema: PLANNER_RESPONSE_SCHEMA,
      zodSchema: PlannerOutputSchema,
      maxOutputTokens: 800,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.fallbackUsed).toBe(true);
    expect(res.model).toBe("openrouter/free");
    expect(res.data.isValidTopic).toBe(false);
  });

  it("auto-selects FailoverLlmClient when both keys are set, else single key, else MISSING_API_KEY", () => {
    process.env.LLM_PROVIDER = "auto";
    process.env.OPENROUTER_API_KEY = "sk-or-test";
    process.env.GEMINI_API_KEY = "AIza-test";
    const both = createLlmClient("auto");
    expect(both.provider).toBe("openrouter");
    expect(both.client).toBeInstanceOf(FailoverLlmClient);

    delete process.env.OPENROUTER_API_KEY;
    expect(createLlmClient("auto").provider).toBe("gemini");

    delete process.env.GEMINI_API_KEY;
    expect(() => createLlmClient("auto")).toThrowError(/MISSING_API_KEY|configured/i);
  });

  it("fails over transparently from OpenRouter to Gemini on RATE_LIMIT and stays on Gemini for subsequent steps", async () => {
    const primaryStructured = vi
      .fn()
      .mockRejectedValueOnce(
        new GeminiPipelineError("RATE_LIMIT", "OpenRouter 429 limit", true)
      );
    const primaryGrounded = vi.fn();

    const secondaryStructured = vi.fn().mockResolvedValue({
      data: { ok: true },
      model: "gemini-3.8-flash",
      fallbackUsed: false,
      usage: { promptTokens: 10, candidatesTokens: 10, totalTokens: 20 },
    });
    const secondaryGrounded = vi.fn().mockResolvedValue({
      factBrief: "Gemini brief",
      sources: [],
      groundingMode: "ungrounded",
      model: "gemini-3.8-flash",
      fallbackUsed: false,
      usage: { promptTokens: 10, candidatesTokens: 10, totalTokens: 20 },
    });

    const primary: LlmClient = {
      getModelForTier: () => "baidu/ernie-5.5-flash-preview:free",
      generateStructuredJson: primaryStructured,
      generateGroundedResearch: primaryGrounded,
    };
    const secondary: LlmClient = {
      getModelForTier: () => "gemini-3.8-flash",
      generateStructuredJson: secondaryStructured,
      generateGroundedResearch: secondaryGrounded,
    };

    const failover = new FailoverLlmClient(primary, secondary);

    const step1 = await failover.generateStructuredJson({
      tier: "fast",
      systemPrompt: "sys",
      userPrompt: "usr",
      responseSchema: {} as never,
      zodSchema: { parse: (v: unknown) => v } as never,
      maxOutputTokens: 100,
    });
    expect(step1.model).toBe("gemini-3.8-flash");
    expect(step1.fallbackUsed).toBe(true);
    expect(failover.getModelForTier("fast")).toBe("gemini-3.8-flash");

    // Step 2 should go directly to Gemini without calling primary again
    const step2 = await failover.generateGroundedResearch({
      systemPrompt: "sys",
      userPrompt: "usr",
      maxOutputTokens: 100,
    });
    expect(step2.model).toBe("gemini-3.8-flash");
    expect(step2.fallbackUsed).toBe(true);
    expect(primaryStructured).toHaveBeenCalledTimes(1);
    expect(primaryGrounded).not.toHaveBeenCalled();
    expect(secondaryGrounded).toHaveBeenCalledTimes(1);
  });

  it("disables thinkingBudget for lite Gemini models and defaults fast tier to gemini-3.5-flash-lite", () => {
    delete process.env.GEMINI_FAST_MODEL;
    delete process.env.GEMINI_REASONING_MODEL;
    delete process.env.GEMINI_CRITIC_MODEL;
    delete process.env.GEMINI_FALLBACK_MODEL;

    expect(supportsThinkingBudget("gemini-3.5-flash-lite")).toBe(false);
    expect(supportsThinkingBudget("gemini-4-hydrogen")).toBe(true);
    expect(
      shouldAttemptModelFallback(
        new GeminiPipelineError("UNKNOWN_ERROR", "503 high demand", true)
      )
    ).toBe(true);
    expect(
      shouldAttemptModelFallback(
        new GeminiPipelineError("PARSE_ERROR", "invalid json", true)
      )
    ).toBe(false);

    const cfg = resolveModelConfig();
    expect(cfg.fast).toBe("gemini-3.5-flash-lite");
    expect(cfg.reasoning).toBe("gemini-4-hydrogen");
    expect(cfg.critic).toBe("gemini-3.5-flash-lite");
    expect(cfg.fallback).toBe("gemini-3.5-flash-lite");
  });

  it("fails over cleanly from OpenRouter to Gemini when OpenRouter fetch times out", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const primary = new OpenRouterLlmClient("sk-or-test-key", undefined, 50);
    const secondaryStructured = vi.fn().mockResolvedValue({
      data: {
        isValidTopic: true,
        rejectionReason: null,
        suggestedTopics: [],
        normalizedTopic: "KPR Indonesia",
        detectedRegion: "ID",
        learningObjectives: ["Obj 1"],
        searchQueries: ["KPR OJK"],
        bloomDistribution: { Recall: 2, Application: 2, Analysis: 1 },
      },
      model: "gemini-3.5-flash-lite",
      fallbackUsed: false,
      usage: { promptTokens: 20, candidatesTokens: 30, totalTokens: 50 },
    });

    const secondary: LlmClient = {
      getModelForTier: () => "gemini-3.5-flash-lite",
      generateStructuredJson: secondaryStructured,
      generateGroundedResearch: vi.fn(),
    };

    const failover = new FailoverLlmClient(primary, secondary);
    const result = await failover.generateStructuredJson({
      tier: "fast",
      systemPrompt: "Plan quiz",
      userPrompt: "KPR Indonesia",
      responseSchema: PLANNER_RESPONSE_SCHEMA,
      zodSchema: PlannerOutputSchema,
      maxOutputTokens: 500,
    });

    // Primary tries main model + openrouter/free fallback before failing over
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.model).toBe("gemini-3.5-flash-lite");
    expect(result.fallbackUsed).toBe(true);
    expect(secondaryStructured).toHaveBeenCalledTimes(1);
    expect(failover.getModelForTier("fast")).toBe("gemini-3.5-flash-lite");
  });
});
