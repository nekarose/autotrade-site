// Form preparation only. No reservation/order API is called by this file.
function escapeBuyAttribute(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function selectWatchlistForBuy(items, count) {
  if (![5, 10].includes(count) || !Array.isArray(items) || items.length !== 10) {
    throw new Error('우선관찰 원장 10종목이 완전하지 않습니다');
  }
  const ranked = items.map((w, i) => ({...w, rank: w.rank == null ? i + 1 : Number(w.rank)}))
    .sort((a, b) => a.rank - b.rank);
  if (ranked.some((w, i) => w.rank !== i + 1 || !/^\d{6}$/.test(w.code))
      || new Set(ranked.map(w => w.code)).size !== 10) {
    throw new Error('우선관찰 순위·종목코드 중복/누락을 확인하세요');
  }
  return ranked.slice(0, count);
}

function displayedLimitSnapshot(code, live, receivedAt, now = Date.now()) {
  const q = live[code];
  if (!/^\d{6}$/.test(code) || !q || !Number.isSafeInteger(q.price) || q.price <= 0) {
    throw new Error('오른쪽 우선관찰에 유효한 현재가가 없습니다');
  }
  const timestamp = Date.parse(q.data_at);
  const age = now - timestamp;
  if (!Number.isFinite(timestamp) || age < -5000 || age > 30000
      || now - receivedAt > 10000 || now < receivedAt) {
    throw new Error('표시 시세가 오래됐습니다. 오른쪽 가격 갱신 후 다시 적용하세요');
  }
  const kstDay = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const dataDay = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(timestamp));
  if (dataDay !== kstDay || (q.business_date && q.business_date.replace(/-/g,'') !== kstDay.replace(/-/g,''))) {
    throw new Error('당일 시세가 아닙니다');
  }
  return {price:q.price, data_at:q.data_at, source:q.source || ''};
}

function appliedPriceText(snapshot, tracking = false) {
  return `적용 ${snapshot.price.toLocaleString('ko-KR')}원 · 기준 ${snapshot.data_at} · ${snapshot.source === 'rest' ? 'REST 수신시각' : '체결시각'} · ${tracking ? '입력값 추적 중' : '가격 고정'}`;
}

const buyExtraQuotes = new Map();
function buyDisplayedSnapshot(code) {
  try { return displayedLimitSnapshot(code, WATCHLIST_LIVE, WATCHLIST_LIVE_RECEIVED_AT); }
  catch (error) {
    const extra = buyExtraQuotes.get(code);
    if (!extra) throw error;
    return displayedLimitSnapshot(code, {[code]:extra.quote}, extra.receivedAt);
  }
}

async function fetchBuyQuotes(codes) {
  const missing = [];
  await runLimited([...new Set(codes)], 2, async code => {
    try {
      const quote = await api('GET', '/kis/quote/' + code);
      const receivedAt = Date.now();
      displayedLimitSnapshot(code, {[code]:quote}, receivedAt);
      buyExtraQuotes.set(code, {quote, receivedAt});
    } catch (e) { buyExtraQuotes.delete(code); missing.push(code); }
  });
  return missing;
}

let extraBuyRefreshBusy = false;
async function refreshExtraWatchlistBuyQuotes() {
  if (extraBuyRefreshBusy) return;
  const codes = [...document.querySelectorAll('.bb-price-track:checked')]
    .map(box=>box.closest('tr')).filter(row=>row.dataset.appliedCode)
    .map(row=>row.querySelector('.bb-code').value.trim())
    .filter(code=>!WATCHLIST_LIVE[code]);
  if (!codes.length) return;
  extraBuyRefreshBusy = true;
  try { await fetchBuyQuotes(codes); refreshTrackedBuyPrices(); }
  finally { extraBuyRefreshBusy = false; }
}

function stopRowPriceTracking(row) {
  row.dataset.appliedCode = '';
  row.querySelector('.bb-price-track').checked = false;
  row.querySelector('.bb-price-applied').textContent = '';
}

