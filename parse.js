/* Order Brain — parser + catalog engine (pure module).
   Works in the browser (window.OrderBrain) and in Node (require).
   v0 uses heuristics that handle the real-message shapes in
   order-samples-real.md. The Next.js version swaps parseOrder() for a
   server-side Claude call; matchCatalog() stays exactly as-is.        */
(function (root) {
  'use strict';

  // --- Catalog seed (badminton strings + common extras). Aliases drive matching. ---
  // price = default unit price in IDR (string + stringing, owner-editable via
  // the Prices screen which overlays these seeds). 0 = unset.
  var CATALOG = [
    { sku: 'YX-BG65',        name: 'Yonex BG65',            price: 30000, aliases: ['bg65', 'bg 65', 'bg-65'] },
    { sku: 'YX-BG65TI',      name: 'Yonex BG65 Titanium',   price: 45000, aliases: ['bg65ti', 'bg65 ti', 'bg 65 ti', 'titanium'] },
    { sku: 'YX-BG66UM',      name: 'Yonex BG66 Ultimax',    price: 40000, aliases: ['bg66', 'bg 66', 'ultimax', 'bg66um'] },
    { sku: 'YX-BG80',        name: 'Yonex BG80',            price: 40000, aliases: ['bg80', 'bg 80'] },
    { sku: 'YX-BG80P',       name: 'Yonex BG80 Power',      price: 45000, aliases: ['bg80 power', 'bg80p', '80 power'] },
    { sku: 'YX-NBG95',       name: 'Yonex Nanogy 95',       price: 45000, aliases: ['nbg95', 'nanogy 95', 'nanogy', 'nbg 95'] },
    { sku: 'YX-AB',          name: 'Yonex Aerobite',        price: 60000, aliases: ['aerobite', 'aero bite'] },
    { sku: 'YX-AS',          name: 'Yonex Aerosonic',       price: 60000, aliases: ['aerosonic', 'aero sonic'] },
    { sku: 'YX-EB63',        name: 'Yonex Exbolt 63',       price: 65000, aliases: ['exbolt 63', 'exbolt63', 'eb63', 'exbolt'] },
    { sku: 'YX-EB65',        name: 'Yonex Exbolt 65',       price: 65000, aliases: ['exbolt 65', 'exbolt65', 'eb65'] },
    { sku: 'LN-NO1',         name: 'Li-Ning No.1',          price: 30000, aliases: ['no.1', 'no 1', 'lining no1', 'li-ning no.1'] },
    { sku: 'LN-NO5',         name: 'Li-Ning No.5',          price: 30000, aliases: ['no.5', 'no 5', 'lining no5'] },
    { sku: 'LN-AP63',        name: 'Li-Ning AP63',          price: 35000, aliases: ['ap63', 'ap 63'] },
    { sku: 'GRIP-OVER',      name: 'Overgrip',              price: 15000, aliases: ['overgrip', 'over grip', 'grip'] },
    { sku: 'GRIP-TOWEL',     name: 'Towel grip',            price: 25000, aliases: ['towel grip', 'towel'] }
  ];
  var DEFAULT_TENSIONS = [22, 23, 24, 25, 26, 27, 28, 29, 30];
  var DEFAULT_TENSION = 26;

  // --- Catalog autocomplete: query -> ranked matches (exact alias first, then contains). ---
  function matchCatalog(query, limit) {
    limit = limit || 6;
    var q = (query || '').toLowerCase().trim();
    if (!q) return CATALOG.slice(0, limit);
    var scored = [];
    CATALOG.forEach(function (item) {
      var hay = [item.name.toLowerCase()].concat(item.aliases);
      var score = 0;
      hay.forEach(function (h) {
        if (h === q) score = Math.max(score, 100);
        else if (h.indexOf(q) === 0) score = Math.max(score, 70);
        else if (h.indexOf(q) !== -1) score = Math.max(score, 40);
      });
      if (score > 0) scored.push({ item: item, score: score });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, limit).map(function (s) { return s.item; });
  }

  // --- catalog-aware needle matching (word-ish, digit-boundary safe so
  //     "no 1" does NOT match the house number "No. 12", and "bg65" does
  //     not match inside "bg65ti"). ---
  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function needleRe(n) {
    var e = escapeRe(n).replace(/\s+/g, '\\s*');
    return new RegExp('(?:^|[^a-z0-9])' + e + '(?![a-z0-9])', 'i');
  }
  function lineHasCatalog(line) {
    for (var i = 0; i < CATALOG.length; i++) {
      var ns = [CATALOG[i].name].concat(CATALOG[i].aliases);
      for (var j = 0; j < ns.length; j++) { if (ns[j] && needleRe(ns[j]).test(line)) return true; }
    }
    return false;
  }

  // --- Item auto-detection: scan the raw message for catalog products and
  //     pull a nearby tension + quantity. Returns [{sku,name,tension,qty}].
  //     The Review screen pre-fills these so a pasted order keeps its items. ---
  function detectItems(raw) {
    var text = String(raw || '');
    var found = [], used = {};
    // an explicit "tension: 26" / "tarikan 26" applies to the whole message
    var tg = text.match(/(?:tension|tarikan|tegangan|tarik)\s*[:=]?\s*(1[89]|2\d|3[0-5])/i);
    var globalTension = tg ? parseInt(tg[1], 10) : null;
    CATALOG.forEach(function (item) {
      var needles = [item.name].concat(item.aliases);
      var bestIdx = -1, bestLen = 0;
      needles.forEach(function (n) {
        if (!n) return;
        var m = needleRe(n).exec(text);
        if (m && (bestIdx === -1 || n.length > bestLen)) { bestIdx = m.index; bestLen = n.length; }
      });
      if (bestIdx === -1 || used[item.sku]) return;
      used[item.sku] = true;
      var win = text.slice(Math.max(0, bestIdx - 6), bestIdx + bestLen + 30);
      var tension = globalTension;
      if (tension == null) {
        var tw = win.match(/\b(1[89]|2\d|3[0-5])\s*(?:lbs?|pon)\b/i) || win.match(/\b(1[89]|2\d|3[0-5])\b/);
        if (tw) tension = parseInt(tw[1], 10);
      }
      var qty = 1;
      var qm = win.match(/(\d{1,2})\s*(?:x|pcs|pasang|psg|buah|pc)\b/i) ||
               win.match(/\bx\s*(\d{1,2})\b/i) ||
               text.match(/(?:qty|jumlah|jml)\s*[:=]?\s*(\d{1,2})/i);
      if (qm) qty = Math.max(1, parseInt(qm[1], 10));
      found.push({ sku: item.sku, name: item.name, tension: tension || DEFAULT_TENSION, qty: qty });
    });
    return found;
  }

  // --- helpers ---
  function stripWaPrefix(line) {
    // "[15/05/26, 15.32.06] conrad: text" -> "text"
    return line.replace(/^\[\d{1,2}\/\d{1,2}\/\d{2,4},?\s*[\d.:]+\]\s*[^:]*:\s*/, '');
  }
  function cleanLines(raw) {
    return String(raw).split(/\r?\n/)
      .map(stripWaPrefix)
      .map(function (l) { return l.trim(); })
      .filter(function (l) { return l.length > 0; });
  }
  function digitsOnly(s) { return (s || '').replace(/\D/g, ''); }
  // Indonesian phone: +62 / 62 / 0 prefix, then an OPTIONAL separator (space,
  // dot, dash) before the number. The old regex required a digit immediately
  // after the prefix, so the most common "+62 812 3456 7890" matched nothing.
  var PHONE_RE = /(?:\+?62|0)[ .\-]?\d[\d .\-]{7,16}\d/g;
  function isMostlyPhone(line) {
    var d = digitsOnly(line);
    return d.length >= 9 && d.length <= 14 && d.length >= line.replace(/\s/g, '').length - 2;
  }
  var ADDR_RE = /\b(jl|jln|jalan|gang|gg|blok|rt|rw|no\.?|kec|kab|kel|kecamatan|kabupaten|kelurahan|kota|kondominium|hotel|taman|tower|unit|perum|komplek|kompleks|estate)\b/i;
  function isAddressLine(line) { return ADDR_RE.test(line) || /\b\d{5}\b/.test(line); }

  function extractPhone(raw) {
    var matches = String(raw).match(PHONE_RE) || [];
    var best = null, bestLen = 0;
    matches.forEach(function (c) {
      var d = digitsOnly(c);
      if (d.length >= 9 && d.length <= 14 && d.length > bestLen) { best = d; bestLen = d.length; }
    });
    if (!best) return null;
    if (best.indexOf('62') === 0) best = '0' + best.slice(2);
    return best;
  }
  function stripTrailingPhone(s) {
    return s.replace(PHONE_RE, '').replace(/[\s,;:-]+$/, '').trim();
  }
  function stripPhones(s) { return String(s).replace(PHONE_RE, ' '); }

  // Postcode = a 5-digit run that is NOT part of a phone, a price, or a house
  // number. Prefer the LAST qualifying run (postcodes sit at the end of an
  // address). Caller passes the address (phone already removed) first.
  function extractPostcode(text) {
    if (!text) return '';
    var re = /\b\d{5}\b/g, m, last = '';
    while ((m = re.exec(text))) {
      var before = text.slice(Math.max(0, m.index - 16), m.index).toLowerCase();
      if (/(rp|idr|harga|total|transfer|tf|bayar|ongkir|ongkos)\s*[:.=]?\s*$/.test(before)) continue;
      if (/(no\.?|nomor|rt|rw|blok|gg|gang)\s*[:.=]?\s*$/.test(before)) continue;
      last = m[0];
    }
    return last;
  }

  function extractName(lines, raw) {
    var m;
    if ((m = raw.match(/Nama\s*:?\s*(.+)/i))) return stripTrailingPhone(m[1]);
    if ((m = raw.match(/Penerima\s*:?\s*(.+)/i))) return stripTrailingPhone(m[1]);
    if ((m = raw.match(/\bA\.?\s?n\.?\s+([A-Za-z][^\n0-9]*)/))) return stripTrailingPhone(m[1]);
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (isAddressLine(l) || isMostlyPhone(l) || lineHasCatalog(l)) continue;
      if (/^(alamat|no\s*hp|hp|telp|wa)\b/i.test(l)) continue;
      var name = stripTrailingPhone(l);
      if (name) return name;
    }
    return '';
  }

  function extractAddress(lines, raw, name) {
    var m;
    if ((m = raw.match(/Alamat(?:\s*kirim)?\s*:?\s*([\s\S]+)/i))) {
      // take following lines up to a Penerima/No HP marker
      var tail = m[1].split(/\r?\n/).map(stripWaPrefix).map(function (s) { return s.trim(); })
        .filter(Boolean);
      var out = [];
      for (var j = 0; j < tail.length; j++) {
        if (/^(penerima|no\s*hp|telp)\b/i.test(tail[j])) break;
        if (lineHasCatalog(tail[j])) continue; // an item/order line, not address
        out.push(stripTrailingPhone(tail[j]));
      }
      var joined = out.join(', ').replace(/,\s*,/g, ',').trim();
      if (joined) return joined;
    }
    var parts = lines.filter(function (l) {
      if (l === name) return false;
      if (isMostlyPhone(l)) return false;
      if (lineHasCatalog(l)) return false; // keep the product line out of the address
      if (/^(nama|no\s*hp|hp|telp|wa|penerima|alamat)\b/i.test(l)) return false;
      return true;
    }).map(function (l) {
      return stripTrailingPhone(l.replace(/^A\.?\s?n\.?\s+\S.*$/i, '').trim()) || l.trim();
    }).filter(function (l) { return l && l !== name; });
    return parts.join(', ');
  }

  function parseOrder(raw) {
    var lines = cleanLines(raw);
    var phone = extractPhone(raw);
    var phoneNote = /\bbukan\s*wa\b/i.test(raw) ? 'telp, not WhatsApp' : '';
    var name = extractName(lines, raw);
    var address = extractAddress(lines, raw, name);
    // Pull the postcode from the address first; fall back to the whole message
    // with phones removed so a "+62812..." number can't masquerade as 62812.
    var postcode = extractPostcode(address) || extractPostcode(stripPhones(raw));
    var items = detectItems(raw);
    return {
      recipient: name || '',
      phone: phone || '',
      phoneNote: phoneNote,
      postcode: postcode,
      address: address || '',
      items: items,
      raw: String(raw).trim()
    };
  }

  var api = { parseOrder: parseOrder, matchCatalog: matchCatalog, detectItems: detectItems, CATALOG: CATALOG, DEFAULT_TENSIONS: DEFAULT_TENSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OrderBrain = api;
})(typeof window !== 'undefined' ? window : globalThis);
