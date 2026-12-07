CREATE TABLE "backtest_run_series" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"equity_curve_json" jsonb NOT NULL,
	"assumptions_json" jsonb NOT NULL,
	"support_level" numeric NOT NULL,
	"resistance_level" numeric NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backtest_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"run_number" integer NOT NULL,
	"origin" text NOT NULL,
	"status" text NOT NULL,
	"progress_percent" integer NOT NULL,
	"strategy_id" uuid,
	"strategy_origin" text NOT NULL,
	"strategy_name_snapshot" text NOT NULL,
	"strategy_version_snapshot" text NOT NULL,
	"strategy_kind_snapshot" text NOT NULL,
	"rules_snapshot" jsonb NOT NULL,
	"executable_definition_snapshot" jsonb,
	"engine_version" text NOT NULL,
	"pair" text NOT NULL,
	"timeframe" text NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"capital_usd" numeric NOT NULL,
	"fee_percent" numeric NOT NULL,
	"slippage_bps" integer NOT NULL,
	"candle_first_time" bigint,
	"candle_last_time" bigint,
	"candle_count" integer,
	"missing_candle_count" integer,
	"net_return_usd" numeric,
	"net_return_percent" numeric,
	"max_drawdown_usd" numeric,
	"max_drawdown_percent" numeric,
	"win_rate_percent" numeric,
	"winning_trades" integer,
	"total_trades" integer,
	"score" numeric,
	"profit_factor" numeric,
	"sharpe_ratio" numeric,
	"gross_pnl_usd" numeric,
	"total_fee_usd" numeric,
	"total_slippage_usd" numeric,
	"net_pnl_usd" numeric,
	"buy_and_hold_percent" numeric,
	"failure_code" text,
	"failure_reason" text,
	"cancel_requested_at" timestamp with time zone,
	"last_heartbeat_at" timestamp with time zone,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "uq_backtest_runs_user_run_number" UNIQUE("user_id","run_number"),
	CONSTRAINT "chk_backtest_runs_strategy_origin" CHECK ("backtest_runs"."strategy_origin" in ('builtin', 'library', 'unsaved')),
	CONSTRAINT "chk_backtest_runs_status" CHECK ("backtest_runs"."status" in ('running', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "chk_backtest_runs_progress_percent" CHECK ("backtest_runs"."progress_percent" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "backtest_trades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"trade_index" integer NOT NULL,
	"side" text NOT NULL,
	"opened_time_sec" bigint NOT NULL,
	"closed_time_sec" bigint NOT NULL,
	"entry_price" numeric NOT NULL,
	"exit_price" numeric NOT NULL,
	"stop_loss" numeric,
	"take_profit" numeric,
	"quantity" numeric NOT NULL,
	"gross_pnl_usd" numeric NOT NULL,
	"fee_usd" numeric NOT NULL,
	"slippage_usd" numeric NOT NULL,
	"net_pnl_usd" numeric NOT NULL,
	"pnl_percent" numeric NOT NULL,
	"close_reason" text NOT NULL,
	CONSTRAINT "uq_backtest_trades_run_trade_index" UNIQUE("run_id","trade_index")
);
--> statement-breakpoint
CREATE TABLE "strategies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"source" text NOT NULL,
	"tags" jsonb NOT NULL,
	"current_version" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"is_signal_source" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_strategies_kind" CHECK ("strategies"."kind" in ('strategy', 'composite'))
);
--> statement-breakpoint
CREATE TABLE "strategy_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"strategy_id" uuid NOT NULL,
	"version" text NOT NULL,
	"input_mode" text,
	"prompt" text,
	"url" text,
	"rules_json" jsonb NOT NULL,
	"executable_definition_json" jsonb,
	"blocks_json" jsonb,
	"vote_method" text,
	"weights_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_strategy_versions_strategy_version" UNIQUE("strategy_id","version")
);
--> statement-breakpoint
ALTER TABLE "backtest_run_series" ADD CONSTRAINT "backtest_run_series_run_id_backtest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."backtest_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backtest_runs" ADD CONSTRAINT "backtest_runs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backtest_runs" ADD CONSTRAINT "backtest_runs_strategy_id_strategies_id_fk" FOREIGN KEY ("strategy_id") REFERENCES "public"."strategies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backtest_trades" ADD CONSTRAINT "backtest_trades_run_id_backtest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."backtest_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategies" ADD CONSTRAINT "strategies_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_versions" ADD CONSTRAINT "strategy_versions_strategy_id_strategies_id_fk" FOREIGN KEY ("strategy_id") REFERENCES "public"."strategies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_backtest_runs_active_manual" ON "backtest_runs" USING btree ("user_id") WHERE "backtest_runs"."status" = 'running' and "backtest_runs"."origin" = 'manual';--> statement-breakpoint
CREATE INDEX "idx_backtest_runs_user_started_at" ON "backtest_runs" USING btree ("user_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_backtest_runs_user_strategy_started_at" ON "backtest_runs" USING btree ("user_id","strategy_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_strategies_user_name_active" ON "strategies" USING btree ("user_id",lower("name")) WHERE "strategies"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_strategies_user_signal_source" ON "strategies" USING btree ("user_id") WHERE "strategies"."is_signal_source" = true and "strategies"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "idx_strategies_user_updated_at_active" ON "strategies" USING btree ("user_id","updated_at" DESC NULLS LAST) WHERE "strategies"."deleted_at" is null;