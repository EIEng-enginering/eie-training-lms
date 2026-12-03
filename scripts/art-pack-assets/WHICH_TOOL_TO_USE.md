# Which image tool to use: Grok or ChatGPT, and which models are quickest

Written December 2026 from a web search. The sources disagree on speed, are often vendor blogs, and model names change every few months. Treat this as a starting point and **test 10 covers on each before committing**.

## The short answer
1. **The slow part is the chat window, not the model.** Chat apps cap how many images you can make in a few hours. For 300 to 569 covers, use an **image API with the script in `tools/`**. It makes images in parallel and has no chat cap.
2. **Quickest and cheapest per image: Grok (xAI) image models, or Google's Gemini image ("Nano Banana") models, or FLUX fast models.** In the benchmarks I found, FLUX "Klein" had the fastest median time (about 6 seconds), Grok Imagine about 6 to 16 seconds, and OpenAI's newest GPT Image models about 9 to over 100 seconds depending on the quality setting.
3. **Safest and best at following a long brief: ChatGPT / OpenAI image models.** Use the cheapest, fastest setting (the "mini" model or `quality low`) for quick drafts and a higher quality only for covers you want to polish.
4. **My recommendation:** run the same 10 prompts on **Grok Imagine (API)** and on an **OpenAI GPT Image model (API, low quality)**, look at both sets, and pick the one that suits your library. If speed and cost matter most, Grok. If obeying "no text and nothing suggestive" matters most, OpenAI.

## Grok (xAI)
- **Models and price (xAI's docs, check them):** `grok-imagine-image` is listed at about $0.02 per image, a "quality" version at about $0.05, and `grok-imagine-image-2.0` at about $0.04 to $0.08 depending on size and quality. Rate limit shown at about 6 requests per second per model. Batch API exists but with no discount.
- **At those prices** all 569 covers cost very roughly $12 to $45 and take minutes, not days.
- **Good:** fast, cheap, good at vivid illustrated scenes, simple API.
- **Be careful:** Grok has been reported to be more permissive about adult imagery than ChatGPT. You want nothing suggestive, so the modest-clothing rules are in every prompt, but you must **look at every Grok image**. Never switch on any "spicy" or adult option.
- **Text:** all models sometimes draw stray lettering on signs and screens. The prompts ban it, but check.
- Sources: [xAI model pages](https://docs.x.ai/developers/models/grok-imagine-image), [xAI pricing](https://docs.x.ai/docs/pricing), [xAI image-generation guide](https://docs.x.ai/docs/guides/image-generation).

## ChatGPT / OpenAI
- **Models:** the API pages list several generations (gpt-image-1, gpt-image-1-mini, gpt-image-1.5 and newer). The documentation pages disagree about which is newest, so read the current model list. `gpt-image-1-mini` is the cheaper, lighter choice; any model can be set to `quality low` for speed.
- **Good:** strong at following long, detailed instructions, consistent style, and (in my experience with your earlier batches) accurate scenes. Its safety filters are stricter by default.
- **Slower:** higher quality settings can take well over a minute per image. In the chat window you are limited to a few images per few hours (this is what slowed the first 274 covers).
- **Be careful:** it still produced one cover (book 276) that was more suggestive than you want. The modest rules are in every prompt now, and every image must still be checked.
- Sources: [OpenAI image model docs](https://developers.openai.com/api/docs/models/gpt-image-1.5), [OpenAI pricing](https://developers.openai.com/api/docs/pricing).

## Other fast options (not built into the script)
- **Google Gemini image ("Nano Banana")**: often listed among the fastest, 3 to 4 seconds in some tests.
- **FLUX (Black Forest Labs) "Klein"/schnell**: fastest median in one benchmark; available through several hosting services.
- Benchmarks and comparisons used: [Fastest AI image models, measured](https://budgetpixel.com/arena/fastest-ai-image-models), [Best AI image models 2026: 28 compared](https://melies.co/compare/ai-image-models), [State of AI image generation 2026](https://www.deepest.app/blog/ai-image-generation-2026). These are third-party sites with unclear methods, so do not rely on a single number.

## How to run a fair 10-cover test
1. Use books 275 to 284 (a mix of series, comedy and fantasy).
2. Run the script once with each provider (`tools/README_TOOLS.md`), same prompts.
3. Compare: time taken, cost, text-free, modest, fits the book, and how consistent a series looks.
4. Choose, then run the rest.

## If you prefer to stay in a chat window
Paste one prompt at a time from `prompts/paste_batch_NN.txt` (ready-made, one per book). Expect to be capped after some images and to spread the work over several days. The long briefs in `batches/` are for ChatGPT Projects.
