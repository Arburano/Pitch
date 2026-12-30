CREATE TABLE `ws_goal` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`period` text NOT NULL,
	`period_key` text NOT NULL,
	`title` text NOT NULL,
	`done_at` text,
	`sort_key` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ws_goal_period_idx` ON `ws_goal` (`period_key`);