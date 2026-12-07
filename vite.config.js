import { defineConfig } from "vite";
import { resolve } from "node:path";

const page = (file) => resolve(import.meta.dirname, file);

export default defineConfig({
  server: { proxy: { "/api": "http://localhost:3000" } },
  build: {
    rollupOptions: {
      input: {
        main: page("index.html"),
        login: page("login.html"),
        signup: page("signup.html"),
        profile: page("profile.html"),
        user: page("user.html"),
        movie: page("movie.html"),
        community: page("communitypage.html"),
        activeforums: page("activeforums.html"),
        findfriends: page("findfriends.html"),
      },
    },
  },
});