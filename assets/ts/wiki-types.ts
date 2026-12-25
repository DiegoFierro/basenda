export type WikiCategory =
  | "languages"
  | "concepts"
  | "territories"
  | "articles";

export const WIKI_CATEGORY_LABELS: Record<WikiCategory, string> = {
  languages: "Lenguas",
  concepts: "Conceptos lingüísticos",
  territories: "Territorios / Geografía social",
  articles: "Artículos / Novedades",
};

export interface WikiCollaborator {
  name: string;
  role: string;
}

export interface WikiRecommendedResource {
  title: string;
  href: string;
  kind: "course" | "lesson" | "material";
  levelOrAudience?: string;
  description: string;
}

export interface WikiReference {
  kind: "book" | "article" | "web";
  authors: string;
  title: string;
  year: number | string;
  url?: string;
  accessedAt?: string;
}

export interface WikiRelatedGroup {
  languages?: string[];
  territories?: string[];
  concepts?: string[];
  articles?: string[];
}

export interface WikiSection {
  id: string;
  heading: string;
  body: string[];
}

export interface WikiEntry {
  slug: string;
  title: string;
  subtitle?: string;
  category: WikiCategory;
  summary: string;
  tags: string[];
  author: string;
  collaborators: WikiCollaborator[];
  publishedAt: string;
  updatedAt: string;
  sections: WikiSection[];
  related?: WikiRelatedGroup;
  recommendedResources?: WikiRecommendedResource[];
  references: WikiReference[];
}

export interface WikiIndexItem {
  slug: string;
  title: string;
  subtitle?: string;
  category: WikiCategory;
  summary: string;
  tags: string[];
  author: string;
  publishedAt: string;
  updatedAt: string;
}

export interface WikiBacklinkItem {
  slug: string;
  title: string;
  category: WikiCategory;
  updatedAt: string;
}