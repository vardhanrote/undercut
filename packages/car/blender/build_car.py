"""
Builds the UNDERCUT single-seater in Blender and exports it as a GLB with three levels
of detail. An original design in the spirit of a 2026-rules car: narrow nose, wheel covers,
inwashing sidepods, a simple two-element rear wing with an opening flap.

Run headless:
    blender -b --factory-startup -P packages/car/blender/build_car.py -- --out apps/web/public/cars/car.glb

Frame (Blender): +X forward, +Y left, +Z up, metres, origin on the ground under the
centre of the wheelbase. The glTF exporter turns this into three.js +X forward, +Y up, +Z right.

Every part is its own object so the game can animate it:
  wheel_fl/fr/rl/rr (origin at the hub, spin about local Y), steer_fl/fr (steering pivots),
  drs_flap (origin at the flap's leading edge, opens about local Y), brake_* (brake glow).
Materials are named slots the game recolours per team: livery_primary, livery_secondary,
livery_accent, carbon, tyre, tyre_stripe, rim, brake_glow, halo, helmet, visor, rain_light.
"""

import math
import sys

import bpy
import bmesh
from mathutils import Vector

# --------------------------------------------------------------------------- setup

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = ARGS[ARGS.index("--out") + 1] if "--out" in ARGS else "car.glb"

# Levels of detail: segments around loft sections, stations along them, wheel segments.
LODS = {
    0: dict(seg=40, along=4, wheel=56, tube=10, sub=True),
    1: dict(seg=18, along=2, wheel=24, tube=6, sub=False),
    2: dict(seg=8, along=1, wheel=10, tube=4, sub=False),
}

FRONT_AXLE_X = 1.75
REAR_AXLE_X = -1.85
WHEEL_R = 0.36
RIM_R = 0.235
FRONT_TRACK = 0.80
REAR_TRACK = 0.78
FRONT_TYRE_W = 0.30
REAR_TYRE_W = 0.38

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# --------------------------------------------------------------------------- materials

MATS = {}


