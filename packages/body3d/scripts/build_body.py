"""Build body.glb + parts.json: muscles, tendons and bones with a skeleton rig.

Source: BodyParts3D 3.0 (obj_99), (c) The Database Center for Life Science, CC BY 4.0.
https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/BodyParts3D_3.0_obj_99.zip
sha256 5ca7f9c4e1663174dfedc8d5a4e8f7efdc7779fd3df307c2c85a4f768ccc5edc

  pip install numpy scipy fast-simplification
  python build_body.py <dir with FMA*.obj> <parts_list_e.txt> <conventional_part_of.txt> <out dir>

Model space: metres, +Y up, +Z front, +X the figure's left, floor at Y = 0.
"""

import collections
import json
import os
import re
import struct
import sys
from concurrent.futures import ProcessPoolExecutor

import fast_simplification
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.spatial import cKDTree

OBJ, PARTS, PART_OF, OUT = sys.argv[1:5]
MM2_PER_TRI = {"muscle": 48.0, "bone": 48.0}
ORD = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split()
FINGERS = {"index": 2, "middle": 3, "ring": 4, "little": 5, "thumb": 1}


# ---------------------------------------------------------------- source files
def read_names():
    names, kids = {}, collections.defaultdict(list)
    for line in open(PART_OF, encoding="utf8").read().split("\n")[1:]:
        p = line.split("\t")
        if len(p) >= 4:
            kids[p[0]].append(p[2])
            names[p[0]], names[p[2]] = p[1], p[3]
    for line in open(PARTS, encoding="utf8").read().split("\n")[1:]:
        p = line.split("\t")
        if len(p) > 1:
            names[p[0]] = p[1].strip('"')
    return names, kids


def leaves(root, kids, have):
    seen, stack, out = set(), [root], set()
    while stack:
        x = stack.pop()
        if x in seen:
            continue
        seen.add(x)
        if x in have:
            out.add(x)
        stack += kids[x]
    return out


