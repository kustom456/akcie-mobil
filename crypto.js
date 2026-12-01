/* Dešifrovanie snapshotu (AES-GCM, kľúč z hesla cez PBKDF2-SHA256). Zhodné s mobile_sync.py na Macu. */
(function (root) {
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function decryptSnapshot(blobText, passphrase) {
    const blob = JSON.parse(blobText);
    const subtle = globalThis.crypto.subtle;
    const material = await subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    const key = await subtle.deriveKey(
      { name: "PBKDF2", salt: unb64(blob.salt), iterations: blob.iter, hash: "SHA-256" },
      material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const plain = await subtle.decrypt({ name: "AES-GCM", iv: unb64(blob.iv) }, key, unb64(blob.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { decryptSnapshot };
  else root.decryptSnapshot = decryptSnapshot;
})(typeof self !== "undefined" ? self : globalThis);
