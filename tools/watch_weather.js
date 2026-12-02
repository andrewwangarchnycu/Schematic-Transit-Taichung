// 天氣小標籤資料：每 10 分鐘由 GitHub Actions (weather-watch) 執行，輸出 weather/now.json 到 data 分支；網頁只讀這個檔，不帶金鑰
//   環境變數：CWA_KEY (中央氣象署開放資料授權碼)、MOENV_KEY (環境部 api_key)
//   本機測試：node tools/watch_weather.js --out <資料夾>  (沒有環境變數時讀 weather-key.local.js)
//   每次：氣象署 8 次、環境部 1 次、NCDR 示警 1 次 (+ 有大雷雨即時訊息時讀該則 CAP)
//   內容 (只取臺中市與周邊)：
//     obs  自動／局屬氣象站觀測 [站名, 區, 緯度, 經度, 氣溫, 濕度, 天氣, 本日累積雨量, 觀測時間]
//     fc   各區未來 24 小時逐 3 小時預報 { 區: [[開始時間, 天氣, 天氣代碼, 降雨機率, 溫度], …] }
//     warn 臺中市目前的天氣特報 (豪大雨、低溫、強風、濃霧…)
//     storm 大雷雨即時訊息 (NCDR 示警 CAP，含影響範圍多邊形)
//     ty   活動中的颱風 (最後定位 18 小時內) 與颱風警報
//     eq   24 小時內有感地震 (含臺中震度)
//     aqi  空品測站 [站名, 緯度, 經度, AQI, 狀態, PM2.5, 主要污染物, 發布時間]
const fs = require('fs'), path = require('path');
const outArg = process.argv.indexOf('--out'), OUT = outArg > 0 ? process.argv[outArg + 1] : 'weather';
let CWA_KEY = process.env.CWA_KEY, MOENV_KEY = process.env.MOENV_KEY;
if (!CWA_KEY || !MOENV_KEY) {
    try { global.window = {}; require(path.join(__dirname, '..', 'weather-key.local.js')); CWA_KEY = CWA_KEY || window.WEATHER_LOCAL_KEY.cwa; MOENV_KEY = MOENV_KEY || window.WEATHER_LOCAL_KEY.moenv; } catch (e) {}
}
if (!CWA_KEY || !MOENV_KEY) { console.error('缺少 CWA_KEY / MOENV_KEY'); process.exit(1); }
const CWA = id => `https://opendata.cwa.gov.tw/api/v1/rest/datastore/${id}?Authorization=${CWA_KEY}&format=JSON`;
const BOX = { s: 23.95, n: 24.5, w: 120.4, e: 121.45 };   // 臺中市與周邊
const inBox = (lat, lng) => lat > BOX.s && lat < BOX.n && lng > BOX.w && lng < BOX.e;
const num = v => { const x = parseFloat(v); return isNaN(x) || x <= -90 ? null : x; };
const TC = /臺中|台中/;
async function get(url, type = 'json') {
    for (let i = 0; i < 3; i++) {
        try { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (r.ok) return type === 'json' ? r.json() : r.text(); console.warn('HTTP', r.status, url.replace(/Authorization=[^&]+|api_key=[^&]+/, '***')); }
        catch (e) { console.warn('失敗', e.message, url.replace(/Authorization=[^&]+|api_key=[^&]+/, '***')); }
        await new Promise(r => setTimeout(r, 3000));
    }
    return null;
}
const safe = (name, fn) => { try { return fn(); } catch (e) { console.warn(name, '解析失敗', e.message); return null; } };

