CREATE TABLE "search_account_schedule" (
	"user_id" text PRIMARY KEY NOT NULL,
	"last_granted_at" timestamp with time zone,
	"ready_since" timestamp with time zone,
	"limit_count" integer DEFAULT 2 NOT NULL,
	CONSTRAINT "search_account_schedule_limit_check" CHECK ("search_account_schedule"."limit_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "search_capacity" (
	"id" boolean PRIMARY KEY NOT NULL,
	"limit_count" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_capacity_singleton_check" CHECK ("search_capacity"."id" = true),
	CONSTRAINT "search_capacity_limit_check" CHECK ("search_capacity"."limit_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "search_dispatch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"candidate_id" uuid,
	"attempt_no" integer,
	"kind" text NOT NULL,
	"dedup_key" text NOT NULL,
	"state" text NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_token" uuid,
	"claim_until" timestamp with time zone,
	"send_count" bigint DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_dispatch_dedupKey_unique" UNIQUE("dedup_key"),
	CONSTRAINT "search_dispatch_kind_check" CHECK ("search_dispatch"."kind" in ('coordinate', 'evaluate', 'notify')),
	CONSTRAINT "search_dispatch_state_check" CHECK ("search_dispatch"."state" in ('pending', 'claimed', 'sent', 'cancelled')),
	CONSTRAINT "search_dispatch_attempt_check" CHECK (("search_dispatch"."kind" = 'evaluate' and "search_dispatch"."candidate_id" is not null and "search_dispatch"."attempt_no" is not null) or ("search_dispatch"."kind" <> 'evaluate' and "search_dispatch"."candidate_id" is null and "search_dispatch"."attempt_no" is null)),
	CONSTRAINT "search_dispatch_send_count_check" CHECK ("search_dispatch"."send_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "search_notifications" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"event_id" uuid NOT NULL,
	"terminal_status" text NOT NULL,
	"event_revision" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"delivery_count" bigint DEFAULT 0 NOT NULL,
	"next_delivery_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_notifications_eventId_unique" UNIQUE("event_id"),
	CONSTRAINT "search_notifications_terminal_status_check" CHECK ("search_notifications"."terminal_status" in ('completed', 'stopped', 'failed')),
	CONSTRAINT "search_notifications_counts_check" CHECK ("search_notifications"."event_revision" >= 0 and "search_notifications"."delivery_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "search_operations" (
	"user_id" text NOT NULL,
	"operation_key_digest" text NOT NULL,
	"request_digest" text NOT NULL,
	"operation_kind" text NOT NULL,
	"resource_id" uuid NOT NULL,
	"session_id" uuid,
	"state" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_operations_user_id_operation_key_digest_pk" PRIMARY KEY("user_id","operation_key_digest"),
	CONSTRAINT "search_operations_kind_check" CHECK ("search_operations"."operation_kind" in ('start', 'retry')),
	CONSTRAINT "search_operations_state_check" CHECK ("search_operations"."state" in ('live', 'expired')),
	CONSTRAINT "search_operations_live_session_check" CHECK ("search_operations"."state" <> 'live' or "search_operations"."session_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "search_permits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_account_digest" text,
	"session_id" uuid,
	"candidate_id" uuid,
	"attempt_no" integer,
	"attempt_token" uuid NOT NULL,
	"process_incarnation" text NOT NULL,
	"host_id" text NOT NULL,
	"state" text NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"quarantined_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"release_proof" text,
	CONSTRAINT "search_permits_attemptToken_unique" UNIQUE("attempt_token"),
	CONSTRAINT "search_permits_state_check" CHECK ("search_permits"."state" in ('held', 'quarantined', 'released')),
	CONSTRAINT "search_permits_release_check" CHECK (("search_permits"."state" = 'released' and "search_permits"."released_at" is not null and "search_permits"."release_proof" is not null) or ("search_permits"."state" in ('held', 'quarantined') and "search_permits"."released_at" is null))
);
--> statement-breakpoint
CREATE TABLE "search_worker_processes" (
	"process_incarnation" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stopped_at" timestamp with time zone,
	CONSTRAINT "search_worker_processes_heartbeat_check" CHECK ("search_worker_processes"."heartbeat_at" >= "search_worker_processes"."started_at"),
	CONSTRAINT "search_worker_processes_stopped_check" CHECK ("search_worker_processes"."stopped_at" is null or "search_worker_processes"."stopped_at" >= "search_worker_processes"."started_at")
);
--> statement-breakpoint
ALTER TABLE "search_account_schedule" ADD CONSTRAINT "search_account_schedule_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_dispatch" ADD CONSTRAINT "search_dispatch_session_id_search_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."search_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_dispatch" ADD CONSTRAINT "search_dispatch_session_id_candidate_id_search_candidates_session_id_id_fk" FOREIGN KEY ("session_id","candidate_id") REFERENCES "public"."search_candidates"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_dispatch" ADD CONSTRAINT "search_dispatch_candidate_id_attempt_no_search_attempts_candidate_id_attempt_no_fk" FOREIGN KEY ("candidate_id","attempt_no") REFERENCES "public"."search_attempts"("candidate_id","attempt_no") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_notifications" ADD CONSTRAINT "search_notifications_user_id_session_id_search_sessions_user_id_id_fk" FOREIGN KEY ("user_id","session_id") REFERENCES "public"."search_sessions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_operations" ADD CONSTRAINT "search_operations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_operations" ADD CONSTRAINT "search_operations_session_id_search_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."search_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_permits" ADD CONSTRAINT "search_permits_session_id_search_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."search_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_permits" ADD CONSTRAINT "search_permits_candidate_id_search_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."search_candidates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_permits" ADD CONSTRAINT "search_permits_process_incarnation_search_worker_processes_process_incarnation_fk" FOREIGN KEY ("process_incarnation") REFERENCES "public"."search_worker_processes"("process_incarnation") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "search_dispatch_available_idx" ON "search_dispatch" USING btree ("available_at","id") WHERE "search_dispatch"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "search_dispatch_claim_idx" ON "search_dispatch" USING btree ("claim_until","id") WHERE "search_dispatch"."state" = 'claimed';--> statement-breakpoint
CREATE INDEX "search_notifications_user_created_idx" ON "search_notifications" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "search_notifications_delivery_idx" ON "search_notifications" USING btree ("next_delivery_at") WHERE "search_notifications"."delivered_at" is null;--> statement-breakpoint
CREATE INDEX "search_permits_account_idx" ON "search_permits" USING btree ("owner_account_digest","state") WHERE "search_permits"."state" in ('held', 'quarantined');--> statement-breakpoint
CREATE INDEX "search_worker_processes_heartbeat_idx" ON "search_worker_processes" USING btree ("heartbeat_at") WHERE "search_worker_processes"."stopped_at" is null;