function stopSinglePriceTracking() {
  document.getElementById('f-price').dataset.appliedCode = '';
  document.getElementById('f-price-track').checked = false;
  document.getElementById('f-price-applied').textContent = '';
}

function updateTrackedPrice(code, appliedCode, checked, type, price, note) {
  if (!checked) {
    note.textContent = note.textContent.replace('입력값 추적 중', '가격 고정');
    return false;
  }
  if (!appliedCode) return false;
  if (code !== appliedCode || type !== 'limit') return false;
  try {
    const snapshot = buyDisplayedSnapshot(code);
    price.value = snapshot.price;
    note.textContent = appliedPriceText(snapshot, true);
    return true;
  } catch (e) { note.textContent = `추적 일시 보류 · ${e.message} · 기존 지정가 유지`; return false; }
}

function refreshTrackedBuyPrices() {
  let updated = false;
  document.querySelectorAll('.bb-price-track').forEach(checkbox => {
    const row = checkbox.closest('tr');
    updated = updateTrackedPrice(row.querySelector('.bb-code').value.trim(), row.dataset.appliedCode,
      checkbox.checked, row.querySelector('.bb-type').value, row.querySelector('.bb-price'),
      row.querySelector('.bb-price-applied')) || updated;
  });
  const price = document.getElementById('f-price');
  const singleUpdated = updateTrackedPrice(document.getElementById('f-code').value.trim(), price.dataset.appliedCode,
    document.getElementById('f-price-track').checked, document.getElementById('f-type').value,
    price, document.getElementById('f-price-applied'));
  if (updated) updateBulkAmounts();
  if (singleUpdated) updateSingleAmount();
}

function applyDisplayedPriceRow(button) {
  const row = button.closest('tr');
  try {
    const snapshot = buyDisplayedSnapshot(row.querySelector('.bb-code').value.trim());
    row.querySelector('.bb-type').value = 'limit';
    const price = row.querySelector('.bb-price');
    price.value = snapshot.price;
    price.style.display = '';
    row.dataset.appliedCode = row.querySelector('.bb-code').value.trim();
    row.querySelector('.bb-price-applied').textContent = appliedPriceText(snapshot, row.querySelector('.bb-price-track').checked);
    updateBulkAmounts();
  } catch (e) { toast(e.message); }
}

function applyDisplayedPriceSingle() {
  try {
    const snapshot = buyDisplayedSnapshot(document.getElementById('f-code').value.trim());
    document.getElementById('f-type').value = 'limit';
    document.getElementById('f-price').value = snapshot.price;
    document.getElementById('f-price').dataset.appliedCode = document.getElementById('f-code').value.trim();
    document.getElementById('f-price-applied').textContent = appliedPriceText(snapshot, document.getElementById('f-price-track').checked);
    onOrderTypeChange();
  } catch (e) { toast(e.message); }
}

