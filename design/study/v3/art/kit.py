"""Деталі для сцен Study: книги, лампа, навушники, платівка, мозок. Усе змодельоване кодом, без чужих ассетів."""
import math, os, sys
import bpy, bmesh
import numpy as np
from mathutils import Vector, noise
from PIL import Image, ImageDraw, ImageFont

TMP = os.environ["ART_TMP"]
sc = bpy.context.scene


def reset(view="AgX", look=None, exposure=0.0, bg=("#000000", 0.0)):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global sc
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    c = sc.cycles
    c.device = "CPU"; c.use_denoising = True; c.max_bounces = 8; c.caustics_reflective = False; c.caustics_refractive = False
    c.sample_clamp_indirect = 6
    sc.view_settings.view_transform = view
    if look:
        try: sc.view_settings.look = look
        except TypeError: pass
    sc.view_settings.exposure = exposure
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    b = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground")
    b.inputs[0].default_value = rgb(bg[0]); b.inputs[1].default_value = bg[1]


def rgb(h):
    h = h.lstrip("#")
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v] + [1]


def mat(color="#ffffff", rough=0.5, metal=0.0, coat=0.0, emit=0.0, trans=0.0, sss=0.0, sheen=0.0, tex=None, bump=0.0, scale=40, emit_color=None):
    m = bpy.data.materials.new("m"); m.use_nodes = True
    t = m.node_tree; p = t.nodes["Principled BSDF"]; i = p.inputs
    i["Base Color"].default_value = rgb(color); i["Roughness"].default_value = rough; i["Metallic"].default_value = metal
    i["Coat Weight"].default_value = coat; i["Coat Roughness"].default_value = 0.08
    i["Transmission Weight"].default_value = trans; i["Sheen Weight"].default_value = sheen
    if sss:
        i["Subsurface Weight"].default_value = sss; i["Subsurface Radius"].default_value = (1, .35, .2); i["Subsurface Scale"].default_value = .08
    if emit: i["Emission Color"].default_value = rgb(emit_color or color); i["Emission Strength"].default_value = emit
    if tex:
        n = t.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(tex); n.extension = "EXTEND"
        t.links.new(n.outputs[0], i["Base Color"])
    if bump:
        n = t.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = 6
        co = t.nodes.new("ShaderNodeTexCoord"); t.links.new(co.outputs["Object"], n.inputs["Vector"])
        b = t.nodes.new("ShaderNodeBump"); b.inputs["Strength"].default_value = bump; b.inputs["Distance"].default_value = .02
        t.links.new(n.outputs[0], b.inputs["Height"]); t.links.new(b.outputs[0], i["Normal"])
    return m


def link(me, m=None, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, smooth=True):
    o = bpy.data.objects.new("o", me); sc.collection.objects.link(o)
    if m: me.materials.append(m)
    if smooth: me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    o.location = loc; o.rotation_euler = [math.radians(a) for a in rot]
    if parent: o.parent = parent
    return o


def group(loc=(0, 0, 0), rot=(0, 0, 0), k=1.0, parent=None):
    o = bpy.data.objects.new("g", None); sc.collection.objects.link(o)
    o.location = loc; o.rotation_euler = [math.radians(a) for a in rot]; o.scale = (k, k, k)
    if parent: o.parent = parent
    return o


def box(x, y, z, m, r=.03, seg=5, **k):
    me = bpy.data.meshes.new("b"); b = bmesh.new(); bmesh.ops.create_cube(b, size=1)
    bmesh.ops.scale(b, vec=(x, y, z), verts=b.verts)
    if r: bmesh.ops.bevel(b, geom=list(b.edges), offset=min(r, x / 2.1, y / 2.1, z / 2.1), segments=seg, profile=.5, affect="EDGES")
    b.to_mesh(me); b.free()
    o = link(me, m, smooth=False, **k)
    me.polygons.foreach_set("use_smooth", [p.area < .02 * max(x * y, y * z, x * z) for p in me.polygons]) if r else None
    return o


