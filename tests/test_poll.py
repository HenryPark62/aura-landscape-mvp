"""주민 투표방 API."""
import json

import httpx
from fastapi.testclient import TestClient

import aura.poll as poll
from aura.compare import SolveRequest, compare
from aura.layout import default_site


def client(tmp_path):
    poll._store = poll.PollStore(tmp_path / "polls.json")
    import server
    return TestClient(server.app)


def plans():
    out = compare(default_site(), SolveRequest.model_validate(
        {"shelters": {"value": 2, "priority": "필수"}, "planting_m2": {"value": 136, "priority": "선호"}}))
    return [{"key": p["key"], "title": p["title"], "layout": p["layout"]} for p in out["plans"]]


def test_poll_flow(tmp_path):
    c = client(tmp_path)
    r = c.post("/api/polls", json={"headline": "쉼터 2곳과 식재 136㎡는 동시 충족 불가", "plans": plans()})
    assert r.status_code == 200
    pid = r.json()["id"]
    assert len(pid) == 6 and r.json()["n"] == 0
    for i, k in enumerate(["A", "A", "B", "more"]):
        r = c.post(f"/api/polls/{pid}/vote", json={"k": k, "voter": f"phone-{i:03d}", "comment": "그늘이 중요해요" if i == 0 else ""})
        assert r.status_code == 200
    # 같은 기기가 다시 투표하면 바뀜 (중복 집계 없음)
    r = c.post(f"/api/polls/{pid}/vote", json={"k": "none", "voter": "phone-003"})
    d = r.json()
    assert d["n"] == 4 and d["counts"] == {"A": 2, "B": 1, "more": 0, "none": 1}
    assert d["comments"] == [{"k": "A", "comment": "그늘이 중요해요", "at": d["comments"][0]["at"]}]
    g = c.get(f"/api/polls/{pid.upper()}?voter=phone-002").json()
    assert g["mine"] == "B" and g["site"]["width"] == 16 and g["plans"][0]["layout"]["planting_m2"] == 132
    # 파일에 남아 서버를 다시 켜도 유지
    poll._store = poll.PollStore(tmp_path / "polls.json")
    assert c.get(f"/api/polls/{pid}").json()["n"] == 4


def test_poll_errors(tmp_path):
    c = client(tmp_path)
    assert c.get("/api/polls/zzzzzz").status_code == 404
    assert c.post("/api/polls/zzzzzz/vote", json={"k": "A", "voter": "phone-001"}).status_code == 404
    pid = c.post("/api/polls", json={"plans": plans()[:1]}).json()["id"]
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "X", "voter": "phone-001"}).status_code == 422
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "p"}).status_code == 422
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-001", "comment": "x" * 81}).status_code == 422
    # B안이 없는 투표방에 B 투표는 무시
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "B", "voter": "phone-001"}).json()["n"] == 0


def test_poll_persistence_failure_retries_without_losing_previous_votes(tmp_path, monkeypatch):
    c = client(tmp_path)
    room = c.post('/api/polls', json={'plans': plans()}).json()
    voter = {'k': 'A', 'voter': 'phone-001'}
    url = f"/api/polls/{room['id']}"
    assert c.post(f'{url}/vote', json=voter).status_code == 200
    with monkeypatch.context() as patch:
        # A directory cannot be atomically replaced by the new file.
        blocked = tmp_path / 'blocked'
        blocked.mkdir()
        patch.setattr(poll._store, 'path', blocked)
        assert c.post(f'{url}/vote', json={**voter, 'k': 'B'}).status_code == 503
        assert c.post(f'{url}/close', json={'admin': room['admin']}).status_code == 503
        assert c.post('/api/polls', json={'plans': plans()}).status_code == 503
        current = c.get(url).json()
        assert current['counts']['A'] == 1 and current['closed'] is None
    assert c.post(f'{url}/vote', json={**voter, 'k': 'B'}).status_code == 200
    poll._store = poll.PollStore(tmp_path / 'polls.json')
    current = c.get(url).json()
    assert current['n'] == 1 and current['counts']['B'] == 1


def test_gist_poll_requires_a_successful_write(tmp_path, monkeypatch):
    monkeypatch.setenv('AURA_POLL_GIST_ID', 'fixture')
    monkeypatch.setenv('AURA_GITHUB_TOKEN', 'fixture')
    remote = {'data': '{}', 'offline': False}

    def get(url, **_):
        return httpx.Response(200, request=httpx.Request('GET', url),
                              json={'files': {'polls.json': {'content': remote['data']}}})

    def patch(url, *, json, **_):
        if not remote['offline']:
            remote['data'] = json['files']['polls.json']['content']
        return httpx.Response(503 if remote['offline'] else 200, request=httpx.Request('PATCH', url))

    monkeypatch.setattr(httpx, 'get', get)
    monkeypatch.setattr(httpx, 'patch', patch)
    c = client(tmp_path)
    pid = c.post('/api/polls', json={'plans': plans()}).json()['id']
    remote['offline'] = True
    url = f'/api/polls/{pid}'
    v = {'k': 'A', 'voter': 'phone-001'}
    assert c.post(f'{url}/vote', json=v).status_code == 503
    assert c.get(url).json()['n'] == 0
    assert not json.loads(remote['data'])[pid]['votes']
    remote['offline'] = False
    assert c.post(f'{url}/vote', json=v).status_code == 200
    assert json.loads(remote['data'])[pid]['votes']['phone-001']['k'] == 'A'


