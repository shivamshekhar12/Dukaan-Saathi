# Dukaan Saathi

A voice-ready, confirmation-first digital bahi-khata built for Indian kirana shopkeepers. Track customer credit (*udhaar*), repayments (*jama / wapas*), sales, expenses, purchases, and IST daily summaries in Hindi, Hinglish, or English—with an immutable, integer-paise SQLite ledger.

---

## Architecture

Dukaan Saathi runs as a single full-stack Node.js application:

- **Frontend (`client/`)**: Mobile-first React + Vite SPA styled with CSS custom properties (`client/src/styles/tokens.css`). Uses cookie-based sessions with `X-CSRF-Token` headers and hold-to-talk audio capture (`16 kHz` mono PCM WAV). In production, Vite outputs static assets into `client/dist/`.
- **Backend (`server/`)**: Express API (`server/src/app.js`, `server/src/server.js`) protected by Helmet, strict CORS, double-submit CSRF verification, login/AI/TTS/voice rate limiting, and session-derived `store_id` isolation. Also serves `client/dist/` in production.
- **Database (`database/migrations/` + SQLite via `node:sqlite`)**: Stores users, stores, memberships, sessions, settings, customers, and append-only ledger transactions (`amount_paise` integers) with SQLite triggers blocking `UPDATE` and `DELETE` on `transactions`.
- **AI & Speech Services (Backend-only)**:
  - **Command Parser**: Deterministic Hindi/Hinglish/English normalizers (`hindiNumbers.js`, `customerNames.js`, `dates.js`) + Google Gemini (`@google/genai`) strict structured JSON schema output. Parsing is strictly read-only.
  - **Voice Transcription (STT)**: Proxied through `POST /api/voice/transcribe` to the official Wispr Flow REST endpoint using temporary disk files cleaned immediately after transcription.
  - **Voice Read-Back (TTS)**: Proxied through `POST /api/speech/synthesize` to Gemini TTS (`v1beta`), streaming in-memory WAV audio (`audio/wav`) without permanent audio file storage.

---

## Requirements

- **Docker option**: Docker Engine + Docker Compose v2 (`docker compose`)
- **Local Node.js option**: Node.js `>= 22.0.0` (uses built-in `node:sqlite`) and `npm`

---

## Fresh-Clone Startup Steps

The application starts cleanly **without a `.env` file and without external API keys**. All typed customer management, manual repayment, confirmation workflows, reversal counter-entries, CSV export, and IST daily summaries work out of the box.

### Option A: Docker Compose (Recommended)

```bash
docker compose up --build
```

- Exposes the app on `http://localhost:3001`
- Runs inside a multi-stage Node 22 Debian image as non-root `USER node`
- Persists SQLite data at `/app/data/dukaan-saathi.db` inside named Docker volume `dukaan_data`

### Option B: Local Production Build & Start

```bash
npm run install:all
npm run build
npm start
```

Open `http://localhost:3001`.

### Option C: Local Development (Vite HMR + Express API)

```bash
npm run install:all
# Terminal 1
npm run dev:server
# Terminal 2
npm run dev:client
```

Open `http://localhost:5173` (Vite proxies `/api/*` requests to `http://localhost:3001`).

---

## Demo Login Instructions

On startup, the server automatically provisions a demo shopkeeper account and an **empty store** (zero customers, zero transactions) with default settings (`language: "en"`, `voice_enabled: false`). Credentials are configurable on the server and never bundled into frontend JavaScript:

- **Email**: `demo@dukaansaathi.in` (override with `DEMO_EMAIL`)
- **Password**: `demo1234` (override with `DEMO_PASSWORD`)
- **Store**: `Demo Kirana Store` (override with `DEMO_STORE_NAME`)

---

## Environment Variables

