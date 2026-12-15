/**
 * AEDi AI Assistant (v2 Intelligent Engine) + Floating WhatsApp Me Button
 * Ionity Global (Pty) Ltd — ionity.co.za | Policy 986 AED
 */
(function () {
  'use strict';

  const WORKER_BASE = window.IONITY_WORKER_URL || 'https://ionity-contact-mailer.ionity.workers.dev';
  const WHATSAPP_NUMBER = '27646999877';
  const WHATSAPP_DEFAULT_MSG = encodeURIComponent(
    "Hi Ionity Global, I'd like to discuss an AI or cloud project."
  );

  // Rich local knowledge base + semantic intent matcher (used instantly or as fallback if Worker LLM isn't configured)
  const KNOWLEDGE = [
    {
      id: 'document-automation',
      keywords: ['document', 'ocr', 'pdf', 'invoice', 'contract', 'idp', 'paperwork', 'extract', 'form', 'scan'],
      title: 'AI Document Automation',
      reply:
        'AI Document Automation (IDP) is one of our highest-ROI deployments:\n\n' +
        '• Automated extraction from invoices, contracts, compliance packs, and PDFs\n' +
        '• Human-in-the-loop validation & ERP/CRM/SharePoint integration\n' +
        '• POPIA-compliant local or cloud processing\n\n' +
        'Typical delivery: 2–4 weeks for a production pilot. Want to scope a workflow or chat directly on WhatsApp?'
    },
    {
      id: 'onboarding',
      keywords: ['onboard', 'onboarding', 'training', 'hr', 'knowledge', 'rag', 'sop', 'employee', 'client', 'wiki'],
      title: 'AI Onboarding & Knowledge Systems',
      reply:
        'AI Onboarding & Knowledge Systems eliminate repetitive handoffs:\n\n' +
        '• Instant RAG knowledge assistant trained on your SOPs, policies, and docs\n' +
        '• Automated client & employee onboarding checklists, intake, and provisioning\n' +
        '• Role-based access control under Policy 986 AED\n\n' +
        'Great for teams scaling fast without losing institutional knowledge.'
    },
    {
      id: 'cloud-migration',
      keywords: ['cloud', 'migrat', 'aws', 'azure', 'gcp', 'cloudflare', 'firebase', 'server', 'infra', 'devops', 'edge'],
      title: 'Cloud Migration & Modernization',
      reply:
        'Cloud Migration & Modernization — built for zero-downtime transitions:\n\n' +
        '• AWS, Azure, Google Cloud, Cloudflare Workers, and Firebase architectures\n' +
        '• Legacy lift-and-modernize, tenant moves, and FinOps cost reduction\n' +
        '• Hybrid edge-to-cloud continuity for industrial & enterprise workloads\n\n' +
        'We handle the full cutover, security hardening, and handover documentation.'
    },
    {
      id: 'advisory',
      keywords: ['advis', 'strategy', 'cto', 'roadmap', 'consult', 'architecture', 'vendor', 'governance', 'policy', '986'],
      title: 'Technical Advisory & AI Strategy',
      reply:
        'Technical Advisory & AI Strategy gives leadership clarity before spending:\n\n' +
        '• Fractional AI & Cloud Architecture led by Johan van Antwerp\n' +
        '• Vendor & build-vs-buy evaluations, realistic ROI roadmaps\n' +
        '• Policy 986 AED governance, POPIA & zero-trust AI guardrails\n\n' +
        'Available as focused executive sprints or monthly retainers.'
    },
    {
      id: 'audits',
      keywords: ['audit', 'security', 'compliance', 'forensic', 'review', 'risk', 'pen', 'popia', 'iso', 'cost'],
      title: 'IT, Security & AI Audits',
      reply:
        'IT, Security & AI Audits deliver an independent, executive-grade baseline:\n\n' +
        '• Cloud, network, identity (SSO/IAM), and AI readiness assessments\n' +
        '• Actionable remediation roadmap ranked by risk and cost impact\n' +
        '• Clear close-out evidence packs for boards, insurers, and regulators\n\n' +
        'Want us to run an initial readiness check on your stack?'
    },
    {
      id: 'pricing',
      keywords: ['price', 'pricing', 'cost', 'quote', 'budget', 'rate', 'how much', 'retainer'],
      title: 'Engagement & Pricing',
      reply:
        'We structure engagements in 3 clear tiers:\n\n' +
        '1. Discovery & Audit Sprint (fixed scope, 1–2 weeks)\n' +
        '2. Production Pilot / Implementation (fixed milestone delivery)\n' +
        '3. Ongoing Technical Advisory & Managed AI (monthly retainer)\n\n' +
        'Share your goal in the Contact form or message us on WhatsApp (+27 64 699 9877) for a tailored quote.'
    },
    {
      id: 'contact',
      keywords: ['contact', 'email', 'phone', 'call', 'whatsapp', 'johan', 'robin', 'talk', 'meet', 'book'],
      title: 'Direct Contact',
      reply:
        'You can reach the Ionity Global team directly:\n\n' +
        '• WhatsApp / Call: +27 64 699 9877\n' +
        '• Email: ai@ionity.today | robin.d@ionity.today\n' +
        '• Or submit the Contact tab — it notifies Johan, AI Desk, and Robin immediately.'
    }
  ];

  const conversationHistory = [];

  function matchLocalIntent(input) {
    const text = input.toLowerCase();
    let best = null;
    let bestScore = 0;

    for (const item of KNOWLEDGE) {
      let score = 0;
      for (const kw of item.keywords) {
        if (text.includes(kw)) score += kw.length > 4 ? 2 : 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }

    if (best && bestScore > 0) {
      return best.reply;
    }

    if (/^(hi|hello|hey|good\s|howzit|sup)/i.test(text.trim())) {
      return (
        'Hello — I am AEDi, Ionity Global\'s AI Systems Advisor.\n\n' +
        'I can help you scope any of our 5 core global services:\n' +
        '1. AI Document Automation\n' +
        '2. AI Onboarding & Knowledge Systems\n' +
        '3. Cloud Migration & Modernization\n' +
        '4. Technical Advisory & AI Strategy\n' +
        '5. IT, Security & AI Audits\n\n' +
        'What are you looking to solve today?'
      );
    }

    return (
      'Understood. Ionity Global focuses on 5 high-impact enterprise AI services: ' +
      'Document Automation, AI Onboarding, Cloud Migration, Technical Advisory, and IT/Security Audits.\n\n' +
      'Tell me a bit about your current stack or bottleneck, or tap "WhatsApp Me" to speak directly with Johan.'
    );
  }

  async function askAedi(userText) {
    conversationHistory.push({ role: 'user', content: userText });

    // Try live Cloudflare Worker AI endpoint first if reachable
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${WORKER_BASE}/api/aedi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userText,
          history: conversationHistory.slice(-6)
        }),
        signal: controller.signal
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (data && data.reply) {
          conversationHistory.push({ role: 'assistant', content: data.reply });
          return data.reply;
        }
      }
    } catch (_) {
      // Fall back gracefully to local semantic engine
    }

    const localReply = matchLocalIntent(userText);
    conversationHistory.push({ role: 'assistant', content: localReply });
    return localReply;
  }

  function mountUI() {
    if (document.getElementById('ion-fab-stack')) return;

    const stack = document.createElement('div');
    stack.id = 'ion-fab-stack';
    stack.className = 'ion-fab-stack';
    stack.innerHTML = `
      <a class="ion-whatsapp-fab"
         href="https://wa.me/${WHATSAPP_NUMBER}?text=${WHATSAPP_DEFAULT_MSG}"
         target="_blank" rel="noopener noreferrer"
         aria-label="WhatsApp Me">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.46 0 .1 5.36.1 11.96c0 2.1.55 4.16 1.6 5.97L0 24l6.24-1.64a11.9 11.9 0 0 0 5.82 1.49h.01c6.6 0 11.96-5.36 11.96-11.96 0-3.2-1.24-6.2-3.51-8.41zm-8.46 18.36h-.01a9.9 9.9 0 0 1-5.05-1.38l-.36-.22-3.7.97.99-3.6-.24-.37a9.89 9.89 0 0 1-1.52-5.28c0-5.47 4.45-9.92 9.93-9.92 2.65 0 5.14 1.03 7.01 2.91a9.86 9.86 0 0 1 2.91 7.02c0 5.47-4.46 9.92-9.96 9.92zm5.44-7.43c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.21 5.09 4.5.71.31 1.27.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35z"/>
        </svg>
        <span>WhatsApp Me</span>
      </a>
      <button type="button" class="ion-aedi-fab" id="ion-aedi-toggle" aria-expanded="false" aria-controls="ion-aedi-panel">
        <span class="ion-aedi-pulse"></span>
        <span>Ask AEDi AI</span>
      </button>
    `;

    const panel = document.createElement('section');
    panel.id = 'ion-aedi-panel';
    panel.className = 'ion-aedi-panel';
    panel.setAttribute('aria-label', 'AEDi AI Assistant');
    panel.innerHTML = `
      <div class="ion-aedi-header">
        <div class="ion-aedi-title">
          <span class="ion-aedi-pulse"></span>
          <div>
            <strong>AEDi AI ADVISOR</strong>
            <span>Ionity Global &bull; Policy 986 AED</span>
          </div>
        </div>
        <button type="button" class="ion-aedi-close" id="ion-aedi-close" aria-label="Close AEDi AI">&times;</button>
      </div>
      <div class="ion-aedi-messages" id="ion-aedi-messages"></div>
      <div class="ion-aedi-chips" id="ion-aedi-chips">
        <button type="button" class="ion-chip" data-q="Tell me about AI Document Automation">Document Automation</button>
        <button type="button" class="ion-chip" data-q="How does AI Onboarding work?">AI Onboarding</button>
        <button type="button" class="ion-chip" data-q="Help with Cloud Migration">Cloud Migration</button>
        <button type="button" class="ion-chip" data-q="Book an IT & AI Audit">IT &amp; AI Audits</button>
        <button type="button" class="ion-chip" data-q="How do I contact Johan?">Direct Contact</button>
      </div>
      <form class="ion-aedi-form" id="ion-aedi-form">
        <input type="text" id="ion-aedi-input" placeholder="Ask about AI services, audits, cloud..." autocomplete="off" required />
        <button type="submit">Send</button>
      </form>
    `;

    document.body.appendChild(panel);
    document.body.appendChild(stack);

    const toggleBtn = document.getElementById('ion-aedi-toggle');
    const closeBtn = document.getElementById('ion-aedi-close');
    const messagesEl = document.getElementById('ion-aedi-messages');
    const formEl = document.getElementById('ion-aedi-form');
    const inputEl = document.getElementById('ion-aedi-input');
    const chipsEl = document.getElementById('ion-aedi-chips');

    function appendMsg(role, text) {
      const div = document.createElement('div');
      div.className = `ion-msg ${role}`;
      div.textContent = text;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return div;
    }

    appendMsg(
      'bot',
      'Welcome to Ionity Global. I am AEDi AI.\nAsk me about Document Automation, AI Onboarding, Cloud Migration, Technical Advisory, or Audits.'
    );

    async function handleSend(text) {
      const trimmed = text.trim();
      if (!trimmed) return;
      appendMsg('user', trimmed);
      const thinking = appendMsg('bot', 'Analyzing...');
      const reply = await askAedi(trimmed);
      thinking.textContent = reply;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    toggleBtn.addEventListener('click', () => {
      const open = panel.classList.toggle('open');
      toggleBtn.setAttribute('aria-expanded', String(open));
      if (open) inputEl.focus();
    });

    closeBtn.addEventListener('click', () => {
      panel.classList.remove('open');
      toggleBtn.setAttribute('aria-expanded', 'false');
    });

    chipsEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.ion-chip');
      if (!chip) return;
      handleSend(chip.dataset.q || chip.textContent);
    });

    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = inputEl.value;
      inputEl.value = '';
      handleSend(val);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUI);
  } else {
    mountUI();
  }
})();
