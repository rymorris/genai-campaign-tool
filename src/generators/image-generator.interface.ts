// Strategy interface for image generation providers.
// Both FireflyGenerator and DallEGenerator implement this contract,
// allowing pipeline.ts to call generator.generate() without knowing
// which provider is active.
export interface ImageGenerator {
  readonly name: string;
  generate(prompt: string, width: number, height: number): Promise<Buffer>;
}
