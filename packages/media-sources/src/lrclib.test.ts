import { expect, it } from "vitest";
import { findLyrics } from "./lrclib";

it("prefers timed lyrics of the same recording and skips instrumentals", async () => {
  const calls: string[] = [];
  const base = { trackName: "Tin Boat", artistName: "Nobody", albumName: null };
  const data = [
    { ...base, id: 1, duration: 300, syncedLyrics: "[00:01.0]a", plainLyrics: "a" },
    { ...base, id: 2, duration: 181, syncedLyrics: null, plainLyrics: "a" },
    { ...base, id: 3, duration: 182, syncedLyrics: "[00:01.0]a", plainLyrics: "a" },
    { ...base, id: 4, duration: 181, instrumental: true, plainLyrics: "" },
    { id: "broken" },
  ];
  const hits = await findLyrics(
    async (url) => {
      calls.push(url);
      return new Response(JSON.stringify(data));
    },
    { title: "Tin Boat", artist: "Nobody", durationSec: 181 },
  );
  expect(calls).toEqual(["https://lrclib.net/api/search?track_name=Tin+Boat&artist_name=Nobody"]);
  expect(hits.map((h) => [h.id, h.timed])).toEqual([
    [3, true],
    [2, false],
    [1, true],
  ]);
});
