"""수치지형도(국토지리정보원 Ver2.0 SHP) + 도면 → 현장 앵커 terrain 격자 (도면 좌표, 해발 m)

  node tools/dump_model.js model.json <도면 DXF들>
  python tools/make_terrain.py --model model.json --shp <Ver2.0 SHP 폴더> --anchors <site_anchors.json>

순서
  1) 도면 ↔ 지도 맞추기: 도면 건물 외곽선과 지도 건물(N3A_B0010000, 5층 이상)의 무게중심으로
     회전·이동·축척을 찾음 (가장 먼 두 동 짝을 기준으로 후보를 세우고 맞는 동 수가 가장 많은 것 → 최소제곱으로 다듬음)
  2) 높이 자료: 등고선(N3L_F0010000, 등고수치) 4m 간격 점 + 표고점(N3P_F0020000, 수치, 가중 4) + 도면 표고 문자("+92.0", 가중 6)
  3) 도면 좌표 격자(기본 2m, 도면 범위 + 12m)에 역거리 제곱 가중(가까운 16점) → 이웃 평균으로 세 번 다듬기
  4) 앵커 파일의 terrain(격자)·_terrain(설명)만 바꿔 씀. 도면 표고 문자와의 차이를 출력

지도는 공사 뒤 판(건물이 도면과 맞는 판)을 써야 함. 공사 전 판의 등고선은 지금 땅과 다름
결과와 중간 파일에는 실제 좌표가 들어 있으므로 공개 저장소 밖에 둠. 필요: numpy
"""
from __future__ import annotations

import argparse
import json
import math
import re
import struct
from pathlib import Path

import numpy as np


# ------------------------------------------------------------ SHP·DBF 읽기 (외부 라이브러리 없이)
def read_dbf(path: Path, enc: str = "cp949"):
    b = path.read_bytes()
    n, hl, rl = struct.unpack("<IHH", b[4:12])
    fields, o = [], 32
    while b[o] != 0x0D:
        fields.append((b[o:o + 11].split(b"\0")[0].decode(enc, "ignore"), chr(b[o + 11]), b[o + 16])); o += 32
    recs = []
    for r in range(n):
        p, rec = hl + r * rl + 1, {}
        for name, ft, fl in fields:
            v = b[p:p + fl].decode(enc, "ignore").strip(); p += fl
            if ft in "NF":
                try: v = float(v)
                except ValueError: v = None
            rec[name] = v
        recs.append(rec)
    return recs


def read_shp(path: Path):
    b, o, shapes = path.read_bytes(), 100, []
    while o < len(b):
        _, clen = struct.unpack(">II", b[o:o + 8]); o += 8
        rec = b[o:o + clen * 2]; o += clen * 2
        st = struct.unpack("<i", rec[:4])[0]
        if st in (1, 11, 21):
            shapes.append([[struct.unpack("<dd", rec[4:20])]])
        elif st in (3, 5, 13, 15, 23, 25):
            nparts, npts = struct.unpack("<ii", rec[36:44])
            parts = list(struct.unpack("<%di" % nparts, rec[44:44 + 4 * nparts])) + [npts]
            po = 44 + 4 * nparts; xy = struct.unpack("<%dd" % (2 * npts), rec[po:po + 16 * npts])
            pts = [(xy[2 * i], xy[2 * i + 1]) for i in range(npts)]
            shapes.append([pts[parts[i]:parts[i + 1]] for i in range(nparts)])
        else:
            shapes.append([])
    return shapes


def layer(shp: Path, name: str):
    return read_dbf(shp / f"{name}.dbf"), read_shp(shp / f"{name}.shp")


# ------------------------------------------------------------ 기하
def area_centroid(pts):
    p = np.asarray(pts, float)[:, :2]; x, y = p[:, 0], p[:, 1]; x1, y1 = np.roll(x, -1), np.roll(y, -1)
    cr = x * y1 - x1 * y; a = cr.sum() / 2
    if abs(a) < 1e-9: return 0.0, p.mean(0)
    return abs(a), np.array([((x + x1) * cr).sum() / (6 * a), ((y + y1) * cr).sum() / (6 * a)])


