import { formatHistoryDisplayRange, type HistoryEntry } from "../lib/content/history";
import { renderMarkdown } from "../lib/content/markdown";
import { MarkdownProse } from "./MarkdownProse";

interface HistorySectionProps {
  entries: readonly HistoryEntry[];
}

export function HistorySection({ entries }: HistorySectionProps) {
  if (entries.length === 0) {
    return null;
  }

  return (
    <section aria-label="History" data-home-history="true" className="mt-section">
      <h2 className="mb-5 border-b border-rule pb-2 text-small font-medium text-ink">History</h2>
      <ul className="flex flex-col gap-item">
        {entries.map((entry) => {
          const dateRange = formatHistoryDisplayRange(entry.startDate, entry.endDate);
          const bodyHtml = entry.body.trim() ? renderMarkdown(entry.body) : "";
          const companyLink = entry.links.find(
            (item) => item.label.trim().toLowerCase() === entry.company.trim().toLowerCase(),
          );
          const extraLinks = companyLink
            ? entry.links.filter((item) => item !== companyLink)
            : entry.links;

          return (
            <li key={entry.slug} data-history-entry={entry.slug} className="flex flex-col gap-1.5">
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8">
                <h3 className="font-serif text-heading font-medium text-headline">{entry.title}</h3>
                {dateRange ? <p className="shrink-0 text-small tabular-nums">{dateRange}</p> : null}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-small">
                {entry.company ? (
                  companyLink ? (
                    <a
                      href={companyLink.url}
                      target="_blank"
                      rel="noreferrer"
                      className="link font-medium"
                    >
                      {entry.company}
                    </a>
                  ) : (
                    <span className="font-medium">{entry.company}</span>
                  )
                ) : null}
                {entry.company && entry.location ? <span aria-hidden="true">·</span> : null}
                {entry.location ? <span>{entry.location}</span> : null}
                {extraLinks.length > 0 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      {extraLinks.map((item) => (
                        <a
                          key={`${entry.slug}-${item.url}`}
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="link text-small"
                        >
                          {item.label}
                        </a>
                      ))}
                    </span>
                  </>
                ) : null}
              </div>

              {bodyHtml ? <MarkdownProse html={bodyHtml} className="mt-1 text-small" /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
