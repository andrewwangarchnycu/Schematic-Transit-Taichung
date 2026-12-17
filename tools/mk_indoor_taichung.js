// 臺中車站＋臺中轉運中心 多樓層室內資料與動線圖
//   輸入：tools/osm_taichung_station.json (OpenStreetMap 擷取：站體、台鐵月台、市區公車月台 A–D、轉運中心北站、公車專用道、2F 人行天橋、樓梯／電梯)
//   輸出：data/indoor/taichung-station.geojson (網頁室內樓層圖層用)、data/indoor/index.json (登錄本站)、
//         design/taichung-station-floors.html (多樓層爆炸圖＋轉乘動線)
//   node tools/mk_indoor_taichung.js
//
//   樓層：1F 公車層 (高架橋下市區公車月台 A–D、轉運中心北站國道客運 E–H、出入口)、2F 大廳層 (售票、剪票、人行天橋接轉運中心 2F)、3F 台鐵月台層
//   月台配置依現場官方配置圖 (2026-12 使用者提供照片)：北站 E (東、大智北路側)、F、G (西) 三條車道，H＝西側沿建國路公車停靠區，大客車下車區在北端沿南京路
//   幾何取自 OSM；台鐵月台樓梯位置、剪票口、H 與下車區的確切範圍為示意 (標「示意」)
//   月台路線：臺中市公車路線資料 (TDX 站牌，A–D 與維基百科臺中轉運中心條目一致)；E–H 國道客運依維基百科
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const O = JSON.parse(fs.readFileSync(path.join(__dirname, 'osm_taichung_station.json'), 'utf8'));
const W = id => O.ways[id].g, Nd = id => O.nodes[id].g;
const LNG0 = 120.6866, LAT0 = 24.1378, KX = Math.cos(LAT0 * Math.PI / 180) * 111320, KY = 110540;
const toM = ([lng, lat]) => [(lng - LNG0) * KX, (lat - LAT0) * KY], toLL = ([x, y]) => [+(LNG0 + x / KX).toFixed(7), +(LAT0 + y / KY).toFixed(7)];
const cen = g => { const p = g.slice(0, g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1] ? -1 : undefined); return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]; };
const ring = g => (g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1]) ? g : g.concat([g[0]]);
// 線 → 寬 w 公尺的帶狀多邊形 (斜接，限制尖角)
function band(line, w) {
    const P = line.map(toM), L = [], R = [], h = w / 2;
    for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
        let dx = b[0] - a[0], dy = b[1] - a[1]; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
        L.push(toLL([P[i][0] - dy * h, P[i][1] + dx * h])); R.push(toLL([P[i][0] + dy * h, P[i][1] - dx * h]));
    }
    return ring(L.concat(R.reverse()));
}
const square = (ll, s) => { const [x, y] = toM(ll); return ring([[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]].map(toLL)); };
const F = [];
// 網頁 3D 室內圖層用官方配置圖配色 (properties.color)：淺灰建物、灰色月台、青綠設施、深灰出入口；動線維持各自顏色
const SIGN = { floor: '#dfe0e2', concourse: '#f4f4f5', corridor: '#ffffff', platform: '#b8bbbf', room: '#1d8c99', stairs: '#1d8c99', elevator: '#1d8c99', escalator: '#1d8c99', exit: '#2b2b2d', gate: '#5f6368', shop: '#d0d2d5', toilet: '#1d8c99', wall: '#9fa3a8' };
const add = (level, kind, g, props = {}) => F.push({ type: 'Feature', properties: { level, kind, ...props, color: props.color || SIGN[kind] }, geometry: { type: 'Polygon', coordinates: [ring(g)] } });

// ---- 幾何 ----
const STATION = W(442234244), TC = W(1305878253), BRIDGE = W(659481588);
const BUS = { A: 936563605, B: 936563606, C: 936563607, D: 936563608 };
const BUS_STAIR = { A: [9271083386, 9271083387], B: [9271083388, 9271083389], C: [9271083390, 9271083391], D: [9271083393, 9271083392] };
const RAIL = [[859125005, '第一月臺 1A／1B'], [859125004, '第二月臺 2A／2B'], [859127858, '第三月臺']];
const ROUTES = {   // 市區公車 (TDX 站牌資料)
    A: '300 305 306 309 310 324 333 (臺灣大道幹線、民權路)',
    B: '12 58 65 82 131 500 (崇德路、三民路、中清路)',
    C: '50 59 61 73 75 81 241 249 301 302 900 (北屯路、南京路、自由路)',
    D: '5 25 35 131 132 (一中商圈、逢甲、大里霧峰)'
};
const TC_BAYS = [   // 北站國道客運：車道由東到西 E、F、G (官方配置圖)；路線依維基百科
    { code: 'E', w: 1576180060, txt: '統聯、台中客運 (1619、1620、1621、1623、1625、9010、9015、9016…)' },
    { code: 'F', w: 1576180061, txt: '國光、豐原、全航 (1805、1826、1827、1851、1852、1860、1861、1863、1866、1870…)' },
    { code: 'G', w: 1576180062, txt: '南投、總達、員林、彰化客運 (6670 日月潭、6883 溪頭、6899 杉林溪、6333D…)' }
];
const stationC = cen(STATION), tcC = cen(TC);

