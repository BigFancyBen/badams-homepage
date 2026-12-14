import Link from "next/link";

/** The pieces every project section is built from. All server-rendered; none ships script. */

interface ProjectProps {
  /** Anchor for /#id links and the project index. */
  id: string;
  title: string;
  /** Where the project stands, when that is worth saying: "In development". */
  status?: string;
  /** One sentence: what it is. */
  lede: string;
  children: React.ReactNode;
}

export function Project({ id, title, status, lede, children }: ProjectProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-12 border-t border-white/10 py-12 first:border-t-0 first:pt-8 lg:scroll-mt-0 lg:py-16 lg:first:pt-16"
    >
      <header className="mb-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id={`${id}-title`} className="text-2xl font-semibold tracking-tight text-white md:text-3xl">
            {title}
          </h2>
          {status && <p className="font-mono text-xs uppercase tracking-widest text-[#a9c4de]">{status}</p>}
        </div>
        <p className="mt-2 max-w-[60ch] text-lg leading-snug text-gray-300">{lede}</p>
      </header>
      {children}
    </section>
  );
}

export function Prose({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[65ch] leading-relaxed text-gray-300">{children}</p>;
}

export interface Feature {
  label: string;
  text: string;
}

export function Features({ items }: { items: readonly Feature[] }) {
  return (
    <dl className="flex flex-col gap-3">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="font-medium text-white">{item.label}</dt>
          <dd className="text-[0.9375rem] leading-relaxed text-gray-400">{item.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What it is built with, as one quiet line. */
export function Stack({ tags }: { tags: readonly string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label="Built with" className="flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-xs text-gray-500">
      {tags.map((tag, i) => (
        <li key={tag} className="flex gap-x-2.5">
          {i > 0 && <span aria-hidden="true">·</span>}
          {tag}
        </li>
      ))}
    </ul>
  );
}

export interface ProjectLink {
  label: string;
  href: string;
}

const LINK =
  "inline-flex min-h-11 items-center gap-2 border border-white/20 px-4 text-sm font-medium text-white transition-colors hover:border-white hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

/** A link out of the page. Routes on this site load on the click, not on sight. */
export function ActionLink({ href, label, className = LINK }: ProjectLink & { className?: string }) {
  if (href.startsWith("http")) {
    return (
      <a href={href} className={className} target="_blank" rel="noopener noreferrer">
        {label}
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M7 17L17 7M9 7h8v8" />
        </svg>
      </a>
    );
  }
  return (
    <Link href={href} prefetch={false} className={className}>
      {label}
    </Link>
  );
}

export function Links({ links }: { links: readonly ProjectLink[] }) {
  return (
    <div className="flex flex-wrap gap-3">
      {links.map((link) => (
        <ActionLink key={link.href} {...link} />
      ))}
    </div>
  );
}

interface DetailsProps {
  description?: string;
  features?: readonly Feature[];
  tags?: readonly string[];
  links?: readonly ProjectLink[];
}

/** The text under a project's pictures: the paragraph, stack and links, with the feature list beside them. */
export function Details({ description, features, tags, links }: DetailsProps) {
  return (
    <div className={`mt-6 grid gap-x-12 gap-y-6 ${features ? "md:grid-cols-2" : ""}`}>
      <div className="flex flex-col gap-4">
        {description && <Prose>{description}</Prose>}
        {tags && <Stack tags={tags} />}
        {links && links.length > 0 && <Links links={links} />}
      </div>
      {features && <Features items={features} />}
    </div>
  );
}
