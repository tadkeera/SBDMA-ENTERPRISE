\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '73908ce3-be43-4f1b-b652-800719c035a9';
SELECT engine.receive_stock('ad0f934b-0709-40e6-b5c4-15daefba0e97'::uuid,'a68a662c-41bb-4d48-b1ec-223e11b72493'::uuid,100,'f067a035-fe55-41be-abdb-2986bb7f97cc'::uuid,'INV-010 concurrent replay','conc010-idem-100');
COMMIT;
