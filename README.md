# Creative Automation Pipeline

A GenAI-powered CLI tool that turns a campaign brief into composited social ad creatives — three aspect ratios, per product, with campaign copy overlaid and brand compliance checked.

Built for Adobe's Creative Cloud ecosystem with **Adobe Firefly** as the primary image generation provider and **gpt-image-1-mini** as a fallback.

---

## Quick Start

### 1. Configure API keys

Copy the example env file and fill in your keys:

```bash
cp .env.example .env
```

| Variable | Required | Purpose |
|----------|----------|---------|
| `OPENAI_API_KEY` | Yes | GPT-4o mini for prompt engineering and legal checks; gpt-image-1-mini for image generation |
| `GOOGLE_API_KEY` | No | Gemini Vision — bounding box detection for smart text placement |
| `FIREFLY_CLIENT_ID` | No | Adobe Firefly — primary image generator (falls back to DALL-E when absent) |
| `FIREFLY_CLIENT_SECRET` | No | Adobe Firefly OAuth |

#### Getting an OpenAI API key

1. Create an account at [platform.openai.com](https://platform.openai.com)
2. Add a payment method under **Settings → Billing** — API access (including GPT-4o mini and gpt-image-1-mini) requires a paid account
3. Generate a key at **API keys → Create new secret key**
4. GPT-4o mini and gpt-image-1-mini are available to all accounts with active billing — no separate enablement needed

#### Getting a Google API key (optional)

The pipeline uses Gemini Vision to detect where the product sits in the image and place text in the open space. Without this key the compositor falls back to a safe default position (bottom third).

1. Go to [Google AI Studio](https://aistudio.google.com/apikey)
2. Click **Create API key** — no Google Cloud project or billing required for development use
3. If you prefer Google Cloud Console: enable the **Generative Language API** under APIs & Services, then create a key under **Credentials**

#### Getting Adobe Firefly credentials (optional)

Firefly credentials require Adobe enterprise access (client credentials grant). The pipeline runs fully without them using gpt-image-1-mini.

---

### 2. Install dependencies

```bash
# CLI tool
npm install

# Dashboard (optional)
cd web && npm install && cd ..
```

### 3. Run the pipeline

```bash
npx ts-node src/index.ts run --brief input/Campaign.yaml
```

Or validate your brief without making any API calls:

```bash
npx ts-node src/index.ts run --brief input/Campaign.yaml --dry-run
```

### 4. Review creatives in the dashboard (optional)

After a pipeline run, open the Next.js dashboard to browse generated images:

```bash
cd web && npm run dev
# → http://localhost:3001
```

The dashboard shows the run report summary and a per-product image gallery with all three aspect ratio variants side by side.

---

## CLI Flags

```
npx ts-node src/index.ts run [options]

Options:
  --brief <path>     Path to JSON or YAML campaign brief  [required]
  --assets <path>    Directory containing existing product images  [default: ./input/assets]
  --output <path>    Directory for generated creatives  [default: ./output]
  --dry-run          Validate inputs, print plan, exit — no API calls
  --skip-expand      Only generate the 1:1 base image, skip ratio expansion
  --no-validate      Skip the Gemini Vision validation step
```

---

## Campaign Brief Format

Briefs are accepted as **YAML** (preferred) or **JSON**.

```yaml
products:
  - id: "hydro-boost-serum"        # used as folder name in output — lowercase slug only
    name: "HydroBoost Serum"
    description: "Lightweight daily moisturizing serum with hyaluronic acid and vitamin B5."

  - id: "glow-spf50"
    name: "Glow SPF 50 Sunscreen"
    description: "Tinted mineral sunscreen with SPF 50 and vitamin C."

region: "North America"
locales:
  - "en-US"
  - "fr-CA"
audience: "Women 25-40 interested in clean beauty and science-backed skincare"
message: "Unlock your best skin this summer"
brandTone: "warm, confident, and science-backed"
```

**Validation rules:**
- At least 2 products required
- `id` must be a lowercase slug (`a-z`, `0-9`, `-`)
- `message` is checked against prohibited words before any API call
- `region`, `audience`, `message`, and `locales` are all required (`locales` defaults to `["en-US"]` if omitted)

---

## Asset Reuse

Place existing product images in the `--assets` directory (default: `./input/assets`). The pipeline matches files by **filename stem** to product IDs:

```
input/assets/
  hydro-boost-serum.jpg    ← matched to product id "hydro-boost-serum"
  glow-spf50.png           ← matched to product id "glow-spf50"
```

Matched assets skip image generation entirely and are used as the base for compositing.

---

## Output Structure

```
output/
├── hydro-boost-serum/
│   ├── en-US/
│   │   ├── 1x1/final.jpg      ← 1024×1024
│   │   ├── 9x16/final.jpg     ← 1024×1536
│   │   └── 16x9/final.jpg     ← 1536×1024
│   ├── fr-CA/
│   │   ├── 1x1/final.jpg
│   │   ├── 9x16/final.jpg
│   │   └── 16x9/final.jpg
│   └── manifest.json
├── glow-spf50/
│   ├── en-US/
│   │   └── ...
│   ├── fr-CA/
│   │   └── ...
│   └── manifest.json
└── run_report.json
```

---

## Design Decisions

### 1. Text is never in AI-generated images

All typography — campaign message, product name — is added post-generation by the compositor using Sharp's SVG overlay. This gives precise control over font, size, alignment, and localization without fighting image model behavior. It also means the same generated image can be composited with different copy for different locales without re-generation.

### 2. Generate 1:1 first, then expand

The square base image is the most compositionally stable output from diffusion models. The pipeline generates 1:1 first, then expands to 16:9 and 9:16 using:

- **Firefly expand** (primary) — outpaints intelligently from the original
- **Sharp canvas pad → gpt-image-1-mini outpaint** (fallback) — pads white space in ONE direction (left for landscape, above for portrait), then uses the edit endpoint to fill the new region. One-direction padding keeps the product composition intact and gives the model an unambiguous region to fill.

### 3. Strategy pattern for image generators

`ImageGenerator` is a TypeScript interface. `FireflyGenerator` and `DallEGenerator` both implement it. `pipeline.ts` calls `generator.generate()` without knowing which provider is active — the selection happens once at startup in `selectGenerator()`. Adding a new provider (e.g. Stable Diffusion) means implementing the interface, not modifying the orchestration.

### 4. Two-stage legal content check

The campaign message goes through two checks before any generation:

1. **Fuzzy match** (Fuse.js, local, zero API cost) — catches misspellings and partial matches of prohibited words
2. **LLM contextual check** (GPT-4o mini) — only runs if the fuzzy check passes; catches implied claims, regional sensitivities, and misleading language that exact matching misses

### 5. Bounding box-guided text placement

Gemini Vision identifies where the product sits in the image. The compositor places campaign text in the region with the most vertical open space above or below the product, preventing text from obscuring the hero subject. WCAG AA contrast (≥4.5:1) is enforced by sampling the background color in the text region and selecting between the brand colors and a black/white fallback. When `GOOGLE_API_KEY` is absent the compositor falls back to placing text in the bottom third of the image.

### 6. Explicit linear orchestration

`pipeline.ts` is a sequential for-loop with no event bus, no agent framework, and no hidden branching. Every stage is visible in order. This trades flexibility for readability — the entire pipeline flow is understandable in a single file.

---

## Assumptions and Limitations

- **Firefly enterprise credentials** are required for the Firefly generation path. The tool is fully functional without them using gpt-image-1-mini.
- **Font rendering** uses system fonts via SVG (Inter, Helvetica, Arial fallback chain). Non-Latin scripts (Arabic RTL, CJK) may need a bundled font for correct rendering.
- **Legal check prohibited word list** (`src/schema/config.ts`) is a starter list. Production deployments would pull from a managed compliance service.
- **Brand color check** uses average pixel sampling, which is a heuristic. A production system would use more sophisticated color dominance analysis.
