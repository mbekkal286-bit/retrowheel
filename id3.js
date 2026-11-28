// Minimal ID3v1 / ID3v2.2-2.4 tag reader plus MP3 duration estimation.
// Reads only the bytes it needs from the File, never the whole song.

const GENRES = ['Blues','Classic Rock','Country','Dance','Disco','Funk','Grunge','Hip-Hop','Jazz','Metal',
  'New Age','Oldies','Other','Pop','R&B','Rap','Reggae','Rock','Techno','Industrial','Alternative','Ska',
  'Death Metal','Pranks','Soundtrack','Euro-Techno','Ambient','Trip-Hop','Vocal','Jazz+Funk','Fusion',
  'Trance','Classical','Instrumental','Acid','House','Game','Sound Clip','Gospel','Noise','Alternative Rock',
  'Bass','Soul','Punk','Space','Meditative','Instrumental Pop','Instrumental Rock','Ethnic','Gothic',
  'Darkwave','Techno-Industrial','Electronic','Pop-Folk','Eurodance','Dream','Southern Rock','Comedy',
  'Cult','Gangsta','Top 40','Christian Rap','Pop/Funk','Jungle','Native American','Cabaret','New Wave',
  'Psychedelic','Rave','Showtunes','Trailer','Lo-Fi','Tribal','Acid Punk','Acid Jazz','Polka','Retro',
  'Musical','Rock & Roll','Hard Rock'];

const FRAME_MAP = {
  TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TPE2: 'albumArtist', TP2: 'albumArtist',
  TALB: 'album', TAL: 'album', TCON: 'genre', TCO: 'genre', TRCK: 'track', TRK: 'track',
  TPOS: 'disc', TPA: 'disc', TYER: 'year', TYE: 'year', TDRC: 'year',
};

const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
const be32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const be24 = (b, o) => (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];

const decoders = {};
function dec(label, bytes) {
  try { return (decoders[label] ??= new TextDecoder(label)).decode(bytes); }
  catch { let s = ''; for (const c of bytes) s += String.fromCharCode(c); return s; }
}

function unsync(b) {
  const out = new Uint8Array(b.length);
  let j = 0;
  for (let i = 0; i < b.length; i++) {
    out[j++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0x00) i++;
  }
  return out.subarray(0, j);
}

function decodeText(enc, b) {
  let s;
  if (enc === 0) s = dec('windows-1252', b);
  else if (enc === 1) {
    if (b[0] === 0xfe && b[1] === 0xff) s = dec('utf-16be', b.subarray(2));
    else if (b[0] === 0xff && b[1] === 0xfe) s = dec('utf-16le', b.subarray(2));
    else s = dec('utf-16le', b);
  } else if (enc === 2) s = dec('utf-16be', b);
  else s = dec('utf-8', b);
  return s.replace(/\u0000+$/, '').split('\u0000')[0].replace(/^﻿/, '').trim();
}

// Returns [endOfString, startOfNext] for a null-terminated string.
function terminator(b, off, enc) {
  if (enc === 1 || enc === 2) {
    for (let i = off; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return [i, i + 2];
  } else {
    for (let i = off; i < b.length; i++) if (b[i] === 0) return [i, i + 1];
  }
  return [b.length, b.length];
}

function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return null;
}

function parseV2(buf, ver, flags) {
  const tags = {};
  if ((flags & 0x80) && ver < 4) buf = unsync(buf);
  let p = 0;
  if (flags & 0x40) p = ver === 3 ? 4 + be32(buf, 0) : ver === 4 ? syncsafe(buf, 0) : 0;
  const v22 = ver === 2;
  const hl = v22 ? 6 : 10, idl = v22 ? 3 : 4;
  let art = null, artType = -1;

  while (p + hl <= buf.length) {
    let id = '';
    for (let i = 0; i < idl; i++) id += String.fromCharCode(buf[p + i]);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = v22 ? be24(buf, p + 3) : ver === 4 ? syncsafe(buf, p + 4) : be32(buf, p + 4);
    const fflags = v22 ? 0 : (buf[p + 8] << 8) | buf[p + 9];
    const start = p + hl, end = start + size;
    if (size <= 0 || end > buf.length) break;
    p = end;
    let data = buf.subarray(start, end);
    if (ver === 3) {
      if (fflags & 0xc0) continue;            // compressed / encrypted
      if (fflags & 0x20) data = data.subarray(1);
    } else if (ver === 4) {
      if (fflags & 0x0c) continue;
      if (fflags & 0x40) data = data.subarray(1);
      if (fflags & 0x01) data = data.subarray(4);
      if (fflags & 0x02) data = unsync(data);
    }
    const key = FRAME_MAP[id];
    if (key) {
      if (!tags[key] && data.length > 1) tags[key] = decodeText(data[0], data.subarray(1));
    } else if (id === 'APIC' || id === 'PIC') {
      const enc = data[0];
      let q, mime;
      if (id === 'PIC') {
        const fmt = String.fromCharCode(data[1], data[2], data[3]).toUpperCase();
        mime = fmt === 'PNG' ? 'image/png' : 'image/jpeg';
        q = 4;
      } else {
        const [e, n] = terminator(data, 1, 0);
        mime = dec('windows-1252', data.subarray(1, e)).toLowerCase();
        q = n;
      }
      const ptype = data[q];
      const [, n2] = terminator(data, q + 1, enc);
      const img = data.subarray(n2);
      if (img.length > 64 && (!art || (ptype === 3 && artType !== 3))) { art = { mime, img }; artType = ptype; }
    }
  }

  if (art) {
    let mime = sniffImage(art.img) || (art.mime === 'image/jpg' ? 'image/jpeg' : art.mime) || 'image/jpeg';
    if (!mime.startsWith('image/')) mime = 'image/jpeg';
    tags.art = new Blob([art.img.slice()], { type: mime });
  }
  if (tags.genre) {
    let m = tags.genre.match(/^\((\d+)\)(.*)$/);
    if (m) tags.genre = m[2].trim() || GENRES[+m[1]] || '';
    else if (/^\d+$/.test(tags.genre)) tags.genre = GENRES[+tags.genre] || '';
  }
  if (tags.year) tags.year = (tags.year.match(/\d{4}/) || [''])[0];
  return tags;
}

