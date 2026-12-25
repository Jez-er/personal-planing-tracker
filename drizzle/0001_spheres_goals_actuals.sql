CREATE TABLE "block_actuals" (
	"id" serial PRIMARY KEY NOT NULL,
	"task_id" text,
	"day" date NOT NULL,
	"minutes" integer NOT NULL,
	"planned_minutes" integer,
	"state" text NOT NULL,
	"title" text,
	"sphere_id" integer,
	"comment" text,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goal_versions" (
	"goal_id" integer NOT NULL,
	"effective_from" date NOT NULL,
	"type" text NOT NULL,
	"target" double precision NOT NULL,
	"scope" text NOT NULL,
	"scope_value" text,
	CONSTRAINT "goal_versions_goal_id_effective_from_pk" PRIMARY KEY("goal_id","effective_from")
);
--> statement-breakpoint
CREATE TABLE "goals" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"period" text NOT NULL,
	"archived_on" date
);
--> statement-breakpoint
CREATE TABLE "sphere_assignments" (
	"task_id" text PRIMARY KEY NOT NULL,
	"sphere_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sphere_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"sphere_id" integer NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spheres" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slot" integer,
	"counted" boolean DEFAULT true NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "spheres_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "block_actuals" ADD CONSTRAINT "block_actuals_sphere_id_spheres_id_fk" FOREIGN KEY ("sphere_id") REFERENCES "public"."spheres"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_versions" ADD CONSTRAINT "goal_versions_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sphere_assignments" ADD CONSTRAINT "sphere_assignments_sphere_id_spheres_id_fk" FOREIGN KEY ("sphere_id") REFERENCES "public"."spheres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sphere_rules" ADD CONSTRAINT "sphere_rules_sphere_id_spheres_id_fk" FOREIGN KEY ("sphere_id") REFERENCES "public"."spheres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "block_actuals_task_day" ON "block_actuals" USING btree ("task_id","day");--> statement-breakpoint
CREATE INDEX "block_actuals_day" ON "block_actuals" USING btree ("day");