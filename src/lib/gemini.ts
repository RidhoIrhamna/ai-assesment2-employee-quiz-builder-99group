import { GoogleGenAI, type Schema } from "@google/genai";
import type { z } from "zod";
import type { TargetRegion } from "@/lib/domain";
import { fetchLiveWebSources } from "@/lib/web-search";
import type {
  GroundedSource,
  GroundingMode,
  PipelineErrorCode,
  TokenUsage,
} from "@/schemas/quiz";

export type ModelTier = "fast" | "reasoning" | "critic";

export interface ModelConfig {
  fast: string;
  reasoning: string;
  critic: string;
  fallback: string;
}

export function resolveModelConfig(): ModelConfig {
  const fast = process.env.GEMINI_FAST_MODEL?.trim() || "gemini-3.5-flash-lite";
  const reasoning =
    process.env.GEMINI_REASONING_MODEL?.trim() || "gemini-4-hydrogen";
  const critic = process.env.GEMINI_CRITIC_MODEL?.trim() || fast;
  const fallback = process.env.GEMINI_FALLBACK_MODEL?.trim() || fast;

  return { fast, reasoning, critic, fallback };
}

export function supportsThinkingBudget(modelName: string): boolean {
  return !modelName.toLowerCase().includes("lite");
}

export class GeminiPipelineError extends Error {
  public readonly code: PipelineErrorCode;
  public readonly suggestDemoMode: boolean;

  constructor(
    code: PipelineErrorCode,
    message: string,
    suggestDemoMode = true
  ) {
    super(message);
    this.name = "GeminiPipelineError";
    this.code = code;
    this.suggestDemoMode = suggestDemoMode;
  }
}

export interface StructuredJsonParams<T> {
  tier: ModelTier;
  systemPrompt: string;
  userPrompt: string;
  responseSchema: Schema;
  zodSchema: z.ZodType<T>;
  maxOutputTokens: number;
  temperature?: number;
}

export interface StructuredJsonResult<T> {
  data: T;
  model: string;
  fallbackUsed: boolean;
  usage: TokenUsage;
}

export interface GroundedResearchParams {
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens: number;
  searchQueries?: string[];
  region?: TargetRegion;
  fallbackTopic?: string;
}

export interface GroundedResearchResult {
  factBrief: string;
  sources: GroundedSource[];
  groundingMode?: GroundingMode;
  model: string;
  fallbackUsed: boolean;
  usage: TokenUsage;
}

export interface LlmClient {
  getModelForTier(tier: ModelTier): string;
  generateStructuredJson<T>(
    params: StructuredJsonParams<T>
  ): Promise<StructuredJsonResult<T>>;
  generateGroundedResearch(
    params: GroundedResearchParams
  ): Promise<GroundedResearchResult>;
}

/**
 * Strips markdown code fences and trims whitespace around JSON payloads.
 */
export function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function extractUsageMetadata(usageMetadata?: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
}): TokenUsage {
  const promptTokens = usageMetadata?.promptTokenCount ?? 0;
  const candidatesTokens = usageMetadata?.candidatesTokenCount ?? 0;
  const totalTokens =
    usageMetadata?.totalTokenCount ?? promptTokens + candidatesTokens;

  return { promptTokens, candidatesTokens, totalTokens };
}

export function addTokenUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    candidatesTokens: a.candidatesTokens + b.candidatesTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

export function classifyGeminiError(err: unknown): GeminiPipelineError {
  if (err instanceof GeminiPipelineError) {
    return err;
  }

  const msg =
    err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown Gemini API error";
  const lower = msg.toLowerCase();

  if (
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return new GeminiPipelineError(
      "RATE_LIMIT",
      "Gemini API rate limit or quota reached (429). Switch to Demo Mode to explore the full quiz & trace immediately, or retry in a moment.",
      true
    );
  }

  if (
    lower.includes("401") ||
    lower.includes("403") ||
    lower.includes("api_key_invalid") ||
    lower.includes("permission_denied") ||
    lower.includes("unauthorized")
  ) {
    return new GeminiPipelineError(
      "AUTH_ERROR",
      "Gemini API key was rejected or lacks permission for this model. Check GEMINI_API_KEY in .env.local or use Demo Mode.",
      true
    );
  }

  if (lower.includes("404") || lower.includes("not found")) {
    return new GeminiPipelineError(
      "MODEL_NOT_FOUND",
      `Configured Gemini model was not found (${msg}). Update GEMINI_*_MODEL in .env.local or switch to Demo Mode.`,
      true
    );
  }

  return new GeminiPipelineError("UNKNOWN_ERROR", msg, true);
}