(async () => {
    const now = Date.now();
    const [o1, o3, fc, w1, w2, ty1, ty5, eq15, eq16, aqx, ncdr] = await Promise.all([
        get(CWA('O-A0001-001')), get(CWA('O-A0003-001')),
        get(CWA('F-D0047-073') + '&ElementName=' + encodeURIComponent('天氣現象,溫度,3小時降雨機率')),
        get(CWA('W-C0033-001')), get(CWA('W-C0033-002')), get(CWA('W-C0034-001')), get(CWA('W-C0034-005')),
        get(CWA('E-A0015-001') + '&limit=5'), get(CWA('E-A0016-001') + '&limit=5'),
        get(`https://data.moenv.gov.tw/api/v2/aqx_p_432?format=JSON&limit=1000&api_key=${MOENV_KEY}`),
        get('https://alerts.ncdr.nat.gov.tw/RssAtomFeed.ashx', 'text')
    ]);
    const out = { gen: new Date(now).toISOString() };

    // 觀測：自動站＋局屬站 (同一站以局屬為準)
    out.obs = safe('obs', () => {
        const m = new Map();
        [o1, o3].forEach(j => (j && j.records.Station || []).forEach(s => {
            const g = s.GeoInfo, c = (g.Coordinates || []).find(x => x.CoordinateName === 'WGS84') || g.Coordinates[0];
            const lat = +c.StationLatitude, lng = +c.StationLongitude, w = s.WeatherElement;
            if (!inBox(lat, lng)) return;
            const t = num(w.AirTemperature); if (t === null) return;
            m.set(s.StationId, [s.StationName, g.TownName || '', +lat.toFixed(4), +lng.toFixed(4), t, num(w.RelativeHumidity), w.Weather && w.Weather !== '-99' ? w.Weather : '',
                w.Now ? num(w.Now.Precipitation) : null, (s.ObsTime && s.ObsTime.DateTime || '').slice(0, 16)]);
        }));
        return [...m.values()];
    }) || [];

    // 預報：各區未來 24 小時 (8 個 3 小時時段)；溫度取時段開始的逐時溫度
    out.fc = safe('fc', () => {
        const res = {};
        (fc.records.Locations[0].Location || []).forEach(L => {
            const el = n => (L.WeatherElement.find(e => e.ElementName === n) || { Time: [] }).Time;
            const wx = el('天氣現象'), pop = el('3小時降雨機率'), tt = el('溫度');
            const slots = wx.filter(x => Date.parse(x.EndTime) > now).slice(0, 8);
            res[L.LocationName] = slots.map(x => {
                const v = x.ElementValue[0], p = pop.find(y => y.StartTime === x.StartTime), t = tt.find(y => y.DataTime === x.StartTime) || tt.find(y => Date.parse(y.DataTime) >= Date.parse(x.StartTime));
                return [x.StartTime.slice(0, 16), v.Weather, v.WeatherCode, p ? num(p.ElementValue[0].ProbabilityOfPrecipitation) : null, t ? num(t.ElementValue[0].Temperature) : null];
            });
        });
        return res;
    }) || {};

    // 天氣特報 (臺中市)
    out.warn = safe('warn', () => {
        const loc = (w1.records.location || []).find(l => TC.test(l.locationName));
        const hz = (loc && loc.hazardConditions && loc.hazardConditions.hazards) || [];
        const recs = (w2 && w2.records.record) || [];
        return hz.filter(h => Date.parse(h.validTime.endTime.replace(' ', 'T') + '+08:00') > now).map(h => {
            const ph = h.info.phenomena, r = recs.find(x => (x.datasetInfo.datasetDescription || '').includes(ph));
            return { title: ph + (h.info.significance || ''), start: h.validTime.startTime, end: h.validTime.endTime,
                text: r ? r.contents.content.contentText.replace(/\s+/g, ' ').trim().slice(0, 600) : '' };
        });
    }) || [];

    // 大雷雨即時訊息 (NCDR 示警 Atom → 讀 3 小時內「雷雨」那幾則 CAP)
    out.storm = await (async () => {
        if (!ncdr) return [];
        const ents = [...ncdr.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m => m[1]).filter(e => /雷雨/.test((e.match(/<title>([^<]*)/) || [])[1] || ''));
        const res = [];
        for (const e of ents.slice(0, 6)) {
            const upd = Date.parse((e.match(/<updated>([^<]*)/) || [])[1] || ''); if (upd && now - upd > 3 * 3600e3) continue;
            const href = (e.match(/href="([^"]+\.cap)"/) || [])[1]; if (!href) continue;
            const cap = await get(href, 'text'); if (!cap) continue;
            const tag = (s, k) => ((s.match(new RegExp(`<${k}>([\\s\\S]*?)</${k}>`)) || [])[1] || '').trim();
            const info = (cap.match(/<info>[\s\S]*?<\/info>/g) || []).find(x => /zh-TW/.test(tag(x, 'language'))) || (cap.match(/<info>[\s\S]*?<\/info>/) || [''])[0];
            const exp = Date.parse(tag(info, 'expires')); if (exp && exp < now) continue;
            const areas = (info.match(/<area>[\s\S]*?<\/area>/g) || []).map(a => ({ desc: tag(a, 'areaDesc'), polys: (a.match(/<polygon>[^<]*<\/polygon>/g) || []).map(p => tag(p, 'polygon').split(/\s+/).map(q => q.split(',').map(Number))) }));
            if (!areas.some(a => TC.test(a.desc)) && !areas.some(a => a.polys.some(pl => pl.some(([la, ln]) => inBox(la, ln))))) continue;
            res.push({ title: tag(info, 'headline') || tag(info, 'event'), text: tag(info, 'description').replace(/\s+/g, ' ').slice(0, 600), onset: tag(info, 'onset') || tag(info, 'effective'), expires: tag(info, 'expires'),
                area: areas.map(a => a.desc).join('、').slice(0, 300), polys: areas.flatMap(a => a.polys).slice(0, 10), url: href });
        }
        return res;
    })();

    // 颱風：最後定位 18 小時內才算活動中；颱風警報 (未過期)
    out.ty = safe('ty', () => {
        const tcs = (ty5 && ty5.records.TropicalCyclones && ty5.records.TropicalCyclones.TropicalCyclone) || [];
        const wcap = ty1 && ty1.records && ty1.records.info && ty1.records.info[0];
        const warnOn = wcap && Date.parse(wcap.expires) > now && wcap.urgency !== 'Past';
        return tcs.map(t => {
            const fx = t.AnalysisData.Fix || [], last = fx[fx.length - 1]; if (!last || now - Date.parse(last.DateTime) > 18 * 3600e3) return null;
            const f = (t.ForecastData && t.ForecastData.Fix) || [];
            return { name: t.CwaTyphoonName || t.TyphoonName, en: t.TyphoonName, time: last.DateTime.slice(0, 16), lat: +last.CoordinateLatitude, lng: +last.CoordinateLongitude,
                wind: num(last.MaxWindSpeed), gust: num(last.MaxGustSpeed), pressure: num(last.Pressure),
                track: fx.slice(-12).map(x => [+x.CoordinateLatitude, +x.CoordinateLongitude]), fc: f.map(x => [+x.CoordinateLatitude, +x.CoordinateLongitude, (x.DateTime || x.InitTime || '').slice(0, 16)]),
                warn: warnOn ? { title: wcap.headline, text: (wcap.description && wcap.description.section ? wcap.description.section.map(s => s.title + '：' + s.value).join(' ') : String(wcap.description || '')).slice(0, 800) } : null };
        }).filter(Boolean);
    }) || [];

    // 地震：24 小時內 (顯著＋小區域)，附臺中震度
    out.eq = safe('eq', () => [eq15, eq16].flatMap(j => (j && j.records.Earthquake) || []).map(e => {
        const I = e.EarthquakeInfo, t = Date.parse(I.OriginTime); if (now - t > 24 * 3600e3) return null;
        const tc = (e.Intensity.ShakingArea || []).find(a => TC.test(a.CountyName || a.AreaDesc));
        return { no: e.EarthquakeNo, time: I.OriginTime.slice(0, 16), mag: I.EarthquakeMagnitude.MagnitudeValue, depth: I.FocalDepth, loc: I.Epicenter.Location,
            lat: I.Epicenter.EpicenterLatitude, lng: I.Epicenter.EpicenterLongitude, tc: tc ? tc.AreaIntensity : '', color: e.ReportColor, text: e.ReportContent, url: e.Web, img: e.ReportImageURI };
    }).filter(Boolean).sort((a, b) => b.time.localeCompare(a.time))) || [];

    // 空品測站
    out.aqi = safe('aqi', () => (Array.isArray(aqx) ? aqx : (aqx && aqx.records) || []).map(x => [x.sitename, +x.latitude, +x.longitude, num(x.aqi), x.status, num(x['pm2.5']), x.pollutant || '', (x.publishtime || '').replace(/\//g, '-').slice(0, 16)])
        .filter(x => inBox(x[1], x[2]))) || [];

    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'now.json'), JSON.stringify(out));
    console.log(`obs ${out.obs.length} 站、預報 ${Object.keys(out.fc).length} 區、特報 ${out.warn.length}、大雷雨 ${out.storm.length}、颱風 ${out.ty.length}、地震 ${out.eq.length}、空品 ${out.aqi.length} 站 → ${path.join(OUT, 'now.json')}`);
})().catch(e => { console.error(e); process.exit(1); });
