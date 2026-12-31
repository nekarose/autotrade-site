// 종목 예측 그래프. tools/forecast_log.py가 만든 파일만 읽는다 — 주문·예약 API는 부르지 않는다.
const FORECAST = { data: null, stock: 'hyundai', cursor: null };
const FC_COLOR = { actual: '#9085e9', model: '#c98500' };
const FC_PAST_DAYS = 120;
// 공개용 자료에는 가격이 없고 '마지막 종가 = 10,000'인 지수로 온다. 그때는 단위를 '원'으로 쓰지 않는다.
const fcUnit = () => FORECAST.data.unit ?? '원';

function fcNode(tag, attrs = {}, text) {
  const svg = ['svg', 'path', 'line', 'circle', 'text', 'rect'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

// 실제·알고리즘·예측을 날짜 하나로 합친다. 예측 기간에 실제 주가가 쌓이면 같은 그림에 겹쳐 보인다.
function forecastRows(s) {
  const rows = new Map(), from = Math.max(0, s.days.length - FC_PAST_DAYS);
  s.days.slice(from).forEach((d, i) => rows.set(d, { d, actual: s.actual[from + i], model: s.model[from + i] }));
  if (s.month) s.month.days.forEach((d, i) => rows.set(d,
    { d, ...rows.get(d), mid: s.month.mid[i], low: s.month.low[i], high: s.month.high[i] }));
  return [...rows.values()].sort((a, b) => a.d < b.d ? -1 : 1);
}

function forecastMonthEnd(s) {
  const m = s.month, i = m.days.findIndex(d => d.startsWith(m.month)), last = m.days.length - 1;
  const base = i > 0 ? m.mid[i - 1] : m.last_close;
  return { pct: (m.mid[last] / base - 1) * 100, mid: m.mid[last], low: m.low[last], high: m.high[last] };
}

function drawForecast() {
  const s = FORECAST.data.stocks[FORECAST.stock], box = document.getElementById('fc-chart');
  const rows = forecastRows(s), W = Math.max(300, box.clientWidth), H = 320, L = 8, R = 62, T = 14, B = 26;
  const values = rows.flatMap(r => [r.actual, r.model, r.low, r.high]).filter(v => v != null);
  const min = Math.min(...values), max = Math.max(...values), pad = (max - min) * 0.05;
  const x = i => L + i * (W - L - R) / (rows.length - 1);
  const y = v => T + (max + pad - v) * (H - T - B) / (max - min + 2 * pad);
  const path = key => rows.reduce((p, r, i) => r[key] == null ? p : p + `${p && rows[i - 1]?.[key] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`, '');
  const svg = fcNode('svg', { width: W, height: H, role: 'img', tabindex: 0,
    'aria-label': `${s.name} 실제 주가와 알고리즘 예측. 좌우 화살표로 날짜별 값을 볼 수 있고 아래 표에도 같은 값이 있다.` });

  const step = [1, 2, 2.5, 5, 10].map(m => m * 10 ** Math.floor(Math.log10((max - min) / 4))).find(v => (max - min) / v <= 5);
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) {
    svg.append(fcNode('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--border-soft)' }));
    svg.append(fcNode('text', { x: W - R + 8, y: y(v) + 4, class: 'fc-axis' }, fmt(v)));
  }
  let shown = -100;
  rows.forEach((r, i) => {
    if (i && r.d.slice(0, 7) !== rows[i - 1].d.slice(0, 7) && x(i) - shown > 44) {
      svg.append(fcNode('text', { x: x(i), y: H - 8, class: 'fc-axis' }, `${+r.d.slice(5, 7)}월`));
      shown = x(i);
    }
  });
  const band = rows.map((r, i) => ({ r, i })).filter(o => o.r.low != null);
  if (band.length) {
    svg.append(fcNode('path', { fill: FC_COLOR.model, 'fill-opacity': 0.14, d:
      'M' + band.map(o => `${x(o.i)},${y(o.r.high)}`).join('L') + 'L' + band.reverse().map(o => `${x(o.i)},${y(o.r.low)}`).join('L') + 'Z' }));
  }
  const line = (key, color, extra = {}) => svg.append(fcNode('path',
    { d: path(key), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...extra }));
  line('model', FC_COLOR.model);
  line('mid', FC_COLOR.model, { 'stroke-dasharray': '1 5' });
  line('actual', FC_COLOR.actual);

  const hair = fcNode('line', { y1: T, y2: H - B, stroke: 'var(--text-faint)', visibility: 'hidden' });
  const tip = fcNode('div', { class: 'fc-tip', hidden: '' });
  svg.append(hair);
  const show = i => {
    FORECAST.cursor = i = Math.min(rows.length - 1, Math.max(0, i));
    const r = rows[i];
    hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); hair.setAttribute('visibility', 'visible');
    tip.replaceChildren(fcNode('div', { class: 'fc-tip-date' }, r.d));
    for (const [label, v, color] of [['실제', r.actual, FC_COLOR.actual], ['알고리즘', r.model, FC_COLOR.model], ['예측', r.mid, FC_COLOR.model]]) {
      if (v == null) continue;
      const row = fcNode('div', { class: 'fc-tip-row' });
      row.append(fcNode('i', { style: `background:${color}` }), fcNode('b', { class: 'mono' }, fmt(Math.round(v)) + fcUnit()), fcNode('span', {}, label));
      tip.append(row);
    }
    if (r.low != null) tip.append(fcNode('div', { class: 'fc-tip-date' }, `80% 범위 ${fmt(r.low)}~${fmt(r.high)}${fcUnit()}`));
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(i) > W / 2 ? x(i) - tip.offsetWidth - 12 : x(i) + 12)) + 'px';
  };
  const hide = () => { hair.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  svg.addEventListener('pointermove', e => show(Math.round((e.clientX - svg.getBoundingClientRect().left - L) / (W - L - R) * (rows.length - 1))));
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('blur', hide);
  svg.addEventListener('focus', () => show(FORECAST.cursor ?? rows.length - 1));
  svg.addEventListener('keydown', e => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { e.preventDefault(); show((FORECAST.cursor ?? rows.length - 1) + move); }
  });
  box.replaceChildren(svg, tip);

  const body = document.getElementById('fc-table');
  body.replaceChildren(...rows.slice().reverse().map(r => {
    const tr = fcNode('tr');
    const cell = v => v == null ? '—' : fmt(Math.round(v));
    [r.d, cell(r.actual), cell(r.model), cell(r.mid), r.low == null ? '—' : `${fmt(r.low)}~${fmt(r.high)}`]
      .forEach(v => tr.append(fcNode('td', { class: 'mono' }, v)));
    return tr;
  }));
}

