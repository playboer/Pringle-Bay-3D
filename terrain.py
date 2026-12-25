"""Build the north-up terrain grid with Python 3 and Pillow."""
import json
import math
import struct
import zlib
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
out = root / 'public/terrain'
out.mkdir(parents=True, exist_ok=True)
im = Image.open(root / 'assets/pringle_bay_dem.tif')
w, h = im.size
tags = im.tag_v2
keys = tags[34735]
geo = {keys[i]: keys[i+3] for i in range(4, len(keys), 4)}
if geo[2048] != 4326 or 34264 in tags:
    raise ValueError('Expected north-up WGS84')
i, j, _, lon, lat, _ = tags[33922]
dx, dy, _ = tags[33550]
# RasterPixelIsPoint tie points describe sample centres.
offset = .5 if geo[1025] == 2 else 0
west, north = lon - (i+offset)*dx, lat + (j+offset)*dy
east, south = west+w*dx, north-h*dy
a = 6378137.
f = 1/298.257223563
e2 = f*(2-f)
def radius(phi):
    return 1-e2*math.sin(phi)**2

# Length along the middle parallel and the meridian on the WGS84 ellipsoid.
mid = math.radians((north+south)/2)
width = a*math.cos(mid)*math.radians(east-west)/math.sqrt(radius(mid))
step = math.radians(north-south)/128
depth = sum(a*(1-e2)*step/radius(math.radians(south)+(k+.5)*step)**1.5 for k in range(128))
raw = list(im.getdata())
if not all(map(math.isfinite, raw)):
    raise ValueError('Invalid DEM elevation')
lo, hi = max(0,min(raw)), max(raw)
factor = 4

def interpolate(row):
    # Shape-preserving cubic Hermite slopes avoid ringing around the zero coastline.
    delta = [b-a for a,b in zip(row,row[1:])]
    slopes = [0]+[2*a*b/(a+b) if a*b>0 else 0 for a,b in zip(delta, delta[1:])]+[0]
    result = [row[0]]*(factor//2)
    for k, d in enumerate(delta):
        for n in range(factor):
            t = n/factor
            result.append(row[k]+t*t*(3-2*t)*d+t*(1-t)*((1-t)*slopes[k]-t*slopes[k+1]))
    return result+[row[-1]]*(factor//2+1)

rows = [interpolate([max(0,v) for v in raw[k:k+w]]) for k in range(0,w*h,w)]
grid = list(zip(*(interpolate(col) for col in zip(*rows))))
nx, nz = len(grid[0]), len(grid)
meta = dict(bounds=dict(west=west,east=east,north=north,south=south),crs='EPSG:4326',
            minLon=west,maxLon=east,minLat=south,maxLat=north,
            widthMeters=width,depthMeters=depth,minElevationMeters=lo,maxElevationMeters=hi,
            columns=nx,rows=nz,sourceColumns=w,sourceRows=h)
(out/'terrain_meta.json').write_text(json.dumps(meta,indent=2)+'\n')

# Big-endian grayscale16, filter 0. The browser reads full precision without Canvas.
def chunk(kind, data):
    return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))

packer = struct.Struct('>'+str(nx)+'H')
scan = b''.join(b'\0'+packer.pack(*(round((v-lo)*65535/(hi-lo)) for v in row)) for row in grid)
png = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',nx,nz,16,0,0,0,0))
target = out/'pringle_bay_heightmap.png'
target.write_bytes(png+chunk(b'IDAT',zlib.compress(scan,9))+chunk(b'IEND',b''))
decoded = Image.open(target)
for k,v in enumerate(raw):
    code = decoded.getpixel(((k%w)*factor+factor//2,(k//w)*factor+factor//2))
    assert abs(lo+code*(hi-lo)/65535-max(0,v)) <= (hi-lo)/131070+1e-9
print(meta)
