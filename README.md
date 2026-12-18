# Duniya Daily – Automatic News Website

Fully automatic news website: every 30 minutes a robot collects the latest headlines from 35+ trusted RSS feeds, sorts them into categories (World, Pakistan, Politics, Technology & IT, Crime, Business, Sports, Entertainment, Health, Science, Urdu), rebuilds the site and publishes it. **Zero server cost, zero manual work.**

## 1. Run on your PC

```bash
npm install
npm run dev        # fetch news + build + open http://localhost:8080
```

## 2. Customise (all in `config/`)

| File | What to change |
|---|---|
| `site.json` | Site name, tagline, **url (your domain)**, email, address, categories, authors |
| `feeds.json` | Add / remove RSS feeds (any category) |
| `ads.json` | AdSense + Adsterra codes (see below) |

Put your own articles as Markdown files in `content/articles/` (see the two samples).

## 3. Make it live & automatic (free)

1. Buy a domain (e.g. `yourname.com`, ~$10/year). **AdSense needs your own domain.**
2. Create a GitHub repo, upload this folder (`git init`, `git add .`, `git commit`, `git push`).
3. Repo → Settings → Pages → Source: **GitHub Actions**. Add your custom domain there.
4. Edit `site.json` → `"url": "https://yourdomain.com"`, push. The workflow `.github/workflows/update.yml` now runs every 30 min, fetches new news and redeploys.

(Alternative: Cloudflare Pages / Netlify with build command `npm run update`, output `dist`, plus a scheduled build hook every 30 min.)

## 4. Ads

`config/ads.json` → `mode`: `none` | `adsense` | `adsterra` | `both`.

**Adsterra** (easy approval, works on a new site): sign up as publisher, add your site, create ad units, paste each snippet into `adsterra.slots` (`header`, `inFeed`, `sidebar`, `footer`, `inContent`), put Social Bar / Popunder script URLs into `headScripts`, set `"mode": "adsterra"`. Add the line they give you to `adsTxtExtra`.

**AdSense** – see the checklist below. Once approved, put `publisherId` + slot ids in `ads.json` and set `"mode": "adsense"`. Never enable AdSense on the auto-generated `article` pages (`pageTypes` keeps this off by default).

## 5. AdSense approval checklist (important!)

Google rejects sites that only copy/aggregate other people's content ("Low value content" / "Scraped content"). To pass:

- [ ] Own domain, live for 2–4 weeks with steady content.
- [ ] **25–40 original articles** (400–800 words, written by you / edited by you) in `content/articles/`. This is the #1 requirement. Real author name + bio in `site.json`.
- [ ] About, Contact, Privacy, Terms, Editorial policy pages (already generated – fill in real email/address).
- [ ] Use `"mode": "none"`/`adsense` only when applying; **no popunders / social bar / redirect ads** on the site during review.
- [ ] Add the site in AdSense → verify with the loader code (automatic when `mode: adsense` and publisherId filled) → submit for review → fix any issues, re-apply.
- [ ] Get some real traffic (Google Search Console: submit `https://yourdomain.com/sitemap.xml`).

Approval cannot be guaranteed by anyone – it is Google's decision.

## 6. Legal notes

- Only titles, ≤320-character excerpts and thumbnails from public RSS feeds are shown, always with a source link. Do **not** copy full articles.
- Some publishers' terms forbid commercial reuse of their feeds. Check each feed you add; remove it if the publisher objects (DMCA page is provided).
- `indexArticlePages` is `false` by default so thin summary pages are `noindex` (protects your Google ranking & AdSense standing); category/home pages and your original stories are indexed.