function renderForecast() {
  const s = FORECAST.data.stocks[FORECAST.stock], sum = document.getElementById('fc-summary');
  document.querySelectorAll('#fc-stocks button').forEach(b => b.setAttribute('aria-pressed', b.dataset.stock === FORECAST.stock));
  sum.replaceChildren();
  if (s.month) {
    const e = forecastMonthEnd(s), h = s.replay, month = +s.month.month.slice(5);
    const head = fcNode('div', { class: 'fc-head' }, `${month}월 예측 `);
    head.append(fcNode('b', { class: e.pct >= 0 ? 'up' : 'down' }, `${e.pct >= 0 ? '▲ +' : '▼ '}${e.pct.toFixed(1)}%`),
      `  월말 ${fmt(Math.round(e.mid / 100) * 100)}${fcUnit()}`);
    sum.append(head, fcNode('div', { class: 'footnote' },
      `80% 범위 ${fmt(e.low)}~${fmt(e.high)}${fcUnit()} · ${s.month.made_on} 개장 전 자료(전일 종가 ${fmt(Math.round(s.month.last_close))}${fcUnit()})로 만들어 고정한 예측`));
    if (h) sum.append(fcNode('div', { class: 'pd-warn' },
      `※ 참고용입니다. 같은 방법으로 과거 ${h.n}개월을 예측했을 때 월간 방향은 ${h.hit}번(${Math.round(h.hit / h.n * 100)}%) 맞았고, `
      + `월중 흐름은 거의 맞지 않았습니다(상관 ${h.corr.toFixed(2)}). 80% 범위에는 실제 주가가 ${Math.round(h.inside)}% 들어왔습니다.`));
  }
  const done = s.live_months.map(m => `${m.month} 예측 ${m.pred.toFixed(1)}% / 실제 ${m.real.toFixed(1)}%`);
  sum.append(fcNode('div', { class: 'footnote' }, done.length ? `지난 월 예측 결과: ${done.slice(-6).join(' · ')}`
    : '실시간 월 예측 채점은 첫 달이 끝난 뒤 표시됩니다.'));
  drawForecast();
  renderOpen(s);
  renderEvents(s);
  renderLevels(s);
}

