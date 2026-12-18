// Static site generator: data/articles.json + content/articles/*.md  ->  dist/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')); } catch { return d; } };

const site = readJson('config/site.json', {});
const ads = readJson('config/ads.json', { mode: 'none' });
const data = readJson('data/articles.json', { updated: Date.now(), articles: [] });
const BASE = site.url.replace(/\/$/, '');
const CATS = site.categories;
const catByKey = Object.fromEntries(CATS.map((c) => [c.key, c]));
const authors = Object.fromEntries((site.authors || []).map((a) => [a.id, a]));

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '');
const write = (rel, content) => { const f = path.join(DIST, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); };
const fmtDate = (ts) => new Date(ts).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' UTC';
const iso = (ts) => new Date(ts).toISOString();
const ver = (s) => crypto.createHash('md5').update(s).digest('hex').slice(0, 8);

// ---------- ads ----------
const mode = ads.mode || 'none';
const useSense = (mode === 'adsense' || mode === 'both') && !/X{6,}/.test(ads.adsense?.publisherId || 'XXXXXX');
const useSterra = mode === 'adsterra' || mode === 'both';
function adSlot(slot, pageType) {
  let html = '';
  if (useSense && ads.adsense.pageTypes?.includes(pageType) && ads.adsense.slots?.[slot]) {
    html += `<ins class="adsbygoogle" style="display:block" data-ad-client="${esc(ads.adsense.publisherId)}" data-ad-slot="${esc(ads.adsense.slots[slot])}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script>`;
  }
  if (useSterra && ads.adsterra.pageTypes?.includes(pageType) && ads.adsterra.slots?.[slot]) html += ads.adsterra.slots[slot];
  return html ? `<div class="ad ad-${slot}"><span class="ad-label">Advertisement</span>${html}</div>` : '';
}
function headScripts(pageType) {
  let h = '';
  if (useSense) h += `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(ads.adsense.publisherId)}" crossorigin="anonymous"></script>`;
  if (useSterra && ads.adsterra.scriptPageTypes?.includes(pageType)) for (const s of ads.adsterra.headScripts || []) if (s) h += `<script async src="${esc(s)}"></script>`;
  return h;
}