def lathe(pts, m, n=96, **k):
    v, f = [], []
    for r, z in pts:
        for j in range(n):
            a = 2 * math.pi * j / n; v.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(len(pts) - 1):
        for j in range(n):
            f.append((i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j))
    f += [tuple(range(n - 1, -1, -1)), tuple((len(pts) - 1) * n + j for j in range(n))]
    me = bpy.data.meshes.new("l"); me.from_pydata(v, [], f); me.validate()
    return link(me, m, **k)


def rounded(r, z0, z1, b=.03, n=8):
    b = min(b, (z1 - z0) / 2, r)
    a = [(1e-4, z0)] + [(r - b + b * math.sin(t), z0 + b - b * math.cos(t)) for t in np.linspace(0, math.pi / 2, n)]
    return a + [(r - b + b * math.cos(t), z1 - b + b * math.sin(t)) for t in np.linspace(0, math.pi / 2, n)] + [(1e-4, z1)]


def tube(pts, r, m, cyclic=False, flat=1.0, **k):
    c = bpy.data.curves.new("c", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = 10; c.resolution_u = 16; c.use_fill_caps = True
    s = c.splines.new("NURBS" if len(pts) > 3 else "POLY"); s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    s.use_endpoint_u = True; s.order_u = min(4, len(pts)); s.use_cyclic_u = cyclic
    o = bpy.data.objects.new("t", c); sc.collection.objects.link(o); c.materials.append(m)
    if "loc" in k: o.location = k["loc"]
    if "rot" in k: o.rotation_euler = [math.radians(a) for a in k["rot"]]
    if k.get("parent"): o.parent = k["parent"]
    return o


def ball(r, m, sub=5, disp=None, scale=(1, 1, 1), **k):
    me = bpy.data.meshes.new("s"); b = bmesh.new(); bmesh.ops.create_icosphere(b, subdivisions=sub, radius=1)
    for v in b.verts:
        d = v.co.normalized(); q = r * (1 + (disp(d) if disp else 0)); v.co = Vector((d.x * q * scale[0], d.y * q * scale[1], d.z * q * scale[2]))
    b.to_mesh(me); b.free()
    return link(me, m, **k)


def font(text, size, w=700):
    lang = "cyrillic" if any("а" <= c.lower() <= "я" or c in "іїєґІЇЄҐ" for c in text) else "latin"
    return ImageFont.truetype(f"{TMP}/tex/{lang}{w}.ttf", size)


def runs(text, size, w):
    """Кирилиця й розділові знаки лежать у різних файлах шрифту."""
    out = []
    for c in text:
        l = "cyrillic" if "Ѐ" <= c <= "ӿ" else "latin"
        if out and out[-1][0] == l: out[-1][1] += c
        else: out.append([l, c])
    return [(ImageFont.truetype(f"{TMP}/tex/{l}{w}.ttf", size), t) for l, t in out]


def width(text, size, w=400): return sum(f.getlength(t) for f, t in runs(text, size, w))


def write(q, x, y, text, size, w, fill):
    for f, t in runs(text, size, w): q.text((x, y + size), t, font=f, fill=fill, anchor="ls"); x += f.getlength(t)


def plane_img(img, name, x, y, loc, parent, rough=.6, metal=0, emit=0):
    """Накладка з прозорим текстом (тиснення на обкладинці)."""
    p = f"{TMP}/tex/{name}.png"; img.save(p)
    me = bpy.data.meshes.new("p"); me.from_pydata([(-x / 2, -y / 2, 0), (x / 2, -y / 2, 0), (x / 2, y / 2, 0), (-x / 2, y / 2, 0)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(); [uv.data[i].__setattr__("uv", c) for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)])]
    m = mat("#ffffff", rough, metal); t = m.node_tree; n = t.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(p)
    t.links.new(n.outputs[0], t.nodes["Principled BSDF"].inputs["Base Color"]); t.links.new(n.outputs[1], t.nodes["Principled BSDF"].inputs["Alpha"])
    o = link(me, m, parent=parent); o.location = loc
    return o


