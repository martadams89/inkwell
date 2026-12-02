// Checks tools/import-whiteboard.js against a synthetic .whiteboard file built here, so no real
// board is needed. Run with: node tools/import-whiteboard.test.js
'use strict';
const assert = require('assert'), zlib = require('zlib');
const { convert } = require('./import-whiteboard.js');

// Schema GUIDs as Whiteboard writes them.
const G = {
  rootDef: '51c58718-47b9-4fe4-ad46-56312f3b9e86', rootTrait: 'e276f382-fa99-49a1-ae81-42001791c733',
  board: '4607a883-8309-4839-9a83-875ccaca7e8d', elements: '4c817bcf-4947-42fe-9596-5f997a251e28',
  settingsTrait: 'baad3421-a44a-428b-bc1c-dee494937d2c', settings: '3232c460-343e-486b-8e21-df0f5b0f0126', bgColor: 'aaf68956-6a34-431d-ac2a-15c38ca42523',
  element: 'bed7996a-2373-431e-bfad-00c81476ea30', scale: '1e37d039-8954-480f-b3ef-f108d912159f', content: '3e029a25-a671-459d-a63b-61ff015f3a5a', pos: 'b4357ff6-6b4d-45cc-a7c2-7a8713bdbbc7',
  point: '2f1e094b-d5ef-4074-ac29-a8f0b1bc3eca', x: '2f1e094b-d5ef-4074-ac29-a8f0b1bc3ecb', y: '2f1e094b-d5ef-4074-ac29-a8f0b1bc3ecc',
  ink: '136d75e1-268d-46bb-8953-6065907d4a63', strokes: '5e6694f7-7269-430c-a714-5230e59ee5e9', stroke: '86f42f95-99f0-4c9d-afcc-b4ed72d0312c',
  penKind: '4f1980cb-3bda-4776-92f3-eac924fe69fa', pen: '3c9aaf66-e4c7-42f3-9f3e-84ff4bf382e6', highlighter: 'f56b1c30-b1a6-4fca-8595-1eef7d1eccc1',
  style: '52fe991e-8d68-4deb-95ff-d941d8e71bc1', styleDef: 'aa5a93f9-43cc-4420-a4ba-d721b063ab14', effect: '329eb598-ab0c-4920-93e6-d14af4f7b054',
  colour: 'bc87b0fb-ea75-4ee2-80d6-a0e1f9b7dded', colourDef: 'a2527aab-564c-468f-86d1-a6b787d97836',
  r: '0033d87c-9fef-4834-b670-9e8ce93d15fb', g: '57bf2883-0707-45fd-9e4a-b42375e52504', a: '75580d8b-cd96-4b84-afc4-705a9978e53b', b: 'f00a50ec-9987-43bb-82b7-4e7d7870087a',
  geometry: '81d2b267-2cb4-463a-9e4c-8f93942f9252', geometryDef: '85f7eac4-23d1-4560-8fbb-4bc6f97dae7e',
  points: '1afc45c2-ec52-4245-8a13-aab35de7fc27', unit: '7cca656a-ad10-4d47-8dc3-976e24672c7e', width: 'e6e2684e-681f-494e-9476-92a3a119603d',
  text: '32493696-d14d-463e-b952-ac4a272d8796', paragraphs: 'f4359d97-7ed2-4ee3-b765-a098aead4dca', paragraph: '8e56670e-14da-48e8-94a7-308b0a0e1dde',
  paragraphBody: '6d06e817-d7d0-40ac-8b38-fa31e5e83a7e', paragraphBodyDef: '71afc052-c37e-47b4-8ff9-e1c13f891d3f', paragraphText: '2f303ef3-d5ae-4915-814f-0f0bbc007030',
  num: '227b8b24-4c1e-40fe-bd65-ad26fbbfab27', str: '227b8b24-4c1e-40fe-bd65-ad26fbbfab22', bin: '227b8b24-4c1e-40fe-bd65-ad26fbbfab30',
};

