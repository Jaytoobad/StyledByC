ALTER TABLE "bookings" ADD COLUMN "client_type" text NOT NULL DEFAULT 'new';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bookings_client_type_idx" ON "bookings" ("client_type");
