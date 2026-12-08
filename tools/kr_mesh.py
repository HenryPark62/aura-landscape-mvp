"""한국 단지 시설 에셋용 작은 형상 도구 (numpy만). 작업 좌표: m, Z축 위. 내보낼 때 Y축 위 glTF로.

Part(V, F, N, UV) 묶음을 재질 이름별로 모아 write_glb로 씀. 재질은 색·거칠기·금속도(+투명도) 값만 (텍스처 없음).
"""
from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np

UP = np.array([0, 0, 1.0])


def _n(v):
    return v / max(1e-9, np.linalg.norm(v))


class Mesh:
    """재질별로 삼각형을 모음"""

    def __init__(self):
        self.parts: dict[str, list] = {}

    def add(self, mat, V, F, N=None, UV=None):
        V = np.asarray(V, float); F = np.asarray(F, int)
        if N is None:
            N = vertex_normals(V, F)
        if UV is None:
            UV = np.stack([V[:, 0] + V[:, 2] * 0.5, V[:, 1] + V[:, 2] * 0.5], 1)
        self.parts.setdefault(mat, []).append((V, F, np.asarray(N, float), np.asarray(UV, float)))
        return self

    def merge(self, other, T=None):
        for mat, ps in other.parts.items():
            for V, F, N, UV in ps:
                if T is not None:
                    V = V @ T[:3, :3].T + T[:3, 3]; N = N @ T[:3, :3].T
                self.add(mat, V, F, N, UV)
        return self

    def tris(self):
        return sum(len(F) for ps in self.parts.values() for _, F, _, _ in ps)


def vertex_normals(V, F):
    N = np.zeros_like(V); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for k in range(3):
        np.add.at(N, F[:, k], fn)
    L = np.linalg.norm(N, axis=1); L[L == 0] = 1
    return N / L[:, None]


def rot_z(a):
    c, s = np.cos(a), np.sin(a); T = np.eye(4); T[:2, :2] = [[c, -s], [s, c]]; return T


def move(x=0, y=0, z=0):
    T = np.eye(4); T[:3, 3] = [x, y, z]; return T


# ------------------------------------------------------------ 기본 도형
def box(m, mat, x0, y0, z0, x1, y1, z1):
    """면마다 꼭짓점을 따로 둔 상자 (모서리가 딱딱하게 보임)"""
    P = np.array([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], float)
    faces = [([0, 3, 2, 1], [0, 0, -1]), ([4, 5, 6, 7], [0, 0, 1]), ([0, 1, 5, 4], [0, -1, 0]), ([2, 3, 7, 6], [0, 1, 0]), ([1, 2, 6, 5], [1, 0, 0]), ([3, 0, 4, 7], [-1, 0, 0])]
    for idx, nrm in faces:
        V = P[idx]; ax = np.argmax(np.abs(nrm)); uv = np.delete(V, ax, axis=1)
        m.add(mat, V, [[0, 1, 2], [0, 2, 3]], np.tile(nrm, (4, 1)), uv)
    return m


def boxc(m, mat, cx, cy, z0, w, d, h):
    return box(m, mat, cx - w / 2, cy - d / 2, z0, cx + w / 2, cy + d / 2, z0 + h)


def cyl(m, mat, x, y, z0, r, h, seg=24, cap=True, r1=None):
    r1 = r if r1 is None else r1
    a = np.linspace(0, 2 * np.pi, seg + 1); c, s = np.cos(a), np.sin(a)
    V = np.concatenate([np.stack([x + r * c, y + r * s, np.full(seg + 1, z0)], 1), np.stack([x + r1 * c, y + r1 * s, np.full(seg + 1, z0 + h)], 1)])
    N = np.concatenate([np.stack([c, s, np.zeros(seg + 1)], 1)] * 2)
    UV = np.concatenate([np.stack([a * r, np.zeros(seg + 1)], 1), np.stack([a * r, np.full(seg + 1, h)], 1)])
    F = [[i, i + 1, seg + 2 + i] for i in range(seg)] + [[i, seg + 2 + i, seg + 1 + i] for i in range(seg)]
    m.add(mat, V, F, N, UV)
    if cap:
        for zz, rr, sgn in ((z0, r, -1), (z0 + h, r1, 1)):
            Vc = np.concatenate([[[x, y, zz]], np.stack([x + rr * c[:-1], y + rr * s[:-1], np.full(seg, zz)], 1)])
            Fc = [[0, 1 + (i + 1) % seg, 1 + i] if sgn < 0 else [0, 1 + i, 1 + (i + 1) % seg] for i in range(seg)]
            m.add(mat, Vc, Fc, np.tile([0, 0, sgn], (seg + 1, 1)), Vc[:, :2])
    return m


