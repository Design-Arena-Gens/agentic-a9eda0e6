## Veo 3.1 Ultra Video Studio

Generate 8K ultra realistic cinematic sequences in the browser using Google Veo 3.1. This app provides a production-ready interface for crafting prompts, steering camera choreography, styling lighting, and reviewing rendered masters in real time.

### Key Features

- Full prompt engineering surface with negative prompt guardrails
- Cinematography controls (camera motion, lighting palettes, LUT selection)
- 8K mastering presets with status telemetry and ETA tracking
- Secure server-side integration with Google Veo 3.1 (no API keys in the browser)
- Example cinematic presets to bootstrap new concepts

---

## Prerequisites

- Node.js 18+ (Node 20.x recommended)
- npm 9+
- Google AI Studio project with Veo 3.1 access
- A valid `GOOGLE_VEO_API_KEY`

---

## Environment

Copy `.env.example` (or create a new `.env.local`) and define:

```bash
GOOGLE_VEO_API_KEY=your_google_ai_studio_key
```

You can also add optional flags:

```bash
# Override the default polling cadence (milliseconds)
NEXT_PUBLIC_VEO_POLL_INTERVAL=6000
```

Never expose the API key client-side — keep it in server-only environment variables or within your Vercel project settings.

---

## Run Locally

```bash
npm install
npm run dev
```

Visit [http://localhost:3000](http://localhost:3000) to use the studio. The API routes live under:

- `POST /api/generate` – triggers a new Veo render
- `GET /api/status?operationId=` – polls an existing operation

---

## Build & Deploy

```bash
npm run build
npm run start
```

Deploy directly to Vercel once the production build succeeds:

```bash
vercel deploy --prod --yes --token $VERCEL_TOKEN --name agentic-a9eda0e6
```

After deployment, verify the production endpoint:

```bash
curl https://agentic-a9eda0e6.vercel.app
```

---

## Tech Stack

- Next.js App Router • TypeScript • Tailwind CSS
- React Hook Form + Zod validation
- Edge-ready API routes calling Google Veo 3.1

---

## Troubleshooting

- **401 / 403 errors:** Confirm the API key has Veo 3.1 scope enabled.
- **Slow responses:** Veo renders may queue for ~30–60s. The UI polls automatically until completion.
- **Missing video assets:** Inspect the `/api/status` response payload. If `videoUrl` is absent, double-check that your Google project is provisioned for downloading generated media.
