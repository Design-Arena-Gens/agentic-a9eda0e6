"use client";

import clsx from "clsx";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

const DEFAULT_POLL_INTERVAL =
  Number(process.env.NEXT_PUBLIC_VEO_POLL_INTERVAL ?? 6000) || 6000;

const generatorSchema = z.object({
  prompt: z
    .string()
    .min(12, "Craft a richer narrative prompt (at least 12 characters).")
    .max(1200, "Prompt too long. Keep it under 1200 characters."),
  negativePrompt: z
    .string()
    .max(600, "Negative prompt must be under 600 characters.")
    .optional()
    .default(""),
  durationSeconds: z.coerce
    .number()
    .int()
    .min(1, "Minimum duration is 1 second.")
    .max(18, "Veo currently caps at 18 seconds per generation."),
  aspectRatio: z.enum(["16:9", "9:16", "1:1", "21:9", "4:3"]),
  cameraMove: z
    .string()
    .min(2, "Select a camera system to guide Veo's motion design."),
  lighting: z
    .string()
    .min(2, "Choose a lighting palette to anchor the scene."),
  colorProfile: z
    .string()
    .min(2, "Select a color profile or LUT to stylize the output."),
  guidanceScale: z.coerce
    .number()
    .min(0, "Guidance scale cannot be negative.")
    .max(30, "Guidance scale cannot exceed 30."),
  seed: z
    .union([z.string(), z.number(), z.undefined()])
    .optional()
    .transform((value) => {
      if (value === undefined || value === "") return undefined;
      const numeric = typeof value === "number" ? value : Number(value);
      return Number.isFinite(numeric) ? Math.round(numeric) : undefined;
    }),
});

type GeneratorFormValues = z.input<typeof generatorSchema>;
type SanitisedGenerationValues = z.output<typeof generatorSchema>;

type JobEventStatus = "pending" | "active" | "completed" | "error";

interface JobEvent {
  label: string;
  status: JobEventStatus;
  timestamp: number;
  message?: string;
}

type JobLifecycle =
  | "idle"
  | "submitting"
  | "queued"
  | "generating"
  | "rendering"
  | "succeeded"
  | "failed";

interface JobState {
  status: JobLifecycle;
  events: JobEvent[];
  operationId?: string;
  etaSeconds?: number | null;
  progress?: number | null;
  videoUrl?: string | null;
  videoBase64?: string | null;
  error?: string | null;
  startedAt?: number;
  updatedAt?: number;
}

interface PollingResponse {
  status: JobLifecycle;
  stage?: string | null;
  progress?: number | null;
  etaSeconds?: number | null;
  videoUrl?: string | null;
  videoBase64?: string | null;
  error?: string | null;
  nextPollMs?: number | null;
}

const aspectRatios = [
  {
    value: "16:9",
    label: "16:9 — Widescreen 8K",
    descriptor: "Best for cinematic delivery and UHD mastering.",
  },
  {
    value: "21:9",
    label: "21:9 — Ultra Panavision",
    descriptor: "Immersive scope ideal for trailers and hero banners.",
  },
  {
    value: "9:16",
    label: "9:16 — Vertical Master",
    descriptor: "Optimized for mobile storytelling & social media.",
  },
  {
    value: "1:1",
    label: "1:1 — Square Format",
    descriptor: "Perfect for loop-based experiences & art drops.",
  },
  {
    value: "4:3",
    label: "4:3 — Classic Academy",
    descriptor: "Nostalgic, documentary-leaning compositions.",
  },
] as const;

const cameraMoves = [
  {
    value: "dynamic-dolly",
    label: "Dynamic Dolly",
    summary: "Slow-moving dolly glide with precision rack focus moments.",
  },
  {
    value: "aerial-drift",
    label: "Aerial Drift",
    summary:
      "High-altitude drone choreography with parallax sweeps and rolls.",
  },
  {
    value: "steadicam-prowl",
    label: "Steadicam Prowl",
    summary: "Human-height tracking shots that hug the subject in motion.",
  },
  {
    value: "orbital-reveal",
    label: "Orbital Reveal",
    summary: "Full 360º orbit that resolves into a hero reveal shot.",
  },
  {
    value: "handheld-organic",
    label: "Handheld Organic",
    summary: "Textured handheld feel with cinematic stabilization passes.",
  },
] as const;

