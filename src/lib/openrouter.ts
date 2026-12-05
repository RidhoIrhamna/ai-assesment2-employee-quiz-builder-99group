import {
  addTokenUsage,
  GeminiPipelineError,
  parseJsonWithRepair,
  type GroundedResearchParams,
  type GroundedResearchResult,
  type LlmClient,
  type ModelTier,
  type StructuredJsonParams,
  type StructuredJsonResult,
} from "@/lib/gemini";
import { fetchLiveWebSources } from "@/lib/web-search";
import type { GroundingMode, TokenUsage } from "@/schemas/quiz";

export interface OpenRouterModelConfig {
  fast: string;
  reasoning: string;
  critic: string;
  fallback: string;
}

/**
 * Top-tier Free models verified live from OpenRouter /api/v1/models + live benchmark:
 * - Fast (Planner/Brief): baidu/ernie-5.5-flash-preview:free (1M ctx, ~4.6s/step, structured_outputs=true)
 * - Reasoning (Quiz Gen/Patch): baidu/ernie-5.5-flash-preview:free (1M ctx, structured_outputs=true)
 * - Critic (Cross-family Judge): nvidia/nemotron-3.5-super-vl:free (1M ctx, avoids self-preference bias)
 * - Fallback: openrouter/free (auto-router with structured_outputs=true)
 */
export function resolveOpenRouterModelConfig(): OpenRouterModelConfig {
  const fast =
    process.env.OPENROUTER_FAST_MODEL?.trim() ||
    "baidu/ernie-5.5-flash-preview:free";
  const reasoning =
    process.env.OPENROUTER_REASONING_MODEL?.trim() ||
    "baidu/ernie-5.5-flash-preview:free";
  const critic =
    process.env.OPENROUTER_CRITIC_MODEL?.trim() ||
    "nvidia/nemotron-3.5-super-vl:free";
  const fallback =
    process.env.OPENROUTER_FALLBACK_MODEL?.trim() || "openrouter/free";

  return { fast, reasoning, critic, fallback };
}

interface OpenRouterChatResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    code?: number;
    message?: string;
  };
}

function extractOpenRouterUsage(
  usage?: OpenRouterChatResponse["usage"]
): TokenUsage {
  const promptTokens = usage?.prompt_tokens ?? 0;
  const candidatesTokens = usage?.completion_tokens ?? 0;
  const totalTokens = usage?.total_tokens ?? promptTokens + candidatesTokens;
  return { promptTokens, candidatesTokens, totalTokens };
}

function classifyOpenRouterStatus(
  status: number,
  message: string
): GeminiPipelineError {
  if (status === 429) {
    return new GeminiPipelineError(
      "RATE_LIMIT",
      "OpenRouter free-tier rate limit reached (429: max 20 req/min or 50 req/day without credit). Switch to Demo Mode or retry in a moment.",
      true
    );
  }
  if (status === 401 || status === 403) {
    return new GeminiPipelineError(
      "AUTH_ERROR",
      "OpenRouter API key was rejected (401/403). Check OPENROUTER_API_KEY in .env.local or use Demo Mode.",
      true
    );
  }
  if (status === 404) {
    return new GeminiPipelineError(
      "MODEL_NOT_FOUND",
      `OpenRouter model not found (${message}). Using fallback or update OPENROUTER_*_MODEL.`,
      true
    );
  }
  return new GeminiPipelineError("UNKNOWN_ERROR", message, true);
}

function isRetryableWithFallback(err: GeminiPipelineError): boolean {
  return (
    err.code === "RATE_LIMIT" ||
    err.code === "MODEL_NOT_FOUND" ||
    err.code === "PARSE_ERROR" ||
    err.code === "UNKNOWN_ERROR"
  );
}

export class OpenRouterLlmClient implements LlmClient {
  private readonly apiKey: string;
  private readonly models: OpenRouterModelConfig;
  private readonly endpoint = "https://openrouter.ai/api/v1/chat/completions";
  private readonly fetchTimeoutMs?: number;