// ---------- markdown (tiny) ----------
function inline(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/\[(.+?)\]\((https?:[^)\s]+|\/[^)\s]*)\)/g, '<a href="$2">$1</a>');
}
function md(src) {
  const out = []; let list = false;
  const closeList = () => { if (list) { out.push('</ul>'); list = false; } };
  let pc = 0;
  for (const raw of src.split(/\r?\n/)) {
    const l = raw.trimEnd();
    if (!l.trim()) { closeList(); continue; }
    let m;
    if ((m = /^(#{2,3})\s+(.*)/.exec(l))) { closeList(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
    else if ((m = /^[-*]\s+(.*)/.exec(l))) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(m[1])}</li>`); }
    else { closeList(); out.push(`<p>${inline(l)}</p>`); pc++; if (pc === 2) out.push('<!--AD_IN_CONTENT-->'); }
  }
  closeList();
  return out.join('\n');
}
function loadOriginals() {
  const dir = path.join(ROOT, 'content', 'articles');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
    const meta = {}; if (m) for (const line of m[1].split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, ''); }
    const body = m ? m[2] : raw;
    return { slug: f.replace(/\.md$/, ''), title: meta.title || f, description: meta.description || '', category: meta.category || 'world', author: meta.author || 'editorial-desk', image: meta.image || '', ts: new Date(meta.date || Date.now()).getTime(), words: body.split(/\s+/).length, html: md(body) };
  }).sort((a, b) => b.ts - a.ts);
}

// ---------- data ----------
const originals = loadOriginals();
const articles = data.articles.map((a) => ({ ...a, slug: (slugify(a.title) ? slugify(a.title) + '-' : '') + a.id }));
const byCat = (k) => articles.filter((a) => a.cats.includes(k));
const artUrl = (a) => `/news/${a.slug}/`;
const catUrl = (k) => `/category/${k}/`;
const rtlOf = (a) => (a.lang === 'ur' ? ' dir="rtl" lang="ur"' : '');

// ---------- components ----------
const placeholder = (a) => { const c = catByKey[a.category] || CATS[0]; return `<div class="ph" style="--c:${c.color}"><span>${esc(c.name)}</span></div>`; };
function thumb(a, cls = '') {
  const img = a.image ? `<img src="${esc(a.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '';
  return `<div class="thumb ${cls}">${img || placeholder(a)}</div>`;
}
const badge = (k) => { const c = catByKey[k]; return c ? `<a class="badge" style="--c:${c.color}" href="${catUrl(k)}">${esc(c.name)}</a>` : ''; };
function card(a, size = 'm') {
  const showDesc = size !== 's';
  return `<article class="card card-${size}"${rtlOf(a)}>
  <a class="card-img" href="${artUrl(a)}" tabindex="-1" aria-hidden="true">${thumb(a)}</a>
  <div class="card-body">${badge(a.category)}
  <h3 class="card-title"><a href="${artUrl(a)}">${esc(a.title)}</a></h3>
  ${showDesc ? `<p class="card-desc">${esc(a.desc)}</p>` : ''}
  <div class="meta"><span>${esc(a.source)}</span><time datetime="${iso(a.ts)}" data-ts="${a.ts}">${fmtDate(a.ts)}</time></div></div></article>`;
}
const row = (a) => `<li${rtlOf(a)}><a href="${artUrl(a)}">${esc(a.title)}</a><div class="meta"><span>${esc(a.source)}</span><time datetime="${iso(a.ts)}" data-ts="${a.ts}">${fmtDate(a.ts)}</time></div></li>`;
const originalCard = (o) => `<article class="card card-m"><a class="card-img" href="/stories/${o.slug}/" tabindex="-1" aria-hidden="true"><div class="thumb">${o.image ? `<img src="${esc(o.image)}" alt="" loading="lazy">` : placeholder({ category: o.category })}</div></a><div class="card-body">${badge(o.category)}<h3 class="card-title"><a href="/stories/${o.slug}/">${esc(o.title)}</a></h3><p class="card-desc">${esc(o.description)}</p><div class="meta"><span>${esc(authors[o.author]?.name || 'Editorial Desk')}</span><time datetime="${iso(o.ts)}">${fmtDate(o.ts)}</time></div></div></article>`;

function sidebar(pageType, exclude = []) {
  const latest = articles.filter((a) => !exclude.includes(a.id)).slice(0, 8);
  return `<aside class="sidebar">
  ${adSlot('sidebar', pageType)}
  <section class="box"><h2 class="box-title">Latest</h2><ul class="list">${latest.map(row).join('')}</ul></section>
  <section class="box"><h2 class="box-title">Sections</h2><div class="chips">${CATS.map((c) => `<a class="chip" style="--c:${c.color}" href="${catUrl(c.key)}">${esc(c.name)}</a>`).join('')}</div></section>
  </aside>`;
}

function layout({ title, desc, path: p, type, body, jsonld, noindex }) {
  const full = p === '/' ? site.name + ' - ' + site.tagline : `${title} | ${site.name}`;
  const nav = CATS.map((c) => `<a href="${catUrl(c.key)}" data-cat="${c.key}">${esc(c.name)}</a>`).join('');
  const css = `/assets/style.css?v=${ver(fs.readFileSync(path.join(ROOT, 'src/style.css'), 'utf8'))}`;
  return `<!doctype html>
<html lang="${site.language}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc || site.tagline)}">
<link rel="canonical" href="${BASE}${p}">
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta property="og:type" content="${type === 'original' ? 'article' : 'website'}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc || site.tagline)}"><meta property="og:url" content="${BASE}${p}"><meta property="og:site_name" content="${esc(site.name)}">
<meta name="theme-color" content="#0f172a">
<link rel="alternate" type="application/rss+xml" title="${esc(site.name)}" href="/feed.xml">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23dc2626'/%3E%3Ctext x='32' y='45' font-size='36' font-family='Arial' font-weight='700' text-anchor='middle' fill='white'%3E${esc(site.name[0])}%3C/text%3E%3C/svg%3E">
<link rel="stylesheet" href="${css}">
<script>try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
${headScripts(type)}
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>` : ''}
</head><body data-page="${type}">
<div class="topbar"><div class="wrap"><span id="today"></span><span class="grow"></span><a href="/feed.xml">RSS</a><button id="theme" type="button" aria-label="Toggle dark mode">◐</button></div></div>
<header class="head"><div class="wrap head-in">
  <a class="logo" href="/"><span class="logo-mark">${esc(site.name[0])}</span><span>${esc(site.name)}</span></a>
  <form class="search" action="/search/" method="get" role="search"><input type="search" name="q" placeholder="Search news…" aria-label="Search"><button type="submit" aria-label="Search">⌕</button></form>
</div>
<nav class="nav"><div class="wrap nav-in"><a href="/" data-cat="home">Home</a>${nav}</div></nav></header>
<main class="wrap main">${body}</main>
<footer class="foot"><div class="wrap">
  <div class="foot-grid"><div><strong class="foot-logo">${esc(site.name)}</strong><p>${esc(site.tagline)}. Headlines are collected automatically from trusted publishers and link back to the original source.</p></div>
  <div><h4>Sections</h4>${CATS.slice(0, 6).map((c) => `<a href="${catUrl(c.key)}">${esc(c.name)}</a>`).join('')}</div>
  <div><h4>Company</h4><a href="/about/">About us</a><a href="/editorial-policy/">Editorial policy</a><a href="/contact/">Contact</a><a href="/authors/">Our team</a><a href="/stories/">Original stories</a></div>
  <div><h4>Legal</h4><a href="/privacy-policy/">Privacy policy</a><a href="/terms/">Terms of use</a><a href="/disclaimer/">Disclaimer &amp; DMCA</a></div></div>
  ${adSlot('footer', type)}
  <p class="copy">© ${new Date().getUTCFullYear()} ${esc(site.name)}. All rights reserved. Third-party headlines and images belong to their respective publishers.</p>
</div></footer>
<script src="/assets/app.js" defer></script>
</body></html>`;
}

// ---------- pages ----------
function homePage() {
  const list = articles.filter((a) => a.image);
  const lead = list[0] || articles[0];
  const sub = list.slice(1, 5);
  const used = new Set([lead, ...sub].filter(Boolean).map((a) => a.id));
  const rest = articles.filter((a) => !used.has(a.id)).slice(0, site.homeCount || 36);
  const ticker = articles.slice(0, 8).map((a) => `<a href="${artUrl(a)}">${esc(a.title)}</a>`).join('');
  const sections = ['world', 'technology', 'crime', 'pakistan', 'business', 'sports'].map((k) => {
    const items = byCat(k).filter((a) => !used.has(a.id)).slice(0, 4);
    if (!items.length) return '';
    return `<section class="section"><div class="section-head"><h2 style="--c:${catByKey[k].color}">${esc(catByKey[k].name)}</h2><a href="${catUrl(k)}">View all →</a></div><div class="grid g4">${items.map((a) => card(a, 's2')).join('')}</div></section>`;
  }).join('');
  const orig = originals.length ? `<section class="section"><div class="section-head"><h2>From our desk</h2><a href="/stories/">All stories →</a></div><div class="grid g3">${originals.slice(0, 3).map(originalCard).join('')}</div></section>` : '';
  const body = `${articles.length ? `<div class="ticker"><strong>LIVE</strong><div class="ticker-in">${ticker}</div></div>` : ''}
${lead ? `<section class="hero"><article class="hero-main"${rtlOf(lead)}><a href="${artUrl(lead)}" class="hero-img">${thumb(lead)}</a><div class="hero-body">${badge(lead.category)}<h1><a href="${artUrl(lead)}">${esc(lead.title)}</a></h1><p>${esc(lead.desc)}</p><div class="meta"><span>${esc(lead.source)}</span><time datetime="${iso(lead.ts)}" data-ts="${lead.ts}">${fmtDate(lead.ts)}</time></div></div></article>
<div class="hero-side">${sub.map((a) => card(a, 's')).join('')}</div></section>` : '<p class="empty">No stories yet. Run <code>npm run update</code>.</p>'}
${adSlot('header', 'home')}
<div class="cols"><div class="col-main">
<section class="section"><div class="section-head"><h2>Latest news</h2></div><div class="grid g2">${rest.map((a, i) => (i === 6 ? adSlot('inFeed', 'home') : '') + card(a, 'm')).join('')}</div></section>
${orig}${sections}</div>${sidebar('home', [...used])}</div>`;
  write('index.html', layout({ title: site.name, desc: site.tagline + '. Breaking news, technology, crime, business, sports, politics and more.', path: '/', type: 'home', body, jsonld: { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, url: BASE, potentialAction: { '@type': 'SearchAction', target: `${BASE}/search/?q={q}`, 'query-input': 'required name=q' } } }));
}

function categoryPages() {
  for (const c of CATS) {
    const items = byCat(c.key).slice(0, site.categoryPageCount || 150);
    const body = `<div class="cat-head" style="--c:${c.color}"><h1${c.rtl ? ' dir="rtl"' : ''}>${esc(c.name)}</h1><p>${esc(c.description)}</p></div>
${adSlot('header', 'category')}
<div class="cols"><div class="col-main">${items.length ? `<div class="grid g2" id="list">${items.map((a, i) => (i === 8 ? adSlot('inFeed', 'category') : '') + card(a, 'm')).join('')}</div><div class="more"><button id="more" type="button" hidden>Load more stories</button></div>` : '<p class="empty">No stories right now. Check back soon.</p>'}</div>${sidebar('category')}</div>`;
    write(`category/${c.key}/index.html`, layout({ title: `${c.name} News`, desc: c.description, path: catUrl(c.key), type: 'category', body, jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.name + ' News', url: BASE + catUrl(c.key) } }));
  }
}

function articlePages() {
  for (const a of articles) {
    const related = byCat(a.category).filter((x) => x.id !== a.id).slice(0, 6);
    const catNames = a.cats.map(badge).join(' ');
    const body = `<div class="cols"><article class="col-main story"${rtlOf(a)}>
<nav class="crumbs"><a href="/">Home</a> › <a href="${catUrl(a.category)}">${esc(catByKey[a.category]?.name || a.category)}</a></nav>
<div class="badges">${catNames}</div>
<h1>${esc(a.title)}</h1>
<div class="meta big"><span>Source: <strong>${esc(a.source)}</strong></span><time datetime="${iso(a.ts)}" data-ts="${a.ts}">${fmtDate(a.ts)}</time></div>
${a.image ? `<figure class="story-img"><img src="${esc(a.image)}" alt="${esc(a.title)}" referrerpolicy="no-referrer"><figcaption>Image: ${esc(a.source)}</figcaption></figure>` : ''}
<p class="lead">${esc(a.desc)}</p>
${adSlot('inContent', 'article')}
<div class="source-box"><p>This is a short summary. The full story was reported by <strong>${esc(a.source)}</strong>.</p><a class="btn" href="${esc(a.link)}" target="_blank" rel="nofollow noopener noreferrer">Read the full story on ${esc(a.source)} →</a></div>
<div class="share"><span>Share:</span><a target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(a.title + ' ' + BASE + artUrl(a))}">WhatsApp</a><a target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?url=${encodeURIComponent(BASE + artUrl(a))}&text=${encodeURIComponent(a.title)}">X</a><a target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(BASE + artUrl(a))}">Facebook</a></div>
${related.length ? `<section class="section"><div class="section-head"><h2>More in ${esc(catByKey[a.category]?.name || '')}</h2></div><div class="grid g2">${related.map((r) => card(r, 'm')).join('')}</div></section>` : ''}
</article>${sidebar('article', [a.id])}</div>`;
    write(`news/${a.slug}/index.html`, layout({ title: a.title, desc: a.desc, path: artUrl(a), type: 'article', body, noindex: !site.indexArticlePages }));
  }
}

function originalPages() {
  for (const o of originals) {
    const au = authors[o.author] || authors['editorial-desk'] || { name: 'Editorial Desk', id: 'editorial-desk' };
    const html = o.html.replace('<!--AD_IN_CONTENT-->', adSlot('inContent', 'original'));
    const body = `<div class="cols"><article class="col-main story original">
<nav class="crumbs"><a href="/">Home</a> › <a href="/stories/">Stories</a></nav><div class="badges">${badge(o.category)}</div>
<h1>${esc(o.title)}</h1>
<div class="meta big"><span>By <a href="/authors/#${esc(au.id)}">${esc(au.name)}</a></span><time datetime="${iso(o.ts)}">${fmtDate(o.ts)}</time></div>
${o.image ? `<figure class="story-img"><img src="${esc(o.image)}" alt="${esc(o.title)}"></figure>` : ''}
<div class="prose">${html}</div>${adSlot('footer', 'original')}
</article>${sidebar('original')}</div>`;
    write(`stories/${o.slug}/index.html`, layout({ title: o.title, desc: o.description, path: `/stories/${o.slug}/`, type: 'original', body, jsonld: { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: o.title, description: o.description, datePublished: iso(o.ts), author: { '@type': 'Person', name: au.name }, publisher: { '@type': 'Organization', name: site.name }, mainEntityOfPage: `${BASE}/stories/${o.slug}/` } }));
  }
  const body = `<div class="cat-head" style="--c:#0f172a"><h1>Original stories</h1><p>Explainers, guides and analysis written by our editorial team.</p></div>${originals.length ? `<div class="grid g3">${originals.map(originalCard).join('')}</div>` : '<p class="empty">Coming soon.</p>'}`;
  write('stories/index.html', layout({ title: 'Original stories', desc: 'Explainers, guides and analysis from the ' + site.name + ' editorial team.', path: '/stories/', type: 'original-index', body }));
}

function staticPages() {
  const N = esc(site.name), E = esc(site.email), U = BASE;
  const pages = {
    about: ['About us', `<p><strong>${N}</strong> is an independent news website that brings together the most important stories from trusted publishers around the world in one fast, easy-to-read place. Our readers can follow World, Technology &amp; IT, Crime, Business, Sports, Politics, Health, Science, Entertainment and Pakistan news and filter by the topic they care about.</p>
<h2>What we do</h2><ul><li>We monitor reliable news sources continuously and publish headlines and short summaries with a clear link to the original publisher.</li><li>Our editorial team writes original explainers and guides under <a href="/stories/">Original stories</a>.</li><li>We never claim other publishers' reporting as our own: every summary shows its source.</li></ul>
<h2>Our mission</h2><p>To make world news accessible, quick and trustworthy for everyone - in English and Urdu.</p><h2>Contact</h2><p>Email: <a href="mailto:${E}">${E}</a><br>${esc(site.address)}</p>`],
    'editorial-policy': ['Editorial policy', `<p>This page explains how ${N} selects, labels and corrects the news that it publishes.</p><h2>Sourcing</h2><p>Headlines and summaries are collected from the public RSS feeds of established publishers such as BBC, The Guardian, Al Jazeera, NY Times, Dawn and others. Every item shows the name of the publisher and links to the original article. We only reproduce short excerpts that publishers make available in their feeds.</p><h2>Original content</h2><p>Articles in our <a href="/stories/">Original stories</a> section are written by our editors. They are fact-checked against primary sources and clearly credited to their author.</p><h2>Categories</h2><p>Stories are sorted into topics (for example Technology &amp; IT or Crime) using the publisher's section and keyword rules. Automatic classification can occasionally be wrong; tell us and we will fix it.</p><h2>Corrections</h2><p>If you notice an error, email <a href="mailto:${E}">${E}</a>. Because summaries come from the original publisher, factual corrections are best reported to that publisher too, and we will update or remove our summary promptly.</p><h2>Advertising</h2><p>Advertising never influences which stories we show. Ads are labelled as “Advertisement”.</p>`],
    contact: ['Contact us', `<p>We would love to hear from you - story tips, corrections, copyright requests, advertising or feedback.</p><p><strong>Email:</strong> <a href="mailto:${E}">${E}</a><br><strong>Address:</strong> ${esc(site.address)}</p><p>We usually reply within 2 business days.</p>`],
    'privacy-policy': ['Privacy policy', `<p><em>Last updated: ${new Date().toISOString().slice(0, 10)}</em></p><p>This policy explains what information ${N} (“we”, “us”) at <a href="${U}">${U}</a> collects and how it is used.</p><h2>Information we collect</h2><p>We do not require you to create an account. Our servers and analytics tools may automatically collect your IP address, browser type, device information and the pages you visit.</p><h2>Cookies and advertising</h2><p>We and our advertising partners use cookies and similar technologies to show relevant ads and measure performance. <strong>Google</strong>, as a third-party vendor, uses cookies (including the DoubleClick cookie) to serve ads based on your visits to this and other websites. You can opt out of personalised advertising at <a href="https://www.google.com/settings/ads" rel="nofollow noopener">Google Ads Settings</a> or <a href="https://www.aboutads.info" rel="nofollow noopener">aboutads.info</a>. Other ad networks, including Adsterra, may also place cookies in your browser. Read more about <a href="https://policies.google.com/technologies/partner-sites" rel="nofollow noopener">how Google uses data</a>.</p><h2>Third-party links</h2><p>Our pages link to publishers' websites. We are not responsible for their content or privacy practices.</p><h2>Children</h2><p>Our site is not directed to children under 13 and we do not knowingly collect their data.</p><h2>Your rights</h2><p>Depending on where you live you may have the right to access, correct or delete your data, or to withdraw consent. Contact us at <a href="mailto:${E}">${E}</a>.</p><h2>Changes</h2><p>We may update this policy from time to time. The latest version is always on this page.</p>`],
    terms: ['Terms of use', `<p>By using ${N} you agree to these terms.</p><h2>Use of the site</h2><p>The site is provided for personal, non-commercial reading. You may not misuse it, attempt to disrupt it, or scrape it in a way that harms its performance.</p><h2>Content</h2><p>Headlines, summaries and images from third parties belong to their respective owners and are shown with attribution and a link to the source. Original content on this site is © ${N}.</p><h2>No warranty</h2><p>News is provided “as is”. We do not guarantee that every item is complete, accurate or current.</p><h2>Limitation of liability</h2><p>We are not liable for any loss resulting from the use of this website or reliance on its content.</p>`],
    disclaimer: ['Disclaimer & DMCA', `<h2>Disclaimer</h2><p>${N} aggregates headlines and short excerpts from third-party publishers. The views expressed in those stories are those of the original publishers, not ours. Nothing on this site is financial, medical or legal advice.</p><h2>Copyright / DMCA</h2><p>We respect intellectual property. If you are a rights holder and believe that material on this site infringes your rights, email <a href="mailto:${E}">${E}</a> with the URL of the page and proof of ownership. We will remove it promptly.</p>`],
  };
  for (const [slug, [title, html]] of Object.entries(pages)) {
    write(`${slug}/index.html`, layout({ title, desc: `${title} - ${site.name}`, path: `/${slug}/`, type: 'page', body: `<article class="prose page"><h1>${esc(title)}</h1>${html}</article>` }));
  }
  const au = Object.values(authors).map((a) => `<section class="author" id="${esc(a.id)}"><h2>${esc(a.name)}</h2><p>${esc(a.bio)}</p></section>`).join('');
  write('authors/index.html', layout({ title: 'Our team', desc: 'The editors and writers behind ' + site.name, path: '/authors/', type: 'page', body: `<article class="prose page"><h1>Our team</h1>${au}</article>` }));
  write('404.html', layout({ title: 'Page not found', desc: 'Page not found', path: '/404.html', type: 'page', noindex: true, body: `<article class="prose page"><h1>Page not found</h1><p>The page may have expired - we keep news for ${site.retentionDays} days. <a href="/">Go to the home page</a>.</p></article>` }));
  write('search/index.html', layout({ title: 'Search', desc: 'Search the news archive', path: '/search/', type: 'search', noindex: true, body: `<h1 class="page-h">Search</h1><form class="search big" action="/search/" method="get"><input type="search" name="q" id="q" placeholder="Search news…" autofocus><button type="submit">Search</button></form>${adSlot('header', 'search')}<div id="results" class="grid g2"></div><p id="status" class="empty"></p>` }));
}

