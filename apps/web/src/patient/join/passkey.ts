export interface PasskeyStart {
  passkey_token: string;
  challenge: string;
  user_handle: string;
  passkey_site: string;
}

export interface MadePasskey {
  passkey_token: string;
  client_data: string;
  attestation: string;
  transports: string[];
  discoverable: boolean;
}

function toBytes(text: string) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
}

function toText(buffer: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function makePasskey(start: PasskeyStart): Promise<MadePasskey> {
  const made = (await navigator.credentials.create({
    publicKey: {
      challenge: toBytes(start.challenge),
      rp: { name: 'MediFlow', id: start.passkey_site },
      user: { id: toBytes(start.user_handle), name: 'MediFlow patient', displayName: 'MediFlow patient' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: { credProps: true },
      timeout: 120000,
    },
  })) as PublicKeyCredential | null;
  if (!made) throw new Error('no passkey was made');
  const response = made.response as AuthenticatorAttestationResponse;
  return {
    passkey_token: start.passkey_token,
    client_data: toText(response.clientDataJSON),
    attestation: toText(response.attestationObject),
    transports: response.getTransports?.() ?? [],
    discoverable: made.getClientExtensionResults().credProps?.rk !== false,
  };
}