def inside(pt, poly):
    x, y, ins = pt[0], pt[1], False
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[i - 1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: ins = not ins
    return ins


def align(dc, da, mc, ma, tol=6.0):
    """도면 무게중심 dc(넓이 da) → 지도 mc(ma): 회전·축척·이동. 반환 (R, s, t, 맞은 짝 [(도면, 지도)])"""
    ok_area = lambda i, k: 0.6 < ma[k] / max(da[i], 1) < 1.6
    def match(R, s, t):
        P = (dc @ R.T) * s + t; pairs = []
        for i, p in enumerate(P):
            d = np.linalg.norm(mc - p, axis=1); k = int(d.argmin())
            if d[k] < tol and ok_area(i, k): pairs.append((i, k, d[k]))
        return pairs
    pr = max(((i, j) for i in range(len(dc)) for j in range(i + 1, len(dc))), key=lambda q: np.linalg.norm(dc[q[0]] - dc[q[1]]))
    i, j = pr; vd = dc[j] - dc[i]; dij = np.linalg.norm(vd); best = None
    for k in range(len(mc)):
        if not ok_area(i, k): continue
        for l in np.where(abs(np.linalg.norm(mc - mc[k], axis=1) - dij) < 3)[0]:
            if not ok_area(j, l): continue
            vm = mc[l] - mc[k]; th = math.atan2(vm[1], vm[0]) - math.atan2(vd[1], vd[0])
            R = np.array([[math.cos(th), -math.sin(th)], [math.sin(th), math.cos(th)]]); t = mc[k] - R @ dc[i]
            m = match(R, 1.0, t); sc = (len(m), -sum(e for *_, e in m))
            if best is None or sc > best[0]: best = (sc, R, t)
    if best is None: raise SystemExit("도면 건물과 맞는 지도 건물을 못 찾음 (지도 판·범위를 확인)")
    _, R, t = best
    m = match(R, 1.0, t); src = np.array([dc[i] for i, _, _ in m]); dst = np.array([mc[k] for _, k, _ in m])
    ms, md = src.mean(0), dst.mean(0); U, S, Vt = np.linalg.svd((src - ms).T @ (dst - md))
    D = np.eye(2); D[1, 1] = np.sign(np.linalg.det(Vt.T @ U.T)); R2 = Vt.T @ D @ U.T
    s = float((S * np.diag(D)).sum() / ((src - ms) ** 2).sum()); t2 = md - s * R2 @ ms
    return R2, s, t2, [(i, k) for i, k, _ in m]


SPOT = re.compile(r"^\s*\+\s*(\d{1,4}\.\d{1,3})\s*$")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", required=True, type=Path); ap.add_argument("--shp", required=True, type=Path); ap.add_argument("--anchors", required=True, type=Path)
    ap.add_argument("--cell", type=float, default=2.0); ap.add_argument("--margin", type=float, default=12.0); ap.add_argument("--source", default="")
    a = ap.parse_args()
    model = json.loads(a.model.read_text(encoding="utf-8"))

    # 1) 맞추기
    blds = [b["pts"] for b in model["areas"] if b["cls"] == "building"]
    if len(blds) < 2: raise SystemExit("도면 건물이 2동 이상 있어야 맞출 수 있음")
    dd = [area_centroid(p) for p in blds]; da = np.array([x[0] for x in dd]); dc = np.array([x[1] for x in dd])
    recs, shapes = layer(a.shp, "N3A_B0010000")
    mm = [area_centroid(s[0]) for r, s in zip(recs, shapes) if s and (r.get("층수") or 0) >= 5]
    ma = np.array([x[0] for x in mm]); mc = np.array([x[1] for x in mm])
    R, s, t, pairs = align(dc, da, mc, ma)
    res = np.linalg.norm((dc[[i for i, _ in pairs]] @ R.T) * s + t - mc[[k for _, k in pairs]], axis=1)
    print(f"맞춤: 동 {len(pairs)}/{len(blds)}, 회전 {math.degrees(math.atan2(R[1, 0], R[0, 0])):.2f}°, 축척 {s:.4f}, 오차 {res.min():.2f}~{res.max():.2f}m")
    inv = lambda q: ((np.asarray(q, float)[..., :2] - t) @ R) / s

    # 2) 높이 자료
    ex = model["ext"]; M, c = a.margin, a.cell
    x0, y0 = ex[0] - M, ex[1] - M; nx = int((ex[2] - ex[0] + 2 * M) / c) + 1; ny = int((ex[3] - ex[1] + 2 * M) / c) + 1
    pad = 120; lo, hi = np.array([x0 - pad, y0 - pad]), np.array([x0 + nx * c + pad, y0 + ny * c + pad])
    P, W = [], []
    recs, shapes = layer(a.shp, "N3L_F0010000")
    for r, sh in zip(recs, shapes):
        for part in sh:
            q = inv(part)
            for u, v in zip(q[:-1], q[1:]):
                n = max(1, int(np.linalg.norm(v - u) / 4))
                for k in range(n):
                    p = u + (v - u) * k / n
                    if (p > lo).all() and (p < hi).all(): P.append((*p, r["등고수치"])); W.append(1.0)
    recs, shapes = layer(a.shp, "N3P_F0020000")
    for r, sh in zip(recs, shapes):
        p = inv(sh[0][0])
        if r.get("수치") and (p > lo).all() and (p < hi).all(): P.append((*p, r["수치"])); W.append(4.0)
    spots = [(tx["x"], tx["y"], float(SPOT.match(str(tx["s"])).group(1))) for tx in model["texts"] if SPOT.match(str(tx.get("s", "")))]
    for sp in spots: P.append(sp); W.append(6.0)
    P, W = np.array(P), np.array(W)
    print(f"높이 자료: 점 {len(P)} (도면 표고 {len(spots)})")

    # 3) 격자 보간
    gx, gy = np.meshgrid(x0 + np.arange(nx) * c, y0 + np.arange(ny) * c); G = np.stack([gx.ravel(), gy.ravel()], 1); H = np.zeros(len(G))
    for i0 in range(0, len(G), 2000):
        g = G[i0:i0 + 2000]; d = np.hypot(g[:, None, 0] - P[None, :, 0], g[:, None, 1] - P[None, :, 1]) + 1.0
        idx = np.argpartition(d, 16, axis=1)[:, :16]; w = W[idx] / np.take_along_axis(d, idx, 1) ** 2
        H[i0:i0 + 2000] = (w * P[idx, 2]).sum(1) / w.sum(1)
    H = H.reshape(ny, nx)
    for _ in range(3): H = (H + np.roll(H, 1, 0) + np.roll(H, -1, 0) + np.roll(H, 1, 1) + np.roll(H, -1, 1)) / 5
    at = lambda x, y: float(H[min(max(int(round((y - y0) / c)), 0), ny - 1), min(max(int(round((x - x0) / c)), 0), nx - 1)])
    if spots: print("도면 표고 대조 (적힌 값 / 격자):", ", ".join(f"{h:.1f}/{at(x, y):.1f}" for x, y, h in spots if x0 < x < x0 + nx * c and y0 < y < y0 + ny * c))
    B = model.get("boundary") or []
    vals = [H[j, i] for j in range(ny) for i in range(nx) if not B or inside((x0 + i * c, y0 + j * c), B)]
    print(f"대지 안 높이: {min(vals):.1f}~{max(vals):.1f}m, 평균 {np.mean(vals):.1f}m")

    # 4) 앵커에 씀
    an = json.loads(a.anchors.read_text(encoding="utf-8")) if a.anchors.exists() else {}
    an["terrain"] = {"x0": round(x0, 3), "y0": round(y0, 3), "cell": c, "nx": nx, "ny": ny, "h": [round(float(v), 2) for v in H.ravel()]}
    an["_terrain"] = ("해발 높이(m) 격자, 도면 좌표. 출처: 국토지리정보원 수치지도 Ver2.0 등고선·표고점 + 도면 표고 문자, 역거리 보간 후 다듬기. "
                      f"도면↔지도 맞춤: 동 {len(pairs)}개 외곽선 (오차 {res.min():.1f}~{res.max():.1f}m). {a.source}").strip()
    a.anchors.write_text(json.dumps(an, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"→ {a.anchors} (격자 {nx}×{ny}, {c:g}m)")


if __name__ == "__main__":
    main()
