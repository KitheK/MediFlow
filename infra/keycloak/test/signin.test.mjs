import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import test, { before } from 'node:test';
import { openBrowser } from './browser.mjs';

const base = process.env.KEYCLOAK_URL;
const realm = `${base}/admin/realms/mediflow`;
const redirect = 'http://localhost:3000/after';
const staffRoles = ['patient', 'nurse', 'doctor', 'manager', 'analyst', 'viewer', 'admin'];
const strongPassword = () => `Pw-${randomBytes(12).toString('hex')}`;

async function form(url, fields) {
  const response = await fetch(url, { method: 'POST', body: new URLSearchParams(fields) });
  return { status: response.status, body: await response.json() };
}

async function adminToken() {
  const { body } = await form(`${base}/realms/master/protocol/openid-connect/token`, {
    client_id: 'admin-cli',
    grant_type: 'password',
    username: 'admin',
    password: process.env.KC_BOOTSTRAP_ADMIN_PASSWORD,
  });
  return body.access_token;
}

async function api(token, method, path, body) {
  const response = await fetch(`${realm}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path} -> ${response.status} ${text}`);
  return { response, json: text ? JSON.parse(text) : undefined };
}

const hospital = '019b5a00-0000-7000-8000-000000000001';
const tokenAddress = `${base}/realms/mediflow/protocol/openid-connect/token`;
const claimsOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));

async function serviceToken(admin, clientId) {
  const { json: [client] } = await api(admin, 'GET', `/clients?clientId=${clientId}`);
  const { json: secret } = await api(admin, 'GET', `/clients/${client.id}/client-secret`);
  const { body } = await form(tokenAddress, { client_id: clientId, client_secret: secret.value, grant_type: 'client_credentials' });
  return { client, claims: claimsOf(body.access_token) };
}

async function accountsToken(admin) {
  const { json: clients } = await api(admin, 'GET', '/clients?clientId=mediflow-accounts');
  const { json: secret } = await api(admin, 'GET', `/clients/${clients[0].id}/client-secret`);
  const { body } = await form(`${base}/realms/mediflow/protocol/openid-connect/token`, {
    client_id: 'mediflow-accounts',
    client_secret: secret.value,
    grant_type: 'client_credentials',
    scope: 'kc-admin-api',
  });
  return body.access_token;
}

async function createUser(token, fields) {
  const username = randomUUID();
  const { response } = await api(token, 'POST', '/users', { username, enabled: true, ...fields });
  return { username, id: response.headers.get('location').split('/').pop() };
}

function cookieJar(response, jar) {
  for (const header of response.headers.getSetCookie()) {
    jar.set(header.split('=')[0], header);
  }
}

async function startEnrolment(user, password, browser, asksForPasskey = false) {
  const jar = new Map();
  const params = new URLSearchParams({ client_id: 'mediflow-enrol', redirect_uri: redirect, response_type: 'code', scope: 'openid' });
  const page = await fetch(`${base}/realms/mediflow/protocol/openid-connect/auth?${params}`, { redirect: 'manual' });
  cookieJar(page, jar);
  const html = await page.text();
  const action = html.match(/id="kc-form-login"[^>]*action="([^"]+)"/)[1].replaceAll('&amp;', '&');
  const cookie = [...jar.keys()].map((name) => `${name}=${jar.get(name).split(';')[0].slice(name.length + 1)}`).join('; ');
  const submitted = await fetch(action, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie },
    body: new URLSearchParams({ username: user.username, password, credentialId: '' }),
  });
  if (asksForPasskey) {
    assert.equal(submitted.headers.get('location'), null);
    return (await submitted.text()).replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  }
  assert.equal(submitted.status, 302);
  cookieJar(submitted, jar);
  await browser.setCookies([...jar.values()]);
  return submitted.headers.get('location');
}

function authorizeUrl(extra = {}) {
  const params = new URLSearchParams({
    client_id: 'mediflow-web',
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    code_challenge_method: 'S256',
    ...extra,
  });
  return `${base}/realms/mediflow/protocol/openid-connect/auth?${params}`;
}

async function credentialTypes(admin, user) {
  const { json } = await api(admin, 'GET', `/users/${user.id}/credentials`);
  return json.map((credential) => credential.type);
}

