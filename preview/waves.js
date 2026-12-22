/* Página Waves del sitio: boyas, pronóstico, mejor hora, mis playas y fondo marino.
   Los datos están en waves-data/ y los actualiza .github/workflows/waves-data.yml cada hora. */
/* Mini runtime de calc/draw/data */
const dash = (() => {
  const raw = {}, calcs = {}, draws = [], memo = {};
  let ver = 0, queued = false;
  const set = (id, st) => { raw[id] = st; ver++; schedule(); };
  const run = () => { queued = false; draws.forEach(drawOne); };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  function data(id) {
    if (raw[id]) return raw[id];
    const c = calcs[id];
    if (!c) return { status: 'missing', data: null };
    const m = memo[id];
    if (m && m.ver === ver) return m.val;
    const ins = c.inputs.map(data);
    let val;
    if (ins.some((g) => g.status === 'loading')) val = { status: 'loading', data: null };
    else if (ins.some((g) => g.status !== 'ok')) val = { status: 'error', data: null, message: 'missing data' };
    else { try { val = { status: 'ok', data: c.fn(...ins.map((g) => g.data)) }; } catch (e) { val = { status: 'error', data: null, message: String(e && e.message || e) }; } }
    memo[id] = { ver, val };
    return val;
  }
  function drawOne(d) {
    document.querySelectorAll('[data-draw="' + d.name + '"]').forEach((el) => {
      try {
        if (typeof d.impl === 'function') d.impl(el);
        else { if (!el.__mounted) { el.__st = d.impl.mount(el); el.__mounted = true; } const r = d.impl.update && d.impl.update(el, el.__st); if (r !== undefined) el.__st = r; }
      } catch (e) { console.error('draw ' + d.name, e); }
    });
  }
  return {
    calc: (id, def) => { calcs[id] = def; },
    draw: (name, impl) => { draws.push({ name, impl }); },
    data, _set: set, _schedule: schedule, _raw: raw
  };
})();

/* Datos publicados junto a la página */
const FILES = ['olas', 'pronostico', 'pron_boyas', 'fondo', 'hist_boya', 'hist_pron', 'corrientes'];
const LIVE = ['olas', 'pronostico', 'pron_boyas', 'hist_boya', 'hist_pron'];
function loadFile(id, fresh) {
  return fetch('waves-data/' + id + '.json' + (fresh ? '?t=' + Date.now() : ''), { cache: fresh ? 'no-store' : 'default' })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((rows) => dash._set(id, { status: 'ok', data: rows }))
    .catch((e) => { if (!dash._raw[id] || dash._raw[id].status !== 'ok') dash._set(id, { status: 'error', data: null, message: String(e.message || e) }); });
}
FILES.forEach((id) => { dash._raw[id] = { status: 'loading', data: null }; });
FILES.forEach((id) => loadFile(id, false));
setInterval(() => { if (!document.hidden) LIVE.forEach((id) => loadFile(id, true)); }, 10 * 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) LIVE.forEach((id) => loadFile(id, true)); });

/* Mis playas: se guardan en este dispositivo (localStorage) */
const LS = 'olas:';
const store = {
  list(sub) { try { return JSON.parse(localStorage.getItem(LS + sub) || '{}'); } catch (e) { return {}; } },
  put(sub, obj) { localStorage.setItem(LS + sub, JSON.stringify(obj)); },
  push() { ['favs'].forEach((s) => { const o = this.list(s); dash._set(s, { status: 'ok', data: Object.keys(o).map((id) => ({ id, ...o[id] })) }); }); }
};
const claude = {
  use: async (name) => {
    if (name === 'user') return { id: async () => 'local' };
    if (name !== 'db') return null;
    return { doc: (path) => {
      const m = path.match(/olas\/(favs)\/(.+)$/); const sub = m[1], id = m[2];
      return {
        set: async (d) => { const o = store.list(sub); o[id] = d; store.put(sub, o); store.push(); },
        update: async (d) => { const o = store.list(sub); o[id] = { ...(o[id] || {}), ...d }; store.put(sub, o); store.push(); },
        delete: async () => { const o = store.list(sub); delete o[id]; store.put(sub, o); store.push(); }
      };
    } };
  }
};
store.push();
window.addEventListener('storage', () => store.push());




dash.calc('latest', {
  title: 'Latest reading per buoy',
  description: 'The most recent reading from each buoy, with the labels calm, mild, moderate and strong.',
  inputs: ['olas'],
  fn: (olas) => {
    const by = {};
    for (const r of olas) if (!by[r.station]) by[r.station] = r;
    const pts = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
    const comp = (d) => d == null ? null : pts[Math.round(d / 22.5) % 16];
    const sea = (f) => f == null ? null : f < 2 ? 'Calm' : f < 4 ? 'Mild' : f < 6 ? 'Moderate' : 'Strong';
    const wind = (k) => k == null ? null : k < 12 ? 'Light' : k < 18 ? 'Moderate' : 'Strong';
    return Object.values(by).map((r) => ({ ...r, sea: sea(r.wave_ft), wind: wind(r.wind_kt), wave_from: comp(r.wave_dir), wind_from: comp(r.wind_dir) }));
  }
});

dash.calc('fnow', {
  title: 'Forecast at the time of the latest reading',
  description: 'Per beach, the forecast slot (morning, afternoon or night) closest to the latest buoy reading, with wave power (kW per meter of wave front) and tide state.',
  inputs: ['pronostico', 'olas'],
  fn: (pronostico, olas) => {
    const t0 = Math.max(...olas.map((r) => Date.parse(r.time)));
    const by = {};
    for (const r of pronostico) {
      const d = Math.abs(Date.parse(r.time) - t0);
      if (!by[r.slug] || d < by[r.slug].d) by[r.slug] = { d, r };
    }
    const sea = (f) => f < 2 ? 'Calm' : f < 4 ? 'Mild' : f < 6 ? 'Moderate' : 'Strong';
    const force = (k) => k == null ? null : k < 3 ? 'Weak' : k < 10 ? 'Solid' : k < 30 ? 'Strong' : 'Very strong';
    return Object.values(by).map((x) => {
      const r = x.r, ev = [];
      pronostico.forEach((q) => {
        if (q.slug !== r.slug) return;
        if (q.tide_high_t) ev.push({ t: Date.parse(q.tide_high_t), m: q.tide_high_m, k: 'alta' });
        if (q.tide_low_t) ev.push({ t: Date.parse(q.tide_low_t), m: q.tide_low_m, k: 'baja' });
      });
      ev.sort((a, b) => a.t - b.t);
      if (ev.length > 2) {
        const f0 = ev[0], l0 = ev[ev.length - 1], hiM = Math.max(...ev.filter((e) => e.k === 'alta').map((e) => e.m)), loM = Math.min(...ev.filter((e) => e.k === 'baja').map((e) => e.m)), H1 = Math.max(ev[1].t - f0.t, 12 * 3600e3), H2 = Math.max(l0.t - ev[ev.length - 2].t, 3 * 3600e3);
        ev.unshift({ t: f0.t - H1, m: f0.k === 'alta' ? loM : hiM, k: f0.k === 'alta' ? 'baja' : 'alta', syn: true });
        ev.push({ t: l0.t + H2, m: l0.k === 'alta' ? loM : hiM, k: l0.k === 'alta' ? 'baja' : 'alta', syn: true });
      }
      const t = Date.parse(r.time);
      let level = null, phase = null, off = null, range = null, nh = null, nl = null;
      if (ev.length > 2) {
        const hi = Math.max(...ev.filter((e) => e.k === 'alta').map((e) => e.m)), lo = Math.min(...ev.filter((e) => e.k === 'baja').map((e) => e.m));
        range = Math.round((hi - lo) * 100) / 100;
        const mid = (hi + lo) / 2, i = ev.findIndex((e) => e.t > t);
        if (i > 0) {
          const a = ev[i - 1], b = ev[i], lv = (a.m + b.m) / 2 + (a.m - b.m) / 2 * Math.cos(Math.PI * (t - a.t) / (b.t - a.t));
          phase = b.m > a.m ? 'sube' : 'baja'; off = Math.round((lv - mid) * 100) / 100; level = Math.round(lv * 100) / 100;
        }
        nh = ev.find((e) => e.t > t && e.k === 'alta' && !e.syn) || null; nl = ev.find((e) => e.t > t && e.k === 'baja' && !e.syn) || null;
      }
      return { ...r, sea: sea(r.height_ft), force: force(r.power_kw), tide_m: level, tide_phase: phase, tide_offset_m: off, tide_range_m: range,
        next_high_t: nh ? new Date(nh.t).toISOString() : null, next_high_m: nh ? nh.m : null, next_low_t: nl ? new Date(nl.t).toISOString() : null, next_low_m: nl ? nl.m : null };
    });
  }
});

dash.calc('compare', {
  title: 'Buoy vs forecast',
  description: 'Each wave buoy (Rincón and Arecibo) against the NOAA model forecast at the exact position of that buoy, interpolated to the time of its latest reading.',
  inputs: ['latest', 'pron_boyas'],
  fn: (latest, pb) => {
    const pairs = [['41115', 'Domes', 'Rincón'], ['41121', 'Los-Tubos', 'Arecibo']];
    return pairs.map(([st, slug, nm]) => {
      const b = latest.find((r) => r.station === st);
      if (!b || b.wave_ft == null) return null;
      const t = Date.parse(b.time), s = pb.filter((r) => r.station === st).map((r) => ({ ...r, t: Date.parse(r.time) })).sort((x, y) => x.t - y.t);
      const i = s.findIndex((r) => r.t >= t);
      if (i < 1) return null;                       // la lectura de la boya queda fuera del pronóstico guardado
      const a = s[i - 1], c = s[i], k = (t - a.t) / (c.t - a.t);
      const fh = Math.round((a.height_ft + (c.height_ft - a.height_ft) * k) * 10) / 10, fp = Math.round((a.period_s + (c.period_s - a.period_s) * k) * 10) / 10;
      return { buoy_station: st, buoy: b.name, slug, break: 'the forecast at the buoy', town: 'Same spot, same hour', buoy_ft: b.wave_ft, fc_ft: fh, buoy_period: b.period_s, fc_period: fp, diff_ft: Math.round((fh - b.wave_ft) * 10) / 10, diff_period: Math.round((fp - b.period_s) * 10) / 10 };
    }).filter(Boolean);
  }
});

dash.calc('entry', {
  title: 'How the wave reaches each beach',
  description: 'Using NOAA seafloor data, the forecast and the tide, estimates how the wave slows down, grows and breaks (linear theory, straight seabed, no diffraction or reefs). It also works out where it would break at high and low tide.',
  inputs: ['fondo', 'fnow'],
  fn: (fondo, fnow) => {
    const g = 9.81, GB = 0.78, GS = 0.42, XMAX = 6, DX = 0.02;
    const kOf = (w, h) => { let k = w * w / g; for (let i = 0; i < 40; i++) k = w * w / (g * Math.tanh(k * Math.max(h, 0.2))); return k; };
    const DEG = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
    const by = {};
    fondo.forEach((r) => { (by[r.slug] = by[r.slug] || []).push(r); });
    return Object.keys(by).map((slug) => {
      const f = fnow.find((x) => x.slug === slug);
      if (!f) return null;
      const pr = by[slug].slice().sort((a, b) => a.dist_km - b.dist_km);
      if (pr.length < 10) return null;   // solo orientación (arrecifes donde el perfil no es fiable): no se simula
      const depthAt = (x) => {
        if (x <= pr[0].dist_km) return Math.max(0, -pr[0].z_m);
        for (let i = 1; i < pr.length; i++) {
          if (x <= pr[i].dist_km) { const a = pr[i - 1], b = pr[i], t = (x - a.dist_km) / (b.dist_km - a.dist_km); return Math.max(0, -(a.z_m + (b.z_m - a.z_m) * t)); }
        }
        return Math.max(0, -pr[pr.length - 1].z_m);
      };
      const T = f.period_s, w = 2 * Math.PI / T, H0 = f.height_ft / 3.28084;
      const raw = Math.abs(((DEG[f.swell_from] - pr[0].bearing + 540) % 360) - 180);
      const a0 = Math.min(raw, 70) * Math.PI / 180;
      const n = Math.round(XMAX / DX) + 1;
      const sim = (off) => {
        const xs = [], hh = [], LL = [], HH = [], PH = [];
        let c0 = 0, cg0 = 0, broke = false, xb = null, hb = null, Hb = null, ksb = null, krb = null, ph = 0, Hbr = 0;
        for (let i = 0; i < n; i++) {
          const x = XMAX - i * DX, h = Math.max(depthAt(x) + off, 0.3);
          const k = kOf(w, h), c = w / k, nn = 0.5 * (1 + 2 * k * h / Math.sinh(2 * k * h)), cg = nn * c;
          if (i === 0) { c0 = c; cg0 = cg; }
          const sa = Math.min(0.99, (c / c0) * Math.sin(a0)), ca = Math.sqrt(1 - sa * sa);
          const Ks = Math.sqrt(cg0 / cg), Kr = Math.sqrt(Math.cos(a0) / ca);
          let H = H0 * Ks * Kr;
          if (!broke && H >= GB * h) { broke = true; xb = x; hb = h; Hb = H; ksb = Ks; krb = Kr; Hbr = H; }
          if (broke) H = Math.min(Hbr, Math.max(GS * h, 0.03));
          if (i > 0) ph += k * DX * 1000;
          xs.push(+x.toFixed(3)); hh.push(+h.toFixed(2)); LL.push(+(2 * Math.PI / k).toFixed(1)); HH.push(+H.toFixed(3)); PH.push(+ph.toFixed(2));
        }
        return { xs, hh, LL, HH, PH, ok: broke && hb >= 1, xb, hb, Hb, ksb, krb };
      };
      const off0 = f.tide_offset_m || 0, rng = f.tide_range_m || 0;
      const cur = sim(off0), hi = rng ? sim(rng / 2) : null, lo = rng ? sim(-rng / 2) : null;
      const shelf = (D) => { for (let x = 0; x <= XMAX; x += 0.02) if (depthAt(x) >= D) return Math.round(x * 100) / 100; return null; };
      const endDepth = depthAt(0.04) + off0;
      return {
        slug, name: f.name, town: f.town, proxy: f.proxy || null, proxy_km: f.proxy_km || null, proxy_dir: f.proxy_dir || null,
        h0_ft: f.height_ft, period_s: T, swell_from: f.swell_from, angle_deg: Math.round(raw),
        power_kw: f.power_kw, force: f.force,
        blocked: raw > 75, reliable: raw <= 75, depth40_m: Math.round(endDepth),
        tide_phase: f.tide_phase, tide_m: f.tide_m, tide_offset_m: f.tide_offset_m, tide_range_m: f.tide_range_m,
        breaks: cur.ok, break_m: cur.ok ? Math.round(cur.xb * 1000) : null, break_depth_m: cur.ok ? Math.round(cur.hb * 10) / 10 : null,
        hb_ft: cur.ok ? Math.round(cur.Hb * 3.28084 * 10) / 10 : null, ks_break: cur.ok ? Math.round(cur.ksb * 100) / 100 : null, kr_break: cur.ok ? Math.round(cur.krb * 100) / 100 : null,
        break_hi_m: hi && hi.ok ? Math.round(hi.xb * 1000) : null, break_lo_m: lo && lo.ok ? Math.round(lo.xb * 1000) : null,
        shelf20_km: shelf(20), shelf50_km: shelf(50), shelf100_km: shelf(100),
        local_ft: cur.ok ? Math.round(cur.Hb * 3.28084 * 10) / 10 : Math.round(cur.HH[cur.HH.length - 3] * 3.28084 * 10) / 10,
        curve: { h: cur.hh.filter((v, i) => i % 2 === 0), H: cur.HH.filter((v, i) => i % 2 === 0), ph: cur.PH.filter((v, i) => i % 2 === 0), T }
      };
    }).filter(Boolean);
  }
});

