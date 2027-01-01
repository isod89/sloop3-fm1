/* SPDX-License-Identifier: GPL-3.0-only
 * The web editor's FM6 bank and SYN kits (web/editor.html) in node, with a fake DOM: DX7 voices packed and unpacked
 * (every value back; a single-voice dump the same bytes as the packed voice), a 32-voice .syx read, and an image
 * written then read back through a fake FM-1 answering command 14 as fw/main.c does. The images (with an OUT
 * directory) for tools that check them with app/xbank.c.   node tests/editor_test.js web/editor.html [OUT] */
const fs = require('fs');
const h = fs.readFileSync(process.argv[2], 'utf8');
const js = h.slice(h.indexOf('<script>') + 8, h.lastIndexOf('</script>'));
function el() {
  const e = { style: {}, dataset: {}, children: [], value: '', disabled: false, className: '', textContent: '', files: [],
    appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, append(...c) { this.children.push(...c); }, remove() {}, setAttribute() {}, getContext() { return new Proxy({}, { get: () => () => ({}) , set: () => true }); }, getBoundingClientRect() { return { left: 0, top: 0, width: 860, height: 300 }; }, setPointerCapture() {}, querySelector() { return el(); }, click() {}, set innerHTML(v) { this.children = []; }, get innerHTML() { return ''; },
    get options() { return this.children; }, get selectedIndex() { return 0; }, set selectedIndex(v) {} };
  return e;
}
const els = {}; const logs = [];
const document = { documentElement: {}, getElementById: id => els[id] || (els[id] = el()), createElement: () => el(), body: el() };
els.log = el(); els.log.appendChild = d => logs.push(d.textContent);
const navigator = { language: 'en' };
let sent = [];
const out = { send: d => sent.push(d) };
const ctx = new Function('document', 'navigator', 'out_', 'logs', js + '\n;out = out_; return { loadTheme, themeBytes, vUnpack, vPack, vFrom155, syxVoices, bankRead, bankWrite, F, Y, XB, crc32, ED, R, rollLoad, rollSend, drawSeqTools, set info(v) { info = v; }, set ask(f) { ask = f; } };')(document, navigator, out, logs);
let fails = 0; const check = (c, w) => { if (!c) { console.log('FAIL ' + w); fails++; } };
const palette = {};
document.documentElement.style = { setProperty(k, v) { palette[k] = v; } };
const theme = Uint8Array.from(ctx.themeBytes());
const themeView = new DataView(theme.buffer);
themeView.setUint16(34, 0xf800, true);
themeView.setUint16(28, 0x001f, true);
themeView.setUint16(32, 0x07e0, true);
check(ctx.loadTheme(theme) && palette['--t4'] === '#ff0000' && palette['--t5'] === '#0000ff', 'theme track order');
check(palette['--acc'] === '#00ff00' && palette['--ink'] === '#ffffff', 'global theme');
check(!ctx.loadTheme(theme.slice(0, 20)) && palette['--acc'] === '#00ff00', 'ignore incomplete theme');
// 1. pack <-> unpack, every value in range
for (let n = 0; n < 200; n++) {
  const r = m => Math.floor(Math.random() * (m + 1));
  const v = { op: [], g: {}, name: 'TEST ' + n };
  for (let o = 0; o < 6; o++) { const x = {}; for (const [k, m] of [['R1', 99], ['R2', 99], ['R3', 99], ['R4', 99], ['L1', 99], ['L2', 99], ['L3', 99], ['L4', 99], ['BP', 99], ['LD', 99], ['RD', 99], ['LC', 3], ['RC', 3], ['RS', 7], ['AMS', 3], ['KVS', 7], ['OUT', 99], ['MODE', 1], ['CRS', 31], ['FINE', 99], ['DET', 14]]) x[k] = r(m); v.op.push(x); }
  for (const [k, m] of [['ALG', 31], ['FB', 7], ['SYNC', 1], ['TRSP', 48], ['PR1', 99], ['PR2', 99], ['PR3', 99], ['PR4', 99], ['PL1', 99], ['PL2', 99], ['PL3', 99], ['PL4', 99], ['LSPD', 99], ['LDLY', 99], ['LPMD', 99], ['LAMD', 99], ['LSYNC', 1], ['LWAVE', 5], ['PMS', 7]]) v.g[k] = r(m);
  const b = ctx.vPack(v), u = ctx.vUnpack(b);
  const same = (a, b) => Object.keys(b).every(k => a[k] === b[k]);
  if (!v.op.every((x, o) => same(u.op[o], x)) || !same(u.g, v.g) || u.name !== v.name.toUpperCase()) { check(false, 'roundtrip ' + n); break; }
  // the same voice as DX7 format 0 (155 values) -> packed: the same bytes
  const u155 = []; for (let o = 5; o >= 0; o--) for (const k of ['R1', 'R2', 'R3', 'R4', 'L1', 'L2', 'L3', 'L4', 'BP', 'LD', 'RD', 'LC', 'RC', 'RS', 'AMS', 'KVS', 'OUT', 'MODE', 'CRS', 'FINE', 'DET']) u155.push(v.op[o][k]);
  for (const k of ['PR1', 'PR2', 'PR3', 'PR4', 'PL1', 'PL2', 'PL3', 'PL4', 'ALG', 'FB', 'SYNC', 'LSPD', 'LDLY', 'LPMD', 'LAMD', 'LSYNC', 'LWAVE', 'PMS', 'TRSP']) u155.push(v.g[k]);
  for (const c of v.name.toUpperCase().padEnd(10).slice(0, 10)) u155.push(c.charCodeAt(0));
  if (Buffer.compare(Buffer.from(ctx.vFrom155(u155)), Buffer.from(b))) { check(false, 'format 0 -> packed ' + n); break; }
}
// 2. .syx files: a bank and a single voice
const bank = new Uint8Array(4104); bank.set([0xF0, 0x43, 0, 9, 0x20, 0]); for (let i = 6; i < 4102; i++) bank[i] = (i * 13) & 127; bank[4103] = 0xF7;
check(ctx.syxVoices(bank).length === 32, 'a 32-voice bank read');
// 3. the bank written as the FM-1 expects, read back: a fake FM-1 doing what fw/main.c's ED_BANK does
const flash = {}; let wimg = null;
ctx.ask = async (cmd, raw) => {
  const sub = raw[0], which = raw[1], len = which ? ctx.XB.SYN : ctx.XB.FM6;
  if (sub === 2) { wimg = new Uint8Array(len); return [2, which]; }
  if (sub === 3) { const off = raw[2] | raw[3] << 8; wimg.set(raw.slice(4), off); return [3, which]; }
  if (sub === 4) { flash[which] = wimg; return [4, which]; }
  if (sub === 1) { const off = raw[2] | raw[3] << 8, m = Math.min(384, len - off), img = flash[which]; return [1, which, off & 255, off >> 8, len & 255, len >> 8, ...img.slice(off, off + m)]; }
  if (sub === 0) return [0, 2, 0, 0, 0, 0, 2];
};
(async () => {
  const img = new Uint8Array(ctx.XB.FM6); for (let i = 16; i < img.length; i++) img[i] = (i * 31) & 127; img.set([5, 0, 0, 4], 8);
  await ctx.bankWrite(0, img);
  const back = await ctx.bankRead(0);
  check(Buffer.compare(Buffer.from(back), Buffer.from(flash[0])) === 0, 'the bank read back as written');
  if (process.argv[3]) fs.writeFileSync(process.argv[3] + '/fm6.img', flash[0]);
  const s = new Uint8Array(ctx.XB.SYN); for (let i = 16; i < s.length; i++) s[i] = (i * 7) & 127;
  await ctx.bankWrite(1, s); if (process.argv[3]) fs.writeFileSync(process.argv[3] + '/syn.img', flash[1]);
  // Changing tracks before the debounce expires must send notes and locks to the edited pattern first.
  const { ED, R, rollLoad, rollSend } = ctx;
  const requests = [];
  ctx.info = { proto: 2 };
  ctx.ask = async (cmd, raw) => {
    const [t, pt] = raw;
    if (cmd === ED.PATTERN) {
      requests.push([cmd, t, pt]);
      return [t, pt, 16, 0, 120, 0, 0, 0, 0, 0, 0, 0];
    }
    if (cmd === ED.NOTES2) { requests.push([cmd, t, pt, raw[11]]); return [t, pt, 1, 0]; }
    if (cmd === ED.LOCKS) { requests.push([cmd, t, pt, raw[5]]); return [t, pt, 1]; }
    throw new Error('No sound description in this test');
  };
  R.t = 1; R.pt = 1;
  await rollLoad();
  R.P.locks.push({ step: 0, param: 48, value: 99 });
  rollSend(true);
  R.P.notes.push({ at: 0, len: 96, note: 60, vel: 100, cond: 0, rat: 1 });
  rollSend();
  R.t = 2; R.pt = 3;
  await rollLoad();
  check(JSON.stringify(requests.slice(1)) === JSON.stringify([[ED.NOTES2, 1, 1, 60], [ED.LOCKS, 1, 1, 99], [ED.PATTERN, 2, 3]]),
    'track 2 pattern 2 keeps its notes and locks when switching immediately');
  check(R.P.t === 2 && R.P.pt === 3 && R.P.notes.length === 0, 'the newly selected pattern opens without the previous edits');

  // Copy a note beyond the end of the destination pattern, then reload from the device.
  let pattern = { steps: [16, 0], notes: [0, 0, 96, 0, 48, 100, 0, 1] };
  ctx.ask = async (cmd, raw) => {
    const [t, pt, firstLo, firstHi] = raw;
    if (t === 1 && pt === 1 && cmd === ED.NOTES2) {
      check(firstLo === 0 && firstHi === 0, 'the paste fits in one write');
      pattern = { steps: raw.slice(4, 6), notes: raw.slice(7) };
      return [t, pt, pattern.notes.length / 8, 0];
    }
    if (t === 1 && pt === 1 && cmd === ED.PATTERN) {
      const count = pattern.notes.length / 8;
      return [t, pt, ...pattern.steps, 120, 0, count, 0, firstLo, firstHi, count, ...pattern.notes, 0];
    }
    if (cmd === ED.LOCKS) return [t, pt, 0];
    throw new Error('Unexpected request in the paste test');
  };
  const copied = { at: 24 * 96, len: 96, note: 67, vel: 100, cond: 0, rat: 1 };
  R.P.steps = 32;
  R.P.notes = [copied]; R.sel = new Set([copied]);
  R.toolsEl = el(); ctx.drawSeqTools();
  R.toolsEl.children[1].children.find(b => b.textContent === 'COPY').onclick({});
  R.t = 1; R.pt = 1;
  await rollLoad();
  R.toolsEl.children[1].children.find(b => b.textContent === 'PASTE').onclick({});
  await rollLoad();
  check(R.P.steps === 25 && R.P.notes.length === 2 && R.P.notes[0].note === 48 &&
    R.P.notes[1].note === 67 && R.P.notes[1].at === copied.at, 'paste extends track 2 pattern 2 and both notes are read back');
  console.log('editor test: ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})();
