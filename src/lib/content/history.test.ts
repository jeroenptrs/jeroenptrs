import { describe, expect, it } from "vite-plus/test";
import {
  compareHistoryEntries,
  formatHistoryDatePart,
  formatHistoryDateRange,
  formatHistoryDisplayRange,
  parseHistoryLinks,
  parseHistoryMarkdown,
  serializeHistoryLinks,
  serializeHistoryMarkdown,
  validateHistoryInput,
  type HistoryEntry,
} from "./history";

describe("professional history serialization & validation", () => {
  it("validates and round-trips history entries through Markdown frontmatter", () => {
    const validated = validateHistoryInput({
      company: "DeltaBlue",
      title: "Product Development Lead",
      startDate: "2022-01",
      endDate: "",
      location: "Ghent, Belgium",
      order: 1,
      links: [
        { label: "DeltaBlue", url: "https://deltablue.cloud" },
        { label: "Platform", url: "https://deltablue.cloud/platform" },
      ],
      dialogue: "Leading product engineering at DeltaBlue.",
      body: "- Led product development.\n- Built the cloud platform UI.",
    });

    expect(validated.slug).toBe("deltablue-product-development-lead");

    const markdown = serializeHistoryMarkdown(validated);
    const parsed = parseHistoryMarkdown(
      markdown,
      validated.slug,
      `content/history/${validated.slug}.md`,
    );

    expect(parsed).toEqual({
      ...validated,
      filePath: `content/history/${validated.slug}.md`,
    });
  });

  it("parses and formats links cleanly", () => {
    const links = [
      { label: "Site", url: "https://example.com" },
      { label: "https://github.com/jeroenptrs", url: "https://github.com/jeroenptrs" },
    ];
    const encoded = serializeHistoryLinks(links);
    expect(encoded).toBe("Site | https://example.com ; https://github.com/jeroenptrs");
    expect(parseHistoryLinks(encoded)).toEqual(links);
  });

  it("accepts year-only (YYYY), YYYY-MM, and YYYY-MM-DD dates and formats them cleanly", () => {
    const yearOnly = validateHistoryInput({
      company: "Twipe",
      title: "Frontend Developer",
      startDate: "2021",
      endDate: "2025",
    });
    expect(yearOnly.startDate).toBe("2021");
    expect(yearOnly.endDate).toBe("2025");

    const yearCurrent = validateHistoryInput({
      company: "DeltaBlue",
      title: "Product Development Lead",
      startDate: "2025",
      endDate: "",
    });
    expect(yearCurrent.startDate).toBe("2025");
    expect(yearCurrent.endDate).toBe("");

    const mixedSameYear = validateHistoryInput({
      company: "Acme",
      title: "Engineer",
      startDate: "2021-05",
      endDate: "2021",
    });
    expect(mixedSameYear.endDate).toBe("2021");

    expect(formatHistoryDatePart("2021")).toBe("2021");
    expect(formatHistoryDatePart("2021-05")).toBe("May 2021");
    expect(formatHistoryDatePart("2025-01-13")).toBe("Jan 2025");
    expect(formatHistoryDisplayRange("2021", "2025")).toBe("2021 – 2025");
    expect(formatHistoryDisplayRange("2021", "")).toBe("2021 – Present");
    expect(formatHistoryDisplayRange("2021", "2025-01-13")).toBe("2021 – Jan 2025");
    expect(formatHistoryDisplayRange("2025-01-13", "")).toBe("Jan 2025 – Present");
  });

  it("rejects invalid dates, reversed ranges, and non-http links", () => {
    expect(() =>
      validateHistoryInput({
        company: "Acme",
        title: "Engineer",
        startDate: "24",
      }),
    ).toThrow(/start date/i);

    expect(() =>
      validateHistoryInput({
        company: "Acme",
        title: "Engineer",
        startDate: "2024-13",
      }),
    ).toThrow(/start date/i);

    expect(() =>
      validateHistoryInput({
        company: "Acme",
        title: "Engineer",
        startDate: "2024",
        endDate: "2023",
      }),
    ).toThrow(/earlier than start date/i);

    expect(() =>
      validateHistoryInput({
        company: "Acme",
        title: "Engineer",
        startDate: "2024-06",
        endDate: "2023-01",
      }),
    ).toThrow(/earlier than start date/i);

    expect(() =>
      validateHistoryInput({
        company: "Acme",
        title: "Engineer",
        startDate: "2024-06",
        links: [{ label: "Bad", url: "javascript:alert(1)" }],
      }),
    ).toThrow(/http/i);
  });

  it("sorts entries by order ascending, then startDate descending", () => {
    const make = (overrides: Partial<HistoryEntry>): HistoryEntry => ({
      slug: "a",
      filePath: "content/history/a.md",
      company: "Co",
      title: "Role",
      startDate: "2020-01",
      endDate: "",
      location: "",
      order: 1,
      links: [],
      dialogue: "",
      body: "",
      ...overrides,
    });

    const sorted = [
      make({ slug: "older", order: 2, startDate: "2018-01" }),
      make({ slug: "newer-same-order", order: 2, startDate: "2021-01" }),
      make({ slug: "first", order: 1, startDate: "2019-01" }),
    ].sort(compareHistoryEntries);

    expect(sorted.map((item) => item.slug)).toEqual(["first", "newer-same-order", "older"]);
    expect(formatHistoryDateRange("2022-01", "")).toBe("2022-01 – Present");
    expect(formatHistoryDateRange("2019-03", "2021-12")).toBe("2019-03 – 2021-12");
  });
});
