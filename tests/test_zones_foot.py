"""zones.js FOOT(앵커·규칙 시설 바닥 크기)가 에셋 카탈로그 치수와 맞는지 확인.

겹침 판정은 FOOT 크기로 하므로, 에셋을 다시 만들어 크기가 바뀌면 이 테스트가 알려 준다.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# zones.js 시설 종류 → 3D가 쓰는 에셋 (static/site3d.js glbKey·RULE_KEY와 같음)
KEY = {
    'gate': 'KR-GTE-001_vehicle_gate', 'guard': 'KR-FAC-009_guard_house', 'parking': 'KR-PRK-001_parking_entrance',
    'parkwall': 'KR-PRK-002_parking_wall_entrance', 'carbar': 'KR-GTE-003_car_barrier', 'pedgate': 'KR-GTE-002_pedestrian_gate',
    'kidsstation': 'KR-FAC-015_kids_station', 'cafe': 'KR-FAC-001_cafe_pavilion', 'recycle': 'KR-FAC-005_recycle_house',
    'vent': 'KR-FAC-006_vent_box', 'shelter': 'KR-FAC-002_flat_shelter', 'framebench': 'KR-FAC-003_frame_bench', 'garden': 'KR-FAC-004_planter_box',
}


def foot():
    src = (ROOT / 'static' / 'zones.js').read_text(encoding='utf-8')
    body = re.search(r'export const FOOT = \{(.*?)\};', src, re.S).group(1)
    return {k: (float(a), float(b)) for k, a, b in re.findall(r'(\w+): \[([\d.]+), ([\d.]+)\]', body)}


def test_foot_matches_catalog():
    cat = {a['key']: a['size_m'] for a in json.loads((ROOT / 'static' / 'models' / 'kr' / 'catalog.json').read_text(encoding='utf-8'))}
    f = foot()
    for t, key in KEY.items():
        assert t in f, t
        w, d = cat[key][0], cat[key][1]
        assert abs(f[t][0] - w) < 0.02 and abs(f[t][1] - d) < 0.02, (t, f[t], (w, d))


def test_site3d_uses_same_assets():
    src = (ROOT / 'static' / 'site3d.js').read_text(encoding='utf-8')
    for t, key in KEY.items():
        assert re.search(rf"(case '{t}': return 'kr:{key}'|{t}: 'kr:{key}')", src), (t, key)
