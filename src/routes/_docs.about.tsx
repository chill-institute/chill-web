import { createFileRoute } from "@tanstack/react-router";
import { DocumentPage } from "@/components/document-page";
import source from "../../docs/vision.md?raw";

export const Route = createFileRoute("/_docs/about")({
  component: () => <DocumentPage title="About" source={source} />,
});
