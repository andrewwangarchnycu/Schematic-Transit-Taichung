// 轉乘看板共用：狀態、設定、TDX 查詢、班次推算 (board-taichung.html 與 board-m.html 共用)
// 頁面需提供 render() 與 foot()；資料 B.d (data/board-<站>.json)、B.tt (data/board-<站>-times.json)
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const pad = n => String(n).padStart(2, '0');
const LS = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const B = { d: null, eta: new Map(), coach: [], at: 0, err: '', li: 0, timer: null, tok: null };
// 標題「轉乘資訊」多國語言 (接在英文標題右邊，跟著語言輪播)
const XFER_T = { ja: '乗り換え案内', ko: '환승 안내', th: 'ข้อมูลการเปลี่ยนรถ', id: 'Informasi Transit', ms: 'Info Pertukaran', vi: 'Thông tin chuyển xe' };
const cfg = () => Object.assign({ id: '', secret: '', int: 120, rot: 20, lang: 8 }, LS.get('board_tdx') || {});
const paused = () => cfg().rot === 0;   // 暫停輪播：不換頁，點開的全螢幕方向也不會 90 秒後自動收合
const keyOf = () => { const c = cfg(); if (c.id && c.secret) return c; const w = window.TDX_LOCAL_KEY; return w && w.id ? { id: w.id, secret: w.secret, int: c.int } : null; };
// 路線號碼牌顏色：資料有指定 (臺灣大道 300–310 藍、其他 3XX 淺藍)，否則依方向色調由號碼雜湊
const hueOf = c => { const m = /^#(..)(..)(..)$/.exec(c); if (!m) return 200; const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
const noColor = (g, row) => { if (row.color) return row.color; let h = 0; for (const ch of row.sub) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `hsl(${(hueOf(g.color) + (h % 50) - 25 + 360) % 360}, ${55 + h % 20}%, ${36 + (h >> 3) % 12}%)`; };
const light = c => /^#7f|^#8|^#9|^#a|^#b|^#c|^#d|^#e|^#f/i.test(c);
// 車站：網址 ?s=taichung (預設) 或 ?s=shuinan；資料 data/board-<站>.json、data/board-<站>-times.json
const SID = (new URLSearchParams(location.search).get('s') || 'taichung').replace(/[^a-z0-9-]/gi, '');
const STATIONS_LIST = ['taichung', 'shuinan'];
const COACH_G = { id: 'coach', color: '#b5452d', name: { zh: '國道・公路客運', en: 'Intercity Coaches (Transfer Center)', ja: '高速・路線バス', ko: '고속·시외버스', th: 'รถโดยสารระหว่างเมือง', id: 'Bus Antarkota', ms: 'Bas Ekspres', vi: 'Xe khách liên tỉnh' } };
const grpOf = id => id === 'coach' ? COACH_G : B.d.groups.find(x => x.id === id);
const lmNames = (row, lang) => row.lms.map(k => (B.d.landmarks[k] || {})[lang] || B.d.landmarks[k].zh).join(lang === 'zh' || lang === 'ja' ? '・' : ' · ');
// ---------- 班次 ----------
// 全日表定時刻 (data/board-taichung-times.json，網站班表推算)＋即時到站預估
//   下一班：有即時預估就用預估，並對到最接近的表定班次 (±20 分) → 差 2 分以上標早到／遲到
//   後續班次：表定時刻 (班距發車沒有逐班時刻的路線不列，改標班距)
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayTypeOf = w => w === 6 ? 'sat' : w === 0 ? 'sun' : 'wd';
const dayType = () => dayTypeOf(new Date().getDay());
// 今日班次加上跨午夜的夜間班次 (例 326：0:17–4:52)
//   晚上 6 點後：接上明天凌晨 4 點前的班次 (照明天的日型)，記成 24:xx
//   凌晨 4 點前：接回前一天寫成 24:xx 的班次 (照前一天的日型)
function nightTimes(o) {
    const w = new Date().getDay(), nm = nowMin(), t = (o[dayTypeOf(w)] || []).slice();
    if (nm >= 18 * 60) (o[dayTypeOf((w + 1) % 7)] || []).filter(m => m < 240).forEach(m => t.push(m + 1440));
    if (nm < 240) (o[dayTypeOf((w + 6) % 7)] || []).filter(m => m >= 1440).forEach(m => t.push(m - 1440));
    return [...new Set(t)].sort((a, b) => a - b);
}
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const msOfMin = m => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() + m * 60000; };
// 今日班次：有每日營運時刻表時和平常表定比對 → cancel (平常有、今日沒有＝取消)、add (今日加開)、re (改點：取消與加開相差 15 分內視為同一班改時間)
//   每日表某方向整個缺 (TDX 偶有缺漏)、或平常班次對得上的不到八成 (資料對不上，例 2026-12-18 的 300 全線站名相同、時刻差 5 分)，照平常表定、不標取消
const TOL = 4;
function ttOf(row) {
    const key = `${row.sub}|${row.dir}|${row.uid}`, o = B.tt && B.tt.times[key];
    const base = o ? { times: nightTimes(o), hw: (o.hw && o.hw[dayType()]) || [], off: o.off } : { times: [], hw: [], off: undefined };
    const raw = B.daily && B.daily.date === todayKey() && B.daily.map[key];
    if (!raw) return base;
    const near = (arr, m) => arr.some(x => Math.abs(x - m) <= TOL);
    // 每日表凌晨 00:xx：平常表定寫成 24:xx (前一天營運的延續) 就照那樣算
    const dl = raw.map(m => m < 180 && near(base.times, m + 1440) ? m + 1440 : m).sort((a, b) => a - b);
    let cancel = base.times.filter(m => !near(dl, m)), add = dl.filter(m => !near(base.times, m));
    if (!base.times.length || cancel.length > base.times.length * 0.2 || add.length > dl.length * 0.2) return base;
    const re = new Map();
    cancel = cancel.filter(c => { const a = add.filter(x => !re.has(x) && Math.abs(x - c) <= 15).sort((x, y) => Math.abs(x - c) - Math.abs(y - c))[0]; if (a === undefined) return true; re.set(a, c); return false; });
    return { times: dl, hw: base.hw, off: base.off, cancel, add: new Set(add.filter(a => !re.has(a))), re, daily: true };
}
function hwNow(hw) { const m = nowMin(), h = hw.find(x => m >= x[0] && m < x[1]); return h ? (h[2] === h[3] ? `${h[2]}` : `${h[2]}–${h[3]}`) : ''; }
// 一條路線的班次：[{ t (ms), st: 'eta'|'sched'|'cancel'|'skip'|'nodep'|'early'|'delay'|'ctrl'|'last'|'off'|'none', sched (ms 或 null), k (第幾班), add (加開), bs (車輛狀態) }]
//   cancel：每日營運時刻表沒有這班 (今日取消)
//   skip：即時預估的下一班對到較晚的班次，較早那班已過起站發車時間卻沒有車＝疑似未發車
//   ctrl：交管不停靠 (StopStatus 2)
// 公車位置 → 沿路線到本站的距離 (公尺；正＝還沒到、負＝已過站)：投影到路線站牌連線，離路線超過 150 m 的不算
function distToStop(path, lat, lng) {
    const P = path.p, o = P[path.i], xy = p => [(p[1] - o[1]) * 101700, (p[0] - o[0]) * 110900], b = xy([lat, lng]);
    let best = null, acc = 0, at = 0;
    for (let j = 1; j < P.length; j++) {
        const a = xy(P[j - 1]), c = xy(P[j]), dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy);
        const t = L ? Math.max(0, Math.min(1, ((b[0] - a[0]) * dx + (b[1] - a[1]) * dy) / (L * L))) : 0;
        const off = Math.hypot(b[0] - a[0] - t * dx, b[1] - a[1] - t * dy);
        if (!best || off < best.off) best = { off, along: acc + t * L };
        if (j === path.i) at = acc + L;
        acc += L;
    }
    return best && best.off <= 150 ? at - best.along : null;
}
// 有「疑似未發車」時：路上 (本站前) 的車數 ≥ 已從起站發車、還沒到本站的班次數 → 都有車，只是遲發 (預估對的其實是最早那班)；
//   車不夠 → 缺的班次：本站剛過 (1.2 km 內) 有車的算提早離站，其餘確認未發車
function posCheck(row, T, skips, best, nm) {
    const pk = row.sub + '|' + row.dir, path = B.d.paths && B.d.paths[pk];
    if (!path || !B.posKeys || !B.posKeys.has(pk)) return null;   // 沒查到位置 → 照舊「疑似」
    const ds = (B.buses.get(pk) || []).map(b => distToStop(path, b.lat, b.lng)).filter(d => d !== null);
    const up = ds.filter(d => d > 30).length, passed = ds.filter(d => d <= 30 && d >= -1200).length;
    const onRoad = Math.max(skips.length + 1, T.times.filter(m => m >= nm - 1 && (T.off === undefined ? m - nm < 10 : m - T.off < nm)).length);
    if (up >= onRoad) return { delay: true };
    const miss = onRoad - up, st = skips.map((m, i) => i < Math.min(passed, miss) ? 'early' : i < miss ? 'nodep' : 'delay');
    return { st };
}
function tripsOf(row, raw) {
    const e = B.eta.get(`${row.uid}|${row.sub}|${row.dir}`), T = ttOf(row), nm = nowMin();
    const up = T.times.filter(m => m >= nm - 1);
    const out = [], extra = [];
    if (e && e.StopStatus === 2) return [{ t: Date.now(), st: 'ctrl', k: 0 }];
    let after = nm - 1;
    if (e && e.EstimateTime !== undefined && e.EstimateTime !== null && e.StopStatus === 0) {
        const pm = (B.at + e.EstimateTime * 1000 - msOfMin(0)) / 60000;
        // 對到最接近的表定班次 (±20 分)
        let best = null; T.times.forEach(m => { if (Math.abs(m - pm) <= 20 && (best === null || Math.abs(m - pm) < Math.abs(best - pm))) best = m; });
        const bs = (B.bus && e.PlateNumb && B.bus.get(e.PlateNumb)) || null;
        const eo = { t: msOfMin(pm), st: 'eta', sched: best === null ? null : msOfMin(best), k: 0, add: best !== null && T.add && T.add.has(best), bs };
        out.push(eo);
        // 較早的班次還沒過本站、也已過起站發車時間，但下一班車是較晚那班 → 疑似未發車 (有公車位置時再判斷)
        const skips = best === null ? [] : T.times.filter(m => m < best - 2 && m >= nm - 1 && (T.off === undefined ? m - nm < 10 : m - T.off < nm));
        const pc = skips.length && !raw ? posCheck(row, T, skips, best, nm) : null;
        if (pc && pc.delay) {
            // 每班都有車在路上：預估到站的是最早那班 (遲發)，其他疑似的也是遲發，原本對到的班次照表定
            eo.sched = msOfMin(skips[0]); eo.add = false;
            skips.slice(1).forEach(m => extra.push({ t: msOfMin(m), st: 'delay', sched: msOfMin(m) }));
            extra.push({ t: msOfMin(best), st: 'sched', sched: msOfMin(best) });
        } else skips.forEach((m, i) => extra.push({ t: msOfMin(m), st: pc ? pc.st[i] : 'skip', sched: msOfMin(m) }));
        after = Math.max(pm, best === null ? pm : best) + 0.5;
    } else if (e && e.NextBusTime && !up.length) { out.push({ t: Date.parse(e.NextBusTime), st: 'sched', sched: null, k: 0 }); }
    T.times.filter(m => m > after).forEach(m => out.push({ t: msOfMin(m), st: 'sched', sched: msOfMin(m), k: out.length, add: T.add && T.add.has(m), re: T.re && T.re.has(m) ? msOfMin(T.re.get(m)) : null }));
    if (!out.length) out.push({ t: Infinity, st: e ? (e.StopStatus === 3 ? 'last' : e.StopStatus === 4 ? 'off' : 'none') : 'none', k: 0 });
    // 今日取消／疑似未發車：放在後續班次裡 (依時間排序時落在正確位置)
    (T.cancel || []).filter(m => m >= nm - 1).forEach(m => extra.push({ t: msOfMin(m), st: 'cancel', sched: msOfMin(m) }));
    extra.forEach(x => { x.k = out.length; out.push(x); });
    return out;
}
function timeHtml(n, hw) {
    const now = Date.now(), hwTxt = hw ? `班距 ${hw} 分` : '';
    if (n.t === Infinity) return `<div class="tm off">${n.st === 'last' ? '末班已過<small>No more buses</small>' : n.st === 'off' ? '今日停駛<small>No service</small>' : '—'}</div>`;
    if (n.st === 'ctrl') return `<div class="tm alert ctrl">交管不停靠<small>Not stopping</small></div>`;
    // 疑似未發車再用公車位置判斷：確認未發車、提早離站、遲發
    const XL = { cancel: ['', '今日取消 Cancelled'], skip: ['', '疑似未發車 No bus?'], nodep: ['', '確認未發車 No bus'], early: [' lft', '提早離站 Left early'], delay: [' dly', '遲發 · Delayed'] };
    if (XL[n.st]) { const d = new Date(n.t); return `<div class="tm cxl${XL[n.st][0]}"><s>${pad(d.getHours())}:${pad(d.getMinutes())}</s><small>${XL[n.st][1]}</small></div>`; }
    // 剩 3 分鐘內：有即時預估 3–1.5 分「即將進站」、1.5 分內「進站中」(閃)；只有表定時刻維持原本時間，3–1.5 分小字「即將進站」、1.5 分內白字閃爍
    const s = (n.t - now) / 1000, near = s <= 90 ? ['進站中', 'Arrived', ' arr'] : s <= 180 ? ['即將進站', 'Arriving', ''] : null;
    const bsTxt = n.bs && BUS_ST[n.bs.s];
    if (bsTxt) { const d = new Date(n.t); return `<div class="tm ${bsTxt[2]}">${near ? near[0] : `${pad(d.getHours())}:${pad(d.getMinutes())}`}<small>⚠ ${bsTxt[0]} ${bsTxt[1]}</small></div>`; }
    if (near && n.st === 'eta') return `<div class="tm soon${near[2]}">${near[0]}<small>${near[1]}</small></div>`;
    const d = new Date(n.t), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`, m = Math.max(0, Math.round(s / 60));
    if (near) return s <= 90 ? `<div class="tm bl">${hm}<small>表定 · Sched.</small></div>` : `<div class="tm">${hm}<small class="ar">即將進站 Arriving</small></div>`;
    if (n.st === 'eta' && n.sched) {
        const diff = Math.round((n.t - n.sched) / 60000), sd = new Date(n.sched);
        if (Math.abs(diff) >= 2) return `<div class="tm diff ${diff < 0 ? 'early' : 'late'}"><s>${pad(sd.getHours())}:${pad(sd.getMinutes())}</s>${hm}<small>${diff < 0 ? `早 ${-diff} 分 · ${-diff} min early` : `遲 ${diff} 分 · ${diff} min late`}</small></div>`;
        return `<div class="tm">${hm}<small>準點 · On time</small></div>`;
    }
    if (n.st === 'eta') return `<div class="tm">${hm}<small>${hwTxt || `約 ${m} 分 · ${m} min`}</small></div>`;
    if (n.add) return `<div class="tm">${hm}<small class="ad">加班 · Extra</small></div>`;
    if (n.re) { const od = new Date(n.re); return `<div class="tm diff late"><s>${pad(od.getHours())}:${pad(od.getMinutes())}</s>${hm}<small>今日改點 · Retimed</small></div>`; }
    return `<div class="tm">${hm}<small>${n.k ? '表定 · Sched.' : hwTxt || '表定 · Sched.'}</small></div>`;
}
// 車輛狀態 (公車動態 A1 BusStatus)：正常 (0) 不標
const BUS_ST = { 1: ['車禍', 'Accident', 'alert'], 2: ['故障', 'Breakdown', 'alert'], 3: ['塞車', 'Traffic jam', 'warn'], 4: ['緊急求援', 'Emergency', 'alert'], 5: ['加油', 'Refueling', 'warn'],
    98: ['偏移路線', 'Off route', 'warn'], 99: ['非營運狀態', 'Not in service', 'alert'], 100: ['客滿', 'Full', 'warn'], 101: ['包車出租', 'Chartered', 'alert'] };
// 營運業者：聯營路線用即時到站的車牌對應業者 (公車動態每 30 分鐘更新一次對照，存本機)；對不到時列出聯營各家
function opsOf(row) {
    const e = B.eta.get(`${row.uid}|${row.sub}|${row.dir}`), pl = e && e.PlateNumb, m = (B.plateOp || {}).map || {};
    return pl && m[pl] ? [m[pl]] : row.ops || [];
}
function tagHtml(ids) {
    const os = ids.map(id => B.d.ops[id]).filter(Boolean);
    if (!os.length) return '<div class="tag">公車</div>';
    if (os.length === 1) return `<div class="tag" style="background:${os[0].c};color:${os[0].fg}" title="${esc(os[0].zh)}">${esc(os[0].s)}</div>`;
    const st = os.map((o, i) => `${o.c} ${i / os.length * 100}% ${(i + 1) / os.length * 100}%`).join(',');
    return `<div class="tag multi" style="background:linear-gradient(180deg,${st})" title="${esc(os.map(o => o.zh).join('／'))}">聯營</div>`;
}
const opByName = zh => Object.keys(B.d.ops).find(id => B.d.ops[id].zh === zh);
// ---------- TDX ----------
async function token() {
    const k = keyOf(); if (!k) throw new Error('沒有金鑰');
    const c = LS.get('board_tok'); if (c && c.id === k.id && c.exp > Date.now() + 60000) return c.t;
    const r = await fetch('https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: k.id, client_secret: k.secret }) });
    if (!r.ok) throw new Error('金鑰驗證失敗 HTTP ' + r.status);
    const j = await r.json(); LS.set('board_tok', { id: k.id, t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }); return j.access_token;
}
const api = async (t, p, q) => { const r = await fetch(`https://tdx.transportdata.tw/api/basic/v2/Bus/${p}?${new URLSearchParams({ ...q, '$format': 'JSON' })}`, { headers: { authorization: 'Bearer ' + t } });
    if (!r.ok) throw new Error(`${p.split('/')[0]} HTTP ${r.status}`); return r.json(); };
