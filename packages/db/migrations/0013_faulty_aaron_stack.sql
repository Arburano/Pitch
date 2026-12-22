CREATE TABLE `ws_checkin` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`kind` text NOT NULL,
	`text` text,
	`started_at` text NOT NULL,
	`until` text NOT NULL,
	`source` text DEFAULT 'app' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ws_checkin_started_idx` ON `ws_checkin` (`started_at`);