def material(name, colour, rough=0.45, metal=0.0, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit is not None:
        key = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
        bsdf.inputs[key].default_value = (*emit, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    MATS[name] = m
    return m


def srgb(hexstr):
    """Hex sRGB to the linear values Blender stores."""
    h = hexstr.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


material("livery_primary", srgb("#E8002D"), rough=0.32)
material("livery_secondary", srgb("#15151E"), rough=0.38)
material("livery_accent", srgb("#FFFFFF"), rough=0.35)
material("carbon", srgb("#17171C"), rough=0.55)
material("tyre", srgb("#1B1B1E"), rough=0.9)
material("tyre_stripe", srgb("#FFD12E"), rough=0.6)
material("rim", srgb("#2A2A30"), rough=0.35, metal=0.6)
material("brake_glow", srgb("#3A2A25"), rough=0.6, emit=srgb("#FF5A1A"), emit_strength=0.0)
material("halo", srgb("#202026"), rough=0.4, metal=0.3)
material("helmet", srgb("#F4F4F6"), rough=0.25)
material("visor", srgb("#0B0B10"), rough=0.1, metal=0.4)
material("rain_light", srgb("#400008"), rough=0.4, emit=srgb("#FF1030"), emit_strength=2.0)


def new_object(name, bm, mats, parent, smooth=True, angle=40):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(MATS[m])
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    ob.parent = parent
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        if hasattr(me, "set_sharp_from_angle"):
            me.set_sharp_from_angle(angle=math.radians(angle))
    return ob


# --------------------------------------------------------------------------- helpers


def catmull(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


def resample(stations, factor):
    """Smoothly add stations between the given ones (Catmull-Rom on every field)."""
    if factor <= 1:
        return stations
    out = []
    n = len(stations)
    for i in range(n - 1):
        a, b = stations[i], stations[i + 1]
        p, q = stations[max(0, i - 1)], stations[min(n - 1, i + 2)]
        for k in range(factor):
            t = k / factor
            out.append(tuple(catmull(p[j], a[j], b[j], q[j], t) for j in range(len(a))))
    out.append(stations[-1])
    return out


def section_point(theta, cy, hw, zb, zt, n_top=2.5, n_bot=5.0):
    """Superellipse cross-section: rounded top, flatter bottom."""
    c, s = math.cos(theta), math.sin(theta)
    n = n_top if s >= 0 else n_bot
    y = cy + hw * math.copysign(abs(c) ** (2 / n), c)
    zc = (zb + zt) / 2
    hz = (zt - zb) / 2
    z = zc + hz * math.copysign(abs(s) ** (2 / n), s)
    return y, z


def loft(stations, seg, mat_fn, mirror_y=False):
    """
    stations: (x, cy, hw, zb, zt) along the body. Returns a bmesh with end caps.
    mat_fn(x, s, c) -> material index per face, from the face's position along the body (x)
    and around the section (s = sin, c = |cos| of the section angle: s > 0 is the top half).
    Using the section angle keeps colour boundaries running cleanly along the body.
    """
    bm = bmesh.new()
    rings = []
    for st in stations:
        x, cy, hw, zb, zt = st
        ring = []
        for k in range(seg):
            th = 2 * math.pi * k / seg
            y, z = section_point(th, cy, hw, zb, zt)
            if mirror_y:
                y = -y
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        xm = (stations[i][0] + stations[i + 1][0]) / 2
        for k in range(seg):
            v = [a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]]
            f = bm.faces.new(v if not mirror_y else v[::-1])
            th = 2 * math.pi * (k + 0.5) / seg
            f.material_index = mat_fn(xm, math.sin(th), abs(math.cos(th)))
    for ring, flip, x in ((rings[0], True, stations[0][0]), (rings[-1], False, stations[-1][0])):
        vs = ring[::-1] if flip != mirror_y else ring
        f = bm.faces.new(vs)
        f.material_index = mat_fn(x, 0.0, 1.0)
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def box(bm, centre, size, mat=0):
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res["verts"]:
        v.co = Vector((centre[0] + v.co.x * size[0], centre[1] + v.co.y * size[1], centre[2] + v.co.z * size[2]))
    for f in {f for v in res["verts"] for f in v.link_faces}:
        f.material_index = mat


def airfoil(bm, x_le, chord, z, span_y0, span_y1, aoa_deg, thick=0.12, mat=0, pts=10):
    """Extruded airfoil between two spanwise stations (NACA 4-digit thickness, flat camber)."""
    aoa = math.radians(aoa_deg)
    prof = []
    for i in range(pts + 1):
        t = i / pts
        xc = (1 - math.cos(math.pi * t)) / 2
        yt = 5 * thick * (0.2969 * math.sqrt(xc) - 0.126 * xc - 0.3516 * xc**2 + 0.2843 * xc**3 - 0.1015 * xc**4)
        prof.append((xc, yt))
    loop = [(p[0], p[1]) for p in prof] + [(p[0], -p[1]) for p in reversed(prof[1:-1])]
    rows = []
    for y in (span_y0, span_y1):
        row = []
        for xc, zc in loop:
            lx = -xc * chord  # leading edge forward (+X), chord runs back
            lz = zc * chord
            rx = lx * math.cos(aoa) - lz * math.sin(aoa)
            rz = lx * math.sin(aoa) + lz * math.cos(aoa)
            row.append(bm.verts.new((x_le + rx, y, z + rz)))
        rows.append(row)
    n = len(loop)
    faces = []
    for k in range(n):
        faces.append(bm.faces.new([rows[0][k], rows[0][(k + 1) % n], rows[1][(k + 1) % n], rows[1][k]]))
    faces.append(bm.faces.new(rows[0][::-1]))
    faces.append(bm.faces.new(rows[1]))
    for f in faces:
        f.material_index = mat


def plate(bm, outline, y, thickness, mat=0):
    """Vertical plate (wing endplate) from an XZ outline at lateral position y."""
    a = [bm.verts.new((x, y - thickness / 2, z)) for x, z in outline]
    b = [bm.verts.new((x, y + thickness / 2, z)) for x, z in outline]
    n = len(outline)
    fs = [bm.faces.new(a[::-1]), bm.faces.new(b)]
    for k in range(n):
        fs.append(bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]]))
    for f in fs:
        f.material_index = mat


