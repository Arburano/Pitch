import { join } from "node:path";
import { Registry, runCli } from "@study/commands";
import { inboxCommands } from "@study/inbox";
import { Vault } from "@study/vault";
import { nodeFs } from "@study/vault/node";
import { loadConfig } from "./config";
import { FileProposalStore } from "./fileProposals";

const config = await loadConfig();
const vault = new Vault(nodeFs, config.inbox, { deviceKind: "pc" });
const registry = new Registry(
  inboxCommands,
  new FileProposalStore(join(config.inbox, "proposals")),
);

process.exitCode = await runCli(
  process.argv.slice(2),
  registry,
  { vault },
  {
    out: (t) => process.stdout.write(`${t}\n`),
    err: (t) => process.stderr.write(`${t}\n`),
  },
);
