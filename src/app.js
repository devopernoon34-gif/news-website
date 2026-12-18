(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // date in top bar
  var t = $('#today'); if (t) t.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  // theme toggle
  var tb = $('#theme');
  if (tb) tb.addEventListener('click', function () {
    var cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    var next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
  });

  // active nav
  var p = location.pathname;
  $$('.nav a').forEach(function (a) {
    var h = a.getAttribute('href');
    if ((h === '/' && p === '/') || (h !== '/' && p.indexOf(h) === 0)) a.classList.add('on');
  });

  // relative times (local time zone)
  function rel(ts) {
    var s = (Date.now() - ts) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    if (s < 604800) return Math.floor(s / 86400) + ' d ago';
    return new Date(ts).toLocaleDateString();
  }
  $$('time[data-ts]').forEach(function (el) { el.textContent = rel(+el.dataset.ts); });

  // broken images -> placeholder
  document.addEventListener('error', function (e) {
    var im = e.target;
    if (im && im.tagName === 'IMG' && im.closest('.thumb')) { var th = im.closest('.thumb'); im.remove(); if (!th.querySelector('.ph')) th.innerHTML = '<div class="ph" style="--c:#334155"><span>News</span></div>'; }
  }, true);

  // load more on category pages
  var list = $('#list'), more = $('#more');
  if (list && more) {
    var PAGE = 24, cards = $$('.card', list), shown = PAGE;
    var apply = function () { cards.forEach(function (c, i) { c.hidden = i >= shown; }); more.hidden = shown >= cards.length; };
    more.addEventListener('click', function () { shown += PAGE; apply(); });
    apply();
  }

  // search
  var res = $('#results');
  if (res) {
    var q = new URLSearchParams(location.search).get('q') || '';
    var input = $('#q'); if (input) input.value = q;
    var st = $('#status');
    if (!q.trim()) { st.textContent = 'Type something to search the latest news.'; return; }
    fetch('/assets/search.json').then(function (r) { return r.json(); }).then(function (all) {
      var words = q.toLowerCase().split(/\s+/).filter(Boolean);
      var hits = all.filter(function (a) { var t = a.t.toLowerCase(); return words.every(function (w) { return t.indexOf(w) > -1; }); }).slice(0, 60);
      st.textContent = hits.length ? hits.length + ' result(s) for "' + q + '"' : 'No results for "' + q + '".';
      res.innerHTML = hits.map(function (a) {
        var e = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
        return '<article class="card card-m"' + (a.l === 'ur' ? ' dir="rtl"' : '') + '><div class="card-body"><h3 class="card-title"><a href="' + a.u + '">' + e(a.t) + '</a></h3><div class="meta"><span>' + e(a.s) + '</span><time>' + rel(a.d) + '</time></div></div></article>';
      }).join('');
    });
  }
})();
