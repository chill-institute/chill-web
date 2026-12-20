import { createFileRoute } from "@tanstack/react-router";
import { DocumentPage } from "@/components/document-page";
import source from "virtual:institute-vision";

export const Route = createFileRoute("/_docs/about")({
  component: () => <DocumentPage title="About" source={source} />,
});
