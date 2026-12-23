-- Posts: photos, songs and videos, with likes, comments and reports.
-- Run this once in the Supabase dashboard (SQL Editor -> New query -> paste -> Run),
-- after image-moderation.sql (for admins) and friends.sql (the feed uses friendships).
-- It is safe to run again.
-- Also redeploy the moderate-image function, which now checks post pictures too.

----------------------------------------------------------------------------
-- 1. Where files go.
--    Pictures (post photos and song covers) use the existing check:
--      profile-uploads/<user>/pending/post-<id>.webp  ->  profile-images/<user>/posts/<id>.webp
--    Songs go to their own public bucket, in each member's folder:
--      post-audio/<user>/<id>.<mp3|m4a|wav|ogg|flac>
--    Videos aren't uploaded: posts link to YouTube or Vimeo, which check videos themselves.
----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-audio', 'post-audio', true, 20971520, array[
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac',
  'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'audio/flac', 'audio/x-flac'
])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "post audio: upload own" on storage.objects;
create policy "post audio: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'post-audio' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "post audio: delete own" on storage.objects;
create policy "post audio: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'post-audio' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "post audio: admins delete" on storage.objects;
create policy "post audio: admins delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'post-audio' and public.is_admin());

----------------------------------------------------------------------------
-- 2. Posts. Every post needs at least one instrument or genre tag, so the
--    feed stays about music. Files must come from the author's own folders.
----------------------------------------------------------------------------
create or replace function public.post_image_ok(author uuid, url text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select url ~ ('^https://[^/]+/storage/v1/object/public/profile-images/' || author::text || '/posts/[0-9a-f-]{36}\.(webp|jpg)$');
$$;

create or replace function public.post_images_ok(author uuid, urls text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(public.post_image_ok(author, url)), true) from unnest(urls) url;
$$;

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  kind text not null check (kind in ('photo', 'song', 'video')),
  caption text not null default '' check (char_length(caption) <= 2200),
  tags text[] not null check (cardinality(tags) between 1 and 10),
  image_urls text[] not null default '{}',
  audio_url text,
  audio_title text check (audio_title is null or char_length(audio_title) between 1 and 100),
  cover_url text,
  -- Saved in one form: https://www.youtube.com/watch?v=<id> or https://vimeo.com/<id>
  video_url text check (video_url is null or video_url ~ '^https://(www\.youtube\.com/watch\?v=[A-Za-z0-9_-]{11}|vimeo\.com/[0-9]{1,12})$'),
  created_at timestamptz not null default now(),
  constraint posts_media_check check (
    (kind = 'photo' and cardinality(image_urls) between 1 and 10 and audio_url is null and audio_title is null and cover_url is null and video_url is null)
    or (kind = 'song' and cardinality(image_urls) = 0 and audio_url is not null and audio_title is not null and video_url is null)
    or (kind = 'video' and cardinality(image_urls) = 0 and audio_url is null and audio_title is null and cover_url is null and video_url is not null)
  ),
  constraint posts_files_check check (
    public.post_images_ok(author_id, image_urls)
    and (cover_url is null or public.post_image_ok(author_id, cover_url))
    and (audio_url is null or audio_url ~ ('^https://[^/]+/storage/v1/object/public/post-audio/' || author_id::text || '/[0-9a-f-]{36}\.(mp3|m4a|aac|wav|ogg|flac)$'))
  )
);
create index if not exists posts_by_time on public.posts (created_at desc);
create index if not exists posts_by_author on public.posts (author_id, created_at desc);
alter table public.posts enable row level security;

-- Added after the first version of this file: only songs have a title.
alter table public.posts drop constraint if exists posts_media_check;
alter table public.posts add constraint posts_media_check check (
  (kind = 'photo' and cardinality(image_urls) between 1 and 10 and audio_url is null and audio_title is null and cover_url is null and video_url is null)
  or (kind = 'song' and cardinality(image_urls) = 0 and audio_url is not null and audio_title is not null and video_url is null)
  or (kind = 'video' and cardinality(image_urls) = 0 and audio_url is null and audio_title is null and cover_url is null and video_url is not null)
);

-- Editing: like Instagram, you can change the words (caption, tags, song title) after
-- posting, but not the photos, song file or video. Edited posts are marked as edited.
alter table public.posts add column if not exists edited_at timestamptz;

create or replace function public.mark_post_edited()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.edited_at := now();
  return new;
end;
$$;

drop trigger if exists mark_post_edited on public.posts;
create trigger mark_post_edited before update on public.posts
  for each row
  when (old.caption is distinct from new.caption or old.tags is distinct from new.tags or old.audio_title is distinct from new.audio_title)
  execute function public.mark_post_edited();

