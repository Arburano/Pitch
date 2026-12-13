CREATE TABLE `ws_project` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`goal` text,
	`status` text DEFAULT 'active' NOT NULL,
	`sort_key` text DEFAULT '' NOT NULL,
	`notes_folder` text,
	`icon` text,
	`due_date` text
);
--> statement-breakpoint
CREATE TABLE `ws_task` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`project_id` text,
	`parent_id` text,
	`title` text NOT NULL,
	`note_md` text,
	`status` text DEFAULT 'todo' NOT NULL,
	`priority` integer DEFAULT 4 NOT NULL,
	`due_at` text,
	`due_local_date` text,
	`due_local_time` text,
	`time_zone` text,
	`reminders_json` text DEFAULT '[]' NOT NULL,
	`repeat_rule` text,
	`checklist_json` text DEFAULT '[]' NOT NULL,
	`links_json` text DEFAULT '[]' NOT NULL,
	`sort_key` text DEFAULT '' NOT NULL,
	`completed_at` integer,
	`source` text DEFAULT 'user' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ws_task_project_idx` ON `ws_task` (`project_id`);--> statement-breakpoint
CREATE INDEX `ws_task_due_local_date_idx` ON `ws_task` (`due_local_date`);--> statement-breakpoint
CREATE INDEX `ws_task_status_idx` ON `ws_task` (`status`);