CREATE TABLE `agent_profile` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT 'violet' NOT NULL,
	`role` text DEFAULT '' NOT NULL,
	`instructions` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE `agent_thread` ADD `agent_id` text;