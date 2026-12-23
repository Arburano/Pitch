CREATE TABLE `sp_body_metric` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`kind` text NOT NULL,
	`value_int` integer NOT NULL,
	`local_date` text NOT NULL,
	`measured_at` integer NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `sp_body_metric_kind_date_idx` ON `sp_body_metric` (`kind`,`local_date`);--> statement-breakpoint
CREATE TABLE `sp_exercise` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`key` text NOT NULL,
	`source` text NOT NULL,
	`name` text NOT NULL,
	`name_uk` text,
	`primary_json` text DEFAULT '[]' NOT NULL,
	`secondary_json` text DEFAULT '[]' NOT NULL,
	`equipment` text,
	`mechanic` text,
	`mode` text DEFAULT 'reps' NOT NULL,
	`aliases_json` text DEFAULT '[]' NOT NULL,
	`increment_g` integer,
	`notes` text,
	`archived` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sp_exercise_key_idx` ON `sp_exercise` (`key`);--> statement-breakpoint
CREATE TABLE `sp_photo` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`local_date` text NOT NULL,
	`pose` text NOT NULL,
	`file_ref` text NOT NULL,
	`width` integer,
	`height` integer,
	`device_id_origin` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sp_photo_local_date_idx` ON `sp_photo` (`local_date`);--> statement-breakpoint
CREATE TABLE `sp_plan` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`name_uk` text,
	`goal` text,
	`source` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`units` text DEFAULT 'kg' NOT NULL,
	`length_weeks` integer DEFAULT 1 NOT NULL,
	`days_per_week` integer,
	`weeks_json` text DEFAULT '[]' NOT NULL,
	`progression_json` text DEFAULT '{}' NOT NULL,
	`start_date` text,
	`notes` text,
	`schema_version` integer DEFAULT 1 NOT NULL,
	`source_text` text
);
--> statement-breakpoint
CREATE INDEX `sp_plan_status_idx` ON `sp_plan` (`status`);--> statement-breakpoint
CREATE TABLE `sp_plan_day` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`plan_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`name_uk` text,
	`ord` integer DEFAULT 0 NOT NULL,
	`weekday` integer,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `sp_plan_day_plan_idx` ON `sp_plan_day` (`plan_id`);--> statement-breakpoint
CREATE TABLE `sp_plan_item` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`day_id` text NOT NULL,
	`ord` integer DEFAULT 0 NOT NULL,
	`exercise_key` text NOT NULL,
	`group_label` text,
	`sets` integer NOT NULL,
	`reps_min` integer,
	`reps_max` integer,
	`duration_min_s` integer,
	`duration_max_s` integer,
	`rir_min` integer,
	`rir_max` integer,
	`rest_s` integer,
	`warmup_sets` integer DEFAULT 0 NOT NULL,
	`technique` text,
	`load_json` text,
	`progression_json` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `sp_plan_item_day_idx` ON `sp_plan_item` (`day_id`);--> statement-breakpoint
CREATE TABLE `sp_set` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`workout_id` text NOT NULL,
	`exercise_key` text NOT NULL,
	`plan_item_id` text,
	`ord` integer DEFAULT 0 NOT NULL,
	`kind` text DEFAULT 'work' NOT NULL,
	`group_label` text,
	`load_g` integer,
	`reps` integer,
	`duration_s` integer,
	`distance_m` integer,
	`rir` integer,
	`bodyweight_g` integer,
	`completed_at` integer
);
--> statement-breakpoint
CREATE INDEX `sp_set_workout_idx` ON `sp_set` (`workout_id`);--> statement-breakpoint
CREATE INDEX `sp_set_exercise_idx` ON `sp_set` (`exercise_key`);--> statement-breakpoint
CREATE TABLE `sp_setting` (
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
CREATE TABLE `sp_workout` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`plan_id` text,
	`day_id` text,
	`week_index` integer,
	`title` text NOT NULL,
	`local_date` text NOT NULL,
	`time_zone` text,
	`started_at` integer,
	`ended_at` integer,
	`status` text DEFAULT 'active' NOT NULL,
	`session_rpe` integer,
	`note` text,
	`source` text DEFAULT 'session' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sp_workout_local_date_idx` ON `sp_workout` (`local_date`);--> statement-breakpoint
CREATE INDEX `sp_workout_plan_idx` ON `sp_workout` (`plan_id`);