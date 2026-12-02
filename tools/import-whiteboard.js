#!/usr/bin/env node
// Converts Microsoft Whiteboard files (*.whiteboard, as synced to OneDrive) into Inkwell boards.
//
//   node tools/import-whiteboard.js <file-or-folder> [--out <dir>] [--overwrite]
//
// Runs entirely offline and never modifies the source files. No dependencies.
//
// What a .whiteboard file is (worked out from real files; Microsoft documents none of this):
//   * A binary "Microsoft.Prague" container holding a Fluid Framework snapshot. Its larger blobs
//     are gzip members, so instead of parsing the container we inflate every gzip member we find.
//   * One blob is the summary of a legacy SharedTree (write format 0.1.1): an edit history that
//     Whiteboard collapses to a single edit which builds the whole board, plus the interned
//     string table and id-compressor state needed to read later edits.
//   * Another blob is the op log. Edits made after the last summary exist only there, so they
//     are replayed on top of the summary.
//   * Node types and field names are GUIDs. The ones below were identified from their values.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');

// ---- Whiteboard schema (GUID prefixes are unique within the schema) -------------------------
const DEF = { board: '4607a883', ink: '136d75e1', stroke: '86f42f95', highlighter: 'f56b1c30', text: '32493696' };
const F = {
  elements: '4c817bcf', settings: 'baad3421', bgColor: 'aaf68956',
  scale: '1e37d039', content: '3e029a25', pos: 'b4357ff6', x: '2f1e094b-d5ef-4074-ac29-a8f0b1bc3ecb', y: '2f1e094b-d5ef-4074-ac29-a8f0b1bc3ecc',
  strokes: '5e6694f7', strokeOffset: '2bfb0045', penKind: '4f1980cb', style: '52fe991e', geometry: '81d2b267',
  effect: '329eb598', colour: 'bc87b0fb', r: '0033d87c', g: '57bf2883', b: 'f00a50ec', a: '75580d8b',
  points: '1afc45c2', origin: '2a7e8476', unit: '7cca656a', width: 'e6e2684e',
  paragraphs: 'f4359d97', paragraphBody: '6d06e817', paragraphText: '2f303ef3', textStyle: '7939db4c', textColour: 'cec0632b',
};
const EFFECTS = { rainbow: 'g:rainbow', galaxy: 'g:galaxy' }; // Whiteboard ink effects that Inkwell also has
const POINT_BYTES = 16; // int32 x, int32 y, int32 time, float32 pressure, all big-endian

// ---- Container: pull JSON out of the binary ---------------------------------------------------
function textSources(buf) {
  const out = [buf.toString('utf8')]; // small blobs can be stored uncompressed
  for (let o = 0; o < buf.length - 10; o++) {
    if (buf[o] !== 0x1f || buf[o + 1] !== 0x8b || buf[o + 2] !== 8 || buf[o + 3] & 0xe0) continue;
    // Skip the gzip header by hand and inflate raw: gunzip would choke on the bytes after the member.
    const flags = buf[o + 3];
    let p = o + 10;
    if (flags & 4) p += 2 + buf.readUInt16LE(p);
    if (flags & 8) p = buf.indexOf(0, p) + 1;
    if (flags & 16) p = buf.indexOf(0, p) + 1;
    if (flags & 2) p += 2;
    try { const d = zlib.inflateRawSync(buf.subarray(p)); if (d.length) out.push(d.toString('utf8')); } catch (e) { /* not a gzip member */ }
  }
  return out;
}
// Every parseable JSON object in `s` that starts with `needle`.
function jsonObjects(s, needle) {
  const out = [];
  let i = 0;
  while ((i = s.indexOf(needle, i)) >= 0) {
    let depth = 0, inStr = false, j = i;
    for (; j < s.length; j++) {
      const c = s[j];
      if (inStr) { if (c === '\\') j++; else if (c === '"') inStr = false; }
      else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) break;
    }
    try { out.push(JSON.parse(s.slice(i, j + 1))); i = j + 1; } catch (e) { i++; }
  }
  return out;
}
// SharedTree messages inside a sequenced op, however deeply the runtime wrapped them.
function treeMessages(v, out = [], depth = 0) {
  if (!v || typeof v !== 'object' || depth > 8) return out;
  if (Array.isArray(v)) { for (const x of v) treeMessages(x, out, depth + 1); return out; }
  if (v.idRange || (v.edit && Array.isArray(v.edit.changes))) { out.push(v); return out; }
  for (const k of ['contents', 'content']) {
    let c = v[k];
    if (typeof c === 'string' && c[0] === '{') { try { c = JSON.parse(c); } catch (e) { c = null; } }
    treeMessages(c, out, depth + 1);
  }
  return out;
}

