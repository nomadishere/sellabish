# Plumbing notes v1 (Clone 3 own build, 2026-12-08)

Read from `vendor/OpenAvatarChat` (Apache-2.0). Source files: `src/handlers/avatar/musetalk/ARCHITECTURE.md`, `avatar_handler_musetalk.py`, `src/handlers/avatar/flashhead/avatar_handler_flashhead.py`, `flashhead_config.py`.

## Shape of both handlers (same pattern)

- Input: `AVATAR_AUDIO` chunks from the TTS handler. Output: `AVATAR_VIDEO` frames plus `AVATAR_AUDIO` passthrough.
- Lifecycle: `load()` once (weights), `create_context()` per session (takes a Processor from a pool), `start_context()` starts worker threads, `handle()` per audio chunk, `on_signal()` for `STREAM_CANCEL` (interrupt), `destroy_context()` releases.
- Frames leave through callbacks `on_video_frame(frame ndarray)`, `on_audio_frame(ndarray)`, `on_speech_end(speech_id)`.
- Interrupt: the engine cancels the `CLIENT_PLAYBACK` stream; the handler drops queued audio and flushes the slicer.

## MuseTalk handler

- Audio is cut into 1-second slices at `output_audio_sample_rate` (must divide by `fps`), each wrapped as `MuseTalkSpeechAudio(speech_id, end_of_speech, audio_bytes)` and queued with `processor.add_audio()`.
- Pipeline of 4-5 worker threads: whisper feature extraction, UNet inpaint of the mouth region on a pre-prepared avatar video, paste-back, frame emit.
- Config (from docs): `fps: 20`, `batch_size: 2`, `avatar_video_path` (a short looping video of the avatar), `avatar_model_dir`, `force_create_avatar`. Weights via `scripts/download_models.py --handler musetalk`.
- End of speech: a final slice with `end_of_speech=True`; if nothing is left, 2 frames of silence are padded so the end signal has frames to ride on.

## FlashHead handler

- Same flow, resamples TTS audio to the algorithm rate (`algo_audio_sample_rate`, 16 kHz) with librosa, feeds `FlashHeadProcessor`. Output 512x512 at `fps` default 25. Lite model only.

## What our OwnGpuAdapter must call

Our face-stage `FaceAdapter` contract is `start(audioStream)`, `stop()`, `setIdle(on)`, `setEmotion(name)`, `status()`. Mapping:

1. `start(audioStream)`: open a WebRTC (or WebSocket) session to the Open Avatar Chat server running on the GPU box, send TTS PCM chunks (16 kHz mono float32 for FlashHead, TTS rate for MuseTalk), receive video frames and show them in the stage. State goes to `live` only after the first frame arrives; before that it stays `not connected` and never fakes video.
2. `stop()`: send the session-end signal and close; the server releases the Processor to its pool.
3. Interrupt (new, add to the interface): send `STREAM_CANCEL` when Tina is cut off, so queued mouth frames stop.
4. `setIdle(on)`: both handlers have no real idle animation; the local clip layer keeps idle. Keep returning false.
5. `setEmotion(name)`: MuseTalk and FlashHead have no emotion input, so return false and let the blender play our local clip (only when mouth is closed and head is slow, per `blender.mjs`).
6. Frame box: handler frames are 512x512 (FlashHead) or the avatar video's crop (MuseTalk). The master is 2:3 portrait, so the adapter must paste the generated face region back onto the master frame, or the stage must crop to match. This is the identity-drift guard: the master owns identity.

## Open items

- No GPU test of these handlers yet; numbers in this file are from the code and docs, not from our runs.
- Transport in Open Avatar Chat is its own gradio-webrtc; LiveKit or Pipecat only if we need a different transport.
