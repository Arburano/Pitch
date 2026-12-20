import { type AnyCommand, defineCommand } from "@study/commands";
import { z } from "zod";
import { type NotesCtx, storeOf } from "./context";

const path = z.string().min(1).describe("vault-relative note path, e.g. 'Projects/Idea.md'");
const folder = z.string().describe("vault-relative folder path; '' is the vault root");
const tags = z.array(z.string()).describe("tags without '#'");

export const noteList = defineCommand({
  id: "notes.list",
  summary: "List notes in a folder (optionally recursive), sorted by updated, created or title.",
  mutates: false,
  input: z.object({
    folder: folder.default(""),
    recursive: z.boolean().default(false),
    sort: z.enum(["updated", "created", "title"]).default("updated"),
    pinned: z.boolean().optional().describe("only pinned (true) or only unpinned (false) notes"),
  }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).list(i),
});

export const noteGet = defineCommand({
  id: "notes.get",
  summary: "Read a note: front matter, body, outgoing links, backlinks and headings.",
  mutates: false,
  input: z.object({ path }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).get(i.path),
});

export const noteBacklinks = defineCommand({
  id: "notes.backlinks",
  summary: "Notes that link to the given note, with the line that contains the link.",
  mutates: false,
  input: z.object({ path }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).backlinks(i.path),
});

export const noteResolve = defineCommand({
  id: "notes.resolve",
  summary:
    "Resolve a [[wiki link]] like Obsidian: path (null if missing), ambiguous flag and all candidates.",
  mutates: false,
  input: z.object({
    link: z
      .string()
      .min(1)
      .describe("'Title', 'folder/Title', 'Title#Heading' or '[[Title|alias]]'"),
    from: path.optional().describe("note that contains the link (prefers its folder)"),
  }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).resolveLink(i.link, i.from),
});

export const noteCreate = defineCommand({
  id: "notes.create",
  summary: "Create '<Title>.md' in a folder with created/updated/tags front matter.",
  mutates: true,
  input: z.object({
    folder: folder.default(""),
    title: z.string().min(1),
    body: z.string().default(""),
    tags: tags.default([]),
  }),
  run: (i, ctx: NotesCtx, meta) =>
    storeOf(ctx).create({
      ...i,
      now: ctx.now(),
      ...(meta?.proposalId ? { proposal: meta.proposalId } : {}),
    }),
});

export const noteUpdate = defineCommand({
  id: "notes.update",
  summary: "Replace a note's body and/or tags; sets 'updated'.",
  mutates: true,
  input: z.object({
    path,
    body: z.string().optional(),
    tags: tags.optional(),
    baseUpdated: z
      .string()
      .nullable()
      .optional()
      .describe("'updated' the editor started from; a different value on disk = conflict"),
  }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).update({ ...i, now: ctx.now() }),
});

export const noteRename = defineCommand({
  id: "notes.rename",
  summary: "Rename a note (new title = file name) and update [[links]] to it across the vault.",
  mutates: true,
  input: z.object({ path, title: z.string().min(1) }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).rename(i.path, i.title),
});

export const noteMove = defineCommand({
  id: "notes.move",
  summary: "Move a note to another folder; links that would break are rewritten.",
  mutates: true,
  input: z.object({ path, folder }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).move(i.path, i.folder),
});

export const noteDelete = defineCommand({
  id: "notes.delete",
  summary:
    "Move a note to the vault's .trash/ folder (restorable); reports notes whose links break.",
  mutates: true,
  input: z.object({ path }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).delete(i.path),
});

export const noteRestore = defineCommand({
  id: "notes.restore",
  summary: "Restore a note from .trash/ to its original folder.",
  mutates: true,
  input: z.object({ trashPath: z.string().min(1).describe("path from notes.trash.list") }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).restore(i.trashPath),
});

export const trashList = defineCommand({
  id: "notes.trash.list",
  summary: "Notes in the vault's .trash/ folder with their original paths.",
  mutates: false,
  input: z.object({}),
  run: (_i, ctx: NotesCtx) => storeOf(ctx).trashList(),
});

