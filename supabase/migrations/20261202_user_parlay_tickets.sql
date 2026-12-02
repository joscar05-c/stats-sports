-- Optional cloud sync table for user saved Parlay / Study Tickets (synced across Web & Android)

CREATE TABLE IF NOT EXISTS public.user_parlay_tickets (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  currency text NOT NULL DEFAULT 'PEN' CHECK (currency IN ('PEN', 'USD')),
  stake numeric(12, 2) NOT NULL DEFAULT 20.00,
  bankroll numeric(12, 2) NOT NULL DEFAULT 500.00,
  total_odds numeric(10, 2) NOT NULL DEFAULT 1.00,
  combined_prob_pct numeric(6, 2) NOT NULL DEFAULT 0.00,
  expected_value_pct numeric(8, 2) NOT NULL DEFAULT 0.00,
  potential_return numeric(12, 2) NOT NULL DEFAULT 0.00,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'won', 'lost', 'push')),
  settled_return numeric(12, 2) NOT NULL DEFAULT 0.00,
  legs jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_parlay_tickets_user_created
  ON public.user_parlay_tickets (user_id, created_at DESC);

ALTER TABLE public.user_parlay_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_parlay_tickets_select_own" ON public.user_parlay_tickets;
CREATE POLICY "user_parlay_tickets_select_own"
  ON public.user_parlay_tickets
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_parlay_tickets_insert_own" ON public.user_parlay_tickets;
CREATE POLICY "user_parlay_tickets_insert_own"
  ON public.user_parlay_tickets
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_parlay_tickets_update_own" ON public.user_parlay_tickets;
CREATE POLICY "user_parlay_tickets_update_own"
  ON public.user_parlay_tickets
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_parlay_tickets_delete_own" ON public.user_parlay_tickets;
CREATE POLICY "user_parlay_tickets_delete_own"
  ON public.user_parlay_tickets
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_parlay_tickets TO authenticated;

NOTIFY pgrst, 'reload schema';
