# Wallpapers (media not committed)

The app ships **no third-party wallpaper art**. The picker reads
`wallpapers.json`, which the build generates from the files actually present.

To add your own media:

1. Drop clips here as `<id>.mp4` (H.264, 1080p, 30 fps, muted) or images as
   `<id>.jpg` / `<id>.png` / `<id>.webp`.
2. Put an optional thumbnail at `thumbs/<id>.jpg`.
3. Build the app; `tools/build-wallpaper-catalog.py` writes `wallpapers.json`
   for the staged package. The source catalog stays empty.

Only use media you have the right to display. With no files present, the picker
shows **Off** and the launcher still works normally.
