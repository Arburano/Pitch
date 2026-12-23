"""ART_TMP=<тека> python scenes.py <сцена…> — рендер картинок для макетів Study v3 (Blender Cycles, пакет bpy)."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from kit import *
import kit

TXT_L = ["Перечитувати приємно: рядки знайомі, і здається, що ми їх знаємо. Але впізнавання і відтворення працюють по-різному.", "Пам’ять міцнішає тоді, коли доводиться згадувати, а не тоді, коли відповідь уже перед очима.", "Зусилля тут не перешкода, а сама робота. Тому після розділу варто закрити книгу й переказати його своїми словами."]
TXT_R = ["Те, чого не вдалося згадати, і є справжнім списком на повторення. Не весь розділ, а кілька місць у ньому.", "Другий прийом стосується часу. Ті самі пів години, розбиті на кілька днів, дають більше.", "Спробуйте сьогодні: один розділ, п’ять хвилин тиші й чистий аркуш."]


def lamp(loc, rot=(0, 0, 0), parent=None):
    """Бібліотечна лампа: латунь і зелене скло."""
    g = group(loc, rot, 1, parent); brass = mat("#c79a4a", .22, 1)
    lathe([(1e-4, 0), (.5, 0), (.52, .03), (.5, .07), (.36, .1), (.3, .15), (.12, .19), (.07, .26), (.055, .4), (.05, 1.3), (.075, 1.34), (.05, 1.38), (1e-4, 1.4)], brass, parent=g)
    tube([(0, 0, 1.36), (0, 0, 1.62), (0, .05, 1.86), (0, .25, 1.98), (0, .42, 1.93)], .035, brass, parent=g)
    L, n, q = .92, 48, 24; v, f = [], []
    for t, off in ((1, 0), (.93, 0)):
        for i in range(n + 1):
            u = -1 + 2 * i / n; e = (1 - abs(u) ** 7) ** .38
            for j in range(q + 1):
                a = math.pi * j / q; v.append((u * L * (1 if t == 1 else .97), math.cos(a) * .40 * t * (.55 + .45 * e), math.sin(a) * .42 * t * e))
    N = (n + 1) * (q + 1)
    for s in (0, 1):
        for i in range(n):
            for j in range(q):
                a = s * N + i * (q + 1) + j; w = (a, a + 1, a + q + 2, a + q + 1); f.append(w if s else w[::-1])
    me = bpy.data.meshes.new("sh"); me.from_pydata(v, [], f)
    sh = link(me, mat("#0c8f55", .12, coat=1, emit=.5, emit_color="#0fae62"), loc=(0, .42, 1.62), rot=(16, 0, 0), parent=g)
    tube([(-.6, .42, 1.76), (.6, .42, 1.76)], .055, mat("#fff0cf", .5, emit=16, emit_color="#ffcf86"), parent=g)
    tube([(.42, .1, 1.62), (.42, .06, 1.42), (.42, .06, 1.28)], .008, brass, parent=g); ball(.035, brass, 3, loc=(.42, .06, 1.26), parent=g)
    return g


def green_room(warm=1.0):
    reset("AgX", "AgX - Medium High Contrast", .9, ("#1f7a5a", .30))
    desk = mat("#125a40", .34, coat=.35, bump=.05, scale=6); box(30, 30, .2, desk, 0, loc=(0, 0, -.1))
    box(30, .2, 16, mat("#0f4a35", .75), 0, loc=(0, 5.2, 6))


def desk():
    green_room(); lamp((.95, 1.35, 0), (0, 0, -14))
    book(2.1, 2.9, .40, "#7a2a22", "The Time Machine", "#e9c46a", (-1.35, 1.55, 0), (0, 0, 98))
    book(1.95, 2.7, .34, "#123c5a", "Електроніка", "#e9c46a", (-1.30, 1.55, .40), (0, 0, 84))
    book(1.75, 2.45, .28, "#d8b25a", "Анатомія", "#3a2408", (-1.38, 1.52, .74), (0, 0, 101))
    open_book(page_tex("l", TXT_L, [1]), page_tex("r", TXT_R, []), "#0f5a3e", (.05, -.85, 0), (0, 0, 7), 1.05)
    tube([(1.72, -1.7, .05), (1.95, -.1, .05)], .05, mat("#e9b44c", .3, coat=.6)); area((-4, -4, 5), (0, 0, 0), 4, 60, "#9fe8c8")
    point((.9, .72, 1.52), 95, "#ffc67a", .25); area((3.5, -3.5, 5.5), (0, 0, 0), 2.5, 150, "#ffd9a0")
    shoot("green-desk", (-.35, -7.4, 5.4), (.02, .35, .62), 58, 1170, 1230, 110, dof=((0, -.6, .3), 3.2))


def tape():
    green_room(); disc = mat("#0b0d0c", .24, coat=.7); lab = mat("#e9b44c", .5)
    box(3.5, 3.5, .34, mat("#5a3218", .38, coat=.5, bump=.12, scale=9), .09, loc=(0, 0, .17)); lathe(rounded(1.42, .34, .40, .02), mat("#c79a4a", .25, 1))
    vinyl(lab, disc, (0, 0, .40), R=1.38); br = mat("#d9b26a", .2, 1)
    lathe(rounded(.2, .34, .56, .04), br, loc=(1.42, 1.38, 0)); tube([(1.42, 1.38, .62), (1.5, .6, .66), (1.36, -.25, .64), (.86, -.72, .54)], .035, br); box(.2, .32, .09, br, .03, loc=(.80, -.80, .50), rot=(0, 0, -44))
    ball(.1, br, 4, loc=(1.42, 1.38, .62))
    headphones(mat("#0f6b48", .3, coat=.8), mat("#2a1a10", .8), br, (-1.55, 1.75, .05), (0, 0, 28), 1.25)
    area((3.2, 2.4, 4.6), (0, 0, .4), 1.4, 330, "#ffc67a"); area((-5, -2, 4), (0, 0, 0), 4, 70, "#7fe0b8")
    shoot("green-song", (-1.0, -6.6, 6.2), (-.02, .28, .62), 58, 1170, 1050, 110, dof=((0, -.4, .4), 4))


def glass():
    green_room(); br = mat("#d9b26a", .2, 1); gl = mat("#e8fff4", .02, trans=1.0)
    prof = [(.52, .24), (.60, .5), (.58, .85), (.40, 1.15), (.12, 1.36), (.055, 1.46), (.12, 1.56), (.40, 1.77), (.58, 2.07), (.60, 2.42), (.52, 2.68)]
    from mathutils.geometry import interpolate_bezier
    P = []
    for i in range(len(prof) - 1):
        a, b = prof[max(i - 1, 0)], prof[min(i + 2, len(prof) - 1)]; p, q = prof[i], prof[i + 1]
        for t in np.linspace(0, 1, 8, endpoint=False):
            P.append(tuple(.5 * (2 * p[k] + (q[k] - a[k]) * t + (2 * a[k] - 5 * p[k] + 4 * q[k] - b[k]) * t * t + (3 * p[k] - a[k] - 3 * q[k] + b[k]) * t ** 3) for k in (0, 1)))
    lathe([(1e-4, .23)] + P + [(1e-4, 2.69)], gl); sand = mat("#f0b84e", .8, bump=.6, scale=160, emit=.12)
    lathe([(1e-4, .26), (.48, .26), (.55, .45), (.545, .62), (.3, .86), (1e-4, 1.02)], sand); lathe([(1e-4, 1.5), (.09, 1.6), (.36, 1.82), (.47, 1.98), (.2, 1.93), (1e-4, 1.9)], sand); tube([(0, 0, .98), (0, 0, 1.55)], .012, sand)
    for z in (0, 2.68): lathe(rounded(.86, z, z + .22, .07), br)
    for a in (40, 160, 280): t = math.radians(a); lathe([(1e-4, .2), (.05, .2), (.035, .5), (.055, 1.45), (.035, 2.4), (.05, 2.7), (1e-4, 2.7)], br, loc=(.72 * math.cos(t), .72 * math.sin(t), 0))
    brain(mat("#e7a99a", .42, coat=.5, sss=.25), .98, (-1.75, .5, 1.12), (6, 0, 68)); lathe([(1e-4, 0), (.6, 0), (.62, .05), (.2, .12), (.1, .3), (.24, .44), (1e-4, .46)], br, loc=(-1.75, .5, 0))
    area((2.6, 2.6, 4), (0, 0, 1), 1.2, 330, "#ffc67a"); area((-4, -4, 4), (0, 0, 1), 3, 120, "#a4f0d0")
    shoot("green-brain", (-.9, -7.8, 3.3), (-.85, 0, 1.2), 56, 1170, 960, 120)


# ── Колірні світи: один предмет, один насичений колір ──
def world(c, floor=None):
    reset("Khronos PBR Neutral", None, 0, (c, .75)); m = mat(floor or c, .55)
    v = [(-20, -14, 0), (20, -14, 0)]; pts = [(-14, 0)] + [(3 + 3 * math.sin(a), 3 - 3 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 20)] + [(6, 20)]
    vs = [(x, y, z) for y, z in pts for x in (-20, 20)]; me = bpy.data.meshes.new("cyc"); me.from_pydata(vs, [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(pts) - 1)]); link(me, m)
    area((-4.5, -4, 6), (0, 0, 1), 2.4, 620); area((5, -2, 3), (0, 0, 1), 3, 160); area((0, 3, 7), (0, 0, 0), 4, 200)


def pop_books():
    world("#2f62ff"); y = 0
    for (c, w, d, h, r, t, i) in [("#1b3fd6", 2.3, 3.0, .5, 8, "Електроніка", "#ffffff"), ("#5b8bff", 2.1, 2.8, .42, -10, "Анатомія", "#ffffff"), ("#f4f6ff", 1.95, 2.6, .36, 14, "Психологія", "#1b3fd6"), ("#ffd23e", 1.7, 2.3, .3, -4, "English", "#1b2a80")]:
        book(w, d, h, c, t, i, (.2, 0, y), (0, 0, r + 62), rough=.28, coat=.7, lines=False, bump=0); y += h + .004
    g = open_book(page_tex("l2", TXT_L, [1], "#ffffff", "#1b2a80", "#ffd23e"), page_tex("r2", TXT_R, [], "#ffffff", "#1b2a80"), "#ffd23e", (.05, -.1, y + .05), (12, 0, -14), .82)
    shoot("pop-books", (-.4, -9.2, 4.6), (.05, 0, 1.08), 76, 1170, 1170, 90)


def pop_song():
    world("#ff4f38"); headphones(mat("#ff3a22", .18, coat=1), mat("#ffe9df", .7), mat("#ffd23e", .2, coat=1), (-.1, 0, .06), (-8, 0, 24), 1.65)
    vinyl(mat("#ffd23e", .3, coat=.6), mat("#7d0f06", .2, coat=1), (1.15, 1.1, 1.32), (74, 0, -18), 1.34)
    for x, y, r, c in [(-2.1, -.8, .26, "#ffd23e"), (2.25, -.7, .18, "#ffe9df"), (-2.35, .6, .15, "#ff8f7d")]: ball(r, mat(c, .2, coat=1), 5, loc=(x, y, r))
    shoot("pop-song", (0, -9.4, 3.6), (0, 0, 1.45), 62, 1170, 1170, 90)


def pop_brain():
    world("#ffc21a"); brain(mat("#ff7ab8", .22, coat=1, sss=.15), 1.5, (0, .1, 1.72), (6, 0, 66), depth=.12)
    for x, y, r, c in [(-2.0, -.9, .32, "#ff4f38"), (2.1, -.6, .24, "#2f62ff"), (1.65, -1.5, .15, "#ffffff")]: ball(r, mat(c, .2, coat=1), 5, loc=(x, y, r))
    shoot("pop-brain", (0, -9.4, 3.8), (0, 0, 1.4), 64, 1170, 1050, 90)


# ── Темні світи: той самий колір, але вночі. Світло йде ззаду, тому видно контур предмета ──
def night(c, rim, key=1.0, at=1.1):
    reset("AgX", "AgX - Medium High Contrast", .5, (c, .55)); m = mat(c, .8)
    pts = [(-14, 0)] + [(3 + 3 * math.sin(a), 3 - 3 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 20)] + [(6, 20)]
    vs = [(x, y, z) for y, z in pts for x in (-20, 20)]; me = bpy.data.meshes.new("cyc"); me.from_pydata(vs, [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(pts) - 1)]); link(me, m)
    area((-3.6, -4.2, 5.2), (0, 0, at), 2.2, 300 * key, "#fff4ea"); area((4.6, 2.6, 3.6), (0, 0, at), 1.6, 520, rim); area((-4.8, 2.4, 2.6), (0, 0, at), 1.4, 260, rim); area((0, 3.6, 6.5), (0, 0, 0), 2.2, 160, rim)


def dark_books():
    night("#0b1250", "#7f95ff"); y = 0
    for (c, w, d, h, r, t, i) in [("#2036c8", 2.3, 3.0, .5, 8, "Електроніка", "#dfe5ff"), ("#3c62f0", 2.1, 2.8, .42, -10, "Анатомія", "#dfe5ff"), ("#dfe3f5", 1.95, 2.6, .36, 14, "Психологія", "#1b3fd6"), ("#f5bf2a", 1.7, 2.3, .3, -4, "English", "#1b2a80")]:
        book(w, d, h, c, t, i, (.2, 0, y), (0, 0, r + 62), rough=.32, coat=.6, lines=False, bump=0); y += h + .004
    open_book(page_tex("l2", TXT_L, [1], "#f4f2ea", "#1b2a80", "#ffd23e"), page_tex("r2", TXT_R, [], "#f4f2ea", "#1b2a80"), "#f5bf2a", (.05, -.1, y + .05), (12, 0, -14), .82)
    shoot("dark-books", (-.4, -9.2, 4.6), (.05, 0, 1.08), 76, 1170, 1170, 96)


def dark_song():
    night("#4a0a0c", "#ff8a6a"); headphones(mat("#ef2f1c", .2, coat=1), mat("#f3cfc0", .7), mat("#f5bf2a", .22, coat=1), (-.1, 0, .06), (-8, 0, 24), 1.65)
    vinyl(mat("#f5bf2a", .3, coat=.6), mat("#1c0506", .22, coat=1), (1.15, 1.1, 1.32), (74, 0, -18), 1.34)
    shoot("dark-song", (0, -9.4, 3.6), (0, 0, 1.45), 62, 1170, 1170, 96)


def dark_brain():
    night("#4a2703", "#ffc060"); brain(mat("#f2609f", .25, coat=1, sss=.15), 1.5, (0, .1, 1.72), (6, 0, 66), depth=.12)
    for x, y, r, c in [(-2.0, -.9, .32, "#ef3a26"), (2.1, -.6, .24, "#2f55e8")]: ball(r, mat(c, .2, coat=1), 5, loc=(x, y, r))
    shoot("dark-brain", (0, -9.4, 3.8), (0, 0, 1.4), 64, 1170, 1050, 96)


def dark_courses():
    """Шари моделі, що лягають у відеокарту: курс про LLM, а разом із ним електроніка."""
    night("#04301f", "#7dffc4"); g = group((0, 0, .3), (0, 0, 38)); gold = mat("#f0c040", .22, 1)
    box(3.5, 3.5, .16, mat("#0b5a3c", .4, coat=.5), .05, parent=g); box(2.5, 2.5, .22, mat("#10151a", .35, coat=.7), .05, loc=(0, 0, .18), parent=g)
    for i in range(9):
        a = -1.2 + i * .3
        for x, y, w, d in [(a, -1.5, .15, .34), (a, 1.5, .15, .34), (-1.5, a, .34, .15), (1.5, a, .34, .15)]: box(w, d, .05, gold, .012, loc=(x, y, .10), parent=g)
    for i, c in enumerate(["#12b877", "#19d48b", "#f1eee6", "#ffd23e"]):
        box(2.1, 2.1, .24, mat(c, .24, coat=.9), .07, 7, loc=(0, 0, .66 + i * .52), rot=(0, 0, i * 5), parent=g)
    shoot("dark-courses", (0, -9.4, 6.2), (0, 0, 1.28), 62, 1170, 1170, 96)


# ── Тонка версія: один предмет, матовий, майже без тла ──
def hush(c, rim, at=1.2, key=.75):
    reset("AgX", "AgX - Medium High Contrast", .45, (c, .30)); m = mat(c, .85)
    box(60, 60, .1, m, 0, loc=(0, 0, -.05)); box(60, .1, 40, m, 0, loc=(0, 11, 10))
    area((-3.4, -3.2, 5.4), (0, 0, at), 2.8, 230 * key, "#fff2e6"); area((3.8, 3.0, 3.4), (0, 0, at), .9, 420, rim); area((-4.2, 3.2, 3.0), (0, 0, at), .7, 170, rim)


def fine_book():
    hush("#070a24", "#8fa3ff", .6)
    open_book(page_tex("l3", TXT_L, [1], "#efece4", "#23264a", "#8ea2ff"), page_tex("r3", TXT_R, [], "#efece4", "#23264a"), "#2742e0", (0, 0, .42), (26, 0, -20), 1.12, lift=1.25)
    tube([(.02, -1.02, .22), (.10, -1.35, .10), (.05, -1.62, .02)], .012, mat("#f0b429", .4))
    shoot("fine-book", (0, -9, 4.2), (0, 0, .62), 74, 1170, 1050, 110)


def slim_phones(body, pad, metal, rot, k):
    g = group((0, 0, .04), rot, k); R = .86
    arc = [(R * math.cos(a), 0, 1.02 + R * 1.16 * math.sin(a)) for a in np.linspace(-.05, math.pi + .05, 20)]
    tube(arc, .026, metal, parent=g); tube([(x * .955, y, 1.02 + (z - 1.02) * .955) for x, y, z in arc[5:-5]], .042, pad, parent=g).scale = (1, 2.2, 1)
    for s in (-1, 1):
        tube([(s * R, 0, 1.05), (s * (R + .005), 0, .5)], .026, metal, parent=g); r = (0, s * 90, 0); o = (s * (R - .10), 0, .47)
        lathe(rounded(.43, 0, .13, .055, 12), body, loc=o, rot=r, parent=g); lathe([(.375, .128), (.385, .137), (.395, .128)], metal, loc=o, rot=r, parent=g)
        lathe([(.285 + .115 * math.cos(a), -.075 + .085 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 28)], pad, loc=o, rot=r, parent=g); lathe(rounded(.30, -.05, .0, .01), mat("#100506", .9), loc=o, rot=r, parent=g)
    return g


def fine_song():
    hush("#1c0507", "#ff9c80", 1.4); slim_phones(mat("#d92a1a", .42, coat=.25), mat("#3a1512", .8), mat("#e8c9a8", .22, 1), (-6, 0, 30), 1.75)
    shoot("fine-song", (0, -9.4, 2.9), (0, 0, 1.72), 64, 1170, 1170, 110)


def fine_brain():
    hush("#1a1003", "#ffc873", 1.5); brain(mat("#e6d3b6", .5, coat=.15, sss=.15), 1.35, (0, .1, 1.75), (6, 0, 66), depth=.10)
    shoot("fine-brain", (0, -9.4, 3.2), (0, 0, 1.55), 66, 1170, 1050, 110)


# ── Острів знань на заході сонця ──
def island(shots):
    reset("AgX", "AgX - Punchy", .75, ("#ffb494", .85)); R = 3.5
    grass = mat("#6cc46a", .85, bump=.3, scale=14, sheen=.4); rock = mat("#b0705a", .9, bump=.5, scale=5); sand = mat("#f1c99a", .9)
    def edge(a): return R * (1 + .07 * math.sin(3 * a + .6) + .045 * math.sin(5 * a + 2))
    def slab(z0, z1, k, m, b=.14):
        n = 120; v = [(0, 0, z0)]; rows = [(k * .97, z0), (k, z0 + b), (k, z1 - b), (k * .985, z1 - b * .3), (k * .955, z1)]
        for s, z in rows: v += [(edge(2 * math.pi * j / n) * s * math.cos(2 * math.pi * j / n), edge(2 * math.pi * j / n) * s * math.sin(2 * math.pi * j / n), z) for j in range(n)]
        v.append((0, 0, z1)); f = [(0, 1 + (j + 1) % n, 1 + j) for j in range(n)]
        for i in range(len(rows) - 1): f += [(1 + i * n + j, 1 + i * n + (j + 1) % n, 1 + (i + 1) * n + (j + 1) % n, 1 + (i + 1) * n + j) for j in range(n)]
        f += [(1 + (len(rows) - 1) * n + j, 1 + (len(rows) - 1) * n + (j + 1) % n, len(v) - 1) for j in range(n)]
        me = bpy.data.meshes.new("i"); me.from_pydata(v, [], f); link(me, m)
    slab(-.32, 0, 1, grass); slab(-.62, -.28, .96, sand, .08); slab(-1.3, -.56, .84, rock, .22); slab(-1.9, -1.2, .58, rock, .25); slab(-2.4, -1.8, .3, rock, .2)
    glow = mat("#ffd98a", .5, emit=7, emit_color="#ffb95a"); white = mat("#fff4e6", .6)
    # Бібліотека: будинок зі складених книжок, дах — розгорнута книга
    g = group((-1.35, .75, 0), (0, 0, 28)); z = 0
    for c, w, d, h, r in [("#d8472f", 1.75, 2.1, .34, 0), ("#f3e3c8", 1.62, 1.95, .30, 3), ("#2d6d8f", 1.66, 2.0, .34, -3), ("#f0a63a", 1.55, 1.88, .30, 2)]:
        book(w, d, h, c, loc=(0, 0, z), rot=(0, 0, r - 90), parent=g, bump=0, rough=.6); z += h
    for s in (-1, 1):
        r = box(1.35, 1.85, .07, mat("#c23b27", .6), .02, loc=(0, s * .52, z + .30), rot=(s * -33, 0, 0), parent=g); r.rotation_euler = (math.radians(-s * 33), 0, 0); r.scale = (1.42, .68, 1)
        box(1.8, 1.16, .05, white, .01, loc=(0, s * .49, z + .24), rot=(-s * 33, 0, 0), parent=g)
    pr = bpy.data.meshes.new("pr"); pr.from_pydata([(x, y, q) for x in (-.8, .8) for y, q in ((-.9, z), (.9, z), (0, z + .60))], [], [(0, 2, 1), (3, 4, 5)]); link(pr, white, parent=g, smooth=False)
    box(.42, .05, .74, mat("#5b2f22", .6), .02, loc=(0, -.92, .37), parent=g); ball(.03, glow, 3, loc=(.13, -.96, .37), parent=g)
    for x in (-.62, .62): box(.34, .05, .36, glow, .02, loc=(x, -.92, .66), parent=g)
    lathe(rounded(.15, 0, .03, .01), glow, loc=(.8, 0, z + .28), rot=(0, 90, 0), parent=g)
    # Сцена для пісень: платівка й навушники-арка
    s = group((1.55, .35, 0), (0, 0, -24)); lathe(rounded(1.12, 0, .2, .05), mat("#7b3fa0", .45, coat=.4), parent=s); vinyl(mat("#ffcf5a", .4), mat("#1d1420", .25, coat=.8), (0, 0, .2), R=1.0, parent=s)
    headphones(mat("#ff6b4a", .3, coat=.8), mat("#3a1d3c", .8), mat("#ffd98a", .25, 1), (0, .22, .2), (0, 0, 0), .92, s)
    # Мозок-обсерваторія
    b = group((.05, 2.05, 0)); lathe([(1e-4, 0), (.8, 0), (.74, .5), (.78, .56), (1e-4, .56)], white, parent=b); brain(mat("#ff93a8", .4, coat=.5, sss=.2), .92, (0, 0, 1.25), (0, 0, 60), b, 6)
    # Маяк — перевірка здібностей
    l = group((2.55, -1.5, 0)); lathe([(1e-4, 0), (.36, 0), (.33, .5), (1e-4, .5)], white, parent=l); lathe([(.33, .5), (.29, .95)], mat("#d8472f", .5), parent=l); lathe([(.29, .95), (.25, 1.4)], white, parent=l); lathe(rounded(.34, 1.4, 1.47, .02), mat("#5b2f22", .5), parent=l)
    lathe(rounded(.18, 1.47, 1.75, .03), glow, parent=l); lathe([(.27, 1.75), (.14, 1.95), (1e-4, 2.02)], mat("#d8472f", .5), parent=l)
    # Дерева — теми: кулясті крони різного розміру
    rng = np.random.default_rng(4); greens = ["#3f9a5b", "#6fbf62", "#2f7f5c", "#f0a63a", "#e9705a"]
    for i, (x, y, k) in enumerate([(-2.75, -.6, 1), (-2.5, 1.9, 1.15), (-1.75, -1.55, .8), (-2.35, -1.35, .55), (.95, -2.2, .7), (1.45, -2.45, .5), (2.75, 1.25, .95), (1.5, 2.35, .8), (-1.05, 2.65, .7), (.1, -1.0, .45), (-.55, -2.6, .6), (3.0, -.4, .5)]):
        t = group((x, y, 0), k=k); lathe([(1e-4, 0), (.08, 0), (.055, .6), (1e-4, .6)], mat("#7a4a34", .8), parent=t); c = mat(greens[i % 5], .8, bump=.5, scale=9, sheen=.5)
        for q in range(4): a = q * 1.9; ball(.34 - .03 * q, c, 4, loc=(.17 * math.cos(a) * (q > 0), .17 * math.sin(a) * (q > 0), .78 + .13 * q), parent=t)
    # Стежка й ліхтарі
    for i in range(15):
        t = i / 14; x = -.85 + 3.1 * t; y = -.45 - .95 * math.sin(math.pi * t * .9) - .25 * t; lathe(rounded(.16 + .03 * rng.random(), -.01, .035, .015), sand, n=24, loc=(x, y, .004 * i))
    for x, y in [(-.35, -1.15), (.85, -1.75), (1.9, -1.2)]: lathe([(1e-4, 0), (.025, 0), (.02, .5), (1e-4, .5)], mat("#5b2f22", .5), loc=(x, y, 0)); ball(.075, glow, 3, loc=(x, y, .55)); point((x, y, .72), 5, "#ffb95a", .08)
    # Хмари
    cl = mat("#fff6f0", .95, emit=.22, emit_color="#ffd0c0")
    for x, y, zc, k in [(-3.9, -1.4, -1.25, 1.1), (3.8, -.9, -1.6, 1.2), (.4, -3.4, -2.1, 1.0), (-3.2, 3.2, 2.6, .9), (4.3, 3.0, 1.6, 1.0)]:
        for q in range(6): ball(k * (.55 - .06 * abs(q - 2.3)), cl, 4, loc=(x + (q - 2.5) * .42 * k, y + .2 * math.sin(q * 2), zc + .16 * math.cos(q * 1.7) * k))
    sun = bpy.data.lights.new("s", "SUN"); sun.energy = 4.2; sun.angle = .06; sun.color = rgb("#ffb27a")[:3]; so = bpy.data.objects.new("s", sun); kit.sc.collection.objects.link(so); so.rotation_euler = (math.radians(58), 0, math.radians(-52))
    area((5, -6, 5), (0, 0, 0), 5, 260, "#ff7aa8")
    # Небо-градієнт — площина позаду
    im = Image.new("RGB", (8, 512))
    stops = [(0, "#40205f"), (.35, "#a43b78"), (.62, "#f0695f"), (.85, "#ffb173"), (1, "#ffcf94")]
    for y in range(512):
        t = y / 511; i = max(j for j in range(len(stops) - 1) if stops[j][0] <= t); a, b2 = stops[i], stops[i + 1]; u = (t - a[0]) / (b2[0] - a[0])
        for x in range(8): im.putpixel((x, y), tuple(int(p + (r - p) * u) for p, r in zip(rgb8(a[1]), rgb8(b2[1]))))
    im.save(f"{TMP}/sky.png"); kit.sc.render.film_transparent = True
    cam = {"island": ((-1.6, -11.5, 8.6), (0, .1, -.1), 52, 1170, 1230), "island-wide": ((-1.6, -11.5, 7.4), (0, .15, .35), 40, 1560, 1100), "island-song": ((.2, -5.6, 3.3), (1.45, .4, .95), 50, 1170, 1050), "island-lib": ((-3.4, -4.6, 2.9), (-1.35, .7, .95), 46, 1170, 780), "island-brain": ((.45, -4.4, 3.0), (.02, 2.05, 1.25), 74, 1170, 960)}
    for n in shots: c, a, le, w, h = cam[n]; shoot(n, c, a, le, w, h, 90)


ALL = {"desk": desk, "tape": tape, "glass": glass, "pop_books": pop_books, "pop_song": pop_song, "pop_brain": pop_brain, "dark_books": dark_books, "dark_song": dark_song, "dark_brain": dark_brain, "dark_courses": dark_courses, "fine_book": fine_book, "fine_song": fine_song, "fine_brain": fine_brain}
for n in sys.argv[1:]:
    if n.startswith("island"): island(n.split(":")[1].split(","))
    else: ALL[n]()
