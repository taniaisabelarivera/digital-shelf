const $ = (id) => document.getElementById(id);
const deck = $("deck");
const actions = $("actions");
const statusEl = $("ff-status");
const passBtn = $("pass-btn");
const likeBtn = $("like-btn");

const THRESHOLD = 110;
let queue = [];
let busy = false;

const KEY = import.meta.env.VITE_TMDB_API_KEY;
const IMG_URL = "https://image.tmdb.org/t/p/w342";
const MAX_POSTERS = 8;
const detailCache = new Map();

function fillMissing(m) {
  if (m.title && m.poster_path) return Promise.resolve(m);
  if (!detailCache.has(m.tmdb_id)) {
    detailCache.set(
      m.tmdb_id,
      fetch(`https://api.themoviedb.org/3/movie/${m.tmdb_id}?api_key=${KEY}`)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then((d) => ({ title: d.title, poster_path: d.poster_path }))
        .catch(() => ({}))
    );
  }
  return detailCache.get(m.tmdb_id).then((d) => ({
    ...m,
    title: m.title || d.title,
    poster_path: m.poster_path || d.poster_path,
  }));
}

function buildPoster(m) {
  const fig = el("figure", "poster");
  const img = el("img");
  img.alt = "";
  img.draggable = false; // otherwise the browser's image-drag steals the swipe
  const cap = el("figcaption", "", m.title || "");
  const apply = (x) => {
    img.src = x.poster_path ? IMG_URL + x.poster_path : "/noPoster.png";
    img.alt = x.title ? `${x.title} poster` : "";
    cap.textContent = x.title || "";
  };
  if (m.poster_path) apply(m);
  fillMissing(m).then(apply);
  fig.append(img, cap);
  return fig;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}

function showMessage(html) {
  deck.replaceChildren();
  actions.hidden = true;
  const box = el("div", "deck-message");
  box.innerHTML = html;
  deck.append(box);
}

function buildCard(u) {
  const card = el("article", "swipe-card");

  // Left: profile
  const profile = el("div", "card-profile");
  const avatar = el("div", "card-avatar");
  if (u.avatar_url) avatar.style.backgroundImage = `url(${JSON.stringify(u.avatar_url)})`;
  else avatar.textContent = u.username[0].toUpperCase();

  const name = el("h2", "card-name");
  const link = el("a", "", u.username);
  link.href = `/user.html?u=${encodeURIComponent(u.username)}`;
  name.append(link);

  profile.append(avatar, name, el("span", "card-match", `${u.similarity}% match`));
  if (u.likes_you) profile.append(el("p", "card-likes-you", "♥ Wants to be your friend"));
  if (u.bio) profile.append(el("p", "card-bio", u.bio));

  // Right: shared liked movies
  const shared = el("div", "card-shared");
  const movies = u.shared_movies ?? [];
  if (movies.length === 0) {
    shared.append(el("p", "shared-empty", "No shared likes yet. You two haven't liked any of the same movies."));
  } else {
    shared.append(
      el("h3", "shared-heading", `${movies.length} shared like${movies.length === 1 ? "" : "s"}`)
    );
    const grid = el("div", "poster-grid");
    movies.slice(0, MAX_POSTERS).forEach((m) => grid.append(buildPoster(m)));
    shared.append(grid);
    if (movies.length > MAX_POSTERS)
      shared.append(el("p", "shared-more", `+ ${movies.length - MAX_POSTERS} more`));
  }

  const yes = el("span", "stamp yes", "FRIEND?");
  const no = el("span", "stamp no", "NOPE");
  card.append(profile, shared, yes, no);
  card._stamps = { yes, no };
  return card;
}

function render() {
  deck.replaceChildren();
  if (queue.length === 0) {
    showMessage("You've seen everyone for now.<br>Like more movies or check back later!");
    return;
  }
  actions.hidden = false;

  if (queue[1]) {
    const behind = buildCard(queue[1]);
    behind.classList.add("behind");
    deck.append(behind);
  }
  const top = buildCard(queue[0]);
  top.classList.add("top");
  deck.append(top);
  attachDrag(top);
}

function attachDrag(card) {
  let startX = 0, startY = 0, dx = 0, dragging = false;

  card.addEventListener("pointerdown", (e) => {
    if (busy || e.target.closest("a")) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    card.setPointerCapture(e.pointerId);
    card.style.transition = "none";
  });

  card.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    dx = e.clientX - startX;
    const dy = e.clientY - startY;
    card.style.transform = `translate(${dx}px, ${dy * 0.3}px) rotate(${dx / 15}deg)`;
    card._stamps.yes.style.opacity = Math.min(Math.max(dx / THRESHOLD, 0), 1);
    card._stamps.no.style.opacity = Math.min(Math.max(-dx / THRESHOLD, 0), 1);
  });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    if (Math.abs(dx) > THRESHOLD) {
      swipe(dx > 0 ? "like" : "pass");
    } else {
      card.style.transition = "";
      card.style.transform = "";
      card._stamps.yes.style.opacity = 0;
      card._stamps.no.style.opacity = 0;
    }
    dx = 0;
  };
  card.addEventListener("pointerup", end);
  card.addEventListener("pointercancel", end);
}

async function send(dir, username) {
  const url = dir === "like"
    ? `/api/friends/${encodeURIComponent(username)}`
    : `/api/passes/${encodeURIComponent(username)}`;
  const res = await fetch(url, { method: "POST" });
  if (res.status === 401) {
    window.location.href = "/login.html";
    return null;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 409) throw new Error(data.error || "Something went wrong.");
  return data;
}

async function swipe(dir) {
  if (busy || queue.length === 0) return;
  busy = true;
  passBtn.disabled = likeBtn.disabled = true;
  setStatus("");

  const user = queue[0];
  const card = deck.querySelector(".swipe-card.top");
  const request = send(dir, user.username);

  card.style.transition = "";
  card.classList.add("fly");
  card.style.transform = `translate(${dir === "like" ? 600 : -600}px, 40px) rotate(${dir === "like" ? 30 : -30}deg)`;

  try {
    const [data] = await Promise.all([request, new Promise((r) => setTimeout(r, 300))]);
    if (data === null) return;
    if (dir === "like") {
      setStatus(data.status === "accepted"
        ? `🎉 You and ${user.username} are now friends!`
        : `Friend request sent to ${user.username}.`);
    }
    queue.shift();
    render();
  } catch (err) {
    card.classList.remove("fly");
    card.style.transform = "";
    card._stamps.yes.style.opacity = 0;
    card._stamps.no.style.opacity = 0;
    setStatus(err.message, true);
  } finally {
    busy = false;
    passBtn.disabled = likeBtn.disabled = false;
  }
}

passBtn.addEventListener("click", () => swipe("pass"));
likeBtn.addEventListener("click", () => swipe("like"));
document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, select")) return;
  if (e.key === "ArrowLeft") swipe("pass");
  if (e.key === "ArrowRight") swipe("like");
});

async function load() {
  showMessage("Finding people with your taste…");
  try {
    const res = await fetch("/api/discover");
    if (res.status === 401) {
      showMessage('<a href="/login.html">Log in.</a>');
      return;
    }
    if (!res.ok) throw new Error(res.status);
    queue = await res.json();
    render();
  } catch (err) {
    console.error(err);
    showMessage("Sorry, we couldn't load suggestions.");
  }
}

load();