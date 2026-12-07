import { loadShelf, createShelfControls, esc } from "./shelf.js";

const KEY = import.meta.env.VITE_TMDB_API_KEY;
const IMG_URL = "https://image.tmdb.org/t/p/w500";
const BASE = "https://api.themoviedb.org/3";

// Constants for trending and new movies.
const trendingState = { movies: [], page: 0, containerId: 'trending-content' };
const newMoviesState = { movies: [], page: 0, containerId: 'new-content' };
const moviesPerPage = 6;   // 6 movies per row page

const shelfReady = loadShelf().catch(() => null);

// Displaying movies in the card box
function displayMovies(movies, container) {
  container.innerHTML = "";
  movies.forEach(movie => {
    const movieImg = movie.poster_path ? IMG_URL + movie.poster_path : "noPoster.png";
    const box = document.createElement("div");
    box.classList.add("movie-box");

    const link = document.createElement("a");
    link.href = `/movie.html?id=${movie.id}`;
    link.innerHTML = `
      <img src="${movieImg}" alt="${esc(movie.title)} poster">
      <div class="movie-title">${esc(movie.title)}</div>
      <div class="movie-info">Release Date: ${esc(movie.release_date || "N/A")}</div>
      <div class="movie-info">Rating: ${(movie.vote_average || 0).toFixed(1)}</div>
    `;

    box.append(link, createShelfControls(movie, { compact: true }));
    container.appendChild(box);
  });
}

// Show one page of a row(trending and new movies)
function renderPage(state) {
  const start = state.page * moviesPerPage;
  const end = start + moviesPerPage;
  const container = document.getElementById(state.containerId);
  displayMovies(state.movies.slice(start, end), container);
}

//Get trending movies from TMDB database
async function getTrendingMovies(timeWindow = 'week') {
  const url = `${BASE}/trending/movie/${timeWindow}?api_key=${KEY}`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    const data = await response.json();
    return data.results;
  } catch (error) {
    console.error('Error fetching trending movies:', error);  //Debugging
    return [];
  }
}

// Get new movies from TMDB
async function getNewMovies() {
  const url = `${BASE}/movie/now_playing?api_key=${KEY}`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    const data = await response.json();
    return data.results;
  } catch (error) {
    console.error('Error fetching new movies:', error);  //Debugging
    return [];
  }
}

// Show next page of movies in row
function showNext(state) {
  const maxPage = Math.ceil(state.movies.length / moviesPerPage) - 1;
  state.page = state.page < maxPage ? state.page + 1 : 0;
  renderPage(state);
}

//Show previous row of movie
function showPrevious(state) {
  const maxPage = Math.ceil(state.movies.length / moviesPerPage) - 1;
  state.page = state.page > 0 ? state.page - 1 : maxPage;
  renderPage(state);
}

// Arrow buttons to go next or previous page.
document.getElementById('b1').addEventListener('click', () => showPrevious(trendingState));
document.getElementById('b2').addEventListener('click', () => showNext(trendingState));
document.getElementById('b3').addEventListener('click', () => showPrevious(newMoviesState));
document.getElementById('b4').addEventListener('click', () => showNext(newMoviesState));

document.querySelector(".btn-login")?.addEventListener("click", () => {
  window.location.href = "/login.html";
});

Promise.all([getTrendingMovies('week'), shelfReady]).then(([movies]) => {
  trendingState.movies = movies;
  renderPage(trendingState);
});

Promise.all([getNewMovies(), shelfReady]).then(([movies]) => {
  newMoviesState.movies = movies;
  renderPage(newMoviesState);
});

// Live Search and genre filter
const searchInput = document.getElementById("query");
const searchForm = document.getElementById("search-form");
const genreSelect = document.getElementById("genre");
const homeSections = document.getElementById("home-sections");
const searchSection = document.getElementById("search-section");
const searchContent = document.getElementById("search-content");
const searchStatus = document.getElementById("search-status");

let searchTimer;
let searchRequestId = 0;

// Fill the dropdown with TMDB's genre list(comedy, action, etc)
async function loadGenres() {
  try {
    const res = await fetch(`${BASE}/genre/movie/list?api_key=${KEY}`);
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
    const data = await res.json();
    for (const g of data.genres) {
      const option = document.createElement("option");
      option.value = g.id;
      option.textContent = g.name;
      genreSelect.append(option);
    }
  } catch (err) {
    console.error("Could not load genres:", err);
  }
}
loadGenres();

// Search function
async function runSearch() {
  const text = searchInput.value.trim();
  const genre = genreSelect.value;
  const myRequest = ++searchRequestId;

  // If nothing typed and no genre filter is chosen then back to showing trending and new movie lists.
  if (!text && !genre) {
    searchSection.hidden = true;
    homeSections.hidden = false;
    return;
  }

  homeSections.hidden = true;
  searchSection.hidden = false;
  searchStatus.textContent = "Searching...";

  try {
    const url = text
      ? `${BASE}/search/movie?api_key=${KEY}&query=${encodeURIComponent(text)}`
      : `${BASE}/discover/movie?api_key=${KEY}&with_genres=${genre}&sort_by=popularity.desc`;

    const res = await fetch(url);
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
    const data = await res.json();
    if (myRequest !== searchRequestId) return; // a newer search has started

    let results = data.results;

    // Search can't filter by genre, so filter the results here
    if (text && genre) {
      results = results.filter(m => (m.genre_ids || []).includes(Number(genre)));
    }

    await shelfReady;
    if (myRequest !== searchRequestId) return;

    displayMovies(results, searchContent);
    searchStatus.textContent = results.length ? "" : "No movies found.";
  } catch (err) {
    console.error(err);
    if (myRequest === searchRequestId) searchStatus.textContent = "Sorry, search failed. Try again.";
  }
}

searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 300);
});

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  clearTimeout(searchTimer);
  runSearch();
});

genreSelect.addEventListener("change", () => {
  clearTimeout(searchTimer);
  runSearch();
});