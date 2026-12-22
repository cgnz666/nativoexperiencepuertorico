#!/usr/bin/env python3
"""Actualiza los datos de la página Waves usando SOLO fuentes públicas de NOAA
(dominio público de EE. UU.):

  * Boyas ............ NDBC (ndbc.noaa.gov), lecturas reales cada hora.
  * Olas (pronóstico)  NOAA/NCEP GFS-Wave (WaveWatch III), malla del Atlántico de 0.16
                       grados (unos 18 km) en nomads.ncep.noaa.gov, ciclos de 00, 06, 12
                       y 18 UTC. Se interpola en la coordenada de cada playa y de cada boya.
  * Viento ........... NWS (api.weather.gov), cuadrícula de San Juan.
  * Mareas ........... NOAA CO-OPS (api.tidesandcurrents.noaa.gov), predicciones.

Escribe en ../waves-data. Lo ejecuta .github/workflows/waves-data.yml cada hora.
Si una fuente falla se conservan los datos anteriores de esa parte y status.json
guarda de cuándo es cada cosa, para que la página avise cuando algo esté viejo."""
import urllib.request, json, os, re, sys, math, time, datetime as dt
import numpy as np, pygrib

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(HERE, '..', 'waves-data'); os.makedirs(BASE, exist_ok=True)
UTC = dt.timezone.utc
AST = dt.timezone(dt.timedelta(hours=-4))      # Puerto Rico no cambia de hora
now = dt.datetime.now(UTC)
UA = 'nativoexperiencepuertorico.com waves page (hourly, public NOAA data)'
errors = []

def load(name, default):
    try: return json.load(open(os.path.join(BASE, name)))
    except Exception: return default
def save(name, obj):
    json.dump(obj, open(os.path.join(BASE, name), 'w'), ensure_ascii=False)
def http_bytes(url, timeout=30):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
    return urllib.request.urlopen(req, timeout=timeout).read()
def http(url, timeout=30): return http_bytes(url, timeout).decode()

