import { useEffect, useState } from "react";
import { profile } from "../data/content";
import { asset } from "../links";

const navigation = [
  { id: "home", label: "Home" },
  { id: "about", label: "About" },
  { id: "news", label: "News" },
  { id: "publications", label: "Publications" },
  { id: "education", label: "Education" },
  { id: "awards", label: "Awards" },
  { id: "services", label: "Services" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("home");

  useEffect(() => {
    const targets = navigation.flatMap(({ id }) => {
      const element = document.getElementById(id);
      return element ? [element] : [];
    });
    const header = document.querySelector(".site-header");
    let frame = 0;

    function update() {
      const threshold = (header?.clientHeight ?? 0) + 75;
      const current = targets.filter((target) => target.getBoundingClientRect().top <= threshold).at(-1);
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const requested = targets.find((target) => `#${target.id}` === window.location.hash);
      if (atEnd && requested && requested.getBoundingClientRect().top >= threshold) {
        setActive(requested.id);
        return;
      }
      setActive(atEnd ? "services" : current?.id ?? "home");
    }

    function scheduleUpdate() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }

    update();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("hashchange", scheduleUpdate);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("hashchange", scheduleUpdate);
    };
  }, []);

  return (
    <header className="site-header" onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        document.getElementById("menu-toggle")?.focus();
      }
    }}>
      <div className="site-width header-inner">
        <a className="brand" href="#home" onClick={() => setOpen(false)}>
          <img className="brand-mark" src={asset("images/profile/scientist.png")} alt="" style={{ objectFit: "contain" }} />
          {profile.name}
        </a>
        <button
          id="menu-toggle"
          type="button"
          className="menu-toggle"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          aria-controls="site-navigation"
          onClick={() => setOpen(!open)}
        >
          <span aria-hidden="true" className={open ? "menu-icon is-open" : "menu-icon"} />
        </button>
        <nav id="site-navigation" className={open ? "site-nav is-open" : "site-nav"} aria-label="Main navigation">
          {navigation.map(({ id, label }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={active === id ? "location" : undefined}
              onClick={() => setOpen(false)}
            >
              {label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}
