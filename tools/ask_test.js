// 語音詢問解析測試 (voice-ask.js 的 VA.parse / VA.matchPlace)：問句 → 意圖、路線、地點 → 對應站名／地標
//   用法 (repo 根目錄)：node tools/ask_test.js            全部題目
//                       node tools/ask_test.js "問句"     只測這一句
//   每題寫下預期意圖、路線、地點應對到的名稱 (包含即可)；不符合的列出來，最後統計通過率
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'taichung-network.js'), 'utf8'), ctx);
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'voice-ask.js'), 'utf8'), ctx);
const VA = ctx.window.VA, NET = ctx.window.TXG_NET;
const routeSet = new Set(NET.routes.map(r => r[0]));
const poi = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'poi.json'), 'utf8'));
const seen = new Set(), ents = [];
NET.stops.forEach(s => { if (!seen.has(s[1])) { seen.add(s[1]); ents.push({ name: s[1], kind: 'station' }); } });
poi.p.forEach(p => ents.push({ name: p[0], kind: 'poi', ci: p[3], key: VA.norm(p[0] + (p[5] ? '|' + p[5] : '')) }));

// [問句, 意圖, 路線, 地點應對到的名稱 (包含這段文字即可)]
const CASES = [
    ['到科博館的公車何時來', 'next_to', null, '科博館'],
    ['去臺中車站的公車什麼時候來', 'next_to', null, '臺中車站'],
    ['我要去逢甲大學', 'next_to', null, '逢甲'],
    ['請問到秋紅谷要搭什麼車', 'next_to', null, '秋紅谷'],
    ['科博館的公車還要多久', 'next_to', null, '科博館'],
    ['台中車站的車幾點來', 'next_to', null, '臺中車站'],
    ['去東海大學怎麼坐車', 'next_to', null, '東海'],
    ['往高鐵台中站的公車', 'next_to', null, '高鐵'],
    ['去中友百貨', 'next_to', null, '中友'],
    ['到台中榮總', 'next_to', null, '榮總'],
    ['這班車有到科博館嗎', 'board', null, '科博館'],
    ['現在進站的這班車有到逢甲大學嗎', 'board', null, '逢甲'],
    ['這台公車會到台中車站嗎', 'board', null, '臺中車站'],
    ['進站的車有沒有經過市政府', 'board', null, '市政府'],
    ['這班有停一中街嗎', 'board', null, '臺中一中'],
    ['去火車站', 'next_to', null, '臺中車站'],
    ['到高鐵站的公車', 'next_to', null, '高鐵臺中站'],
    ['去歌劇院怎麼搭', 'next_to', null, '歌劇院'],
    ['去逢甲夜市', 'next_to', null, '逢甲'],
    ['到中國醫的公車何時來', 'next_to', null, '中國醫藥大學'],
    ['300何時來', 'route_when', '300', null],
    ['300路什麼時候來', 'route_when', '300', null],
    ['三百號公車還要多久', 'route_when', '300', null],
    ['三零八路公車幾點來', 'route_when', '308', null],
    ['黃20什麼時候來', 'route_when', '黃20', null],
    ['300有到台中車站嗎', 'route_reach', '300', '臺中車站'],
    ['306繞會不會經過科博館', 'route_reach', '306繞', '科博館'],
    ['紅竹巷', 'unknown', null, null],
];
const only = process.argv[2];
const list = only ? [[only, null, null, null]] : CASES;
let pass = 0;
for (const [q, wi, wr, wp] of list) {
    const x = VA.parse(q, routeSet);
    const hits = x.place ? VA.matchPlace(x.place, ents) : [];
    const got = hits.map(h => h.e.name);
    const ok = only || (x.intent === wi && x.route === wr && (!wp ? !x.place || wi === 'unknown' : got.some(n => VA.norm(n).includes(VA.norm(wp)))));
    if (ok) pass++;
    console.log(`${ok ? '✓' : '✗'} ${q}\n    意圖 ${x.intent}${wi && x.intent !== wi ? ` (預期 ${wi})` : ''} · 路線 ${x.route}${wr !== undefined && x.route !== wr && !only ? ` (預期 ${wr})` : ''} · 地點「${x.place || ''}」→ ${got.slice(0, 4).join('、') || '-'}${hits.length ? ` (分數 ${hits[0].sc.toFixed(2)})` : ''}`);
}
if (!only) console.log(`\n通過 ${pass}/${list.length}`);
