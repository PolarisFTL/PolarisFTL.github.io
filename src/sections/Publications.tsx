import { Fragment, useRef, useState } from "react";
import { Modal } from "../components/Modal";
import { ResourceLink } from "../components/Links";
import { profile, publications } from "../data/content";
import type { Publication } from "../data/types";
import { asset } from "../links";

const groups = [
  { id: "conference", label: "Conference Papers" },
  { id: "journal", label: "Journal Papers" },
] as const;

type Overlay = { kind: "figure" | "citation"; paper: Publication };

function Citation({ value }: { value: string }) {
  const source = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied to clipboard.");
    } catch {
      source.current?.focus();
      source.current?.select();
      setMessage("BibTeX selected. Use your keyboard to copy it.");
    }
  }

  return (
    <div className="citation">
      <textarea ref={source} value={value} aria-label="BibTeX source" readOnly spellCheck={false} rows={10} />
      <div className="citation-actions">
        <button type="button" className="action-button" onClick={copy}>Copy BibTeX</button>
        <span role="status">{message}</span>
      </div>
    </div>
  );
}

function PublicationRow({ paper, show }: { paper: Publication; show: (overlay: Overlay) => void }) {
  return (
    <article className={paper.image ? "paper" : "paper paper-text"} id={paper.id} aria-labelledby={`${paper.id}-title`}>
      {paper.image && (
        <button
          className="paper-figure"
          type="button"
          aria-label={`Preview figure for ${paper.title}`}
          onClick={() => show({ kind: "figure", paper })}
        >
          <img src={asset(paper.image.src)} alt={paper.image.alt} loading="lazy" decoding="async" />
          <span className="figure-control" aria-hidden="true" />
        </button>
      )}
      <div className="paper-details">
        <h4 id={`${paper.id}-title`}>{paper.title}</h4>
        <p className="paper-authors">
          {paper.authors.map((author, index) => (
            <Fragment key={`${author}-${index}`}>
              {index > 0 && ", "}
              {author === profile.name ? <strong>{author}</strong> : author}
            </Fragment>
          ))}
        </p>
        {paper.authorNote && <p className="paper-author-note">{paper.authorNote}</p>}
        <p className="paper-venue">
          <cite>{paper.venue}</cite>{paper.abbreviation && <> ({paper.abbreviation})</>}
          {paper.year !== undefined && <>, {paper.year}</>}
          {paper.status && <span className="paper-status">{paper.status}</span>}
        </p>
        {(paper.links.length > 0 || paper.bibtex) && (
          <ul className="paper-links" aria-label={`Resources for ${paper.title}`}>
            {paper.links.map(({ label, href }) => <li key={label}><ResourceLink href={href} label={label} /></li>)}
            {paper.bibtex && (
              <li><button type="button" onClick={() => show({ kind: "citation", paper })}>BibTeX</button></li>
            )}
          </ul>
        )}
      </div>
    </article>
  );
}

export function Publications() {
  const [overlay, setOverlay] = useState<Overlay | null>(null);

  return (
    <section id="publications" className="section" aria-labelledby="publications-title">
      <h2 id="publications-title" className="section-title">Selected Publications</h2>
      {groups.map(({ id, label }) => {
        const entries = publications.filter((paper) => paper.category === id).sort((a, b) => {
          if (a.year === b.year) return 0;
          if (a.year === undefined) return -1;
          if (b.year === undefined) return 1;
          return b.year - a.year;
        });
        if (entries.length === 0) return null;

        return (
          <div className="paper-group" key={id}>
            <h3 className="group-heading">{label}</h3>
            {entries.map((paper) => <PublicationRow key={paper.id} paper={paper} show={setOverlay} />)}
          </div>
        );
      })}
      {overlay && (
        <Modal
          title={overlay.kind === "figure" ? overlay.paper.title : "BibTeX"}
          onClose={() => setOverlay(null)}
        >
          {overlay.kind === "figure" && overlay.paper.image && (
            <img className="modal-figure" src={asset(overlay.paper.image.full)} alt={overlay.paper.image.alt} />
          )}
          {overlay.kind === "citation" && overlay.paper.bibtex && <Citation value={overlay.paper.bibtex} />}
        </Modal>
      )}
    </section>
  );
}
