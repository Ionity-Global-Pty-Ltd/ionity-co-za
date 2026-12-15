/**
 * Ionity Global (Pty) Ltd — Contact Mailer & AEDi AI Cloudflare Worker
 *
 * Endpoints:
 *   POST /api/contact  -> Writes to Firebase Firestore `mail` collection (Firebase Trigger Email)
 *                         and optionally sends via Resend if RESEND_API_KEY is configured.
 *   POST /api/aedi     -> Optional Gemini-backed AEDi AI endpoint (if GEMINI_API_KEY is set).
 *   GET  /health       -> Health check.
 *
 * Secrets (set with `wrangler secret put <NAME>`):
 *   FIREBASE_PROJECT_ID
 *   FIREBASE_CLIENT_EMAIL
 *   FIREBASE_PRIVATE_KEY       (PEM private key from Firebase service account JSON)
 *   RESEND_API_KEY             (optional direct email delivery)
 *   RESEND_FROM_EMAIL          (optional, e.g. "Ionity Global <noreply@ionity.co.za>")
 *   GEMINI_API_KEY             (optional live LLM for AEDi AI)
 */

const DEFAULT_RECIPIENTS = [
  'johanvanantwerp@gmail.com',
  'ai@ionity.today',
  'robin.d@ionity.today'
];

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const allowOrigin = allowed.length === 0 || allowed.includes(origin) ? origin : allowed[0];

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  };
}

function jsonResponse(data, status, request, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(request, env)
    }
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getGoogleAccessToken(env) {
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const rawKey = (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (!clientEmail || !rawKey || !env.FIREBASE_PROJECT_ID) {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        iss: clientEmail,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600
      })
    )
  );
  const signingInput = `${header}.${claim}`;

  const pemBody = rawKey
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const keyBuf = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBuf.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, new TextEncoder().encode(signingInput))
  );

  const jwt = `${signingInput}.${base64UrlEncode(signature)}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });

  if (!tokenRes.ok) {
    throw new Error(`Firebase OAuth failed: ${await tokenRes.text()}`);
  }
  const tokenData = await tokenRes.json();
  return tokenData.access_token;
}

async function writeFirebaseMailDoc(env, recipients, payload, subject, textBody, htmlBody) {
  const token = await getGoogleAccessToken(env);
  if (!token) return { skipped: true, reason: 'Firebase secrets not configured' };

  const collection = env.FIREBASE_MAIL_COLLECTION || 'mail';
  const url = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${collection}`;

  const doc = {
    fields: {
      to: {
        arrayValue: {
          values: recipients.map((email) => ({ stringValue: email }))
        }
      },
      replyTo: { stringValue: payload.email },
      message: {
        mapValue: {
          fields: {
            subject: { stringValue: subject },
            text: { stringValue: textBody },
            html: { stringValue: htmlBody }
          }
        }
      },
      metadata: {
        mapValue: {
          fields: {
            name: { stringValue: payload.name },
            email: { stringValue: payload.email },
            company: { stringValue: payload.company || '' },
            service: { stringValue: payload.service || 'General Inquiry' },
            source: { stringValue: payload.source || 'ionity.co.za' },
            createdAt: { timestampValue: new Date().toISOString() }
          }
        }
      }
    }
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(doc)
  });

  if (!res.ok) {
    throw new Error(`Firestore mail write failed (${res.status}): ${await res.text()}`);
  }
  const created = await res.json();
  return { ok: true, document: created.name };
}

async function sendViaResend(env, recipients, payload, subject, textBody, htmlBody) {
  if (!env.RESEND_API_KEY) return { skipped: true };

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL || 'Ionity Global <onboarding@resend.dev>',
      to: recipients,
      reply_to: payload.email,
      subject,
      text: textBody,
      html: htmlBody
    })
  });

  if (!res.ok) {
    throw new Error(`Resend failed (${res.status}): ${await res.text()}`);
  }
  return { ok: true, id: (await res.json()).id };
}

