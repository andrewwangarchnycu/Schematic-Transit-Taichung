// 語音詢問 (第 1 階段雛型)：不用 LLM，規則式解析＋現有資料計算＋語音播報
//   流程：語音 (Web Speech API，zh-TW) → 文字 → VA.parse() 意圖與地點 → VA.matchPlace() 對應站名／地標
//         → 用查詢頁現有資料 (站序、即時到站、時刻表) 算出答案 → 畫面顯示＋speechSynthesis 念出
//   支援的問法 (意圖)：
//     next_to     到／去 X 的公車何時來？我要去 X　　　　→ 附近站牌有哪些路線會到 X、最近兩班
//     board       這班／進站的車有到 X 嗎？　　　　　　　→ 最近站牌 3 分鐘內進站的車，各自會不會到 X
//     route_when  300 何時來？　　　　　　　　　　　　　 → 該路線在附近站牌的最近兩班
//     route_reach 300 有到 X 嗎？　　　　　　　　　　　　→ 從附近站牌搭該路線會不會到 X、最近一班
//   時間與路線一律由資料計算，解析只決定「問什麼」與「哪裡」
//   網址 ?ask=問句 可直接帶入 (例：iOS 捷徑聽寫後開啟)
//   解析函式 (VA.norm / parse / matchPlace) 不依賴網頁，tools/ask_test.js 可在 node 測試
(function (root) {
'use strict';
const VA = {};

// ---------- 文字正規化與數字 ----------
const CN = { 零: 0, '〇': 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function cnToNum(t) {
    if (/^[零〇一二兩三四五六七八九]+$/.test(t)) return t.split('').map(c => CN[c]).join('');   // 三零八 → 308
    let n = 0, cur = 0;
    for (const c of t) {
        if (c in CN) cur = CN[c];
        else if (c === '十') { n += (cur || 1) * 10; cur = 0; }
        else if (c === '百') { n += cur * 100; cur = 0; }
    }
    return String(n + cur);
}
VA.norm = s => String(s || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .toLowerCase().replace(/台/g, '臺').replace(/濕/g, '溼')
    .replace(/[\s，。？！、,.?!～~「」『』"'：:；;]/g, '')
    // 路線號碼的中文數字：三百零八路、三零八號 → 308路
    .replace(/([零〇一二兩三四五六七八九十百]+)(?=路公車|號|路$|路車|路的|路有|路何|路什|路幾|路多|路還|路會|路到|公車)/g, (m, g) => cnToNum(g));

// ---------- 意圖解析 ----------
const BOARD = /(這|那)一?(班|臺|輛|部|個)|進站|正在來|快到站|要進站|靠站|停在這|現在來的|剛來的/;
const WHEN = /(何時|什麼時候|甚麼時候|啥時|幾點|多久|幾分|多快|還要多久|來了沒|來了嗎|快來了嗎)/;
// 地點後面的結尾詞 (遇到就截斷)
const TAIL = '(?=的公車|的車|的巴士|的班車|的路線|公車|巴士|的|嗎|呢|吧|啊|沒有|何時|什麼|甚麼|啥|幾點|多久|還要|要搭|要坐|要怎|怎麼|該|搭|坐|會不會|會到|會來|會經過|可以|有沒有|有公車|有車|有嗎|有到|有經過|$)';
const PLACE_AFTER = new RegExp('(?:到|去|往|經過|停靠|停|開到|前往)(.+?)' + TAIL);
const PLACE_BEFORE = /^(.+?)的(?:公車|車|巴士|班車)/;
const ROUTE_RE = /(?:^|[^0-9a-z])((?:[黃綠紅藍橘幹]|跳蛙)?\d{1,4}(?:[a-z]|區|副|延|繞|區\d|副\d)?)(?:路|號|號公車|公車|的|$)?/g;
const PREFIX = /^(請問|我想要?|我要|想要?|幫我查|查一下|告訴我)+/;
const STRIP_END = /(那邊|那裡|這邊|附近|一下)+$/;
// routeSet：已知路線名 (Set)；有給時只接受存在的路線號碼
VA.parse = function (text, routeSet) {
    const t0 = VA.norm(text), t = t0.replace(PREFIX, '');
    let route = null;
    for (const m of t.matchAll(ROUTE_RE)) {
        const tok = m[1];
        if (!routeSet || routeSet.has(tok)) { route = tok; break; }
    }
    // 地點：「到 X」優先，其次「X 的公車」；去掉路線號碼本身
    let place = null;
    const tNoRoute = route ? t.replace(route, '') : t;
    let m = tNoRoute.match(PLACE_AFTER);
    if (m) place = m[1];
    else if ((m = tNoRoute.match(PLACE_BEFORE)) && !BOARD.test(m[1])) place = m[1];
    if (place) place = place.replace(PREFIX, '').replace(STRIP_END, '').replace(/^(路|號)+/, '');
    if (place && place.length < 2) place = null;
    const board = BOARD.test(t), when = WHEN.test(t);
    let intent = 'unknown';
    if (board) intent = 'board';
    else if (route && place) intent = 'route_reach';
    else if (route && (when || t === route || /^\d/.test(t))) intent = 'route_when';
    else if (place) intent = 'next_to';
    return { text: t0, intent, route, place };
};

// ---------- 地點比對：站名與地標，容許語音辨識的錯字 ----------
const base = k => k.replace(/\(.*?\)|（.*?）/g, '').replace(/站$/, '');
const bigrams = s => { const a = []; for (let i = 0; i < s.length - 1; i++) a.push(s.slice(i, i + 2)); return a; };
function dice(a, b) {
    const A = bigrams(a), B = bigrams(b);
    if (!A.length || !B.length) return 0;
    const pool = [...B]; let hit = 0;
    A.forEach(x => { const i = pool.indexOf(x); if (i >= 0) { hit++; pool.splice(i, 1); } });
    return 2 * hit / (A.length + B.length);
}
// 口語簡稱 → 站名／地標名 (正規化後比對；可再擴充)
VA.ALIAS = {
    一中街: '臺中一中', 一中商圈: '臺中一中', 一中: '臺中一中', 火車站: '臺中車站', 臺中火車站: '臺中車站', 臺中站: '臺中車站',
    高鐵站: '高鐵臺中站', 高鐵: '高鐵臺中站', 烏日高鐵: '高鐵臺中站', 榮總: '臺中榮總', 中國醫: '中國醫藥大學', 中國醫藥: '中國醫藥大學',
    歌劇院: '臺中國家歌劇院', 國家歌劇院: '臺中國家歌劇院', 市府: '市政府', 臺中市政府: '市政府', 中友: '中友百貨',
    科學博物館: '科博館', 自然科學博物館: '科博館', 逢甲夜市: '逢甲大學', 逢甲: '逢甲大學', 東海: '東海大學', 中興: '中興大學',
    清泉崗機場: '臺中國際機場', 臺中機場: '臺中國際機場', 機場: '臺中國際機場', 水湳: '水湳轉運中心', 朝馬: '朝馬轉運站',
};
// entries：[{ name, kind: 'station'|'poi', key?, ci? }]；回傳分數最低 (最符合) 的一組，分數相同時車站優先、購物／餐飲類地標最後
VA.matchPlace = function (q, entries, max = 8) {
    const q1 = VA.norm(q), al = VA.ALIAS[q1] || VA.ALIAS[base(q1)], qn = al ? VA.norm(al) : q1, qb = base(qn);
    if (qb.length < 2) return [];
    const out = [];
    for (const e of entries) {
        const key = e.key || (e.key = VA.norm(e.name)), b = e.base || (e.base = base(key));
        let sc;
        if (b === qb || key === qn) sc = 0;
        else if (b.startsWith(qb)) sc = 1;
        else if (b.includes(qb) || key.includes(qn)) sc = 2;
        else if (b.length >= 2 && qb.includes(b)) sc = 2.5;
        else { const d = dice(qb, b); if (d >= 0.6) sc = 3 + (1 - d); else continue; }
        out.push({ e, sc: sc + (e.kind === 'poi' ? (e.ci === 6 || e.ci === 7 ? 0.6 : 0.1) : 0) });
    }
    out.sort((a, b) => a.sc - b.sc || a.e.name.length - b.e.name.length);
    if (!out.length) return [];
    const best = Math.floor(out[0].sc);
    return out.filter(x => Math.floor(x.sc) === best).slice(0, max);
};

root.VA = VA;
if (typeof document === 'undefined') return;   // node 測試只用到上面

// =====================================================================
// 以下在查詢頁執行：使用頁面已有的 STOPS、ROUTES、STATIONS、routeOfStop、loadEta…
// =====================================================================
const ROUTE_SET = new Set(ROUTES.map(r => r.sub));
const NEAR_M = 400, BOARD_M = 150, POI_STOP_M = 300, SOON_MS = 3 * 60000;
let ENTRIES = null;
function entries() {
    if (ENTRIES && POI) return Promise.resolve(ENTRIES);
    return poiLoad().catch(() => null).then(() => {
        const seen = new Set(), list = [];
        STATIONS.forEach(s => { if (!seen.has(s.name)) { seen.add(s.name); list.push({ name: s.name, kind: 'station' }); } });
        (POI || []).forEach(p => list.push({ name: p.name, kind: 'poi', p, ci: p.ci, key: p.key }));
        return (ENTRIES = list);
    });
}
// 地點 → 目的站牌集合 (車站：同名各站牌；地標：300 m 內站牌)
const byName = new Map();
STOPS.forEach(s => { const k = s.name; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(s.i); });
function targetOf(hits) {
    const T = new Set(); let label = hits[0].e.name, lat = null, lng = null;
    hits.forEach(({ e }) => {
        if (e.kind === 'station') (byName.get(e.name) || []).forEach(i => T.add(i));
        else STOPS.forEach(s => { if (mDist(s, e.p) <= POI_STOP_M) T.add(s.i); });
    });
    const h = hits[0].e;
    if (h.kind === 'poi') { lat = h.p.lat; lng = h.p.lng; } else { const s = STOPS[[...T][0]]; if (s) { lat = s.lat; lng = s.lng; } }
    return { T, label, lat, lng, kind: h.kind };
}
// 目前位置：30 秒內的定位 → 重新定位 (8 秒) → 地圖中心
function here() {
    if (Loc.pos && Date.now() - Loc.pos.at < 30000) return Promise.resolve({ lat: Loc.pos.lat, lng: Loc.pos.lng, src: 'gps' });
    const center = () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng, src: 'map' }; };
    if (!navigator.geolocation) return Promise.resolve(center());
    return new Promise(ok => navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, src: 'gps' }), () => ok(center()),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }));
}
const nearStops = (pt, r) => STOPS.map(s => ({ s, d: mDist(s, pt) })).filter(x => x.d <= r).sort((a, b) => a.d - b.d);
// 即時到站 (1 次 API：站牌 StopUID 串 or)；沒有金鑰或失敗＝null
function etaFor(uids) {
    if (!uids.length) return Promise.resolve(null);
    uids = [...new Set(uids)].slice(0, 40);
    return loadEta('ask:' + uids.join(','), 'EstimatedTimeOfArrival/City/Taichung', { '$filter': uids.map(u => `StopUID eq '${u}'`).join(' or ') }, '語音詢問 即時').catch(() => null);
}
// 時刻表 (靜態檔，不耗 API)
const schedFor = routes => Promise.all([...new Set(routes)].map(rt => Promise.all([loadSchedule(rt).catch(() => null), loadS2S(rt).catch(() => null)]))).then(() => dayMemo.clear());
// 某路線某站的下兩班：即時優先，否則時刻表 → [{ ms, live }]
function nextAt(r, pos, eta) {
    const uid = STOPS[r.seq[pos]].uid, now = Date.now();
    const live = liveOfRows(eta ? eta.rows.filter(x => x.uid === uid && x.sub === r.sub && x.dir === r.dir) : [], now);
    if (live.t.length) return live.t.slice(0, 2).map(q => ({ ms: q.ms, live: true }));
    const t = timesAt(r, pos, todayKey());
    if (t.pending || !t.times) return [];
    const nm = nowMin(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
    return t.times.filter(x => x >= nm).slice(0, 2).map(x => ({ ms: d0.getTime() + x * 60000, live: false }));
}
const hasLive = (c, eta) => !!eta && liveOfRows(eta.rows.filter(x => x.uid === c.s.uid && x.sub === c.r.sub && x.dir === c.r.dir)).t.length > 0;
const minTxt = it => { const m = Math.round((it.ms - Date.now()) / 60000); return it.live ? (m <= 0 ? '即將進站' : `${m} 分鐘後`) : `${fmt(minOfMs(it.ms))}（表定）`; };
const minSay = it => { const m = Math.round((it.ms - Date.now()) / 60000); return it.live ? (m <= 0 ? '即將進站' : `${m}分鐘後`) : `表定${fmt(minOfMs(it.ms)).replace(':', '點')}分`; };
const subSay = sub => sub.replace(/^(\d+)/, '$1號');

// ---- next_to：附近站牌有哪些路線會到 T ----
async function ansNextTo(P, tg, rtFilter) {
    const near = nearStops(P, NEAR_M);
    if (near.some(x => tg.T.has(x.s.i))) return { say: `${tg.label}就在你附近，約 ${Math.round(Math.min(...near.filter(x => tg.T.has(x.s.i)).map(x => x.d)))} 公尺，可以走過去。`, items: [] };
    const cand = new Map();
    near.forEach(({ s, d }) => routeOfStop[s.i].forEach(([ri, pos]) => {
        const r = ROUTES[ri];
        if (rtFilter && !rtMatch(r, rtFilter)) return;
        let q = -1;
        for (let k = pos + 1; k < r.seq.length; k++) if (tg.T.has(r.seq[k])) { q = k; break; }
        if (q < 0) return;
        const b = cand.get(ri);
        if (!b || d < b.d) cand.set(ri, { r, pos, q, s, d });
    }));
    if (!cand.size) return { say: `附近 ${NEAR_M} 公尺內沒有直達${tg.label}的公車，可以改用「規劃」查轉乘。`, items: [] };
    const list = [...cand.values()];
    const eta = await etaFor(list.map(c => c.s.uid));
    await schedFor(list.filter(c => !hasLive(c, eta)).map(c => c.r.route));
    const items = [];
    list.forEach(c => nextAt(c.r, c.pos, eta).forEach(it => items.push({ ...c, ...it })));
    items.sort((a, b) => a.ms - b.ms);
    const top = items.slice(0, 2);
    if (!top.length) return { say: `會到${tg.label}的路線有 ${[...new Set(list.map(c => c.r.sub))].slice(0, 5).join('、')}，但今天已經沒有班次。`, items: list.map(c => ({ ...c, none: true })) };
    const a = top[0], b = top[1];
    let say = `到${tg.label}：${subSay(a.r.sub)}往${destOf(a.r)}，${minSay(a)}到${a.s.name}，坐${a.q - a.pos}站。`;
    if (b) say += b.r === a.r ? `下一班${minSay(b)}。` : `另外${subSay(b.r.sub)}，${minSay(b)}到${b.s.name}。`;
    return { say, items: items.slice(0, 6), eta: !!eta };
}
// ---- board：最近站牌即將進站的車，各自會不會到 T ----
async function ansBoard(P, tg, rtFilter) {
    let near = nearStops(P, BOARD_M);
    if (!near.length) near = nearStops(P, NEAR_M).slice(0, 4);
    if (!near.length) return { say: '附近找不到公車站牌。', items: [] };
    const eta = await etaFor(near.map(x => x.s.uid));
    if (!eta) return { say: '要知道哪一班正在進站需要即時資料，請先設定 TDX 金鑰。', items: [] };
    const now = Date.now(), seen = new Set(), items = [];
    eta.rows.forEach(x => {
        const ms = [x.dl, ...(x.ests || []).map(q => q.dl)].filter(v => v != null && v > now - 60000).sort((p, q) => p - q)[0];
        if (ms == null) return;
        const r = ROUTES.find(y => y.sub === x.sub && y.dir === x.dir);
        if (!r || (rtFilter && !rtMatch(r, rtFilter))) return;
        const pos = r.seq.findIndex(si => STOPS[si].uid === x.uid);
        if (pos < 0 || seen.has(r.i)) return;
        seen.add(r.i);
        let q = -1;
        if (tg) for (let k = pos + 1; k < r.seq.length; k++) if (tg.T.has(r.seq[k])) { q = k; break; }
        items.push({ r, pos, q, s: STOPS[r.seq[pos]], ms, live: true, reach: tg ? q >= 0 : null });
    });
    items.sort((a, b) => a.ms - b.ms);
    const soon = items.filter(x => x.ms - now <= SOON_MS);
    const pick = (soon.length ? soon : items.slice(0, 2)).slice(0, 4);
    if (!pick.length) return { say: '附近站牌目前沒有即將進站的公車。', items: [] };
    const one = x => `${subSay(x.r.sub)}往${destOf(x.r)}${soon.length ? '' : `，${minSay(x)}`}${tg ? (x.reach ? `，會到${tg.label}，坐${x.q - x.pos}站` : `，不會到${tg.label}`) : ''}`;
    const say = (soon.length ? (pick.length > 1 ? `即將進站的有${pick.length}班：` : '即將進站的是') : '三分鐘內沒有車進站，最近的是') + pick.map(one).join('；') + '。';
    return { say, items: pick };
}
// ---- route_when：該路線在附近站牌的最近兩班 ----
async function ansRouteWhen(P, rt) {
    const near = nearStops(P, 600), cand = new Map();
    near.forEach(({ s, d }) => routeOfStop[s.i].forEach(([ri, pos]) => {
        const r = ROUTES[ri];
        if (!rtMatch(r, rt) || pos === r.seq.length - 1) return;
        const b = cand.get(ri); if (!b || d < b.d) cand.set(ri, { r, pos, s, d, q: -1 });
    }));
    if (!cand.size) return { say: `附近 600 公尺內沒有 ${rt} 的站牌。`, items: [] };
    const list = [...cand.values()];
    const eta = await etaFor(list.map(c => c.s.uid));
    await schedFor(list.filter(c => !hasLive(c, eta)).map(c => c.r.route));
    const items = [];
    list.forEach(c => nextAt(c.r, c.pos, eta).forEach(it => items.push({ ...c, ...it })));
    items.sort((a, b) => a.ms - b.ms);
    if (!items.length) return { say: `${subSay(rt)}今天在附近已經沒有班次。`, items: list.map(c => ({ ...c, none: true })) };
    // 兩個方向各報一班
    const byDir = []; items.forEach(x => { if (!byDir.some(y => y.r.dir === x.r.dir && y.r.sub === x.r.sub)) byDir.push(x); });
    const say = byDir.slice(0, 2).map(x => `${subSay(x.r.sub)}往${destOf(x.r)}，${minSay(x)}到${x.s.name}`).join('；') + '。';
    return { say, items: items.slice(0, 6), eta: !!eta };
}
const rtMatch = (r, tok) => r.sub === tok || r.route === tok;

// ---------- 問答主流程 ----------
VA.ask = async function (alts) {
    alts = (Array.isArray(alts) ? alts : [alts]).filter(Boolean);
    const ents = await entries();
    // 多個辨識候選：取第一個能解析出意圖、且地點對得到的
    let pr = null, hits = null;
    for (const a of alts) {
        const x = VA.parse(a, ROUTE_SET);
        const h = x.place ? VA.matchPlace(x.place, ents) : null;
        if (x.intent !== 'unknown' && (!x.place || (h && h.length))) { pr = x; hits = h; break; }
        if (!pr) { pr = x; hits = h; }
    }
    // 只說地名 (例：「紅竹巷」)：整句對得到站名／地標就當作「到這裡的公車」
    if (pr && pr.intent === 'unknown' && !pr.route) {
        const h = VA.matchPlace(pr.text, ents);
        if (h.length && h[0].sc < 2) { pr = { ...pr, intent: 'next_to', place: pr.text }; hits = h; }
    }
    if (!pr || pr.intent === 'unknown') return { pr, say: '聽不太懂，可以試試：「到科博館的公車何時來」、「這班車有到逢甲大學嗎」、「300 何時來」。', items: [] };
    if (pr.place && (!hits || !hits.length)) return { pr, say: `找不到「${pr.place}」這個地點，請再說一次或換個名稱。`, items: [] };
    const tg = hits && hits.length ? targetOf(hits) : null;
    const P = await here();
    let res;
    if (pr.intent === 'next_to') res = await ansNextTo(P, tg);
    else if (pr.intent === 'route_reach') res = await ansNextTo(P, tg, pr.route);
    else if (pr.intent === 'route_when') res = await ansRouteWhen(P, pr.route);
    else res = await ansBoard(P, tg, pr.route);
    if (pr.intent === 'route_reach' && !res.items.length && /沒有直達/.test(res.say)) res.say = `從附近搭${subSay(pr.route)}不會到${tg.label}。`;
    return { pr, tg, P, alts: hits ? hits.map(h => h.e.name) : [], ...res };
};

// ---------- 介面：對話框、語音辨識、語音播報 ----------
const css = `
#va-dlg { position: fixed; inset: 0; z-index: 3000; display: none; align-items: flex-end; justify-content: center; background: rgba(0,0,0,.25); }
#va-dlg.on { display: flex; }
#va-dlg .va-box { width: min(560px, calc(100% - 16px)); margin: 0 8px max(10px, env(safe-area-inset-bottom)); max-height: 78vh; overflow: auto; background: var(--pop, #26292d); color: var(--text, #eee);
  border-radius: 22px; padding: 14px 16px; box-shadow: 0 8px 30px rgba(0,0,0,.35); -webkit-backdrop-filter: blur(18px) saturate(180%); backdrop-filter: blur(18px) saturate(180%); }
#va-dlg .va-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
#va-dlg .va-head b { flex: 1; font-size: 16px; }
#va-dlg .va-x { background: none; border: 0; color: inherit; font-size: 18px; cursor: pointer; }
#va-dlg .va-heard { font-size: 15px; min-height: 20px; color: var(--muted, #aaa); }
#va-dlg .va-heard.final { color: inherit; font-weight: 600; }
#va-dlg .va-ans { margin: 8px 0; font-size: 16px; line-height: 1.5; }
#va-dlg .va-meta { font-size: 12px; color: var(--muted, #999); margin-bottom: 4px; }
#va-dlg .va-it { display: flex; align-items: center; gap: 8px; padding: 7px 4px; border-top: 1px solid rgba(128,128,128,.2); cursor: pointer; font-size: 14px; }
#va-dlg .va-it .badge { flex-shrink: 0; }
#va-dlg .va-it .t { margin-left: auto; white-space: nowrap; font-weight: 600; }
#va-dlg .va-it .no { color: #d9534f; } #va-dlg .va-it .yes { color: #2e9d4a; }
#va-dlg .va-row { display: flex; gap: 8px; margin-top: 10px; align-items: center; }
#va-dlg .va-row input { flex: 1; min-width: 0; font: inherit; font-size: 15px; padding: 8px 12px; border-radius: 999px; border: 1px solid rgba(128,128,128,.4); background: transparent; color: inherit; }
#va-dlg .va-mic { width: 48px; height: 48px; border-radius: 50%; border: 0; background: #1a73e8; color: #fff; font-size: 22px; cursor: pointer; flex-shrink: 0; }
#va-dlg .va-mic.rec { background: #e53935; animation: vapulse 1s ease-in-out infinite; }
@keyframes vapulse { 50% { box-shadow: 0 0 0 10px rgba(229,57,53,.2); } }
#va-dlg .va-ex { font-size: 12px; color: var(--muted, #999); margin-top: 8px; line-height: 1.6; }
#va-dlg .va-ex span { cursor: pointer; text-decoration: underline dotted; }
`;
const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
const dlg = document.createElement('div');
dlg.id = 'va-dlg';
dlg.innerHTML = `<div class="va-box" role="dialog" aria-label="語音詢問">
  <div class="va-head"><b>🎤 語音詢問</b><button class="va-x" data-va="speak" title="再念一次">🔊</button><button class="va-x" data-va="close" title="關閉">✕</button></div>
  <div class="va-heard" id="va-heard">按麥克風，說出你的問題</div>
  <div class="va-ans" id="va-ans"></div><div id="va-list"></div>
  <div class="va-row"><button class="va-mic" id="va-mic" title="按一下開始說話">🎤</button><input id="va-text" placeholder="或輸入：到科博館的公車何時來" enterkeyhint="send"></div>
  <div class="va-ex">試試：<span>到科博館的公車何時來</span>、<span>這班車有到逢甲大學嗎</span>、<span>300 何時來</span>、<span>300 有到臺中車站嗎</span></div></div>`;
document.body.appendChild(dlg);
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, lastSay = '';
const $v = id => document.getElementById(id);
function speak(text) {
    if (!window.speechSynthesis || !text) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/（表定）/g, '').replace(/[（）]/g, ''));
    u.lang = 'zh-TW'; u.rate = 1.05;
    const v = speechSynthesis.getVoices().find(x => /zh[-_]TW/i.test(x.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
}
function render(res) {
    lastSay = res.say;
    $v('va-ans').textContent = res.say;
    const meta = [];
    if (res.pr) meta.push(`解析：${({ next_to: '到某地的公車', board: '進站的車會不會到', route_when: '路線何時來', route_reach: '路線會不會到', unknown: '未知' })[res.pr.intent]}${res.pr.route ? ` · 路線 ${res.pr.route}` : ''}${res.pr.place ? ` · 地點「${res.pr.place}」→ ${res.tg ? res.tg.label : '找不到'}` : ''}`);
    if (res.P) meta.push(res.P.src === 'gps' ? '起點：目前位置' : '起點：地圖中心 (未取得定位)');
    if (res.items && res.items.length && res.eta === false) meta.push('沒有即時資料，使用時刻表');
    $v('va-list').innerHTML = (meta.length ? `<div class="va-meta">${meta.map(esc).join('<br>')}</div>` : '') + (res.items || []).map((x, i) =>
        `<div class="va-it" data-i="${i}">${badge(x.r.sub)}<div style="min-width:0"><div>往 ${esc(destOf(x.r))}</div><div class="va-meta">${esc(x.s.name)}${x.d != null ? ` · 步行 ${Math.round(x.d)} m` : ''}${x.q >= 0 ? ` · 坐 ${x.q - x.pos} 站` : ''}</div></div>`
        + `<span class="t">${x.none ? '今日無班次' : minTxt(x)}${x.reach === true ? ' <span class="yes">會到</span>' : x.reach === false ? ' <span class="no">不會到</span>' : ''}</span></div>`).join('');
    $v('va-list').querySelectorAll('[data-i]').forEach(e => e.onclick = () => { const x = res.items[+e.dataset.i]; close(); openRoute(x.r.sub, x.r.dir, x.s.name); });
    speak(res.say);
}
async function run(alts) {
    const first = Array.isArray(alts) ? alts[0] : alts;
    $v('va-heard').textContent = '「' + first + '」'; $v('va-heard').classList.add('final');
    $v('va-ans').textContent = '查詢中…'; $v('va-list').innerHTML = '';
    try { render(await VA.ask(alts)); } catch (e) { render({ say: '查詢失敗：' + e.message, items: [] }); }
}
function listen() {
    // iOS：語音播報要在使用者點擊時先啟用一次
    if (window.speechSynthesis) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance('')); }
    if (!SR) { $v('va-heard').textContent = '這個瀏覽器不支援語音辨識，請直接輸入'; $v('va-text').focus(); return; }
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'zh-TW'; rec.interimResults = true; rec.maxAlternatives = 3; rec.continuous = false;
    $v('va-mic').classList.add('rec'); $v('va-heard').classList.remove('final'); $v('va-heard').textContent = '請說…'; $v('va-ans').textContent = ''; $v('va-list').innerHTML = '';
    let done = false;
    rec.onresult = e => {
        const r = e.results[e.results.length - 1];
        $v('va-heard').textContent = r[0].transcript;
        if (r.isFinal && !done) { done = true; run([...r].map(a => a.transcript)); }
    };
    rec.onerror = e => { $v('va-heard').textContent = e.error === 'not-allowed' ? '沒有麥克風權限' : e.error === 'no-speech' ? '沒有聽到聲音，請再按一次' : '語音辨識錯誤：' + e.error; };
    rec.onend = () => { $v('va-mic').classList.remove('rec'); rec = null; };
    rec.start();
}
function open(start) { dlg.classList.add('on'); entries(); if (start) listen(); }
function close() { dlg.classList.remove('on'); if (rec) rec.abort(); if (window.speechSynthesis) speechSynthesis.cancel(); }
dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
dlg.querySelector('[data-va="close"]').onclick = close;
dlg.querySelector('[data-va="speak"]').onclick = () => speak(lastSay);
$v('va-mic').onclick = listen;
$v('va-text').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { run(e.target.value.trim()); e.target.blur(); } });
dlg.querySelectorAll('.va-ex span').forEach(s => s.onclick = () => { $v('va-text').value = s.textContent; run(s.textContent); });
VA.open = open; VA.close = close; VA.run = run;
// 網址 ?ask=問句 (iOS 捷徑等)：直接查詢 (語音播報可能要再按 🔊，瀏覽器限制自動發聲)
const q = new URLSearchParams(location.search).get('ask');
if (q) { open(false); $v('va-text').value = q; run(q); }
})(typeof window !== 'undefined' ? window : globalThis);