// 1F
add(1, 'floor', STATION, { name: '臺中車站 1F (高架橋下)' });
add(1, 'floor', TC, { name: '臺中轉運中心 北站 1F' });
Object.entries(BUS).forEach(([k, id]) => add(1, 'platform', W(id), { name: `${k} 月台`, code: k, routes: ROUTES[k] }));
[638988662, 638988663, 642310179, 642475140, 893278785, 667957975, 642310181, 642310174].forEach(id => add(1, 'corridor', band(W(id), 3.2), { name: '市區公車專用道 (高架橋下)' }));
const lanes = TC_BAYS.map(b => { let g = W(b.w); if (b.w === 1576180060) g = g.filter(p => p[1] >= 24.13913 && p[1] <= 24.13991 && Math.abs(p[0] - 120.68667) < 0.00004); return { ...b, g }; });
lanes.forEach(b => add(1, 'platform', band(b.g, 3.4), { name: `${b.code} 月台`, code: b.code, routes: b.txt, color: '#c4c7cb' }));
const H_LINE = [[120.68636, 24.13916], [120.68636, 24.13985]], DROP_LINE = [[120.68641, 24.13994], [120.68679, 24.13994]];   // 依官方配置圖推定
add(1, 'platform', band(H_LINE, 2.6), { name: 'H 公車停靠區 (建國路側，示意)', code: 'H', routes: '公車停靠區', color: '#5f6368' });
add(1, 'room', band(DROP_LINE, 3.5), { name: '大客車下車區 (南京路側，示意)' });
Object.entries(BUS_STAIR).forEach(([k, [s, e]]) => { add(1, 'stairs', square(Nd(s), 1.3), { name: `${k} 月台樓梯 ↔ 2F` }); add(1, 'elevator', square(Nd(e), 1.1), { name: `${k} 月台電梯 ↔ 2F` }); });
[[6022433281, '臺灣大道／前站出入口'], [12105984607, '大智北一街出入口']].forEach(([id, n]) => add(1, 'exit', square(Nd(id), 2), { name: n }));
const bridgeS = BRIDGE[0][1] < BRIDGE[BRIDGE.length - 1][1] ? BRIDGE[0] : BRIDGE[BRIDGE.length - 1], bridgeN = bridgeS === BRIDGE[0] ? BRIDGE[BRIDGE.length - 1] : BRIDGE[0];
add(1, 'stairs', square(bridgeN, 2), { name: '北站樓梯／電梯 ↔ 2F (示意)' });
// 2F
add(2, 'concourse', STATION, { name: '臺中車站 2F 大廳 (售票、剪票口、候車室)' });
add(2, 'floor', TC, { name: '臺中轉運中心 北站 2F' });
add(2, 'corridor', band(BRIDGE, 4), { name: '2F 人行天橋 (車站 ↔ 轉運中心北站)' });
add(2, 'gate', square(stationC, 5), { name: '剪票口 (示意)' });
Object.entries(BUS_STAIR).forEach(([k, [s, e]]) => { add(2, 'stairs', square(Nd(s), 1.3), { name: `往 ${k} 月台` }); add(2, 'elevator', square(Nd(e), 1.1), { name: `往 ${k} 月台 (電梯)` }); });
add(2, 'stairs', square(bridgeN, 2), { name: '往北站 1F 國道客運 (示意)' });
// 3F
add(3, 'floor', STATION, { name: '臺中車站 3F 月台層' });
RAIL.forEach(([id, n]) => { add(3, 'platform', W(id), { name: n }); add(3, 'stairs', square(cen(W(id)), 2), { name: `${n} 樓梯／電梯 ↔ 2F 大廳 (示意)` }); });

