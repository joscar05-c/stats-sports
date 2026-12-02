-- Cloud-synced User Watchlist (followed players, teams, and saved picks across Web & Android)

CREATE TABLE IF NOT EXISTS public.user_watchlist_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('player', 'team', 'pick')),
  item_key text NOT NULL,
  sport text NOT NULL DEFAULT 'basketball' CHECK (sport IN ('basketball', 'football')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_watchlist_items_unique UNIQUE (user_id, item_type, item_key)
);

CREATE INDEX IF NOT EXISTS idx_user_watchlist_user_type
  ON public.user_watchlist_items (user_id, item_type, created_at DESC);

ALTER TABLE public.user_watchlist_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_watchlist_select_own" ON public.user_watchlist_items;
CREATE POLICY "user_watchlist_select_own"
  ON public.user_watchlist_items
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_watchlist_insert_own" ON public.user_watchlist_items;
CREATE POLICY "user_watchlist_insert_own"
  ON public.user_watchlist_items
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_watchlist_update_own" ON public.user_watchlist_items;
CREATE POLICY "user_watchlist_update_own"
  ON public.user_watchlist_items
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_watchlist_delete_own" ON public.user_watchlist_items;
CREATE POLICY "user_watchlist_delete_own"
  ON public.user_watchlist_items
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_watchlist_items TO authenticated;

NOTIFY pgrst, 'reload schema';
