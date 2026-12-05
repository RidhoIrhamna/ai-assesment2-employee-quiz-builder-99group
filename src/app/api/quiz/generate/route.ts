import { NextResponse } from "next/server";
import { z } from "zod";
import { classifyGeminiError } from "@/lib/gemini";
import { createLlmClient } from "@/lib/llm-factory";
import { runQuizPipeline } from "@/lib/pipeline";
import { getSampleById } from "@/lib/samples";
import { QuizRequestSchema, type PipelineEvent } from "@/schemas/quiz";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GenerateBodySchema = z.object({
  mode: z.enum(["demo", "live"]).default("demo"),
  provider: z.enum(["auto", "gemini", "openrouter"]).optional().default("auto"),
  sampleId: z.string().optional(),
  instantReplay: z.boolean().optional().default(false),
  topic: z.string().optional().default(""),
  role: z
    .enum(["agent_sales", "product_tech", "operations_trust", "marketing_growth"])
    .optional()
    .default("agent_sales"),
  region: z.enum(["ID", "SG", "ID_SG"]).optional().default("ID"),
  difficulty: z
    .enum(["Foundational", "Intermediate", "Advanced"])
    .optional()
    .default("Intermediate"),
  questionCount: z.coerce.number().int().min(5).max(10).optional().default(6),
});

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function encodeSse(event: PipelineEvent): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

export async function POST(req: Request) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsedBody = GenerateBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: "Invalid request parameters.",
        details: parsedBody.error.flatten(),
      },
      { status: 400 }
    );
  }

  const body = parsedBody.data;

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: PipelineEvent) => {
        controller.enqueue(encodeSse(event));
      };

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(heartbeat);
        }
      }, 6000);

      try {
        if (body.mode === "demo") {
          const sample = getSampleById(body.sampleId);
          const result = sample.result;
          const delayMs = body.instantReplay ? 0 : 260;

          for (const stepTrace of result.steps) {
            send({
              type: "step:start",
              step: stepTrace.step,
              label:
                stepTrace.step === "planner"
                  ? "Step 1: Domain Guardrail & Curriculum Planner"
                  : stepTrace.step === "grounder"
                    ? "Step 2: Live Google Search Grounding"
                    : stepTrace.step === "generator"
                      ? "Step 3: Bloom-Mapped Quiz Generator"
                      : stepTrace.step === "critic"
                        ? "Step 4: LLM-as-a-Judge Quality Gate"
                        : "Targeted Repair Loop (Max 1x)",
              model: stepTrace.model,
              tier: stepTrace.tier,
            });
            if (delayMs > 0) await sleep(delayMs);

            send({
              type: "step:complete",
              trace: stepTrace,
              planner: stepTrace.step === "planner" ? result.plan : undefined,
            });

            if (stepTrace.step === "grounder") {
              send({
                type: "grounding:sources",
                grounding: result.grounding,
              });
            }

            if (stepTrace.step === "critic") {
              send({
                type: "critic:review",
                phase: "initial",
                report: result.initialCritic,
                failingIds: result.initialCritic.audits
                  .filter((a) => !a.passed)
                  .map((a) => a.questionId),
              });
            }

            if (stepTrace.step === "patcher" && result.patches.length > 0) {
              send({
                type: "patch:applied",
                patches: result.patches,
              });
              send({
                type: "critic:review",
                phase: "final",
                report: result.finalCritic,
                failingIds: result.finalCritic.audits
                  .filter((a) => !a.passed)
                  .map((a) => a.questionId),
              });
            }
          }

          send({ type: "quiz:ready", result });
          controller.close();
          return;
        }

        // LIVE MODE
        const validatedRequest = QuizRequestSchema.safeParse({
          topic: body.topic,
          role: body.role,
          region: body.region,
          difficulty: body.difficulty,
          questionCount: body.questionCount,
        });

        if (!validatedRequest.success) {
          send({
            type: "pipeline:error",
            code: "INVALID_REQUEST",
            message:
              validatedRequest.error.issues[0]?.message ||
              "Please enter a valid property topic.",
            suggestDemoMode: false,
          });
          controller.close();
          return;
        }

        const { client: llmClient } = createLlmClient(body.provider);
        await runQuizPipeline(validatedRequest.data, llmClient, send);
      } catch (err) {
        const classified = classifyGeminiError(err);
        send({
          type: "pipeline:error",
          code: classified.code,
          message: classified.message,
          suggestDemoMode: classified.suggestDemoMode,
        });
      } finally {
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  const failoverEnabled =
    Boolean(process.env.OPENROUTER_API_KEY?.trim()) &&
    Boolean(process.env.GEMINI_API_KEY?.trim());

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-LLM-Failover": failoverEnabled ? "enabled" : "disabled",
    },
  });
}
