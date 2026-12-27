import { FREE_MAX_DIAGRAMS, FREE_MAX_TABLES_PER_DIAGRAM } from "@/lib/plan-limits";

export const faqs = [
  {
    question: "What is DBLuna and what does it do?",
    answer:
      "DBLuna is a visual database schema design and documentation tool. Design tables, columns, and relationships on an infinite canvas, keep everything in two-way sync with a DBML code editor, generate searchable schema documentation, and ask Luna AI to build or change your schema.",
  },
  {
    question: "Do I need an account to start using DBLuna?",
    answer:
      `No. You can open the editor right away and design up to ${FREE_MAX_DIAGRAMS} local diagrams (${FREE_MAX_TABLES_PER_DIAGRAM} tables each) stored automatically in your browser. You need a free account to use Luna AI with your own API key, and a Pro subscription for cloud sync, team collaboration, version history, live database and BACPAC imports, and included AI credits.`,
  },
  {
    question: "What export and import formats are supported?",
    answer:
      "Every user can import SQL scripts, CSV spreadsheets and DBLuna JSON, export SQL (PostgreSQL, MySQL, SQL Server, Oracle), DBML, JSON, and cropped SVG images, and generate zero-account read-only share links. On Pro, you can also import schemas directly from live PostgreSQL and SQL Server databases and from BACPAC archives.",
  },
  {
    question: "Can I share a schema with my team?",
    answer:
      "Yes. On Free, you can generate a read-only URL share link for any diagram — no account needed on either end, since the link encodes the diagram itself. On Pro, you can sync diagrams to the cloud and invite up to 5 teammates by email with Admin, Editor, or Viewer roles and live presence.",
  },
  {
    question: "What's the difference between visual and code modes?",
    answer:
      "Visual mode is the drag-and-drop canvas for tables, relationships, notes, and areas. Code mode is a DBML editor (with JSON and Mermaid views). Both stay in two-way sync on Free and Pro, so editing either one updates the other instantly.",
  },
  {
    question: "What can I do on the Free plan?",
    answer:
      `Without even signing in, you get the full visual canvas, all side panels (tables, relationships, notes, areas, schemas, linter, templates), two-way DBML editing, DBML Docs, SQL/CSV/JSON imports, SQL/DBML/JSON/SVG exports, and read-only share links for up to ${FREE_MAX_DIAGRAMS} local diagrams with up to ${FREE_MAX_TABLES_PER_DIAGRAM} tables each. Sign in with a free account to use Luna AI with your own OpenAI, Anthropic, Google or OpenRouter key; your provider bills you directly.`,
  },
  {
    question: "How does Luna AI work on Free and Pro?",
    answer:
      "On Free, sign in and add your own API key from OpenAI, Anthropic, Google or OpenRouter. The key stays in your browser, DBLuna never stores it, and your provider bills you for what you use. Pro includes a monthly AI credit allowance, so there's no key to set up; you can still switch to your own key any time.",
  },
  {
    question: "Where is my data stored? Is it safe?",
    answer:
      "By default, every diagram is stored locally in your browser's IndexedDB and never leaves your device. If you upgrade to Pro, you can opt in to cloud sync per diagram to back up your work across devices and collaborate with teammates.",
  },
];
