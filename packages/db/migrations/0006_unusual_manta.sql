CREATE TABLE `ws_time_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`task_id` text,
	`project_id` text,
	`kind` text NOT NULL,
	`planned_minutes` integer,
	`started_at` text NOT NULL,
	`ended_at` text,
	`paused_ms` integer DEFAULT 0 NOT NULL,
	`paused_at` text,
	`note` text,
	`source` text DEFAULT 'user' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ws_time_entry_started_idx` ON `ws_time_entry` (`started_at`);--> statement-breakpoint
CREATE INDEX `ws_time_entry_project_idx` ON `ws_time_entry` (`project_id`);--> statement-breakpoint
CREATE INDEX `ws_time_entry_task_idx` ON `ws_time_entry` (`task_id`);