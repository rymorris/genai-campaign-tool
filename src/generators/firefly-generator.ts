import https from "https";
import { ImageGenerator } from "./image-generator.interface";
import { Config } from "../schema/config";

// Raised when OAuth credentials are missing or rejected by Adobe IMS.
// pipeline.ts catches this to trigger the DALL-E fallback.
export class FireflyAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FireflyAuthError";
  }
}

// Thin wrapper around the Firefly Services REST API.
// Implements the ImageGenerator strategy interface so pipeline.ts
// can call generate() without knowing which provider is active.
export class FireflyGenerator implements ImageGenerator {
  readonly name = "firefly";

  private readonly clientId:     string;
  private readonly clientSecret: string;
  private cachedToken:     string | null = null;
  private tokenExpiresAt:  number = 0;

  constructor(config: Config) {
    if (!config.fireflyClientId || !config.fireflyClientSecret) {
      throw new FireflyAuthError(
        "FIREFLY_CLIENT_ID and FIREFLY_CLIENT_SECRET are required to use the Firefly generator"
      );
    }
    this.clientId     = config.fireflyClientId;
    this.clientSecret = config.fireflyClientSecret;
  }

  // Returns a valid bearer token, refreshing from Adobe IMS if needed.
  private async getToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.cachedToken;
    }

    const body = new URLSearchParams({
      grant_type:    "client_credentials",
      client_id:     this.clientId,
      client_secret: this.clientSecret,
      scope:         "openid,AdobeID,firefly_enterprise,firefly_api",
    }).toString();

    const data = await this.post<{ access_token: string; expires_in: number }>(
      "ims-na1.adobelogin.com",
      "/ims/token/v3",
      body,
      { "Content-Type": "application/x-www-form-urlencoded" }
    );

    if (!data.access_token) {
      throw new FireflyAuthError("Adobe IMS did not return an access token");
    }

    this.cachedToken    = data.access_token;
    this.tokenExpiresAt = Date.now() + data.expires_in * 1000;
    return this.cachedToken;
  }

  // Generates a single image and returns its raw bytes.
  async generate(prompt: string, width: number, height: number): Promise<Buffer> {
    const token = await this.getToken();

    const requestBody = JSON.stringify({
      numVariations: 1,
      prompt,
      size: { width, height },
      // Explicitly request no text in the image — belt-and-suspenders alongside
      // the constraint already baked into the visual prompt by prompt-builder.ts.
      contentClass: "photo",
    });

    const data = await this.post<{
      outputs: Array<{ image: { url: string } }>;
    }>(
      "firefly-api.adobe.io",
      "/v3/images/generate",
      requestBody,
      {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${token}`,
        "x-api-key":     this.clientId,
      }
    );

    if (!data.outputs?.[0]?.image?.url) {
      throw new Error(
        "Firefly /v3/images/generate returned no image URL. " +
        `Response structure: ${JSON.stringify(data).slice(0, 200)}. ` +
        "Check that your Firefly scope includes 'firefly_api' and the prompt is within content policy."
      );
    }

    return this.downloadBuffer(data.outputs[0].image.url);
  }

  // Calls the Firefly expand endpoint to fill canvas space added to a 1:1 image.
  // Used by image-expander.ts when the 1:1 base is padded with white space
  // before being sent here for outpainting.
  async expand(imageBuffer: Buffer, width: number, height: number): Promise<Buffer> {
    const token   = await this.getToken();
    const base64  = imageBuffer.toString("base64");

    const requestBody = JSON.stringify({
      image:  { source: { dataUrl: `data:image/jpeg;base64,${base64}` } },
      size:   { width, height },
    });

    const data = await this.post<{
      outputs: Array<{ image: { url: string } }>;
    }>(
      "firefly-api.adobe.io",
      "/v2/images/expand",
      requestBody,
      {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${token}`,
        "x-api-key":     this.clientId,
      }
    );

    if (!data.outputs?.[0]?.image?.url) {
      throw new Error(
        `Firefly /v2/images/expand returned no image URL for size ${width}x${height}. ` +
        `Response structure: ${JSON.stringify(data).slice(0, 200)}.`
      );
    }

    return this.downloadBuffer(data.outputs[0].image.url);
  }

  // Generic HTTPS POST helper — avoids a heavyweight HTTP library dependency.
  private post<T>(
    hostname: string,
    path: string,
    body: string,
    headers: Record<string, string>
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        { hostname, path, method: "POST", headers: { ...headers, "Content-Length": Buffer.byteLength(body) } },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString();
            if (res.statusCode === 401 || res.statusCode === 403) {
              reject(new FireflyAuthError(`Firefly auth failed (HTTP ${res.statusCode}): ${text}`));
            } else if (!res.statusCode || res.statusCode >= 400) {
              reject(new Error(`Firefly API error (HTTP ${res.statusCode}): ${text}`));
            } else {
              try { resolve(JSON.parse(text) as T); }
              catch { reject(new Error(`Firefly returned non-JSON: ${text}`)); }
            }
          });
        }
      );
      req.on("error", reject);
      req.write(body);
      req.end();
    });
  }

  // Downloads a URL and returns its contents as a Buffer.
  private downloadBuffer(url: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      https.get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve(Buffer.concat(chunks)));
      }).on("error", reject);
    });
  }
}
