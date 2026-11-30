# Dukaan Saathi — Demo Video Script (2–3 Minutes)

Keep the demo grounded strictly in working behavior from the running application.

---

## 1. Login (Empty Demo Store)
- Open `http://localhost:3001`.
- Point out the clean mobile-first **Dukaan Saathi** sign-in screen and `API Ready` badge (note that the Google button is hidden unless Google OAuth credentials are configured).
- Sign in with the demo credentials:
  - Email: `demo@dukaansaathi.in`
  - Password: `demo1234`

## 2. Show Empty Customer Ledger
- Navigate to **Customers** (`Khata` on mobile).
- Show the empty state message: zero preloaded fake customers and zero fake transactions.
- Switch briefly to **Dashboard** to confirm ₹0.00 across Sales, Credit Given, Repayments, and Expenses for today's IST date.

## 3. Add a Customer
- On **Customers**, fill out **Add Customer**:
  - Name: `Ramesh Sharma`
  - Phone: `9876543210`
- Click **Add Customer** and show `Ramesh Sharma` appearing immediately with `₹0.00` balance.

## 4. Enter a Hindi / Hinglish Command
- Switch to **Command**.
- Mention voice/typed flow and enter in **Typed Command**:
  `Ramesh ko paanch sau rupaye ka udhaar diya`
- Click **Parse Command**.

## 5. Show Parser Output (Read-Only Draft)
- Show that the parser resolved:
  - Customer: `Ramesh Sharma`
  - Transaction Type: `Credit (Udhaar)`
  - Amount (Rupees): `₹500.00`
  - Amount (Words): `Five hundred rupees`
- Emphasize that **nothing has been written to SQLite yet**—a shopkeeper can click **Edit** or **Cancel** safely.

## 6. Review and Confirm Transaction
- Optionally show **Read Details Aloud** (if `GEMINI_API_KEY` is configured and voice output is unmuted in **Settings**).
- Mention the built-in large-amount safety checkbox (`>= ₹10,000` threshold).
- Click **Confirm**.

## 7. Show Updated Balance
- Point out the confirmation banner showing `Ramesh Sharma updated balance: ₹500.00`.
- Open **Customers** -> **Ramesh Sharma** -> **Open Profile** (or **Dashboard**) to show the persisted `₹500.00` balance and immutable transaction entry.

## 8. Ask for the Customer's Balance
- Return to **Command** and enter a read-only balance query in Hinglish:
  `Ramesh ka balance kitna hai?`
- Click **Parse Command**.

## 9. Show Query Result & Spoken Response
- Show the **Read-Only Query Result** card displaying `Ramesh Sharma Outstanding Balance: ₹500.00`.
- Click **Speak Result** (when `GEMINI_API_KEY` is configured and TTS is enabled in **Settings**) to play the server-generated WAV audio response.
- Emphasize that queries are read-only and never alter ledger records.

## 10. Explain Missing-Provider Behavior Honestly
- If `WISPR_FLOW_API_KEY` is unset, point to the **Voice Offline** badge and status banner:
  `"Speech recognition is not configured. Typed input below remains ready."`
- Explain honestly that hold-to-talk audio recording, server WAV validation, and Wispr Flow REST integration are implemented in the codebase, while live voice transcription requires an approved Wispr Flow developer API key—so the shopkeeper is never blocked and typed commands + manual repayments work seamlessly without any API keys.
