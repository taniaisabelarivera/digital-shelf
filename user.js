import { esc } from "./shelf.js";

const IMG_URL = "https://image.tmdb.org/t/p/w500";
const KEY = import.meta.env.VITE_TMDB_API_KEY;
const BASE = "https://api.themoviedb.org/3";

async function enrich(m) {
  if (m.poster_path && m.release_date) return m;
  try {
    const res = await fetch(`${BASE}/movie/${m.tmdb_id}?api_key=${KEY}`);
    if (!res.ok) throw new Error(res.status);
    const d = await res.json();
    return { ...m, title: m.title || d.title, poster_path: d.poster_path, release_date: d.release_date };
  } catch {
    return m;
  }
}

const username = new URLSearchParams(window.location.search).get("u");

const $ = (id) => document.getElementById(id);
const message = $("user-message");
const card = $("user-card");
const friendBtn = $("friend-btn");
const friendError = $("friend-error");

function showMessage(html) {
  card.hidden = true;
  $("my-stuff").hidden = true;
  message.innerHTML = html;
  message.hidden = false;
}

const FRIEND_ACTIONS = {
  none:     { label: "Add friend",     method: "POST",   path: "" },
  incoming: { label: "Accept request", method: "POST",   path: "/accept" },
  outgoing: { label: "Cancel request", method: "DELETE", path: "" },
  friends:  { label: "Remove friend",  method: "DELETE", path: "" },
};

function render(u) {
  document.title = `${u.username} | Digital Shelf`;
  $("user-name").textContent = u.username;
  $("user-bio").textContent = u.bio ?? "";
  $("user-since").textContent = `Active Since: ${u.created_at.slice(0, 10)}`;
  $("u-completed").textContent = u.movies_completed;
  $("u-friends").textContent = u.friends_made;
  $("u-dropped").textContent = u.movies_dropped;
  $("user-avatar").style.backgroundImage = u.avatar_url ? `url(${JSON.stringify(u.avatar_url)})` : "";
  $("liked-heading").textContent = `${u.username}'s Liked Movies`;

  const action = FRIEND_ACTIONS[u.relationship];
  friendBtn.hidden = !action;
  if (action) {
    friendBtn.textContent = action.label;
    friendBtn.onclick = async () => {
      friendError.textContent = "";
      friendBtn.disabled = true;
      try {
        const res = await fetch(`/api/friends/${encodeURIComponent(u.username)}${action.path}`, { method: action.method });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Something went wrong.");
        await load();
      } catch (err) {
        friendError.textContent = err.message;
      } finally {
        friendBtn.disabled = false;
      }
    };
  }

  const content = $("content");
  content.innerHTML = "";
  if (u.liked.length === 0) {
    content.innerHTML = `<p style="color:white;grid-column:1/-1;text-align:center">No liked movies yet.</p>`;
  }
  for (const m of u.liked) {
    const img = m.poster_path ? IMG_URL + m.poster_path : "/noPoster.png";
    const box = document.createElement("div");
    box.className = "movie-box";
    box.innerHTML = `
      <a href="/movie.html?id=${m.tmdb_id}">
        <img src="${img}" alt="${esc(m.title)} poster">
        <div class="movie-title">${esc(m.title)}</div>
        <div class="movie-info">Release Date: ${esc(m.release_date) || "N/A"}</div>
      </a>`;
    content.append(box);
  }

  message.hidden = true;
  card.hidden = false;
  $("my-stuff").hidden = false;
}

async function load() {
  if (!username) return showMessage("No user selected.");
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(username)}`);
    if (res.status === 401) return showMessage('Please <a href="/login.html" style="color:#d1c4f7">log in</a> to view profiles.');
    if (res.status === 404) return showMessage("User not found.");
    if (!res.ok) throw new Error(res.status);
    const u = await res.json();
    if (u.relationship === "self") return window.location.replace("/profile.html");
    u.liked = await Promise.all(u.liked.map(enrich));
    render(u);
  } catch (err) {
    console.error(err);
    showMessage("Sorry, we couldn't load that profile. Is the server running?");
  }
}

load();