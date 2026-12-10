\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '73908ce3-be43-4f1b-b652-800719c035a9';
SELECT engine.receive_stock('26604b25-4a44-47c1-a6c5-31688017f8c6'::uuid,'a68a662c-41bb-4d48-b1ec-223e11b72493'::uuid,50,'f067a035-fe55-41be-abdb-2986bb7f97cc'::uuid,'REG-04 kill client before commit','reg04-kill-50');
SELECT pg_sleep(60);
COMMIT;
