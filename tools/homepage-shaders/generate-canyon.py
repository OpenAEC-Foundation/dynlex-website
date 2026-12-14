#!/usr/bin/env python3
"""Build a fixed Grand Canyon mesh from USGS 3DEP and NAIP exports."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
from PIL import Image

ELEVATION = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer"
IMAGERY = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer"
REGIONS = {
    "horizon": ([-112.48, 35.97, -111.80, 36.37], [2048, 1536]),
    "wide": ([-112.22, 36.025, -111.93, 36.24], [2048, 1875]),
    "rim": ([-112.135, 36.048, -112.082, 36.105], [1536, 2048]),
}
INPUTS = {
    "horizon.tif": ("horizon", ELEVATION, "f2656cee14beeaf1cecd73d5945cf1bf74c1c2a23ffc8f695b38d28c971872d1"),
    "horizon.jpg": ("horizon", IMAGERY, "0a06363dff76e0f56dfd92c7606f15793edbb7664d157ac2da7cd8549199c1b1"),
    "dem.tif": ("wide", ELEVATION, "ab4bb676603d61041a857a74eaafe57936a77f2857459e8bd16abb748aebc3ec"),
    "ortho.jpg": ("wide", IMAGERY, "594462ab75defaa3463a0b99717efa845e0ca46d7b7b9101e86077f072fb8d2f"),
    "near.tif": ("rim", ELEVATION, "2e0ebf00cfd24ffee06e2e9bc618d0ac58b89e6ca50645b5f3cc1f7a7216d6c9"),
    "near.jpg": ("rim", IMAGERY, "cff46ec0c657990f0c50009233b971235cb98aa344a3780d3d42bdec35390c5c"),
}

SURVEY_ORIGIN = (-112.12350, 36.06388, 2150.0)
HEADING = np.deg2rad(-2)
METRES_PER_LATITUDE = 110960.0
METRES_PER_LONGITUDE = 111320.0 * np.cos(np.deg2rad(SURVEY_ORIGIN[1]))
SIN, COS = np.sin(HEADING), np.cos(HEADING)


def export_url(bounds, size, service):
    query = {
        "f": "image", "bbox": ",".join(map(str, bounds)), "bboxSR": 4326, "imageSR": 4326,
        "size": ",".join(map(str, size)), "adjustAspectRatio": "false",
    }
    if service == ELEVATION:
        query.update(format="tiff", pixelType="F32", renderingRule='{"rasterFunction":"None"}')
    else:
        query.update(format="jpg", compressionQuality=94 if bounds == REGIONS["rim"][0] else 93)
    return service + "/exportImage?" + urlencode(query)


class Raster:
    def __init__(self, path, bounds, size):
        self.bounds = bounds
        with Image.open(path) as image:
            if list(image.size) != size:
                raise ValueError(f"{path} has an unexpected raster size: {image.size}")
            self.pixels = np.asarray(image).astype(np.float32)

    def coordinates(self, lon, lat):
        west, south, east, north = self.bounds
        height, width = self.pixels.shape[:2]
        return (lon - west) / (east - west) * width - 0.5, (north - lat) / (north - south) * height - 0.5

    def sample(self, lon, lat):
        x, y = self.coordinates(lon, lat)
        height, width = self.pixels.shape[:2]
        x = np.clip(x, 0, width - 1.001)
        y = np.clip(y, 0, height - 1.001)
        i, j = x.astype(int), y.astype(int)
        u, v = x - i, y - j
        if self.pixels.ndim == 3:
            u, v = u[..., None], v[..., None]
        front = self.pixels[j, i] * (1 - u) + self.pixels[j, i + 1] * u
        back = self.pixels[j + 1, i] * (1 - u) + self.pixels[j + 1, i + 1] * u
        return front * (1 - v) + back * v


class Canyon:
    def __init__(self, rasters):
        self.rasters = rasters

    def geographic(self, x, z):
        return (SURVEY_ORIGIN[0] + (x * COS + z * SIN) / METRES_PER_LONGITUDE,
                SURVEY_ORIGIN[1] + (z * COS - x * SIN) / METRES_PER_LATITUDE)

    def sample(self, x, z, names):
        lon, lat = self.geographic(x, z)
        far, middle, near = (self.rasters[name] for name in names)
        values = far.sample(lon, lat)
        for raster, fade in [(middle, 42), (near, 65)]:
            u, v = raster.coordinates(lon, lat)
            h, w = raster.pixels.shape[:2]
            edge = np.minimum.reduce([u, v, w - 1 - u, h - 1 - v])
            weight = np.clip(edge / fade, 0, 1)
            weight = weight * weight * (3 - 2 * weight)
            if raster.pixels.ndim == 3:
                weight = weight[..., None]
            values = raster.sample(lon, lat) * weight + values * (1 - weight)
        return values

    def height(self, x, z):
        return self.sample(x, z, ("horizon.tif", "dem.tif", "near.tif"))

    def aerial(self, x, z):
        return self.sample(x, z, ("horizon.jpg", "ortho.jpg", "near.jpg")) / 255

    def relief(self, x, z):
        elevation = self.height(x, z)
        # Reconstruct benches between survey samples. Offset the bedding
        # along faults, leaving the measured drainage and rim profile intact.
        fractures = np.sin(x * 0.49 - z * 0.18) * np.sin(x * 0.26 + z * 0.73)
        beds = elevation + 0.006 * x - 0.004 * z + 1.6 * fractures
        step = 2.8 * np.sin(beds * 0.23) + 0.65 * np.sin(beds * 0.77)
        grit = np.sin(z * 1.79 + x * 1.33) * np.cos(x * 1.17 - z * 0.81)
        return elevation + (step + fractures * 0.47 + grit * 0.14) * np.clip((elevation - 740) / 80, 0, 1)


def pack(points, colors, material):
    rgb = np.rint(np.clip(colors, 0, 1) * 127).astype(np.uint32)
    packed = material * 2097152 + rgb[..., 0] * 16384 + rgb[..., 1] * 128 + rgb[..., 2]
    return np.concatenate([points, packed[..., None]], axis=-1).astype("<f4").reshape(-1, 4)


def lightmap(canyon, destination, size, west, step, shadows):
    # Sun from the west. Sweep from left to right, carrying the highest
    # occluder along each sun ray. All lighting stays fixed during playback.
    x = west + (np.arange(size) + 0.5) * step
    z = (np.arange(size) + 0.5) * step
    heights = np.empty((size, size))
    pixels = np.empty((size, size, 3), dtype=np.uint8)
    rows = [slice(j, j + 48) for j in range(0, size, 48)]
    sample = canyon.relief if step == 1 else canyon.height
    for row in rows:
        heights[row] = sample(*np.meshgrid(x, z[row]))
    for row in rows:
        xx, zz = np.meshgrid(x, z[row])
        y = heights[row]
        i = np.arange(size)[row]
        dx = np.gradient(y, axis=1) / step
        dz = (heights[np.minimum(i + 1, size - 1)] - heights[np.maximum(i - 1, 0)]) / (2 * step)
        normal = np.sqrt(1 + dx * dx + dz * dz)
        ray = y + xx * 0.68
        shade = np.clip((np.maximum.accumulate(ray, axis=1) - ray) / (step * 2 + 5), 0, 1)
        sun = np.clip((dx + 0.68) * 0.827 / normal, 0, 1) * (1 - 0.95 * shade)
        aerial = canyon.aerial(xx, zz)
        red, green = aerial[..., 0], aerial[..., 1]
        stone = np.clip(0.58 + (red - green) * 4.5, 0, 1)
        limestone = np.clip((y - 1870) / 140, 0, 1)
        iron = np.clip((1800 - y) / 230, 0, 1) * np.clip((y - 760) / 260, 0, 1)
        stripe = 0.5 + 0.30 * np.sin(y * 0.057) + 0.20 * np.sin(y * 0.149 + 0.8)
        warm = np.stack((0.049 + iron * 0.046 + stripe * 0.07, 0.012 - iron * 0.113 + stripe * 0.05,
                         -0.02 - iron * 0.07 + stripe * 0.04), axis=-1)
        color = aerial + warm * stone[..., None]
        color *= 1 + ((stripe - 0.5) * 0.31 * stone)[..., None]
        color += (limestone * stone)[..., None] * [0.105, 0.094, 0.059]
        color += (1 - stone[..., None]) * [0.006, 0.028, -0.016]
        color *= np.array([0.49, 0.54, 0.62]) + sun[..., None] * [0.79, 0.70, 0.59]
        color += (1 - sun[..., None]) * [0.014, 0.022, 0.048]
        # Limestone is visible through sparse vegetation on steep
        # slopes where a top-down photograph mainly sees the canopy.
        bluff = limestone * np.clip((normal - 1.09) * 1.44, 0, 1)
        chalk = np.array([0.995, 0.775, 0.468]) * (0.50 + 0.49 * sun[..., None])
        color += (chalk - color) * (bluff * 0.78)[..., None]
        # Broad cloud shadows interrupt the uniform desert light.
        shade = np.sin(xx * 0.0014 + zz * 0.00052) + np.cos(zz * 0.0031 - xx * 0.0009)
        shadow = np.clip((shade - 0.27) * 0.91, 0, 1)
        color *= 1 - (shadow * (1 - 0.91 * limestone))[..., None] * [0.27, 0.24, 0.14]
        river = (y < 739) & (normal < 1.04)
        color[river] = 0.40 * color[river] + np.array([0.18, 0.28, 0.24])
        pixels[row] = np.round(np.clip(color, 0, 1) * 255)
    for px, pz, height, radius in shadows:
        cx = (px - west + height * 0.52) / step
        cz = pz / step
        rx, rz = height / step, radius / step
        if rz < 0.45 or cx - rx >= size or cx + rx <= 0 or cz - rz >= size:
            continue
        u = slice(max(int(cx - rx), 0), int(cx + rx + 1))
        v = slice(max(int(cz - rz), 0), int(cz + rz + 1))
        r2 = ((np.arange(size)[u] + 0.5 - cx) / rx)**2 + ((np.arange(size)[v, None] + 0.5 - cz) / rz)**2
        pixels[v, u] = pixels[v, u] * (1 - 0.58 * np.clip((1 - r2[..., None]) * 1.6, 0, 1))
    Image.fromarray(pixels).save(destination, quality=91, method=6)


# Fan the grid out from behind the camera so the nearest rim gets
# sub-metre triangles. Only the flight corridor needs dense sampling.
ORIGIN_X, REACH = 55.0, 60.0


def terrain(canyon):
    columns = 293
    slope = np.sinh(np.linspace(np.arcsinh(-2.8 / 0.46), np.arcsinh(1.52 / 0.46), columns)) * 0.46
    far = np.full(columns, 31500.0)
    lon, lat = canyon.geographic(slope, np.ones_like(slope))
    west, south, east, north = REGIONS["horizon"][0]
    for origin, step, lower, upper in [(SURVEY_ORIGIN[0], lon - SURVEY_ORIGIN[0], west, east),
                                       (SURVEY_ORIGIN[1], lat - SURVEY_ORIGIN[1], south, north)]:
        edge = np.where(step > 0, upper, lower)
        far = np.minimum(far, (edge - origin) / step - 240)
    distances = np.concatenate((np.linspace(4, 195, 58, endpoint=False),
                                np.linspace(195, 480, 36, endpoint=False),
                                np.linspace(480, 1600, 86, endpoint=False),
                                np.geomspace(1600, 4200, 43, endpoint=False)))
    distance = np.broadcast_to(distances[:, None], (len(distances), columns))
    distant = 4200 * (far / 4200) ** np.linspace(0, 1, 92)[:, None]
    z = np.concatenate((distance, distant), axis=0)
    x = ORIGIN_X + (z + REACH) * slope
    y = canyon.relief(x, z)
    # Prefilter distant ridges according to the mesh footprint to avoid
    # picking isolated pinnacles from the higher-resolution heightfield.
    softness = np.clip((z - 1500) / 4200, 0, 1)
    y[:, 1:-1] += (y[:, :-2] + y[:, 2:] - 2 * y[:, 1:-1]) * 0.21 * softness[:, 1:-1]
    y[1:-1] += (y[:-2] + y[2:] - 2 * y[1:-1]) * 0.21 * softness[1:-1]
    dx = np.gradient(y, axis=1) / np.gradient(x, axis=1)
    dz = np.gradient(y, axis=0) / np.gradient(z, axis=0) - slope * dx
    # Store smooth projection weights. Squaring on unpack sharpens
    # their transition on corners while preserving precision near zero.
    east = dx**4
    north = dz**4
    total = 0.47 + east + north
    weights = np.sqrt(np.stack((east / total, north / total, 0.47 / total), axis=-1))
    vertices = pack(np.stack((x, y - SURVEY_ORIGIN[2], z), axis=-1), weights, 0)
    a = (np.arange(len(z) - 1)[:, None] * columns + np.arange(columns - 1)).ravel()
    b = a + columns
    indices = np.stack((a, a + 1, b, b, a + 1, b + 1), axis=-1).reshape(-1).astype("<u4")
    return vertices, indices, (distances + REACH, slope, y)


def terrain_surface(cells, x, z):
    # Intersect the actual draw triangles vertically so roots stay attached
    # even where a tree sits between elevation samples on a steep shoulder.
    x, z = x - ORIGIN_X, z + REACH
    distances, slopes, heights = cells
    row = np.searchsorted(distances, z) - 1
    col = np.searchsorted(slopes, x / z) - 1
    near, far = distances[row], distances[row + 1]
    fraction = (z - near) / (far - near)
    span = (x - slopes[col] * z) / (slopes[col + 1] - slopes[col])
    diagonal = (1 - fraction) * near
    left = (1 - fraction) * heights[row, col] + fraction * heights[row + 1, col]
    right = (1 - fraction) * heights[row, col + 1] + fraction * heights[row + 1, col + 1]
    near_slope = (heights[row, col + 1] - heights[row, col]) / near
    far_slope = (heights[row + 1, col + 1] - heights[row + 1, col]) / far
    return np.where(span <= diagonal, left + span * near_slope, right + (span - z) * far_slope)


def tree_sites(canyon, rng):
    # Pinyon and juniper stand taller along the rim, with smaller, scattered
    # trees and shrubs on the inner benches and in the side drainages.
    for rim, (first, last, step, left, right) in (
            (True, (18, 690, 5, -350, 650)),
            (False, (245, 3900, 12, -2200, 2400))):
        z, x = np.mgrid[first:last:step, left:right:step].astype(float)
        x += rng.uniform(-0.44, 0.44, x.shape) * step
        z += rng.uniform(-0.44, 0.44, z.shape) * step
        inside = np.abs(x - ORIGIN_X) < (z + REACH) * 1.32
        if not rim:
            inside &= (x > -(z * 0.51 + 230)) & (x < z * 0.53 + 340)
        x, z = x[inside], z[inside]
        y = canyon.height(x, z)
        aerial = canyon.aerial(x, z)
        slope = np.hypot(canyon.height(x + 2.0, z) - canyon.height(x - 2.0, z),
                         canyon.height(x, z + 2.0) - canyon.height(x, z - 2.0)) / 4
        green = aerial[:, 1] - aerial[:, 2]
        if rim:
            grows = (y > 1900) & (slope < 1.28) & (aerial[:, 0] < 0.60) & (green > 0.045)
            density = np.where(z < 100, 0.44, 0.26)
        else:
            grows = (y > 920) & (y <= 1900) & (slope < 0.86) & (aerial[:, 0] < 0.59) & (green > 0.049)
            density = (0.080 + 0.12 * np.clip((green - 0.049) * 13, 0, 1)) * np.minimum(1, (3400 / z) ** 2)
        selected = grows & (rng.random(x.shape) < density)
        yield x[selected], z[selected], rim


def trees(canyon, cells, start):
    rng = np.random.default_rng(53019)
    all_vertices, all_indices, shadows = [], [], []

    def add(vertices, indices, color):
        nonlocal start
        all_vertices.append(pack(vertices, color, 7))
        all_indices.append((start + indices).ravel())
        start += len(vertices)

    brush = np.random.default_rng(551)
    for x, z, rim in tree_sites(canyon, rng):
        ground = terrain_surface(cells, x, z)
        for px, py, pz in zip(x, ground, z):
            height = rng.uniform(5.2, 12.4) if rim else rng.uniform(3.2, 8.5)
            width = height * rng.uniform(0.18, 0.39)
            base = np.array([px, py - SURVEY_ORIGIN[2] - 0.35, pz])
            shadows.append((px, pz, height, width * 1.3))
            trunk = height * np.array([rng.uniform(-0.09, 0.09), 1, rng.uniform(-0.08, 0.08)])
            tint = np.array([0.21, 0.26, 0.109]) * rng.uniform(0.74, 1.28)
            # Concentrate branch geometry along the flight, including
            # the lower bench. Distant crowns need only their silhouette.
            lateral = abs(px - min(195, 60 + pz * 0.15))
            close = pz < 180 and 28 < px < 116 and pz > 33
            if not close and (lateral > 89 or pz > 1430 or pz < 40 or py < 1410):
                # A ragged whorl and a crown for distant trees.
                sides = 5
                angle = np.arange(sides) * (2 * np.pi / sides)
                ring = np.stack((width * np.cos(angle), rng.uniform(0.19, 0.46, sides) * height,
                                 width * np.sin(angle)), axis=-1)
                ring *= brush.uniform(0.70, 1.28, (sides, 1))
                points = base + np.vstack((ring, trunk, -0.07 * trunk))
                i = np.arange(sides)
                j = (i + 1) % sides
                faces = np.stack((i, j, i * 0 + sides, j, i, i * 0 + sides + 1), axis=-1)
                light = np.r_[0.72 - np.cos(angle) * 0.32, 1.27, 0.19]
                # Mix the understorey colour into distant sub-pixel crowns.
                tint += np.clip((pz - 1000) / 1900, 0, 1) * np.array([0.19, 0.047, 0.045])
                add(points, faces, tint * light[:, None])
                continue
            # A tapering trunk and individual branches in a spiral. Split
            # the ends into drooping sprays with sunlit upper surfaces.
            footing = np.array([[-0.024, -0.08, 0], [0.024, -0.08, 0], [0, -0.08, 0.032]])
            add(np.vstack((base + height * footing, base + trunk)), np.array([[0, 1, 3], [1, 2, 3], [2, 0, 3]]),
                np.array([[0.25, 0.17, 0.12], [0.11, 0.08, 0.05], [0.14, 0.11, 0.09], [0.22, 0.16, 0.11]]))
            n = 62 if close else 13 if pz < 245 else 8
            t = np.linspace(0.24, 0.985, n)
            angle = np.arange(n) * 2.39996 + rng.uniform(-0.34, 0.34, n) + rng.uniform(0, 6)
            span = width * rng.uniform(0.74, 1.21, n) * (1.15 - t)**0.78
            reach = np.stack((np.cos(angle), rng.uniform(-0.24, 0.23, n), np.sin(angle)), axis=-1)
            side = np.stack((-np.sin(angle), np.zeros(n), np.cos(angle)), axis=-1)
            center = base + t[:, None] * trunk
            fan = span[:, None] * reach
            spread = side * span[:, None] * (0.18 if close else 0.58)
            rise = (1.16 - t[:, None]) * trunk * (0.085 if close else 0.38)
            points = np.stack((center - rise * 0.6, center + rise, center + fan * 0.84 + spread,
                               center + fan * 1.27, center + fan * 0.78 - spread,
                               center + fan * 0.61 + rise * 0.44), axis=1)
            faces = np.array([[1, 2, 5], [2, 3, 5], [3, 4, 5], [4, 1, 5], [2, 0, 3], [3, 0, 4]])
            points += rng.normal(0, 0.08, points.shape) * span[:, None, None]
            light = (0.54 + 0.47 * t - np.cos(angle) * 0.28) * rng.uniform(0.54, 1.46, n)
            color = tint * (light[:, None] * [0.35, 0.84, 0.86, 1.03, 0.68, 1.33])[..., None]
            add(points.reshape(-1, 3), faces[None] + np.arange(n)[:, None, None] * 6, color.reshape(-1, 3))

            if close:
                # A scatter of smaller, lighter lateral shoots catches sun
                # at the outer edge of only the closest crowns.
                if 57 < px < 103 and pz < 154:
                    shoots = center + fan * 0.87
                    edge = brush.uniform(-2.2, 2.2, (n, 3, 1))
                    buds = (shoots[:, None] + edge * spread[:, None]
                            + brush.normal(0, 0.205, (n, 3, 3)) * span[:, None, None])
                    sprays = np.stack((shoots[:, None] + spread[:, None] * edge * 0.27, buds,
                                       buds + rise[:, None] * brush.uniform(0.34, 1.19, (n, 3, 1))), axis=2)
                    colors = color[:, None, [0, 3, 5]] * brush.uniform(0.72, 1.24, (n, 3, 1, 1))
                    add(sprays.reshape(-1, 3), np.arange(n * 9), colors.reshape(-1, 3))
                # Small forked sprays break the branch silhouette against the sky.
                tips = np.stack((center + fan * 0.37, center + fan + 1.65 * spread,
                                 center + fan - 1.65 * spread, center + fan * 0.82 + rise), axis=1)
                tips += rng.normal(0, 0.13, tips.shape) * span[:, None, None]
                forks = np.array([[0, 1, 3], [0, 3, 2]]) + np.arange(n)[:, None, None] * 4
                add(tips.reshape(-1, 3), forks, color[:, [0, 3, 5, 1]].reshape(-1, 3))

    return np.concatenate(all_vertices), np.concatenate(all_indices).astype("<u4"), shadows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--sources", action="store_true", help="print the exact export URLs and SHA-256 digests")
    args = parser.parse_args()
    if not args.sources and (args.source is None or args.output is None):
        parser.error("--source and --output are required to build the mesh")
    provenance = {}
    rasters = {}
    for name, (region, service, digest) in INPUTS.items():
        bounds, size = REGIONS[region]
        provenance[name] = {"url": export_url(bounds, size, service), "sha256": digest}
        if not args.sources:
            path = args.source / name
            if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                raise ValueError(f"{path} does not match the pinned export")
            rasters[name] = Raster(path, bounds, size)
    if args.sources:
        print(json.dumps(provenance, indent=2))
        return
    canyon = Canyon(rasters)
    vertices, indices, cells = terrain(canyon)
    woodland, woodland_indices, shadows = trees(canyon, cells, len(vertices))
    sky_index = len(vertices) + len(woodland)
    sky = np.array([[-1, -1, 0, -1], [3, -1, 0, -1], [-1, 3, 0, -1]], dtype="<f4")
    args.output.mkdir(parents=True, exist_ok=True)
    np.concatenate((vertices, woodland, sky)).tofile(args.output / "canyon-rim.f32")
    np.concatenate((indices, woodland_indices, np.arange(sky_index, sky_index + 3, dtype="<u4"))).tofile(
        args.output / "canyon-rim.u32")
    lightmap(canyon, args.output / "canyon-rim.webp", 1536, -900, 1, shadows)
    lightmap(canyon, args.output / "canyon-basin.webp", 2048, -15000, 13, shadows)
    metadata = {
        "sources": provenance,
        "credit": "USGS 3DEP elevation and USDA NAIP orthoimagery via The National Map",
        "originLonLatHeightMetres": SURVEY_ORIGIN, "gridHeadingDegrees": round(float(np.rad2deg(HEADING))),
        "vertexFormat": "little-endian float32x4 (origin-relative XYZ metres, packed type:3 projection weights or tree RGB:7:7:7, or -1 for sky)",
        "indexFormat": "little-endian uint32 triangle list",
        "terrainVertices": len(vertices), "terrainTriangles": len(indices) // 3,
        "treeCount": len(shadows), "treeVertices": len(woodland), "treeTriangles": len(woodland_indices) // 3,
    }
    (args.output / "canyon-rim.json").write_text(json.dumps(metadata, indent=2) + "\n")


if __name__ == "__main__":
    main()