def test_poll_pins(tmp_path):
    c = client(tmp_path)
    pid = c.post("/api/polls", json={"plans": plans()}).json()["id"]
    r = c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-001", "comment": "여기 그늘", "pin": {"plan": "A", "x": 4.3, "y": 1.6}})
    assert r.status_code == 200
    d = r.json()
    # 0.5m 단위로 맞추고, 의견에 위치 번호가 붙음
    assert d["pins"] == [{"n": 1, "plan": "A", "x": 4.5, "y": 1.5, "k": "A", "comment": "여기 그늘"}]
    assert d["comments"][0]["pin"] == 1 and d["mine_pin"] == {"plan": "A", "x": 4.5, "y": 1.5}
    c.post(f"/api/polls/{pid}/vote", json={"k": "more", "voter": "phone-002", "pin": {"plan": "B", "x": 12, "y": 10}})
    c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-003"})
    d = c.get(f"/api/polls/{pid}").json()
    assert [(p["n"], p["plan"]) for p in d["pins"]] == [(1, "A"), (2, "B")] and d["mine_pin"] is None
    # 같은 기기가 위치 없이 다시 투표하면 위치가 빠짐
    d = c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-001"}).json()
    assert [(p["n"], p["plan"]) for p in d["pins"]] == [(1, "B")]
    # 도면 밖 위치는 거절
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-004", "pin": {"plan": "A", "x": 17, "y": 1}}).status_code == 422
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-004", "pin": {"plan": "C", "x": 1, "y": 1}}).status_code == 422


def test_poll_pin_on_missing_plan_dropped(tmp_path):
    c = client(tmp_path)
    pid = c.post("/api/polls", json={"plans": plans()[:1]}).json()["id"]
    d = c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-001", "pin": {"plan": "B", "x": 1, "y": 1}}).json()
    assert d["n"] == 1 and d["pins"] == []


def test_poll_close(tmp_path):
    c = client(tmp_path)
    r = c.post("/api/polls", json={"plans": plans()}).json()
    pid, admin = r["id"], r["admin"]
    assert r["closed"] is None
    # 투표방 조회에는 관리 토큰이 나오지 않음
    assert "admin" not in c.get(f"/api/polls/{pid}").json()
    c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-001"})
    assert c.post(f"/api/polls/{pid}/close", json={"admin": "wrong-token-123"}).status_code == 403
    assert c.post("/api/polls/zzzzzz/close", json={"admin": admin}).status_code == 404
    d = c.post(f"/api/polls/{pid}/close", json={"admin": admin}).json()
    assert d["closed"] and d["n"] == 1
    # 마감 뒤 투표는 409, 집계는 그대로
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "B", "voter": "phone-002"}).status_code == 409
    assert c.get(f"/api/polls/{pid}").json()["counts"]["A"] == 1
    # 다시 마감해도 처음 마감 시각 유지
    assert c.post(f"/api/polls/{pid}/close", json={"admin": admin}).json()["closed"] == d["closed"]


def test_poll_groups(tmp_path):
    """연령대·거주 층 (선택): 그룹별 집계, 응답 안 한 사람은 그룹에서 빠짐."""
    c = client(tmp_path)
    pid = c.post("/api/polls", json={"plans": plans()}).json()["id"]
    votes = [("A", "senior", "low"), ("A", "senior", None), ("B", "family", "high"), ("more", None, None)]
    for i, (k, age, floor) in enumerate(votes):
        body = {"k": k, "voter": f"phone-{i:03d}", **({"age": age} if age else {}), **({"floor": floor} if floor else {})}
        assert c.post(f"/api/polls/{pid}/vote", json=body).status_code == 200
    d = c.get(f"/api/polls/{pid}?voter=phone-000").json()
    assert d["n"] == 4
    assert d["groups"]["age"] == {"senior": {"n": 2, "A": 2, "B": 0, "more": 0, "none": 0},
                                  "family": {"n": 1, "A": 0, "B": 1, "more": 0, "none": 0}}
    assert d["groups"]["floor"] == {"low": {"n": 1, "A": 1, "B": 0, "more": 0, "none": 0},
                                    "high": {"n": 1, "A": 0, "B": 1, "more": 0, "none": 0}}
    assert d["mine_age"] == "senior" and d["mine_floor"] == "low"
    # 정해진 값 밖은 거부
    assert c.post(f"/api/polls/{pid}/vote", json={"k": "A", "voter": "phone-009", "age": "kid"}).status_code == 422
