// A software stand-in for a passkey: a P-256 key that answers like
// navigator.credentials.create/get (SPKI public key, DER signature over
// authenticatorData ‖ sha256(clientDataJSON)). Tests only.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { base64url } from '../passkey.js';

export function softwarePasskey({ origin = 'http://localhost:8080', rpId = 'localhost', flags = 0x05 } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  let counter = 0;
  return {
    spki: new Uint8Array(publicKey.export({ type: 'spki', format: 'der' })),
    async assert(challenge, { clientData } = {}) {
      counter += 1;
      const authenticatorData = Buffer.concat([
        createHash('sha256').update(rpId).digest(),
        Buffer.from([flags]),
        Buffer.from([0, 0, 0, counter]),
      ]);
      const json =
        clientData ??
        JSON.stringify({ type: 'webauthn.get', challenge: base64url(challenge), origin, crossOrigin: false });
      const clientDataJSON = Buffer.from(json);
      const signed = Buffer.concat([authenticatorData, createHash('sha256').update(clientDataJSON).digest()]);
      const signature = sign('sha256', signed, { key: privateKey, dsaEncoding: 'der' });
      return {
        authenticatorData: new Uint8Array(authenticatorData),
        clientDataJSON: new Uint8Array(clientDataJSON),
        signature: new Uint8Array(signature),
      };
    },
  };
}
