const KEY = "theme";
const root = document.documentElement;

// Light mode
const LIGHT_CSS = `
  html[data-theme="light"] body {
    background-color: #f5f3ff !important;
    color: #231f2e !important;
  }
  html[data-theme="light"] .title { color: #6a3fb5 !important; }

  html[data-theme="light"] .movie-title,
  html[data-theme="light"] .movie-info,
  html[data-theme="light"] .meta,
  html[data-theme="light"] .empty,
  html[data-theme="light"] .placeholder-text,
  html[data-theme="light"] .message,
  html[data-theme="light"] .tagline,
  html[data-theme="light"] .movie-details,
  html[data-theme="light"] footer a,
  html[data-theme="light"] #back-link,
  html[data-theme="light"] .movie-link { color: #231f2e !important; }

  html[data-theme="light"] .post,
  html[data-theme="light"] .movie-box,
  html[data-theme="light"] .movie-card,
  html[data-theme="light"] input,
  html[data-theme="light"] textarea,
  html[data-theme="light"] select {
    background-color: #ffffff !important;
    color: #231f2e !important;
  }

  html[data-theme="light"] .search,
  html[data-theme="light"] .search form,
  html[data-theme="light"] #query,
  html[data-theme="light"] input[type="search"],
  html[data-theme="light"] #genre {
  background-color: #f5f3ff !important;
  color: #231f2e !important;
  border-color: #7f50cd !important;
  }

  html[data-theme="light"] #query::placeholder,
  html[data-theme="light"] input[type="search"]::placeholder {
    color: #7a7488 !important;
  }
  
  html[data-theme="light"] .comment strong,
  html[data-theme="light"] .post h3 { color: #6a3fb5 !important; }

  #theme-toggle {
    position: fixed; right: 20px; bottom: 20px;
    width: 48px; height: 48px; border: none; border-radius: 50%;
    background-color: #7f50cd; color: white;
    font-size: 22px; cursor: pointer; z-index: 1000;
  }
  #theme-toggle:hover { background-color: #6a3fb5; }
`;

const style = document.createElement("style");
style.textContent = LIGHT_CSS;
document.head.append(style);

function savedTheme() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

function startingTheme() {
  const saved = savedTheme();
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

const button = document.createElement("button");
button.type = "button";
button.id = "theme-toggle";

function applyTheme(theme) {
  root.dataset.theme = theme;
  const next = theme === "dark" ? "light" : "dark";
  button.textContent = theme === "dark" ? "☀️" : "🌙";
  button.setAttribute("aria-label", `Switch to ${next} theme`);
  button.title = `Switch to ${next} theme`;
}

button.addEventListener("click", () => {
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem(KEY, next); } catch { }
});

applyTheme(startingTheme());
document.body.append(button);