export function shouldAttemptModelFallback(err: GeminiPipelineError): boolean {
  return (
    err.code === "RATE_LIMIT" ||
    err.code === "MODEL_NOT_FOUND" ||
    err.code === "AUTH_ERROR" ||
    err.code === "UNKNOWN_ERROR"
  );
}

export function extractGroundedSources(
  groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>
): GroundedSource[] {
  if (!Array.isArray(groundingChunks) || groundingChunks.length === 0) {
    return [];
  }

  const seenUrls = new Set<string>();
  const sources: GroundedSource[] = [];

  for (const chunk of groundingChunks) {
    const uri = chunk.web?.uri?.trim();
    if (!uri) continue;
    try {
      const parsedUrl = new URL(uri);
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        continue;
      }
      if (seenUrls.has(uri)) continue;
      seenUrls.add(uri);

      const domain = parsedUrl.hostname.replace(/^www\./, "");
      const title = chunk.web?.title?.trim() || domain;
      sources.push({
        id: `S${sources.length + 1}`,
        title,
        url: uri,
        domain,
      });
    } catch {
      // Skip malformed URLs
    }
  }

  return sources.slice(0, 8);
}

/**
 * Parses raw LLM JSON text with fence stripping and optional 1x repair callback.
 */
export async function parseJsonWithRepair<T>(
  rawText: string,
  zodSchema: z.ZodType<T>,
  repairFn?: (malformedText: string, validationIssue: string) => Promise<string>
): Promise<T> {
  const tryParse = (candidate: string): { ok: true; data: T } | { ok: false; issue: string } => {
    try {
      const cleaned = stripJsonFences(candidate);
      const parsed = JSON.parse(cleaned);
      const result = zodSchema.safeParse(parsed);
      if (result.success) {
        return { ok: true, data: result.data };
      }
      return {
        ok: false,
        issue: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      };
    } catch (e) {
      return {
        ok: false,
        issue: e instanceof Error ? e.message : "Invalid JSON syntax",
      };
    }
  };

  const firstAttempt = tryParse(rawText);
  if (firstAttempt.ok) {
    return firstAttempt.data;
  }

  if (repairFn) {
    const repairedRaw = await repairFn(rawText, firstAttempt.issue);
    const secondAttempt = tryParse(repairedRaw);
    if (secondAttempt.ok) {
      return secondAttempt.data;
    }
    throw new GeminiPipelineError(
      "PARSE_ERROR",
      `Model output remained invalid after JSON repair (${secondAttempt.issue}).`,
      true
    );
  }

  throw new GeminiPipelineError(
    "PARSE_ERROR",
    `Model returned invalid structured JSON (${firstAttempt.issue}).`,
    true
  );
}

export class GeminiLlmClient implements LlmClient {
  private readonly ai: GoogleGenAI;
  private readonly models: ModelConfig;

  constructor(apiKey?: string, models?: ModelConfig) {
    const resolvedKey = apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
    if (!resolvedKey) {
      throw new GeminiPipelineError(
        "MISSING_API_KEY",
        "GEMINI_API_KEY is not configured. Add it to .env.local or use Demo Mode to explore pre-generated quizzes.",
        true
      );
    }
    this.ai = new GoogleGenAI({ apiKey: resolvedKey });
    this.models = models ?? resolveModelConfig();
  }

  getModelForTier(tier: ModelTier): string {
    return this.models[tier];
  }

