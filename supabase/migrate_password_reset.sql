-- ============================================================================
-- Migration: Student Password Reset Flag (`profiles.must_change_password`)
-- Safe & Idempotent — can be run multiple times in Supabase SQL Editor.
-- Note: The forced password change lock ALSO works via auth.users user_metadata
-- even before running this migration; running this adds the live status badge
-- in the Teacher Students Manager and keeps profiles synced cleanly.
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;

-- Allows an authenticated user to safely clear ONLY their own `must_change_password` flag
-- immediately after updating their password via Supabase Auth.
CREATE OR REPLACE FUNCTION public.clear_own_must_change_password()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHENTICATED');
  END IF;

  UPDATE public.profiles
  SET must_change_password = false
  WHERE id = v_uid;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.clear_own_must_change_password() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clear_own_must_change_password() TO authenticated;

