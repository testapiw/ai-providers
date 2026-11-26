/**
 * Нормалізація причини завершення генерації.
 *
 * Кожен провайдер повертає власне значення (`max_tokens`, `length`,
 * `incomplete`, `max_output_tokens`…), тому споживачу доводилося знати їх усі,
 * щоб, наприклад, виявити обрізану відповідь. Тут вони зводяться до єдиного
 * набору значень `stopReason`; сире значення лишається у `finishReason`.
 *
 * stopReason:
 *   "end"            — модель завершила відповідь (або спрацював stop-sequence)
 *   "length"         — відповідь обрізано лімітом токенів / контекстного вікна
 *   "refusal"        — модель відмовилася відповідати (safety-класифікатор)
 *   "content_filter" — відповідь заблоковано фільтром вмісту провайдера
 *   "tool"           — модель зупинилась, щоб викликати інструмент / чекає дії
 *   "paused"         — довгий хід призупинено, його можна продовжити (Anthropic pause_turn)
 *   "cancelled"      — генерацію скасовано
 *   "error"          — генерація завершилась помилкою на боці провайдера
 *   "unknown"        — значення не розпізнано (сире значення — у finishReason)
 */

export const STOP_REASONS = Object.freeze([
    "end",
    "length",
    "refusal",
    "content_filter",
    "tool",
    "paused",
    "cancelled",
    "error",
    "unknown"
]);

const MAP = {

    anthropic: {
        end_turn: "end",
        stop_sequence: "end",
        max_tokens: "length",
        model_context_window_exceeded: "length",
        refusal: "refusal",
        tool_use: "tool",
        pause_turn: "paused"
    },

    // Chat Completions (DeepSeek)
    deepseek: {
        stop: "end",
        length: "length",
        content_filter: "content_filter",
        tool_calls: "tool",
        insufficient_system_resource: "error"
    },

    // Responses API: completed | incomplete (+ incomplete_details.reason) | failed | cancelled
    openai: {
        completed: "end",
        max_output_tokens: "length",
        content_filter: "content_filter",
        incomplete: "length",
        failed: "error",
        cancelled: "cancelled"
    },

    // Interactions API: completed | incomplete | requires_action | cancelled | failed
    google: {
        completed: "end",
        incomplete: "length",
        requires_action: "tool",
        cancelled: "cancelled",
        failed: "error"
    }

};

/**
 * @param {string} provider  anthropic | openai | google | deepseek
 * @param {string|null} raw  сире значення finishReason від провайдера
 * @returns {{ stopReason: string, truncated: boolean }}
 */
export function normalizeStopReason(provider, raw) {

    if (raw == null || raw === "") {

        return { stopReason: "unknown", truncated: false };

    }

    const key = String(raw).toLowerCase();

    const stopReason =
        MAP[provider]?.[key] ??
        "unknown";

    return {

        stopReason,

        truncated: stopReason === "length"

    };

}