async function handleContact(request, env) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON payload' }, 400, request, env);
  }

  // Honeypot spam trap
  if (payload.website) {
    return jsonResponse({ ok: true, status: 'accepted' }, 200, request, env);
  }

  const name = String(payload.name || '').trim();
  const email = String(payload.email || '').trim();
  const company = String(payload.company || '').trim();
  const service = String(payload.service || 'General Inquiry').trim();
  const message = String(payload.message || '').trim();

  if (!name || !email || !message) {
    return jsonResponse({ ok: false, error: 'Name, email, and message are required.' }, 400, request, env);
  }

  const recipients = (env.NOTIFY_RECIPIENTS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const toList = recipients.length ? recipients : DEFAULT_RECIPIENTS;

  const subject = payload.subject
    ? `[ionity.co.za] ${String(payload.subject).trim()}`
    : `[ionity.co.za] ${service} — Inquiry from ${name}`;

  const textBody = [
    `New inquiry from ionity.co.za`,
    `--------------------------------`,
    `Name: ${name}`,
    `Email: ${email}`,
    `Company: ${company || 'N/A'}`,
    `Service: ${service}`,
    `Source: ${payload.source || 'ionity.co.za'}`,
    ``,
    `Message:`,
    message
  ].join('\n');

  const htmlBody = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;color:#111;">
      <h2 style="color:#0077aa;margin-bottom:8px;">New Inquiry — ionity.co.za</h2>
      <p><strong>Name:</strong> ${escapeHtml(name)}<br/>
      <strong>Email:</strong> ${escapeHtml(email)}<br/>
      <strong>Company:</strong> ${escapeHtml(company || 'N/A')}<br/>
      <strong>Service:</strong> ${escapeHtml(service)}</p>
      <hr style="border:none;border-top:1px solid #ddd;margin:16px 0;" />
      <p style="white-space:pre-wrap;">${escapeHtml(message)}</p>
    </div>
  `;

  const results = {};
  const errors = [];

  try {
    results.firebase = await writeFirebaseMailDoc(env, toList, payload, subject, textBody, htmlBody);
  } catch (err) {
    errors.push(err.message);
  }

  try {
    results.resend = await sendViaResend(env, toList, payload, subject, textBody, htmlBody);
  } catch (err) {
    errors.push(err.message);
  }

  const delivered = Boolean(results.firebase?.ok || results.resend?.ok);
  if (!delivered) {
    return jsonResponse(
      {
        ok: false,
        error: errors.length ? errors.join(' | ') : 'No mailer backend configured yet.',
        results
      },
      502,
      request,
      env
    );
  }

  return jsonResponse({ ok: true, notified: toList, results }, 200, request, env);
}

async function handleAedi(request, env) {
  if (!env.GEMINI_API_KEY) {
    return jsonResponse({ ok: false, error: 'GEMINI_API_KEY not configured' }, 503, request, env);
  }

  const body = await request.json().catch(() => ({}));
  const userMessage = String(body.message || '').trim();
  if (!userMessage) {
    return jsonResponse({ ok: false, error: 'Message required' }, 400, request, env);
  }

  const systemPrompt =
    'You are AEDi, the senior AI Systems Advisor for Ionity Global (Pty) Ltd (ionity.co.za), founded by Johan van Antwerp in Pretoria, South Africa. ' +
    'Be concise, executive, and practical. Ionity Global delivers 5 core global services: ' +
    '1) AI Document Automation, 2) AI Onboarding & Knowledge Systems (RAG), 3) Cloud Migration & Modernization, ' +
    '4) Technical Advisory & AI Strategy (Policy 986 AED), and 5) IT, Security & AI Audits. ' +
    'Direct contact: WhatsApp +27 64 699 9877, email ai@ionity.today and robin.d@ionity.today.';

  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }]
      })
    }
  );

  if (!geminiRes.ok) {
    return jsonResponse({ ok: false, error: 'Upstream AI error' }, 502, request, env);
  }

  const data = await geminiRes.json();
  const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return jsonResponse({ ok: true, reply }, 200, request, env);
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'ionity-contact-mailer' }, 200, request, env);
    }
    if (url.pathname === '/api/contact' && request.method === 'POST') {
      return handleContact(request, env);
    }
    if (url.pathname === '/api/aedi' && request.method === 'POST') {
      return handleAedi(request, env);
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404, request, env);
  }
};
