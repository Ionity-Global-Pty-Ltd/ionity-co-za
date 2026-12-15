# Ionity Contact Mailer & AEDi AI Worker

Cloudflare Worker that powers:
1. **`POST /api/contact`** — Writes to Firebase Firestore `mail` collection (for the official **Firebase Trigger Email from Firestore** extension) and optionally sends via **Resend**, notifying:
   - `johanvanantwerp@gmail.com`
   - `ai@ionity.today`
   - `robin.d@ionity.today`
2. **`POST /api/aedi`** — Optional live Gemini-powered AEDi AI endpoint (automatically falls back to the client-side semantic engine if `GEMINI_API_KEY` is not set).

## Quick Deploy

```powershell
cd workers/contact-mailer
npx wrangler login
npx wrangler secret put FIREBASE_PROJECT_ID
npx wrangler secret put FIREBASE_CLIENT_EMAIL
npx wrangler secret put FIREBASE_PRIVATE_KEY
# Optional instant email & live AI:
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

After deploying, if your Worker URL differs from `https://ionity-contact-mailer.ionity.workers.dev`, update `WORKER_BASE` in `assets/js/aedi-assistant.js` and `WORKER_ENDPOINT` in `assets/js/contact-form.js`.
