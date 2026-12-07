-- Dream Companion — initial schema
-- Requires: pgvector (available on all Supabase projects)

create extension if not exists vector;

-- ---------------------------------------------------------------- users
create table users (
  id            uuid primary key default gen_random_uuid(),
  tg_user_id    bigint not null unique,
  tg_chat_id    bigint not null,
  first_name    text,
  username      text,
  language      text not null default 'en',
  timezone      text not null default 'UTC',
  -- prefs: { art_style, interpretation_style, morning_checkin: { enabled, hour } }
  prefs         jsonb not null default '{"art_style":"cinematic","interpretation_style":"gentle","morning_checkin":{"enabled":true,"hour":8}}',
  onboarded_at  timestamptz,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index users_checkin_idx on users (((prefs->'morning_checkin'->>'enabled')));

-- ---------------------------------------------------------------- dreams
create type dream_status as enum ('capturing','ready','processing','delivered','failed');

create table dreams (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  status        dream_status not null default 'capturing',
  raw_text      text not null default '',            -- verbatim + transcripts + photo notes
  structured    jsonb,                               -- DreamStructure (extractor output)
  embedding     vector(1536),
  dreamed_on    date not null default current_date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index dreams_user_idx on dreams (user_id, created_at desc);
create index dreams_embedding_idx on dreams
  using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- ------------------------------------------------- conversation messages
create table conversation_messages (
  id          bigint generated always as identity primary key,
  dream_id    uuid not null references dreams(id) on delete cascade,
  role        text not null check (role in ('user','companion','system')),
  content     text not null,
  media_kind  text check (media_kind in ('voice','photo')),
  r2_key      text,
  created_at  timestamptz not null default now()
);
create index conv_dream_idx on conversation_messages (dream_id, id);

-- ------------------------------------------------------ entity memory
create type entity_type as enum
  ('person','place','symbol','emotion','fear','animal','color','theme','archetype','relationship');

create table entities (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references users(id) on delete cascade,
  type           entity_type not null,
  canonical_key  text not null,                      -- normalized slug, e.g. 'water'
  display_name   text not null,
  aliases        text[] not null default '{}',
  times_seen     int not null default 0,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  unique (user_id, type, canonical_key)
);
create index entities_user_seen_idx on entities (user_id, times_seen desc);

create table dream_entities (
  dream_id   uuid not null references dreams(id) on delete cascade,
  entity_id  uuid not null references entities(id) on delete cascade,
  salience   real not null default 0.5 check (salience between 0 and 1),
  sentiment  real not null default 0 check (sentiment between -1 and 1),
  note       text,
  primary key (dream_id, entity_id)
);
create index dream_entities_entity_idx on dream_entities (entity_id);

-- ------------------------------------------------------ profile memory
create table user_facts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users(id) on delete cascade,
  kind            text not null check (kind in ('life_event','relationship','stressor','goal','preference')),
  content         text not null,
  confidence      real not null default 0.7 check (confidence between 0 and 1),
  status          text not null default 'active' check (status in ('active','superseded','retracted')),
  source_dream_id uuid references dreams(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index user_facts_active_idx on user_facts (user_id) where status = 'active';

-- ------------------------------------------------------ dream artifacts
create table interpretations (
  dream_id    uuid primary key references dreams(id) on delete cascade,
  content     jsonb not null,          -- { opening, threads[], reflection_questions[], closing }
  created_at  timestamptz not null default now()
);

create table stories (
  dream_id    uuid primary key references dreams(id) on delete cascade,
  title       text not null,
  content     text not null,
  created_at  timestamptz not null default now()
);

create table storyboards (
  dream_id        uuid primary key references dreams(id) on delete cascade,
  art             jsonb,                 -- ArtDirection
  spec            jsonb,                 -- Storyboard (logline, scenes[])
  video_prompt    text,
  negative_prompt text,                  -- provider-side exclusions (e.g. Kling's negative_prompt)
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table media_assets (
  id              uuid primary key default gen_random_uuid(),
  dream_id        uuid not null references dreams(id) on delete cascade,
  user_id         uuid not null references users(id) on delete cascade,
  kind            text not null check (kind in ('image','video','voice','upload')),
  status          text not null default 'pending'
                    check (status in ('pending','generating','ready','failed')),
  provider        text,
  provider_job_id text,
  r2_key          text,
  prompt          text,
  meta            jsonb not null default '{}',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index media_dream_idx on media_assets (dream_id, kind);

-- ------------------------------------------------------------ insights
create table insights (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  kind          text not null check (kind in ('weekly','monthly','pattern')),
  period_start  date not null,
  period_end    date not null,
  content       jsonb not null,        -- { headline, observations[], gentle_question }
  stats         jsonb not null,        -- raw aggregates the narrative was written from
  delivered_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (user_id, kind, period_start)
);

-- ------------------------------------------------------------ helpers
-- Semantic recall: top-k similar dreams for a user.
create or replace function match_dreams(
  p_user_id uuid, p_embedding vector(1536), p_limit int default 3, p_exclude uuid default null
) returns table (id uuid, structured jsonb, dreamed_on date, similarity float)
language sql stable as $$
  select d.id, d.structured, d.dreamed_on,
         1 - (d.embedding <=> p_embedding) as similarity
  from dreams d
  where d.user_id = p_user_id
    and d.embedding is not null
    and (p_exclude is null or d.id <> p_exclude)
  order by d.embedding <=> p_embedding
  limit p_limit
$$;

-- Recurrence stats for entities appearing in a given dream.
create or replace function entity_stats_for_dream(p_dream_id uuid)
returns table (display_name text, type entity_type, times_seen int,
               first_seen_at timestamptz, avg_sentiment_recent float)
language sql stable as $$
  select e.display_name, e.type, e.times_seen, e.first_seen_at,
         (select avg(de2.sentiment) from dream_entities de2
           where de2.entity_id = e.id) as avg_sentiment_recent
  from dream_entities de
  join entities e on e.id = de.entity_id
  where de.dream_id = p_dream_id
  order by e.times_seen desc
$$;

-- Weekly aggregates for the insight generator.
create or replace function weekly_stats(p_user_id uuid, p_start date, p_end date)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'dream_count', (select count(*) from dreams
                     where user_id = p_user_id and dreamed_on between p_start and p_end),
    'top_entities', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select e.display_name as name, e.type, count(*) as times_this_period,
               e.times_seen as times_total,
               round(avg(de.sentiment)::numeric, 2) as avg_sentiment
        from dream_entities de
        join entities e on e.id = de.entity_id
        join dreams d on d.id = de.dream_id
        where d.user_id = p_user_id and d.dreamed_on between p_start and p_end
        group by e.id order by count(*) desc, e.times_seen desc limit 8
      ) x),
    'emotion_trend', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select e.display_name as emotion, d.dreamed_on, de.salience, de.sentiment
        from dream_entities de
        join entities e on e.id = de.entity_id and e.type in ('emotion','fear')
        join dreams d on d.id = de.dream_id
        where d.user_id = p_user_id and d.dreamed_on >= p_start - interval '60 days'
        order by d.dreamed_on
      ) x)
  )
$$;

-- updated_at maintenance
create or replace function touch_updated_at() returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;
create trigger dreams_touch before update on dreams
  for each row execute function touch_updated_at();
create trigger media_touch before update on media_assets
  for each row execute function touch_updated_at();
create trigger storyboards_touch before update on storyboards
  for each row execute function touch_updated_at();
create trigger facts_touch before update on user_facts
  for each row execute function touch_updated_at();