dash.calc('best', {
  title: 'Best time by beach and day',
  description: 'For each beach and day, compares the morning and afternoon forecast and picks the best time for surfing (height, period and wind, counting offshore wind) and for swimming (calmest sea and wind). Night is not counted.',
  inputs: ['pronostico', 'fondo', 'olas'],
  fn: (pronostico, fondo, olas) => {
    const DEGS = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
    const t0 = Math.max(...olas.map((r) => Date.parse(r.time)));
    const bearing = {};
    fondo.forEach((r) => { if (bearing[r.slug] == null) bearing[r.slug] = r.bearing; });
    const HP = [[0, 0], [1, 10], [2, 35], [3, 60], [4, 80], [5, 95], [6, 100], [8, 90], [10, 60], [14, 25], [30, 0]];
    const lerp = (x) => { for (let i = 1; i < HP.length; i++) if (x <= HP[i][0]) { const a = HP[i - 1], b = HP[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return 0; };
    const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
    const offs = (r) => { const b = bearing[r.slug]; if (b == null || DEGS[r.wind_from] == null) return 0; const d = Math.abs(((DEGS[r.wind_from] - (b + 180) + 540) % 360) - 180); return Math.cos(d * Math.PI / 180); };
    const expo = (r) => { const b = bearing[r.slug]; if (b == null || DEGS[r.swell_from] == null) return 1; const a = Math.abs(((DEGS[r.swell_from] - b + 540) % 360) - 180); return a <= 60 ? 1 : a >= 90 ? 0.4 : 1 - 0.6 * (a - 60) / 30; };
    const surf = (r) => clamp(lerp(r.height_ft * expo(r)) * (r.period_s < 6 ? 0.75 : r.period_s < 8 ? 0.9 : 1) - (r.wind_kt > 5 ? r.wind_kt * (1 - 0.7 * offs(r)) * 1.2 : 0));
    const swim = (r) => clamp(100 - r.height_ft * 14 - Math.max(0, r.wind_kt - 8) * 2.5);
    const rate = { surf: (sc, r) => r.height_ft < 1.5 ? 'Flat' : sc >= 70 ? 'Excellent' : sc >= 50 ? 'Good' : sc >= 30 ? 'Fair' : 'Poor', swim: (sc) => sc >= 70 ? 'Very calm' : sc >= 50 ? 'Calm' : sc >= 30 ? 'Some swell' : 'Rough' };
    const by = {}, order = {}, info = {};
    pronostico.forEach((r, i) => {
      if (order[r.slug] == null) { order[r.slug] = Object.keys(order).length; info[r.slug] = { name: r.name, town: r.town }; }
      const ms = Date.parse(r.time), loc = new Date(ms - 4 * 3600e3), hr = loc.getUTCHours();
      if ((hr !== 9 && hr !== 15) || ms < t0 - 3600e3) return;
      const date = loc.toISOString().slice(0, 10), k = r.slug + '|' + date;
      (by[k] = by[k] || { slug: r.slug, date, slots: [] }).slots.push({ ...r, part: hr === 9 ? 'morning' : 'afternoon', off: offs(r), ex: expo(r) });
    });
    const out = [];
    Object.values(by).forEach((g) => {
      ['surf', 'swim'].forEach((mode) => {
        const sl = g.slots.map((q) => ({ q, sc: mode === 'surf' ? surf(q) : swim(q) })).sort((a, b) => b.sc - a.sc || (a.q.part === 'morning' ? -1 : 1));
        const best = sl[0], oth = sl[1] || null, q = best.q;
        let reason = 'It is the only time left';
        if (oth) {
          const o = oth.q;
          reason = Math.abs(best.sc - oth.sc) < 8 ? 'Morning and afternoon look alike' : q.wind_kt <= o.wind_kt - 3 ? 'With less wind' : mode === 'surf' && q.off - o.off > 0.4 ? 'With more offshore wind' : q.height_ft >= o.height_ft + 0.5 ? (mode === 'surf' ? 'With bigger waves' : 'With bigger waves, take care') : 'With calmer water';
          if (mode === 'swim' && q.height_ft <= o.height_ft - 0.5 && reason === 'With calmer water') reason = 'With smaller waves';
        }
        if (mode === 'surf' && q.ex < 0.8) reason = 'Faces away from the swell: less surf arrives than forecast';
        out.push({ slug: g.slug, name: info[g.slug].name, town: info[g.slug].town, order: order[g.slug], date: g.date, mode, part: q.part, height_ft: q.height_ft, period_s: q.period_s, wind_kt: Math.round(q.wind_kt * 10) / 10, wind_from: q.wind_from, wind_kind: q.off > 0.5 ? 'offshore' : q.off < -0.5 ? 'onshore' : 'cross-shore', power_kw: q.power_kw, score: best.sc, rating: rate[mode](best.sc, q), reason });
      });
    });
    return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order);
  }
});

dash.calc('hist', {
  title: 'Buoy vs forecast from a day earlier',
  description: 'For each saved reading from the Rincón and Arecibo buoys, the NOAA model forecast at the position of that buoy for that hour, taken from the last forecast published 18 to 48 hours earlier, with the difference in feet.',
  inputs: ['hist_boya', 'hist_pron'],
  fn: (hb, hp) => {
    const out = [];
    [['41115', '41115', 'Rincón'], ['41121', '41121', 'Arecibo']].forEach(([st, slug, nm]) => {
      const iss = {};
      hp.filter((r) => r.slug === slug).forEach((r) => { (iss[r.issued] = iss[r.issued] || []).push({ t: Date.parse(r.time), v: r.height_ft }); });
      const keys = Object.keys(iss).sort();
      hb.filter((r) => r.station === st).forEach((b) => {
        const t = Date.parse(b.time); let pick = null;
        keys.forEach((k) => { const ki = Date.parse(k); if (ki <= t - 18 * 3600e3 && ki >= t - 48 * 3600e3) pick = k; });
        let fc = null;
        if (pick) { const sl = iss[pick].slice().sort((a, c) => a.t - c.t), i = sl.findIndex((q) => q.t >= t); if (i > 0) fc = sl[i - 1].v + (sl[i].v - sl[i - 1].v) * (t - sl[i - 1].t) / (sl[i].t - sl[i - 1].t); else if (i === 0 && sl[0].t === t) fc = sl[0].v; }
        out.push({ pair: nm, slug, time: b.time, buoy_ft: b.wave_ft, fc_ft: fc == null ? null : Math.round(fc * 10) / 10, err_ft: fc == null ? null : Math.round((fc - b.wave_ft) * 10) / 10 });
      });
    });
    return out;
  }
});

dash.calc('histSum', {
  title: 'Forecast accuracy summary',
  description: 'Per buoy: how many readings could be compared, the average absolute error (mae_ft) and whether the forecast tended to run high (+) or low (-) (bias_ft).',
  inputs: ['hist'],
  fn: (h) => [['Rincón', 'Domes'], ['Arecibo', 'Los Tubos']].map(([p, b]) => {
    const r = h.filter((x) => x.pair === p && x.err_ft != null), n = r.length;
    return { pair: p, beach: b, n, mae_ft: n ? Math.round(r.reduce((a, x) => a + Math.abs(x.err_ft), 0) / n * 10) / 10 : null, bias_ft: n ? Math.round(r.reduce((a, x) => a + x.err_ft, 0) / n * 10) / 10 : null };
  })
});

(function () {
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const PARTS = { 9: 'morning', 15: 'afternoon', 21: 'night' };
  const LEVEL = { Calm: 0, Light: 0, Mild: 1, Moderate: 2, Strong: 3 };
  const DEG = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
  const COLORS = ['#09a7c3', '#032833', '#e0a21b'];
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const local = (t) => new Date(Date.parse(t) - 4 * 3600e3);
  const hm = (d) => { const h = d.getUTCHours(); return ((h % 12) || 12) + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };
  const f1 = (n) => d3.format('.1f')(n);
  const proxyTxt = (o) => 'about ' + (o.proxy_km < 1 ? Math.round(o.proxy_km * 1000) + ' m' : o.proxy_km + ' km') + ' to the ' + o.proxy_dir;
  const FLV = { 'Weak': 0, 'Solid': 1, 'Strong': 2, 'Very strong': 3 };
  const forceOf = (k) => (k == null ? null : k < 3 ? 'Weak' : k < 10 ? 'Solid' : k < 30 ? 'Strong' : 'Very strong');
  const hmIso = (ms) => hm(new Date(ms - 4 * 3600e3));
  const slotLabel = (t) => { const d = local(t); return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' · ' + (PARTS[d.getUTCHours()] || hm(d)); };

  const enc = (v) => String(v).replace(/[%&=]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const prefDoc = async (sub) => { const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); if (!db || !user) throw new Error('no access'); return db.doc('data/users/' + (await user.id()) + '/olas/' + sub); };
  const noteSave = (ok) => document.querySelectorAll('[data-save-msg]').forEach((p) => { p.hidden = ok; });
  async function saveDoc(sub, fn) { let ok = true; try { await fn(await prefDoc(sub)); } catch (e) { ok = false; } noteSave(ok); }
  const favSet = () => { const f = dash.data('favs'); return f.status === 'ok' ? new Set(f.data.map((r) => r.id)) : null; };
  function starFor(slug) {
    const set = favSet(), on = !!(set && set.has(slug)), st = document.createElement('span');
    st.className = 'ol-star'; st.setAttribute('role', 'button'); st.tabIndex = 0; st.setAttribute('aria-pressed', String(on)); st.setAttribute('aria-label', on ? 'Remove from my beaches' : 'Pin to my beaches'); st.textContent = on ? '★' : '☆';
    const go = (ev) => { ev.stopPropagation(); ev.preventDefault(); saveDoc('favs/' + slug, (d) => (on ? d.delete() : d.set({ slug, at: new Date().toISOString() }))); };
    st.addEventListener('click', go); st.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') go(ev); });
    return st;
  }

  function mk(tag, text, cls, mark) {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    if (mark) { e.setAttribute('data-source', mark.source || 'latest'); e.setAttribute('data-field', mark.field); e.setAttribute('data-where', mark.where); }
    return e;
  }
  const M = (field, where, source) => ({ field, where, source });
  function arrow(deg) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('viewBox', '-8 -8 16 16'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M0 -6 L4.5 5 L0 2.5 L-4.5 5 Z'); p.setAttribute('fill', 'currentColor'); p.setAttribute('transform', 'rotate(' + (deg + 180) + ')');
    s.appendChild(p);
    return s;
  }
  function bar(frac) { const b = mk('div', null, 'ol-bar'), i = document.createElement('i'); i.style.width = Math.max(3, Math.min(100, frac * 100)) + '%'; b.append(i); return b; }
  function state(el, g, what) {
    el.classList.toggle('dash-skeleton', g.status === 'loading');
    if (g.status === 'loading') return false;
    if (g.status === 'error' || g.status === 'missing') { el.replaceChildren(mk('p', 'Could not load ' + what + '. Reload the page in a moment.', 'ol-err')); return false; }
    if (g.status !== 'ok') { el.replaceChildren(); return false; }
    return true;
  }
  const allOk = (...gs) => gs.every((g) => g.status === 'ok');
  document.querySelectorAll('[data-rail]').forEach((b) => b.addEventListener('click', () => { const rail = document.getElementById('playas'); if (rail) rail.scrollBy({ left: +b.dataset.rail * Math.max(240, rail.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' }); }));

  dash.draw('headline', (el) => {
    const c = dash.data('compare'), n = dash.data('fnow');
    if (!state(el, c, 'the readings') || n.status !== 'ok') return;
    const parts = [];
    const r = c.data.find((x) => x.buoy_station === '41115');
    if (r) parts.push('At Rincón the buoy reads ', mk('b', f1(r.buoy_ft) + ' ft', null, M('buoy_ft', 'buoy_station=41115', 'compare')), ' and the NOAA wave model forecasts ', mk('b', f1(r.fc_ft) + ' ft', null, M('fc_ft', 'buoy_station=41115', 'compare')), ' at the buoy position for the same hour. ');
    const top = n.data.slice().sort((a, b) => b.height_ft - a.height_ft)[0];
    if (top) parts.push('The beach with the biggest sea right now is ', mk('b', top.name, null, M('name', 'slug=' + top.slug, 'fnow')), ', at ', mk('b', f1(top.height_ft) + ' ft', null, M('height_ft', 'slug=' + top.slug, 'fnow')), ' every ', mk('b', top.period_s + ' s', null, M('period_s', 'slug=' + top.slug, 'fnow')), '.');
    el.replaceChildren(...parts);
  });

  dash.draw('asof', (el) => {
    const g = dash.data('latest');
    if (g.status !== 'ok' || !g.data.length) { el.textContent = '—'; return; }
    const d = local(g.data.map((r) => r.time).sort().pop());
    el.replaceChildren('Latest buoy reading: ' + DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ', ' + hm(d) + ' (Puerto Rico time)');
  });

  /* ---------- Escenario: olas animadas con el pronóstico ---------- */
  dash.draw('stage', {
    mount(el) {
      const S = { slug: null, idx: null, rows: [], slots: [], breaks: [], pairs: {}, nowIdx: 0, playing: false, phase: 0, phaseB: 0, last: 0, cur: { ft: 2, per: 7, dir: 1, wind: 0, wx: 0, bft: 0, bper: 7, bA: 0 }, tgt: null, raf: 0, timer: 0 };
      S.chips = mk('div', null, 'ol-chips'); S.chips.setAttribute('role', 'group'); S.chips.setAttribute('aria-label', 'Choose a beach');
      S.read = mk('div', null, 'ol-read'); S.read.setAttribute('aria-live', 'polite');
      S.cv = mk('div', null, 'ol-cv'); S.canvas = document.createElement('canvas');
      S.windEl = mk('div', null, 'ol-wind'); S.canvas.setAttribute('role', 'img'); S.canvas.setAttribute('aria-label', 'Animated waves showing the height, period and direction of the forecast for the chosen beach'); S.cv.append(S.canvas);
      // Leyenda: un dibujo pequeño de cada marca de la animación y qué significa
      const key = mk('div', null, 'ol-key');
      const kItem = (cls, title, text) => { const r = mk('div', null, 'ol-kitem'); const t = mk('p'); t.append(mk('b', title), ' ' + text); r.append(mk('i', null, cls), t); return r; };
      key.append(
        kItem('ln', 'Waves.', 'The waves are drawn from the NOAA wave model forecast for the chosen beach: height, period and direction. The height is the significant height: the average of the highest third of the waves, so single waves can be bigger.'),
        kItem('d', 'Buoy.', 'Dashed line: what the nearest buoy measured. It shows only at the time of the latest reading.'),
        kItem('foam', 'Glow on the crest.', 'Foam on the tops of the tallest waves in each set. It gets brighter as the waves get bigger.'),
        kItem('spray', 'Small white dots.', 'Spray coming off the crest. It drifts the way the swell is heading and flies farther with more wind.'),
        kItem('wind', 'Wind.', 'The compass in the top corner points to where the wind is blowing, with north up, and says if it blows from land (offshore), from the sea (onshore) or along the coast. The faint streaks in the sky move with it: in the drawing, left is west and right is east.'),
        kItem('rule', '2 ft ruler.', 'The gap between its two ticks equals 2 ft (61 cm) of wave height on the front row of waves. The rows behind look smaller because they are farther away.'));
      S.play = mk('button', '▶', 'ol-play'); S.play.type = 'button'; S.play.setAttribute('aria-label', 'Play the forecast for the coming days');
      S.range = document.createElement('input'); S.range.type = 'range'; S.range.min = '0'; S.range.max = '0'; S.range.step = '1'; S.range.value = '0'; S.range.className = 'ol-range'; S.range.id = 'tiempo'; S.range.setAttribute('aria-label', 'Forecast time');
      S.days = mk('div', null, 'ol-days'); S.slot = mk('div', '—', 'ol-slot');
      S.tideEl = mk('div', null, 'ol-tide'); S.tideEl.setAttribute('data-source', 'pronostico'); S.tideEl.setAttribute('data-field', 'tide_high_m');
      const scrub = mk('div', null, 'ol-scrub'); scrub.append(S.range, S.days);
      const ctl = mk('div', null, 'ol-ctl'); ctl.append(S.play, scrub, S.slot);
      S.cv.append(S.windEl);
      el.replaceChildren(S.chips, S.read, S.cv, key, ctl, S.tideEl);

      S.events = () => { const ev = []; S.rows.forEach((q) => { if (q.slug !== S.slug) return; if (q.tide_high_t) ev.push({ t: Date.parse(q.tide_high_t), m: q.tide_high_m, k: 'alta', row: q }); if (q.tide_low_t) ev.push({ t: Date.parse(q.tide_low_t), m: q.tide_low_m, k: 'baja', row: q }); }); return ev.sort((a, b) => a.t - b.t); };
      S.levelAt = (ev, t) => {
        if (ev.length < 3) return null;
        const hi = Math.max(...ev.filter((e) => e.k === 'alta').map((e) => e.m)), lo = Math.min(...ev.filter((e) => e.k === 'baja').map((e) => e.m));
        if (!isFinite(hi) || !isFinite(lo)) return null;
        const opp = (e) => ({ m: e.k === 'alta' ? lo : hi, k: e.k === 'alta' ? 'baja' : 'alta' }), i = ev.findIndex((e) => e.t > t);
        let a, b;
        if (i === 0) { b = ev[0]; a = { t: b.t - Math.max(ev[1].t - b.t, 12 * 3600e3), ...opp(b) }; }
        else if (i < 0) { a = ev[ev.length - 1]; b = { t: a.t + Math.max(a.t - ev[ev.length - 2].t, 3 * 3600e3), ...opp(a) }; }
        else { a = ev[i - 1]; b = ev[i]; }
        return { level: (a.m + b.m) / 2 + (a.m - b.m) / 2 * Math.cos(Math.PI * (t - a.t) / (b.t - a.t)), rising: b.m > a.m }; };
      S.drawTide = () => {
        const ev = S.events(); if (ev.length < 3) { S.tideEl.replaceChildren(); return; }
        const W = Math.max(280, S.cv.clientWidth - 48), H = 70, m = { l: 6, r: 6, t: 10, b: 6 }, t0 = ev[0].t, t1 = ev[ev.length - 1].t, pts = [];
        for (let t = t0 + 1; t < t1; t += 1200e3) { const L = S.levelAt(ev, t); if (L) pts.push({ t, v: L.level }); }
        const ys = d3.scaleLinear([d3.min(ev, (e) => e.m) - 0.06, d3.max(ev, (e) => e.m) + 0.06], [H - m.b, m.t]), xs = d3.scaleLinear([t0, t1], [m.l, W - m.r]);
        const svg = d3.create('svg').attr('viewBox', [0, 0, W, H]).attr('height', H).attr('role', 'img').attr('aria-label', 'Tide curve for the next 7 days at ' + S.slug);
        svg.append('path').attr('d', d3.area().x((d) => xs(d.t)).y0(H - m.b).y1((d) => ys(d.v)).curve(d3.curveBasis)(pts)).attr('fill', '#09a7c3').attr('fill-opacity', 0.22);
        svg.append('path').attr('d', d3.line().x((d) => xs(d.t)).y((d) => ys(d.v)).curve(d3.curveBasis)(pts)).attr('fill', 'none').attr('stroke', '#7fdcee').attr('stroke-width', 2);
        ev.forEach((e) => svg.append('circle').attr('cx', xs(e.t)).attr('cy', ys(e.m)).attr('r', 3).attr('fill', e.k === 'alta' ? '#ffffff' : '#032833').attr('stroke', '#7fdcee').attr('stroke-width', 1.5));
        S.tideX = xs; S.tideRule = svg.append('line').attr('y1', 0).attr('y2', H).attr('stroke', '#ffffff').attr('stroke-opacity', 0.8).attr('stroke-width', 1.5);
        S.tideEl.replaceChildren(mk('div', 'Tide for the next 7 days: white dots are high tide and dark dots are low tide; the white line is the chosen moment', 'ol-tidecap'), svg.node());
        S.moveTide();
      };
      S.moveTide = () => { if (!S.tideRule || !S.tideX) return; const t = Date.parse(S.slots[S.idx]); const x = S.tideX(Math.max(S.tideX.domain()[0], Math.min(S.tideX.domain()[1], t))); S.tideRule.attr('x1', x).attr('x2', x); };

      S.target = () => {
        const t = S.slots[S.idx], r = S.rows.find((x) => x.slug === S.slug && x.time === t);
        if (!r) return null;
        const pr = S.pairs[S.slug];
        return { r, ft: r.height_ft, per: r.period_s, dir: Math.sin(((DEG[r.swell_from] ?? 0) + 180) * Math.PI / 180) >= 0 ? 1 : -1, wind: r.wind_kt, wx: DEG[r.wind_from] == null ? 0 : Math.sin((DEG[r.wind_from] + 180) * Math.PI / 180), bft: pr && S.idx === S.nowIdx ? pr.buoy_ft : 0, bper: pr ? pr.buoy_period : 7, bA: pr && S.idx === S.nowIdx ? 1 : 0, pr };
      };
      S.readout = () => {
        const T = S.target(); if (!T) return;
        const r = T.r, w = 'slug=' + r.slug + '&time=' + r.time;
        const nm = mk('div', null, 'nm'); nm.append(r.name, mk('small', r.town + ' · ' + slotLabel(r.time) + (r.proxy ? ' · forecast for ' + r.proxy : '')));
        const items = [nm];
        const v1 = mk('div', null, 'v'); v1.append(mk('b', f1(r.height_ft), null, M('height_ft', w, 'pronostico')), ' ft at ', mk('b', String(r.period_s), null, M('period_s', w, 'pronostico')), ' s from ', mk('span', r.swell_from, null, M('swell_from', w, 'pronostico')));
        const v2 = mk('div', null, 'v'); v2.append('wind ', mk('b', f1(r.wind_kt), null, M('wind_kt', w, 'pronostico')), ' kt from ', mk('span', r.wind_from, null, M('wind_from', w, 'pronostico')));
        const v1b = mk('div', null, 'v'); v1b.append('power ', mk('b', f1(r.power_kw) + ' kW/m', null, M('power_kw', w, 'pronostico')), ' (' + forceOf(r.power_kw).toLowerCase() + ')');
        const ev = S.events(), tt = Date.parse(r.time), Lv = S.levelAt(ev, tt), nh = ev.find((e) => e.t > tt && e.k === 'alta'), nl = ev.find((e) => e.t > tt && e.k === 'baja');
        const v4 = mk('div', null, 'v'); v4.append('tide ' + (Lv ? (Lv.rising ? 'rising' : 'falling') : '—'));
        [nh, nl].filter(Boolean).sort((a, b) => a.t - b.t).forEach((e) => { const wh = 'slug=' + e.row.slug + '&time=' + e.row.time; v4.append(' · ' + (e.k === 'alta' ? 'high' : 'low') + ' ', mk('b', hmIso(e.t), null, M(e.k === 'alta' ? 'tide_high_t' : 'tide_low_t', wh, 'pronostico')), ' (', mk('span', e.m.toFixed(2) + ' m', null, M(e.k === 'alta' ? 'tide_high_m' : 'tide_low_m', wh, 'pronostico')), ')'); });
        items.push(v1, v1b, v2, v4);
        if (T.pr && S.idx === S.nowIdx) { const v3 = mk('div', null, 'v'); v3.append('buoy at ' + T.pr.buoy + ': ', mk('b', f1(T.pr.buoy_ft), null, M('buoy_ft', 'buoy_station=' + T.pr.buoy_station, 'compare')), ' ft at ', mk('b', f1(T.pr.buoy_period), null, M('buoy_period', 'buoy_station=' + T.pr.buoy_station, 'compare')), ' s'); items.push(v3); }
        S.read.replaceChildren(...items);
        S.windDraw(r);
        S.slot.textContent = slotLabel(r.time) + (S.idx === S.nowIdx ? ' (now)' : '');
        S.range.value = String(S.idx);
        S.moveTide();
        S.chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === S.slug)));
      };
      // brújula: la flecha apunta hacia donde va el viento; la playa mira al mar en la dirección 'bearing' del perfil del fondo
      const TOWARD = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
      S.windDraw = (r) => {
        const from = DEG[r.wind_from];
        if (from == null || r.wind_kt == null) { S.windEl.replaceChildren(); return; }
        const to = (from + 180) % 360, ns = 'http://www.w3.org/2000/svg', sv = document.createElementNS(ns, 'svg');
        sv.setAttribute('viewBox', '-22 -22 44 44'); sv.setAttribute('aria-hidden', 'true');
        sv.innerHTML = '<circle r="20" fill="rgba(3,40,51,.55)" stroke="rgba(255,255,255,.45)"/><text y="-12" text-anchor="middle" font-size="7" font-weight="800" fill="#fff">N</text>' +
          '<g transform="rotate(' + to + ')"><path d="M0 -15 L5 -5 L1.6 -5 L1.6 13 L-1.6 13 L-1.6 -5 L-5 -5 Z" fill="#fff"/></g>';
        const f = dash.data('fondo'), row = f.status === 'ok' ? f.data.find((q) => q.slug === r.slug) : null;
        let rel = '';
        if (row) { const d = Math.abs(((from - row.bearing + 540) % 360) - 180); rel = d <= 60 ? 'onshore, from the sea' : d >= 120 ? 'offshore, from land' : 'cross-shore, along the coast'; }   // mismo umbral que 'best' (cos > 0.5)
        const tx = mk('div', null, 'ol-wind-t');
        tx.append(mk('b', 'Wind ' + f1(r.wind_kt) + ' kt'), mk('span', 'blowing toward the ' + TOWARD[Math.round(to / 22.5) % 16]), ...(rel ? [mk('span', rel)] : []));
        S.windEl.replaceChildren(sv, tx);
      };
      S.setIdx = (i) => { S.idx = Math.max(0, Math.min(S.slots.length - 1, i)); S.readout(); if (reduce) S.frame(performance.now(), true); };
      S.setSlug = (s) => { S.slug = s; S.drawTide(); S.readout(); if (reduce) S.frame(performance.now(), true); };
      S.stop = () => { S.playing = false; clearInterval(S.timer); S.play.textContent = '▶'; S.play.setAttribute('aria-label', 'Play the forecast for the coming days'); };
      S.play.onclick = () => {
        if (S.playing) { S.stop(); return; }
        S.playing = true; S.play.textContent = '❚❚'; S.play.setAttribute('aria-label', 'Pause');
        if (S.idx >= S.slots.length - 1) S.setIdx(0);
        S.timer = setInterval(() => { if (!S.canvas.isConnected) { S.stop(); return; } if (S.idx >= S.slots.length - 1) { S.stop(); return; } S.setIdx(S.idx + 1); }, 1300);
      };
      S.range.oninput = () => { S.stop(); S.setIdx(+S.range.value); };
      window.olSelect = (slug) => { S.stop(); S.setSlug(slug); S.setIdx(S.nowIdx); const h = document.getElementById('titulo'); if (h) h.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); };

      S.frame = (ms, once) => {
        const dt = Math.min(0.1, S.last ? (ms - S.last) / 1000 : 0.016); S.last = ms;
        const T = S.target(); const c = S.cur;
        if (T) {
          const k = once ? 1 : 1 - Math.exp(-dt * 3.2);
          c.ft += (T.ft - c.ft) * k; c.per += (T.per - c.per) * k; c.wind += (T.wind - c.wind) * k; c.bft += (T.bft - c.bft) * k; c.bper += (T.bper - c.bper) * k; c.bA += (T.bA - c.bA) * k; c.dir += (T.dir - c.dir) * k; c.wx += (T.wx - c.wx) * k;
        }
        S.phase += dt * c.dir * 2 * Math.PI / Math.max(3, c.per);
        S.phaseB += dt * c.dir * 2 * Math.PI / Math.max(3, c.bper);
        if (reduce) { S.phase = 0.6; S.phaseB = 0.2; }
        const cv = S.canvas, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
        const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
        const PPF = 20, TAU = 2 * Math.PI;
        S.time = (S.time || 0) + dt;
        const hash = (a, b2) => { const v = Math.sin(a * 127.1 + b2 * 311.7) * 43758.5453; return v - Math.floor(v); };
        /* Olas trocoidales (de Gerstner): crestas afiladas y valles amplios, como el mar de verdad. */
        const NL = 6;
        const surface = (ft, per, ph, i, wnd) => {
          const f = i / (NL - 1), base = H * (0.40 + 0.30 * f), scale = 0.16 + 0.84 * f;
          // la altura va siempre a escala con la regla; si la ola saldría demasiado empinada, se alarga en vez de recortarla
          const amp = Math.min(H * 0.3, ft * PPF / 2) * scale, lam = Math.max(2.2 * per * per * (0.32 + 0.68 * f), TAU * amp / 0.86);
          const k = TAU / lam, a1 = amp, spd = 0.45 + 0.55 * f;
          const k2 = k * 1.9, a2 = Math.min(a1 * 0.24, 0.5 / k2), ch = Math.min(3, wnd * 0.2) * scale;
          const pts = [];
          for (let u = -30; u <= W + 30; u += 3) {
            const warp = 0.55 * Math.sin(u * 0.0045 + i * 2.3), grp = 0.74 + 0.26 * Math.sin(u * k * 0.27 + i * 1.1 - ph * spd * 0.3);
            const t1 = k * u - ph * spd + i * 1.7 + warp, t2 = k2 * u - ph * spd * 1.5 + i * 0.9 + warp * 1.4, g1 = a1 * grp;
            pts.push({ x: u - g1 * Math.sin(t1) - a2 * Math.sin(t2), y: base - g1 * Math.cos(t1) - a2 * Math.cos(t2) - ch * Math.sin(u / 7 - S.phase * 3 + i) - ch * 0.5 * Math.sin(u / 3.1 + S.phase * 4.3), c: Math.cos(t1) * grp });
          }
          return { pts, base, amp: a1, f, k, t1o: i * 1.7, spd };
        };
        const path = (pts) => { x.beginPath(); pts.forEach((p, j) => (j ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); };
        const sky = x.createLinearGradient(0, 0, 0, H * 0.46);
        sky.addColorStop(0, '#031f2b'); sky.addColorStop(0.55, '#0d6178'); sky.addColorStop(1, '#8fd6e4');
        x.fillStyle = sky; x.fillRect(0, 0, W, H);
        const sg = x.createRadialGradient(W * 0.74, H * 0.4, 0, W * 0.74, H * 0.4, H * 0.55);
        sg.addColorStop(0, 'rgba(255,238,200,.65)'); sg.addColorStop(1, 'rgba(255,238,200,0)');
        x.fillStyle = sg; x.fillRect(0, 0, W, H);
        // viento: rayas finas que cruzan el cielo hacia donde sopla (este a la derecha), más y más rápidas con más viento
        S.windOff = (S.windOff || 0) + dt * (14 + c.wind * 6) * c.wx;   // se acumula, como la fase de las olas, para que no brinque al cambiar el viento
        if (c.wind > 0.5) {
          const nW = Math.min(40, Math.round(8 + c.wind * 1.6)), spdW = 14 + c.wind * 6, lenW = 10 + Math.min(30, c.wind * 2.2), along = Math.abs(c.wx);
          x.lineCap = 'round'; x.lineWidth = 1.5;
          for (let q = 0; q < nW; q++) {
            const yy = H * (0.06 + 0.3 * hash(q, 7.3)), span = W + lenW * 2;
            const xx = ((hash(q, 1.9) * span + S.windOff * (0.6 + 0.8 * hash(q, 4.1))) % span + span) % span - lenW;
            const L = lenW * (0.35 + 0.65 * along), a = 0.22 + 0.25 * hash(q, 2.7);
            x.strokeStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
            x.beginPath(); x.moveTo(xx - Math.sign(c.wx || 1) * L / 2, yy); x.lineTo(xx + Math.sign(c.wx || 1) * L / 2, yy); x.stroke();
          }
        }
        let front = null;
        for (let i = 0; i < NL; i++) {
          const L = surface(c.ft, c.per, S.phase, i, c.wind), f = L.f;
          path(L.pts); x.lineTo(W + 30, H); x.lineTo(-30, H); x.closePath();
          const gr = x.createLinearGradient(0, L.base - L.amp * 1.4, 0, Math.min(H, L.base + 40 + 110 * f));
          if (i === NL - 1) { gr.addColorStop(0, '#5fe0f0'); gr.addColorStop(0.2, '#12b0cd'); gr.addColorStop(0.6, '#066b82'); gr.addColorStop(1, '#032833'); }
          else { gr.addColorStop(0, 'rgb(' + Math.round(150 - 110 * f) + ',' + Math.round(205 - 40 * f) + ',' + Math.round(222 - 20 * f) + ')'); gr.addColorStop(1, 'rgb(' + Math.round(10 + 6 * f) + ',' + Math.round(88 + 20 * f) + ',' + Math.round(112 + 10 * f) + ')'); }
          x.fillStyle = gr; x.fill();
          if (f > 0.35) {
            path(L.pts); x.strokeStyle = 'rgba(235,252,255,' + (0.25 + 0.5 * f) + ')'; x.lineWidth = 1 + 1.4 * f; x.lineJoin = 'round'; x.stroke();
            for (let m = 1; m <= 2; m++) { x.save(); x.translate(0, 9 * m * (0.5 + f)); path(L.pts); x.strokeStyle = 'rgba(255,255,255,' + (0.10 / m) + ')'; x.lineWidth = 1; x.stroke(); x.restore(); }
          }
          if (f > 0.55) {
            const big = Math.min(1, c.ft / 4);
            L.pts.forEach((p, j) => { if (p.c > 0.86) { const r = 2.5 + L.amp * 0.11 * (0.5 + big); const fg = x.createRadialGradient(p.x, p.y + r * 0.4, 0, p.x, p.y + r * 0.4, r * 1.5); fg.addColorStop(0, 'rgba(255,255,255,' + (0.34 * big + 0.1) + ')'); fg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = fg; x.fillRect(p.x - r * 1.6, p.y - r, r * 3.2, r * 3); } });
          }
          if (i === NL - 1) front = L;
        }
        if (front && c.ft > 0.8) {
          const k = front.k, amp = front.amp, jmin = Math.floor((-30 * k - S.phase * front.spd + front.t1o) / TAU) - 1, jmax = Math.ceil(((W + 30) * k - S.phase * front.spd + front.t1o) / TAU) + 1;
          for (let j = jmin; j <= jmax; j++) {
            const cx = (TAU * j + S.phase * front.spd - front.t1o) / k;
            for (let q = 0; q < 7; q++) {
              const age = (S.time * 0.8 + q * 0.143 + hash(j, q)) % 1, ox = (hash(q, j) - 0.5) * 22 + c.dir * age * (18 + c.wind * 2);
              const px = cx + ox, py = front.base - amp - age * (14 + amp * 0.7) + age * age * (30 + amp * 0.5);
              if (px < -5 || px > W + 5) continue;
              x.fillStyle = 'rgba(255,255,255,' + ((1 - age) * 0.75 * Math.min(1, c.ft / 3)) + ')';
              x.beginPath(); x.arc(px, py, 0.9 + hash(j, q + 9) * 1.3, 0, TAU); x.fill();
            }
          }
        }
        if (c.bA > 0.03 && c.bft > 0) {
          const B = surface(c.bft, c.bper, S.phaseB, NL - 1, 0);
          x.save(); x.setLineDash([8, 7]); path(B.pts); x.strokeStyle = 'rgba(255,255,255,' + (0.95 * c.bA) + ')'; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke(); x.restore();
        }
        const rx = W - 22, rb = H - 18;
        x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(rx, rb); x.lineTo(rx, rb - 2 * PPF); x.moveTo(rx - 4, rb); x.lineTo(rx + 4, rb); x.moveTo(rx - 4, rb - 2 * PPF); x.lineTo(rx + 4, rb - 2 * PPF); x.stroke();
        x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '600 11px Manrope, sans-serif'; x.textAlign = 'right'; x.fillText('2 ft', rx - 8, rb - PPF + 4);
      };
      const loop = (ms) => { if (!S.canvas.isConnected) return; S.frame(ms, false); S.raf = requestAnimationFrame(loop); };
      if (!reduce) S.raf = requestAnimationFrame(loop);
      return S;
    },
    update(el, S) {
      const p = dash.data('pronostico'), c = dash.data('compare'), n = dash.data('fnow');
      if (!allOk(p, c, n) || !p.data.length) return;
      S.rows = p.data;
      S.slots = [...new Set(p.data.map((r) => r.time))].sort();
      const order = []; p.data.forEach((r) => { if (!order.find((o) => o.slug === r.slug)) order.push({ slug: r.slug, name: r.name, town: r.town }); });
      S.breaks = order;
      S.pairs = Object.fromEntries(c.data.map((r) => [r.slug, r]));
      const nowRow = n.data.find((r) => r.slug === order[0].slug);
      S.nowIdx = Math.max(0, S.slots.indexOf(nowRow ? nowRow.time : S.slots[0]));
      S.range.max = String(S.slots.length - 1);
      if (S.slug == null) S.slug = order[0].slug;
      if (S.idx == null) S.idx = S.nowIdx;
      if (S.chips.children.length !== order.length) {
        S.chips.replaceChildren(...order.map((o) => { const b = mk('button', o.town, 'ol-chip'); b.type = 'button'; b.dataset.slug = o.slug; b.append(mk('small', o.name)); b.onclick = () => { S.stop(); S.setSlug(o.slug); }; return b; }));
        const days = []; for (let i = 0; i < S.slots.length; i += 3) days.push(DAYS[local(S.slots[i]).getUTCDay()]);
        S.days.replaceChildren(...days.map((d) => mk('span', d)));
      }
      S.drawTide(); S.readout();
      if (reduce) S.frame(performance.now(), true);
    },
    unmount(el, S) { if (S) { cancelAnimationFrame(S.raf); clearInterval(S.timer); } }
  });

  /* ---------- Comparación boya contra pronóstico ---------- */
  const NOTES = {
    '41115': 'The forecast is calculated at the exact position of the buoy, so this checks the model against what the buoy really measured. Beaches nearby can differ: Domes faces west and is sheltered from the east and northeast swell that the buoy does measure.',
    '41121': 'Same check at the Arecibo buoy, which is the closest wave buoy to the north coast beaches. Waves at Los Tubos, closer to shore, can be smaller or larger.'
  };
  dash.draw('compare', (el) => {
    const g = dash.data('compare');
    if (!state(el, g, 'the comparison')) return;
    el.replaceChildren(...g.data.map((r) => {
      const card = mk('article', null, 'ol-card'), w = 'buoy_station=' + r.buoy_station;
      const h = mk('h3', r.buoy + ' vs ' + r.break); h.append(mk('small', r.town)); card.append(h);
      const mx = Math.max(r.buoy_ft, r.fc_ft, 2) * 1.15;
      [['Buoy', 'buoy_ft', r.buoy_ft, 'buoy_period', r.buoy_period], ['Forecast', 'fc_ft', r.fc_ft, 'fc_period', r.fc_period]].forEach(([lab, f, v, pf, pv]) => {
        const row = mk('div', null, 'ol-cmprow'); row.append(mk('span', lab), bar(v / mx));
        const val = mk('span'); val.append(mk('b', f1(v), null, M(f, w, 'compare')), ' ft · ', mk('span', f1(pv), null, M(pf, w, 'compare')), ' s'); row.append(val); card.append(row);
      });
      const d = r.diff_ft, ad = Math.abs(d);
      const t = mk('p', null, 'ol-cmpnote');
      t.append(ad < 0.5 ? 'They match: ' : (d > 0 ? 'The forecast is higher: ' : 'The forecast is lower: '), mk('b', (d > 0 ? '+' : '') + f1(d) + ' ft', null, M('diff_ft', w, 'compare')), ' in height and ', mk('b', (r.diff_period > 0 ? '+' : '') + r.diff_period + ' s', null, M('diff_period', w, 'compare')), ' in period.');
      card.append(t, mk('p', NOTES[r.buoy_station] || '', 'ol-cmpfoot'));
      return card;
    }));
  });

  /* ---------- Playas (pronóstico ahora) ---------- */
  dash.draw('beaches', (el) => {
    const n = dash.data('fnow'), p = dash.data('pronostico');
    if (!state(el, n, 'the beaches') || p.status !== 'ok') return;
    dash.data('entry');
    el.replaceChildren(...n.data.map((r) => {
      const w = 'slug=' + r.slug, card = mk('button', null, 'ol-card ol-beach lv' + LEVEL[r.sea]);
      card.type = 'button'; card.setAttribute('aria-label', 'See ' + r.name + ' in the animated waves');
      const h = mk('h3', r.name); h.append(mk('small', r.town)); h.prepend(starFor(r.slug)); card.append(h);
      const hd = mk('div', null, 'ol-mhead'); hd.append(mk('span', 'Waves'), mk('span', r.sea, 'ol-pill', M('sea', w, 'fnow')));
      const big = mk('div', null, 'ol-big'); big.append(mk('span', f1(r.height_ft), null, M('height_ft', w, 'fnow')), mk('small', 'ft'));
      const ln = mk('div', null, 'ol-line'); ln.append(mk('span', 'at ' + r.period_s + ' s', null, M('period_s', w, 'fnow')), arrow(DEG[r.swell_from] ?? 0), mk('span', 'from ' + r.swell_from, null, M('swell_from', w, 'fnow')));
      const wl = mk('div', null, 'ol-line'); wl.append('Wind ', mk('span', f1(r.wind_kt) + ' kt', null, M('wind_kt', w, 'fnow')), ' from ', mk('span', r.wind_from, null, M('wind_from', w, 'fnow')));
      const fl = mk('div', null, 'ol-line'); fl.append('Power ', mk('b', f1(r.power_kw) + ' kW/m', null, M('power_kw', w, 'fnow')), ' ', mk('span', r.force, 'ol-pill lv' + FLV[r.force], M('force', w, 'fnow')));
      const en = dash.data('entry'), er = en.status === 'ok' ? en.data.find((q) => q.slug === r.slug) : null, ll = mk('div', null, 'ol-line');
      if (er) ll.append('At the beach ', mk('b', '≈ ' + f1(er.local_ft) + ' ft', null, M('local_ft', w, 'entry')));
      const tl = mk('div', null, 'ol-line');
      if (r.tide_phase) { tl.append('Tide ', mk('span', r.tide_phase === 'sube' ? 'rising' : 'falling', null, M('tide_phase', w, 'fnow'))); const ne = r.tide_phase === 'sube' ? ['alta', 'next_high_t', 'next_high_m', r.next_high_t, r.next_high_m] : ['baja', 'next_low_t', 'next_low_m', r.next_low_t, r.next_low_m]; if (ne[3]) tl.append(' · ' + (ne[0] === 'alta' ? 'high' : 'low') + ' ', mk('span', hm(local(ne[3])), null, M(ne[1], w, 'fnow')), ' (', mk('span', ne[4].toFixed(2) + ' m', null, M(ne[2], w, 'fnow')), ')'); } else tl.append('No tide data');
      const pts = p.data.filter((q) => q.slug === r.slug).sort((a, b) => a.time < b.time ? -1 : 1);
      const W = 220, H = 44, sx = d3.scaleLinear([0, pts.length - 1], [3, W - 3]), sy = d3.scaleLinear([0, Math.max(d3.max(pts, (q) => q.height_ft), 3)], [H - 4, 4]);
      const svg = d3.create('svg').attr('class', 'ol-spark').attr('viewBox', [0, 0, W, H]).attr('preserveAspectRatio', 'none').attr('role', 'img').attr('aria-label', 'Forecast wave height at ' + r.name + ' over 7 days');
      const area = d3.area().x((q, i) => sx(i)).y0(H).y1((q) => sy(q.height_ft)).curve(d3.curveMonotoneX);
      svg.append('path').attr('d', area(pts)).attr('fill', '#09a7c3').attr('fill-opacity', 0.16);
      svg.append('path').attr('d', d3.line().x((q, i) => sx(i)).y((q) => sy(q.height_ft)).curve(d3.curveMonotoneX)(pts)).attr('fill', 'none').attr('stroke', '#09a7c3').attr('stroke-width', 2).attr('vector-effect', 'non-scaling-stroke');
      card.append(hd, big, ln, wl, fl, ...(er ? [ll] : []), tl, svg.node(), mk('div', r.proxy ? '7 days · forecast for ' + r.proxy + ', ' + proxyTxt(r) : '7-day forecast', 'ol-line'));
      card.onclick = () => { if (window.olSelect) window.olSelect(r.slug); };
      return card;
    }));
  });

  /* ---------- Boyas (tarjetas por costa) ---------- */
  const COASTS = [{ name: 'North', wave: '41121', wind: '41053' }, { name: 'West', wave: '41115', wind: null }, { name: 'South', wave: '42085', wind: '42085' }, { name: 'East', wave: null, wind: '41056' }];
  dash.draw('cards', (el) => {
    const g = dash.data('latest');
    if (!state(el, g, 'the buoys')) return;
    const S = Object.fromEntries(g.data.map((r) => [r.station, r]));
    el.replaceChildren(...COASTS.map((c) => {
      const card = mk('article', null, 'ol-card');
      card.append(mk('h3', c.name));
      const wv = c.wave && S[c.wave] && S[c.wave].wave_ft != null ? S[c.wave] : null, wd = c.wind && S[c.wind] && S[c.wind].wind_kt != null ? S[c.wind] : null;
      if (wv) {
        const w = 'station=' + wv.station, m = mk('div', null, 'ol-metric lv' + LEVEL[wv.sea]);
        const h = mk('div', null, 'ol-mhead'); h.append(mk('span', 'Waves'), mk('span', wv.sea, 'ol-pill', M('sea', w)));
        const big = mk('div', null, 'ol-big'); big.append(mk('span', f1(wv.wave_ft), null, M('wave_ft', w)), mk('small', 'ft'));
        const ln = mk('div', null, 'ol-line'); ln.append(mk('span', 'at ' + f1(wv.period_s) + ' s', null, M('period_s', w)));
        if (wv.wave_dir != null) ln.append(arrow(wv.wave_dir), mk('span', 'from ' + wv.wave_from, null, M('wave_from', w)));
        m.append(h, big, bar(wv.wave_ft / 8), ln);
        if (wv.water_c != null) { const x = mk('div', null, 'ol-line'); x.append('Water ', mk('span', f1(wv.water_c) + ' °C', null, M('water_c', w))); m.append(x); }
        m.append(mk('div', 'Buoy: ' + wv.name, 'ol-line')); card.append(m);
      } else card.append(mk('p', 'No wave buoy with a recent reading on this coast.', 'ol-none'));
      if (wd) {
        const w = 'station=' + wd.station, m = mk('div', null, 'ol-metric lv' + LEVEL[wd.wind]);
        const h = mk('div', null, 'ol-mhead'); h.append(mk('span', 'Wind'), mk('span', wd.wind, 'ol-pill', M('wind', w)));
        const big = mk('div', null, 'ol-big'); big.append(mk('span', f1(wd.wind_kt), null, M('wind_kt', w)), mk('small', 'kt'));
        const ln = mk('div', null, 'ol-line'); if (wd.gust_kt != null) ln.append(mk('span', 'gusts ' + f1(wd.gust_kt) + ' kt', null, M('gust_kt', w)));
        if (wd.wind_dir != null) ln.append(arrow(wd.wind_dir), mk('span', 'from ' + wd.wind_from, null, M('wind_from', w)));
        m.append(h, big, bar(wd.wind_kt / 30), ln, mk('div', 'Buoy: ' + wd.name, 'ol-line')); card.append(m);
      }
      return card;
    }));
  });

  /* ---------- Mejor hora para ir ---------- */
  const RT = { 'Excellent': 'g', 'Good': 'o', 'Fair': 'm', 'Poor': 'b', 'Flat': 'b', 'Very calm': 'g', 'Calm': 'o', 'Some swell': 'm', 'Rough': 'b' };
  dash.draw('best', {
    mount(el) {
      const S = { mode: 'surf', date: null, rows: [] };
      S.ctl = mk('div', null, 'ol-bctl'); S.seg = mk('div', null, 'ol-seg'); S.seg.setAttribute('role', 'group'); S.seg.setAttribute('aria-label', 'What are you going for');
      [['surf', 'To surf'], ['swim', 'To swim']].forEach(([m, t]) => { const b = mk('button', t); b.type = 'button'; b.dataset.mode = m; b.onclick = () => { S.mode = m; S.render(); }; S.seg.append(b); });
      S.days = mk('div', null, 'ol-chips-l'); S.days.setAttribute('role', 'group'); S.days.setAttribute('aria-label', 'Choose a day');
      S.ctl.append(S.seg, S.days);
      S.sum = mk('p', null, 'ol-bsum'); S.sum.setAttribute('aria-live', 'polite'); S.list = mk('ol', null, 'ol-blist');
      el.replaceChildren(S.ctl, S.sum, S.list);
      S.render = () => {
        const dates = [...new Set(S.rows.map((r) => r.date))].sort();
        if (!dates.length) return;
        if (!S.date || !dates.includes(S.date)) S.date = dates[0];
        const lab = (d, i) => i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAYS[new Date(d + 'T12:00:00Z').getUTCDay()] + ' ' + Number(d.slice(8));
        S.days.replaceChildren(...dates.map((d, i) => { const b = mk('button', lab(d, i), 'ol-chip-l'); b.type = 'button'; b.setAttribute('aria-pressed', String(d === S.date)); b.onclick = () => { S.date = d; S.render(); }; return b; }));
        S.seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
        const rows = S.rows.filter((r) => r.date === S.date && r.mode === S.mode).sort((a, b) => b.score - a.score || a.order - b.order);
        if (!rows.length) { S.sum.textContent = 'There is no forecast for this day.'; S.list.replaceChildren(); return; }
        const t = rows[0], wt = (r) => 'slug=' + r.slug + '&date=' + r.date + '&mode=' + r.mode;
        S.sum.replaceChildren(S.mode === 'surf' ? 'To surf ' : 'To swim ', S.date === dates[0] ? 'today' : 'that day', ', the best option is ', mk('b', t.name, null, M('name', wt(t), 'best')), ' in the ', mk('b', t.part, null, M('part', wt(t), 'best')), ' (', mk('span', t.rating.toLowerCase(), null, M('rating', wt(t), 'best')), ').');
        S.list.replaceChildren(...rows.map((r) => {
          const w = wt(r), li = mk('li', null, 'ol-brow');
          const bn = mk('div', null, 'bn'); bn.append(r.name, mk('small', r.town));
          const bc = mk('div', null, 'bc'); bc.append(mk('b', f1(r.height_ft) + ' ft', null, M('height_ft', w, 'best')), ' at ', mk('span', r.period_s + ' s', null, M('period_s', w, 'best')), ' · wind ', mk('span', f1(r.wind_kt) + ' kt', null, M('wind_kt', w, 'best')), ' ', mk('span', r.wind_kind, null, M('wind_kind', w, 'best')), ' (', mk('span', r.wind_from, null, M('wind_from', w, 'best')), ')', mk('small', r.reason, null, M('reason', w, 'best')));
          li.append(bn, mk('span', r.part, 'ol-part', M('part', w, 'best')), mk('span', r.rating, 'ol-rt ' + (RT[r.rating] || 'b'), M('rating', w, 'best')), bc);
          return li;
        }));
      };
      return S;
    },
    update(el, S) {
      const b = dash.data('best');
      if (b.status !== 'ok' || !b.data.length) { if (!S.rows.length) S.sum.textContent = b.status === 'error' ? 'Could not work out the best time: ' + (b.message || 'error') + '.' : 'Loading the forecast…'; return; }
      S.rows = b.data; S.render();
    },
    unmount() {}
  });

  /* ---------- Cómo entra la ola (fondo marino + pronóstico) ---------- */
  const kmTxt = (v) => (v == null ? 'more than 6 km' : v < 1 ? Math.round(v * 1000) + ' m' : f1(v) + ' km');
  dash.draw('entry', {
    mount(el) {
      const S = { slug: null, rows: [], time: 0, last: 0, raf: 0 };
      S.chips = mk('div', null, 'ol-chips-l'); S.chips.setAttribute('role', 'group'); S.chips.setAttribute('aria-label', 'Choose a beach');
      S.read = mk('div', null, 'ol-eread'); S.read.setAttribute('aria-live', 'polite');
      S.cv = mk('div', null, 'ol-ecv'); S.canvas = document.createElement('canvas'); S.canvas.setAttribute('role', 'img'); S.canvas.setAttribute('aria-label', 'Side cut of the seabed in front of the chosen beach, with the animated wave coming in, slowing down, growing and breaking'); S.cv.append(S.canvas);
      S.over = mk('div', null, 'ol-over'); S.over.setAttribute('data-source', 'fondo'); S.over.setAttribute('data-field', 'z_m');
      S.note = mk('p', 'Wave height is exaggerated so it can be seen. The estimate uses linear wave theory and a straight seabed in front of the beach, and leaves out diffraction, reefs and tides: it helps to understand how the wave arrives, not to predict the exact spot where it breaks.', 'ol-cmpfoot');
      el.replaceChildren(S.chips, S.read, S.cv, S.over, S.note);

      S.cur = () => S.rows.find((r) => r.slug === S.slug);
      S.readout = () => {
        const E = S.cur(); if (!E) return;
        const w = 'slug=' + E.slug, items = [];
        const h = mk('div', null, 'nm'); h.append(E.name, mk('small', E.town)); items.push(h);
        const p1 = mk('p', null, 'tx'); p1.append('Waves of ', mk('b', f1(E.h0_ft) + ' ft', null, M('h0_ft', w, 'entry')), ' at ', mk('b', E.period_s + ' s', null, M('period_s', w, 'entry')), ' from the ', mk('b', E.swell_from, null, M('swell_from', w, 'entry')), E.proxy ? ' (forecast for ' + E.proxy + ', ' + proxyTxt(E) + ').' : ' (NOAA wave model forecast).'); items.push(p1);
        const pl = mk('p', null, 'tx'); pl.append('Adjusted to this beach, the wave measures about ', mk('b', f1(E.local_ft) + ' ft', null, M('local_ft', w, 'entry')), E.breaks ? ' right when it breaks' : ' as it reaches the shore', ' (the open-sea forecast says ', mk('span', f1(E.h0_ft) + ' ft', null, M('h0_ft', w, 'entry')), '). The seabed makes it grow or slows it down depending on the spot.'); items.push(pl);
        const p2 = mk('p', null, 'tx');
        if (E.reliable && E.breaks) p2.append('They break at ', mk('b', E.break_m + ' m', null, M('break_m', w, 'entry')), ' from shore, in ', mk('b', f1(E.break_depth_m) + ' m', null, M('break_depth_m', w, 'entry')), ' of water. There they measure ', mk('b', f1(E.hb_ft) + ' ft', null, M('hb_ft', w, 'entry')), '.');
        else if (E.blocked) p2.append('The swell comes from the ' + E.swell_from + ' and this beach faces another way: the wave wraps around the coast (diffraction). The simple calculation cannot say where it breaks; the drawing is only an approximation.');
        else if (E.reliable) p2.append('With this seabed the wave does not break before the shore: 40 m from shore there is still ', mk('b', E.depth40_m + ' m', null, M('depth40_m', w, 'entry')), ' of water. It hits the coast all at once and breaks on the edge of the seabed or the rock.');
        items.push(p2);
        const p3 = mk('p', null, 'tx'); p3.append('The seabed reaches 20 m depth at ', mk('b', kmTxt(E.shelf20_km), null, M('shelf20_km', w, 'entry')), ' from shore, 50 m at ', mk('b', kmTxt(E.shelf50_km), null, M('shelf50_km', w, 'entry')), ', and 100 m at ', mk('b', kmTxt(E.shelf100_km), null, M('shelf100_km', w, 'entry')), '. ');
        const s = E.shelf100_km;
        p3.append(s != null && s < 2.5 ? 'Narrow shelf: the seabed drops off fast and the wave arrives almost without slowing down, so it breaks close to shore and with force.' : s != null && s < 5.5 ? 'Mid-width shelf: the wave starts to feel the bottom before arriving and gets organized.' : 'Wide, shallow shelf: the wave slows down and loses energy long before arriving.');
        items.push(p3);
        const p4 = mk('p', null, 'tx');
        p4.append('Wave power: ', mk('b', f1(E.power_kw) + ' kW/m', null, M('power_kw', w, 'entry')), ' (', mk('span', E.force.toLowerCase(), null, M('force', w, 'entry')), '). ');
        if (E.tide_phase) p4.append('The tide is ', mk('b', E.tide_phase === 'sube' ? 'rising' : 'falling', null, M('tide_phase', w, 'entry')), '. ');
        if (E.break_hi_m != null && E.break_lo_m != null) p4.append('At high tide the wave would break ', mk('b', E.break_hi_m + ' m', null, M('break_hi_m', w, 'entry')), ' from shore and at low tide ', mk('b', E.break_lo_m + ' m', null, M('break_lo_m', w, 'entry')), ': low tide makes it break farther from shore and over less water.');
        else if (E.tide_range_m) p4.append('With this seabed, the rise and fall of the tide does not change where the wave breaks.');
        items.push(p4);
        S.read.replaceChildren(...items);
        S.chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === S.slug)));
        S.overview();
      };
      S.overview = () => {
        const g = dash.data('fondo'); if (g.status !== 'ok') return;
        const E = S.cur(), pts = g.data.filter((r) => r.slug === S.slug && r.dist_km >= 0).sort((a, b) => a.dist_km - b.dist_km); if (!E || pts.length < 3) return;
        const W = Math.max(280, S.over.clientWidth), H = 96, m = { l: 46, r: 70, t: 14, b: 22 };
        const x = d3.scaleLinear([8, 0], [m.l, W - m.r]), y = d3.scaleLinear([0, 320], [m.t, H - m.b]);
        const svg = d3.create('svg').attr('viewBox', [0, 0, W, H]).attr('height', H).attr('role', 'img').attr('aria-label', 'Seabed profile up to 8 km from shore in front of ' + E.name);
        const XWo = Math.min(1.5, Math.max(0.6, E.breaks ? E.break_m / 1000 * 1.7 + 0.15 : 0.7)); svg.append('rect').attr('x', x(XWo)).attr('y', m.t).attr('width', x(0) - x(XWo)).attr('height', H - m.t - m.b).attr('fill', '#09a7c3').attr('fill-opacity', 0.12);
        svg.append('path').attr('d', d3.area().x((d) => x(d.dist_km)).y0(H - m.b).y1((d) => y(Math.min(320, Math.max(0, -d.z_m)))).curve(d3.curveMonotoneX)(pts)).attr('fill', '#cdb98f');
        svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(100)).attr('y2', y(100)).attr('stroke', '#067b92').attr('stroke-dasharray', '3 4');
        svg.append('text').attr('x', m.l - 6).attr('y', y(100) + 4).attr('text-anchor', 'end').attr('font-size', 11).attr('fill', '#55666c').text('100 m');
        svg.append('text').attr('x', x(0.75)).attr('y', H - 6).attr('text-anchor', 'middle').attr('font-size', 11).attr('fill', '#067b92').text('drawing area');
        svg.append('text').attr('x', m.l).attr('y', H - 6).attr('font-size', 11).attr('fill', '#55666c').text('8 km offshore');
        svg.append('text').attr('x', W - m.r + 6).attr('y', H - 6).attr('font-size', 11).attr('fill', '#55666c').text('shore');
        S.over.replaceChildren(mk('div', 'The seabed up to 8 km offshore (depth in meters, source: NOAA)', 'ol-cmpfoot'), svg.node());
      };

      S.frame = (ms, once) => {
        const dt = Math.min(0.1, S.last ? (ms - S.last) / 1000 : 0.016); S.last = ms;
        if (!reduce) S.time += dt;
        const E = S.cur(); if (!E) return;
        const cv = S.canvas, W = cv.clientWidth, Hc = cv.clientHeight; if (!W || !Hc) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Hc * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(Hc * dpr); }
        const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, Hc);
        const C = E.curve, XW = Math.min(1.5, Math.max(0.6, E.breaks ? E.break_m / 1000 * 1.7 + 0.15 : 0.7)), XM = 6, DX = 0.04, Lm = 48, Rm = 74, y0 = 120, sc = 3.2, pw = W - Lm - Rm, t = reduce ? 0.7 : S.time, om = 2 * Math.PI / C.T;
        const at = (arr, xk) => { const f = Math.max(0, Math.min(arr.length - 1, (XM - xk) / DX)), i = Math.floor(f), j = Math.min(arr.length - 1, i + 1); return arr[i] + (arr[j] - arr[i]) * (f - i); };
        const sky = x.createLinearGradient(0, 0, 0, y0 + 20); sky.addColorStop(0, '#dff3f8'); sky.addColorStop(1, '#f4fbfd'); x.fillStyle = sky; x.fillRect(0, 0, W, Hc);
        const xs = []; for (let px = Lm; px <= Lm + pw; px += 2) xs.push(px);
        const bed = (px) => { const xk = (1 - (px - Lm) / pw) * XW; return y0 + Math.min(80, at(C.h, xk)) * sc; };
        const surf = (px) => { const xk = (1 - (px - Lm) / pw) * XW, h = at(C.h, xk), Hm = at(C.H, xk), phs = at(C.ph, xk) - om * t, A = Math.min(60, Hm * 26 * 0.5), s = Math.min(0.45, (Hm / Math.max(h, 0.3)) / 0.78 * 0.45); return Math.min(bed(px), y0 - A * (Math.cos(phs) + s * Math.cos(2 * phs))); };
        // agua
        const wg = x.createLinearGradient(0, y0 - 60, 0, y0 + 80 * sc); wg.addColorStop(0, 'rgba(60,200,225,.95)'); wg.addColorStop(0.35, 'rgba(9,150,180,.92)'); wg.addColorStop(1, 'rgba(3,60,80,.95)');
        x.beginPath(); xs.forEach((px, i) => (i ? x.lineTo(px, surf(px)) : x.moveTo(px, surf(px)))); for (let i = xs.length - 1; i >= 0; i--) x.lineTo(xs[i], bed(xs[i])); x.closePath(); x.fillStyle = wg; x.fill();
        // fondo (arena)
        const bg = x.createLinearGradient(0, y0, 0, Hc); bg.addColorStop(0, '#e1d0a8'); bg.addColorStop(1, '#9a8660');
        x.beginPath(); xs.forEach((px, i) => (i ? x.lineTo(px, bed(px)) : x.moveTo(px, bed(px)))); x.lineTo(Lm + pw, Hc); x.lineTo(Lm, Hc); x.closePath(); x.fillStyle = bg; x.fill();
        x.beginPath(); xs.forEach((px, i) => (i ? x.lineTo(px, bed(px)) : x.moveTo(px, bed(px)))); x.strokeStyle = '#7a6845'; x.lineWidth = 1.5; x.stroke();
        // línea de agua
        x.beginPath(); xs.forEach((px, i) => (i ? x.lineTo(px, surf(px)) : x.moveTo(px, surf(px)))); x.strokeStyle = 'rgba(240,253,255,.95)'; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke();
        // playa
        const sx = Lm + pw, yb = bed(sx);
        x.beginPath(); x.moveTo(sx, yb); x.quadraticCurveTo(sx + 26, yb - 4, W, yb - 30); x.lineTo(W, Hc); x.lineTo(sx, Hc); x.closePath(); x.fillStyle = '#e8d9b4'; x.fill();
        // profundidades
        x.font = '600 11px Manrope, sans-serif'; x.textAlign = 'right'; x.setLineDash([2, 5]); x.lineWidth = 1;
        [10, 20, 40, 60].forEach((d) => { const yy = y0 + d * sc; x.beginPath(); x.moveTo(Lm, yy); x.lineTo(Lm + pw, yy); x.strokeStyle = 'rgba(255,255,255,.45)'; x.stroke(); x.fillStyle = '#55666c'; x.fillText(d + ' m', Lm - 6, yy + 4); });
        x.setLineDash([]);
        // rompiente
        if (E.reliable && E.breaks && E.break_m / 1000 <= XW) {
          const xb = Lm + (1 - E.break_m / 1000 / XW) * pw;
          x.setLineDash([5, 5]); x.strokeStyle = 'rgba(3,40,51,.7)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(xb, y0 - 84); x.lineTo(xb, bed(xb)); x.stroke(); x.setLineDash([]);
          x.fillStyle = '#032833'; x.textAlign = 'center'; x.fillText('breaks here', xb, y0 - 90);
          // espuma
          for (let px = xb; px <= Lm + pw; px += 3) {
            const yy = surf(px), a = 0.5 * (1 - (px - xb) / (Lm + pw - xb + 1) * 0.5);
            x.fillStyle = 'rgba(255,255,255,' + a + ')'; x.beginPath(); x.ellipse(px, yy, 5, 2.5, 0, 0, 2 * Math.PI); x.fill();
            for (let q = 0; q < 2; q++) {
              const hs = Math.abs(Math.sin(px * 12.9898 + q * 78.233) * 43758.5453) % 1, age = (t * 0.9 + hs + q * 0.5) % 1;
              x.fillStyle = 'rgba(255,255,255,' + (0.8 * (1 - age)) + ')'; x.beginPath(); x.arc(px + (hs - 0.5) * 8 + age * 6, yy - age * (12 + hs * 12) + age * age * 14, 1.2 + hs, 0, 2 * Math.PI); x.fill();
            }
          }
        }
        x.fillStyle = '#55666c'; x.textAlign = 'left'; x.fillText('offshore (' + Math.round(XW * 1000) + ' m)', Lm, 16); x.textAlign = 'right'; x.fillText('shore', W - 8, 16);
      };
      const loop = (ms) => { if (!S.canvas.isConnected) return; S.frame(ms, false); S.raf = requestAnimationFrame(loop); };
      if (!reduce) S.raf = requestAnimationFrame(loop);
      return S;
    },
    update(el, S) {
      const e = dash.data('entry');
      if (e.status !== 'ok' || !e.data.length) {
        if (!S.rows.length) S.read.replaceChildren(mk('p', e.status === 'error' ? 'Could not calculate this section: ' + (e.message || 'error') + '.' : e.status === 'ok' ? 'There is no data yet to draw this section.' : 'Loading the seabed…', 'tx'));
        return;
      }
      S.rows = e.data; if (S.slug == null) S.slug = e.data[0].slug;
      if (S.chips.children.length !== e.data.length) S.chips.replaceChildren(...e.data.map((r) => { const b = mk('button', r.name, 'ol-chip-l'); b.type = 'button'; b.dataset.slug = r.slug; b.append(mk('small', r.town)); b.onclick = () => { S.slug = r.slug; S.readout(); if (reduce) S.frame(performance.now(), true); }; return b; }));
      S.readout(); if (reduce) S.frame(performance.now(), true);
    },
    unmount(el, S) { if (S) cancelAnimationFrame(S.raf); }
  });


  /* ---------- Mis playas, historial ---------- */
  dash.draw('favs', (el) => {
    const f = dash.data('favs'), n = dash.data('fnow'), b = dash.data('best'), en = dash.data('entry');
    if (f.status !== 'ok' || n.status !== 'ok') return;
    const set = new Set(f.data.map((r) => r.id)), rows = n.data.filter((r) => set.has(r.slug));
    if (!rows.length) { el.replaceChildren(mk('p', 'You have not pinned any beach yet. Tap the ★ on a beach card to see it here.', 'ol-sub')); return; }
    const d0 = b.status === 'ok' && b.data.length ? b.data.map((r) => r.date).sort()[0] : null;
    el.replaceChildren(...rows.map((r) => {
      const w = 'slug=' + r.slug, c = mk('div', null, 'ol-fav'), h = mk('h3', r.name); h.append(mk('small', r.town)); h.prepend(starFor(r.slug));
      const big = mk('div', null, 'bg'); big.append(mk('span', f1(r.height_ft), null, M('height_ft', w, 'fnow')), mk('small', 'ft at ' + r.period_s + ' s'));
      const wl = mk('div'); wl.append('Wind ', mk('span', f1(r.wind_kt) + ' kt', null, M('wind_kt', w, 'fnow')), ' from ', mk('span', r.wind_from, null, M('wind_from', w, 'fnow')), ' · ', mk('span', r.sea, null, M('sea', w, 'fnow')));
      c.append(h, big, wl);
      const er = en.status === 'ok' ? en.data.find((q) => q.slug === r.slug) : null;
      if (er) { const ll = mk('div'); ll.append('At the beach ≈ ', mk('b', f1(er.local_ft) + ' ft', null, M('local_ft', w, 'entry'))); c.append(ll); }
      const bt = d0 ? b.data.find((q) => q.slug === r.slug && q.date === d0 && q.mode === 'surf') : null;
      if (bt) { const bw = w + '&date=' + bt.date + '&mode=surf', bl = mk('div'); bl.append('Best time to surf: ', mk('b', bt.part, null, M('part', bw, 'best')), ' (', mk('span', bt.rating.toLowerCase(), null, M('rating', bw, 'best')), ')'); c.append(bl); }
      return c;
    }));
  });

  dash.draw('histChart', (el) => {
    const h = dash.data('hist'); if (!state(el, h, 'the history')) return;
    const cut = Math.max(...h.data.map((r) => Date.parse(r.time)), 0) - 7 * 24 * 3600e3;
    const pts = (pair, f) => h.data.filter((r) => r.pair === pair && r[f] != null && Date.parse(r.time) >= cut).map((r) => ({ t: local(r.time), v: r[f] })).sort((a, b) => a.t - b.t);
    lineChart(el, { unit: 'ft', now: null, label: 'Wave height: Rincón and Arecibo buoys against the Domes and Los Tubos forecast from a day earlier, last 7 days', series: [
      { name: 'Rincón, buoy', color: COLORS[0], pts: pts('Rincón', 'buoy_ft') }, { name: 'Domes, forecast from a day earlier', color: COLORS[0], dash: true, pts: pts('Rincón', 'fc_ft') },
      { name: 'Arecibo, buoy', color: COLORS[1], pts: pts('Arecibo', 'buoy_ft') }, { name: 'Los Tubos, forecast from a day earlier', color: COLORS[1], dash: true, pts: pts('Arecibo', 'fc_ft') }] });
  });

  dash.draw('histNote', (el) => {
    const s = dash.data('histSum'); if (s.status !== 'ok') return;
    const ok = s.data.filter((r) => r.n > 0);
    if (!ok.length) { el.replaceChildren('There is not yet a full day of saved forecasts. Once there is, you will see here how far the forecast was from the buoy.'); return; }
    const parts = [];
    ok.forEach((r, i) => {
      const w = 'pair=' + enc(r.pair);
      if (i) parts.push(' ');
      parts.push(r.beach + ' against the buoy at ' + r.pair + ': it was off by ', mk('b', f1(r.mae_ft) + ' ft', null, M('mae_ft', w, 'histSum')), ' on average over ', mk('span', String(r.n), null, M('n', w, 'histSum')), ' readings, and tended to run ', mk('span', r.bias_ft > 0.2 ? 'higher' : r.bias_ft < -0.2 ? 'lower' : 'about right', null, M('bias_ft', w, 'histSum')), '.');
    });
    el.replaceChildren(...parts);
  });

  /* ---------- Gráficas ---------- */
  function lineChart(el, cfg) {
    const series = cfg.series.filter((s) => s.pts.length > 1);
    if (!series.length) { el.replaceChildren(mk('p', 'There are no readings for this chart yet.', 'ol-err')); return; }
    const W = Math.max(280, el.clientWidth), H = 250, m = { l: 42, r: 14, t: 10, b: 28 };
    const all = series.flatMap((s) => s.pts);
    const x = d3.scaleUtc().domain(d3.extent(all, (d) => d.t)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max(all, (d) => d.v) * 1.12]).nice(4).range([H - m.b, m.t]);
    const svg = d3.create('svg').attr('viewBox', [0, 0, W, H]).attr('height', H).attr('role', 'img').attr('aria-label', cfg.label);
    svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y).attr('stroke', 'rgba(3,40,51,.1)');
    svg.append('g').attr('transform', 'translate(' + m.l + ',0)').call(d3.axisLeft(y).ticks(4).tickSize(0).tickPadding(8).tickFormat((d) => d + ' ' + cfg.unit));
    const step = W < 560 ? 48 : 24;
    svg.append('g').attr('transform', 'translate(0,' + (H - m.b) + ')').call(d3.axisBottom(x).ticks(d3.utcHour.every(step)).tickSize(0).tickPadding(10).tickFormat((d) => DAYS[d.getUTCDay()] + ' ' + d.getUTCDate()));
    if (cfg.now) { const nx = x(cfg.now); svg.append('line').attr('x1', nx).attr('x2', nx).attr('y1', m.t).attr('y2', H - m.b).attr('stroke', '#032833').attr('stroke-opacity', .35).attr('stroke-dasharray', '2 4'); svg.append('text').attr('x', nx + 6).attr('y', m.t + 10).attr('font-size', 11).attr('fill', '#55666c').text('now'); }
    const line = d3.line().x((d) => x(d.t)).y((d) => y(d.v)).curve(d3.curveMonotoneX);
    series.forEach((s) => {
      const p = svg.append('path').attr('d', line(s.pts)).attr('fill', 'none').attr('stroke-width', s.dash ? 2.2 : 2.8).attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round').attr('stroke', s.color);
      if (s.dash) p.attr('stroke-dasharray', '6 5');
      if (s.pts.length < 60) s.pts.forEach((d) => svg.append('circle').attr('cx', x(d.t)).attr('cy', y(d.v)).attr('r', 2.6).attr('fill', s.color));
    });
    const rule = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', '#032833').attr('stroke-opacity', .4).style('display', 'none');
    const legend = mk('div', null, 'ol-legend');
    series.forEach((s) => { const it = mk('span'), sw = mk('i', null, s.dash ? 'd' : ''); sw.style.borderTopColor = s.color; it.append(sw, s.name + ' '); if (s.legend) it.append(s.legend); legend.append(it); });
    const tip = mk('div', null, 'ol-tip'); tip.style.display = 'none';
    const node = svg.node();
    node.addEventListener('pointermove', (ev) => {
      const r = node.getBoundingClientRect(), px = (ev.clientX - r.left) * (W / r.width), tt = x.invert(Math.max(m.l, Math.min(W - m.r, px)));
      tip.replaceChildren(); let first = null; const lines = [];
      series.forEach((s) => { const n = s.pts.reduce((a, b) => Math.abs(b.t - tt) < Math.abs(a.t - tt) ? b : a); if (Math.abs(n.t - tt) <= (s.dash ? 9 : 2) * 3600e3) { lines.push(s.name + ': ' + f1(n.v) + ' ' + cfg.unit); if (!first || Math.abs(n.t - tt) < Math.abs(first - tt)) first = n.t; } });
      if (!lines.length) { tip.style.display = 'none'; rule.style('display', 'none'); return; }
      rule.attr('x1', x(first)).attr('x2', x(first)).style('display', null);
      tip.append(mk('b', DAYS[first.getUTCDay()] + ' ' + first.getUTCDate() + ', ' + hm(first))); lines.forEach((l) => { tip.append(l, document.createElement('br')); });
      tip.style.display = '';
      const tw = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(el.clientWidth - tw, (x(first) / W) * r.width - tw / 2)) + 'px'; tip.style.top = (legend.offsetHeight + 14) + 'px';
    });
    node.addEventListener('pointerleave', () => { rule.style('display', 'none'); tip.style.display = 'none'; });
    el.replaceChildren(legend, node, tip);
  }

  dash.draw('timeChart', (el) => {
    const o = dash.data('olas'), p = dash.data('pronostico'), L = dash.data('latest'), N = dash.data('fnow');
    if (!state(el, o, 'the chart') || !allOk(p, L, N)) return;
    const buoy = (id) => o.data.filter((r) => r.station === id && r.wave_ft != null).map((r) => ({ t: local(r.time), v: r.wave_ft })).sort((a, b) => a.t - b.t);
    const fc = (slug) => p.data.filter((r) => r.slug === slug).map((r) => ({ t: local(r.time), v: r.height_ft })).sort((a, b) => a.t - b.t);
    const lg = (st, f) => { const r = L.data.find((q) => q.station === st); return r && r[f] != null ? mk('b', f1(r[f]) + ' ft', null, M(f, 'station=' + st)) : null; };
    const fl = (slug) => { const r = N.data.find((q) => q.slug === slug); return r ? mk('b', f1(r.height_ft) + ' ft', null, M('height_ft', 'slug=' + slug, 'fnow')) : null; };
    const now = local(o.data.map((r) => r.time).sort().pop());
    lineChart(el, { unit: 'ft', now, label: 'Wave height: Rincón and Arecibo buoys over the last 48 hours and the Domes and Los Tubos forecast for 7 days', series: [
      { name: 'Rincón, buoy', color: COLORS[0], pts: buoy('41115'), legend: lg('41115', 'wave_ft') },
      { name: 'Domes, forecast', color: COLORS[0], dash: true, pts: fc('Domes'), legend: fl('Domes') },
      { name: 'Arecibo, buoy', color: COLORS[1], pts: buoy('41121'), legend: lg('41121', 'wave_ft') },
      { name: 'Los Tubos, forecast', color: COLORS[1], dash: true, pts: fc('Los-Tubos'), legend: fl('Los-Tubos') }] });
  });

  dash.draw('windChart', (el) => {
    const o = dash.data('olas'), L = dash.data('latest');
    if (!state(el, o, 'the chart') || L.status !== 'ok') return;
    const mkS = (id, i) => { const rows = o.data.filter((r) => r.station === id && r.wind_kt != null); const lv = L.data.find((q) => q.station === id); return { name: rows[0] ? rows[0].name : id, color: COLORS[i], pts: rows.map((r) => ({ t: local(r.time), v: r.wind_kt })).sort((a, b) => a.t - b.t), legend: lv && lv.wind_kt != null ? mk('b', f1(lv.wind_kt) + ' kt', null, M('wind_kt', 'station=' + id)) : null }; };
    lineChart(el, { unit: 'kt', label: 'Wind at San Juan, Ponce and Vieques, last 48 hours', series: [mkS('41053', 0), mkS('42085', 1), mkS('41056', 2)] });
  });

  /* ---------- Corrientes: mapa del modelo RTOFS de NOAA alrededor de la isla ----------
     Capa fija (color por velocidad, flechas y costa) en un lienzo, estelas que se mueven
     con la corriente en otro encima, y las playas como botones HTML por encima de todo. */
  const KT = 0.0194384;   // cm/s a nudos
  const PX = 70;          // píxeles por segundo por cada nudo en las estelas
  const SPEED = [[0, '#06283a'], [0.15, '#0b4d66'], [0.3, '#0c7f99'], [0.5, '#2fb7c9'], [0.7, '#9ddcc6'], [0.9, '#f0d68a'], [1.2, '#f19a6a']];
  const WORDS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const toward = (u, v) => WORDS[Math.round(((Math.atan2(u, v) * 180 / Math.PI + 360) % 360) / 45) % 8];
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const SPEED_RGB = SPEED.map(([k, c]) => [k, rgbOf(c)]);
  const colorAt = (kt) => {
    if (kt <= SPEED_RGB[0][0]) return SPEED_RGB[0][1];
    for (let i = 1; i < SPEED_RGB.length; i++) {
      const [k1, c1] = SPEED_RGB[i], [k0, c0] = SPEED_RGB[i - 1];
      if (kt <= k1) { const f = (kt - k0) / (k1 - k0); return c0.map((v, j) => Math.round(v + (c1[j] - v) * f)); }
    }
    return SPEED_RGB[SPEED_RGB.length - 1][1];
  };
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  let coastP = null;
  const coast = () => coastP || (coastP = fetch('/assets/waves/pr-costa.json').then((r) => (r.ok ? r.json() : [])).catch(() => []));

  dash.draw('currents', {
    mount(el) {
      const S = { d: null, idx: 0, playing: false, timer: 0, raf: 0, parts: [], view: null, rings: [], beaches: [] };
      S.read = mk('p', null, 'ol-cread'); S.read.setAttribute('aria-live', 'polite');
      S.box = mk('div', null, 'ol-cmap');
      S.base = document.createElement('canvas'); S.flow = document.createElement('canvas'); S.flow.setAttribute('aria-hidden', 'true');
      S.base.setAttribute('role', 'img');
      S.pins = mk('div', null, 'ol-cpins');
      S.tip = mk('div', null, 'ol-ctip'); S.tip.hidden = true;
      S.box.append(S.base, S.flow, S.pins, S.tip);
      S.play = mk('button', '▶', 'ol-play'); S.play.type = 'button'; S.play.setAttribute('aria-label', 'Play the current forecast for the coming days');
      S.range = document.createElement('input'); S.range.type = 'range'; S.range.min = '0'; S.range.step = '1'; S.range.className = 'ol-range'; S.range.setAttribute('aria-label', 'Current forecast time');
      S.days = mk('div', null, 'ol-days'); S.slot = mk('div', '—', 'ol-slot');
      const scrub = mk('div', null, 'ol-scrub'); scrub.append(S.range, S.days);
      const ctl = mk('div', null, 'ol-ctl'); ctl.append(S.play, scrub, S.slot);

      // Leyenda: barra de colores en nudos y qué es cada marca
      const leg = mk('div', null, 'ol-cleg');
      const scale = mk('div', null, 'ol-cscale');
      const barEl = mk('div', null, 'ol-cbar');
      const top = SPEED[SPEED.length - 1][0];
      barEl.style.background = 'linear-gradient(90deg,' + SPEED.map(([k, c]) => c + ' ' + Math.round(k / top * 100) + '%').join(',') + ')';
      const ticks = mk('div', null, 'ol-cticks');
      [0, 0.25, 0.5, 0.75, 1].forEach((k) => { const t = mk('span', k === 1 ? '1+ kt' : String(k)); t.style.left = (k / top * 100) + '%'; ticks.append(t); });
      scale.append(mk('b', 'Current speed at the surface'), barEl, ticks, mk('small', '1 knot (kt) ≈ 1.15 mph ≈ half a meter per second'));
      const item = (cls, text) => { const r = mk('div', null, 'ol-citem'); r.append(mk('i', null, cls), mk('span', text)); return r; };
      const items = mk('div', null, 'ol-citems');
      items.append(
        item('ar', 'Arrows and moving streaks point to where the water is going, not where it comes from. Longer arrow, faster water.'),
        item('pin', 'Beaches. The number is the forecast wave height there. Tap a beach to see its current.'),
        item('warn', 'This is the open-sea current on a grid of about 9 km. It does not show rip currents, the narrow channels right at the beach that pull swimmers out. For rip current warnings, check the National Weather Service in San Juan.'));
      leg.append(scale, items);
      S.when = mk('p', null, 'ol-cwhen');
      el.replaceChildren(S.read, S.box, ctl, leg, S.when);

      const fmt = (iso) => { const d = local(iso); return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' · ' + hm(d).replace(':00', ''); };

      // Campo de corrientes en una celda (u, v en cm/s) con interpolación entre vecinas de mar
      S.cell = (U, V, fy, fx) => {
        const d = S.d, ny = d.lat.length, nx = d.lon.length;
        const y0 = Math.max(0, Math.min(ny - 1, Math.floor(fy))), x0 = Math.max(0, Math.min(nx - 1, Math.floor(fx)));
        const y1 = Math.min(ny - 1, y0 + 1), x1 = Math.min(nx - 1, x0 + 1), ty = Math.max(0, Math.min(1, fy - y0)), tx = Math.max(0, Math.min(1, fx - x0));
        let su = 0, sv = 0, sw = 0;
        [[y0, x0, (1 - ty) * (1 - tx)], [y0, x1, (1 - ty) * tx], [y1, x0, ty * (1 - tx)], [y1, x1, ty * tx]].forEach(([y, x, w]) => {
          const k = y * nx + x; if (U[k] == null || w <= 0) return; su += U[k] * w; sv += V[k] * w; sw += w; });
        return sw > 0.05 ? [su / sw, sv / sw] : null;
      };
      // Índice fraccional dentro de un eje que puede no ser uniforme
      const frac = (arr, val) => {
        const asc = arr[arr.length - 1] > arr[0], n = arr.length;
        if (asc ? val <= arr[0] : val >= arr[0]) return 0;
        if (asc ? val >= arr[n - 1] : val <= arr[n - 1]) return n - 1;
        let lo = 0, hi = n - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (asc ? arr[mid] <= val : arr[mid] >= val) lo = mid; else hi = mid; }
        return lo + (val - arr[lo]) / (arr[hi] - arr[lo]);
      };
      S.at = (lon, lat, i) => S.cell(S.d.u[i], S.d.v[i], frac(S.d.lat, lat), frac(S.d.lon, lon));
      // Celda de mar más cercana a una playa (el punto exacto suele caer en tierra a 9 km)
      S.near = (lon, lat, i) => {
        const d = S.d, nx = d.lon.length, U = d.u[i], V = d.v[i];
        let best = null, bd = 1e9;
        d.lat.forEach((la, y) => d.lon.forEach((lo, x) => {
          const k = y * nx + x; if (U[k] == null) return;
          const dd = (la - lat) ** 2 + ((lo - lon) * Math.cos(lat * Math.PI / 180)) ** 2;
          if (dd < bd) { bd = dd; best = [U[k], V[k]]; }
        }));
        return best && Math.sqrt(bd) < 0.2 ? best : null;
      };

      S.layout = () => {
        const d = S.d; if (!d) return false;
        const W = Math.max(280, Math.round(S.box.clientWidth));
        const lon0 = Math.min(...d.lon), lon1 = Math.max(...d.lon), la0 = Math.min(...d.lat), la1 = Math.max(...d.lat);
        const mN = merc(la1), mS = merc(la0), lonRad = (lon1 - lon0) * Math.PI / 180;
        let H = Math.round(W * (mN - mS) / lonRad), span = lon1 - lon0, c = (lon0 + lon1) / 2;
        // En pantallas estrechas el mapa entero quedaría muy bajito: se acerca a la isla
        // (de Rincón a Vieques y Culebra) y se deja la altura que eso pida
        if (H < 300) { span = 2.4; c = -66.27; H = Math.round(W * (mN - mS) / (span * Math.PI / 180)); }
        const L0 = Math.max(lon0, Math.min(c - span / 2, lon1 - span)), L1 = L0 + span;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        S.view = { W, H, L0, L1, mN, mS, dpr,
          x: (lon) => (lon - L0) / (L1 - L0) * W, y: (lat) => (mN - merc(lat)) / (mN - mS) * H,
          lon: (px) => L0 + px / W * (L1 - L0), lat: (py) => { const m = mN - py / H * (mN - mS); return (2 * Math.atan(Math.exp(m)) - Math.PI / 2) * 180 / Math.PI; } };
        S.box.style.height = H + 'px';
        [S.base, S.flow].forEach((cv) => { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); });
        return true;
      };

      S.render = () => {
        const d = S.d, v = S.view; if (!d || !v) return;
        const i = S.idx, x = S.base.getContext('2d'), { W, H, dpr } = v;
        x.setTransform(dpr, 0, 0, dpr, 0, 0);
        // 1. color por velocidad, a un tercio de resolución y suavizado al escalar
        const sc = 3, w = Math.ceil(W / sc), h = Math.ceil(H / sc), img = new ImageData(w, h);
        const fxs = Array.from({ length: w }, (_, px) => frac(d.lon, v.lon(px * sc))), fys = Array.from({ length: h }, (_, py) => frac(d.lat, v.lat(py * sc)));
        for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
          const c = S.cell(d.u[i], d.v[i], fys[py], fxs[px]), o = (py * w + px) * 4;
          const rgb = colorAt(c ? Math.hypot(c[0], c[1]) * KT : 0);
          img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = 255;
        }
        const off = document.createElement('canvas'); off.width = w; off.height = h; off.getContext('2d').putImageData(img, 0, 0);
        x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(off, 0, 0, w * sc, h * sc);
        // 2. flechas en una retícula regular de pantalla
        const step = W < 600 ? 34 : 40;
        x.strokeStyle = 'rgba(255,255,255,.55)'; x.fillStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 1.2; x.lineCap = 'round';
        for (let py = step / 2; py < H; py += step) for (let px = step / 2; px < W; px += step) {
          const c = S.at(v.lon(px), v.lat(py), i); if (!c) continue;
          const kt = Math.hypot(c[0], c[1]) * KT; if (kt < 0.03) continue;
          const len = 6 + Math.min(1, Math.sqrt(kt / 1.1)) * 14, a = Math.atan2(-c[1], c[0]);
          const ex = px + Math.cos(a) * len / 2, ey = py + Math.sin(a) * len / 2;
          x.beginPath(); x.moveTo(px - Math.cos(a) * len / 2, py - Math.sin(a) * len / 2); x.lineTo(ex, ey); x.stroke();
          x.beginPath(); x.moveTo(ex, ey); x.lineTo(ex - Math.cos(a - 0.45) * 5, ey - Math.sin(a - 0.45) * 5); x.lineTo(ex - Math.cos(a + 0.45) * 5, ey - Math.sin(a + 0.45) * 5); x.closePath(); x.fill();
        }
        // 3. la isla encima
        x.beginPath();
        S.rings.forEach((r) => r.forEach(([lo, la], j) => (j ? x.lineTo(v.x(lo), v.y(la)) : x.moveTo(v.x(lo), v.y(la)))));
        x.fillStyle = '#0d3a44'; x.fill(); x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 1.2; x.stroke();
      };

      // Estelas: partículas que avanzan con la corriente y se desvanecen
      S.spawn = (p) => { const v = S.view; p.x = Math.random() * v.W; p.y = Math.random() * v.H; p.age = 0; p.life = 2 + Math.random() * 3; return p; };
      S.tick = (ms) => {
        if (!S.box.isConnected) return;
        if (!S.onScreen || document.hidden) { S.last = 0; S.raf = requestAnimationFrame(S.tick); return; }
        const v = S.view, d = S.d;
        if (v && d) {
          const dt = Math.min(0.05, ((ms - (S.last || ms)) / 1000) || 0.016); S.last = ms;
          const x = S.flow.getContext('2d'); x.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
          x.globalCompositeOperation = 'destination-out'; x.fillStyle = 'rgba(0,0,0,.09)'; x.fillRect(0, 0, v.W, v.H);
          x.globalCompositeOperation = 'source-over'; x.strokeStyle = 'rgba(255,255,255,.8)'; x.lineWidth = 1.3; x.lineCap = 'round';
          const want = Math.round(v.W * v.H / 1100);
          while (S.parts.length < want) S.parts.push(S.spawn({}));
          S.parts.length = want;
          x.beginPath();
          S.parts.forEach((p) => {
            const c = S.at(v.lon(p.x), v.lat(p.y), S.idx); p.age += dt;
            if (!c || p.age > p.life || p.x < 0 || p.x > v.W || p.y < 0 || p.y > v.H) { S.spawn(p); return; }
            const nx = p.x + c[0] * KT * PX * dt, ny = p.y - c[1] * KT * PX * dt;   // u al este, v al norte
            x.moveTo(p.x, p.y); x.lineTo(nx, ny); p.x = nx; p.y = ny;
          });
          x.stroke();
        }
        S.raf = requestAnimationFrame(S.tick);
      };

      S.pinsDraw = () => {
        const d = S.d, v = S.view; if (!d || !v) return;
        const t = Date.parse(d.times[S.idx]), p = dash.data('pronostico'), rows = p.status === 'ok' ? p.data : [];
        // cada punto ocupa su sitio; las etiquetas buscan hueco a la derecha o a la izquierda
        const vis = d.beaches.filter((b) => { const px = v.x(b.lon), py = v.y(b.lat); return px >= 6 && px <= v.W - 6 && py >= 6 && py <= v.H - 6; });
        const boxes = vis.map((b) => [v.x(b.lon) - 6, v.y(b.lat) - 6, 12, 12]);
        // corriente en el mar más cercano y la ola del pronóstico más cercano a esa hora
        const info = (bb) => {
          const cc = S.near(bb.lon, bb.lat, S.idx);
          let ww = null, wd = 6.5 * 3600e3;
          rows.forEach((r) => { if (r.slug !== bb.slug) return; const dd = Math.abs(Date.parse(r.time) - t); if (dd < wd) { wd = dd; ww = r; } });
          return { name: bb.name, ft: ww ? ww.height_ft : null, cur: cc ? f1(Math.hypot(cc[0], cc[1]) * KT) + ' kt toward the ' + toward(cc[0], cc[1]) : 'no model data this close to shore',
            wave: ww ? f1(ww.height_ft) + ' ft every ' + ww.period_s + ' s (' + fmt(ww.time) + ' forecast)' : null };
        };
        S.pins.replaceChildren();
        vis.forEach((b) => {
          const px = v.x(b.lon), py = v.y(b.lat);
          const btn = mk('button', null, 'ol-cpin'); btn.type = 'button';
          btn.style.left = px + 'px'; btn.style.top = py + 'px';
          const me = info(b), label = me.ft != null ? f1(me.ft) + ' ft' : '';
          const pill = mk('span', label, 'ol-cpill');
          // la etiqueta se pinta solo si no choca con otra; el punto siempre
          const bw = 48, bh = 22, by = py - bh / 2;
          const fits = (bx) => bx >= 2 && bx + bw <= v.W - 2 && !boxes.some((q) => bx < q[0] + q[2] && q[0] < bx + bw && by < q[1] + q[3] && q[1] < by + bh);
          const side = !label ? null : fits(px + 8) ? 'r' : fits(px - 8 - bw) ? 'l' : null;
          if (side) { boxes.push([side === 'r' ? px + 8 : px - 8 - bw, by, bw, bh]); if (side === 'l') pill.classList.add('l'); } else pill.hidden = true;
          btn.append(mk('i'), pill);
          btn.setAttribute('aria-label', me.name + ': current ' + me.cur + (me.wave ? '; waves ' + me.wave : ''));
          // las playas que caen casi en el mismo punto salen juntas, porque un dedo no las separa
          const group = [b, ...vis.filter((o) => o !== b && Math.hypot(v.x(o.lon) - px, v.y(o.lat) - py) < 20)];
          const show = () => {
            S.tip.replaceChildren(...group.map(info).flatMap((q) => [mk('b', q.name), mk('span', 'Current: ' + q.cur), ...(q.wave ? [mk('span', 'Waves: ' + q.wave)] : [])]));
            S.tip.hidden = false;
            const tw = S.tip.offsetWidth, th = S.tip.offsetHeight;
            S.tip.style.left = Math.max(6, Math.min(v.W - tw - 6, px - tw / 2)) + 'px';
            S.tip.style.top = (py - th - 12 < 6 ? py + 14 : py - th - 12) + 'px';
          };
          // con ratón se abre al pasar por encima; con el dedo, al tocar (y se cierra tocando el mar)
          btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(); });
          btn.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') S.tip.hidden = true; });
          btn.addEventListener('focus', show); btn.addEventListener('click', show);
          btn.addEventListener('blur', () => { S.tip.hidden = true; });
          S.pins.append(btn);
        });
      };

      S.readout = () => {
        const d = S.d, i = S.idx;
        let best = null;
        d.beaches.forEach((b) => { const c = S.near(b.lon, b.lat, i); if (!c) return; const kt = Math.hypot(c[0], c[1]) * KT; if (!best || kt > best.kt) best = { b, kt, c }; });
        let sum = 0, n = 0; d.u[i].forEach((u, k) => { if (u == null) return; sum += Math.hypot(u, d.v[i][k]) * KT; n++; });
        S.read.replaceChildren();
        S.read.append(fmt(d.times[i]) + ': around the island the water moves at about ', mk('b', f1(n ? sum / n : 0) + ' kt'), ' on average.');
        if (best) S.read.append(' Strongest near a beach: ', mk('b', best.b.name), ', ', mk('b', f1(best.kt) + ' kt'), ' toward the ' + toward(best.c[0], best.c[1]) + '.');
        S.base.setAttribute('aria-label', 'Map of surface ocean currents around Puerto Rico for ' + fmt(d.times[i]) + '. ' + S.read.textContent);
        S.slot.textContent = fmt(d.times[i]) + (Math.abs(Date.parse(d.times[i]) - Date.now()) <= 3 * 3600e3 ? ' (now)' : Date.parse(d.times[i]) < Date.now() ? ' (past)' : '');
      };

      S.setIdx = (i) => {
        S.idx = Math.max(0, Math.min(S.d.times.length - 1, i)); S.range.value = String(S.idx);
        S.render(); S.pinsDraw(); S.readout(); S.tip.hidden = true;
        if (reduce && S.view) S.flow.getContext('2d').clearRect(0, 0, S.flow.width, S.flow.height);
      };
      S.range.addEventListener('input', () => { S.stop(); S.setIdx(+S.range.value); });
      S.stop = () => { S.playing = false; clearInterval(S.timer); S.play.textContent = '▶'; S.play.setAttribute('aria-label', 'Play the current forecast for the coming days'); };
      S.play.addEventListener('click', () => {
        if (!S.d) return;
        if (S.playing) { S.stop(); return; }
        S.playing = true; S.play.textContent = '❚❚'; S.play.setAttribute('aria-label', 'Pause');
        if (S.idx >= S.d.times.length - 1) S.setIdx(0);
        S.timer = setInterval(() => { if (S.idx >= S.d.times.length - 1) { S.stop(); return; } S.setIdx(S.idx + 1); }, 1100);
      });
      S.box.addEventListener('click', (ev) => { if (!ev.target.closest('.ol-cpin')) S.tip.hidden = true; });
      let rt = 0;
      // en el iPhone la barra del navegador cambia el alto al hacer scroll: solo se redibuja si cambia el ancho
      S.onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (!S.view || Math.max(280, Math.round(S.box.clientWidth)) === S.view.W) return; if (S.layout()) { S.parts.length = 0; S.setIdx(S.idx); } }, 150); };
      window.addEventListener('resize', S.onResize);
      S.onScreen = true;
      if ('IntersectionObserver' in window) new IntersectionObserver((es) => { S.onScreen = es[es.length - 1].isIntersecting; }).observe(S.box);
      coast().then((r) => { S.rings = r; if (S.view) S.render(); });
      return S;
    },
    update(el, S) {
      const g = dash.data('corrientes');
      if (g.status === 'error' || g.status === 'missing') { S.read.textContent = 'Could not load the current forecast. Reload the page in a moment.'; return; }
      if (g.status !== 'ok') return;
      const first = S.d !== g.data;
      if (first) {
        S.d = g.data;
        const d = S.d, now = Date.now();
        S.range.max = String(d.times.length - 1);
        let k = d.times.findIndex((t) => Date.parse(t) >= now - 3 * 3600e3); if (k < 0) k = d.times.length - 1;
        // etiquetas de días debajo de la barra: cada día ocupa lo que ocupan sus horas
        const perDay = [];
        d.times.forEach((t) => { const dd = local(t), last = perDay[perDay.length - 1];
          if (last && last.date === dd.getUTCDate()) last.n++; else perDay.push({ date: dd.getUTCDate(), name: DAYS[dd.getUTCDay()], n: 1 }); });
        S.days.replaceChildren(...perDay.map((q) => { const sp = mk('span', q.n > 1 ? q.name : ''); sp.style.flex = q.n + ' 1 0'; sp.style.minWidth = '0'; return sp; }));
        const age = (now - Date.parse(d.cycle + 'T00:00Z')) / 3600e3;
        S.when.textContent = 'NOAA ocean model (RTOFS) run of ' + d.cycle + ', 6-hour steps for 7 days, refreshed once a day.' + (age > 54 ? ' The newest run has not arrived yet, so these are older numbers.' : '');
        S.when.classList.toggle('warn', age > 54);
        if (S.layout()) S.setIdx(k);
        if (!reduce && !S.raf) S.raf = requestAnimationFrame(S.tick);
      }
      // las alturas de ola salen del pronóstico: se repintan solo si ese archivo cambió
      const pr = dash.data('pronostico');
      if (S.view && pr.status === 'ok' && S.pron !== pr.data) { S.pron = pr.data; if (!first) S.pinsDraw(); }
    }
  });
})();

