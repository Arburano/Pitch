CREATE TABLE `ai_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `benchmark_result` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`run_id` text NOT NULL,
	`test` text NOT NULL,
	`value` real NOT NULL,
	`spread` real DEFAULT 0 NOT NULL,
	`trials` integer NOT NULL,
	`input` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `benchmark_result_run_idx` ON `benchmark_result` (`run_id`);--> statement-breakpoint
CREATE TABLE `book` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`title` text NOT NULL,
	`author` text,
	`format` text NOT NULL,
	`file_hash` text NOT NULL,
	`lang` text,
	`words` integer DEFAULT 0 NOT NULL,
	`sections` integer DEFAULT 0 NOT NULL,
	`position_section` integer DEFAULT 0 NOT NULL,
	`position_block` integer DEFAULT 0 NOT NULL,
	`progress` real DEFAULT 0 NOT NULL,
	`last_read_at` integer,
	`finished` integer DEFAULT false NOT NULL,
	`ai_allowed` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX `book_hash_idx` ON `book` (`file_hash`);--> statement-breakpoint
CREATE TABLE `book_mark` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`book_id` text NOT NULL,
	`section` integer,
	`start_block` integer,
	`start_offset` integer,
	`end_block` integer,
	`end_offset` integer,
	`quote` text,
	`kind` text NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `book_mark_book_idx` ON `book_mark` (`book_id`);--> statement-breakpoint
CREATE TABLE `book_section` (
	`book_id` text NOT NULL,
	`idx` integer NOT NULL,
	`title` text NOT NULL,
	`level` integer DEFAULT 1 NOT NULL,
	`words` integer NOT NULL,
	`blocks` text NOT NULL,
	PRIMARY KEY(`book_id`, `idx`)
);
--> statement-breakpoint
CREATE TABLE `reading_attempt` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`mode` text NOT NULL,
	`wpm` real NOT NULL,
	`words` integer NOT NULL,
	`correct` integer DEFAULT 0 NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`source_kind` text NOT NULL,
	`source_id` text,
	`duration_ms` integer NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reading_attempt_at_idx` ON `reading_attempt` (`at`);--> statement-breakpoint
CREATE TABLE `song` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`artist` text DEFAULT '' NOT NULL,
	`lang` text DEFAULT 'en' NOT NULL,
	`audio_ref` text,
	`duration_ms` integer,
	`lines` text NOT NULL,
	`timed` integer DEFAULT false NOT NULL,
	`source` text NOT NULL,
	`analysis` text,
	`position_ms` integer DEFAULT 0 NOT NULL,
	`added_at` integer NOT NULL,
	`opened_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `srs_card` ADD `kind` text DEFAULT 'word' NOT NULL;--> statement-breakpoint
ALTER TABLE `srs_card` ADD `front` text;--> statement-breakpoint
ALTER TABLE `srs_card` ADD `back` text;--> statement-breakpoint
ALTER TABLE `srs_card` ADD `learning_steps` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `srs_card_ref_idx` ON `srs_card` (`word_id`);--> statement-breakpoint
ALTER TABLE `vocab_context` ADD `source_kind` text;--> statement-breakpoint
ALTER TABLE `vocab_context` ADD `source_id` text;--> statement-breakpoint
ALTER TABLE `vocab_context` ADD `source_title` text;--> statement-breakpoint
ALTER TABLE `vocab_word` ADD `meaning` text;--> statement-breakpoint
ALTER TABLE `vocab_word` ADD `ipa` text;