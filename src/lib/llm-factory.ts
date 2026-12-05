import { GeminiLlmClient, GeminiPipelineError, type LlmClient } from "@/lib/gemini";
import { OpenRouterLlmClient } from "@/lib/openrouter";

export type LlmProvider = "auto" | "gemini" | "openrouter";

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

  // Auto-detect: prefer OpenRouter if configured, otherwise Gemini
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    return { provider: "openrouter", client: new OpenRouterLlmClient() };
  }

  if (process.env.GEMINI_API_KEY?.trim()) {
    return { provider: "gemini", client: new GeminiLlmClient() };
  }

  throw new GeminiPipelineError(
    "MISSING_API_KEY",
    "Neither OPENROUTER_API_KEY nor GEMINI_API_KEY is configured. Add one in .env.local or use Demo Mode to explore pre-generated quizzes.",
    true
  );
}