// ---- Id compressor: maps a session's local ids (-1, -2, ...) to shared final ids --------------
class Ids {
  constructor(state) {
    this.capacity = state.clusterCapacity || 512;
    this.next = state.reservedIdCount || 0;
    this.sessions = new Map(); // sessionId -> { count, clusters: [{ base, capacity, count, first }] }
    this.last = null;
    const names = (state.sessions || []).map(s => s[0]);
    for (const c of state.clusters || []) {
      const count = typeof c[2] === 'number' ? c[2] : c[1];
      this.addCluster(this.session(names[c[0]]), c[1], count);
    }
  }
  session(id) {
    if (!this.sessions.has(id)) this.sessions.set(id, { count: 0, clusters: [] });
    return this.sessions.get(id);
  }
  addCluster(s, capacity, count) {
    this.last = { base: this.next, capacity, count, first: s.count + 1 };
    s.clusters.push(this.last); s.count += count; this.next += capacity;
  }
  finalised(id) { return this.sessions.has(id) ? this.sessions.get(id).count : 0; }
  // Finalise the session's local ids up to -upTo, allocating final ids the way Fluid does.
  finalise(id, upTo) {
    const s = this.session(id);
    let need = upTo - s.count;
    if (need <= 0) return;
    const cur = s.clusters[s.clusters.length - 1];
    if (cur) {
      const take = Math.min(cur.capacity - cur.count, need);
      cur.count += take; s.count += take; need -= take;
      if (need > 0 && cur === this.last) { // the newest cluster can grow in place
        cur.capacity += need + this.capacity; this.next += need + this.capacity;
        cur.count += need; s.count += need; need = 0;
      }
    }
    if (need > 0) this.addCluster(s, Math.max(this.capacity, need), need);
  }
  toFinal(id, local) { // local is negative
    const k = -local, s = this.sessions.get(id);
    for (const c of s ? s.clusters : []) if (k >= c.first && k < c.first + c.count) return c.base + (k - c.first);
    return undefined;
  }
}

// ---- SharedTree: just enough of the legacy edit model to rebuild the board --------------------
class Tree {
  constructor(summary) {
    this.strings = (summary.internedStrings || []).slice();
    this.index = new Map(this.strings.map((s, i) => [s, i]));
    this.ids = new Ids(summary.idCompressor || {});
    this.nodes = new Map([[0, { id: 0, def: this.strings[0] || '', traits: new Map(), parent: null }]]);
    this.failed = 0;
  }
  intern(s) { if (!this.index.has(s)) { this.index.set(s, this.strings.length); this.strings.push(s); } }
  str(v) { return typeof v === 'number' ? this.strings[v] : v; }
  id(v, session) { return v < 0 ? this.ids.toFinal(session, v) : v; }

