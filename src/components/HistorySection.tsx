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
    <section aria-label="Résumé" data-home-history="true" className="mt-section">
      <h2 className="mb-5 border-b border-rule pb-2 text-small font-medium text-ink">Résumé</h2>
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
          const primaryLabel = entry.company || entry.title;
          const secondaryRole = entry.company ? entry.title : "";

          return (
            <li key={entry.slug} data-history-entry={entry.slug} className="flex flex-col gap-1.5">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3 className="font-serif text-heading font-medium text-ink">
                    {companyLink ? (
                      <a href={companyLink.url} target="_blank" rel="noreferrer" className="link">
                        {primaryLabel}
                      </a>
                    ) : (
                      primaryLabel
                    )}
                  </h3>
                  {secondaryRole ? <p className="text-small">{secondaryRole}</p> : null}
                </div>

                {dateRange || entry.location ? (
                  <div className="flex shrink-0 flex-col gap-0.5 text-small sm:items-end sm:text-right">
                    {dateRange ? <p className="tabular-nums">{dateRange}</p> : null}
                    {entry.location ? <p>{entry.location}</p> : null}
                  </div>
                ) : null}
              </div>

              {extraLinks.length > 0 ? (
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-small">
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
                </div>
              ) : null}

              {bodyHtml ? <MarkdownProse html={bodyHtml} className="mt-1 text-small" /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
