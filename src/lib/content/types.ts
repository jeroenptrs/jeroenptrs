export type ContentFieldKind = "text" | "date" | "slug" | "boolean";

export interface ContentFieldDefinition {
  name: string;
  label: string;
  kind: ContentFieldKind;
  required?: boolean;
  placeholder?: string;
}

export interface ContentTypeDefinition {
  id: string;
  label: string;
  singularLabel: string;
  directory: string;
  routeBase: string;
  fields: readonly ContentFieldDefinition[];
}

export type FrontmatterValue = string | boolean;
export type FrontmatterRecord = Record<string, FrontmatterValue>;

export interface ContentEntry<TFrontmatter extends FrontmatterRecord = FrontmatterRecord> {
  type: string;
  slug: string;
  filePath: string;
  frontmatter: TFrontmatter;
  body: string;
}

export interface BlogFrontmatter extends FrontmatterRecord {
  title: string;
  subtitle: string;
  date: string;
  slug: string;
  draft: boolean;
}

export interface BlogPost {
  title: string;
  subtitle: string;
  date: string;
  slug: string;
  draft: boolean;
  body: string;
  filePath: string;
}
