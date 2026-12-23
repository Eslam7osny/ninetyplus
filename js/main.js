import { renderSidebar } from "./components/sidebar.js";
import { renderHeader } from "./components/header.js";
import { renderMyClubBanner } from "./components/myClubBanner.js";
import { startRouter } from "./router.js";

renderSidebar(document.getElementById("sidebar-root"));
renderHeader(document.getElementById("app-header"));
renderMyClubBanner(document.getElementById("my-club-banner"));
startRouter(document.getElementById("app-view"));