async function refresh() {
    if (!keyOf()) { B.err = ''; render(); foot(); return; }
    try {
        const t = await token();
        const uids = [...new Set(B.d.groups.flatMap(g => g.rows.map(r => r.uid)))];
        const [city, coach] = await Promise.all([
            api(t, 'EstimatedTimeOfArrival/City/Taichung', { '$filter': uids.map(u => `StopUID eq '${u}'`).join(' or '), '$select': 'StopUID,SubRouteName,Direction,EstimateTime,StopStatus,NextBusTime,PlateNumb' }),
            api(t, 'EstimatedTimeOfArrival/InterCity', { '$filter': (B.d.coach ? B.d.coach.names : ['臺中轉運中心']).map(n => `contains(StopName/Zh_tw,'${n}')`).join(' or '), '$select': 'RouteName,SubRouteName,Direction,StopName,EstimateTime,StopStatus,NextBusTime' }).catch(e => { B.err = '客運：' + e.message; return null; })
        ]);
        B.at = Date.now(); B.eta = new Map();
        city.forEach(e => B.eta.set(`${e.StopUID}|${(e.SubRouteName && e.SubRouteName.Zh_tw) || ''}|${e.Direction}`, e));
        await Promise.all([loadDaily(t).catch(e => { B.err = '每日時刻表：' + e.message; }), loadNews(t).catch(() => {})]);
        // 公車動態 A1 (每次更新最多 1 次)：下一班車的車牌 → 車輛狀態 (故障、非營運…) 與業者 (聯營路線顯示實際業者)；
        //   有「疑似未發車」的路線方向再加查整條路線的車 → 公車位置 (判斷確認未發車／提早離站／遲發)
        B.plateOp = B.plateOp || LS.get('board_plateop') || { at: 0, map: {} };
        const plates = [...new Set(city.map(e => e.PlateNumb).filter(p => p && p !== '-1'))];
        const sk = [...new Set(B.d.groups.flatMap(g => g.rows).filter(r => B.d.paths && B.d.paths[r.sub + '|' + r.dir] && tripsOf(r, true).some(n => n.st === 'skip')).map(r => r.sub + '|' + r.dir))];
        B.posKeys = new Set(); B.buses = new Map();
        if (plates.length || sk.length) {
            const f = plates.map(p => `PlateNumb eq '${p}'`).concat(sk.map(k => { const [sub, dir] = k.split('|'); return `(SubRouteName/Zh_tw eq '${sub}' and Direction eq ${dir})`; }));
            const a1 = await api(t, 'RealTimeByFrequency/City/Taichung', { '$filter': f.join(' or '), '$select': 'PlateNumb,OperatorID,BusStatus,GPSTime,SubRouteName,Direction,BusPosition' }).catch(() => null);
            if (a1) {
                B.bus = new Map(); const last = new Map();
                a1.forEach(x => { if (!x.PlateNumb) return; if (x.OperatorID) B.plateOp.map[x.PlateNumb] = String(x.OperatorID);
                    const at = Date.parse(x.GPSTime), cur = B.bus.get(x.PlateNumb); if (!cur || at > cur.at) { B.bus.set(x.PlateNumb, { s: x.BusStatus, at }); last.set(x.PlateNumb, x); } });
                B.plateOp.at = Date.now(); LS.set('board_plateop', B.plateOp);
                // 位置只用 3 分鐘內的 GPS
                last.forEach(x => { const k = ((x.SubRouteName && x.SubRouteName.Zh_tw) || '') + '|' + x.Direction, p = x.BusPosition;
                    if (!sk.includes(k) || !p || B.at - Date.parse(x.GPSTime) > 180000) return;
                    if (!B.buses.has(k)) B.buses.set(k, []); B.buses.get(k).push({ plate: x.PlateNumb, lat: p.PositionLat, lng: p.PositionLon }); });
                B.posKeys = new Set(sk);
            }
        }
        if (coach) {
            // 客運路線起訖 (每天抓一次，存本機)：目的地＝方向 0 往終點、方向 1 往起點；終點就是臺中轉運中心的是到站車，不列
            const names = [...new Set(coach.map(e => e.RouteName && e.RouteName.Zh_tw).filter(Boolean))];
            let cr = LS.get('board_croute');
            if (!cr || cr.date !== new Date().toDateString() || names.some(n => !cr.map[n])) {
                const a = await api(t, 'Route/InterCity', { '$filter': names.map(n => `RouteName/Zh_tw eq '${n}'`).join(' or '), '$select': 'RouteName,DepartureStopNameZh,DestinationStopNameZh,DepartureStopNameEn,DestinationStopNameEn,Operators' }).catch(() => []);
                cr = { date: new Date().toDateString(), map: {} };
                a.forEach(x => { cr.map[x.RouteName.Zh_tw] = { d0: x.DestinationStopNameZh, d0e: x.DestinationStopNameEn, d1: x.DepartureStopNameZh, d1e: x.DepartureStopNameEn, op: ((x.Operators || [])[0] || {}).OperatorName ? x.Operators[0].OperatorName.Zh_tw : '' }; });
                LS.set('board_croute', cr);
            }
            // 轉運中心北站月台 (依維基百科業者分配推定)：統聯、臺中客運 E；國光、豐原、全航 F；南投、總達、員林、彰化 G
            const OPC = [[/統聯|臺中客運|台中客運/, 'E'], [/國光|豐原|全航/, 'F'], [/南投|總達|員林|彰化/, 'G']];
            // 同路線同方向只留一筆 (有預估時間、較早到的優先)
            const hasEt = e => e.EstimateTime !== undefined && e.EstimateTime !== null && e.StopStatus === 0, byKey = new Map();
            coach.forEach(e => { const no = (e.RouteName && e.RouteName.Zh_tw) || ''; if (!no) return; const k = no + '|' + e.Direction, c = byKey.get(k);
                if (!c || (hasEt(e) && (!hasEt(c) || e.EstimateTime < c.EstimateTime)) || (!hasEt(c) && !c.NextBusTime && e.NextBusTime)) byKey.set(k, e); });
            B.coach = [...byKey.values()].map(e => {
                const no = e.RouteName.Zh_tw, m = cr.map[no] || {};
                const to = e.Direction === 1 ? m.d1 : m.d0, toE = e.Direction === 1 ? m.d1e : m.d0e;
                const oc = B.d.coach && B.d.coach.codes === 'taichung' ? OPC.find(([re]) => re.test(m.op || '')) : null;
                // 終點就是本站＝到站車 (有時刻表時改用時刻表判斷，見 coachTrips)
                return { no, dir: e.Direction, e, to: to || '', toE: toE || '', arr: !to || (B.d.coach ? B.d.coach.names : []).some(n => to.includes(n)), op: m.op || '', code: oc ? oc[1] : '' };
            });
            B.cttErr = await loadCoachTT(t, [...new Set(B.coach.map(x => x.no))]).then(() => '', e => '客運時刻表：' + e.message);
        }
        if (coach) B.err = B.cttErr || '';
    } catch (e) { B.err = e.message || String(e); }
    render(); foot();
}
// ---------- 國道／公路客運時刻表 (每天 1 次，存本機)：本站各班發車時刻 ----------
//   先查公路客運「每日營運時刻表」；沒有每日資料的路線改用「路線班表」挑今天 (星期) 有開的班次
//   每班的終點站＝該班最後一站 (路線起訖的方向偶爾相反，例 6899)；最後一站是本站的是到站車 (國光路線本站會列兩次：中途下客、終點)
const WDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
async function loadCoachTT(t, names) {
    const day = todayKey(), key = 'board_ctt2_' + SID;
    B.ctt = B.ctt || LS.get(key);
    if (B.ctt && B.ctt.date === day && names.every(n => B.ctt.asked.includes(n))) return;
    if (B.cttTry && Date.now() < B.cttTry) return;   // 失敗後等一下再試 (只補還沒查到的路線)
    if (!B.ctt || B.ctt.date !== day) B.ctt = { date: day, asked: [], dq: [], src: {}, map: {}, arr: {} };
    B.ctt.dq = B.ctt.dq || [];   // 每日表查過但沒資料、還要查路線班表的路線
    const todo = names.filter(n => !B.ctt.asked.includes(n)), here = (B.d.coach ? B.d.coach.names : ['臺中轉運中心']);
    const wait = ms => new Promise(r => setTimeout(r, ms)), save = () => LS.set(key, B.ctt);
    // TDX 有每秒請求上限：每次查詢前先隔 1.5 秒 (前面才剛查過市區公車)，429 再退避重試
    const get = async (p, q) => { for (const ms of [3000, 8000, 15000]) { try { return await api(t, p, q); } catch (e) { if (!/429/.test(e.message)) throw e; await wait(ms); } } return api(t, p, q); };
    async function run() {
        const add = (r, trips, src) => {
            const no = r.RouteName && r.RouteName.Zh_tw, k = no + '|' + r.Direction, out = [], isHere = x => here.some(n => ((x.StopName && x.StopName.Zh_tw) || '').includes(n));
            trips.forEach(tr => {
                const st = (tr.StopTimes || []).slice().sort((a, b) => a.StopSequence - b.StopSequence), last = st[st.length - 1];
                const i = st.findIndex(x => isHere(x) && (x.DepartureTime || x.ArrivalTime));
                if (i < 0) return;
                if (isHere(last)) { B.ctt.arr[k] = (B.ctt.arr[k] || 0) + 1; return; }
                const m = hmMin(st[i].DepartureTime || st[i].ArrivalTime); if (isFinite(m)) out.push([m, last.StopName.Zh_tw || '', last.StopName.En || '']);
            });
            if (B.ctt.arr[k]) B.ctt.src[no] = src;
            if (!out.length) return;
            const seen = new Set();
            B.ctt.map[k] = (B.ctt.map[k] || []).concat(out).filter(x => { const q = x.join('|'); if (seen.has(q)) return false; seen.add(q); return true; }).sort((a, b) => a[0] - b[0]); B.ctt.src[no] = src;
        };
        const q = part => ({ '$filter': part.map(n => `RouteName/Zh_tw eq '${n}'`).join(' or '), '$select': 'RouteName,Direction,Timetables' });
        // 每批查完就存：中途失敗 (例 429) 下次只補剩下的
        const daily = todo.filter(n => !B.ctt.dq.includes(n));
        for (let i = 0; i < daily.length; i += 20) {
            const part = daily.slice(i, i + 20);
            await wait(1500);
            (await get('DailyTimeTable/InterCity', q(part))).forEach(r => add(r, r.Timetables || [], 'daily'));
            part.forEach(n => (B.ctt.src[n] ? B.ctt.asked : B.ctt.dq).push(n)); save();
        }
        const rest = todo.filter(n => B.ctt.dq.includes(n)), wd = WDAY[new Date().getDay()];
        for (let i = 0; i < rest.length; i += 20) {
            const part = rest.slice(i, i + 20);
            await wait(1500);
            (await get('Schedule/InterCity', q(part))).forEach(r => add(r, (r.Timetables || []).filter(tr => !tr.ServiceDay || tr.ServiceDay[wd] === 1), 'sched'));
            B.ctt.asked.push(...part); B.ctt.dq = B.ctt.dq.filter(n => !part.includes(n)); save();
        }
    }
    try { await run(); B.cttTry = 0; } catch (e) { B.cttTry = Date.now() + (/429/.test(e.message) ? 5 : 30) * 60000; throw e; }
}
// 客運某路線方向的班次：即時預估對到最接近的表定班次 (±20 分)，其餘照時刻表
//   有時刻表：只有到站班次 (終點是本站) 的方向不列；沒有時刻表：照路線起訖判斷
function coachTrips(x) {
    const ok = B.ctt && B.ctt.date === todayKey(), k = x.no + '|' + x.dir, T = (ok && B.ctt.map[k]) || [];
    if (T.length ? false : ok && B.ctt.arr[k] ? true : x.arr) return [];
    const e = x.e, nm = nowMin(), out = [], cnt = {};
    T.forEach(r => { cnt[r[1]] = (cnt[r[1]] || 0) + 1; });
    const main = T.length ? T.find(r => r[1] === Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]) : [0, x.to, x.toE];   // 最常見的終點
    const to = r => ({ to: r[1], toE: r[2] });
    let after = nm - 1;
    if (e.EstimateTime !== undefined && e.EstimateTime !== null && e.StopStatus === 0) {
        const pm = (B.at + e.EstimateTime * 1000 - msOfMin(0)) / 60000;
        let best = null; T.forEach(r => { if (Math.abs(r[0] - pm) <= 20 && (best === null || Math.abs(r[0] - pm) < Math.abs(best[0] - pm))) best = r; });
        out.push({ t: msOfMin(pm), st: 'eta', sched: best === null ? null : msOfMin(best[0]), k: 0, ...to(best || main) });
        after = Math.max(pm, best === null ? pm : best[0]) + 0.5;
    } else if (e.NextBusTime && !T.some(r => r[0] >= after)) out.push({ t: Date.parse(e.NextBusTime), st: 'sched', k: 0, ...to(main) });
    T.filter(r => r[0] > after).forEach(r => out.push({ t: msOfMin(r[0]), st: 'sched', sched: msOfMin(r[0]), k: out.length, ...to(r) }));
    if (!out.length) out.push({ t: Infinity, st: T.length || e.StopStatus === 3 ? 'last' : e.StopStatus === 4 ? 'off' : 'none', k: 0, ...to(main) });
    return out;
}
// ---------- 每日營運時刻表 (每天 1 次，路線分批查；只留本看板各站牌的今日時刻，存本機) ----------
//   每班先找本站時刻；只有起站發車時刻的班次用「起站到本站分鐘數」(時刻表產生器算好) 換算
//   某方向有任何一班換算不了就整個方向不用 (照平常表定，不判斷取消)
const hmMin = s => { const m = /^(\d+):(\d+)/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : NaN; };
async function loadDaily(t) {
    const day = todayKey();
    B.daily = B.daily || LS.get('board_daily2_' + SID);
    if (B.daily && B.daily.date === day) return;
    if (B.dailyTry && Date.now() - B.dailyTry < 30 * 60000) return;   // 失敗後 30 分鐘再試
    B.dailyTry = Date.now();
    const rows = B.d.groups.flatMap(g => g.rows), routes = [...new Set(rows.map(r => r.route))], map = {};
    const wait = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < routes.length; i += 20) {
        const part = routes.slice(i, i + 20), q = { '$filter': part.map(r => `RouteName/Zh_tw eq '${r}'`).join(' or '), '$select': 'RouteName,SubRouteName,Direction,Timetables' };
        if (i) await wait(1500);   // TDX 有每秒請求上限 (連續查會回 429)
        const tt = await api(t, 'DailyTimeTable/City/Taichung', q).catch(async e => { if (!/429/.test(e.message)) throw e; await wait(5000); return api(t, 'DailyTimeTable/City/Taichung', q); });
        tt.forEach(r => {
            const sub = (r.SubRouteName && r.SubRouteName.Zh_tw) || (r.RouteName && r.RouteName.Zh_tw), dir = r.Direction;
            const trips = (r.Timetables || []).filter(x => (x.StopTimes || []).some(s => s.ArrivalTime || s.DepartureTime));
            if (!trips.length) return;
            rows.filter(x => x.sub === sub && x.dir === dir).forEach(x => {
                const key = `${x.sub}|${x.dir}|${x.uid}`, o = B.tt && B.tt.times[key], off = o && o.off;
                const out = [];
                // TDX 偶爾整個方向站號全部相同 (例 2026-12-18 的 300 全是「黎明市政路口」)：站號對不上，改用站序 (本站在路線的第 pos+1 站)
                const uids = new Set(trips[0].StopTimes.map(s => s.StopUID)), badUid = trips[0].StopTimes.length > 3 && uids.size < trips[0].StopTimes.length * 0.5;
                for (const tr of trips) {
                    const st = tr.StopTimes || [], at = st.find(s => (badUid ? x.pos !== undefined && s.StopSequence === x.pos + 1 : s.StopUID === x.uid) && (s.ArrivalTime || s.DepartureTime));
                    let m = at ? hmMin(at.ArrivalTime || at.DepartureTime) : NaN;
                    if (!isFinite(m)) { const s0 = st.find(s => s.StopSequence === 1 && (s.DepartureTime || s.ArrivalTime)); if (s0 && off !== undefined) m = hmMin(s0.DepartureTime || s0.ArrivalTime) + off; }
                    if (!isFinite(m)) return;   // 換算不了 → 這個方向不用
                    out.push(m);
                }
                map[key] = [...new Set(out)].sort((a, b) => a - b);
            });
        });
    }
    B.daily = { date: day, map };
    LS.set('board_daily2_' + SID, B.daily);
}
// ---------- 營運公告 (每 3 小時 1 次)：進行中、內容提到本看板路線的公告 → 路線號碼加 ⚠，標題在頁尾輪流顯示 ----------
async function loadNews(t) {
    B.news = B.news || LS.get('board_news') || { at: 0, list: [] };
    if (Date.now() - B.news.at < 3 * 3600000) return;
    const a = await api(t, 'News/City/Taichung', { '$top': '300' });
    B.news = { at: Date.now(), list: a.map(n => ({ t: n.Title || '', d: n.Description || '', s: n.StartTime || n.PublishTime || '', e: n.EndTime || '' })) };
    LS.set('board_news', B.news);
}
// 公告提到的路線：只認「12、14、15路」「75號」「86路副線」這類寫法 (路線號＋路／號；前面可接、, 及 和 與 / 串列)，避免日期、公尺數被當成路線
const NEWS_RT = /((?:\d{1,3}[A-Z]?(?:延|副|區|繞)?\d?\s*[、,，及和與\/]\s*)*\d{1,3}[A-Z]?(?:延|副|區|繞)?\d?)\s*(?:路|號)(?!段)/g;
function newsRoutes(n) {
    if (n.rs) return n.rs;
    const set = new Set();
    for (const m of (n.t + ' ' + n.d).matchAll(NEWS_RT)) m[1].split(/\s*[、,，及和與\/]\s*/).forEach(x => { const b = (/^\d{1,3}[A-Z]?/.exec(x) || [])[0]; if (b) set.add(b); });
    return (n.rs = set);
}
const newsMemo = new Map();
function newsOf(route) {
    const list = (B.news && B.news.list) || [], now = Date.now();
    const k = route + '|' + (B.news && B.news.at) + '|' + Math.floor(now / 600000);
    if (newsMemo.has(k)) return newsMemo.get(k);
    const r = list.filter(n => (!n.s || Date.parse(n.s) <= now + 86400000) && (!n.e || Date.parse(n.e) >= now) && (!n.e ? now - Date.parse(n.s || 0) < 7 * 86400000 : true) && newsRoutes(n).has(route));
    newsMemo.set(k, r); return r;
}
