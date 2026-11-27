/**
 * ============================================================
 *  THIS IS THE ONLY FILE YOU NEED TO EDIT.
 *
 *  Add / remove / change collections and fields here and the
 *  admin UI (sidebar, list tables, create/edit forms) and the
 *  REST API automatically follow — no other code changes needed.
 * ============================================================
 */

export type FieldType =
  | "text"
  | "textarea"
  | "richtext"
  | "number"
  | "boolean"
  | "date"
  | "select"
  | "image"
  | "relation";

export interface FieldSchema {
  /** key stored in MongoDB, e.g. "title" */
  name: string;
  /** label shown in the UI */
  label: string;
  type: FieldType;
  required?: boolean;
  /** only for type: "select" */
  options?: string[];
  /** only for type: "relation" — name of the collection it points to */
  relationTo?: string;
  /** only for type: "relation" — which field to display in the dropdown (defaults to "name") */
  titleField?: string;
}

export interface CollectionSchema {
  /** slug + MongoDB collection name, e.g. "posts" */
  name: string;
  /** label shown in the UI */
  label: string;
  fields: FieldSchema[];
}

export const schemas: CollectionSchema[] = [
  {
    name: "projects",
    label: "Projects",
    fields: [
      // Basic information
      {
        name: "slug",
        label: "Slug",
        type: "text",
        required: true,
      },
      {
        name: "title",
        label: "Project Title",
        type: "text",
        required: true,
      },
      {
        name: "category",
        label: "Category",
        type: "text",
        required: true,
      },
      {
        name: "summary",
        label: "Summary",
        type: "textarea",
        required: true,
      },
      {
        name: "status",
        label: "Project Status",
        type: "select",
        required: true,
        options: [
          "Completed",
          "In Progress",
          "Prototype",
          "Archived",
        ],
      },
      {
        name: "year",
        label: "Year",
        type: "number",
      },

      // Technologies
      {
        name: "technologies",
        label: "Technologies",
        type: "textarea",
      },

      // Cover image
      {
        name: "cover",
        label: "Cover Image",
        type: "image",
        required: true,
      },

      // UI metadata
      {
        name: "featured",
        label: "Featured Project",
        type: "boolean",
      },
      {
        name: "placeholder",
        label: "Placeholder Project",
        type: "boolean",
      },

      // Case study content
      {
        name: "overview",
        label: "Overview",
        type: "richtext",
      },
      {
        name: "problem",
        label: "Problem",
        type: "richtext",
      },
      {
        name: "objectives",
        label: "Objectives",
        type: "richtext",
      },
      {
        name: "architecture",
        label: "Architecture",
        type: "richtext",
      },
      {
        name: "contribution",
        label: "Contribution",
        type: "richtext",
      },

      // Decisions
      {
        name: "decisions",
        label: "Technical Decisions",
        type: "textarea",
      },

      // Challenges
      {
        name: "challenges",
        label: "Challenges",
        type: "textarea",
      },

      // Results
      {
        name: "results",
        label: "Results",
        type: "richtext",
      },

      // Links
      {
        name: "links",
        label: "Project Links",
        type: "textarea",
      },
    ],
  },

  {
  name: "socialLinks",
  label: "Social Links",
  fields: [
    {
      name: "label",
      label: "Label",
      type: "text",
      required: true,
    },
    {
      name: "href",
      label: "URL / Link",
      type: "text",
    },
    {
      name: "icon",
      label: "Icon",
      type: "select",
      required: true,
      options: [
        "mail",
        "github",
        "linkedin",
        "instagram",
      ],
    },
  ],
},
];
