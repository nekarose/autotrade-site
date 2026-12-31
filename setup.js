// 설치판의 계좌 설정. 원본 서버에서는 /setup/status가 local:false를 주므로 아무것도 보이지 않는다.
const SETUP = { status: null };
const quoteFailText = () => SETUP.status?.web ? '' : SETUP.status?.local && !SETUP.status.configured ? '계좌 연결 후 표시' : '현재가 조회 실패';

function renderSetup(s) {
  SETUP.status = s;
  const $ = id => document.getElementById(id);
  $('setup-panel').hidden = !s.local;
  if (!s.local) return;
  document.body.classList.toggle('no-quotes', !s.configured);
  document.querySelectorAll('[data-local-text]').forEach(e => { e.textContent = e.dataset.localText; });
  $('trade-main').hidden = !s.configured;
  document.querySelector('.status-chips').classList.toggle('setup-needed', !s.configured);
  $('setup-sub').textContent = s.configured
    ? `${s.mode === 'real' ? '실전투자' : '모의투자'} · 계좌 ${s.account} · 1건 ${fmt(s.max_order)}원, 하루 ${fmt(s.max_daily)}원까지`
    : '한국투자증권 키를 넣으면 내 계좌를 보고 자동매매를 쓸 수 있습니다';
  $('setup-install').hidden = !s.web;
  $('setup-open').hidden = !s.configured;
  $('setup-delete').hidden = !s.configured;
  $('setup-form').hidden = s.configured || Boolean(s.web);
  if (s.web) { $('setup-sub').textContent = '내 컴퓨터에 설치해서 내 계좌로 씁니다'; return; }
  $('setup-open').setAttribute('aria-expanded', String(!s.configured));
  document.querySelector(`#setup-form [name=mode][value=${s.mode}]`).checked = true;
  $('su-order').value = s.max_order; $('su-stock').value = s.max_per_stock; $('su-daily').value = s.max_daily;
  $('su-key').placeholder = $('su-secret').placeholder = s.configured ? '그대로 쓰려면 비워 두세요' : '';
}

async function loadSetup() {
  if (SETUP.status) return;
  try { renderSetup(await api('GET', '/setup/status')); } catch (e) { /* 서버가 꺼져 있으면 상태 칩이 알린다 */ }
}

// 저장하면 서버가 새 설정으로 다시 뜬다. 뜬 뒤 한투에 실제로 연결되는지까지 확인해 알려 준다.
async function waitForRestart() {
  await new Promise(r => setTimeout(r, 1500));
  for (let i = 0; i < 40; i++) {
    try { return await api('GET', '/setup/status'); } catch (e) { await new Promise(r => setTimeout(r, 500)); }
  }
  throw new Error('프로그램이 다시 켜지지 않았습니다. 시작 파일을 다시 실행해 주세요');
}

async function submitSetup(e) {
  e.preventDefault();
  const v = id => document.getElementById(id).value.trim(), msg = document.getElementById('setup-msg');
  const mode = document.querySelector('#setup-form [name=mode]:checked').value;
  if (mode === 'real' && SETUP.status.mode !== 'real'
      && !confirm('실전투자로 바꿉니다. 자동매매를 켜면 실제 돈으로 주문이 나갑니다. 계속할까요?')) return;
  const button = e.target.querySelector('[type=submit]');
  button.disabled = true; msg.className = ''; msg.textContent = '저장하는 중…';
  try {
    await api('POST', '/setup/kis', { mode, app_key: v('su-key'), app_secret: v('su-secret'), account_no: v('su-account'),
      product_cd: v('su-product'), max_order: +v('su-order'), max_per_stock: +v('su-stock'), max_daily: +v('su-daily') });
    document.getElementById('su-key').value = document.getElementById('su-secret').value = '';
    msg.textContent = '한국투자증권에 연결하는 중…';
    const s = await waitForRestart();
    try {
      await api('GET', '/kis/status');
      await api('GET', '/kis/balance');
    } catch (err) {
      throw new Error('저장했지만 연결되지 않았습니다. 키, 계좌번호, 투자 방식이 서로 맞는지 확인하고 1분 뒤 다시 저장해 주세요');
    }
    renderSetup(s);
    msg.textContent = '';
    toast('내 계좌에 연결했습니다', 'info');
    loadAll(); loadBalance(); loadHotDates(); loadWatchlist(); loadForecast();
  } catch (err) { msg.className = 'pd-warn'; msg.textContent = err.message; }
  finally { button.disabled = false; }
}

async function deleteSetup() {
  if (!confirm('이 컴퓨터에 저장된 한투 키를 지울까요? 매매 기록은 남습니다.')) return;
  const msg = document.getElementById('setup-msg');
  try {
    await api('DELETE', '/setup/kis');
    renderSetup(await waitForRestart());
    msg.className = ''; msg.textContent = '키를 지웠습니다';
  } catch (err) { msg.className = 'pd-warn'; msg.textContent = err.message; }
}

document.getElementById('setup-form').addEventListener('submit', submitSetup);
document.getElementById('setup-delete').addEventListener('click', deleteSetup);
document.getElementById('setup-open').addEventListener('click', e => {
  const form = document.getElementById('setup-form');
  form.hidden = !form.hidden;
  e.currentTarget.setAttribute('aria-expanded', String(!form.hidden));
});
