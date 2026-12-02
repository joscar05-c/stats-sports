-- Global billing toggle (free mode vs PRO paywall) and full Admin subscription management RPCs

-- 1. Global app_settings table (singleton row 'global')
CREATE TABLE IF NOT EXISTS public.app_settings (
  id text PRIMARY KEY DEFAULT 'global' CHECK (id = 'global'),
  subscriptions_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (id, subscriptions_enabled)
VALUES ('global', false)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings_select_public" ON public.app_settings;
CREATE POLICY "app_settings_select_public"
  ON public.app_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

GRANT SELECT ON public.app_settings TO anon, authenticated;

ALTER TABLE public.app_settings REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'app_settings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
  END IF;
END $$;

-- 2. Allow 'admin' as a subscription provider for manual grants
ALTER TABLE public.pro_subscriptions
  DROP CONSTRAINT IF EXISTS pro_subscriptions_provider_check;

ALTER TABLE public.pro_subscriptions
  ADD CONSTRAINT pro_subscriptions_provider_check
  CHECK (provider IN ('stripe', 'lemonsqueezy', 'mercadopago', 'yape_plin', 'admin', 'demo'));

-- 3. Public RPC to fetch current billing mode
CREATE OR REPLACE FUNCTION public.get_billing_settings()
RETURNS TABLE (
  subscriptions_enabled boolean,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    s.subscriptions_enabled,
    s.updated_at
  FROM public.app_settings s
  WHERE s.id = 'global'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_billing_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_billing_settings() TO anon, authenticated, service_role;

-- 4. Admin RPC: Toggle global subscriptions_enabled (Cobrar / Gratis)
CREATE OR REPLACE FUNCTION public.admin_set_subscriptions_enabled(p_enabled boolean)
RETURNS TABLE (
  subscriptions_enabled boolean,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión.';
  END IF;

  SELECT coalesce(pr.is_admin, false) INTO v_is_admin
  FROM public.profiles pr
  WHERE pr.id = v_uid;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Acceso restringido a administradores.';
  END IF;

  INSERT INTO public.app_settings (id, subscriptions_enabled, updated_by, updated_at)
  VALUES ('global', coalesce(p_enabled, false), v_uid, now())
  ON CONFLICT (id)
  DO UPDATE SET
    subscriptions_enabled = coalesce(p_enabled, false),
    updated_by = v_uid,
    updated_at = now();

  RETURN QUERY
  SELECT s.subscriptions_enabled, s.updated_at
  FROM public.app_settings s
  WHERE s.id = 'global';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_subscriptions_enabled(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_subscriptions_enabled(boolean) TO authenticated, service_role;

-- 5. Admin RPC: List subscriptions for management
CREATE OR REPLACE FUNCTION public.admin_list_subscriptions(p_limit integer DEFAULT 100)
RETURNS TABLE (
  id bigint,
  user_id uuid,
  email text,
  access_code text,
  provider text,
  amount_usd numeric,
  status text,
  starts_at timestamptz,
  expires_at timestamptz,
  test_mode boolean,
  payment_reference text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin boolean := false;
  v_lim integer := greatest(1, least(coalesce(p_limit, 100), 500));
BEGIN
  SELECT coalesce(pr.is_admin, false) INTO v_is_admin
  FROM public.profiles pr
  WHERE pr.id = auth.uid();

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Acceso restringido a administradores.';
  END IF;

  RETURN QUERY
  SELECT
    ps.id,
    ps.user_id,
    ps.email,
    ps.access_code,
    ps.provider,
    ps.amount_usd,
    ps.status,
    ps.starts_at,
    ps.expires_at,
    ps.test_mode,
    ps.payment_reference,
    ps.created_at
  FROM public.pro_subscriptions ps
  ORDER BY
    CASE WHEN ps.status = 'active' AND ps.expires_at > now() THEN 0 ELSE 1 END,
    ps.created_at DESC
  LIMIT v_lim;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_subscriptions(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_subscriptions(integer) TO authenticated, service_role;

-- 6. Admin RPC: Grant or activate manual PRO subscription by email
CREATE OR REPLACE FUNCTION public.admin_grant_subscription(
  p_email text,
  p_days integer DEFAULT 30
)
RETURNS TABLE (
  id bigint,
  user_id uuid,
  email text,
  access_code text,
  provider text,
  amount_usd numeric,
  status text,
  starts_at timestamptz,
  expires_at timestamptz,
  test_mode boolean,
  payment_reference text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_is_admin boolean := false;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_days integer := greatest(1, least(coalesce(p_days, 30), 3650));
  v_uid uuid;
  v_existing_id bigint;
  v_code text;
  v_row public.pro_subscriptions%ROWTYPE;
BEGIN
  SELECT coalesce(pr.is_admin, false) INTO v_is_admin
  FROM public.profiles pr
  WHERE pr.id = auth.uid();

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Acceso restringido a administradores.';
  END IF;

  IF v_email = '' OR position('@' IN v_email) < 2 THEN
    RAISE EXCEPTION 'Ingresa un correo electrónico válido.';
  END IF;

  SELECT u.id INTO v_uid
  FROM auth.users u
  WHERE lower(u.email) = v_email
  LIMIT 1;

  SELECT ps.id INTO v_existing_id
  FROM public.pro_subscriptions ps
  WHERE lower(ps.email) = v_email
    AND ps.test_mode = false
  ORDER BY ps.expires_at DESC
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.pro_subscriptions ps
    SET
      user_id = coalesce(v_uid, ps.user_id),
      status = 'active',
      expires_at = greatest(ps.expires_at, now()) + make_interval(days => v_days),
      updated_at = now()
    WHERE ps.id = v_existing_id
    RETURNING * INTO v_row;
  ELSE
    v_code := 'CVPRO-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4)) || '-' ||
              upper(substr(md5(random()::text || v_email), 1, 4));

    INSERT INTO public.pro_subscriptions (
      user_id, email, access_code, provider, amount_usd, status, starts_at, expires_at, test_mode, payment_reference, updated_at
    )
    VALUES (
      v_uid, v_email, v_code, 'admin', 0.00, 'active', now(), now() + make_interval(days => v_days), false, 'ADMIN_GRANT', now()
    )
    RETURNING * INTO v_row;
  END IF;

  RETURN QUERY
  SELECT
    v_row.id,
    v_row.user_id,
    v_row.email,
    v_row.access_code,
    v_row.provider,
    v_row.amount_usd,
    v_row.status,
    v_row.starts_at,
    v_row.expires_at,
    v_row.test_mode,
    v_row.payment_reference,
    v_row.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_grant_subscription(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_grant_subscription(text, integer) TO authenticated, service_role;

-- 7. Admin RPC: Activate, deactivate, or extend an existing subscription
CREATE OR REPLACE FUNCTION public.admin_manage_subscription(
  p_subscription_id bigint,
  p_action text,
  p_days integer DEFAULT 30
)
RETURNS TABLE (
  id bigint,
  user_id uuid,
  email text,
  access_code text,
  provider text,
  amount_usd numeric,
  status text,
  starts_at timestamptz,
  expires_at timestamptz,
  test_mode boolean,
  payment_reference text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_is_admin boolean := false;
  v_days integer := greatest(1, least(coalesce(p_days, 30), 3650));
  v_row public.pro_subscriptions%ROWTYPE;
BEGIN
  SELECT coalesce(pr.is_admin, false) INTO v_is_admin
  FROM public.profiles pr
  WHERE pr.id = auth.uid();

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Acceso restringido a administradores.';
  END IF;

  IF p_action NOT IN ('activate', 'deactivate', 'extend') THEN
    RAISE EXCEPTION 'Acción inválida.';
  END IF;

  SELECT * INTO v_row
  FROM public.pro_subscriptions ps
  WHERE ps.id = p_subscription_id;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Suscripción no encontrada.';
  END IF;

  IF p_action = 'deactivate' THEN
    UPDATE public.pro_subscriptions ps
    SET status = 'cancelled', updated_at = now()
    WHERE ps.id = p_subscription_id
    RETURNING * INTO v_row;
  ELSIF p_action = 'activate' THEN
    UPDATE public.pro_subscriptions ps
    SET
      status = 'active',
      expires_at = greatest(ps.expires_at, now() + make_interval(days => v_days)),
      updated_at = now()
    WHERE ps.id = p_subscription_id
    RETURNING * INTO v_row;
  ELSIF p_action = 'extend' THEN
    UPDATE public.pro_subscriptions ps
    SET
      status = 'active',
      expires_at = greatest(ps.expires_at, now()) + make_interval(days => v_days),
      updated_at = now()
    WHERE ps.id = p_subscription_id
    RETURNING * INTO v_row;
  END IF;

  RETURN QUERY
  SELECT
    v_row.id,
    v_row.user_id,
    v_row.email,
    v_row.access_code,
    v_row.provider,
    v_row.amount_usd,
    v_row.status,
    v_row.starts_at,
    v_row.expires_at,
    v_row.test_mode,
    v_row.payment_reference,
    v_row.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_manage_subscription(bigint, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_manage_subscription(bigint, text, integer) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
