import { afterEach, describe, expect, it, vi } from "vitest";
import { createLlmClient } from "@/lib/llm-factory";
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

  it("auto-selects OpenRouter when OPENROUTER_API_KEY is set, else Gemini, else MISSING_API_KEY", () => {
    process.env.LLM_PROVIDER = "auto";
    process.env.OPENROUTER_API_KEY = "sk-or-test";
    process.env.GEMINI_API_KEY = "AIza-test";
    expect(createLlmClient("auto").provider).toBe("openrouter");

    delete process.env.OPENROUTER_API_KEY;
    expect(createLlmClient("auto").provider).toBe("gemini");

    delete process.env.GEMINI_API_KEY;
    expect(() => createLlmClient("auto")).toThrowError(/MISSING_API_KEY|configured/i);
  });
});