function initWatchlistBuyTabs() {
  const anchor = document.getElementById('buy-tab-hot');
  for (const count of [5, 10]) {
    const prefix = `watch${count}-buy`;
    const panel = document.createElement('div');
    panel.id = `buy-tab-watch${count}`;
    panel.className = 'tab-content';
    panel.innerHTML = `
      <div class="panel-head-sub">선택 날짜 우선관찰 순위 1~${count}위를 전체 예산으로 균등 배분합니다. 순위는 진입 조건 충족을 뜻하지 않습니다.</div>
      <div class="footnote">현재가 적용 후 자동 가격 추적을 체크하면 화면 갱신마다 제출 전 지정가만 업데이트합니다. 체크 해제 시 고정되며 이미 제출된 예약·주문은 정정하지 않습니다.</div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;margin:10px 0;align-items:center;">
        <div class="field"><label>스냅샷 날짜</label><select id="${prefix}-date"><option value="latest">최신 Notion 목록</option></select></div>
        <div class="field"><label>전체 예산(원)</label><input id="${prefix}-budget" type="number" min="1" step="10000" value="1000000" oninput="updateBulkAmounts()" /></div>
        <div class="field"><label>최대 종목수</label><input id="${prefix}-maxn" type="number" min="1" max="${count}" value="${count}" /></div>
        <div class="field"><label>주문방식</label><select id="${prefix}-ordertype"><option value="limit">지정가</option><option value="market">시장가</option></select></div>
        <div class="field"><label>현재가 대비 지정가 %</label><input id="${prefix}-buffer" type="number" step="0.5" value="0" /></div>
        <div class="field"><label>종목별 익절 / 손절 %</label><input id="${prefix}-tp" type="number" step="0.1" value="10" /><input id="${prefix}-sl" type="number" step="0.1" value="4" /></div>
          <div class="field"><label>바스켓 익절 / 손절 % (0: 비활성)</label><input id="${prefix}-batch-tp" type="number" min="0" step="0.01" value="0.75" /><input id="${prefix}-batch-sl" type="number" min="0" step="0.01" value="0.75" /></div>
        <div class="field"><label>공통 실행시각(비우면 다음 개장)</label><input id="${prefix}-scheduled" type="datetime-local" /></div>
        <label><input id="${prefix}-immediate" type="checkbox" onchange="document.getElementById('${prefix}-scheduled').disabled=this.checked" /> 즉시 실행(기존 대기 매수예약도 대상)</label>
        <button type="button" class="btn secondary small" onclick="loadWatchlistBuy(${count})">설정으로 다시 배분</button>
        <button type="button" class="btn secondary small" onclick="applyAllWatchlistPrices(${count})">전체 현재가를 지정가로 적용</button>
        <label><input id="${prefix}-track-all" type="checkbox" onchange="setAllWatchlistTracking(${count},this.checked)" /> 전체 자동 가격 추적</label>
      </div>
      <div id="${prefix}-status" class="footnote"></div>
      <div style="overflow-x:auto;"><table class="bulk-table">
        <thead><tr><th>종목코드</th><th>이름</th><th>주문방식</th><th>수량</th><th>지정가·현재가 적용</th><th>금액</th><th>익절%</th><th>손절%</th><th>보유연장</th><th></th></tr></thead>
        <tbody id="${prefix}-rows"></tbody></table></div>
      <div id="${prefix}-total" class="bulk-total"></div>
      <button type="button" class="btn" onclick="submitBulkBuy(BULK_BUY_TABLES.find(t=>t.rows==='${prefix}-rows'))">우선관찰 ${count}종목 예약 등록</button>`;
    anchor.parentNode.insertBefore(panel, anchor.nextSibling);
  }
}

const watchlistBuyLoading = new Set();
const watchlistBuyDatesLoaded = new Set();

async function applyAllWatchlistPrices(count) {
  const rows = [...document.getElementById(`watch${count}-buy-rows`).querySelectorAll('tr')];
  const missing = await fetchBuyQuotes(rows.map(r=>r.querySelector('.bb-code').value.trim()));
  let applied = 0;
  for (const row of rows) {
    const code = row.querySelector('.bb-code').value.trim();
    if (missing.includes(code)) continue;
    applyDisplayedPriceRow(row.querySelector('button'));
    if (row.dataset.appliedCode === code) applied++;
  }
  document.getElementById(`watch${count}-buy-status`).textContent = `현재가 적용 ${applied}행 · 실패 ${missing.length}행 (기존 입력 유지) · 수량은 변경하지 않습니다`;
  updateBulkAmounts();
}

function setAllWatchlistTracking(count, checked) {
  document.querySelectorAll(`#watch${count}-buy-rows .bb-price-track`).forEach(box=>{box.checked=checked;});
  refreshTrackedBuyPrices();
}

