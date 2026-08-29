import type { Provider, ProviderCapability, ProviderName } from "./contracts.js";
import { ProviderError } from "./errors.js";

const keyFor = (provider: ProviderName, capability: ProviderCapability): string =>
  `${provider}:${capability}`;

export class ProviderRegistry {
  private readonly providers = new Map<string, Provider>();

  register(provider: Provider): void {
    const keys = provider.descriptor.capabilities.map((capability) =>
      keyFor(provider.descriptor.name, capability));
    if (keys.some((key) => this.providers.has(key))) {
      throw new ProviderError("PROVIDER_ALREADY_REGISTERED");
    }
    for (const capability of provider.descriptor.capabilities) {
      this.providers.set(keyFor(provider.descriptor.name, capability), provider);
    }
  }

  getProviderForCapability(capability: ProviderCapability, name: ProviderName): Provider {
    const provider = this.providers.get(keyFor(name, capability));
    if (!provider) throw new ProviderError("CAPABILITY_NOT_SUPPORTED");
    return provider;
  }
}