// ---- 轉乘動線 (畫在動線圖；室內圖層另存為 corridor 細帶) ----
const flows = [
    { id: 'rail-bus', color: '#ff9f0a', name: '台鐵 ↔ 市區公車 A–D', segs: [
        ...RAIL.map(([id]) => ({ level: 3, line: [cen(W(id)), cen(W(id))] })),
        ...RAIL.map(([id]) => ({ level: 2, line: [cen(W(id)), stationC] })),
        ...Object.values(BUS_STAIR).map(([s]) => ({ level: 2, line: [stationC, Nd(s)] })),
        ...Object.entries(BUS).map(([k, id]) => ({ level: 1, line: [Nd(BUS_STAIR[k][0]), cen(W(id))] }))
    ] },
    { id: 'rail-coach', color: '#bf5af2', name: '台鐵 ↔ 國道客運 E–H (經 2F 天橋)', segs: [
        { level: 2, line: [stationC, bridgeS] }, { level: 2, line: BRIDGE.slice() }, { level: 1, line: [bridgeN, ...lanes.map(b => cen(b.g)), cen(H_LINE.concat([H_LINE[0]]))] }
    ] },
    { id: 'bus-coach', color: '#64d2ff', name: '市區公車 A–D ↔ 國道客運 E–H', segs: [
        ...Object.values(BUS_STAIR).map(([s]) => ({ level: 2, line: [Nd(s), bridgeS] }))
    ] },
    { id: 'street', color: '#30d158', name: '前站 (臺灣大道) ↔ 公車月台', segs: [
        { level: 1, line: [Nd(6022433281), ...Object.values(BUS).map(id => cen(W(id)))] }
    ] }
];
flows.forEach(f => f.segs.forEach(s => { if (s.line.length > 1 && toM(s.line[0]).some((v, i) => Math.abs(v - toM(s.line[s.line.length - 1])[i]) > 0.5)) add(s.level, 'corridor', band(s.line, 1.2), { name: '動線：' + f.name, flow: f.id, color: f.color }); }));

const gj = { type: 'FeatureCollection', properties: { src: O.src, note: '幾何取自 OpenStreetMap，月台代碼與配置依現場官方配置圖；標「示意」者為推定位置' }, features: F };
fs.writeFileSync(path.join(ROOT, 'data', 'indoor', 'taichung-station.geojson'), JSON.stringify(gj));
const idxP = path.join(ROOT, 'data', 'indoor', 'index.json'), idx = JSON.parse(fs.readFileSync(idxP, 'utf8'));
const entry = { id: 'taichung', name: '臺中車站／臺中轉運中心', file: 'taichung-station.geojson', lng: +stationC[0].toFixed(6), lat: +((stationC[1] + tcC[1]) / 2).toFixed(6), r: 220, focus: 1,
    levels: [{ level: 1, name: '1F 公車' }, { level: 2, name: '2F 大廳' }, { level: 3, name: '3F 月台' }] };
idx.stations = (idx.stations || []).filter(s => s.id !== entry.id).concat([entry]);
fs.writeFileSync(idxP, JSON.stringify(idx, null, 2) + '\n');