def load(args):
    """Read one OBJ, weld its vertices, simplify it by surface area."""
    fma, kind = args
    v, f = [], []
    for line in open(f"{OBJ}/{fma}.obj"):
        if line.startswith("v "):
            v.append(line.split()[1:4])
        elif line.startswith("f "):
            f.append([int(t.split("/")[0]) for t in line.split()[1:4]])
    v = np.array(v, float)
    f = np.array(f, int) - 1
    v = np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1) / 1000
    u, inv = np.unique(np.round(v, 5), axis=0, return_inverse=True)
    f = inv.reshape(-1)[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    area = np.linalg.norm(np.cross(u[f[:, 1]] - u[f[:, 0]], u[f[:, 2]] - u[f[:, 0]]), axis=1).sum() / 2
    target = int(max(70, area * 1e6 / MM2_PER_TRI[kind]))
    if len(f) > target:
        u, f = fast_simplification.simplify(
            u.astype(np.float32), f.astype(np.int32), target_count=target, agg=4
        )
    used = np.unique(f)
    remap = np.full(len(u), -1)
    remap[used] = np.arange(len(used))
    return fma, np.asarray(u, float)[used], remap[f]


# ---------------------------------------------------------------- classification
GROUPS = [
    ("chest", r"pectoralis m"),
    ("delts", r"deltoid"),
    ("biceps", r"biceps brachii|brachialis|coracobrachialis"),
    ("triceps", r"triceps brachii|anconeus"),
    ("abs", r"rectus abdominis|pyramidalis|linea alba"),
    ("obliques", r"(external|internal) oblique|transversus abdominis"),
    ("traps", r"trapezius|rhomboid|levator scapulae"),
    ("lats", r"latissimus|teres major"),
    ("lowerback", r"quadratus lumborum|(iliocostalis|longissimus|spinalis|semispinalis) (lumborum|thoracis)|multifidus|lumbar"),
    ("glutes", r"gluteus|tensor fasciae|iliotibial"),
    ("quads", r"rectus femoris|vastus|sartorius"),
    ("adductors", r"^adductor (brevis|longus|magnus|minimus)|gracilis|pectineus"),
    ("hamstrings", r"biceps femoris|semitendinosus|semimembranosus"),
    ("calves", r"gastrocnemius|soleus|plantaris|calcaneal tendon"),
    ("forearms", r"carpi|brachioradialis|pronator|supinator|palmaris|flexor digitorum (super|prof)|flexor pollicis|extensor (digitorum$|digiti|indicis|pollicis)|abductor pollicis longus"),
]
TENDON = r"tendon|tract|ligament|retinaculum|aponeurosis|linea alba|membrane|arch of levator"
SOFT = r"disk|cartilage"
SKIP = r"gingiva|eyeball|sphincter|puborectalis|coccygeus|levator ani|tendinous arch"


def base_name(n):
    return re.sub(r"\s+", " ", re.sub(r"\b(left|right)\b", "", n)).strip()


def side_of(n, v):
    if re.search(r"\bleft\b", n):
        return "l"
    if re.search(r"\bright\b", n):
        return "r"
    return "c"


# ---------------------------------------------------------------- joints
def sphere(points):
    a = np.c_[2 * points, np.ones(len(points))]
    s = np.linalg.lstsq(a, (points**2).sum(1), rcond=None)[0]
    return s[:3]


def rigid_joint(base, side):
    """The joint that a bone follows."""
    s = "_" + side
    m = re.match(r"(\w+) (thoracic|lumbar|cervical) vertebra", base)
    if m:
        return m[2][0].upper() + str(ORD.index(m[1]) + 1)
    if base == "atlas":
        return "C1"
    if base == "axis":
        return "C2"
    m = re.match(r"intervertebral disk of (?:(\w+) (thoracic|lumbar|cervical) vertebra|axis)", base)
    if m:
        return m[2][0].upper() + str(ORD.index(m[1]) + 1) if m[1] else "C2"
    m = re.match(r"(\w+) rib$", base)
    if m:
        return "T" + str(ORD.index(m[1]) + 1)
    if re.search(r"sacrum|hip bone", base):
        return "pelvis"
    if "clavicle" in base:
        return "clavicle" + s
    if "scapula" in base:
        return "scapula" + s
    if base == "humerus":
        return "humerus" + s
    if base == "ulna" or "membrane of forearm" in base:
        return "ulna" + s
    if base == "radius":
        return "radius" + s
    if base in ("femur",):
        return "femur" + s
    if base in ("tibia", "fibula", "patella") or "membrane of leg" in base:
        return "tibia" + s
    if "toe" in base:
        return "toes" + s
    if re.search(r"talus|calcaneus|navicular|cuboid|cuneiform|metatarsal|sesamoid|plantar", base):
        return "foot" + s
    m = re.match(r"(proximal|middle|distal) phalanx of (\w+)", base)
    if m:
        return f"f{FINGERS[m[2]]}{'a' if m[1] == 'proximal' else 'b'}{s}"
    if re.search(r"metacarpal", base):
        return "hand" + s
    if re.search(r"scaphoid|lunate|triquetral|pisiform|trapez|capitate|hamate", base):
        return "hand" + s
    if re.search(r"sternum|manubrium|xiphoid|costal", base):
        return "sternum"
    if "hyoid" in base:
        return "C3"
    return "head"


def find_joints(bones):
    """name -> (parent, position). `bones`: (base, side) -> vertices."""
    j = {}
    get = lambda b, s="c": bones[(b, s)]
    y = lambda v: v[:, 1]
    sac = get("sacrum")
    hips = {}
    for s in "lr":
        fem, sg = get("femur", s), 1 if s == "l" else -1
        top = fem[y(fem) > y(fem).max() - 0.07]
        medial = top[np.argmin(top[:, 0] * sg)]
        head = top[np.linalg.norm(top - medial, axis=1) < 0.03]
        hips[s] = sphere(head)
    j["pelvis"] = (None, (hips["l"] + hips["r"]) / 2)
    parent = "pelvis"
    chain = [("lumbar", "L", 5), ("thoracic", "T", 12), ("cervical", "C", 7)]
    top_of = sac[y(sac) > y(sac).max() - 0.01].mean(0)
    for kind, k, n in chain:
        for i in range(n, 0, -1):
            nm = "atlas" if (k, i) == ("C", 1) else "axis" if (k, i) == ("C", 2) else f"{ORD[i-1]} {kind} vertebra"
            disk = "intervertebral disk of axis" if (k, i) == ("C", 2) else f"intervertebral disk of {ORD[i-1]} {kind} vertebra"
            v = get(nm)
            if ("%s" % disk, "c") in bones:
                d = get(disk)
                pos = d.mean(0)
            else:
                body = v[v[:, 2] > np.quantile(v[:, 2], 0.6)]
                pos = np.array([v[:, 0].mean(), y(body).min(), body[:, 2].mean()])
            j[f"{k}{i}"] = (parent, pos)
            parent = f"{k}{i}"
    atlas = get("atlas")
    j["head"] = ("C1", np.array([0, y(atlas).max() - 0.004, atlas[:, 2].mean()]))
    for s in "lr":
        sg = 1 if s == "l" else -1
        S = "_" + s
        cl = get("clavicle", s)
        j["clavicle" + S] = ("T3", cl[cl[:, 0] * sg < (cl[:, 0] * sg).min() + 0.012].mean(0))
        j["scapula" + S] = ("clavicle" + S, cl[cl[:, 0] * sg > (cl[:, 0] * sg).max() - 0.012].mean(0))
        hu = get("humerus", s)
        top = hu[y(hu) > y(hu).max() - 0.05]
        med = top[np.argmin(top[:, 0] * sg)]
        j["humerus" + S] = ("scapula" + S, sphere(top[np.linalg.norm(top - med, axis=1) < 0.026]))
        low = hu[y(hu) < y(hu).min() + 0.022]
        j["ulna" + S] = ("humerus" + S, (low.min(0) + low.max(0)) / 2)
        ra = get("radius", s)
        rh = ra[y(ra) > y(ra).max() - 0.015].mean(0)
        j["radius" + S] = ("ulna" + S, rh)
        lu = np.concatenate([get("lunate", s), get("scaphoid", s)])
        j["hand" + S] = ("radius" + S, np.array([lu[:, 0].mean(), y(lu).max() - 0.006, lu[:, 2].mean()]))
        for fn, i in FINGERS.items():
            p = get(f"proximal phalanx of {fn}" + ("" if fn == "thumb" else " finger"), s)
            q = get(("distal" if fn == "thumb" else "middle") + f" phalanx of {fn}" + ("" if fn == "thumb" else " finger"), s)
            wrist = j["hand" + S][1]
            near = lambda v: v[np.linalg.norm(v - wrist, axis=1) < np.linalg.norm(v - wrist, axis=1).min() + 0.006].mean(0)
            j[f"f{i}a{S}"] = ("hand" + S, near(p))
            j[f"f{i}b{S}"] = (f"f{i}a{S}", near(q))
        fem = get("femur", s)
        j["femur" + S] = ("pelvis", hips[s])
        low = fem[y(fem) < y(fem).min() + 0.035]
        back = low[:, 2].min() + 0.026
        j["tibia" + S] = ("femur" + S, np.array([(low[:, 0].min() + low[:, 0].max()) / 2, y(low).min() + 0.022, back]))
        ta = get("talus", s)
        j["foot" + S] = ("tibia" + S, np.array([ta[:, 0].mean(), y(ta).max() - 0.012, ta[y(ta) > y(ta).max() - 0.015][:, 2].mean()]))
        pr = [get(f"proximal phalanx of {t} toe", s) for t in ("big", "second", "third", "fourth")]
        j["toes" + S] = ("foot" + S, np.mean([p[p[:, 2] < p[:, 2].min() + 0.006].mean(0) for p in pr], axis=0))
    return j


# ---------------------------------------------------------------- skin weights
SPINE = [f"L{i}" for i in range(5, 0, -1)] + [f"T{i}" for i in range(12, 0, -1)] + [f"C{i}" for i in range(7, 0, -1)]
TRUNK = ["pelvis", *SPINE]


def allowed(base, side, joints):
    """Joints that may move a muscle; keeps a hanging hand from dragging the thigh."""
    s = "_" + side
    fingers = [f"f{i}{k}{s}" for i in range(1, 6) for k in "ab"]
    arm = ["scapula" + s, "humerus" + s, "ulna" + s, "radius" + s]
    leg = ["pelvis", "femur" + s, "tibia" + s, "foot" + s, "toes" + s]
    has = lambda r: re.search(r, base)
    chest = [f"T{i}" for i in range(1, 11)]
    if has(r"pectoralis major"):
        return [*chest, "clavicle" + s, "humerus" + s]
    if has(r"pectoralis minor|serratus anterior|subclavius"):
        return [*chest, "clavicle" + s, "scapula" + s]
    if has(r"latissimus"):
        return ["pelvis", *SPINE[:14], "scapula" + s, "humerus" + s]
    if has(r"trapezius"):
        return [*SPINE[5:], "head", "clavicle" + s, "scapula" + s]
    if has(r"rhomboid|levator scapulae"):
        return [*SPINE[8:], "scapula" + s]
    if has(r"omohyoid"):
        return ["C3", "C4", "C5", "scapula" + s]
    if has(r"deltoid|supraspinatus|infraspinatus|teres|subscapularis|coracobrachialis"):
        return ["clavicle" + s, "scapula" + s, "humerus" + s, *(["ulna" + s] if has("pronator teres") else [])] if not has("pronator") else arm[1:]
    if has(r"biceps brachii"):
        return arm
    if has(r"triceps"):
        return arm[:3]
    if has(r"brachialis|anconeus|supinator|pronator quad|brachioradialis"):
        return arm[1:]
    if has(r"carpi|palmaris longus|retinaculum"):
        return [*arm[1:], "hand" + s]
    if has(r"of hand|pollicis|digiti minimi$|indicis|extensor digitorum$|flexor digitorum (super|prof)|(superficialis|profundus)|hand"):
        return [*arm[1:], "hand" + s, *fingers]
    if has(r"psoas|iliacus"):
        return ["pelvis", *SPINE[:7], "femur" + s]
    if has(r"gluteus|piriformis|obturator|gemellus|quadratus femoris|pectineus|adductor (brevis|longus|minimus)"):
        return leg[:2]
    if has(r"adductor magnus|vastus|rectus femoris|femoris|\btensor|iliotibial|sartorius|gracilis|semitend|semimemb"):
        return leg[:3]
    if has(r"gastrocnemius|plantaris"):
        return leg[1:4]
    if has(r"popliteus"):
        return leg[1:3]
    if has(r"soleus|calcaneal|tibialis|fibularis"):
        return leg[2:4]
    if has(r"hallucis|digitorum|of foot|flexor accessorius"):
        return leg[2:] if has(r"longus") else leg[3:]
    if has(r"abdominis|oblique$|(external|internal) oblique|inguinal|linea|pyramidalis|quadratus lumb|diaphragm"):
        return ["pelvis", *SPINE[:13]]
    if has(r"sternocleido|sternohyoid|sternothyroid|platysma"):
        return [*SPINE[14:], "head", *(["clavicle" + s] if side != "c" else [])]
    if has(r"capitis|cervicis|colli|scalenus|cervical"):
        return [*SPINE[8:], "head"]
    if has(r"thoracis|lumborum|lumbar|thoracic|multifidus|costal|costarum|serratus posterior|intertrans|interspin"):
        return TRUNK
    return ["head", "C1", "C2", "C3"]


def smooth_matrix(n, f):
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    a = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    a.data[:] = 1
    d = np.asarray(a.sum(1)).ravel()
    return diags(1 / np.maximum(d, 1)) @ a


def near_matrix(v, f):
    """Averaging that fades with edge length, so weights do not run along coarse tendons."""
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    k = np.exp(-((np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1) / 0.009) ** 2))
    n = len(v)
    a = coo_matrix((np.r_[k, np.ones(n)], (np.r_[e[:, 0], np.arange(n)], np.r_[e[:, 1], np.arange(n)])), shape=(n, n)).tocsr()
    return diags(1 / np.asarray(a.sum(1)).ravel()) @ a


