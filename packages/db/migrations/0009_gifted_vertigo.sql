CREATE TABLE `ws_setting` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`key` text NOT NULL,
	`value_json` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `agent_message` ADD `model` text;--> statement-breakpoint
ALTER TABLE `agent_thread` ADD `model` text;