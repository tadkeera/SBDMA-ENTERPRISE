\set ON_ERROR_STOP on
BEGIN;
SET LOCAL app.user_id = '9f129da4-90fa-48e8-a54c-6c62b5308de2';
SELECT engine.reserve_stock('04ae0627-b7d2-48a0-9346-d1fe1b6f86cf'::uuid,'475a1e23-1875-4aac-bbf5-99330c5208f4'::uuid,60,'33d3da4a-ca2d-4bd6-a792-a5c803760f61'::uuid,'conc009-reserve-B');
COMMIT;
