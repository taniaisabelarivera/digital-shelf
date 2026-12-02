import { all, pool } from "../server/db.js";

try {
  console.log("\n== Profile stats (user_stats view) ==");
  console.table(await all(
    `select u.username, s.movies_completed, s.movies_dropped, s.friends_made
     from user_stats s join users u on u.id = s.user_id`));

  console.log("\n== Taste matches for alex (Jaccard similarity of liked movies) ==");
  console.table(await all(
    `select u.username as match_with, count(*) as shared_likes,
            round(100.0 * count(*) /
              ((select count(*) from user_movies where user_id = $1 and liked = 1)
               + (select count(*) from user_movies where user_id = o.user_id and liked = 1)
               - count(*)), 1) as similarity_pct
     from user_movies mine
     join user_movies o on o.tmdb_id = mine.tmdb_id and o.liked = 1 and o.user_id <> $1
     join users u on u.id = o.user_id
     where mine.user_id = $1 and mine.liked = 1
     group by o.user_id, u.username order by similarity_pct desc`, [1]));
} finally {
  await pool.end();
}