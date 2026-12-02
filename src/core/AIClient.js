import EventEmitter from "./EventEmitter.js";
import ProviderFactory from "./ProviderFactory.js";
import Plugin from "./Plugin.js";
import Credentials from "./Credentials.js";

export default class AIClient extends EventEmitter {

    #credentials;

    /**
     * @param {object} config
     * @param {object} config.models          каталог моделей
     * @param {object} [config.http]          timeout / retries / retryDelay
     * @param {object|Function|Credentials} [config.credentials]
     *        джерело ключів API (див. Credentials); за замовчуванням — process.env
     * @param {boolean|Function} [config.envFallback=true]
     *        чи брати ключ із process.env, якщо джерело його не дало
     */
    constructor(config) {

        super();

        // ключі не зберігаються в публічному this.config
        const { credentials, envFallback = true, ...rest } = config;

        this.config = rest;

        this._models = config.models.models ?? config.models;

        this.#credentials = Credentials.from(credentials, { envFallback });

    }

    /**
     * Клієнт з іншим джерелом ключів (наприклад, ключі конкретного користувача).
     * Каталог моделей, http-налаштування й уже встановлені плагіни спільні з батьківським.
     * За замовчуванням ключі сервера з process.env НЕ використовуються — щоб відсутній
     * ключ користувача не підмінявся непомітно ключем сервера.
     */
    withCredentials(credentials, { envFallback = false } = {}) {

        const child = new AIClient({
            ...this.config,
            models: this._models,
            credentials,
            envFallback
        });

        for (const [event, listeners] of this.events) {
            child.events.set(event, [...listeners]);
        }

        return child;

    }

    get models() {

        return this._models;

    }

    async generate(request) {

        const started = Date.now();

        const model = this._models[request.model];

        if (!model) {

            throw new Error(
                `Unknown model "${request.model}"`
            );

        }

        // перевірка провайдера — як і раніше, до подій request:*
        ProviderFactory.providerFor(model);

        const payload = {

            ...request,

            temperature:

                request.temperature ??

                model.temperature,

            maxTokens:

                request.maxTokens ??

                model.maxTokens

        };

        const context = {

            provider: model.provider,

            model: request.model,

            request: payload

        };

        await this.emit(

            "request:start",

            context

        );

        try {

            // ключ визначається тут, а не в запиті: request/context його не містять
            const apiKey = await this.#credentials.resolve({

                provider: model.provider,

                modelId: request.model,

                model

            });

            const provider = ProviderFactory.create(

                model,

                this.config.http,

                { apiKey }

            );

            const result = await provider.generate(

                payload

            );

            Object.assign(context, {

                success: true,

                status: result.status,

                text: result.text,

                usage: result.usage ?? {

                    promptTokens: 0,

                    completionTokens: 0,

                    totalTokens: 0

                },

                duration:

                    Date.now() - started,

                finishReason:

                    result.finishReason,

                stopReason:

                    result.stopReason,

                truncated:

                    result.truncated,

                raw: result.raw

            });

            await this.emit(

                "request:success",

                context

            );

            return context;

        }

        catch (error) {

            Object.assign(context, {

                success: false,

                status: error.status,

                duration:

                    Date.now() - started,

                error

            });

            this.#enrichError(

                error,

                model.provider,

                request.model,

                context.duration

            );

            await this.emit(

                "request:error",

                context

            );

            throw error;

        }

        finally {

            await this.emit(

                "request:finish",

                context

            );

        }

    }

    #enrichError(error, provider, model, duration) {

        if (!error || typeof error !== "object") {

            return;

        }

        // AIError має provider/model = "" за замовчуванням, тому ??= не спрацює
        if (!error.provider) {

            error.provider = provider;

        }

        if (!error.model) {

            error.model = model;

        }

        if (!error.duration) {

            error.duration = duration;

        }

    }

    plugins(...plugins) {

        for (const plugin of plugins.flat()) {

            this.use(plugin);

        }

        return this;

    }

    use(plugin) {

        this.#isPlugin(plugin);

        plugin.install(this);

        return this;

    }

    #isPlugin(plugin) {

        if (!(plugin instanceof Plugin)) {

            throw new TypeError(

                `${plugin?.constructor?.name ?? plugin} is not a Plugin`

            );

        }

    }
}