def frames(path):
    t = np.gradient(path, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]
    n = np.zeros_like(t); b = np.zeros_like(t)
    ref = UP if abs(t[0][2]) < 0.9 else np.array([1.0, 0, 0])
    n[0] = _n(np.cross(ref, t[0])); b[0] = np.cross(t[0], n[0])
    for i in range(1, len(path)):
        v = n[i - 1] - t[i] * np.dot(n[i - 1], t[i]); L = np.linalg.norm(v)
        n[i] = v / L if L > 1e-8 else n[i - 1]; b[i] = np.cross(t[i], n[i])
    return t, n, b


def tube(m, mat, path, r, seg=16, cap=False):
    """경로를 따라가는 관 (강관 운동기구, 튜브 미끄럼틀, 난간)"""
    path = np.asarray(path, float); n_ = len(path); R = np.full(n_, r) if np.isscalar(r) else np.asarray(r, float)
    _, N, B = frames(path); a = np.linspace(0, 2 * np.pi, seg + 1)
    ring = np.cos(a)[None, :, None] * N[:, None, :] + np.sin(a)[None, :, None] * B[:, None, :]
    V = (path[:, None, :] + R[:, None, None] * ring).reshape(-1, 3); NO = ring.reshape(-1, 3)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    UV = np.stack([np.tile(a / (2 * np.pi), n_), np.repeat(d, seg + 1)], 1)
    F = []
    for i in range(n_ - 1):
        for k in range(seg):
            p = i * (seg + 1) + k; q = p + seg + 1
            F += [[p, p + 1, q + 1], [p, q + 1, q]]
    m.add(mat, V, F, NO, UV)
    if cap:
        for i in (0, n_ - 1):
            cyl_cap(m, mat, path[i], R[i], N[i], B[i], seg)
    return m


def cyl_cap(m, mat, c, r, n, b, seg):
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    V = np.concatenate([[c], c + r * (np.cos(a)[:, None] * n + np.sin(a)[:, None] * b)])
    F = [[0, 1 + i, 1 + (i + 1) % seg] for i in range(seg)] + [[0, 1 + (i + 1) % seg, 1 + i] for i in range(seg)]
    m.add(mat, V, F)


def bent(pts, radius=0.25, steps=6):
    """꺾인 선의 모서리를 둥글게 (굽힌 강관)"""
    pts = [np.asarray(p, float) for p in pts]; out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]; u, v = _n(a - b), _n(c - b)
        rr = min(radius, np.linalg.norm(a - b) / 2, np.linalg.norm(c - b) / 2)
        p0, p1 = b + u * rr, b + v * rr
        for t in np.linspace(0, 1, steps):
            out.append((1 - t) ** 2 * p0 + 2 * (1 - t) * t * b + t * t * p1)
    out.append(pts[-1])
    return np.array(out)


def extrude(m, mat, poly, z0, h, side=True, top=True, bottom=False):
    """다각형(반시계, 2D)을 위로 뽑음. 오목 다각형은 귀 자르기로 삼각분할"""
    P = np.asarray(poly, float); n = len(P)
    tri = earcut(P)
    if top:
        m.add(mat, np.c_[P, np.full(n, z0 + h)], tri, np.tile([0, 0, 1], (n, 1)), P)
    if bottom:
        m.add(mat, np.c_[P, np.full(n, z0)], [[a, c, b] for a, b, c in tri], np.tile([0, 0, -1], (n, 1)), P)
    if side:
        for i in range(n):
            a, b = P[i], P[(i + 1) % n]; e = b - a; nn = _n(np.array([e[1], -e[0], 0]))
            V = [[*a, z0], [*b, z0], [*b, z0 + h], [*a, z0 + h]]; L = np.linalg.norm(e)
            m.add(mat, V, [[0, 1, 2], [0, 2, 3]], np.tile(nn, (4, 1)), [[0, 0], [L, 0], [L, h], [0, h]])
    return m


