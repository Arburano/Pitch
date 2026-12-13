CREATE TABLE `fin_account` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`currency` text NOT NULL,
	`opening_balance_minor` integer DEFAULT 0 NOT NULL,
	`institution` text,
	`icon` text DEFAULT 'wallet' NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`rate_bp` integer,
	`matures_on` text
);
--> statement-breakpoint
CREATE TABLE `fin_budget` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`month` text NOT NULL,
	`category_id` text,
	`limit_minor` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fin_category` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`parent_id` text,
	`icon` text DEFAULT 'tag' NOT NULL,
	`color_slot` integer DEFAULT 1 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fin_holding` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`account_id` text NOT NULL,
	`symbol` text NOT NULL,
	`asset` text NOT NULL,
	`quantity` text NOT NULL,
	`cost_minor` integer,
	`currency` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fin_market_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`fetched_at` integer NOT NULL,
	`source` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fin_setting` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fin_subscription` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`title` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`account_id` text NOT NULL,
	`category_id` text,
	`period` text NOT NULL,
	`every` integer DEFAULT 1 NOT NULL,
	`next_charge_on` text NOT NULL,
	`remind_days_before` integer DEFAULT 1 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE TABLE `fin_tx` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` text NOT NULL,
	`device_id` text NOT NULL,
	`is_deleted` integer DEFAULT false NOT NULL,
	`kind` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`account_id` text NOT NULL,
	`category_id` text,
	`to_account_id` text,
	`to_amount_minor` integer,
	`base_amount_minor` integer NOT NULL,
	`fx_rate` text,
	`title` text NOT NULL,
	`note` text,
	`counterparty` text,
	`tag` text,
	`subscription_id` text,
	`occurred_at` integer NOT NULL,
	`local_date` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `fin_tx_local_date_idx` ON `fin_tx` (`local_date`);--> statement-breakpoint
CREATE INDEX `fin_tx_account_idx` ON `fin_tx` (`account_id`);--> statement-breakpoint
CREATE INDEX `fin_tx_category_idx` ON `fin_tx` (`category_id`);