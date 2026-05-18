

* # **Campaign Brief Input**

  * ### Upload Campaign Brief (JSON, YAML)

    * min. two unique product(s), Target region/market, Target audience, Campaign message

  * ### Validate Brief (log and err if any fail)

    * Check for valid JSON/YAML format

    * Product count (\>2)

    * Region/market (match to list)

    * Legal content Check for campaign message (prohibited words)

* # **Asset & Copy Pipeline**

  * ### Check existing assets for each product

    * Map by name or lookup

    * Check for min. 3 aspect ratios (e.g., 1:1, 9:16, 16:9)

  * ### Generate missing assets for each product

    * Firefly GenAI API preferred, fallback to Gemini GenAI

    * Send product information, target regions, target audiences, and campaign messages to an LLM to generate a visual & style prompt for GenAI creative.

    * Send complete context to GenAI API with Creative prompt (from LLM), product info, and target regions/audiences (do not send campaign message).

    * Generate a 1:1 aspect ratio image first. Send 1:1 image to Firefly Expand Image API to generate additional aspect ratios. For other GenAI systems lacking this feature: Add blank space to the canvas around the 1:1 image to create 9:16 and 16:9 ratios. Send these images to GenAI to expand the background into the blank space. Some GenAI platforms struggle or are not capable of making transparencies at this time. Prioritize GenAI models with good transparency support and have prompt add-ons for specific fallback models.

    * GenAI prompts must communicate that no text can be present in the image. Prompts must not include any headlines or taglines.

  * ### Validate Creative Assets

    * Send images through Gemini Image Understanding & Bounding Box Detection APIs

    * Check identified image contents against prohibited words and images (this could be improved with checking for semantic similarity \- which could also help validate image mood/tone against brand guidelines)

    * Check bounding box sizes for the product and identify if resizing is required to fit copy (This could be a good spot to use Firefly Expand Image to add more space based off of the bounding box location).

    * Store metadata from Image Understanding & Bounding Box responses. Log and store an overview of the run including errors.

  * ### Copy Localization

    * Check for a localized prohibited words list. If missing, build a prompt with the target region, audience, and prohibited words to be localized. Expressly state to look for contextual localizations to avoid, in addition to literal translations (LLama 3, Mistral, aya 23 recommended for localization/translation). Store the localized prohibited words.

    * Bundle product name, target region, target audience, campaign message, brand tone & copy guidelines into model-specific format (XML, TOON, etc). Include the localized prohibited words list to be avoided. Encourage the system to adapt messaging, oﬀers, and creative to resonate with local cultures, trends, and consumer preferences.

    * Outline the expected response format (JSON with types) for the Localized product name & campaign message.

    * Validate the returned copy for prohibited words (could use semantic similarity to check prohibited words/mood/tone).

    * Store the localized responses. Log and store an overview of the run including errors.

* # **Compositing Pipeline**

  * ### Validate Font Compatibility

    * Load default or preferred font and check locale/localized text for missing characters. Fallback to fonts with locale support.

  * ### Text Compositing

    * Use bounding boxes to identify product locations in creative. Wrap text around bounding boxes to not obscure the product. If unable to resize and wrap text without triggering certain limits (\~4 lines of text, min. 12pt font, etc) raise a warning on that composited asset. Let user regenerate a reworked asset for that product and locale via the UI (or a bulk operation in CLI for all that failed).

    * Use brand colors for text and check background image color for text contrast and text size. Contrast ratings should follow WCAG guidelines and be based on text size.

    * Detect RTL languages and align text to right side of canvas if not center aligned.

    * Detect collisions and adjust leading and kerning to resolve.

  * ### Logo Compositing

    * Check contrast between company logo and background image color. Pick best option for contrast if multiple logo variants are available.

  * ### Validate Composited Images

    * Validate each variant of product, locale, and aspect ratio composited

    * Check for logo presence and brand colors. 

* # **Export Composited Images**

  * Generate output to a folder, clearly organized by product \-\> locale (en-US, ko-KR) \-\> aspect ratio (1:1, 9:16, 16:9) \-\> file type (jpg, png) \-\> file size (1x, 2x)

    * Log and store an overview of the run including errors.