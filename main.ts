// Fastest Nested JSON Flattener to Dotted CSV.
//
// One pass over the input bytes, no JSON.parse of the whole document:
// the file is decoded as latin1, so every input byte is one code unit and
// raw string content can be copied to the output in the same domain,
// byte for byte. Only a string token that contains a backslash escape is
// decoded (JSON.parse of that one token, after a latin1->utf8 fix-up when
// it also holds raw non-ASCII bytes), then re-encoded to utf8 bytes held
// as latin1 code units. Column identity uses true names: a raw key with
// bytes >= 0x80 is utf8-decoded before it enters the path trie, and a
// dotted key merges with the same nested path through the column index.
//
// Arrays are leaves: the kit guarantees an array's text less whitespace
// is its JSON.stringify text, so the scanner copies that span. Numbers
// and literals are copied as written (the kit bounds them to
// JSON.stringify form). CSV quoting is decided while collecting and
// applied while rendering into one preallocated Buffer: comma runs are
// memset fills, cells are latin1 writes, inner quotes are doubled by
// writing segments.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inName = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + inName);
const text = buf.toString('latin1');
const len = text.length;
let pos = 0;

const NEEDS_QUOTE = /[,"\n\r]/;
const HAS_HIGH = /[\x80-\xff]/;
const HAS_NONASCII = /[^\x00-\x7f]/;

// Column registry: dotted name -> discovery index.
const colIndex = Object.create(null);
const colNames = [];
// Leaves in row order. leafCode packs column index and quote mode:
// mode 0 = write as is, 1 = wrap in quotes, 2 = wrap and double quotes.
const leafCode = [];
const leafCell = [];
const rowStarts = [];

// Path trie: one node per key segment, so a leaf costs one short-key
// lookup instead of building and hashing its full dotted name per row.
const root = { kids: Object.create(null), idx: -1, name: '' };

let lastEscaped = false;

// Reads a JSON string token at pos. Unescaped: returns the raw latin1
// content. Escaped: returns the true decoded string.
function readString() {
  const start = pos + 1;
  const end = text.indexOf('"', start);
  const raw = text.slice(start, end);
  if (!raw.includes('\\')) {
    pos = end + 1;
    lastEscaped = false;
    return raw;
  }
  let i = start;
  for (;;) {
    const c = text.charCodeAt(i);
    if (c === 92) i += 2;
    else if (c === 34) break;
    else i++;
  }
  const token = text.slice(pos, i + 1);
  pos = i + 1;
  lastEscaped = true;
  return JSON.parse(HAS_HIGH.test(token) ? Buffer.from(token, 'latin1').toString('utf8') : token);
}

// Scans an array leaf at pos and returns its text less whitespace
// between tokens. String spans are skipped by quote search; a quote is
// the string end when preceded by an even run of backslashes, which
// keeps the search bounded by the string itself.
function readArray() {
  const start = pos;
  let depth = 0;
  let i = pos;
  for (;;) {
    const ch = text.charCodeAt(i);
    if (ch === 34) {
      i++;
      for (;;) {
        const e = text.indexOf('"', i);
        let bs = 0;
        while (text.charCodeAt(e - 1 - bs) === 92) bs++;
        i = e + 1;
        if (bs % 2 === 0) break;
      }
    } else if (ch === 91 || ch === 123) {
      depth++;
      i++;
    } else if (ch === 93 || ch === 125) {
      depth--;
      i++;
      if (depth === 0) break;
    } else {
      i++;
    }
  }
  pos = i;
  const raw = text.slice(start, pos);
  if (!/[ \t\n\r]/.test(raw)) return raw;
  let out = '';
  let a = 0;
  while (a < raw.length) {
    const c = raw[a];
    if (c === '"') {
      let j = a + 1;
      for (;;) {
        const e = raw.indexOf('"', j);
        let bs = 0;
        while (raw.charCodeAt(e - 1 - bs) === 92) bs++;
        j = e;
        if (bs % 2 === 0) break;
        j = e + 1;
      }
      out += raw.slice(a, j + 1);
      a = j + 1;
    } else if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      a++;
    } else {
      let j = a + 1;
      while (j < raw.length && raw[j] !== '"' && raw[j] !== ' ' && raw[j] !== '\t' && raw[j] !== '\n' && raw[j] !== '\r') j++;
      out += raw.slice(a, j);
      a = j;
    }
  }
  return out;
}

function skipWs() {
  let c = text.charCodeAt(pos);
  while (c === 32 || c === 10 || c === 13 || c === 9) {
    pos++;
    c = text.charCodeAt(pos);
  }
}