def muscle_weights(v, f, names, trees, order):
    d = np.stack([trees[n].query(v)[0] for n in names], 1)
    w = 1 / (d + 0.004) ** 3
    w /= w.sum(1, keepdims=True)
    size = np.linalg.norm(v.max(0) - v.min(0))
    m = near_matrix(v, f)
    for _ in range(int(min(30, 6 + size * 60))):
        w = 0.5 * w + 0.5 * (m @ w)
    full = np.zeros((len(v), len(order)))
    for k, n in enumerate(names):
        full[:, order.index(n)] += w[:, k]
    return full


def tendon_mask(base, v, f):
    """0..1: how much a vertex belongs to a tendon — the thin ends of the muscle."""
    if re.search(TENDON, base):
        return np.ones(len(v))
    if re.search(r"intercostal|rotator|interspin|intertrans|diaphragm|orbic|frontalis|occipitalis|platysma|set of|labii|nasi|zygom|bucc|menta|ris(or)|temporo", base):
        return np.zeros(len(v))
    c = v - v.mean(0)
    axis = np.linalg.svd(c, full_matrices=False)[2][0]
    t = c @ axis
    t = (t - t.min()) / np.ptp(t)
    bins = 24
    k = np.minimum((t * bins).astype(int), bins - 1)
    r = np.zeros(bins)
    for b in range(bins):
        q = c[k == b]
        if len(q) > 2:
            q = q - np.outer(q @ axis, axis)
            q = q - q.mean(0)
            s = np.linalg.svd(q, compute_uv=False) / np.sqrt(len(q))
            r[b] = np.sqrt(max(s[0] * s[1], 1e-12))
    r = np.convolve(np.pad(r, 1, mode="edge"), [0.25, 0.5, 0.25], "valid")
    ref = max(np.quantile(r, 0.85), 1e-6)
    local = np.interp(t * bins - 0.5, np.arange(bins), r) / ref
    thin = np.clip((0.52 - local) / 0.22, 0, 1)
    ends = np.clip((0.07 - np.minimum(t, 1 - t)) / 0.05, 0, 1) * 0.85
    out = np.maximum(thin, ends)
    m = smooth_matrix(len(v), f)
    for _ in range(2):
        out = 0.5 * out + 0.5 * (m @ out)
    return out


