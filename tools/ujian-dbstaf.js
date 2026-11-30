// Ujian log masuk Viewer melalui senarai staf luaran (DBSTAF): emel + No. Gaji. Guna: node tools/ujian-dbstaf.js
const assert = require('assert');
const { buatPersekitaran, EMEL_PEMILIK } = require('./tiruan-gas');
let lulus = 0, gagal = 0;
const ujian = (nama, fn) => { try { fn(); lulus++; console.log('  LULUS  ' + nama); } catch (e) { gagal++; process.exitCode = 1; console.log('  GAGAL  ' + nama + '\n         ' + e.message); } };

const ID = 'ID_DBSTAF_UJIAN_0123456789';
const P = buatPersekitaran({ muatBenih: true });
P.rpc('setupAwal', [], EMEL_PEMILIK);
P.rpc('tetapKataLaluan', [EMEL_PEMILIK, 'Ujian12345'], EMEL_PEMILIK);
P.kotak.__aktif = EMEL_PEMILIK;
P.jalan("tambah_('Pengguna',[{emel:'sedia@ujian.my',nama:'Sedia Ada',peranan:'PENGURUS',aktif:true,garam:'g',hash:hash_('g','Ujian12345')},{emel:'tutup@ujian.my',nama:'Ditutup',peranan:'PELIHAT',aktif:false,garam:'g',hash:hash_('g','Ujian12345')}]);");
P.kotak.__aktif = '';
P.luar(ID, { STAF: [
  ['staffId', 'nama', 'jabatan', 'jawatan', 'emel'],
  ['097987', 'STAF SIFAR', 'SAINS', 'GURU', 'Sifar@Ujian.my '],
  ['300111', 'STAF BIASA', 'MATEMATIK', 'GURU', 'biasa@ujian.my'],
  ['300222', 'SEDIA ADA', 'BAHASA', 'GURU', 'sedia@ujian.my'],
  ['300333', 'DITUTUP', 'BAHASA', 'GURU', 'tutup@ujian.my'],
  ['300444', 'TANPA EMEL', 'BAHASA', 'GURU', '']
] });
const admin = P.api('login', { emel: EMEL_PEMILIK, kataLaluan: 'Ujian12345' }).data.token;
const login = (emel, kataLaluan) => P.api('login', { emel, kataLaluan });
const pengguna = () => P.api('senaraiPengguna', {}, admin).data;
// Pastikan tetapan menunjuk ke Sheet ujian (SekolahIni menetapkan ID sebenar).
P.api('simpanTetapan', { tetapan: { dbStafId: 'https://docs.google.com/spreadsheets/d/' + ID + '/edit' } }, admin);

console.log('Ujian log masuk Viewer melalui DBSTAF');
ujian('Staf dalam DBSTAF log masuk dengan emel + No. Gaji dan menjadi Viewer', () => {
  const r = login('biasa@ujian.my', '300111');
  assert.ok(r.success, r.message); assert.strictEqual(r.data.pengguna.peranan, 'PELIHAT'); assert.strictEqual(r.data.pengguna.nama, 'STAF BIASA');
  const p = pengguna().filter(x => x.emel === 'biasa@ujian.my');
  assert.strictEqual(p.length, 1); assert.strictEqual(p[0].peranan, 'PELIHAT'); assert.ok(p[0].aktif);
});
ujian('No. Gaji bermula 0 dikekalkan; emel tidak peka huruf/ruang', () => {
  assert.ok(login('sifar@ujian.my', '097987').success);
  assert.ok(!login('sifar2@ujian.my', '97987').success);
});
ujian('Log masuk kali kedua tidak mencipta akaun pendua', () => {
  assert.ok(login('biasa@ujian.my', '300111').success);
  assert.strictEqual(pengguna().filter(x => x.emel === 'biasa@ujian.my').length, 1);
});
ujian('No. Gaji salah ditolak dan tiada akaun dicipta', () => {
  const r = login('baru@ujian.my', '300111'); assert.ok(!r.success);
  assert.ok(!login('biasa2@ujian.my', '999999').success);
  assert.strictEqual(pengguna().filter(x => x.emel === 'biasa2@ujian.my').length, 0);
});
ujian('Pengguna sedia ada diabaikan: No. Gaji tidak boleh guna, peranan tidak berubah', () => {
  assert.ok(!login('sedia@ujian.my', '300222').success);
  assert.ok(login('sedia@ujian.my', 'Ujian12345').success);
  assert.strictEqual(pengguna().filter(x => x.emel === 'sedia@ujian.my')[0].peranan, 'PENGURUS');
});
ujian('Akaun yang dinyahaktifkan tidak dihidupkan semula melalui DBSTAF', () => {
  assert.ok(!login('tutup@ujian.my', '300333').success);
  assert.strictEqual(pengguna().filter(x => x.emel === 'tutup@ujian.my')[0].aktif, false);
});
ujian('Viewer DBSTAF boleh tukar kata laluan, selepas itu No. Gaji tidak lagi sah', () => {
  const t = login('biasa@ujian.my', '300111').data.token;
  const r = P.api('tukarKata', { lama: '300111', baru: 'KataBaru123' }, t); assert.ok(r.success, r.message);
  assert.ok(!login('biasa@ujian.my', '300111').success);
  assert.ok(login('biasa@ujian.my', 'KataBaru123').success);
});
ujian('Viewer DBSTAF tidak nampak tab untuk Editor (cth. papan pemuka)', () => {
  const t = login('sifar@ujian.my', '097987').data.token;
  assert.strictEqual(P.api('dashboard', {}, t).code, 'TIADA_AKSES');
});
ujian('Tetapan kosong mematikan log masuk DBSTAF', () => {
  P.api('simpanTetapan', { tetapan: { dbStafId: '' } }, admin);
  P.kotak.__luar[ID].getSheets()[0].d.push(['300555', 'STAF LEWAT', 'SAINS', 'GURU', 'lewat@ujian.my']);
  assert.ok(!login('lewat@ujian.my', '300555').success);
});

console.log(`\n${lulus} lulus, ${gagal} gagal`);
