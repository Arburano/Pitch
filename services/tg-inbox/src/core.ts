/**
 * Чиста логіка Telegram-бота архіву (без Apps Script): що зберегти з оновлень Bot API,
 * у яку тему, які повідомлення потім видалити. Обгортка — `gas.ts`.
 */

export interface TgChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
  username?: string;
}

export interface TgFile {
  file_id: string;
  file_unique_id: string;
  file_size?: number;
  file_name?: string;
  mime_type?: string;
  width?: number;
}

export interface TgEntity {
  type: string;
  offset: number;
  length: number;
  url?: string;
}

export type TgOrigin =
  | { type: "channel"; chat: TgChat; message_id: number; author_signature?: string }
  | { type: "user"; sender_user: { first_name: string; last_name?: string; username?: string } }
  | { type: "hidden_user"; sender_user_name: string }
  | { type: "chat"; sender_chat: TgChat };

export interface TgMessage {
  message_id: number;
  date: number;
  chat: TgChat;
  from?: { id: number; is_bot?: boolean };
  message_thread_id?: number;
  is_topic_message?: boolean;
  media_group_id?: string;
  text?: string;
  caption?: string;
  entities?: TgEntity[];
  caption_entities?: TgEntity[];
  photo?: TgFile[];
  video?: TgFile;
  animation?: TgFile;
  document?: TgFile;
  audio?: TgFile;
  voice?: TgFile;
  video_note?: TgFile;
  forward_origin?: TgOrigin;
  reply_to_message?: TgMessage;
  forum_topic_created?: { name: string };
  forum_topic_edited?: { name?: string };
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
}

/** Bot API віддає ботам файли лише до 20 МБ. */
export const MAX_BOT_FILE = 20 * 1024 * 1024;

export interface CaptureMedia {
  fileId: string;
  fileUniqueId: string;
  name: string;
  mime?: string;
  size?: number;
  /** Більше 20 МБ: бот не може завантажити, лишається лише посилання. */
  tooBig?: boolean;
  /** Id файлу на Google Drive, коли вже збережено. */
  driveId?: string;
}

/** Один запис для архіву (альбом — один запис). Зберігається як `<id>.json` на Drive. */
export interface Capture {
  id: string;
  chatId: number;
  messageIds: number[];
  /** ISO 8601 UTC. */
  date: string;
  text: string;
  /** Назва теми форуму — тема архіву з тією ж назвою. */
  topic?: string;
  /** Звідки переслано: «Канал», «Ім'я». */
  origin?: string;
  media: CaptureMedia[];
}

export interface BotState {
  /** `<chatId>:<threadId>` → назва теми форуму. */
  topics: Record<string, string>;
  /** Сторонні чати, яким уже пояснили, як підключитись. */
  told: number[];
}

export interface PollPlan {
  captures: Capture[];
  /** Сторонні чати: один раз відповісти їм їхнім id. */
  strangers: number[];
  /** `/start` у дозволеному чаті: відповісти підказкою. */
  greet: number[];
  state: BotState;
  /** Наступний `offset` для `getUpdates`. */
  offset: number | null;
}

const topicKey = (chatId: number, thread: number) => `${chatId}:${thread}`;

/** Текст з розкритими прихованими посиланнями: «назва (url)». */
export function expandLinks(text: string, entities: TgEntity[] = []): string {
  const links = entities
    .filter((e) => e.type === "text_link" && e.url)
    .sort((a, b) => b.offset - a.offset);
  let out = text;
  for (const e of links) {
    const label = out.slice(e.offset, e.offset + e.length);
    if (label.trim() === e.url) continue;
    out = `${out.slice(0, e.offset)}${label} (${e.url})${out.slice(e.offset + e.length)}`;
  }
  return out;
}

/** Посилання на пост публічного каналу й підпис джерела. */
export function originOf(o: TgOrigin | undefined): { link?: string; name?: string } {
  if (!o) return {};
  switch (o.type) {
    case "channel": {
      const name = o.chat.title ?? o.chat.username;
      const link = o.chat.username ? `https://t.me/${o.chat.username}/${o.message_id}` : undefined;
      return { ...(link ? { link } : {}), ...(name ? { name } : {}) };
    }
    case "user": {
      const u = o.sender_user;
      return { name: [u.first_name, u.last_name].filter(Boolean).join(" ") };
    }
    case "hidden_user":
      return { name: o.sender_user_name };
    case "chat":
      return o.sender_chat.title ? { name: o.sender_chat.title } : {};
  }
}

/** Файли повідомлення; для фото — найбільший розмір. */
export function mediaOf(m: TgMessage): CaptureMedia[] {
  const file = (f: TgFile, fallback: string, mime?: string): CaptureMedia => {
    const media: CaptureMedia = {
      fileId: f.file_id,
      fileUniqueId: f.file_unique_id,
      name: f.file_name ?? fallback,
    };
    const type = f.mime_type ?? mime;
    if (type) media.mime = type;
    if (f.file_size !== undefined) {
      media.size = f.file_size;
      if (f.file_size > MAX_BOT_FILE) media.tooBig = true;
    }
    return media;
  };
  const id = m.message_id;
  const out: CaptureMedia[] = [];
  if (m.photo && m.photo.length > 0) {
    const best = [...m.photo].sort(
      (a, b) => (b.file_size ?? b.width ?? 0) - (a.file_size ?? a.width ?? 0),
    )[0] as TgFile;
    out.push(file(best, `photo_${id}.jpg`, "image/jpeg"));
  }
  if (m.video) out.push(file(m.video, `video_${id}.mp4`, "video/mp4"));
  if (m.animation) out.push(file(m.animation, `animation_${id}.mp4`, "video/mp4"));
  if (m.video_note) out.push(file(m.video_note, `video_note_${id}.mp4`, "video/mp4"));
  if (m.document && !m.animation) out.push(file(m.document, `file_${id}`));
  if (m.audio) out.push(file(m.audio, `audio_${id}.mp3`, "audio/mpeg"));
  if (m.voice) out.push(file(m.voice, `voice_${id}.ogg`, "audio/ogg"));
  return out;
}

