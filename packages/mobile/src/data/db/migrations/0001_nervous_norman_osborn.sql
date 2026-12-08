ALTER TABLE `_outbox` ADD `failures` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `_outbox` ADD `quarantined` integer DEFAULT 0 NOT NULL;