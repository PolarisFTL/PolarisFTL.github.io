import { useEffect } from "react";
import { SiteHeader } from "./components/SiteHeader";
import { profile } from "./data/content";
import { Profile } from "./sections/Profile";
import { Awards, Education, News, Services } from "./sections/AcademicRecord";
import { Publications } from "./sections/Publications";

export default function App() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const target = document.getElementById(id);
    target?.scrollIntoView({ behavior: "instant" });
  }, []);

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <SiteHeader />
      <main className="site-width" id="main" tabIndex={-1}>
        <Profile />
        <News />
        <Publications />
        <Education />
        <Awards />
        <Services />
      </main>
      <footer className="site-footer">
        <div className="site-width footer-inner">
          <div className="footer-credit">
            <span>© {profile.copyrightYear} {profile.name}</span>
            <span>{profile.affiliation}</span>
            <span>Built with GitHub Pages.</span>
          </div>
          <a href="#home">Back to top</a>
        </div>
      </footer>
    </>
  );
}
