-- Read-only seat for investors and board members
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'INVESTOR';
