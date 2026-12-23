CREATE TABLE `agent_question` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`thread_id` text NOT NULL,
	`message_id` text,
	`question` text NOT NULL,
	`options_json` text NOT NULL,
	`multi` integer DEFAULT false NOT NULL,
	`allow_other` integer DEFAULT false NOT NULL,
	`expires_at` text,
	`default_id` text,
	`status` text DEFAULT 'open' NOT NULL,
	`answer_json` text,
	`answered_at` text,
	`origin` text DEFAULT 'agent' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `agent_question_thread_idx` ON `agent_question` (`thread_id`,`status`);--> statement-breakpoint
ALTER TABLE `agent_message` ADD `answer_of` text;--> statement-breakpoint
ALTER TABLE `agent_message` ADD `answer_json` text;