// ---- MP3 duration -------------------------------------------------------
const BR = {
  '1-1': [0,32,64,96,128,160,192,224,256,288,320,352,384,416,448],
  '1-2': [0,32,48,56,64,80,96,112,128,160,192,224,256,320,384],
  '1-3': [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320],
  '2-1': [0,32,48,56,64,80,96,112,128,144,160,176,192,224,256],
  '2-2': [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160],
  '2-3': [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160],
};
const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function frameHeader(b, i) {
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const verBits = (b[i + 1] >> 3) & 3, layerBits = (b[i + 1] >> 1) & 3;
  const brIdx = b[i + 2] >> 4, srIdx = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
  if (verBits === 1 || layerBits === 0 || brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
  const layer = 4 - layerBits;              // 1, 2, 3
  const v1 = verBits === 3;
  const bitrate = BR[`${v1 ? 1 : 2}-${layer}`][brIdx];
  const sr = SR[verBits][srIdx];
  const mono = (b[i + 3] >> 6) === 3;
  const samples = layer === 1 ? 384 : layer === 2 ? 1152 : v1 ? 1152 : 576;
  const len = layer === 1
    ? (Math.floor(12 * bitrate * 1000 / sr) + pad) * 4
    : Math.floor((samples / 8) * bitrate * 1000 / sr) + pad;
  const side = layer !== 3 ? 0 : v1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
  return { verBits, layer, bitrate, sr, samples, len, side };
}

export async function mp3Duration(file, offset = 0) {
  const buf = new Uint8Array(await file.slice(offset, offset + 65536).arrayBuffer());
  for (let i = 0; i + 4 < buf.length; i++) {
    const h = frameHeader(buf, i);
    if (!h) continue;
    // Confirm with the following frame to avoid false syncs.
    const n = i + h.len;
    if (n + 4 <= buf.length) {
      const h2 = frameHeader(buf, n);
      if (!h2 || h2.sr !== h.sr || h2.layer !== h.layer) continue;
    }
    const x = i + 4 + h.side;
    const tag = String.fromCharCode(buf[x], buf[x + 1], buf[x + 2], buf[x + 3]);
    if ((tag === 'Xing' || tag === 'Info') && (buf[x + 7] & 1)) {
      const frames = be32(buf, x + 8);
      if (frames) return frames * h.samples / h.sr;
    }
    const v = i + 4 + 32;
    if (String.fromCharCode(buf[v], buf[v + 1], buf[v + 2], buf[v + 3]) === 'VBRI') {
      const frames = be32(buf, v + 14);
      if (frames) return frames * h.samples / h.sr;
    }
    const audioBytes = file.size - offset - i;
    return audioBytes * 8 / (h.bitrate * 1000);
  }
  return 0;
}

export async function readTags(file) {
  const out = { audioStart: 0 };
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (head.length === 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33 && head[3] >= 2 && head[3] <= 4) {
    const size = syncsafe(head, 6);
    out.audioStart = 10 + size + ((head[5] & 0x10) ? 10 : 0);
    try {
      const buf = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer());
      Object.assign(out, parseV2(buf, head[3], head[5]));
    } catch (e) { console.warn('ID3v2 parse failed', e); }
  }
  if ((!out.title || !out.artist) && file.size > 128) {
    const t = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
    if (t[0] === 0x54 && t[1] === 0x41 && t[2] === 0x47) {
      const s = (a, b) => dec('windows-1252', t.subarray(a, b)).replace(/\u0000[\s\S]*$/, '').trim();
      out.title ||= s(3, 33);
      out.artist ||= s(33, 63);
      out.album ||= s(63, 93);
      out.year ||= s(93, 97);
      if (!out.track && t[125] === 0 && t[126]) out.track = String(t[126]);
      if (!out.genre && t[127] < GENRES.length) out.genre = GENRES[t[127]];
    }
  }
  try { out.duration = await mp3Duration(file, out.audioStart); } catch { out.duration = 0; }
  return out;
}
