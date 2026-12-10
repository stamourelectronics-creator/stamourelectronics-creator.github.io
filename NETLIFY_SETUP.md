# IsaiahAI Acceleration — Netlify deployment

The public frontend is configured to publish to https://stamourelectronics-creator.github.io/isaiahsearch/. After the repository owner enables GitHub Pages with the GitHub Actions source, Netlify can serve a lightweight iframe wrapper while its Functions continue to provide the AI chat and web-search API.

## Build settings

The included `netlify.toml` builds the regular website until GitHub Pages is live, then switches the Netlify homepage to a lightweight iframe. Once the iframe is live, `scripts/netlify-ignore-build.mjs` skips Netlify builds for frontend-only changes while still deploying changes to `netlify/functions/`, dependencies, and build configuration. `scripts/build-netlify-site.mjs` deliberately falls back to the full site until Pages is reachable, so the homepage will not be switched to a broken iframe.

## Environment variables

In Netlify, open **Site configuration → Environment variables** and add these variables. Give them Functions/runtime scope and redeploy after changing them.

- `OPENROUTER_API_KEY` — required for IsaiahAI 7.0 SUPER and the OpenRouter free-model fallback for the other chat models.
- `GEMINI_API_KEY` — required for IsaiahAI 7.5 Sparkle text/image generation and Gemini fallbacks.
- `GROQ_API_KEY` — preferred provider for IsaiahAI CodePro, using Groq-hosted OpenAI GPT-OSS 120B (`openai/gpt-oss-120b`). OpenRouter and Gemini can provide bounded fallbacks when configured. Keep this server-side; never expose it in frontend or desktop files.
- `APP_URL` — optional; set this to the full public Netlify site URL for OpenRouter request metadata.

Never put API keys in `index.html`, `src/`, or any variable beginning with `VITE_`, because those values are exposed to visitors.

## Included API behavior

- The website, PWA/mobile chat, and Windows desktop chat share the Netlify API at `https://isaiah-ai-acel.netlify.app`. IsaiahAI 7.0 SUPER uses OpenRouter, IsaiahAI 7.5 Sparkle uses the server-side Gemini key, and Isaiah CodePro prefers Groq with bounded OpenRouter/Gemini fallbacks. Provider capacity and free-model availability can change; no free model guarantees unlimited use or always-fast responses.
- Large coding requests can use `/.netlify/functions/tasks`: Netlify Background Functions perform internal plan, implementation, and review turns, checkpoint progress in Netlify Blobs, and return one final answer to the original chat. Firebase ID tokens are verified before jobs are created or read. Task records expire after seven days. Background Functions run up to 15 minutes per invocation; saved checkpoints allow retries to resume completed stages.
- Web search combines live DuckDuckGo HTML results, Bing RSS, Google News RSS, and at most two Wikipedia results per batch. It de-duplicates links and caps repeated domains in general searches, so the results should contain a wider variety of sites instead of being dominated by Wikipedia. It can show up to 24 links per batch and supports expanded results/pagination. If live indexes return too few items, clearly labelled search-engine pages are used as a fallback rather than fake article citations.
- Search Assistant summaries use returned source URLs and provide a source-based Markdown fallback when the AI provider is down. This prevents the assistant panel from appearing empty when a summary request cannot reach an AI provider.
- Search Assistant summaries are based on the returned sources and keep functioning without a Gemini key.
- `/api/search-summary-more-stream` returns a streamed text response so the existing search UI can progressively display the report.

Note: Netlify Functions do not provide WebSocket upgrades. Any realtime voice/Wisp feature that relies on `/api/live` or `/api/wisp` needs a separate WebSocket-capable service; this does not affect standard AI chat, HTTP web search, or background coding tasks.

## Chrome extension and search setup

- The launch popup downloads `public/downloads/isaiahai-chrome-extension.zip`. Extract it, open `chrome://extensions`, enable Developer mode, and choose **Load unpacked** for the extracted folder containing `manifest.json`.
- The extension adds an **Ask IsaiahAI** button on ordinary HTTP/HTTPS pages. It sends page text, links, and a screenshot only after the user submits a question. Chrome internal pages and the Chrome Web Store are blocked by Chrome itself. The extension does not embed an API key; it calls the deployed `/api/site-assist` endpoint.
- If your deployment URL differs from the bundled default, open the extension's **Details → Extension options** and enter your exact HTTPS Netlify site URL.
- In the app's browser **Settings → Search**, copy the `/?q=%s` URL and follow the displayed Chrome instructions to add Isaiah Search as a site search engine (shortcut `@isaiah`). The site also serves `/api/opensearch.xml`.
- Search results merge DuckDuckGo, Bing RSS, Google News RSS and a small Wikipedia contribution. A fallback may add clearly labelled search-engine portals if live providers return too few direct articles; it does not fabricate article URLs.
- Clicking a result leaves the in-app proxy view and opens the actual selected URL in a new browser tab by default. The app's setting can instead navigate the current tab.

## After publishing

1. Confirm the existing Netlify site is `isaiahsearch.netlify.app` and is connected to this GitHub repository.
2. Set `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, and `GROQ_API_KEY` as Functions/runtime environment variables. These keys must remain server-side.
3. Trigger a new deploy so the functions receive the variables. Netlify Blobs is used for background job checkpoints and does not require a separate database or extra key.
4. Test IsaiahAI 7.0 SUPER, IsaiahAI 7.5 Sparkle text and image generation, an IsaiahAI CodePro background task, and web search. Check the Netlify function logs if an upstream provider returns an error.
5. Only after these checks pass should the draft branch be merged and the live clients switched over.

If a provider key was ever pasted into a conversation or committed to a repository, rotate it and store the replacement only in Netlify. The Chrome extension never contains provider keys; it calls `/api/site-assist` on the deployed IsaiahAI server. Do not paste API keys into client-side files.


## IsaiahAI 5.3 Flash retirement

A shared announcement appears on the website, mobile app, and Windows PC app before the cutoff. At local midnight on January 1, 2027, clients automatically switch away from IsaiahAI 5.3 Flash and remove it from model pickers. The Netlify API independently rejects 5.3 requests after the cutoff, so hiding the option is not the only enforcement layer.

## Background task setup

The background task queue uses Netlify Blobs, which is provisioned automatically for Functions. It does not require IsaiahCloud, a separate database, or another API key. The current implementation accepts authenticated text/code tasks and runs up to three internal continuation turns. Tasks containing image attachments remain on the normal chat route.

Before merging the deployment branch, verify that the existing Netlify project is connected to this GitHub repository and that OPENROUTER_API_KEY, GEMINI_API_KEY, and GROQ_API_KEY are present as Functions/runtime environment variables. Never commit those values to GitHub.
