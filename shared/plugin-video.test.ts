import { expect, it } from "vitest";
import { validatePluginVideo } from "./plugin-video.ts";

it("accepts matching supported video embeds and refuses untrusted URLs", () => {
  const video = { title: "Video", platform: "Instagram", url: "https://www.instagram.com/reel/Abc123/", embedUrl: "https://www.instagram.com/reel/Abc123/embed/" };
  expect(validatePluginVideo(video)).toEqual(video);
  expect(validatePluginVideo({ ...video, embedUrl: "https://www.instagram.com/reel/Other/embed/" })).toBeNull();
  expect(validatePluginVideo({ ...video, embedUrl: "https://evil.example/" })).toBeNull();
  expect(validatePluginVideo({ ...video, url: "https://www.instagram.com.evil.example/reel/Abc123/" })).toBeNull();
  expect(validatePluginVideo({ ...video, url: "http://127.0.0.1/" })).toBeNull();
  expect(validatePluginVideo({ ...video, embedUrl: null })).toMatchObject({ embedUrl: null });
});
