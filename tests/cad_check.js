// tests/test_cad.py가 호출: node tests/cad_check.js → 실패하면 0이 아닌 종료 코드
// 도면 읽기·충돌·기준·추천·DXF 내보내기(R12 cp949, R2000 UTF-8)를 확인
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../static/cad.js');
const ROOT = path.join(__dirname, '..');
let n = 0;
const t = (name, fn) => { fn(); n += 1; };

const bytes = fs.readFileSync(path.join(ROOT, 'static/sample/sample_site.dxf'));
const { doc, model } = C.load(bytes);
const count = (m, f) => m.objects.filter((o) => !o.deleted && f(o)).length;

t('예시 도면 읽기', () => {
  assert.equal(doc.enc, 'euc-kr');
  assert.equal(model.units, 'mm');
  assert.equal(count(model, (o) => o.cat === 'tree'), 45);
  assert.equal(count(model, (o) => o.type === 'conifer'), 10);
  assert.equal(count(model, (o) => o.type === 'bench'), 4);
  assert.equal(count(model, (o) => o.type === 'manhole'), 2);
  assert.ok(!model.boundaryGuessed);
  assert.ok(model.texts.some((x) => x.s === '101동'));
  assert.ok(model.objects.some((o) => o.label === '느티나무'));
});

const cur0 = C.applyChanges(model, []);
t('원 설계 충돌·기준', () => {
  const cf = C.conflicts(cur0);
  assert.equal(cf.length, 1);
  assert.equal(cf[0].a, 'T23'); assert.equal(cf[0].cause, 'design');
  assert.match(cf[0].msg, /맨홀과/);   // 조사
  const ck = C.checks(cur0), bad = ck.items.filter((i) => !i.ok).map((i) => i.key);
  assert.equal(ck.planting_m2, 232);
  assert.deepEqual(bad.sort(), ['treePerM2', 'utilityClear'].sort());
});

const SCEN = [
  { op: 'add', type: 'manhole', x: 9, y: 18, by: '시공사', reason: '현장 확인' },
];
t('현장 장애물 추가 → 현장 변경 충돌', () => {
  const cur = C.applyChanges(model, SCEN);
  const field = C.conflicts(cur).filter((c) => c.cause === 'field').map((c) => c.a).sort();
  assert.deepEqual(field, ['T08', 'T09']);
  assert.equal(SCEN[0].id, 'O03');
});

t('가까운 빈 자리로 옮기면 충돌 해소', () => {
  const ch = SCEN.map((c) => ({ ...c }));
  let cur = C.applyChanges(model, ch);
  for (const id of ['T08', 'T09', 'T23']) {
    const nc = C.nearestClear(cur, id);
    assert.ok(nc && nc.d <= 5, id);
    ch.push({ op: 'move', id, x: nc.x, y: nc.y });
    cur = C.applyChanges(model, ch);
  }
  assert.equal(C.conflicts(cur).length, 0);
});

t('추천: 자리는 충돌 없이, 반영하면 교목 기준 충족', () => {
  const adv = C.advise(cur0, { floor: 'low', life: ['kids', 'senior', 'quiet'], near: ['shops'] });
  const keys = adv.map((a) => a.key);
  for (const k of ['trees', 'low', 'kids', 'senior', 'quiet', 'shops']) assert.ok(keys.includes(k), k);
  for (const a of adv.filter((q) => q.act)) for (const p of a.act.spots) assert.equal(C.placeCheck(cur0, a.act.type, p.x, p.y).length, 0, `${a.key} ${p.x},${p.y}`);
  const tr = adv.find((a) => a.key === 'trees');
  const cur = C.applyChanges(model, tr.act.spots.map((p) => ({ op: 'add', type: tr.act.type, x: p.x, y: p.y })));
  assert.ok(C.checks(cur).items.find((i) => i.key === 'treePerM2').ok);
  assert.equal(C.advise(cur0, {}).length, 1);   // 옵션 없으면 기준 추천만
});

t('연령대 옵션: 고령은 앉아 쉬는 곳을 먼저, 자녀 양육은 놀이터 그늘', () => {
  const sen = C.advise(cur0, { age: 'senior' });
  const k = sen.map((a) => a.key);
  assert.ok(k.includes('age-senior') && k.includes('senior'), k.join());
  assert.ok(k.indexOf('age-senior') < k.indexOf('senior'));
  const a = sen.find((q) => q.key === 'age-senior');
  assert.equal(a.act.type, 'shelter');
  for (const p of a.act.spots) assert.equal(C.placeCheck(cur0, 'shelter', p.x, p.y).length, 0);
  const fam = C.advise(cur0, { age: 'family' }).map((q) => q.key);
  assert.ok(fam.includes('age-family') && fam.includes('kids'), fam.join());
  assert.ok(C.PROFILE.age.opts.length === 4);
});

t('추가 객체 번호가 겹치지 않음', () => {
  const ch = [{ op: 'add', type: 'tree', x: 34, y: 20 }, { op: 'add', type: 'tree', x: 39, y: 20.5 }];
  C.applyChanges(model, ch);
  const kept = [ch[1], { op: 'add', type: 'tree', x: 20, y: 5 }];
  const cur = C.applyChanges(model, kept);
  const ids = cur.objects.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
});

