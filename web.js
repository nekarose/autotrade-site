// 공개 웹 페이지용. 서버 대신 같은 폴더의 feed.json만 읽는다. 시세와 계좌는 없다.
(() => {
  let feed, at = 0;
  const load = () => {
    if (!feed || Date.now() - at > 300000) {
      at = Date.now();
      feed = fetch('feed.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('자료를 불러오지 못했습니다'); return r.json(); });
      feed.catch(() => { feed = null; });
    }
    return feed;
  };
  window.WEB_API = async (method, path) => {
    const url = new URL(path, 'http://x'), q = url.searchParams, d = await load(), dates = Object.keys(d.history).sort().reverse();
    const rows = (date, preset) => (d.history[date] || []).slice(0, preset === 'watchlist_top5' ? 5 : 10);
    const get = {
      '/setup/status': () => ({ local: true, web: true, configured: false, mode: 'virtual' }),
      '/external/watchlist': () => d.watchlist,
      '/external/watchlist/prices': () => ({}),
      '/external/watchlist/history': () => q.get('date') ? { items: rows(q.get('date')) } : { dates },
      '/external/hot-dates': () => dates,
      '/external/hot-snapshots': () => rows(q.get('date') || dates[0], q.get('preset')),
      '/external/market-date': () => ({ last_trading_date: d.market_date }),
      '/external/presets': () => [['watchlist', '우선관찰 10종목'], ['watchlist_top5', '우선관찰 5종목']].map(([key, label]) =>
        ({ key, label, available: true, latest_date: dates[0], latest_count: rows(dates[0], key).length })),
      '/external/forecast': () => d.forecast,
    }[url.pathname];
    if (method !== 'GET' || !get) throw new Error('설치판에서 쓸 수 있습니다');
    return get();
  };
})();
