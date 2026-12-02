// Офлайн-тест шару ключів (Credentials): без зовнішньої мережі й справжніх ключів.
// Провайдер DeepSeek спрямовується на локальний HTTP-сервер, який записує заголовки.
// Запуск: npm run test:unit
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { inspect } from "node:util";

import AIClient, { Credentials, Plugin } from "../../src/index.js";
import DeepSeekProvider from "../../src/providers/DeepSeekProvider.js";
import GoogleProvider from "../../src/providers/GoogleProvider.js";

const models = {
    ds: { provider: "deepseek", apiModel: "deepseek-test", maxTokens: 16 },
    gfree: { provider: "google", apiModel: "g", apiTier: "free", maxTokens: 16 },
    gpaid: { provider: "google", apiModel: "g", apiTier: "paid", maxTokens: 16 }
};
const httpCfg = { timeout: 5000, retries: 0, retryDelay: 0 };

const ENV = ["DEEPSEEK_API_KEY", "GEMINI_API_KEY_FREE", "GEMINI_API_KEY_PAID"];
const savedEnv = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));

let server, seen;
const baseUrlDescriptor = Object.getOwnPropertyDescriptor(DeepSeekProvider.prototype, "baseUrl");

before(async () => {
    server = http.createServer((req, res) => {
        seen.push(req.headers.authorization);
        req.resume();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
            choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
        }));
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${server.address().port}`;
    Object.defineProperty(DeepSeekProvider.prototype, "baseUrl", { get: () => url, configurable: true });
});

after(() => {
    Object.defineProperty(DeepSeekProvider.prototype, "baseUrl", baseUrlDescriptor);
    for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    server.close();
});

beforeEach(() => {
    seen = [];
    for (const k of ENV) delete process.env[k];
});

const ask = (client, model = "ds") => client.generate({ model, prompt: "hi" });

test("без credentials — ключ із process.env, як до 3.2.0", async () => {
    process.env.DEEPSEEK_API_KEY = "env-key";
    await ask(new AIClient({ models, http: httpCfg }));
    assert.deepEqual(seen, ["Bearer env-key"]);
});

test("credentials-об'єкт має пріоритет над env", async () => {
    process.env.DEEPSEEK_API_KEY = "env-key";
    await ask(new AIClient({ models, http: httpCfg, credentials: { deepseek: "obj-key" } }));
    assert.deepEqual(seen, ["Bearer obj-key"]);
});

test("credentials-функція (async) отримує provider/model/tier", async () => {
    const calls = [];
    const client = new AIClient({
        models, http: httpCfg,
        credentials: async (t) => { calls.push(t); return "fn-key"; }
    });
    await ask(client);
    assert.deepEqual(seen, ["Bearer fn-key"]);
    assert.deepEqual(calls, [{ provider: "deepseek", model: "ds", tier: undefined }]);
});

test("Google: tier free/paid з об'єкта й з env", async () => {
    const creds = new Credentials({ google: { free: "gf", paid: "gp" } });
    assert.equal(await creds.resolve({ provider: "google", modelId: "gfree", model: models.gfree }), "gf");
    assert.equal(await creds.resolve({ provider: "google", modelId: "gpaid", model: models.gpaid }), "gp");

    process.env.GEMINI_API_KEY_FREE = "env-gf";
    process.env.GEMINI_API_KEY_PAID = "env-gp";
    const env = new Credentials();
    assert.equal(await env.resolve({ provider: "google", modelId: "gfree", model: models.gfree }), "env-gf");
    assert.equal(await env.resolve({ provider: "google", modelId: "gpaid", model: models.gpaid }), "env-gp");
});

test("відсутній ключ → AIError missing_api_key до мережевого запиту + події request:error", async () => {
    const events = [];
    const client = new AIClient({ models, http: httpCfg });
    client.on("request:error", (c) => events.push(c.error.code));
    await assert.rejects(ask(client), (e) => e.name === "AIError" && e.code === "missing_api_key"
        && e.provider === "deepseek" && e.model === "ds");
    assert.deepEqual(seen, []);
    assert.deepEqual(events, ["missing_api_key"]);
});

test("envFallback: false / предикат", async () => {
    process.env.DEEPSEEK_API_KEY = "env-key";
    const none = new AIClient({ models, http: httpCfg, credentials: () => undefined, envFallback: false });
    await assert.rejects(ask(none), { code: "missing_api_key" });

    const onlyDs = new AIClient({
        models, http: httpCfg, credentials: () => undefined,
        envFallback: ({ provider, model }) => provider === "deepseek" && model === "ds"
    });
    await ask(onlyDs);
    assert.deepEqual(seen, ["Bearer env-key"]);
});

test("withCredentials: свої ключі, без env за замовчуванням, плагіни успадковано, батько не змінюється", async () => {
    process.env.DEEPSEEK_API_KEY = "env-key";
    const parent = new AIClient({ models, http: httpCfg });
    const done = [];
    class Spy extends Plugin {
        install(client) { client.on("request:success", (c) => done.push(c.model)); }
    }
    parent.use(new Spy());

    const user = parent.withCredentials({ deepseek: "user-key" });
    await ask(user);
    await ask(parent);
    assert.deepEqual(seen, ["Bearer user-key", "Bearer env-key"]);
    assert.deepEqual(done, ["ds", "ds"]);

    // listener дочірнього клієнта не з'являється в батьківському
    user.on("request:success", () => done.push("child-only"));
    await ask(parent);
    assert.equal(done.filter((x) => x === "child-only").length, 0);

    // без ключа користувача ключ сервера НЕ підставляється
    await assert.rejects(ask(parent.withCredentials({})), { code: "missing_api_key" });
    await ask(parent.withCredentials({}, { envFallback: true }));
    assert.equal(seen.at(-1), "Bearer env-key");
});

test("ключ не потрапляє в config, context подій, JSON і inspect", async () => {
    const SECRET = "sk-very-secret-123";
    const contexts = [];
    const client = new AIClient({ models, http: httpCfg, credentials: { deepseek: SECRET } });
    client.on("request:finish", (c) => contexts.push(c));
    await ask(client);

    assert.equal(JSON.stringify(client.config).includes(SECRET), false);
    assert.equal(inspect(client, { depth: 10 }).includes(SECRET), false);
    const { raw, ...ctx } = contexts[0];
    assert.equal(JSON.stringify(ctx).includes(SECRET), false);

    const creds = new Credentials({ deepseek: SECRET });
    assert.equal(JSON.stringify({ creds }), '{"creds":"[Credentials]"}');
    assert.equal(inspect(creds).includes(SECRET), false);

    const provider = new GoogleProvider(models.gpaid, {}, { apiKey: SECRET });
    assert.equal(provider.buildHeaders()["x-goog-api-key"], SECRET);
    assert.equal(JSON.stringify(provider).includes(SECRET), false);
});

test("Credentials: зміна вихідного об'єкта не впливає; некоректні аргументи — TypeError", async () => {
    const src = { deepseek: "a-key" };
    const creds = new Credentials(src);
    src.deepseek = "changed";
    assert.equal(await creds.resolve({ provider: "deepseek", modelId: "ds", model: models.ds }), "a-key");
    assert.throws(() => new Credentials("sk-key"), TypeError);
    assert.throws(() => new Credentials(null, { envFallback: "yes" }), TypeError);
});
