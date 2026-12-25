CREATE TABLE "checklist_items" (
	"task_id" text NOT NULL,
	"id" text NOT NULL,
	"title" text NOT NULL,
	"status" integer NOT NULL,
	"start_date" timestamp with time zone,
	"completed_time" timestamp with time zone,
	"sort_order" bigint,
	CONSTRAINT "checklist_items_task_id_id_pk" PRIMARY KEY("task_id","id")
);
--> statement-breakpoint
CREATE TABLE "columns" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" bigint,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "day_plan_items" (
	"day" date NOT NULL,
	"task_id" text NOT NULL,
	"title" text NOT NULL,
	"project_id" text NOT NULL,
	"status" integer NOT NULL,
	"start_date" timestamp with time zone,
	"due_date" timestamp with time zone,
	"is_all_day" boolean NOT NULL,
	CONSTRAINT "day_plan_items_day_task_id_pk" PRIMARY KEY("day","task_id")
);
--> statement-breakpoint
CREATE TABLE "day_plan_snapshots" (
	"day" date PRIMARY KEY NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"late" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "focus_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"type" integer NOT NULL,
	"task_id" text,
	"start_time" timestamp with time zone NOT NULL,
	"end_time" timestamp with time zone NOT NULL,
	"duration" bigint,
	"pause_duration" integer,
	"note" text,
	"related_tasks" jsonb,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "habit_checkins" (
	"habit_id" text NOT NULL,
	"day" date NOT NULL,
	"value" double precision,
	"goal" double precision,
	"status" integer,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "habit_checkins_habit_id_day_pk" PRIMARY KEY("habit_id","day")
);
--> statement-breakpoint
CREATE TABLE "habits" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"status" integer,
	"goal" double precision,
	"unit" text,
	"repeat_rule" text,
	"section_name" text,
	"archived_time" timestamp with time zone,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" bigint,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"closed" boolean NOT NULL,
	"group_id" text,
	"kind" text,
	"sort_order" bigint,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "raw_payloads" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text NOT NULL,
	"hash" text NOT NULL,
	"payload" jsonb NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"trigger" text NOT NULL,
	"status" text NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error" text,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stats" jsonb
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"name" text PRIMARY KEY NOT NULL,
	"label" text,
	"parent" text,
	"color" text,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_id" text NOT NULL,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"recurring" boolean NOT NULL,
	"noticed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task_tags" (
	"task_id" text NOT NULL,
	"tag" text NOT NULL,
	CONSTRAINT "task_tags_task_id_tag_pk" PRIMARY KEY("task_id","tag")
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"parent_id" text,
	"column_id" text,
	"title" text NOT NULL,
	"content" text,
	"description" text,
	"kind" text,
	"status" integer NOT NULL,
	"priority" integer NOT NULL,
	"start_date" timestamp with time zone,
	"due_date" timestamp with time zone,
	"is_all_day" boolean NOT NULL,
	"all_day_date" date,
	"time_zone" text,
	"completed_time" timestamp with time zone,
	"created_time" timestamp with time zone,
	"created_time_source" text,
	"modified_time" timestamp with time zone,
	"repeat_flag" text,
	"repeat_from" text,
	"focus_summaries" jsonb,
	"etag" text,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"missing_since" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_plan_items" ADD CONSTRAINT "day_plan_items_day_day_plan_snapshots_day_fk" FOREIGN KEY ("day") REFERENCES "public"."day_plan_snapshots"("day") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_changes" ADD CONSTRAINT "task_changes_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_tags" ADD CONSTRAINT "task_tags_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "raw_payloads_version" ON "raw_payloads" USING btree ("entity","entity_id","hash");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_runs_single_queued" ON "sync_runs" USING btree ("status") WHERE "sync_runs"."status" = 'queued';--> statement-breakpoint
CREATE UNIQUE INDEX "sync_runs_single_running" ON "sync_runs" USING btree ("status") WHERE "sync_runs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "task_changes_task" ON "task_changes" USING btree ("task_id","noticed_at");--> statement-breakpoint
CREATE INDEX "tasks_start" ON "tasks" USING btree ("start_date");--> statement-breakpoint
CREATE INDEX "tasks_completed" ON "tasks" USING btree ("completed_time");--> statement-breakpoint
CREATE INDEX "tasks_project" ON "tasks" USING btree ("project_id");