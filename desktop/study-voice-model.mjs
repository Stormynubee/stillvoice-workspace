import { homedir } from 'node:os';
import { join } from 'node:path';

export const DISCORD_SPEECH_MODEL = Object.freeze({
  file: 'ggml-small.en-q5_1.bin',
  bytes: 190098681,
  sha256: 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en-q5_1.bin',
});

export const discordSpeechModelPath = (home = homedir()) =>
  join(home, '.stillvoice', 'models', 'whisper', DISCORD_SPEECH_MODEL.file);
