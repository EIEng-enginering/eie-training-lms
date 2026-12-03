# Making the covers quickly with an image API (optional)

The chat windows of ChatGPT and Grok limit how many images you can make in a few hours. An image **API** has no such chat limit and can make hundreds of covers in a short time. `generate_covers.py` does this for you from the ready-made prompts in `../prompts/prompts.jsonl`.

## What you need
1. Python 3.9 or newer, then in a terminal: `pip install requests pillow`
2. An API key and a small prepaid balance from **one** of:
   - xAI (Grok): console.x.ai
   - OpenAI (ChatGPT's image models): platform.openai.com
3. The exact name of the image model you want to use, from that provider's current model list.

## Keep the key safe
Set the key in the terminal window only, for this session. Never paste it into a chat, a file or an email. Delete or rotate it at the provider when you finish.

PowerShell:
```
$env:XAI_API_KEY = "paste-key-here"        # or: $env:OPENAI_API_KEY = "paste-key-here"
```

## Run it
Show the first prompts without spending anything:
```
python generate_covers.py --provider xai --model MODEL_NAME --prompts ../prompts/prompts.jsonl --start 275 --end 284 --dry-run
```
Make ten books as a trial:
```
python generate_covers.py --provider xai --model MODEL_NAME --prompts ../prompts/prompts.jsonl --out covers --start 275 --end 284
python generate_covers.py --provider openai --model MODEL_NAME --quality low --prompts ../prompts/prompts.jsonl --out covers --start 275 --end 284
```
Then open `covers/review.html`. If the trial looks right, run the rest in ranges (for example `--start 285 --end 400`). Images that already exist are skipped, so you can stop and start again.

## Check every image yourself
The script cannot see what a picture contains. Open `review.html` and look for:
- any text, letters or numbers anywhere (signs, screens, books, clothes);
- any person who is not fully and modestly clothed, any seductive pose or expression, any kissing or embracing, any nudity;
- anything that does not suit the book.

Delete any bad image from the `covers` folder and run the script again for that book (add `--only 277`). Change the prompt in `prompts.jsonl` first if the same problem keeps happening.

## Send the covers
Put the good images in one zip (the file names are already `<id>-<slug>.png`) and give it to Claude, who imports them with a contact sheet first.

## Costs
Ask each provider for the current price per image and set a spending limit in their console before you start. The two providers price differently and change their prices, so check before you run the whole library.
