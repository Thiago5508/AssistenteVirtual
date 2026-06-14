import ffmpegPath from "ffmpeg-static";

export function getFfmpegPath(): string {
  if (typeof ffmpegPath !== "string") {
    throw new Error("FFmpeg path inválido");
  }

  return ffmpegPath;
}