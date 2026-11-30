import { createFileRoute } from "@tanstack/react-router";
import { HistoryWorkspace } from "../../../components/cms/HistoryWorkspace";

export const Route = createFileRoute("/cms/history/$slug")({
  head: () => ({
    meta: [{ title: "History — Local CMS" }],
  }),
  component: HistoryDetailPage,
});

function HistoryDetailPage() {
  const { slug } = Route.useParams();
  return <HistoryWorkspace selectedSlug={slug} />;
}
