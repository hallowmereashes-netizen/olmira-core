import type { ProviderDescriptor } from "../contracts.js";
import { ServerSideProviderSkeleton } from "./base-skeleton.js";

export class HiggsfieldProvider extends ServerSideProviderSkeleton {
  readonly descriptor: ProviderDescriptor = {
    name: "higgsfield",
    capabilities: ["image-generation", "video-generation"],
    billable: true,
  };

  static fromServerEnvironment(environment: Readonly<Record<string, string | undefined>>): HiggsfieldProvider {
    return new HiggsfieldProvider(environment.HIGGSFIELD_API_KEY);
  }
}