// ---- 多樓層爆炸圖 (SVG) ----
// 以台鐵月台方向為水平軸，平面壓扁成斜投影，各層往上錯開
const r1 = W(859125005).map(toM), ang = Math.atan2(r1[r1.length >> 1][1] - r1[0][1], r1[r1.length >> 1][0] - r1[0][0]);
const ca = Math.cos(-ang), sa = Math.sin(-ang);
const SQ = 0.5, S = 3.2;
const flat = ll => { const [x, y] = toM(ll), u = x * ca - y * sa, v = x * sa + y * ca; return [u * S, -v * S * SQ]; };
// 各層間距＝各層平面投影的高度＋留白 (上下層不重疊)
const lvH = lv => { const ys = F.filter(f => f.properties.level === lv).flatMap(f => f.geometry.coordinates[0].map(p => flat(p)[1])); return [Math.min(...ys), Math.max(...ys)]; };
const OFF = { 1: 0 }; OFF[2] = OFF[1] + (lvH(2)[1] - lvH(1)[0]) + 70; OFF[3] = OFF[2] + (lvH(3)[1] - lvH(2)[0]) + 70;
const prj = (ll, level) => { const [a, b] = flat(ll); return [a, b - OFF[level]]; };
const allP = F.flatMap(f => f.geometry.coordinates[0].map(p => prj(p, f.properties.level)));
const minX = Math.min(...allP.map(p => p[0])) - 150, maxX = Math.max(...allP.map(p => p[0])) + 430, minY = Math.min(...allP.map(p => p[1])) - 60, maxY = Math.max(...allP.map(p => p[1])) + 50;
const pth = (g, lv) => 'M' + g.map(p => prj(p, lv).map(v => v.toFixed(1)).join(',')).join('L') + 'Z';
const COL = { floor: ['#2c2c30', '#4a4a50'], concourse: ['#1d3b4f', '#64d2ff'], corridor: ['#3a3a40', '#8e8e93'], platform: ['#1f4d2b', '#30d158'], room: ['#4d3d2a', '#bf9f7a'], stairs: ['#ff9f0a', '#ff9f0a'], elevator: ['#0a84ff', '#0a84ff'], exit: ['#ff453a', '#ff453a'], gate: ['#5e5ce6', '#5e5ce6'] };
let svg = '';
[1, 2, 3].forEach(lv => {
    const fl = F.filter(f => f.properties.level === lv && !f.properties.flow);
    // 樓板 (該層所有面的外框範圍)
    const pts = fl.flatMap(f => f.geometry.coordinates[0].map(p => prj(p, lv)));
    const y0 = Math.max(...pts.map(p => p[1]));
    svg += `<g class="lv"><text x="${minX + 10}" y="${(y0 - 10).toFixed(0)}" class="lvname">${{ 1: '1F 公車層', 2: '2F 大廳層', 3: '3F 台鐵月台層' }[lv]}</text>`;
    ['floor', 'concourse', 'corridor', 'platform', 'room', 'gate', 'stairs', 'elevator', 'exit'].forEach(k => fl.filter(f => f.properties.kind === k).forEach(f => {
        const [fc, sc] = COL[k];
        svg += `<path d="${pth(f.geometry.coordinates[0], lv)}" fill="${fc}" fill-opacity="${k === 'floor' ? .9 : .85}" stroke="${sc}" stroke-width="${k === 'floor' ? 1 : 1.2}"><title>${f.properties.name || ''}${f.properties.routes ? '：' + f.properties.routes : ''}</title></path>`;
    }));
    fl.filter(f => f.properties.code || (f.properties.kind === 'platform' && lv === 3) || f.properties.kind === 'exit').forEach(f => {
        const c = prj(cen(f.geometry.coordinates[0]), lv), code = f.properties.code;
        svg += code ? `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="9" fill="${'ABCD'.includes(code) ? '#30d158' : '#bf5af2'}"/><text x="${c[0].toFixed(1)}" y="${(c[1] + 4).toFixed(1)}" class="code">${code}</text>`
            : `<text x="${c[0].toFixed(1)}" y="${(c[1] + 4).toFixed(1)}" class="lab">${f.properties.name.replace(' (示意)', '')}</text>`;
    });
    svg += '</g>';
});
// 動線
// 每條動線只在各段 1F 終點 (月台) 畫箭頭
flows.forEach(f => f.segs.forEach(s => { if (s.line.length < 2) return; const end = s.level === 1 ? ` marker-end="url(#ar-${f.id})"` : ''; svg += `<path d="M${s.line.map(p => prj(p, s.level).map(v => v.toFixed(1)).join(',')).join('L')}" fill="none" stroke="${f.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"${end} opacity=".9"/>`; }));
// 垂直連接 (樓梯／電梯)：同一平面位置，上下層連虛線
const vert = [...Object.values(BUS_STAIR).map(([s]) => [Nd(s), 1, 2, '#ff9f0a']), [bridgeN, 1, 2, '#bf5af2'], ...RAIL.map(([id]) => [cen(W(id)), 2, 3, '#ff9f0a'])];
vert.forEach(([p, a, b, c]) => { const A = prj(p, a), B = prj(p, b); svg += `<line x1="${A[0].toFixed(1)}" y1="${A[1].toFixed(1)}" x2="${B[0].toFixed(1)}" y2="${B[1].toFixed(1)}" stroke="${c}" stroke-width="2" stroke-dasharray="5 4"/>`; });
// 圖例與月台路線
const lx = maxX - 285;
let leg = `<g transform="translate(${lx.toFixed(0)},${(minY + 20).toFixed(0)})"><text class="h">轉乘動線</text>`;
flows.forEach((f, i) => { leg += `<line x1="0" x2="26" y1="${22 + i * 20}" y2="${22 + i * 20}" stroke="${f.color}" stroke-width="4"/><text x="34" y="${26 + i * 20}" class="t">${f.name}</text>`; });
let y = 22 + flows.length * 20 + 16;
leg += `<line x1="0" x2="26" y1="${y}" y2="${y}" stroke="#ff9f0a" stroke-width="2" stroke-dasharray="5 4"/><text x="34" y="${y + 4}" class="t">樓梯／電梯 (上下層)</text>`;
y += 28; leg += `<text y="${y}" class="h">市區公車月台 (1F 高架橋下)</text>`;
Object.entries(ROUTES).forEach(([k, v]) => { y += 19; leg += `<text y="${y}" class="t"><tspan class="b">${k}</tspan>  ${v}</text>`; });
y += 26; leg += `<text y="${y}" class="h">國道客運 (轉運中心北站 1F)</text>`;
TC_BAYS.forEach(b => { y += 19; leg += `<text y="${y}" class="t"><tspan class="b">${b.code}</tspan>  ${b.txt.slice(0, 34)}${b.txt.length > 34 ? '…' : ''}</text>`; });
y += 19; leg += `<text y="${y}" class="t"><tspan class="b">H</tspan>  公車停靠區 (建國路側)；北端沿南京路為大客車下車區</text>`;
leg += '</g>';
// ---- 1F 放大平面 (月台範圍與代碼)：flat＝同一旋轉方向、不壓扁 ----
function inset(title, sel, scale, note, opt = {}) {
    const fs1 = F.filter(f => f.properties.level === 1 && !f.properties.flow && f.properties.kind !== 'floor' && sel(f));
    const P = g => { const [x, y] = toM(g), u = x * ca - y * sa, v = x * sa + y * ca; return [u * scale, -v * scale]; };
    const pts = (opt.frame ? [opt.frame] : fs1.map(f => f.geometry.coordinates[0])).flatMap(g => g.map(P));
    const x0 = Math.min(...pts.map(p => p[0])) - 60, x1 = Math.max(...pts.map(p => p[0])) + 60, y0 = Math.min(...pts.map(p => p[1])) - 50, y1 = Math.max(...pts.map(p => p[1])) + 40;
    let g = '';
    // 底：站體／北站外框 (裁在範圍內)
    F.filter(f => f.properties.level === 1 && f.properties.kind === 'floor').forEach(f => { g += `<path d="M${f.geometry.coordinates[0].map(p => P(p).map(v => v.toFixed(1)).join(',')).join('L')}Z" fill="#2c2c30" stroke="#4a4a50"/>`; });
    ['corridor', 'platform', 'room', 'stairs', 'elevator', 'exit'].forEach(k => fs1.filter(f => f.properties.kind === k).forEach(f => {
        const [fc, sc] = COL[k];
        g += `<path d="M${f.geometry.coordinates[0].map(p => P(p).map(v => v.toFixed(1)).join(',')).join('L')}Z" fill="${fc}" fill-opacity=".9" stroke="${sc}" stroke-width="1.2"><title>${f.properties.name}${f.properties.routes ? '：' + f.properties.routes : ''}</title></path>`;
    }));
    fs1.filter(f => f.properties.code).forEach(f => {
        const g0 = f.geometry.coordinates[0], code = f.properties.code, bus = 'ABCD'.includes(code);
        const c = opt.atEnd && g0.length > 6 ? P(g0.reduce((a, b) => b[1] < a[1] ? b : a)) : P(cen(g0));   // 車道：標在南端
        g += `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="13" fill="${bus ? '#30d158' : '#bf5af2'}" stroke="#fff" stroke-width="1.5"/><text x="${c[0].toFixed(1)}" y="${(c[1] + 5).toFixed(1)}" class="code big">${code}</text>`;
        if (f.properties.routes && !opt.noRoutes) g += `<text x="${(c[0] + 18).toFixed(1)}" y="${(c[1] + 4).toFixed(1)}" class="rt">${f.properties.routes.replace(/\s*\(.*$/, '').slice(0, 40)}</text>`;
    });
    fs1.filter(f => f.properties.kind === 'exit').forEach(f => { const c = P(cen(f.geometry.coordinates[0])); g += `<text x="${c[0].toFixed(1)}" y="${(c[1] - 9).toFixed(1)}" class="lab">${f.properties.name}</text>`; });
    return `<h2>${title}</h2><p>${note}</p><div class="wrap"><svg class="inset" style="max-width:${opt.w || 1100}px" viewBox="${x0.toFixed(0)} ${y0.toFixed(0)} ${(x1 - x0).toFixed(0)} ${(y1 - y0).toFixed(0)}" xmlns="http://www.w3.org/2000/svg">${g}</svg></div>`;
}
const near = (f, c, m) => f.geometry.coordinates[0].some(p => { const a = toM(p), b = toM(c); return Math.hypot(a[0] - b[0], a[1] - b[1]) < m; });
const ins1 = inset('1F 市區公車月台 A–D (高架橋下)', f => near(f, cen(W(936563606)), 60) || f.properties.kind === 'exit' && near(f, cen(W(936563606)), 90), 9,
    '四座島式月台由北到南 A、B、C、D，公車由西側進站、往東 (大智路側) 出站；每座月台中段一組樓梯 (橘)＋電梯 (藍) 直上 2F 大廳 (D 月台那組在月台南側)。綠色：臺灣大道／前站出入口。');
