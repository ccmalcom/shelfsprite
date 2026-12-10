CREATE TABLE "activity_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar NOT NULL,
	"action" varchar NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "ix_activity_events_user_created" ON "activity_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ix_activity_events_created_at" ON "activity_events" USING btree ("created_at");