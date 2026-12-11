/**
 * Telegram-бот архіву на Google Apps Script (окремий скрипт, не прив'язаний до таблиці).
 * Раз на 10 хв `pollTelegram` забирає нові повідомлення (`getUpdates`), зберігає пост і файли
 * в теку Google Drive, а потім видаляє повідомлення з чату. Пристрої забирають записи POST-запитом
 * (`life inbox telegram pull`) і підтверджують (`ack`) — тоді вони зникають і з Drive.
 *
 * Script properties: BOT_TOKEN (від @BotFather), API_KEY (для пристроїв), ALLOWED_CHATS (id чатів).
 * Службові: FOLDER_ID, OFFSET, STATE.
 */
import {
  type ApiRequest,
  type BotState,
  type Capture,
  GREETING,
  mergeCapture,
  parseAllowed,
  parseApiRequest,
  planPoll,
  STRANGER_REPLY,
  type TgUpdate,
} from "./core";

const props = () => PropertiesService.getScriptProperties();

function required(name: string): string {
  const v = props().getProperty(name);
  if (!v) throw new Error(`Script property ${name} is not set`);
  return v;
}

function tg<T>(method: string, payload: Record<string, unknown> = {}): T {
  const res = UrlFetchApp.fetch(`https://api.telegram.org/bot${required("BOT_TOKEN")}/${method}`, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  const body = JSON.parse(res.getContentText()) as {
    ok: boolean;
    result?: T;
    description?: string;
  };
  if (!body.ok) throw new Error(`Telegram ${method}: ${body.description ?? res.getResponseCode()}`);
  return body.result as T;
}

function folder(): GoogleAppsScript.Drive.Folder {
  const id = props().getProperty("FOLDER_ID");
  if (id) return DriveApp.getFolderById(id);
  const created = DriveApp.createFolder("LifeOS Telegram inbox");
  props().setProperty("FOLDER_ID", created.getId());
  return created;
}

function captureFile(
  dir: GoogleAppsScript.Drive.Folder,
  id: string,
): GoogleAppsScript.Drive.File | null {
  const files = dir.getFilesByName(`${id}.json`);
  return files.hasNext() ? files.next() : null;
}

function readCapture(file: GoogleAppsScript.Drive.File): Capture {
  return JSON.parse(file.getBlob().getDataAsString("UTF-8")) as Capture;
}

/** Завантажує файли запису на Drive (до 20 МБ), записує `<id>.json`. */
function saveCapture(dir: GoogleAppsScript.Drive.Folder, next: Capture): Capture {
  const existing = captureFile(dir, next.id);
  const capture = existing ? mergeCapture(readCapture(existing), next) : next;
  const token = required("BOT_TOKEN");
  capture.media.forEach((m, i) => {
    if (m.driveId || m.tooBig) return;
    const file = tg<{ file_path?: string }>("getFile", { file_id: m.fileId });
    if (!file.file_path) return;
    const blob = UrlFetchApp.fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`)
      .getBlob()
      .setName(`${capture.id}_${i}_${m.name}`);
    m.driveId = dir.createFile(blob).getId();
  });
  const json = JSON.stringify(capture);
  if (existing) existing.setContent(json);
  else dir.createFile(`${capture.id}.json`, json, "application/json");
  return capture;
}

/** Тригер раз на 10 хв (створює `setup`). */
export function pollTelegram(): void {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const p = props();
    const offset = p.getProperty("OFFSET");
    const updates = tg<TgUpdate[]>("getUpdates", {
      ...(offset ? { offset: Number(offset) } : {}),
      timeout: 0,
      limit: 100,
      allowed_updates: ["message"],
    });
    if (updates.length === 0) return;
    const prev = JSON.parse(p.getProperty("STATE") ?? '{"topics":{},"told":[]}') as BotState;
    const plan = planPoll(updates, prev, parseAllowed(p.getProperty("ALLOWED_CHATS")));
    const dir = folder();
    for (const c of plan.captures) {
      saveCapture(dir, c);
      // Пост уже на Drive: прибираємо з чату. Без прав адміністратора в групі — лишається.
      for (const id of c.messageIds) {
        try {
          tg("deleteMessage", { chat_id: c.chatId, message_id: id });
        } catch (e) {
          console.warn(String(e));
        }
      }
    }
    for (const chatId of plan.strangers)
      tg("sendMessage", { chat_id: chatId, text: STRANGER_REPLY(chatId) });
    for (const chatId of plan.greet) tg("sendMessage", { chat_id: chatId, text: GREETING });
    p.setProperty("STATE", JSON.stringify(plan.state));
    // Зсув — лише після збереження: збій посередині повторить пачку, а `mergeCapture` не задвоїть файли.
    if (plan.offset !== null) p.setProperty("OFFSET", String(plan.offset));
  } finally {
    lock.releaseLock();
  }
}

/** Запустити один раз з редактора: тека, вимкнений webhook, тригер кожні 10 хв. */
export function setup(): void {
  required("BOT_TOKEN");
  required("API_KEY");
  folder();
  tg("deleteWebhook", {});
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === "pollTelegram") ScriptApp.deleteTrigger(t);
  }
  ScriptApp.newTrigger("pollTelegram").timeBased().everyMinutes(10).create();
  console.log("Ready: pollTelegram runs every 10 minutes.");
}

function json(value: unknown): GoogleAppsScript.Content.TextOutput {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function inFolder(file: GoogleAppsScript.Drive.File, dir: GoogleAppsScript.Drive.Folder): boolean {
  const parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === dir.getId()) return true;
  return false;
}

function handle(req: ApiRequest): unknown {
  const dir = folder();
  switch (req.action) {
    case "list": {
      const captures: Capture[] = [];
      const files = dir.getFilesByType("application/json");
      while (files.hasNext()) captures.push(readCapture(files.next()));
      captures.sort((a, b) => a.date.localeCompare(b.date));
      return { ok: true, captures };
    }
    case "file": {
      const file = DriveApp.getFileById(req.id);
      if (!inFolder(file, dir)) return { ok: false, error: "not_found" };
      const blob = file.getBlob();
      return {
        ok: true,
        name: file.getName(),
        mime: blob.getContentType(),
        base64: Utilities.base64Encode(blob.getBytes()),
      };
    }
    case "ack": {
      for (const id of req.ids) {
        const file = captureFile(dir, id);
        if (!file) continue;
        for (const m of readCapture(file).media) {
          if (!m.driveId) continue;
          try {
            DriveApp.getFileById(m.driveId).setTrashed(true);
          } catch (e) {
            console.warn(String(e));
          }
        }
        file.setTrashed(true);
      }
      return { ok: true };
    }
  }
}

export function doPost(e: GoogleAppsScript.Events.DoPost): GoogleAppsScript.Content.TextOutput {
  let body: unknown;
  try {
    body = JSON.parse(e.postData?.contents ?? "");
  } catch {
    return json({ ok: false, error: "bad_request" });
  }
  const req = parseApiRequest(body, required("API_KEY"));
  if ("error" in req) return json({ ok: false, error: req.error });
  return json(handle(req));
}

export function doGet(): GoogleAppsScript.Content.TextOutput {
  return json({ ok: true, service: "tg-inbox", v: 1 });
}
