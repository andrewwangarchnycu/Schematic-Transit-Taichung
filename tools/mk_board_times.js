// 看板各列 (路線方向＋乘車站牌) 的全日表定時刻 → data/board-taichung-times.json
//   用網站本身的班表推算 (taichung-query.html 的 timesAt：路線班表＋站間旅行時間／V3 靜態檔)，不呼叫 TDX API
//   在 Edge headless 開啟 taichung-query.html，以 DevTools 執行；平日 (週三)、週六、週日各算一次
//   node tools/mk_board_times.js [taichung|shuinan]   (需先跑 tools/mk_board_taichung.js 同一站)
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
if (!EDGE) { console.error('找不到 Microsoft Edge'); process.exit(1); }
const SID = process.argv[2] || 'taichung';
const board = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', `board-${SID}.json`), 'utf8'));
const rows = [];
board.groups.forEach(g => g.rows.forEach(r => { const k = `${r.sub}|${r.dir}|${r.uid}`; if (!rows.some(x => x.k === k)) rows.push({ k, sub: r.sub, route: r.route, dir: r.dir, uid: r.uid }); }));
const port = 9400 + Math.floor(Math.random() * 400), prof = path.join(require('os').tmpdir(), 'mk_board_times_' + port);
const url = 'file:///' + path.join(ROOT, 'taichung-query.html').replace(/\\/g, '/').replace(/ /g, '%20');
const p = spawn(EDGE, ['--headless=new', '--allow-file-access-from-files', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--host-resolver-rules=MAP tdx.transportdata.tw 127.0.0.1', 'about:blank'], { stdio: 'ignore' });
// Windows 上 p.kill() 只關啟動程式，Edge 本體會留著；連同子程序整棵關掉
const killEdge = () => { try { require('child_process').execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: 'ignore' }); } catch (e) { p.kill(); } };
// 用 DevTools 的 Browser.close 正常關閉整個 Edge (啟動程式會先結束，Edge 本體不在它底下)
const closeEdge = async () => { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); const b = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r, j) => { b.onopen = r; b.onerror = j; }); b.send(JSON.stringify({ id: 1, method: 'Browser.close' })); await new Promise(r => setTimeout(r, 800)); } catch (e) {} killEdge(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 頁面內執行：Api 一律回空 (不連 TDX)；逐條路線載入靜態班表後算三種日型
const JOB = rows => `(async () => {
    try { localStorage.clear(); } catch (e) {}
    Api.run = async () => [];
    const ROWS = ${JSON.stringify(rows)}, key = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const next = wd => { const d = new Date(); d.setDate(d.getDate() + 1 + ((wd - d.getDay() - 1 + 14) % 7)); return key(d); };
    const DAYS = { wd: next(3), sat: next(6), sun: next(0) };
    const out = {}, kinds = {};
    for (const rt of [...new Set(ROWS.map(r => r.route))]) { try { await loadDay(rt, true); } catch (e) {} }
    dayMemo.clear();
    ROWS.forEach(r => {
        const R = ROUTES.find(x => x.sub === r.sub && x.dir === r.dir); if (!R) return;
        const pos = R.seq.findIndex(si => STOPS[si].uid === r.uid); if (pos < 0) return;
        const o = {};
        Object.entries(DAYS).forEach(([k, ds]) => {
            const t = timesAt(R, pos, ds); o[k] = (t.times || []).map(x => Math.round(x)); kinds[t.kind || 'none'] = (kinds[t.kind || 'none'] || 0) + 1;
            // 班距 (班距發車路線沒有逐班時刻時，看板顯示「班距 X–Y 分」)：[[起, 迄, 最短, 最長] (分鐘)]
            const e = daySched(R.route, ds), x = e && e.subs && e.subs[r.sub] && e.subs[r.sub][r.dir];
            if (x && x.hw && x.hw.length) (o.hw = o.hw || {})[k] = x.hw.map(h => h.map(v => Math.round(v)));
            // 起站到本站的分鐘數 (看板把每日營運時刻表只給起站發車時刻的班次換算成本站時刻)：同一天起站與本站班次數相同時取差的中位數
            if (o.off === undefined && pos > 0) {
                const t0 = (timesAt(R, 0, ds).times || []), t1 = o[k];
                if (t0.length && t0.length === t1.length) { const d = t1.map((v, i) => v - t0[i]).sort((a, b) => a - b); const md = d[d.length >> 1]; if (md >= 0 && md < 240) o.off = Math.round(md); }
            }
        });
        if (o.off === undefined && pos === 0) o.off = 0;
        out[r.k] = o;
    });
    return JSON.stringify({ days: DAYS, kinds, times: out });
})()`;
(async () => {
    let tabs;
    for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.length) break; } catch (e) {} await sleep(250); }
    const ws = new WebSocket(tabs.find(x => x.type === 'page').webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    let id = 0; const pend = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Page.navigate', { url });
    await sleep(6000);
    const r = await send('Runtime.evaluate', { expression: JOB(rows), awaitPromise: true, returnByValue: true, timeout: 300000 });
    const v = r.result && r.result.result && r.result.result.value;
    if (!v) throw new Error('執行失敗：' + JSON.stringify(r).slice(0, 400));
    const res = JSON.parse(v);
    fs.writeFileSync(path.join(ROOT, 'data', `board-${SID}-times.json`), JSON.stringify({ gen: new Date().toISOString(), src: '路線班表＋站間旅行時間推算 (網站靜態資料，未呼叫 API)', days: res.days, times: res.times }));
    const n = Object.values(res.times), empty = n.filter(o => !o.wd.length && !o.sat.length && !o.sun.length).length;
    console.log(`${n.length} 列 (${empty} 列三種日型都沒有時刻)；推算方式 ${JSON.stringify(res.kinds)} → data/board-${SID}-times.json`);
    ws.close(); await closeEdge(); process.exit(0);
})().catch(async e => { console.error(e.message || e); await closeEdge(); process.exit(1); });
