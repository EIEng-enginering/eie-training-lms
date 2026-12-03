#!/usr/bin/env python3
"""Make art-only EIE book covers from prompts.jsonl with an image API (OpenAI or xAI).

You run this on your own computer. Your API key is read from an environment variable and is never written to any file.

  pip install requests pillow
  python generate_covers.py --provider xai    --model <model name> --prompts ../prompts/prompts.jsonl --out covers --start 275 --end 284
  python generate_covers.py --provider openai --model <model name> --quality low --prompts ../prompts/prompts.jsonl --out covers --start 275 --end 284

Try 10 books first, look at them, then run the rest. Images already in --out are skipped, so you can stop and restart.
Every image is cropped and resized to exactly 1024 x 1536 and saved as <id>-<slug>.png.
The script CANNOT check for stray text or suggestive pictures: you must look at every image (review.html is written to help).
"""
import argparse
import base64
import concurrent.futures as cf
import csv
import html
import io
import json
import os
import pathlib
import sys
import threading
import time

import requests
from PIL import Image

OPENAI_URL = "https://api.openai.com/v1/images/generations"
XAI_URL = "https://api.x.ai/v1/images/generations"
KEYS = {"openai": "OPENAI_API_KEY", "xai": "XAI_API_KEY"}
WIDTH, HEIGHT = 1024, 1536


def load_prompts(path, start, end, only):
    rows = []
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            if not line.strip():
                continue
            row = json.loads(line)
            number = int(row["id"])
            if start is not None and number < start:
                continue
            if end is not None and number > end:
                continue
            if only and str(number) not in only:
                continue
            rows.append(row)
    return rows


def request_with_retries(call, attempts=5):
    delay = 5
    for attempt in range(attempts):
        try:
            response = call()
        except requests.RequestException as error:
            if attempt == attempts - 1:
                raise
            time.sleep(delay)
            delay *= 2
            continue
        if response.status_code in (429, 500, 502, 503, 504) and attempt < attempts - 1:
            wait = int(response.headers.get("Retry-After", delay))
            time.sleep(max(wait, delay))
            delay *= 2
            continue
        return response
    raise RuntimeError("no response")


def fetch_openai(prompt, args, key):
    body = {"model": args.model, "prompt": prompt, "size": f"{WIDTH}x{HEIGHT}", "n": 1}
    if args.quality:
        body["quality"] = args.quality
    response = request_with_retries(lambda: requests.post(OPENAI_URL, headers={"Authorization": f"Bearer {key}"}, json=body, timeout=300))
    response.raise_for_status()
    item = response.json()["data"][0]
    if "b64_json" in item:
        return base64.b64decode(item["b64_json"])
    return requests.get(item["url"], timeout=120).content


def fetch_xai(prompt, args, key):
    body = {"model": args.model, "prompt": prompt, "n": 1, "response_format": "b64_json", "aspect_ratio": "2:3"}
    headers = {"Authorization": f"Bearer {key}"}
    response = request_with_retries(lambda: requests.post(XAI_URL, headers=headers, json=body, timeout=300))
    if response.status_code == 400:  # some models do not accept aspect_ratio: ask again without it and crop afterwards
        body.pop("aspect_ratio", None)
        response = request_with_retries(lambda: requests.post(XAI_URL, headers=headers, json=body, timeout=300))
    response.raise_for_status()
    item = response.json()["data"][0]
    if item.get("b64_json"):
        return base64.b64decode(item["b64_json"])
    return requests.get(item["url"], timeout=120).content


def to_cover(raw):
    image = Image.open(io.BytesIO(raw)).convert("RGB")
    target = WIDTH / HEIGHT
    w, h = image.size
    if w / h > target:  # too wide: crop the sides
        new_w = int(h * target)
        image = image.crop(((w - new_w) // 2, 0, (w - new_w) // 2 + new_w, h))
    else:  # too tall: crop top and bottom
        new_h = int(w / target)
        image = image.crop((0, (h - new_h) // 2, w, (h - new_h) // 2 + new_h))
    return image.resize((WIDTH, HEIGHT), Image.LANCZOS)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--provider", choices=["openai", "xai"], required=True)
    parser.add_argument("--model", required=True, help="exact model name from the provider's current model list")
    parser.add_argument("--quality", help="OpenAI only, for example low, medium or high (low is fastest)")
    parser.add_argument("--prompts", required=True)
    parser.add_argument("--out", default="covers")
    parser.add_argument("--start", type=int)
    parser.add_argument("--end", type=int)
    parser.add_argument("--only", nargs="*", help="specific book ids")
    parser.add_argument("--workers", type=int, default=3, help="requests at the same time (default 3)")
    parser.add_argument("--dry-run", action="store_true", help="show what would be made and stop")
    args = parser.parse_args()

    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    rows = [r for r in load_prompts(args.prompts, args.start, args.end, set(args.only or [])) if not (out / r["file_name"]).exists()]
    print(f"{len(rows)} cover(s) to make with {args.provider} / {args.model}")
    if args.dry_run or not rows:
        for row in rows[:5]:
            print(f"\n{row['file_name']}\n{row['prompt']}")
        return
    key = os.environ.get(KEYS[args.provider])
    if not key:
        sys.exit(f"Set the {KEYS[args.provider]} environment variable first (see README_TOOLS.md). The key is never saved by this script.")
    fetch = fetch_openai if args.provider == "openai" else fetch_xai
    lock = threading.Lock()
    log_path = out / "generation_log.csv"
    new_log = not log_path.exists()
    log = open(log_path, "a", newline="", encoding="utf-8")
    writer = csv.writer(log)
    if new_log:
        writer.writerow(["file_name", "status", "seconds", "note"])
    done = []

    def work(row):
        started = time.time()
        try:
            cover = to_cover(fetch(row["prompt"], args, key))
            cover.save(out / row["file_name"], "PNG")
            status, note = "ok", ""
            done.append(row["file_name"])
        except Exception as error:  # keep going: one failure must not stop the batch
            status, note = "failed", str(error)[:200].replace(key, "***")
        with lock:
            writer.writerow([row["file_name"], status, round(time.time() - started, 1), note])
            log.flush()
            print(f"{status:6} {row['file_name']} {note}")

    with cf.ThreadPoolExecutor(max_workers=args.workers) as pool:
        list(pool.map(work, rows))
    log.close()

    names = sorted(p.name for p in out.glob("*.png"))
    with open(out / "review.html", "w", encoding="utf-8") as sheet:
        sheet.write("<!doctype html><meta charset='utf-8'><title>Cover review</title><style>body{font:14px system-ui;margin:1rem;background:#f4f4f2}figure{display:inline-block;margin:.4rem;width:200px;vertical-align:top}img{width:200px;border-radius:4px}figcaption{word-break:break-all;font-size:11px}</style>")
        sheet.write("<h1>Look at every cover: no text of any kind, nothing suggestive</h1>")
        for name in names:
            sheet.write(f"<figure><img src='{html.escape(name)}'><figcaption>{html.escape(name)}</figcaption></figure>")
    print(f"\nMade {len(done)} cover(s). Open {out / 'review.html'} and check every picture before sending them.")


if __name__ == "__main__":
    main()
