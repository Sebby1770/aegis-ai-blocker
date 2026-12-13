// Offline by default. Pin raw base64 Ed25519 public keys here in a reviewed
// extension build before enabling the signed channel. Never load keys remotely.
export const RELEASE_KEYS = Object.freeze({})
export const REMOTE_PACK_URL =
  'https://raw.githubusercontent.com/Sebby1770/aegis-ai-blocker/main/extension/rules/release.json'
