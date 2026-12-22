#!/usr/bin/env python3
"""Corrientes de superficie alrededor de Puerto Rico para la página Waves.

Fuente: modelo NOAA/NCEP RTOFS Global (HYCOM, 1/12 de grado, unos 9 km), dominio
público de EE. UU. Se lee de la copia oficial de NOAA en AWS (Open Data,
noaa-nws-rtofs-pds), archivos regionales "US_east" cada 6 horas hasta 7 días.

Cada archivo pesa unos 270 MB, pero es netCDF4/HDF5 por bloques: con peticiones
HTTP de rango se lee solo la capa de superficie de la caja de Puerto Rico
(unas 16 peticiones pequeñas por hora de pronóstico).

RTOFS corre una vez al día (ciclo de 00 UTC, publicado hacia las 13 UTC). Si la
corrida más reciente ya está en waves-data/corrientes.json, no descarga nada.
Si algo falla, se conserva el archivo anterior y la página avisa por la fecha.

Escribe ../waves-data/corrientes.json. Lo ejecuta .github/workflows/waves-data.yml."""
import ast, io, json, os, re, sys, time, datetime as dt, urllib.request
import numpy as np, h5py

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'waves-data', 'corrientes.json')
BUCKET = 'https://noaa-nws-rtofs-pds.s3.amazonaws.com'
UA = 'nativoexperiencepuertorico.com waves page (daily, public NOAA data)'
UTC = dt.timezone.utc
HOURS = list(range(6, 169, 6))                 # f006 a f168: 7 días cada 6 horas
BOX = (17.45, 19.15, -68.15, -64.95)           # sur, norte, oeste, este
FILL = 1e20                                    # celdas de tierra en RTOFS: 1.27e30


def get(url, headers=None, timeout=60):
    h = {'User-Agent': UA}; h.update(headers or {})
    for i in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout).read()
        except Exception:
            if i == 2: raise
            time.sleep(2 + 3 * i)


class Remote(io.RawIOBase):
    """Archivo remoto de solo lectura que pide por rangos lo que h5py necesita."""
    def __init__(self, url):
        self.url, self.pos, self.calls = url, 0, 0
        for i in range(3):
            try:
                req = urllib.request.Request(url, method='HEAD', headers={'User-Agent': UA})
                self.size = int(urllib.request.urlopen(req, timeout=60).headers['Content-Length']); break
            except Exception:
                if i == 2: raise
                time.sleep(2 + 3 * i)
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = {0: off, 1: self.pos + off, 2: self.size + off}[whence]; return self.pos
    def readinto(self, b):
        if self.pos >= self.size: return 0
        end = min(self.pos + len(b), self.size) - 1
        d = get(self.url, {'Range': f'bytes={self.pos}-{end}'})
        b[:len(d)] = d; self.pos += len(d); self.calls += 1
        return len(d)


def open_nc(url):
    return h5py.File(io.BufferedReader(Remote(url), buffer_size=1 << 20), 'r')


def latest_cycle():
    """Fecha de la corrida más reciente que ya tiene el último archivo (f168)."""
    today = dt.datetime.now(UTC).date()
    for back in range(0, 4):
        d = today - dt.timedelta(days=back)
        key = f'rtofs.{d:%Y%m%d}/rtofs_glo_3dz_f{HOURS[-1]:03d}_6hrly_hvr_US_east.nc'
        xml = get(f'{BUCKET}/?list-type=2&prefix={key}').decode()
        if f'<Key>{key}</Key>' in xml: return d
    raise RuntimeError('no hay ninguna corrida completa de RTOFS en los últimos 4 días')


def beaches():
    """Playas y coordenadas, tal cual las usa update-waves.py (una sola lista)."""
    src = open(os.path.join(HERE, 'update-waves.py'), encoding='utf-8').read()
    tree = ast.parse(src)
    for node in tree.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], 'id', '') == 'BREAKS':
            return [dict(slug=s, name=n, lat=la, lon=lo) for s, n, _t, _c, la, lo in ast.literal_eval(node.value)]
    return []


