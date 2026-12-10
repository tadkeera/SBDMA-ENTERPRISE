\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = 'f406d1e5-7b2c-4b46-97c0-e76ecf46d68a';
SELECT engine.receive_stock('077bfacd-9dcc-4243-8f5e-ef1410f0aa53'::uuid,'475a1e23-1875-4aac-bbf5-99330c5208f4'::uuid,50,'c45e1c86-2888-4a3c-916e-1be17de3c03f'::uuid,'REG-04 kill client before commit','reg04-kill-50');
SELECT pg_sleep(60);
COMMIT;
