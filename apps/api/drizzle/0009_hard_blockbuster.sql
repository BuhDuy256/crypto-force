CREATE TABLE "news_articles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text,
	"canonical_url" text NOT NULL,
	"content_hash" text NOT NULL,
	"asset" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"content" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_news_articles_asset" CHECK ("news_articles"."asset" in ('BTC', 'ETH', 'SOL'))
);
--> statement-breakpoint
CREATE TABLE "news_crawl_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source_type" text DEFAULT 'rss' NOT NULL,
	"assets_json" jsonb DEFAULT '["BTC","ETH","SOL"]'::jsonb NOT NULL,
	"refresh_interval_minutes" integer DEFAULT 5 NOT NULL,
	"is_crawling" boolean DEFAULT false NOT NULL,
	"last_crawl_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_news_crawl_settings_source_type" CHECK ("news_crawl_settings"."source_type" in ('rss', 'json_api', 'website', 'html')),
	CONSTRAINT "chk_news_crawl_settings_interval" CHECK ("news_crawl_settings"."refresh_interval_minutes" in (1, 2, 3, 4, 5))
);
--> statement-breakpoint
CREATE TABLE "news_sentiments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"news_id" uuid NOT NULL,
	"sentiment" text NOT NULL,
	"score" numeric(5, 4) NOT NULL,
	"confidence" numeric(5, 4) NOT NULL,
	"event_type" text NOT NULL,
	"summary" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"token_usage_json" jsonb,
	"analyzed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_news_sentiments_news_model_prompt" UNIQUE("news_id","model","prompt_version"),
	CONSTRAINT "chk_news_sentiments_label" CHECK ("news_sentiments"."sentiment" in ('positive', 'neutral', 'negative')),
	CONSTRAINT "chk_news_sentiments_score" CHECK ("news_sentiments"."score" >= -1 and "news_sentiments"."score" <= 1),
	CONSTRAINT "chk_news_sentiments_confidence" CHECK ("news_sentiments"."confidence" >= 0 and "news_sentiments"."confidence" <= 1)
);
--> statement-breakpoint
CREATE TABLE "news_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_key" text NOT NULL,
	"name" text NOT NULL,
	"source_type" text NOT NULL,
	"feed_url" text NOT NULL,
	"assets_json" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"health_status" text DEFAULT 'ok' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_news_sources_type" CHECK ("news_sources"."source_type" in ('rss', 'json_api', 'website', 'html')),
	CONSTRAINT "chk_news_sources_health" CHECK ("news_sources"."health_status" in ('ok', 'degraded', 'down'))
);
--> statement-breakpoint
ALTER TABLE "news_articles" ADD CONSTRAINT "news_articles_source_id_news_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."news_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "news_crawl_settings" ADD CONSTRAINT "news_crawl_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "news_sentiments" ADD CONSTRAINT "news_sentiments_news_id_news_articles_id_fk" FOREIGN KEY ("news_id") REFERENCES "public"."news_articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_news_articles_canonical_url" ON "news_articles" USING btree ("canonical_url");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_news_articles_content_hash" ON "news_articles" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "idx_news_articles_asset_published_at" ON "news_articles" USING btree ("asset","published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_news_articles_source_published_at" ON "news_articles" USING btree ("source_id","published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_news_crawl_settings_user_id" ON "news_crawl_settings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_news_sentiments_analyzed_at" ON "news_sentiments" USING btree ("analyzed_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_news_sources_source_key" ON "news_sources" USING btree ("source_key");