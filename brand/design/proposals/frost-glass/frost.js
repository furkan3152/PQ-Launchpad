/* Qwaddle "Frost Glass" mockup helpers: icon sprite, header, footer, number tickers. */
(function () {
  const PUB = '../../../../app/public/';
  const BR = '../../../';
  window.QW = { PUB, BR, G: 'assets/g/', P: 'assets/p/' };

  const ic = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    dense: '<rect x="3.5" y="3.5" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="3.5" width="4.5" height="4.5" rx="1"/><rect x="16" y="3.5" width="4.5" height="4.5" rx="1"/><rect x="3.5" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="16" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="3.5" y="16" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="16" width="4.5" height="4.5" rx="1"/><rect x="16" y="16" width="4.5" height="4.5" rx="1"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r=".6"/><circle cx="4" cy="12" r=".6"/><circle cx="4" cy="18" r=".6"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    left: '<path d="m15 6-6 6 6 6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3.5h2.8l2.4 11.6a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L21.5 8H6.2"/>',
    heart: '<path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    shield: '<path d="M12 3 4.5 6v6c0 4.4 3.2 8.1 7.5 9 4.3-.9 7.5-4.6 7.5-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
    unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 7.7-1.5"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    tag: '<path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z"/><circle cx="8" cy="8" r="1.4"/>',
    activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.7-4.3L4 8M4 4v4h4M4 13a8 8 0 0 0 14.7 4.3L20 16M20 20v-4h-4"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.5M8.2 13.2l7.6 4.5"/>',
    more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10h18M16.5 15h1.5M7 6l8-3 1.5 3"/>',
    swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14a6.5 6.5 0 0 1 3 6"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14.5 8.5l2 2"/>',
    alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    trend: '<path d="M3 17 9 11l4 4 8-8M15 7h6v6"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/>',
    gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="m12 18 4-6"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    home: '<path d="M4 11 12 4l8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
    pen: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16z"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    filter: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>',
    vault: '<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 8.5V7M12 17v-1.5M8.5 12H7M17 12h-1.5M6.5 20v1.5M17.5 20v1.5"/>'
  };
  let sprite = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true"><defs>' +
    '<linearGradient id="gOff" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c3a6ff"/><stop offset=".55" stop-color="#8a5cff"/><stop offset="1" stop-color="#5fb4f5"/></linearGradient>' +
    '<linearGradient id="gVer" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bfe6ff"/><stop offset="1" stop-color="#3d97e6"/></linearGradient></defs>';
  for (const k in ic) sprite += '<symbol id="i-' + k + '" viewBox="0 0 24 24">' + ic[k] + '</symbol>';
  const seal = 'M12 1.6 14.5 3.9 17.9 3.5 18.6 6.8 21.5 8.6 20.1 11.7 21.5 14.8 18.6 16.6 17.9 19.9 14.5 19.5 12 21.8 9.5 19.5 6.1 19.9 5.4 16.6 2.5 14.8 3.9 11.7 2.5 8.6 5.4 6.8 6.1 3.5 9.5 3.9Z';
  sprite += '<symbol id="seal-official" viewBox="0 0 24 24"><path d="' + seal + '" fill="url(#gOff)"/><path d="m8 11.8 2.7 2.7L16.2 9" stroke="#fff" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></symbol>';
  sprite += '<symbol id="seal-verified" viewBox="0 0 24 24"><path d="' + seal + '" fill="url(#gVer)"/><path d="m8 11.8 2.7 2.7L16.2 9" stroke="#06223f" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></symbol>';
  sprite += '</svg>';
  document.body.insertAdjacentHTML('afterbegin', sprite);

  QW.i = (n, cls) => '<svg class="i ' + (cls || '') + '"><use href="#i-' + n + '"/></svg>';
  QW.official = () => '<span class="official"><svg><use href="#seal-official"/></svg>Official</span>';
  QW.verified = () => '<svg class="verified"><use href="#seal-verified"/></svg>';
  QW.offSeal = () => '<svg class="verified"><use href="#seal-official"/></svg>';

  QW.header = function (active, opts) {
    opts = opts || {};
    const studioOpen = !!opts.studioOpen;
    const h = document.createElement('header');
    h.className = 'hdr';
    h.innerHTML = '<div class="wrap">' +
      '<a class="logo" href="home.html"><img src="' + PUB + 'qwaddle-lockup.png" alt="Qwaddle"></a>' +
      '<nav class="nav">' +
        '<a href="collection.html" class="' + (active === 'explore' ? 'on' : '') + '">Explore</a>' +
        '<a href="studio-gated.html" class="' + (active === 'create' ? 'on' : '') + '">Create' + (studioOpen ? '' : '<span class="lock">' + QW.i('lock', 'sm') + '</span>') + '</a>' +
        '<a href="#" class="' + (active === 'vault' ? 'on' : '') + '">Vault</a>' +
        (opts.admin ? '<a href="admin.html" class="' + (active === 'admin' ? 'on' : '') + '">Admin</a>' : '') +
      '</nav>' +
      '<div class="search">' + QW.i('search') + '<span class="ph">Search collections, items, wallets</span><span class="kbd">/</span></div>' +
      '<div class="grow"></div>' +
      '<button class="icon-btn" aria-label="Notifications">' + QW.i('bell') + '</button>' +
      '<a class="acct" href="#"><span class="pq-dot" title="PQ vault active"></span><span class="bal num">0.842 ETH</span><span class="av"><img src="' + QW.G + (opts.avatar || '7') + '.png" alt=""></span></a>' +
      '</div>';
    document.body.prepend(h);
  };

  QW.footer = function () {
    const f = document.createElement('footer');
    f.className = 'ftr';
    f.innerHTML = '<div class="wrap"><img src="' + PUB + 'qwaddle-lockup.png" alt="Qwaddle"><span>Pixel penguins, held in a hash-based signature vault. Robinhood Chain testnet.</span><span class="mock-tag">Mockup \u00b7 sample data</span><span class="grow"></span><a href="#">Docs</a><a href="#">Terms</a><a href="#">X</a><a href="#">Status</a></div>';
    document.body.appendChild(f);
  };

  QW.fmt = (n, d) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });

  /* Number ticker: <span data-count="1284" data-dec="0"></span> */
  QW.tick = function (root) {
    (root || document).querySelectorAll('[data-count]').forEach(el => {
      const to = parseFloat(el.dataset.count), dec = parseInt(el.dataset.dec || '0', 10);
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) { el.textContent = QW.fmt(to, dec); return; }
      const t0 = performance.now(), dur = 900;
      const step = (t) => {
        const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
        el.textContent = QW.fmt(to * e, dec);
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  };

  QW.price = (id) => { const v = 0.012 + ((id * 37) % 41) / 1000; return v.toFixed(3); };
  QW.listed = (id) => (id * 7) % 5 !== 0;
})();
