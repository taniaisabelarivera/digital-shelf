import "./nav.css";

const LINKS = [
  { href: "/index.html", label: "Home", paths: ["/", "/index.html"] },
  { href: "/profile.html", label: "Profile", paths: ["/profile.html"] },
  { href: "/findfriends.html", label: "Find Friends", paths: ["/findfriends.html"], authOnly: true },
  { href: "/activeforums.html", label: "Active Forums", paths: ["/activeforums.html"] },
];

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildNav() {
  const nav = make("header", "site-nav");

  const left = make("div", "nav-left");
  const brand = make("a", "brand", "Digital Shelf");
  brand.href = "/index.html";

  const list = make("ul", "nav-links");
  for (const link of LINKS) {
    const li = make("li");
    const a = make("a", "", link.label);
    a.href = link.href;
    if (link.paths.includes(window.location.pathname)) a.setAttribute("aria-current", "page");
    if (link.authOnly) li.dataset.authOnly = "";
    if (link.authOnly) li.hidden = true;
    li.append(a);
    list.append(li);
  }
  left.append(brand, list);

  const right = make("div", "nav-right");
  const avatar = make("a", "avatar");
  avatar.href = "/profile.html";
  avatar.setAttribute("aria-label", "Go to your profile");

  const buttons = make("nav", "auth-buttons");
  const login = make("a", "btn btn-login", "Log in");
  login.href = "/login.html";
  const signup = make("a", "btn btn-signup", "Sign up");
  signup.href = "/signup.html";
  buttons.append(login, signup);

  right.append(avatar, buttons);
  nav.append(left, right);
  return nav;
}

document.querySelector(".site-header")?.remove(); // drop the old per-page header if still present
document.body.prepend(buildNav());