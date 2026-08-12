/**
 * Single source of truth for site branding text and metadata.
 *
 * Anything a visitor or admin reads that isn't content from a collection
 * (site name, taglines, page <title>/description, the admin panel name,
 * etc.) should come from here instead of being hard-coded in a component.
 * Rename your project by editing this file only.
 */

export const siteConfig = {
  /** Public-facing site name. Shown in the header logo, homepage hero,
   *  footer, and used as the default page <title>. */
  name: "The Archive",

  /** Short tagline used in <meta name="description"> and near the site name. */
  tagline: "A schema-driven content archive.",

  /** Longer description used on the public homepage hero section. */
  description:
    "A schema-driven CMS — content lives in MongoDB, the public API is read-only, and everything here follows whatever you define in lib/schemas.ts.",

  /** Short line shown in the site footer. */
  footerNote: "Served from a schema-driven CMS",

  /** Canonical site URL. Falls back to NEXT_PUBLIC_SITE_URL / localhost. */
  url: (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, ""),

  admin: {
    /** Full admin panel name, shown in the sidebar and mobile top bar. */
    name: "CMS Admin",
    /** Single-letter/short form shown when the sidebar is collapsed. */
    shortName: "A",
  },
} as const;

export type SiteConfig = typeof siteConfig;
