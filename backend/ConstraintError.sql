-- ANOMALIES / CONSTRAINT-ERROR DEMO QUERIES (pgAdmin)
-- Project: ConvoCore
--
-- How to use:
-- 1) Open Query Tool in pgAdmin.
-- 2) Run one block at a time.
-- 3) Each block is designed to FAIL and show an error message.

-- ============================================================
-- 1) INSERT ERROR (FK VIOLATION)
-- Why: Trying to insert a message for non-existing chat/user.
-- Expected: ERROR: insert or update on table "messages" violates foreign key constraint
-- ============================================================
INSERT INTO public.messages (chat_id, sender_id, text)
VALUES (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-1111-1111-111111111111',
  'This should fail'
);


-- ============================================================
-- 2) INSERT ERROR (UNIQUE VIOLATION - duplicate phone)
-- Why: Phone is unique (idx_profiles_phone_unique), so duplicate phone is rejected.
-- Expected: ERROR: duplicate key value violates unique constraint "idx_profiles_phone_unique"
-- ============================================================
-- First insert (should work once)
INSERT INTO public.profiles (username, email, phone, password_hash)
VALUES ('dup_phone_user1', 'dup_phone1@example.com', '03009998888', 'hash');

-- Second insert with same phone (should fail)
INSERT INTO public.profiles (username, email, phone, password_hash)
VALUES ('dup_phone_user2', 'dup_phone2@example.com', '03009998888', 'hash');


-- ============================================================
-- 3) DELETE ERROR (DELETION BLOCKED BY RESTRICT FK)
-- Why: In normalized design, deleting a profile with messages is blocked.
-- Expected: ERROR: update or delete on table "profiles" violates foreign key constraint "messages_sender_id_fkey"
-- ============================================================
DELETE FROM public.profiles
WHERE id = '00000000-0000-0000-0000-000000000001';


-- ============================================================
-- 4) UPDATE ERROR (CHECK VIOLATION - invalid chat type)
-- Why: chats.type only allows ('individual', 'group').
-- Expected: ERROR: new row for relation "chats" violates check constraint
-- ============================================================
UPDATE public.chats
SET type = 'grp'
WHERE id = '11111111-0000-0000-0000-000000000003';


-- ============================================================
-- 5) UPDATE ERROR (CHECK VIOLATION - invalid message status)
-- Why: messages.status only allows ('sent', 'delivered', 'seen').
-- Expected: ERROR: new row for relation "messages" violates check constraint
-- ============================================================
UPDATE public.messages
SET status = 'DONE'
WHERE id = '22222222-0000-0000-0000-000000000001';


-- -- ============================================================
-- -- 6) CLASSIC UNNORMALIZED ANOMALIES (logic/data anomalies, not always DB errors)
-- -- Table: public.raw_chat_log
-- -- ============================================================

-- -- INSERT anomaly (forced dummy message to create a chat record)
-- INSERT INTO public.raw_chat_log
--   (sender_id, sender_username, sender_email, chat_id, chat_type, chat_name, message_text, message_status)
-- VALUES
--   ('00000000-0000-0000-0000-000000000005', 'hamza_q', 'hamza@example.com',
--    'dddddddd-0000-0000-0000-000000000001', 'group', 'ML Study Group',
--    '(placeholder - forced dummy message)', 'sent');

-- -- UPDATE anomaly (same sender_email repeated in many rows, must update all)
-- UPDATE public.raw_chat_log
-- SET sender_email = 'aliraza@gmail.com'
-- WHERE sender_id = '00000000-0000-0000-0000-000000000001';

-- -- DELETE anomaly (deleting last row of a chat removes all chat knowledge from this table)
-- DELETE FROM public.raw_chat_log
-- WHERE chat_id = 'bbbbbbbb-0000-0000-0000-000000000001';


-- -- Notes for viva:
-- -- - Blocks 1-5 show hard DB errors (FK/UNIQUE/CHECK) in normalized schema.
-- -- - Block 6 shows classical anomalies in unnormalized design (redundancy/data-loss risk).
