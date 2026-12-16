/* TFTrack project page interactions (no dependencies) */
{
  /* ---- Links: fill these in when they go public ---- */
  const SITE = {
    code: '',  // GitHub repository URL
    video: ''  // optional video embed URL, e.g. https://www.youtube.com/embed/<id>
  };

  const $ = (q, r = document) => r.querySelector(q);
  const $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;

  for (const a of $$('[data-link]')) {
    const url = SITE[a.dataset.link];
    if (url) {
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
    } else {
      a.removeAttribute('href');
      a.classList.add('soon');
      a.setAttribute('aria-disabled', 'true');
      a.title = 'Coming soon';
      const t = $('.soon-t', a);
      if (t) t.hidden = false;
    }
  }
  if (SITE.video) {
    const v = $('[data-video]');
    const f = document.createElement('iframe');
    f.src = SITE.video;
    f.title = 'TFTrack video';
    f.loading = 'lazy';
    f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    f.allowFullscreen = true;
    v.append(f);
    v.hidden = false;
  }

  /* ---- Nav: border on scroll + current section ---- */
  const nav = $('.nav');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  const navLinks = $$('.links a');
  const spyObs = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) for (const l of navLinks) l.classList.toggle('on', l.hash === '#' + e.target.id);
  }, { rootMargin: '-40% 0px -55% 0px' });
  for (const l of navLinks) { const s = $(l.hash); if (s) spyObs.observe(s); }

  /* ---- Count-up numbers in the hero ---- */
  if (!reduce) {
    for (const el of $$('[data-count]')) {
      const end = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), t0 = performance.now() + 300, dur = 1600;
      el.textContent = (0).toFixed(dec);
      const step = (now) => {
        const k = Math.min(1, Math.max(0, (now - t0) / dur));
        el.textContent = (k >= 1 ? end : end * (1 - Math.pow(2, -10 * k))).toFixed(dec);
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  /* ---- Spotlight cards and magnetic buttons ---- */
  for (const c of $$('.spot')) {
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      c.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  }
  if (fine && !reduce) {
    for (const b of $$('.magnet')) {
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px, ${(e.clientY - r.top - r.height / 2) * 0.3}px)`;
      });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    }
  }

  /* ---- Rotating word ---- */
  const rot = $('[data-rotate]');
  if (rot && !reduce) {
    const words = rot.dataset.rotate.split('|');
    let i = 0;
    setInterval(() => {
      i = (i + 1) % words.length;
      rot.classList.remove('in');
      void rot.offsetWidth;
      rot.textContent = words[i];
      rot.classList.add('in');
    }, 2200);
  }

  /* ---- Insight: template masking demo ----
     M²Track on nuScenes Car [mask %, Success, Precision].
     0/20/40/60/80/100 from Table I of the paper; 50 and 90–99.5 read from Fig. 2. */
  const MASK = [
    [0, 57.21, 65.73], [20, 56.89, 66.03], [40, 56.86, 66.01], [50, 56.83, 66.03],
    [60, 56.86, 66.04], [80, 56.74, 66.0], [90, 56.44, 65.85], [95, 55.82, 65.37],
    [98, 54.6, 64.23], [99, 53.63, 63.22], [99.5, 52.63, 62.0], [100, 47.86, 56.58]
  ];
  const slider = $('#mask'), chart = $('#mask-chart');

  const mulberry = (a) => () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /* An oblique LiDAR-style car: side face, rear face, roof and hood rows, ground rings */
  function cloudSVG(svg, seed, shift) {
    const r = mulberry(seed), L = 4.4, W = 1.8, pts = [];
    const P = (x, d, z, j = 1.1) => pts.push([18 + shift + x * 36 + d * 22 + (r() - 0.5) * j, 102 - z * 44 - d * 13 + (r() - 0.5) * j]);
    for (let z = 0.32; z < 1.5; z += 0.11) {
      const k = (z - 0.95) / 0.55, x0 = z < 0.95 ? 0.05 : 0.85 + 0.45 * k, x1 = z < 0.95 ? L - 0.05 : 3.4 - 0.75 * k;
      for (let x = x0; x < x1; x += 0.13) {
        if (z < 0.66 && (Math.hypot(x - 0.95, z - 0.34) < 0.36 || Math.hypot(x - 3.45, z - 0.34) < 0.36)) continue;
        if (z > 1.0 && r() < 0.55) continue;
        P(x, 0, z);
      }
    }
    for (let z = 0.32; z < 0.95; z += 0.11) for (let d = 0.12; d < W; d += 0.15) P(0, d, z);
    for (let d = 0.12; d < W; d += 0.2) {
      for (let x = 1.35; x < 2.6; x += 0.16) P(x, d, 1.5);
      for (let x = 3.45; x < L; x += 0.18) P(x, d, 0.95);
    }
    for (let i = 0; i < 3; i++) for (let x = 4; x < 236; x += 5.5) pts.push([x + (r() - 0.5) * 2, 110 + i * 9 + Math.sin(x / 40 + i) * 2 + (r() - 0.5) * 1.5]);
    const q = (x, d, z) => [18 + shift + x * 36 + d * 22, 102 - z * 44 - d * 13];
    const c = [[-0.1, -0.05, 0.2], [L + 0.1, -0.05, 0.2], [L + 0.1, W + 0.05, 0.2], [-0.1, W + 0.05, 0.2]].flatMap(([x, d, z]) => [q(x, d, z), q(x, d, 1.62)]);
    const E = [[0, 2], [2, 4], [4, 6], [6, 0], [1, 3], [3, 5], [5, 7], [7, 1], [0, 1], [2, 3], [4, 5], [6, 7]];
    svg.innerHTML = E.map(([a, b]) => `<line class="bx" x1="${c[a][0].toFixed(1)}" y1="${c[a][1].toFixed(1)}" x2="${c[b][0].toFixed(1)}" y2="${c[b][1].toFixed(1)}"/>`).join('') +
      pts.map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="1.35"/>`).join('');
    return $$('circle', svg).map((el) => { el._r = r(); return el; });
  }

  if (slider && chart) {
    const tmp = cloudSVG($('#pc-tmp'), 7, 0);
    cloudSVG($('#pc-cur'), 11, 8);
    const out = $('#mask-out'), rs = $('#ro-s'), rp = $('#ro-p'), ds = $('#ro-ds'), dp = $('#ro-dp');
    const sgn = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);

    const drawChart = () => {
      const w = chart.clientWidth, h = chart.clientHeight;
      if (!w || !h) return;
      const d = MASK[+slider.value], m = { l: 40, r: 14, t: 14, b: 46 };
      const X = (v) => m.l + (v / 100) * (w - m.l - m.r), Y = (v) => m.t + ((70 - v) / 25) * (h - m.t - m.b);
      const line = (k) => MASK.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[k]).toFixed(1)).join(' ');
      let s = '';
      for (let v = 45; v <= 70; v += 5) s += `<line class="g" x1="${m.l}" x2="${w - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
      const step = w < 520 ? 25 : 20;
      for (let v = 0; v <= 100; v += step) s += `<text x="${X(v)}" y="${h - m.b + 20}" text-anchor="${v === 100 ? 'end' : v === 0 ? 'start' : 'middle'}">${v}%</text>`;
      s += `<text x="${(m.l + w - m.r) / 2}" y="${h - 6}" text-anchor="middle">Template points masked</text>`;
      s += `<path class="ln p" d="${line(2)}"/><path class="ln s" d="${line(1)}"/>`;
      s += MASK.map((p) => `<circle class="p" cx="${X(p[0])}" cy="${Y(p[2])}" r="2.6"/><circle class="s" cx="${X(p[0])}" cy="${Y(p[1])}" r="2.6"/>`).join('');
      s += `<text class="p" x="${X(1)}" y="${Y(MASK[0][2]) - 12}">Precision</text><text class="s" x="${X(1)}" y="${Y(MASK[0][1]) - 12}">Success</text>`;
      s += `<line class="cur" x1="${X(d[0])}" x2="${X(d[0])}" y1="${m.t}" y2="${h - m.b}"/>`;
      s += `<circle class="hot p" cx="${X(d[0])}" cy="${Y(d[2])}" r="7"/><circle class="hot s" cx="${X(d[0])}" cy="${Y(d[1])}" r="7"/>`;
      chart.setAttribute('viewBox', `0 0 ${w} ${h}`);
      chart.innerHTML = s;
    };

    const update = () => {
      const i = +slider.value, d = MASK[i], b = MASK[0];
      out.textContent = d[0] + '%';
      rs.textContent = d[1].toFixed(1);
      rp.textContent = d[2].toFixed(1);
      ds.textContent = sgn(d[1] - b[1]);
      dp.textContent = sgn(d[2] - b[2]);
      ds.classList.toggle('bad', d[1] - b[1] < -2);
      dp.classList.toggle('bad', d[2] - b[2] < -2);
      slider.style.setProperty('--p', (i / (MASK.length - 1)) * 100 + '%');
      slider.setAttribute('aria-valuetext', `${d[0]}% masked: Success ${d[1].toFixed(1)}, Precision ${d[2].toFixed(1)}`);
      for (const c of tmp) c.classList.toggle('m', c._r < d[0] / 100);
      drawChart();
    };
    slider.addEventListener('input', update);
    const chartObs = new ResizeObserver(drawChart);
    chartObs.observe(chart);
    update();
  }

  /* ---- Results bars ---- */
  const NUS = [ // nuScenes mean (frame-weighted) Success / Precision, Table IV
    { n: 'TFTrack-Voxel', me: 1, s: 59.01, p: 71.41 },
    { n: 'TFTrack-Pillar', me: 1, s: 58.01, p: 71.1 },
    { n: 'TFTrack-Point', me: 1, s: 57.61, p: 69.12 },
    { n: 'MBPTrack', v: "ICCV'23", s: 57.48, p: 69.88 },
    { n: 'TrackAny3D', v: "ICCV'25", s: 54.57, p: 66.25 },
    { n: 'MoCUT', v: "ICLR'24", s: 51.19, p: 64.63 },
    { n: 'M²Track', v: "CVPR'22", s: 49.23, p: 62.73 }
  ];
  const FLOPS = [ // Table V
    { n: 'Template-free', v: 'TFTrack-Voxel', me: 1, f: 34.7 },
    { n: 'Template-based', v: 'same backbone', f: 67.1 }
  ];
  const FPS = [ // Table II (KITTI), RTX 3090 entries
    { n: 'TFTrack-Point', me: 1, f: 121 }, { n: 'TFTrack-Pillar', me: 1, f: 95 },
    { n: 'TFTrack-Voxel', me: 1, f: 92 }, { n: 'MBPTrack', f: 50 }, { n: 'CXTrack', f: 34 }, { n: 'TrackAny3D', f: 28 }
  ];
  const ABL = [ // Table VII, TFTrack-Voxel
    { n: 'Neither', f: 50.2 }, { n: 'BCFE only', f: 50.7 }, { n: 'Re-centering only', f: 55.1 }, { n: 'Both', me: 1, f: 59.0 }
  ];
  const LATE = [ // Table IX, last 25% of each nuScenes Car tracklet
    { n: 'TFTrack', me: 1, f: 54.27 }, { n: 'MBPTrack', f: 51.56 }, { n: 'M²Track', f: 45.38 }
  ];

  const renderBars = (el, rows, key, dec, unit = '') => {
    if (!el) return;
    const max = Math.max(...rows.map((r) => r[key]));
    el.innerHTML = rows.map((r) =>
      `<div class="bar${r.me ? ' me' : ''}"><span class="nm">${r.n}${r.v ? `<small>${r.v}</small>` : ''}</span>` +
      `<span class="tr"><i style="--w:${((r[key] / max) * 100).toFixed(2)}%"></i></span>` +
      `<b>${r[key].toFixed(dec)}${r.star === key ? '*' : ''}${unit}</b></div>`).join('');
  };
  const nusEl = $('#b-nus');
  const showNus = (key) => {
    renderBars(nusEl, [...NUS].sort((a, b) => b[key] - a[key]), key, 2);
    for (const b of $$('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.m === key));
  };
  showNus('s');
  for (const b of $$('.seg button')) b.addEventListener('click', () => showNus(b.dataset.m));
  renderBars($('#b-flops'), FLOPS, 'f', 1, ' G');
  renderBars($('#b-fps'), FPS, 'f', 0);
  renderBars($('#b-abl'), ABL, 'f', 1);
  renderBars($('#b-late'), LATE, 'f', 2);

  if (!reduce) {
    const barObs = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { e.target.classList.remove('arm'); barObs.unobserve(e.target); }
    }, { threshold: 0.25 });
    for (const el of $$('.bars')) {
      if (el.getBoundingClientRect().top > innerHeight) { el.classList.add('arm'); barObs.observe(el); }
    }
  }

  /* ---- Qualitative tabs ---- */
  const NAMES = { car: 'Car', ped: 'Pedestrian', truck: 'Truck', trailer: 'Trailer', bus: 'Bus' };
  const tabs = $$('.tab'), strip = $('#strip');
  const select = (tab) => {
    const k = tab.dataset.k;
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    }
    strip.setAttribute('aria-labelledby', tab.id);
    strip.innerHTML = [1, 2, 3, 4, 5].map((i) =>
      `<figure><img src="assets/img/vis/${k}-${i}.webp" width="580" height="579" alt="${NAMES[k]}, frame ${i} of 5${i === 1 ? ': predicted boxes overlaid on the LiDAR scan' : ''}"></figure>`).join('');
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const n = tabs[(i + d + tabs.length) % tabs.length];
      n.focus();
      select(n);
    });
  });
  const preload = () => { for (const k of Object.keys(NAMES)) for (let i = 1; i <= 5; i++) { const im = new Image(); im.src = `assets/img/vis/${k}-${i}.webp`; } };
  if ('requestIdleCallback' in window) requestIdleCallback(preload); else setTimeout(preload, 1500);

  /* ---- BibTeX copy ---- */
  const copyBtn = $('#copy');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const code = $('#bib');
      try {
        await navigator.clipboard.writeText(code.textContent);
        copyBtn.textContent = 'Copied';
      } catch (e) {
        const rg = document.createRange();
        rg.selectNodeContents(code);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(rg);
        copyBtn.textContent = 'Selected, press Ctrl+C';
      }
      setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
    });
  }

  /* ---- Figure lightbox ---- */
  const lb = $('#lb');
  if (lb && lb.showModal) {
    const img = $('img', lb);
    for (const t of $$('[data-zoom]')) {
      t.addEventListener('click', () => {
        img.src = t.dataset.zoom;
        img.alt = t.closest('figure')?.querySelector('img')?.alt || '';
        lb.showModal();
      });
    }
    lb.addEventListener('click', (e) => { if (e.target === lb || e.target.closest('[data-close]') || e.target.classList.contains('sc')) lb.close(); });
  }
}
