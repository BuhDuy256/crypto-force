ALTER TABLE "news_articles" ADD COLUMN "related_coins" text[] NOT NULL DEFAULT ARRAY[]::text[];--> statement-breakpoint
UPDATE "news_articles" SET "related_coins" = ARRAY["asset"] WHERE cardinality("related_coins") = 0;--> statement-breakpoint
CREATE INDEX "idx_news_articles_related_coins" ON "news_articles" USING gin ("related_coins");
