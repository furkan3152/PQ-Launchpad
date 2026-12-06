/* Aurora Light mockup helpers: icons, header, snowfall, theme toggle, sample grids.
   Mockup-only; numbers are sample data. */
(function () {
  const I = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    vault: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="12" cy="12" r="3.5"/><path d="M12 8.5V7M12 17v-1.5M15.5 12H17M7 12h1.5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    grid3: '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="9.5" y="3" width="5" height="5" rx="1"/><rect x="16" y="3" width="5" height="5" rx="1"/><rect x="3" y="9.5" width="5" height="5" rx="1"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><rect x="16" y="9.5" width="5" height="5" rx="1"/><rect x="3" y="16" width="5" height="5" rx="1"/><rect x="9.5" y="16" width="5" height="5" rx="1"/><rect x="16" y="16" width="5" height="5" rx="1"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    cart: '<path d="M3 4h2.5l2.2 11h10.6L20.5 8H6.6"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
    share: '<path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    shield: '<path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z"/><path d="m8.8 12 2.3 2.3 4.2-4.6"/>',
    activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14.5 8.5l2 2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  };
  window.icon = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`;
  // pixel check used inside the Official badge (drawn on an 8x8 grid)
  window.pxCheck = '<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M6 1h1v1h1v1H7v1H6v1H5v1H4v1H3V6H2V5H1V4h1v1h1v1h1V5h1V4h1V3h1V2H6z"/></svg>';
  window.officialBadge = (label = 'Official') => `<span class="badge badge-official">${pxCheck}${label}</span>`;

  document.querySelectorAll('i[data-i]').forEach(el => { el.outerHTML = icon(el.dataset.i, el.className); });

  // header
  const hdr = document.querySelector('header[data-hdr]');
  if (hdr) {
    const on = hdr.dataset.hdr;
    const studioLocked = hdr.dataset.locked !== 'no';
    hdr.className = 'hdr';
    hdr.innerHTML = `<div class="container">
      <a class="logo" href="home.html"><img src="../../../../app/public/qwaddle-mark.png" alt="">Qwaddle</a>
      <label class="search">${icon('search')}<input placeholder="Search collections, items, accounts"><span class="kbd">/</span></label>
      <nav class="nav">
        <a href="collection.html" class="${on === 'explore' ? 'on' : ''}">Explore</a>
        <a href="studio-gated.html" class="${on === 'create' ? 'on' : ''}">Create ${studioLocked ? icon('lock', 'sm lock') : ''}</a>
        <a href="#" class="${on === 'vault' ? 'on' : ''}">Vault</a>
        ${hdr.dataset.admin ? `<a href="admin.html" class="${on === 'admin' ? 'on' : ''}">Admin</a>` : ''}
      </nav>
      <button class="icon-btn m-only" style="margin-left:auto" title="Search">${icon('search')}</button>
      <button class="icon-btn theme" title="Toggle dark mode" onclick="toggleTheme()">${icon('moon')}</button>
      <div class="acct"><img src="assets/g/${hdr.dataset.avatar || 14}.png" alt=""><span class="who addr">0x3f2a…9c41</span><span class="pq-dot">PQ</span></div>
      <button class="icon-btn m-only" title="Menu">${icon('list')}</button>
    </div>`;
  }
  window.toggleTheme = () => {
    const d = document.documentElement;
    d.dataset.theme = d.dataset.theme === 'dark' ? 'light' : 'dark';
  };

  // deterministic sample data
  let seed = 7;
  window.rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  window.fmt = (n, d = 3) => n.toFixed(d).replace(/0+$/, '').replace(/\.$/, '');

  // snowfall: soft pixel flakes, 2-3px squares, slow drift. Paused when off-screen / reduced motion.
  window.snow = (canvas, density = 70) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    let w, h, flakes;
    const size = () => {
      w = canvas.width = canvas.offsetWidth; h = canvas.height = canvas.offsetHeight;
      flakes = Array.from({ length: density }, () => ({ x: Math.random() * w, y: Math.random() * h, s: Math.random() < .25 ? 3 : 2, v: .25 + Math.random() * .55, p: Math.random() * 6 }));
    };
    size(); addEventListener('resize', size);
    const tick = (t) => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.v; f.x += Math.sin(t / 1600 + f.p) * .25;
        if (f.y > h) { f.y = -4; f.x = Math.random() * w; }
        ctx.fillStyle = f.s === 3 ? 'rgba(255,255,255,.95)' : 'rgba(220,236,255,.75)';
        ctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  document.querySelectorAll('canvas.snow').forEach(c => snow(c, +c.dataset.n || 70));

  // count-up for [data-count]
  document.querySelectorAll('[data-count]').forEach(el => {
    const to = +el.dataset.count, dec = +(el.dataset.dec || 0), dur = 900, t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = (to * e).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }); if (k < 1) requestAnimationFrame(step); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) el.textContent = to.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }); else requestAnimationFrame(step);
  });
})();