Copy `.env.example` to `.env` only when overriding defaults or configuring external providers.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP listen port |
| `NODE_ENV` | `development` | `development`, `production`, or `test` |
| `DATABASE_PATH` | `./data/dukaan-saathi.db` | SQLite file path (parent directory auto-created) |
| `CORS_ORIGIN` | `http://localhost:5173,http://localhost:3001` | Comma-separated allowed origins |
| `APP_BASE_URL` | `http://localhost:3001` | Base URL for OAuth redirects |
| `SESSION_SECRET` | `dev-dukaan-saathi-session-secret` | Session/OAuth signing secret (set strong secret in prod) |
| `BCRYPT_ROUNDS` | `12` | Password hash cost (`10–14`) |
| `SESSION_TTL_HOURS` | `168` | Session expiration lifetime in hours |
| `AUTH_RATE_LIMIT_WINDOW_MS` | `900000` | Auth rate-limit window (ms) |
| `AUTH_RATE_LIMIT_MAX` | `10` | Max login/OAuth attempts per window |
| `DEMO_EMAIL` | `demo@dukaansaathi.in` | Auto-provisioned demo login email |
| `DEMO_PASSWORD` | `demo1234` | Auto-provisioned demo login password |
| `DEMO_USER_NAME` | `Demo Shopkeeper` | Demo user display name |
| `DEMO_STORE_NAME` | `Demo Kirana Store` | Empty demo store name |
| `GOOGLE_CLIENT_ID` | `""` | Google OAuth client ID (optional) |
| `GOOGLE_CLIENT_SECRET` | `""` | Google OAuth client secret (optional) |
| `GOOGLE_REDIRECT_URI` | `http://localhost:3001/api/auth/google/callback` | Google OAuth callback URL |
| `GEMINI_API_KEY` | `""` | Google Gemini API key for command parsing and TTS |
| `GEMINI_MODEL` | `gemini-4-hydrogen` | Gemini model used for structured command parsing |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-lite-tts` | Gemini model used for TTS synthesis (`v1beta`) |
| `TTS_MAX_TEXT_LENGTH` | `500` | Max characters per TTS request |
| `TTS_TIMEOUT_MS` | `25000` | TTS provider request timeout (ms) |
| `TTS_RATE_LIMIT_WINDOW_MS` | `900000` | TTS rate-limit window (ms) |
| `TTS_RATE_LIMIT_MAX` | `30` | Max TTS calls per window |
| `LARGE_AMOUNT_THRESHOLD_PAISE` | `1000000` | Extra confirmation checkbox threshold (`1000000` = ₹10,000) |
| `WISPR_FLOW_API_KEY` | `""` | Wispr Flow bearer API key for speech-to-text |
| `VOICE_MAX_BYTES` | `10485760` | Max WAV upload size in bytes (10 MB) |
| `VOICE_MAX_DURATION_SEC` | `120` | Max WAV duration allowed in seconds |
| `VOICE_RATE_LIMIT_WINDOW_MS` | `900000` | Voice transcription rate-limit window (ms) |
| `VOICE_RATE_LIMIT_MAX` | `20` | Max transcription calls per window |

---

## API Configuration Instructions

### Gemini API Configuration

1. Obtain a Gemini API key from Google AI Studio.
2. Set `GEMINI_API_KEY=<your-key>` in `.env` or container environment variables.
3. Optional overrides:
   - `GEMINI_MODEL`: defaults to `gemini-4-hydrogen` (or `gemini-3.5-flash-lite` if experiencing upstream demand).
   - `GEMINI_TTS_MODEL`: defaults to `gemini-3.8-flash-lite-tts` (called via `@google/genai` `apiVersion: 'v1beta'`).
4. When `GEMINI_API_KEY` is blank:
   - `POST /api/commands/parse` and `POST /api/speech/synthesize` return `503 not_configured`.
   - `GET /api/speech/status` returns `{ "configured": false, ... }`.
   - Manual transactions, repayments, customer management, queries, and summaries remain fully operational.

### Wispr Flow API Verification Status

- **Product & Docs Verified**: Official product name is **Wispr Flow** (Wispr AI), developer portal `https://platform.wisprflow.ai`.
- **Official Public REST Endpoint**: `POST https://platform-api.wisprflow.ai/api/v1/dash/api` using `Authorization: Bearer <WISPR_FLOW_API_KEY>`, accepting base64-encoded `16 kHz` mono PCM WAV (`<= 25 MB` / `<= 6 min`) with multilingual support including Hindi and Hinglish (`hi`, `en`).
- **Verification Status**: Integration code (`server/src/voice/providers/whisperFlow.js`) implements the documented public REST format and is covered by unit/integration tests. Live calls require gated developer API key access via `WISPR_FLOW_API_KEY`. When `WISPR_FLOW_API_KEY` is unset, `GET /api/voice/status` reports `configured: false` and the UI displays `"Speech recognition is not configured."` alongside the typed command workflow.

### Google OAuth Configuration

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` to enable the **Continue with Google** login flow. When any of the three variables are blank, `GET /api/auth/me` reports `oauth.googleEnabled: false` and the Google login button stays hidden.

---

## Database Migration Behavior

- Versioned SQL files live in `database/migrations/`:
  - `001_users_stores.sql` (`users`, `stores`)
  - `002_members_sessions.sql` (`store_members`, `sessions`)
  - `003_settings.sql` (`settings`)
  - `004_customers.sql` (`customers`, `store_id` + `normalized_name` indexes)
  - `005_transactions.sql` (`transactions`, immutability triggers, unique partial indexes on `reverses_id` and `(store_id, idempotency_key)`)
- `runMigrations` runs automatically inside `startServer()` inside explicit SQLite transactions, recording explicit integer versions in `schema_migrations`. Migrations are idempotent across restarts.

---

## Test Commands

```bash
npm test              # Complete unit, integration, API, parser, ledger, voice, speech, summary, and E2E suite
npm run test:unit     # Money/time helpers and Module 10 UI checks
npm run test:integration
npm run test:e2e      # Zero-key startup, React static serving, full workflow, restart persistence
npm run build         # Production Vite bundle check
```

---

## Known Limitations

- **Wispr Flow Live Key**: No `WISPR_FLOW_API_KEY` is bundled; live server-side transcription requires an approved Wispr Flow developer key.
- **Gemini Key Requirement**: Natural-language command parsing and spoken TTS read-back require `GEMINI_API_KEY`; without it, deterministic manual entry/repayment flows and typed read-only lookups still work.
- **Mobile Browser Constraints**: Live hold-to-talk audio recording requires browser microphone permission (`MediaDevices.getUserMedia`) and a secure context (`https://` or `localhost`).
- **Single-Node SQLite**: Uses local SQLite (`node:sqlite`), suitable for single-instance deployment with a persistent volume; multi-replica horizontal scaling is not supported without migrating storage.

---

## Optional Deployment Notes

Not implemented in this repository. Before deploying publicly:
1. Run behind an HTTPS reverse proxy (e.g., Caddy or Nginx) terminating TLS so `Secure` session cookies and microphone permissions work on mobile browsers.
2. Replace `SESSION_SECRET` with a cryptographically random secret, set `CORS_ORIGIN` and `APP_BASE_URL` to your exact HTTPS domain, and mount `/app/data` on persistent SSD storage with regular SQLite backups.
