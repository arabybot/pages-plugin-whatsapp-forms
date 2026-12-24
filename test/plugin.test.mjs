import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { answers, oneLine } from "../functions/_middleware.ts";

const SITE = "http://127.0.0.1:8788";
let received = [];
let refused = new Set();

// answers the way ArabyBot's API does
const api = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  const message = JSON.parse(body);
  const reply = (status, data) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(data));
  };
  if (request.headers.authorization !== "Bearer abk_test") {
    return reply(401, { success: false, error_code: "INVALID_KEY", message_en: "The API key is wrong or was revoked." });
  }
  if (refused.has(message.to)) return reply(422, { success: false, error_code: "BAD_PHONE", message_en: "Not a phone number." });
  received.push({ path: request.url, ...message });
  reply(200, { success: true, id: received.length, status: "accepted" });
});

let site;
let log = "";
before(async () => {
  api.listen(9797, "127.0.0.1");
  await once(api, "listening");
  const wrangler = ["wrangler", "pages", "dev", "public", "--port", "8788", "--ip", "127.0.0.1"];
  const bindings = ["--binding", "ARABYBOT_SEND_KEY=abk_test", "--binding", "API=http://127.0.0.1:9797"];
  site = spawn("npx", [...wrangler, ...bindings, "--compatibility-date=2026-12-01"], {
    cwd: new URL("./site/", import.meta.url),
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    detached: true,
  });
  for (const stream of [site.stdout, site.stderr]) stream.on("data", (data) => (log += data));
  for (let i = 0; i < 90; i++) {
    if (await fetch(SITE).then((r) => r.ok, () => false)) return;
    await sleep(1000);
  }
  throw new Error(`the site did not start\n${log}`);
});
after(() => {
  process.kill(-site.pid);
  api.close();
});
beforeEach(() => {
  received = [];
  refused = new Set();
});

const post = (path, fields, options = {}) =>
  fetch(SITE + path, { method: "POST", redirect: "manual", body: new URLSearchParams(fields), ...options });

test("the form on the page is made ready, and only that one", async () => {
  const html = await (await fetch(SITE)).text();
  assert.match(html, /<form data-whatsapp-form='Ask "us" &amp; others' method="POST">/);
  assert.match(html, /name="whatsapp-form" value="Ask &quot;us&quot; &amp;(amp;)? others"/);
  assert.match(html, /<form id="other" action="\/search"><input name="q"><\/form>/);
  assert.equal((await (await fetch(`${SITE}/notes.txt`)).text()).trim(), '<form data-whatsapp-form="no">');
});

test("a sent form becomes one message and the visitor goes on to the thanks page", async () => {
  const response = await post("/", { "whatsapp-form": "contact", "whatsapp-form-empty": "", name: "Sara", message: "Hello,\r\n\r\nis it   open?" });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), `${SITE}/thanks/`);
  assert.equal(received.length, 1);
  const { reference, ...message } = received[0];
  assert.deepEqual(message, {
    path: "/api/v1/messages/template",
    to: "201000000001",
    template: "new_form",
    language: "en",
    variables: ["contact", "name: Sara · message: Hello, is it open?"],
  });
  assert.match(reference, /^form-[0-9a-f]{40}$/);
});

test("a second click carries the same reference, another message does not", async () => {
  for (const name of ["Sara", "Sara", "Omar"]) await post("/", { "whatsapp-form": "contact", name });
  const [first, second, third] = received.map((message) => message.reference);
  assert.equal(first, second);
  assert.notEqual(first, third);
});

test("a robot that fills the hidden field is thanked and nothing is sent", async () => {
  const response = await post("/", { "whatsapp-form": "contact", "whatsapp-form-empty": "x", name: "Sara" });
  assert.equal(response.status, 303);
  assert.equal(received.length, 0);
});

test("two numbers, and one of them wrong", async () => {
  await post("/two/", { "whatsapp-form": "two", phone: "1" });
  assert.deepEqual(received.map((message) => message.to).sort(), ["201000000001", "201000000002"]);
  refused.add("201000000002");
  assert.equal((await post("/two/", { "whatsapp-form": "two", phone: "2" })).status, 200);
});

test("the site's own variables", async () => {
  await post("/own/", { "whatsapp-form": "own", phone: "0100 000 0000" });
  assert.deepEqual(received[0].variables, ["0100 000 0000"]);
});

test("a message that was refused is not called sent, and the log has no answers in it", async () => {
  const response = await post("/wrong-key/", { "whatsapp-form": "wrong-key", phone: "very private" });
  assert.equal(response.status, 502);
  assert.match(await response.text(), /did not get through/);
  await sleep(500);
  assert.match(log, /was not sent: INVALID_KEY/);
  assert.doesNotMatch(log, /very private/);
});

test("Turnstile: a solved challenge, a failed one and none at all", async () => {
  const token = { "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX" };
  assert.equal((await post("/passes/", { "whatsapp-form": "passes", phone: "1", ...token })).status, 200);
  assert.deepEqual(received.map((message) => message.variables), [["passes", "phone: 1"]]);
  assert.equal((await post("/passes/", { "whatsapp-form": "passes", phone: "2" })).status, 403);
  assert.equal((await post("/fails/", { "whatsapp-form": "fails", phone: "3", ...token })).status, 403);
  assert.equal(received.length, 1);
});

test("requests that are not ours reach the site's own functions with their body", async () => {
  assert.equal(await (await post("/api", { a: "1" })).text(), "own: a=1");
  const json = { headers: { "Content-Type": "application/json" }, body: '{"whatsapp-form":"x"}' };
  assert.equal(await (await post("/api", {}, json)).text(), 'own: {"whatsapp-form":"x"}');
  assert.equal(received.length, 0);
});

test("long answers, attached files and fields with the same name", () => {
  const form = new FormData();
  form.append("size", "S");
  form.append("size", "M");
  form.append("empty", "  ");
  form.append("photo", new File(["x"], "shop.jpg"));
  assert.equal(answers(form), "size: S, M · photo: [shop.jpg]");
  assert.equal(oneLine("  "), "-");
  assert.equal([...oneLine("🌿".repeat(800))].length, 700);
});
