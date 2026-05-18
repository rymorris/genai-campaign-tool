* creative-automation-pipeline/  
  * src/  
    * index.ts              \# CLI entry point (parses args, runs pipeline)  
    * pipeline.ts           \# Orchestrator: runs steps in sequence  
    * schema/	\# Zod schemas for CampaignBrief, env config  
      * campaign-brief.ts 	\#Campaign Brief (User-Facing Input)  
      * config.ts 	\#Pipeline Configuration (Environment & System)  
      * pipeline-run.ts 		\#Pipeline Metadata (Internal State)  
    * generators/  
      * prompt-builder.ts  
      * image-generator.interface.ts  \# Strategy interface  
      * firefly-generator.ts          \# Adobe Firefly implementation  
      * dall-e-generator.ts           \# OpenAI fallback  
    * compositor.ts         \# Sharp-based image compositing (resize, text, logo)  
      * Use bounding box detection for compositing  
    * validators/  
      * brand-compliance.ts  \# Logo presence, color check (heuristic)  
        * Logo presence: Pixelmatch  
        * Color check: Sharp stats  
      * legal-check.ts       \# LLM-based prohibited word scan  
    * reporter.ts           \# pino-based structured logging  
    * web/                  \# Optional Next.js dashboard  
      * (minimal app router pages)		  
  * input/                    \# Sample campaign briefs and assets  
    * Campaign.yaml  
    * assets/  
      * Logo.png  
      * Product-a-hero.png  
* output/                   \# Generated creatives (gitignored)  
* .env.example              \# Template for required env vars  
* package.json  
* tsconfig.json  
* README.md  
* demo-recording.mp4  
* 