import {
  GeminiLlmClient,
  GeminiPipelineError,
  type GroundedResearchParams,
  type GroundedResearchResult,
  type LlmClient,
  type ModelTier,
  type StructuredJsonParams,
  type StructuredJsonResult,
} from "@/lib/gemini";
import { OpenRouterLlmClient } from "@/lib/openrouter";

export type LlmProvider = "auto" | "gemini" | "openrouter";

export function describeCriticStrategy(
  provider: "gemini" | "openrouter"
): string {
  if (provider === "openrouter") {
    return "Cross-family critique in OpenRouter mode (Baidu ERNIE 5.5 Flash generator audited by NVIDIA Nemotron 3.5 Super critic).";
  }
  return "Dual-model separation in Gemini mode (Gemini 4 Hydrogen generator audited by Gemini 3.5 Flash Lite critic).";
}

function shouldFailover(err: unknown): boolean {
  const code =
    err instanceof GeminiPipelineError
      ? err.code
      : typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";
  return (
    code === "RATE_LIMIT" ||
    code === "MODEL_NOT_FOUND" ||
    code === "UNKNOWN_ERROR"
  );
}

/**
 * Wraps a primary LlmClient (OpenRouter) and a secondary LlmClient (Gemini)
 * when LLM_PROVIDER=auto and both API keys are configured. On 429 rate-limit
 * or upstream unavailability, transparently fails over to secondary and keeps
 * subsequent steps on secondary for the remainder of the run.
 */
export class FailoverLlmClient implements LlmClient {
  private switchedToSecondary = false;

  constructor(
    private readonly primary: LlmClient,
    private readonly secondary: LlmClient
  ) {}

  getModelForTier(tier: ModelTier): string {
    return this.switchedToSecondary
      ? this.secondary.getModelForTier(tier)
      : this.primary.getModelForTier(tier);
  }

  async generateStructuredJson<T>(
    params: StructuredJsonParams<T>
  ): Promise<StructuredJsonResult<T>> {
    if (this.switchedToSecondary) {
      const res = await this.secondary.generateStructuredJson(params);
      return { ...res, fallbackUsed: true };
    }

    try {
      return await this.primary.generateStructuredJson(params);
    } catch (err) {
      if (!shouldFailover(err)) {
        throw err;
      }
      this.switchedToSecondary = true;
      const res = await this.secondary.generateStructuredJson(params);
      return { ...res, fallbackUsed: true };
    }
  }

  async generateGroundedResearch(
    params: GroundedResearchParams
  ): Promise<GroundedResearchResult> {
    if (this.switchedToSecondary) {
      const res = await this.secondary.generateGroundedResearch(params);
      return { ...res, fallbackUsed: true };
    }

    try {
      return await this.primary.generateGroundedResearch(params);
    } catch (err) {
      if (!shouldFailover(err)) {
        throw err;
      }
      this.switchedToSecondary = true;
      const res = await this.secondary.generateGroundedResearch(params);
      return { ...res, fallbackUsed: true };
    }
  }
}

export function createLlmClient(preferredProvider?: LlmProvider): {
  provider: "gemini" | "openrouter";
  client: LlmClient;
} {
  const envProvider = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const requested: LlmProvider =
    preferredProvider && preferredProvider !== "auto"
      ? preferredProvider
      : envProvider === "openrouter" || envProvider === "gemini"
        ? envProvider
        : "auto";

  if (requested === "openrouter") {
    return { provider: "openrouter", client: new OpenRouterLlmClient() };
  }

  if (requested === "gemini") {
    return { provider: "gemini", client: new GeminiLlmClient() };
  }

  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

  // Auto-detect: if both keys exist, use OpenRouter with automatic Gemini failover on 429
  if (hasOpenRouter && hasGemini) {
    return {
      provider: "openrouter",
      client: new FailoverLlmClient(
        new OpenRouterLlmClient(),
        new GeminiLlmClient()
      ),
    };
  }

  if (hasOpenRouter) {
    return { provider: "openrouter", client: new OpenRouterLlmClient() };
  }

  if (hasGemini) {
    return { provider: "gemini", client: new GeminiLlmClient() };
  }

  throw new GeminiPipelineError(
    "MISSING_API_KEY",
    "Neither OPENROUTER_API_KEY nor GEMINI_API_KEY is configured. Add one in .env.local or use Demo Mode to explore pre-generated quizzes.",
    true
  );
}
