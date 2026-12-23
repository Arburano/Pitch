import type { Cue, LineNotes } from "@study/core";
import { parseSongNotes, uuidv7 } from "@study/core";
import {
  deleteSong,
  insertSong,
  listSongs,
  readSong,
  type SongPatch,
  type SongRow,
  updateSong,
} from "@study/db";
import { askGemini } from "../ai/client";
import { files } from "../data/files";
import { getLocalStore } from "../data/localStore";

/** Пісня лише на цьому пристрої: текст захищений авторським правом і не синхронізується. */
export interface Song extends Omit<SongRow, "lines" | "analysis"> {
  lines: Cue[];
  notes: LineNotes[] | null;
}

function fromRow({ lines, analysis, ...row }: SongRow): Song {
  return {
    ...row,
    lines: JSON.parse(lines) as Cue[],
    notes: analysis ? (JSON.parse(analysis) as LineNotes[]) : null,
  };
}

const db = async () => (await getLocalStore()).db;

export async function loadSongs(): Promise<Song[]> {
  return (await listSongs(await db())).map(fromRow);
}

export async function loadSong(id: string): Promise<Song | null> {
  const row = await readSong(await db(), id);
  return row && fromRow(row);
}

export interface NewSong {
  title: string;
  artist: string;
  lang: string;
  audio: File | { youtubeId: string } | null;
  durationMs: number | null;
  lines: Cue[];
  timed: boolean;
  source: "own" | "file" | "lrclib" | "groq";
}

export async function addSong(s: NewSong): Promise<string> {
  const id = uuidv7();
  let audioRef: string | null = null;
  if (s.audio instanceof File) {
    audioRef = `song:${id}`;
    await files.put(audioRef, s.audio);
  } else if (s.audio) audioRef = `youtube:${s.audio.youtubeId}`;
  const now = Date.now();
  await insertSong(await db(), {
    id,
    title: s.title,
    artist: s.artist,
    lang: s.lang,
    audioRef,
    durationMs: s.durationMs,
    lines: JSON.stringify(s.lines),
    timed: s.timed,
    source: s.source,
    analysis: null,
    positionMs: 0,
    addedAt: now,
    openedAt: now,
  });
  return id;
}

export async function patchSong(id: string, patch: SongPatch): Promise<void> {
  await updateSong(await db(), id, patch);
}

export async function removeSong(song: Pick<Song, "id" | "audioRef">): Promise<void> {
  if (song.audioRef?.startsWith("song:")) await files.remove(song.audioRef).catch(() => undefined);
  await deleteSong(await db(), song.id);
}

export const youtubeOf = (audioRef: string | null): string | null =>
  audioRef?.startsWith("youtube:") ? audioRef.slice("youtube:".length) : null;

const NOTES_SCHEMA = {
  type: "OBJECT",
  properties: {
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          translation: { type: "STRING" },
          expressions: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                text: { type: "STRING" },
                meaning: { type: "STRING" },
                note: { type: "STRING" },
              },
              required: ["text", "meaning", "note"],
            },
          },
        },
        required: ["translation", "expressions"],
      },
    },
  },
  required: ["lines"],
};

/** Розбір пісні: переклад рядків і вислови, які дослівно не перекладаються. Один раз на пісню. */
export async function analyseSong(song: Song, to: "uk" | "en"): Promise<LineNotes[]> {
  const target = to === "uk" ? "Ukrainian" : "simple English";
  const texts = song.lines.map((l) => l.text);
  const notes: LineNotes[] = [];
  // Довга пісня — частинами: відповідь на 40 рядків ще вміщається в один запит.
  for (let from = 0; from < texts.length; from += 40) {
    const part = texts.slice(from, from + 40);
    const answer = await askGemini({
      model: "flash",
      system: `You explain song lyrics to a language learner. For every numbered line return, in ${target}: "translation" — the natural meaning, not word for word; "expressions" — only idioms, phrasal verbs, slang, contractions of sung speech and unusual grammar in that line that a learner would misread (often none). For an expression: "text" copied exactly from the line, "meaning" — short, "note" — one short sentence in ${target}: the usual form, register or how it sounds when sung; empty if nothing useful. Return exactly ${part.length} items in "lines" in the same order.`,
      prompt: `Song: ${song.title}${song.artist ? `, ${song.artist}` : ""}\n${part
        .map((l, i) => `${i + 1}. ${l}`)
        .join("\n")}`,
      schema: NOTES_SCHEMA,
    });
    const parsed = parseSongNotes(answer, part);
    if (!parsed) throw new Error("line count mismatch");
    notes.push(...parsed);
  }
  await patchSong(song.id, { analysis: JSON.stringify(notes) });
  return notes;
}