def main():
    prev = {}
    try: prev = json.load(open(OUT))
    except Exception: pass
    cyc = latest_cycle()
    cyc_str = f'{cyc:%Y-%m-%d}'
    # si la corrida ya está guardada completa no se baja de nuevo; si le faltaron horas, se reintenta
    if prev.get('cycle') == cyc_str and len(prev.get('times', [])) == len(HOURS):
        print(json.dumps({'currents': 'sin corrida nueva', 'cycle': cyc_str})); return

    url = lambda h: f'{BUCKET}/rtofs.{cyc:%Y%m%d}/rtofs_glo_3dz_f{h:03d}_6hrly_hvr_US_east.nc'
    f = open_nc(url(HOURS[0]))
    la, lo = f['Latitude'][:], f['Longitude'][:]
    lo = np.where(lo > 180, lo - 360, lo)
    m = (la >= BOX[0]) & (la <= BOX[1]) & (lo >= BOX[2]) & (lo <= BOX[3])
    ys, xs = np.where(m)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    la, lo = la[y0:y1, x0:x1], lo[y0:y1, x0:x1]
    # En esta latitud la malla de HYCOM es de Mercator: cada fila tiene una sola latitud
    # y cada columna una sola longitud. Si no fuera así, mejor no publicar.
    if np.ptp(la, axis=1).max() > 1e-3 or np.ptp(lo, axis=0).max() > 1e-3:
        raise RuntimeError('la malla no es regular en la caja de Puerto Rico')
    lats, lons = [round(float(v), 4) for v in la[:, 0]], [round(float(v), 4) for v in lo[0, :]]

    times, us, vs, fails = [], [], [], []
    for i, h in enumerate(HOURS):
        g = None
        try:
            g = f if i == 0 else open_nc(url(h))
            mt = float(g['MT'][0])
            t = dt.datetime(1900, 12, 31, tzinfo=UTC) + dt.timedelta(days=mt)
            u = g['u'][0, 0, y0:y1, x0:x1].astype(float); v = g['v'][0, 0, y0:y1, x0:x1].astype(float)
            land = (np.abs(u) > FILL) | (np.abs(v) > FILL) | ~np.isfinite(u) | ~np.isfinite(v)
            # cm/s enteros, null en tierra: el archivo queda pequeño
            enc = lambda a: [None if land.flat[k] else int(round(a.flat[k] * 100)) for k in range(a.size)]
            times.append(t.strftime('%Y-%m-%dT%H:%MZ')); us.append(enc(u)); vs.append(enc(v))
        except Exception as e:
            fails.append(f'f{h:03d}: {e}')
        finally:
            if g is not None and g is not f: g.close()
        time.sleep(0.5)
    f.close()
    if len(times) < len(HOURS) * 0.75:
        raise RuntimeError(f'faltan demasiadas horas ({len(fails)} de {len(HOURS)}): {fails[:3]}')

    out = dict(
        cycle=cyc_str, fetched=dt.datetime.now(UTC).strftime('%Y-%m-%dT%H:%M:%SZ'),
        source='NOAA/NCEP RTOFS Global (HYCOM 1/12°), surface layer, via NOAA Open Data on AWS',
        units='cm/s, eastward (u) and northward (v)',
        lat=lats, lon=lons, times=times, u=us, v=vs, beaches=beaches())
    tmp = OUT + '.tmp'
    try:
        with open(tmp, 'w') as fh: json.dump(out, fh, separators=(',', ':'), ensure_ascii=False)
        os.replace(tmp, OUT)
    finally:
        # un archivo a medias no debe quedar en waves-data/, que el flujo publica entero
        if os.path.exists(tmp): os.remove(tmp)
    print(json.dumps({'currents': 'actualizadas', 'cycle': cyc_str, 'times': len(times), 'fails': fails}, ensure_ascii=False))


if __name__ == '__main__':
    try: main()
    except Exception as e:
        # se queda el archivo anterior; la página avisa si la corrida es vieja
        print(json.dumps({'currents_error': str(e)}, ensure_ascii=False)); sys.exit(1)