  // Later ops refer to strings by number, in the order the writer first met them: a node's
  // definition, then its trait labels, then its children.
  internAll(n) {
    if (typeof n[0] === 'string') this.intern(n[0]);
    const traits = n.find((x, i) => i > 0 && Array.isArray(x) && !(x.length === 1 && i === n.length - 1));
    if (!traits) return;
    for (let i = 0; i < traits.length; i += 2) if (typeof traits[i] === 'string') this.intern(traits[i]);
    for (let i = 1; i < traits.length; i += 2) for (const c of traits[i]) if (Array.isArray(c)) this.internAll(c);
  }
  // Compressed node: [definition, id?, [label, children, ...]?, [payload]?]. An omitted id is the
  // one after the previous node's.
  decode(n, session, st, made) {
    const node = { def: this.str(n[0]), traits: new Map(), parent: null };
    let k = 1, op;
    if (typeof n[k] === 'number') op = n[k++];
    else if (st.prev !== undefined) op = st.prev < 0 ? st.prev - 1 : st.prev + 1;
    st.prev = op;
    node.id = op === undefined ? undefined : this.id(op, session);
    if (typeof node.def !== 'string') throw new Error('unknown string reference');
    if (node.id === undefined || this.nodes.has(node.id) || made.has(node.id)) throw new Error('unusable node id');
    made.set(node.id, node);
    for (; k < n.length; k++) {
      const a = n[k];
      if (!Array.isArray(a)) continue;
      if (a.length === 1 && k === n.length - 1) { node.payload = a[0]; continue; }
      for (let i = 0; i < a.length; i += 2) {
        const label = this.str(a[i]), kids = [];
        if (typeof label !== 'string') throw new Error('unknown string reference');
        for (const c of a[i + 1]) {
          if (!Array.isArray(c)) throw new Error('detached-sequence placeholders are not supported');
          const child = this.decode(c, session, st, made);
          child.parent = node.id; child.label = label; kids.push(child.id);
        }
        node.traits.set(label, kids);
      }
    }
    return node;
  }
  place(p, session) {
    if (p.referenceSibling !== undefined) {
      const sib = this.nodes.get(this.id(p.referenceSibling, session));
      const list = sib && sib.parent !== null && this.nodes.get(sib.parent).traits.get(sib.label);
      if (!list) return null;
      return { list, at: list.indexOf(sib.id) + (p.side === 1 ? 1 : 0), parent: sib.parent, label: sib.label };
    }
    const t = p.referenceTrait, parent = this.nodes.get(this.id(t.parent, session));
    if (!parent) throw new Error('unknown parent');
    const label = this.str(t.label);
    if (!parent.traits.has(label)) parent.traits.set(label, []);
    const list = parent.traits.get(label);
    return { list, at: p.side === 1 ? 0 : list.length, parent: parent.id, label }; // "after the start" or "before the end"
  }
  drop(id) {
    const n = this.nodes.get(id);
    if (!n) return;
    for (const kids of n.traits.values()) kids.forEach(k => this.drop(k));
    this.nodes.delete(id);
  }
  // Change types: 0 insert, 1 detach, 2 build, 3 set value, 4 constraint, 5 compressed build.
  // An edit that cannot be applied is counted and skipped; it is not rolled back change by change.
  apply(edit, session) {
    const detached = new Map();
    try {
      for (const ch of edit.changes) {
        if (ch.type === 5) {
          ch.source.forEach(n => this.internAll(n));
          const made = new Map(), st = {};
          detached.set(ch.destination, ch.source.map(n => this.decode(n, session, st, made).id));
          for (const [id, n] of made) this.nodes.set(id, n);
        } else if (ch.type === 0) {
          const ids = detached.get(ch.source);
          if (!ids) throw new Error('nothing to insert');
          const trait = ch.destination.referenceTrait;
          if (trait && typeof trait.label === 'string') this.intern(trait.label); // the writer interns these too
          const at = this.place(ch.destination, session);
          if (!at) throw new Error('unknown sibling');
          at.list.splice(at.at, 0, ...ids);
          for (const id of ids) { const n = this.nodes.get(id); n.parent = at.parent; n.label = at.label; }
          detached.delete(ch.source);
        } else if (ch.type === 1) {
          const a = this.place(ch.source.start, session), b = this.place(ch.source.end, session);
          if (!a || !b) continue; // already gone: the summary can be newer than the last edit that announced ids
          if (a.list !== b.list ||a.at < 0 || b.at < a.at) throw new Error('bad range');
          const ids = a.list.splice(a.at, b.at - a.at);
          if (ch.destination !== undefined) detached.set(ch.destination, ids); else ids.forEach(id => this.drop(id));
        } else if (ch.type === 3) {
          const n = this.nodes.get(this.id(ch.nodeToModify, session));
          if (!n) throw new Error('unknown node');
          if (ch.payload === undefined || ch.payload === null) delete n.payload; else n.payload = ch.payload;
        } else if (ch.type !== 4) throw new Error('unsupported change type ' + ch.type);
      }
    } catch (e) { this.failed++; }
    for (const ids of detached.values()) ids.forEach(id => this.drop(id)); // built or cut but never placed
  }
  children(node, field) { for (const [label, ids] of node.traits) if (label.startsWith(field)) return ids.map(i => this.nodes.get(i)); return []; }
  child(node, field) { return this.children(node, field)[0]; }
  value(node, field, fallback) { const c = node && this.child(node, field); return c && c.payload !== undefined ? c.payload : fallback; }
  point(node, field) { const p = node && this.child(node, field); return { x: +this.value(p, F.x, 0) || 0, y: +this.value(p, F.y, 0) || 0 }; }
}

