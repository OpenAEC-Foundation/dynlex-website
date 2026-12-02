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

CAMERA = (-112.12350, 36.06388, 2150.0)
HEADING = np.deg2rad(-2)
METRES_PER_LATITUDE = 110960.0
METRES_PER_LONGITUDE = 111320.0 * np.cos(np.deg2rad(CAMERA[1]))
SIN, COS = np.sin(HEADING), np.cos(HEADING)
SUN = np.array([-0.64, 0.62, 0.46])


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
        return (CAMERA[0] + (x * COS + z * SIN) / METRES_PER_LONGITUDE,
                CAMERA[1] + (z * COS - x * SIN) / METRES_PER_LATITUDE)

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

    def shade(self, x, z, y, stride):
        dx = (self.height(x + stride, z) - self.height(x - stride, z)) / (2 * stride)
        dz = (self.height(x, z + stride) - self.height(x, z - stride)) / (2 * stride)
        norm = np.sqrt(1 + dx * dx + dz * dz)
        direct = np.maximum(0, (-dx * SUN[0] + SUN[1] - dz * SUN[2]) / norm)
        aerial = self.aerial(x, z)
        luma = aerial @ np.array([0.24, 0.66, 0.10])
        # Preserve the aerial shadows, then emphasize the warmer exposed strata.
        strata = (0.50 + 0.23 * np.sin(y * 0.055) + 0.15 * np.sin(y * 0.147 + 0.8)
                  + 0.12 * np.sin(y * 0.362 + x * 0.002))
        exposed = np.clip((aerial[..., 0] - aerial[..., 2]) * 5, 0, 1)
        oxide = np.clip((2050.0 - y) / 380, 0, 1) * np.clip((y - 790) / 200, 0, 1)
        sandstone = np.stack((0.045 + 0.13 * oxide + 0.07 * strata,
                              -0.025 + 0.03 * oxide + 0.055 * strata,
                              -0.05 + 0.055 * strata), axis=-1)
        color = (aerial + (aerial - luma[..., None]) * 0.26 + sandstone * exposed[..., None])
        color *= (0.82 + 0.35 * direct)[..., None]
        caprock = np.clip((y - 1985) / 140, 0, 1)
        stone = np.clip(0.55 + (aerial[..., 0] - aerial[..., 1]) * 3, 0, 1)
        color += (caprock * stone * direct)[..., None] * np.array([0.105, 0.078, 0.041])
        shade = 1 - np.clip((luma - 0.15) / 0.24, 0, 1)
        color += shade[..., None] * np.array([0.035, 0.005, -0.004])
        # The hydroflattened Colorado River has a near-constant local elevation.
        water = (y < 739) & (norm < 1.04)
        color[water] = color[water] * 0.58 + np.array([0.18, 0.25, 0.19])
        return np.clip(color, 0, 1), np.rint(np.clip((norm - 1) * 2.8, 0, 6))


def pack(points, colors, material):
    rgb = np.rint(np.clip(colors, 0, 1) * 127).astype(np.uint32)
    packed = material * 2097152 + rgb[..., 0] * 16384 + rgb[..., 1] * 128 + rgb[..., 2]
    return np.concatenate([points, packed[..., None]], axis=-1).astype("<f4").reshape(-1, 4)