const FULL = [
  { op: 'add', type: 'manhole', x: 9, y: 18, by: '시공사 현장', reason: '현장 맨홀', approved: true },
  { op: 'move', id: 'T23', x: 41.5, y: 17, by: '시공사 현장', reason: '이격 부족', approved: true },
  { op: 'delete', id: 'F05', by: '현대건설 조경 담당', reason: '동선 확보' },
  { op: 'add', type: 'conifer', x: 16, y: 21.5, by: '시공사 현장', reason: '수량 보완' },
];
FULL.forEach((c, i) => { c.n = i + 1; });
t('수정 도면 DXF: 원본 유지 + REV 레이어, 다시 읽으면 같은 위치', () => {
  const text = C.exportDxf(doc, model, FULL, { mode: 'revised', date: '2026-12-07' });
  const back = C.load(C.encode(text, doc.enc));
  assert.equal(back.doc.enc, 'euc-kr');
  const cur = C.applyChanges(model, FULL);
  const live = cur.objects.filter((o) => !o.deleted && o.cat !== 'obstacle');
  const got = back.model.objects.filter((o) => o.cat !== 'obstacle');
  assert.equal(got.length, live.length);
  const t23 = back.model.objects.find((o) => Math.abs(o.x - 41.5) < 0.01 && Math.abs(o.y - 17) < 0.01);
  assert.ok(t23, 'T23 이동 위치');
  assert.ok(back.model.layers.some((l) => l.name === 'REV-현장변경'));
  assert.ok(text.includes('R2 T23'), '변경 내역 문자');
  assert.ok(back.model.texts.some((x) => x.s === '101동'), '한글 보존');
  // 원본 줄 수 대부분 유지 (바뀐 객체만 고침)
  assert.ok(text.split(/\r?\n/).length > doc.lines.length);
});
t('준공도면 DXF: 변경 표시 없이 최종 위치, 현장 매설물 포함', () => {
  const text = C.exportDxf(doc, model, FULL, { mode: 'asbuilt', date: '2026-12-07' });
  const back = C.load(C.encode(text, doc.enc));
  assert.ok(!back.model.layers.some((l) => l.name === 'REV-현장변경' && l.count));
  assert.equal(count(back.model, (o) => o.type === 'manhole'), 3);
  assert.ok(text.includes('준공'));
});

// R2000 이상 (UTF-8, LWPOLYLINE, 핸들)
const R2000 = [
  '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015', '9', '$INSUNITS', '70', '6', '9', '$HANDSEED', '5', '200', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '5', '2', '330', '0', '100', 'AcDbSymbolTable', '70', '3',
  '0', 'LAYER', '5', '10', '330', '2', '100', 'AcDbSymbolTableRecord', '100', 'AcDbLayerTableRecord', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS',
  '0', 'LAYER', '5', '11', '330', '2', '100', 'AcDbSymbolTableRecord', '100', 'AcDbLayerTableRecord', '2', 'L-대지경계', '70', '0', '62', '7', '6', 'CONTINUOUS',
  '0', 'LAYER', '5', '12', '330', '2', '100', 'AcDbSymbolTableRecord', '100', 'AcDbLayerTableRecord', '2', 'L-식재', '70', '0', '62', '3', '6', 'CONTINUOUS',
  '0', 'LAYER', '5', '13', '330', '2', '100', 'AcDbSymbolTableRecord', '100', 'AcDbLayerTableRecord', '2', 'L-수목', '70', '0', '62', '3', '6', 'CONTINUOUS',
  '0', 'ENDTAB', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '5', '20', '330', '1F', '100', 'AcDbEntity', '8', 'L-대지경계', '100', 'AcDbPolyline', '90', '4', '70', '1', '10', '0', '20', '0', '10', '20', '20', '0', '10', '20', '20', '10', '10', '0', '20', '10',
  '0', 'LWPOLYLINE', '5', '21', '330', '1F', '100', 'AcDbEntity', '8', 'L-식재', '100', 'AcDbPolyline', '90', '4', '70', '1', '10', '1', '20', '1', '10', '19', '20', '1', '10', '19', '20', '9', '10', '1', '20', '9',
  '0', 'CIRCLE', '5', '22', '330', '1F', '100', 'AcDbEntity', '8', 'L-수목', '100', 'AcDbCircle', '10', '5', '20', '5', '30', '0', '40', '1.5',
  '0', 'CIRCLE', '5', '23', '330', '1F', '100', 'AcDbEntity', '8', 'L-수목', '100', 'AcDbCircle', '10', '10', '20', '5', '30', '0', '40', '1.5',
  '0', 'ENDSEC', '0', 'EOF', '',
].join('\r\n');
t('R2000 UTF-8 읽기와 내보내기', () => {
  const r = C.load(new TextEncoder().encode(R2000));
  assert.equal(r.doc.enc, 'utf-8');
  assert.equal(r.model.units, 'm');
  assert.equal(count(r.model, (o) => o.cat === 'tree'), 2);
  const ch = [{ n: 1, op: 'move', id: 'T02', x: 12, y: 6 }, { n: 2, op: 'add', type: 'tree', x: 15, y: 5 }];
  const text = C.exportDxf(r.doc, r.model, ch, { mode: 'revised', date: '2026-12-07' });
  const back = C.load(C.encode(text, r.doc.enc));
  assert.equal(count(back.model, (o) => o.cat === 'tree'), 3);
  assert.ok(back.model.objects.some((o) => o.x === 12 && o.y === 6));
  // 새 객체에 핸들이 있고 핸들이 겹치지 않음
  const lines = text.split(/\r?\n/), handles = [];
  const hs = lines.indexOf('$HANDSEED'); for (let i = 0; i + 1 < lines.length; i += 2) if (i !== hs + 1 && (lines[i].trim() === '5' || lines[i].trim() === '105')) handles.push(lines[i + 1].trim());
  assert.equal(new Set(handles).size, handles.length);
  const seed = lines[lines.findIndex((l) => l.trim() === '$HANDSEED') + 2].trim();
  assert.ok(parseInt(seed, 16) > Math.max(...handles.map((h) => parseInt(h, 16))));
});