// 호가 단위로 맞춘 가격. 확률 계산에는 원래 값을 쓴다.
const fcTick = v => { const t = v < 20000 ? 10 : v < 50000 ? 50 : v < 200000 ? 100 : v < 500000 ? 500 : 1000; return Math.round(v / t) * t; };

// 저장된 확률표에서 임의 가격의 '월중 도달 확률'을 읽는다. 표 밖이면 끝값과 부등호를 준다.
function touchChance(lv, price) {
  const up = price >= lv.base, grid = up ? lv.up : lv.down, far = i => up ? grid[i] : -grid[i], x = up ? price : -price;
  if (x <= far(0)) return { up, text: '95% 이상' };
  if (x >= far(grid.length - 1)) return { up, text: '5% 미만' };
  const i = grid.findIndex((_, k) => far(k) > x), w = (x - far(i - 1)) / (far(i) - far(i - 1));
  return { up, text: `약 ${Math.round((lv.p[i - 1] + (lv.p[i] - lv.p[i - 1]) * w) * 100)}%` };
}

const fcSigned = (v, digits = 1) => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;

function fillLevelRows(body, lv, seen = {}) {
  const cell = (price, hit) => {
    const td = fcNode('td', { class: 'mono' }, `${fmt(fcTick(price))}${fcUnit()} `);
    td.append(fcNode('span', { class: 'fc-pct' }, fcSigned((price / lv.base - 1) * 100)));
    if (hit) td.append(fcNode('b', { class: 'fc-hit' }, ' ✓ 도달'));
    return td;
  };
  body.replaceChildren(...[0.7, 0.5, 0.3, 0.2, 0.1].map(p => {
    const i = lv.p.indexOf(p), tr = fcNode('tr');
    tr.append(fcNode('td', { class: 'mono' }, `${Math.round(p * 100)}%`),
      cell(lv.up[i], seen.high != null && seen.high >= lv.up[i]), cell(lv.down[i], seen.low != null && seen.low <= lv.down[i]));
    return tr;
  }));
}

function renderLevels(s) {
  const box = document.getElementById('fc-levels');
  box.hidden = !s.levels;
  if (!s.levels) return;
  const { daily: lv, fixed } = s.levels, month = +s.levels.month.slice(5);
  document.getElementById('fc-level-title').textContent = `남은 ${month}월에 이 가격에 닿을 확률`;
  document.getElementById('fc-level-base').textContent =
    `${lv.base_day} 종가 ${fmt(Math.round(lv.base))}${fcUnit()} 기준, ${month}월 남은 거래일 ${lv.left}일. 거래일마다 다시 계산합니다.`;
  fillLevelRows(document.getElementById('fc-level-rows'), lv);
  document.getElementById('fc-fixed').hidden = !fixed;
  if (fixed) {
    document.getElementById('fc-fixed-title').textContent =
      `처음 고정한 표 보기 (${fixed.base_day} 종가 ${fmt(Math.round(fixed.base))}${fcUnit()} 기준, 채점용)`;
    fillLevelRows(document.getElementById('fc-fixed-rows'), fixed, fixed);
  }
  const input = document.getElementById('fc-price'), out = document.getElementById('fc-price-out');
  const update = () => {
    const v = Number(input.value.replace(/[^0-9]/g, ''));
    if (!v) { out.textContent = '매입가나 생각해 둔 가격을 넣어 보세요.'; return; }
    const c = touchChance(lv, v);
    out.textContent = `남은 ${month}월에 ${fmt(v)}${fcUnit()}까지 ${c.up ? '오를' : '내릴'} 확률 ${c.text} (기준가 대비 ${fcSigned((v / lv.base - 1) * 100)})`;
  };
  input.value = '';
  input.oninput = update;
  update();
}

