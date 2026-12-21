/**
 * VaCa Marquetry — partner programme page (AFF-007A).
 *
 * Two independent pieces, both LOCAL ONLY:
 *   1. the earnings calculator — plain arithmetic in the page, no network call;
 *   2. the partner application form — client-side validation and a real submission to the Intake gateway.
 *
 * RELEASE GATE: PARTNER_APPLICATION_ENDPOINT is empty on purpose. While it is empty the form is disabled, a notice
 * says applications are not open, and NO network request is ever made and nothing can look received. The endpoint is
 * filled in only by aff-007b-prep/release/partners-go-live.mjs, after the privacy text is published, the gates are
 * confirmed and the Intake endpoint has just been verified (ACTIVATION_PLAN_V2). Response contract: see classify().
 *
 * Strings: window.VACA_I18N.partners (assets/js/i18n/<lang>.js).
 */
(function () {
  'use strict';

  var I18N = window.VACA_I18N || {};
  var LANG = I18N.lang || (document.documentElement.getAttribute('lang') || 'en').slice(0, 2).toLowerCase();
  var T = I18N.partners;

  /* AFF-007I limited pilot: applications are accepted ONLY from the Italian and English pages and only with an Italian or
     English reply language. The other five pages ship without a form; this guard also stops a form injected into them and any
     payload carrying another reply language, whatever the endpoint. Remove when the pilot widens. */
  var PILOT_LANGS = ['en', 'it'];
  var PILOT_OPEN = PILOT_LANGS.indexOf(LANG) > -1;

  /* ================================================================
     1 — EARNINGS CALCULATOR
     Local arithmetic. commission = artwork value x completed sales x rate.
     The rate lives in one place: data-rate on the calculator element.
     ================================================================ */
  (function () {
    var box = document.getElementById('partner-calc');
    if (!box || !T) return;

    var valueEl  = document.getElementById('pc-value');
    var countEl  = document.getElementById('pc-count');
    var valueOut = document.getElementById('pc-value-out');
    var countOut = document.getElementById('pc-count-out');
    var perOut   = document.getElementById('pc-per-sale');
    var totalOut = document.getElementById('pc-total');
    if (!valueEl || !countEl || !totalOut) return;

    var rate = parseFloat(box.getAttribute('data-rate'));
    if (!(rate > 0 && rate < 1)) rate = 0.10;

    var money, plain;
    try {
      money = new Intl.NumberFormat(LANG, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, minimumFractionDigits: 0 });
      plain = new Intl.NumberFormat(LANG, { maximumFractionDigits: 0 });
    } catch (e) {
      money = { format: function (n) { return 'EUR ' + Math.round(n); } };
      plain = { format: function (n) { return String(Math.round(n)); } };
    }

    function render() {
      var value = Math.max(0, parseInt(valueEl.value, 10) || 0);
      var count = Math.max(0, parseInt(countEl.value, 10) || 0);
      var per   = value * rate;
      var total = per * count;
      if (valueOut) valueOut.textContent = money.format(value);
      if (countOut) countOut.textContent = plain.format(count);
      if (perOut)   perOut.textContent   = money.format(per);
      totalOut.textContent = money.format(total);
      box.setAttribute('data-total', String(Math.round(total * 100) / 100));
    }

    valueEl.addEventListener('input', render);
    countEl.addEventListener('input', render);
    render();

    /* Read-only hook for the test suite: the same arithmetic, callable. */
    window.vacaPartnerCommission = function (value, count, r) {
      var rr = (typeof r === 'number' && r > 0 && r < 1) ? r : rate;
      return Math.max(0, Number(value) || 0) * Math.max(0, Number(count) || 0) * rr;
    };
  })();

  /* ================================================================
     2 — APPLICATION FORM
     ================================================================ */
  (function () {
    var form = document.getElementById('partner-form');
    if (!form || !T || !PILOT_OPEN) return;

    /* EMPTY = release gate closed (no request is ever made). See the file header before changing this. */
    var PARTNER_APPLICATION_ENDPOINT = 'https://hook.eu2.make.com/kueiqfje521wbtj3p2ss6nspxjkktpjg';

    var submitBtn = document.getElementById('partner-submit');
    var okBox     = document.getElementById('partner-success');
    var dupBox    = document.getElementById('partner-duplicate');
    var errBox    = document.getElementById('partner-error');
    var refOut    = document.getElementById('partner-ref');
    if (!submitBtn) return;

    /* AFF-007B-QA: these rules are the SAME as the gateway's (aff-007b-prep/gateway/gateway-core.mjs: RX, LIMITS,
       CATEGORIES, LANGS). The gateway stays the authority; the page only has to never accept what it will refuse,
       because a refused application shows the error state instead of "received". Test: aff-007b-qa/tests/validation-parity. */
    var EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
    var ANGLE_RE = /[<>]/;
    var CATEGORIES = ['Wedding photographer', 'Family photographer', 'Pet photographer', 'Wedding planner', 'Interior designer', 'Architect', 'Art consultant', 'Content creator', 'Other'];
    var LANGS = PILOT_LANGS;   /* gateway accepts all seven; the pilot page offers two */
    var L = { name: [2, 80], business: 120, country: [2, 60], email: 254, website: 200, profile: 200, message: [20, 1200] };

    function websiteOk(w) {
      if (!w) return true;
      if (w.length > L.website) return false;
      try {
        var u = new URL(/^https?:\/\//i.test(w) ? w : 'https://' + w);
        return /^https?:$/.test(u.protocol) && u.hostname.indexOf('.') > -1;
      } catch (e) { return false; }
    }
    /* Pure check: values -> [[field, message key]]. No DOM. Also exposed read-only for the test suite. */
    function check(v) {
      var bad = [];
      var n = (v.partner_name || '').length;
      if (n < L.name[0] || n > L.name[1]) bad.push(['partner_name', 'errName']);
      if (!v.email) bad.push(['email', 'errEmail']);
      else if (v.email.length > L.email || !EMAIL_RE.test(v.email)) bad.push(['email', 'errEmailValid']);
      if (CATEGORIES.indexOf(v.category) < 0) bad.push(['category', 'errCategory']);
      var c = (v.country || '').length;
      if (c < L.country[0] || c > L.country[1]) bad.push(['country', 'errCountry']);
      if (LANGS.indexOf(v.preferred_language) < 0) bad.push(['preferred_language', 'errLanguage']);
      var m = (v.message || '').length;
      if (m < L.message[0]) bad.push(['message', 'errMessage']);
      else if (m > L.message[1]) bad.push(['message', 'errMessageLong']);
      if (!websiteOk(v.partner_website || '')) bad.push(['partner_website', 'errWebsite']);
      if ((v.business_name || '').length > L.business) bad.push(['business_name', 'errChars']);
      if ((v.profile || '').length > L.profile || /[\n\r]/.test(v.profile || '')) bad.push(['profile', 'errChars']);
      ['partner_name', 'business_name', 'country', 'profile', 'message', 'partner_website'].forEach(function (k) {
        if (ANGLE_RE.test(v[k] || '') && !bad.some(function (b) { return b[0] === k; })) bad.push([k, 'errChars']);
      });
      if (v.privacy_ack !== true) bad.push(['privacy_ack', 'errConsent']);
      return bad;
    }
    window.vacaPartnerCheck = function (values) {
      var v = {}; values = values || {};
      Object.keys(values).forEach(function (k) { v[k] = typeof values[k] === 'string' ? values[k].replace(/^\s+|\s+$/g, '') : values[k]; });   /* the form trims every field, so does the hook */
      return check(v).map(function (b) { return b[0]; });
    };

    /* One id per form load, reused across retries of the same application, so a
       retry after a network error is recognisable as the same application and not
       as a second one. Same pattern as enquiry_id on the enquiry forms. */
    function newApplicationId() {
      var d = new Date();
      var day = String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      var rnd = (window.crypto && typeof window.crypto.randomUUID === 'function')
        ? window.crypto.randomUUID().replace(/-/g, '').slice(0, 10)
        : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).slice(0, 12);
      return 'PA-' + day + '-' + rnd.toUpperCase();
    }
    var applicationId = newApplicationId();
    /* read-only hook for the test suite (same pattern as vacaPartnerCommission): proves the id survives failed attempts */
    window.vacaPartnerApplicationId = function () { return applicationId; };

    /* Applications already accepted in THIS page view. Nothing is written to the
       browser: duplicate detection across visits is a server-side rule, specified
       in PARTNER_APPLICATION_GATEWAY.md §4, not something the page can enforce. */
    var acceptedEmails = {};
    var sending = false;

    function field(input) { return input && input.closest ? input.closest('.field') : null; }
    function clearErrors() {
      form.querySelectorAll('.has-error').forEach(function (el) { el.classList.remove('has-error'); });
      form.querySelectorAll('.field-error-text').forEach(function (el) { el.remove(); });
      var fe = form.querySelector('.form-error-msg');
      if (fe) fe.remove();
    }
    function fieldError(input, msg) {
      var f = field(input) || (input && input.parentElement);
      if (!f) return;
      f.classList.add('has-error');
      var p = document.createElement('p');
      p.className = 'field-error-text';
      p.textContent = msg;
      f.appendChild(p);
    }
    function setLoading(on) {
      sending = on;
      submitBtn.disabled = on;
      submitBtn.textContent = on ? T.sending : T.submit;
      submitBtn.style.opacity = on ? '0.6' : '';
    }
    function show(box) {
      [okBox, dupBox, errBox].forEach(function (b) { if (b) b.style.display = 'none'; });
      if (!box) return;
      box.style.display = 'block';
      try { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    }
    function funnel(name, params) {
      if (typeof window.vacaFunnelEvent === 'function') window.vacaFunnelEvent(name, params);
    }
    function get(name) { return form.querySelector('[name="' + name + '"]'); }
    function val(name) { var el = get(name); return el ? String(el.value || '').replace(/^\s+|\s+$/g, '') : ''; }

    function values() {
      var o = {};
      ['partner_name', 'business_name', 'category', 'country', 'email', 'partner_website', 'profile', 'preferred_language', 'message'].forEach(function (k) { o[k] = val(k); });
      o.privacy_ack = !!(form.querySelector('#pf-consent') || {}).checked;
      return o;
    }
    var ELS = { privacy_ack: '#pf-consent' };
    function validate() {
      clearErrors();
      var bad = check(values()), names = [];
      bad.forEach(function (b) {
        var el = ELS[b[0]] ? form.querySelector(ELS[b[0]]) : get(b[0]);
        fieldError(el, T[b[1]]);
        names.push(b[0]);
      });
      return names;
    }

    /* AFF-007M data minimisation: only scheme + host + path of this page; never the query string, fragment, credentials
       or ';' path parameters, so no campaign/advertising/click identifiers, e-mail addresses or other parameters can travel in source_url.
       Deliberately NOT window.vacaPageUrl() (production attribution, which keeps the query string when advertising consent is granted). */
    function minimalSourceUrl() {
      try {
        var l = window.location;
        if (l.protocol !== 'http:' && l.protocol !== 'https:') return '';
        return (l.protocol + '//' + l.host + String(l.pathname || '/').split(';')[0]).slice(0, 300);
      } catch (e) { return ''; }
    }

    function payload() {
      return {
        application_id:     applicationId,
        partner_name:       val('partner_name'),
        business_name:      val('business_name'),
        category:           val('category'),
        country:            val('country'),
        email:              val('email'),
        partner_website:    val('partner_website'),
        profile:            val('profile'),
        preferred_language: val('preferred_language'),
        message:            val('message'),
        privacy_ack:        !!(form.querySelector('#pf-consent') || {}).checked,
        page_language:      LANG,
        source_url:         minimalSourceUrl(),
        website:            (form.querySelector('.hp-field [name="website"]') || {}).value || ''
      };
    }

    /* ---- AFF-007D: transport + response contract -------------------------------------------------------------
       The gateway (Make "Partner Application Intake", sequential OFF) answers with JSON:
         200 {"status":"pending","application_id":"<same id>"}   -> stored            (the ONLY success)
         422 {"status":"invalid","fields":"a,b"}                 -> nothing stored, fix the fields
         429 {"status":"rate_limited"}                           -> nothing stored, wait
         500 {"status":"error"}                                  -> nothing stored (Airtable refused / failed)
       Anything else is UNCONFIRMED: plain-text "Accepted" (Make's queue reply), HTML, a 200 without the matching
       application_id (also the spam-trap reply), empty or malformed JSON, a timeout, a network error. An unconfirmed
       submission is never shown as received; the visitor may retry and the same application_id is reused
       (the gateway is idempotent per id), unless the visitor changed the data in the meantime. */
    var REQUEST_TIMEOUT_MS = 20000;
    var GATE_OPEN = PARTNER_APPLICATION_ENDPOINT !== '';   /* release gate: closed while the endpoint constant is empty */

    function classify(status, text, id) {
      var j = null, o = null;
      try { j = JSON.parse(text); } catch (e) { j = null; }
      if (j && typeof j === 'object' && !Array.isArray(j)) o = j;
      if (status === 200) return (o && o.status === 'pending' && typeof o.application_id === 'string' && o.application_id === id) ? { kind: 'confirmed', id: o.application_id } : { kind: 'unconfirmed' };
      if (status === 422 && o && o.status === 'invalid') return { kind: 'invalid', fields: typeof o.fields === 'string' ? o.fields.split(',').filter(Boolean) : [] };
      if (status === 429 && o && o.status === 'rate_limited') return { kind: 'rate' };
      if (status === 500 && o && o.status === 'error') return { kind: 'failed' };
      return { kind: 'unconfirmed' };
    }

    /* resolves ALWAYS (never rejects) with {kind: confirmed|invalid|rate|failed|unconfirmed} */
    function send(data) {
      if (PILOT_LANGS.indexOf(data.page_language) < 0 || PILOT_LANGS.indexOf(data.preferred_language) < 0) return Promise.resolve({ kind: 'failed' });   /* AFF-007I: zero requests outside the pilot languages */
      return new Promise(function (resolve) {
        var finished = false, ctl = (typeof AbortController === 'function') ? new AbortController() : null, timer;
        function fin(v) { if (finished) return; finished = true; clearTimeout(timer); resolve(v); }
        timer = setTimeout(function () { fin({ kind: 'unconfirmed' }); if (ctl) { try { ctl.abort(); } catch (e) {} } }, REQUEST_TIMEOUT_MS);
        var opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
        if (ctl) opts.signal = ctl.signal;
        try {
          fetch(PARTNER_APPLICATION_ENDPOINT, opts)
            .then(function (r) { return r.text().then(function (t) { return classify(r.status, t, data.application_id); }); })
            .then(fin)
            .catch(function () { fin({ kind: 'unconfirmed' }); });
        } catch (e) { fin({ kind: 'unconfirmed' }); }
      });
    }

    /* field name the gateway reports -> message key of the SAME translated validation messages */
    var INVALID_KEY = { partner_name: 'errName', business_name: 'errChars', category: 'errCategory', country: 'errCountry', email: 'errEmailValid',
      partner_website: 'errWebsite', profile: 'errChars', preferred_language: 'errLanguage', message: 'errMessage', privacy_ack: 'errConsent' };

    function message(title, text) {
      var h = errBox && errBox.querySelector('h3'), p = errBox && errBox.querySelector('p');
      if (h) h.textContent = title;
      if (p) p.textContent = text;
      show(errBox);
    }

    /* release gate closed: nothing can be sent, nothing can look received */
    var notice = form.querySelector('.partner-mock');
    if (!GATE_OPEN) {
      submitBtn.disabled = true;
      submitBtn.setAttribute('aria-disabled', 'true');
      submitBtn.style.opacity = '0.6';
      if (notice) notice.style.display = 'block';
    } else if (notice) {
      notice.style.display = 'none';
    }

    var done = false;        /* a confirmed application: the form never submits again in this page view */
    var lastSig = '', lastKind = '';

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sending || done) return;                                   /* double click / Enter while in flight */
      if (!GATE_OPEN) { message(T.closedTitle, notice ? notice.textContent : ''); return; }
      /* Spam guard: honeypot filled, or submitted within 3 s of page load */
      if (window.vacaLooksLikeBot && window.vacaLooksLikeBot(form)) {
        funnel('form_submit_error', { form_id: 'partner-form', reason: 'bot' });
        return;
      }
      sending = true;                                                /* locked synchronously, before anything else can run */
      submitBtn.disabled = true;
      var bad = validate();
      if (bad.length) {
        setLoading(false);
        funnel('form_submit_error', { form_id: 'partner-form', reason: 'validation', fields: bad.join(',') });
        var first = form.querySelector('.has-error input, .has-error select, .has-error textarea');
        if (first && first.focus) first.focus();
        return;
      }
      /* same id for a retry of the same application; a NEW id only if the visitor changed the data after an
         unconfirmed attempt (otherwise the gateway would answer "already have it" and silently drop the edit) */
      var sig = JSON.stringify(values());
      if (lastKind === 'unconfirmed' && sig !== lastSig) applicationId = newApplicationId();
      lastSig = sig;
      var data = payload();
      /* Duplicate inside this page view: do not send the same application twice */
      if (acceptedEmails[data.email.toLowerCase()]) {
        if (refOut) refOut.textContent = acceptedEmails[data.email.toLowerCase()];
        setLoading(false);
        show(dupBox);
        funnel('partner_application_duplicate', { form_id: 'partner-form' });
        return;
      }
      setLoading(true);
      send(data).then(function (res) {
        lastKind = res.kind;
        if (res.kind === 'confirmed') {
          done = true;
          acceptedEmails[data.email.toLowerCase()] = res.id;
          submitBtn.textContent = T.submit;
          form.style.display = 'none';
          if (refOut) refOut.textContent = res.id;
          show(okBox);
          funnel('partner_application_submit', { form_id: 'partner-form' });
          return;
        }
        setLoading(false);
        if (res.kind === 'invalid') {
          clearErrors();
          var any = false;
          res.fields.forEach(function (n) {
            var key = INVALID_KEY[n]; if (!key) return;
            var el = ELS[n] ? form.querySelector(ELS[n]) : get(n);
            if (el) { fieldError(el, T[key]); any = true; }
          });
          message(T.invalidTitle, T.invalidText);
          var f1 = form.querySelector('.has-error input, .has-error select, .has-error textarea');
          if (f1 && f1.focus) f1.focus();
          funnel('form_submit_error', { form_id: 'partner-form', reason: 'server_invalid', fields: res.fields.join(',') });
        } else if (res.kind === 'rate') {
          message(T.rateTitle, T.rateText);
          funnel('form_submit_error', { form_id: 'partner-form', reason: 'rate_limited' });
        } else if (res.kind === 'failed') {
          message(T.failTitle, T.failText);
          funnel('form_submit_error', { form_id: 'partner-form', reason: 'server_error' });
        } else {
          message(T.unconfirmedTitle, T.unconfirmedText);
          funnel('form_submit_error', { form_id: 'partner-form', reason: 'unconfirmed' });
        }
      });
    });
  })();
})();