// Plain node description: { def, traits: [[label, [children]]], payload }.
const leaf = (def, payload) => ({ def, payload });
const num = v => leaf(G.num, v), str = v => leaf(G.str, v);
const point = (x, y) => ({ def: G.point, traits: [[G.x, [num(x)]], [G.y, [num(y)]]] });
function inkData(pts) { // [x, y, pressure] in 1/128 units
  const b = Buffer.alloc(pts.length * 16);
  pts.forEach(([x, y, p], i) => { b.writeInt32BE(x, i * 16); b.writeInt32BE(y, i * 16 + 4); b.writeInt32BE(i * 8, i * 16 + 8); b.writeFloatBE(p, i * 16 + 12); });
  return { base64: b.toString('base64') };
}
const stroke = (pts, rgba, opt = {}) => ({
  def: G.stroke, traits: [
    [G.penKind, [{ def: opt.highlighter ? G.highlighter : G.pen, traits: [] }]],
    [G.style, [{ def: G.styleDef, traits: [[G.effect, [str(opt.effect || 'plain')]], [G.colour, [{ def: G.colourDef, traits: [[G.r, [num(rgba[0])]], [G.g, [num(rgba[1])]], [G.a, [num(rgba[3])]], [G.b, [num(rgba[2])]]] }]]] }]],
    [G.geometry, [{ def: G.geometryDef, traits: [[G.points, [leaf(G.bin, inkData(pts))]], [G.unit, [num(1 / 128)]], [G.width, [num(opt.width || 512)]]] }]],
  ],
});
const element = (x, y, scale, content) => ({ def: G.element, traits: [[G.scale, [num(scale)]], [G.content, [content]], [G.pos, [point(x, y)]]] });
const inkElement = (x, y, scale, strokes) => element(x, y, scale, { def: G.ink, traits: [[G.strokes, strokes]] });
const textElement = (x, y, lines) => element(x, y, 1, { def: G.text, traits: [[G.paragraphs, lines.map(l => ({ def: G.paragraph, traits: [[G.paragraphBody, [{ def: G.paragraphBodyDef, traits: [[G.paragraphText, [str(l)]]] }]]] }))]] });

// Writer side of the format: strings become numbers once interned (definition, then labels, then
// children), and a node's id is written only when it is not the one after the previous node's.
class Writer {
  constructor() { this.strings = [G.rootDef, G.board, G.rootTrait]; }
  ref(s) { const i = this.strings.indexOf(s); if (i >= 0) return i; this.strings.push(s); return s; }
  // ids: { next } counts up for final ids and down for local ones; returns the compressed node.
  node(n, ids, first = true) {
    const out = [this.ref(n.def)];
    n.id = ids.next; ids.next += ids.next < 0 ? -1 : 1;
    if (first) out.push(n.id);
    const labels = (n.traits || []).map(([l]) => this.ref(l));
    const traits = [];
    (n.traits || []).forEach(([, kids], i) => traits.push(labels[i], kids.map(k => this.node(k, ids, false))));
    if (traits.length) out.push(traits);
    if (n.payload !== undefined) out.push([n.payload]);
    return out;
  }
  build(n, ids, destination) {
    const source = [this.node(n, ids)];
    if (destination.referenceTrait) this.ref(destination.referenceTrait.label);
    return [{ destination: 0, source, type: 5 }, { source: 0, destination, type: 0 }];
  }
}
const op = (seq, session, first, last, changes) => ({
  clientId: 'client-' + session, clientSequenceNumber: seq, minimumSequenceNumber: 0, referenceSequenceNumber: seq - 1, sequenceNumber: seq, type: 'op',
  contents: JSON.stringify({ type: 'component', contents: { address: 'store', contents: { content: { address: 'tree', contents: { type: 0, edit: { id: 'edit-' + seq, changes }, version: '0.1.1', idRange: first ? { sessionId: session, ids: { first, last } } : undefined } }, type: 'op' } } }),
});
const end = trait => ({ side: 0, referenceTrait: trait }); // "before the end of the trait" = append