/* Aviso de frescura: de cuándo es el pronóstico y alerta si está atrasado */
(function () {
  const box = document.getElementById('aviso');
  if (!box) return;
  const DY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const when = (iso) => { const d = new Date(Date.parse(iso) - 4 * 3600e3); const h = d.getUTCHours(); return DY[d.getUTCDay()] + ' ' + d.getUTCDate() + ', ' + ((h + 11) % 12 + 1) + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };
  const ago = (ms) => { const h = Math.round(ms / 3600e3); return h < 1 ? 'less than an hour' : h === 1 ? '1 hour' : h + ' hours'; };
  function show() {
    fetch('waves-data/status.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((s) => {
      const run = Date.parse(s.wave_cycle.replace('Z', ':00Z').replace('::', ':')), upd = Date.parse(s.forecast_fetched);
      const old = Date.now() - upd, runAge = Date.now() - run;
      const stale = old > 9 * 3600e3 || runAge > 20 * 3600e3;
      box.className = 'ol-notice' + (stale ? ' warn' : '');
      box.textContent = stale
        ? 'The forecast on this page is out of date: it is from the NOAA model run of ' + when(s.wave_cycle) + ' and was last refreshed ' + ago(old) + ' ago. Do not rely on it; check the National Weather Service in San Juan.'
        : 'Forecast: NOAA wave model run of ' + when(s.wave_cycle) + ' (Puerto Rico time), refreshed ' + ago(old) + ' ago. Buoy readings are the latest published by NOAA.';
    }).catch(() => { box.className = 'ol-notice warn'; box.textContent = 'Could not check how recent the forecast is. If the numbers look old, check the National Weather Service in San Juan.'; });
  }
  show(); setInterval(show, 10 * 60e3);
})();