def earcut(P):
    idx = list(range(len(P))); out = []
    area = sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))
    if area < 0:
        idx.reverse()
    guard = 0
    while len(idx) > 3 and guard < 10000:
        guard += 1
        for k in range(len(idx)):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = P[i0], P[i1], P[i2]
            if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-12:
                continue
            if any(_in_tri(P[j], a, b, c) for j in idx if j not in (i0, i1, i2)):
                continue
            out.append([i0, i1, i2]); idx.pop(k); break
        else:
            break
    if len(idx) == 3:
        out.append(idx)
    return out


def _in_tri(p, a, b, c):
    d = lambda p1, p2, p3: (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])   # noqa: E731
    d1, d2, d3 = d(p, a, b), d(p, b, c), d(p, c, a)
    return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))


def circle(r, seg=32, cx=0, cy=0):
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False); return np.stack([cx + r * np.cos(a), cy + r * np.sin(a)], 1)


def rrect(w, d, r, seg=6):
    out = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for t in np.linspace(0, 90, seg):
            q = np.radians(a0 + t); out.append([cx + r * np.cos(q), cy + r * np.sin(q)])
    return np.array(out)


# ------------------------------------------------------------ glTF 쓰기
def write_glb(path: Path, mesh: Mesh, mats: dict, name: str) -> dict:
    buf = bytearray(); views, accs, prims = [], [], []

    def put(arr, target=None):
        while len(buf) % 4:
            buf.append(0)
        views.append({"buffer": 0, "byteOffset": len(buf), "byteLength": arr.nbytes, **({"target": target} if target else {})})
        buf.extend(arr.tobytes()); return len(views) - 1

    def acc(arr, typ, comp, target=None, mm=False):
        a = {"bufferView": put(arr, target), "componentType": comp, "count": len(arr), "type": typ}
        if mm:
            a["min"] = arr.min(0).tolist(); a["max"] = arr.max(0).tolist()
        accs.append(a); return len(accs) - 1

    yup = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1).astype(np.float32)   # noqa: E731
    names = list(mesh.parts); materials = []
    lo = np.full(3, np.inf); hi = np.full(3, -np.inf)
    for mi, mn in enumerate(names):
        V = np.concatenate([p[0] for p in mesh.parts[mn]]); N = np.concatenate([p[2] for p in mesh.parts[mn]]); UV = np.concatenate([p[3] for p in mesh.parts[mn]])
        off = np.cumsum([0] + [len(p[0]) for p in mesh.parts[mn]])[:-1]
        F = np.concatenate([p[1] + o for p, o in zip(mesh.parts[mn], off)])
        P = yup(V); lo = np.minimum(lo, P.min(0)); hi = np.maximum(hi, P.max(0))
        idx = F.astype(np.uint32 if len(V) > 65535 else np.uint16).reshape(-1)
        prims.append({"attributes": {"POSITION": acc(P, "VEC3", 5126, 34962, True), "NORMAL": acc(yup(N), "VEC3", 5126, 34962), "TEXCOORD_0": acc(UV.astype(np.float32), "VEC2", 5126, 34962)},
                      "indices": acc(idx, "SCALAR", 5125 if idx.dtype == np.uint32 else 5123, 34963), "material": mi})
        spec = mats[mn]; col = list(spec["color"]) + [spec.get("alpha", 1.0)]
        mat = {"name": mn, "pbrMetallicRoughness": {"baseColorFactor": col, "metallicFactor": spec.get("metal", 0.0), "roughnessFactor": spec.get("rough", 0.8)}, "doubleSided": True}
        if spec.get("alpha", 1.0) < 1:
            mat["alphaMode"] = "BLEND"
        if spec.get("emissive"):
            mat["emissiveFactor"] = spec["emissive"]
        materials.append(mat)
    while len(buf) % 4:
        buf.append(0)
    gltf = {"asset": {"version": "2.0", "generator": "aura tools/make_kr_assets.py"}, "scene": 0, "scenes": [{"nodes": [0]}],
            "nodes": [{"name": name, "mesh": 0}], "meshes": [{"name": name, "primitives": prims}], "materials": materials,
            "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": len(buf)}]}
    js = json.dumps(gltf, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(buf)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(buf), b"BIN\0") + bytes(buf))
    size = hi - lo
    return {"triangles": mesh.tris(), "size_m": [round(float(size[0]), 2), round(float(size[2]), 2), round(float(size[1]), 2)]}
