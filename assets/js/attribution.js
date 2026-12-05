/* ================================================================
   VaCa Marquetry — attribution.js  v2
   Phase 1 — Marketing Attribution Collector
   Phase 2 — Payload helper (forms + WhatsApp), last-touch primary
   Phase 4 — Google Ads conversion layer (vacaTrackConversion)

   Captures marketing attribution on landing and persists it to
   localStorage under `vaca_attribution`:

     • first_touch — WRITE ONCE. The original visitor attribution,
       never overwritten on later visits.
     • last_touch  — initialised on first visit, then refreshed on
       any later visit that carries NEW campaign parameters
       (gclid / gbraid / wbraid / fbclid / any utm_*). Visits with
       no parameters preserve the previous last_touch.
     • last_click  — (v2) most recent visit carrying a Google click ID
       (gclid / gbraid / wbraid); only replaced by a newer click.

   CONSENT FIRST (ADS handoff WEB-03, option B, owner decision 2026-12-04):
   nothing is written to the browser before the visitor clicks Accept.
   Until then the touch lives only in memory (memStore) for the current
   page, so a form sent from a gclid/utm landing page still carries it.
   On Accept, main.js fires the 'vaca:consent-granted' event and the
   in-memory touch is saved. Without an "accepted" choice, any identifier
   left by older versions of the site is removed on page load.
   Loads before main.js on every page.
   ================================================================ */
