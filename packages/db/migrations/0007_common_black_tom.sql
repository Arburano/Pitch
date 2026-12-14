CREATE TABLE `agent_message` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`thread_id` text NOT NULL,
	`role` text NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`seq` integer DEFAULT 0 NOT NULL,
	`trace_json` text DEFAULT '[]' NOT NULL,
	`proposal_ids_json` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `agent_message_thread_idx` ON `agent_message` (`thread_id`,`seq`);--> statement-breakpoint
CREATE TABLE `agent_proposal` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`command` text NOT NULL,
	`input_json` text NOT NULL,
	`summary` text NOT NULL,
	`reason` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`decided_at` text,
	`result_json` text,
	`thread_id` text
);
--> statement-breakpoint
CREATE INDEX `agent_proposal_status_idx` ON `agent_proposal` (`status`);--> statement-breakpoint
CREATE TABLE `agent_proposal_decision` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`proposal_id` text NOT NULL,
	`status` text NOT NULL,
	`decided_at` text NOT NULL,
	`result_json` text,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `agent_proposal_decision_proposal_idx` ON `agent_proposal_decision` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `agent_thread` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`title` text NOT NULL
);
