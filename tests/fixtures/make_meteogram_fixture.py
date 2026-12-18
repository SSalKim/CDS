"""Build the meteogram fixtures with the production encoder (set CDS_PUBLIC_CHARTS to that checkout)."""
import json, os, sys, random
from pathlib import Path
OUT = Path(__file__).resolve().parent
import numpy as np
sys.path.insert(0, os.environ['CDS_PUBLIC_CHARTS'])
from public_charts.meteogram.grid import GridSeries, select_point, FIELD_NAMES, REQUIRED_NAMES
from public_charts.meteogram import dem
rng = np.random.default_rng(7)
lat = np.round(np.arange(34.0, 35.01, 0.25), 5)
lon = np.round(np.arange(126.0, 127.26, 0.25), 5)
terrain = rng.integers(0, 600, size=(len(lat), len(lon))).astype(float)
land = (rng.random((len(lat), len(lon))) > 0.35).astype(float)
land[0, :2] = 0; land[1, :2] = 0  # an all-sea corner
leads = [0, 3, 6, 12]
g = GridSeries('gfs', '2026121300', lat, lon, leads, terrain, land, meta={'tie_tolerance_m': 50.0})
for k, lead in enumerate(leads):
    if lead == 12: break
    fields = {n: rng.normal(5, 10, size=terrain.shape) for n in REQUIRED_NAMES}
    if lead:  # 2 m max/min over the interval since the previous lead (none at lead 0)
        fields.update(tmax=fields['t2m'] + 1.5, tmin=fields['t2m'] - 1.5, extreme_start=leads[k - 1])
    g.set_lead(lead, fields)
blob = g.encode()
open(OUT / 'meteogram_grid.bin', 'wb').write(blob)
r = random.Random(3)
cases = []
for _ in range(60):
    la, lo = r.uniform(34.0, 35.0), r.uniform(126.0, 127.25)
    elev = None if r.random() < 0.15 else round(r.uniform(0, 650), 1)
    tie = r.choice([0.0, 50.0, 200.0])
    hdr = GridSeries.decode(blob)  # selection from header-rounded terrain, as the browser sees it
    j, i, d = select_point(hdr.latitude, hdr.longitude, hdr.terrain, hdr.land, la, lo, elev, tie_m=tie)
    s = hdr.series(j, i)
    cases.append({'lat': la, 'lon': lo, 'elevation': elev, 'tie': tie, 'j': j, 'i': i, 'rule': d['rule'],
                  'series': {n: [None if not np.isfinite(v) else round(float(v), 2) for v in s[n]] for n in FIELD_NAMES}})
# DEM fixture
box = {'south': 34.0, 'north': 34.05, 'west': 126.0, 'east': 126.05}
elev = (np.arange(20*20).reshape(20, 20)).astype('<i2')
hdr = {'format': 1, **box, 'step_deg': 1/400, 'nlat': 20, 'nlon': 20, 'unit': 'm'}
open(OUT / 'meteogram_dem.bin', 'wb').write(dem.encode(hdr, elev))
dcases = []
for _ in range(10):
    la, lo = r.uniform(34.0, 34.0499), r.uniform(126.0, 126.0499)
    dcases.append({'lat': la, 'lon': lo, 'elevation': dem.lookup(hdr, elev, la, lo)})
json.dump({'grid_cases': cases, 'dem_cases': dcases}, open(OUT / 'meteogram_expected.json', 'w'), indent=0)
print(len(blob), [c['rule'] for c in cases].count('all_sea_nearest'), [c['rule'] for c in cases].count('land_nearest'))