function fixture() {
  const w = new Writer(), log = [];
  // --- State captured by the summary: session A made a board with one ink element and a text box.
  const a = { next: 10 };
  const kept = stroke([[128, 256, 0.5], [256, 512, 1]], [193, 0, 81, 1]);
  const first = inkElement(100, 50, 2, [kept]);
  const board = { def: G.board, traits: [[G.settingsTrait, [{ def: G.settings, traits: [[G.bgColor, [str('#FFFFFF')]]] }]], [G.elements, [first, textElement(10, 20, ['Hello', 'world'])]]] };
  const summaryEdit = { changes: w.build(board, a, { side: 1, referenceTrait: { label: G.rootTrait, parent: 0 } }) };
  const finalisedA = a.next - 10;
  const summary = {
    editHistory: { editChunks: [{ startRevision: 0, chunk: [summaryEdit] }], editIds: ['summary'] }, version: '0.1.1', internedStrings: w.strings.slice(),
    idCompressor: { version: '0.0.1', reservedIdCount: 10, clusterCapacity: 512, sessions: [['session-a']], clusters: [[0, 512, finalisedA]] },
  };
  // An op the summary already contains. Replaying it would duplicate its nodes.
  log.push(op(2, 'session-a', -1, -finalisedA, [{ destination: 0, source: [[G.board, 10]], type: 5 }, { source: 0, destination: { side: 1, referenceTrait: { label: G.rootTrait, parent: 0 } }, type: 0 }]));

  // --- Edits made after the summary by session B. Its first cluster starts after A's 512 ids.
  const baseB = 10 + 512, b = { next: -1 };
  const erased = stroke([[0, 0, 0.5], [640, 640, 0.5]], [0, 0, 0, 1]);
  const second = inkElement(0, 0, 1, [erased]);
  const add = (seq, node, destination) => { const from = b.next, changes = w.build(node, b, destination); log.push(op(seq, 'session-b', from, b.next + 1, changes)); };
  add(5, second, end({ label: G.elements, parent: board.id }));
  const inkB = baseB + (-second.traits[1][1][0].id - 1); // the creator refers to its own nodes by final id
  const rainbow = stroke([[1280, 0, 0.25], [1280, 1280, 0.75], [0, 1280, 0.5]], [255, 78, 0, 1], { effect: 'rainbow' });
  add(6, rainbow, end({ label: G.strokes, parent: inkB }));
  const marker = stroke([[0, 0, 0.5], [128, 0, 0.5]], [252, 252, 0, 0.4], { highlighter: true, width: 1024 });
  add(7, marker, end({ label: G.strokes, parent: first.traits[1][1][0].id }));
  // Erase B's first stroke: one end names it by final id, the other by local id.
  log.push(op(8, 'session-b', 0, 0, [{ source: { start: { side: 0, referenceSibling: baseB + (-erased.id - 1) }, end: { side: 1, referenceSibling: erased.id } }, type: 1 }]));

  // --- Container: binary filler around gzip members, as in the real files.
  const junk = n => Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + 11) % 251));
  const opBlob = Buffer.concat(log.map(o => Buffer.concat([Buffer.from([0x0f, 0xa1, 0x02]), Buffer.from(JSON.stringify(o))])));
  return Buffer.concat([Buffer.from('Microsoft.Prague 0.2.1', 'utf16le'), junk(64), zlib.gzipSync(opBlob), junk(200), zlib.gzipSync(Buffer.from(JSON.stringify(summary))), junk(33)]);
}

const { board, stats } = convert(fixture());
assert.deepStrictEqual(stats, { strokes: 3, texts: 1, skipped: 0, replayedEdits: 4, failedEdits: 0, missingEdits: 0 });
assert.strictEqual(board.v, 1);
assert.deepStrictEqual(board.bg, { color: '#ffffff', pattern: 'none' });
const [kept, marker, text, rainbow] = board.els;
// Summary stroke: element at (100, 50) scaled x2, points in 1/128 px, 512-unit pen.
assert.deepStrictEqual({ ...kept, id: 0 }, { id: 0, t: 's', tool: 'pen', ink: '#c10051', size: 8, pts: [102, 54, 0.5, 104, 58, 1] });
// Added to the summary's element after the summary, by another session.
assert.deepStrictEqual({ ...marker, id: 0 }, { id: 0, t: 's', tool: 'hi', ink: '#fcfc00', size: 16, pts: [100, 50, 0.5, 102, 50, 0.5] });
assert.deepStrictEqual({ ...text, id: 0 }, { id: 0, t: 'text', x: 10, y: 20, text: 'Hello\nworld', size: 20, ink: '#2b2d2f', font: 'sans' });
// Built from interned string numbers; its erased sibling is gone.
assert.deepStrictEqual({ ...rainbow, id: 0 }, { id: 0, t: 's', tool: 'pen', ink: 'g:rainbow', size: 4, pts: [10, 0, 0.25, 10, 10, 0.75, 0, 10, 0.5] });
assert.strictEqual(new Set(board.els.map(e => e.id)).size, 4);
assert.ok(board.cam && board.cam.z > 0 && board.cam.z <= 1);
assert.throws(() => convert(Buffer.from('not a whiteboard')), /no SharedTree summary/);
console.log('import-whiteboard: ok');
