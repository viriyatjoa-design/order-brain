/* Order Brain — parser + catalog engine (pure module).
   Works in the browser (window.OrderBrain) and in Node (require).
   v0 uses heuristics that handle the real-message shapes in
   order-samples-real.md. The Next.js version swaps parseOrder() for a
   server-side Claude call; matchCatalog() stays exactly as-is.        */
(function (root) {
  'use strict';

  // --- Catalog seed (badminton strings + common extras). Aliases drive matching. ---
  var CATALOG = [
    { sku: 'YX-BG65',        name: 'Yonex BG65',            aliases: ['bg65', 'bg 65', 'bg-65'] },
    { sku: 'YX-BG65TI',      name: 'Yonex BG65 Titanium',   aliases: ['bg65ti', 'bg65 ti', 'bg 65 ti', 'titanium'] },
    { sku: 'YX-BG66UM',      name: 'Yonex BG66 Ultimax',    aliases: ['bg66', 'bg 66', 'ultimax', 'bg66um'] },
    { sku: 'YX-BG80',        name: 'Yonex BG80',            aliases: ['bg80', 'bg 80'] },
    { sku: 'YX-BG80P',       name: 'Yonex BG80 Power',      aliases: ['bg80 power', 'bg80p', '80 power'] },
    { sku: 'YX-NBG95',       name: 'Yonex Nanogy 95',       aliases: ['nbg95', 'nanogy 95', 'nanogy', 'nbg 95'] },
    { sku: 'YX-AB',          name: 'Yonex Aerobite',        aliases: ['aerobite', 'aero bite'] },
    { sku: 'YX-AS',          name: 'Yonex Aerosonic',       aliases: ['aerosonic', 'aero sonic'] },
    { sku: 'YX-EB63',        name: 'Yonex Exbolt 63',       aliases: ['exbolt 63', 'exbolt63', 'eb63', 'exbolt'] },
    { sku: 'YX-EB65',        name: 'Yonex Exbolt 65',       aliases: ['exbolt 65', 'exbolt65', 'eb65'] },
    { sku: 'LN-NO1',         name: 'Li-Ning No.1',          aliases: ['no.1', 'no 1', 'lining no1', 'li-ning no.1'] },
    { sku: 'LN-NO5',         name: 'Li-Ning No.5',          aliases: ['no.5', 'no 5', 'lining no5'] },
    { sku: 'LN-AP63',        name: 'Li-Ning AP63',          aliases: ['ap63', 'ap 63'] },
    { sku: 'GRIP-OVER',      name: 'Overgrip',              aliases: ['overgrip', 'over grip', 'grip'] },
    { sku: 'GRIP-TOWEL',     name: 'Towel grip',            aliases: ['towel grip', 'towel'] }
  ];
  var DEFAULT_TENSIONS = [22, 23, 24, 25, 26, 27, 28, 29, 30];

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
  function isMostlyPhone(line) {
    var d = digitsOnly(line);
    return d.length >= 9 && d.length <= 14 && d.length >= line.replace(/\s/g, '').length - 2;
  }
  var ADDR_RE = /\b(jl|jln|jalan|gang|gg|blok|rt|rw|no\.?|kec|kab|kel|kecamatan|kabupaten|kelurahan|kota|kondominium|hotel|taman|tower|unit|perum|komplek|kompleks|estate)\b/i;
  function isAddressLine(line) { return ADDR_RE.test(line) || /\b\d{5}\b/.test(line); }

  function extractPhone(raw) {
    var matches = String(raw).match(/(?:\+?62|0)\d[\d \-]{7,16}\d/g) || [];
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
    return s.replace(/(?:\+?62|0)\d[\d \-]{7,16}\d/g, '').replace(/[\s,;:-]+$/, '').trim();
  }

  function extractName(lines, raw) {
    var m;
    if ((m = raw.match(/Nama\s*:?\s*(.+)/i))) return stripTrailingPhone(m[1]);
    if ((m = raw.match(/Penerima\s*:?\s*(.+)/i))) return stripTrailingPhone(m[1]);
    if ((m = raw.match(/\bA\.?\s?n\.?\s+([A-Za-z][^\n0-9]*)/))) return stripTrailingPhone(m[1]);
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (isAddressLine(l) || isMostlyPhone(l)) continue;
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
        out.push(stripTrailingPhone(tail[j]));
      }
      var joined = out.join(', ').replace(/,\s*,/g, ',').trim();
      if (joined) return joined;
    }
    var parts = lines.filter(function (l) {
      if (l === name) return false;
      if (isMostlyPhone(l)) return false;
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
    var postcode = (raw.match(/\b(\d{5})\b/) || [])[1] || '';
    var name = extractName(lines, raw);
    var address = extractAddress(lines, raw, name);
    return {
      recipient: name || '',
      phone: phone || '',
      phoneNote: phoneNote,
      postcode: postcode,
      address: address || '',
      raw: String(raw).trim()
    };
  }

  var api = { parseOrder: parseOrder, matchCatalog: matchCatalog, CATALOG: CATALOG, DEFAULT_TENSIONS: DEFAULT_TENSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OrderBrain = api;
})(typeof window !== 'undefined' ? window : globalThis);
