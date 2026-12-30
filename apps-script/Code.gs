/**
 * Reisplan Zweden — Google Sheets-backend (Apps Script web-app).
 *
 * Installatie: zie README.md. Kort:
 *  1. Maak een Google Sheet, open Extensies → Apps Script en plak dit bestand.
 *  2. Zet onder Projectinstellingen → Scripteigenschappen: EDIT_KEY = <jullie code>.
 *  3. Voer één keer setup() uit (maakt het tabblad en vult de huidige route).
 *  4. Implementeren → Nieuwe implementatie → Web-app,
 *     uitvoeren als: ikzelf, toegang: iedereen. Kopieer de /exec-URL naar config.js.
 */

const SHEET = 'Reisplan';
const COLS = ['id', 'name', 'start', 'end', 'kind', 'lat', 'lng', 'camping', 'notes', 'updated'];
const KINDS = ['onderweg', 'binnenland', 'kust', 'eiland'];
const TEXT_COLS = ['id', 'name', 'start', 'end', 'kind', 'camping', 'notes'];

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) sh = ss.insertSheet(SHEET);
  if (sh.getLastRow() === 0) {
    sh.appendRow(COLS);
    sh.setFrozenRows(1);
  }
  // Tekstkolommen als platte tekst, zodat datums niet worden omgezet.
  TEXT_COLS.forEach(c => sh.getRange(1, COLS.indexOf(c) + 1, sh.getMaxRows(), 1).setNumberFormat('@'));
  return sh;
}

function cell_(v, col) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (col === 'lat' || col === 'lng') return v === '' || v === null ? null : Number(v);
  if (col === 'updated') return Number(v) || 0;
  return v === null || v === undefined ? '' : String(v);
}

function readAll_() {
  const sh = sheet_();
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  return sh.getRange(2, 1, n, head.length).getValues()
    .filter(r => r[head.indexOf('id')] !== '')
    .map(r => {
      const o = {};
      head.forEach((h, i) => { if (COLS.includes(h)) o[h] = cell_(r[i], h); });
      o.start = o.start || null;
      o.end = o.end || null;
      return o;
    });
}

function rowOf_(sh, id) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  const ids = sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0]));
  const i = ids.indexOf(String(id));
  return i < 0 ? -1 : i + 2;
}

function clean_(s) {
  const o = {};
  if ('name' in s) {
    o.name = String(s.name || '').trim().slice(0, 120);
    if (!o.name) throw new Error('Naam mag niet leeg zijn');
  }
  ['start', 'end'].forEach(k => {
    if (k in s) {
      const v = s[k] || '';
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Ongeldige datum');
      o[k] = v;
    }
  });
  if ('kind' in s) o.kind = KINDS.includes(s.kind) ? s.kind : 'kust';
  ['lat', 'lng'].forEach(k => {
    if (k in s) {
      const v = s[k] === null || s[k] === '' ? '' : Number(s[k]);
      if (v !== '' && !isFinite(v)) throw new Error('Ongeldige coördinaat');
      o[k] = v;
    }
  });
  if ('camping' in s) o.camping = String(s.camping || '').slice(0, 200);
  if ('notes' in s) o.notes = String(s.notes || '').slice(0, 2000);
  return o;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    return json_({ ok: true, stops: readAll_() });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Ongeldig verzoek' }); }
  const key = PropertiesService.getScriptProperties().getProperty('EDIT_KEY');
  if (!key || req.key !== key) return json_({ ok: false, error: 'code' });
  if (req.action === 'check') return json_({ ok: true });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: 'Even druk, probeer het opnieuw' });
  try {
    const sh = sheet_();
    if (req.action === 'add') {
      const s = Object.assign({ kind: 'kust', camping: '', notes: '', start: '', end: '', lat: '', lng: '' }, clean_(req.stop || {}));
      if (!s.name) throw new Error('Naam mag niet leeg zijn');
      s.id = Utilities.getUuid().slice(0, 10);
      s.updated = Date.now() / 1000;
      sh.appendRow(COLS.map(c => s[c] === undefined ? '' : s[c]));
    } else if (req.action === 'update') {
      const row = rowOf_(sh, req.id);
      if (row < 0) throw new Error('Bestemming niet gevonden');
      const ch = clean_(req.changes || {});
      ch.updated = Date.now() / 1000;
      Object.keys(ch).forEach(k => sh.getRange(row, COLS.indexOf(k) + 1).setValue(ch[k]));
    } else if (req.action === 'delete') {
      const row = rowOf_(sh, req.id);
      if (row > 0) sh.deleteRow(row);
    } else {
      throw new Error('Onbekende actie');
    }
    SpreadsheetApp.flush();
    return json_({ ok: true, stops: readAll_() });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/** Eén keer uitvoeren: maakt het tabblad en vult de route als het nog leeg is. */
function setup() {
  const sh = sheet_();
  if (sh.getLastRow() > 1) return;
  const seed = [
    ['fehmarn1', 'Fehmarn', '2027-07-18', '2027-07-19', 'onderweg', 54.4701, 11.1329, '', 'Tussenstop, volgende ochtend veerboot Puttgarden–Rødby'],
    ['asnen', 'Åsnen', '2027-07-19', '2027-07-24', 'binnenland', 56.5845, 14.695, 'Getnö – Lake Åsnen Resort', 'Meren, nationaal park, kanoën, grillplaatsen'],
    ['gotakanal', 'Göta kanal en Vättern', '2027-07-24', '2027-07-30', 'binnenland', 58.4855, 15.5305, '', 'Gravel over het autovrije jaagpad Berg–Borensberg, dagtocht Omberg'],
    ['sanktanna', 'Sankt Anna', '2027-07-30', '2027-08-05', 'kust', 58.324, 16.8937, 'Tyrislöt Camping', 'Scherenkust, kajakken, zwemmen'],
    ['gotland', 'Gotland / Fårö', '2027-08-05', '2027-08-12', 'eiland', 57.9558, 19.2494, 'Sudersand Resort', 'Veerboot Oskarshamn–Visby heen en terug; raukar, gravel'],
    ['oland', 'Zuid-Öland', '2027-08-12', '2027-08-19', 'eiland', 56.238, 16.453, 'STF Ottenby Vandrarhem & Camping', 'Långe Jan, vogels, vlak fietsen'],
    ['blekinge', 'Blekinge / Karlskrona', '2027-08-19', '2027-08-23', 'kust', 56.1733, 15.567, 'Dragsö Camping & Stugby', 'Scherenkust, boottochtjes'],
    ['osterlen', 'Österlen', '2027-08-23', '2027-08-27', 'kust', 55.6562, 14.2687, '', 'Stenshuvud, Kivik'],
    ['fehmarn2', 'Fehmarn', '2027-08-27', '2027-08-28', 'onderweg', 54.4701, 11.1329, '', 'Laatste nacht, 28 augustus naar huis']
  ].map(r => r.concat([0]));
  sh.getRange(2, 1, seed.length, COLS.length).setValues(seed);
}
