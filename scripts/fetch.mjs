// Fetches all RSS/Atom feeds, normalises items, auto-tags (e.g. Crime), merges with
// previously stored articles and writes data/articles.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')); } catch { return d; } };

const site = readJson('config/site.json', {});
const feeds = readJson('config/feeds.json', []);
const DATA_FILE = path.join(ROOT, 'data', 'articles.json');
const existing = readJson('data/articles.json', { articles: [] }).articles || [];

const SNIPPET = site.snippetLength || 320;
const crimeRe = new RegExp('\\b(' + (site.crimeKeywords || 'murder|arrested') + ')\\b', 'ig');
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true, processEntities: false });

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', hellip: '\u2026', ndash: '\u2013', mdash: '\u2014' };
const decode = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const strip = (s) => decode(String(s ?? '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const txt = (v) => (v == null ? '' : typeof v === 'object' ? (v['#text'] ?? v['__cdata'] ?? '') : String(v));
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function truncate(s, n) {
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), n * 0.6)).replace(/[\s,;:\-]+$/, '') + '\u2026';
}

function pickImage(it, html) {
  const cands = [];
  for (const t of arr(it['media:thumbnail'])) cands.push(t?.['@_url']);
  for (const c of arr(it['media:content'])) {
    if (c?.['@_url'] && (!c['@_medium'] || c['@_medium'] === 'image' || /image/.test(c['@_type'] || ''))) cands.push(c['@_url']);
    for (const t of arr(c?.['media:thumbnail'])) cands.push(t?.['@_url']);
  }
  for (const e of arr(it.enclosure)) if (e?.['@_url'] && /image/.test(e['@_type'] || 'image')) cands.push(e['@_url']);
  const m = /<img[^>]+src=["']([^"']+)["']/i.exec(html || '');
  if (m) cands.push(m[1]);
  let url = cands.filter((u) => u && /^https?:/.test(u)).pop();
  if (!url) return '';
  if (/ichef\.bbci\.co\.uk/.test(url)) url = url.replace(/\/(120|240|320)\//, '/624/');
  return url.replace(/^http:\/\//, 'https://');
}

function linkOf(it) {
  if (it.link && typeof it.link === 'string') return it.link;
  const l = arr(it.link).find((x) => x?.['@_rel'] === 'alternate') || arr(it.link)[0];
  if (l?.['@_href']) return l['@_href'];
  return txt(it.guid);
}

async function fetchFeed(f) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(f.url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; NewsAggregatorBot/1.0)', accept: 'application/rss+xml, application/xml, text/xml, */*' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const xml = await res.text();
    const doc = parser.parse(xml);
    const items = arr(doc?.rss?.channel?.item).concat(arr(doc?.['rdf:RDF']?.item), arr(doc?.feed?.entry));
    const out = [];
    for (const it of items) {
      const title = strip(txt(it.title));
      const link = decode(linkOf(it).trim());
      if (!title || !/^https?:/.test(link)) continue;
      const html = txt(it.description) || txt(it.summary) || txt(it['content:encoded']) || txt(it.content);
      let desc = strip(html);
      if (desc.toLowerCase().startsWith(title.toLowerCase())) desc = desc.slice(title.length).replace(/^[\s:\-\u2013\u2014.]+/, '');
      const d = new Date(txt(it.pubDate) || txt(it['dc:date']) || txt(it.published) || txt(it.updated) || Date.now());
      let ts = isNaN(d) ? Date.now() : d.getTime();
      if (ts > Date.now()) ts = Date.now();
      out.push({
        id: crypto.createHash('sha1').update(link).digest('hex').slice(0, 12),
        title: truncate(title, 200),
        desc: truncate(desc, SNIPPET),
        link,
        image: pickImage(it, html + ' ' + txt(it['content:encoded'])),
        source: f.source,
        category: f.category,
        cats: [f.category],
        lang: f.lang || 'en',
        ts,
      });
    }
    return { f, items: out };
  } finally {
    clearTimeout(timer);
  }
}

function autoTag(a) {
  const cats = new Set(a.cats && a.cats.length ? a.cats : [a.category]);
  if (a.lang === 'en') {
    const inTitle = (a.title.match(crimeRe) || []).length;
    const inDesc = (a.desc.match(crimeRe) || []).length;
    if (inTitle >= 1 || inDesc >= 2) cats.add('crime');
  }
  a.cats = [...cats];
  return a;
}

const norm = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

async function main() {
  const fresh = [];
  const queue = [...feeds];
  let ok = 0, fail = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const f = queue.shift();
      try { const r = await fetchFeed(f); fresh.push(...r.items); ok++; console.log(`OK   ${f.source} / ${f.category}: ${r.items.length}`); }
      catch (e) { fail++; console.warn(`FAIL ${f.source} / ${f.category}: ${e.message}`); }
    }
  }));

  const byId = new Map(existing.map((a) => [a.id, a]));
  let added = 0;
  for (const a of fresh) {
    const prev = byId.get(a.id);
    if (prev) { prev.cats = [...new Set([...(prev.cats || []), ...a.cats])]; if (!prev.image && a.image) prev.image = a.image; continue; }
    byId.set(a.id, a); added++;
  }

  const cutoff = Date.now() - (site.retentionDays || 10) * 864e5;
  const seenTitles = new Set();
  const list = [...byId.values()]
    .filter((a) => a.ts >= cutoff)
    .map(autoTag)
    .sort((x, y) => y.ts - x.ts)
    .filter((a) => { const k = norm(a.title); if (seenTitles.has(k)) return false; seenTitles.add(k); return true; })
    .slice(0, site.maxStored || 2500);

  if (ok === 0 && existing.length) { console.error('All feeds failed - keeping the old data.'); return; }
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify({ updated: Date.now(), articles: list }));
  console.log(`\nFeeds ok: ${ok}, failed: ${fail}. New: ${added}. Stored: ${list.length}.`);
}

main();
