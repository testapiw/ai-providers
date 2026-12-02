import GoogleProvider from "../providers/GoogleProvider.js";
import AnthropicProvider from "../providers/AnthropicProvider.js";
import DeepSeekProvider from "../providers/DeepSeekProvider.js";
import OpenAIProvider from "../providers/OpenAIProvider.js";

const providers = {

    google: GoogleProvider,

    anthropic: AnthropicProvider,

    deepseek: DeepSeekProvider,

    openai: OpenAIProvider

};

export default class ProviderFactory {

    /** Клас провайдера моделі або Error, якщо провайдер невідомий */
    static providerFor(model) {

        const Provider = providers[model.provider];

        if (!Provider) {

            throw new Error(
                `Provider "${model.provider}" not found`
            );

        }

        return Provider;

    }

    /**
     * @param {object} model
     * @param {object} config        http-налаштування
     * @param {{apiKey?: string}} [options]  ключ, визначений шаром Credentials;
     *        без нього — ключ із process.env (як до 3.2.0)
     */
    static create(model, config, options = {}) {

        const Provider = ProviderFactory.providerFor(model);

        return new Provider(

            model,

            config,

            options

        );

    }

}