def normals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for i in range(3):
        np.add.at(n, f[:, i], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# ---------------------------------------------------------------- GLB
class Glb:
    def __init__(self):
        self.bin, self.views, self.acc = bytearray(), [], []

    def add(self, arr, comp, typ, target=None, norm=False, minmax=False):
        while len(self.bin) % 4:
            self.bin.append(0)
        view = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": arr.nbytes}
        if target:
            view["target"] = target
        if target == 34962:
            view["byteStride"] = arr.strides[0]
        self.bin += arr.tobytes()
        self.views.append(view)
        a = {"bufferView": len(self.views) - 1, "componentType": comp, "count": len(arr), "type": typ}
        if norm:
            a["normalized"] = True
        if minmax:
            a["min"], a["max"] = arr.min(0).tolist()[:3], arr.max(0).tolist()[:3]
        self.acc.append(a)
        return len(self.acc) - 1

    def write(self, path, doc):
        doc |= {"bufferViews": self.views, "accessors": self.acc, "buffers": [{"byteLength": len(self.bin)}]}
        js = json.dumps(doc, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        self.bin += b"\0" * (-len(self.bin) % 4)
        with open(path, "wb") as fh:
            fh.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(self.bin)))
            fh.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
            fh.write(struct.pack("<II", len(self.bin), 0x004E4942) + self.bin)


