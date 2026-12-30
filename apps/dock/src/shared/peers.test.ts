import type { IndexRecord } from "@study/search";
import { describe, expect, it } from "vitest";
import { exportEntries, mergePeers, parsePeer } from "./peers";

const record: IndexRecord = {
  path: "/home/me/Photos/dog.jpg",
  size: 10,
  modified: 5_000,
  kind: "photo",
  model: "m",
  vectors: [new Int8Array([1, -2, 127])],
  thumb: new Blob(["jpg"], { type: "image/jpeg" }),
};

async function file(device: string) {
  const [entry] = await exportEntries([record]);
  return [
    JSON.stringify({ v: 1, device }),
    JSON.stringify({ ...entry?.data, path: "Photos/dog.jpg" }),
    "broken",
  ].join("\n");
}

describe("спільна тека", () => {
  it("переносить вектори й мініатюру та позначає пристрій", async () => {
    const [peer] = parsePeer(await file("computer"));
    expect(peer?.path).toBe("@computer/Photos/dog.jpg");
    expect([...(peer?.vectors[0] ?? [])]).toEqual([1, -2, 127]);
    expect(await peer?.thumb?.text()).toBe("jpg");
    expect(parsePeer("{}\n{}")).toEqual([]);
  });

  it("бере готове для того самого файлу, решту показує як чуже", async () => {
    const peers = parsePeer(await file("phone"));
    const here = { path: "/sdcard/DCIM/dog.jpg", size: 10, modified: 5_900 };
    const same = mergePeers([here], new Map(), peers, "m");
    expect(same.adopt[0]).toMatchObject({ path: here.path, modified: 5_900, kind: "photo" });
    expect(same.adopt[0]).not.toHaveProperty("remote");
    expect(same.remote).toEqual([]);
    expect(mergePeers([], new Map(), peers, "m").remote).toHaveLength(1);
    expect(mergePeers([here], new Map(), peers, "other")).toEqual({ adopt: [], remote: [] });
  });
});
