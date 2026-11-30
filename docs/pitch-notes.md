# Dukaan Saathi — Pitch & Technical Notes

## 1. Problem & Target Users
- **Target Users**: Neighbourhood kirana shopkeepers, small wholesalers, and counter staff in India managing daily customer *udhaar* (credit), partial repayments, cash sales, and shop expenses.
- **Problem**: Paper *bahi-khata* notebooks are slow during peak counter hours, prone to arithmetic/legibility errors, hard to summarize at day's end, and awkward for mixed Hindi/Hinglish/English users who think in phrases like *"dedh sau"* or *"paanch sau"* rather than rigid accounting forms.

## 2. Proposed Solution
**Dukaan Saathi** is a mobile-first digital *bahi-khata* designed for inexpensive Android phones that combines natural Hindi/Hinglish/English command understanding with strict financial safeguards:
- Natural-language parsing without auto-committing to the ledger.
- Mandatory preview + confirmation (with numerals, words, optional TTS audio read-back, and extra checkbox verification for amounts `>= ₹10,000`).
- Append-only integer-paise SQLite ledger where corrections use linked reversal counter-entries rather than silent edits or deletes.

## 3. Core Working Prototype Flow
1. **Sign In**: Store-isolated session login (demo store or optional Google OAuth).
2. **Capture Input**: Hold-to-talk audio capture (`16 kHz` WAV -> Wispr Flow REST API when configured) with editable transcript review, or direct typed Hindi/Hinglish/English command.
3. **Deterministic + AI Parsing (Read-Only)**: Server normalizes Devanagari/Roman Hindi numbers (`paanch sau`, `dedh sau`, `dhai sau`, `sava sau`, `hazaar`, `lakh`) and store customer names, detects ambiguous dates (`kal`, `parso`), and calls Gemini with strict Zod JSON schema validation.
4. **Confirm or Clarify**:
   - Missing/ambiguous fields trigger follow-up questions or customer candidate chips.
   - Ready transactions show a full draft preview with `Edit`, `Confirm`, `Cancel`, and idempotency keys preventing duplicate saves.
   - Queries (`customer_balance`, `daily_summary`) execute read-only SQLite aggregations (`Asia/Kolkata` day boundaries stored in UTC).
5. **Audit & Export**: Customer profiles support manual repayments, explicit reversal counter-entries, archiving/restoring without ledger mutation, and formula-safe CSV export.

## 4. Third-Party Dependencies
- **Google Gemini API (`@google/genai`)**:
  - Command intent & structured extraction (`GEMINI_MODEL`).
  - Optional Text-to-Speech confirmation & query read-back (`GEMINI_TTS_MODEL` on `v1beta`).
- **Wispr Flow API (`platform-api.wisprflow.ai`)**:
  - Server-proxied multilingual Hindi/Hinglish/English speech-to-text transcription from `16 kHz` mono PCM WAV uploads.
- **Google OAuth 2.0 (Optional)**:
  - Standard Authorization Code sign-in with PKCE/state cookie verification.

## 5. Provider Access & Availability Risks
- **Wispr Flow Developer Access**: Live API usage requires a gated `WISPR_FLOW_API_KEY`; without it, voice capture disables cleanly with `"Speech recognition is not configured."` and typed commands stay active.
- **Gemini Upstream Availability / Latency**: Model endpoints can return transient `503` (high demand) or latency spikes. The backend enforces timeouts, surfaces controlled `502`/`503`/`504` errors, and keeps all manual ledger, repayment, customer, and summary screens usable offline from AI.
- **Provider Key Exposure Prevention**: All provider keys live strictly on the Express server; `client/dist` never receives API keys.

## 6. Cost Considerations
- **Predictable Cost Controls**:
  - Zero always-listening audio streaming: only explicit hold-to-talk clips (`<= 120s`, `<= 10 MB`) are sent.
  - Pre-parse deterministic regex/normalizer passes keep Gemini prompts compact.
  - Per-user rate limits on auth, voice upload, and TTS routes plus `TTS_MAX_TEXT_LENGTH=500`.
  - No permanent cloud object storage needed: temporary WAV uploads are deleted immediately (`fs.unlink`) and TTS responses stream from memory (`Buffer`).
- **Infrastructure**: Single Node.js container + local SQLite volume keeps baseline hosting cost minimal (~1 small VM/container).

## 7. Go-to-Market Approach
1. **Zero-Friction Kirana Onboarding**: Start with a clean store, mobile web installability (no Play Store friction), and familiar Hindi/Hinglish workflows.
2. **Assisted Counter Adoption**: Target tech-comfortable second-generation store owners in Tier-2/Tier-3 markets who already use UPI and WhatsApp daily.
3. **Trust First**: Never automate money-ledger writes silently; emphasize auditability (reversals + CSV export) to replace paper notebooks gradually.

## 8. Known Limitations
- Live Wispr Flow STT requires developer API approval (`WISPR_FLOW_API_KEY`).
- Command parsing and TTS require `GEMINI_API_KEY`.
- Single-node SQLite storage assumes single-container deployment with a persistent volume.
