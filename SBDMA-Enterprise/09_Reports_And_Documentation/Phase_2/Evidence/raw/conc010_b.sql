\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = 'f406d1e5-7b2c-4b46-97c0-e76ecf46d68a';
SELECT engine.receive_stock('c5483884-e8bb-4c84-90f3-4af087480d25'::uuid,'475a1e23-1875-4aac-bbf5-99330c5208f4'::uuid,100,'c45e1c86-2888-4a3c-916e-1be17de3c03f'::uuid,'INV-010 concurrent replay','conc010-idem-100');
COMMIT;
