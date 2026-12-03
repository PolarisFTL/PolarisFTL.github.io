import { awards, education, news, publications, services } from "../data/content";

function Month({ value }: { value: string }) {
  return <time dateTime={value}>{value.replace("-", ".")}</time>;
}

export function News() {
  const entries = [...news].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section id="news" className="section" aria-labelledby="news-title">
      <h2 id="news-title" className="section-title">News</h2>
      <ul className="dated-list">
        {entries.map(({ date, lead, text, publicationId }) => {
          const paper = publications.find(({ id }) => id === publicationId);

          return (
            <li key={`${date}-${text}`}>
              <Month value={date} />
              <span>
                {lead && (
                  <>
                    {paper ? <a className="news-paper" href={`#${paper.id}`}>{lead}</a> : lead}
                    {" "}
                  </>
                )}
                {text}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Education() {
  return (
    <section id="education" className="section" aria-labelledby="education-title">
      <h2 id="education-title" className="section-title">Education &amp; Experience</h2>
      <ol className="education-list">
        {education.map(({ id, school, dateLabel, start, end, details }) => (
          <li key={id}>
            <div className="education-period">
              {start ? (
                <>
                  <Month value={start} /> – {end ? <Month value={end} /> : "Present"}
                </>
              ) : dateLabel}
            </div>
            <div>
              <h3>{school}</h3>
              {details.map((detail) => <p key={detail}>{detail}</p>)}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Awards() {
  return (
    <section id="awards" className="section" aria-labelledby="awards-title">
      <h2 id="awards-title" className="section-title">Honors &amp; Awards</h2>
      <ul className="dated-list">
        {[...awards].sort((a, b) => b.date.localeCompare(a.date)).map(({ date, title, detail }) => (
          <li key={title}>
            <Month value={date} />
            <span><strong>{title}</strong>{detail && <span className="award-detail"> · {detail}</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Services() {
  return (
    <section id="services" className="section" aria-labelledby="services-title">
      <h2 id="services-title" className="section-title">Academic Services</h2>
      <div className="service-grid">
        {services.map(({ title, items }) => (
          <div key={title}>
            <h3 className="group-heading">{title}</h3>
            <ul className="service-list">
              {items.map(({ name, abbreviation, years }) => (
                <li key={name}>
                  {name}{abbreviation && <> <span>({abbreviation})</span></>}{years && <> <span className="service-years">{years}</span></>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
