/* =====================================================================
   NEXUS – music-tags.js
   Reads the ALBUM ART embedded inside an audio file.

   WHERE IS THE PICTURE?
   - MP3: in an "ID3v2 tag" at the very start of the file. The tag is a
     list of "frames"; the picture frame is called APIC (PIC in v2.2).
   - FLAC: right after the "fLaC" marker come "metadata blocks";
     block type 6 is PICTURE.
   In both formats the picture sits at the START of the file, so we only
   read the first part (usually a few hundred KB), never the whole song.

   This is binary parsing: we read bytes with a DataView/Uint8Array and
   follow the byte layouts defined in the ID3v2 and FLAC specifications.
   Every read is bounds-checked, so a broken file just gives "no art".
   ===================================================================== */

const MusicTags = (() => {
  const MAX_TAG_BYTES = 16 * 1024 * 1024; // ignore absurd tags (protects memory)

  /* -------------------------- Reading bytes ---------------------------
     A "source" is either a Blob/File (browser uploads) or a URL (server
     uploads). reader(source).read(n) returns AT LEAST the first n bytes
     (fewer only if the file is shorter).
     For a URL we stream the download and STOP as soon as we have enough,
     so a 10 MB song costs only the size of its tag.
     -------------------------------------------------------------------- */
  function reader(source) {
    if (source instanceof Blob) {
      return {
        read: async (n) => new Uint8Array(await source.slice(0, n).arrayBuffer()),
        close() {},
      };
    }

    // ONE streaming download for the whole parse. We read chunk by chunk and
    // abort the download (close) as soon as the parser has what it needs.
    let chunks = [];
    let have = 0;
    let ended = false;
    let stream = null;
    const ctrl = new AbortController();

    return {
      async read(n) {
        if (!stream) {
          const res = await fetch(source, { signal: ctrl.signal });
          if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
          stream = res.body.getReader();
        }
        while (have < n && !ended) {
          const { value, done } = await stream.read();
          if (done) { ended = true; break; }
          chunks.push(value);
          have += value.length;
        }
        return join();
      },
      close() { ctrl.abort(); }, // stops the download – the rest of the song is never fetched
    };

    /** Merge the received chunks into one array (and keep it merged). */
    function join() {
      if (chunks.length === 1) return chunks[0];
      const out = new Uint8Array(have);
      let offset = 0;
      for (const c of chunks) { out.set(c, offset); offset += c.length; }
      chunks = [out];
      return out;
    }
  }

  /* ---------------------------- Small helpers ------------------------- */
  // ID3 "syncsafe" integers use only 7 bits per byte (the top bit is always 0),
  // so the value can never look like an MPEG audio sync marker (0xFF Ex).
  const syncsafe = (b, i) => ((b[i] & 0x7f) << 21) | ((b[i + 1] & 0x7f) << 14) | ((b[i + 2] & 0x7f) << 7) | (b[i + 3] & 0x7f);
  const u32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u24 = (b, i) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
  const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));

  /** Undo "unsynchronisation": the writer inserted 0x00 after every 0xFF. */
  function unsync(bytes) {
    const out = new Uint8Array(bytes.length);
    let j = 0;
    for (let i = 0; i < bytes.length; i++) {
      out[j++] = bytes[i];
      if (bytes[i] === 0xff && bytes[i + 1] === 0x00) i++;
    }
    return out.subarray(0, j);
  }

  /** Find the end of a text field: 1 zero byte (latin1/utf8) or 2 aligned zero bytes (utf16). */
  function skipString(b, i, encoding) {
    if (encoding === 1 || encoding === 2) {
      while (i + 1 < b.length && !(b[i] === 0 && b[i + 1] === 0)) i += 2;
      return i + 2;
    }
    while (i < b.length && b[i] !== 0) i++;
    return i + 1;
  }

  /** Trust the bytes over the label: many files say "image/jpg" or nothing. */
  function sniffMime(data, declared = '') {
    if (data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg';
    if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png';
    if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 4) === 'WEBP') return 'image/webp';
    if (ascii(data, 0, 3) === 'GIF') return 'image/gif';
    return /^image\/(jpeg|png|webp|gif)$/.test(declared) ? declared : null;
  }

  /* ------------------------------- MP3 -------------------------------- */
  async function fromID3(r) {
    const head = await r.read(10);
    if (head.length < 10 || ascii(head, 0, 3) !== 'ID3') return null;
    const version = head[3];               // 2, 3 or 4  (ID3v2.2 / v2.3 / v2.4)
    const flags = head[5];
    const size = syncsafe(head, 6);        // size of the tag, excluding this 10-byte header
    if (version < 2 || version > 4 || size > MAX_TAG_BYTES) return null;

    let tag = (await r.read(10 + size)).subarray(10, 10 + size);
    if (version < 4 && flags & 0x80) tag = unsync(tag); // v2.2/2.3: unsync applies to the whole tag

    let pos = 0;
    if (flags & 0x40 && version >= 3) {    // skip the optional "extended header"
      pos = version === 3 ? u32(tag, 0) + 4 : syncsafe(tag, 0);
    }

    const idLen = version === 2 ? 3 : 4;
    const headLen = version === 2 ? 6 : 10;
    const pictures = [];

    while (pos + headLen <= tag.length) {
      const id = ascii(tag, pos, idLen);
      if (!/^[A-Z0-9]+$/.test(id)) break;  // reached the zero padding after the last frame
      const frameSize = version === 2 ? u24(tag, pos + 3) : version === 4 ? syncsafe(tag, pos + 4) : u32(tag, pos + 4);
      const formatFlags = version >= 3 ? tag[pos + 9] : 0;
      const start = pos + headLen;
      pos = start + frameSize;
      if (frameSize <= 0 || pos > tag.length) break;
      if (id !== 'APIC' && id !== 'PIC') continue;

      // Compressed or encrypted frames are rare; we skip them
      if (version === 3 && formatFlags & 0xc0) continue;
      if (version === 4 && formatFlags & 0x0c) continue;

      let f = tag.subarray(start, start + frameSize);
      if (version === 4) {
        if (formatFlags & 0x01) f = f.subarray(4); // "data length indicator" prefix
        if (formatFlags & 0x02) f = unsync(f);     // v2.4: unsync is per frame
      }
      const picture = parsePictureFrame(f, version);
      if (picture) pictures.push(picture);
    }
    // Picture type 3 = "Cover (front)". Prefer it; otherwise use the first picture.
    return (pictures.find((p) => p.type === 3) || pictures[0])?.blob || null;
  }

  /**
   * APIC: [encoding][MIME text\0][picture type][description\0][image bytes]
   * PIC (v2.2): [encoding][3-char format e.g. "JPG"][picture type][description\0][image bytes]
   */
  function parsePictureFrame(f, version) {
    if (f.length < 4) return null;
    const encoding = f[0];
    let i = 1;
    let declared = '';
    if (version === 2) {
      declared = 'image/' + ascii(f, 1, 3).toLowerCase().replace('jpg', 'jpeg');
      i = 4;
    } else {
      const end = f.indexOf(0, 1);
      if (end < 0) return null;
      declared = ascii(f, 1, end - 1).toLowerCase().replace('image/jpg', 'image/jpeg');
      i = end + 1;
    }
    const type = f[i];
    i = skipString(f, i + 1, encoding);
    const data = f.subarray(i);
    const mime = data.length > 8 && sniffMime(data, declared);
    return mime ? { type, blob: new Blob([data], { type: mime }) } : null;
  }

  /* ------------------------------- FLAC ------------------------------- */
  async function fromFLAC(r) {
    let pos = 4; // after "fLaC"
    let fallback = null; // first picture that isn't the front cover
    for (let guard = 0; guard < 64; guard++) {
      const head = await r.read(pos + 4);
      if (head.length < pos + 4) return null;
      const isLast = head[pos] & 0x80;
      const type = head[pos] & 0x7f;
      const length = u24(head, pos + 1);
      const start = pos + 4;
      if (start + length > MAX_TAG_BYTES) return null;

      if (type === 6) {
        // PICTURE: type, MIME, description, width, height, depth, colours, then the image
        const b = (await r.read(start + length)).subarray(start, start + length);
        const picType = u32(b, 0);
        const mimeLen = u32(b, 4);
        const declared = ascii(b, 8, mimeLen).toLowerCase();
        let i = 8 + mimeLen;
        i += 4 + u32(b, i);       // description
        i += 16;                  // width, height, colour depth, colours used
        const dataLen = u32(b, i);
        const data = b.subarray(i + 4, i + 4 + dataLen);
        const mime = data.length > 8 && sniffMime(data, declared);
        if (mime && picType === 3) return new Blob([data], { type: mime }); // front cover: done
        if (mime) fallback ||= new Blob([data], { type: mime });
      }
      if (isLast) return fallback;
      pos = start + length;
    }
    return fallback;
  }

  /* ------------------------------ Public ------------------------------ */
  /**
   * Returns a Blob with the embedded picture, or null if the file has none.
   * Never throws: any problem simply means "no album art".
   */
  async function readCover(source) {
    const r = reader(source);
    try {
      const magic = await r.read(4);
      if (ascii(magic, 0, 3) === 'ID3') return await fromID3(r);
      if (ascii(magic, 0, 4) === 'fLaC') return await fromFLAC(r);
      return null; // WAV, OGG, M4A…: not supported, the player shows the default icon
    } catch (err) {
      console.warn('[MusicTags] Could not read album art', err);
      return null;
    } finally {
      r.close();
    }
  }

  return { readCover };
})();