before(async () => {
  const admin = await adminToken();
  const { json: clients } = await api(admin, 'GET', '/clients?clientId=mediflow-enrol');
  assert.equal(clients[0].enabled, false, 'the client that takes a password must be shipped switched off');
  await api(admin, 'PUT', `/clients/${clients[0].id}`, { ...clients[0], enabled: true });
});

const issuedCards = new Map();

function newCard() {
  return { code: issueCard('1980-01-01'), birthDate: '1980-01-01' };
}

function issueCard(birthDate) {
  const code = randomBytes(8).toString('hex');
  issuedCards.set(code, { birthDate, used: false });
  return code;
}

function redeemCard(code, birthDate) {
  const card = issuedCards.get(code);
  if (!card || card.used || card.birthDate !== birthDate) {
    return false;
  }
  card.used = true;
  return true;
}

async function registerPasskeyThroughCard(admin, accounts, browser, card, keepPassword = false) {
  assert.ok(redeemCard(card.code, card.birthDate), 'the card must be checked first');
  const password = strongPassword();
  const user = await createUser(accounts, {
    requiredActions: ['webauthn-register-passwordless'],
    credentials: [{ type: 'password', value: password, temporary: false }],
  });
  await browser.goto(await startEnrolment(user, password, browser));
  await browser.waitForElement('#registerWebAuthn');
  await browser.click('#registerWebAuthn');
  await browser.waitFor(async () => (await credentialTypes(admin, user)).includes('webauthn-passwordless'), 'the passkey to be saved');
  if (keepPassword) {
    return { ...user, password };
  }
  const { json: credentials } = await api(admin, 'GET', `/users/${user.id}/credentials`);
  await api(accounts, 'DELETE', `/users/${user.id}/credentials/${credentials.find((c) => c.type === 'password').id}`);
  return user;
}

async function signInWithPasskey(browser) {
  await browser.clearCookies();
  await browser.goto(authorizeUrl());
  await browser.waitForElement('#authenticateWebAuthnButton');
  await browser.click('#authenticateWebAuthnButton');
  const url = await browser.waitFor(async () => {
    const current = await browser.currentUrl();
    return current.startsWith(redirect) && current;
  }, 'passkey sign-in');
  return new URL(url);
}

test('a checked card lets a new patient make a passkey with no password and no email', async () => {
  const admin = await adminToken();
  const accounts = await accountsToken(admin);
  const browser = await openBrowser();
  try {
    const card = newCard();
    assert.equal(redeemCard(card.code, '1999-09-09'), false);
    assert.equal(redeemCard('unknown', card.birthDate), false);
    const patient = await registerPasskeyThroughCard(admin, accounts, browser, card);
    assert.equal(redeemCard(card.code, card.birthDate), false);
    const { json: user } = await api(admin, 'GET', `/users/${patient.id}`);
    assert.equal(user.email, undefined);
    assert.deepEqual(await credentialTypes(admin, patient), ['webauthn-passwordless']);
    const back = await signInWithPasskey(browser);
    assert.ok(back.searchParams.get('code'));
  } finally {
    await browser.close();
  }
});

test('a password alone does not open an account that already has a passkey', async () => {
  const admin = await adminToken();
  const accounts = await accountsToken(admin);
  const browser = await openBrowser();
  try {
    const patient = await registerPasskeyThroughCard(admin, accounts, browser, newCard(), true);
    const page = await startEnrolment(patient, patient.password, browser, true);
    assert.match(page, /Sign in with Passkey/);
    assert.doesNotMatch(page, /Try Another Way/);
    const { json: clients } = await api(admin, 'GET', '/clients?clientId=mediflow-enrol');
    assert.equal(clients[0].publicClient, false);
  } finally {
    await browser.close();
  }
});