async function loadWatchlistBuy(count) {
  if (watchlistBuyLoading.has(count)) return;
  const prefix = `watch${count}-buy`;
  const tbody = document.getElementById(`${prefix}-rows`);
  const status = document.getElementById(`${prefix}-status`);
  if (tbody.children.length && !confirm('입력한 수량·지정가를 버리고 선택한 날짜·예산으로 다시 배분할까요?')) return;
  watchlistBuyLoading.add(count);
  status.textContent = '우선관찰 원장 조회 중…';
  try {
    const dateSelect = document.getElementById(`${prefix}-date`);
    if (!watchlistBuyDatesLoaded.has(count)) {
      try {
        const history = await api('GET', '/external/watchlist/history');
        for (const date of history.dates || []) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
          const option = document.createElement('option'); option.value=date; option.textContent=date; dateSelect.appendChild(option);
        }
        watchlistBuyDatesLoaded.add(count);
      } catch (e) { /* latest Notion remains available; no historical fallback */ }
    }
    const selectedDate = dateSelect.value;
    const items = selectedDate === 'latest' ? await api('GET', '/external/watchlist?force=true')
      : (await api('GET', '/external/watchlist/history?date='+encodeURIComponent(selectedDate))).items;
    const budget = Number(document.getElementById(`${prefix}-budget`).value);
    const maxn = Number(document.getElementById(`${prefix}-maxn`).value);
    const orderType = document.getElementById(`${prefix}-ordertype`).value;
    const buffer = Number(document.getElementById(`${prefix}-buffer`).value);
    const tp = Number(document.getElementById(`${prefix}-tp`).value);
    const sl = Number(document.getElementById(`${prefix}-sl`).value);
    if (!Number.isSafeInteger(budget) || budget<=0 || !Number.isInteger(maxn) || maxn<1 || maxn>count
        || !Number.isFinite(buffer) || buffer<=-100 || !Number.isFinite(tp) || !Number.isFinite(sl)) {
      throw new Error('예산·최대 종목수·지정가 %·익절/손절 설정을 확인하세요');
    }
    const selected = selectWatchlistForBuy(items, count).slice(0,maxn);
    const missing = await fetchBuyQuotes(selected.map(w=>w.code));
    const priced = selected.filter(w=>!missing.includes(w.code)).map(w=>{
      const price=buyDisplayedSnapshot(w.code).price;
      const limitPrice=orderType==='limit'?tickFloor(price*(1+buffer/100)):null;
      if (!Number.isSafeInteger(limitPrice || price) || (limitPrice != null && limitPrice <= 0)) {
        throw new Error('지정가 계산 결과가 유효하지 않습니다');
      }
      return {...w,price,limitPrice,unit:limitPrice || price};
    });
    const allocation = allocateByTotalBudget(priced, budget);
    tbody.replaceChildren();
    document.getElementById(`${prefix}-track-all`).checked=false;
    allocation.picks.forEach(w=>{
      _quoteCache.set(w.code,{price:w.price,at:Date.now()});
      addBulkBuyRow({code:w.code,name:w.name,qty:w.qty,order_type:orderType,price:w.limitPrice,tp,sl},tbody.id);
    });
    if (selectedDate==='latest') { WATCHLIST=items; await renderWatchlist(); }
    status.textContent = `${selectedDate==='latest'?'최신 Notion':selectedDate+' 저장 목록'} · 배분 ${allocation.picks.length}/${selected.length}종목 · 합계 ${fmt(allocation.spent)}원 · 잔액 ${fmt(allocation.leftover)}원 · 조회 실패 ${missing.join(', ')||'없음'} · 예산 제외 ${allocation.dropped.map(w=>w.code).join(', ')||'없음'} · 가격은 현재 조회값이며 과거 가격이 아닙니다`;
  } catch (e) { status.textContent = `불러오기 실패: ${e.message}`; }
  finally { watchlistBuyLoading.delete(count); }
}

if (typeof module !== 'undefined') module.exports = {escapeBuyAttribute, selectWatchlistForBuy, displayedLimitSnapshot};