t('구조물 전 종류: 빈 자리에 충돌 없이 놓이고, DXF로 내보낸 뒤 다시 읽어도 위치·이름 유지', () => {
  const structs = Object.entries(C.TYPES).filter(([, x]) => x.ui === 'structure');
  assert.ok(structs.length >= 25);
  for (const [k, x] of structs) {
    assert.ok(x.grp, `${k} 묶음`); assert.ok(x.kinds.length, `${k} 단지 종류`);
    if (['firezone', 'pool', 'cafe', 'gate', 'parking', 'parkwall', 'barrier', 'carbar'].includes(k)) continue;   // 소방차 전용구역(6×12m)·반사 수조(25×7m)·카페 파빌리온(11×8m)·차량 문주(31m)·주차장 출입구(14×19m)·방음벽(10m)은 48×32m 예시 부지에 넓은 빈 자리가 없음 (큰 단지에서만 놓임)
    assert.equal(C.findSpots(model, k, 1, {}).length, 1, `${k} 빈 자리`);
  }
  for (const kind of ['apt', 'mall', 'villa']) {   // 단지 종류별로 쓸 수 있는 구조물을 한 부지에 모두
    const ch = [];
    for (const [k] of structs.filter(([, x]) => x.kinds.includes(kind))) {
      const sp = C.findSpots(C.applyChanges(model, ch), k, 1, {});
      if (sp.length) ch.push({ n: ch.length + 1, op: 'add', type: k, x: sp[0].x, y: sp[0].y, reason: '시험', by: '시험', at: '' });
    }
    assert.ok(ch.length >= 10, `${kind} ${ch.length}개`);
    assert.equal(C.conflicts(C.applyChanges(model, ch)).filter((c) => c.cause === 'field').length, 0, `${kind} 충돌`);
    const text = C.exportDxf(doc, model, ch, { mode: 'asbuilt', date: '2026-12-07' });
    const back = C.load(C.encode(text, doc.enc));
    for (const c of ch) {
      assert.ok(back.model.objects.some((o) => Math.abs(o.x - c.x) < 0.01 && Math.abs(o.y - c.y) < 0.01), `${kind} ${c.type} 위치`);
      assert.ok(text.includes(C.TYPES[c.type].label), `${kind} ${c.type} 이름`);
    }
  }
  // 블록 이름으로 종류 읽기
  for (const [name, k] of [['정자-01', 'pavilion'], ['그늘막', 'canopy'], ['흔들벤치', 'swingbench'], ['반려견놀이터', 'dogpark'], ['벽천', 'waterwall'], ['자전거보관대', 'bike'], ['분리수거장', 'recycle']]) assert.equal(C.blockType(name, 'facility'), k, name);
});