def tube(bm, points, radius, seg, mat=0):
    """Tube along a polyline (suspension arms, halo)."""
    rings = []
    for i, p in enumerate(points):
        p = Vector(p)
        d = (Vector(points[min(i + 1, len(points) - 1)]) - Vector(points[max(i - 1, 0)])).normalized()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        w = d.cross(u).normalized()
        rings.append([bm.verts.new(p + radius * (math.cos(2 * math.pi * k / seg) * u + math.sin(2 * math.pi * k / seg) * w)) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            f = bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
            f.material_index = mat
    for ring, flip in ((rings[0], True), (rings[-1], False)):
        f = bm.faces.new(ring[::-1] if flip else ring)
        f.material_index = mat


def lathe(bm, profile, seg, mat_fn):
    """Revolve an (r, y) profile about the Y axis (the wheel axle). mat_fn(i) per profile edge."""
    rings = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        rings.append([bm.verts.new((r * math.cos(a), y, r * math.sin(a))) for r, y in profile])
    for k in range(seg):
        r0, r1 = rings[k], rings[(k + 1) % seg]
        for i in range(len(profile) - 1):
            f = bm.faces.new([r0[i], r0[i + 1], r1[i + 1], r1[i]])
            f.material_index = mat_fn(i)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


# --------------------------------------------------------------------------- the car


def build(lod, cfg):
    root = bpy.data.objects.new(f"car_lod{lod}", None)
    scene.collection.objects.link(root)
    seg, along, wseg, tseg = cfg["seg"], cfg["along"], cfg["wheel"], cfg["tube"]
    sfx = f"_lod{lod}"

    # Survival cell, nose and engine cover: one loft. (x, centre y, half width, bottom z, top z)
    tub = [
        (2.62, 0.0, 0.06, 0.20, 0.29),
        (2.30, 0.0, 0.10, 0.18, 0.35),
        (1.85, 0.0, 0.14, 0.16, 0.44),
        (1.30, 0.0, 0.21, 0.12, 0.55),
        (0.85, 0.0, 0.31, 0.08, 0.66),
        (0.40, 0.0, 0.38, 0.06, 0.62),
        (0.00, 0.0, 0.40, 0.06, 0.62),
        (-0.30, 0.0, 0.36, 0.06, 0.88),
        (-0.75, 0.0, 0.29, 0.08, 0.80),
        (-1.40, 0.0, 0.21, 0.12, 0.62),
        (-2.05, 0.0, 0.13, 0.18, 0.45),
        (-2.45, 0.0, 0.07, 0.22, 0.33),
    ]
    tub = resample(tub, along)

    def tub_mat(x, s, c):
        # 0 primary, 1 secondary, 2 accent, 3 carbon
        if s < -0.55:
            return 3  # underside
        if x > 2.05:
            return 1  # nose tip in the second colour
        if s > 0.985 and (x < -0.25 or x > 0.95):
            return 2  # pinstripe along the spine of the nose and engine cover
        if x < -1.55:
            return 1  # gearbox fairing
        if -0.55 <= s < -0.05:
            return 1  # lower band down each side
        return 0

    new_object("body" + sfx, loft(tub, seg, tub_mat), ["livery_primary", "livery_secondary", "livery_accent", "carbon"], root)

    # Sidepods: inlet up front, undercut beneath, tapering coke-bottle to the rear.
    pod = [
        (0.62, 0.56, 0.16, 0.16, 0.50),
        (0.35, 0.58, 0.20, 0.10, 0.55),
        (-0.20, 0.53, 0.20, 0.09, 0.50),
        (-0.80, 0.42, 0.16, 0.10, 0.40),
        (-1.35, 0.28, 0.10, 0.13, 0.30),
        (-1.70, 0.18, 0.05, 0.16, 0.22),
    ]
    pod = resample(pod, along)

    def pod_mat(x, s, c):
        if x > 0.58:
            return 3  # inlet mouth reads dark
        if s < -0.05:
            return 1  # lower band, continuing the tub's
        if -0.05 <= s < 0.12:
            return 2  # pinstripe on the band's edge
        return 0

    for side, mirror in (("l", False), ("r", True)):
        new_object(f"sidepod_{side}{sfx}", loft(pod, max(8, seg // 2), pod_mat, mirror_y=mirror), ["livery_primary", "livery_secondary", "livery_accent", "carbon"], root)

    # Floor: flat plate with the edge kicked up, plank underneath.
    bm = bmesh.new()
    outline = [(1.05, 0.30), (0.75, 0.80), (-0.30, 0.86), (-1.60, 0.82), (-2.15, 0.62), (-2.35, 0.40)]
    top, bot = [], []
    pts = outline + [(x, -y) for x, y in reversed(outline)]
    for x, y in pts:
        top.append(bm.verts.new((x, y, 0.05)))
        bot.append(bm.verts.new((x, y, 0.03)))
    bm.faces.new(top)
    bm.faces.new(bot[::-1])
    for k in range(len(pts)):
        bm.faces.new([bot[k], bot[(k + 1) % len(pts)], top[(k + 1) % len(pts)], top[k]])
    for y in (0.83, -0.83):
        plate(bm, [(0.7, 0.05), (-1.6, 0.05), (-1.6, 0.15), (0.4, 0.12)], y, 0.02)
    new_object("floor" + sfx, bm, ["carbon"], root, smooth=False)

    # Front wing: three elements, endplates, nose pillars.
    bm = bmesh.new()
    pts_af = 10 if lod == 0 else 5 if lod == 1 else 3
    for i, (xle, ch, z, aoa) in enumerate([(2.78, 0.30, 0.09, 4), (2.55, 0.20, 0.14, 14), (2.40, 0.16, 0.20, 26)]):
        mat = 0 if i == 0 else 1
        airfoil(bm, xle, ch, z, 0.97, -0.97, aoa, mat=mat, pts=pts_af)
    for y in (0.97, -0.97):
        plate(bm, [(2.84, 0.04), (2.30, 0.04), (2.26, 0.12), (2.34, 0.27), (2.52, 0.29), (2.84, 0.13)], y, 0.02, mat=1)
    for y in (0.08, -0.08):
        box(bm, (2.55, y, 0.20), (0.18, 0.015, 0.10), mat=0)
    new_object("front_wing" + sfx, bm, ["carbon", "livery_secondary"], root, smooth=False)

    # Rear wing: main plane, beam wing, endplates, swan-neck pylon. The DRS flap is separate.
    bm = bmesh.new()
    airfoil(bm, -2.36, 0.34, 0.86, 0.52, -0.52, 8, mat=0, pts=pts_af)
    airfoil(bm, -2.30, 0.22, 0.42, 0.40, -0.40, 10, mat=0, pts=pts_af)
    for y in (0.53, -0.53):
        plate(bm, [(-2.30, 0.50), (-2.76, 0.50), (-2.84, 0.70), (-2.84, 1.00), (-2.70, 1.05), (-2.34, 1.04), (-2.24, 0.92), (-2.26, 0.70)], y, 0.025, mat=1)
    box(bm, (-2.55, 0.0, 0.66), (0.08, 0.012, 0.22), mat=0)
    new_object("rear_wing" + sfx, bm, ["carbon", "livery_secondary"], root, smooth=False)

    flap = bpy.data.objects.new("drs_pivot" + sfx, None)
    scene.collection.objects.link(flap)
    flap.parent = root
    flap.location = (-2.55, 0.0, 0.95)  # flap leading edge: the hinge
    bm = bmesh.new()
    airfoil(bm, 0.0, 0.26, 0.0, 0.51, -0.51, 28, mat=0, pts=pts_af)
    new_object("drs_flap" + sfx, bm, ["livery_secondary"], flap, smooth=False)

    # Halo, roll hoop intake, mirrors, driver.
    bm = bmesh.new()
    hoop = [(0.70, 0.0, 0.64), (0.62, 0.0, 0.80), (0.45, 0.0, 0.88)]
    arc = []
    for k in range(9 if lod < 2 else 5):
        a = math.pi * k / (8 if lod < 2 else 4)
        arc.append((0.12 - 0.30 * math.sin(a), 0.30 * math.cos(a), 0.88))
    tube(bm, hoop + [(0.30, 0.0, 0.88)], 0.024, tseg)
    tube(bm, arc, 0.024, tseg)
    for y in (0.30, -0.30):
        tube(bm, [(0.12, y, 0.88), (-0.02, y * 1.05, 0.70), (-0.05, y * 1.05, 0.62)], 0.022, tseg)
    new_object("halo" + sfx, bm, ["halo"], root)

    bm = bmesh.new()
    for y in (0.46, -0.46):
        box(bm, (0.55, y, 0.70), (0.05, 0.09, 0.035), mat=0)
        tube(bm, [(0.55, y * 0.82, 0.62), (0.55, y * 0.95, 0.69)], 0.01, 4, mat=1)
    box(bm, (-0.22, 0.0, 0.92), (0.05, 0.11, 0.06), mat=1)  # airbox mouth
    new_object("details" + sfx, bm, ["livery_primary", "carbon"], root, smooth=False)

    bm = bmesh.new()
    res = bmesh.ops.create_uvsphere(bm, u_segments=max(8, seg // 2), v_segments=max(6, seg // 3), radius=0.125)
    for v in res["verts"]:
        v.co = Vector((0.08 + v.co.x * 1.1, v.co.y, 0.73 + v.co.z))
    for f in bm.faces:
        c = f.calc_center_median()
        f.material_index = 1 if (c.x > 0.12 and 0.70 < c.z < 0.78) else 0
    new_object("driver" + sfx, bm, ["helmet", "visor"], root)

    # Rain light on the crash structure.
    bm = bmesh.new()
    box(bm, (-2.47, 0.0, 0.30), (0.02, 0.05, 0.03), mat=0)
    new_object("rain_light" + sfx, bm, ["rain_light"], root, smooth=False)

    # Suspension: wishbones and push rods from the tub to each hub.
    bm = bmesh.new()
    for x_ax, track in ((FRONT_AXLE_X, FRONT_TRACK), (REAR_AXLE_X, REAR_TRACK)):
        inner_x = (x_ax + 0.18, x_ax - 0.22)
        for side in (1, -1):
            hub = (x_ax, side * (track - 0.12), WHEEL_R)
            for z_in, z_out in ((0.38, 0.50), (0.20, 0.24)):
                for xi in inner_x:
                    tube(bm, [(xi, side * 0.17, z_in), (hub[0], hub[1], z_out)], 0.016, max(4, tseg // 2))
            tube(bm, [(x_ax, side * 0.18, 0.52), (x_ax, hub[1], 0.24)], 0.014, max(4, tseg // 2))
    new_object("suspension" + sfx, bm, ["carbon"], root, smooth=False)

    # Wheels: tyre (with a compound stripe on the sidewall), wheel cover, brake disc inside.
    for name, x_ax, track, width in (
        ("fl", FRONT_AXLE_X, FRONT_TRACK, FRONT_TYRE_W),
        ("fr", FRONT_AXLE_X, -FRONT_TRACK, FRONT_TYRE_W),
        ("rl", REAR_AXLE_X, REAR_TRACK, REAR_TYRE_W),
        ("rr", REAR_AXLE_X, -REAR_TRACK, REAR_TYRE_W),
    ):
        front = name[0] == "f"
        parent = root
        if front:
            # Steering pivot: rotates about Z; the wheel spins inside it.
            pivot = bpy.data.objects.new(f"steer_{name}{sfx}", None)
            scene.collection.objects.link(pivot)
            pivot.parent = root
            pivot.location = (x_ax, track, WHEEL_R)
            parent = pivot
        hub = bpy.data.objects.new(f"wheel_{name}{sfx}", None)
        scene.collection.objects.link(hub)
        hub.parent = parent
        hub.location = (0, 0, 0) if front else (x_ax, track, WHEEL_R)

        out = 1 if track > 0 else -1  # outward along Y
        w = width / 2
        bulge = 0.025
        # (radius, y) profile from the inner rim lip, over the tread, to the outer rim lip.
        prof = [
            (RIM_R, -w * out),
            (WHEEL_R - 0.05, (-w - bulge) * out),
            (WHEEL_R - 0.01, -w * out * 0.92),
            (WHEEL_R, -w * out * 0.6),
            (WHEEL_R, w * out * 0.6),
            (WHEEL_R - 0.01, w * out * 0.92),
            (WHEEL_R - 0.04, (w + bulge) * out),
            (WHEEL_R - 0.065, (w + bulge * 0.9) * out),
            (RIM_R, w * out),
        ]
        if lod == 2:
            prof = [prof[0], prof[2], prof[3], prof[4], prof[5], prof[8]]
        stripe_edges = {6} if lod < 2 else set()
        bm = bmesh.new()
        lathe(bm, prof, wseg, lambda i: 1 if i in stripe_edges else 0)
        new_object(f"tyre_{name}{sfx}", bm, ["tyre", "tyre_stripe"], hub)

        bm = bmesh.new()
        # Wheel cover (outer face) with a coloured ring, and the dark rim barrel.
        cover = [(0.0, w * out * 1.02), (RIM_R * 0.55, w * out * 1.02), (RIM_R * 0.62, w * out * 1.02), (RIM_R, w * out * 0.98), (RIM_R, -w * out)]
        lathe(bm, cover, max(8, wseg // 2), lambda i: 1 if i == 1 else 0)
        new_object(f"rim_{name}{sfx}", bm, ["rim", "livery_accent"], hub)

        if lod < 2:
            bm = bmesh.new()
            disc = [(0.08, -w * out * 0.75), (0.17, -w * out * 0.75), (0.17, -w * out * 0.55), (0.08, -w * out * 0.55)]
            lathe(bm, disc, max(8, wseg // 3), lambda i: 0)
            new_object(f"brake_{name}{sfx}", bm, ["brake_glow"], hub, smooth=False)

    # Smoothing for the hero LOD: subdivide the body panels once.
    if cfg["sub"]:
        for ob in list(root.children_recursive):
            if ob.type == "MESH" and ob.name.split("_lod")[0] in ("body", "sidepod_l", "sidepod_r"):
                mod = ob.modifiers.new("sub", "SUBSURF")
                mod.levels = 1
                mod.render_levels = 1
    return root


roots = [build(lod, cfg) for lod, cfg in LODS.items()]

# Triangle report, so the budget is checked on every build.
deps = bpy.context.evaluated_depsgraph_get()
for root in roots:
    tris = 0
    for ob in root.children_recursive:
        if ob.type == "MESH":
            ev = ob.evaluated_get(deps)
            m = ev.to_mesh()
            m.calc_loop_triangles()
            tris += len(m.loop_triangles)
            ev.to_mesh_clear()
    print(f"[car] {root.name}: {tris} triangles")

bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_apply=True,
    export_yup=True,
    export_materials="EXPORT",
    export_cameras=False,
    export_lights=False,
)
print(f"[car] wrote {OUT}")