const ins2 = inset('1F 臺中轉運中心北站 國道客運 E–H', f => near(f, cen(TC), 160), 4,
    '依現場官方配置圖：三條有頂棚車道由東 (大智北路側) 到西為 E、F、G；H 為西側沿建國路的公車停靠區；北端沿南京路為大客車下車區 (H 與下車區範圍為示意)。2F 人行天橋落地後經樓梯／電梯 (橘) 下到月台。各月台客運路線見上方圖例。', { frame: TC, atEnd: true, noRoutes: true, w: 560 });
const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>臺中車站轉乘動線</title>
<style>:root{--bg:#141416;--fg:#f2f2f7;--mu:#98989f}@media (prefers-color-scheme:light){:root:not([data-theme=dark]){--bg:#f4f5f7;--fg:#1c1c1e;--mu:#6e6e73}}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif}
header{padding:16px 16px 0}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 6px;color:var(--mu);font-size:12.5px;max-width:980px}
.wrap{overflow:auto;padding:8px 16px 24px}svg{display:block;min-width:1100px;width:100%;height:auto}
.lvname{fill:var(--fg);font-size:15px;font-weight:700}.code{fill:#fff;font-size:11px;font-weight:700;text-anchor:middle}.lab{fill:var(--fg);font-size:11px;text-anchor:middle;paint-order:stroke;stroke:var(--bg);stroke-width:3px}
.h{fill:var(--fg);font-size:13px;font-weight:700}h2{font-size:16px;margin:18px 16px 2px}h2+p{margin:0 16px}svg.inset{min-width:0}.big{font-size:15px}.rt{fill:var(--fg);font-size:12px;paint-order:stroke;stroke:var(--bg);stroke-width:3px}.t{fill:var(--fg);font-size:11.5px}.b{font-weight:700}</style></head><body>
<header><h1>臺中車站＋臺中轉運中心 多樓層轉乘動線</h1>
<p>1F：高架橋下市區公車月台 A–D（由北到南）、轉運中心北站國道客運 E–H；2F：車站大廳與人行天橋（直通北站 2F）；3F：台鐵月台。A–D 各有一組樓梯＋電梯上 2F 大廳。</p>
<p>幾何取自 OpenStreetMap（${O.src.split(',').pop().trim()}）。月台代碼與相對位置依現場官方配置圖；台鐵月台樓梯、剪票口、H 與大客車下車區範圍為示意。月台路線：A–D 依臺中市公車站牌資料，E–G 依維基百科。</p></header>
<div class="wrap"><svg viewBox="${minX.toFixed(0)} ${minY.toFixed(0)} ${(maxX - minX).toFixed(0)} ${(maxY - minY).toFixed(0)}" xmlns="http://www.w3.org/2000/svg">
<defs>${flows.map(f => `<marker id="ar-${f.id}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${f.color}"/></marker>`).join('')}</defs>
${svg}${leg}</svg></div>${ins1}${ins2}</body></html>`;
fs.mkdirSync(path.join(ROOT, 'design'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'design', 'taichung-station-floors.html'), html);
console.log(`${F.length} 個面 → data/indoor/taichung-station.geojson；index 登錄 ${entry.id}；動線圖 design/taichung-station-floors.html`);

// ---- 官方配置圖風格平面圖 (design/taichung-station-plan.html) ----
//   與現場配置圖同方向：上＝東 (大智北路／復興路側)、左＝北 (南京路)、右＝南、下＝西 (建國路)
//   淺灰街廓＋灰色道路與路名、白色站體、黑底白字月台代碼、青綠色設施、2F 空橋虛線
{
    const PS = 4.2;   // 每公尺像素
    const pp = ll => { const [e, n] = toM(ll); return [-n * PS, -e * PS]; };
    const inFrame = ll => ll[1] > 24.1360 && ll[1] < 24.1403 && ll[0] > 120.6851 && ll[0] < 120.6886;
    const frame = [[120.6851, 24.1360], [120.6886, 24.1360], [120.6886, 24.1403], [120.6851, 24.1403]].map(pp);
    const fx0 = Math.min(...frame.map(p => p[0])), fx1 = Math.max(...frame.map(p => p[0])), fy0 = Math.min(...frame.map(p => p[1])), fy1 = Math.max(...frame.map(p => p[1]));
    const d = (g, close) => 'M' + g.map(p => pp(p).map(v => v.toFixed(1)).join(',')).join('L') + (close ? 'Z' : '');
    const TEAL = '#1d8c99';
    let g = '';
    // 道路 (寬度依等級)
    const RW = { primary: 18, secondary: 15, tertiary: 12, residential: 9, unclassified: 9, living_street: 7 };
    const roads = (O.roads || []).filter(r => r.g.some(inFrame) && r.layer === '');
    roads.forEach(r => { g += `<path d="${d(r.g)}" fill="none" stroke="#d0d2d5" stroke-width="${(RW[r.hw] || 8) * PS}" stroke-linecap="round" stroke-linejoin="round"/>`; });
    // 路名：每個名稱取框內最長的一段，沿路方向標在中點
    const byName = new Map();
    roads.forEach(r => { const nm = r.name.replace(/[一二三四五六七八九十]段$/, ''); for (let i = 1; i < r.g.length; i++) { const a = pp(r.g[i - 1]), b = pp(r.g[i]); if (!inFrame(r.g[i - 1]) || !inFrame(r.g[i])) continue; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!byName.has(nm) || byName.get(nm).L < L) byName.set(nm, { L, a, b }); } });
    let labels = '';
    byName.forEach(({ L, a, b }, nm) => {
        if (L < 50) return;
        let ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        const vert = Math.abs(Math.abs(ang) - 90) < 20, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        labels += vert ? `<text x="${m[0].toFixed(1)}" y="${m[1].toFixed(1)}" class="road vt" transform="rotate(${(ang - 90 * Math.sign(ang)).toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)})">${[...nm].map((ch, i) => `<tspan x="${m[0].toFixed(1)}" dy="${i ? 15 : -(nm.length - 1) * 7.5}">${ch}</tspan>`).join('')}</text>`
            : `<text x="${m[0].toFixed(1)}" y="${(m[1] + 5).toFixed(1)}" class="road" transform="rotate(${ang.toFixed(1)} ${m[0].toFixed(1)} ${(m[1]).toFixed(1)})">${nm}</text>`;
    });
    // 站體、轉運中心
    g += `<path d="${d(STATION, 1)}" fill="#f7f7f7" stroke="#c6c8cb" stroke-width="1.5"/>`;
    g += `<path d="${d(TC, 1)}" fill="#f2f2f2" stroke="#c6c8cb" stroke-width="1.5"/>`;
    // 公車專用道 (淺灰)
    [638988662, 638988663, 642310179, 642475140, 893278785, 667957975, 642310181, 642310174].forEach(id => { g += `<path d="${d(W(id))}" fill="none" stroke="#e3e4e6" stroke-width="${3.2 * PS}" stroke-linecap="round"/>`; });
    // 2F 空橋 (白底虛線)
    g += `<path d="${d(band(BRIDGE, 6), 1)}" fill="#ffffff" fill-opacity=".85" stroke="#a9acb0" stroke-width="1.4" stroke-dasharray="7 5"/>`;
    // 月台
    const badge = (p, t, r = 12) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r}" fill="#2b2b2d" stroke="#fff" stroke-width="2"/><text x="${p[0].toFixed(1)}" y="${(p[1] + 5).toFixed(1)}" class="bd">${t}</text>`;
    Object.entries(BUS).forEach(([k, id]) => { g += `<path d="${d(W(id), 1)}" fill="#b8bbbf" stroke="#9fa3a8"/>`; });
    lanes.forEach(b => { g += `<path d="${d(band(b.g, 3.4), 1)}" fill="#c4c7cb" stroke="#a7abb0"/>`; });
    g += `<path d="${d(band(H_LINE, 2.6), 1)}" fill="#5f6368"/>`;
    g += `<path d="${d(band(DROP_LINE, 6), 1)}" fill="${TEAL}"/>`;
    // 樓梯／電梯 (青綠圖示)
    const icon = (ll, kind) => { const [x, y] = pp(ll), s = 7; return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><rect x="${-s}" y="${-s}" width="${2 * s}" height="${2 * s}" rx="2.5" fill="${TEAL}"/>${kind === 'elev'
        ? '<path d="M-3 -1.5L0 -4.5L3 -1.5M-3 1.5L0 4.5L3 1.5" fill="none" stroke="#fff" stroke-width="1.4"/>' : '<path d="M-4.5 4H-1.5V1H1.5V-2H4.5" fill="none" stroke="#fff" stroke-width="1.4"/>'}</g>`; };
    Object.values(BUS_STAIR).forEach(([s, e]) => { g += icon(Nd(s), 'stairs') + icon(Nd(e), 'elev'); });
    g += icon(bridgeN, 'stairs') + icon([bridgeN[0] + 0.00006, bridgeN[1]], 'elev');
    // 代碼標籤：A–D 在月台西端 (近臺灣大道)，E–G 在車道中段，H 在停靠區中段
    Object.entries(BUS).forEach(([k, id]) => { const p = W(id), w = p.reduce((a, b) => b[0] < a[0] ? b : a); const q = pp(w), c = pp(cen(p)); g += badge([q[0] + (c[0] - q[0]) * .25 - 14, q[1] + (c[1] - q[1]) * .25 + 4], k); });
    lanes.forEach(b => { g += badge(pp(cen(b.g)), b.code, 13); });
    { const c = pp(cen(H_LINE)); g += badge([c[0], c[1] - 1], 'H', 14); g += `<rect x="${(c[0] - 44).toFixed(1)}" y="${(c[1] + 20).toFixed(1)}" width="88" height="22" rx="3" fill="${TEAL}"/><text x="${c[0].toFixed(1)}" y="${(c[1] + 35).toFixed(1)}" class="wt">公車停靠區</text>`; }
    { const c = pp(cen(DROP_LINE)); g += `<text x="${c[0].toFixed(1)}" y="${c[1].toFixed(1)}" class="wt">${[...'大客車下車區'].map((ch, i) => `<tspan x="${c[0].toFixed(1)}" dy="${i ? 14 : -31}">${ch}</tspan>`).join('')}</text>`; }
    // 地標文字
    const lab = (ll, t, cls = 'lb', dx = 0, dy = 0) => { const [x, y] = pp(ll); return `<text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" class="${cls}">${t}</text>`; };
    { const c = pp(cen(STATION)); g += `<circle cx="${(c[0] + 30).toFixed(1)}" cy="${(c[1] - 34).toFixed(1)}" r="13" fill="none" stroke="#2b2b2d" stroke-width="2"/><text x="${(c[0] + 30).toFixed(1)}" y="${(c[1] - 29).toFixed(1)}" class="tra">鐵</text>`; g += `<text x="${(c[0] + 30).toFixed(1)}" y="${(c[1] - 6).toFixed(1)}" class="lb">2F 臺中車站月台</text>`; }
    g += lab(cen(TC), '臺中轉運中心', 'lb', 70, -90);
    { const [x, y] = pp(Nd(6022433281)); g += `<g transform="translate(${(x - 6).toFixed(1)},${(y + 26).toFixed(1)})"><rect x="-17" y="-9" width="34" height="18" rx="3" fill="#2b2b2d"/><text y="4" class="taxi">TAXI</text><text y="24" class="lb sm">計程車排班區</text></g>`; }
    { const m = BRIDGE[Math.floor(BRIDGE.length / 2)], [x, y] = pp(m); g += `<text x="${(x + 14).toFixed(1)}" y="${(y + 4).toFixed(1)}" class="lb sm" text-anchor="start">2F 空橋</text>`; }
    // 指北針 (北在左)
    const nx = fx0 + 46, ny = fy1 - 46;
    g += `<g transform="translate(${nx},${ny}) rotate(-90)"><circle r="22" fill="#fff" stroke="#c6c8cb"/><path d="M0 -15L6 8L0 4L-6 8Z" fill="#2b2b2d"/><text y="-19" class="lb sm" transform="rotate(90 0 -24)">N</text></g>`;
    const W0 = fx1 - fx0, H0 = fy1 - fy0;
    const legend = `<div class="leg">
        <span>${'ABCD'.split('').map(k => `<i class="b">${k}</i>`).join('')} 市區公車 (高架橋下 1F)</span>
        <span>${'EFG'.split('').map(k => `<i class="b">${k}</i>`).join('')} 國道客運 (轉運中心北站 1F)</span>
        <span><i class="b">H</i> 公車停靠區</span>
        <span><i class="sq" style="background:${TEAL}"></i> 大客車下車區／樓梯／電梯</span>
        <span><i class="dash"></i> 2F 空橋 (車站 ↔ 轉運中心)</span></div>
        <table>${Object.entries(ROUTES).map(([k, v]) => `<tr><td><i class="b">${k}</i></td><td>${v}</td></tr>`).join('')}${TC_BAYS.map(b => `<tr><td><i class="b">${b.code}</i></td><td>${b.txt}</td></tr>`).join('')}<tr><td><i class="b">H</i></td><td>公車停靠區 (建國路側)</td></tr></table>`;
    const plan = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>臺中車站公車月台</title>
<style>body{margin:0;background:#e4e5e7;color:#2b2b2d;font:14px/1.5 -apple-system,"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif}
header{padding:14px 16px 4px}h1{font-size:19px;margin:0}p{margin:2px 0;color:#5f6368;font-size:12.5px;max-width:980px}
.wrap{overflow:auto;padding:6px 16px}svg{display:block;width:100%;min-width:760px;height:auto;background:#eceded;border-radius:10px}
.road{fill:#4a4d52;font-size:14px;letter-spacing:2px;text-anchor:middle}.vt{letter-spacing:0}
.bd{fill:#fff;font-size:13px;font-weight:700;text-anchor:middle}.lb{fill:#2b2b2d;font-size:13px;text-anchor:middle}.sm{font-size:11px}
.wt{fill:#fff;font-size:12.5px;text-anchor:middle;font-weight:600}.tra{fill:#2b2b2d;font-size:14px;font-weight:700;text-anchor:middle}.taxi{fill:#fff;font-size:10px;font-weight:700;text-anchor:middle}
.leg{display:flex;flex-wrap:wrap;gap:6px 18px;padding:10px 16px 4px;font-size:13px}.leg span{display:flex;align-items:center;gap:4px}
i.b{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#2b2b2d;color:#fff;font-style:normal;font-weight:700;font-size:11px;margin-right:2px}
i.sq{display:inline-block;width:14px;height:14px;border-radius:3px}i.dash{display:inline-block;width:28px;height:10px;border:1.5px dashed #a9acb0;background:#fff;border-radius:2px}
a{color:#1d8c99}table{margin:6px 16px 24px;border-collapse:collapse;font-size:12.5px}td{padding:3px 8px 3px 0;vertical-align:top}
@media (prefers-color-scheme:dark){body{background:#1c1c1e;color:#e5e5ea}p{color:#98989f}i.b{background:#e5e5ea;color:#1c1c1e}}</style></head><body>
<header><h1>臺中車站／臺中轉運中心 公車月台配置</h1><p>依現場官方配置圖重繪 (方向與現場圖相同：上＝東、左＝北)。幾何取自 OpenStreetMap；H 公車停靠區與大客車下車區範圍為示意。多樓層轉乘動線見 <a href="taichung-station-floors.html">taichung-station-floors.html</a>。</p></header>
<div class="wrap"><svg viewBox="${fx0.toFixed(0)} ${fy0.toFixed(0)} ${W0.toFixed(0)} ${H0.toFixed(0)}" xmlns="http://www.w3.org/2000/svg">${g}${labels}</svg></div>${legend}</body></html>`;
    fs.writeFileSync(path.join(ROOT, 'design', 'taichung-station-plan.html'), plan);
    console.log('平面配置圖 design/taichung-station-plan.html');
}