// ---- 여러 장 묶음: 배경도 외부참조 · 수종 표기 · 층수 · 도면별 내보내기 (가상 예시 묶음)
const SET = path.join(ROOT, 'static/sample/set');
const setFiles = fs.readdirSync(SET).filter((f) => f.endsWith('.dxf')).map((f) => ({ name: f.replace(/\.dxf$/, ''), input: fs.readFileSync(path.join(SET, f)) }));
const S1 = C.loadSet(setFiles);
t('묶음 읽기: 외부참조 합치기', () => {
  const m = S1.model;
  assert.deepEqual(m.missingXrefs, []);
  const base = m.docs.find((d) => d.name === 'BASE');
  assert.ok(base.xf, 'BASE가 외부참조로 연결');
  assert.equal(m.areas.filter((a) => a.cls === 'building').length, 3);
  assert.deepEqual(m.areas.filter((a) => a.cls === 'building').map((a) => `${a.name}/${a.floors}`).sort(), ['101동/15', '102동/20', '103동/12']);
  assert.equal(count(m, (o) => o.cat === 'tree'), 61);
  assert.equal(count(m, (o) => o.type === 'conifer'), 12);
  assert.equal(count(m, (o) => o.label === '왕벚나무' && o.spec === 'H4.0xR15' && o.h === 4), 25);
  assert.ok(m.objects.filter((o) => o.cat === 'tree').every((o) => o.r > 1.4 && o.r < 2.6), '수관 폭 = 블록 배율');
  assert.equal(m.areas.filter((a) => a.cls === 'shrubmass').reduce((s, a) => s + a.count, 0), 180);
  assert.equal(count(m, (o) => o.type === 'bench'), 4);
  assert.ok(m.layers.find((l) => l.name === '_교목_Name').cls === 'text');
  const ids = m.objects.map((o) => o.id); assert.equal(new Set(ids).size, ids.length, '번호 겹침 없음');
  const cf = C.conflicts(m);
  assert.deepEqual(cf.map((c) => c.kind), ['건물 이격']);
});
t('묶음 읽기: 나중에 읽은 외부참조라도 지원하지 않는 변환은 도면명과 함께 표시', () => {
  const index = S1.docs.length - 1, { name, doc } = S1.docs[index];
  const ref = doc.entities.find(e => e.type === 'INSERT' && doc.blocks[e.str(2)]?.xref);
  function withTransform(...pairs) {
    const lines = doc.lines.slice();
    // 기존 코드가 있으면 값을 바꾸고, 없으면 INSERT 마지막에 추가한다.
    for (const [code, value] of pairs) {
      let i = ref.start * 2;
      while (i < ref.end * 2 && Number(lines[i]) !== code) i += 2;
      if (i < ref.end * 2) lines[i + 1] = String(value);
      else lines.splice(ref.end * 2, 0, String(code), String(value));
    }
    return setFiles.map((file, i) => i === index ? { name, input: lines.join('\r\n') + '\r\n', enc: doc.enc } : file);
  }
  const reason = (message) => (error) => error.code === 'XREF_TRANSFORM' && error.message.includes(name) && error.message.includes(`외부참조 ${ref.str(2)}`) && error.message.includes(message);
  assert.throws(() => C.loadSet(withTransform([50, 90])), reason('회전 90°'));
  assert.throws(() => C.loadSet(withTransform([42, 2])), reason('X·Y 배율 1, 2'));
  assert.throws(() => C.loadSet(withTransform([41, -1], [42, -1])), reason('X·Y 배율 -1, -1'));
  assert.deepEqual(C.loadSet(withTransform([50, 360])).model.boundary, S1.model.boundary);
  const unequalPlacements = withTransform([10, ref.num(10) + 25000]);
  for (const order of [unequalPlacements, unequalPlacements.slice().reverse()]) {
    assert.throws(() => C.loadSet(order), { code: 'XREF_TRANSFORM', message: /외부참조 BASE의 배치가.*다릅니다/ });
  }
});
t('도면 추가: 원본 순번과 겹친 현장 추가 번호를 옮겨 승인과 좌표 보존', () => {
  const original = S1.model.objects.find(o => o.id === 'T61');
  const after = { docs: S1.docs, model: { ...S1.model, objects: [
    ...S1.model.objects.filter(o => o !== original), { ...original, x0: original.x0 + 2 }, { ...original, id: 'T62' },
  ] } };
  const changes = [
    { n: 1, op: 'delete', id: 'T61', approved: true },
    { n: 2, op: 'add', id: 'T62', type: 'tree', x: 10, y: 5, approved: true },
    { n: 3, op: 'move', id: 'T62', x: 11, y: 5, approved: false },
  ];
  const rebased = C.rebaseChanges(S1, after, changes);
  assert.deepEqual(rebased.map(c => [c.id, c.approved]), [['T62', true], ['T63', true], ['T63', false]]);
  const objects = C.applyChanges(after.model, rebased).objects;
  assert.ok(objects.find(o => o.id === 'T62').deleted);
  assert.equal(objects.find(o => o.id === 'T63').x, 11);
  const missing = { docs: S1.docs, model: { ...after.model, objects: objects.filter(o => o.id !== 'T62') } };
  assert.throws(() => C.rebaseChanges(S1, missing, changes), /T61의 원본 객체/);
});
t('묶음 내보내기: 바뀐 도면만, 다시 읽어 같은 위치', () => {
  const m = S1.model, tr = m.objects.find((o) => o.label === '이팝나무' && o.y > 60);
  const ch = [
    { n: 1, op: 'move', id: tr.id, x: tr.x, y: tr.y + 1, by: '시공사', reason: '건물 이격' },
    { n: 2, op: 'add', type: 'bench', x: 60, y: 51.5, by: '시공사' },
  ];
  const outs = C.exportSet(S1.docs, m, ch, { mode: 'revised', date: '2026-12-08' });
  assert.deepEqual(outs.map((o) => o.name).sort(), ['L-01 식재계획도', 'L-02 시설물계획도']);
  const again = C.loadSet(setFiles.map((f) => { const o = outs.find((q) => q.name === f.name); return o ? { name: f.name, input: C.encode(o.text, o.enc) } : f; }));
  const t2 = again.model.objects.find((o) => o.label === '이팝나무' && Math.abs(o.x - tr.x) < 0.01 && Math.abs(o.y - tr.y - 1) < 0.01);
  assert.ok(t2, '옮긴 교목이 수정 도면 좌표에 있음');
  assert.equal(count(again.model, (o) => o.type === 'bench'), 5);
  assert.ok(outs.find((o) => o.name === 'L-01 식재계획도').text.includes('REV-현장변경'));
  const asb = C.exportSet(S1.docs, m, ch, { mode: 'asbuilt', date: '2026-12-08' });
  assert.ok(asb.some((o) => o.text.includes('왕벚나무 H4.0xR15 25')), '준공 수량표에 수종·규격');
});
t('준공 DXF: 원본에 없는 시설 추가와 다른 시트의 인출선 시설 삭제·이동', () => {
  const base = setFiles.find(f => f.name === 'BASE');
  const notes = [[0,'SECTION'],[2,'HEADER'],[9,'$INSUNITS'],[70,6],[0,'ENDSEC'],[0,'SECTION'],[2,'ENTITIES'],
    [0,'TEXT'],[8,'TEXT'],[10,37],[20,23],[40,0.5],[1,'놀이시설'],
    [0,'LEADER'],[8,'TEXT'],[10,35],[20,18],[10,37],[20,23.1],
    [0,'TEXT'],[8,'TEXT'],[10,57],[20,23],[40,0.5],[1,'파고라'],
    [0,'LEADER'],[8,'TEXT'],[10,55],[20,18],[10,57],[20,23.1],[0,'ENDSEC'],[0,'EOF']].flat().join('\r\n');
  const files = [base, { name: '주석', input: notes }];
  const { docs, model: original } = C.loadSet(files);
  const play = original.objects.find(o => o.type === 'play');
  assert.ok(play?.byLabel && play.src === 1);
  for (const op of ['delete', 'move']) {
    const changes = [{ n: 1, op:'add', id:'F99', type:'bench', x:60, y:40, approved:true },
      { n: 2, op, id:play.id, x:40, y:20, approved:true }];
    const outputs = C.exportSet(docs, original, changes, { mode:'asbuilt' });
    const back = C.loadSet(files.map(f => {
      const output = outputs.find(o => o.name === f.name);
      return output ? { ...f, input: C.encode(output.text, output.enc) } : f;
    }));
    assert.ok(back.model.objects.some(o => o.type === 'bench' && o.x === 60 && o.y === 40));
    assert.ok(back.model.objects.some(o => o.type === 'shelter' && o.x === 55));
    assert.deepEqual(back.model.objects.filter(o => o.type === 'play').map(o => [o.x, o.y]), op === 'move' ? [[40,20]] : []);
    assert.equal(back.docs[1].doc.entities.filter(e => e.type === 'LEADER').length, 1);
  }
});
t('인출선으로 수종 연결 · 결합된 외부참조 블록 이름 · UTF-8 판별', () => {
  const ent = (...kv) => kv.flatMap(([c, v]) => [String(c), String(v)]);
  const L = [...ent([0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1018'], [9, '$DWGCODEPAGE'], [3, 'ANSI_949'], [9, '$INSUNITS'], [70, 6], [0, 'ENDSEC']),
    ...ent([0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [2, 'TL01'], [70, 0], [10, 0], [20, 0], [0, 'CIRCLE'], [8, '0'], [10, 0], [20, 0], [40, 1.5], [0, 'ENDBLK'],
      [0, 'BLOCK'], [2, 'xref-plan$0$허리돌리기'], [70, 0], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, -0.9], [20, -0.4], [11, 0.9], [21, 0.4], [0, 'ENDBLK'], [0, 'ENDSEC']),
    ...ent([0, 'SECTION'], [2, 'ENTITIES'], [0, 'LWPOLYLINE'], [8, '구역계'], [90, 4], [70, 1], [10, 0], [20, 0], [10, 30], [20, 0], [10, 30], [20, 20], [10, 0], [20, 20],
      [0, 'INSERT'], [8, '_교목_Plant'], [2, 'TL01'], [10, 5], [20, 5], [0, 'INSERT'], [8, '_교목_Plant'], [2, 'TL01'], [10, 25], [20, 5],
      [0, 'TEXT'], [8, '_교목_Name'], [10, 14], [20, 15], [40, 0.5], [1, '1-산딸나무'],
      [0, 'LEADER'], [8, '_교목_Tag'], [10, 25], [20, 5], [10, 20], [20, 12], [10, 14.2], [20, 15],
      [0, 'INSERT'], [8, 'xref-plan$0$_l-계획-운동시설'], [2, 'xref-plan$0$허리돌리기'], [10, 10], [20, 15],
      [0, 'ENDSEC'], [0, 'EOF'])];
  const buf = new TextEncoder().encode(L.join('\n'));
  assert.equal(C.decode(buf).enc, 'utf-8');
  const m = C.loadSet([{ name: 'x', input: buf }]).model;
  assert.ok(m.objects.every((o) => o.cat !== 'tree' || o.label === '산딸나무'), '인출선 끝 수목의 블록 → 같은 블록 모두');
  const f = m.objects.find((o) => o.cat === 'facility');
  assert.equal(f.label, '허리돌리기'); assert.equal(f.type, 'fitness');
});

t('규격 환산(인정 수량) · 선으로 그린 포장 보행폭', () => {
  const T = (spec, evergreen = false) => C.creditOf({ cat: 'tree', spec, evergreen });
  assert.equal(T('H3.5xR12'), 1); assert.equal(T('H4.0xR15'), 2); assert.equal(T('H4.0XB12'), 2);
  assert.equal(T('H5.0xR20'), 4); assert.equal(T('H6.0xB25'), 8); assert.equal(T('H4.5xR35'), 8); assert.equal(T(''), 1);
  assert.equal(T('H3.0xW1.5', true), 1); assert.equal(T('H4.0xW2.0', true), 2); assert.equal(T('H5.0xW3.0', true), 4); assert.equal(T('H7xW5', true), 8);
  assert.deepEqual(C.parseSpec('H4.5×R20'), { H: 4.5, R: 20 });
  const L = (pts) => ({ cls: 'paving', pts });
  const lw = C.lineWalkWidths([L([[0, 0], [20, 0]]), L([[0, 1.0], [20, 1.0]]), L([[0, 0.2], [20, 0.2]]), L([[30, 0], [50, 0]]), L([[30, 2.5], [50, 2.5]])]);
  const ws = lw.pairs.map((q) => Math.round(q.w * 10) / 10).sort();
  assert.ok(ws.includes(2.5) && ws.includes(1) && !ws.some((w) => w < 0.9), ws.join(','));
  const m = { ...model, lines: [L([[0, 0], [20, 0]]), L([[0, 1.0], [20, 1.0]])] };   // 예시 도면 포장 면(2m)이 있으니 선 추정은 참고만
  const ck = C.checks(C.applyChanges(m, []));
  assert.equal(ck.items.find((i) => i.key === 'walkWidth').ok, true, '면 포장 기준은 충족');
  assert.equal(ck.narrowWalks.length, 2);
  const only = C.checks(C.applyChanges({ ...model, areas: model.areas.filter((x) => x.cls !== 'paving'), lines: m.lines }, [])).items.find((i) => i.key === 'walkWidth');
  assert.equal(only.ok, null, '선만 있으면 확인 필요'); assert.match(only.value, /^선 추정 1m/);
});
t('해치 경계를 포장 면으로 · 식재 해치는 면적 중복 없음', () => {
  const ent = (...kv) => kv.flatMap(([c, v]) => [String(c), String(v)]);
  const poly = ent([0, 'HATCH'], [8, 'PAVE-보도'], [10, 0], [20, 0], [2, 'SOLID'], [70, 1], [71, 0], [91, 1], [92, 2], [72, 0], [73, 1], [93, 4],
    [10, 0], [20, 5], [10, 20], [20, 5], [10, 20], [20, 6], [10, 0], [20, 6], [97, 0], [75, 0], [76, 1], [98, 0]);
  const edge = ent([0, 'HATCH'], [8, 'PAVE-보도'], [10, 0], [20, 0], [2, 'SOLID'], [70, 1], [71, 0], [91, 1], [92, 1], [93, 4],
    [72, 1], [10, 25], [20, 0], [11, 28], [21, 0], [72, 1], [10, 28], [20, 0], [11, 28], [21, 15], [72, 1], [10, 28], [20, 15], [11, 25], [21, 15], [72, 1], [10, 25], [20, 15], [11, 25], [21, 0], [97, 0], [75, 0], [76, 1], [98, 0]);
  const green = ent([0, 'LWPOLYLINE'], [8, '녹지'], [90, 4], [70, 1], [10, 2], [20, 10], [10, 12], [20, 10], [10, 12], [20, 18], [10, 2], [20, 18],
    [0, 'HATCH'], [8, '녹지'], [10, 0], [20, 0], [2, 'GRASS'], [70, 0], [71, 0], [91, 1], [92, 2], [72, 0], [73, 1], [93, 4], [10, 2], [20, 10], [10, 12], [20, 10], [10, 12], [20, 18], [10, 2], [20, 18], [97, 0], [75, 0], [76, 1], [98, 0]);
  const L = [...ent([0, 'SECTION'], [2, 'HEADER'], [9, '$INSUNITS'], [70, 6], [0, 'ENDSEC'], [0, 'SECTION'], [2, 'ENTITIES'], [0, 'LWPOLYLINE'], [8, '구역계'], [90, 4], [70, 1], [10, 0], [20, 0], [10, 30], [20, 0], [10, 30], [20, 20], [10, 0], [20, 20]),
    ...poly, ...edge, ...green, ...ent([0, 'ENDSEC'], [0, 'EOF'])];
  const m = C.loadSet([{ name: 'h', input: new TextEncoder().encode(L.join('\n')) }]).model;
  const pv = m.areas.filter((a) => a.cls === 'paving');
  assert.equal(pv.length, 2);
  assert.deepEqual(pv.map((a) => Math.round(a.area)).sort((a, b) => a - b), [20, 45]);
  assert.equal(m.areas.filter((a) => a.cls === 'planting').length, 1, '식재 해치는 면으로 안 셈');
  const w = C.checks(C.applyChanges(m, [])).items.find((i) => i.key === 'walkWidth');
  assert.equal(w.ok, false); assert.match(w.value, /^최소 1m/); assert.match(w.detail, /해치 포함/);
});
t('충돌 판정: 경계 걸침·식재 섬·생울타리 맞닿음·표기 추정 시설', () => {
  const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const obj = (o) => ({ rot: 0, origin: 'design', deleted: false, moved: false, ...o });
  const m = {
    boundary: sq(0, 0, 40, 30),
    areas: [
      { cls: 'paving', pts: sq(0, 10, 40, 13) },          // 폭 3m 통로
      { cls: 'planting', pts: sq(18, 10, 22, 13) },       // 통로 안 식재 섬
      { cls: 'shrubmass', pts: sq(5, 20, 9, 24) },        // 생울타리
    ],
    lines: [], objects: [
      obj({ id: 'T01', type: 'tree', cat: 'tree', label: '느티나무', r: 1.5, x: 39.5 + 1, y: 5 }),   // 경계 밖 0.5m → 주의
      obj({ id: 'T02', type: 'tree', cat: 'tree', label: '느티나무', r: 1.5, x: 20, y: -3 }),        // 경계 밖 3m → 충돌
      obj({ id: 'T03', type: 'tree', cat: 'tree', label: '느티나무', r: 1.5, x: 20, y: 11.5 }),      // 식재 섬 → 포장 위 아님
      obj({ id: 'T04', type: 'tree', cat: 'tree', label: '느티나무', r: 1.5, x: 30, y: 11.5 }),      // 통로 위 → 충돌
      obj({ id: 'F01', type: 'recycle', cat: 'facility', label: '분리수거장', w: 4, d: 2, x: 11.2, y: 22 }),   // 생울타리에 0.2m 맞닿음
      obj({ id: 'F02', type: 'recycle', cat: 'facility', label: '분리수거장', w: 4, d: 2, x: 10, y: 22 }),     // 1m 겹침
      obj({ id: 'F03', type: 'bench', cat: 'facility', label: '벤치', w: 1.8, d: 0.6, x: 30, y: 25, byLabel: true }),
      obj({ id: 'T05', type: 'tree', cat: 'tree', label: '느티나무', r: 1.5, x: 30, y: 25.1 }),
    ],
  };
  const cf = C.conflicts(m);
  const of = (id, kind) => cf.filter((c) => (c.a === id || c.b === id) && c.kind === kind);
  assert.equal(of('T01', '대지 경계 걸침')[0].sev, '주의');
  assert.equal(of('T02', '대지 밖')[0].sev, '충돌');
  assert.equal(of('T03', '포장 위 식재').length + of('T03', '포장 안 식재').length, 0, '식재 섬');
  assert.equal(of('T04', '포장 위 식재')[0].sev, '충돌');
  assert.equal(of('F01', '관목군 겹침').length, 0, '0.3m 안 맞닿음은 겹침 아님');
  assert.equal(of('F02', '관목군 겹침')[0].sev, '충돌');
  const lab = of('F03', '시설·식재 겹침')[0];
  assert.equal(lab.sev, '주의'); assert.match(lab.msg, /표기로 위치·크기를 추정/);
});
t('단지 종류 자동 판정: 동 외곽선·층수·동 번호 → 아파트, 상가 글자 → 상가, 3층 이하 작은 건물 → 주택', () => {
  const sq = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
  const bld = (layer, pts, floors) => ({ cls: 'building', layer, pts, floors });
  const apt = C.detectKind({ areas: [bld('동외곽선', sq(0, 0, 40, 12)), bld('A-WALL', sq(60, 0, 40, 12), 25)], texts: [] });
  assert.equal(apt.kind, 'apt'); assert.deepEqual(apt.counts, { apt: 2, mall: 0, villa: 0 });
  const mall = C.detectKind({ areas: [bld('A-WALL', sq(0, 0, 60, 30), 2)], texts: [{ x: 30, y: 15, s: '근린생활시설' }] });
  assert.equal(mall.kind, 'mall');
  const villa = C.detectKind({ areas: [bld('A-WALL', sq(0, 0, 12, 10), 2), bld('A-WALL', sq(30, 0, 12, 10), 2)], texts: [] });
  assert.equal(villa.kind, 'villa');
  assert.equal(C.detectKind({ areas: [], texts: [] }).kind, 'apt');   // 건물이 없으면 기본(아파트)
  assert.equal(C.detectKind(model).kind, 'apt');   // 예시 도면 (아파트 2동)
});
// ---- 가상 노후 단지 전후 묶음 (tools/make_old_set.py): 현황은 지상 주차·큰 나무·상록/관목 부족, 계획은 같은 동에 지하주차·기준 충족
const OLD = (sub) => { const dir = path.join(ROOT, 'static/sample/old', sub); return C.loadSet(fs.readdirSync(dir).filter((f) => f.endsWith('.dxf')).map((f) => ({ name: f.replace(/\.dxf$/, ''), input: fs.readFileSync(path.join(dir, f)) }))).model; };
const OB = OLD('before'), OA = OLD('after');
t('노후 단지 전후: 같은 동 배치·층수, 주차는 지상 422면(0.84대/세대) → 방문자 10면', () => {
  const dongs = (m) => m.areas.filter((a) => a.cls === 'building' && a.name).map((a) => `${a.name}/${a.floors}/${a.pts.length}`).sort();
  assert.deepEqual(dongs(OB), ['101동/12/16', '102동/12/16', '103동/15/16', '104동/15/16', '105동/15/16', '106동/15/16']);
  assert.deepEqual(dongs(OA), dongs(OB));
  assert.deepEqual([OB.missingXrefs, OA.missingXrefs], [[], []]);
  assert.equal(OB.stalls.length, 422); assert.equal(OA.stalls.length, 10);
  assert.equal(count(OA, (o) => o.type === 'firezone'), 8); assert.equal(count(OB, (o) => o.type === 'firezone'), 0);
  assert.equal(count(OA, (o) => o.type === 'parking'), 1);
});
t('노후 단지 전후: 현황은 상록 비율 미달, 계획은 기준 모두 충족, 둘 다 충돌 없음', () => {
  const bad = (m) => C.checks(m).items.filter((i) => !i.ok).map((i) => i.key).sort();
  assert.deepEqual(bad(OB), ['evergreenRatio']);
  assert.deepEqual(bad(OA), []);
  assert.deepEqual([C.conflicts(OB).length, C.conflicts(OA).length], [0, 0]);
});
t('노후 단지 전후: 큰 옛 나무는 자리 그대로 남고, 새 나무는 작은 규격', () => {
  const key = (o) => `${o.label}@${o.x.toFixed(1)},${o.y.toFixed(1)}`;
  const before = new Set(OB.objects.filter((o) => o.cat === 'tree').map(key)), after = OA.objects.filter((o) => o.cat === 'tree');
  const kept = after.filter((o) => before.has(key(o))).length;
  assert.ok(kept > before.size * 0.8 && kept < before.size, `${kept}/${before.size}`);
  assert.ok(after.filter((o) => !before.has(key(o))).every((o) => o.h <= 5), '신규 수목 H5 이하');
  assert.ok(OB.objects.filter((o) => o.label === '느티나무').every((o) => o.spec === 'H12.0xR50'));
});

// 현장 도로 (고치기 탭 '도로'): 변경 기록 한 줄 → 도로 목록·덮인 주차면·충돌·식재 면적·변경 내역·DXF
t('현장 도로: 덮인 주차면은 빠지고, 그 위 나무는 충돌, 식재 면적은 줄어듦', () => {
  const st = OB.stalls[0], sc = [st.pts.reduce((s, p) => s + p[0], 0) / st.pts.length, st.pts.reduce((s, p) => s + p[1], 0) / st.pts.length];
  const tree = OB.objects.filter((o) => o.cat === 'tree').sort((a, b) => Math.hypot(a.x - sc[0], a.y - sc[1]) - Math.hypot(b.x - sc[0], b.y - sc[1]))[0];
  const road = { op: 'road', kind: 'car', pts: [sc, [tree.x, tree.y]], w: 6, n: 1 };
  const cur = C.applyChanges(OB, [road]);
  assert.equal(road.id, 'D01');
  assert.deepEqual(cur.roads.map((r) => [r.id, r.kind, r.w, r.label]), [['D01', 'car', 6, '단지 차로']]);
  assert.ok(cur.stalls.length < OB.stalls.length && cur.stallsCovered.length === OB.stalls.length - cur.stalls.length);
  assert.ok(cur.stallsCovered.every((q) => q.road === 'D01'));
  const cf = C.conflicts(cur);
  assert.ok(cf.some((c) => c.kind === '도로 위 객체' && c.a === tree.id && c.b === 'D01' && c.sev === '충돌' && c.cause === 'field'));
  assert.ok(cf.some((c) => c.kind === '도로가 덮은 주차면' && c.a === 'D01' && c.sev === '주의'));
  const loss = C.roadPlantingLoss(cur);
  assert.ok(loss.total > 0, '식재지 위를 지남');
  const before = C.checks(C.applyChanges(OB, [])).planting_m2, after = C.checks(cur).planting_m2;
  assert.ok(Math.abs(before - after - loss.total) < 1.01, `${before} - ${after} ≈ ${loss.total}`);
  // 되돌리면(변경 기록에서 빼면) 그대로
  const back = C.applyChanges(OB, []);
  assert.equal(back.stalls.length, OB.stalls.length); assert.ok(!back.roads);
  const rows = C.changeRows(OB, [road]);
  assert.match(rows[0].what, /^단지 차로 추가 \(길이 [\d.]+m · 폭 6m\)$/);
});
t('현장 도로: 건물을 지나면 충돌, 빼기 변경으로 지움, 번호는 이어서', () => {
  const b = OB.areas.find((a) => a.cls === 'building'), xs = b.pts.map((q) => q[0]), ys = b.pts.map((q) => q[1]);
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2, ch = [
    { op: 'road', kind: 'walk', pts: [[Math.min(...xs) - 10, cy], [Math.max(...xs) + 10, cy]], n: 1 },
    { op: 'road', kind: 'fire', pts: [[0, 0], [5, 0]], n: 2 },
  ];
  const cur = C.applyChanges(OB, ch);
  assert.deepEqual(cur.roads.map((r) => [r.id, r.w]), [['D01', 3], ['D02', 4]]);
  assert.ok(C.conflicts(cur).some((c) => c.kind === '건물을 지나는 도로' && c.a === 'D01'));
  const del = C.applyChanges(OB, [...ch, { op: 'delete', id: 'D01', n: 3 }]);
  assert.ok(del.roads.find((r) => r.id === 'D01').deleted);
  assert.ok(!C.conflicts(del).some((c) => c.a === 'D01'));
  assert.equal(C.changeRows(OB, [...ch, { op: 'delete', id: 'D01', n: 3 }])[2].what, '보행로 삭제');
});
t('현장 도로 DXF: 도로 레이어에 중심선·가장자리 선, 수정 도면에 R번호, 다시 읽어도 객체 수 그대로', () => {
  const ch = [{ op: 'road', kind: 'car', pts: [[10, 5], [30, 5], [30, 20]], by: '시공사 현장', reason: '차로 신설', n: 1 }];
  const text = C.exportDxf(doc, model, ch, { mode: 'revised', date: '2026-12-09' });
  assert.ok(text.includes('현장-도로-car'));
  const lines = text.split(/\r?\n/), layerLines = lines.filter((l, i) => l === '현장-도로-car' && lines[i - 1].trim() === '8').length;
  assert.equal(layerLines, 2 * 3 + 1, '꺾은선 2변 × 3줄 + 이름');
  assert.ok(text.includes('D01 단지 차로 폭 6m') && text.includes('R1 D01 단지 차로 추가'));
  const back = C.load(C.encode(text, doc.enc));
  assert.equal(back.model.objects.length, model.objects.length);
  // 준공도면에도 도로 선은 들어감 (변경 표시는 없음)
  const built = C.exportDxf(doc, model, ch, { mode: 'asbuilt', date: '2026-12-09' });
  assert.ok(built.includes('현장-도로-car') && !built.includes('REV-현장변경'));
});

console.log(`cad ok ${n}`);