  async generateStructuredJson<T>(
    params: StructuredJsonParams<T>
  ): Promise<StructuredJsonResult<T>> {
    const primaryModel = this.models[params.tier];
    const canFallback =
      params.tier === "reasoning" && this.models.fallback !== primaryModel;

    const invokeModel = async (modelName: string) => {
      const thinkingConfig = supportsThinkingBudget(modelName)
        ? { thinkingBudget: 0 }
        : undefined;

      try {
        const response = await this.ai.models.generateContent({
          model: modelName,
          contents: params.userPrompt,
          config: {
            systemInstruction: params.systemPrompt,
            responseMimeType: "application/json",
            responseSchema: params.responseSchema,
            maxOutputTokens: params.maxOutputTokens,
            temperature: params.temperature ?? 0.2,
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        });

        const text = response.text ?? "";
        const usage = extractUsageMetadata(response.usageMetadata);

        let repairUsage: TokenUsage = {
          promptTokens: 0,
          candidatesTokens: 0,
          totalTokens: 0,
        };

        const data = await parseJsonWithRepair(
          text,
          params.zodSchema,
          async (malformed, issue) => {
            const repairResp = await this.ai.models.generateContent({
              model: this.models.fast,
              contents: [
                `Fix the following malformed JSON so it strictly conforms to the required schema.`,
                `Validation error: ${issue}`,
                `Malformed payload:\n${malformed}`,
              ].join("\n\n"),
              config: {
                systemInstruction:
                  "You are a strict JSON syntax & schema repair utility. Return ONLY valid JSON matching the schema.",
                responseMimeType: "application/json",
                responseSchema: params.responseSchema,
                maxOutputTokens: params.maxOutputTokens,
                temperature: 0,
                ...(supportsThinkingBudget(this.models.fast)
                  ? { thinkingConfig: { thinkingBudget: 0 } }
                  : {}),
              },
            });
            repairUsage = extractUsageMetadata(repairResp.usageMetadata);
            return repairResp.text ?? "";
          }
        );

        return {
          data,
          model: modelName,
          usage: addTokenUsage(usage, repairUsage),
        };
      } catch (err) {
        throw classifyGeminiError(err);
      }
    };

    const runPrimary = async () => {
      if (!canFallback) {
        return invokeModel(primaryModel);
      }

      const PRIMARY_ATTEMPT_TIMEOUT_MS = 35000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          invokeModel(primaryModel),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(
                new GeminiPipelineError(
                  "UNKNOWN_ERROR",
                  `Primary model ${primaryModel} timed out after ${PRIMARY_ATTEMPT_TIMEOUT_MS}ms`,
                  true
                )
              );
            }, PRIMARY_ATTEMPT_TIMEOUT_MS);
          }),
        ]);
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    };

    try {
      const res = await runPrimary();
      return { ...res, fallbackUsed: false };
    } catch (err) {
      const classified = classifyGeminiError(err);
      if (canFallback && shouldAttemptModelFallback(classified)) {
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
    const thinkingCfg = supportsThinkingBudget(primaryModel)
      ? { thinkingConfig: { thinkingBudget: 0 } }
      : {};

    try {
      const response = await this.ai.models.generateContent({
        model: primaryModel,
        contents: params.userPrompt,
        config: {
          systemInstruction: params.systemPrompt,
          tools: [{ googleSearch: {} }],
          maxOutputTokens: params.maxOutputTokens,
          temperature: 0.2,
          ...thinkingCfg,
        },
      });

      const factBrief = (response.text ?? "").trim();
      const chunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      const sources = extractGroundedSources(chunks);
      const usage = extractUsageMetadata(response.usageMetadata);

      return {
        factBrief,
        sources,
        groundingMode: sources.length > 0 ? "rss_snippets" : "ungrounded",
        model: primaryModel,
        fallbackUsed: false,
        usage,
      };
    } catch (err) {
      const classified = classifyGeminiError(err);
      if (
        classified.code === "AUTH_ERROR" ||
        classified.code === "MISSING_API_KEY"
      ) {
        throw classified;
      }

      // Free-tier keys or lite models may lack Google Search Grounding quota/support;
      // fall back cleanly to free live web search (Tavily / zero-key Google News RSS).
      try {
        const web = await fetchLiveWebSources(
          params.searchQueries ?? [],
          params.region ?? "ID",
          params.fallbackTopic
        );
        const enrichedPrompt =
          web.sources.length > 0
            ? `${params.userPrompt}\n\n## Live Web Search Results\n${web.contextText}\n\nCite these source IDs ([S1]..[S${web.sources.length}]) inside your Fact Brief where relevant, and combine with verified ID/SG property regulatory rules.`
            : params.userPrompt;

        const fallbackResp = await this.ai.models.generateContent({
          model: primaryModel,
          contents: enrichedPrompt,
          config: {
            systemInstruction: params.systemPrompt,
            maxOutputTokens: params.maxOutputTokens,
            temperature: 0.2,
            ...thinkingCfg,
          },
        });

        const mappedMode: GroundingMode =
          web.sources.length === 0
            ? "ungrounded"
            : web.provider === "tavily"
              ? "tavily"
              : "rss_snippets";

        return {
          factBrief: (fallbackResp.text ?? "").trim(),
          sources: web.sources,
          groundingMode: mappedMode,
          model: primaryModel,
          fallbackUsed: web.sources.length === 0,
          usage: extractUsageMetadata(fallbackResp.usageMetadata),
        };
      } catch (fallbackErr) {
        throw classifyGeminiError(fallbackErr);
      }
    }
  }
}