def terrain(canyon):
    # Keep samples concentrated on the walls and benches the camera flies
    # past. The outer slopes and distant skyline need fewer vertices.
    columns = 421
    slope = 1.52 * np.sinh(np.linspace(-2.1, 2.1, columns)) / np.sinh(2.1)
    far = np.full(columns, 31500.0)
    lon, lat = canyon.geographic(slope, np.ones_like(slope))
    west, south, east, north = REGIONS["horizon"][0]
    for origin, step, lower, upper in [(CAMERA[0], lon - CAMERA[0], west, east),
                                       (CAMERA[1], lat - CAMERA[1], south, north)]:
        edge = np.where(step > 0, upper, lower)
        far = np.minimum(far, (edge - origin) / step - 40)
    distances = np.concatenate((np.geomspace(7.0, 90.0, 30, endpoint=False),
                                np.geomspace(90.0, 440.0, 42, endpoint=False),
                                np.linspace(440.0, 850.0, 46, endpoint=False),
                                np.linspace(850.0, 2620.0, 154, endpoint=False),
                                np.geomspace(2620.0, 8100.0, 58, endpoint=False)))
    distance = np.broadcast_to(distances[:, None], (len(distances), columns))
    distant = 8100.0 * (far / 8100.0) ** np.linspace(0, 1, 62)[:, None]
    z = np.concatenate((distance, distant), axis=0)
    x = z * slope
    y = canyon.height(x, z)
    rgb, exposure = canyon.shade(x, z, y, np.clip(z * 0.0025, 2.8, 36))
    vertices = pack(np.stack((x, y - CAMERA[2], z), axis=-1), rgb, exposure)
    a = (np.arange(len(z) - 1)[:, None] * columns + np.arange(columns - 1)).ravel()
    b = a + columns
    indices = np.stack((a, a + 1, b, b, a + 1, b + 1), axis=-1).reshape(-1).astype("<u4")
    return vertices, indices, (distances, slope, y)


def terrain_surface(cells, x, z):
    # Intersect the actual draw triangles vertically so roots stay attached
    # even where a tree sits between elevation samples on a steep shoulder.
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


def crown_mesh(sides):
    # A deformed low-poly ellipsoid is the branch tip unit. Overlapping tips
    # make irregular silhouettes at a fraction of the cost of individual leaves.
    theta = np.arange(sides) * (2 * np.pi / sides)
    first = np.stack((np.cos(theta) * 0.78, np.full(sides, 0.55), np.sin(theta) * 0.78), axis=-1)
    theta += np.pi / sides
    second = np.stack((np.cos(theta), np.full(sides, -0.24), np.sin(theta)), axis=-1)
    points = np.vstack((first, second, [0, 1, 0], [0, -0.84, 0]))
    faces = []
    for i in range(sides):
        j = (i + 1) % sides
        faces.extend([(sides * 2, i, j), (i, i + sides, j), (j, i + sides, j + sides),
                      (sides * 2 + 1, j + sides, i + sides)])
    return points, np.asarray(faces)


def tree_sites(canyon, rng):
    # Pinyon and juniper stand taller along the rim, with smaller, scattered
    # trees and shrubs on the inner benches and in the side drainages.
    for rim, (first, last, step, left, right) in (
            (True, (18, 690, 5, -350, 650)),
            (False, (245, 3900, 12, -2200, 2400))):
        z, x = np.mgrid[first:last:step, left:right:step].astype(float)
        x += rng.uniform(-0.44, 0.44, x.shape) * step
        z += rng.uniform(-0.44, 0.44, z.shape) * step
        inside = np.abs(x) < z * 1.32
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
            density = np.where(z < 100, 0.73, 0.15)
        else:
            grows = (y > 920) & (y <= 1900) & (slope < 0.86) & (aerial[:, 0] < 0.59) & (green > 0.049)
            density = (0.033 + 0.085 * np.clip((green - 0.049) * 13, 0, 1)) * np.minimum(1, (3400 / z) ** 2)
        selected = grows & (rng.random(x.shape) < density)
        yield x[selected], y[selected], z[selected], rim