// 아침에 저장한 시가 예측. 0.5% 미만은 과거 적중이 반반이라 방향으로 읽히지 않게 색과 화살표를 뺀다.
function renderOpen(s) {
  const box = document.getElementById('fc-open'), o = s.open;
  if (!o) {
    box.replaceChildren(fcNode('div', { class: 'footnote' }, '시가 예상은 거래일 아침 08:30에 나옵니다.'));
    return;
  }
  const clear = Math.abs(o.pct) >= 0.5, head = fcNode('div', { class: 'fc-head' }, `${+o.day.slice(5, 7)}월 ${+o.day.slice(8)}일 시가 예상 `);
  head.append(clear ? fcNode('b', { class: o.pct >= 0 ? 'up' : 'down' }, `${o.pct >= 0 ? '▲' : '▼'} ${fcSigned(o.pct)}`)
    : fcNode('b', {}, `뚜렷한 방향 없음 (${fcSigned(o.pct)})`), `  약 ${fmt(fcTick(o.price))}${fcUnit()}`);
  box.replaceChildren(head);
  if (o.real != null) box.append(fcNode('div', {}, `실제 시가 ${fcSigned(o.real)} · 방향 ${Math.sign(o.real) === Math.sign(o.pct) ? '맞음' : '틀림'}`));
  if (o.n) box.append(fcNode('div', { class: 'footnote' },
    `이 정도 크기로 예측한 과거 ${o.n}일 중 ${Math.round(o.hit / o.n * 100)}%가 방향이 맞았고, 실제 시가와는 보통 ${o.miss.toFixed(1)}%p 차이가 났습니다. `
    + '시가 이후 장중 방향은 맞히지 못합니다(과거 약 49%).'));
  const d = s.live_days;
  if (d.n) box.append(fcNode('div', { class: 'footnote' }, `실시간 기록: ${d.n}일 중 ${d.hit_open}일 시가 방향 적중`));
}

// 다가오는 일정. 남은 날은 화면을 연 날짜로 세고, 경고는 과거에 실제로 크게 움직인 일정에만 붙어 온다.
function renderEvents(s) {
  const box = document.getElementById('fc-events'), today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  const left = d => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  const list = (s.events || []).filter(e => (e.end || e.day) >= today);
  box.hidden = !list.length;
  const date = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
  const when = e => left(e.day) > 0 ? `${left(e.day)}일 뒤` : left(e.day) === 0 ? '오늘' : '진행 중';
  const ul = fcNode('ul');
  for (const e of list) {
    const li = fcNode('li'), title = fcNode('div');
    title.append(e.url ? fcNode('a', { href: e.url, target: '_blank', rel: 'noopener' }, e.title) : e.title);
    if (!e.sure) title.append(fcNode('span', { class: 'fc-guess' }, '예상 날짜'));
    li.append(fcNode('div', { class: 'fc-when' }, `${date(e.day)} · ${when(e)}`), title, fcNode('div', { class: 'fc-pct' }, e.note));
    ul.append(li);
  }
  box.replaceChildren(fcNode('h3', {}, '다가오는 일정'),
    ...list.filter(e => e.warn && left(e.day) <= 3).map(e => fcNode('div', { class: 'pd-warn' }, `※ ${date(e.day)} ${e.title}: ${e.warn}`)), ul);
  if (list.some(e => !e.sure)) box.append(fcNode('div', { class: 'footnote' }, '예상 날짜는 작년 같은 때를 기준으로 어림한 것으로 며칠 다를 수 있습니다. 회사가 공시하면 확정 날짜로 바뀝니다.'));
}

