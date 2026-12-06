"""배치 계산 엔진.

1m 격자 부지에 쉼터(3m x 3m)와 식재 구역(2m x 2m)을 놓는다.
- 쉼터 후보: 부지 안, 산책로·출입구와 겹치지 않고 산책로에 붙은 자리
- 식재: 남은 칸에 겹치지 않게 2m x 2m 구역을 최대한 배치 (행 단위 DP로 정확한 최대값)
- 쉼터 수별 최대 식재 면적은 후보 조합을 전수 비교해 구한다

AI는 이 모듈에 관여하지 않는다. 화면의 수치는 모두 여기서 계산한다.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

Cell = tuple[int, int]

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


@dataclass(frozen=True)
class Rect:
    x: int
    y: int
    w: int
    h: int

    def cells(self) -> frozenset[Cell]:
        return frozenset((self.x + i, self.y + j) for i in range(self.w) for j in range(self.h))

    def as_dict(self, **extra) -> dict:
        return {"x": self.x, "y": self.y, "w": self.w, "h": self.h, **extra}


class Site:
    def __init__(self, data: dict):
        self.data = data
        self.W: int = data["width"]
        self.H: int = data["height"]
        self.walk_cells: frozenset[Cell] = frozenset().union(
            *(Rect(r["x"], r["y"], r["w"], r["h"]).cells() for r in data.get("walkways", []))
        )
        self.entrance_cells: frozenset[Cell] = frozenset().union(
            *(Rect(r["x"], r["y"], r["w"], r["h"]).cells() for r in data.get("entrances", []))
        )
        self.fixed: frozenset[Cell] = self.walk_cells | self.entrance_cells
        self.sw, self.sh = data["shelter"]["w"], data["shelter"]["h"]
        self.benches_per_shelter: int = data["shelter"].get("benches", 2)
        self.pw, self.ph = data["planting"]["w"], data["planting"]["h"]
        self.tile_area = self.pw * self.ph
        self.regions = self._split_regions()
        self._candidates: list[Rect] | None = None
        self._max_shelters: int | None = None
        self._best_cache: dict[tuple[int, bool], dict | None] = {}

    @classmethod
    def load(cls, path: Path | str | None = None) -> "Site":
        path = Path(path) if path else DATA_DIR / "site.json"
        return cls(json.loads(path.read_text(encoding="utf-8")))

    # ---------- 기본 판정 ----------
    def in_site(self, r: Rect) -> bool:
        return r.x >= 0 and r.y >= 0 and r.x + r.w <= self.W and r.y + r.h <= self.H

    def touches_walkway(self, r: Rect) -> bool:
        for (x, y) in r.cells():
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if (nx, ny) in self.walk_cells:
                    return True
        return False

    def _split_regions(self) -> list[tuple[int, int]]:
        """산책로처럼 세로로 전부 막힌 열을 경계로 부지를 독립 구역으로 나눈다 (계산 속도용)."""
        blocked_col = [all((x, y) in self.fixed for y in range(self.H)) for x in range(self.W)]
        regions, start = [], None
        for x in range(self.W + 1):
            open_col = x < self.W and not blocked_col[x]
            if open_col and start is None:
                start = x
            elif not open_col and start is not None:
                regions.append((start, x))
                start = None
        return regions

    # ---------- 쉼터 후보 ----------
    def shelter_candidates(self) -> list[Rect]:
        if self._candidates is None:
            out = []
            for x in range(self.W - self.sw + 1):
                for y in range(self.H - self.sh + 1):
                    r = Rect(x, y, self.sw, self.sh)
                    if r.cells() & self.fixed:
                        continue
                    if self.touches_walkway(r):
                        out.append(r)
            self._candidates = out
        return self._candidates

    def shelter_combos(self, n: int) -> list[tuple[Rect, ...]]:
        """겹치지 않는 쉼터 n곳 조합을 모두 만든다."""
        cands = self.shelter_candidates()
        out: list[tuple[Rect, ...]] = []

        def rec(start: int, chosen: list[Rect], used: frozenset[Cell]):
            if len(chosen) == n:
                out.append(tuple(chosen))
                return
            for i in range(start, len(cands)):
                c = cands[i].cells()
                if c & used:
                    continue
                chosen.append(cands[i])
                rec(i + 1, chosen, used | c)
                chosen.pop()

        rec(0, [], frozenset())
        return out

    # ---------- 식재 최대 배치 ----------
    def max_planting(self, blocked: frozenset[Cell]) -> tuple[int, list[Rect]]:
        """blocked(쉼터 등)를 피해서 식재 구역을 최대한 놓는다. (개수, 구역 목록)"""
        total, tiles = 0, []
        for (x0, x1) in self.regions:
            inner = frozenset(c for c in blocked if x0 <= c[0] < x1)
            n, t = self._region_best(x0, x1, inner)
            total += n
            tiles.extend(t)
        tiles.sort(key=lambda r: (r.y, r.x))
        return total, tiles

    @lru_cache(maxsize=4096)
    def _region_best(self, x0: int, x1: int, blocked: frozenset[Cell]) -> tuple[int, tuple[Rect, ...]]:
        pw, ph, H = self.pw, self.ph, self.H
        if ph != 2:
            raise NotImplementedError("식재 구역 세로 2m 기준으로 작성됨")
        width = x1 - x0

        def free(x: int, y: int) -> bool:
            return 0 <= y < H and (x, y) not in blocked and (x, y) not in self.fixed

        # 행 y에서 시작 가능한 열(상대 좌표)
        valid = []
        for y in range(H):
            vs = []
            for c in range(width - pw + 1):
                if all(free(x0 + c + i, y + j) for i in range(pw) for j in range(ph)):
                    vs.append(c)
            valid.append(vs)

        def placements(y: int, mask: int) -> list[tuple[int, ...]]:
            """mask = 윗줄 구역이 이미 차지한 칸. 서로 겹치지 않는 시작 열 조합."""
            res: list[tuple[int, ...]] = []
            vs = valid[y]

            def rec(i: int, last_end: int, acc: list[int]):
                res.append(tuple(acc))
                for k in range(i, len(vs)):
                    c = vs[k]
                    if c < last_end:
                        continue
                    bits = ((1 << pw) - 1) << c
                    if bits & mask:
                        continue
                    acc.append(c)
                    rec(k + 1, c + pw, acc)
                    acc.pop()

            rec(0, 0, [])
            return res

        @lru_cache(maxsize=None)
        def best(y: int, mask: int) -> tuple[int, tuple[tuple[int, int], ...]]:
            if y >= H - 1:
                return 0, ()
            top = (0, ())
            for p in placements(y, mask):
                nm = 0
                for c in p:
                    nm |= ((1 << pw) - 1) << c
                sub_n, sub_t = best(y + 1, nm)
                n = len(p) + sub_n
                if n > top[0]:
                    top = (n, tuple((c, y) for c in p) + sub_t)
            return top

        n, starts = best(0, 0)
        return n, tuple(Rect(x0 + c, y, pw, ph) for (c, y) in starts)

    # ---------- 쉼터 수별 최적 배치 ----------
    def max_shelters(self) -> int:
        # compare()가 부를 때마다 조합을 다시 세면 한 번에 0.15초 넘게 걸림. 부지가 같으면 값도 같으니 한 번만 계산
        if self._max_shelters is None:
            n = 0
            while self.shelter_combos(n + 1):
                n += 1
            self._max_shelters = n
        return self._max_shelters

    def side_counts(self, shelters) -> tuple[int, int]:
        """산책로(부지 가운데) 왼쪽·오른쪽 쉼터 수. Rect 또는 {x, w} dict."""
        mid = self.W / 2
        xs = [(s.x, s.w) if isinstance(s, Rect) else (s["x"], s["w"]) for s in shelters]
        left = sum(1 for x, w in xs if x + w / 2 < mid)
        return left, len(xs) - left

    def is_spread(self, shelters) -> bool:
        """산책로 양쪽에 나눠 놓았는지: 양쪽 쉼터 수 차이가 1곳 이하."""
        left, right = self.side_counts(shelters)
        return abs(left - right) <= 1

    def best_layout(self, n: int, spread: bool = False) -> dict | None:
        """쉼터 n곳일 때 식재 면적이 가장 큰 배치. 조합이 없으면 None.

        spread=True면 산책로 양쪽에 나눈 조합(양쪽 차이 1곳 이하)만 비교함.
        """
        cache_key = (n, spread)
        if cache_key in self._best_cache:
            return self._best_cache[cache_key]
        combos = self.shelter_combos(n)
        if spread:
            combos = [c for c in combos if self.is_spread(c)]
        if not combos:
            self._best_cache[cache_key] = None
            return None
        best_key, best_val = None, None
        for combo in combos:
            blocked = frozenset().union(*(r.cells() for r in combo)) if combo else frozenset()
            count, tiles = self.max_planting(blocked)
            left, _ = self.side_counts(combo)
            # 식재 최대 → 좌우 균형 → 출입구(위)에 가까운 순
            key = (count, -abs(left - (n - left)), tuple(-(r.y * 100 + r.x) for r in combo))
            if best_key is None or key > best_key:
                best_key, best_val = key, (combo, tiles, count)
        combo, tiles, count = best_val
        layout = self.make_layout(list(combo), tiles)
        layout["combos_checked"] = len(combos)
        self._best_cache[cache_key] = layout
        return layout

    def frontier(self, spread: bool = False) -> list[dict]:
        out = []
        for n in range(self.max_shelters() + 1):
            lay = self.best_layout(n, spread)
            out.append({"shelters": n, "planting_m2": lay["planting_m2"], "combos_checked": lay["combos_checked"]})
        return out

    # ---------- 결과 형식 ----------
    def make_layout(self, shelters: list[Rect], tiles: list[Rect]) -> dict:
        shelters = sorted(shelters, key=lambda r: (r.x, r.y))
        tiles = sorted(tiles, key=lambda r: (r.y, r.x))
        sh = [r.as_dict(id=f"S{i + 1:02d}", benches=self.benches_per_shelter) for i, r in enumerate(shelters)]
        tl = [r.as_dict(id=f"P{i + 1:02d}") for i, r in enumerate(tiles)]
        return {
            "site_id": self.data.get("id"),
            "shelters": sh,
            "tiles": tl,
            **self.metrics(sh, tl),
        }

    def metrics(self, shelters: list[dict], tiles: list[dict]) -> dict:
        rects = [Rect(s["x"], s["y"], s["w"], s["h"]) for s in shelters] + [
            Rect(t["x"], t["y"], t["w"], t["h"]) for t in tiles
        ]
        walk_hits = sum(1 for r in rects if r.cells() & self.walk_cells)
        door_hits = sum(1 for r in rects if r.cells() & self.entrance_cells)
        overlaps = 0
        seen: set[Cell] = set()
        for r in rects:
            c = r.cells()
            if c & seen:
                overlaps += 1
            seen |= c
        outside = sum(1 for r in rects if not self.in_site(r))
        return {
            "shelter_count": len(shelters),
            "bench_count": len(shelters) * self.benches_per_shelter,
            "tile_count": len(tiles),
            "planting_m2": len(tiles) * self.tile_area,
            "walkway_intrusions": walk_hits,
            "entrance_intrusions": door_hits,
            "overlaps": overlaps,
            "outside": outside,
        }

    def public(self) -> dict:
        return {
            **self.data,
            "shelter_candidates": len(self.shelter_candidates()),
            "max_shelters": self.max_shelters(),
        }


@lru_cache(maxsize=1)
def default_site() -> Site:
    return Site.load()
