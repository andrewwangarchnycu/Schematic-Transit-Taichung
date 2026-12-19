// 轉乘資訊看板資料 → data/board-<站>.json (board-taichung.html?s=<站> 讀取)
//   node tools/mk_board_taichung.js [taichung|shuinan]   (預設 taichung)
//   shuinan：水湳轉運中心半徑 500 m 內所有站牌，乘車處代碼依距離 A、B、C…
//   ── 以下為臺中車站的規則 ──
//   周邊站牌：站名含 臺中車站／臺中轉運中心／第一廣場／干城，且距車站 600 m 內
//   乘車處代碼：A–D (臺中車站 1F 公車月台)、E–H (臺中轉運中心北站；F、G 有市區公車 11)；其餘依距車站遠近接續 (跳過 I、O)，同站名不同方向不同代碼
//   方向 (方面)：各景點步行範圍內 (市區 500 m、東海／靜宜 600 m、地區 800 m) 有停靠、且在周邊站牌之後經過的路線方向
//   多國語言：zh、en 為主名稱；ja、ko、th、id、ms、vi 輪流顯示。ok:true＝已核對官方用字，其餘為草稿待核對
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'taichung-network.js'), 'utf8'), ctx);
const NET = ctx.window.TXG_NET;
const STOPS = NET.stops.map(([uid, name, lat, lng, sid], i) => ({ i, uid: 'TXG' + uid, name, lat, lng, sid }));
const ROUTES = NET.routes.map(([sub, route, dir, seq]) => ({ sub, route, dir, seq }));
const SID = process.argv[2] || 'taichung';
const CTR = SID === 'shuinan' ? { lat: 24.19735, lng: 120.65315 } : { lat: 24.13775, lng: 120.68646 };
const dm = (a, b) => Math.hypot((a.lng - b.lng) * 101700, (a.lat - b.lat) * 110900);
const RETIRED = new Set(['500']);
// 營運業者 (TDX Route/City/Taichung，tools/bus_operators.json) 與代表色
const OPS = JSON.parse(fs.readFileSync(path.join(__dirname, 'bus_operators.json'), 'utf8'));
const OP_STYLE = {   // 簡稱、代表色、字色 (2026-12-18 使用者指定；未指定者為草稿)
    '台中客運': ['台中', '#f08a00'], '統聯客運': ['統聯', '#7cc242', '#13280a'], '巨業交通': ['巨業', '#d7282f'], '豐原客運': ['豐原', '#8a8d91'],
    '中台灣客運': ['中台灣', '#7cc242', '#13280a'], '中鹿客運': ['中鹿', '#d7282f'], '全航客運': ['全航', '#f5c400', '#1c1c1e'], '和欣客運': ['和欣', '#8a8d91'],
    '國光客運': ['國光', '#1565c0'], '睿奕交通': ['睿奕', '#4f6f8a'],
    '東南客運': ['東南', '#5d4037'], '苗栗客運': ['苗栗', '#6d8b2f'], '總達客運': ['總達', '#ef6c00'], '建明客運': ['建明', '#3949ab'],
    '怡美車隊': ['怡美', '#8d6e63'], '台灣大車隊': ['台灣大', '#f5b800', '#1c1c1e'],
    '臺中市和平區梨山社區發展協會': ['梨山', '#795548'], '臺中市和平區雙崎社區發展協會': ['雙崎', '#795548']
};

