import { NextResponse } from "next/server";
import { z } from "zod";
import {
  VEO_GENERATE_URL,
  buildVeoRequestBody,
  normaliseVeoOperation,
} from "@/lib/veo";

const requestSchema = z.object({
  prompt: z.string().min(8),
  negativePrompt: z.string().optional(),
  durationSeconds: z.number().min(1).max(120),
  aspectRatio: z.string(),
  cameraMove: z.string().optional(),
  lighting: z.string().optional(),
  colorProfile: z.string().optional(),
  guidanceScale: z.number().optional(),
  seed: z.number().optional(),
  output: z
    .object({
      resolution: z.string().optional(),
      format: z.string().optional(),
    })
    .optional(),
});

export async function POST(request: Request) {
  const apiKey = process.env.GOOGLE_VEO_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Missing GOOGLE_VEO_API_KEY. Configure it in your environment or Vercel project variables.",
      },
      { status: 500 }
    );
  }

  let payload: unknown;

  try {
    payload = await request.json();
  } catch (error) {
    return NextResponse.json(
      { error: "Invalid JSON payload.", details: String(error) },
      { status: 400 }
    );
  }

  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Request validation failed.",
        details: parsed.error.flatten(),
      },
      { status: 422 }
    );
  }

  const body = buildVeoRequestBody(parsed.data);

  try {
    const response = await fetch(`${VEO_GENERATE_URL}?key=${apiKey}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const result = await response.json();

    if (!response.ok) {
      const errorMessage: string =
        result?.error?.message ??
        result?.message ??
        "Veo rejected the generation request.";

      return NextResponse.json(
        {
          error: errorMessage,
          details: result,
        },
        { status: response.status }
      );
    }

    const normalised = normaliseVeoOperation(result);
    const operationId: string | null =
      result?.operation?.name ??
      result?.name ??
      result?.operationId ??
      result?.operationName ??
      null;

    return NextResponse.json(
      {
        operationId,
        videoUrl: normalised.videoUrl,
        videoBase64: normalised.videoBase64,
        progress: normalised.progress,
        etaSeconds: normalised.etaSeconds,
        nextPollMs: normalised.nextPollMs,
        raw: result,
      },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: "Failed to call Google Veo API.",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
