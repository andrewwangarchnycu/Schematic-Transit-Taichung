// 監視器 (市區路口＋國道＋省道／快速道路) → data/cctv.json
//   市區：政府資料開放平臺 83750「臺中市即時道路影像」(交通局) → tools/cctv_raw.json
//     https://newdatacenter.taichung.gov.tw/api/v1/no-auth/resource.download?rid=6c9f5fd5-d74c-4450-9339-1a00e6cda2e6
//   國道：高公局 CCTV 靜態資訊 v2.0 (data.gov.tw 37665) → tools/cctv_freeway.xml
//     https://tisvcloud.freeway.gov.tw/history/motc20/CCTV.xml
//   省道／快速道路：公路局，TDX /v2/Road/Traffic/CCTV/Highway ($spatialFilter=nearby(24.2,120.75,38000)) → tools/cctv_highway.json
//   三個檔案都是先下載好的；本程式不連網：node tools/mk_cctv.js
//   選用：tools/cctv_img.json ({ 市區編號: 影像串流網址 })，有的話市區監視器改用 <img>，否則網頁內嵌交通局影像頁
//
//   輸出 cams：[編號, 名稱, 緯度, 經度, 說明 (車流方向／路段), 方位角 (度，正北 0 順時針；不知道為 null),
//               影像串流網址 (沒有為 ''), 來源 ('tc' 市區 | 'nfb' 國道 | 'thb' 省道), 快照網址 (沒有為 '')]
//   方位角：國道用同一路線同方向相鄰監視器推算行車方向；省道用道路方向 (N/NE/…)；市區來源沒有方位角
const fs = require('fs'), path = require('path');
const T = f => path.join(__dirname, f), OUT = path.join(__dirname, '..', 'data', 'cctv.json');
const BOX = { s: 24.0, n: 24.45, w: 120.45, e: 120.95 };   // 臺中市與周邊 (國道、省道只取這個範圍)
const inBox = (lat, lng) => lat > BOX.s && lat < BOX.n && lng > BOX.w && lng < BOX.e;
const r6 = v => +(+v).toFixed(6);
const DIR = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
const DIR_ZH = { N: '北向', NE: '東北向', E: '東向', SE: '東南向', S: '南向', SW: '西南向', W: '西向', NW: '西北向' };
const bearing = (a, b) => { const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r); return Math.round((Math.atan2(y, x) / r + 360) % 360); };
const cams = [];

// 市區 (交通局)
const img = fs.existsSync(T('cctv_img.json')) ? JSON.parse(fs.readFileSync(T('cctv_img.json'), 'utf8')) : {};
const tc = JSON.parse(fs.readFileSync(T('cctv_raw.json'), 'utf8'));
tc.filter(x => x.status === undefined || String(x.status) === '0').forEach(x => {
    const zh = String(x.roadsection || '').split(/,(?=[A-Za-z])/)[0].trim();   // 去掉英文名稱
    const flow = (zh.match(/\(([^()]*往[^()]*)\)/) || [])[1] || '';
    const name = zh.replace(/\s*\([^()]*\)/g, '').replace(/\s*[A-Za-z][\s\S]*$/, '').trim();   // 沒有逗號分隔的英文名稱也去掉
    const id = (String(x.url || '').match(/[?&]id=([^&]+)/) || [])[1] || String(x.cctvid).replace(/^\d{5}/, '');
    if (+x.py > 23 && +x.px > 119) cams.push([id, name, r6(x.py), r6(x.px), flow.replace(/方向$/, ''), null, img[id] || '', 'tc', '']);
});

// 國道 (高公局)：方位角＝往同路線同方向下一支的方向 (S、E 里程遞增；N、W 里程遞減)
const xml = fs.readFileSync(T('cctv_freeway.xml'), 'utf8');
const fw = [...xml.matchAll(/<CCTV>([\s\S]*?)<\/CCTV>/g)].map(m => {
    const g = k => ((m[1].match(new RegExp(`<${k}>([^<]*)</${k}>`)) || [])[1] || '').trim();
    const mi = g('LocationMile'), km = (mi.match(/(\d+)K\+(\d+)/) || []).slice(1).map(Number);
    return { id: g('CCTVID'), u: g('VideoStreamURL'), lat: +g('PositionLat'), lng: +g('PositionLon'), rd: g('RoadName'), dir: g('RoadDirection'),
        st: g('Start'), en: g('End'), mi, km: km.length ? km[0] + km[1] / 1000 : null };
}).filter(c => c.u && inBox(c.lat, c.lng));
const grp = new Map();
fw.forEach(c => { const k = c.rd + '|' + c.dir; if (!grp.has(k)) grp.set(k, []); grp.get(k).push(c); });
grp.forEach(l => {
    l.sort((a, b) => a.km - b.km);
    const up = l[0] && /^[SE]$/.test(l[0].dir);
    l.forEach((c, i) => {
        const nx = up ? l[i + 1] : l[i - 1], pv = up ? l[i - 1] : l[i + 1];
        const far = (a, b) => Math.hypot(a.lat - b.lat, a.lng - b.lng) > 0.0008;   // 同一點不同鏡頭時跳過
        c.az = nx && c.km !== null && far(c, nx) ? bearing([c.lat, c.lng], [nx.lat, nx.lng]) : pv && far(pv, c) ? bearing([pv.lat, pv.lng], [c.lat, c.lng]) : DIR[c.dir] ?? null;
    });
});
fw.forEach(c => cams.push([c.id, `${c.rd} ${c.mi} ${DIR_ZH[c.dir] || ''}`.trim(), r6(c.lat), r6(c.lng), c.st && c.en ? `${c.st}－${c.en}` : '', c.az, c.u, 'nfb', '']));

// 省道／快速道路 (公路局，TDX)
const hw = JSON.parse(fs.readFileSync(T('cctv_highway.json'), 'utf8')).CCTVs || [];
hw.filter(c => c.VideoStreamURL && inBox(c.PositionLat, c.PositionLon)).forEach(c => {
    const d = String(c.RoadDirection || '').toUpperCase();
    const rn = /^\d+$/.test(c.RoadName) ? `縣道${c.RoadName}` : c.RoadName;
    cams.push([c.CCTVID, `${rn}${c.LocationMile ? ' ' + c.LocationMile : ''} ${DIR_ZH[d] || ''}`.trim(), r6(c.PositionLat), r6(c.PositionLon),
        String(c.SurveillanceDescription || '').replace(/\(逆樁\)|\(順樁\)/g, '').trim(), DIR[d] ?? null, c.VideoStreamURL, 'thb', c.VideoImageURL || '']);
});

const n = k => cams.filter(c => c[7] === k).length;
fs.writeFileSync(OUT, JSON.stringify({ gen: new Date().toISOString(),
    src: { tc: '臺中市政府交通局 即時道路影像', nfb: '交通部高速公路局 CCTV 靜態資訊 v2.0', thb: '交通部公路局 (TDX)' },
    url: 'https://motoretag.taichung.gov.tw/ATIS_TCC/Device/Showcctv?id=', cams }));
console.log(`市區 ${n('tc')}、國道 ${n('nfb')}、省道 ${n('thb')} 支 (方位角 ${cams.filter(c => c[5] !== null).length} 支) → data/cctv.json`);
