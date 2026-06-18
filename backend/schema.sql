-- ============================================================
-- schema.sql  —  ConvoCore Chat App
-- Includes: unnormalized table (for anomaly demo), then BCNF
-- normalized tables.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================
-- UNNORMALIZED TABLE  (raw_chat_log)
-- This table violates 1NF / 2NF / 3NF on purpose:
--   • Repeating groups: reactions stored as comma-separated text
--   • Partial dependency: sender_email depends only on sender_id
--     (not the whole composite key)
--   • Transitive dependency: chat_type → chat_name rule
--     (group chats must have a name, but chat_name is stored
--      directly here instead of in a separate chats table)
--   • Redundant data: sender_username / sender_email repeated
--     for every message the same user sends
--
-- ANOMALIES you can trigger (shown in query.sql):
--   INSERT anomaly  – you cannot record a new chat without
--                     inserting a dummy message row.
--   UPDATE anomaly  – changing one user's email requires
--                     updating EVERY row where they are sender.
--   DELETE anomaly  – deleting the last message in a chat
--                     erases all knowledge of that chat.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.raw_chat_log (
  log_id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Sender info (repeated on every message → update anomaly)
  sender_id        UUID        NOT NULL,
  sender_username  TEXT        NOT NULL,
  sender_email     TEXT        NOT NULL,          -- partial dep on sender_id
  -- Chat info (should be in a separate table → delete anomaly)
  chat_id          UUID        NOT NULL,
  chat_type        TEXT        NOT NULL,           -- 'individual' | 'group'
  chat_name        TEXT,                           -- transitive dep: group name
  -- Message data
  message_text     TEXT        NOT NULL,
  message_status   TEXT        NOT NULL DEFAULT 'sent',
  -- Reactions as comma-separated string (violates 1NF)
  reactions        TEXT,                           -- e.g. '👍,❤️,😂'
  sent_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- NORMALIZED TABLES  (BCNF)
-- ============================================================

-- ---------- PROFILES ----------
CREATE TABLE IF NOT EXISTS public.profiles (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  username      TEXT        UNIQUE NOT NULL,
  email         TEXT        UNIQUE NOT NULL,
  phone         TEXT        NOT NULL DEFAULT '',
  password_hash TEXT        NOT NULL,
  avatar_url    TEXT        DEFAULT '',
  about         TEXT        DEFAULT 'Hey there! I''m using ConvoCore',
  is_online     BOOLEAN     DEFAULT false,
  last_seen_at  TIMESTAMPTZ DEFAULT now(),
  created_at    TIMESTAMPTZ DEFAULT now()
);

-- ---------- CONTACTS ----------
CREATE TABLE IF NOT EXISTS public.contacts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  contact_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  alias           TEXT,
  created_at      TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, contact_user_id)
);

-- ---------- CHATS ----------
CREATE TABLE IF NOT EXISTS public.chats (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type        TEXT NOT NULL CHECK (type IN ('individual', 'group')),
  name        TEXT,
  description TEXT,
  avatar_url  TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT now()
);

-- ---------- CHAT_PARTICIPANTS ----------
CREATE TABLE IF NOT EXISTS public.chat_participants (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id      UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role         TEXT DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  is_pinned    BOOLEAN DEFAULT false,
  is_archived  BOOLEAN DEFAULT false,
  is_blocked   BOOLEAN DEFAULT false,
  unread_count INTEGER DEFAULT 0,
  joined_at    TIMESTAMPTZ DEFAULT now(),
  UNIQUE(chat_id, user_id)
);

-- ---------- MESSAGES ----------
CREATE TABLE IF NOT EXISTS public.messages (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id                 UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  sender_id               UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  text                    TEXT NOT NULL,
  reply_to_id             UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  is_edited               BOOLEAN DEFAULT false,
  is_deleted_for_everyone BOOLEAN DEFAULT false,
  is_forwarded            BOOLEAN DEFAULT false,
  is_starred              BOOLEAN DEFAULT false,
  status                  TEXT DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'seen')),
  created_at              TIMESTAMPTZ DEFAULT now(),
  updated_at              TIMESTAMPTZ DEFAULT now()
);

-- ---------- MESSAGE_DELETIONS ----------
CREATE TABLE IF NOT EXISTS public.message_deletions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(message_id, user_id)
);

-- ---------- MESSAGE_REACTIONS ----------
CREATE TABLE IF NOT EXISTS public.message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(message_id, user_id, emoji)
);
------SUBSCRIPTION PLANS (To prove 3NF / Transitive Dependency)
-- This fixes: Profile -> Plan_Name -> Monthly_Price
CREATE TABLE IF NOT EXISTS public.subscription_plans (
    plan_name TEXT PRIMARY KEY,
    monthly_price NUMERIC NOT NULL,
    max_group_limit INTEGER NOT NULL
);
-- UPDATE PROFILES TABLE
-- You must have the 'Free' row in existence before you can use it as a default
INSERT INTO public.subscription_plans (plan_name, monthly_price, max_group_limit)
VALUES ('Free', 0, 3)
ON CONFLICT DO NOTHING;

-- Add the plan_name as a Foreign Key
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS current_plan TEXT REFERENCES public.subscription_plans(plan_name) DEFAULT 'Free';

-- If you already had users in the table before adding the column, 
-- make sure they are all set to 'Free'
UPDATE public.profiles SET current_plan = 'Free' WHERE current_plan IS NULL;

-- 3. CHANGE "CASCADE" TO "RESTRICT" (For Deletion Anomaly Screenshots)
-- This will force pgAdmin to show a RED ERROR when you try to delete a user with messages.
ALTER TABLE public.messages 
DROP CONSTRAINT IF EXISTS messages_sender_id_fkey,
ADD CONSTRAINT messages_sender_id_fkey 
FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;

-- Insert Plans
INSERT INTO public.subscription_plans (plan_name, monthly_price, max_group_limit)
VALUES 
    ('Free', 0, 3),
    ('Pro', 500, 50),
    ('Enterprise', 5000, 999)
ON CONFLICT DO NOTHING;

-- Assign plans to existing users
UPDATE public.profiles SET current_plan = 'Free' WHERE username IN ('ali_raza', 'sara_k', 'usman_t');
UPDATE public.profiles SET current_plan = 'Pro' WHERE username = 'fatima_n';

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_messages_chat_id          ON public.messages(chat_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender_id        ON public.messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at       ON public.messages(created_at);
CREATE INDEX IF NOT EXISTS idx_chat_participants_user_id ON public.chat_participants(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_participants_chat_id ON public.chat_participants(chat_id);
CREATE INDEX IF NOT EXISTS idx_contacts_user_id          ON public.contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_message_reactions_msg_id  ON public.message_reactions(message_id);
CREATE INDEX IF NOT EXISTS idx_message_deletions_user_id ON public.message_deletions(user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_username         ON public.profiles(username);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique ON public.profiles(email);
-- Enforce unique phone numbers while allowing legacy empty '' values.
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_unique ON public.profiles(phone) WHERE phone <> '';
CREATE INDEX IF NOT EXISTS idx_chats_is_archived         ON public.chats(is_archived);
CREATE INDEX IF NOT EXISTS idx_raw_chat_log_chat_id      ON public.raw_chat_log(chat_id);
CREATE INDEX IF NOT EXISTS idx_raw_chat_log_sender_id    ON public.raw_chat_log(sender_id);