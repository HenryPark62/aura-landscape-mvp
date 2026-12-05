# 작업 방식

## 브랜치와 PR
1. 이슈를 하나 고르고 자기 이름 라벨(`담당:이름`)과 마일스톤을 확인
2. `main`에서 브랜치 만들기: `이슈번호-짧은-이름` (예: `7-edge-tests`)
3. 작업 후 PR. 본문에 `Closes #이슈번호`
4. GitHub Actions 테스트 통과 확인 → 박우진 리뷰 후 병합
5. 병합되면 웹 체험판(GitHub Pages)과 서버판(Render)이 자동으로 다시 배포됨

```bash
git switch main && git pull
git switch -c 7-edge-tests
# 작업
python -m pytest -q
git push -u origin 7-edge-tests
gh pr create --fill
```

## 지킬 것
- 수치(쉼터 수, 식재 면적, 바뀐 칸)는 배치 엔진(`aura/`)이 계산함. 언어 모델 응답으로 수치를 만들지 않음
- `aura/`의 계산을 바꾸면 `static/local.js`도 같이 바꾸고 `tests/test_static_parity.py`로 결과 일치 확인
- API 키, 개인 정보, 설문 원본 파일은 저장소에 올리지 않음
- 화면 문구는 짧게. 안내는 개조식, 주민에게 묻는 말만 해요체

## 라벨
| 라벨 | 뜻 |
|---|---|
| `담당:박우진` `담당:천재원` `담당:장현준` | 담당자 |
| `유형:기능` `유형:테스트` `유형:발표` `유형:배포` | 작업 종류 |
| `우선:P0` | 제출(12-10 03:00) 전 필수 |
| `우선:P1` | 본선 발표(12-11) 전까지 |
| `우선:P2` | 해커톤 이후 |

전체 일정은 고정 이슈 [#14 로드맵](https://github.com/HenryPark62/aura-landscape-mvp/issues/14)에 있음.
