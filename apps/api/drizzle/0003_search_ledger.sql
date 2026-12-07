CREATE TABLE "search_attempts" (
	"candidate_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"coordinator_epoch" bigint DEFAULT 0 NOT NULL,
	"attempt_token" uuid NOT NULL,
	"state" text NOT NULL,
	"retry_kind" text,
	"retry_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"deadline_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"outcome" text,
	"metrics_json" jsonb,
	"failure_code" text,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_attempts_candidate_id_attempt_no_pk" PRIMARY KEY("candidate_id","attempt_no"),
	CONSTRAINT "search_attempts_attemptToken_unique" UNIQUE("attempt_token"),
	CONSTRAINT "search_attempts_counts_check" CHECK ("search_attempts"."attempt_no" > 0 and "search_attempts"."coordinator_epoch" >= 0),
	CONSTRAINT "search_attempts_state_check" CHECK ("search_attempts"."state" in ('pending', 'running', 'completed', 'superseded', 'cancelled')),
	CONSTRAINT "search_attempts_outcome_check" CHECK ("search_attempts"."outcome" is null or "search_attempts"."outcome" in ('success', 'transient_failure', 'final_failure')),
	CONSTRAINT "search_attempts_retry_kind_check" CHECK ("search_attempts"."retry_kind" is null or "search_attempts"."retry_kind" in ('candidate', 'infrastructure')),
	CONSTRAINT "search_attempts_running_check" CHECK ("search_attempts"."state" <> 'running' or ("search_attempts"."started_at" is not null and "search_attempts"."deadline_at" is not null)),
	CONSTRAINT "search_attempts_completed_check" CHECK ("search_attempts"."state" <> 'completed' or ("search_attempts"."completed_at" is not null and "search_attempts"."outcome" is not null))
);
--> statement-breakpoint
CREATE TABLE "search_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"sequence" bigint DEFAULT 0 NOT NULL,
	"round_number" bigint DEFAULT 0 NOT NULL,
	"identity" text NOT NULL,
	"identity_digest" text NOT NULL,
	"definition_json" jsonb NOT NULL,
	"name_snapshot" text NOT NULL,
	"state" text NOT NULL,
	"current_attempt_no" integer DEFAULT 0 NOT NULL,
	"accepted_attempt_no" integer,
	"budget_reserved" boolean NOT NULL,
	"score" numeric,
	"net_return_percent" numeric,
	"max_drawdown_percent" numeric,
	"win_rate_percent" numeric,
	"total_trades" bigint,
	"metrics_json" jsonb,
	"failure_code" text,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	CONSTRAINT "search_candidates_session_id_id_unique" UNIQUE("session_id","id"),
	CONSTRAINT "search_candidates_session_sequence_unique" UNIQUE("session_id","sequence"),
	CONSTRAINT "search_candidates_session_identity_unique" UNIQUE("session_id","identity_digest"),
	CONSTRAINT "search_candidates_counts_check" CHECK ("search_candidates"."sequence" > 0 and "search_candidates"."round_number" >= 0
    and "search_candidates"."current_attempt_no" >= 0 and ("search_candidates"."accepted_attempt_no" is null or "search_candidates"."accepted_attempt_no" > 0)
    and ("search_candidates"."total_trades" is null or "search_candidates"."total_trades" >= 0)),
	CONSTRAINT "search_candidates_state_check" CHECK ("search_candidates"."state" in ('pending', 'completed', 'accepted_success', 'accepted_failure', 'discarded')),
	CONSTRAINT "search_candidates_budget_check" CHECK (not "search_candidates"."budget_reserved" or "search_candidates"."state" in ('pending', 'completed')),
	CONSTRAINT "search_candidates_accepted_check" CHECK (("search_candidates"."state" in ('accepted_success', 'accepted_failure')) =
    ("search_candidates"."accepted_at" is not null and "search_candidates"."accepted_attempt_no" is not null)),
	CONSTRAINT "search_candidates_success_check" CHECK ("search_candidates"."state" <> 'accepted_success' or (
    "search_candidates"."score" is not null and "search_candidates"."score" not in ('NaN', 'Infinity', '-Infinity')
    and "search_candidates"."net_return_percent" is not null and "search_candidates"."net_return_percent" not in ('NaN', 'Infinity', '-Infinity')
    and "search_candidates"."max_drawdown_percent" is not null and "search_candidates"."max_drawdown_percent" not in ('NaN', 'Infinity', '-Infinity')
    and "search_candidates"."win_rate_percent" is not null and "search_candidates"."win_rate_percent" not in ('NaN', 'Infinity', '-Infinity')
    and "search_candidates"."total_trades" is not null)),
	CONSTRAINT "search_candidates_failure_check" CHECK ("search_candidates"."state" <> 'accepted_failure' or (
    "search_candidates"."failure_code" is not null and "search_candidates"."score" is null and "search_candidates"."net_return_percent" is null
    and "search_candidates"."max_drawdown_percent" is null and "search_candidates"."win_rate_percent" is null and "search_candidates"."total_trades" is null))
);
--> statement-breakpoint
CREATE TABLE "search_candle_chunks" (
	"snapshot_id" uuid NOT NULL,
	"chunk_index" integer NOT NULL,
	"payload" "bytea" NOT NULL,
	"candle_count" integer NOT NULL,
	"payload_digest" text NOT NULL,
	CONSTRAINT "search_candle_chunks_snapshot_id_chunk_index_pk" PRIMARY KEY("snapshot_id","chunk_index"),
	CONSTRAINT "search_candle_chunks_counts_check" CHECK ("search_candle_chunks"."chunk_index" >= 0 and "search_candle_chunks"."candle_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "search_engine_artifacts" (
	"digest" text PRIMARY KEY NOT NULL,
	"abi_version" integer NOT NULL,
	"engine_version" text NOT NULL,
	"byte_size" integer NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_engine_artifacts_digest_check" CHECK ("search_engine_artifacts"."digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "search_engine_artifacts_abi_check" CHECK ("search_engine_artifacts"."abi_version" > 0),
	CONSTRAINT "search_engine_artifacts_size_check" CHECK ("search_engine_artifacts"."byte_size" = octet_length("search_engine_artifacts"."bytes"))
);
--> statement-breakpoint
CREATE TABLE "search_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"retry_of_session_id" uuid,
	"input_mode" text NOT NULL,
	"status" text NOT NULL,
	"activity" text,
	"command_revision" bigint DEFAULT 1 NOT NULL,
	"event_revision" bigint DEFAULT 1 NOT NULL,
	"coordinator_epoch" bigint DEFAULT 0 NOT NULL,
	"coordinator_id" text,
	"lease_until" timestamp with time zone,
	"emitted_count" bigint DEFAULT 0 NOT NULL,
	"accepted_sequence" bigint DEFAULT 0 NOT NULL,
	"evaluated_count" bigint DEFAULT 0 NOT NULL,
	"failed_count" bigint DEFAULT 0 NOT NULL,
	"reserved_count" bigint DEFAULT 0 NOT NULL,
	"round_number" bigint DEFAULT 0 NOT NULL,
	"round_admitted" bigint DEFAULT 0 NOT NULL,
	"round_applied" bigint DEFAULT 0 NOT NULL,
	"round_best_score" numeric,
	"stagnant_rounds" bigint DEFAULT 0 NOT NULL,
	"failure_streak" bigint DEFAULT 0 NOT NULL,
	"best_score" numeric,
	"active_ms" bigint DEFAULT 0 NOT NULL,
	"active_since" timestamp with time zone,
	"paused_at" timestamp with time zone,
	"paused_expires_at" timestamp with time zone,
	"infra_retry_count" bigint DEFAULT 0 NOT NULL,
	"infra_retry_at" timestamp with time zone,
	"domain_exhausted" boolean DEFAULT false NOT NULL,
	"stop_reasons_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	CONSTRAINT "search_sessions_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "search_sessions_status_check" CHECK ("search_sessions"."status" in ('running', 'pausing', 'paused', 'completed', 'stopped', 'failed')),
	CONSTRAINT "search_sessions_input_mode_check" CHECK ("search_sessions"."input_mode" in ('initial', 'retained_snapshot', 'reload_input')),
	CONSTRAINT "search_sessions_activity_check" CHECK ("search_sessions"."activity" is null or (
    "search_sessions"."activity" in ('waiting_for_capacity', 'loading_input', 'recovering') and "search_sessions"."status" in ('running', 'pausing'))),
	CONSTRAINT "search_sessions_counters_check" CHECK ("search_sessions"."command_revision" >= 0 and "search_sessions"."event_revision" >= 0
    and "search_sessions"."coordinator_epoch" >= 0 and "search_sessions"."emitted_count" >= 0 and "search_sessions"."accepted_sequence" >= 0
    and "search_sessions"."evaluated_count" >= 0 and "search_sessions"."failed_count" >= 0 and "search_sessions"."reserved_count" >= 0
    and "search_sessions"."round_number" >= 0 and "search_sessions"."round_admitted" >= 0 and "search_sessions"."round_applied" >= 0
    and "search_sessions"."stagnant_rounds" >= 0 and "search_sessions"."failure_streak" >= 0 and "search_sessions"."active_ms" >= 0 and "search_sessions"."infra_retry_count" >= 0
    and "search_sessions"."accepted_sequence" <= "search_sessions"."emitted_count"
    and "search_sessions"."evaluated_count" + "search_sessions"."failed_count" = "search_sessions"."accepted_sequence"
    and "search_sessions"."reserved_count" <= "search_sessions"."emitted_count" - "search_sessions"."accepted_sequence"
    and "search_sessions"."round_applied" <= "search_sessions"."round_admitted"),
	CONSTRAINT "search_sessions_clock_check" CHECK ((
    "search_sessions"."status" in ('running', 'pausing') and "search_sessions"."active_since" is not null
    and "search_sessions"."paused_at" is null and "search_sessions"."paused_expires_at" is null and "search_sessions"."ended_at" is null and "search_sessions"."expires_at" is null
  ) or (
    "search_sessions"."status" = 'paused' and "search_sessions"."active_since" is null and "search_sessions"."paused_at" is not null
    and "search_sessions"."paused_expires_at" is not null and "search_sessions"."ended_at" is null and "search_sessions"."expires_at" is null
  ) or (
    "search_sessions"."status" in ('completed', 'stopped', 'failed') and "search_sessions"."active_since" is null
    and "search_sessions"."paused_at" is null and "search_sessions"."paused_expires_at" is null and "search_sessions"."ended_at" is not null and "search_sessions"."expires_at" is not null
  ))
);
--> statement-breakpoint
CREATE TABLE "search_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"input_state" text NOT NULL,
	"input_started_at" timestamp with time zone NOT NULL,
	"ready_at" timestamp with time zone,
	"configuration_json" jsonb NOT NULL,
	"evaluation_json" jsonb NOT NULL,
	"generator_id" text NOT NULL,
	"generator_version" text NOT NULL,
	"engine_version" text NOT NULL,
	"score_version" text NOT NULL,
	"strategy_versions_json" jsonb NOT NULL,
	"build_digest" text NOT NULL,
	"build_manifest_json" jsonb NOT NULL,
	"candle_digest" text,
	"candle_format" text,
	"candle_count" bigint,
	"warmup_count" bigint,
	"first_open_time_ms" bigint,
	"last_open_time_ms" bigint,
	"domain_size" numeric NOT NULL,
	"excluded_count" numeric NOT NULL,
	"required_warmup_bars" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_snapshots_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "search_snapshots_input_state_check" CHECK ("search_snapshots"."input_state" in ('loading', 'ready', 'failed')),
	CONSTRAINT "search_snapshots_ready_check" CHECK ("search_snapshots"."input_state" <> 'ready' or (
    "search_snapshots"."ready_at" is not null and "search_snapshots"."candle_digest" is not null and "search_snapshots"."candle_format" is not null
    and "search_snapshots"."candle_count" is not null and "search_snapshots"."warmup_count" is not null
    and "search_snapshots"."first_open_time_ms" is not null and "search_snapshots"."last_open_time_ms" is not null)),
	CONSTRAINT "search_snapshots_candles_check" CHECK (("search_snapshots"."candle_count" is null or "search_snapshots"."candle_count" > 0)
    and ("search_snapshots"."warmup_count" is null or "search_snapshots"."warmup_count" >= 0)
    and ("search_snapshots"."warmup_count" is null or "search_snapshots"."candle_count" is null or "search_snapshots"."warmup_count" < "search_snapshots"."candle_count")
    and "search_snapshots"."required_warmup_bars" >= 0),
	CONSTRAINT "search_snapshots_domain_check" CHECK ("search_snapshots"."domain_size" >= 0 and "search_snapshots"."domain_size" = trunc("search_snapshots"."domain_size")
    and "search_snapshots"."domain_size" not in ('NaN', 'Infinity', '-Infinity')
    and "search_snapshots"."excluded_count" >= 0 and "search_snapshots"."excluded_count" = trunc("search_snapshots"."excluded_count")
    and "search_snapshots"."excluded_count" not in ('NaN', 'Infinity', '-Infinity'))
);
--> statement-breakpoint
ALTER TABLE "search_attempts" ADD CONSTRAINT "search_attempts_candidate_id_search_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."search_candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_candidates" ADD CONSTRAINT "search_candidates_user_id_session_id_search_sessions_user_id_id_fk" FOREIGN KEY ("user_id","session_id") REFERENCES "public"."search_sessions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_candle_chunks" ADD CONSTRAINT "search_candle_chunks_snapshot_id_search_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."search_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_sessions" ADD CONSTRAINT "search_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_sessions" ADD CONSTRAINT "search_sessions_user_id_snapshot_id_search_snapshots_user_id_id_fk" FOREIGN KEY ("user_id","snapshot_id") REFERENCES "public"."search_snapshots"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_snapshots" ADD CONSTRAINT "search_snapshots_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_snapshots" ADD CONSTRAINT "search_snapshots_build_digest_search_engine_artifacts_digest_fk" FOREIGN KEY ("build_digest") REFERENCES "public"."search_engine_artifacts"("digest") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "search_attempts_retry_idx" ON "search_attempts" USING btree ("retry_at","candidate_id") WHERE "search_attempts"."state" = 'completed' and "search_attempts"."outcome" = 'transient_failure';--> statement-breakpoint
CREATE INDEX "search_attempts_deadline_idx" ON "search_attempts" USING btree ("deadline_at","candidate_id") WHERE "search_attempts"."state" = 'running';--> statement-breakpoint
CREATE INDEX "search_candidates_top_k_idx" ON "search_candidates" USING btree ("session_id","score" DESC NULLS LAST,"max_drawdown_percent" DESC NULLS LAST,"net_return_percent" DESC NULLS LAST,"sequence") WHERE "search_candidates"."state" = 'accepted_success' and "search_candidates"."total_trades" > 0;--> statement-breakpoint
CREATE INDEX "search_candidates_unapplied_idx" ON "search_candidates" USING btree ("session_id","sequence") WHERE "search_candidates"."state" in ('pending', 'completed');--> statement-breakpoint
CREATE UNIQUE INDEX "search_sessions_active_user_uidx" ON "search_sessions" USING btree ("user_id") WHERE "search_sessions"."status" in ('running', 'pausing', 'paused');--> statement-breakpoint
CREATE INDEX "search_sessions_user_created_idx" ON "search_sessions" USING btree ("user_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "search_sessions_expires_idx" ON "search_sessions" USING btree ("expires_at","id") WHERE "search_sessions"."expires_at" is not null;--> statement-breakpoint
CREATE INDEX "search_sessions_paused_expires_idx" ON "search_sessions" USING btree ("paused_expires_at","id") WHERE "search_sessions"."status" = 'paused';--> statement-breakpoint
CREATE INDEX "search_sessions_lease_idx" ON "search_sessions" USING btree ("lease_until","id") WHERE "search_sessions"."status" in ('running', 'pausing');--> statement-breakpoint
CREATE INDEX "search_sessions_snapshot_idx" ON "search_sessions" USING btree ("snapshot_id");