async function makePasskeyOnOurPage(browser, user) {
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<body><h1 id="join">Join</h1></body>');
  });
  await new Promise((resolve) => server.listen(0, 'localhost', resolve));
  try {
    await browser.goto(`http://localhost:${server.address().port}/patient/join`);
    await browser.waitForElement('#join');
    const made = await browser.run(`(async () => {
      const credential = await navigator.credentials.create({ publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'MediFlow', id: 'localhost' },
        user: { id: new TextEncoder().encode(${JSON.stringify(user.id)}), name: 'patient', displayName: 'patient' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      } });
      return JSON.stringify([...new Uint8Array(credential.response.getAuthenticatorData())]);
    })()`);
    return Buffer.from(JSON.parse(made));
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

function credentialFrom(authenticatorData) {
  const id = authenticatorData.subarray(37, 53).toString('hex');
  const end = 55 + authenticatorData.readUInt16BE(53);
  return {
    type: 'webauthn-passwordless',
    userLabel: 'Passkey',
    secretData: '{}',
    credentialData: JSON.stringify({
      aaguid: `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`,
      credentialId: authenticatorData.subarray(55, end).toString('base64'),
      counter: authenticatorData.readUInt32BE(33),
      attestationStatementFormat: 'none',
      credentialPublicKey: authenticatorData.subarray(end).toString('base64url'),
      transports: ['internal'],
    }),
  };
}

test('a passkey made on our own page and saved by the accounts service signs in', async () => {
  const admin = await adminToken();
  const accounts = await accountsToken(admin);
  const browser = await openBrowser();
  try {
    const patient = await createUser(accounts, {});
    const passkey = credentialFrom(await makePasskeyOnOurPage(browser, patient));
    const { json: stored } = await api(accounts, 'GET', `/users/${patient.id}`);
    await api(accounts, 'PUT', `/users/${patient.id}`, { ...stored, credentials: [passkey] });
    assert.deepEqual(await credentialTypes(admin, patient), ['webauthn-passwordless']);
    const back = await signInWithPasskey(browser);
    assert.ok(back.searchParams.get('code'));
  } finally {
    await browser.close();
  }
});

test('a staff member signs in with a passkey', async () => {
  const admin = await adminToken();
  const accounts = await accountsToken(admin);
  const browser = await openBrowser();
  try {
    const staff = await registerPasskeyThroughCard(admin, accounts, browser, newCard());
    await api(admin, 'POST', `/users/${staff.id}/role-mappings/realm`, [(await api(admin, 'GET', '/roles/doctor')).json]);
    const { json: stored } = await api(accounts, 'GET', `/users/${staff.id}`);
    await api(accounts, 'PUT', `/users/${staff.id}`, { ...stored, attributes: { hospital_id: [hospital] } });
    const back = await signInWithPasskey(browser);
    const { body } = await form(tokenAddress, {
      client_id: 'mediflow-web',
      grant_type: 'authorization_code',
      code: back.searchParams.get('code'),
      redirect_uri: redirect,
      code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
    });
    const claims = claimsOf(body.access_token);
    assert.equal(claims.iss, `${base}/realms/mediflow`);
    assert.equal(claims.sub, staff.id);
    assert.equal(claims.azp, 'mediflow-web');
    assert.ok([claims.aud].flat().includes('mediflow'));
    assert.ok(claims.realm_access.roles.includes('doctor'));
    assert.equal(claims.hospital_id, hospital);
  } finally {
    await browser.close();
  }
});

test('each service signs in as itself, and no person can sign in through its client', async () => {
  const admin = await adminToken();
  for (const name of ['core', 'mpi', 'pass', 'worker']) {
    const { client, claims } = await serviceToken(admin, `mediflow-${name}`);
    assert.equal(claims.azp, `mediflow-${name}`);
    assert.ok([claims.aud].flat().includes('mediflow'));
    assert.deepEqual(claims.realm_access.roles.filter((role) => staffRoles.includes(role)), []);
    for (const way of ['publicClient', 'standardFlowEnabled', 'implicitFlowEnabled', 'directAccessGrantsEnabled']) {
      assert.equal(client[way], false, `${name} ${way}`);
    }
  }
});

test('a person cannot change their own hospital', async () => {
  const admin = await adminToken();
  const password = strongPassword();
  const user = await createUser(admin, { attributes: { hospital_id: [hospital] }, credentials: [{ type: 'password', value: password, temporary: false }] });
  const { body } = await directLogin(await testClient(admin), user.username, password);
  const elsewhere = '019b5a00-0000-7000-8000-000000000002';
  await fetch(`${base}/realms/mediflow/account`, {
    method: 'POST',
    headers: { authorization: `Bearer ${body.access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ username: user.username, attributes: { hospital_id: [elsewhere] } }),
  });
  const { json: after } = await api(admin, 'GET', `/users/${user.id}`);
  assert.deepEqual(after.attributes.hospital_id, [hospital]);
});

test('the passkey settings allow a phone to approve a computer by QR code', async () => {
  const admin = await adminToken();
  const { json: settings } = await api(admin, 'GET', '');
  assert.equal(settings.webAuthnPolicyPasswordlessAuthenticatorAttachment, 'not specified');
  assert.equal(settings.webAuthnPolicyPasswordlessUserVerificationRequirement, 'required');
  assert.equal(settings.webAuthnPolicyPasswordlessPasskeysEnabled, true);
});

async function directLogin(clientId, username, password) {
  return form(`${base}/realms/mediflow/protocol/openid-connect/token`, {
    client_id: clientId,
    grant_type: 'password',
    username,
    password,
  });
}

async function userWithPassword(admin, password) {
  const user = await createUser(admin, { credentials: [{ type: 'password', value: password, temporary: false }] });
  return user;
}

async function testClient(admin) {
  const clientId = `test-${randomUUID()}`;
  await api(admin, 'POST', '/clients', { clientId, publicClient: true, directAccessGrantsEnabled: true });
  return clientId;
}

test('no client that comes with the realm accepts a password in place of a passkey', async () => {
  const admin = await adminToken();
  const password = strongPassword();
  const user = await userWithPassword(admin, password);
  const { json: clients } = await api(admin, 'GET', '/clients?max=200');
  const shipped = clients.filter((client) => !client.clientId.startsWith('test-'));
  assert.ok(shipped.some((client) => client.clientId === 'mediflow-web'));
  assert.deepEqual(shipped.filter((client) => client.directAccessGrantsEnabled).map((client) => client.clientId), []);
  for (const client of shipped.filter((c) => c.publicClient)) {
    assert.notEqual((await directLogin(client.clientId, user.username, password)).status, 200, client.clientId);
  }
});

test('five wrong tries lock an account for 15 minutes', async () => {
  const admin = await adminToken();
  const clientId = await testClient(admin);
  const password = strongPassword();
  const user = await userWithPassword(admin, password);
  const { json: settings } = await api(admin, 'GET', '');
  assert.equal(settings.waitIncrementSeconds, 900);
  assert.equal(settings.maxFailureWaitSeconds, 900);
  assert.equal(settings.permanentLockout, false);
  assert.equal((await directLogin(clientId, user.username, password)).status, 200);
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await directLogin(clientId, user.username, 'wrong-password-value')).status, 400);
  }
  const locked = await directLogin(clientId, user.username, password);
  assert.notEqual(locked.status, 200);
  const { json: status } = await api(admin, 'GET', `/attack-detection/brute-force/users/${user.id}`);
  assert.equal(status.disabled, true);
});

test('changing a password ends every other session', async () => {
  const admin = await adminToken();
  const clientId = await testClient(admin);
  const password = strongPassword();
  const user = await userWithPassword(admin, password);
  assert.equal((await directLogin(clientId, user.username, password)).status, 200);
  assert.equal((await directLogin(clientId, user.username, password)).status, 200);
  const { json: before } = await api(admin, 'GET', `/users/${user.id}/sessions`);
  assert.equal(before.length, 2);
  const { json: stored } = await api(admin, 'GET', `/users/${user.id}`);
  await api(admin, 'PUT', `/users/${user.id}`, { ...stored, requiredActions: ['UPDATE_PASSWORD'] });
  const browser = await openBrowser();
  try {
    await browser.goto(await startEnrolment(user, password, browser));
    await browser.waitForElement('#password-new');
    const next = strongPassword();
    await browser.fill('#password-new', next);
    await browser.fill('#password-confirm', next);
    await browser.click('#kc-submit');
    await browser.waitFor(async () => (await directLogin(clientId, user.username, next)).status === 200, 'the new password to work');
    assert.equal((await directLogin(clientId, user.username, password)).status, 400);
    const { json: after } = await api(admin, 'GET', `/users/${user.id}/sessions`);
    for (const old of before) assert.ok(!after.some((s) => s.id === old.id));
  } finally {
    await browser.close();
  }
});
