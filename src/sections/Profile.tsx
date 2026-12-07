import { profile } from "../data/content";
import { ResourceLink } from "../components/Links";
import { ProfileIcon } from "../components/ProfileIcon";
import { VisitorActivity } from "../components/VisitorActivity";
import { asset } from "../links";

export function Profile() {
  return (
    <section id="home" className="profile" aria-labelledby="name">
      <img
        className="profile-photo"
        src={asset(profile.portrait.src)}
        alt={profile.portrait.alt}
        width={profile.portrait.width}
        height={profile.portrait.height}
        fetchPriority="high"
      />
      <div className="profile-content">
        <div className="profile-intro">
          <div className="profile-name">
            <h1 id="name">{profile.name}</h1>
            <span className="name-chinese" lang="zh-Hans">{profile.nameChinese}</span>
          </div>
          <p className="profile-role">{profile.position} <span /> {profile.affiliation}</p>
          <p className="profile-email">
            <ResourceLink
              href={`mailto:${profile.email}`}
              label={<><ProfileIcon name="email" />{profile.email}</>}
            />
          </p>
          <ul className="profile-links" aria-label="Academic profiles">
            {profile.links.map(({ icon, label, href }) => (
              <li key={label}>
                <ResourceLink href={href} label={<>{icon && <ProfileIcon name={icon} />}{label}</>} />
              </li>
            ))}
          </ul>
          <p className="profile-motto" lang="zh-Hans">{profile.motto}</p>
        </div>
        <VisitorActivity />
        <div className="biography" id="about" tabIndex={-1}>
          <h2>Biography</h2>
          {profile.bio.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
      </div>
    </section>
  );
}
