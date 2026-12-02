import HttpClient from "../core/HttpClient.js";
import { normalizeStopReason } from "../utils/stopReason.js";
import { envApiKey } from "../core/Credentials.js";

export default class BaseProvider {

    // приватне поле: ключ не видно в JSON.stringify / console.log екземпляра
    #apiKey;

    /**
     * @param {object} model
     * @param {object} http
     * @param {{apiKey?: string}} [options]  ключ від шару Credentials (AIClient);
     *        без нього — ключ провайдера з process.env
     */
    constructor(model, http, { apiKey } = {}) {

        this.model = model;

        this.http = new HttpClient(http);

        this.#apiKey = apiKey;

    }

    get apiKey() {

        return this.#apiKey ?? envApiKey(this.constructor.provider, this.model);

    }

    get baseUrl() {
        throw new Error("baseUrl not implemented");
    }

    buildUrl() {
        throw new Error("buildUrl() not implemented");
    }

    buildHeaders() {
        return {};
    }

    buildBody() {
        throw new Error("buildBody() not implemented");
    }

    parseResponse() {
        throw new Error("parseResponse() not implemented");
    }

    async generate(request) {

        const response = await this.http.post(

            this.buildUrl(request),

            {

                headers: this.buildHeaders(request),

                body: this.buildBody(request)

            }

        );

        return this.parseResponse(response);

    }

    result({

        status = "",

        text = "",

        usage = {},

        finishReason = null,

        retries = 0,

        metadata = {},

        raw = null

    }) {

        // єдина причина завершення для всіх провайдерів; сире значення — у finishReason
        const { stopReason, truncated } = normalizeStopReason(

            this.constructor.provider,

            finishReason

        );

        return {
            
            status,

            text,

            usage: {

                promptTokens:

                    usage.promptTokens ?? 0,

                completionTokens:

                    usage.completionTokens ?? 0,

                totalTokens:

                    usage.totalTokens ?? 0,

                reasoningTokens:

                    usage.reasoningTokens ?? 0,

                cachedTokens:

                    usage.cachedTokens ?? 0,

                cacheWriteTokens:

                    usage.cacheWriteTokens ?? 0

            },

            finishReason,

            stopReason,

            truncated,

            retries,

            metadata,

            raw

        };

    }

}