function readTree(buf) {
  const sources = textSources(buf);
  const summaries = [], ops = new Map();
  for (const s of sources) {
    for (const t of jsonObjects(s, '{"editHistory"')) if (t.editHistory && Array.isArray(t.editHistory.editChunks)) summaries.push(t);
    for (const op of jsonObjects(s, '{"clientId"')) if (op.type === 'op' && typeof op.sequenceNumber === 'number') ops.set(op.sequenceNumber, op);
  }
  if (!summaries.length) throw new Error('no SharedTree summary found (not a Whiteboard file, or a format this tool does not know)');
  // A file can hold more than one summary; the one that has finalised the most ids is the newest.
  const total = t => ((t.idCompressor || {}).clusters || []).reduce((n, c) => n + (typeof c[2] === 'number' ? c[2] : c[1]), 0);
  const summary = summaries.reduce((a, b) => (total(b) > total(a) ? b : a));
  const tree = new Tree(summary);
  for (const chunk of summary.editHistory.editChunks) {
    if (!Array.isArray(chunk.chunk)) throw new Error('edit history is stored outside the file');
    for (const edit of chunk.chunk) tree.apply(edit);
  }
  // Replay what happened after the summary. Every edit that creates nodes announces the local ids
  // it uses, so an edit whose ids the summary has already finalised is already in the summary.
  const log = [...ops.values()].sort((a, b) => a.sequenceNumber - b.sequenceNumber)
    .map(op => ({ seq: op.sequenceNumber, client: op.clientId, msgs: treeMessages(op), empty: op.contents === undefined || op.contents === null }));
  const sessionOf = new Map(); // an edit that creates nothing does not name its session, so remember each client's
  for (const e of log) for (const m of e.msgs) if (m.idRange) sessionOf.set(e.client, m.idRange.sessionId);
  const announces = e => e.msgs.some(m => m.idRange && m.idRange.ids);
  let summarised = -Infinity, explained = 0;
  for (const e of log) for (const m of e.msgs) {
    if (m.idRange && m.idRange.ids && -m.idRange.ids.last <= tree.ids.finalised(m.idRange.sessionId)) { summarised = Math.max(summarised, e.seq); explained = Math.max(explained, -m.idRange.ids.last); }
  }
  // The service sometimes stores an op without its contents. If the summary finalised more ids
  // than the logged edits account for, the empty ops right after them are in the summary too.
  if (total(summary) > explained) for (const e of log) {
    if (e.seq <= summarised) continue;
    if (announces(e)) break;
    if (e.empty) summarised = e.seq;
  }
  let replayed = 0, missing = 0;
  for (const e of log) {
    if (e.seq <= summarised) continue;
    if (e.empty) missing++;
    for (const m of e.msgs) {
      const session = m.idRange ? m.idRange.sessionId : sessionOf.get(e.client);
      if (m.idRange && m.idRange.ids) tree.ids.finalise(session, -m.idRange.ids.last);
      if (m.edit && Array.isArray(m.edit.changes)) { tree.apply(m.edit, session); replayed++; }
    }
  }
  return { tree, replayed, missing };
}

