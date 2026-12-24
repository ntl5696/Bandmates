# Bandmates

Bandmates helps musicians worldwide find people to play with. It uses Next.js
with Supabase for email-link sign-in and profile storage.

## Pages

- `/` introduces Bandmates and explains how to get started.
- `/login` supports password, email-link, and Google sign-in.
- `/welcome` walks new members through setting up their account (see below).
- `/update-password` lets users choose a new password from a reset email.
- `/feed` shows posts (photos, songs, and videos) in three tabs: Friends (you and
  your friends), Everyone, and Yours.
- `/discover` searches musician profiles by instrument and location, as a list or
  on a map of cities.
- `/friends` has three tabs: Suggestions (musicians you may know, closest cities
  first), Requests, and Your friends.
- `/messages` is your inbox: one-to-one chats with friends and group chats.
- `/profile` creates or edits your musician profile.
- `/settings` has your account (email, password), security (two-step login, devices,
  connected accounts, recent security activity), privacy
  (private account, showing your name, the map, suggestions), and display options.
- `/musicians/[id]` shows an individual musician's profile, with their post and
  friend counts, their posts, and their friends. The Profile link in the menu
  opens your own (once you've made one), with an Edit profile button.
- `/posts/[id]` shows one post with all its comments.

Browsing and profile details require sign-in. Profiles can include instruments,
genres, a general location, what the musician is looking for, and an optional
link to a music clip.

Display preferences are saved in the current browser. Settings include system,
light, or dark appearance; accent colors; larger text; higher contrast; reduced
motion; and a keyboard-accessible skip link.

## Requirements

- Node.js 22.18 or later
- A Supabase project

## Run locally

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create `.env.local` in the project root:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
   ```

   The app also accepts `NEXT_PUBLIC_SUPABASE_ANON_KEY` instead of
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for older projects. Never use a
   `service_role` or secret key in this client-side app.

3. In your Supabase project's SQL Editor, run
   [`supabase/schema.sql`](supabase/schema.sql) to create the profiles table and
   its row-level security policies, then
   [`supabase/profile-images.sql`](supabase/profile-images.sql) and
   [`supabase/image-moderation.sql`](supabase/image-moderation.sql), and
   [`supabase/friends.sql`](supabase/friends.sql),
   [`supabase/messages.sql`](supabase/messages.sql),
   [`supabase/chat-mutes.sql`](supabase/chat-mutes.sql),
   [`supabase/calls.sql`](supabase/calls.sql),
   [`supabase/posts.sql`](supabase/posts.sql),
   [`supabase/map.sql`](supabase/map.sql),
   [`supabase/account.sql`](supabase/account.sql),
   [`supabase/security.sql`](supabase/security.sql), and
   [`supabase/blocks.sql`](supabase/blocks.sql), in that order.
   If you ever re-run `calls.sql`, run `blocks.sql` again afterwards.
   Run `security.sql` again whenever you add a table, so it's protected too.
   If you ever re-run `friends.sql`, run `account.sql` again afterwards: both
   define the friend-suggestions function, and `account.sql` has the newer one.
   They set up picture storage, picture checking, profile reports, friends,
   messages, and posts.

4. In Supabase Authentication settings, enable the Email provider and add your
   local and production app URLs to the allowed redirect URLs (for example
   `http://localhost:3000/**` and `https://your-domain.example/**`).

5. To enable Google sign-in, configure Google under Authentication > Providers
   with its OAuth client credentials. Register
   Supabase's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`)
   with the OAuth provider. Add your app's deployed URL to the allowed redirect
   URLs in Supabase as well. The Google button requires this provider setup.

6. Start the development server:

   ```sh
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

## Picture checking and reports

Profile pictures and banners are checked three ways:

1. **In the browser** (`lib/image-precheck.ts`): a small model refuses clearly
   explicit pictures as soon as they're chosen. It's quick feedback only.
2. **On the server** (`supabase/functions/moderate-image`): uploads go to a
   private bucket, and this Edge Function checks them with Google Cloud Vision
   SafeSearch. Only approved pictures are copied to the public bucket, and
   browsers can't add files there themselves. If the check can't run, the
   picture isn't published.
3. **Reports**: members can report a profile. Admins review reports at `/admin`.

### Set up the server check

1. In Google Cloud, create a project, enable the **Cloud Vision API**, and create
   an **API key** restricted to that API. (Billing must be enabled; the first
   1,000 checks each month are free.)
2. In the Supabase dashboard, open **Edge Functions → Secrets** and add
   `GOOGLE_VISION_API_KEY` with that key.
3. Deploy the function, either:
   - with the Supabase CLI: `npx supabase functions deploy moderate-image --project-ref <your-project-ref>`, or
   - in the dashboard: **Edge Functions → Deploy a new function → Via editor**,
     name it `moderate-image`, and paste in `supabase/functions/moderate-image/index.ts`.

To change what's refused, edit `LIMITS` in that file and deploy it again.

### Make yourself an admin

Find your user id under **Authentication → Users**, then run this in the SQL Editor:

```sql
insert into public.admins (user_id) values ('your-user-id');
```

A shield icon then appears in the header, linking to the review page.

## Available scripts

- `npm run dev` starts the development server.
- `npm run lint` checks the code with ESLint.
- `npm run build` creates a production build.
- `npm start` serves a production build.

Do not commit `.env.local`. For deployment, configure the same environment
variables with your hosting provider.

## Friends and nearby musicians

When a member picks their city on their profile, the centre of that city (from
the place search, never an address) is saved with it. The `/friends` page lists
musicians you can add, sorted by distance from your city by the
`nearby_musicians` database function, so someone in Houston sees Austin and
Dallas before New York. Distances are shown in miles for members in the United
States and United Kingdom and in kilometres elsewhere.

Profiles saved before `friends.sql` was run have no coordinates yet. They're
placed by matching their location text instead: same city, then same region
(such as Texas), then same country. Picking the city again on the profile page
fixes that.

Friends work like most social sites: you send a request, and you're friends once
the other person confirms it. Friend requests are rows in the `friendships`
table. Only the person asked can confirm, and either person can delete, cancel,
or unfriend. Suggestions and friends show how many mutual friends you have, and
among people the same distance away, those with more mutual friends come first.
Removing a suggestion hides it in that browser only.

Each profile shows a friend button (Add friend, Requested, Confirm, or Friends)
and a Friends box with a friend count, mutual friends, and some of their
friends. So that this works, accepted friendships are visible to every signed-in
member; pending requests are only visible to the two people involved. The
header shows a badge when friend requests are waiting.

## The musicians map

Discover has a List and a Map view. The map shows one pin per city with how many
musicians are there; picking a pin lists them under the map. It uses Leaflet with
OpenStreetMap tiles, so there's no API key or cost.

Nobody is on the map unless they tick **Show my city on the map** on their
profile; it's off by default. The pin is the centre of the city they picked from
the place list, never an address, and the app never asks for the device's
location. `map.sql` also rounds stored coordinates to about 1 km, even if a
client sends more precise numbers, and the map can't zoom in far enough to show
streets.

## Setting up a new account

After signing up (with email, a link, or Google), new members go to `/welcome`,
which asks for one thing at a time: username and 18+ confirmation, city, profile
picture, instruments and genres, a short introduction, privacy, display options,
and people to add. The first two are required, because a profile can't exist
without them; everything else can be skipped.

Until setup is finished, every other page sends them back to `/welcome`
(`app/OnboardingGate.tsx`). The step they're on is saved on their account
(`onboarding` in the Supabase Auth user metadata), so they can carry on from any
device. Members who already had a profile aren't asked; anyone who signed up
before but never made a profile is.

### The guided tour

When setup is finished, a short tour (`app/Tour.tsx`) highlights each part of the
menu in turn. It can be skipped, only starts by itself once (`tour` in the user
metadata), and can be taken again from the bottom of Settings. Members from
before the tour existed only see it if they start it there.

## Usernames and privacy

Like Instagram, everyone has a unique username (3 to 30 lowercase letters,
numbers, periods and underscores), and it's what shows across the site. Members
who joined before usernames were given one made from their name, which they can
change on their profile. Profile links use the username, like
`/musicians/maya.lopez`; links with the long profile id still work and switch to
the username.

Like Instagram, you can change your username once every 14 days (the first change
from an automatic username is always allowed). The username you gave up is held
for 14 days: nobody else can take it, and links with it still lead to you. The
database enforces both, and keeps old usernames in `username_history`, which no
one can read directly.

Their real name shows under the username only if they
choose. A hidden name isn't on the public profile at all: it's kept in the
`profile_private` table, which only its owner can read.

Settings has:

- **Account**: change your email (Supabase sends a confirmation link), and change your
  password (your current password is checked first) or get a reset link.
- **Security**: see [Account security](#account-security).
- **Privacy**: a private account (only friends see your posts, likes and comments,
  enforced by the database), showing your name, showing your city on the map, and
  appearing in friend suggestions, and who can send you friend requests.

### Blocking

Members can block someone from their profile, and unblock them there or in Settings under
Privacy. `supabase/blocks.sql` enforces it in both directions: neither person sees the
other's profile, posts, likes, comments or friend-list entries, or their one-to-one chat
(it comes back after unblocking). Blocking ends a friendship or request and stops new ones.
In groups they're both in, they stay members but don't see each other's messages and can't
be on the same call. Nobody is told they've been blocked.

Admins can still see members who have blocked them, so they can review reports. An admin
who blocks someone stops seeing that person too, including in reports.

Post pictures and songs are stored in public storage buckets, so anyone who
already has a file's direct link can still open it. A private account stops
people from finding or loading your posts in the app.

## Account security

`supabase/security.sql` sets this up, and the database enforces it, so it can't be
skipped by calling the API directly.

- **Two-step login.** Codes from an authenticator app, with 10 single-use recovery
  codes. Until a code is entered, a login with only the password can't read or change
  anything in the database. Using a recovery code turns two-step login off, so it can
  be set up again. Someone who loses both their phone and their codes needs an admin to
  delete their factor in the Supabase dashboard, after making sure it's really them.
- **Where you're logged in.** Every device, with a button to log each one out. It stops
  working right away, not when its access token expires.
- **Login alerts.** Your other devices ask "Was this you?" about a new login. A new login
  can't approve itself.
- **Security activity.** Password, email and two-step changes, and the account emails that
  were sent, so members can tell a real email from a fake one.
- **Limits** on messages, friend requests, posts, comments, likes, reports and calls (the
  numbers are in section 4 of `security.sql`), and on guessing recovery codes.
- **Scam links.** Links to sites in `blocked_domains` are refused everywhere. Chats also
  warn about disguised or shortened links and about messages asking for a password or code.
- **Impersonation.** Usernames that look like the Bandmates team are refused, and
  "Pretending to be someone else" is a report reason.
- **Browser protections** (`next.config.ts`): https only, no showing the site inside other
  sites, and the camera and microphone only for Bandmates itself.

Supabase itself stores passwords hashed and limits login attempts.

### Turn on in the Supabase dashboard

- **Authentication → Multi-Factor**: make sure authenticator apps (TOTP) are enabled.
- **Emails → Security notifications**: turn on emails for password, email and two-step changes.
- **Leaked password protection** (paid plans) refuses passwords found in known breaches.
- **Manual linking**, if members should be able to connect Google in Settings.
- **Passkeys** (in beta at Supabase) are hidden until you enable them under
  Authentication → Passkeys with your site's domain, then set `NEXT_PUBLIC_PASSKEYS=on`.

## Messages

Messages work like Messenger or Instagram DMs: an inbox of chats on the left
and the open chat on the right (one at a time on phones).

- **One-to-one chats** are between friends. If you unfriend someone, the chat
  stays but neither of you can send new messages until you're friends again.
- **Friend request notes.** When you add a friend you can include a short note.
  Only they can see it while the request is pending. If they accept, it becomes
  the first message in your chat; if they decline, it's deleted with the request.
- **Group chats** are started from the New message button by picking two or
  more friends. Anyone in a group can rename it, add their own friends, or leave.
  The group notes these changes in the chat ("Sam added Alex").
- **Group admins.** Whoever starts a group is its admin. Admins can remove
  people and make other members admins (or take it away), from Group details.
  A group always keeps at least one admin: if the last one leaves, whoever has
  been in the group longest becomes admin. Someone who is removed stops seeing
  new messages right away, but a friend can add them back.
- New messages and read receipts ("Seen", "Seen by Sam") arrive live through
  Supabase Realtime. `messages.sql` adds the tables to the `supabase_realtime`
  publication.
- You can unsend your own messages. Messages are checked for blocked language
  before they're sent, like profiles.
- The header shows how many chats have unread messages.
- **A ding** plays for new messages while Bandmates is open in a tab, on any page,
  except for the chat you're looking at. Browsers only allow sound after you've
  clicked or typed something on the page.
- **Muting.** The bell at the top of a chat turns its ding off for 1, 8 or 24
  hours, or until you turn it back on. Muted chats still show as unread. Mutes are
  saved on your account (`chat_mutes`), and only you can see them.

### Voice and video calls

The phone and camera buttons at the top of a chat start a call. It rings for
everyone in the chat, on any page, for 45 seconds. Up to 6 people can be on a
call; in a group, others can join later with **Join call**. The call can be shrunk
to a small window while you use the rest of the site.

- Sound and picture go directly between browsers (WebRTC, encrypted) and aren't
  recorded or stored. `calls.sql` only handles ringing, who's on the call, and
  connecting the browsers. A direct connection means the people on a call can
  technically see each other's IP address, as with any direct call.
- Browsers only allow the microphone and camera on `https` pages and `localhost`.
- Calls only ring while Bandmates is open in a tab. Muted chats show the call
  without the ringing sound.
- **Some networks block direct connections** (some offices, schools and mobile
  networks). Calls between them need a TURN server, which passes the call along.
  Get one from a provider such as Cloudflare or Metered, then set:

  ```dotenv
  NEXT_PUBLIC_TURN_URL=turn:your-server.example:3478,turns:your-server.example:5349
  NEXT_PUBLIC_TURN_USERNAME=your-username
  NEXT_PUBLIC_TURN_CREDENTIAL=your-password
  ```

  These are visible to anyone using the site, so set a usage limit with the provider.

Chats are only visible to their members. Creating chats and changing members
goes through database functions that check friendships, never direct writes.

## Posts

Members can post three kinds of things, like on Instagram:

- **Photos**: up to 10 per post, shown as a swipeable carousel. Each one goes
  through the same picture check as profile pictures (in the browser, then
  Cloud Vision on the server) before it's published, under
  `profile-images/<user>/posts/`. **Redeploy the `moderate-image` function**
  after updating, since it now accepts post pictures.
- **Songs**: an MP3, M4A, WAV, OGG, or FLAC file up to 20 MB and 15 minutes,
  with a title and an optional cover (cropped square and checked like any
  picture). Files go to the public `post-audio` bucket. The browser makes sure
  the file really plays before uploading. Audio itself isn't checked
  automatically, so reports are how bad songs get caught.
- **Videos**: a YouTube or Vimeo link, played in the site's own player. Videos
  aren't uploaded to Bandmates: checking video frame by frame needs a separate
  server, and YouTube and Vimeo already review what's posted there. The player
  only loads from YouTube or Vimeo when someone presses play.

People can like posts (double-tap a photo works too), comment, share a link,
and report a post. Authors can delete their posts and any comment on them.

Authors can also **edit** a post after sharing: the caption, the tags, and a
song's title. Like on Instagram, the photos, song file, and video link can't be
swapped; delete the post and share a new one instead. Edited posts show
"Edited". The database only allows those three fields to change, and marks the
time itself.
Posts are visible to every signed-in member. The feed has a Friends tab (you
and your friends) and an Everyone tab, and each profile shows a grid of that
member's posts.

### Keeping it about music

No automatic check can tell for sure whether a photo or song is "about music",
so Bandmates combines a few things:

1. Every post must have at least one instrument or genre tag, picked from the
   same list as profiles. The database refuses posts without one.
2. Song posts are music by design, and videos come from YouTube or Vimeo.
3. "Not about music" is a report reason. Reported posts show up on the admin
   page, where an admin can delete them or dismiss the reports.

A stricter option for photos would be to also ask Cloud Vision for labels
(guitar, stage, concert, and so on) and refuse photos without any. That adds
cost per photo and would wrongly refuse things like a band selfie, so it isn't
turned on.

