-- Sales rung up while the till was offline and sent later
ALTER TABLE "sales" ADD COLUMN "made_offline" BOOLEAN NOT NULL DEFAULT false;