const lightingLooks = [
  {
    value: "noir-volumetric",
    label: "Noir Volumetric",
    summary: "Raking shafts, deep shadows, volumetric atmosphere.",
  },
  {
    value: "dusk-goldenhour",
    label: "Golden Hour Dusk",
    summary: "Sunset warmth with long dynamic shadows mid-toned highlights.",
  },
  {
    value: "rainy-neon",
    label: "Rain SFX & Neon",
    summary: "Moody precipitation with reflective neon palette.",
  },
  {
    value: "studio-specular",
    label: "Studio Specular",
    summary: "High-key studios with precise rim lights and haze.",
  },
  {
    value: "cosmic-bioluminescent",
    label: "Cosmic Bioluminescent",
    summary: "Alien-grade glows layered with subsurface scattering.",
  },
] as const;

const colorProfiles = [
  {
    value: "kodak-2383",
    label: "Kodak 2383 Film LUT",
    summary: "Rich contrast, cinematic halation, preserved highlight roll-off.",
  },
  {
    value: "arri-logc",
    label: "ARRI Log-C Vision",
    summary: "High dynamic range map with natural skintones.",
  },
  {
    value: "bleach-bypass",
    label: "Bleach Bypass",
    summary: "Crunchy silver retention aesthetic, desaturated intensity.",
  },
  {
    value: "teal-orange-blockbuster",
    label: "Teal & Orange Blockbuster",
    summary: "Audience-favorite blockbuster palette with cinematic contrast.",
  },
  {
    value: "monochrome-carbon",
    label: "Monochrome Carbon",
    summary: "Deep matte blacks with metallic highlights, zero chroma.",
  },
] as const;

const cinematicPresets = [
  {
    id: "nebula-rain",
    title: "Neo Tokyo Rain Scene",
    prompt:
      "An 8K ultra-realistic night-time fly-through of a neon-soaked Tokyo street in heavy rain. Cinematic shallow depth of field, reflective puddles, pedestrians with umbrellas, volumetric fog catching the neon signage. Camera eases downward into an alleyway revealing a holographic dragon billboard igniting the sky.",
    negativePrompt:
      "cartoon, low-resolution, low-poly, jitter, aliasing, compression artifacts, washed out colors",
    aspectRatio: "21:9" as const,
    cameraMove: "aerial-drift" as const,
    lighting: "rainy-neon" as const,
    colorProfile: "teal-orange-blockbuster" as const,
  },
  {
    id: "arctic-summit",
    title: "Arctic Summit Reveal",
    prompt:
      "A cinematic dawn shot of an expedition team summiting a crystalline arctic ridge. Lens flares glisten as the sun breaks the horizon, snow particulates swirl in slow motion, camera orbits to reveal the expansive tundra valley below.",
    negativePrompt:
      "fogged lens, shaky cam, low detail textures, washed colors, noisy shadows",
    aspectRatio: "16:9" as const,
    cameraMove: "orbital-reveal" as const,
    lighting: "dusk-goldenhour" as const,
    colorProfile: "arri-logc" as const,
  },
  {
    id: "quantum-lab",
    title: "Quantum Core Activation",
    prompt:
      "Interior of a futuristic quantum research lab as a massive energy core powers on. Robotic arms align crystalline structures, cascading light beams refract through glass conduits. Camera dolly pushes through layered machinery towards the pulsing reactor heart.",
    negativePrompt:
      "cartoon, flat lighting, low contrast, empty room, messy composition",
    aspectRatio: "16:9" as const,
    cameraMove: "dynamic-dolly" as const,
    lighting: "studio-specular" as const,
    colorProfile: "kodak-2383" as const,
  },
] as const;

const defaultJobState: JobState = {
  status: "idle",
  events: [],
  operationId: undefined,
  etaSeconds: null,
  progress: null,
  videoUrl: null,
  videoBase64: null,
  error: null,
  startedAt: undefined,
  updatedAt: undefined,
};

function formatEventTime(timestamp: number) {
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(timestamp));
}

