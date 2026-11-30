import { createFileRoute } from "@tanstack/react-router";
import { HistoryWorkspace } from "../../../components/cms/HistoryWorkspace";

export const Route = createFileRoute("/cms/history/")({
  head: () => ({
    meta: [{ title: "History — Local CMS" }],
  }),
  component: HistoryIndexPage,
});

function HistoryIndexPage() {
  return <HistoryWorkspace />;
}