_n = [0]
def book(w=1.5, d=2.1, h=.34, color="#205040", title="", ink="#e8c878", loc=(0, 0, 0), rot=(0, 0, 0), parent=None, rough=.55, coat=.1, k=1, lines=True, bump=.25):
    """Книга лежить; корінець — уздовж −X, верх обкладинки — +Z. title друкується на корінці й обкладинці."""
    _n[0] += 1
    g = group(loc, rot, k, parent); c = mat(color, rough, coat=coat, bump=bump, scale=90); paper = mat("#efe6d2", .8, bump=.0)
    t = .045
    box(w, d, t, c, .02, loc=(0, 0, t / 2), parent=g); box(w, d, t, c, .02, loc=(0, 0, h - t / 2), parent=g)
    pts = [(-w / 2 + .03 - .09 * math.sin(a), 0, h / 2 - (h / 2 - .0) * math.cos(a)) for a in np.linspace(0, math.pi, 13)]
    v = [(p[0], y, p[2]) for y in (-d / 2, d / 2) for p in pts] + [(p[0] + .05 * (1 if 0 < i < 12 else 1), y, p[2] * .86 + h * .07) for y in (-d / 2, d / 2) for i, p in enumerate(pts)]
    f = [(i, i + 1, i + 14, i + 13) for i in range(12)] + [(26 + i + 1, 26 + i, 26 + i + 13, 26 + i + 14) for i in range(12)] + [(i + 1, i, 26 + i, 27 + i) for i in range(12)] + [(13 + i, 14 + i, 40 + i, 39 + i) for i in range(12)]
    me = bpy.data.meshes.new("sp"); me.from_pydata(v, [], f); link(me, c, parent=g)
    pg = box(w - .13, d - .14, h - 2 * t + .004, paper, .012, loc=(-.02, 0, h / 2), parent=g)
    nt = paper.node_tree; wv = nt.nodes.new("ShaderNodeTexWave"); wv.bands_direction = "Z"; wv.inputs["Scale"].default_value = 26; wv.inputs["Distortion"].default_value = .6
    co = nt.nodes.new("ShaderNodeTexCoord"); nt.links.new(co.outputs["Object"], wv.inputs["Vector"])
    bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .5; bp.inputs["Distance"].default_value = .01
    nt.links.new(wv.outputs[1], bp.inputs["Height"]); nt.links.new(bp.outputs[0], nt.nodes["Principled BSDF"].inputs["Normal"])
    if title:
        H = 220; im = Image.new("RGBA", (int(H * d / h), H), rgb8(ink) + (0,)); q = ImageDraw.Draw(im); fs = int(H * .5)
        while font(title, fs).getlength(title) > im.width * .78: fs -= 2
        q.text((im.width / 2, H / 2), title, font=font(title, fs), fill=rgb8(ink) + (255,), anchor="mm")
        if lines:
            for x in (.05, .07, .93, .95): q.rectangle((im.width * x, 0, im.width * x + 7, H), fill=rgb8(ink) + (255,))
        s = plane_img(im, f"sp{_n[0]}", d, h * .8, (-w / 2 - .064, 0, h / 2), g, .35, .6); s.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
        W = 700; im = Image.new("RGBA", (W, int(W * d / w)), rgb8(ink) + (0,)); q = ImageDraw.Draw(im); a = 46
        if lines: q.rounded_rectangle((a, a, W - a, im.height - a), 26, outline=rgb8(ink) + (255,), width=7)
        y = im.height * .2
        for word in title.split("|")[0].split():
            fs = 104
            while font(word, fs).getlength(word) > W * .74: fs -= 4
            q.text((W / 2, y), word, font=font(word, fs), fill=rgb8(ink) + (255,), anchor="mm"); y += fs * 1.2
        plane_img(im, f"cv{_n[0]}", w * .97, d * .97, (0, 0, h + .0015), g, .35, .6)
    return g


