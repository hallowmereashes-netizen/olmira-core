import type { ProviderDescriptor, VoiceGenerationInput } from "../contracts.js";
import { ServerSideProviderSkeleton } from "./base-skeleton.js";

export interface ElevenLabsVoiceRequestMapping {
  text: string;
  voiceId: string;
  outputFormat?: string;
  voiceSettings?: Readonly<Record<string, number | boolean>>;
}

export const mapElevenLabsVoiceRequest = (
  input: VoiceGenerationInput,
): ElevenLabsVoiceRequestMapping => ({
  text: input.text,
  voiceId: input.voiceId,
  outputFormat: input.outputFormat,
  voiceSettings: input.voiceSettings,
});

export class ElevenLabsProvider extends ServerSideProviderSkeleton {
  readonly descriptor: ProviderDescriptor = {
    name: "elevenlabs",
    capabilities: ["voice-generation"],
    billable: true,
  };

  static fromServerEnvironment(environment: Readonly<Record<string, string | undefined>>): ElevenLabsProvider {
    return new ElevenLabsProvider(environment.ELEVENLABS_API_KEY);
  }
}
