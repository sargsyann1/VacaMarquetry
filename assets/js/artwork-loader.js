/**
 * VaCa Marquetry -- Artwork Detail Loader v2
 *
 * Strategy (in priority order):
 *   1. Read inline <script id="artwork-data" type="application/json"> block
 *      embedded in the page -- works on file://, http://, everywhere, instantly.
 *   2. If no inline block found, attempt fetch() of artwork.json (HTTP only).
 *   3. If both fail, show a graceful fallback with email link.
 *
 * Handles missing gallery images silently (img.onerror -> hide container).
 * Builds real mailto: inquiry link from artwork title.
 */
(function () {
  'use strict';

  // WebP support detection
  var _canvas = document.createElement('canvas');
  var imgExt = (_canvas.getContext && _canvas.getContext('2d') &&
    _canvas.toDataURL('image/webp').indexOf('data:image/webp') === 0)
    ? '.webp' : '.jpg';

  var slug = document.body.dataset.slug;
  if (!slug) return;

  /* Site root resolved from this script's own URL, so artwork pages work at
     /artworks/ (EN), /it/opere/ (IT) and every other language folder alike */
  var SITE_ROOT = '../';
  try {
    var selfScript = document.querySelector('script[src*="assets/js/artwork-loader.js"]');
    if (selfScript) SITE_ROOT = new URL('../../', selfScript.src).href;
  } catch (e) {}
  function siteUrl(p) { return SITE_ROOT + p; }
  function artworkBase(s) { return siteUrl('assets/images/artworks/' + s + '/'); }

  /* Interface strings for the page language: assets/js/i18n/<lang>.js
     (generated from src/i18n/<lang>.mjs by scripts/build.mjs) */
  var I18N = window.VACA_I18N || {};
  var T = I18N.artwork;
  var ROUTES = I18N.routes || {};
  if (!T) { console.error('[artwork-loader] interface strings missing'); return; }

  // 1. Try inline data block first (always works, no fetch needed)
  var inlineEl = document.getElementById('artwork-data');
  if (inlineEl) {
    try {
      var data = JSON.parse(inlineEl.textContent);
      populatePage(data, slug);
      return;
    } catch (e) {
      console.error('[artwork-loader] Inline artwork-data parse error:', e);
    }
  }

  // 2. Fallback: fetch artwork.json (requires HTTP server)
  if (typeof fetch === 'undefined') {
    console.warn('[artwork-loader] fetch() not available and no inline data found.');
    showFallback();
    return;
  }

  var jsonUrl = artworkBase(slug) + 'artwork.json';
  console.log('[artwork-loader] Loading', jsonUrl);

  fetch(jsonUrl)
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' fetching ' + jsonUrl);
      return r.json();
    })
    .then(function (data) {
      populatePage(data, slug);
    })
    .catch(function (err) {
      console.error('[artwork-loader] Could not load artwork data:', err);
      console.error('[artwork-loader] If opening via file://, use: python -m http.server 8080');
      showFallback();
    });

  /* Populate all page fields from data object */
  function populatePage(data, slug) {
    console.log('[artwork-loader] ARTWORK DATA', data);
    console.log('[artwork-loader] GALLERY ARRAY', data.gallery);
    /* Title and meta description are authored statically in each page's
       <head> (2026-11 audit): they are no longer overwritten here, so search
       engines and social previews see the same text as the HTML. */

    var statusText = T.status[data.status] || T.status.other;
    set('aw-availability', data.statusLabel || statusText);   /* e.g. "Available — Final Finishing" */
    var badge = document.getElementById('aw-availability');
    if (badge) badge.className = 'artwork-availability ' + (data.status || 'available');

    set('aw-title', data.title);
    set('aw-story', data.story);
    set('aw-category',   data.category);
    set('aw-materials',  data.materials);
    if (data.pieceCount) set('aw-piececount', data.pieceCount + T.pieces);
    set('aw-dimensions', data.dimensions);
    set('aw-weight',     data.weight);
    set('aw-year',       data.year);
    set('aw-finish',     data.finish);
    set('aw-framed',     data.framed);
    set('aw-price', data.price);

    var primaryImg = document.getElementById('aw-primary-img');
    if (primaryImg) {
      /* 2026-12-05: keep the page's own alt (it names the real artist, e.g.
         Ruben Botoyan); the generic "by VaCa Marquetry" text is only a fallback. */
      primaryImg.alt = primaryImg.getAttribute('alt') || (data.title + T.primaryAlt);
      primaryImg.onerror = function () {
        console.warn('[artwork-loader] cover.jpg not found for', slug);
      };
      /* Visual audit 2026-09: the studio photo (cover) is the first view;
         rendered room images follow in the gallery, labelled. */
      /* Pages now ship the cover in a <picture> (WebP + JPG fallback);
         only set a source for an older page that has none. */
      if (!primaryImg.getAttribute('src')) primaryImg.src = artworkBase(slug) + 'cover' + imgExt;
      /* Viewer (Phase 2.2.1): the main image opens the whole artwork set —
         it joins the gallery group (first in DOM order) instead of opening solo */
      primaryImg.removeAttribute('data-lb-solo');
      primaryImg.setAttribute('data-lb-group', slug + '-gallery');
      /* Enhanced cover (2026-10): same transparency tag as the gallery */
      if ((data.enhanced || []).indexOf('cover.jpg') !== -1) {
        if (primaryImg.alt.indexOf(T.enhAlt.trim()) === -1) primaryImg.alt += T.enhAlt;
        var frame = primaryImg.parentElement;
        if (frame && !frame.querySelector('.vis-label')) {
          frame.classList.add('is-enhanced');
          var ptag = document.createElement('span');
          ptag.className = 'vis-label';
          ptag.textContent = T.enhLabel;
          frame.appendChild(ptag);
        }
      }
    }

    var btn = document.getElementById('aw-inquire');
    if (btn) {
      if (data.status === 'not_for_sale' || data.status === 'collection') {
        // Hide CTA entirely and replace with a private collection / brand-collection notice
        var ctaBlock = btn.closest('.artwork-cta');
        if (ctaBlock) {
          var ctaNote = data.status === 'collection' ? T.noteCollection : T.notePrivate;
          ctaBlock.innerHTML =
            '<p style="font-family:var(--font-editorial);font-style:italic;font-size:1rem;' +
            'color:var(--brass-dark);margin:0 0 var(--space-sm);">' +
            ctaNote + '</p>' +
            '<a href="' + siteUrl(ROUTES['private'] || 'not-for-sale.html') + '" class="btn btn-ghost" style="margin-top:4px;">' +
            T.ctaLink + '</a>';
        }
      } else {
        var subject = encodeURIComponent(T.mailSubject(data.title));
        var mailBody = encodeURIComponent(T.mailBody(data.title));
        btn.href = 'mailto:vacamarquetrysales@gmail.com?subject=' + subject + '&body=' + mailBody;

        var cta = btn.closest('.artwork-cta');
        if (cta) {
          buildInquiryForm(cta, data, slug);
        }
      }
    }

    buildGallery(data, slug);
    buildStagingSlots(data);
  }

  /* Build gallery strip */
  function buildGallery(data, slug) {
    console.log('[artwork-loader] buildGallery — container:', document.getElementById('aw-gallery'), 'gallery:', data.gallery);
    var container = document.getElementById('aw-gallery');
    if (!container || !data.gallery || !data.gallery.length) return;

    var labels = T.gallery;
    var vis = data.visualisations || [];
    /* 2026-12-05 (owner): concise tags for simulated images instead of the generic
       "Visualisation" + long technical note. Kind = data.visKinds[file] or the file name. */
    var VIS_KIND = {
      en: { interior: 'Interior visualisation', framing: 'Framing visualisation', detail: 'Detail visualisation' },
      it: { interior: 'Visualizzazione d’ambiente', framing: 'Visualizzazione della cornice', detail: 'Visualizzazione del dettaglio' },
      de: { interior: 'Raumvisualisierung', framing: 'Rahmenvisualisierung', detail: 'Detailvisualisierung' },
      fr: { interior: 'Visualisation d’intérieur', framing: 'Visualisation de l’encadrement', detail: 'Visualisation de détail' },
      es: { interior: 'Visualización de interior', framing: 'Visualización del enmarcado', detail: 'Visualización de detalle' },
      ru: { interior: 'Визуализация интерьера', framing: 'Визуализация рамы', detail: 'Визуализация детали' },
      ar: { interior: 'تصوّر لمساحة داخلية', framing: 'تصوّر للإطار', detail: 'تصوّر للتفاصيل' }
    }[I18N.lang] || null;
    function visTag(file) {
      var k = (data.visKinds || {})[file] ||
        (/interior|lifestyle|wall|gallery|hospital/.test(file) ? 'interior' : /front|frame/.test(file) ? 'framing' : /detail/.test(file) ? 'detail' : '');
      return (VIS_KIND && VIS_KIND[k]) || T.visLabel;
    }
    var enh = data.enhanced || [];

    /* cover.jpg is already the primary image. Real photos first, then
       rendered room visualisations (tagged), keeping JSON order within each. */
    var files = data.gallery.filter(function (f) { return f !== 'cover.jpg'; });
    files = files.filter(function (f) { return vis.indexOf(f) === -1; })
      .concat(files.filter(function (f) { return vis.indexOf(f) !== -1; }));

    files.forEach(function (file) {
      var isVis = vis.indexOf(file) !== -1;
      var isEnh = !isVis && enh.indexOf(file) !== -1;
      var thumb = document.createElement('div');
      thumb.className = 'artwork-gallery-thumb' + (isVis ? ' is-visualisation' : '') + (isEnh ? ' is-enhanced' : '');
      if (isVis) thumb.setAttribute('data-vis-label', visTag(file));   /* read by the viewer (main.js) */

      var img = document.createElement('img');
      /* Optional per-page overrides (2026-12-05): data.labels[file] and data.altNotes[file] */
      var own = data.labels || {}, notes = data.altNotes || {};
      img.alt     = data.title + T.gallerySep + (own[file] || labels[file] || file) +
                    (notes[file] !== undefined ? notes[file] : (isVis ? ' (' + visTag(file) + ')' : '') + (isEnh ? T.enhAlt : ''));
      img.loading = 'lazy';
      img.onerror = function () {
        console.warn('[artwork-loader] Gallery image missing:', file);
        thumb.style.display = 'none';
      };
      /* Wire into museum viewer — data-lb-group set before main.js scans */
      img.dataset.lbGroup = slug + '-gallery';
      var base = artworkBase(slug);
      var stem = file.replace(/\.jpe?g$/i, '');
      img.src = base + (imgExt === '.webp' ? stem + '.webp' : file);
      /* Responsive thumbs: the gallery renders at 130–180px, so the small
         renditions are more than enough. WebP-only (no responsive JPG exists);
         non-WebP browsers keep the single full-size src above. */
      if (imgExt === '.webp') {
        img.srcset = base + stem + '-480.webp 480w, ' + base + stem + '-800.webp 800w';
        img.sizes  = '180px';
      }

      thumb.appendChild(img);
      if (isVis || isEnh) {
        var tag = document.createElement('span');
        tag.className = 'vis-label';
        tag.textContent = isVis ? visTag(file) : T.enhLabel;
        thumb.appendChild(tag);
      }
      container.appendChild(thumb);
    });
  }

  /* Staging placeholders for photography still to be shot (visual audit 2026-09) */
  function buildStagingSlots(data) {
    var gallery = document.getElementById('aw-gallery');
    if (!gallery || document.getElementById('aw-staging')) return;
    var forSale = !(data.status === 'not_for_sale' || data.status === 'collection');
    var S = T.staging;
    var html = '<span class="eyebrow" style="display:block;margin:var(--space-lg) 0 var(--space-md);">' + S.eyebrow + '</span>' +
      '<div class="staging-grid">';
    S.slots.forEach(function (slot) {
      if (slot.forSaleOnly && !forSale) return;
      html += '<div class="img-required" role="img" data-staging="artwork-' + slot.key + '" aria-label="' + S.tag + ': ' + slot.title + '">' +
        '<span class="img-required__tag">' + S.tag + '</span>' +
        '<strong class="img-required__title">' + slot.title + '</strong>' +
        '<dl><dt>' + S.purpose + '</dt><dd>' + slot.purpose + '</dd>' +
        '<dt>' + S.format + '</dt><dd>' + slot.format + '</dd>' +
        '<dt>' + S.status + '</dt><dd>' + S.statusText + '</dd></dl>' +
      '</div>';
    });
    html += '</div>';
    var wrap = document.createElement('div');
    wrap.id = 'aw-staging';
    wrap.innerHTML = html;
    gallery.parentNode.insertBefore(wrap, gallery.nextSibling);
  }

  /* Inline artwork inquiry form */
  function buildInquiryForm(ctaEl, data, slug) {
    var ARTWORK_WEBHOOK_URL = 'https://hook.eu2.make.com/0fw3v3txv385q8e4olynxkjypujvjs3p';

    /* WEB-10 (2026-12-05): one id per enquiry form, reused if the visitor retries after an
       error. Sent to Make/Airtable ("Enquiry ID") and as the Google Ads transaction_id, so
       one enquiry is never counted twice. Random, no personal data. */
    var enquiryId = 'awq-' + ((window.crypto && typeof window.crypto.randomUUID === 'function')
      ? window.crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10));
    var enquirySent = false;

    var wrap = document.createElement('div');
    wrap.className = 'artwork-inquiry-wrap';
    wrap.id = 'aw-inquiry-wrap';

    var defaultMsg = data.enquiryMessage || T.defaultMsg(data.title);

    /* Privacy policy URL resolved from this script's location (site root) */
    var privacyHref = siteUrl(ROUTES.privacy || 'privacy.html');

    wrap.innerHTML =
      '<div class="artwork-inquiry-form" id="ai-form-inner">' +
        '<div class="hp-field" aria-hidden="true"><label for="hp-website">Leave this field empty</label><input type="text" id="hp-website" name="website" tabindex="-1" autocomplete="off"></div>' +
        '<div class="field">' +
          '<label for="ai-name">' + T.labelName + '</label>' +
          '<input type="text" id="ai-name" name="name" autocomplete="name" required>' +
        '</div>' +
        '<div class="field">' +
          '<label for="ai-email">' + T.labelEmail + '</label>' +
          '<input type="email" id="ai-email" name="email" autocomplete="email" required>' +
        '</div>' +
        '<div class="field">' +
          '<label for="ai-message">' + T.labelMessage + '</label>' +
          '<textarea id="ai-message" name="message" rows="3"></textarea>' +
        '</div>' +
        '<button type="button" id="ai-submit" class="btn btn-primary" style="width:100%;">' + T.send + '</button>' +
        '<p class="form-microcopy">' + T.microcopy + '</p>' +
        '<p class="form-privacy">' + T.privacyPre + '<a href="' + privacyHref + '">' + T.privacyLink + '</a>.</p>' +
      '</div>' +
      '<div class="artwork-inquiry-success" id="ai-success" style="display:none;">' +
        '<p style="color:var(--brass);font-size:1.3rem;margin:0 0 8px;">&#10022;</p>' +
        '<p style="font-family:var(--font-editorial);font-size:1.05rem;color:var(--walnut);margin:0 0 6px;">' + T.successTitle + '</p>' +
        '<p style="opacity:.65;font-size:.85rem;margin:0;">' + T.successText + '</p>' +
      '</div>';

    ctaEl.parentNode.insertBefore(wrap, ctaEl.nextSibling);

    var msgEl = document.getElementById('ai-message');
    if (msgEl) msgEl.value = defaultMsg;

    var inquireBtn = document.getElementById('aw-inquire');
    if (inquireBtn) {
      inquireBtn.addEventListener('click', function (e) {
        e.preventDefault();
        wrap.classList.add('open');
        wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        var nameInput = document.getElementById('ai-name');
        if (nameInput) nameInput.focus();
      });
    }

    var submitBtn = document.getElementById('ai-submit');
    if (!submitBtn) return;

    submitBtn.addEventListener('click', function () {
      /* Spam guard (2026-11): honeypot filled or sent within 3 s of page load — drop silently */
      if (window.vacaLooksLikeBot && window.vacaLooksLikeBot(wrap)) return;
      var nameInput  = document.getElementById('ai-name');
      var emailInput = document.getElementById('ai-email');
      var msgInput   = document.getElementById('ai-message');

      wrap.querySelectorAll('.has-error').forEach(function (el) { el.classList.remove('has-error'); });
      wrap.querySelectorAll('.field-error-text').forEach(function (el) { el.remove(); });

      var valid = true;

      if (!nameInput.value.trim()) {
        aiFieldError(nameInput, T.errName);
        valid = false;
      }
      if (!emailInput.value.trim()) {
        aiFieldError(emailInput, T.errEmail);
        valid = false;
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.value.trim())) {
        aiFieldError(emailInput, T.errEmailValid);
        valid = false;
      }
      if (!valid) {
        if (window.vacaFunnelEvent) window.vacaFunnelEvent('form_submit_error', { form_id: 'artwork-form', reason: 'validation',
          fields: [nameInput, emailInput].filter(function (x) { return x.closest('.has-error'); }).map(function (x) { return x.name || x.id; }).join(',') });
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = T.sending;
      submitBtn.style.opacity = '0.6';

      var payloadObj = {
        name:          nameInput.value.trim(),
        email:         emailInput.value.trim(),
        message:       msgInput ? msgInput.value.trim() : defaultMsg,
        artwork_title: data.title,
        artwork_slug:  slug,
        artwork_url:   (window.vacaPageUrl ? window.vacaPageUrl() : window.location.href),
        source_url:    (window.vacaPageUrl ? window.vacaPageUrl() : window.location.href),
        website:       (wrap.querySelector('.hp-field [name="website"]') || {}).value || '',
        enquiry_id:    enquiryId
      };
      /* 2026-12-05: the enquiry names the artist and the public price (extra keys; Make passes them through) */
      if (data.artist)   payloadObj.artwork_artist   = data.artist;
      if (data.priceAmount !== undefined) { payloadObj.artwork_price = data.priceAmount; payloadObj.artwork_currency = data.currency || ''; }
      /* Phase 2 — attach marketing attribution (hidden payload only) */
      var attribution = (window.vacaAttributionPayload && window.vacaAttributionPayload()) || {};
      for (var ak in attribution) {
        if (Object.prototype.hasOwnProperty.call(attribution, ak)) payloadObj[ak] = attribution[ak];
      }
      var payload = JSON.stringify(payloadObj);

      fetch(ARTWORK_WEBHOOK_URL, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    payload
      })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          var inner   = document.getElementById('ai-form-inner');
          var success = document.getElementById('ai-success');
          if (inner)   inner.style.display   = 'none';
          if (success) success.style.display = 'block';
          if (enquirySent) return;   /* WEB-10: this enquiry was already reported */
          enquirySent = true;
          /* No value/currency here: an enquiry is not a sale (Ads action 7931475008 uses no value) */
          var convParams = { event_category: 'form', event_label: 'artwork_inquiry', artwork_title: data.title, artwork_slug: slug,
                             transaction_id: enquiryId, ads_require_consent: true };
          if (window.vacaTrackConversion) { window.vacaTrackConversion('generate_lead', convParams); }
          else if (typeof gtag === 'function') { gtag('event', 'generate_lead', convParams); }
        })
        .catch(function (err) {
          console.error('[artwork-inquiry]', err);
          if (window.vacaFunnelEvent) {
            var hm = /HTTP (\d+)/.exec((err && err.message) || '');
            window.vacaFunnelEvent('form_submit_error', { form_id: 'artwork-form', reason: hm ? 'http_' + hm[1] : 'network' });
          }
          submitBtn.disabled = false;
          submitBtn.textContent = T.send;
          submitBtn.style.opacity = '';
          var existingErr = wrap.querySelector('.form-error-msg');
          if (existingErr) existingErr.remove();
          var errP = document.createElement('p');
          errP.className = 'form-error-msg';
          errP.textContent = T.errSend;
          submitBtn.insertAdjacentElement('afterend', errP);
        });
    });

    function aiFieldError(input, msg) {
      var field = input.closest ? input.closest('.field') : input.parentElement;
      if (!field) return;
      field.classList.add('has-error');
      var p = document.createElement('p');
      p.className = 'field-error-text';
      p.textContent = msg;
      field.appendChild(p);
      input.focus();
    }
  }

  /* Graceful fallback — shown when both inline data and fetch() fail */
  function showFallback() {
    // Ensure the inquiry button still works with a direct mailto link
    var btn = document.getElementById('aw-inquire');
    if (btn) {
      btn.href = 'mailto:vacamarquetrysales@gmail.com' +
                 '?subject=' + encodeURIComponent(T.fallbackSubject) +
                 '&body='    + encodeURIComponent(T.fallbackBody + window.location.href);
    }
    // Show a minimal notice where the primary image would be
    var primaryWrap = document.getElementById('aw-primary-img');
    if (primaryWrap) {
      primaryWrap.style.opacity = '0.35';
    }
    console.warn('[artwork-loader] Fallback mode — no data available for this page.');
  }

  /* Helper: safely set textContent of element by id */
  function set(id, value) {
    var el = document.getElementById(id);
    if (el && value !== undefined && value !== null && value !== '') {
      el.textContent = value;
    }
  }

})();
