---
name: yt-dlp
description: Download video, audio, subtitles or thumbnails from a link with yt-dlp, for footage the user owns or may reuse. Use when the user gives a video URL and wants the file, the audio track or the captions.
---
# yt-dlp

Install when missing: `pip install -U yt-dlp` (needs `ffmpeg` for merging).

- Look first: `yt-dlp -F URL` lists formats, `--list-subs` lists captions.
- Best MP4 up to 1080p: `yt-dlp -f "bv*[height<=1080]+ba/b" --merge-output-format mp4 -o "%(title).80s.%(ext)s" URL`
- Audio only: `yt-dlp -x --audio-format mp3 URL`
- Captions only: `yt-dlp --skip-download --write-subs --write-auto-subs --sub-langs en --convert-subs srt URL`
- One clip: `--download-sections "*00:10-00:25" --force-keyframes-at-cuts`

The host must be allowed by the session's network settings. Never pass a user's cookies or login unless they ask for it. Source: https://github.com/yt-dlp/yt-dlp
