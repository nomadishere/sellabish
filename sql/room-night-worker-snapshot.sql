BEGIN;

-- Expose only the latest board checkpoint to existing Creative Room members.
CREATE OR REPLACE FUNCTION public.room_night_worker_snapshot()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('savedAt', f.created_at, 'workers', f.fact::jsonb)
  FROM public.facts AS f
  WHERE public.room_member() IS NOT NULL
    AND f.source = 'Creative Room worker status snapshot v1'
  ORDER BY f.id DESC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.room_night_worker_snapshot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.room_night_worker_snapshot() TO authenticated;

COMMIT;
