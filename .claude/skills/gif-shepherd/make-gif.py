"""Builds a demo GIF from Herdr screenshots: make-gif.py steps.json demo.gif"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WIDTH, CAPTION = 840, 76
POINTER = [(0, 0), (0, 34), (8, 27), (14, 40), (20, 37), (14, 25), (25, 25)]

steps_file, out = Path(sys.argv[1]), sys.argv[2]
steps = json.loads(steps_file.read_text())
x, y, w, h = steps["crop"]
scale = WIDTH / w
height = round(h * scale)
font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 30)

frames = []
for step in steps["frames"]:
    shot = Image.open(steps_file.parent / step["image"]).convert("RGB")
    frame = Image.new("RGB", (WIDTH, height + CAPTION), "#16181d")
    frame.paste(shot.crop((x, y, x + w, y + h)).resize((WIDTH, height), Image.LANCZOS))
    draw = ImageDraw.Draw(frame)
    draw.text((WIDTH / 2, height + CAPTION / 2), step["caption"], font=font, fill="white", anchor="mm")
    if "cursor" in step:
        left, top = ((step["cursor"][0] - x) * scale, (step["cursor"][1] - y) * scale)
        draw.polygon([(left + dx, top + dy) for dx, dy in POINTER], fill="black", outline="white", width=2)
    frames.append(frame.quantize(256, dither=Image.Dither.NONE))

frames[0].save(out, save_all=True, append_images=frames[1:], duration=[s["ms"] for s in steps["frames"]], loop=0)