def rgb8(h):
    h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def page_tex(name, paras, marks, paper="#f3ead6", ink="#2a241c", mark="#f5b63c", W=900, H=1240, fs=39):
    im = Image.new("RGB", (W, H), rgb8(paper)); q = ImageDraw.Draw(im); y = 110
    for n, p in enumerate(paras):
        line = ""; out = []
        for w in p.split():
            if width(line + " " + w, fs) > W - 190: out.append(line); line = w
            else: line = (line + " " + w).strip()
        out.append(line)
        for l in out:
            if y > H - 90: break
            if n in marks: q.rounded_rectangle((88, y - 5, 104 + width(l, fs), y + fs + 11), 9, fill=rgb8(mark))
            write(q, 96, y, l, fs, 400, rgb8(ink)); y += int(fs * 1.5)
        y += 20
    f = f"{TMP}/tex/{name}.png"; im.save(f); return f


def open_book(left, right, cover="#205040", loc=(0, 0, 0), rot=(0, 0, 0), k=1, parent=None, lift=1.0, W=1.45, D=2.0):
    g = group(loc, rot, k, parent)
    def prof(x): return lift * (.30 * (x / W) ** .42 * math.exp(-1.15 * x / W) + .05)
    for s, tex in ((-1, left), (1, right)):
        n = 40; v = []; f = []; uvs = []
        xs = [W * (i / n) ** 1.5 for i in range(n + 1)]
        for i, x in enumerate(xs):
            for y in (-D / 2, D / 2): v.append((s * x, y, prof(x) + .02 if i else .06)); uvs.append(((x / W if s > 0 else 1 - x / W), 0 if y < 0 else 1))
        for i in range(n):
            q = (2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1); f.append(q if s > 0 else q[::-1])
        me = bpy.data.meshes.new("pg"); me.from_pydata(v, [], f); uv = me.uv_layers.new()
        for lp in me.loops: uv.data[lp.index].uv = uvs[lp.vertex_index]
        link(me, mat("#ffffff", .75, tex=tex), parent=g)
        b = len(v); v2 = v + [(x, y, .035) for x, y, z in v]; f2 = []
        for i in range(n): f2 += [(2 * i, 2 * i + 2, b + 2 * i + 2, b + 2 * i), (2 * i + 1, 2 * i + 3, b + 2 * i + 3, b + 2 * i + 1)]
        f2.append((2 * n, 2 * n + 1, b + 2 * n + 1, b + 2 * n)); me = bpy.data.meshes.new("ed"); me.from_pydata(v2, [], f2)
        pm = mat("#e6dcc4", .8, bump=.0); link(me, pm, parent=g, smooth=False)
    box(2 * W + .14, D + .14, .04, mat(cover, .5, bump=.2, scale=90), .02, loc=(0, 0, .015), parent=g)
    return g


def headphones(body, pad, metal, loc=(0, 0, 0), rot=(0, 0, 0), k=1, parent=None):
    """Навушники стоять: дуга в площині XZ, чашки знизу, вісь чашок — X."""
    g = group(loc, rot, k, parent); R = .92
    arc = [(R * math.cos(a), 0, .95 + R * 1.05 * math.sin(a)) for a in np.linspace(-.12, math.pi + .12, 18)]
    b = tube(arc, .10, body, parent=g); b.data.use_map_taper = False; b.scale = (1, 1.9, 1)
    tube([(x * .925, y, .95 + (z - .95) * .925) for x, y, z in arc[4:-4]], .085, pad, parent=g).scale = (1, 1.9, 1)
    for s in (-1, 1):
        tube([(s * R, 0, 1.05), (s * (R + .02), 0, .78)], .045, metal, parent=g)
        r = (0, s * 90, 0)
        lathe(rounded(.50, 0, .24, .11, 14), body, loc=(s * (R - .06), 0, .5), rot=r, parent=g)
        lathe([(.335, .235), (.345, .25), (.30, .262), (1e-4, .262)][::1], metal, loc=(s * (R - .06), 0, .5), rot=r, parent=g)
        pts = [(.31 + .15 * math.cos(a), -.11 + .12 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 28)]
        lathe(pts, pad, loc=(s * (R - .06), 0, .5), rot=r, parent=g)
        lathe(rounded(.33, -.08, .0, .01), mat("#141414", .9), loc=(s * (R - .06), 0, .5), rot=r, parent=g)
    return g


