// Sistem Pengurusan Jawatankuasa (pelbagai sekolah, pelbagai tahun) — Backend Google Apps Script.
// Antara muka dihidangkan oleh Apps Script sendiri (doGet) supaya pengesahan dilakukan di pelayan.

var SKEMA = {
  Staf: ['staffId', 'nama', 'jawatan', 'emel', 'telefon', 'jabatan', 'kategori', 'status', 'pemegangId', 'catatan'],
  Jawatankuasa: ['jkId', 'tahun', 'kod', 'nama', 'kategori', 'keterangan', 'status', 'posisiWajib'],
  Posisi: ['posisiId', 'nama', 'merit', 'tahap', 'keterangan', 'urutan', 'pelbagaPemegang', 'bolehBeberapaJK', 'hadPerStaf', 'aktif'],
  Tugasan: ['asgId', 'tahun', 'jkId', 'staffId', 'posisiId', 'kualifikasi', 'status', 'tarikhEfektif', 'tarikhLantik', 'catatan'],
  TetapanMerit: ['tahun', 'posisiId', 'merit'],
  Pengguna: ['emel', 'nama', 'peranan', 'aktif', 'garam', 'hash'],
  LogAudit: ['masa', 'pengguna', 'tindakan', 'entiti', 'idEntiti', 'sebelum', 'selepas'],
  Tetapan: ['kunci', 'nilai'],
  // Satu baris bagi setiap tahun takwim. Data hari (JSON) dipecah ke hari1..hari4 kerana had 50,000 aksara satu sel.
  Takwim: ['tahun', 'tajuk', 'bulan', 'kategori', 'nota', 'hari1', 'hari2', 'hari3', 'hari4', 'dikemaskini', 'oleh'],
  // Lampiran takwim (4 Zon, Cadangan Tuan Rumah, MRSM Ikut Negeri, Kalendar Akademik, Hari Persekolahan): satu baris bagi setiap tahun + modul.
  // id = tahun|kunci. Data modul (JSON) dipecah ke data1..data4 kerana had 50,000 aksara satu sel.
  TakwimLampiran: ['id', 'tahun', 'kunci', 'data1', 'data2', 'data3', 'data4', 'dikemaskini', 'oleh'],
  // Tarikh program/majlis bagi setiap jawatankuasa (boleh banyak tarikh setiap JK). Helaian baharu; helaian lain tidak diubah.
  // mula/akhir = yyyy-mm-dd (teks). sumber = TAKWIM (dipilih daripada takwim) atau MANUAL.
  JKProgram: ['progId', 'tahun', 'jkId', 'mula', 'akhir', 'tajuk', 'catatan', 'sumber', 'dikemaskini', 'oleh']
};
var TEKS_ = ['staffId', 'asgId', 'jkId', 'posisiId', 'kod', 'telefon', 'emel', 'tarikhEfektif', 'tarikhLantik', 'progId', 'mula', 'akhir'];
var PERANAN = { PENTADBIR: 3, PENGURUS: 2, PELIHAT: 1 };
var TETAPAN_ASAL = {
  tahunAktif: '', ambangTinggi: '130', ambangRendah: '50',
  posisiWajib: 'Pengerusi|Penyelaras|Presiden|Ketua Jabatan/Unit|Guru Penasihat',
  sasaranMin_GURU: '', sasaranMax_GURU: '', sasaranMin_SOKONGAN: '', sasaranMax_SOKONGAN: '',
  // Maklumat sekolah (diisi oleh pemasang; boleh diubah di halaman Tetapan)
  namaSekolah: '', namaRingkas: '', lokasi: '', logo: '', pengetuaNama: '', pengetuaJawatan: '',
  suratDaripada: '', suratKepalaKiri: '', suratKepalaKanan: '', suratCogan: '',
  // Senarai staf luaran (ID atau URL Google Sheet) untuk log masuk Viewer dengan emel + No. Gaji. Kosong = tidak digunakan.
  dbStafId: ''
};
var LOGO_MAKS_ = 45000; // had selamat: satu sel Google Sheets menyimpan sehingga 50,000 aksara

// ---------- Titik masuk ----------
function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Sistem JK ' + (tetapan_().namaRingkas || ''))
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
// API JSON untuk antara muka yang dihoskan di GitHub Pages (permintaan teks biasa => tiada preflight CORS).
// Pengesahan tetap melalui token sesi + semakan peranan di pelayan (api()).
function doPost(e) {
  var hasil;
  try {
    var teks = (e && e.postData && e.postData.contents) || '';
    if (teks.length > 600000) hasil = gagal_('Permintaan terlalu besar.');
    else {
      var p = JSON.parse(teks);
      hasil = (p && typeof p.fn === 'string') ? api({ token: p.token, fn: p.fn, args: p.args }) : gagal_('Permintaan tidak sah.');
    }
  } catch (err) { hasil = gagal_('Permintaan tidak sah.'); }
  return ContentService.createTextOutput(JSON.stringify(hasil)).setMimeType(ContentService.MimeType.JSON);
}
function include(nama) { return HtmlService.createHtmlOutputFromFile(nama).getContent(); }

// Satu pintu masuk API. permintaan = {token, fn, args}
function api(permintaan) {
  try {
    var fn = permintaan && permintaan.fn, args = (permintaan && permintaan.args) || {};
    var h = LALUAN_[fn];
    mulaPermintaan_(false);
    var awam = { login: login_, sesi: sesi_, jenama: jenama_ };
    if (awam[fn]) return awam[fn](permintaan.token, args);
    var pengguna = pengesah_(permintaan.token);
    if (!pengguna) return gagal_('Sesi tamat. Sila log masuk semula.', 'TAMAT_SESI');
    if (!h) return gagal_('Fungsi tidak dikenali.');
    if (PERANAN[pengguna.peranan] < PERANAN[h.min]) return gagal_('Anda tidak dibenarkan melakukan tindakan ini.', 'TIADA_AKSES');
    if (h.tulis) {
      var kunci = LockService.getScriptLock();
      if (!kunci.tryLock(20000)) return gagal_('Sistem sedang sibuk. Sila cuba sekejap lagi.', 'SIBUK'); // tiada data ditulis: klien boleh cuba semula
      try { return h.fn(pengguna, args); } finally { segarCache_(); kunci.releaseLock(); }
    }
    return h.fn(pengguna, args);
  } catch (e) {
    if (e && e.pengguna) return gagal_(e.message);
    console.error(e && e.stack ? e.stack : e);
    return gagal_('Ralat dalaman. Sila hubungi pentadbir sistem.');
  }
}
function ok_(data, mesej) { return { success: true, message: mesej || 'Berjaya.', data: data === undefined ? null : data }; }
function gagal_(mesej, kod) { return { success: false, message: mesej, code: kod || 'RALAT' }; }
function tolak_(mesej) { var e = new Error(mesej); e.pengguna = true; throw e; }

// ---------- Pengesahan ----------
function hash_(garam, kata) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, garam + '|' + kata)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function cariPengguna_(emel) {
  emel = String(emel || '').trim().toLowerCase(); if (!emel) return null;
  return baca_('Pengguna').filter(function (p) { return String(p.emel).toLowerCase() === emel && benar_(p.aktif); })[0] || null;
}
function jadiSesi_(p) {
  var token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('s_' + token, String(p.emel).toLowerCase(), 21600);
  return token;
}
function pengesah_(token) {
  if (!token) return null;
  var emel = CacheService.getScriptCache().get('s_' + token);
  return emel ? cariPengguna_(emel) : null;
}
function profilPengguna_(p) { return { emel: p.emel, nama: p.nama, peranan: p.peranan }; }

function sesi_(token) {
  // 1) Akaun Google yang dikenali pelayan (berfungsi jika domain sama), 2) token sesi sedia ada.
  var p = pengesah_(token);
  if (p) return ok_({ token: token, pengguna: profilPengguna_(p) });
  var g = ''; try { g = Session.getActiveUser().getEmail(); } catch (e) { g = ''; }
  p = cariPengguna_(g);
  if (p) return ok_({ token: jadiSesi_(p), pengguna: profilPengguna_(p) });
  return gagal_('Sila log masuk.', 'PERLU_LOG_MASUK');
}
// Awam: hanya nama dan logo sekolah untuk halaman log masuk; tiada data staf.
function jenama_() {
  var t = tetapan_();
  return ok_({ namaSekolah: t.namaSekolah, namaRingkas: t.namaRingkas, logo: t.logo, dipasang: baca_('Pengguna').length > 0 });
}
function login_(token, a) {
  var gagalMsg = 'Emel atau kata laluan tidak betul.';
  var cache = CacheService.getScriptCache(), kk = 'cuba_' + String(a.emel || '').toLowerCase();
  var cuba = Number(cache.get(kk) || 0);
  if (cuba >= 5) return gagal_('Terlalu banyak percubaan. Cuba lagi selepas 10 minit.');
  var p = cariPengguna_(a.emel) || daftarViewerDbStaf_(a.emel, a.kataLaluan);
  if (!p || !p.hash || hash_(p.garam, a.kataLaluan || '') !== p.hash) { cache.put(kk, String(cuba + 1), 600); return gagal_(gagalMsg); }
  cache.remove(kk);
  log_(p.emel, 'LOG_MASUK', 'Pengguna', p.emel, '', '');
  return ok_({ token: jadiSesi_(p), pengguna: profilPengguna_(p) }, 'Selamat datang, ' + p.nama + '.');
}
// ---------- Log masuk Viewer melalui senarai staf luaran (cth. DBSTAF) ----------
// Tetapan dbStafId = ID/URL Google Sheet dengan tajuk lajur staffId, nama, emel (baris 1). Staf yang emelnya ada di situ
// boleh log masuk sebagai Viewer dengan No. Gaji (staffId) sebagai kata laluan awal. Akaun Pengguna (PELIHAT) dicipta
// pada log masuk pertama, selepas itu staf boleh tukar kata laluan seperti biasa. Emel yang SUDAH ada dalam Pengguna
// (aktif atau tidak aktif) diabaikan, jadi akaun sedia ada dan akaun yang dinyahaktifkan tidak terjejas.
function idDbStaf_() {
  var v = String(tetapan_().dbStafId || '').trim(), m = v.match(/\/d\/([A-Za-z0-9_-]{20,})/);
  return m ? m[1] : v;
}
function petaDbStaf_() {
  var id = idDbStaf_(); if (!id) return null;
  var c = CacheService.getScriptCache(), kk = 'dbstaf_' + id, teks = c.get(kk);
  if (teks) return JSON.parse(teks);
  var ss = SpreadsheetApp.openById(id), sh = ss.getSheetByName('STAF') || ss.getSheets()[0];
  var v = sh.getDataRange().getDisplayValues(), tajuk = (v[0] || []).map(function (x) { return String(x).trim().toLowerCase().replace(/[\s._]/g, ''); });
  var cari = function (nama) { for (var i = 0; i < nama.length; i++) { var j = tajuk.indexOf(nama[i]); if (j >= 0) return j; } return -1; };
  var iE = cari(['emel', 'email']), iI = cari(['staffid', 'nogaji', 'gaji']), iN = cari(['nama']), peta = {};
  if (iE >= 0 && iI >= 0) v.slice(1).forEach(function (r) {
    var e = String(r[iE] || '').trim().toLowerCase(), s = String(r[iI] || '').trim();
    if (e && s) peta[e] = { staffId: s, nama: iN >= 0 ? String(r[iN] || '').trim() : '' };
  });
  try { c.put(kk, JSON.stringify(peta), 600); } catch (e) { console.error(e); }
  return peta;
}
function adaPengguna_(emel) { return baca_('Pengguna').some(function (p) { return String(p.emel).trim().toLowerCase() === emel; }); }
function daftarViewerDbStaf_(emel, kata) {
  emel = String(emel || '').trim().toLowerCase(); kata = String(kata || '');
  if (!emel || !kata || adaPengguna_(emel)) return null;
  var s; try { var peta = petaDbStaf_(); s = peta && peta[emel]; } catch (e) { console.error(e); return null; }
  if (!s || kata !== s.staffId) return null;
  var kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) tolak_('Sistem sedang sibuk. Sila cuba sekejap lagi.');
  try {
    mulaPermintaan_(true); // baca terus daripada helaian dalam kunci supaya tiada akaun pendua
    if (!adaPengguna_(emel)) {
      var garam = Utilities.getUuid();
      tambah_('Pengguna', [{ emel: emel, nama: lindungFormula_(bersih_(s.nama || emel, 100)), peranan: 'PELIHAT', aktif: true, garam: garam, hash: hash_(garam, s.staffId) }]);
      log_(emel, 'TAMBAH', 'Pengguna', emel, '', { peranan: 'PELIHAT', sumber: 'Senarai staf luaran (No. Gaji)' });
    }
  } finally { segarCache_(); kunci.releaseLock(); }
  mulaPermintaan_(false);
  return cariPengguna_(emel);
}
function logout_(pg, a) { return ok_(null, 'Anda telah log keluar.'); }
function tukarKata_(pg, a) {
  var p = cariPengguna_(pg.emel);
  if (hash_(p.garam, a.lama || '') !== p.hash) return gagal_('Kata laluan semasa tidak betul.');
  if (!a.baru || String(a.baru).length < 8) return gagal_('Kata laluan baharu mesti sekurang-kurangnya 8 aksara.');
  var garam = Utilities.getUuid();
  kemas_('Pengguna', 'emel', p.emel, { garam: garam, hash: hash_(garam, a.baru) });
  log_(pg.emel, 'TUKAR_KATA_LALUAN', 'Pengguna', pg.emel, '', '');
  return ok_(null, 'Kata laluan dikemas kini.');
}

