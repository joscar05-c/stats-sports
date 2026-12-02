-- Server-side RPC to compute Cross-League Hot Streaks (NBA & Football players and teams)

CREATE OR REPLACE FUNCTION public.get_hot_streaks(
  p_sport text DEFAULT 'all',
  p_limit integer DEFAULT 48
)
RETURNS TABLE (
  streak_id text,
  scope text,
  sport text,
  league_id bigint,
  league_name text,
  entity_id bigint,
  entity_name text,
  team_abbr text,
  avatar_url text,
  metric_label text,
  hits integer,
  total integer,
  hit_rate_pct numeric,
  consecutive_hits integer,
  avg_value numeric,
  recent_values numeric[],
  last_game_date date
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH recent_player_logs AS (
    SELECT
      pgs.player_id,
      pgs.league_id,
      l.short_name AS league_name,
      coalesce(l.sport, 'basketball') AS sport,
      p.full_name AS entity_name,
      t.abbreviation AS team_abbr,
      p.headshot_url AS avatar_url,
      g.game_date,
      pgs.pts::numeric AS pts,
      pgs.reb::numeric AS reb,
      pgs.ast::numeric AS ast,
      pgs.tpm::numeric AS tpm,
      (pgs.pts + pgs.reb + pgs.ast)::numeric AS pra,
      coalesce((pgs.sport_stats ->> 'shots')::numeric, 0) AS fb_shots,
      coalesce((pgs.sport_stats ->> 'shots_on_target')::numeric, 0) AS fb_sot,
      (coalesce((pgs.sport_stats ->> 'goals')::numeric, 0) + coalesce((pgs.sport_stats ->> 'assists')::numeric, 0)) AS fb_ga,
      coalesce((pgs.sport_stats ->> 'saves')::numeric, 0) AS fb_saves,
      row_number() OVER (PARTITION BY pgs.player_id ORDER BY g.game_date DESC, g.id DESC) AS rn
    FROM public.player_game_stats pgs
    JOIN public.games g ON g.id = pgs.game_id
    JOIN public.leagues l ON l.id = pgs.league_id
    JOIN public.players p ON p.id = pgs.player_id
    LEFT JOIN public.teams t ON t.id = pgs.team_id
    WHERE g.status = 'final'
      AND pgs.did_not_play = false
      AND g.game_date >= current_date - interval '40 days'
      AND (
        (coalesce(l.sport, 'basketball') = 'basketball' AND coalesce(pgs.minutes, 0) >= 18)
        OR (coalesce(l.sport, 'basketball') = 'football' AND coalesce(pgs.minutes, 0) >= 45)
      )
      AND (p_sport = 'all' OR coalesce(l.sport, 'basketball') = p_sport)
  ),
  player_window AS (
    SELECT * FROM recent_player_logs WHERE rn <= 7
  ),
  player_candidates AS (
    -- NBA 20+ PTS
    SELECT
      'p_pts20_' || player_id AS streak_id, 'player'::text AS scope, sport, league_id, league_name,
      player_id AS entity_id, entity_name, coalesce(team_abbr, 'NBA') AS team_abbr, avatar_url,
      '20+ Puntos'::text AS metric_label,
      count(*) FILTER (WHERE pts >= 20)::integer AS hits,
      count(*)::integer AS total,
      round(avg(pts), 1) AS avg_value,
      array_agg(pts ORDER BY rn ASC) AS recent_values,
      max(game_date) AS last_game_date,
      coalesce(min(rn) FILTER (WHERE pts < 20) - 1, count(*))::integer AS consecutive_hits
    FROM player_window
    WHERE sport = 'basketball'
    GROUP BY player_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE pts >= 20)::numeric / count(*) >= 0.75

    UNION ALL
    -- NBA 8+ REB
    SELECT
      'p_reb8_' || player_id, 'player', sport, league_id, league_name,
      player_id, entity_name, coalesce(team_abbr, 'NBA'), avatar_url,
      '8+ Rebotes',
      count(*) FILTER (WHERE reb >= 8)::integer,
      count(*)::integer,
      round(avg(reb), 1),
      array_agg(reb ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE reb < 8) - 1, count(*))::integer
    FROM player_window
    WHERE sport = 'basketball'
    GROUP BY player_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE reb >= 8)::numeric / count(*) >= 0.75

    UNION ALL
    -- NBA 6+ AST
    SELECT
      'p_ast6_' || player_id, 'player', sport, league_id, league_name,
      player_id, entity_name, coalesce(team_abbr, 'NBA'), avatar_url,
      '6+ Asistencias',
      count(*) FILTER (WHERE ast >= 6)::integer,
      count(*)::integer,
      round(avg(ast), 1),
      array_agg(ast ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE ast < 6) - 1, count(*))::integer
    FROM player_window
    WHERE sport = 'basketball'
    GROUP BY player_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE ast >= 6)::numeric / count(*) >= 0.75

    UNION ALL
    -- NBA 2+ 3PT
    SELECT
      'p_tpm2_' || player_id, 'player', sport, league_id, league_name,
      player_id, entity_name, coalesce(team_abbr, 'NBA'), avatar_url,
      '2+ Triples',
      count(*) FILTER (WHERE tpm >= 2)::integer,
      count(*)::integer,
      round(avg(tpm), 1),
      array_agg(tpm ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE tpm < 2) - 1, count(*))::integer
    FROM player_window
    WHERE sport = 'basketball'
    GROUP BY player_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE tpm >= 2)::numeric / count(*) >= 0.75

    UNION ALL
    -- Football 2+ Shots
    SELECT
      'p_fb_sh2_' || player_id, 'player', sport, league_id, league_name,
      player_id, entity_name, coalesce(team_abbr, 'FUT'), avatar_url,
      '2+ Remates',
      count(*) FILTER (WHERE fb_shots >= 2)::integer,
      count(*)::integer,
      round(avg(fb_shots), 1),
      array_agg(fb_shots ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE fb_shots < 2) - 1, count(*))::integer
    FROM player_window
    WHERE sport = 'football'
    GROUP BY player_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE fb_shots >= 2)::numeric / count(*) >= 0.75

    UNION ALL
    -- Football 1+ Shot on target
    SELECT
      'p_fb_sot1_' || player_id, 'player', sport, league_id, league_name,
      player_id, entity_name, coalesce(team_abbr, 'FUT'), avatar_url,
      '1+ Remate al Arco',
      count(*) FILTER (WHERE fb_sot >= 1)::integer,
      count(*)::integer,
      round(avg(fb_sot), 1),
      array_agg(fb_sot ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE fb_sot < 1) - 1, count(*))::integer
    FROM player_window
    WHERE sport = 'football'
    GROUP BY player_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE fb_sot >= 1)::numeric / count(*) >= 0.75

    UNION ALL
    -- Football 3+ Saves (GK)
    SELECT
      'p_fb_sav3_' || player_id, 'player', sport, league_id, league_name,
      player_id, entity_name, coalesce(team_abbr, 'POR'), avatar_url,
      '3+ Atajadas',
      count(*) FILTER (WHERE fb_saves >= 3)::integer,
      count(*)::integer,
      round(avg(fb_saves), 1),
      array_agg(fb_saves ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE fb_saves < 3) - 1, count(*))::integer
    FROM player_window
    WHERE sport = 'football'
    GROUP BY player_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE fb_saves >= 3)::numeric / count(*) >= 0.75
  ),
  team_games AS (
    SELECT
      g.league_id, l.short_name AS league_name, coalesce(l.sport, 'basketball') AS sport,
      g.home_team_id AS team_id, ht.short_name AS entity_name, ht.abbreviation AS team_abbr, ht.logo_url AS avatar_url,
      g.game_date, g.id AS game_id,
      g.home_score::numeric AS pts_for,
      g.away_score::numeric AS pts_against,
      (g.home_score + g.away_score)::numeric AS total_pts
    FROM public.games g
    JOIN public.leagues l ON l.id = g.league_id
    JOIN public.teams ht ON ht.id = g.home_team_id
    WHERE g.status = 'final'
      AND g.game_date >= current_date - interval '45 days'
      AND (p_sport = 'all' OR coalesce(l.sport, 'basketball') = p_sport)
    UNION ALL
    SELECT
      g.league_id, l.short_name, coalesce(l.sport, 'basketball'),
      g.away_team_id, at.short_name, at.abbreviation, at.logo_url,
      g.game_date, g.id,
      g.away_score::numeric,
      g.home_score::numeric,
      (g.home_score + g.away_score)::numeric
    FROM public.games g
    JOIN public.leagues l ON l.id = g.league_id
    JOIN public.teams at ON at.id = g.away_team_id
    WHERE g.status = 'final'
      AND g.game_date >= current_date - interval '45 days'
      AND (p_sport = 'all' OR coalesce(l.sport, 'basketball') = p_sport)
  ),
  team_window AS (
    SELECT *, row_number() OVER (PARTITION BY team_id ORDER BY game_date DESC, game_id DESC) AS rn
    FROM team_games
  ),
  team_candidates AS (
    -- Win streak / Hot winning form
    SELECT
      't_win_' || team_id AS streak_id, 'team'::text AS scope, sport, league_id, league_name,
      team_id AS entity_id, entity_name, team_abbr, avatar_url,
      'Racha de Victorias'::text AS metric_label,
      count(*) FILTER (WHERE pts_for > pts_against)::integer AS hits,
      count(*)::integer AS total,
      round(avg(pts_for - pts_against), 1) AS avg_value,
      array_agg(pts_for ORDER BY rn ASC) AS recent_values,
      max(game_date) AS last_game_date,
      coalesce(min(rn) FILTER (WHERE pts_for <= pts_against) - 1, count(*))::integer AS consecutive_hits
    FROM team_window
    WHERE rn <= 6
    GROUP BY team_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE pts_for > pts_against)::numeric / count(*) >= 0.80

    UNION ALL
    -- Football Over 2.5 Goals trend
    SELECT
      't_fb_o25_' || team_id, 'team', sport, league_id, league_name,
      team_id, entity_name, team_abbr, avatar_url,
      'Partidos +2.5 Goles',
      count(*) FILTER (WHERE total_pts >= 3)::integer,
      count(*)::integer,
      round(avg(total_pts), 1),
      array_agg(total_pts ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE total_pts < 3) - 1, count(*))::integer
    FROM team_window
    WHERE rn <= 6 AND sport = 'football'
    GROUP BY team_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE total_pts >= 3)::numeric / count(*) >= 0.80

    UNION ALL
    -- Football BTTS trend
    SELECT
      't_fb_btts_' || team_id, 'team', sport, league_id, league_name,
      team_id, entity_name, team_abbr, avatar_url,
      'Ambos Anotan (BTTS)',
      count(*) FILTER (WHERE pts_for > 0 AND pts_against > 0)::integer,
      count(*)::integer,
      round(avg(total_pts), 1),
      array_agg(total_pts ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE NOT (pts_for > 0 AND pts_against > 0)) - 1, count(*))::integer
    FROM team_window
    WHERE rn <= 6 AND sport = 'football'
    GROUP BY team_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE pts_for > 0 AND pts_against > 0)::numeric / count(*) >= 0.80

    UNION ALL
    -- NBA 115+ Points scored
    SELECT
      't_nba_115_' || team_id, 'team', sport, league_id, league_name,
      team_id, entity_name, team_abbr, avatar_url,
      'Anota 115+ Puntos',
      count(*) FILTER (WHERE pts_for >= 115)::integer,
      count(*)::integer,
      round(avg(pts_for), 1),
      array_agg(pts_for ORDER BY rn ASC),
      max(game_date),
      coalesce(min(rn) FILTER (WHERE pts_for < 115) - 1, count(*))::integer
    FROM team_window
    WHERE rn <= 6 AND sport = 'basketball'
    GROUP BY team_id, sport, league_id, league_name, entity_name, team_abbr, avatar_url
    HAVING count(*) >= 4 AND count(*) FILTER (WHERE pts_for >= 115)::numeric / count(*) >= 0.80
  ),
  combined AS (
    SELECT *, round((hits::numeric / greatest(1, total)) * 100, 1) AS hit_rate_pct FROM player_candidates
    UNION ALL
    SELECT *, round((hits::numeric / greatest(1, total)) * 100, 1) AS hit_rate_pct FROM team_candidates
  )
  SELECT
    c.streak_id, c.scope, c.sport, c.league_id, c.league_name,
    c.entity_id, c.entity_name, c.team_abbr, c.avatar_url,
    c.metric_label, c.hits, c.total, c.hit_rate_pct,
    c.consecutive_hits, c.avg_value, c.recent_values, c.last_game_date
  FROM combined c
  ORDER BY c.consecutive_hits DESC, c.hit_rate_pct DESC, c.total DESC, c.last_game_date DESC
  LIMIT greatest(1, least(coalesce(p_limit, 48), 120));
$$;

REVOKE ALL ON FUNCTION public.get_hot_streaks(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_hot_streaks(text, integer) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
