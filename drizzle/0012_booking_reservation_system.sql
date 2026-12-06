-- Add temporarily_reserved status to booking_status enum
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'temporarily_reserved';--> statement-breakpoint

-- Add reservation tracking columns to bookings
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reserved_until TIMESTAMP WITH TIME ZONE;--> statement-breakpoint
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_id TEXT;--> statement-breakpoint

-- Drop and recreate unique indexes to include temporarily_reserved status
DROP INDEX IF EXISTS held_slot;--> statement-breakpoint
DROP INDEX IF EXISTS requested_slot;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS held_slot ON bookings (approved_slot_date, approved_slot_time) WHERE status IN ('approved_awaiting_payment','confirmed','paid_needs_attention','temporarily_reserved');--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS requested_slot ON bookings (requested_date, requested_time) WHERE status IN ('pending_approval','approved_awaiting_payment','confirmed','paid_needs_attention','temporarily_reserved');