function extras() {
  const index = articles.map((a) => ({ t: a.title, u: artUrl(a), c: a.category, s: a.source, d: a.ts, i: a.image, l: a.lang }));
  write('assets/search.json', JSON.stringify(index));
  const urls = ['/', ...CATS.map((c) => catUrl(c.key)), '/about/', '/contact/', '/editorial-policy/', '/privacy-policy/', '/terms/', '/disclaimer/', '/authors/', '/stories/', ...originals.map((o) => `/stories/${o.slug}/`), ...(site.indexArticlePages ? articles.map(artUrl) : [])];
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${BASE}${u}</loc><lastmod>${iso(data.updated)}</lastmod></url>`).join('')}</urlset>`);
  write('robots.txt', `User-agent: *\nAllow: /\n\nUser-agent: Mediapartners-Google\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`);
  write('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(site.name)}</title><link>${BASE}</link><description>${esc(site.tagline)}</description>${articles.slice(0, 50).map((a) => `<item><title>${esc(a.title)}</title><link>${BASE}${artUrl(a)}</link><guid>${BASE}${artUrl(a)}</guid><pubDate>${new Date(a.ts).toUTCString()}</pubDate><description>${esc(a.desc)}</description></item>`).join('')}</channel></rss>`);
  const lines = [];
  if (useSense) lines.push(`google.com, ${ads.adsense.publisherId.replace('ca-', '')}, DIRECT, f08c47fec0942fa0`);
  for (const l of ads.adsTxtExtra || []) if (l.trim()) lines.push(l.trim());
  write('ads.txt', lines.join('\n') + '\n');
  fs.copyFileSync(path.join(ROOT, 'src/style.css'), path.join(DIST, 'assets/style.css'));
  fs.copyFileSync(path.join(ROOT, 'src/app.js'), path.join(DIST, 'assets/app.js'));
  if (fs.existsSync(path.join(ROOT, 'public'))) fs.cpSync(path.join(ROOT, 'public'), DIST, { recursive: true });
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
homePage(); categoryPages(); articlePages(); originalPages(); staticPages(); extras();
console.log(`Built ${articles.length} news pages, ${originals.length} original stories, ${CATS.length} categories -> dist/ (ads mode: ${mode})`);
