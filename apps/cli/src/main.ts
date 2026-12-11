import { join } from "node:path";
import { type AnyCommand, Registry, runCli } from "@study/commands";
import { type InboxCtx, inboxCommands } from "@study/inbox";
import { type MessagesCtx, messagesCommands } from "@study/messages";
import { Queue, Vault } from "@study/vault";
import { nodeFs } from "@study/vault/node";
import { loadConfig } from "./config";
import { FileProposalStore } from "./fileProposals";

type Ctx = InboxCtx & MessagesCtx;

const config = await loadConfig();
const root = config.inbox.replace(/\\/g, "/");
const ctx: Ctx = {
  vault: new Vault(nodeFs, root, { deviceKind: "pc" }),
  queue: new Queue(nodeFs, root, { deviceId: config.deviceId, deviceKind: "pc" }),
};
const commands: AnyCommand<Ctx>[] = [...inboxCommands, ...messagesCommands];
const registry = new Registry(commands, new FileProposalStore(join(config.inbox, "proposals")));

process.exitCode = await runCli(process.argv.slice(2), registry, ctx, {
  out: (t) => process.stdout.write(`${t}\n`),
  err: (t) => process.stderr.write(`${t}\n`),
});
