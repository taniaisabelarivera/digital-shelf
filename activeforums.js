const KEY = import.meta.env.VITE_TMDB_API_KEY;
const IMG_URL = "https://image.tmdb.org/t/p/w185";
const BASE = "https://api.themoviedb.org/3";

const list = document.getElementById("forums-list");
const status = document.getElementById("forums-status");
const windowSelect = document.getElementById("window");

let requestId = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function timeAgo(iso) {
  const secs = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  const units = [["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [name, size] of units) {
    const n = Math.floor(secs / size);
    if (n >= 1) return `${n} ${name}${n > 1 ? "s" : ""} ago`;
  }
  return "just now";
}

async function getMovie(id) {
  try {
    const res = await fetch(`${BASE}/movie/${id}?api_key=${KEY}`);
    if (!res.ok) throw new Error(res.status);
    return await res.json();
  } catch {
    return null;
  }
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function renderForum(forum, movie, rank) {
  const li = el("li", "forum-row" + (rank === 1 ? " top" : ""));
  const link = el("a", "forum-link");
  link.href = `/communitypage.html?id=${forum.tmdb_id}`;

  const poster = el("img", "forum-poster");
  poster.src = movie?.poster_path ? IMG_URL + movie.poster_path : "/noPoster.png";
  poster.alt = "";

  const titleRow = el("div", "forum-title-row");
  titleRow.append(el("h3", "forum-title", movie?.title ?? `Movie #${forum.tmdb_id}`));
  if (rank === 1) titleRow.append(el("span", "badge", "Most active"));

  const info = el("div", "forum-info");
  info.append(
    titleRow,
    el(
      "p",
      "forum-stats",
      `${plural(forum.post_count, "post")} · ${plural(forum.comment_count, "comment")}`
    )
  );

  if (forum.latest_title) {
    const preview = el("p", "forum-preview");
    preview.append(
      el("span", "preview-label", "Latest post: "),
      el("span", "preview-title", forum.latest_title),
      el("span", "preview-author", ` by ${forum.latest_author}`)
    );
    info.append(preview);
  }

  info.append(el("p", "forum-last", `Last activity ${timeAgo(forum.last_activity)}`));

  link.append(el("span", "forum-rank", `#${rank}`), poster, info);
  li.append(link);
  return li;
}

async function load() {
  const myRequest = ++requestId;
  status.textContent = "Loading...";
  list.replaceChildren();

  try {
    const days = windowSelect.value;
    const res = await fetch(`/api/forums/active${days ? `?days=${days}` : ""}`);
    if (!res.ok) throw new Error(res.status);
    const forums = await res.json();
    const movies = await Promise.all(forums.map((f) => getMovie(f.tmdb_id)));
    if (myRequest !== requestId) return;

    if (forums.length === 0) {
      status.textContent = "No forum activity in this time range yet. Start a discussion from any movie page.";
      return;
    }
    status.textContent = "";
    forums.forEach((f, i) => list.append(renderForum(f, movies[i], i + 1)));
  } catch (err) {
    console.error(err);
    if (myRequest === requestId) status.textContent = "Sorry, we couldn't load the forums.";
  }
}

windowSelect.addEventListener("change", load);
load();