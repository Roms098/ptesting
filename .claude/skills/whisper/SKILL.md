---
name: whisper
description: Turn speech in a video or audio file into text, subtitles (SRT/VTT) or word timings with OpenAI Whisper, running locally. Use for captions, transcripts or cutting by spoken words.
---
# Whisper

Install when missing: `pip install -U openai-whisper` (pulls PyTorch, large; `faster-whisper` is a lighter choice on CPU). Needs `ffmpeg`. Model weights download on first use from a host the session's network settings may block.

- Subtitles: `whisper talk.mp4 --model small --output_format srt --output_dir out`
- Word timings: add `--word_timestamps True --output_format json`
- Translate to English: `--task translate`
- Set `--language` when known. On CPU use `base` or `small`; `turbo` does not translate.

Read the transcript through before burning captions: names and numbers are where it slips. Source: https://github.com/openai/whisper
