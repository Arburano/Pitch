CREATE TABLE `ws_day_plan` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`local_date` text NOT NULL,
	`template_id` text,
	`blocks_json` text,
	`skip_json` text DEFAULT '[]' NOT NULL,
	`items_json` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`accepted_at` text,
	`summary` text,
	`summary_model` text
);
--> statement-breakpoint
CREATE INDEX `ws_day_plan_date_idx` ON `ws_day_plan` (`local_date`);--> statement-breakpoint
CREATE TABLE `ws_day_template` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`weekdays_json` text DEFAULT '[]' NOT NULL,
	`wake_time` text DEFAULT '08:00' NOT NULL,
	`sleep_time` text DEFAULT '23:30' NOT NULL,
	`morning_offset_min` integer DEFAULT 10 NOT NULL,
	`blocks_json` text DEFAULT '[]' NOT NULL,
	`quiet_json` text DEFAULT '{}' NOT NULL,
	`nudge_json` text DEFAULT '{}' NOT NULL,
	`sort_key` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE `ws_task` ADD `estimate_min` integer;--> statement-breakpoint
ALTER TABLE `ws_task` ADD `plan_date` text;--> statement-breakpoint
ALTER TABLE `ws_task` ADD `plan_time` text;