// ---- 周邊站牌與乘車處代碼 ----
const AREA = /臺中車站|臺中轉運中心|台中轉運中心|第一廣場|干城/;
// 範圍外但指定納入的站牌 (只給指定路線用)：水湳 23 路在 548 m 外的綠美圖(中科路) 上車
const EXTRA = SID === 'shuinan' ? [{ name: '綠美圖(中科路)', routes: ['23'] }] : [];
const extraOf = s => EXTRA.find(x => x.name === s.name && dm(s, CTR) <= 1000);
const inArea = s => SID === 'shuinan' ? dm(s, CTR) <= 500 || !!extraOf(s) : AREA.test(s.name) && dm(s, CTR) <= 600;
const boards = new Map();   // name|sid → { name, sid, lat, lng, uids, idx }
STOPS.forEach(s => {
    if (!inArea(s)) return;
    const k = s.name + '|' + s.sid;
    if (!boards.has(k)) boards.set(k, { name: s.name, sid: s.sid, lat: s.lat, lng: s.lng, uids: [], idx: [] });
    const b = boards.get(k); b.uids.push(s.uid); b.idx.push(s.i);
});
const FIXED = { '(A月台)': 'A', '(B月台)': 'B', '(C月台)': 'C', '(D月台)': 'D', '(E月台)': 'E', '(F月台)': 'F', '(G月台)': 'G', '(H月台)': 'H' };
const LETTERS = (SID === 'shuinan' ? 'ABCDEFGHJKLMNPQRSTUVWXYZ' : 'JKLMNPQRSTUVWXYZ').split('');   // 臺中車站 E–H 已用；跳過 I、O
const list = [...boards.values()].sort((a, b) => dm(a, CTR) - dm(b, CTR));
if (SID === 'taichung') list.forEach(b => { const f = Object.keys(FIXED).find(k => b.name.includes(k)); if (f) b.code = FIXED[f]; });
list.filter(b => !b.code).forEach((b, i) => { b.code = LETTERS[i] || ('Z' + i); });
const codeOfStop = new Map(); list.forEach(b => b.idx.forEach(i => codeOfStop.set(i, b.code)));
const onlyOf = new Map(); STOPS.forEach(s => { const x = codeOfStop.has(s.i) && extraOf(s); if (x) onlyOf.set(s.i, x.routes); });
// 上車站優先序 (臺中車站)：臺中車站 A–D 月台 > 臺中轉運中心 > 臺中車站 (路名) > 第一廣場 > 干城站 > 其他
const RANKS = SID === 'taichung' ? [/^臺中車站\([A-D]月台\)$/, /^(臺中|台中)轉運中心/, /^臺中車站/, /^第一廣場/, /^干城/] : [];
const rankOf = name => { const r = RANKS.findIndex(re => re.test(name)); return r < 0 ? RANKS.length : r; };
const boardable = (si, R) => codeOfStop.has(si) && (!onlyOf.has(si) || onlyOf.get(si).includes(R.route));

