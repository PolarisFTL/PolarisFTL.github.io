export type ResourceLinkData = {
  label: string;
  href: string;
};

export type ProfileLinkIcon = "scholar" | "github" | "orcid";

export type ProfileLink = ResourceLinkData & { icon?: ProfileLinkIcon };

export type Portrait = {
  src: string;
  alt: string;
  width: number;
  height: number;
};

export type Profile = {
  name: string;
  nameChinese: string;
  position: string;
  affiliation: string;
  field: string;
  portrait: Portrait;
  email: string;
  motto: string;
  bio: string[];
  links: ProfileLink[];
  siteUrl: string;
  copyrightYear: number;
};

export type PublicationImage = {
  src: string;
  full: string;
  alt: string;
};

export type Publication = {
  id: string;
  title: string;
  authors: string[];
  authorNote?: string;
  category: "conference" | "journal";
  venue: string;
  abbreviation: string;
  year?: number;
  status?: string;
  image?: PublicationImage;
  links: ResourceLinkData[];
  bibtex?: string;
};

export type NewsItem = {
  date: string;
  lead?: string;
  text: string;
  publicationId?: string;
};

export type Education = {
  id: string;
  school: string;
  dateLabel?: string;
  start?: string;
  end?: string;
  details: string[];
};

export type Award = {
  date: string;
  title: string;
  detail?: string;
};

export type ServiceItem = {
  name: string;
  abbreviation?: string;
  years?: string;
};

export type ServiceGroup = {
  title: string;
  items: ServiceItem[];
};

export type SiteContent = {
  profile: Profile;
  publications: Publication[];
  news: NewsItem[];
  education: Education[];
  awards: Award[];
  services: ServiceGroup[];
};
