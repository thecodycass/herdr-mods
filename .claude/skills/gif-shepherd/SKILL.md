---
name: gif-shepherd
description: Makes the demo GIF for a Herdr mod and puts it in the mod's folder. Use when a mod is added or what it looks like changes.
---

Make `demo.gif` in the mod's folder. It shows how to open the mod from the app, then what it does.

1. Make a small demo folder outside the repo with made-up files, and open it in Herdr with `herdr-app do space.new --name demo --folder <folder>`.
2. Go through the demo one step at a time, and save the window after each step with `herdr-app shot <file>.png`. `herdr-app commands` lists what you can do from the shell. Clicks and typing inside a mod need computer use, or ask the person to do them.
3. List the shots in a `steps.json` next to them:

   ```json
   {
     "crop": [2600, 80, 840, 1000],
     "frames": [
       { "image": "1.png", "ms": 1800, "caption": "Click an image in the Files panel", "cursor": [2720, 240] },
       { "image": "2.png", "ms": 2500, "caption": "It opens right there" }
     ]
   }
   ```

   `crop` is x, y, width and height, and `cursor` is where to draw the pointer, because shots don't include it. Both are in the shot's pixels. Crop to the part of the window the mod uses.

4. Build it from the top of the repo. This needs Python with Pillow:

   ```sh
   python3 .claude/skills/gif-shepherd/make-gif.py <folder>/steps.json <name>-mod/demo.gif
   ```

5. Look at the frames. The GIF is public, so nothing private can be in it, such as other spaces' names or terminal text. The captions should make sense to someone who has never seen the mod.
6. Close the demo space with `herdr-app do space.close --id <id> --confirmed true`, using the id `space.new` printed.
