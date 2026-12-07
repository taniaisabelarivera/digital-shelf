# Digital Shelf

A social platform for movie lovers. Keep a digital shelf of the movies you want to watch, are watching, have finished, or dropped. Like and rate them, then get matched with people who have similar taste, make friends, and talk about films in community forums.

Movie data comes from [TMDB](https://www.themoviedb.org/). User data lives in a Postgres database (Supabase).

## Features

- **Browse and search**: trending and now-playing carousels on the home page, plus live search as you type (debounced, with stale-request protection).
- **Movie pages**: poster, tagline, runtime, genres, director, cast and TMDB rating, with a link to that movie's forum.
- **Your shelf**: add any movie with a status (*Plan to watch*, *Watching*, *Completed*, *Dropped*), like it, and rate it 1-10. Controls appear on every movie card and update everywhere at once.
- **Profile**: avatar, bio, date of birth, "Active Since", and stats (movies completed, movies dropped, friends made). Edit it from a dialog; avatars are cropped and resized client-side. Your shelf can be sorted by title or release date and is paginated.
- **Taste matching**: "People Like You" ranks other users by the Jaccard similarity of your liked movies.
- **Find Friends**: a swipe-style deck of suggested users showing your match percentage and the movies you both liked. Swipe right (or press →) to send a request, left (or ←) to skip. If they already requested you, a right swipe makes you friends.
- **Friends**: send, accept, cancel and remove requests from any user's profile.
- **Forums**: a general discussion feed plus a forum per movie, with posts and comments.
- **Active Forums**: a leaderboard of the most active movie forums over the last 7 days, 30 days, or all time.
- **Auth**: sign up and log in with email and password. Passwords are hashed with scrypt, sessions use HttpOnly cookies, and login attempts are rate limited.

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | Vanilla JavaScript (ES modules), HTML, CSS, built with [Vite](https://vitejs.dev/) as a multi-page app |
| Backend | [Express 5](https://expressjs.com/) on Node.js |
| Database | PostgreSQL via [`pg`](https://node-postgres.com/) (hosted on Supabase) |
| External API | [TMDB](https://developer.themoviedb.org/docs) |

## Getting started

### Prerequisites

- Node.js **22.13 or newer**
- A [TMDB API key](https://www.themoviedb.org/settings/api)
- A Postgres database, for example a free [Supabase](https://supabase.com/) project

### Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy the example environment file and fill it in:

   ```bash
   cp .env.example .env
   ```

   | Variable | Description |
   | --- | --- |
   | `VITE_TMDB_API_KEY` | Your TMDB API key (used by the browser) |
   | `DATABASE_URL` | Postgres connection string, e.g. the Supabase pooler URL |

3. Create the tables and load demo data:

   ```bash
   npm run db:init
   ```

   This runs `db/schema.sql` and `db/seed.sql`. Demo accounts `alex`, `bree`, `cam` and `dani` are created, all with the password `password123` (log in with e.g. `alex@csu.fullerton.edu`).

4. Start the API server and the Vite dev server in two terminals:

   ```bash
   npm run server   # Express API on http://localhost:3000
   npm run dev      # Vite dev server; proxies /api to :3000
   ```

   Open the URL Vite prints (usually http://localhost:5173).

### Production build

```bash
npm run build    # outputs to dist/
npm run server   # Express serves dist/ and the API on one port
```

Set `NODE_ENV=production` so session cookies are marked `Secure`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with `/api` proxied to Express |
| `npm run server` | Express API (and `dist/` if built), loading `.env` |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Preview the production build |
| `npm run db:init` | Apply the schema and seed demo data |

To see the taste-matching query in action from the command line, run `node --env-file=.env db/demo.js`.

## Project structure

```
.
├── index.html, mainpage.js            Home: trending, latest, live search
├── movie.html, movie.js               Movie detail page
├── profile.html, profile.js           Your profile and shelf
├── profile_edit.js / .css             Edit-profile dialog
├── user.html, user.js                 Another user's public profile
├── findfriends.html, findfriends.js   Swipe deck of suggested friends
├── communitypage.html, commpage.js    Forum (general feed or per movie)
├── activeforums.html, activeforums.js Most active forums
├── login.*, signup.*                  Authentication pages
├── auth.js, nav.js, nav.css           Shared session handling and navigation bar
├── shelf.js, shelf.css                Shared shelf controls (add, like, rate, status)
├── theme.css                          Wood-and-brass "bookshelf" theme overrides
├── *_style.css                        Per-page styles
├── server/
│   ├── index.js                       Express app and all API routes
│   ├── db.js                          Postgres pool and query helpers
│   └── password.js                    scrypt hashing and verification
└── db/
    ├── schema.sql                     Tables, indexes, user_stats view, RLS
    ├── seed.sql                       Demo users, shelves and a friendship
    ├── init.js                        Applies schema (and seed with --seed)
    └── demo.js                        Prints stats and match examples
```

## API overview

All routes are under `/api`. Routes marked 🔒 require a logged-in session.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /signup`, `POST /login`, `POST /logout` |
| Profile | 🔒 `GET /me`, 🔒 `PATCH /me` (username, bio, dob, avatar) |
| Shelf | 🔒 `GET /shelf`, 🔒 `GET/PUT/DELETE /shelf/:tmdbId` |
| Matching | 🔒 `GET /matches`, 🔒 `GET /discover`, 🔒 `POST /passes/:username` |
| Users | 🔒 `GET /users/:username` |
| Friends | 🔒 `GET /friends`, 🔒 `POST /friends/:username`, 🔒 `POST /friends/:username/accept`, 🔒 `POST /friends/:username/decline`, 🔒 `DELETE /friends/:username` |
| Forums | `GET /posts`, 🔒 `POST /posts`, 🔒 `DELETE /posts/:id`, `GET /posts/:id/comments`, 🔒 `POST /posts/:id/comments`, 🔒 `DELETE /comments/:id`, `GET /forums/active` |

## Database

Tables: `users`, `user_movies`, `friendships`, `posts`, `comments`, `passes`, plus a `user_stats` view that feeds the profile counters. Only the TMDB id is required for a shelf entry; title, poster and release date are cached for display.

Row Level Security is enabled on every table with no policies, so Supabase's public REST API exposes nothing. The Express server connects with the `postgres` role, which bypasses RLS, and is the only way the app reads or writes data.

## Acknowledgements

This product uses the TMDB API but is not endorsed or certified by TMDB.