-- Like profiles, posts are visible to every signed-in member.
drop policy if exists "members see posts" on public.posts;
create policy "members see posts" on public.posts
  for select to authenticated using (true);

drop policy if exists "post as yourself" on public.posts;
create policy "post as yourself" on public.posts
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "edit own posts" on public.posts;
create policy "edit own posts" on public.posts
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
revoke update on public.posts from authenticated;
grant update (caption, tags, audio_title) on public.posts to authenticated;

drop policy if exists "delete own posts" on public.posts;
create policy "delete own posts" on public.posts
  for delete to authenticated using (author_id = auth.uid() or public.is_admin());

----------------------------------------------------------------------------
-- 3. Likes and comments.
----------------------------------------------------------------------------
create table if not exists public.post_likes (
  post_id uuid not null references public.posts on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_likes enable row level security;

drop policy if exists "members see likes" on public.post_likes;
create policy "members see likes" on public.post_likes for select to authenticated using (true);
drop policy if exists "like as yourself" on public.post_likes;
create policy "like as yourself" on public.post_likes for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "unlike own" on public.post_likes;
create policy "unlike own" on public.post_likes for delete to authenticated using (user_id = auth.uid());

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists post_comments_by_post on public.post_comments (post_id, created_at);
alter table public.post_comments enable row level security;

drop policy if exists "members see comments" on public.post_comments;
create policy "members see comments" on public.post_comments for select to authenticated using (true);
drop policy if exists "comment as yourself" on public.post_comments;
create policy "comment as yourself" on public.post_comments for insert to authenticated with check (author_id = auth.uid());
-- You can delete your own comments, and any comment on your own post.
drop policy if exists "delete comments" on public.post_comments;
create policy "delete comments" on public.post_comments
  for delete to authenticated
  using (
    author_id = auth.uid()
    or public.is_admin()
    or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
  );

----------------------------------------------------------------------------
-- 4. Reports, reviewed on the admin page alongside profile reports.
----------------------------------------------------------------------------
create table if not exists public.post_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  reason text not null check (reason in ('not_music', 'inappropriate', 'spam', 'other')),
  details text not null default '' check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.post_reports enable row level security;

create unique index if not exists post_reports_one_open
  on public.post_reports (reporter_id, post_id) where status = 'open';

drop policy if exists "members report posts" on public.post_reports;
create policy "members report posts" on public.post_reports
  for insert to authenticated
  with check (
    reporter_id = auth.uid() and status = 'open'
    and not exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
  );
drop policy if exists "admins read post reports" on public.post_reports;
create policy "admins read post reports" on public.post_reports
  for select to authenticated using (public.is_admin());
drop policy if exists "admins review post reports" on public.post_reports;
create policy "admins review post reports" on public.post_reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

----------------------------------------------------------------------------
-- 5. The feed: posts with their like and comment counts, newest first.
--    scope 'friends' is you and your friends; 'everyone' is all members.
--    Pass author for one person's posts, or post for a single post.
----------------------------------------------------------------------------
drop function if exists public.feed_posts(text, uuid, uuid, timestamptz, integer);
create or replace function public.feed_posts(
  scope text default 'everyone',
  author uuid default null,
  post uuid default null,
  before timestamptz default null,
  result_limit integer default 12
)
returns table (
  id uuid,
  author_id uuid,
  kind text,
  caption text,
  tags text[],
  image_urls text[],
  audio_url text,
  audio_title text,
  cover_url text,
  video_url text,
  created_at timestamptz,
  edited_at timestamptz,
  like_count integer,
  comment_count integer,
  liked boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id, p.author_id, p.kind, p.caption, p.tags, p.image_urls, p.audio_url, p.audio_title,
    p.cover_url, p.video_url, p.created_at, p.edited_at,
    (select count(*)::integer from public.post_likes l where l.post_id = p.id),
    (select count(*)::integer from public.post_comments c where c.post_id = p.id),
    exists (select 1 from public.post_likes l where l.post_id = p.id and l.user_id = auth.uid())
  from public.posts p
  where (post is null or p.id = post)
    and (author is null or p.author_id = author)
    and (scope <> 'friends' or p.author_id = auth.uid() or p.author_id in (select public.friend_ids(auth.uid())))
    and (before is null or p.created_at < before)
  order by p.created_at desc
  limit least(greatest(result_limit, 1), 50);
$$;

grant execute on function public.feed_posts(text, uuid, uuid, timestamptz, integer) to authenticated;
