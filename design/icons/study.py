"""Варіанти іконки Study: 3D-предмет на темному тлі. ART_TMP=<тека> python design/icons/study.py [сцени…]"""
import math, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../study/v3/art"))
from kit import *  # noqa: F403
from kit import TMP

BLUE, RED, YELLOW, PAPER = "#2f55f5", "#ef3a26", "#f5bf2a", "#f1eee6"


def dark(c="#101319", rim="#9fb4ff", at=.9, key=1.0):
    """Темна кімната без видимого горизонту; світло спереду м'яке, контур — ззаду."""
    reset("AgX", "AgX - Medium High Contrast", .5, (c, .5)); m = mat(c, .95); m.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0
    box(60, 60, .1, m, 0, loc=(0, 0, -.05)); box(60, .1, 60, m, 0, loc=(0, 14, 10))
    area((-3.4, -4.4, 6), (0, 0, at), 2.6, 330 * key, "#fff4ea"); area((4.4, 2.8, 4), (0, 0, at), 1.4, 480, rim); area((-4.6, 2.6, 3), (0, 0, at), 1.2, 240, rim)


def lines(name, paper=PAPER, ink="#b9b5aa", mark=None):
    im = Image.new("RGB", (900, 1240), rgb8(paper)); q = ImageDraw.Draw(im)
    for i in range(9):
        y = 150 + i * 112; w = 700 if i % 4 != 3 else 430
        q.rounded_rectangle((100, y, 100 + w, y + 34), 17, fill=rgb8(mark if mark and i in (3, 4) else ink))
    f = f"{TMP}/tex/{name}.png"; im.save(f); return f


def shot(name, cam, at, lens): shoot(name, cam, at, lens, 768, 768, 64)


def book_open():
    dark(at=.6); open_book(lines("a"), lines("b", mark=YELLOW), BLUE, (0, 0, .62), (30, 0, -24), 1.14, lift=1.9)
    shot("1-book", (0, -9, 5.4), (0, .05, .84), 82)


def stack():
    y = 0
    for c, w, d, h, r in [(BLUE, 2.3, 2.9, .56, 68), (RED, 2.1, 2.6, .5, 54), (YELLOW, 1.85, 2.3, .44, 74)]:
        book(w, d, h, c, "", loc=(0, 0, y), rot=(0, 0, r), rough=.3, coat=.6, bump=0); y += h + .004


def books():
    dark(at=.8); stack()
    shot("2-stack", (0, -9.2, 4.4), (0, 0, .72), 84)


def study():
    """Вибрана іконка: стос на прозорому тлі з м'якою тінню; тло й розмір — у scales.mjs."""
    import bpy
    dark(at=.8); room = list(bpy.context.scene.collection.objects)
    floor, wall = [o for o in room if o.type == "MESH"][:2]
    bpy.data.objects.remove(wall); floor.is_shadow_catcher = True
    sc = bpy.context.scene; sc.render.film_transparent = True; sc.render.image_settings.color_mode = "RGBA"
    stack(); shoot("study", (0, -9.2, 4.4), (0, 0, .72), 84, 1024, 1024, 96)


def mind():
    dark(at=1.6); brain(mat("#f27a9c", .36, coat=.5, sss=.15), 1.45, (0, 0, 1.6), (4, 0, 64), depth=.13)
    shot("3-brain", (0, -9.4, 3.2), (0, 0, 1.5), 84)


def rings():
    dark("#090a0d", at=1.7); m = 2 * math.pi
    for r, c, part in [(1.42, BLUE, .8), (1.0, RED, .62), (.58, YELLOW, .72)]:
        def arc(t0, t1): return [(r * math.sin(a), 0, 1.8 + r * math.cos(a)) for a in np.linspace(t0, t1, 40)]
        tube(arc(0, m * .999), .165, mat("#1d2129", .5, coat=.3)); g = tube(arc(0, m * part), .172, mat(c, .22, coat=1)); g.location.y = -.03
        for t in (0, m * part): ball(.172, mat(c, .22, coat=1), 4, loc=(r * math.sin(t), -.03, 1.8 + r * math.cos(t)))
    shot("4-rings", (-1.6, -9.4, 3.3), (0, 0, 1.76), 84)


def bulb():
    dark("#0a0a0c", "#ffd9a0", 1.6, .7); glass = mat("#ffffff", .02, trans=1); g = group((0, 0, .1), (0, 14, 0), 1.08)
    prof = [(.36, .95), (.40, 1.1), (.62, 1.42), (.82, 1.78), (.88, 2.12), (.80, 2.5), (.58, 2.8), (.28, 2.96), (.001, 3.0)]
    lathe(prof, glass, parent=g)
    lathe([(.001, .22), (.2, .24), (.3, .36)] + [(.36 + .03 * math.sin(i * 1.57), .36 + i * .035) for i in range(17)] + [(.36, .97), (.001, .97)], mat("#c9ccd2", .22, 1), parent=g)
    glow = mat("#ffcf6a", .4, emit=7, emit_color="#ffb52e"); s = [(-.26, 0, 1.75), (-.2, 0, 2.2), (-.1, 0, 1.95), (0, 0, 2.28), (.1, 0, 1.95), (.2, 0, 2.2), (.26, 0, 1.75)]
    tube(s, .034, glow, parent=g)
    for x in (-.26, .26): tube([(x * .4, 0, .98), (x, 0, 1.76)], .014, mat("#8d9096", .3, 1), parent=g)
    point((0, 0, 2.0), 24, "#ffbe55", .02, g); shot("5-bulb", (0, -9.4, 3.0), (.12, 0, 1.78), 84)


def phones():
    dark(at=1.3); book(1.75, 2.35, .6, BLUE, "", loc=(0, .1, .02), rot=(0, 0, 82), rough=.3, coat=.6, bump=0)
    headphones(mat(PAPER, .28, coat=.6), mat("#23262e", .8), mat(RED, .25, coat=1), (0, -.1, .62), (-8, 0, 22), 1.12)
    shot("6-phones", (0, -9.4, 3.6), (0, 0, 1.36), 80)


SCENES = {f.__name__: f for f in (study, book_open, books, mind, rings, bulb, phones)}
for n in sys.argv[1:] or SCENES: SCENES[n]()