// ---- 景點與方向 ----
// ok：已核對官方用字的語言 (臺中觀光旅遊網 en/ja/ko、觀光署越南站 vi；印尼、馬來觀光署網站沿用英文官方名)；其餘為草稿
const L = (zh, en, ja, ko, th, id, ms, vi, ok = []) => ({ zh, en, ja, ko, th, id, ms, vi, ok });
const LM = {
    cityhall: { name: L('市政府', 'Taichung City Hall', '台中市政府', '타이중시정부', 'ศาลาว่าการเมืองไถจง', 'Balai Kota Taichung', 'Dewan Bandaraya Taichung', 'Tòa thị chính Đài Trung', ['ja', 'ko']), at: [24.16210, 120.64923], r: 500 },
    opera: { name: L('歌劇院', 'National Taichung Theater', '台中国立歌劇院', '타이중 국립 가극원', 'โรงละครแห่งชาติไถจง', 'National Taichung Theater', 'National Taichung Theater', 'Nhà hát Opera Đài Trung', ['en', 'ja', 'ko', 'vi', 'id', 'ms']), at: [24.16293, 120.64052], r: 500 },
    dept: { name: L('新光／遠百', 'Shin Kong Mitsukoshi / Far Eastern Dept. Store', '新光三越・遠東百貨', '신광미쓰코시 / 원동백화점', 'ห้างชินคงมิตสึโคชิ / ฟาร์อีสเทิร์น', 'Shin Kong Mitsukoshi / Far Eastern', 'Shin Kong Mitsukoshi / Far Eastern', 'Shin Kong Mitsukoshi / Far Eastern'), at: [24.16476, 120.64346], r: 500 },
    maple: { name: L('朝馬／秋紅谷', 'Chaoma / Maple Garden', '朝馬・秋紅谷', '차오마 / 추홍구', 'เฉาหม่า / สวนเมเปิ้ล', 'Chaoma / Maple Garden', 'Chaoma / Maple Garden', 'Triều Mã / Vườn Phong Đỏ', ['ja', 'ko']), at: [24.16737, 120.63905], r: 500 },
    tunghai: { name: L('東海大學', 'Tunghai University', '東海大学', '둥하이대학교', 'มหาวิทยาลัยตงไห่', 'Universitas Tunghai', 'Universiti Tunghai', 'Đại học Đông Hải'), at: [24.17888, 120.60348], r: 600 },
    pu: { name: L('靜宜大學', 'Providence University', '静宜大学', '징이대학교', 'มหาวิทยาลัยพรอวิเดนซ์', 'Universitas Providence', 'Universiti Providence', 'Đại học Tĩnh Nghi'), at: [24.22720, 120.58067], r: 600 },
    shalu: { name: L('沙鹿', 'Shalu', '沙鹿', '사루', 'ซาลู่', 'Shalu', 'Shalu', 'Sa Lộc'), at: [24.23713, 120.55737], r: 800 },
    wuqi: { name: L('梧棲', 'Wuqi', '梧棲', '우치', 'อู๋ชี', 'Wuqi', 'Wuqi', 'Ngô Thê'), at: [24.25231, 120.53055], r: 800 },
    nmns: { name: L('科博館', 'National Museum of Natural Science', '国立自然科学博物館', '국립 자연과학 박물관', 'พิพิธภัณฑ์วิทยาศาสตร์ธรรมชาติแห่งชาติ', 'National Museum of Natural Science', 'National Museum of Natural Science', 'Bảo tàng Khoa học Tự nhiên', ['en', 'ja', 'ko', 'vi', 'id', 'ms']), at: [24.15729, 120.66656], r: 500 },
    civic: { name: L('市民廣場', 'Civic Square', '市民広場', '시민광장', 'ซีวิคสแควร์', 'Civic Square', 'Civic Square', 'Quảng trường Thị dân'), at: [24.14990, 120.66365], r: 500 },
    greenway: { name: L('草悟道', 'Calligraphy Greenway', '草悟道', '차오우따오', 'ถนนคัลลิกราฟฟี่กรีนเวย์', 'Calligraphy Greenway', 'Calligraphy Greenway', 'Con đường nghệ thuật Calligraphy', ['en', 'ja', 'ko', 'vi', 'id', 'ms']), at: [24.15408, 120.66365], r: 500 },
    shenji: { name: L('審計新村', 'Shen Ji New Village', '審計新村', '선지신춘', 'หมู่บ้านเฉินจี้', 'Shen Ji New Village', 'Shen Ji New Village', 'Làng mới Thẩm Kế', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.14400, 120.66250], r: 500 },
    ntmofa: { name: L('國美館', 'National Taiwan Museum of Fine Arts', '国立台湾美術館', '국립타이완미술관', 'พิพิธภัณฑ์ศิลปะแห่งชาติไต้หวัน', 'National Taiwan Museum of Fine Arts', 'National Taiwan Museum of Fine Arts', 'Bảo tàng Mỹ thuật Quốc gia Đài Loan', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.14100, 120.66380], r: 500 },
    gongyi: { name: L('公益路商圈', 'Gongyi Rd. Food District', '公益路グルメ街', '궁이로 먹거리', 'ย่านถนนกงอี้', 'Gongyi Rd. Food District', 'Gongyi Rd. Food District', 'Khu phố đường Công Ích', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.15190, 120.65100], r: 500 },
    yizhong: { name: L('一中商圈', 'Yizhong Shopping District', '一中商圈', '이중가', 'ย่านอีจง', 'Yizhong Shopping District', 'Yizhong Shopping District', 'Phố Nhất Trung', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.14883, 120.68510], r: 500 },
    fengchia: { name: L('逢甲夜市', 'Fengchia Night Market', '逢甲観光夜市', '펑지아 관광 야시장', 'ตลาดกลางคืนฝงเจี่ย', 'Fengchia Night Market', 'Fengchia Night Market', 'Chợ đêm Phùng Giáp', ['en', 'ja', 'ko', 'vi', 'id', 'ms']), at: [24.17900, 120.64600], r: 500 },
    rainbow: { name: L('彩虹眷村', 'Rainbow Village', '彩虹村', '무지개 마을', 'หมู่บ้านสายรุ้ง', 'Rainbow Village', 'Rainbow Village', 'Làng Cầu Vồng', ['en', 'ja', 'ko', 'vi', 'id', 'ms']), at: [24.13378, 120.60998], r: 600 },
    hsr: { name: L('高鐵臺中站', 'THSR Taichung Station', '高鉄台中駅', '고속철도 타이중역', 'สถานีรถไฟความเร็วสูงไถจง', 'Stasiun THSR Taichung', 'Stesen THSR Taichung', 'Ga Đường sắt cao tốc Đài Trung', ['ja', 'ko']), at: [24.11007, 120.61400], r: 500 },
    gaomei: { name: L('高美濕地', 'Gaomei Wetland', '高美湿地', '가오메이 습지', 'พื้นที่ชุ่มน้ำเกาเหม่ย', 'Gaomei Wetland', 'Gaomei Wetland', 'Đầm lầy Cao Mỹ', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.29927, 120.54721], r: 800 },
    zhongqing: { name: L('中清路', 'Zhongqing Road', '中清路', '중칭로', 'ถนนจงชิง', 'Jalan Zhongqing', 'Jalan Zhongqing', 'Đường Trung Thanh'), at: [24.17370, 120.67059], r: 500 },
    shuinan: { name: L('水湳轉運中心', 'Shuinan Bus Station', '水湳バスターミナル', '수이난 환승센터', 'สถานีขนส่งสุ่ยหนาน', 'Terminal Shuinan', 'Terminal Shuinan', 'Bến xe Thủy Nam'), at: [24.19735, 120.65315], r: 500 },
    ecopark: { name: L('經貿園區', 'Taichung Central Park', '中央公園', '수이난 경제무역단지', 'สวนเศรษฐกิจและการค้าสุ่ยหนาน', 'Taichung Central Park', 'Taichung Central Park', 'Khu Kinh tế Thương mại Thủy Nam', ['en', 'ja', 'id', 'ms']), at: [24.18567, 120.65373], r: 600 },
    airport: { name: L('臺中國際機場', 'Taichung International Airport', '台中国際空港', '타이중 국제공항', 'ท่าอากาศยานนานาชาติไถจง', 'Taichung International Airport', 'Taichung International Airport', 'Sân bay Quốc tế Đài Trung', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.25301, 120.59915], r: 600 },
    dali: { name: L('大里', 'Dali', '大里', '다리', 'ต้าหลี่', 'Dali', 'Dali', 'Đại Lý'), at: [24.10060, 120.67783], r: 800 },
    wufeng: { name: L('霧峰', 'Wufeng', '霧峰', '우펑', 'อู้เฟิง', 'Wufeng', 'Wufeng', 'Vụ Phong'), at: [24.06203, 120.69945], r: 800 },
    asia: { name: L('亞洲大學', 'Asia University', '亜洲大学', '아시아대학교', 'มหาวิทยาลัยเอเชีย', 'Asia University', 'Asia University', 'Đại học Á Châu', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.04740, 120.68681], r: 600 },
    taiping: { name: L('太平', 'Taiping', '太平', '타이핑', 'ไท่ผิง', 'Taiping', 'Taiping', 'Thái Bình'), at: [24.12746, 120.71774], r: 800 },
    tcstation: { name: L('臺中車站', 'Taichung Station', '台中駅', '타이중역', 'สถานีไถจง', 'Stasiun Taichung', 'Stesen Taichung', 'Ga Đài Trung'), at: [24.13775, 120.68646], r: 400 },
    // 大里・霧峰、興大・南區、東區方向的停站區域 (2026-12-19 使用者指定；外文為草稿)
    nchu: { name: L('興大', 'National Chung Hsing University', '国立中興大学', '국립중싱대학교', 'มหาวิทยาลัยจงซิง', 'Universitas Chung Hsing', 'Universiti Chung Hsing', 'Đại học Trung Hưng'), at: [24.1227, 120.6777], r: 400 },
    southd: { name: L('南區', 'South District', '南区', '남구', 'เขตใต้', 'Distrik Selatan', 'Daerah Selatan', 'Quận Nam'), at: [24.1169, 120.6635], r: 500 },
    mingde: { name: L('明德高中', 'Mingde High School', '明徳高校', '밍더고등학교', 'โรงเรียนมัธยมหมิงเต๋อ', 'SMA Mingde', 'Sekolah Menengah Mingde', 'Trường THPT Minh Đức'), at: [24.1220, 120.6840], r: 300 },
    renai: { name: L('大里仁愛醫院', 'Jen-Ai Hospital Dali', '大里仁愛病院', '다리 런아이 병원', 'โรงพยาบาลเหรินอ้าย ต้าหลี่', 'RS Jen-Ai Dali', 'Hospital Jen-Ai Dali', 'Bệnh viện Nhân Ái Đại Lý'), at: [24.1090, 120.6802], r: 300 },
    neixin: { name: L('大里內新', 'Neixin, Dali', '大里内新', '다리 네이신', 'เน่ยซิน ต้าหลี่', 'Neixin, Dali', 'Neixin, Dali', 'Nội Tân, Đại Lý'), at: [24.1115, 120.6920], r: 400 },
    dalyi: { name: L('大里杙', 'Daliyi Old Town', '大里杙', '다리이', 'ต้าหลี่อี้', 'Kota Tua Daliyi', 'Bandar Lama Daliyi', 'Phố cổ Đại Lý Dặc'), at: [24.0995, 120.6770], r: 400 },   // 大里國小、大里農會一帶
    wufengc: { name: L('霧峰', 'Wufeng', '霧峰', '우펑', 'อู้เฟิง', 'Wufeng', 'Wufeng', 'Vụ Phong'), at: [24.0640, 120.6985], r: 500 },
    assembly: { name: L('民主議政園區(省議會)', 'Democracy Park (former Provincial Assembly)', '民主議政園区(旧省議会)', '민주의정원구(옛 성의회)', 'อุทยานรัฐสภาประชาธิปไตย (สภามณฑลเดิม)', 'Taman Demokrasi (eks DPRD Provinsi)', 'Taman Demokrasi (bekas Dewan Wilayah)', 'Khu Nghị chính Dân chủ (Hội đồng tỉnh cũ)'), at: [24.0552, 120.6969], r: 300 },
    asiau: { name: L('亞大', 'Asia University', '亜洲大学', '아시아대학교', 'มหาวิทยาลัยเอเชีย', 'Asia University', 'Asia University', 'Đại học Á Châu', ['en', 'ja', 'ko', 'id', 'ms']), at: [24.0474, 120.6868], r: 400 },
    guangfu: { name: L('光復新村', 'Guangfu New Village', '光復新村', '광푸신춘', 'หมู่บ้านกวงฟู่', 'Desa Baru Guangfu', 'Kampung Baru Guangfu', 'Làng mới Quang Phục'), at: [24.0450, 120.6935], r: 300 },
    caotun: { name: L('草屯', 'Caotun', '草屯', '차오툰', 'เฉ่าถุน', 'Caotun', 'Caotun', 'Thảo Đồn'), at: [23.9780, 120.6845], r: 800 },
    hanxi: { name: L('旱溪', 'Hanxi', '旱渓', '한시', 'ฮั่นซี', 'Hanxi', 'Hanxi', 'Hạn Khê'), at: [24.1313, 120.7030], r: 400 },
    shijia: { name: L('十甲', 'Shijia', '十甲', '스자', 'สือเจี่ย', 'Shijia', 'Shijia', 'Thập Giáp'), at: [24.1440, 120.7040], r: 400 },
    qingshui: { name: L('清水', 'Qingshui', '清水', '칭수이', 'ชิงสุ่ย', 'Qingshui', 'Qingshui', 'Thanh Thủy'), at: [24.2690, 120.5740], r: 800 },
    dajia: { name: L('大甲', 'Dajia', '大甲', '다자', 'ต้าเจี่ย', 'Dajia', 'Dajia', 'Đại Giáp'), at: [24.34425, 120.62729], r: 800 }
};
const GROUPS = [
    // 臺灣大道方向：只列 3XX；七期、海線另列 (含 3XX，與臺灣大道方向重複)
    { id: 'taiwan-blvd', only3xx: true, name: L('臺灣大道方向', 'Taiwan Boulevard', '台湾大道方面', '타이완대로 방면', 'มุ่งหน้าถนนไต้หวัน', 'Arah Taiwan Boulevard', 'Arah Taiwan Boulevard', 'Hướng Đại lộ Đài Loan'), color: '#1E9CC2',
      lms: ['cityhall', 'opera', 'dept', 'maple', 'tunghai', 'pu', 'shalu', 'qingshui', 'wuqi', 'gaomei'] },
    { id: 'seventh', name: L('七期・新市政中心方向', 'Taichung City Hall / 7th Redevelopment Zone', '七期・新市政センター方面', '7기·신시청 방면', 'มุ่งหน้าศาลาว่าการใหม่ / โซน 7', 'Arah Balai Kota / Zona 7', 'Arah Dewan Bandaraya / Zon 7', 'Hướng Tòa thị chính mới / Khu 7'), color: '#2b6fd6',
      lms: ['cityhall', 'opera', 'dept', 'maple'] },
    { id: 'coast', name: L('東海・海線方向', 'Tunghai / Coastal Area', '東海・海線方面', '둥하이·해안선 방면', 'มุ่งหน้าตงไห่ / ชายฝั่ง', 'Arah Tunghai / Pesisir', 'Arah Tunghai / Pesisir', 'Hướng Đông Hải / Vùng ven biển'), color: '#1a8a8a',
      lms: ['tunghai', 'pu', 'shalu', 'qingshui', 'wuqi', 'gaomei'] },
    { id: 'north', name: L('中清路・水湳・經貿園區・機場方向', 'Zhongqing Rd. / Shuinan / Airport', '中清路・水湳・経貿園区・空港方面', '중칭로·수이난·공항 방면', 'มุ่งหน้าถนนจงชิง / สุ่ยหนาน / สนามบิน', 'Arah Zhongqing / Shuinan / Bandara', 'Arah Zhongqing / Shuinan / Lapangan Terbang', 'Hướng Trung Thanh / Thủy Nam / Sân bay'), color: '#d1453b',
      lms: ['zhongqing', 'shuinan', 'ecopark', 'airport', 'qingshui'], req: ['zhongqing', 'shuinan', 'ecopark', 'airport'] },   // 清水只標走中清路的 (走臺灣大道的在海線方向)
    { id: 'nchu', name: L('興大・南區方向', 'NCHU / South District', '中興大学・南区方面', '중싱대·남구 방면', 'มุ่งหน้ามหาวิทยาลัยจงซิง / เขตใต้', 'Arah NCHU / Distrik Selatan', 'Arah NCHU / Daerah Selatan', 'Hướng ĐH Trung Hưng / Quận Nam'), color: '#8f9a1e',
      lms: ['southd', 'nchu'] },
    { id: 'dali', name: L('大里・霧峰方向', 'Dali / Wufeng', '大里・霧峰方面', '다리·우펑 방면', 'มุ่งหน้าต้าหลี่ / อู้เฟิง', 'Arah Dali / Wufeng', 'Arah Dali / Wufeng', 'Hướng Đại Lý / Vụ Phong'), color: '#3f8f3a',
      lms: ['nchu', 'mingde', 'renai', 'neixin', 'dalyi', 'wufengc', 'assembly', 'asiau', 'guangfu', 'caotun'],
      req: ['renai', 'neixin', 'dalyi', 'wufengc', 'assembly', 'asiau', 'guangfu', 'caotun'] },   // 興大、明德高中離臺中車站近，只當停站標示
    { id: 'east', name: L('東區・旱溪・十甲方向', 'East District / Hanxi / Shijia', '東区・旱渓・十甲方面', '동구·한시·스자 방면', 'มุ่งหน้าเขตตะวันออก / ฮั่นซี / สือเจี่ย', 'Arah Distrik Timur / Hanxi / Shijia', 'Arah Daerah Timur / Hanxi / Shijia', 'Hướng Quận Đông / Hạn Khê / Thập Giáp'), color: '#a04a4a',
      lms: ['hanxi', 'shijia'] },
    { id: 'taiping', name: L('太平方向', 'Taiping', '太平方面', '타이핑 방면', 'มุ่งหน้าไท่ผิง', 'Arah Taiping', 'Arah Taiping', 'Hướng Thái Bình'), color: '#8a5a2b',
      lms: ['taiping'] },
    { id: 'museum', name: L('科博館・草悟道・美術館方向', 'Science Museum / Greenway / Fine Arts', '科学博物館・草悟道・美術館方面', '과학박물관·차오우다오·미술관 방면', 'มุ่งหน้าพิพิธภัณฑ์วิทยาศาสตร์ / กรีนเวย์ / หอศิลป์', 'Arah Museum Sains / Greenway / Seni Rupa', 'Arah Muzium Sains / Greenway / Seni Halus', 'Hướng Bảo tàng Khoa học / Thảo Ngộ Đạo / Mỹ thuật'), color: '#2e9e5b',
      lms: ['nmns', 'civic', 'greenway', 'shenji', 'ntmofa', 'gongyi'] },
    { id: 'yizhong', name: L('一中商圈方向', 'Yizhong Street', '一中街方面', '이중제 방면', 'มุ่งหน้าย่านอีจง', 'Arah Yizhong Street', 'Arah Yizhong Street', 'Hướng phố Nhất Trung'), color: '#e0712c', lms: ['yizhong'] },
    { id: 'fengchia', name: L('逢甲方向', 'Feng Chia', '逢甲方面', '펑자 방면', 'มุ่งหน้าฝงเจี่ย', 'Arah Feng Chia', 'Arah Feng Chia', 'Hướng Phùng Giáp'), color: '#c4398a', lms: ['fengchia'] },
    { id: 'south', name: L('南屯・烏日・高鐵方向', 'Nantun / Wuri / THSR', '南屯・烏日・高鉄方面', '난툰·우르·고속철도 방면', 'มุ่งหน้าหนานถุน / อูรื่อ / รถไฟความเร็วสูง', 'Arah Nantun / Wuri / THSR', 'Arah Nantun / Wuri / THSR', 'Hướng Nam Đồn / Ô Nhật / Đường sắt cao tốc'), color: '#7a52c7',
      lms: ['rainbow', 'hsr'] },
    { id: 'dajia', name: L('大甲方向', 'Dajia', '大甲方面', '다자 방면', 'มุ่งหน้าต้าเจี่ย', 'Arah Dajia', 'Arah Dajia', 'Hướng Đại Giáp'), color: '#b8892a', lms: ['dajia'] }
];
// 水湳轉運中心的方向 (從水湳出發的視角重新分組)
const GROUPS_SHUINAN = [
    { id: 'tcs', name: L('臺中車站・一中方向', 'Taichung Station / Yizhong', '台中駅・一中街方面', '타이중역·이중제 방면', 'มุ่งหน้าสถานีไถจง / อีจง', 'Arah Stasiun Taichung / Yizhong', 'Arah Stesen Taichung / Yizhong', 'Hướng Ga Đài Trung / Nhất Trung'), color: '#e0712c', lms: ['tcstation', 'yizhong'] },
    { id: 'seventh', name: GROUPS.find(g => g.id === 'seventh').name, color: '#2b6fd6', lms: ['cityhall', 'opera', 'dept', 'maple'] },
    { id: 'fengchia', name: GROUPS.find(g => g.id === 'fengchia').name, color: '#c4398a', lms: ['fengchia'] },
    { id: 'coast', name: GROUPS.find(g => g.id === 'coast').name, color: '#1a8a8a', lms: ['tunghai', 'pu', 'shalu', 'wuqi', 'gaomei'] },
    { id: 'museum', name: L('公益路・審計新村・美術館方向', 'Gongyi Rd. / Shen Ji New Village / Fine Arts Museum', '公益路・審計新村・美術館方面', '궁이로·선지신촌·미술관 방면', 'มุ่งหน้าถนนกงอี้ / หมู่บ้านเฉินจี้ / หอศิลป์', 'Arah Jalan Gongyi / Shen Ji / Museum Seni', 'Arah Jalan Gongyi / Shen Ji / Muzium Seni', 'Hướng đường Công Ích / Thẩm Kế / Bảo tàng Mỹ thuật'), color: '#2e9e5b', lms: ['gongyi', 'shenji', 'ntmofa'] },
    { id: 'airport', name: L('臺中國際機場方向', 'Taichung International Airport', '台中国際空港方面', '타이중 국제공항 방면', 'มุ่งหน้าท่าอากาศยานไถจง', 'Arah Bandara Taichung', 'Arah Lapangan Terbang Taichung', 'Hướng Sân bay Đài Trung'), color: '#d1453b', lms: ['airport'] },
    { id: 'south', name: GROUPS.find(g => g.id === 'south').name, color: '#7a52c7', lms: ['rainbow', 'hsr'] },
    { id: 'dali', name: GROUPS.find(g => g.id === 'dali').name, color: '#3f8f3a', lms: ['dali', 'wufeng', 'asia'] },
    { id: 'taiping', name: GROUPS.find(g => g.id === 'taiping').name, color: '#8a5a2b', lms: ['taiping'] },
    { id: 'dajia', name: GROUPS.find(g => g.id === 'dajia').name, color: '#b8892a', lms: ['dajia'] }
];
// 3XX (臺灣大道) 各方向一致：300–310 用藍線藍色，其他 3XX 用淺藍
const routeColor = (gid, sub) => {
    const n = parseInt(sub, 10);
    if (n >= 300 && n <= 310) return '#1E9CC2';
    if (n >= 300 && n < 400) return '#7fcbe3';
    return null;   // 頁面依方向色調產生
};
const STN = SID === 'shuinan' ? L('水湳轉運中心', 'Shuinan Bus Station', '水湳バスターミナル', '수이난 환승센터', 'สถานีขนส่งสุ่ยหนาน', 'Terminal Shuinan', 'Terminal Shuinan', 'Bến xe Thủy Nam')
    : L('臺中車站', 'Taichung Station', '台中駅', '타이중역', 'สถานีไถจง', 'Stasiun Taichung', 'Stesen Taichung', 'Ga Đài Trung');
