# Dukaan Hisaab — Voice-first daily hisaab MVP

## Start locally
Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (usually http://localhost:5173).

## Start with Docker Compose
Requirements: Docker Desktop.

```bash
docker compose up --build
```

Open http://localhost:5173. Stop with Ctrl+C, then `docker compose down`.

## Voice examples
- Income: "Aaj 500 rupaye ka samaan becha"
- Expense: "Aaj 200 rupaye ka samaan kharida"
- Daily summary: "Aaj kitna kamaya?"

The app asks for confirmation before saving a recognised transaction. If it cannot identify whether the transaction is income or expense, it asks the user to choose.

## Features
- Hindi (`hi-IN`) browser speech recognition.
- Hindi text-to-speech responses.
- Income/expense recognition for a focused set of Hindi/Hinglish keywords.
- Confirmation, transaction history, daily totals, net balance.
- Undo last transaction, delete an individual entry, export today's entries to CSV.
- Manual entry fallback.
- Local browser storage; no API key or backend service required.

## Important limitations
- Voice recognition uses the browser Web Speech API. Chrome/Edge support varies by operating system, browser version, language and network. Microphone permission is required. It may not work in Firefox or some mobile browsers.
- This prototype parses a limited set of spoken phrases. Always verify the interpreted amount and transaction type before saving.
- Data is stored in the browser's local storage on this device and browser. Clearing site data or changing browsers can remove or hide it. It is not synced across devices.
- Net balance is recorded income minus recorded expenses, not necessarily true profit. Stock remaining, credit sales, loans, opening cash and unpaid supplier bills are not modelled.
- This is a demo, not a production bookkeeping or tax-compliance system.

## Secrets
No API keys are needed. `.env.example` is included for submission hygiene; do not commit real secrets.
