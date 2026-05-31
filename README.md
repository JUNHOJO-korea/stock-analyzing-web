# Investment Advisor

AI-assisted stock research web app built with a Vite/React frontend and an Express API.

## Repo layout

- `artifacts/stock-analyzer`: Vite + React frontend deployed to Vercel
- `artifacts/api-server`: Express API deployed to Render
- `lib/api-client-react`, `lib/api-zod`, `lib/api-spec`: generated/shared API client and contracts
- `lib/integrations-anthropic-ai`: Anthropic client wrapper used by the analysis endpoints
- `lib/db`: reserved for future database-backed features; current stock-analysis deployment does not import it at runtime

## Requirements

- Node.js `24` via [`./.nvmrc`](./.nvmrc)
- `pnpm` 10+

## Local development

1. Install dependencies:

```bash
pnpm install
```

2. Start the API server:

```bash
cp .env.example .env
PORT=5000 \
AI_INTEGRATIONS_ANTHROPIC_BASE_URL=your_base_url \
AI_INTEGRATIONS_ANTHROPIC_API_KEY=your_api_key \
pnpm --filter @workspace/api-server run dev
```

3. Start the frontend in another terminal:

```bash
pnpm --filter @workspace/stock-analyzer run dev
```

Notes:

- Frontend dev defaults to `http://localhost:5173`.
- API dev defaults to `http://localhost:5000`.
- The Vite dev server proxies `/api/*` to `http://127.0.0.1:5000` by default.
- The frontend keeps same-origin `/api` requests by default.
- If you want the frontend to call Render directly, set `VITE_API_BASE_URL=https://your-render-service.onrender.com`.
- Override the proxy target with `VITE_API_PROXY_TARGET` if needed.

## Verification commands

```bash
pnpm run typecheck
pnpm run build
curl http://localhost:5000/api/health
```

## GitHub setup

1. Create a new empty GitHub repository.
2. Initialize this folder as a clean repository:

```bash
git init -b main
git add .
git commit -m "Initial deployment-ready import"
git remote add origin <your-github-repo-url>
git push -u origin main
```

3. Every push to `main` can trigger Vercel and Render auto-deploys once connected.

## Vercel frontend deployment

- Import the GitHub repository into Vercel.
- Set the Vercel Root Directory to `artifacts/stock-analyzer`.
- Build Command:

```bash
pnpm --filter @workspace/stock-analyzer run build
```

- Output Directory:

```bash
dist/public
```

- Environment variables:
  - `BASE_PATH=/`
  - `PORT=5173` for local-style parity if you want it explicit, though the app now defaults safely
  - Optional: `VITE_API_BASE_URL=https://your-render-service.onrender.com`

### Important rewrite step

Update [`artifacts/stock-analyzer/vercel.json`](./artifacts/stock-analyzer/vercel.json) before the first production deploy:

- Replace `https://your-render-service.onrender.com` with your real Render service URL.
- Until you replace it, treat the file as `TODO` and do not expect production API calls to succeed.

This keeps the frontend using same-origin `/api/*` requests while Vercel forwards them to Render.

## Render API deployment

- Import the same GitHub repository into Render as a Web Service.
- Render can use [`./render.yaml`](./render.yaml) as the starting template.
- If you configure manually, use:

```bash
Build Command: pnpm install --frozen-lockfile && pnpm --filter @workspace/api-server run build
Start Command: pnpm --filter @workspace/api-server run start
```

- Required environment variables:
  - `PORT=5000`
  - `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`
  - `AI_INTEGRATIONS_ANTHROPIC_API_KEY`
  - Optional: `LOG_LEVEL=info`

## Environment notes

- Use [`.env.example`](./.env.example) as the template. Do not commit your real `.env`.
- `DATABASE_URL` is not required for the current stock-analysis deployment path.
- The repository still contains `lib/db` for future features and migrations, so only set `DATABASE_URL` if you later add runtime database usage.

## Deployment smoke test

After both services are live:

1. Open the Vercel URL.
2. Search for a ticker.
3. Confirm quote data, chart data, and news load successfully.
4. Trigger AI analysis and confirm the streamed response appears.
5. Confirm `/api/health` responds through the deployed frontend domain and directly on Render.

## macOS note

- If local frontend builds fail with missing native packages like `@rollup/rollup-darwin-arm64`, `lightningcss-darwin-arm64`, or `@tailwindcss/oxide-darwin-arm64`, that is a macOS local optional-dependency issue caused by Replit-oriented workspace filtering.
- This is separate from Linux deployment on Vercel and Render. Fix the local `node_modules` state before pushing if your local frontend build is failing.
