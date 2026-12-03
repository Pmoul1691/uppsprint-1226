# Cowork demo videos

Drop 4 short (5-15s) muted MP4 loops here as:
  - `cowork-1.mp4`, referenced by Alice tile
  - `cowork-2.mp4`, Marcus
  - `cowork-3.mp4`, Devon
  - `cowork-4.mp4`, Jess

The `<CoworkRoomDemoModal>` reads `/videos/cowork-N.mp4` at the page root.
If a file is missing, the tile falls back to its animated gradient, no UI break.

## Recommended sources
- pexels.com/videos (filter "work from home", short clips). Right-click → Save.
- coverr.co (CC0 work clips)
- Or record yourself working at your desk for 10s, most authentic.

Encode for web:
  ffmpeg -i input.mov -an -vf scale=720:-2 -movflags +faststart -crf 28 cowork-1.mp4

Aim for < 800KB per clip so all 4 load instantly when the modal opens.