(function () {
  'use strict';

  var KEY = 'vaca_attribution';
  var CONSENT_KEY = 'vaca_cookie_consent';

  /* Identifiers that may only be stored after Accept. vaca_cookie_consent
     (the choice itself) and vaca_last_artwork (pre-fills the WhatsApp
     message the visitor asks for, no identifier) are not gated. */
  var GATED_LOCAL   = [KEY, 'vaca_visitor_id'];
  var GATED_SESSION = ['vaca_session_id', 'vaca_session_start', 'vaca_pages_visited',
                       'vaca_intent_score', 'vaca_lead_source', 'vaca_page_visited', 'vaca_interaction_type'];

  function consentGranted() {
    try { return localStorage.getItem(CONSENT_KEY) === 'accepted'; } catch (e) { return false; }
  }
  window.vacaConsentGranted = consentGranted;

  function purgeGated() {
    var i;
    for (i = 0; i < GATED_LOCAL.length; i++)   { try { localStorage.removeItem(GATED_LOCAL[i]); } catch (e) {} }
    for (i = 0; i < GATED_SESSION.length; i++) { try { sessionStorage.removeItem(GATED_SESSION[i]); } catch (e) {} }
  }

  /* This page's attribution, kept in memory whatever the consent state */
  var memStore = null;

  /* Advertising click identifiers: never sent to our CRM before Accept
     (owner review 2026-12-04). utm_* campaign labels are not identifiers
     and are kept. */
  var CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid'];
  function stripClickIds(url) {
    if (!url) return url;
    try {
      var u = new URL(url, window.location.href);
      var hit = false;
      for (var i = 0; i < CLICK_IDS.length; i++) { if (u.searchParams.has(CLICK_IDS[i])) { u.searchParams.delete(CLICK_IDS[i]); hit = true; } }
      return hit ? u.href : url;
    } catch (e) { return url; }
  }
  /* The current page URL as it may be sent to the CRM (source_url etc.) */
  window.vacaPageUrl = function () {
    var href = window.location.href;
    return consentGranted() ? href : stripClickIds(href);
  };

  /* QA test submissions: open the page with ?vaca_qa=1 (owner rule 2026-12-04).
     - payload carries qa_test=yes
     - NO Google Ads conversion is ever sent (explicitly suppressed)
     - GA4 events go to GA4 only (send_to), renamed qa_<event> so they are
       not key events, with traffic_type=internal
     - a GA4 event qa_ads_conversion_suppressed records the label that a real
       submission would have used, so the Ads wiring can still be verified. */
  var QA = /[?&]vaca_qa=1(&|$)/.test(window.location.search || '');
  var GA4_ID = 'G-1ZGRMFLES7';
  window.vacaIsQA = function () { return QA; };

  /* Campaign parameters read from the URL query string */
  var PARAM_FIELDS = [
    'gclid', 'gbraid', 'wbraid', 'fbclid',
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'
  ];

  function nowISO() {
    try { return new Date().toISOString(); } catch (e) { return ''; }
  }

  /* Read the campaign parameters from the current URL */
  function readParams() {
    var out = {};
    var qs = null;
    try { qs = new URLSearchParams((window.location && window.location.search) || ''); }
    catch (e) { qs = null; }
    for (var i = 0; i < PARAM_FIELDS.length; i++) {
      var k = PARAM_FIELDS[i];
      var v = qs ? qs.get(k) : null;
      out[k] = v ? String(v).trim() : '';
    }
    return out;
  }

  /* Build a full touch snapshot: params + browser context */
  function buildTouch() {
    var t   = readParams();
    var loc = window.location || {};
    t.referrer     = (typeof document !== 'undefined' && document.referrer) ? document.referrer : '';
    t.landing_page = loc.href || '';
    t.hostname     = loc.hostname || '';
    t.pathname     = loc.pathname || '';
    return t;
  }

  /* Does this touch carry any campaign parameter? */
  function hasCampaignData(touch) {
    for (var i = 0; i < PARAM_FIELDS.length; i++) {
      if (touch[PARAM_FIELDS[i]]) return true;
    }
    return false;
  }

  function clone(src, extra) {
    var out = {}, k;
    for (k in src) { if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k]; }
    if (extra) { for (k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) out[k] = extra[k]; } }
    return out;
  }

  function safeParse(raw) {
    if (!raw) return null;
    try { var o = JSON.parse(raw); return (o && typeof o === 'object') ? o : null; }
    catch (e) { return null; }
  }

  try {
    var granted = consentGranted();
    if (!granted) purgeGated();

    var store   = (granted && safeParse(localStorage.getItem(KEY))) || {};
    var current = buildTouch();
    var now     = nowISO();
    var hasData = hasCampaignData(current);
    var changed = false;

    /* first_touch — WRITE ONCE, never overwritten */
    if (!store.first_touch) {
      store.first_touch = clone(current, { first_visit_at: now });
      changed = true;
    }

    /* last_touch — set on first visit; afterwards only refresh when
       new campaign parameters are present. No params => preserve. */
    if (!store.last_touch) {
      store.last_touch = clone(current, { updated_at: now });
      changed = true;
    } else if (hasData) {
      store.last_touch = clone(current, { updated_at: now });
      changed = true;
    }

    /* last_click — most recent touch carrying a Google click ID
       (gclid / gbraid / wbraid). Only replaced by a newer click, so a
       later UTM-only visit (e.g. Instagram) cannot erase the ad click
       that Google Ads needs for conversion upload. */
    if (current.gclid || current.gbraid || current.wbraid) {
      store.last_click = clone(current, { updated_at: now });
      changed = true;
    }

    if (granted && changed) localStorage.setItem(KEY, JSON.stringify(store));
    memStore = store;

    /* Read-only convenience accessor for debugging / later phases.
       Does not mutate stored state. */
    try { window.vacaAttribution = store; } catch (e) {}

  } catch (e) {
    /* Never break the page or the cookie/session system */
    try { if (window.console) window.console.warn('[VaCa attribution]', e && e.message); } catch (e2) {}
  }

  /* Accept clicked (main.js): save this page's touch, unless a stored
     record already exists (first_touch is write-once). */
  document.addEventListener('vaca:consent-granted', function () {
    if (!memStore) return;
    try { if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(memStore)); } catch (e) {}
  });

  /* ----------------------------------------------------------------
     Phase 2 — Form-binding helper  (v2: last-touch primary fields)
     Returns a FLAT, string-only snapshot of stored attribution, ready
     to merge into an outgoing payload (JSON object or FormData) —
     used by every form AND the WhatsApp button.
     Reads localStorage fresh at call time; missing values become "".
     Never throws — safe to call from any submit / click handler.

     Primary fields (gclid, gbraid, wbraid, fbclid, utm_*) describe the
     touch that should get conversion credit:
       • UTMs come from last_touch when it carries campaign data,
         otherwise from first_touch (never mixed across touches).
       • Click IDs come from last_click (most recent Google ad click),
         falling back to first_touch, so a returning visitor's latest
         paid click is uploaded even after later organic/UTM visits.
     These keys are already mapped into Airtable by the Make scenarios
     (GCLID ← gclid, UTM * ← utm_*), so the CRM GCLID field now holds
     the latest click without any Make change.
     first_* keys keep the original first-touch values as history.
     referrer / first_touch_landing_page / first_visit_at stay
     first-touch (origin of the relationship), as in v1.
     ---------------------------------------------------------------- */
  window.vacaAttributionPayload = function () {
    var out = {
      gclid: '', gbraid: '', wbraid: '', fbclid: '',
      utm_source: '', utm_medium: '', utm_campaign: '', utm_term: '', utm_content: '',
      attribution_touch: '', click_id_captured_at: '',
      referrer: '', first_touch_landing_page: '', first_visit_at: '',
      first_gclid: '', first_gbraid: '', first_wbraid: '', first_fbclid: '',
      first_utm_source: '', first_utm_medium: '', first_utm_campaign: '', first_utm_term: '', first_utm_content: '',
      last_gclid: '', last_gbraid: '', last_wbraid: '', last_fbclid: '',
      last_utm_source: '', last_utm_medium: '', last_utm_campaign: '',
      last_utm_term: '', last_utm_content: '', last_referrer: '', last_landing_page: '', last_updated_at: '',
      attribution_json: '',
      page_language: '',
      consent_state: '',
      visitor_id: '', session_id: ''
    };
    /* WEB-03: the visitor's cookie choice at submit time (granted / denied /
       not_set), so offline-conversion uploads can respect EU consent rules */
    try {
      var choice = localStorage.getItem(CONSENT_KEY);
      out.consent_state = choice === 'accepted' ? 'granted' : (choice === 'declined' ? 'denied' : 'not_set');
    } catch (e) { out.consent_state = 'not_set'; }
    try { out.page_language = (document.documentElement.getAttribute('lang') || '').toLowerCase(); } catch (e) {}
    /* Visitor / Session identity (set by main.js §8; independent of attribution) */
    try { out.visitor_id = (localStorage.getItem('vaca_visitor_id')) || ''; } catch (e) {}
    try { out.session_id = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('vaca_session_id')) || ''; } catch (e) {}
    try {
      /* Stored record after Accept; otherwise this page's in-memory touch */
      var raw = '';
      if (consentGranted()) { try { raw = localStorage.getItem(KEY) || ''; } catch (e) {} }
      if (!raw && memStore) raw = JSON.stringify(memStore);
      if (!raw) return out;
      var store = safeParse(raw);
      if (!store) return out;
      var f = store.first_touch || {};
      var l = store.last_touch  || {};

      /* History — first touch, unchanged forever */
      out.first_gclid = f.gclid || ''; out.first_gbraid = f.gbraid || ''; out.first_wbraid = f.wbraid || ''; out.first_fbclid = f.fbclid || '';
      out.first_utm_source = f.utm_source || ''; out.first_utm_medium = f.utm_medium || ''; out.first_utm_campaign = f.utm_campaign || '';
      out.first_utm_term = f.utm_term || ''; out.first_utm_content = f.utm_content || '';
      out.referrer = f.referrer || ''; out.first_touch_landing_page = f.landing_page || ''; out.first_visit_at = f.first_visit_at || '';

      /* Latest campaign touch */
      out.last_gclid = l.gclid || ''; out.last_gbraid = l.gbraid || ''; out.last_wbraid = l.wbraid || ''; out.last_fbclid = l.fbclid || '';
      out.last_utm_source = l.utm_source || ''; out.last_utm_medium = l.utm_medium || '';
      out.last_utm_campaign = l.utm_campaign || ''; out.last_utm_term = l.utm_term || ''; out.last_utm_content = l.utm_content || '';
      out.last_referrer = l.referrer || ''; out.last_landing_page = l.landing_page || ''; out.last_updated_at = l.updated_at || '';

      /* Primary — credited touch */
      var useLast = hasCampaignData(l);
      var t = useLast ? l : f;
      out.attribution_touch = useLast ? 'last' : 'first';
      out.utm_source = t.utm_source || ''; out.utm_medium = t.utm_medium || ''; out.utm_campaign = t.utm_campaign || '';
      out.utm_term = t.utm_term || ''; out.utm_content = t.utm_content || '';

      /* Click IDs — most recent Google click (store.last_click, v2), falling
         back to first_touch for data written by v1 before last_click existed */
      var k = store.last_click || ((l.gclid || l.gbraid || l.wbraid) ? l : null);
      var c = k || f;
      out.gclid  = c.gclid  || '';
      out.gbraid = c.gbraid || '';
      out.wbraid = c.wbraid || '';
      out.fbclid = l.fbclid || f.fbclid || '';
      if (out.gclid || out.gbraid || out.wbraid) {
        out.click_id_captured_at = k ? (k.updated_at || '') : (f.first_visit_at || '');
      }

      out.attribution_json = raw;

      /* Before Accept: no click identifiers, and none hidden inside URLs */
      if (!consentGranted()) {
        var k2;
        for (var ci = 0; ci < CLICK_IDS.length; ci++) {
          k2 = CLICK_IDS[ci];
          out[k2] = ''; out['first_' + k2] = ''; out['last_' + k2] = '';
        }
        out.click_id_captured_at = '';
        out.first_touch_landing_page = stripClickIds(out.first_touch_landing_page);
        out.last_landing_page = stripClickIds(out.last_landing_page);
        out.attribution_json = JSON.stringify({
          first_touch: { landing_page: out.first_touch_landing_page, referrer: out.referrer,
                         utm_source: out.first_utm_source, utm_medium: out.first_utm_medium, utm_campaign: out.first_utm_campaign,
                         utm_term: out.first_utm_term, utm_content: out.first_utm_content },
          consent: 'not_granted'
        });
      }
    } catch (e) {}
    if (QA) out.qa_test = 'yes';
    return out;
  };

  /* ----------------------------------------------------------------
     Phase 4 — Google Ads conversion layer
     Fill in VACA_ADS once the conversion actions exist in Google Ads
     (Tools → Conversions → tag setup → "Use Google tag"):
       id     — 'AW-XXXXXXXXXX'
       labels — the part after the slash in send_to 'AW-XXXXXXXXXX/<label>'
     While id is empty, NO Google Ads tag is configured and only the
     GA4 events fire (current production behaviour).
     ---------------------------------------------------------------- */
  var VACA_ADS = {
    id: 'AW-18268154934',         /* Google Ads account tag (ADS handoff WEB-01, 2026-12-04) */
    labels: {
      portrait_inquiry:     'tkDKCMvCj88cELbY94ZE', /* primary — "Commission Lead" (7682122059), portrait form */
      generate_lead:        'o1egCMDogsYdELbY94ZE', /* secondary — "VaCa Artwork Acquisition Enquiry" (7931475008), artwork enquiry form (WEB-10, 2026-12-05) */
      contact_submit:       '',   /* TODO (WEB-10): contact form */
      trade_inquiry_submit: '',   /* TODO (WEB-10): trade form */
      whatsapp_click:       ''    /* TODO (WEB-10): secondary — WhatsApp click */
    }
  };

  var adsReady = /^AW-\d+$/.test(VACA_ADS.id);
  /* QA pages (?vaca_qa=1) never configure the Google Ads tag: no Ads request at all */
  if (adsReady && !QA && typeof window.gtag === 'function') {
    try { window.gtag('config', VACA_ADS.id); } catch (e) {}
  }

  /* Fire a GA4 event and, when configured, the matching Google Ads
     conversion. Drop-in replacement for gtag('event', name, params).
     Never throws. */
  /* WEB-10: transaction ids that already produced a Google Ads conversion on this page */
  var adsSentTx = {};
  window.vacaTrackConversion = function (eventName, params) {
    params = params || {};
    /* WEB-10 opt-in (artwork and portrait forms): the Ads conversion is sent only if consent
       was granted when the form was submitted, so a conversion queued before consent
       can never be released by a later Accept. Never forwarded to GA4. */
    var adsNeedsConsent = params.ads_require_consent === true;
    delete params.ads_require_consent;
    if (typeof window.gtag !== 'function') return;
    var label = VACA_ADS.labels[eventName];
    if (QA) {
      params.traffic_type = 'internal';
      params.send_to = GA4_ID;
      try { window.gtag('event', 'qa_' + eventName, params); } catch (e) {}
      if (adsReady && label) {
        try { window.gtag('event', 'qa_ads_conversion_suppressed', { send_to: GA4_ID, traffic_type: 'internal', source_event: eventName, would_send_to: VACA_ADS.id + '/' + label }); } catch (e) {}
      }
      return;   /* never a Google Ads conversion for a QA submission */
    }
    try { window.gtag('event', eventName, params); } catch (e) {}
    if (!adsReady || !label) return;
    if (adsNeedsConsent && !consentGranted()) return;                       /* WEB-10 consent at submit time */
    if (params.transaction_id) {                                             /* WEB-10 one conversion per enquiry */
      if (adsSentTx[params.transaction_id]) return;
      adsSentTx[params.transaction_id] = true;
    }
    try {
      var conv = { send_to: VACA_ADS.id + '/' + label };
      if (params.value !== undefined) { conv.value = params.value; conv.currency = params.currency || 'EUR'; }
      if (params.transaction_id)      { conv.transaction_id = params.transaction_id; }
      window.gtag('event', 'conversion', conv);
    } catch (e) {}
  };

  /* ----------------------------------------------------------------
     Funnel diagnostics (ADS handoff WEB-11) — GA4 only, never a Google
     Ads conversion. Used by main.js (vaca_form_start, email_click), forms.js,
     conversion-ux.js and artwork-loader.js (photo_added,
     form_submit_error). Parameters must never carry personal data:
     only form ids, counts, field NAMES and error codes.
     ---------------------------------------------------------------- */
  window.vacaFunnelEvent = function (eventName, params) {
    if (typeof window.gtag !== 'function') return;
    var p = {};
    params = params || {};
    for (var k in params) { if (Object.prototype.hasOwnProperty.call(params, k)) p[k] = params[k]; }
    try { p.page_language = (document.documentElement.getAttribute('lang') || '').slice(0, 2).toLowerCase(); } catch (e) {}
    p.send_to = GA4_ID;   /* funnel diagnostics: GA4 only */
    if (QA) p.traffic_type = 'internal';
    try { window.gtag('event', eventName, p); } catch (e) {}
  };
})();