def main():
    names, kids = read_names()
    have = {f[:-4] for f in os.listdir(OBJ) if f.endswith(".obj")}
    kinds = {x: "muscle" for x in leaves("FMA72954", kids, have)}
    kinds |= {x: "bone" for x in leaves("FMA23881", kids, have)}
    kinds = {x: k for x, k in kinds.items() if not re.search(SKIP, names[x])}
    with ProcessPoolExecutor() as ex:
        meshes = {m[0]: m[1:] for m in ex.map(load, sorted(kinds.items()), chunksize=8)}

    floor = min(v[:, 1].min() for x, (v, _) in meshes.items() if kinds[x] == "bone")
    for v, _ in meshes.values():
        v[:, 1] -= floor
    info = {x: (base_name(names[x]), side_of(names[x], meshes[x][0])) for x in meshes}
    bones = {}
    for x in meshes:
        if kinds[x] == "bone":
            bones.setdefault(info[x], []).append(meshes[x][0])
    bones = {k: np.concatenate(v) for k, v in bones.items()}
    joints = find_joints(bones)
    order = list(joints)

    # Vertices of the bones that follow each joint; trunk joints also own their ribs.
    owned = collections.defaultdict(list)
    for (base, side), v in bones.items():
        jn = rigid_joint(base, side)
        if jn == "sternum":
            for t in range(1, 9):
                c = joints[f"T{t}"][1][1] - 0.05
                owned[f"T{t}"].append(v[np.abs(v[:, 1] - c) < 0.03])
        else:
            owned[jn].append(v)
    trees = {k: cKDTree(np.concatenate(v)) for k, v in owned.items()}

    # The rectus sheath covers the abs: cut the front of the flat muscles open to show them.
    rectus = np.concatenate([meshes[x][0] for x in meshes if info[x][0] == "rectus abdominis"])
    rect_y = np.linspace(rectus[:, 1].min(), rectus[:, 1].max(), 40)
    rect_x = np.array([np.abs(rectus[np.abs(rectus[:, 1] - h) < 0.012][:, 0]).max() for h in rect_y])
    for x in meshes:
        if re.search(r"(external|internal) oblique|transversus abdominis", info[x][0]):
            v, f = meshes[x]
            edge = np.interp(v[:, 1], rect_y, rect_x, left=0, right=0) + 0.002
            hide = (np.abs(v[:, 0]) < edge) & (v[:, 2] > 0.1)
            f = f[~hide[f].any(1)]
            used = np.unique(f)
            remap = np.full(len(v), -1)
            remap[used] = np.arange(len(used))
            meshes[x] = (v[used], remap[f])

    ribs = {i: bones[(f"{ORD[i-1]} rib", s)] for i in range(1, 11) for s in "l"}
    parts, prims = [], collections.defaultdict(list)
    for x in sorted(meshes, key=lambda x: (kinds[x], info[x][0], info[x][1])):
        v, f = meshes[x]
        base, side = info[x]
        kind = kinds[x]
        if kind == "bone":
            layer = "tendon" if re.search(TENDON, base) else "cartilage" if re.search(SOFT, base) else "bone"
            jn = rigid_joint(base, side)
            w = np.zeros((len(v), len(order)))
            if jn == "sternum":
                # The sternum hangs between the ribs: an even share of the upper thoracic spine.
                st = np.zeros(len(order))
                for t in (2, 4, 6, 8):
                    st[order.index(f"T{t}")] = 0.25
                m = re.match(r"(\w+) costal", base)
                if m:
                    t = order.index(f"T{ORD.index(m[1]) + 1}")
                    k = np.clip(np.abs(v[:, 0]) / np.abs(v[:, 0]).max(), 0, 1)[:, None]
                    w += st * (1 - k)
                    w[:, t] += k[:, 0]
                elif base == "costal cartilage":
                    d, i = cKDTree(np.concatenate(list(ribs.values()))).query(np.abs(v) * [1, 1, 1])
                    w += st
                else:
                    w += st
            else:
                w[:, order.index(jn)] = 1
            group = layer
            tendon = np.ones(len(v)) if layer == "tendon" else np.zeros(len(v))
        else:
            al = [n for n in allowed(base, side if side != "c" else "l", order) if n in trees]
            w = muscle_weights(v, f, al, trees, order)
            tendon = tendon_mask(base, v, f)
            layer = "tendon" if tendon.min() == 1 else "muscle"
            group = next((g for g, r in GROUPS if re.search(r, base)), "other")
        top = np.argsort(-w, 1)[:, :4]
        tw = np.take_along_axis(w, top, 1)
        tw /= tw.sum(1, keepdims=True)
        q = np.floor(tw * 255).astype(int)
        q[:, 0] += 255 - q.sum(1)
        top[q == 0] = 0
        parts.append({"fma": x, "name": base, "side": side, "layer": layer, "group": group})
        mesh = "bones" if kind == "bone" else "muscles"
        prims[mesh].append((v, normals(v, f), f, top, q, tendon, len(parts) - 1))

    g = Glb()
    lo = np.min([m[0].min(0) for m in meshes.values()], 0)
    span = np.max([m[0].max(0) for m in meshes.values()], 0) - lo
    scale = float(span.max())
    meshes_out, total = [], 0
    for mesh in ("muscles", "bones"):
        ps = prims[mesh]
        off = np.cumsum([0] + [len(p[0]) for p in ps])
        v = np.concatenate([p[0] for p in ps])
        f = np.concatenate([p[2] + o for p, o in zip(ps, off)])
        pos = np.zeros((len(v), 4), np.uint16)
        pos[:, :3] = np.round((v - lo) / scale * 65535)
        nor = np.zeros((len(v), 4), np.int8)
        nor[:, :3] = np.round(np.concatenate([p[1] for p in ps]) * 127)
        part = np.stack(
            [np.concatenate([np.full(len(p[0]), p[6]) for p in ps]), np.round(np.concatenate([p[5] for p in ps]) * 255)], 1
        ).astype(np.uint16)
        attrs = {
            "POSITION": g.add(pos, 5123, "VEC3", 34962, True, True),
            "NORMAL": g.add(nor, 5120, "VEC3", 34962, True),
            "JOINTS_0": g.add(np.concatenate([p[3] for p in ps]).astype(np.uint8), 5121, "VEC4", 34962),
            "WEIGHTS_0": g.add(np.concatenate([p[4] for p in ps]).astype(np.uint8), 5121, "VEC4", 34962, True),
            "_PART": g.add(part, 5123, "VEC2", 34962),
        }
        big = len(v) > 65535
        idx = g.add(f.reshape(-1).astype(np.uint32 if big else np.uint16), 5125 if big else 5123, "SCALAR", 34963)
        meshes_out.append({"name": mesh, "primitives": [{"attributes": attrs, "indices": idx, "material": 0}]})
        total += len(f)
        print(mesh, "parts", len(ps), "vertices", len(v), "triangles", len(f))

    nodes = []
    for n in order:
        parent, p = joints[n]
        o = joints[parent][1] if parent else np.zeros(3)
        nodes.append({"name": n, "translation": np.round(p - o, 5).tolist()})
    for i, n in enumerate(order):
        if joints[n][0]:
            nodes[order.index(joints[n][0])].setdefault("children", []).append(i)
    # Positions are quantised: the inverse bind matrices undo the scale and offset.
    ibm = np.zeros((len(order), 16), np.float32)
    for i, n in enumerate(order):
        m = np.diag([scale, scale, scale, 1.0])
        m[:3, 3] = lo - joints[n][1]
        ibm[i] = m.T.reshape(-1)
    skin = {"joints": list(range(len(order))), "skeleton": 0, "inverseBindMatrices": g.add(ibm, 5126, "MAT4")}
    first = len(nodes)
    for i, m in enumerate(meshes_out):
        nodes.append({"name": m["name"], "mesh": i, "skin": 0})
    g.write(
        f"{OUT}/body.glb",
        {
            "asset": {"version": "2.0", "generator": "packages/body3d/scripts/build_body.py", "copyright": "BodyParts3D, (c) The Database Center for Life Science licensed under CC Attribution 4.0 International; simplified, rigged and skinned"},
            "extensionsUsed": ["KHR_mesh_quantization"],
            "extensionsRequired": ["KHR_mesh_quantization"],
            "scene": 0,
            "scenes": [{"nodes": [0, *range(first, len(nodes))]}],
            "nodes": nodes,
            "skins": [skin],
            "materials": [{"name": "body", "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.65}}],
            "meshes": meshes_out,
        },
    )
    with open(f"{OUT}/parts.json", "w") as fh:
        fh.write("[\n" + ",\n".join(json.dumps(p) for p in parts) + "\n]\n")
    print("triangles", total, "joints", len(order), "bytes", os.path.getsize(f"{OUT}/body.glb"))
    for n in ["pelvis", "L5", "T12", "T1", "C1", "head", "clavicle_l", "scapula_l", "humerus_l", "ulna_l", "radius_l", "hand_l", "f2a_l", "f2b_l", "femur_l", "tibia_l", "foot_l", "toes_l"]:
        print(n, np.round(joints[n][1], 3))


if __name__ == "__main__":
    main()
