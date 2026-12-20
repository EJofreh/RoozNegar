/* ROOZNEGAR 2.0 — client-side secret hashing (PIN lock, offline local accounts)
   Real account authentication lives on the server (scrypt + HttpOnly session cookie).
   Formats: pbkdf2$sha256$<iterations>$<salt>$<hash> (base64url) */
(function () {
  'use strict';
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  var B64_LOOKUP = {};
  for (var bi = 0; bi < B64.length; bi++) B64_LOOKUP[B64[bi]] = bi;

  function b64urlEncode(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : 0, b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
      var n = (b0 << 16) | (b1 << 8) | b2;
      out += B64[(n >>> 18) & 63] + B64[(n >>> 12) & 63];
      if (i + 1 < bytes.length) out += B64[(n >>> 6) & 63];
      if (i + 2 < bytes.length) out += B64[n & 63];
    }
    return out;
  }
  function b64urlDecode(str) {
    var clean = String(str || '').replace(/=+$/g, '');
    var out = [];
    for (var i = 0; i < clean.length; i += 4) {
      var c0 = B64_LOOKUP[clean[i]] || 0, c1 = B64_LOOKUP[clean[i + 1]] || 0;
      var c2 = clean[i + 2] !== undefined ? (B64_LOOKUP[clean[i + 2]] || 0) : 0;
      var c3 = clean[i + 3] !== undefined ? (B64_LOOKUP[clean[i + 3]] || 0) : 0;
      var n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
      out.push((n >>> 16) & 255);
      if (clean[i + 2] !== undefined) out.push((n >>> 8) & 255);
      if (clean[i + 3] !== undefined) out.push(n & 255);
    }
    return new Uint8Array(out);
  }
  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str));
    var s = unescape(encodeURIComponent(String(str)));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function randomBytes(len) {
    var out = new Uint8Array(len);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(out);
    else for (var i = 0; i < len; i++) out[i] = Math.floor(Math.random() * 256);
    return out;
  }
  function hasSubtle() {
    return !!(window.crypto && window.crypto.subtle && typeof window.crypto.subtle.importKey === 'function');
  }

  /* --- Pure JS SHA-256 / HMAC / PBKDF2 fallback (only used when WebCrypto is unavailable) --- */
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256(msg) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var l = msg.length;
    var padded = new Uint8Array((((l + 9 + 63) >> 6) << 6));
    padded.set(msg); padded[l] = 0x80;
    var bitLen = l * 8;
    var dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor(bitLen / 4294967296));
    dv.setUint32(padded.length - 4, bitLen >>> 0);
    var w = new Uint32Array(64);
    for (var off = 0; off < padded.length; off += 64) {
      for (var i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (var j = 16; j < 64; j++) {
        var s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var t = 0; t < 64; t++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    var odv = new DataView(out.buffer);
    for (var k = 0; k < 8; k++) odv.setUint32(k * 4, H[k]);
    return out;
  }
  function hmacSha256(key, msg) {
    if (key.length > 64) key = sha256(key);
    var k = new Uint8Array(64); k.set(key);
    var inner = new Uint8Array(64 + msg.length);
    var outer = new Uint8Array(64 + 32);
    for (var i = 0; i < 64; i++) { inner[i] = k[i] ^ 0x36; outer[i] = k[i] ^ 0x5c; }
    inner.set(msg, 64);
    outer.set(sha256(inner), 64);
    return sha256(outer);
  }
  function pbkdf2Js(passwordStr, salt, iterations, dkLen) {
    var pwd = utf8Bytes(passwordStr);
    var out = new Uint8Array(0);
    for (var block = 1; out.length < dkLen; block++) {
      var sb = new Uint8Array(salt.length + 4);
      sb.set(salt);
      sb[salt.length] = (block >>> 24) & 255; sb[salt.length + 1] = (block >>> 16) & 255;
      sb[salt.length + 2] = (block >>> 8) & 255; sb[salt.length + 3] = block & 255;
      var u = hmacSha256(pwd, sb);
      var t = u.slice();
      for (var i = 1; i < iterations; i++) {
        u = hmacSha256(pwd, u);
        for (var j = 0; j < t.length; j++) t[j] ^= u[j];
      }
      var next = new Uint8Array(out.length + t.length);
      next.set(out); next.set(t, out.length); out = next;
    }
    return out.slice(0, dkLen);
  }
  async function pbkdf2(passwordStr, salt, iterations, dkLen) {
    if (hasSubtle()) {
      try {
        var keyMaterial = await window.crypto.subtle.importKey('raw', utf8Bytes(passwordStr), 'PBKDF2', false, ['deriveBits']);
        var bits = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' }, keyMaterial, dkLen * 8);
        return new Uint8Array(bits);
      } catch (e) { /* fall through to JS */ }
    }
    return pbkdf2Js(passwordStr, salt, iterations, dkLen);
  }
  function constantTimeEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  async function hashSecret(secret, opts) {
    opts = opts || {};
    var iterations = Number(opts.iterations) || (hasSubtle() ? 120000 : 20000);
    var salt = randomBytes(16);
    var dk = await pbkdf2(String(secret), salt, iterations, 32);
    return 'pbkdf2$sha256$' + iterations + '$' + b64urlEncode(salt) + '$' + b64urlEncode(dk);
  }
  async function verifySecret(secret, stored) {
    try {
      var parts = String(stored || '').split('$');
      if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false;
      var iterations = Number(parts[2]);
      if (!iterations || iterations < 1000 || iterations > 2000000) return false;
      var salt = b64urlDecode(parts[3]);
      var expected = b64urlDecode(parts[4]);
      if (!salt.length || !expected.length) return false;
      var actual = await pbkdf2(String(secret), salt, iterations, expected.length);
      return constantTimeEqual(actual, expected);
    } catch (e) { return false; }
  }
  function isStrongHash(stored) { return /^pbkdf2\$sha256\$\d+\$/.test(String(stored || '')); }
  // Synchronous fallback used only once to migrate a legacy plain PIN without ever saving it in plaintext.
  function hashSecretSync(secret, iterations) {
    var iter = Number(iterations) || 20000;
    var salt = randomBytes(16);
    var dk = pbkdf2Js(String(secret), salt, iter, 32);
    return 'pbkdf2$sha256$' + iter + '$' + b64urlEncode(salt) + '$' + b64urlEncode(dk);
  }

  window.RuznegarSecurity = {
    hashSecret: hashSecret,
    hashSecretSync: hashSecretSync,
    verifySecret: verifySecret,
    isStrongHash: isStrongHash,
    hashPin: hashSecret,
    verifyPin: verifySecret,
    randomBytes: randomBytes,
    b64urlEncode: b64urlEncode,
    hasWebCrypto: hasSubtle
  };
})();