COMP = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
def comp(deg): return COMP[int((deg % 360) / 22.5 + 0.5) % 16]
def km(la1, lo1, la2, lo2):
    p = math.pi / 180; a = math.sin((la2 - la1) * p / 2) ** 2 + math.cos(la1 * p) * math.cos(la2 * p) * math.sin((lo2 - lo1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(a))

# ---------- 1. boyas (lecturas reales) ----------
st = {'41115': ('Rincón', 'West'), '41121': ('Arecibo', 'North'), '41053': ('San Juan', 'North'), '42085': ('Southeast of Ponce', 'South'), '41056': ('Vieques', 'East')}
def f(x, k=1): return None if x == 'MM' else round(float(x) * k, 1)
olas = []; buoy_ok = {}
for s, (n, c) in st.items():
    try:
        t = http(f'https://www.ndbc.noaa.gov/data/realtime2/{s}.txt', 20).splitlines()
        seen = set(); rows = []
        for l in t[2:]:
            p = l.split(); h = tuple(p[0:4])
            if h in seen: continue
            seen.add(h)
            rows.append(dict(station=s, name=n, coast=c, time=f'{p[0]}-{p[1]}-{p[2]}T{p[3]}:00Z', wave_ft=f(p[8], 3.28084), period_s=f(p[9]), wave_dir=f(p[11]), wind_kt=f(p[6], 1.94384), gust_kt=f(p[7], 1.94384), wind_dir=f(p[5]), water_c=f(p[14])))
            if len(seen) >= 48: break
        olas += rows; buoy_ok[s] = True
    except Exception as e:
        errors.append(f'boya {s}: {e}')
prev_olas = load('olas.json', [])
for s in st:   # si una boya falló, conserva sus filas anteriores
    if not any(r['station'] == s for r in olas): olas += [r for r in prev_olas if r['station'] == s]
if not olas: print(json.dumps({'error': 'sin datos de boyas', 'errors': errors})); sys.exit(2)
save('olas.json', olas)

# ---------- 2. historial de boyas (14 días) ----------
cut = (now - dt.timedelta(days=14)).strftime('%Y-%m-%dT%H:00Z')
hb = {(r['station'], r['time']): r for r in load('hist_boya.json', [])}
for r in olas:
    if r['wave_ft'] is not None: hb[(r['station'], r['time'])] = dict(station=r['station'], name=r['name'], time=r['time'], wave_ft=r['wave_ft'], period_s=r['period_s'])
save('hist_boya.json', sorted([v for v in hb.values() if v['time'] >= cut], key=lambda r: (r['station'], r['time'])))

# ---------- 3. pronóstico: olas (GFS-Wave) + viento (NWS) + mareas (CO-OPS) ----------
# Playa: (slug, nombre, pueblo, costa, lat, lon). Las coordenadas son aproximadas: solo sirven
# para elegir el punto del modelo más cercano, la cuadrícula del viento y la estación de marea.
BREAKS = [
 ('Domes', 'Domes', 'Rincón', 'West', 18.368, -67.271), ('Tres-Palmas', 'Tres Palmas', 'Rincón', 'West', 18.339, -67.256),
 ('Marias', "Maria's", 'Rincón', 'West', 18.336, -67.257), ('Gas-Chambers', 'Gas Chambers', 'Aguadilla', 'West', 18.485, -67.169),
 ('Crash-Boat', 'Crash Boat', 'Aguadilla', 'West', 18.456, -67.165), ('Wilderness', 'Wilderness', 'Aguadilla', 'Northwest', 18.489, -67.163),
 ('Middles', 'Middles', 'Isabela', 'Northwest', 18.512, -67.048), ('Jobos', 'Jobos', 'Isabela', 'Northwest', 18.511, -67.052),
 ('Guajataca', 'Guajataca', 'Quebradillas', 'Northwest', 18.489, -66.959), ('Puerto-Hermina', 'Puerto Hermina', 'Quebradillas', 'Northwest', 18.483, -66.903),
 ('Los-Tubos', 'Los Tubos', 'Manatí', 'North', 18.480, -66.509), ('Kikitas', 'Kikitas', 'Dorado', 'North', 18.480, -66.260), ('Pine-Grove', 'Pine Grove', 'Carolina', 'North', 18.454, -65.964),
 ('La-Perla', 'La Perla', 'San Juan', 'North', 18.469, -66.113), ('El-Escambron', 'El Escambrón', 'San Juan', 'North', 18.468, -66.084),
 ('Aviones', 'Aviones', 'Loíza', 'North', 18.451, -65.958), ('Tocones', 'Tocones', 'Loíza', 'North', 18.452, -65.956), ('Luquillo-La-Selva', 'Luquillo La Selva', 'Luquillo', 'Northeast', 18.387, -65.713),
 ('Luquillo-La-Pared', 'Luquillo La Pared', 'Luquillo', 'Northeast', 18.385, -65.726), ('Palmas-Del-Mar', 'Palmas del Mar', 'Humacao', 'East', 18.084, -65.828),
 ('Playa-El-Cocal', 'Playa El Cocal', 'Yabucoa', 'Southeast', 18.047, -65.818), ('Pozuelo', 'Pozuelo', 'Guayama', 'South', 17.957, -66.150),
 ('Inches', 'Inches', 'Patillas', 'South', 17.966, -66.010), ('Playa-Ballena', 'Playa Ballena', 'Guánica', 'South', 17.950, -66.860)]
# boyas con su posición exacta: el pronóstico también se calcula ahí para compararlo con lo que miden
BUOYS = {'41115': (18.38, -67.28), '41121': (18.491, -66.701)}
# estaciones de marea de CO-OPS con predicciones
TSTATIONS = {'9759394': (18.219, -67.162), '9759412': (18.457, -67.165), '9757809': (18.481, -66.702), '9756567': (18.485, -66.384),
             '9755371': (18.459, -66.116), '9753766': (18.382, -65.737), '9754057': (18.078, -65.796), '9754228': (18.055, -65.833),
             '9755679': (17.928, -66.158), '9758627': (17.958, -66.907), '9759110': (17.970, -67.046)}
SLOTS = (9, 15, 21)   # mañana, tarde y noche, hora de Puerto Rico
# Playas sin punto propio: se usa la de al lado (se avisa en la página)
PROXIES = [('Middles', 'Secret-Spot', 'Secret Spot', 0.5, 'east'), ('Los-Tubos', 'Machuca', 'Playa Machuca', 5, 'east')]

GRID_BOX = 'subregion=&toplat=19.2&leftlon=-68&rightlon=-65&bottomlat=17.6'
def grid_url(c, fh):
    return (f'https://nomads.ncep.noaa.gov/cgi-bin/filter_gfswave.pl?dir=%2Fgfs.{c:%Y%m%d}%2F{c:%H}%2Fwave%2Fgridded'
            f'&file=gfswave.t{c:%H}z.atlocn.0p16.f{fh:03d}.grib2&all_var=on&all_lev=on&{GRID_BOX}')

def latest_cycle():
    """Ciclo GFS-Wave más reciente que ya tiene publicado el último archivo que usamos (hora 168)."""
    base = now.replace(minute=0, second=0, microsecond=0) - dt.timedelta(hours=3)
    base = base.replace(hour=base.hour // 6 * 6)
    last = None
    for back in range(0, 4):
        c = base - dt.timedelta(hours=6 * back)
        try:
            req = urllib.request.Request(f'https://nomads.ncep.noaa.gov/pub/data/nccf/com/gfs/prod/gfs.{c:%Y%m%d}/{c:%H}/wave/gridded/gfswave.t{c:%H}z.atlocn.0p16.f168.grib2.idx', headers={'User-Agent': UA}, method='HEAD')
            urllib.request.urlopen(req, timeout=30); return c
        except Exception as e:
            last = e
    raise RuntimeError(f'ningún ciclo GFS-Wave completo: {last}')

class Grid:
    """Un archivo de la malla (una hora del pronóstico) ya leído."""
    def __init__(self, path):
        F = {}
        for m in pygrib.open(path):
            d, la, lo = m.data()
            F[(m.shortName, m.level)] = d
        self.lat = la[:, 0]; self.lon = np.where(lo[0, :] > 180, lo[0, :] - 360, lo[0, :]); self.F = F
        self.water = ~np.ma.getmaskarray(F[('swh', 1)])
    def _weights(self, la, lo):
        """Pesos bilineales de las celdas de agua que rodean el punto (si no hay, las más cercanas)."""
        w = []
        for j in range(len(self.lat)):
            for i in range(len(self.lon)):
                if not self.water[j, i]: continue
                dy = abs(self.lat[j] - la); dx = abs(self.lon[i] - lo)
                if dy < 0.1601 and dx < 0.1601: w.append(((j, i), (1 - dy / 0.16) * (1 - dx / 0.16)))
        if not w or sum(x for _, x in w) < 1e-6:
            c = sorted(((km(la, lo, self.lat[j], self.lon[i]), j, i) for j in range(len(self.lat)) for i in range(len(self.lon)) if self.water[j, i]))[:3]
            if not c or c[0][0] > 60: raise ValueError(f'sin celdas de agua cerca de {la},{lo}')
            w = [((j, i), 1 / (d + 1)) for d, j, i in c]
        t = sum(x for _, x in w); return [(c, x / t) for c, x in w]
    def at(self, la, lo):
        """(altura_m, período_pico_s, dirección_de_donde_viene) en esa coordenada."""
        W = self._weights(la, lo)
        val = lambda k, c: float(self.F[k][c]) if not np.ma.is_masked(self.F[k][c]) else 0.0
        hs = sum(val(('swh', 1), c) * x for c, x in W)
        parts = []   # oleaje de viento y hasta tres mares de fondo: se elige el que más energía lleva
        for hk, tk, dk in [(('shww', 1), ('mpww', 1), ('wvdir', 1))] + [(('shts', n), ('mpts', n), ('swdir', n)) for n in (1, 2, 3)]:
            h = sum(val(hk, c) * x for c, x in W)
            if h < 0.05: continue
            tm = sum(val(tk, c) * val(hk, c) * x for c, x in W) / max(sum(val(hk, c) * x for c, x in W), 1e-9)
            sx = sum(math.sin(math.radians(val(dk, c))) * val(hk, c) * x for c, x in W); cx = sum(math.cos(math.radians(val(dk, c))) * val(hk, c) * x for c, x in W)
            parts.append((h * h * tm, tm, math.degrees(math.atan2(sx, cx)) % 360))
        if not parts: raise ValueError(f'sin oleaje en {la},{lo}')
        e, tm, di = max(parts)
        return hs, tm * 1.15, di          # período medio -> período pico (relación típica 1.15)

def fetch_grid(c, fh):
    last = None
    for k in range(3):
        try:
            path = f'/tmp/gfswave_{c:%Y%m%d%H}_{fh:03d}.grib2'
            open(path, 'wb').write(http_bytes(grid_url(c, fh), 60))
            g = Grid(path); os.remove(path); return g
        except Exception as e:
            last = e; time.sleep(3)
    raise RuntimeError(f'hora {fh}: {last}')

def dur_h(s):
    m = re.match(r'P(?:(\d+)D)?(?:T(?:(\d+)H)?)?', s); return int(m.group(1) or 0) * 24 + int(m.group(2) or 0)
def series_(prop):
    out = []
    for v in prop['values']:
        a, d = v['validTime'].split('/'); a = dt.datetime.fromisoformat(a)
        out.append((a, a + dt.timedelta(hours=dur_h(d)), v['value']))
    return out
def at(ser, t):
    for a, b, v in ser:
        if a <= t < b: return v
    return None

def tide_events(sid, d0, d1):
    u = f'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&station={sid}&datum=MLLW&time_zone=lst_ldt&units=metric&format=json&interval=hilo&begin_date={d0:%Y%m%d}&end_date={d1:%Y%m%d}'
    j = json.loads(http(u, 30))
    ev = []
    for p in j['predictions']:
        t = dt.datetime.strptime(p['t'], '%Y-%m-%d %H:%M').replace(tzinfo=AST)
        ev.append((t, round(float(p['v']), 2), p['type']))
    if not ev: raise ValueError(f'estación {sid} sin predicciones')
    return ev

cycle_prev = load('status.json', {}).get('wave_cycle')
pron_prev = load('pronostico.json', None)
cycle = None
try:
    cycle = latest_cycle()
    cyc_str = cycle.strftime('%Y-%m-%dT%H:00Z')
except Exception as e:
    errors.append(f'olas: {e}')

# Las olas pesan ~30 archivos pequeños: se vuelve a armar todo (olas, viento y mareas juntos, para que cuadren)
# solo con un ciclo nuevo del modelo, cada 6 h. Si el ciclo es el mismo se espera hasta que lo guardado tenga 5.5 h.
# si a lo guardado le falta alguna playa de BREAKS (porque se añadió), se rehace aunque el ciclo sea el mismo
missing = pron_prev is not None and bool({b[0] for b in BREAKS} - {r['slug'] for r in pron_prev})
if cycle is not None and cyc_str == cycle_prev and pron_prev is not None and not missing:
    age = (now - dt.datetime.strptime(load('status.json', {}).get('forecast_fetched', '2000-01-01T00:00:00Z'), '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=UTC)).total_seconds() / 3600
    if age < 5.5: cycle = 'skip'
if cycle == 'skip':
    s_ = load('status.json', {}); s_['updated'] = now.strftime('%Y-%m-%dT%H:%M:%SZ'); s_['buoys_ok'] = sorted(buoy_ok); save('status.json', s_)
    print(json.dumps({'forecast_updated': False, 'reason': 'sin cambios', 'errors': errors})); sys.exit(0)
if cycle is not None:
    try:
        day0 = (now.astimezone(AST)).date()
        fetched = now.strftime('%Y-%m-%dT%H:%M:%SZ')
        # horas del pronóstico que hacen falta: las tres franjas de cada día y, para las boyas, cada 3 h hasta 48 h
        want = {}   # hora_utc -> hora_del_modelo
        def fh_of(t):
            fh = int(round((t - cycle).total_seconds() / 3600))
            return fh if fh <= 120 else int(round(fh / 3)) * 3     # pasadas 120 h el modelo solo publica cada 3 h
        slot_times = []
        for dd in range(0, 7):
            day = day0 + dt.timedelta(days=dd)
            for hr in SLOTS:
                t_loc = dt.datetime(day.year, day.month, day.day, hr, tzinfo=AST)
                if t_loc >= now - dt.timedelta(hours=6): slot_times.append(t_loc); want[fh_of(t_loc.astimezone(UTC))] = 1
        for fh in range(0, 49, 3): want[fh] = 1
        points = {b[0]: (b[4], b[5]) for b in BREAKS}
        points.update({'buoy-' + k: v for k, v in BUOYS.items()})
        series = {}     # fh -> {punto: (hs_m, T_s, dir)}
        for fh in sorted(k for k in want if k >= 0):
            g = fetch_grid(cycle, fh)
            series[fh] = {k: g.at(*v) for k, v in points.items()}
            time.sleep(1)
        grids = load('grids.json', {})
        winds = {}; tides = {}; out = []
        for slug, name, town, coast, la, lo in BREAKS:
            if slug not in grids:
                j = json.loads(http(f'https://api.weather.gov/points/{la:.4f},{lo:.4f}', 30))
                grids[slug] = j['properties']['forecastGridData']
            g = grids[slug]
            if g not in winds:
                gp = json.loads(http(g, 40))['properties']
                winds[g] = (series_(gp['windSpeed']), series_(gp['windDirection']))
            ws, wd = winds[g]
            ts = sorted(TSTATIONS, key=lambda s: km(la, lo, *TSTATIONS[s]))
            ev = None
            for sid in ts[:3]:
                try:
                    if sid not in tides: tides[sid] = tide_events(sid, day0 - dt.timedelta(days=1), day0 + dt.timedelta(days=8))
                    ev = tides[sid]; break
                except Exception as e:
                    errors.append(f'marea {sid}: {e}')
            if ev is None: raise ValueError(f'{slug}: sin estación de marea')
            n0 = len(out)
            for dd in range(0, 7):
                day = day0 + dt.timedelta(days=dd)
                for hr in SLOTS:
                    t_loc = dt.datetime(day.year, day.month, day.day, hr, tzinfo=AST)
                    if t_loc < now - dt.timedelta(hours=6): continue
                    w = series[fh_of(t_loc.astimezone(UTC))][slug]
                    wsp = at(ws, t_loc.astimezone(UTC)); wdr = at(wd, t_loc.astimezone(UTC))
                    if wsp is None or wdr is None: continue
                    hm, tp, di = w
                    if not (0 <= hm < 15 and 2 <= tp < 30): raise ValueError(f'{slug}: dato fuera de rango {w}')
                    # ventana de marea de cada franja: 03-12, 12-18 y 18-03 (cubren las 24 h sin repetirse)
                    lo_h, hi_h = {9: (3, 12), 15: (12, 18), 21: (18, 27)}[hr]
                    a = dt.datetime(day.year, day.month, day.day, tzinfo=AST) + dt.timedelta(hours=lo_h)
                    b = dt.datetime(day.year, day.month, day.day, tzinfo=AST) + dt.timedelta(hours=hi_h)
                    inwin = [e for e in ev if a <= e[0] < b]
                    th = next((e for e in inwin if e[2] == 'H'), None); tl = next((e for e in inwin if e[2] == 'L'), None)
                    iso = lambda e: e[0].strftime('%Y-%m-%dT%H:%M-04:00')
                    out.append(dict(slug=slug, name=name, town=town, coast=coast, time=t_loc.strftime('%Y-%m-%dT%H:00-04:00'),
                                    height_ft=round(hm * 3.28084, 1), period_s=int(round(tp)), swell_from=comp(di),
                                    wind_kt=round(wsp / 1.852, 1), wind_from=comp(wdr),
                                    power_kw=round(0.49 * hm * hm * 0.9 * tp, 1),   # 0.49 kW/m por m^2 y s; energía = 0.9 x período pico
                                    tide_high_t=iso(th) if th else None, tide_high_m=th[1] if th else None,
                                    tide_low_t=iso(tl) if tl else None, tide_low_m=tl[1] if tl else None,
                                    fetched=fetched))
            if len(out) - n0 < 18: raise ValueError(f'{slug}: solo {len(out) - n0} franjas')
        for src, new, nm, kmx, d in PROXIES:
            rows = [x for x in out if x['slug'] == src]
            idx = max(i for i, x in enumerate(out) if x['slug'] == src) + 1
            out[idx:idx] = [dict(r, slug=new, name=nm, proxy=rows[0]['name'], proxy_km=kmx, proxy_dir=d) for r in rows]
        # pronóstico en la posición exacta de las boyas, cada 3 h, para compararlo con lo que miden
        pb = []
        for fh in range(0, 49, 3):
            t = (cycle + dt.timedelta(hours=fh)).strftime('%Y-%m-%dT%H:00Z')
            for k in BUOYS:
                hm, tp, di = series[fh]['buoy-' + k]
                pb.append(dict(station=k, time=t, height_ft=round(hm * 3.28084, 1), period_s=round(tp, 1), swell_from=comp(di)))
        save('pron_boyas.json', pb)
        save('pronostico.json', out); save('grids.json', grids)
        if cyc_str != cycle_prev:   # foto del pronóstico en cada boya, una vez por ciclo
            hp = load('hist_pron.json', [])
            hp += [dict(issued=cyc_str, slug=r['station'], time=r['time'], height_ft=r['height_ft']) for r in pb]
            cutp = (now - dt.timedelta(days=14)).strftime('%Y-%m-%dT%H:00Z')
            save('hist_pron.json', [r for r in hp if r['issued'] >= cutp])
        save('status.json', dict(wave_cycle=cyc_str, forecast_fetched=fetched, buoys_ok=sorted(buoy_ok), updated=now.strftime('%Y-%m-%dT%H:%M:%SZ')))
    except Exception as e:
        errors.append(f'pronóstico: {e}')
        cycle = None
if cycle is None:
    # no se pudo renovar: se queda lo anterior y status.json lo dice
    if pron_prev is None: print(json.dumps({'error': 'sin pronóstico', 'errors': errors}, ensure_ascii=False)); sys.exit(2)
    s = load('status.json', {}); s['updated'] = now.strftime('%Y-%m-%dT%H:%M:%SZ'); s['buoys_ok'] = sorted(buoy_ok); save('status.json', s)
for n in ('hist_pron.json',):
    if not os.path.exists(os.path.join(BASE, n)): save(n, [])
print(json.dumps({'forecast_updated': cycle is not None, 'errors': errors}, ensure_ascii=False))