// ---- Whiteboard tree -> Inkwell elements ------------------------------------------------------
const r2 = v => Math.round(v * 100) / 100;
const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(+v) || 0)).toString(16).padStart(2, '0')).join('');

function strokeElement(tree, s, el) {
  const geo = tree.child(s, F.geometry), style = tree.child(s, F.style), colour = style && tree.child(style, F.colour);
  const raw = tree.value(geo, F.points);
  if (!raw || typeof raw.base64 !== 'string') return null;
  const data = Buffer.from(raw.base64, 'base64');
  const unit = +tree.value(geo, F.unit, 1 / 128) || 1 / 128;
  const off = tree.point(s, F.strokeOffset), origin = tree.point(geo, F.origin);
  const pts = [];
  for (let o = 0; o + POINT_BYTES <= data.length; o += POINT_BYTES) {
    const p = data.readFloatBE(o + 12);
    pts.push(r2(el.x + el.scale * (off.x + origin.x + data.readInt32BE(o) * unit)),
      r2(el.y + el.scale * (off.y + origin.y + data.readInt32BE(o + 4) * unit)),
      r2(Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0.5));
  }
  if (!pts.length) return null;
  const alpha = +tree.value(colour, F.a, 1), kind = tree.child(s, F.penKind);
  const effect = EFFECTS[tree.value(style, F.effect)];
  return {
    id: 'wb' + s.id.toString(36), t: 's',
    tool: (kind && kind.def.startsWith(DEF.highlighter)) || alpha < 1 ? 'hi' : 'pen',
    ink: effect || hex(tree.value(colour, F.r, 0), tree.value(colour, F.g, 0), tree.value(colour, F.b, 0)),
    size: r2((+tree.value(geo, F.width, 512) || 512) * unit * el.scale),
    pts,
  };
}
function textElement(tree, node, c, el) {
  const lines = tree.children(c, F.paragraphs).map(p => tree.value(tree.child(p, F.paragraphBody), F.paragraphText, ''));
  const text = lines.join('\n');
  if (!text.trim()) return null;
  const ink = tree.value(tree.child(c, F.textStyle), F.textColour, '#2b2d2f');
  return { id: 'wb' + node.id.toString(36), t: 'text', x: r2(el.x), y: r2(el.y), text, size: r2(20 * el.scale), ink: /^#[0-9a-f]{6}$/i.test(ink) ? ink.toLowerCase() : '#2b2d2f', font: 'sans' };
}

// Returns { board, stats } where board is what Inkwell saves: { v, bg, cam, els }.
function convert(buf) {
  const { tree, replayed, missing } = readTree(buf);
  const stats = { strokes: 0, texts: 0, skipped: 0, replayedEdits: replayed, failedEdits: tree.failed, missingEdits: missing };
  const els = [];
  const root = [...tree.nodes.values()].find(n => n.def.startsWith(DEF.board) && n.parent !== null);
  let bg = '#ffffff';
  if (root) {
    const c = tree.value(tree.child(root, F.settings), F.bgColor);
    if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) bg = c.toLowerCase();
    for (const node of tree.children(root, F.elements)) {
      const pos = tree.point(node, F.pos), el = { x: pos.x, y: pos.y, scale: +tree.value(node, F.scale, 1) || 1 };
      const content = tree.child(node, F.content);
      if (content && content.def.startsWith(DEF.ink)) {
        for (const s of tree.children(content, F.strokes)) { const e = strokeElement(tree, s, el); if (e) { els.push(e); stats.strokes++; } else stats.skipped++; }
      } else if (content && content.def.startsWith(DEF.text)) {
        const e = textElement(tree, node, content, el); if (e) { els.push(e); stats.texts++; } else stats.skipped++;
      } else stats.skipped++;
    }
  }
  const board = { v: 1, bg: { color: bg, pattern: 'none' }, els };
  // Whiteboard does not store a view, so open the board fitted to a typical window.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of els) {
    if (e.t === 's') for (let i = 0; i < e.pts.length; i += 3) { x0 = Math.min(x0, e.pts[i]); x1 = Math.max(x1, e.pts[i]); y0 = Math.min(y0, e.pts[i + 1]); y1 = Math.max(y1, e.pts[i + 1]); }
    else { x0 = Math.min(x0, e.x); x1 = Math.max(x1, e.x + 400); y0 = Math.min(y0, e.y); y1 = Math.max(y1, e.y + 100); }
  }
  if (x0 <= x1) {
    const W = 1280, H = 720, z = r2(Math.max(0.1, Math.min(1, (W - 120) / (x1 - x0 || 1), (H - 160) / (y1 - y0 || 1))));
    board.cam = { x: r2((x0 + x1) / 2 - W / 2 / z), y: r2((y0 + y1) / 2 - H / 2 / z), z };
  }
  return { board, stats };
}