def trees(canyon, cells, start):
    rng = np.random.default_rng(53019)
    detailed = crown_mesh(6)
    simplified = crown_mesh(4)
    all_vertices, all_indices = [], []
    count = 0

    def add(vertices, indices, color):
        nonlocal start
        all_vertices.append(pack(vertices, color, 7))
        all_indices.append((start + indices).ravel())
        start += len(vertices)

    def plant(px, py, pz, elevation, rim):
        nonlocal count
        count += 1
        points, faces = detailed if rim and pz < 155 else simplified
        tall = max(0, min((elevation - 1100) / 650, 1))
        height = rng.uniform(4.4, 8.0) if rim else rng.uniform(2.8, 6.6) * (0.87 + tall * 0.21)
        width = height * rng.uniform(0.31, 0.55)
        base = np.array([px, py - CAMERA[2] - 0.30, pz])
        lean = rng.uniform(-0.15, 0.15, 2) * height
        branch = np.array([lean[0], height, lean[1]])
        if rim or height > 4.7:
            trunk = points * np.array([height * 0.035, height * 0.46, height * 0.035]) + base
            trunk[:, 1] += height * 0.32
            add(trunk, faces, np.tile([0.27, 0.20, 0.13], (len(points), 1)))
        tips = (17 if pz < 85 else 9 if pz < 155 else 4) if rim else (2 if pz < 2960 else 1)
        tint = np.array([0.26, 0.34, 0.16]) * rng.uniform(0.76, 1.18)
        core = points * [width * 0.62, height * 0.36, width * 0.62] + base + branch * 0.62
        light = np.clip(0.78 + points @ SUN * 0.35, 0.47, 1.15)
        add(core, faces, tint * light[:, None])
        for i in range(tips):
            t = rng.uniform(0.43, 0.92) if i else 0.94
            angle = i * 2.39996 + rng.uniform(-0.22, 0.22)
            radius = width * (1 - t) * rng.uniform(0.6, 1.65)
            direction = np.array([np.cos(angle), 0, np.sin(angle)])
            center = base + branch * t + direction * radius
            scale = width * rng.uniform(0.36, 0.70) * (1.3 - t * 0.64)
            tip = points * np.array([scale, scale * rng.uniform(1.0, 1.65), scale])
            tip *= rng.uniform(0.76, 1.20, tip.shape)
            lighting = np.clip(0.72 + points @ SUN * 0.30 + t * 0.12, 0.42, 1.22)
            add(center + tip, faces, tint * lighting[:, None] * rng.uniform(0.77, 1.32, (len(points), 1)))

    for x, elevation, z, rim in tree_sites(canyon, rng):
        ground = terrain_surface(cells, x, z)
        for px, py, pz, height in zip(x, ground, z, elevation):
            plant(px, py, pz, height, rim)

    if not count:
        raise ValueError("The camera placement has no visible trees")
    return np.concatenate(all_vertices), np.concatenate(all_indices).astype("<u4"), count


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
    woodland, woodland_indices, count = trees(canyon, cells, len(vertices))
    sky_index = len(vertices) + len(woodland)
    sky = np.array([[-1, -1, 0, -1], [3, -1, 0, -1], [-1, 3, 0, -1]], dtype="<f4")
    args.output.mkdir(parents=True, exist_ok=True)
    np.concatenate((vertices, woodland, sky)).tofile(args.output / "canyon-rim.f32")
    np.concatenate((indices, woodland_indices, np.arange(sky_index, sky_index + 3, dtype="<u4"))).tofile(
        args.output / "canyon-rim.u32")
    metadata = {
        "sources": provenance,
        "credit": "USGS 3DEP elevation and USDA NAIP orthoimagery via The National Map",
        "cameraLonLatHeightMetres": CAMERA, "headingDegrees": round(float(np.rad2deg(HEADING))),
        "vertexFormat": "little-endian float32x4 (camera-relative XYZ metres, packed material:3 RGB:7:7:7, or -1 for sky)",
        "indexFormat": "little-endian uint32 triangle list",
        "terrainVertices": len(vertices), "terrainTriangles": len(indices) // 3,
        "treeCount": count, "treeVertices": len(woodland), "treeTriangles": len(woodland_indices) // 3,
    }
    (args.output / "canyon-rim.json").write_text(json.dumps(metadata, indent=2) + "\n")


if __name__ == "__main__":
    main()
