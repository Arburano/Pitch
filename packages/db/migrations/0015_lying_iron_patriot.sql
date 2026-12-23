CREATE TABLE `lesson_attempt` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`course` text NOT NULL,
	`lesson` text NOT NULL,
	`correct` integer NOT NULL,
	`total` integer NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `lesson_attempt_course_idx` ON `lesson_attempt` (`course`,`lesson`);