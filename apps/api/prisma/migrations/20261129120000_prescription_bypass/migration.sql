-- A prescription-only line can be sold without a prescription on file. The
-- till warns first; the line keeps the mark and the reason given, and the
-- sale's cashier is who bypassed it.

-- AlterTable
ALTER TABLE "sale_lines" ADD COLUMN "prescription_bypassed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "bypass_reason" TEXT;

ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_rx_or_bypass CHECK (NOT (prescription_bypassed AND prescription_id IS NOT NULL));
ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_bypass_reason_only_when_bypassed CHECK (prescription_bypassed OR bypass_reason IS NULL);
