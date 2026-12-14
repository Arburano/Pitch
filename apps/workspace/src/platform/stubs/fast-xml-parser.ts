/**
 * Заглушка `fast-xml-parser` (див. linkedom.ts): стрічки новин (feeds.ts) у Workspace не читаються.
 * feeds.ts створює парсер під час імпорту, тож кидає лише `parse`.
 */
export class XMLParser {
  parse(_xml: string): never {
    throw new Error("XML parsing is not available in the Workspace app");
  }
}