function secondsToEtaLabel(seconds?: number | null) {
  if (!seconds && seconds !== 0) return null;
  if (seconds < 60) {
    return `${Math.max(1, Math.round(seconds))}s remaining`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}m ${secs.toString().padStart(2, "0")}s remaining`;
}

function buildSubmitPayload(
  values: SanitisedGenerationValues
): Record<string, unknown> {
  return {
    prompt: values.prompt.trim(),
    negativePrompt: values.negativePrompt?.trim()
      ? values.negativePrompt.trim()
      : undefined,
    durationSeconds: values.durationSeconds,
    aspectRatio: values.aspectRatio,
    cameraMove: values.cameraMove,
    lighting: values.lighting,
    colorProfile: values.colorProfile,
    guidanceScale: Number(values.guidanceScale.toFixed(2)),
    seed: values.seed,
    output: {
      resolution: values.aspectRatio === "21:9" ? "8320x3584" : "7680x4320",
      format: "mp4",
    },
  };
}

export default function Home() {
  const [job, setJob] = useState<JobState>(defaultJobState);
  const [pollInterval, setPollInterval] = useState<number>(DEFAULT_POLL_INTERVAL);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<GeneratorFormValues>({
    resolver: zodResolver(generatorSchema),
    defaultValues: {
      prompt: "",
      negativePrompt: "",
      durationSeconds: 8,
      aspectRatio: "16:9",
      cameraMove: "dynamic-dolly",
      lighting: "dusk-goldenhour",
      colorProfile: "kodak-2383",
      guidanceScale: 14,
      seed: "",
    },
    mode: "onBlur",
  });

  const watchedDuration = watch("durationSeconds");
  const duration =
    typeof watchedDuration === "number"
      ? watchedDuration
      : Number(watchedDuration ?? 0) || 0;

  const watchedGuidance = watch("guidanceScale");
  const guidance =
    typeof watchedGuidance === "number"
      ? watchedGuidance
      : Number(watchedGuidance ?? 0) || 0;

  const resetJob = useCallback(() => {
    setJob(defaultJobState);
    setPollInterval(DEFAULT_POLL_INTERVAL);
    setObjectUrl((current) => {
      if (current && current.startsWith("blob:")) {
        URL.revokeObjectURL(current);
      }
      return null;
    });
  }, []);

  const kickOffJob = useCallback((message: string) => {
    const timestamp = Date.now();
    setJob({
      status: "submitting",
      events: [
        {
          label: "Dispatching prompt to Veo 3.1",
          status: "active",
          timestamp,
          message,
        },
      ],
      operationId: undefined,
      etaSeconds: null,
      progress: null,
      videoUrl: null,
      videoBase64: null,
      error: null,
      startedAt: timestamp,
      updatedAt: timestamp,
    });
  }, []);

  useEffect(() => {
    if (!job.videoBase64) {
      setObjectUrl((current) => {
        if (current && current.startsWith("blob:")) {
          URL.revokeObjectURL(current);
        }
        return job.videoUrl ?? null;
      });
      return;
    }

    try {
      const byteCharacters = atob(job.videoBase64);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i += 1) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const blob = new Blob([new Uint8Array(byteNumbers)], {
        type: "video/mp4",
      });
      const blobUrl = URL.createObjectURL(blob);
      setObjectUrl((current) => {
        if (current && current.startsWith("blob:")) {
          URL.revokeObjectURL(current);
        }
        return blobUrl;
      });
    } catch (error) {
      console.error("Failed to derive playback asset", error);
    }
  }, [job.videoBase64, job.videoUrl]);

  useEffect(() => {
    if (!job.operationId) return;
    if (job.status === "succeeded" || job.status === "failed") return;

    let cancelled = false;

    const poll = async () => {
      try {
        const response = await fetch(
          `/api/status?operationId=${encodeURIComponent(job.operationId!)}`
        );
        const data: PollingResponse = await response.json();

        if (!response.ok) {
          throw new Error(
            (data?.error as string | undefined) ??
              "Failed to fetch generation status."
          );
        }

        if (cancelled) return;

        setJob((prev) => {
          if (prev.operationId !== job.operationId) return prev;

          const timestamp = Date.now();
          const nextStatus =
            data.status === "submitting" ? "queued" : data.status;

          const alreadyCompleted =
            prev.status === "succeeded" || prev.status === "failed";
          if (alreadyCompleted) {
            return prev;
          }

          const events = [...prev.events];
          if (data.stage) {
            events.push({
              label: data.stage,
              status:
                nextStatus === "failed"
                  ? "error"
                  : nextStatus === "succeeded"
                  ? "completed"
                  : "active",
              timestamp,
              message: secondsToEtaLabel(data.etaSeconds) ?? undefined,
            });
          }

          return {
            ...prev,
            status: nextStatus,
            updatedAt: timestamp,
            events,
            progress: data.progress ?? prev.progress,
            etaSeconds: data.etaSeconds ?? prev.etaSeconds,
            videoUrl: data.videoUrl ?? prev.videoUrl,
            videoBase64: data.videoBase64 ?? prev.videoBase64,
            error: data.error ?? null,
          };
        });

        if (data.nextPollMs) {
          setPollInterval(Math.max(3000, data.nextPollMs));
        }

        if (
          data.status === "succeeded" ||
          data.status === "failed" ||
          data.videoUrl ||
          data.videoBase64
        ) {
          cancelled = true;
        }
      } catch (error) {
        if (cancelled) return;
        const message =
          error instanceof Error ? error.message : "Unknown polling error.";
        setJob((prev) => ({
          ...prev,
          status: "failed",
          error: message,
          updatedAt: Date.now(),
          events: [
            ...prev.events,
            {
              label: "Status polling failed",
              status: "error",
              timestamp: Date.now(),
              message,
            },
          ],
        }));
        cancelled = true;
      }
    };

    const pollTimer = setInterval(poll, pollInterval);
    void poll();

    return () => {
      cancelled = true;
      clearInterval(pollTimer);
    };
  }, [job.operationId, job.status, pollInterval]);

  const onSubmit = useCallback(
    async (values: GeneratorFormValues) => {
      const sanitised = generatorSchema.parse(values);
      const payload = buildSubmitPayload(sanitised);

      resetJob();
      kickOffJob("Packaging cinematic metadata and scene directives.");

      try {
        const response = await fetch("/api/generate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            (data?.error as string | undefined) ??
              "Veo rejected the request. Check server logs."
          );
        }

        const timestamp = Date.now();

        if (data.videoUrl || data.videoBase64) {
          setJob({
            status: "succeeded",
            events: [
              {
                label: "Prompt dispatched",
                status: "completed",
                timestamp,
                message: "Veo streamed the final video instantly.",
              },
              {
                label: "Render Complete",
                status: "completed",
                timestamp,
                message: "Video ready for playback.",
              },
            ],
            operationId: data.operationId ?? undefined,
            etaSeconds: null,
            progress: 100,
            videoUrl: data.videoUrl ?? null,
            videoBase64: data.videoBase64 ?? null,
            error: null,
            startedAt: timestamp,
            updatedAt: timestamp,
          });
          return;
        }

        const operationId: string | undefined =
          data.operationId ??
          data.operationName ??
          data.name ??
          data.operation?.name;

        if (!operationId) {
          throw new Error(
            "Unable to determine Veo operation identifier from response."
          );
        }

        const etaSeconds =
          typeof data.etaSeconds === "number" ? data.etaSeconds : null;

        setJob({
          status: "queued",
          events: [
            {
              label: "Prompt accepted",
              status: "completed",
              timestamp,
              message: "Veo acknowledged the cinematic directive.",
            },
            {
              label: "Queued on generation fabric",
              status: "active",
              timestamp,
              message: secondsToEtaLabel(etaSeconds) ?? "Awaiting workers...",
            },
          ],
          operationId,
          etaSeconds,
          progress: data.progress ?? null,
          videoUrl: null,
          videoBase64: null,
          error: null,
          startedAt: timestamp,
          updatedAt: timestamp,
        });

        if (data.nextPollMs) {
          setPollInterval(Math.max(3000, Number(data.nextPollMs)));
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unexpected error occurred.";
        const timestamp = Date.now();
        setJob({
          status: "failed",
          events: [
            {
              label: "Prompt dispatch failed",
              status: "error",
              timestamp,
              message,
            },
          ],
          operationId: undefined,
          etaSeconds: null,
          progress: null,
          videoUrl: null,
          videoBase64: null,
          error: message,
          startedAt: timestamp,
          updatedAt: timestamp,
        });
      }
    },
    [kickOffJob, resetJob, setJob, setPollInterval]
  );

  const disableGenerate =
    isSubmitting ||
    job.status === "submitting" ||
    (job.status !== "idle" && job.status !== "failed" && job.status !== "succeeded");

  const playbackReady = Boolean(objectUrl);

  const activeEta = secondsToEtaLabel(job.etaSeconds ?? null);

  const heroSummary = useMemo(() => {
    switch (job.status) {
      case "idle":
        return "Bring your cinematic idea and stitch it into motion-grade reality.";
      case "submitting":
        return "Handshaking with Veo infrastructure…";
      case "queued":
        return activeEta
          ? `Queued on Veo fabric • ${activeEta}`
          : "Queued on Veo fabric • awaiting node allocation.";
      case "generating":
        return "Veo is crafting volumetrics, lighting and motion vectors.";
      case "rendering":
        return "Final 8K frames rendering — stand by for delivery.";
      case "succeeded":
        return "Render done. Review the master or iterate with new direction.";
      case "failed":
        return job.error ?? "Generation failed. Inspect logs and try again.";
      default:
        return "Bring your cinematic idea and stitch it into motion-grade reality.";
    }
  }, [job.status, job.error, activeEta]);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden">
      <div className="pointer-events-none absolute inset-0 -z-20">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(59,130,246,0.18),transparent_55%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom,rgba(244,114,182,0.16),transparent_45%)]" />
      </div>

      <div className="relative mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-12 px-6 py-12 lg:px-10 xl:px-16">
        <header className="space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-1.5 text-sm font-medium text-slate-200 backdrop-blur">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.55)]" />
            Live • Veo 3.1 Ultra Realistic Pipeline
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-end">
            <div className="space-y-4">
              <h1 className="text-4xl font-semibold tracking-tight text-slate-50 sm:text-5xl lg:text-6xl">
                Ultra Realistic 8K Cinematic Video Generator
              </h1>
              <p className="max-w-2xl text-lg text-slate-300 lg:text-xl">
                Direct Google Veo 3.1 to synthesize wide-format cinematic
                sequences with production-grade controls for camera choreography,
                lighting, LUTs, and prompt engineering.
              </p>
            </div>
            <div className="rounded-3xl border border-white/10 bg-white/5 px-6 py-5 text-sm text-slate-200 shadow-[0_0_60px_rgba(59,130,246,0.12)] backdrop-blur">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-slate-400">
                    Session Status
                  </p>
                  <p className="mt-1 text-base font-medium text-slate-100">
                    {heroSummary}
                  </p>
                </div>
                <span
                  className={clsx(
                    "inline-flex h-8 min-w-[86px] items-center justify-center rounded-full px-3 text-xs font-semibold uppercase tracking-wide",
                    job.status === "succeeded"
                      ? "bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-400/30"
                      : job.status === "failed"
                      ? "bg-rose-500/10 text-rose-300 ring-1 ring-rose-400/30"
                      : job.status === "idle"
                      ? "bg-blue-500/10 text-blue-200 ring-1 ring-blue-400/30"
                      : "bg-amber-500/10 text-amber-200 ring-1 ring-amber-400/30"
                  )}
                >
                  {job.status.toUpperCase()}
                </span>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">
                    Duration
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-100">
                    {duration}s
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">
                    Aspect Ratio
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-100">
                    {watch("aspectRatio")}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">
                    Guidance
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-100">
                    {guidance.toFixed(1)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="grid flex-1 gap-10 pb-16 xl:grid-cols-[minmax(0,520px)_minmax(0,1fr)]">
          <section className="space-y-10">
            <div className="rounded-[32px] border border-white/10 bg-white/[0.04] p-8 shadow-[0_25px_60px_rgba(15,23,42,0.45)] backdrop-blur-lg">
              <form className="space-y-7" onSubmit={handleSubmit(onSubmit)}>
                <div className="space-y-3">
                  <div className="flex items-end justify-between gap-4">
                    <label
                      htmlFor="prompt"
                      className="text-sm font-semibold uppercase tracking-[0.25em] text-slate-300"
                    >
                      Primary Narrative Prompt
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        reset({
                          prompt: "",
                          negativePrompt: "",
                          durationSeconds: 8,
                          aspectRatio: "16:9",
                          cameraMove: "dynamic-dolly",
                          lighting: "dusk-goldenhour",
                          colorProfile: "kodak-2383",
                          guidanceScale: 14,
                          seed: "",
                        })
                      }
                      className="text-xs font-medium text-slate-400 transition hover:text-slate-200"
                    >
                      Reset form
                    </button>
                  </div>
                  <textarea
                    id="prompt"
                    rows={5}
                    placeholder="Describe the cinematic scene, motion, subject, and mood you want Veo to craft…"
                    className={clsx(
                      "w-full rounded-3xl border bg-black/40 px-5 py-4 text-sm leading-relaxed text-slate-100 outline-none transition focus:border-blue-500/70 focus:bg-black/60 focus:ring-4 focus:ring-blue-500/10",
                      errors.prompt
                        ? "border-rose-500/70"
                        : "border-white/10 hover:border-white/20"
                    )}
                    {...register("prompt")}
                  />
                  {errors.prompt && (
                    <p className="text-xs font-medium text-rose-300">
                      {errors.prompt.message}
                    </p>
                  )}
                </div>

                <div className="space-y-3">
                  <label
                    htmlFor="negativePrompt"
                    className="text-sm font-semibold uppercase tracking-[0.25em] text-slate-300"
                  >
                    Negative Prompt Guardrails
                  </label>
                  <textarea
                    id="negativePrompt"
                    rows={3}
                    placeholder="Elements to avoid — e.g. jitter, low-res textures, noise, oversaturation…"
                    className={clsx(
                      "w-full rounded-3xl border bg-black/30 px-5 py-4 text-sm text-slate-100 outline-none transition focus:border-blue-500/70 focus:bg-black/50 focus:ring-4 focus:ring-blue-500/10",
                      errors.negativePrompt
                        ? "border-rose-500/70"
                        : "border-white/10 hover:border-white/20"
                    )}
                    {...register("negativePrompt")}
                  />
                  {errors.negativePrompt && (
                    <p className="text-xs font-medium text-rose-300">
                      {errors.negativePrompt.message}
                    </p>
                  )}
                </div>

                <div className="grid gap-5 md:grid-cols-2">
                  <div className="space-y-3 rounded-3xl border border-white/10 bg-black/40 p-5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="durationSeconds"
                        className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400"
                      >
                        Duration (seconds)
                      </label>
                      <span className="text-sm font-semibold text-slate-100">
                        {duration}s
                      </span>
                    </div>
                    <input
                      id="durationSeconds"
                      type="range"
                      min={1}
                      max={18}
                      step={1}
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-700 accent-blue-500"
                      {...register("durationSeconds")}
                    />
                    <p className="text-xs text-slate-400">
                      Longer durations slightly increase generation latency.
                    </p>
                    {errors.durationSeconds && (
                      <p className="text-xs font-medium text-rose-300">
                        {errors.durationSeconds.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-3 rounded-3xl border border-white/10 bg-black/40 p-5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="guidanceScale"
                        className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400"
                      >
                        Prompt Guidance
                      </label>
                      <span className="text-sm font-semibold text-slate-100">
                        {guidance.toFixed(1)}
                      </span>
                    </div>
                    <input
                      id="guidanceScale"
                      type="range"
                      min={0}
                      max={30}
                      step={0.5}
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-700 accent-blue-500"
                      {...register("guidanceScale")}
                    />
                    <p className="text-xs text-slate-400">
                      Higher values adhere tightly to your prompt. Lower values
                      invite more creative drift.
                    </p>
                    {errors.guidanceScale && (
                      <p className="text-xs font-medium text-rose-300">
                        {errors.guidanceScale.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <label
                      htmlFor="aspectRatio"
                      className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-400"
                    >
                      Aspect Ratio
                    </label>
                    <div className="space-y-3">
                      <select
                        id="aspectRatio"
                        className="w-full rounded-3xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-slate-100 outline-none transition hover:border-white/20 focus:border-blue-500/70 focus:bg-black/50 focus:ring-4 focus:ring-blue-500/10"
                        {...register("aspectRatio")}
                      >
                        {aspectRatios.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-xs text-slate-400">
                        {aspectRatios.find(
                          (item) => item.value === watch("aspectRatio")
                        )?.descriptor ?? ""}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="seed"
                      className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-400"
                    >
                      Seed (optional)
                    </label>
                    <input
                      id="seed"
                      type="number"
                      placeholder="Lock randomness with a seed"
                      className="w-full rounded-3xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-slate-100 outline-none transition hover:border-white/20 focus:border-blue-500/70 focus:bg-black/50 focus:ring-4 focus:ring-blue-500/10"
                      {...register("seed")}
                    />
                    <p className="text-xs text-slate-400">
                      Re-use a seed to iterate on the same structural baseline.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <fieldset className="space-y-3 rounded-3xl border border-white/10 bg-black/40 p-5">
                    <legend className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">
                      Camera Motion
                    </legend>
                    <div className="space-y-3">
                      {cameraMoves.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setValue("cameraMove", option.value)}
                          className={clsx(
                            "w-full rounded-3xl border px-4 py-3 text-left transition",
                            watch("cameraMove") === option.value
                              ? "border-blue-400/60 bg-blue-500/10 text-blue-100 shadow-[0_0_20px_rgba(56,189,248,0.25)]"
                              : "border-white/10 bg-black/20 text-slate-200 hover:border-white/20 hover:bg-black/35"
                          )}
                        >
                          <p className="text-sm font-medium">{option.label}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {option.summary}
                          </p>
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="space-y-3 rounded-3xl border border-white/10 bg-black/40 p-5">
                    <legend className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">
                      Lighting & Color
                    </legend>
                    <div className="space-y-3">
                      {lightingLooks.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setValue("lighting", option.value)}
                          className={clsx(
                            "w-full rounded-3xl border px-4 py-3 text-left transition",
                            watch("lighting") === option.value
                              ? "border-blue-400/60 bg-blue-500/10 text-blue-100 shadow-[0_0_20px_rgba(56,189,248,0.25)]"
                              : "border-white/10 bg-black/20 text-slate-200 hover:border-white/20 hover:bg-black/35"
                          )}
                        >
                          <p className="text-sm font-medium">{option.label}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {option.summary}
                          </p>
                        </button>
                      ))}
                    </div>
                    <div className="space-y-3">
                      <label className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-400">
                        Color Profile
                      </label>
                      <select
                        className="w-full rounded-3xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-slate-100 outline-none transition hover:border-white/20 focus:border-blue-500/70 focus:bg-black/50 focus:ring-4 focus:ring-blue-500/10"
                        {...register("colorProfile")}
                      >
                        {colorProfiles.map((profile) => (
                          <option key={profile.value} value={profile.value}>
                            {profile.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-xs text-slate-400">
                        {
                          colorProfiles.find(
                            (profile) => profile.value === watch("colorProfile")
                          )?.summary
                        }
                      </p>
                    </div>
                  </fieldset>
                </div>

                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  {job.error && job.status === "failed" ? (
                    <p className="rounded-full border border-rose-500/50 bg-rose-500/10 px-4 py-2 text-sm text-rose-100">
                      {job.error}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Veo 3.1 runs distributed workers to deliver 8K masters
                      within ~15-45 seconds per prompt.
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={disableGenerate}
                    className={clsx(
                      "inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold uppercase tracking-[0.2em] transition focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/30",
                      disableGenerate
                        ? "cursor-not-allowed border border-white/10 bg-white/10 text-slate-300/70"
                        : "border border-blue-400/60 bg-blue-500/10 text-blue-100 shadow-[0_0_25px_rgba(56,189,248,0.35)] hover:bg-blue-500/20"
                    )}
                  >
                    {disableGenerate ? "Processing…" : "Generate Video"}
                  </button>
                </div>
              </form>
            </div>

            <div className="space-y-6 rounded-[32px] border border-white/10 bg-white/[0.03] p-8 backdrop-blur">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-300">
                  Generation Timeline
                </h2>
                <span className="text-xs text-slate-400">
                  {job.events.length} checkpoints
                </span>
              </div>
              <ul className="space-y-4">
                {job.events.length === 0 ? (
                  <li className="rounded-3xl border border-dashed border-white/15 bg-black/20 px-5 py-6 text-sm text-slate-400">
                    Submit your first prompt to see live telemetry from the Veo
                    render fabric.
                  </li>
                ) : (
                  job.events.map((event, index) => (
                    <li
                      key={`${event.label}-${event.timestamp}-${index}`}
                      className={clsx(
                        "relative overflow-hidden rounded-3xl border px-5 py-5 backdrop-blur transition",
                        event.status === "error"
                          ? "border-rose-500/40 bg-rose-500/10"
                          : event.status === "completed"
                          ? "border-emerald-500/35 bg-emerald-500/10"
                          : event.status === "active"
                          ? "border-blue-500/40 bg-blue-500/10"
                          : "border-white/12 bg-white/5"
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-slate-100">
                            {event.label}
                          </p>
                          {event.message ? (
                            <p className="mt-1 text-xs text-slate-300">
                              {event.message}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-3">
                          <span
                            className={clsx(
                              "inline-flex items-center justify-center rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em]",
                              event.status === "error"
                                ? "bg-rose-500/20 text-rose-200"
                                : event.status === "completed"
                                ? "bg-emerald-500/20 text-emerald-200"
                                : event.status === "active"
                                ? "bg-blue-500/20 text-blue-100"
                                : "bg-slate-500/20 text-slate-200"
                            )}
                          >
                            {event.status}
                          </span>
                          <time className="text-xs text-slate-300">
                            {formatEventTime(event.timestamp)}
                          </time>
                        </div>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </div>
          </section>

          <aside className="space-y-8">
            <div className="relative overflow-hidden rounded-[36px] border border-white/10 bg-black/40 shadow-[0_25px_60px_rgba(15,23,42,0.6)] backdrop-blur">
              <div className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-blue-500/25 to-transparent blur-3xl" />
              <div className="relative space-y-5 p-8">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-300">
                    Playback Monitor
                  </h2>
                  {job.progress !== null && job.progress !== undefined ? (
                    <span className="text-xs text-slate-400">
                      Progress {Math.round(job.progress)}%
                    </span>
                  ) : null}
                </div>

                <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-black/60">
                  {playbackReady ? (
                    <video
                      controls
                      className="aspect-video w-full rounded-3xl"
                      src={objectUrl ?? undefined}
                      preload="metadata"
                      playsInline
                    />
                  ) : (
                    <div className="aspect-video w-full rounded-3xl bg-[radial-gradient(circle_at_top_left,rgba(59,130,246,0.38),transparent_55%),radial-gradient(circle_at_bottom_right,rgba(244,114,182,0.25),transparent_55%),linear-gradient(145deg,rgba(15,23,42,0.65),rgba(2,6,23,0.95))]">
                      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                        <span className="rounded-full border border-dashed border-white/20 px-4 py-1 text-xs uppercase tracking-[0.32em] text-slate-300">
                          Awaiting render
                        </span>
                        <p className="max-w-xs text-sm text-slate-200">
                          Your rendered master will appear here immediately once
                          Veo completes the job.
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-3xl border border-white/10 bg-black/30 px-6 py-5 text-sm text-slate-200">
                  <div className="flex items-center justify-between">
                    <p className="text-xs uppercase tracking-[0.2em] text-slate-500">
                      Operational ETA
                    </p>
                    <p className="text-sm font-semibold text-slate-100">
                      {activeEta ?? "—"}
                    </p>
                  </div>
                  <div className="mt-4 grid gap-4 text-xs text-slate-300 sm:grid-cols-2">
                    <div>
                      <p className="uppercase tracking-[0.18em] text-slate-500">
                        Operation ID
                      </p>
                      <p className="mt-1 break-all font-mono text-[11px] text-slate-200">
                        {job.operationId ?? "—"}
                      </p>
                    </div>
                    <div>
                      <p className="uppercase tracking-[0.18em] text-slate-500">
                        Last Update
                      </p>
                      <p className="mt-1 font-medium text-slate-200">
                        {job.updatedAt
                          ? formatEventTime(job.updatedAt)
                          : "—"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-6 rounded-[32px] border border-white/10 bg-white/[0.03] p-8 backdrop-blur">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-300">
                  Cinematic Presets
                </h3>
                <span className="text-xs text-slate-400">
                  Tap any preset to auto-populate the form.
                </span>
              </div>
              <div className="space-y-4">
                {cinematicPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      reset({
                        prompt: preset.prompt,
                        negativePrompt: preset.negativePrompt,
                        durationSeconds: 12,
                        aspectRatio: preset.aspectRatio,
                        cameraMove: preset.cameraMove,
                        lighting: preset.lighting,
                        colorProfile: preset.colorProfile,
                        guidanceScale: 15,
                        seed: "",
                      });
                      resetJob();
                    }}
                    className="group block w-full rounded-3xl border border-white/10 bg-black/30 p-5 text-left transition hover:border-blue-400/40 hover:bg-blue-500/10"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-base font-semibold text-slate-100">
                        {preset.title}
                      </p>
                      <span className="text-[11px] uppercase tracking-[0.25em] text-blue-200 opacity-0 transition group-hover:opacity-100">
                        Apply
                      </span>
                    </div>
                    <p className="mt-3 line-clamp-3 text-sm text-slate-300">
                      {preset.prompt}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.24em] text-slate-400">
                      <span className="rounded-full border border-white/10 px-3 py-1">
                        {preset.aspectRatio}
                      </span>
                      <span className="rounded-full border border-white/10 px-3 py-1">
                        {preset.cameraMove.replace(/-/g, " ")}
                      </span>
                      <span className="rounded-full border border-white/10 px-3 py-1">
                        {preset.lighting.replace(/-/g, " ")}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-5 rounded-[32px] border border-blue-500/30 bg-blue-500/5 p-8 text-sm text-blue-100 shadow-[0_0_45px_rgba(37,99,235,0.2)]">
              <h3 className="text-sm font-semibold uppercase tracking-[0.3em] text-blue-200">
                Integration Checklist
              </h3>
              <ul className="space-y-3 text-xs text-blue-100">
                <li className="flex items-start gap-3">
                  <span className="mt-1 inline-flex h-2.5 w-2.5 rounded-full bg-blue-400 shadow-[0_0_12px_rgba(96,165,250,0.6)]" />
                  Provision a{" "}
                  <code className="rounded bg-blue-400/20 px-1.5 py-0.5 font-mono text-[11px]">
                    GOOGLE_VEO_API_KEY
                  </code>{" "}
                  via Google AI Studio and store it in your Vercel project
                  settings.
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-1 inline-flex h-2.5 w-2.5 rounded-full bg-blue-400 shadow-[0_0_12px_rgba(96,165,250,0.6)]" />
                  ✅ Calls to `/api/generate` are secured on the server and never
                  expose your API key client-side.
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-1 inline-flex h-2.5 w-2.5 rounded-full bg-blue-400 shadow-[0_0_12px_rgba(96,165,250,0.6)]" />
                  Optional: throttle usage by plugging a rate limiter or storing
                  operation statuses in your own database.
                </li>
              </ul>
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
}