const out = { gen: new Date().toISOString(), id: SID, station: STN, ctr: CTR,
    // 客運：TDX 公路客運預估到站，站名含這些字的站；客運月台代碼規則 (臺中轉運中心依業者推定)
    coach: SID === 'shuinan' ? { names: ['水湳轉運中心', '國光客運水湳站'], codes: '' } : { names: ['臺中轉運中心', '台中轉運中心'], codes: 'taichung' },
    langs: ['ja', 'ko', 'th', 'id', 'ms', 'vi'], boards: {}, groups: [], landmarks: {}, ops: {}, paths: {} };
Object.entries(OPS.ops).forEach(([id, o]) => { const st = OP_STYLE[o.zh] || [o.zh.slice(0, 2), '#5f6368']; out.ops[id] = { zh: o.zh, en: o.en || '', s: st[0], c: st[1], fg: st[2] || '#fff' }; });
list.forEach(b => { out.boards[b.code] = { name: b.name, lat: +b.lat.toFixed(6), lng: +b.lng.toFixed(6), uids: b.uids, dist: Math.round(dm(b, CTR)) }; });
Object.entries(LM).forEach(([k, v]) => { out.landmarks[k] = v.name; });
(SID === 'shuinan' ? GROUPS_SHUINAN : GROUPS).forEach(G => {
    const rows = [];
    ROUTES.forEach(R => {
        if (RETIRED.has(R.route)) return;
        if (G.only3xx && !/^3\d\d/.test(R.sub)) return;
        // 同一路線方向停多個範圍內站牌時，依上車優先序挑一個 (同序取先到的)
        let i = -1; R.seq.forEach((si, j) => { if (boardable(si, R) && (i < 0 || rankOf(STOPS[si].name) < rankOf(STOPS[R.seq[i]].name))) i = j; });
        if (i < 0) return;
        const hit = G.lms.filter(k => { const m = LM[k]; return R.seq.slice(i + 1).some(si => dm(STOPS[si], { lat: m.at[0], lng: m.at[1] }) <= m.r); });
        if (!hit.length || (G.req && !hit.some(k => G.req.includes(k)))) return;
        // 公車位置判斷用：路線站牌座標 (起站到本站，加本站後約 1.5 km)；本站是第 i 點
        const pk = R.sub + '|' + R.dir;
        if (!out.paths[pk]) { let j = i + 1, d = 0; while (j < R.seq.length && d < 1500) { d += dm(STOPS[R.seq[j - 1]], STOPS[R.seq[j]]); j++; }
            out.paths[pk] = { i, p: R.seq.slice(0, j).map(si => [+STOPS[si].lat.toFixed(5), +STOPS[si].lng.toFixed(5)]) }; }
        rows.push({ sub: R.sub, route: R.route, dir: R.dir, code: codeOfStop.get(R.seq[i]), uid: STOPS[R.seq[i]].uid, pos: i,
            to: STOPS[R.seq[R.seq.length - 1]].name, lms: hit, color: routeColor(G.id, R.sub), ops: OPS.subs[R.sub] || [] });
    });
    rows.sort((a, b) => a.sub.localeCompare(b.sub, 'zh-Hant', { numeric: true }) || a.dir - b.dir);
    if (rows.length) out.groups.push({ id: G.id, name: G.name, color: G.color, rows });
});
// 輪播頁 (每頁 2 個方向)；臺中車站依指定順序，其他站依方向順序兩兩一組，最後一頁含客運
const ids = out.groups.map(g => g.id);
out.pages = SID === 'taichung' ? [['taiwan-blvd', 'seventh'], ['coast', 'north'], ['museum', 'yizhong'], ['fengchia', 'south'], ['nchu', 'dali'], ['east', 'taiping'], ['dajia', 'coach']]
    : (a => { const p = []; for (let i = 0; i < a.length; i += 2) p.push(a.slice(i, i + 2)); return p; })(ids.concat(['coach']));
