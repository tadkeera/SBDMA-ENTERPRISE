\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '93e0f092-f4ba-4176-b3c0-44872a9e4b1a';
SELECT engine.reserve_stock('9f076cbe-3bbe-4992-9ff9-0d6d4f2bc20a'::uuid,'a68a662c-41bb-4d48-b1ec-223e11b72493'::uuid,60,'a5124e4e-b0d2-437b-bf45-43f9e0762b6f'::uuid,'conc009-reserve-A');
COMMIT;