/** Текст запису: посилання на пост каналу першим рядком (стане `url` запису), далі текст. */
export function captureText(m: TgMessage): string {
  const body =
    m.text !== undefined
      ? expandLinks(m.text, m.entities)
      : expandLinks(m.caption ?? "", m.caption_entities);
  const { link } = originOf(m.forward_origin);
  return [link, body.trim()].filter((s) => s && s !== "").join("\n\n");
}

/**
 * Розбирає пачку оновлень: дозволені повідомлення → записи (альбоми зливаються в один),
 * назви тем запам'ятовуються, службові повідомлення тем не чіпаються.
 */
export function planPoll(
  updates: TgUpdate[],
  prev: BotState,
  allowed: ReadonlySet<number>,
): PollPlan {
  const state: BotState = { topics: { ...prev.topics }, told: [...prev.told] };
  const byId = new Map<string, Capture>();
  const strangers: number[] = [];
  const greet: number[] = [];
  let offset: number | null = null;

  for (const u of updates) {
    offset = Math.max(offset ?? 0, u.update_id + 1);
    const m = u.message;
    if (!m || m.from?.is_bot) continue;
    const chatId = m.chat.id;
    if (!allowed.has(chatId)) {
      if (!state.told.includes(chatId) && !strangers.includes(chatId)) strangers.push(chatId);
      continue;
    }
    const thread = m.is_topic_message ? m.message_thread_id : undefined;
    const created = m.forum_topic_created?.name ?? m.forum_topic_edited?.name;
    if (created && m.message_thread_id !== undefined) {
      state.topics[topicKey(chatId, m.message_thread_id)] = created;
      continue; // службове: видалення такого повідомлення видалило б тему
    }
    if (m.text?.startsWith("/start") || m.text === "/help") {
      greet.push(chatId);
      continue;
    }
    const text = captureText(m);
    const media = mediaOf(m);
    if (text === "" && media.length === 0) continue;

    let topic: string | undefined;
    if (thread !== undefined) {
      const fromReply = m.reply_to_message?.forum_topic_created?.name;
      if (fromReply) state.topics[topicKey(chatId, thread)] = fromReply;
      topic = state.topics[topicKey(chatId, thread)];
    }
    const { name } = originOf(m.forward_origin);
    const id = m.media_group_id ? `${chatId}_g${m.media_group_id}` : `${chatId}_${m.message_id}`;
    const existing = byId.get(id);
    if (existing) {
      existing.messageIds.push(m.message_id);
      existing.media.push(...media);
      if (existing.text === "" && text !== "") existing.text = text;
      continue;
    }
    const capture: Capture = {
      id: String(id).replace(/[^\w-]/g, "_"),
      chatId,
      messageIds: [m.message_id],
      date: new Date(m.date * 1000).toISOString(),
      text,
      media,
    };
    if (topic) capture.topic = topic;
    if (name) capture.origin = name;
    byId.set(id, capture);
  }
  state.told.push(...strangers);
  return { captures: [...byId.values()], strangers, greet, state, offset };
}

/** Дописати до збереженого запису частину альбому, що прийшла в наступному опитуванні. */
export function mergeCapture(saved: Capture, next: Capture): Capture {
  const known = new Set(saved.media.map((m) => m.fileUniqueId));
  return {
    ...saved,
    text: saved.text === "" ? next.text : saved.text,
    messageIds: [...new Set([...saved.messageIds, ...next.messageIds])],
    media: [...saved.media, ...next.media.filter((m) => !known.has(m.fileUniqueId))],
  };
}

/** ALLOWED_CHATS: «123, -100456» → множина id. */
export function parseAllowed(value: string | null | undefined): Set<number> {
  return new Set(
    (value ?? "")
      .split(/[\s,;]+/)
      .map((s) => Number(s))
      .filter((n) => Number.isInteger(n) && n !== 0),
  );
}

/** Порівняння ключа за сталий час. */
export function keysEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type ApiRequest =
  | { action: "list" }
  | { action: "file"; id: string }
  | { action: "ack"; ids: string[] };

/** Тіло POST від пристрою: ключ + дія. */
export function parseApiRequest(body: unknown, apiKey: string): ApiRequest | { error: string } {
  if (typeof body !== "object" || body === null) return { error: "bad_request" };
  const b = body as Record<string, unknown>;
  if (typeof b.key !== "string" || !keysEqual(b.key, apiKey)) return { error: "unauthorized" };
  if (b.action === "list") return { action: "list" };
  if (b.action === "file" && typeof b.id === "string" && b.id !== "")
    return { action: "file", id: b.id };
  if (b.action === "ack" && Array.isArray(b.ids) && b.ids.every((i) => typeof i === "string"))
    return { action: "ack", ids: b.ids as string[] };
  return { error: "bad_request" };
}

export const STRANGER_REPLY = (chatId: number) =>
  `Цей чат не підключено до архіву. Додай ${chatId} у властивість ALLOWED_CHATS скрипта, якщо це твій чат.`;

export const GREETING =
  "Пересилай сюди пости, посилання, фото й відео — я збережу їх в архів і приберу з чату. " +
  "У групі з темами тема групи стане темою архіву. Перевіряю раз на 10 хвилин.";