export const notePin = defineCommand({
  id: "notes.pin",
  summary: "Pin a note (front matter 'pinned: true').",
  mutates: true,
  input: z.object({ path }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).setPinned(i.path, true),
});

export const noteUnpin = defineCommand({
  id: "notes.unpin",
  summary: "Unpin a note (removes 'pinned' from front matter).",
  mutates: true,
  input: z.object({ path }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).setPinned(i.path, false),
});

export const noteRecent = defineCommand({
  id: "notes.recent",
  summary: "Most recently updated notes.",
  mutates: false,
  input: z.object({ limit: z.number().int().min(1).max(500).default(20) }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).recent(i.limit),
});

export const noteSearch = defineCommand({
  id: "notes.search",
  summary:
    "Full-text search over notes (title > heading > body; last word as prefix) with snippets and match ranges.",
  mutates: false,
  input: z.object({
    query: z.string().default(""),
    folder: folder.optional().describe("only this folder and its subfolders"),
    tag: z.string().optional().describe("only notes with this tag (or its nested tags)"),
    since: z.string().optional().describe("only notes updated at or after this ISO 8601 time"),
    limit: z.number().int().min(1).max(500).default(50),
  }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).searchNotes(i),
});

export const noteTags = defineCommand({
  id: "notes.tags",
  summary: "All tags in the vault with note counts.",
  mutates: false,
  input: z.object({}),
  run: (_i, ctx: NotesCtx) => storeOf(ctx).tags(),
});

export const notesRebuild = defineCommand({
  id: "notes.rebuild",
  summary: "Re-read the whole vault from files (after external changes, e.g. Syncthing).",
  mutates: false,
  input: z.object({}),
  run: (_i, ctx: NotesCtx) => storeOf(ctx).rebuild(),
});

export const notesRefresh = defineCommand({
  id: "notes.refresh",
  summary:
    "Re-read only these note files after they were written outside the notes commands (e.g. the Задачі.md task mirror).",
  mutates: false,
  input: z.object({ paths: z.array(z.string().min(1)).max(500) }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).refresh(i.paths),
});

export const folderList = defineCommand({
  id: "notes.folder.list",
  summary: "Folder tree of the vault with note counts (direct and total).",
  mutates: false,
  input: z.object({}),
  run: (_i, ctx: NotesCtx) => storeOf(ctx).folderTree(),
});

export const folderCreate = defineCommand({
  id: "notes.folder.create",
  summary: "Create a folder (fails if it exists).",
  mutates: true,
  input: z.object({ path: folder.min(1) }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).createFolder(i.path),
});

export const folderEnsure = defineCommand({
  id: "notes.folder.ensure",
  summary: "Create a folder if missing (e.g. a project's notes folder); idempotent.",
  mutates: true,
  input: z.object({ path: folder }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).ensureFolder(i.path),
});

export const folderRename = defineCommand({
  id: "notes.folder.rename",
  summary: "Rename a folder in place; links that would break are rewritten.",
  mutates: true,
  input: z.object({ path: folder.min(1), name: z.string().min(1) }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).renameFolder(i.path, i.name),
});

export const folderDelete = defineCommand({
  id: "notes.folder.delete",
  summary: "Delete a folder: only if empty, or after moving its contents to the parent folder.",
  mutates: true,
  input: z.object({
    path: folder.min(1),
    mode: z.enum(["empty", "moveToParent"]).default("empty"),
  }),
  run: (i, ctx: NotesCtx) => storeOf(ctx).deleteFolder(i.path, i.mode),
});

export const notesCommands: AnyCommand<NotesCtx>[] = [
  noteList,
  noteGet,
  noteBacklinks,
  noteResolve,
  noteCreate,
  noteUpdate,
  noteRename,
  noteMove,
  noteDelete,
  noteRestore,
  trashList,
  notePin,
  noteUnpin,
  noteRecent,
  noteSearch,
  noteTags,
  notesRebuild,
  notesRefresh,
  folderList,
  folderCreate,
  folderEnsure,
  folderRename,
  folderDelete,
];