// ---- Command line -----------------------------------------------------------------------------
function main(argv) {
  const args = argv.slice(2);
  let out = process.env.INKWELL_DIR || path.join(os.homedir(), 'Documents', 'Inkwell'), overwrite = false, src;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') out = args[++i];
    else if (args[i] === '--overwrite') overwrite = true;
    else if (!src && !args[i].startsWith('--')) src = args[i];
    else { src = undefined; break; }
  }
  if (!src || !out) {
    console.error('Usage: node tools/import-whiteboard.js <file-or-folder> [--out <dir>] [--overwrite]\n\nConverts Microsoft Whiteboard .whiteboard files to Inkwell boards. Without --out, boards go to\nINKWELL_DIR or Documents/Inkwell. Existing boards are left alone unless --overwrite is given.');
    return 2;
  }
  const files = [];
  (function walk(p) {
    if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) walk(path.join(p, f));
    else if (p === src || p.toLowerCase().endsWith('.whiteboard')) files.push(p);
  })(src);
  fs.mkdirSync(out, { recursive: true });
  let done = 0, failed = 0, existed = 0;
  const taken = new Set();
  for (const f of files.sort()) {
    let name = path.basename(f).replace(/\.whiteboard$/i, '');
    for (let n = 2, base = name; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`; // same file name in two folders
    taken.add(name.toLowerCase());
    const dest = path.join(out, name + '.inkwell');
    if (!overwrite && fs.existsSync(dest)) { existed++; console.log(`exists   ${name}`); continue; }
    try {
      const { board, stats } = convert(fs.readFileSync(f));
      fs.writeFileSync(dest, JSON.stringify(board));
      done++;
      const notes = [`${stats.strokes} strokes`, stats.texts && `${stats.texts} text`, stats.skipped && `${stats.skipped} unsupported items skipped`, stats.failedEdits && `${stats.failedEdits} edits could not be applied`, stats.missingEdits && `${stats.missingEdits} recent edits are not stored in the file`].filter(Boolean);
      console.log(`imported ${name}: ${notes.join(', ')}`);
    } catch (e) { failed++; console.log(`failed   ${name}: ${e.message}`); }
  }
  console.log(`\n${done} imported, ${existed} already existed, ${failed} failed. Boards are in ${out}`);
  return failed ? 1 : 0;
}

module.exports = { convert, readTree, Tree, textSources, jsonObjects, treeMessages };
if (require.main === module) process.exitCode = main(process.argv);
