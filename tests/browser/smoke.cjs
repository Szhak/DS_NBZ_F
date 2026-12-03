const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.env.CITYPARCEL_PLAYWRIGHT || 'playwright');

const origin = new URL(process.env.CITYPARCEL_URL ||
  `http://127.0.0.1:${process.env.CITYPARCEL_PORT || '18087'}`).origin;
const timeout = 15_000;
const password = 'CityParcel-demo1';
const stages = ['CREATED', 'ASSIGNED', 'PICKED_UP', 'DELIVERED'];

function requestTo(path, method = 'POST') {
  return (request) => new URL(request.url()).pathname === path && request.method() === method;
}

async function clickAndWait(page, control, path, method = 'POST') {
  const matches = requestTo(path, method);
  const [response] = await Promise.all([
    page.waitForResponse((response) => matches(response.request())),
    control.click(),
  ]);
  return response;
}

async function demoSignIn(page, role) {
  await page.goto(origin + '/ui/');
  const login = await clickAndWait(page, page.locator(`[data-demo="${role}"]`), '/auth/login');
  assert.equal(login.status(), 200, `Demo sign-in for ${role}`);
  await page.locator('#app-view').waitFor();
}

async function registerSender(page, navigate = true) {
  const email = `${randomUUID()}@example.com`;
  if (navigate) await page.goto(origin + '/ui/');
  await page.locator('#auth-switch').click();
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-password').fill(password);
  const registration = await clickAndWait(page, page.locator('#auth-submit'), '/accounts');
  assert.equal(registration.status(), 201);
  await page.locator('[data-panel=sender]').waitFor();
  assert.equal(await page.locator('#user-email').textContent(), email);
  return email;
}

async function enterDelivery(page, label) {
  const suffix = randomUUID().slice(0, 8);
  const pickup = `${label} Pickup ${suffix}`;
  await page.locator('#pickup').fill(pickup);
  await page.locator('#dropoff').fill(`${label} Dropoff ${suffix}`);
  return pickup;
}

function createButton(page) {
  return page.locator('#create-form button[type=submit]');
}

async function newDelivery(page, label) {
  await enterDelivery(page, label);
  const result = await clickAndWait(page, createButton(page), '/deliveries');
  assert.equal(result.status(), 201);
  assert.ok(result.request().headers()['idempotency-key']);
  return result.json();
}

async function loseCommittedResponse(page, control, path, status) {
  const url = origin + path;
  let resolveCommit;
  let rejectCommit;
  const committed = new Promise((resolve, reject) => { resolveCommit = resolve; rejectCommit = reject; });
  let intercepted = false;
  const handler = async (route) => {
    const request = route.request();
    if (intercepted || request.method() !== 'POST') {
      await route.continue();
      return;
    }
    intercepted = true;
    try {
      const response = await route.fetch({ timeout });
      const body = await response.json();
      await route.abort('failed');
      assert.equal(response.status(), status, 'Write must commit before its response is dropped');
      const key = request.headers()['idempotency-key'];
      assert.ok(key, 'Write must have an idempotency key');
      resolveCommit({ body, key, payload: request.postData() });
    } catch (error) {
      await route.abort('failed').catch(() => {});
      rejectCommit(error);
    }
  };
  await page.route(url, handler);
  const deadline = setTimeout(() => rejectCommit(new Error(`No intercepted ${path} write`)), timeout);
  try {
    const [result] = await Promise.all([committed, control.click()]);
    return result;
  } finally {
    clearTimeout(deadline);
    await page.unroute(url, handler);
  }
}

async function retry(page, control, path, status, original) {
  const response = await clickAndWait(page, control, path);
  assert.equal(response.status(), status);
  assert.equal(response.request().headers()['idempotency-key'], original.key);
  assert.equal(response.request().postData(), original.payload);
  const body = await response.json();
  assert.equal(body.id, original.body.id);
  return body;
}

function claimButton(page, id) {
  return page.locator(`#queue-list [data-action=claim][data-id="${id}"]`);
}

async function refreshQueue(page, id) {
  await page.locator('[data-panel=courier] [data-refresh]').click();
  await claimButton(page, id).waitFor();
}

async function checkHistory(sender, id, expected, { address, refresh = false, leaveOpen = false } = {}) {
  let control = sender.locator('#modal-refresh');
  if (!refresh) {
    control = sender.locator(`#sender-list [data-open="${id}"]`);
    if (!(await control.isVisible())) await sender.locator('[data-panel=sender] [data-refresh]').click();
  }
  const response = await clickAndWait(sender, control, `/deliveries/${id}/history`, 'GET');
  assert.equal(response.status(), 200);
  assert.deepEqual((await response.json()).map((event) => event.status), expected);
  await sender.locator('#modal').waitFor();
  if (address) assert.ok((await sender.locator('#modal-body').textContent()).includes(address));
  await sender.locator('#modal .timeline li').nth(expected.length - 1).waitFor();
  assert.equal(await sender.locator('#modal .timeline li').count(), expected.length);
  if (!leaveOpen) await sender.locator('#modal-close').click();
}

