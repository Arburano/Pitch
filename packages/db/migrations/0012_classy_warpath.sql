CREATE TABLE `ws_app_session` (
	`pkg` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`pkg`, `start_ms`)
);
--> statement-breakpoint
CREATE INDEX `ws_app_session_start_idx` ON `ws_app_session` (`start_ms`);--> statement-breakpoint
CREATE INDEX `ws_app_session_end_idx` ON `ws_app_session` (`end_ms`);