  constructor(
    apiKey?: string,
    models?: OpenRouterModelConfig,
    fetchTimeoutMs?: number
  ) {
    const resolvedKey = apiKey?.trim() || process.env.OPENROUTER_API_KEY?.trim();
    if (!resolvedKey) {
      throw new GeminiPipelineError(
        "MISSING_API_KEY",
        "OPENROUTER_API_KEY is not configured. Add it to .env.local or use Demo Mode to explore pre-generated quizzes.",
        true
      );
    }
    this.apiKey = resolvedKey;
    this.models = models ?? resolveOpenRouterModelConfig();
    this.fetchTimeoutMs = fetchTimeoutMs;
  }

  private resolveTimeoutMs(kind: ModelTier | "repair"): number {
    if (this.fetchTimeoutMs && this.fetchTimeoutMs > 0) {
      return this.fetchTimeoutMs;
    }
    return kind === "reasoning" ? 25000 : 12000;
  }

  getModelForTier(tier: ModelTier): string {
    return this.models[tier];
  }

  private async callChatCompletion(payload: {
    model: string;
    systemPrompt: string;
    userPrompt: string;
    maxOutputTokens: number;
    temperature: number;
    jsonMode: boolean;
    timeoutMs: number;
  }): Promise<{ text: string; model: string; usage: TokenUsage }> {
    const body: Record<string, unknown> = {
      model: payload.model,
      messages: [
        { role: "system", content: payload.systemPrompt },
        { role: "user", content: payload.userPrompt },
      ],
      max_tokens: payload.maxOutputTokens,
      temperature: payload.temperature,
      // Prevent reasoning models from spending entire max_tokens on hidden reasoning
      reasoning: { enabled: false },
    };

    if (payload.jsonMode) {
      body.response_format = { type: "json_object" };
    }

    let res: Response;
    let rawBody: string;
    try {
      res = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer":
            process.env.OPENROUTER_SITE_URL?.trim() ||
            "https://ai-assesment2-employee-quiz-builder-99group.netlify.app",
          "X-Title": "99 Group Employee Quiz Studio",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(payload.timeoutMs),
      });
      rawBody = await res.text();
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        throw new GeminiPipelineError(
          "UNKNOWN_ERROR",
          `OpenRouter request timed out after ${payload.timeoutMs}ms`,
          true
        );
      }
      throw err;
    }
    let parsed: OpenRouterChatResponse | null = null;
    try {
      parsed = JSON.parse(rawBody) as OpenRouterChatResponse;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const errMsg =
        parsed?.error?.message || rawBody || `OpenRouter HTTP ${res.status}`;
      throw classifyOpenRouterStatus(res.status, errMsg);
    }

    if (parsed?.error) {
      throw classifyOpenRouterStatus(
        parsed.error.code ?? 502,
        parsed.error.message || "OpenRouter upstream provider error"
      );
    }

    const text = parsed?.choices?.[0]?.message?.content ?? "";
    const resolvedModel = parsed?.model || payload.model;
    const usage = extractOpenRouterUsage(parsed?.usage);

    return { text, model: resolvedModel, usage };
  }

  async generateStructuredJson<T>(
    params: StructuredJsonParams<T>
  ): Promise<StructuredJsonResult<T>> {
    const primaryModel = this.models[params.tier];
    const strictSystemPrompt = [
      params.systemPrompt,
      `## Required JSON Schema Contract`,
      `Respond ONLY with a single valid JSON object (no markdown fences, no commentary) matching this exact schema:`,
      JSON.stringify(params.responseSchema),
    ].join("\n\n");

    const invokeModel = async (modelName: string) => {
      const first = await this.callChatCompletion({
        model: modelName,
        systemPrompt: strictSystemPrompt,
        userPrompt: params.userPrompt,
        maxOutputTokens: params.maxOutputTokens,
        temperature: params.temperature ?? 0.2,
        jsonMode: true,
        timeoutMs: this.resolveTimeoutMs(params.tier),
      });

      let repairUsage: TokenUsage = {
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
      };

      const data = await parseJsonWithRepair(
        first.text,
        params.zodSchema,
        async (malformed, issue) => {
          const repair = await this.callChatCompletion({
            model: this.models.fallback,
            systemPrompt:
              "You are a strict JSON repair utility. Return ONLY a single valid JSON object matching the required schema keys.",
            userPrompt: [
              `Fix the malformed JSON below so it satisfies this validation error: ${issue}`,
              `Expected schema shape:\n${JSON.stringify(params.responseSchema)}`,
              `Malformed payload:\n${malformed}`,
            ].join("\n\n"),
            maxOutputTokens: params.maxOutputTokens,
            temperature: 0,
            jsonMode: true,
            timeoutMs: this.resolveTimeoutMs("repair"),
          });
          repairUsage = repair.usage;
          return repair.text;
        }
      );

      return {
        data,
        model: first.model,
        usage: addTokenUsage(first.usage, repairUsage),
      };
    };

    try {
      const res = await invokeModel(primaryModel);
      return { ...res, fallbackUsed: false };
    } catch (err) {
      const classified =
        err instanceof GeminiPipelineError
          ? err
          : new GeminiPipelineError(
              "UNKNOWN_ERROR",
              err instanceof Error ? err.message : String(err),
              true
            );

      if (
        this.models.fallback !== primaryModel &&
        isRetryableWithFallback(classified)
      ) {
        const fallbackRes = await invokeModel(this.models.fallback);
        return { ...fallbackRes, fallbackUsed: true };
      }

      throw classified;
    }
  }

  async generateGroundedResearch(
    params: GroundedResearchParams
  ): Promise<GroundedResearchResult> {
    const primaryModel = this.models.fast;
    const web = await fetchLiveWebSources(
      params.searchQueries ?? [],
      params.region ?? "ID",
      params.fallbackTopic
    );
    const hasWebSources = web.sources.length > 0;

    const userPrompt = hasWebSources
      ? [
          params.userPrompt,
          ``,
          `## Retrieved Live Web Sources (${web.provider === "tavily" ? "Tavily Search" : "Google News Live RSS"})`,
          web.contextText,
          ``,
          `Synthesize a concise bulleted Fact Brief anchored to these live sources [S1..S${web.sources.length}] alongside established ID/SG property rules. Cite [S1], [S2], etc. accurately and do NOT invent URLs or unverified statistics.`,
        ].join("\n")
      : `${params.userPrompt}\n\nNote: Live search returned 0 results; synthesize accurate, conservative Indonesia/Singapore property fundamentals and explicitly avoid inventing URLs or unverified statistics.`;

    const mappedMode: GroundingMode =
      !hasWebSources
        ? "ungrounded"
        : web.provider === "tavily"
          ? "tavily"
          : "rss_snippets";

    const invokeBrief = async (modelName: string) =>
      this.callChatCompletion({
        model: modelName,
        systemPrompt: params.systemPrompt,
        userPrompt,
        maxOutputTokens: params.maxOutputTokens,
        temperature: 0.2,
        jsonMode: false,
        timeoutMs: this.resolveTimeoutMs("fast"),
      });

    try {
      const res = await invokeBrief(primaryModel);
      return {
        factBrief: res.text.trim(),
        sources: web.sources,
        groundingMode: mappedMode,
        model: res.model,
        fallbackUsed: !hasWebSources,
        usage: res.usage,
      };
    } catch (err) {
      const classified =
        err instanceof GeminiPipelineError
          ? err
          : new GeminiPipelineError(
              "UNKNOWN_ERROR",
              err instanceof Error ? err.message : String(err),
              true
            );

      if (
        this.models.fallback !== primaryModel &&
        isRetryableWithFallback(classified)
      ) {
        const fallbackRes = await invokeBrief(this.models.fallback);
        return {
          factBrief: fallbackRes.text.trim(),
          sources: web.sources,
          groundingMode: mappedMode,
          model: fallbackRes.model,
          fallbackUsed: !hasWebSources,
          usage: fallbackRes.usage,
        };
      }

      throw classified;
    }
  }
}
