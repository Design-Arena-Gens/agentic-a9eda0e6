export const VEO_API_ROOT = "https://generativelanguage.googleapis.com/v1beta";
const VEO_MODEL = "veo-3.1";

export const VEO_GENERATE_URL = `${VEO_API_ROOT}/models/${VEO_MODEL}:generateVideo`;
export const VEO_OPERATION_URL = `${VEO_API_ROOT}/operations`;

interface VeoGenerationPayload {
  prompt: string;
  negativePrompt?: string;
  durationSeconds: number;
  aspectRatio: string;
  cameraMove?: string;
  lighting?: string;
  colorProfile?: string;
  guidanceScale?: number;
  seed?: number;
  output?: {
    resolution?: string;
    format?: string;
  };
}

export type VeoPipelineStatus =
  | "queued"
  | "generating"
  | "rendering"
  | "succeeded"
  | "failed";

export interface NormalisedVeoOperation {
  status: VeoPipelineStatus;
  stage?: string | null;
  progress?: number | null;
  etaSeconds?: number | null;
  videoUrl?: string | null;
  videoBase64?: string | null;
  error?: string | null;
  nextPollMs?: number | null;
}

export function buildVeoRequestBody(payload: VeoGenerationPayload) {
  const textPrompts: Array<{ text: string; weight: number }> = [];

  if (payload.prompt) {
    textPrompts.push({
      text: payload.prompt,
      weight: 1,
    });
  }

  if (payload.negativePrompt) {
    textPrompts.push({
      text: payload.negativePrompt,
      weight: -1,
    });
  }

  return {
    prompt: payload.prompt,
    negative_prompt: payload.negativePrompt,
    video_config: {
      duration_seconds: payload.durationSeconds,
      aspect_ratio: payload.aspectRatio,
      quality: payload.output?.resolution ?? "7680x4320",
      camera_motion: payload.cameraMove,
      lighting_style: payload.lighting,
      color_profile: payload.colorProfile,
      guidance_scale: payload.guidanceScale,
      seed: payload.seed,
    },
    output: {
      mime_type: "video/mp4",
      resolution: payload.output?.resolution ?? "7680x4320",
      container: payload.output?.format ?? "mp4",
    },
    metadata: {
      requested_at: new Date().toISOString(),
      transport: "nextjs-app-router",
      client: "agentic-a9eda0e6",
    },
    text_prompts: textPrompts,
  };
}

type JSONRecord = Record<string, unknown>;

function asRecord(value: unknown): JSONRecord {
  if (typeof value === "object" && value !== null) {
    return value as JSONRecord;
  }
  return {};
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normaliseVeoOperation(raw: unknown): NormalisedVeoOperation {
  const data = asRecord(raw);
  const response = asRecord(data["response"]);
  const result = asRecord(data["result"]);
  const metadata = asRecord(data["metadata"] ?? asRecord(response["metadata"]));
  const responseVideo = asRecord(response["video"]);
  const resultVideo = asRecord(result["video"]);

  const statusCandidates: Array<string | undefined> = [
    asString(data["status"]),
    asString(data["state"]),
    asString(metadata["status"]),
    asString(metadata["stage"]),
  ];

  const statusField = statusCandidates.find(Boolean);

  const progress =
    asNumber(asRecord(metadata["progress"])["percent"]) ??
    asNumber(metadata["progressPercent"]) ??
    asNumber(metadata["progress"]) ??
    asNumber(data["progress"]);

  const etaSeconds =
    asNumber(metadata["etaSeconds"]) ??
    asNumber(metadata["eta_seconds"]) ??
    asNumber(metadata["estimated_time_remaining"]) ??
    asNumber(metadata["estimatedSeconds"]) ??
    asNumber(data["etaSeconds"]);

  const stage =
    asString(metadata["stage"]) ??
    asString(metadata["phase"]) ??
    asString(metadata["currentStage"]) ??
    asString(data["stage"]) ??
    asString(data["stateDescription"]) ??
    statusField ??
    null;

  const failure = Boolean(data["error"]);
  const statusString = statusField?.toLowerCase?.() ?? "";
  const succeeded =
    data["done"] === true ||
    statusField === "SUCCEEDED" ||
    data["state"] === "SUCCEEDED" ||
    data["status"] === "COMPLETED" ||
    data["status"] === "SUCCEEDED";

  let status: VeoPipelineStatus = "queued";

  if (failure) {
    status = "failed";
  } else if (succeeded) {
    status = "succeeded";
  } else if (statusString.includes("render")) {
    status = "rendering";
  } else if (
    statusString.includes("queued") ||
    statusString.includes("pending")
  ) {
    status = "queued";
  } else {
    status = "generating";
  }

  const videoUrl: string | null =
    asString(responseVideo["download_uri"]) ??
    asString(responseVideo["downloadUrl"]) ??
    asString(responseVideo["uri"]) ??
    asString(response["videoUrl"]) ??
    asString(response["assetUri"]) ??
    asString(resultVideo["uri"]) ??
    asString(result["videoUrl"]) ??
    null;

  const videoBase64: string | null =
    asString(responseVideo["bytes_base64"]) ??
    asString(responseVideo["bytesBase64"]) ??
    asString(responseVideo["base64"]) ??
    asString(resultVideo["bytesBase64"]) ??
    asString(asRecord(data["video"])["bytesBase64"]) ??
    null;

  const recommendedPollMs: number | null =
    asNumber(metadata["recommendedPollMs"]) ??
    asNumber(metadata["recommended_poll_ms"]) ??
    asNumber(metadata["recommended_poll_millis"]);

  const errorPayload = asRecord(data["error"]);

  return {
    status,
    stage,
    progress: progress ?? (succeeded ? 100 : null),
    etaSeconds,
    videoUrl,
    videoBase64,
    error:
      asString(errorPayload["message"]) ??
      asString(data["error"]) ??
      asString(response["error"]) ??
      asString(data["statusMessage"]) ??
      null,
    nextPollMs: recommendedPollMs,
  };
}

export function resolveOperationPath(operationId: string) {
  if (!operationId) return "";
  if (
    operationId.startsWith("operations/") ||
    operationId.startsWith("projects/")
  ) {
    return operationId;
  }
  return `operations/${operationId}`;
}