async function raceClaims(sender, couriers) {
  const delivery = await newDelivery(sender, 'Race');
  const id = delivery.id;
  const path = `/deliveries/${id}/claim`;
  await checkHistory(sender, id, ['CREATED'], { leaveOpen: true });
  await Promise.all(couriers.map((page) => refreshQueue(page, id)));
  const results = await Promise.all(couriers.map((page) => clickAndWait(page, claimButton(page, id), path)));
  assert.deepEqual(results.map((response) => response.status()).sort(), [200, 409]);
  const winner = couriers[results.findIndex((response) => response.status() === 200)];
  const loser = couriers[results.findIndex((response) => response.status() === 409)];
  await loser.locator('#toasts').getByText(/already claimed|no longer available|state has changed/i).waitFor();
  const pickup = await clickAndWait(winner, winner.locator(`#jobs-list [data-action=pickup][data-id="${id}"]`), `/deliveries/${id}/pickup`);
  assert.equal(pickup.status(), 200);
  assert.equal((await pickup.json()).status, 'PICKED_UP');
  const dropoff = await clickAndWait(winner, winner.locator(`#jobs-list [data-action=complete][data-id="${id}"]`), `/deliveries/${id}/complete`);
  assert.equal(dropoff.status(), 200);
  assert.equal((await dropoff.json()).status, 'DELIVERED');
  await checkHistory(sender, id, stages, { refresh: true });
  console.log('Delivery lifecycle, modal refresh, and competing courier claims passed (200 and 409).');
}

async function retryWrites(sender, courier) {
  const pickup = await enterDelivery(sender, 'Retry');
  const created = await loseCommittedResponse(sender, createButton(sender), '/deliveries', 201);
  const retryCreate = sender.getByRole('button', { name: 'Retry delivery', exact: true });
  await retryCreate.waitFor();
  await sender.reload();
  await retryCreate.waitFor();
  assert.equal(await sender.locator('#pickup').inputValue(), pickup);
  assert.ok(await sender.locator('#pickup').evaluate((element) => element.readOnly));
  const delivery = await retry(sender, retryCreate, '/deliveries', 201, created);
  const id = delivery.id;
  await checkHistory(sender, id, ['CREATED'], { address: pickup });
  assert.equal(await sender.locator('#sender-list .route').filter({ hasText: pickup }).count(), 1);

  await refreshQueue(courier, id);
  const path = `/deliveries/${id}/claim`;
  const claimed = await loseCommittedResponse(courier, claimButton(courier, id), path, 200);
  await courier.reload();
  const pending = courier.locator(`#pending-transitions [data-action=claim][data-id="${id}"]`);
  const result = await retry(courier, pending, path, 200, claimed);
  assert.equal(result.status, 'ASSIGNED');
  await courier.locator(`#jobs-list [data-action=pickup][data-id="${id}"]`).waitFor();
  await checkHistory(sender, id, ['CREATED', 'ASSIGNED'], { address: pickup });
  console.log('Committed create and claim replays reused their keys and produced no duplicate events.');
  return { id, pickup };
}

async function rejectStaleDelivery(page, { id, pickup }) {
  const url = origin + `/deliveries/${id}/history`;
  const previous = await page.locator('#user-email').textContent();
  let captured;
  let failed;
  let deliver;
  let finished;
  const received = new Promise((resolve, reject) => { captured = resolve; failed = reject; });
  const hold = new Promise((resolve) => { deliver = resolve; });
  const released = new Promise((resolve) => { finished = resolve; });
  const handler = async (route) => {
    try {
      const response = await route.fetch({ timeout });
      assert.equal(response.status(), 200, 'The old account could read its own history');
      captured();
      await hold;
      // Aborting the old request on sign-out also satisfies the privacy condition.
      await route.fulfill({ response }).catch(() => {});
    } catch (error) {
      failed(error);
      await route.abort('failed').catch(() => {});
    } finally {
      finished();
    }
  };
  await page.route(url, handler, { times: 1 });
  const deadline = setTimeout(() => failed(new Error('Old history request was not held')), timeout);
  try {
    await Promise.all([received, page.locator(`#sender-list [data-open="${id}"]`).click()]);
    await page.locator('#logout').click();
    const next = await registerSender(page, false);
    assert.notEqual(next, previous);
    deliver();
    await released;
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    assert.equal(await page.locator('#modal').isVisible(), false);
    assert.equal(await page.locator('#sender-list').getByText(pickup, { exact: false }).count(), 0);
    assert.ok(!(await page.locator('#modal-body').textContent()).includes(pickup));
    console.log('A delayed history response did not disclose old account data after switching senders.');
  } finally {
    clearTimeout(deadline);
    deliver();
    await page.unroute(url, handler);
  }
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CITYPARCEL_BROWSER });
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()));
  const [sender, firstCourier, secondCourier] = await Promise.all(contexts.map((context) => context.newPage()));
  const errors = [];
  for (const page of [sender, firstCourier, secondCourier]) {
    page.setDefaultTimeout(timeout);
    page.on('pageerror', (error) => errors.push(error.message));
  }
  try {
    const landing = await sender.goto(origin + '/');
    assert.equal(landing.status(), 200);
    assert.equal(new URL(sender.url()).pathname, '/ui/');
    await Promise.all([
      registerSender(sender), demoSignIn(firstCourier, 'courier1'), demoSignIn(secondCourier, 'courier2'),
    ]);
    await raceClaims(sender, [firstCourier, secondCourier]);
    await rejectStaleDelivery(sender, await retryWrites(sender, firstCourier));
    assert.deepEqual(errors, [], 'JavaScript errors in the web client');
    console.log('Browser smoke suite passed with three independent Chromium profiles.');
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