// Parses one object whose trie node is `node`, appending its leaves.
function readObject(node) {
  pos++; // {
  if (text.charCodeAt(pos) <= 32) skipWs();
  if (text[pos] === '}') {
    pos++;
    return;
  }
  for (;;) {
    if (text.charCodeAt(pos) <= 32) skipWs();
    let key = readString();
    if (!lastEscaped) {
      for (let i = 0; i < key.length; i++) {
        if (key.charCodeAt(i) > 127) {
          key = Buffer.from(key, 'latin1').toString('utf8');
          break;
        }
      }
    }
    let child = node.kids[key];
    if (child === undefined) {
      child = { kids: Object.create(null), idx: -1, name: node.name ? node.name + '.' + key : key };
      node.kids[key] = child;
    }
    if (text.charCodeAt(pos) <= 32) skipWs();
    pos++; // :
    if (text.charCodeAt(pos) <= 32) skipWs();
    const c = text[pos];
    if (c === '{') {
      readObject(child);
    } else {
      if (child.idx < 0) {
        let idx = colIndex[child.name];
        if (idx === undefined) {
          idx = colNames.length;
          colIndex[child.name] = idx;
          colNames.push(child.name);
        }
        child.idx = idx;
      }
      if (c === '[') {
        const raw = readArray();
        leafCode.push(child.idx * 4 + (raw.includes('"') ? 2 : raw.includes(',') ? 1 : 0));
        leafCell.push(raw);
      } else if (c === '"') {
        const v = readString();
        if (!lastEscaped) {
          // Raw content cannot hold an unescaped quote, LF or CR;
          // only a comma can force quoting.
          leafCode.push(child.idx * 4 + (v.includes(',') ? 1 : 0));
          leafCell.push(v);
        } else {
          const mode = v.includes('"') ? 2 : NEEDS_QUOTE.test(v) ? 1 : 0;
          leafCode.push(child.idx * 4 + mode);
          leafCell.push(HAS_NONASCII.test(v) ? Buffer.from(v, 'utf8').toString('latin1') : v);
        }
      } else {
        let end = pos;
        while (end < len) {
          const ch = text.charCodeAt(end);
          if (ch === 44 || ch === 125 || ch === 32 || ch === 10 || ch === 13 || ch === 9) break;
          end++;
        }
        const lit = text.slice(pos, end);
        pos = end;
        leafCode.push(child.idx * 4);
        leafCell.push(lit === 'null' ? '' : lit === '-0' ? '0' : lit);
      }
    }
    if (text.charCodeAt(pos) <= 32) skipWs();
    if (text[pos] === ',') {
      pos++;
      continue;
    }
    pos++; // }
    return;
  }
}

if (text.charCodeAt(pos) <= 32) skipWs();
pos++; // [
if (text.charCodeAt(pos) <= 32) skipWs();
let rowCount = 0;
if (text[pos] !== ']') {
  for (;;) {
    if (text.charCodeAt(pos) <= 32) skipWs();
    rowStarts.push(leafCode.length);
    rowCount++;
    readObject(root);
    if (text.charCodeAt(pos) <= 32) skipWs();
    if (text[pos] === ',') {
      pos++;
      continue;
    }
    break;
  }
}
rowStarts.push(leafCode.length);

const nCols = colNames.length;
const sorted = colNames.slice().sort();
const posOf = new Int32Array(nCols);
for (let i = 0; i < nCols; i++) posOf[colIndex[sorted[i]]] = i;

const head =
  sorted.map((name) => (NEEDS_QUOTE.test(name) ? '"' + name.replaceAll('"', '""') + '"' : name)).join(',') + '\n';

// Upper bound: one comma run per column per row, every cell byte comes
// from the input, plus quote doubling slack.
const out = Buffer.allocUnsafe(rowCount * (nCols + 1) + buf.length * 2 + head.length * 3 + 1024);
let off = out.write(head, 0, 'utf8');

if (nCols <= 64) {
  // Dense table: scratch row + join beats per-cell writes.
  const scratch = new Array(nCols).fill('');
  for (let r = 0; r < rowCount; r++) {
    const start = rowStarts[r];
    const end = rowStarts[r + 1];
    for (let i = start; i < end; i++) {
      const cell = leafCell[i];
      const code = leafCode[i];
      const mode = code & 3;
      scratch[posOf[code >> 2]] = mode === 0 ? cell : mode === 1 ? '"' + cell + '"' : '"' + cell.replaceAll('"', '""') + '"';
    }
    off += out.write(scratch.join(',') + '\n', off, 'latin1');
    for (let i = start; i < end; i++) scratch[posOf[leafCode[i] >> 2]] = '';
  }
} else {
  // Sparse table: sort each row's leaves in place by sorted column
  // position, then fill the empty runs with commas.
  for (let r = 0; r < rowCount; r++) {
    const start = rowStarts[r];
    const end = rowStarts[r + 1];
    const cnt = end - start;
    for (let i = start + 1; i < end; i++) {
      const code = leafCode[i];
      const cell = leafCell[i];
      const p = posOf[code >> 2];
      let j = i - 1;
      while (j >= start && posOf[leafCode[j] >> 2] > p) {
        leafCode[j + 1] = leafCode[j];
        leafCell[j + 1] = leafCell[j];
        j--;
      }
      leafCode[j + 1] = code;
      leafCell[j + 1] = cell;
    }
    let prev = -1;
    for (let i = start; i < end; i++) {
      const code = leafCode[i];
      const p = posOf[code >> 2];
      const mode = code & 3;
      const gap = prev < 0 ? p : p - prev;
      out.fill(44, off, off + gap);
      off += gap;
      const cell = leafCell[i];
      if (mode === 0) {
        if (cell.length < 24) {
          for (let a = 0; a < cell.length; a++) out[off++] = cell.charCodeAt(a);
        } else {
          off += out.write(cell, off, 'latin1');
        }
      } else if (mode === 1) {
        out[off++] = 34;
        off += out.write(cell, off, 'latin1');
        out[off++] = 34;
      } else {
        out[off++] = 34;
        let a = 0;
        for (;;) {
          const q = cell.indexOf('"', a);
          if (q === -1) {
            off += out.write(cell.slice(a), off, 'latin1');
            break;
          }
          off += out.write(cell.slice(a, q + 1), off, 'latin1');
          out[off++] = 34;
          a = q + 1;
        }
        out[off++] = 34;
      }
      prev = p;
    }
    const tail = cnt ? nCols - 1 - prev : nCols ? nCols - 1 : 0;
    out.fill(44, off, off + tail);
    off += tail;
    out[off++] = 10;
  }
}

writeFileSync(outDir + '/' + inName.replace(/\.in$/, '.out'), out.subarray(0, off));
