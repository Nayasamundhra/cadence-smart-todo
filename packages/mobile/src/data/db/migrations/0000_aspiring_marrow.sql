CREATE TABLE `_attachment_queue` (
	`attachment_id` text PRIMARY KEY NOT NULL,
	`local_uri` text NOT NULL,
	`state` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`task_id` text NOT NULL,
	`storage_path` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`width` integer,
	`height` integer,
	`uploaded_at` text,
	`_local_uri` text
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`icon` text NOT NULL,
	`position` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`workspace_id` text,
	`title` text NOT NULL,
	`description` text,
	`horizon` text NOT NULL,
	`color` text NOT NULL,
	`target_date` text,
	`manual_progress` integer,
	`position` text NOT NULL,
	`completed_at` text,
	`archived_at` text
);
--> statement-breakpoint
CREATE TABLE `habit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`habit_id` text NOT NULL,
	`log_date` text NOT NULL,
	`count` integer NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `habit_logs_habit_date_idx` ON `habit_logs` (`habit_id`,`log_date`);--> statement-breakpoint
CREATE TABLE `habit_pauses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`habit_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text
);
--> statement-breakpoint
CREATE TABLE `habits` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`color` text NOT NULL,
	`schedule_type` text NOT NULL,
	`weekdays` text,
	`times_per_week` integer,
	`interval_days` integer,
	`target_count` integer NOT NULL,
	`unit` text,
	`reminder_times` text NOT NULL,
	`start_date` text NOT NULL,
	`position` text NOT NULL,
	`paused_at` text,
	`archived_at` text
);
--> statement-breakpoint
CREATE TABLE `milestones` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`goal_id` text NOT NULL,
	`title` text NOT NULL,
	`target_date` text,
	`position` text NOT NULL,
	`completed_at` text
);
--> statement-breakpoint
CREATE TABLE `_outbox` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mutation_id` text NOT NULL,
	`table_name` text NOT NULL,
	`row_id` text NOT NULL,
	`op` text NOT NULL,
	`data` text,
	`guard` text,
	`client_ts` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `_outbox_mutation_id_unique` ON `_outbox` (`mutation_id`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`workspace_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`color` text NOT NULL,
	`icon` text NOT NULL,
	`default_view` text NOT NULL,
	`target_date` text,
	`position` text NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
CREATE TABLE `reminders` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`task_id` text NOT NULL,
	`kind` text NOT NULL,
	`offset_min` integer,
	`remind_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reminders_remind_at_idx` ON `reminders` (`remind_at`);--> statement-breakpoint
CREATE INDEX `reminders_task_idx` ON `reminders` (`task_id`);--> statement-breakpoint
CREATE TABLE `saved_filters` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`definition` text NOT NULL,
	`position` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`position` text NOT NULL,
	`is_done_section` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `_sync_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`color` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `task_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`task_id` text NOT NULL,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `task_comments_task_idx` ON `task_comments` (`task_id`);--> statement-breakpoint
CREATE TABLE `task_completions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`task_id` text NOT NULL,
	`occurrence_date` text NOT NULL,
	`completed_at` text NOT NULL,
	`was_on_time` integer,
	`priority` integer NOT NULL,
	`project_id` text,
	`category_id` text
);
--> statement-breakpoint
CREATE INDEX `task_completions_completed_at_idx` ON `task_completions` (`completed_at`);--> statement-breakpoint
CREATE TABLE `task_tags` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`task_id` text NOT NULL,
	`tag_id` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `task_tags_tag_idx` ON `task_tags` (`tag_id`);--> statement-breakpoint
CREATE INDEX `task_tags_task_idx` ON `task_tags` (`task_id`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`title` text NOT NULL,
	`notes` text,
	`priority` integer NOT NULL,
	`project_id` text,
	`section_id` text,
	`parent_task_id` text,
	`category_id` text,
	`goal_id` text,
	`milestone_id` text,
	`position` text NOT NULL,
	`due_date` text,
	`due_time` text,
	`due_at` text,
	`planned_date` text,
	`duration_min` integer,
	`rrule` text,
	`recurrence_mode` text,
	`completed_at` text,
	`archived_at` text,
	`source` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tasks_due_date_idx` ON `tasks` (`due_date`);--> statement-breakpoint
CREATE INDEX `tasks_planned_date_idx` ON `tasks` (`planned_date`);--> statement-breakpoint
CREATE INDEX `tasks_project_position_idx` ON `tasks` (`project_id`,`position`);--> statement-breakpoint
CREATE INDEX `tasks_parent_idx` ON `tasks` (`parent_task_id`);--> statement-breakpoint
CREATE INDEX `tasks_completed_at_idx` ON `tasks` (`completed_at`);--> statement-breakpoint
CREATE TABLE `time_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`task_id` text,
	`title` text,
	`start_at` text NOT NULL,
	`end_at` text NOT NULL,
	`source` text NOT NULL,
	`external_event_id` text
);
--> statement-breakpoint
CREATE INDEX `time_blocks_start_at_idx` ON `time_blocks` (`start_at`);--> statement-breakpoint
CREATE TABLE `user_preferences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`theme` text NOT NULL,
	`reduce_motion` integer NOT NULL,
	`haptics_enabled` integer NOT NULL,
	`week_start` integer NOT NULL,
	`work_start` text NOT NULL,
	`work_end` text NOT NULL,
	`work_days` text NOT NULL,
	`energy_peak` text NOT NULL,
	`default_reminder_offset_min` integer,
	`default_project_id` text,
	`daily_plan_time` text NOT NULL,
	`evening_review_time` text NOT NULL,
	`weekly_report_dow` integer NOT NULL,
	`quiet_start` text,
	`quiet_end` text,
	`notif` text NOT NULL,
	`ai_enabled` integer NOT NULL,
	`ai_context_level` text NOT NULL,
	`ai_memory_enabled` integer NOT NULL,
	`ai_model_tier` text NOT NULL,
	`ai_muted_suggestions` text NOT NULL,
	`voice_enabled` integer NOT NULL,
	`voice_locale` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workspaces` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`server_updated_at` text NOT NULL,
	`deleted_at` text,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`icon` text NOT NULL,
	`position` text NOT NULL,
	`archived_at` text
);