def vinyl(label, disc, loc=(0, 0, 0), rot=(0, 0, 0), R=1.3, parent=None, tex=None):
    g = group(loc, rot, 1, parent); pts = [(1e-4, 0), (R, 0), (R, .035)]
    for i in range(150):
        r = R - .05 - (R * .62 - .05) * i / 150; pts.append((r, .036 + (.0045 if i % 2 else 0) - (.004 if i % 30 < 2 else 0)))
    pts += [(R * .36, .036), (1e-4, .036)]
    lathe(pts, disc, n=160, parent=g); lathe(rounded(R * .34, .034, .046, .004), label, parent=g)
    lathe(rounded(.03, .04, .12, .015), mat("#d8d2c4", .2, 1), parent=g)
    return g


def brain(m, r=1.0, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, sub=7, depth=.13):
    """Дві півкулі; борозни — уздовж нульових ліній викривленого шуму."""
    g = group(loc, rot, 1, parent)
    for s in (-1, 1):
        off = Vector((3.1 * s, 1.7, 5.2 + s))
        def disp(d, off=off):
            p = d * 1.55 + off; w = noise.noise_vector(p * 1.1) * .8
            a = noise.noise(p * 1.45 + w); b = noise.noise(p * 2.3 - w + Vector((9, 2, 4)))
            v = min(abs(a) / .12, abs(b) / .07, 1.0)
            return -depth * (1 - v) ** 1.5 + .035 * noise.noise(d * 1.5 + off)
        o = ball(r, m, sub, disp, (.66, 1.0, .74), loc=(s * r * .035, 0, 0), parent=g)
        for q in o.data.vertices:
            if q.co.x * s < 0: q.co.x *= .04
            f = max(0, 1 - abs(q.co.x) / (.22 * r)); q.co.z -= .07 * r * f * f * (1 if q.co.z > 0 else 0)
            if q.co.z < 0: q.co.z *= .72
    def cb(d): return .04 * math.sin(24 * d.z + 3 * d.x)
    ball(r * .5, m, 6, cb, (.98, .62, .50), loc=(0, r * .62, -r * .50), parent=g)
    tube([(0, r * .22, -r * .40), (0, r * .28, -r * .72), (0, r * .34, -r * .98)], r * .14, m, parent=g)
    return g


def area(loc, to, size, power, color="#ffffff", sy=None):
    l = bpy.data.lights.new("a", "AREA"); l.size = size; l.energy = power; l.color = rgb(color)[:3]
    if sy: l.shape = "RECTANGLE"; l.size_y = sy
    o = bpy.data.objects.new("a", l); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o


def point(loc, power, color, r=.05, parent=None):
    l = bpy.data.lights.new("p", "POINT"); l.energy = power; l.color = rgb(color)[:3]; l.shadow_soft_size = r
    o = bpy.data.objects.new("p", l); sc.collection.objects.link(o); o.location = loc
    if parent: o.parent = parent
    return o


def shoot(name, cam, at, lens=50, w=900, h=900, samples=96, dof=None, ortho=None):
    c = bpy.data.cameras.new("c"); c.lens = lens; o = bpy.data.objects.new("c", c); sc.collection.objects.link(o); o.location = cam
    if ortho: c.type = "ORTHO"; c.ortho_scale = ortho
    o.rotation_euler = (Vector(at) - Vector(cam)).to_track_quat("-Z", "Y").to_euler(); sc.camera = o
    if dof: c.dof.use_dof = True; c.dof.focus_distance = (Vector(dof[0]) - Vector(cam)).length; c.dof.aperture_fstop = dof[1]
    q = float(os.environ.get("ART_Q", 1)); sc.render.resolution_x = int(w * q); sc.render.resolution_y = int(h * q); sc.cycles.samples = int(samples * (1 if q == 1 else .5))
    sc.render.filepath = f"{TMP}/{name}.png"; sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)