// ---------- Akses helaian ----------
// Prestasi: helaian dibaca sekali sahaja bagi setiap permintaan (MEMO_) dan dikongsi antara pengguna melalui
// CacheService (CACHE_SAAT_). Setiap helaian ada "generasi" sendiri (g_<nama>); penulisan menukar generasi helaian itu
// sahaja, dan selepas permintaan tulis selesai helaian yang diubah dibaca semula ke cache (write-through) supaya
// paparan seterusnya kekal laju. Semua penulisan melalui sistem dikunci (LockService) dan dilakukan melalui fungsi di bawah,
// jadi cache sentiasa tepat. Suntingan manual terus dalam Google Sheet kelihatan selepas paling lama CACHE_SAAT_ saat.
var CACHE_SAAT_ = 600, CACHE_CEBIS_ = 30000, TIDAK_CACHE_ = { LogAudit: 1 };
var MEMO_ = {}, DB_ = null, GEN_ = null, DIUBAH_ = {}, TANPA_CACHE_ = false, CACHE_ROSAK_ = false;
function mulaPermintaan_(tanpaCache) { MEMO_ = {}; DB_ = null; GEN_ = null; DIUBAH_ = {}; TANPA_CACHE_ = !!tanpaCache; CACHE_ROSAK_ = false; }
function db_() {
  if (DB_) return DB_;
  var id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  DB_ = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  return DB_;
}
function cacheData_() { if (CACHE_ROSAK_) return null; var c = CacheService.getScriptCache(); return typeof c.getAll === 'function' && typeof c.putAll === 'function' ? c : null; }
function genBaharu_() { return Utilities.getUuid().slice(0, 8); }
// Generasi semua helaian diambil dengan satu panggilan bagi setiap permintaan.
function genCache_(c, nama) {
  if (!GEN_) GEN_ = c.getAll(Object.keys(SKEMA).map(function (n) { return 'g_' + n; })) || {};
  var g = GEN_['g_' + nama];
  if (!g) { g = genBaharu_(); GEN_['g_' + nama] = g; c.put('g_' + nama, g, 21600); }
  return g;
}
// Dipanggil selepas SETIAP penulisan ke helaian. Tanpa nama = batalkan semua helaian (cth. helaian baharu dicipta).
function batalCache_(nama) {
  if (nama && TIDAK_CACHE_[nama]) return;
  var senarai = nama ? [nama] : Object.keys(SKEMA).filter(function (n) { return !TIDAK_CACHE_[n]; });
  senarai.forEach(function (n) { delete MEMO_[n]; DIUBAH_[n] = 1; });
  try {
    var c = cacheData_(); if (!c) return;
    if (!GEN_) GEN_ = {};
    var m = {}; senarai.forEach(function (n) { GEN_['g_' + n] = m['g_' + n] = genBaharu_(); });
    c.putAll(m, 21600);
  } catch (e) { CACHE_ROSAK_ = true; console.error(e); }
}
// Write-through: dipanggil sebelum kunci tulis dilepaskan. Hanya helaian yang diubah dibaca semula.
function segarCache_() {
  var senarai = Object.keys(DIUBAH_); DIUBAH_ = {};
  if (!senarai.length || TANPA_CACHE_ || !cacheData_()) return;
  senarai.forEach(function (n) {
    try { var teks = JSON.stringify(bacaHelaian_(n)); MEMO_[n] = teks; cacheSimpan_(n, teks); } catch (e) { console.error(e); }
  });
}
function cacheDapat_(nama) {
  try {
    var c = cacheData_(); if (!c) return null;
    var k = 'd_' + nama + '_' + genCache_(c, nama), n = c.get(k); if (n === null) return null;
    var kunci = []; for (var i = 0; i < Number(n); i++) kunci.push(k + '_' + i);
    var m = kunci.length ? c.getAll(kunci) : {}, cebis = [];
    for (i = 0; i < kunci.length; i++) { if (m[kunci[i]] === undefined || m[kunci[i]] === null) return null; cebis.push(m[kunci[i]]); }
    return cebis.join('');
  } catch (e) { CACHE_ROSAK_ = true; console.error(e); return null; }
}
function cacheSimpan_(nama, teks) {
  try {
    var c = cacheData_(); if (!c || teks.length > 2000000) return;
    var k = 'd_' + nama + '_' + genCache_(c, nama), m = {}, n = 0;
    for (var i = 0; i < teks.length; i += CACHE_CEBIS_) m[k + '_' + (n++)] = teks.substring(i, i + CACHE_CEBIS_);
    if (n) c.putAll(m, CACHE_SAAT_);
    c.put(k, String(n), CACHE_SAAT_); // kunci kiraan disimpan terakhir: cebisan sentiasa lengkap jika kiraan wujud
  } catch (e) { CACHE_ROSAK_ = true; console.error(e); }
}
function benar_(x) { return x === true || x === 'TRUE' || x === 'true'; }
// Pulangkan salinan baharu setiap kali supaya pemanggil boleh mengubah objek tanpa mencemar memo/cache.
function baca_(nama) {
  if (TIDAK_CACHE_[nama]) return bacaHelaian_(nama);
  var teks = MEMO_[nama];
  if (teks === undefined) {
    teks = TANPA_CACHE_ ? null : cacheDapat_(nama);
    if (teks === null) { teks = JSON.stringify(bacaHelaian_(nama)); if (!TANPA_CACHE_) cacheSimpan_(nama, teks); }
    MEMO_[nama] = teks;
  }
  return JSON.parse(teks);
}
function bacaHelaian_(nama) {
  var sh = db_().getSheetByName(nama); if (!sh) return [];
  var n = sh.getLastRow(); if (n < 2) return [];
  var kepala = SKEMA[nama], v = sh.getRange(2, 1, n - 1, kepala.length).getValues();
  return v.map(function (r) {
    var o = {}; kepala.forEach(function (k, i) {
      var x = r[i]; if (x instanceof Date) x = Utilities.formatDate(x, 'Asia/Kuala_Lumpur', 'yyyy-MM-dd');
      o[k] = (TEKS_.indexOf(k) >= 0) ? (x === '' ? '' : String(x)) : x;
    }); return o;
  });
}
function barisKeLarik_(nama, o) { return SKEMA[nama].map(function (k) { return o[k] === undefined || o[k] === null ? '' : o[k]; }); }
function tambah_(nama, objs) {
  if (!objs.length) return;
  var sh = db_().getSheetByName(nama), mula = Math.max(sh.getLastRow(), 1) + 1;
  sh.getRange(mula, 1, objs.length, SKEMA[nama].length).setValues(objs.map(function (o) { return barisKeLarik_(nama, o); }));
  batalCache_(nama);
}
function cariBaris_(sh, nama, kunci, nilai) {
  var n = sh.getLastRow(); if (n < 2) return -1;
  var kol = SKEMA[nama].indexOf(kunci) + 1, v = sh.getRange(2, kol, n - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(nilai)) return i + 2;
  return -1;
}
function kemas_(nama, kunci, nilai, perubahan) {
  var sh = db_().getSheetByName(nama), b = cariBaris_(sh, nama, kunci, nilai);
  if (b < 0) tolak_('Rekod tidak dijumpai.');
  var r = sh.getRange(b, 1, 1, SKEMA[nama].length), lama = r.getValues()[0], o = {};
  SKEMA[nama].forEach(function (k, i) { o[k] = lama[i]; });
  Object.keys(perubahan).forEach(function (k) { o[k] = perubahan[k]; });
  r.setValues([barisKeLarik_(nama, o)]);
  batalCache_(nama);
}
function padam_(nama, kunci, nilai) {
  var sh = db_().getSheetByName(nama), b = cariBaris_(sh, nama, kunci, nilai);
  if (b < 0) tolak_('Rekod tidak dijumpai.');
  sh.deleteRow(b);
  batalCache_(nama);
}
// Padam semua baris yang lajur kuncinya = nilai. Lajur dibaca sekali; baris berturutan dipadam sekali gus.
function padamBarisJika_(nama, kunci, nilai) {
  var sh = db_().getSheetByName(nama); if (!sh) return;
  var n = sh.getLastRow(); if (n < 2) return;
  var kol = SKEMA[nama].indexOf(kunci) + 1, v = sh.getRange(2, kol, n - 1, 1).getValues(), ada = false;
  for (var i = v.length - 1; i >= 0; i--) {
    if (String(v[i][0]) !== String(nilai)) continue;
    var j = i; while (j > 0 && String(v[j - 1][0]) === String(nilai)) j--;
    sh.deleteRows(j + 2, i - j + 1); ada = true; i = j;
  }
  if (ada) batalCache_(nama);
}
function log_(pengguna, tindakan, entiti, id, sebelum, selepas) {
  try {
    tambah_('LogAudit', [{ masa: new Date(), pengguna: pengguna, tindakan: tindakan, entiti: entiti, idEntiti: id,
      sebelum: typeof sebelum === 'string' ? sebelum : JSON.stringify(sebelum || ''), selepas: typeof selepas === 'string' ? selepas : JSON.stringify(selepas || '') }]);
  } catch (e) { console.error(e); }
}
function tetapan_() {
  var t = {}; Object.keys(TETAPAN_ASAL).forEach(function (k) { t[k] = TETAPAN_ASAL[k]; });
  // Nilai asal khusus satu pemasangan (gas/SekolahIni.gs — tidak termasuk dalam templat).
  if (typeof MAKLUMAT_SEKOLAH_ASAL !== 'undefined') Object.keys(MAKLUMAT_SEKOLAH_ASAL).forEach(function (k) { t[k] = MAKLUMAT_SEKOLAH_ASAL[k]; });
  baca_('Tetapan').forEach(function (r) { t[r.kunci] = r.nilai; });
  return t;
}
function semuaData_() {
  return { staf: baca_('Staf'), jawatankuasa: baca_('Jawatankuasa'), posisi: baca_('Posisi'), tugasan: baca_('Tugasan'), tetapanMerit: baca_('TetapanMerit') };
}
// Tahun diminta -> tahun lalai dalam Tetapan -> tahun terkini dalam data -> tahun semasa
function tahunAktif_(a) {
  var t = Number(a && a.tahun) || Number(tetapan_().tahunAktif);
  if (t) return t;
  var semua = baca_('Jawatankuasa').map(function (j) { return Number(j.tahun); }).filter(Boolean);
  return semua.length ? Math.max.apply(null, semua) : new Date().getFullYear();
}
function senaraiTahun_(d) {
  // Termasuk tahun dalam TetapanMerit supaya sekolah baharu (belum ada jawatankuasa) tetap mempunyai tahun aktif.
  var t = {}; d.jawatankuasa.forEach(function (j) { t[j.tahun] = 1; }); (d.tetapanMerit || []).forEach(function (m) { if (Number(m.tahun)) t[m.tahun] = 1; });
  return Object.keys(t).map(Number).sort();
}
function bersih_(s, maks) { return String(s === undefined || s === null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().substring(0, maks || 200); }
function lindungFormula_(s) { return /^[=+\-@]/.test(s) ? "'" + s : s; }
function janaId_(awalan, senarai, lajur) {
  var maks = 0; senarai.forEach(function (o) { var m = String(o[lajur]).match(/(\d+)(?:-\d+)?$/); if (m && String(o[lajur]).indexOf(awalan) === 0) maks = Math.max(maks, Number(m[1])); });
  return awalan + ('00000' + (maks + 1)).slice(-5);
}

// ---------- Bacaan ----------
function muatAsas_(pg, a) {
  var d = semuaData_(), t = tetapan_();
  var terhad = pg.peranan === 'PELIHAT';
  return ok_({
    tahunAktif: Number(t.tahunAktif), tahun: senaraiTahun_(d), tetapan: t,
    staf: d.staf.map(function (s) { return terhad ? { staffId: s.staffId, nama: s.nama, jawatan: s.jawatan, jabatan: s.jabatan, kategori: s.kategori, status: s.status, pemegangId: s.pemegangId } : s; }),
    posisi: terhad ? d.posisi.map(function (p) { return { posisiId: p.posisiId, nama: p.nama, urutan: p.urutan, aktif: p.aktif }; }) : d.posisi, kategoriJK: unik_(d.jawatankuasa.map(function (j) { return j.kategori; })),
    jabatan: unik_(d.staf.map(function (s) { return s.jabatan; })), pengguna: profilPengguna_(pg)
  });
}
function unik_(arr) { var m = {}; arr.forEach(function (x) { if (x) m[x] = 1; }); return Object.keys(m).sort(); }
function dashboard_(pg, a) {
  var d = semuaData_(), t = tetapan_(), tahun = tahunAktif_(a);
  return ok_(ringkasDashboard(d, tahun, t, a.tapis || {}));
}
function senaraiJK_(pg, a) {
  var d = semuaData_(), t = tetapan_(), tahun = tahunAktif_(a);
  var r = ringkasDashboard(d, tahun, t, {});
  var jk = d.jawatankuasa.filter(function (j) { return Number(j.tahun) === tahun; });
  var kom = {}; r.komposisi.forEach(function (k) { kom[k.jkId] = k; });
  var pMap = {}; d.posisi.forEach(function (p) { pMap[p.posisiId] = p; });
  var sMap = {}; d.staf.forEach(function (s) { sMap[s.staffId] = s; });
  var ketua = {};
  d.tugasan.forEach(function (x) {
    if (Number(x.tahun) !== tahun || x.status !== 'AKTIF') return;
    var p = pMap[x.posisiId]; if (!p || Number(p.merit) < 8 || !sMap[x.staffId]) return;
    (ketua[x.jkId] = ketua[x.jkId] || []).push({ p: p.nama, n: sMap[x.staffId].nama, m: Number(p.merit) });
  });
  var terhad = pg.peranan === 'PELIHAT';
  return ok_(jk.map(function (j) {
    var k = kom[j.jkId] || {}; var kk = (ketua[j.jkId] || []).sort(function (x, y) { return y.m - x.m; }).slice(0, 2);
    return { jkId: j.jkId, kod: j.kod, nama: j.nama, kategori: j.kategori, status: j.status, keterangan: j.keterangan, posisiWajib: j.posisiWajib,
      bil: k.bil || 0, merit: terhad ? null : (k.merit || 0), lengkap: k.lengkap !== false, kurang: k.kurang || [], pemegangTempat: !!k.pemegangTempat,
      pemimpin: kk.map(function (x) { return x.p + ': ' + x.n; }).join('; ') };
  }));
}
function butiranJK_(pg, a) {
  var d = semuaData_(), t = tetapan_();
  var jk = d.jawatankuasa.filter(function (j) { return j.jkId === a.jkId; })[0]; if (!jk) return gagal_('Jawatankuasa tidak dijumpai.');
  var pMap = {}; d.posisi.forEach(function (p) { pMap[p.posisiId] = p; });
  var sMap = {}; d.staf.forEach(function (s) { sMap[s.staffId] = s; });
  var mm = binaMeritMap(d.tetapanMerit), tahun = Number(jk.tahun);
  var ahli = d.tugasan.filter(function (x) { return x.jkId === jk.jkId; }).map(function (x) {
    var s = sMap[x.staffId] || {}, p = pMap[x.posisiId] || {};
    return { asgId: x.asgId, staffId: x.staffId, nama: s.nama, kategori: s.kategori, posisiId: x.posisiId, posisi: p.nama, kualifikasi: x.kualifikasi,
      merit: meritPosisi(x.posisiId, tahun, pMap, mm), status: x.status, tarikhEfektif: x.tarikhEfektif, tarikhLantik: x.tarikhLantik, catatan: x.catatan, urutan: Number(p.urutan) || 99 };
  }).sort(function (x, y) { return (y.merit - x.merit) || (x.urutan - y.urutan) || String(x.nama).localeCompare(y.nama); });
  var aktif = ahli.filter(function (x) { return x.status === 'AKTIF'; });
  var lg = jkLengkap_(jk, d.tugasan.filter(function (x) { return x.jkId === jk.jkId && x.status === 'AKTIF'; }), sMap, pMap, t);
  var jumlah = aktif.reduce(function (s, x) { return s + x.merit; }, 0);
  if (pg.peranan === 'PELIHAT') { ahli.forEach(function (x) { delete x.merit; }); jumlah = null; } // Viewer: tanpa merit
  return ok_({ jk: jk, ahli: ahli, bil: aktif.length, jumlahMerit: jumlah, lengkap: lg });
}
function senaraiStaf_(pg, a) {
  var d = semuaData_(), tahun = tahunAktif_(a), t = tetapan_();
  var r = ringkasDashboard(d, tahun, t, {}), rk = {}; r.ranking.forEach(function (x) { rk[x.staffId] = x; });
  var m = kiraMerit(d, tahun), terhad = pg.peranan === 'PELIHAT';
  return ok_(d.staf.map(function (s) {
    var x = rk[s.staffId], k = m[s.staffId] || { total: 0, bil: 0 };
    return { staffId: s.staffId, nama: s.nama, jawatan: s.jawatan, emel: terhad ? '' : s.emel, telefon: terhad ? '' : s.telefon, jabatan: s.jabatan, kategori: s.kategori, status: s.status,
      pemegangId: s.pemegangId, catatan: terhad ? '' : s.catatan, bil: k.bil, total: terhad ? null : k.total, kedudukan: terhad || !x ? null : x.kedudukan, beban: terhad || !x ? '' : x.status, dianalisis: masukAnalisis(s) };
  }));
}
function profilStaf_(pg, a) {
  var d = semuaData_(), t = tetapan_();
  var s = d.staf.filter(function (x) { return x.staffId === String(a.staffId); })[0]; if (!s) return gagal_('Staf tidak dijumpai.');
  var tahunSemua = senaraiTahun_(d), sejarah = [];
  tahunSemua.forEach(function (th) { var m = kiraMerit(d, th)[s.staffId]; sejarah.push({ tahun: th, total: m ? m.total : 0, bil: m ? m.bil : 0 }); });
  var tahun = tahunAktif_(a), r = ringkasDashboard(d, tahun, t, {}), x = r.ranking.filter(function (y) { return y.staffId === s.staffId; })[0];
  var pembanding = r.ranking.filter(function (y) { return y.kategori === s.kategori; }), purataKat = pembanding.length ? pembanding.reduce(function (p, y) { return p + y.total; }, 0) / pembanding.length : 0;
  var m = kiraMerit(d, tahun)[s.staffId] || { total: 0, bil: 0, butiran: [] };
  var terhad = pg.peranan === 'PELIHAT'; if (terhad) { s = JSON.parse(JSON.stringify(s)); s.emel = ''; s.telefon = ''; s.catatan = ''; }
  if (terhad) // Viewer: senarai pelantikan sahaja, tanpa merit/kedudukan/beban
    return ok_({ staf: s, tahun: tahun, terhad: true, bil: m.bil, dianalisis: masukAnalisis(s),
      butiran: m.butiran.map(function (b) { return { jkId: b.jkId, jkNama: b.jkNama, posisiNama: b.posisiNama, kualifikasi: b.kualifikasi }; }).sort(function (p, q) { return String(p.jkNama).localeCompare(String(q.jkNama)); }) });
  return ok_({ staf: s, tahun: tahun, total: m.total, bil: m.bil, butiran: m.butiran.sort(function (p, q) { return q.merit - p.merit; }), kedudukan: x ? x.kedudukan : null, daripada: r.ranking.length,
    beban: x ? x.status : '', purataKategori: purataKat, sasaranMin: t['sasaranMin_' + s.kategori], sasaranMax: t['sasaranMax_' + s.kategori], sejarah: sejarah, dianalisis: masukAnalisis(s) });
}
function senaraiPosisi_(pg, a) {
  var d = semuaData_(), tahun = tahunAktif_(a), mm = binaMeritMap(d.tetapanMerit), pm = {}; d.posisi.forEach(function (p) { pm[p.posisiId] = p; });
  var guna = {}; d.tugasan.forEach(function (t) { if (t.status === 'AKTIF') guna[t.posisiId] = (guna[t.posisiId] || 0) + 1; });
  return ok_(d.posisi.map(function (p) { var o = JSON.parse(JSON.stringify(p)); o.meritTahun = meritPosisi(p.posisiId, tahun, pm, mm); o.diguna = guna[p.posisiId] || 0; return o; })
    .sort(function (x, y) { return Number(x.urutan) - Number(y.urutan); }));
}
// Laporan JK Induk: semua jawatankuasa satu tahun dengan senarai ahli mengikut susunan dalam helaian (seperti fail asal).
function laporanInduk_(pg, a) {
  var d = semuaData_(), tahun = tahunAktif_(a), pMap = {}, sMap = {}, mm = binaMeritMap(d.tetapanMerit), ahli = {};
  d.posisi.forEach(function (p) { pMap[p.posisiId] = p; }); d.staf.forEach(function (s) { sMap[s.staffId] = s; });
  d.tugasan.forEach(function (t) {
    if (Number(t.tahun) !== tahun || t.status !== 'AKTIF') return;
    var s = sMap[t.staffId] || { nama: t.staffId, kategori: '' }, p = pMap[t.posisiId] || { nama: '?' };
    var nama = s.nama, pg2 = s.pemegangId && sMap[s.pemegangId] ? sMap[s.pemegangId].nama : '';
    (ahli[t.jkId] = ahli[t.jkId] || []).push({ staffId: t.staffId, pemegangId: s.pemegangId || '', nama: nama, pemegang: pg2,jawatan: String(p.nama).toUpperCase() + (t.kualifikasi ? ' — ' + t.kualifikasi : ''),
      merit: meritPosisi(t.posisiId, tahun, pMap, mm), kategori: s.kategori });
  });
  var jk = d.jawatankuasa.filter(function (j) { return Number(j.tahun) === tahun && j.status !== 'TIDAK AKTIF'; })
    .sort(function (x, y) { return String(x.kod || 'ZZZ').localeCompare(String(y.kod || 'ZZZ'), 'ms', { numeric: true }); })
    .map(function (j) { return { jkId: j.jkId, kod: j.kod, nama: j.nama, kategori: j.kategori || 'Lain-lain', ahli: ahli[j.jkId] || [] }; });
  if (pg.peranan === 'PELIHAT') jk.forEach(function (j) { j.ahli.forEach(function (x) { delete x.merit; }); });
  return ok_({ tahun: tahun, jk: jk });
}
function eksportTugasan_(pg, a) {
  var d = semuaData_(), tahun = tahunAktif_(a), pMap = {}, sMap = {}, jMap = {};
  d.posisi.forEach(function (p) { pMap[p.posisiId] = p; }); d.staf.forEach(function (s) { sMap[s.staffId] = s; }); d.jawatankuasa.forEach(function (j) { jMap[j.jkId] = j; });
  var mm = binaMeritMap(d.tetapanMerit);
  return ok_(d.tugasan.filter(function (t) { return Number(t.tahun) === tahun && jMap[t.jkId]; }).map(function (t) {
    var j = jMap[t.jkId], s = sMap[t.staffId] || {}, p = pMap[t.posisiId] || {};
    return [j.kod, j.nama, j.kategori, t.staffId, s.nama, p.nama, t.kualifikasi, meritPosisi(t.posisiId, tahun, pMap, mm), t.status];
  }));
}
function banding_(pg, a) { var d = semuaData_(); return ok_(bandingTahun(d, Number(a.tahunA), Number(a.tahunB))); }
function cadangan_(pg, a) { var d = semuaData_(); return ok_(cadangCalon(d, tahunAktif_(a), a.jkId, tetapan_(), 10)); }
function pratonton_(pg, a) {
  var d = semuaData_(), t = bersihTugasan_(a.tugasan || {});
  var ubah = { jenis: a.jenis || 'tambah', asgId: a.asgId };
  var ralat = (ubah.jenis === 'padam') ? [] : semakTugasan(t, d);
  return ok_({ ralat: ralat, kesan: pratontonKesan(t, d, ubah) });
}

// ---------- Penulisan: tugasan ----------
function bersihTugasan_(t) {
  return { asgId: bersih_(t.asgId, 30), tahun: Number(t.tahun), jkId: bersih_(t.jkId, 30), staffId: bersih_(t.staffId, 30), posisiId: bersih_(t.posisiId, 30),
    kualifikasi: lindungFormula_(bersih_(t.kualifikasi, 150).toUpperCase()), status: t.status === 'TAMAT' ? 'TAMAT' : 'AKTIF',
    tarikhEfektif: bersih_(t.tarikhEfektif, 10), tarikhLantik: bersih_(t.tarikhLantik, 10), catatan: lindungFormula_(bersih_(t.catatan, 300)) };
}
function simpanTugasan_(pg, a) {
  var d = semuaData_(), t = bersihTugasan_(a.tugasan || {}), baharu = !t.asgId;
  if (!baharu && !d.tugasan.some(function (x) { return x.asgId === t.asgId; })) return gagal_('Tugasan tidak dijumpai.');
  var ralat = semakTugasan(t, d); if (ralat.length) return gagal_(ralat.join(' '));
  if (baharu) { t.asgId = janaId_('A', d.tugasan, 'asgId'); t.tarikhLantik = t.tarikhLantik || tarikh_(); tambah_('Tugasan', [t]); log_(pg.emel, 'TAMBAH', 'Tugasan', t.asgId, '', t); }
  else { var lama = d.tugasan.filter(function (x) { return x.asgId === t.asgId; })[0]; kemas_('Tugasan', 'asgId', t.asgId, t); log_(pg.emel, 'SUNTING', 'Tugasan', t.asgId, lama, t); }
  return ok_({ asgId: t.asgId }, baharu ? 'Tugasan ditambah.' : 'Tugasan dikemas kini.');
}
function gantiStaf_(pg, a) {
  var d = semuaData_(), lama = d.tugasan.filter(function (x) { return x.asgId === a.asgId; })[0]; if (!lama) return gagal_('Tugasan tidak dijumpai.');
  var t = { asgId: lama.asgId, tahun: lama.tahun, jkId: lama.jkId, staffId: bersih_(a.staffBaru, 30), posisiId: lama.posisiId, kualifikasi: lama.kualifikasi };
  var ralat = semakTugasan(t, d); if (ralat.length) return gagal_(ralat.join(' '));
  kemas_('Tugasan', 'asgId', lama.asgId, { staffId: t.staffId });
  log_(pg.emel, 'GANTI_STAF', 'Tugasan', lama.asgId, { staffId: lama.staffId }, { staffId: t.staffId });
  return ok_(null, 'Pegawai berjaya diganti.');
}
function padamTugasan_(pg, a) {
  var d = semuaData_(), lama = d.tugasan.filter(function (x) { return x.asgId === a.asgId; })[0]; if (!lama) return gagal_('Tugasan tidak dijumpai.');
  padam_('Tugasan', 'asgId', a.asgId); log_(pg.emel, 'PADAM', 'Tugasan', a.asgId, lama, '');
  return ok_(null, 'Tugasan dipadam.');
}
function tarikh_() { return Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd'); }

// ---------- Penulisan: jawatankuasa ----------
function simpanJK_(pg, a) {
  var d = semuaData_(), j = a.jk || {}, baharu = !j.jkId;
  var o = { jkId: bersih_(j.jkId, 30), tahun: Number(j.tahun) || tahunAktif_(a), kod: lindungFormula_(bersih_(j.kod, 20).toUpperCase()), nama: lindungFormula_(bersih_(j.nama, 250)),
    kategori: lindungFormula_(bersih_(j.kategori, 80)), keterangan: lindungFormula_(bersih_(j.keterangan, 500)), status: j.status === 'TIDAK AKTIF' ? 'TIDAK AKTIF' : 'AKTIF', posisiWajib: lindungFormula_(bersih_(j.posisiWajib, 200)) };
  if (!o.nama) return gagal_('Nama jawatankuasa diperlukan.');
  if (d.jawatankuasa.some(function (x) { return x.jkId !== o.jkId && Number(x.tahun) === o.tahun && String(x.nama).toUpperCase() === o.nama.toUpperCase(); })) return gagal_('Jawatankuasa dengan nama ini sudah wujud pada tahun ' + o.tahun + '.');
  if (baharu) { o.jkId = janaId_('JK', d.jawatankuasa, 'jkId'); tambah_('Jawatankuasa', [o]); log_(pg.emel, 'TAMBAH', 'Jawatankuasa', o.jkId, '', o); }
  else { var lama = d.jawatankuasa.filter(function (x) { return x.jkId === o.jkId; })[0]; if (!lama) return gagal_('Tidak dijumpai.'); o.tahun = Number(lama.tahun); kemas_('Jawatankuasa', 'jkId', o.jkId, o); log_(pg.emel, 'SUNTING', 'Jawatankuasa', o.jkId, lama, o); }
  return ok_({ jkId: o.jkId }, baharu ? 'Jawatankuasa ditambah.' : 'Jawatankuasa dikemas kini.');
}
function padamJK_(pg, a) {
  var d = semuaData_(), jk = d.jawatankuasa.filter(function (x) { return x.jkId === a.jkId; })[0]; if (!jk) return gagal_('Tidak dijumpai.');
  var ts = d.tugasan.filter(function (x) { return x.jkId === a.jkId; });
  if (ts.length && !a.paksa) return gagal_('Jawatankuasa ini mempunyai ' + ts.length + ' tugasan. Sahkan untuk memadam bersama semua tugasan, atau nyahaktifkan sahaja.', 'ADA_TUGASAN');
  padamBarisJika_('Tugasan', 'jkId', a.jkId);
  padam_('Jawatankuasa', 'jkId', a.jkId);
  programPadamJK_(a.jkId);
  log_(pg.emel, 'PADAM', 'Jawatankuasa', a.jkId, { jk: jk, bilTugasan: ts.length }, '');
  return ok_(null, 'Jawatankuasa dipadam.');
}
function salinJK_(pg, a) {
  var d = semuaData_(), jk = d.jawatankuasa.filter(function (x) { return x.jkId === a.jkId; })[0]; if (!jk) return gagal_('Tidak dijumpai.');
  var nama = bersih_(a.namaBaru, 250) || (jk.nama + ' (SALINAN)'), tahun = Number(a.tahunKe) || Number(jk.tahun);
  if (d.jawatankuasa.some(function (x) { return Number(x.tahun) === tahun && String(x.nama).toUpperCase() === nama.toUpperCase(); })) return gagal_('Nama sudah wujud pada tahun ' + tahun + '.');
  var baru = JSON.parse(JSON.stringify(jk)); baru.jkId = janaId_('JK', d.jawatankuasa, 'jkId'); baru.nama = nama; baru.tahun = tahun;
  tambah_('Jawatankuasa', [baru]);
  var salinStruktur = a.denganAhli !== false, ts = [], mula = janaId_('A', d.tugasan, 'asgId'), no = Number(mula.substring(1));
  if (salinStruktur) d.tugasan.filter(function (x) { return x.jkId === jk.jkId && x.status === 'AKTIF' && Number(x.tahun) === Number(jk.tahun); }).forEach(function (x) {
    var y = JSON.parse(JSON.stringify(x)); y.asgId = 'A' + ('00000' + (no++)).slice(-5); y.jkId = baru.jkId; y.tahun = tahun; y.tarikhLantik = tarikh_(); ts.push(y); });
  tambah_('Tugasan', ts);
  log_(pg.emel, 'SALIN', 'Jawatankuasa', baru.jkId, jk.jkId, { bilTugasan: ts.length });
  return ok_({ jkId: baru.jkId }, 'Jawatankuasa disalin (' + ts.length + ' tugasan).');
}
function salinTahun_(pg, a) {
  var dari = Number(a.dari), ke = Number(a.ke); if (!dari || !ke || dari === ke) return gagal_('Pilih tahun sumber dan sasaran yang berbeza.');
  var d = semuaData_();
  if (d.jawatankuasa.some(function (j) { return Number(j.tahun) === ke; })) return gagal_('Data tahun ' + ke + ' sudah wujud. Salinan tidak akan menimpa data sedia ada.');
  var sumber = d.jawatankuasa.filter(function (j) { return Number(j.tahun) === dari; }); if (!sumber.length) return gagal_('Tiada data tahun ' + dari + '.');
  var peta = {}, no = Number(janaId_('JK', d.jawatankuasa, 'jkId').substring(2)), jkBaru = sumber.map(function (j) {
    var y = JSON.parse(JSON.stringify(j)); y.jkId = 'JK' + ('00000' + (no++)).slice(-5); peta[j.jkId] = y.jkId; y.tahun = ke; return y; });
  var na = Number(janaId_('A', d.tugasan, 'asgId').substring(1)), tsBaru = d.tugasan.filter(function (t) { return Number(t.tahun) === dari && t.status === 'AKTIF' && peta[t.jkId]; }).map(function (t) {
    var y = JSON.parse(JSON.stringify(t)); y.asgId = 'A' + ('00000' + (na++)).slice(-5); y.jkId = peta[t.jkId]; y.tahun = ke; y.tarikhEfektif = ke + '-01-01'; y.tarikhLantik = tarikh_(); return y; });
  tambah_('Jawatankuasa', jkBaru); tambah_('Tugasan', tsBaru);
  var meritSedia = {}; d.tetapanMerit.forEach(function (m) { if (Number(m.tahun) === ke) meritSedia[m.posisiId] = 1; });
  var mm = d.tetapanMerit.filter(function (m) { return Number(m.tahun) === dari && !meritSedia[m.posisiId]; }).map(function (m) { return { tahun: ke, posisiId: m.posisiId, merit: m.merit }; });
  tambah_('TetapanMerit', mm);
  log_(pg.emel, 'SALIN_TAHUN', 'Tahun', dari + '->' + ke, '', { jk: jkBaru.length, tugasan: tsBaru.length });
  return ok_({ jk: jkBaru.length, tugasan: tsBaru.length }, 'Disalin: ' + jkBaru.length + ' jawatankuasa, ' + tsBaru.length + ' tugasan ke tahun ' + ke + '.');
}

// ---------- Penulisan: staf ----------
var KATEGORI_STAF = ['GURU', 'SOKONGAN', 'EXOFFICIO', 'PEMEGANG'];
function bersihStaf_(s) {
  return { staffId: bersih_(s.staffId, 30), nama: lindungFormula_(bersih_(s.nama, 200).toUpperCase()), jawatan: lindungFormula_(bersih_(s.jawatan, 100)), emel: bersih_(s.emel, 120).toLowerCase(),
    telefon: lindungFormula_(bersih_(s.telefon, 40)), jabatan: lindungFormula_(bersih_(s.jabatan, 80)), kategori: KATEGORI_STAF.indexOf(s.kategori) >= 0 ? s.kategori : 'GURU',
    status: s.status === 'TIDAK AKTIF' ? 'TIDAK AKTIF' : 'AKTIF', pemegangId: bersih_(s.pemegangId, 30), catatan: lindungFormula_(bersih_(s.catatan, 300)) };
}
function simpanStaf_(pg, a) {
  var d = semuaData_(), s = bersihStaf_(a.staf || {}), baharu = !!a.baharu;
  if (!s.staffId) return gagal_('ID staf diperlukan.'); if (!s.nama) return gagal_('Nama diperlukan.');
  if (s.emel && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.emel)) return gagal_('Format emel tidak sah.');
  var wujud = d.staf.filter(function (x) { return x.staffId === s.staffId; })[0];
  if (baharu && wujud) return gagal_('ID staf ' + s.staffId + ' sudah wujud.');
  if (!baharu && !wujud) return gagal_('Staf tidak dijumpai.');
  var pend = d.staf.filter(function (x) { return x.staffId !== s.staffId && normNama_(x.nama) === normNama_(s.nama); })[0];
  if (pend && !a.sahkanPendua) return gagal_('Nama menyerupai staf sedia ada (' + pend.staffId + '). Semak sebelum menyimpan.', 'MUNGKIN_PENDUA');
  if (baharu) { tambah_('Staf', [s]); log_(pg.emel, 'TAMBAH', 'Staf', s.staffId, '', s); } else { kemas_('Staf', 'staffId', s.staffId, s); log_(pg.emel, 'SUNTING', 'Staf', s.staffId, wujud, s); }
  return ok_({ staffId: s.staffId }, baharu ? 'Staf ditambah.' : 'Staf dikemas kini.');
}
function padamStaf_(pg, a) {
  var d = semuaData_(), s = d.staf.filter(function (x) { return x.staffId === String(a.staffId); })[0]; if (!s) return gagal_('Tidak dijumpai.');
  var n = d.tugasan.filter(function (t) { return t.staffId === s.staffId; }).length;
  if (n) return gagal_('Staf ini mempunyai ' + n + ' tugasan (termasuk tahun lepas). Tukar status kepada TIDAK AKTIF atau buang tugasan dahulu.');
  padam_('Staf', 'staffId', s.staffId); log_(pg.emel, 'PADAM', 'Staf', s.staffId, s, '');
  return ok_(null, 'Staf dipadam.');
}

// ---------- Penulisan: jawatan & merit ----------
function simpanPosisi_(pg, a) {
  var d = semuaData_(), p = a.posisi || {}, baharu = !p.posisiId;
  var merit = Number(p.merit); if (isNaN(merit) || merit < 0 || merit > 1000) return gagal_('Nilai merit mesti nombor 0–1000.');
  var o = { posisiId: bersih_(p.posisiId, 30), nama: lindungFormula_(bersih_(p.nama, 100)), merit: merit, tahap: ['Tinggi', 'Sederhana', 'Rendah'].indexOf(p.tahap) >= 0 ? p.tahap : 'Sederhana',
    keterangan: lindungFormula_(bersih_(p.keterangan, 300)), urutan: Number(p.urutan) || 99, pelbagaPemegang: !!p.pelbagaPemegang,
    bolehBeberapaJK: p.bolehBeberapaJK === '' || p.bolehBeberapaJK === undefined ? '' : !!p.bolehBeberapaJK, hadPerStaf: p.hadPerStaf === '' || !p.hadPerStaf ? '' : Math.max(1, Number(p.hadPerStaf) || 1), aktif: p.aktif !== false };
  if (!o.nama) return gagal_('Nama jawatan diperlukan.');
  if (d.posisi.some(function (x) { return x.posisiId !== o.posisiId && String(x.nama).toUpperCase() === o.nama.toUpperCase(); })) return gagal_('Nama jawatan sudah wujud.');
  var tahun = tahunAktif_(a);
  if (baharu) {
    var no = d.posisi.reduce(function (m, x) { return Math.max(m, Number(String(x.posisiId).substring(1)) || 0); }, 0) + 1; o.posisiId = 'P' + ('00' + no).slice(-2);
    tambah_('Posisi', [o]); senaraiTahun_(d).forEach(function (th) { tambah_('TetapanMerit', [{ tahun: th, posisiId: o.posisiId, merit: o.merit }]); });
    log_(pg.emel, 'TAMBAH', 'Posisi', o.posisiId, '', o);
  } else {
    var lama = d.posisi.filter(function (x) { return x.posisiId === o.posisiId; })[0]; if (!lama) return gagal_('Tidak dijumpai.');
    kemas_('Posisi', 'posisiId', o.posisiId, o); tetapMerit_(tahun, o.posisiId, o.merit, d.tetapanMerit);
    log_(pg.emel, 'SUNTING', 'Posisi', o.posisiId, lama, o);
  }
  return ok_({ posisiId: o.posisiId }, 'Jawatan disimpan. Jumlah merit dikira semula secara automatik.');
}
function tetapMerit_(tahun, posisiId, merit, sedia) {
  var sh = db_().getSheetByName('TetapanMerit'), n = sh.getLastRow(), v = n > 1 ? sh.getRange(2, 1, n - 1, 2).getValues() : [];
  for (var i = 0; i < v.length; i++) if (Number(v[i][0]) === Number(tahun) && String(v[i][1]) === String(posisiId)) { sh.getRange(i + 2, 3).setValue(merit); batalCache_('TetapanMerit'); return; }
  tambah_('TetapanMerit', [{ tahun: tahun, posisiId: posisiId, merit: merit }]);
}
function simpanMerit_(pg, a) {
  var merit = Number(a.merit); if (isNaN(merit) || merit < 0 || merit > 1000) return gagal_('Nilai merit mesti nombor 0–1000.');
  var d = semuaData_(); if (!d.posisi.some(function (p) { return p.posisiId === a.posisiId; })) return gagal_('Jawatan tidak dijumpai.');
  tetapMerit_(tahunAktif_(a), a.posisiId, merit, d.tetapanMerit); log_(pg.emel, 'UBAH_MERIT', 'Posisi', a.posisiId, '', { tahun: tahunAktif_(a), merit: merit });
  return ok_(null, 'Merit dikemas kini untuk tahun ' + tahunAktif_(a) + '.');
}
function padamPosisi_(pg, a) {
  var d = semuaData_(); if (d.tugasan.some(function (t) { return t.posisiId === a.posisiId; })) return gagal_('Jawatan ini sedang digunakan dalam tugasan. Nyahaktifkan sahaja.');
  var lama = d.posisi.filter(function (p) { return p.posisiId === a.posisiId; })[0]; if (!lama) return gagal_('Tidak dijumpai.');
  padam_('Posisi', 'posisiId', a.posisiId);
  padamBarisJika_('TetapanMerit', 'posisiId', a.posisiId);
  log_(pg.emel, 'PADAM', 'Posisi', a.posisiId, lama, ''); return ok_(null, 'Jawatan dipadam.');
}

// ---------- Import (peringkat staging, tiada penimpaan) ----------
function semakImport_(pg, a) {
  var d = semuaData_(), baris = (a.baris || []).slice(0, 500).map(function (b) { return bersihStaf_(b); });
  var hasil = semakImportStaf(baris, d.staf);
  return ok_({ hasil: hasil, sah: hasil.filter(function (h) { return h.sah; }).length, tidakSah: hasil.filter(function (h) { return !h.sah; }).length });
}
function lulusImport_(pg, a) {
  var d = semuaData_(), baris = (a.baris || []).slice(0, 500).map(function (b) { return bersihStaf_(b); });
  var hasil = semakImportStaf(baris, d.staf).filter(function (h) { return h.sah; }).map(function (h) { return h.data; });
  tambah_('Staf', hasil); log_(pg.emel, 'IMPORT', 'Staf', '-', '', { bil: hasil.length });
  return ok_({ bil: hasil.length }, hasil.length + ' staf diimport. Rekod sedia ada tidak diubah.');
}

// Import jawatankuasa & pelantikan (semak dahulu, kemudian tambah; tiada penimpaan).
var IMPORT_JK_MAKS_ = 3000;
function bacaBarisPelantikan_(a) {
  var baris = a.baris || [];
  if (baris.length > IMPORT_JK_MAKS_) tolak_('Fail terlalu besar: maksimum ' + IMPORT_JK_MAKS_ + ' baris sekali import. Bahagikan fail kepada beberapa bahagian.');
  return baris.map(function (b) {
    return { kod: lindungFormula_(bersih_(b.kod, 20).toUpperCase()), nama: lindungFormula_(bersih_(b.nama, 250)), kategori: lindungFormula_(bersih_(b.kategori, 80)),
      staffId: bersih_(b.staffId, 30), namaStaf: bersih_(b.namaStaf, 200), jawatan: bersih_(b.jawatan, 100), kualifikasi: lindungFormula_(bersih_(b.kualifikasi, 150).toUpperCase()) };
  });
}
function semakImportJK_(pg, a) {
  var d = semuaData_(), r = semakImportPelantikan(bacaBarisPelantikan_(a), d, tahunAktif_(a));
  return ok_({ hasil: r.hasil, sah: r.hasil.filter(function (h) { return h.sah; }).length, tidakSah: r.hasil.filter(function (h) { return !h.sah; }).length, bilJKBaru: r.jkBaru.length, bilTugasanBaru: r.tugasanBaru.length });
}
function lulusImportJK_(pg, a) {
  var d = semuaData_(), tahun = tahunAktif_(a), r = semakImportPelantikan(bacaBarisPelantikan_(a), d, tahun);
  var peta = {}, noJ = Number(janaId_('JK', d.jawatankuasa, 'jkId').substring(2));
  var jk = r.jkBaru.map(function (j) { var id = 'JK' + ('00000' + (noJ++)).slice(-5); peta[j.jkId] = id; return { jkId: id, tahun: tahun, kod: j.kod, nama: j.nama, kategori: j.kategori, keterangan: '', status: 'AKTIF', posisiWajib: '' }; });
  var noA = Number(janaId_('A', d.tugasan, 'asgId').substring(1)), kini = tarikh_();
  var ts = r.tugasanBaru.map(function (t) { return { asgId: 'A' + ('00000' + (noA++)).slice(-5), tahun: tahun, jkId: peta[t.jkId] || t.jkId, staffId: t.staffId, posisiId: t.posisiId, kualifikasi: t.kualifikasi, status: 'AKTIF', tarikhEfektif: tahun + '-01-01', tarikhLantik: kini, catatan: '' }; });
  tambah_('Jawatankuasa', jk); tambah_('Tugasan', ts);
  log_(pg.emel, 'IMPORT', 'Jawatankuasa', '-', '', { tahun: tahun, jk: jk.length, tugasan: ts.length });
  return ok_({ jk: jk.length, tugasan: ts.length }, jk.length + ' jawatankuasa dan ' + ts.length + ' pelantikan diimport ke tahun ' + tahun + '.');
}

// ---------- Pengguna, tetapan, audit ----------
function senaraiPengguna_(pg, a) { return ok_(baca_('Pengguna').map(function (p) { return { emel: p.emel, nama: p.nama, peranan: p.peranan, aktif: benar_(p.aktif), adaKataLaluan: !!p.hash }; })); }
function simpanPengguna_(pg, a) {
  var emel = bersih_(a.emel, 120).toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emel)) return gagal_('Emel tidak sah.');
  if (!PERANAN[a.peranan]) return gagal_('Peranan tidak sah.');
  var sedia = baca_('Pengguna').filter(function (p) { return String(p.emel).toLowerCase() === emel; })[0];
  if (sedia && emel === pg.emel.toLowerCase() && (a.peranan !== 'PENTADBIR' || a.aktif === false)) return gagal_('Anda tidak boleh menurunkan atau menyahaktifkan akaun sendiri.');
  var o = { emel: emel, nama: lindungFormula_(bersih_(a.nama, 100)), peranan: a.peranan, aktif: a.aktif !== false };
  if (a.kataLaluan) { if (String(a.kataLaluan).length < 8) return gagal_('Kata laluan sekurang-kurangnya 8 aksara.'); o.garam = Utilities.getUuid(); o.hash = hash_(o.garam, a.kataLaluan); }
  if (sedia) kemas_('Pengguna', 'emel', sedia.emel, o); else { if (!o.hash) return gagal_('Kata laluan awal diperlukan untuk pengguna baharu.'); tambah_('Pengguna', [o]); }
  log_(pg.emel, sedia ? 'SUNTING' : 'TAMBAH', 'Pengguna', emel, sedia ? { peranan: sedia.peranan } : '', { peranan: o.peranan, aktif: o.aktif });
  return ok_(null, 'Pengguna disimpan.');
}
function simpanTetapan_(pg, a) {
  var kebenaran = Object.keys(TETAPAN_ASAL), diubah = {};
  Object.keys(a.tetapan || {}).forEach(function (k) {
    if (kebenaran.indexOf(k) < 0) return;
    if (k === 'logo') {
      var lg = String(a.tetapan[k] || '');
      if (lg && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(lg)) tolak_('Format logo tidak sah. Gunakan PNG atau JPG.');
      if (lg.length > LOGO_MAKS_) tolak_('Logo terlalu besar. Gunakan gambar yang lebih kecil.');
      diubah.logo = lg; return;
    }
    var v = bersih_(a.tetapan[k], 200);
    if (k === 'namaSekolah' && !v) tolak_('Nama sekolah diperlukan.');
    if (['ambangTinggi', 'ambangRendah'].indexOf(k) >= 0 && (isNaN(Number(v)) || v === '')) tolak_('Nilai ' + k + ' mesti nombor.');
    if (k === 'tahunAktif' && v !== '' && (isNaN(Number(v)) || Number(v) < 2000 || Number(v) > 2100)) tolak_('Tahun lalai mesti nombor 2000–2100, atau kosong untuk tahun terkini.');
    if (/^sasaran/.test(k) && v !== '' && isNaN(Number(v))) tolak_('Sasaran mesti nombor atau kosong.');
    diubah[k] = lindungFormula_(v);
  });
  var sh = db_().getSheetByName('Tetapan');
  Object.keys(diubah).forEach(function (k) {
    var b = cariBaris_(sh, 'Tetapan', 'kunci', k); if (b < 0) tambah_('Tetapan', [{ kunci: k, nilai: diubah[k] }]); else sh.getRange(b, 2).setValue(diubah[k]);
  });
  batalCache_('Tetapan');
  var catat = JSON.parse(JSON.stringify(diubah)); if (catat.logo !== undefined) catat.logo = catat.logo ? '(logo dikemas kini)' : '(logo dibuang)';
  log_(pg.emel, 'UBAH_TETAPAN', 'Tetapan', '-', '', catat); return ok_(null, 'Tetapan disimpan.');
}
function bacaAudit_(pg, a) {
  var sh = db_().getSheetByName('LogAudit'), n = sh.getLastRow(); if (n < 2) return ok_([]);
  var dari = Math.max(2, n - 199), v = sh.getRange(dari, 1, n - dari + 1, 7).getValues().reverse();
  return ok_(v.map(function (r) { return { masa: Utilities.formatDate(new Date(r[0]), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd HH:mm'), pengguna: r[1], tindakan: r[2], entiti: r[3], idEntiti: r[4], butir: String(r[6] || r[5]).substring(0, 160) }; }));
}

// ---------- Takwim sekolah ----------
// Excel takwim dibaca di pelayar (Paparan5.html); pelayan hanya mengesahkan dan menyimpan hasilnya.
var TAKWIM_SEL_ = 44000, TAKWIM_PECAHAN_ = ['hari1', 'hari2', 'hari3', 'hari4'];
// Awalan '~' supaya Sheets tidak menganggap sel bermula dengan = + - @ sebagai formula.
function takwimSel_(s) { return '~' + s; }
function takwimJson_(s, asal) { try { var t = String(s || '').replace(/^~/, ''); return t ? JSON.parse(t) : asal; } catch (e) { return asal; } }
function takwimTeks_(s, maks) { return String(s === undefined || s === null ? '' : s).replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().substring(0, maks); }
function takwimUrai_(r) {
  var hari = takwimJson_(TAKWIM_PECAHAN_.map(function (k) { return String(r[k] || '').replace(/^~/, ''); }).join(''), {});
  return { tahun: Number(r.tahun), title: String(r.tajuk || ''), months: takwimJson_(r.bulan, []), cats: takwimJson_(r.kategori, []),
    notes: takwimJson_(r.nota, []), days: hari, dikemaskini: String(r.dikemaskini || ''), oleh: String(r.oleh || ''), versi: takwimVersi_(r) };
}
// Cap versi kandungan tersimpan: simpanan yang berdasarkan salinan lama ditolak supaya edit Editor lain tidak hilang.
function takwimVersi_(r) {
  return hash_('takwim', ['tajuk', 'bulan', 'kategori', 'nota'].concat(TAKWIM_PECAHAN_).map(function (k) { return String(r[k] === undefined || r[k] === null ? '' : r[k]); }).join('|')).substring(0, 16);
}
function takwimBersih_(t) {
  if (!t || typeof t !== 'object') tolak_('Data takwim tidak sah.');
  var bulan = Array.isArray(t.months) ? t.months : [];
  if (!bulan.length || bulan.length > 24) tolak_('Takwim mesti mempunyai 1 hingga 24 bulan.');
  bulan = bulan.map(function (b) {
    var y = Number(b && b.y), m = Number(b && b.m);
    if (!(y >= 2000 && y <= 2100) || !(m >= 0 && m <= 11) || Math.floor(m) !== m) tolak_('Senarai bulan tidak sah.');
    return { y: y, m: m, label: takwimTeks_(b.label, 20) };
  });
  var kat = (Array.isArray(t.cats) ? t.cats : []).slice(0, 30).map(function (c) {
    var id = String(c && c.id || ''), warna = String(c && c.color || '');
    if (!/^[A-Za-z0-9]{1,16}$/.test(id) || !/^#[0-9A-Fa-f]{6}$/.test(warna)) tolak_('Kategori takwim tidak sah.');
    return { id: id, name: takwimTeks_(c.name, 60).replace(/\n/g, ' ') || id, color: warna, legend: !!c.legend };
  });
  var idKat = {}; kat.forEach(function (c) { idKat[c.id] = 1; });
  var hari = {}, kunci = Object.keys(t.days || {});
  if (kunci.length > 800) tolak_('Terlalu banyak hari dalam takwim.');
  kunci.forEach(function (k) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) tolak_('Tarikh tidak sah: ' + takwimTeks_(k, 20));
    var r = t.days[k] || {}, o = {}, teks = takwimTeks_(r.t, 400);
    if (teks) o.t = teks;
    if (r.c && idKat[r.c]) o.c = String(r.c);
    // Dua program bertindih: warna kedua (sel dibelah menyerong) + arah dalam darjah (lalai 45 = kiri atas -> kanan bawah).
    if (o.c && r.c2 && r.c2 !== r.c && idKat[r.c2]) { o.c2 = String(r.c2); var gd = Number(r.gd); if (gd >= 0 && gd < 360 && Math.floor(gd) === gd && gd !== 45) o.gd = gd; }
    if (r.mk === 'α' || r.mk === 'β') o.mk = r.mk;
    if (r.s) o.s = 1;
    if (o.t || o.c || o.mk || o.s) hari[k] = o;
  });
  var nota = (Array.isArray(t.notes) ? t.notes : []).slice(0, 20).map(function (n) { return takwimTeks_(n, 200).replace(/\n/g, ' '); }).filter(Boolean);
  return { tahun: bulan[0].y, title: takwimTeks_(t.title, 200).replace(/\n/g, ' ') || ('TAKWIM ' + bulan[0].y), months: bulan, cats: kat, notes: nota, days: hari };
}
function takwimDapat_(pg, a) {
  var semua = baca_('Takwim'), tahun = Number(a.tahun);
  var senarai = semua.map(function (r) { return { tahun: Number(r.tahun), tajuk: String(r.tajuk || '') }; }).sort(function (x, y) { return x.tahun - y.tahun; });
  var r = semua.filter(function (x) { return Number(x.tahun) === tahun; })[0];
  var lampiran = baca_('TakwimLampiran').filter(function (x) { return Number(x.tahun) === tahun; }).map(function (x) { return String(x.kunci); })
    .filter(function (k) { return TAKWIM_LAMPIRAN_.indexOf(k) >= 0; }).sort(function (x, y) { return TAKWIM_LAMPIRAN_.indexOf(x) - TAKWIM_LAMPIRAN_.indexOf(y); });
  return ok_({ senarai: senarai, takwim: r ? takwimUrai_(r) : null, lampiran: lampiran });
}
function takwimSimpan_(pg, a) {
  var t = takwimBersih_(a.takwim), json = JSON.stringify(t.days);
  // Tahun simpanan mengikut tahun dipilih pengguna (seperti Jawatankuasa); mesti hampir dengan tarikh dalam takwim.
  if (a.tahun !== undefined && a.tahun !== null && a.tahun !== '') {
    var dipilih = Number(a.tahun);
    if (Math.floor(dipilih) !== dipilih || dipilih < 2000 || dipilih > 2100) tolak_('Tahun tidak sah.');
    if (Math.abs(dipilih - t.tahun) > 1) tolak_('Takwim ini bermula tahun ' + t.tahun + '; tidak boleh disimpan sebagai tahun ' + dipilih + '.');
    t.tahun = dipilih;
  }
  if (json.length > TAKWIM_SEL_ * TAKWIM_PECAHAN_.length) tolak_('Takwim terlalu besar untuk disimpan. Kurangkan teks acara.');
  var baris = { tahun: t.tahun, tajuk: lindungFormula_(t.title), bulan: takwimSel_(JSON.stringify(t.months)), kategori: takwimSel_(JSON.stringify(t.cats)),
    nota: takwimSel_(JSON.stringify(t.notes)), dikemaskini: Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd HH:mm'), oleh: pg.emel };
  TAKWIM_PECAHAN_.forEach(function (k, i) { var p = json.substring(i * TAKWIM_SEL_, (i + 1) * TAKWIM_SEL_); baris[k] = p ? takwimSel_(p) : ''; });
  if (!db_().getSheetByName('Takwim')) ciptaHelaian_(); // pemasangan lama yang belum ada helaian Takwim
  var lama = baca_('Takwim').filter(function (r) { return Number(r.tahun) === t.tahun; })[0], ada = !!lama;
  // versi: '' = takwim baharu (import); rentetan = sunting takwim sedia ada. Tiada versi (klien lama) = tanpa semakan.
  if (typeof a.versi === 'string') {
    if (a.versi && !ada) tolak_('Takwim ' + t.tahun + ' telah dipadam oleh pengguna lain. Sila muat semula halaman.');
    if (a.versi && ada && takwimVersi_(lama) !== a.versi)
      tolak_('Takwim ' + t.tahun + ' telah dikemas kini oleh ' + (lama.oleh || 'pengguna lain') + ' selepas anda membukanya. Perubahan anda belum disimpan — sila muat semula halaman dan ulang.');
  }
  if (ada) kemas_('Takwim', 'tahun', t.tahun, baris); else tambah_('Takwim', [baris]);
  var acara = Object.keys(t.days).filter(function (k) { return t.days[k].t; }).length;
  log_(pg.emel, ada ? 'UBAH_TAKWIM' : 'TAMBAH_TAKWIM', 'Takwim', String(t.tahun), '', { tajuk: t.title, bulan: t.months.length, acara: acara });
  return ok_({ tahun: t.tahun }, 'Takwim ' + t.tahun + ' disimpan (' + acara + ' acara).');
}
function takwimPadam_(pg, a) {
  var tahun = Number(a.tahun); if (!tahun) tolak_('Tahun tidak sah.');
  var ada = baca_('Takwim').some(function (r) { return Number(r.tahun) === tahun; });
  if (ada) padam_('Takwim', 'tahun', tahun);
  var lamp = baca_('TakwimLampiran').filter(function (r) { return Number(r.tahun) === tahun; });
  if (!ada && !lamp.length) tolak_('Takwim ' + tahun + ' tidak dijumpai.');
  lamp.forEach(function (r) { padam_('TakwimLampiran', 'id', r.id); });
  log_(pg.emel, 'PADAM_TAKWIM', 'Takwim', String(tahun), '', ''); return ok_(null, 'Takwim ' + tahun + ' dipadam.');
}

// ---------- Lampiran takwim ----------
// Setiap modul: { tajuk, ket, bahagian: [ { tajuk, lajur: [teks], baris: [[teks]], tebal: [indeks baris], nota: [teks] } ] }. Dibaca daripada Excel di pelayar.
var TAKWIM_LAMPIRAN_ = ['zon', 'tuanrumah', 'negeri', 'akademik', 'hari'];
function takwimLampiranBersih_(m) {
  if (!m || typeof m !== 'object') tolak_('Data lampiran tidak sah.');
  var senarai = function (a, maks) { return Array.isArray(a) ? a.slice(0, maks) : []; };
  var teks = function (x, maks) { return takwimTeks_(x, maks); };
  var bahagian = senarai(m.bahagian, 12).map(function (b) {
    b = b || {};
    var lajur = senarai(b.lajur, 30).map(function (x) { return teks(x, 80); });
    var baris = senarai(b.baris, 300).map(function (r) { return senarai(r, 30).map(function (x) { return teks(x, 600); }); });
    var tebal = senarai(b.tebal, 300).map(Number).filter(function (n) { return Math.floor(n) === n && n >= 0 && n < baris.length; });
    return { tajuk: teks(b.tajuk, 200), lajur: lajur, baris: baris, tebal: tebal, nota: senarai(b.nota, 20).map(function (x) { return teks(x, 600); }).filter(Boolean) };
  }).filter(function (b) { return b.baris.length; });
  if (!bahagian.length) tolak_('Lampiran kosong.');
  return { tajuk: teks(m.tajuk, 200), ket: teks(m.ket, 400), bahagian: bahagian };
}
function takwimLampiranDapat_(pg, a) {
  var tahun = Number(a.tahun), kunci = String(a.kunci || '');
  if (TAKWIM_LAMPIRAN_.indexOf(kunci) < 0) tolak_('Lampiran tidak dikenali.');
  var r = baca_('TakwimLampiran').filter(function (x) { return String(x.id) === tahun + '|' + kunci; })[0];
  if (!r) return ok_({ data: null });
  var data = takwimJson_(['data1', 'data2', 'data3', 'data4'].map(function (k) { return String(r[k] || '').replace(/^~/, ''); }).join(''), null);
  return ok_({ data: data, dikemaskini: String(r.dikemaskini || ''), oleh: String(r.oleh || '') });
}
function takwimLampiranSimpan_(pg, a) {
  var tahun = Number(a.tahun);
  if (Math.floor(tahun) !== tahun || tahun < 2000 || tahun > 2100) tolak_('Tahun tidak sah.');
  var masuk = a.lampiran; if (!masuk || typeof masuk !== 'object') tolak_('Tiada lampiran untuk disimpan.');
  var kunci = Object.keys(masuk); if (!kunci.length) tolak_('Tiada lampiran untuk disimpan.');
  kunci.forEach(function (k) { if (TAKWIM_LAMPIRAN_.indexOf(k) < 0) tolak_('Lampiran tidak dikenali: ' + takwimTeks_(k, 30)); });
  var bersih = {}, bahagianData = ['data1', 'data2', 'data3', 'data4'];
  kunci.forEach(function (k) {
    bersih[k] = JSON.stringify(takwimLampiranBersih_(masuk[k]));
    if (bersih[k].length > TAKWIM_SEL_ * bahagianData.length) tolak_('Lampiran ' + k + ' terlalu besar untuk disimpan.');
  });
  if (!db_().getSheetByName('TakwimLampiran')) ciptaHelaian_(); // pemasangan lama yang belum ada helaian ini
  var tarikh = Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd HH:mm'), ada = baca_('TakwimLampiran');
  kunci.forEach(function (k) {
    var id = tahun + '|' + k, json = bersih[k], baris = { id: id, tahun: tahun, kunci: k, dikemaskini: tarikh, oleh: pg.emel };
    bahagianData.forEach(function (c, i) { var p = json.substring(i * TAKWIM_SEL_, (i + 1) * TAKWIM_SEL_); baris[c] = p ? takwimSel_(p) : ''; });
    if (ada.some(function (r) { return String(r.id) === id; })) kemas_('TakwimLampiran', 'id', id, baris); else tambah_('TakwimLampiran', [baris]);
  });
  log_(pg.emel, 'UBAH_LAMPIRAN_TAKWIM', 'TakwimLampiran', String(tahun), '', { lampiran: kunci });
  return ok_({ tahun: tahun, lampiran: kunci }, 'Lampiran takwim ' + tahun + ' disimpan (' + kunci.length + ' bahagian).');
}

// ---------- Tarikh program jawatankuasa ----------
// Setiap jawatankuasa boleh ada beberapa tarikh (satu hari atau julat). Tarikh dipilih daripada takwim sekolah atau dimasukkan manual.
// Data takwim tidak disentuh; hanya helaian JKProgram (dicipta automatik pada simpanan pertama).
var PROGRAM_MAKS_JK_ = 60, PROGRAM_MAKS_SEKALI_ = 200, PROGRAM_MAKS_HARI_ = 60;
function tarikhSah_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return false;
  var y = Number(m[1]), b = Number(m[2]), d = Number(m[3]), t = new Date(y, b - 1, d);
  return y >= 2000 && y <= 2100 && t.getFullYear() === y && t.getMonth() === b - 1 && t.getDate() === d;
}
function bilHariAntara_(a, b) {
  var x = a.split('-'), y = b.split('-');
  return Math.round((new Date(Number(y[0]), Number(y[1]) - 1, Number(y[2])) - new Date(Number(x[0]), Number(x[1]) - 1, Number(x[2]))) / 86400000) + 1;
}
function programBersih_(p) {
  p = p || {};
  var mula = String(p.mula || '').trim(), akhir = String(p.akhir || '').trim() || mula;
  if (!tarikhSah_(mula) || !tarikhSah_(akhir)) tolak_('Tarikh tidak sah. Gunakan format tahun-bulan-hari.');
  var hari = bilHariAntara_(mula, akhir);
  if (hari < 1) tolak_('Tarikh akhir tidak boleh sebelum tarikh mula.');
  if (hari > PROGRAM_MAKS_HARI_) tolak_('Julat tarikh terlalu panjang (maksimum ' + PROGRAM_MAKS_HARI_ + ' hari). Pecahkan kepada beberapa tarikh.');
  return { mula: mula, akhir: akhir, tajuk: lindungFormula_(bersih_(p.tajuk, 300)), catatan: lindungFormula_(bersih_(p.catatan, 300)), sumber: p.sumber === 'TAKWIM' ? 'TAKWIM' : 'MANUAL' };
}
function programJanaId_(senarai) {
  var maks = 0; senarai.forEach(function (o) { var m = String(o.progId).match(/^PG(\d+)$/); if (m) maks = Math.max(maks, Number(m[1])); });
  return maks + 1;
}
function programHelaian_() { if (!db_().getSheetByName('JKProgram')) ciptaHelaian_(); }
function programPadamJK_(jkId) { padamBarisJika_('JKProgram', 'jkId', jkId); }
function programJKDapat_(pg, a) {
  var tahun = tahunAktif_(a), jk = {};
  baca_('Jawatankuasa').forEach(function (j) { if (Number(j.tahun) === tahun) jk[j.jkId] = j; });
  var senarai = baca_('JKProgram').filter(function (p) { return jk[p.jkId]; }).map(function (p) {
    var j = jk[p.jkId];
    return { progId: p.progId, jkId: p.jkId, kod: j.kod, nama: j.nama, kategori: j.kategori, status: j.status, mula: p.mula, akhir: p.akhir || p.mula, tajuk: p.tajuk, catatan: p.catatan, sumber: p.sumber };
  }).sort(function (x, y) { return String(x.mula).localeCompare(y.mula) || String(x.kod).localeCompare(String(y.kod), 'ms', { numeric: true }); });
  return ok_({ tahun: tahun, program: senarai });
}
// Tambah: { jkIds:[..] atau jkId, senarai:[{mula,akhir,tajuk,catatan,sumber}] } -> setiap JK menerima setiap tarikh (yang sama dilangkau).
// Sunting: { progId, program:{...} }.
function programJKSimpan_(pg, a) {
  var d = semuaData_(), semua = baca_('JKProgram'), tarikh = Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd HH:mm');
  if (a.progId) {
    var lama = semua.filter(function (p) { return p.progId === String(a.progId); })[0]; if (!lama) return gagal_('Tarikh program tidak dijumpai.');
    var b = programBersih_(a.program);
    if (semua.some(function (p) { return p.progId !== lama.progId && p.jkId === lama.jkId && p.mula === b.mula && p.akhir === b.akhir && String(p.tajuk) === b.tajuk; })) return gagal_('Tarikh yang sama sudah ada bagi jawatankuasa ini.');
    var baru = { mula: b.mula, akhir: b.akhir, tajuk: b.tajuk, catatan: b.catatan, sumber: b.sumber, dikemaskini: tarikh, oleh: pg.emel };
    kemas_('JKProgram', 'progId', lama.progId, baru); log_(pg.emel, 'UBAH_PROGRAM_JK', 'JKProgram', lama.progId, lama, baru);
    return ok_({ progId: lama.progId }, 'Tarikh program dikemas kini.');
  }
  var ids = (Array.isArray(a.jkIds) && a.jkIds.length ? a.jkIds : [a.jkId]).map(function (x) { return String(x || ''); }).filter(Boolean);
  var unik = {}; ids = ids.filter(function (x) { if (unik[x]) return false; unik[x] = 1; return true; });
  var item = (Array.isArray(a.senarai) ? a.senarai : []).map(programBersih_);
  if (!ids.length || !item.length) return gagal_('Pilih jawatankuasa dan sekurang-kurangnya satu tarikh.');
  if (ids.length * item.length > PROGRAM_MAKS_SEKALI_) return gagal_('Terlalu banyak sekali gus (maksimum ' + PROGRAM_MAKS_SEKALI_ + ').');
  var jkMap = {}; d.jawatankuasa.forEach(function (j) { jkMap[j.jkId] = j; });
  ids.forEach(function (id) { if (!jkMap[id]) tolak_('Jawatankuasa tidak dijumpai.'); });
  var baris = [], langkau = 0, no = programJanaId_(semua);
  ids.forEach(function (id) {
    var sedia = semua.filter(function (p) { return p.jkId === id; }), kira = sedia.length;
    item.forEach(function (b) {
      if (sedia.some(function (p) { return p.mula === b.mula && p.akhir === b.akhir && String(p.tajuk) === b.tajuk; })) { langkau++; return; }
      if (++kira > PROGRAM_MAKS_JK_) tolak_('Satu jawatankuasa boleh mempunyai maksimum ' + PROGRAM_MAKS_JK_ + ' tarikh.');
      baris.push({ progId: 'PG' + ('00000' + (no++)).slice(-5), tahun: Number(jkMap[id].tahun), jkId: id, mula: b.mula, akhir: b.akhir, tajuk: b.tajuk, catatan: b.catatan, sumber: b.sumber, dikemaskini: tarikh, oleh: pg.emel });
      sedia = sedia.concat([{ mula: b.mula, akhir: b.akhir, tajuk: b.tajuk }]);
    });
  });
  if (!baris.length) return gagal_('Tarikh yang dipilih sudah ada.');
  programHelaian_(); tambah_('JKProgram', baris);
  log_(pg.emel, 'TAMBAH_PROGRAM_JK', 'JKProgram', baris.map(function (x) { return x.progId; }).join(','), '', { bil: baris.length, jk: ids.length });
  return ok_({ bil: baris.length, langkau: langkau }, baris.length + ' tarikh ditambah' + (langkau ? ' (' + langkau + ' sedia ada dilangkau).' : '.'));
}
function programJKPadam_(pg, a) {
  var lama = baca_('JKProgram').filter(function (p) { return p.progId === String(a.progId); })[0]; if (!lama) return gagal_('Tarikh program tidak dijumpai.');
  padam_('JKProgram', 'progId', lama.progId); log_(pg.emel, 'PADAM_PROGRAM_JK', 'JKProgram', lama.progId, lama, '');
  return ok_(null, 'Tarikh program dipadam.');
}

var LALUAN_ = {
  logout: { min: 'PELIHAT', fn: logout_ },
  programJKDapat: { min: 'PELIHAT', fn: programJKDapat_ }, programJKSimpan: { min: 'PENGURUS', fn: programJKSimpan_, tulis: true }, programJKPadam: { min: 'PENGURUS', fn: programJKPadam_, tulis: true },
  takwimDapat: { min: 'PELIHAT', fn: takwimDapat_ }, takwimSimpan: { min: 'PENGURUS', fn: takwimSimpan_, tulis: true },
  takwimPadam: { min: 'PENTADBIR', fn: takwimPadam_, tulis: true },
  takwimLampiranDapat: { min: 'PELIHAT', fn: takwimLampiranDapat_ }, takwimLampiranSimpan: { min: 'PENGURUS', fn: takwimLampiranSimpan_, tulis: true }, tukarKata: { min: 'PELIHAT', fn: tukarKata_ },
  muatAsas: { min: 'PELIHAT', fn: muatAsas_ }, dashboard: { min: 'PENGURUS', fn: dashboard_ }, senaraiJK: { min: 'PELIHAT', fn: senaraiJK_ },
  butiranJK: { min: 'PELIHAT', fn: butiranJK_ }, senaraiStaf: { min: 'PELIHAT', fn: senaraiStaf_ }, profilStaf: { min: 'PELIHAT', fn: profilStaf_ },
  senaraiPosisi: { min: 'PENGURUS', fn: senaraiPosisi_ }, eksportTugasan: { min: 'PENGURUS', fn: eksportTugasan_ }, laporanInduk: { min: 'PELIHAT', fn: laporanInduk_ }, banding: { min: 'PENGURUS', fn: banding_ },
  cadangan: { min: 'PENGURUS', fn: cadangan_ }, pratonton: { min: 'PENGURUS', fn: pratonton_ },
  simpanTugasan: { min: 'PENGURUS', fn: simpanTugasan_, tulis: true }, gantiStaf: { min: 'PENGURUS', fn: gantiStaf_, tulis: true },
  padamTugasan: { min: 'PENGURUS', fn: padamTugasan_, tulis: true }, simpanJK: { min: 'PENGURUS', fn: simpanJK_, tulis: true },
  salinJK: { min: 'PENGURUS', fn: salinJK_, tulis: true },
  padamJK: { min: 'PENTADBIR', fn: padamJK_, tulis: true }, salinTahun: { min: 'PENTADBIR', fn: salinTahun_, tulis: true },
  simpanStaf: { min: 'PENTADBIR', fn: simpanStaf_, tulis: true }, padamStaf: { min: 'PENTADBIR', fn: padamStaf_, tulis: true },
  simpanPosisi: { min: 'PENTADBIR', fn: simpanPosisi_, tulis: true }, simpanMerit: { min: 'PENTADBIR', fn: simpanMerit_, tulis: true },
  padamPosisi: { min: 'PENTADBIR', fn: padamPosisi_, tulis: true },
  semakImport: { min: 'PENTADBIR', fn: semakImport_ }, lulusImport: { min: 'PENTADBIR', fn: lulusImport_, tulis: true },
  semakImportJK: { min: 'PENTADBIR', fn: semakImportJK_ }, lulusImportJK: { min: 'PENTADBIR', fn: lulusImportJK_, tulis: true },
  senaraiPengguna: { min: 'PENTADBIR', fn: senaraiPengguna_ }, simpanPengguna: { min: 'PENTADBIR', fn: simpanPengguna_, tulis: true },
  simpanTetapan: { min: 'PENTADBIR', fn: simpanTetapan_, tulis: true }, bacaAudit: { min: 'PENTADBIR', fn: bacaAudit_ }
};
