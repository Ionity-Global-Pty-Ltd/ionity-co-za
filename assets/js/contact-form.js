/**
 * Contact Form Handler — Cloudflare Worker + Firebase Mailer
 * Notifies: johanvanantwerp@gmail.com, ai@ionity.today, robin.d@ionity.today
 */
(function () {
  'use strict';

  const WORKER_ENDPOINT =
    (window.IONITY_WORKER_URL || 'https://ionity-contact-mailer.ionity.workers.dev') + '/api/contact';

  const FALLBACK_RECIPIENTS = 'johanvanantwerp@gmail.com,ai@ionity.today,robin.d@ionity.today';

  function initContactForm() {
    const form = document.getElementById('ionity-contact-form');
    if (!form) return;

    const submitBtn = document.getElementById('send-btn');
    const statusEl = document.getElementById('contact-status');

    function setStatus(message, type) {
      if (!statusEl) return;
      statusEl.textContent = message;
      statusEl.className = `contact-status ${type || ''}`;
      statusEl.style.display = 'block';
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const payload = {
        name: (document.getElementById('name')?.value || '').trim(),
        email: (document.getElementById('email')?.value || '').trim(),
        company: (document.getElementById('company')?.value || '').trim(),
        service: (document.getElementById('service')?.value || 'General Inquiry').trim(),
        subject: (document.getElementById('subject')?.value || '').trim(),
        message: (document.getElementById('message')?.value || '').trim(),
        website: (document.getElementById('website_hp')?.value || '').trim(), // honeypot
        source: window.location.href
      };

      if (!payload.name || !payload.email || !payload.message) {
        setStatus('Please fill in your name, email, and message.', 'error');
        return;
      }

      const originalLabel = submitBtn ? submitBtn.textContent : 'Send Inquiry';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Transmitting...';
      }
      setStatus('Sending your inquiry to the Ionity Global team...', 'pending');

      try {
        const res = await fetch(WORKER_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok || data.ok === false) {
          throw new Error(data.error || `Request failed (${res.status})`);
        }

        setStatus(
          'Message received! Johan, AI Desk (ai@ionity.today), and Robin (robin.d@ionity.today) have been notified.',
          'success'
        );
        form.reset();
      } catch (err) {
        console.error('Contact form submission error:', err);
        const subjectEnc = encodeURIComponent(payload.subject || `[${payload.service}] Inquiry from ${payload.name}`);
        const bodyEnc = encodeURIComponent(
          `Name: ${payload.name}\nEmail: ${payload.email}\nCompany: ${payload.company}\nService: ${payload.service}\n\n${payload.message}`
        );
        if (statusEl) {
          statusEl.className = 'contact-status error';
          statusEl.style.display = 'block';
          statusEl.innerHTML =
            'Unable to reach the live mailer right now. ' +
            `<a href="mailto:${FALLBACK_RECIPIENTS}?subject=${subjectEnc}&body=${bodyEnc}" style="color:#00d2ff;text-decoration:underline;">Click here to send via your email app</a> ` +
            'or message us directly on <a href="https://wa.me/27646999877" target="_blank" rel="noopener noreferrer" style="color:#25d366;text-decoration:underline;">WhatsApp</a>.';
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalLabel;
        }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initContactForm);
  } else {
    initContactForm();
  }
})();
