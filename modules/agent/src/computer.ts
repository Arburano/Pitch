import { defineCommand } from "@study/commands";
import { z } from "zod";
import { AgentError } from "./errors";

/**
 * Пошук у файлах цього комп'ютера: фото, відео, звуки, документи. Шукає AI Dock (його індекс і
 * модель), він же вирішує, що віддати: уривки — лише з дозволу, приватні теми архіву — ніколи.
 */
export interface FileSearchQuery {
  query: string;
  kinds: string[];
  limit: number;
}

export interface FoundFile {
  path: string;
  name: string;
  kind: string;
  size: number;
  /** Мілісекунди від 1970. */
  modified: number;
  snippet?: string;
  atSeconds?: number;
}

export interface FileSearchReply {
  /** `false` — власник вимкнув пошук для агента в AI Dock. */
  allowed: boolean;
  fragments: boolean;
  results: FoundFile[];
  /** Скільки файлів уже пораховано з усіх: решта знаходиться лише за назвою. */
  indexed: number;
  total: number;
}

export interface FileSearchHost {
  search(query: FileSearchQuery): Promise<FileSearchReply>;
}

export interface ComputerCtx {
  files?: FileSearchHost;
}

export const filesSearch = defineCommand({
  id: "files.search",
  summary:
    "Find the user's own photos, videos, audio, documents and other files on this computer by describing the content (via AI Dock)",
  mutates: false,
  input: z.object({
    query: z.string().min(2).max(300).describe("what to find, in the user's words"),
    kinds: z
      .array(z.enum(["photo", "video", "audio", "document", "file"]))
      .max(5)
      .default([])
      .describe("only these types; empty = all"),
    limit: z.number().int().min(1).max(20).default(8),
  }),
  run: async (i, ctx: ComputerCtx) => {
    if (!ctx.files) {
      throw new AgentError("invalid", "File search works only on a computer with AI Dock");
    }
    const reply = await ctx.files.search(i);
    if (!reply.allowed) {
      throw new AgentError("policy", "The owner turned off agent search in AI Dock settings");
    }
    return {
      results: reply.results.map(({ modified, size, ...file }) => ({
        ...file,
        modified: new Date(modified).toISOString(),
        sizeKB: Math.ceil(size / 1024),
      })),
      indexed: reply.indexed,
      total: reply.total,
      fragments: reply.fragments,
    };
  },
});

export const computerCommands = [filesSearch];