// 전날 밤 공포지수로 나눈 살 날/쉬는 날과 모의 보유 성적. 표시만 하고 주문에는 쓰지 않는다.
function renderFear(f) {
  const body = document.getElementById('fear-body'), base = document.getElementById('fear-base');
  if (!body) return;
  if (!f) { base.textContent = '아직 자료가 없습니다.'; return; }
  const date = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
  base.textContent = `${date(f.vix_day)} 미국장 종가 기준 · 평일 08:30 판정, 16:10 성적 갱신`;
  const head = fcNode('div', { class: 'fc-head' }, `${f.vix == null ? `공포지수 ${f.limit} ${f.buy ? '이상' : '미만'}` : `공포지수 ${f.vix.toFixed(1)}`} · `);
  head.append(fcNode('b', {}, f.buy ? '살 날' : '쉬는 날'));
  body.replaceChildren(head, fcNode('div', { class: 'footnote' }, `${f.limit} 이상이면 살 날, 미만이면 쉬는 날로 나눕니다. 실제 주문과는 연결되지 않습니다.`));
  const table = groups => {
    const t = fcNode('table'), hr = fcNode('tr'), thead = fcNode('thead'), tb = fcNode('tbody');
    ['매수한 날', '보유', '우선관찰', '코스닥 지수'].forEach(h => hr.append(fcNode('th', {}, h)));
    thead.append(hr);
    for (const g of groups) for (const n of [10, 20]) {
      const tr = fcNode('tr'), w = g[`watch${n}`], k = g[`kosdaq${n}`];
      const cell = ([v, c]) => c ? `${fcSigned(v, 2)} (${c}일)` : '기다리는 중';
      [`${g.buy ? '살 날' : '쉬는 날'} ${g.days}일`, `${n}거래일`, cell(w), cell(k)].forEach(v => tr.append(fcNode('td', { class: 'mono' }, v)));
      tb.append(tr);
    }
    t.append(thead, tb);
    return t;
  };
  const wrap = groups => { const d = fcNode('div', { style: 'overflow-x:auto' }); d.append(table(groups)); return d; };
  if (f.live.length) body.append(wrap(f.live));
  else body.append(fcNode('div', { style: 'margin-top:8px' }, '모의 기록은 다음 거래일 아침부터 쌓입니다. 첫 성적은 10거래일 뒤에 나옵니다.'));
  if (f.replay.length) {
    const d = fcNode('details', { class: 'fc-details' }), a = f.replay.map(g => g.first).sort()[0], z = f.replay.map(g => g.last).sort().pop();
    d.append(fcNode('summary', {}, `과거에 적용한 결과 보기 (${a} ~ ${z})`), wrap(f.replay),
      fcNode('div', {}, '이 규칙을 찾을 때 쓴 자료라 검증 결과가 아닙니다. 살 날이 한 시기에 몰려 있고 보유 기간도 서로 겹칩니다.'));
    body.append(d);
  }
  body.append(fcNode('div', { class: 'footnote' }, '시가에 사서 보유 마지막 날 종가에 판 평균입니다. 우선관찰은 시가가 전일 종가 +2% 이내인 종목만 사고 비용 0.178%를 뺐으며, 지수에는 비용이 없습니다. 손절은 넣지 않았습니다.'));
}

async function loadForecast() {
  try {
    FORECAST.data = await api('GET', '/external/forecast');
  } catch (e) {
    document.getElementById('fc-summary').textContent = '예측 불러오기 실패: ' + e.message;
    return;
  }
  renderFear(FORECAST.data.fear);
  const index = fcUnit() !== '원';
  document.getElementById('fc-index-note').hidden = !index;
  document.querySelector('#fc-levels .fc-ask').hidden = index;
  document.querySelector('.fc-legend .fc-actual').hidden = index;
  document.getElementById('fc-stocks').replaceChildren(...Object.entries(FORECAST.data.stocks).map(([key, s]) => {
    const b = fcNode('button', { class: 'btn secondary small', type: 'button', 'data-stock': key }, s.name);
    b.addEventListener('click', () => { FORECAST.stock = key; FORECAST.cursor = null; renderForecast(); });
    return b;
  }));
  document.getElementById('fc-updated').textContent = `평일 08:30 예측 · 16:10 채점 · 갱신 ${FORECAST.data.generated_at.slice(0, 16).replace('T', ' ')}`;
  renderForecast();
  if (FORECAST.observed) return;      // 계좌를 연결한 뒤 다시 부를 때
  FORECAST.observed = true;
  let width = 0;
  new ResizeObserver(([e]) => {
    if (Math.abs(e.contentRect.width - width) > 4) { width = e.contentRect.width; drawForecast(); }
  }).observe(document.getElementById('fc-chart'));
}
