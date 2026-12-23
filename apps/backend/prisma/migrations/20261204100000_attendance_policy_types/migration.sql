-- AlterEnum
ALTER TYPE "staff_permission" ADD VALUE 'attendance.verify';

-- AlterEnum
ALTER TYPE "audit_action" ADD VALUE 'ATTENDANCE_POLICY_EVENT';

-- AlterEnum
ALTER TYPE "audit_target" ADD VALUE 'ATTENDANCE_POLICY_RECORD';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "attendance_outcome" ADD VALUE 'COMPLETED';
ALTER TYPE "attendance_outcome" ADD VALUE 'CANCELLED';
ALTER TYPE "attendance_outcome" ADD VALUE 'COACH_ABSENT';
