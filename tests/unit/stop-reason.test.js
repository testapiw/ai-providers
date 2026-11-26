// Офлайн-тест нормалізації причини завершення: без мережі й API-ключів.
// Запуск: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";

import AnthropicProvider from "../../src/providers/AnthropicProvider.js";
import DeepSeekProvider from "../../src/providers/DeepSeekProvider.js";
import OpenAIProvider from "../../src/providers/OpenAIProvider.js";
import GoogleProvider from "../../src/providers/GoogleProvider.js";
import { normalizeStopReason, STOP_REASONS } from "../../src/index.js";

const model = { apiModel: "test", maxTokens: 100 };
const parse = (Provider, body) => new Provider(model, {}).parseResponse({ status: 200, body });

test("Anthropic: stop_reason → stopReason", () => {
    const cases = {
        end_turn: "end",
        stop_sequence: "end",
        max_tokens: "length",
        model_context_window_exceeded: "length",
        refusal: "refusal",
        tool_use: "tool",
        pause_turn: "paused"
    };
    for (const [raw, expected] of Object.entries(cases)) {
        const r = parse(AnthropicProvider, { content: [{ type: "text", text: "x" }], stop_reason: raw });
        assert.equal(r.finishReason, raw);
        assert.equal(r.stopReason, expected, raw);
        assert.equal(r.truncated, expected === "length", raw);
    }
});

test("Anthropic: thinking-блоки не потрапляють у текст", () => {
    const r = parse(AnthropicProvider, {
        content: [{ type: "thinking", thinking: "" }, { type: "text", text: "відповідь" }],
        stop_reason: "end_turn"
    });
    assert.equal(r.text, "відповідь");
});

test("DeepSeek: finish_reason → stopReason", () => {
    const cases = { stop: "end", length: "length", content_filter: "content_filter", tool_calls: "tool", insufficient_system_resource: "error" };
    for (const [raw, expected] of Object.entries(cases)) {
        const r = parse(DeepSeekProvider, { choices: [{ message: { content: "x" }, finish_reason: raw }] });
        assert.equal(r.stopReason, expected, raw);
        assert.equal(r.truncated, expected === "length", raw);
    }
});

test("OpenAI Responses: status / incomplete_details → stopReason", () => {
    const out = [{ type: "message", content: [{ type: "output_text", text: "x" }] }];
    assert.equal(parse(OpenAIProvider, { output: out, status: "completed" }).stopReason, "end");
    const cut = parse(OpenAIProvider, { output: out, status: "incomplete", incomplete_details: { reason: "max_output_tokens" } });
    assert.equal(cut.stopReason, "length");
    assert.equal(cut.truncated, true);
    assert.equal(parse(OpenAIProvider, { output: out, status: "incomplete", incomplete_details: { reason: "content_filter" } }).stopReason, "content_filter");
});

test("Google Interactions: status → stopReason", () => {
    const steps = [{ type: "model_output", content: [{ type: "text", text: "x" }] }];
    const cases = { completed: "end", incomplete: "length", requires_action: "tool", cancelled: "cancelled", failed: "error" };
    for (const [raw, expected] of Object.entries(cases)) {
        assert.equal(parse(GoogleProvider, { steps, status: raw }).stopReason, expected, raw);
    }
});

test("Нерозпізнане або відсутнє значення → unknown, не truncated", () => {
    assert.deepEqual(normalizeStopReason("anthropic", "something_new"), { stopReason: "unknown", truncated: false });
    assert.deepEqual(normalizeStopReason("deepseek", null), { stopReason: "unknown", truncated: false });
    assert.deepEqual(normalizeStopReason("nope", "stop"), { stopReason: "unknown", truncated: false });
    assert.equal(normalizeStopReason("anthropic", "MAX_TOKENS").stopReason, "length");
});

test("Усі значення з мапи входять до STOP_REASONS", () => {
    for (const p of ["anthropic", "deepseek", "openai", "google"]) {
        for (const raw of ["end_turn", "max_tokens", "stop", "length", "completed", "incomplete", "failed"]) {
            assert.ok(STOP_REASONS.includes(normalizeStopReason(p, raw).stopReason));
        }
    }
});
