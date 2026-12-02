import { inspect } from "node:util";
import AIError from "../errors/AIError.js";

/**
 * Змінні середовища, з яких ключі бралися до 3.2.0 (і беруться далі за замовчуванням).
 * Google: apiTier моделі "free" → GEMINI_API_KEY_FREE, інакше GEMINI_API_KEY_PAID.
 */
const ENV_KEYS = {

    anthropic: () => "ANTHROPIC_API_KEY",

    openai: () => "OPENAI_API_KEY",

    deepseek: () => "DEEPSEEK_API_KEY",

    google: (model) => model?.apiTier === "free"
        ? "GEMINI_API_KEY_FREE"
        : "GEMINI_API_KEY_PAID"

};

/** Тариф ключа: має значення лише для Google (free/paid), для решти — undefined */
const tierOf = (provider, model) =>
    provider === "google"
        ? (model?.apiTier === "free" ? "free" : "paid")
        : undefined;

/** Ключ провайдера з process.env (поведінка за замовчуванням) */
export function envApiKey(provider, model) {

    const name = ENV_KEYS[provider]?.(model);

    return name ? process.env[name] : undefined;

}

/**
 * Шар конфігурації ключів API.
 *
 * Ключ ніколи не передається в запиті generate(): його визначає клієнт перед викликом
 * провайдера. Джерело ключів:
 *
 *   - об'єкт   { anthropic: "sk-ant-…", google: { free: "…", paid: "…" } | "…" }
 *   - функція  ({ provider, model, tier }) => string | undefined | Promise<…>
 *              — для секрет-сховищ: ключ читається ліниво, у момент виклику,
 *                і ніде в клієнті не зберігається
 *   - null     — лише змінні середовища (як до 3.2.0)
 *
 * envFallback — чи дозволено, якщо джерело ключа не дало, взяти його з process.env:
 * true | false | ({ provider, model }) => boolean.
 */
export default class Credentials {

    #source;

    #envFallback;

    constructor(source = null, { envFallback = true } = {}) {

        if (source !== null && typeof source !== "object" && typeof source !== "function") {
            throw new TypeError("credentials must be an object, a function or null");
        }

        if (typeof envFallback !== "boolean" && typeof envFallback !== "function") {
            throw new TypeError("envFallback must be a boolean or a function");
        }

        // власна копія: зміна об'єкта ззовні не впливає на клієнт
        this.#source = source && typeof source === "object"
            ? Object.freeze({ ...source })
            : source;

        this.#envFallback = envFallback;

        Object.freeze(this);

    }

    /** Приводить значення опції credentials до екземпляра Credentials */
    static from(value, options) {

        return value instanceof Credentials
            ? value
            : new Credentials(value ?? null, options);

    }

    /**
     * @param {{ provider: string, modelId: string, model: object }} target
     * @returns {Promise<string>} ключ або AIError code="missing_api_key" (до будь-якого мережевого запиту)
     */
    async resolve({ provider, modelId, model }) {

        const tier = tierOf(provider, model);

        let key;

        if (typeof this.#source === "function") {

            key = await this.#source({ provider, model: modelId, tier });

        } else if (this.#source) {

            const value = this.#source[provider];

            key = value && typeof value === "object" ? value[tier] : value;

        }

        if (!isKey(key) && this.#allowEnv(provider, modelId)) {

            key = envApiKey(provider, model);

        }

        if (!isKey(key)) {

            throw new AIError({
                message: `No API key for provider "${provider}" (model "${modelId}")`,
                code: "missing_api_key",
                provider,
                model: modelId
            });

        }

        return key.trim();

    }

    #allowEnv(provider, modelId) {

        return typeof this.#envFallback === "function"
            ? Boolean(this.#envFallback({ provider, model: modelId }))
            : this.#envFallback;

    }

    // ключі не потрапляють у логи, JSON і console.log
    toJSON() {
        return "[Credentials]";
    }

    [inspect.custom]() {
        return "Credentials [redacted]";
    }

}

function isKey(value) {
    return typeof value === "string" && value.trim() !== "";
}