fs.writeFileSync(path.join(ROOT, 'data', `board-${SID}.json`), JSON.stringify(out));
// 查詢網頁「我的位置轉乘資訊」用：通用方向定義 (景點座標＋方向) 與業者代表色 (只在 taichung 時輸出)
if (SID === 'taichung') {
    const lm = {}; Object.entries(LM).forEach(([k, v]) => { lm[k] = { zh: v.name.zh, en: v.name.en, at: v.at, r: v.r }; });
    const dirs = [{ id: 'tcs', zh: '臺中車站・一中', en: 'Taichung Station / Yizhong', color: '#e0712c', lms: ['tcstation', 'yizhong'] }]
        .concat(GROUPS.filter(g => g.id !== 'yizhong').map(g => ({ id: g.id, zh: g.name.zh.replace(/方向$/, ''), en: g.name.en, color: g.color, lms: g.lms, req: g.req, only3xx: !!g.only3xx })));
    fs.writeFileSync(path.join(ROOT, 'data', 'transfer-dirs.json'), JSON.stringify({ gen: out.gen, landmarks: lm, dirs, ops: out.ops, subs: OPS.subs }));
    console.log('→ data/transfer-dirs.json');
}
console.log('乘車處', list.map(b => `${b.code}=${b.name}`).join('、'));
out.groups.forEach(g => console.log(`${g.name.zh}：${g.rows.length} 列`));
