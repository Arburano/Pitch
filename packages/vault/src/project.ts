import type { Json } from "./item";

/** Тема: погляд на `projects/<slug>.json` (schemas/project.schema.json). */
export class Project {
  constructor(readonly json: Json) {}
  get id(): string {
    return this.json.id as string;
  }
  get name(): string {
    return this.json.name as string;
  }
  get description(): string {
    return typeof this.json.description === "string" ? this.json.description : "";
  }
  get archived(): boolean {
    return this.json.archived === true;
  }
  /** Записи теми ніколи не надсилаються в AI API. */
  get localOnly(): boolean {
    return this.json.localOnly === true;
  }
}
